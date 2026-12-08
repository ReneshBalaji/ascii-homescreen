// Settings storage. Uses extension storage when running as an extension and falls back to
// localStorage when the page is opened on its own (handy while developing).

const extensionStorage = typeof chrome !== 'undefined' && chrome.storage?.local;

export const DEFAULTS = {
  name: '',
  mode: 'google',            // google | ai
  theme: 'butterfly',        // see THEMES in art/engine.js
  style: 'pixel',            // pixel | ascii
  detail: 65,                // 0 (big cells) to 100 (finest)
  animation: 'on',           // on | reduced | off
  livePing: true,            // speed test: keep pinging while the panel is open
  speedOnStartup: false,     // speed test: run once when the browser starts
  system: "You are a helpful assistant on the user's browser homescreen. Be concise and clear; use markdown (lists, code blocks) when it helps.",
  // provider is worked out from the key (see providers.js); prefer: smart | fast
  ai: { key: '', provider: '', model: '', prefer: 'smart' },
  links: null,               // null until the first run fills it from the most visited sites
};

export async function load(key, fallback) {
  try {
    if (extensionStorage) {
      const stored = await chrome.storage.local.get(key);
      return stored[key] ?? fallback;
    }
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export async function save(key, value) {
  if (extensionStorage) return chrome.storage.local.set({ [key]: value });
  localStorage.setItem(key, JSON.stringify(value));
}

export async function loadSettings() {
  const { gemini, ...stored } = await load('settings', {});
  // settings from early versions kept a Gemini-only key
  const ai = stored.ai || (gemini?.key ? { key: gemini.key, provider: 'gemini', model: gemini.model, prefer: gemini.prefer } : {});
  const settings = {
    ...DEFAULTS,
    ...stored,
    ai: { ...DEFAULTS.ai, ...ai },
    links: Array.isArray(stored.links) ? stored.links : null,
  };
  if (settings.mode === 'gemini') settings.mode = 'ai';
  // detail used to be a choice of three levels
  if (typeof settings.detail !== 'number') settings.detail = { normal: 30, high: 65, ultra: 90 }[settings.detail] ?? DEFAULTS.detail;
  if (!['google', 'ai'].includes(settings.mode)) settings.mode = DEFAULTS.mode;
  // the blood moon theme was removed
  if (settings.theme === 'bloodmoon') settings.theme = DEFAULTS.theme;
  return settings;
}

export const saveSettings = (settings) => save('settings', settings);

// True the first time it's called after the browser starts (extension session storage is
// cleared when the browser closes). Used for "run a speed test when the browser starts".
export async function firstTimeThisSession(key) {
  try {
    if (extensionStorage && chrome.storage.session) {
      const stored = await chrome.storage.session.get(key);
      if (stored[key]) return false;
      await chrome.storage.session.set({ [key]: true });
      return true;
    }
  } catch {
    // fall through to sessionStorage
  }
  try {
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, '1');
    return true;
  } catch {
    return false;
  }
}
