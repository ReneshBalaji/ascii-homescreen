// Suggestions under the search box while typing in search mode: matching quick links,
// Google's suggestions and an "Ask <AI>" row.

import { escapeHtml } from './markdown.js';

const ENDPOINT = 'https://suggestqueries.google.com/complete/search?client=chrome&ie=utf-8&oe=utf-8&hl=en&q=';
const MAX_SUGGESTIONS = 6;
const MAX_LINKS = 2;
const TYPING_DELAY = 90;
const ICONS = { search: '⌕', link: '↗', ai: '✦' };

export class Suggest {
  // onPick(item) receives { type: 'search' | 'link' | 'ai', text, url? }
  constructor({ input, list, getMode, getLinks, getAiLabel, onPick }) {
    this.input = input;
    this.list = list;
    this.getMode = getMode;
    this.getLinks = getLinks;
    this.getAiLabel = getAiLabel;
    this.onPick = onPick;
    this.items = [];
    this.active = -1;      // highlighted row; -1 means none
    this.typed = '';       // what was actually typed, restored when arrowing back up
    this.cache = new Map();
    this.lastSuggestions = [];
    this.unavailable = false;

    input.addEventListener('input', () => this.update());
    input.addEventListener('focus', () => this.update());
    input.addEventListener('blur', () => setTimeout(() => this.close(), 120));
    input.addEventListener('keydown', (e) => this.onKey(e), { capture: true });

    list.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the box
    list.addEventListener('click', (e) => {
      const row = e.target.closest('[data-index]');
      if (row) this.pick(Number(row.dataset.index));
    });
    list.addEventListener('mousemove', (e) => {
      const row = e.target.closest('[data-index]');
      if (row && Number(row.dataset.index) !== this.active) this.highlight(Number(row.dataset.index), false);
    });
  }

  get isOpen() {
    return !this.list.hidden;
  }

  update() {
    this.typed = this.input.value;
    this.active = -1;
    const query = this.typed.trim();
    if (this.getMode() !== 'google' || !query || document.activeElement !== this.input) {
      this.close();
      return;
    }
    // show links and any cached results immediately, then fetch fresh suggestions
    this.render(query, this.cache.get(query.toLowerCase()));
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fetchSuggestions(query), TYPING_DELAY);
  }

  async fetchSuggestions(query) {
    const key = query.toLowerCase();
    if (this.cache.has(key)) {
      this.render(query, this.cache.get(key));
      return;
    }
    this.controller?.abort();
    this.controller = new AbortController();
    try {
      const res = await fetch(ENDPOINT + encodeURIComponent(query), { signal: this.controller.signal });
      const data = await res.json();
      const suggestions = (Array.isArray(data?.[1]) ? data[1] : []).filter((s) => typeof s === 'string').slice(0, MAX_SUGGESTIONS);
      this.cache.set(key, suggestions);
      this.unavailable = false;
      if (this.input.value.trim() === query) this.render(query, suggestions);
    } catch (error) {
      if (error.name === 'AbortError') return;
      // Online but blocked usually means the extension was updated without being reloaded,
      // so the browser hasn't granted access to the suggestion service yet.
      this.unavailable = navigator.onLine;
      if (this.input.value.trim() === query) this.render(query, []);
    }
  }

  render(query, suggestions = this.lastSuggestions) {
    this.lastSuggestions = suggestions;
    const lower = query.toLowerCase();

    const links = this.getLinks()
      .filter((l) => l.url && (l.name.toLowerCase().startsWith(lower) || l.key?.toLowerCase().startsWith(lower)))
      .slice(0, MAX_LINKS)
      .map((l) => ({ type: 'link', text: l.name, url: l.url }));
    const searches = suggestions.map((text) => ({ type: 'search', text }));
    if (!searches.some((s) => s.text.toLowerCase() === lower)) searches.unshift({ type: 'search', text: query });
    this.items = [...links, ...searches.slice(0, MAX_SUGGESTIONS), { type: 'ai', text: query }];

    const rows = this.items.map((item, i) => {
      let label;
      if (item.type === 'ai') label = `Ask ${escapeHtml(this.getAiLabel())}: <b>${escapeHtml(item.text)}</b>`;
      else if (item.type === 'link') label = `<b>${escapeHtml(item.text.toLowerCase())}</b><span class="sg-sub">${escapeHtml(hostOf(item.url))}</span>`;
      else label = boldCompletion(item.text, query);
      return `<div class="sg sg-${item.type}" role="option" data-index="${i}" aria-selected="${i === this.active}">` +
        `<span class="sg-icon">${ICONS[item.type]}</span><span class="sg-text">${label}</span></div>`;
    });
    if (this.unavailable) {
      rows.push('<div class="sg-hint">Search suggestions are unavailable. Reload the extension from the browser\'s extensions page once.</div>');
    }
    this.list.innerHTML = rows.join('');
    this.list.hidden = false;
    this.input.setAttribute('aria-expanded', 'true');
  }

  // Arrowing puts the highlighted suggestion in the box, like Google; going back above the
  // list restores what was typed.
  highlight(index, fillInput = true) {
    this.active = index;
    for (const row of this.list.children) row.setAttribute('aria-selected', String(Number(row.dataset.index) === index));
    if (!fillInput) return;
    const item = this.items[index];
    this.input.value = !item || item.type === 'ai' ? this.typed : item.text;
  }

  onKey(e) {
    if (!this.isOpen) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const count = this.items.length;
      let index = this.active + (e.key === 'ArrowDown' ? 1 : -1);
      if (index >= count) index = -1;
      if (index < -1) index = count - 1;
      this.highlight(index);
    } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && this.active >= 0) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.pick(this.active);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.input.value = this.typed;
      this.close();
    }
  }

  pick(index) {
    const item = this.items[index];
    if (!item) return;
    this.close();
    this.onPick(item);
  }

  close() {
    clearTimeout(this.timer);
    this.active = -1;
    if (this.list.hidden) return;
    this.list.hidden = true;
    this.list.innerHTML = '';
    this.input.setAttribute('aria-expanded', 'false');
  }
}

// Google style: the typed part stays normal and the completion is bold.
function boldCompletion(text, query) {
  if (text.toLowerCase().startsWith(query.toLowerCase()) && text.length > query.length) {
    return `${escapeHtml(text.slice(0, query.length))}<b>${escapeHtml(text.slice(query.length))}</b>`;
  }
  return escapeHtml(text);
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
