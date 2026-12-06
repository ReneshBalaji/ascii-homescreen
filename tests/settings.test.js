import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// a tiny in-memory localStorage, enough for the settings store
const memory = new Map();
globalThis.localStorage = {
  getItem: (key) => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, String(value)),
};

const { loadSettings, DEFAULTS } = await import('../js/store.js');
const { makeLink, linksFromFavorites } = await import('../js/links.js');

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

test('well-known sites get a keyword and a search URL', () => {
  assert.deepEqual(makeLink('YouTube', 'https://www.youtube.com/'), {
    name: 'YouTube',
    url: 'https://www.youtube.com/',
    key: 'yt',
    search: 'https://www.youtube.com/results?search_query=%s',
  });
  assert.equal(makeLink('Blog', 'https://blog.example.com/').key, '');
});

test('without favorites access, first-run links fall back to five common sites', async () => {
  const links = await linksFromFavorites();
  assert.equal(links.length, 5);
  assert.ok(links.every((link) => link.name && link.url.startsWith('https://')));
});

test('first-run links come from the first five favorites', async () => {
  const favorite = (title, url) => ({ title, url });
  globalThis.chrome = {
    bookmarks: {
      getTree: async () => [{
        children: [{
          id: '1',
          folderType: 'bookmarks-bar',
          children: [
            favorite('GitHub - Where software is built', 'https://github.com/'),
            { title: 'Folder', children: [] },
            favorite('Docs', 'https://docs.example.com/'),
            favorite('One', 'https://one.example/'),
            favorite('Two', 'https://two.example/'),
            favorite('Three', 'https://three.example/'),
            favorite('Four', 'https://four.example/'),
          ],
        }],
      }],
    },
  };
  try {
    const links = await linksFromFavorites();
    assert.deepEqual(links.map((l) => l.name), ['GitHub', 'Docs', 'One', 'Two', 'Three']);
    assert.equal(links[0].key, 'gh');
  } finally {
    delete globalThis.chrome;
  }
});
