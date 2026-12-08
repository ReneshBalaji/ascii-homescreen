# Ascii Homescreen

A calm new tab page for Microsoft Edge (and other Chromium browsers) with an animated background drawn in pixel boxes, ASCII characters or a soft blur, a search box that can also chat with an AI, your favourite links and a built-in speed test.

![Koi theme in ASCII style](docs/preview.webp)

## Features

- **Animated background.** Pick a theme (butterfly, koi pond, swan lake, crab beach) and a style (pixel boxes, ASCII characters, or blur: the scene drawn smoothly at high resolution behind a soft blur); any theme works with any style, and the Detail slider sets how fine the grid is, or how strong the blur. It's drawn on the GPU, so it stays smooth at full screen. Butterflies, koi and swans move away from your cursor, and crabs scurry off when you click near them.
- **One box for search and AI.** Google search with live suggestions, or switch to AI mode with <kbd>Tab</kbd> and ask questions. The conversation opens upward like a chat app and stays until you close the tab.
- **Bring your own AI key.** Paste a key from Gemini, OpenAI, Claude, Groq, OpenRouter, Grok, Perplexity, DeepSeek or Mistral. The provider is detected from the key and the interface uses its name. Gemini and Groq offer free keys.
- **Quick links.** On first run they're your five most visited sites, the same ones the browser's own new tab shows; **use my most visited** in settings refreshes them later. Add your own until the top bar is full, with optional keywords (`yt` + <kbd>Enter</kbd>) and search shortcuts (`yt lofi`).
- **Speed test.** Download, upload, ping, jitter and lag under load, measured with Cloudflare's speed test servers, plus a gaming rating and a ping graph. It can also run once each time the browser starts.
- **A greeting that fits the time of day**, glass styling throughout and a settings panel that hides in the bottom-right corner.

## Install

**From the Microsoft Edge Add-ons store:** search for *Ascii Homescreen*.

**From source:**

1. Download or clone this repository.
2. Open `edge://extensions` (or `chrome://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the repository folder.
4. Open a new tab. If the browser asks whether to keep the new page, choose **Keep changes**.

To chat with an AI, move the mouse to the bottom-right corner, open **settings** and paste an API key.

## Keyboard

| Keys | Action |
| --- | --- |
| <kbd>Enter</kbd> | Search, or ask the AI in AI mode |
| <kbd>Tab</kbd> / <kbd>Shift</kbd>+<kbd>Tab</kbd> | Switch between search and AI mode |
| <kbd>Alt</kbd>+<kbd>1</kbd> / <kbd>Alt</kbd>+<kbd>2</kbd> | Jump to search / AI mode |
| <kbd>Ctrl</kbd>+<kbd>Enter</kbd> | Ask the AI from either mode |
| `ai …` or `ask …` | Ask the AI once |
| `s …` | Search once, even in AI mode |
| <kbd>↑</kbd> <kbd>↓</kbd> | Move through suggestions |
| <kbd>Esc</kbd> | Stop the answer, clear the box, then hide the conversation |
| <kbd>/</kbd>, <kbd>Ctrl</kbd>+<kbd>K</kbd> or just start typing | Focus the search box |

## Privacy

Everything is stored in your browser. There is no account, no analytics and no server of our own. Text is sent only to the service it's meant for: search suggestions to Google, AI questions to the provider of your key, and speed test traffic to Cloudflare. See [PRIVACY.md](PRIVACY.md).

## Development

There's no build step: the extension is plain HTML, CSS and JavaScript modules.

```sh
npm test                         # run the tests (Node 20 or later)
./scripts/package.ps1            # build dist/ascii-homescreen-<version>.zip for the store
```

```
newtab.html, styles.css    the page
js/main.js                 wires everything together
js/art/                    background engine, themes and styles
js/search.js, suggest.js   search box parsing and suggestions
js/ai.js, providers.js     AI chat and supported providers
js/chat-ui.js, markdown.js conversation panel
js/speedtest.js, speed-ui.js  speed test
js/links.js, captions.js   quick links and the greeting
js/settings.js, store.js   settings panel and storage
tests/                     unit tests (node --test)
```

## License

[MIT](LICENSE)
