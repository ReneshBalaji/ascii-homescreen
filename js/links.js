// Quick links in the top bar. On first run they're filled from the user's favorites bar
// (the first five); afterwards they're edited in Settings.

import { escapeHtml } from './markdown.js';

const FIRST_RUN_COUNT = 5;
const NAME_LIMIT = 18;
const ESTIMATED_PILL_WIDTH = 110; // px, used to decide whether another link fits

// Shortcuts for well-known sites: type the keyword + Enter to open, or keyword + text to search.
const KNOWN_SITES = [
  { host: 'youtube.com', key: 'yt', search: 'https://www.youtube.com/results?search_query=%s' },
  { host: 'github.com', key: 'gh', search: 'https://github.com/search?q=%s' },
  { host: 'wikipedia.org', key: 'wiki', search: 'https://en.wikipedia.org/w/index.php?search=%s' },
  { host: 'reddit.com', key: 'reddit', search: 'https://www.reddit.com/search/?q=%s' },
  { host: 'amazon.', key: 'amz', search: '' },
  { host: 'chatgpt.com', key: 'gpt', search: 'https://chatgpt.com/?q=%s' },
  { host: 'mail.google.com', key: 'mail', search: 'https://mail.google.com/mail/u/0/#search/%s' },
  { host: 'maps.google.com', key: 'maps', search: 'https://www.google.com/maps/search/%s' },
];

// Used only when the favorites bar is empty or can't be read.
const FALLBACK_LINKS = [
  { name: 'YouTube', url: 'https://www.youtube.com/' },
  { name: 'GitHub', url: 'https://github.com/' },
  { name: 'Gmail', url: 'https://mail.google.com/' },
  { name: 'Wikipedia', url: 'https://www.wikipedia.org/' },
  { name: 'Maps', url: 'https://maps.google.com/' },
];

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// "YouTube - Home" → "YouTube"; falls back to the site name when there's no title.
function shortName(title, url) {
  const first = (title || '').split(/\s+[-–|·:]\s+/)[0].trim();
  const name = first || hostOf(url).split('.')[0];
  return name.length > NAME_LIMIT ? `${name.slice(0, NAME_LIMIT - 1)}…` : name;
}

export function makeLink(name, url) {
  const host = hostOf(url);
  const known = KNOWN_SITES.find((site) => host === site.host || host.endsWith(`.${site.host}`) || host.startsWith(site.host));
  return { name, url, key: known?.key || '', search: known?.search || '' };
}

function favoritesBar(tree) {
  const roots = tree[0]?.children || [];
  return roots.find((node) => node.folderType === 'bookmarks-bar') || roots.find((node) => node.id === '1') || roots[0];
}

export async function linksFromFavorites() {
  try {
    if (typeof chrome === 'undefined' || !chrome.bookmarks) throw new Error('no bookmarks access');
    const bar = favoritesBar(await chrome.bookmarks.getTree());
    const sites = (bar?.children || []).filter((node) => node.url && /^https?:/.test(node.url));
    if (!sites.length) throw new Error('favorites bar is empty');
    return sites.slice(0, FIRST_RUN_COUNT).map((node) => makeLink(shortName(node.title, node.url), node.url));
  } catch {
    return FALLBACK_LINKS.map((link) => makeLink(link.name, link.url));
  }
}

export function renderLinks(container, links) {
  container.innerHTML = links
    .filter((link) => link.url)
    .map((link) => {
      const hint = link.key ? ` (or type ${link.key} + Enter)` : '';
      return `<a class="link" href="${escapeHtml(link.url)}" title="${escapeHtml(link.name + hint)}">${escapeHtml(link.name)}</a>`;
    })
    .join('');
}

// Whether the top bar has room for one more link.
export function topBarHasRoom(topBar) {
  const used = [...topBar.children].reduce((sum, el) => sum + el.getBoundingClientRect().width, 0);
  const gaps = 24 * topBar.children.length;
  return used + gaps + ESTIMATED_PILL_WIDTH < topBar.clientWidth - 40;
}
