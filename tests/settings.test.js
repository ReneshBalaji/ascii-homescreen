import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// a tiny in-memory localStorage, enough for the settings store
const memory = new Map();
globalThis.localStorage = {
  getItem: (key) => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, String(value)),
};

const { loadSettings, DEFAULTS } = await import('../js/store.js');
const { makeLink, linksFromSites, linksFromMostVisited } = await import('../js/links.js');

beforeEach(() => memory.clear());

test('a fresh install uses the defaults and has no links yet', async () => {
  const settings = await loadSettings();
  assert.equal(settings.theme, DEFAULTS.theme);
  assert.equal(settings.style, 'pixel');
  assert.equal(settings.links, null);
  assert.equal(settings.ai.key, '');
});

test('settings from the Gemini-only version are carried over', async () => {
  memory.set('settings', JSON.stringify({ mode: 'gemini', gemini: { key: 'AIzaExample', model: '', prefer: 'fast' } }));
  const settings = await loadSettings();
  assert.equal(settings.mode, 'ai');
  assert.equal(settings.ai.key, 'AIzaExample');
  assert.equal(settings.ai.provider, 'gemini');
  assert.equal(settings.ai.prefer, 'fast');
  assert.equal(settings.gemini, undefined);
});

test('the old three detail levels become slider positions', async () => {
  for (const [level, value] of [['normal', 30], ['high', 65], ['ultra', 90], [undefined, DEFAULTS.detail], [42, 42]]) {
    memory.set('settings', JSON.stringify({ detail: level }));
    assert.equal((await loadSettings()).detail, value);
  }
});

test('the removed blood moon theme falls back to the default', async () => {
  memory.set('settings', JSON.stringify({ theme: 'bloodmoon' }));
  assert.equal((await loadSettings()).theme, DEFAULTS.theme);
  memory.set('settings', JSON.stringify({ theme: 'koi' }));
  assert.equal((await loadSettings()).theme, 'koi');
});

test('well-known sites get a keyword and a search URL', () => {
  assert.deepEqual(makeLink('YouTube', 'https://www.youtube.com/'), {
    name: 'YouTube',
    url: 'https://www.youtube.com/',
    key: 'yt',
    search: 'https://www.youtube.com/results?search_query=%s',
  });
  assert.equal(makeLink('Blog', 'https://blog.example.com/').key, '');
});

test('without history access, first-run links fall back to five common sites', async () => {
  const links = await linksFromMostVisited();
  assert.equal(links.length, 5);
  assert.ok(links.every((link) => link.name && link.url.startsWith('https://')));
});

test('first-run links are the five most visited sites, one per site', async () => {
  const site = (title, url) => ({ title, url });
  globalThis.chrome = {
    topSites: {
      get: async () => [
        site('(3) YouTube', 'https://www.youtube.com/watch?v=abc'),
        site('GitHub: Let’s build from here', 'https://github.com/someone/project'),
        site('YouTube', 'https://www.youtube.com/'),
        site('cats - Google Search', 'https://www.google.com/search?q=cats'),
        site('Course Home - Learning Portal', 'https://lms.example.edu/d2l/home'),
        site('A very long page title that does not fit', 'https://notes.example.com/page'),
        site('Docs', 'https://docs.example.com/'),
        site('Extra', 'https://extra.example.com/'),
      ],
    },
  };
  try {
    const links = await linksFromMostVisited();
    assert.deepEqual(links.map((l) => l.name), ['YouTube', 'GitHub', 'Course Home', 'notes', 'Docs']);
    assert.deepEqual(links.map((l) => l.url).slice(0, 3), ['https://www.youtube.com/', 'https://github.com/', 'https://lms.example.edu/']);
    assert.equal(links[1].key, 'gh');
  } finally {
    delete globalThis.chrome;
  }
});

test('with little history, starter sites fill the remaining places', async () => {
  globalThis.chrome = {
    topSites: { get: async () => [{ title: 'Docs', url: 'https://docs.example.com/' }, { title: 'GitHub', url: 'https://github.com/' }] },
  };
  try {
    const links = await linksFromMostVisited();
    assert.deepEqual(links.map((l) => l.name), ['Docs', 'GitHub', 'YouTube', 'Gmail', 'Wikipedia']);
  } finally {
    delete globalThis.chrome;
  }
});

test('more links can be taken than the starting five', () => {
  const sites = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n) => ({ title: n, url: `https://${n}.example/` }));
  assert.equal(linksFromSites(sites).length, 5);
  assert.equal(linksFromSites(sites, 7).length, 7);
});
