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
    const index = this.messages.length - 1;
    this.log.insertAdjacentHTML('beforeend', this.messageHtml(index - 1, true) + this.messageHtml(index, true));
    this.show();
    this.stickToBottom(true);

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

    const typing = new Typewriter((text) => {
      body.innerHTML = `${renderMarkdown(text)}<span class="cursor"></span>`;
      this.stickToBottom();
    });

    try {
      for await (const chunk of streamChat(settings, history, controller.signal, (model) => (answer.model = model))) {
        answer.content += chunk;
        typing.update(answer.content);
      }
      await typing.finish();
      if (!answer.content) answer.content = '_(empty reply)_';
    } catch (error) {
      typing.cancel();
      if (error.name === 'AbortError') {
        answer.content += answer.content ? '\n\n_(stopped)_' : '_(stopped)_';
      } else {
        answer.error = true;
        answer.content = error instanceof AIError ? error.message : `Something went wrong: ${error.message}`;
        answer.settingsLink = Boolean(error.settings);
      }
    } finally {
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

  // `enter` animates a message that has just been added
  messageHtml(index, enter = false) {
    const m = this.messages[index];
    const cls = (name) => `${name}${enter ? ' enter' : ''}`;
    if (m.role === 'user') return `<div class="${cls('msg-user')}" data-index="${index}">${escapeHtml(m.content)}</div>`;

    const name = providerLabel(this.getSettings()).toLowerCase();
    const header = `✦ ${escapeHtml(name)}${m.model ? ` <span class="model">${escapeHtml(m.model)}</span>` : ''}`;
    if (m.error) {
      const link = m.settingsLink ? ' <a data-open-settings>open settings</a>' : '';
      return `<div class="${cls('msg-ai')}" data-index="${index}"><div class="who">${header}</div>` +
        `<div class="msg-error">${escapeHtml(m.content)}${link}</div></div>`;
    }
    const copyButton = m.content ? `<button type="button" class="text-btn" data-copy-answer="${index}">copy</button>` : '';
    return `<div class="${cls('msg-ai')}" data-index="${index}"><div class="who">${header}${copyButton}</div>` +
      `<div class="body">${renderMarkdown(m.content)}</div></div>`;
  }

  // keeps the newest text in view unless the user has scrolled up to read
  stickToBottom(force = false) {
    const log = this.log;
    if (force || log.scrollHeight - log.scrollTop - log.clientHeight < 160) log.scrollTop = log.scrollHeight;
  }
}

// Shows streamed text at a steady typing pace. Providers send text in bursts (sometimes a
// whole paragraph at once); this spreads each burst out so the answer flows in evenly. The
// pace follows how fast text is arriving and speeds up when it falls behind.
const MIN_PACE = 90;      // characters per second
const CATCH_UP = 1.2;     // seconds to work through a backlog while text is still arriving
const FINISH = 0.4;       // seconds to show what's left once the answer is complete

class Typewriter {
  constructor(paint) {
    this.paint = paint;
    this.text = '';
    this.shown = 0;
    this.frame = 0;
    this.complete = false;
  }

  update(text) {
    if (!this.text) this.startedAt = performance.now();
    this.text = text;
    if (!this.frame) {
      this.lastTick = performance.now();
      this.frame = requestAnimationFrame((now) => this.tick(now));
    }
  }

  tick(now) {
    this.frame = 0;
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;

    const backlog = this.text.length - this.shown;
    if (backlog > 0) {
      const elapsed = (now - this.startedAt) / 1000;
      const arriving = elapsed > 0.3 ? this.text.length / elapsed : 0;
      const pace = Math.max(MIN_PACE, arriving, backlog / (this.complete ? FINISH : CATCH_UP));
      this.shown = Math.min(this.text.length, this.shown + Math.max(1, pace * dt));
      this.paint(this.text.slice(0, Math.floor(this.shown)));
    }

    if (this.shown < this.text.length) this.frame = requestAnimationFrame((t) => this.tick(t));
    else if (this.complete) this.done?.();
  }

  // resolves once everything received has been shown
  finish() {
    this.complete = true;
    if (this.shown >= this.text.length) return Promise.resolve();
    return new Promise((resolve) => {
      this.done = resolve;
      if (!this.frame) this.update(this.text);
    });
  }

  cancel() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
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
