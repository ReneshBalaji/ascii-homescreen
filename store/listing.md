# Edge Add-ons listing

Text to paste into Microsoft Partner Center when submitting. Not part of the extension package.

## Package

`dist/ascii-homescreen-1.0.0.zip`, built with `./scripts/package.ps1`.

## Properties

- **Category:** Productivity
- **Privacy policy URL:** https://github.com/ReneshBalaji/ascii-homescreen/blob/main/PRIVACY.md
- **Website / support URL:** https://github.com/ReneshBalaji/ascii-homescreen
- **Mature content:** No

## Name

Ascii Homescreen

## Short description

A calm new tab with an animated pixel, ASCII or blurred background, Google search with suggestions, AI chat with your own key, quick links and a speed test.

## Description

Ascii Homescreen replaces the new tab page with a quiet, animated scene and one box that can search the web or answer questions.

**Animated background**
Choose a theme, butterflies, a koi pond, swans on a lily pond or crabs on a beach (click to scatter them), and draw it in glowing pixel boxes, classic ASCII characters or a soft high-resolution blur. Every theme works in every style, and the animation can be slowed down or turned off.

**Search and AI in one box**
Search Google with live suggestions, open sites by typing their address, or press Tab to switch to AI mode and ask anything. Answers stream in a conversation that opens above the box.

**Bring your own AI key**
Paste an API key from Google Gemini, OpenAI, Anthropic Claude, Groq, OpenRouter, xAI Grok, Perplexity, DeepSeek or Mistral. The provider is detected from the key automatically. Gemini and Groq both offer free keys.

**Quick links**
On first run the top bar shows the five sites you visit most, and one click in settings refreshes them. Add more until the bar is full, and give them keywords such as "yt" to open them from the search box.

**Speed test**
Measure download, upload, ping, jitter and lag under load, with a gaming rating and a live ping graph.

**Private by design**
No account, no analytics, no server of our own. Settings and your API key stay in your browser. Text is sent only to the service it's meant for: Google for search, your chosen AI provider for questions, and Cloudflare for the speed test.

Open source under the MIT license.

## Search terms

new tab, homescreen, ascii, pixel art, start page, ai chat, speed test

## Permission justifications

- **storage:** saves the user's settings, quick links and AI key on their device.
- **topSites:** reads the user's most visited sites on first run (and when they press "use my most visited") to fill the quick links. The list never leaves the device.
- **suggestqueries.google.com:** fetches search suggestions while the user types in search mode.
- **AI provider hosts** (generativelanguage.googleapis.com, api.openai.com, api.anthropic.com, api.groq.com, openrouter.ai, api.x.ai, api.perplexity.ai, api.deepseek.com, api.mistral.ai): sends the user's questions to the provider whose API key they entered. Only the provider matching that key is contacted.
- **Remote code:** none. All scripts are included in the package.

## Screenshots (1280 × 800)

1. `screenshot-1.png`: butterfly theme, pixel style
2. `screenshot-2.png`: koi theme, ASCII style
3. `screenshot-3.png`: koi theme, pixel style
4. `screenshot-4.png`: butterfly theme, ASCII style
