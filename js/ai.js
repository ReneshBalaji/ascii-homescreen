// Chat with whichever AI service the pasted key belongs to. Answers stream in as text.
//
// Free Gemini models are often busy, so for Gemini a question isn't tied to one model: the
// best one is asked first, the next joins if it's slow, and the first answer wins. Paid
// services get one request at a time and only move to another model when one fails.
// Models that misbehave are skipped for a while and retried later.

import { PROVIDERS, providerFromKey, detectProvider, chatModels } from './providers.js';

const MAX_PARALLEL = 3;
const MAX_CANDIDATES = 8;
const DEADLINE = 45000;
const HEDGED = {
  smart: { hedge: 2500, backupAt: 6000 },
  fast: { hedge: 1500, backupAt: 0 },
};
const ONE_AT_A_TIME = { hedge: 0, backupAt: 0 };

// How long a model is skipped after it fails, in minutes.
const REST_KEY = 'aiResting';
const REST_MINUTES = { 404: 24 * 60, 429: 60, 500: 10, 503: 10, slow: 10 };

export class AIError extends Error {
  // `settings`: the fix is in Settings (the chat shows an "open settings" link)
  constructor(message, { status = 0, settings = false } = {}) {
    super(message);
    this.status = status;
    this.settings = settings;
  }
}

// ---------------------------------------------------------------- provider and models

// The provider for the saved key, as far as the key's format tells (no network).
export function currentProvider(settings) {
  return PROVIDERS[settings.ai.provider] || PROVIDERS[providerFromKey(settings.ai.key)] || null;
}

export const providerLabel = (settings) => currentProvider(settings)?.label || 'AI';

async function resolveProvider(settings) {
  const key = requireKey(settings);
  if (!PROVIDERS[settings.ai.provider]) {
    settings.ai.provider = await detectProvider(key, (url, options) => fetchJson(url, options, 'AI'));
  }
  const provider = PROVIDERS[settings.ai.provider];
  if (!provider) throw new AIError("Couldn't tell which AI service this key is for. Check it in settings.", { settings: true });
  return provider;
}

export async function listModels(settings) {
  const provider = await resolveProvider(settings);
  const models = await provider.models(requireKey(settings), (url, options) => fetchJson(url, options, provider.label));
  return chatModels(models);
}

export function pickDefault(settings, models) {
  const provider = currentProvider(settings);
  return provider ? provider.rank(models, settings.ai.prefer)[0] || '' : '';
}

function restingModels(provider) {
  try {
    const until = JSON.parse(localStorage.getItem(REST_KEY) || '{}');
    const prefix = `${provider.id}:`;
    return new Set(Object.keys(until).filter((k) => k.startsWith(prefix) && until[k] > Date.now()).map((k) => k.slice(prefix.length)));
  } catch {
    return new Set();
  }
}

function rest(provider, model, reason) {
  try {
    const until = JSON.parse(localStorage.getItem(REST_KEY) || '{}');
    until[`${provider.id}:${model}`] = Date.now() + (REST_MINUTES[reason] || 10) * 60000;
    localStorage.setItem(REST_KEY, JSON.stringify(until));
  } catch {
    // storage unavailable: the model is simply tried again next time
  }
}

// ---------------------------------------------------------------- chat

let cachedModels = null;
let cachedFor = '';

// messages: [{ role: 'user' | 'assistant', content }]
export async function* streamChat(settings, messages, signal, onModel) {
  const key = requireKey(settings);
  const provider = await resolveProvider(settings);
  if (!cachedModels || cachedFor !== `${provider.id}:${key}`) {
    cachedModels = await listModels(settings);
    cachedFor = `${provider.id}:${key}`;
  }

  const prefer = settings.ai.prefer === 'fast' ? 'fast' : 'smart';
  const ranked = provider.rank(cachedModels, prefer);
  const chosen = settings.ai.model;
  const resting = restingModels(provider);
  // the model picked in Settings first (if any), then the ranked list; resting models last
  const ordered = [...new Set([chosen, ...ranked].filter((m) => m && (m === chosen || ranked.includes(m))))];
  const candidates = [...ordered.filter((m) => !resting.has(m)), ...ordered.filter((m) => resting.has(m))].slice(0, MAX_CANDIDATES);
  if (!candidates.length) throw new AIError(`No usable ${provider.label} models were found for this key.`, { settings: true });

  const timing = provider.id === 'gemini'
    ? { ...HEDGED[prefer], backup: ranked.find((m) => /lite/.test(m) && !resting.has(m)) }
    : ONE_AT_A_TIME;
  const send = (model, askSignal) =>
    provider.send(key, model, messages, settings.system, askSignal, (url, options) => request(url, options, provider.label));

  const { model, response } = await firstAnswer(provider, candidates, send, signal, timing);
  onModel?.(model);

  for await (const event of readEvents(response)) {
    const text = provider.textOf(event);
    if (text) yield text;
  }
}

// Asks the first model. With `hedge`, a slow model gets company: the next one is asked too
// (at most MAX_PARALLEL at once), and `backup` joins at `backupAt` ms. The first answer wins
// and the others are cancelled; models asked earlier that lost (too slow) rest for a while.
// Busy, retired and over-quota models are skipped straight away.
function firstAnswer(provider, candidates, send, userSignal, { hedge, backup, backupAt }) {
  return new Promise((resolve, reject) => {
    const inFlight = new Map(); // model -> { controller, startedAt }
    const tried = new Set();
    let next = 0;
    let done = false;
    let lastError = null;
    let hedgeTimer = 0;
    let backupTimer = 0;
    let deadlineTimer = 0;

    const finish = (settle) => {
      if (done) return;
      done = true;
      clearTimeout(hedgeTimer);
      clearTimeout(backupTimer);
      clearTimeout(deadlineTimer);
      settle();
    };
    const cancelAll = (except) => {
      for (const [model, { controller }] of inFlight) if (model !== except) controller.abort();
    };

    const start = (model) => {
      tried.add(model);
      const controller = new AbortController();
      userSignal?.addEventListener('abort', () => controller.abort(), { once: true }); // Stop also ends the stream
      const startedAt = Date.now();
      inFlight.set(model, { controller, startedAt });

      send(model, controller.signal).then(
        (response) => {
          inFlight.delete(model);
          if (done) {
            controller.abort();
            return;
          }
          for (const [other, attempt] of inFlight) if (attempt.startedAt < startedAt) rest(provider, other, 'slow');
          cancelAll(model);
          finish(() => resolve({ model, response }));
        },
        (error) => {
          inFlight.delete(model);
          if (done || error.name === 'AbortError') return;
          if (error instanceof AIError && [404, 429, 500, 503].includes(error.status)) {
            rest(provider, model, error.status);
            lastError = error;
            startNext();
            return;
          }
          cancelAll();
          finish(() => reject(error)); // e.g. a bad key: other models won't help
        },
      );
    };

    const startNext = () => {
      if (done) return;
      clearTimeout(hedgeTimer);
      while (next < candidates.length && tried.has(candidates[next])) next++;
      if (next >= candidates.length) {
        if (!inFlight.size) finish(() => reject(lastError || new AIError(`${provider.label} is busy right now. Try again in a moment.`, { status: 503 })));
        return;
      }
      if (inFlight.size < (hedge ? MAX_PARALLEL : 1)) start(candidates[next++]);
      if (hedge) hedgeTimer = setTimeout(startNext, hedge);
    };

    deadlineTimer = setTimeout(() => {
      cancelAll();
      finish(() => reject(new AIError(`${provider.label} is very busy right now. Try again in a minute.`, { status: 503 })));
    }, DEADLINE);
    userSignal?.addEventListener('abort', () => {
      cancelAll();
      finish(() => reject(new DOMException('Stopped', 'AbortError')));
    }, { once: true });
    if (backup && backupAt) {
      backupTimer = setTimeout(() => {
        if (!done && !tried.has(backup)) start(backup);
      }, backupAt);
    }
    startNext();
  });
}

// ---------------------------------------------------------------- helpers

function requireKey(settings) {
  const key = settings.ai.key.trim();
  if (!key) throw new AIError('No AI key yet. Paste one in settings.', { settings: true });
  return key;
}

async function request(url, options, label) {
  let res;
  try {
    res = await fetch(url, options);
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new AIError(`Couldn't reach ${label}. Check your internet connection.`);
  }
  if (res.ok) return res;

  let detail = '';
  try {
    const json = await res.json();
    detail = json.error?.message || json.message || '';
  } catch {
    // not JSON
  }
  const status = res.status;
  if (status === 401 || status === 403 || (status === 400 && /api key/i.test(detail))) {
    throw new AIError(`${label} rejected the API key. Check it in settings.`, { status, settings: true });
  }
  if (status === 402) throw new AIError(`${label} says this account has no credit left.`, { status, settings: true });
  if (status === 429) throw new AIError(`${label} usage limit reached for now. Wait a minute and try again.`, { status });
  if (status === 500 || status === 503 || status === 529) throw new AIError(`${label} is busy right now. Try again in a moment.`, { status: 503 });
  if (status === 404) {
    throw new AIError(`That ${label} model isn't available. Pick another in settings, or set it to auto.`, { status, settings: true });
  }
  throw new AIError(`${label} error ${status}${detail ? `: ${detail}` : ''}`, { status });
}

async function fetchJson(url, options, label) {
  return (await request(url, options, label)).json();
}

// Reads a server-sent events stream and yields each JSON payload.
async function* readEvents(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        yield JSON.parse(payload);
      } catch {
        // partial line or keep-alive
      }
    }
  }
}
