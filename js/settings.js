// Settings drawer: keeps the form in sync with the settings object and saves changes.

import { THEMES, STYLES } from './art/engine.js';
import { listModels, pickDefault, currentProvider } from './ai.js';
import { providerFromKey } from './providers.js';
import { escapeHtml } from './markdown.js';

const $ = (id) => document.getElementById(id);
const SAVE_DELAY = 500;

const onOff = (value) => (value ? 'on' : 'off');

// colours a range input's track up to the thumb and shows its value as a percentage
function paintSlider(el) {
  if (el.type !== 'range') return;
  const share = Math.round(((el.value - el.min) / (el.max - el.min)) * 100);
  el.style.setProperty('--fill', `${share}%`);
  const readout = document.querySelector(`output[for="${el.id}"]`);
  if (readout) readout.textContent = `${share}%`;
}

export class SettingsPanel {
  constructor({ settings, onChange, onClearChat, canAddLink, getMostVisited, toast }) {
    this.settings = settings;
    this.onChange = onChange;
    this.canAddLink = canAddLink;
    this.getMostVisited = getMostVisited;
    this.toast = toast;
    this.drawer = $('settings');

    $('openSettings').addEventListener('click', () => this.open());
    $('closeSettings').addEventListener('click', () => this.close());
    $('clearChat').addEventListener('click', () => {
      onClearChat();
      toast('conversation cleared');
    });
    $('addLink').addEventListener('click', () => this.addLink());
    $('mostVisited').addEventListener('click', () => this.useMostVisited());
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen) {
        this.close();
        e.stopPropagation();
      }
    }, true);

    this.bindChoices('s-theme', THEMES, 'theme');
    this.bindChoices('s-style', STYLES, 'style');
    this.bindFields();
    this.bindLinks();
    this.bindDrawerButtons();
    this.renderModelOptions([]);
    this.showProvider();
  }

  get isOpen() {
    return !this.drawer.hidden;
  }

  open() {
    this.drawer.classList.remove('leaving');
    this.drawer.hidden = false;
  }

  // slides out first, then hides
  close() {
    if (!this.isOpen || this.drawer.classList.contains('leaving')) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.drawer.hidden = true;
      return;
    }
    this.drawer.classList.add('leaving');
    this.drawer.addEventListener('animationend', () => {
      if (!this.drawer.classList.contains('leaving')) return; // reopened meanwhile
      this.drawer.classList.remove('leaving');
      this.drawer.hidden = true;
    }, { once: true });
  }

  // Calls onChange right away (live preview) and again, debounced, to save.
  changed() {
    clearTimeout(this.saveTimer);
    this.onChange(this.settings, false);
    this.saveTimer = setTimeout(() => {
      this.onChange(this.settings, true);
      this.toast('saved');
    }, SAVE_DELAY);
  }

  // A row of buttons, one per option (used for theme and style).
  bindChoices(containerId, options, key) {
    const container = $(containerId);
    const render = () => {
      container.innerHTML = Object.values(options).map((option) =>
        `<button type="button" class="choice" role="radio" data-value="${option.id}" aria-checked="${option.id === this.settings[key]}">` +
        (option.swatch ? `<span class="swatch" style="background:${option.swatch}"></span>` : '') +
        `${escapeHtml(option.label)}</button>`).join('');
    };
    render();
    container.addEventListener('click', (e) => {
      const button = e.target.closest('[data-value]');
      if (!button || button.dataset.value === this.settings[key]) return;
      this.settings[key] = button.dataset.value;
      render();
      this.changed();
    });
  }

  bindFields() {
    const s = this.settings;
    const fields = [
      ['s-name', 'input', () => s.name, (v) => (s.name = v)],
      ['s-detail', 'input', () => s.detail, (v) => (s.detail = Number(v))],
      ['s-animation', 'change', () => s.animation, (v) => (s.animation = v)],
      ['s-livePing', 'change', () => onOff(s.livePing), (v) => (s.livePing = v === 'on')],
      ['s-speedOnStartup', 'change', () => onOff(s.speedOnStartup), (v) => (s.speedOnStartup = v === 'on')],
      ['s-ai-key', 'input', () => s.ai.key, (v) => this.setKey(v)],
      ['s-ai-prefer', 'change', () => s.ai.prefer, (v) => (s.ai.prefer = v)],
      ['s-ai-model', 'change', () => s.ai.model, (v) => (s.ai.model = v)],
      ['s-system', 'input', () => s.system, (v) => (s.system = v)],
    ];
    for (const [id, event, get, set] of fields) {
      const el = $(id);
      el.value = get();
      paintSlider(el);
      el.addEventListener(event, () => {
        set(el.value);
        paintSlider(el);
        this.changed();
      });
    }
  }

  bindDrawerButtons() {
    this.drawer.addEventListener('click', (e) => {
      const reveal = e.target.closest('[data-reveal]');
      if (reveal) {
        const field = $(reveal.dataset.reveal);
        field.type = field.type === 'password' ? 'text' : 'password';
        reveal.textContent = field.type === 'password' ? 'show' : 'hide';
      }
      if (e.target.closest('[data-load-models]')) this.loadModels();
    });
  }

  // ---------------------------------------------------------------- AI key and models

  // A new key may belong to another service, so the provider and model start over.
  setKey(value) {
    const key = value.trim();
    if (key === this.settings.ai.key) return;
    this.settings.ai.key = key;
    this.settings.ai.provider = providerFromKey(key);
    this.settings.ai.model = '';
    this.renderModelOptions([]);
    this.showProvider();
  }

  showProvider() {
    const provider = currentProvider(this.settings);
    const status = $('ai-status');
    status.className = 'note small';
    if (!this.settings.ai.key) status.textContent = 'Paste a key from any supported service.';
    else if (provider) status.textContent = `Detected: ${provider.label}.`;
    else status.textContent = 'Press "check key" to find out which service this key is for.';
  }

  renderModelOptions(models) {
    const select = $('s-ai-model');
    const current = this.settings.ai.model;
    const list = [...new Set([current, ...models].filter(Boolean))];
    select.innerHTML = '<option value="">auto (best model for this key)</option>' +
      list.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('');
    select.value = current || '';
  }

  async loadModels() {
    const status = $('ai-status');
    status.className = 'note small';
    status.textContent = 'checking key…';
    try {
      const models = await listModels(this.settings); // also works out the provider if needed
      this.renderModelOptions(models);
      const provider = currentProvider(this.settings);
      status.className = 'note small ok';
      status.textContent = `✓ ${provider.label} key works. ${models.length} models; auto starts with ${pickDefault(this.settings, models)}.`;
      this.changed();
    } catch (err) {
      status.className = 'note small err';
      status.textContent = err.message;
    }
  }

  // ---------------------------------------------------------------- quick links

  bindLinks() {
    const editor = $('linkEditor');
    editor.addEventListener('input', (e) => {
      const field = e.target.dataset.field;
      if (!field) return;
      this.settings.links[Number(e.target.dataset.index)][field] = e.target.value;
      this.changed();
    });
    editor.addEventListener('click', (e) => {
      const remove = e.target.closest('[data-remove]');
      if (!remove) return;
      this.settings.links.splice(Number(remove.dataset.remove), 1);
      this.renderLinks();
      this.changed();
    });
    this.renderLinks();
  }

  addLink() {
    if (!this.canAddLink()) {
      this.toast('the top bar is full. Remove a link to add another.');
      return;
    }
    this.settings.links.push({ name: 'new link', key: '', url: 'https://', search: '' });
    this.renderLinks();
    this.changed();
  }

  async useMostVisited() {
    this.settings.links = await this.getMostVisited();
    this.renderLinks();
    this.changed();
  }

  renderLinks() {
    const field = (i, name, placeholder, extraClass = '') =>
      `<input type="text" class="${extraClass}" data-index="${i}" data-field="${name}" placeholder="${placeholder}" ` +
      `value="${escapeHtml(this.settings.links[i][name] || '')}">`;
    $('linkEditor').innerHTML = this.settings.links.map((_, i) =>
      '<div class="link-edit">' +
      field(i, 'name', 'name') +
      field(i, 'key', 'keyword') +
      `<button type="button" class="text-btn remove" data-remove="${i}" title="Remove">✕</button>` +
      field(i, 'url', 'https://…', 'wide') +
      field(i, 'search', 'search URL with %s (optional)', 'wide') +
      '</div>').join('');
  }
}
