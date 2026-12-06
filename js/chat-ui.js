// The conversation with the AI. It opens upward above the search box, which moves to the
// bottom of the page like a chat app. The conversation lives only in this tab's memory: it
// survives switching modes and is gone once the tab closes or navigates away.

import { renderMarkdown, escapeHtml } from './markdown.js';
import { streamChat, providerLabel, AIError } from './ai.js';

const $ = (id) => document.getElementById(id);

export class Chat {
  constructor({ getSettings, getMode, onOpenSettings, onBusyChange, animateLayout }) {
    this.getSettings = getSettings;
    this.getMode = getMode;
    this.onOpenSettings = onOpenSettings;
    this.onBusyChange = onBusyChange;
    this.animateLayout = animateLayout;
    this.messages = []; // { role: 'user' | 'assistant', content, model?, error? }
    this.controller = null;

    this.panel = $('chat');
    this.log = $('chatLog');
    this.showButton = $('showChat');

    $('newChat').addEventListener('click', () => this.clear());
    $('closeChat').addEventListener('click', () => this.hide());
    this.showButton.addEventListener('click', () => this.show());

    this.log.addEventListener('click', (e) => {
      const copyCode = e.target.closest('[data-copy-code]');
      if (copyCode) return copyText(copyCode.closest('.code').querySelector('code').textContent, copyCode);
      const copyAnswer = e.target.closest('[data-copy-answer]');
      if (copyAnswer) return copyText(this.messages[Number(copyAnswer.dataset.copyAnswer)]?.content || '', copyAnswer);
      if (e.target.closest('[data-open-settings]')) this.onOpenSettings();
    });
  }

  get busy() {
    return Boolean(this.controller);
  }

  get isOpen() {
    return !this.panel.hidden;
  }

  show() {
    if (this.messages.length && !this.isOpen) {
      this.animateLayout(() => {
        this.panel.hidden = false;
        document.body.classList.add('chatting');
      });
      this.log.scrollTop = this.log.scrollHeight;
    }
    this.updateShowButton();
  }

  hide() {
    if (this.isOpen) {
      this.animateLayout(() => {
        this.panel.hidden = true;
        document.body.classList.remove('chatting');
      });
    }
    this.updateShowButton();
  }

  // "show conversation" appears in AI mode when there's a hidden conversation
  updateShowButton() {
    const questions = this.messages.filter((m) => m.role === 'user').length;
    this.showButton.hidden = this.isOpen || !questions || this.getMode() !== 'ai';
    this.showButton.textContent = `show conversation (${questions})`;
  }

  clear() {
    this.stop();
    this.messages = [];
    this.renderAll();
    this.hide();
  }

  stop() {
    this.controller?.abort();
  }

  async ask(text) {
    if (this.busy) this.stop();
    const settings = this.getSettings();
    this.messages.push({ role: 'user', content: text });
    const answer = { role: 'assistant', content: '', model: settings.ai.model };
    this.messages.push(answer);
    this.renderAll();
    this.show();

    const index = this.messages.length - 1;
    const body = this.log.querySelector(`[data-index="${index}"] .body`);

    // leave out failed turns (the error and the question before it) so roles keep alternating
    const earlier = this.messages.slice(0, -1);
    const history = earlier
      .filter((m, i) => !m.error && !(m.role === 'user' && earlier[i + 1]?.error))
      .map(({ role, content }) => ({ role, content }));

    const controller = (this.controller = new AbortController());
    this.onBusyChange(true);

    // until the first words arrive, show how long it has been waiting
    body.innerHTML = '<span class="pending">thinking…</span><span class="cursor"></span>';
    const startedAt = Date.now();
    const waiting = setInterval(() => {
      const label = body.querySelector('.pending');
      if (label) label.textContent = `thinking… ${Math.round((Date.now() - startedAt) / 1000)}s`;
      else clearInterval(waiting);
    }, 1000);

    let frame = 0;
    const paint = () => {
      frame = 0;
      body.innerHTML = `${renderMarkdown(answer.content)}<span class="cursor"></span>`;
      this.stickToBottom();
    };

    try {
      for await (const chunk of streamChat(settings, history, controller.signal, (model) => (answer.model = model))) {
        answer.content += chunk;
        if (!frame) frame = requestAnimationFrame(paint);
      }
      if (!answer.content) answer.content = '_(empty reply)_';
    } catch (error) {
      if (error.name === 'AbortError') {
        answer.content += answer.content ? '\n\n_(stopped)_' : '_(stopped)_';
      } else {
        answer.error = true;
        answer.content = error instanceof AIError ? error.message : `Something went wrong: ${error.message}`;
        answer.settingsLink = Boolean(error.settings);
      }
    } finally {
      cancelAnimationFrame(frame);
      clearInterval(waiting);
      if (this.controller === controller) {
        this.controller = null;
        this.onBusyChange(false);
      }
      if (this.messages[index] === answer) { // still there (not cleared while answering)
        this.renderMessage(index);
        this.stickToBottom(true);
      }
    }
  }

  renderAll() {
    this.log.innerHTML = this.messages.map((_, i) => this.messageHtml(i)).join('');
  }

  renderMessage(index) {
    const current = this.log.querySelector(`[data-index="${index}"]`);
    if (current) current.outerHTML = this.messageHtml(index);
    else this.renderAll();
  }

  messageHtml(index) {
    const m = this.messages[index];
    if (m.role === 'user') return `<div class="msg-user" data-index="${index}">${escapeHtml(m.content)}</div>`;

    const name = providerLabel(this.getSettings()).toLowerCase();
    const header = `✦ ${escapeHtml(name)}${m.model ? ` <span class="model">${escapeHtml(m.model)}</span>` : ''}`;
    if (m.error) {
      const link = m.settingsLink ? ' <a data-open-settings>open settings</a>' : '';
      return `<div class="msg-ai" data-index="${index}"><div class="who">${header}</div>` +
        `<div class="msg-error">${escapeHtml(m.content)}${link}</div></div>`;
    }
    const copyButton = m.content ? `<button type="button" class="text-btn" data-copy-answer="${index}">copy</button>` : '';
    return `<div class="msg-ai" data-index="${index}"><div class="who">${header}${copyButton}</div>` +
      `<div class="body">${renderMarkdown(m.content)}</div></div>`;
  }

  // keeps the newest text in view unless the user has scrolled up to read
  stickToBottom(force = false) {
    const log = this.log;
    if (force || log.scrollHeight - log.scrollTop - log.clientHeight < 160) log.scrollTop = log.scrollHeight;
  }
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    const label = button.textContent;
    button.textContent = 'copied';
    setTimeout(() => (button.textContent = label), 1200);
  } catch {
    // clipboard blocked; nothing to do
  }
}
