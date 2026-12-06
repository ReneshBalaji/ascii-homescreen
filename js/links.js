// Quick links in the top bar. On first run they're filled from the user's most visited sites
// (the same list the browser's own new tab uses); afterwards they're edited in Settings.

import { escapeHtml } from './markdown.js';

export const STARTING_COUNT = 5;
const NAME_LIMIT = 18;
const ESTIMATED_PILL_WIDTH = 110; // px, used to decide whether another link fits

// Names and shortcuts for well-known sites: type the keyword + Enter to open,
// or keyword + text to search.
const KNOWN_SITES = [
  { host: 'youtube.com', name: 'YouTube', key: 'yt', search: 'https://www.youtube.com/results?search_query=%s' },
  { host: 'github.com', name: 'GitHub', key: 'gh', search: 'https://github.com/search?q=%s' },
  { host: 'wikipedia.org', name: 'Wikipedia', key: 'wiki', search: 'https://en.wikipedia.org/w/index.php?search=%s' },
  { host: 'reddit.com', name: 'Reddit', key: 'reddit', search: 'https://www.reddit.com/search/?q=%s' },
  { host: 'chatgpt.com', name: 'ChatGPT', key: 'gpt', search: 'https://chatgpt.com/?q=%s' },
  { host: 'claude.ai', name: 'Claude', key: 'claude', search: '' },
  { host: 'mail.google.com', name: 'Gmail', key: 'mail', search: 'https://mail.google.com/mail/u/0/#search/%s' },
  { host: 'maps.google.com', name: 'Maps', key: 'maps', search: 'https://www.google.com/maps/search/%s' },
  { host: 'drive.google.com', name: 'Drive', key: 'drive', search: '' },
  { host: 'stackoverflow.com', name: 'Stack Overflow', key: 'so', search: 'https://stackoverflow.com/search?q=%s' },
  { host: 'x.com', name: 'X', key: 'x', search: 'https://x.com/search?q=%s' },
  { host: 'instagram.com', name: 'Instagram', key: 'ig', search: '' },
  { host: 'linkedin.com', name: 'LinkedIn', key: 'in', search: '' },
  { host: 'netflix.com', name: 'Netflix', key: 'nf', search: '' },
  { host: 'amazon.', name: 'Amazon', key: 'amz', search: '' },
];

// Search engines are left out: searching is what the box itself is for.
const SKIPPED_HOSTS = /^(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com)$/;

// Used while there's little or no browsing history (a brand new profile).
const STARTER_SITES = [
  'https://www.youtube.com/',
  'https://github.com/',
  'https://mail.google.com/',
  'https://www.wikipedia.org/',
  'https://maps.google.com/',
];

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function knownSite(host) {
  return KNOWN_SITES.find((site) => host === site.host || host.endsWith(`.${site.host}`) || host.startsWith(site.host));
}

// "(3) YouTube - Home" → "YouTube". Long or missing titles fall back to the site's name.
export function siteName(title, url) {
  const host = hostOf(url);
  const known = knownSite(host);
  if (known) return known.name;
  const first = (title || '').replace(/^\(\d+\)\s*/, '').split(/\s+[-–—|·]\s+|:\s+/)[0].trim();
  if (first && first.length <= NAME_LIMIT) return first;
  return host.split('.')[0];
}

export function makeLink(name, url) {
  const known = knownSite(hostOf(url));
  return { name, url, key: known?.key || '', search: known?.search || '' };
}

// One link per site, pointing at the site's front page, most visited first.
export function linksFromSites(sites, count = STARTING_COUNT) {
  const seen = new Set();
  const links = [];
  for (const { url, title } of sites) {
    if (!/^https?:/.test(url || '')) continue;
    const host = hostOf(url);
    if (!host || seen.has(host) || SKIPPED_HOSTS.test(host)) continue;
    seen.add(host);
    links.push(makeLink(siteName(title, url), `${new URL(url).origin}/`));
    if (links.length === count) break;
  }
  return links;
}

export async function linksFromMostVisited(count = STARTING_COUNT) {
  let visited = [];
  try {
    visited = await chrome.topSites.get();
  } catch {
    // not running as an extension, or the permission is missing
  }
  // With little history yet, the starter sites fill the remaining places.
  return linksFromSites([...visited, ...STARTER_SITES.map((url) => ({ url }))], count);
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
