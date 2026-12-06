import { ArtEngine, THEMES, STYLES } from './art/engine.js';
import { loadSettings, saveSettings, firstTimeThisSession } from './store.js';
import { pickCaption, periodOf, withName } from './captions.js';
import { linksFromMostVisited, renderLinks, topBarHasRoom } from './links.js';
import { parse, GOOGLE_SEARCH } from './search.js';
import { Chat } from './chat-ui.js';
import { providerLabel } from './ai.js';
import { Suggest } from './suggest.js';
import { SettingsPanel } from './settings.js';
import { setupSpeedTest } from './speed-ui.js';
import { escapeHtml } from './markdown.js';

const $ = (id) => document.getElementById(id);
const input = $('q');

// The AI mode is named after the provider of the pasted key ("claude", "gemini", …).
const MODES = {
  google: { icon: '⌕', label: () => 'search', placeholder: () => 'Search the web or type a URL' },
  ai: { icon: '✦', label: () => providerLabel(settings).toLowerCase(), placeholder: () => `Ask ${providerLabel(settings)} anything` },
};
const MODE_ORDER = Object.keys(MODES);

let settings = await loadSettings();
if (!THEMES[settings.theme]) settings.theme = 'butterfly';
if (!STYLES[settings.style]) settings.style = 'pixel';
if (!settings.links) {
  settings.links = await linksFromMostVisited();
  saveSettings(settings);
}

// ---------------------------------------------------------------- background

const art = new ArtEngine({ art: $('art'), glow: $('glow'), soft: $('soft') });

function applyArt() {
  document.body.dataset.theme = settings.theme;
  art.configure({ theme: settings.theme, style: settings.style, detail: settings.detail, motion: settings.animation });
}

// ---------------------------------------------------------------- caption and date

let caption = pickCaption();
let captionPeriod = periodOf(new Date());

function tick() {
  const now = new Date();
  if (periodOf(now) !== captionPeriod) {
    captionPeriod = periodOf(now);
    caption = pickCaption(now);
  }
  $('caption').textContent = withName(caption, settings.name.trim());
  $('date').textContent = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }).toLowerCase();
}

// ---------------------------------------------------------------- search modes

function renderModes() {
  const mode = MODES[settings.mode];
  $('modeIcon').textContent = mode.icon;
  input.placeholder = mode.placeholder();
  $('modes').innerHTML = MODE_ORDER.map((id) =>
    `<button type="button" class="mode" role="tab" data-mode="${id}" aria-selected="${id === settings.mode}">` +
    `${MODES[id].icon} ${escapeHtml(MODES[id].label())}</button>`).join('');
}

// Search mode hides the conversation (it's kept in memory); AI mode brings it back.
function setMode(mode) {
  settings.mode = mode;
  renderModes();
  saveSettings(settings);
  if (mode === 'ai') chat.show();
  else chat.hide();
  suggest.close();
}

function cycleMode(direction) {
  const i = MODE_ORDER.indexOf(settings.mode);
  setMode(MODE_ORDER[(i + direction + MODE_ORDER.length) % MODE_ORDER.length]);
}

// Slides the search box between its centred position and the bottom position it takes
// while chatting: measure before and after the change, then animate the difference.
function animateLayout(change) {
  const form = $('searchForm');
  const before = form.getBoundingClientRect().top;
  change();
  const offset = before - form.getBoundingClientRect().top;
  if (Math.abs(offset) > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    form.animate([{ transform: `translateY(${offset}px)` }, { transform: 'none' }], { duration: 460, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  }
}

$('modes').addEventListener('click', (e) => {
  const button = e.target.closest('[data-mode]');
  if (!button) return;
  setMode(button.dataset.mode);
  button.blur(); // keep the search box in its clear (unfocused) look
});
$('modeIcon').addEventListener('click', () => cycleMode(1));

// ---------------------------------------------------------------- chat and suggestions

const chat = new Chat({
  getSettings: () => settings,
  getMode: () => settings.mode,
  animateLayout,
  onOpenSettings: () => settingsPanel.open(),
  onBusyChange: (busy) => {
    $('stopBtn').hidden = !busy;
    document.querySelector('.enter-hint').hidden = busy;
  },
});
$('stopBtn').addEventListener('click', () => {
  chat.stop();
  input.focus();
});

const suggest = new Suggest({
  input,
  list: $('suggest'),
  getMode: () => settings.mode,
  getLinks: () => settings.links,
  getAiLabel: () => providerLabel(settings),
  onPick: (item) => {
    if (item.type === 'link') location.href = item.url;
    else if (item.type === 'ai') {
      input.value = '';
      chat.ask(item.text);
    } else location.href = GOOGLE_SEARCH + encodeURIComponent(item.text);
  },
});

function submit(askAI) {
  suggest.close();
  const result = parse(input.value, { mode: settings.mode, links: settings.links, askAI });
  if (result.type === 'navigate') {
    location.href = result.url;
  } else if (result.type === 'ai') {
    input.value = '';
    chat.ask(result.text);
  }
}

$('searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  submit(false);
});

input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    submit(true);
  } else if (e.key === 'Tab') {
    e.preventDefault();
    cycleMode(e.shiftKey ? -1 : 1);
  } else if (e.key === 'Escape') {
    if (chat.busy) chat.stop();
    else if (input.value) input.value = '';
    else if (chat.isOpen) chat.hide();
    else input.blur();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.altKey && (e.key === '1' || e.key === '2')) {
    e.preventDefault();
    setMode(MODE_ORDER[Number(e.key) - 1]);
    input.focus();
    return;
  }

  const target = e.target;
  const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
  if (typing) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
    e.preventDefault(); // nothing on the page itself is meant to be selected
    return;
  }
  if (settingsPanel.isOpen) return;

  if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
    e.preventDefault();
    input.focus();
  } else if (e.key === 'Escape' && chat.isOpen) {
    chat.hide();
  } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    input.focus(); // start typing anywhere
  }
});

// ---------------------------------------------------------------- settings

let toastTimer;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1400);
}

let speedTest;
let applied = {};

const settingsPanel = new SettingsPanel({
  settings,
  toast,
  canAddLink: () => topBarHasRoom(document.querySelector('.topbar')),
  getMostVisited: linksFromMostVisited,
  onClearChat: () => chat.clear(),
  onChange: (next, persist) => {
    settings = next;
    const artChanged = ['theme', 'style', 'detail', 'animation'].some((key) => applied[key] !== settings[key]);
    if (artChanged) {
      applyArt();
      applied = { ...settings };
    }
    speedTest.setLive(settings.livePing);
    renderModes();
    renderLinks($('links'), settings.links);
    tick();
    if (persist) saveSettings(settings);
  },
});

// ---------------------------------------------------------------- start

applyArt();
applied = { ...settings };
renderModes();
renderLinks($('links'), settings.links);
tick();
setInterval(tick, 15000);

speedTest = setupSpeedTest({ livePing: () => settings.livePing });
if (settings.speedOnStartup && (await firstTimeThisSession('startupSpeedTest'))) speedTest.runInBackground();
