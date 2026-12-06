// Works out what a line typed into the search box means. No DOM access, so it's easy to test.
//
// parse() returns one of:
//   { type: 'none' }
//   { type: 'navigate', url }
//   { type: 'ai', text }

export const GOOGLE_SEARCH = 'https://www.google.com/search?q=';

const ASK_PREFIX = /^(?:ai|ask)\s+([\s\S]+)$/i;           // "ai why is the sky blue"
const SEARCH_PREFIX = /^s\s+([\s\S]+)$/i;                // "s weather" (even in AI mode)

// Things like "node.js" or "notes.txt" are searched rather than opened, so a bare
// name.tld is only treated as a site for common top-level domains.
const COMMON_TLDS = new Set((
  'com org net edu gov mil int io dev app ai co in me xyz info tech site gg tv us uk ' +
  'ly so to page link blog cloud store online ac it de fr jp ru cn ca au nl eu ch es se no pl br kr ' +
  'biz live news shop art design wiki one pro top club space fm im is ws'
).split(' '));

export function looksLikeUrl(text) {
  if (/\s/.test(text)) return false;
  if (/^https?:\/\//i.test(text)) return true;
  if (/^localhost(:\d+)?(\/.*)?$/i.test(text)) return true;
  if (/^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/.*)?$/.test(text)) return true;

  const match = text.match(/^([a-z0-9-]+\.)+([a-z]{2,})(:\d+)?([/?#].*)?$/i);
  if (!match) return false;
  const [, , tld, , path] = match;
  return COMMON_TLDS.has(tld.toLowerCase()) || Boolean(path) || /^www\./i.test(text);
}

export function toUrl(text) {
  if (/^https?:\/\//i.test(text)) return text;
  const local = /^(localhost|\d)/i.test(text);
  return `${local ? 'http' : 'https'}://${text}`;
}

const search = (query) => ({ type: 'navigate', url: GOOGLE_SEARCH + encodeURIComponent(query) });

export function parse(raw, { mode = 'google', links = [], askAI = false } = {}) {
  const text = (raw || '').trim();
  if (!text) return { type: 'none' };
  if (askAI) return { type: 'ai', text };

  const ask = text.match(ASK_PREFIX);
  if (ask) return { type: 'ai', text: ask[1].trim() };
  const forced = text.match(SEARCH_PREFIX);
  if (forced) return search(forced[1].trim());

  // quick-link keywords: "yt" opens the link, "yt lofi" searches it (if it has a search URL)
  const [first, ...rest] = text.split(/\s+/);
  const query = rest.join(' ');
  const link = links.find((l) => l.key && l.key.toLowerCase() === first.toLowerCase());
  if (link && !query) return { type: 'navigate', url: link.url };
  if (link?.search && query) return { type: 'navigate', url: link.search.replace('%s', encodeURIComponent(query)) };

  if (looksLikeUrl(text)) return { type: 'navigate', url: toUrl(text) };
  return mode === 'ai' ? { type: 'ai', text } : search(text);
}
