// AI providers. The provider is worked out from the API key the user pastes, so any
// supported key works and the UI shows that provider's name.
//
// Each provider knows how to list its models, rank them, send a streaming chat request and
// read the text out of each streamed event.

const version = (model) => {
  const match = model.match(/(\d+(?:[.-]\d+)*)/);
  return match ? parseFloat(match[1].replace('-', '.')) : 0;
};
const newestFirst = (a, b) => version(b) - version(a);

// Orders models by a list of patterns (earlier patterns first, newest first within each),
// then everything else.
function rankBy(models, patterns) {
  const ranked = [];
  for (const pattern of patterns) {
    ranked.push(...models.filter((m) => pattern.test(m) && !ranked.includes(m)).sort(newestFirst));
  }
  return [...ranked, ...models.filter((m) => !ranked.includes(m))];
}

// ---------------------------------------------------------------- request formats

function chatCompletions(baseUrl, extraHeaders = {}) {
  return {
    async models(key, fetchJson) {
      const { data = [] } = await fetchJson(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${key}`, ...extraHeaders } });
      return data.map((m) => m.id);
    },
    send(key, model, messages, system, signal, request) {
      return request(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, ...extraHeaders },
        body: JSON.stringify({
          model,
          stream: true,
          messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages],
        }),
        signal,
      });
    },
    textOf: (event) => event.choices?.[0]?.delta?.content || '',
  };
}

const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const geminiFormat = {
  async models(key, fetchJson) {
    const { models = [] } = await fetchJson(`${GEMINI_API}/models?pageSize=1000`, { headers: { 'x-goog-api-key': key } });
    return models
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''));
  },
  send(key, model, messages, system, signal, request) {
    return request(`${GEMINI_API}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      }),
      signal,
    });
  },
  textOf(event) {
    const candidate = event.candidates?.[0];
    const text = (candidate?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
    return candidate?.finishReason === 'SAFETY' ? `${text}\n\n_(The answer was stopped for safety reasons.)_` : text;
  },
};

const ANTHROPIC_API = 'https://api.anthropic.com/v1';
const anthropicHeaders = (key) => ({
  'x-api-key': key,
  'anthropic-version': '2023-06-01',
  'anthropic-dangerous-direct-browser-access': 'true', // required for requests from a browser
});
const anthropicFormat = {
  async models(key, fetchJson) {
    const { data = [] } = await fetchJson(`${ANTHROPIC_API}/models?limit=100`, { headers: anthropicHeaders(key) });
    return data.map((m) => m.id);
  },
  send(key, model, messages, system, signal, request) {
    return request(`${ANTHROPIC_API}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...anthropicHeaders(key) },
      body: JSON.stringify({ model, max_tokens: 2048, stream: true, system: system || undefined, messages }),
      signal,
    });
  },
  textOf: (event) => (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' ? event.delta.text : ''),
};

// ---------------------------------------------------------------- providers

const NOT_CHAT = /(tts|image|embedding|aqa|audio|realtime|transcribe|whisper|moderation|dall-e|live|robotics|computer-use|veo|imagen|guard|search|omni)/i;

export const PROVIDERS = {
  gemini: {
    label: 'Gemini',
    keyHelp: 'https://aistudio.google.com/apikey',
    free: true,
    keyPattern: /^(AIza|AQ\.)/,
    ...geminiFormat,
    // Pro models are left out: the free tier has little or no Pro quota.
    rank(models, prefer) {
      const capable = [/^gemini-[\d.]+-flash$/, /^gemini-flash-latest$/, /^gemini-[\d.]+-flash-preview$/];
      const quick = [/^gemini-flash-lite-latest$/, /^gemini-[\d.]+-flash-lite$/];
      const usable = models.filter((m) => /flash/.test(m));
      const ranked = rankBy(usable, prefer === 'fast' ? [...quick, ...capable] : [...capable, ...quick]);
      return ranked.length ? ranked : models;
    },
  },
  anthropic: {
    label: 'Claude',
    keyHelp: 'https://console.anthropic.com/settings/keys',
    keyPattern: /^sk-ant-/,
    ...anthropicFormat,
    rank: (models, prefer) => rankBy(models, prefer === 'fast' ? [/haiku/, /sonnet/] : [/sonnet/, /haiku/, /opus/]),
  },
  openrouter: {
    label: 'OpenRouter',
    keyHelp: 'https://openrouter.ai/keys',
    keyPattern: /^sk-or-/,
    ...chatCompletions('https://openrouter.ai/api/v1'),
    // free models first so a free key keeps working
    rank: (models) => rankBy(models, [/:free$/, /^openrouter\/auto$/]),
  },
  groq: {
    label: 'Groq',
    keyHelp: 'https://console.groq.com/keys',
    free: true,
    keyPattern: /^gsk_/,
    ...chatCompletions('https://api.groq.com/openai/v1'),
    rank: (models, prefer) => rankBy(models, prefer === 'fast'
      ? [/llama-3\.1-8b/, /gpt-oss-20b/, /llama.*70b/, /gpt-oss-120b/]
      : [/gpt-oss-120b/, /llama-3\.3-70b/, /llama.*70b/, /gpt-oss-20b/]),
  },
  xai: {
    label: 'Grok',
    keyHelp: 'https://console.x.ai',
    keyPattern: /^xai-/,
    ...chatCompletions('https://api.x.ai/v1'),
    rank: (models, prefer) => rankBy(models, prefer === 'fast' ? [/^grok.*mini/, /^grok/] : [/^grok-\d(?!.*mini)/, /^grok/]),
  },
  perplexity: {
    label: 'Perplexity',
    keyHelp: 'https://www.perplexity.ai/settings/api',
    keyPattern: /^pplx-/,
    ...chatCompletions('https://api.perplexity.ai'),
    models: async () => ['sonar', 'sonar-pro'], // no model list endpoint
    rank: (models, prefer) => rankBy(models, prefer === 'fast' ? [/^sonar$/] : [/^sonar-pro$/, /^sonar$/]),
  },
  openai: {
    label: 'OpenAI',
    keyHelp: 'https://platform.openai.com/api-keys',
    keyPattern: /^sk-/,
    ...chatCompletions('https://api.openai.com/v1'),
    // cheaper "mini" models by default; "faster" picks the smallest
    rank: (models, prefer) => rankBy(models.filter((m) => /^(gpt|o\d)/.test(m)), prefer === 'fast'
      ? [/^gpt-[\d.]+-nano/, /^gpt-[\d.o]+-mini/]
      : [/^gpt-[\d.o]+-mini/, /^gpt-[\d.]+$/]),
  },
  deepseek: {
    label: 'DeepSeek',
    keyHelp: 'https://platform.deepseek.com/api_keys',
    ...chatCompletions('https://api.deepseek.com'),
    rank: (models) => rankBy(models, [/^deepseek-chat$/]),
  },
  mistral: {
    label: 'Mistral',
    keyHelp: 'https://console.mistral.ai/api-keys',
    ...chatCompletions('https://api.mistral.ai/v1'),
    rank: (models, prefer) => rankBy(models, prefer === 'fast' ? [/^mistral-small-latest$/, /small/] : [/^mistral-medium-latest$/, /^mistral-large-latest$/, /small/]),
  },
};

for (const [id, provider] of Object.entries(PROVIDERS)) provider.id = id;

// Providers whose keys have no recognisable prefix, tried in this order when guessing.
const PROBE_ORDER = ['gemini', 'mistral', 'deepseek', 'openai'];

// The provider a key clearly belongs to, or '' when the format doesn't tell.
// "sk-" keys are shared by OpenAI and DeepSeek, so they need a check.
export function providerFromKey(key) {
  const k = key.trim();
  for (const id of ['anthropic', 'openrouter', 'groq', 'xai', 'perplexity', 'gemini']) {
    if (PROVIDERS[id].keyPattern.test(k)) return id;
  }
  return '';
}

// Works out the provider by asking each candidate service to list its models with the key.
export async function detectProvider(key, fetchJson) {
  const known = providerFromKey(key);
  if (known) return known;
  const candidates = key.trim().startsWith('sk-') ? ['openai', 'deepseek'] : PROBE_ORDER;
  for (const id of candidates) {
    try {
      await PROVIDERS[id].models(key.trim(), fetchJson);
      return id;
    } catch {
      // not this one
    }
  }
  return '';
}

// Leaves out models that can't chat (speech, images, embeddings and so on).
export const chatModels = (models) => models.filter((m) => !NOT_CHAT.test(m));
