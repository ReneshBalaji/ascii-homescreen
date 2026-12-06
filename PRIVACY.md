# Privacy policy

*Ascii Homescreen, version 1.0. Last updated December 2026.*

Ascii Homescreen replaces the browser's new tab page. It has no account, no analytics, no ads and no server of its own. The developer does not receive any of your data.

## What is stored, and where

Everything is kept in your browser's extension storage on your own device:

- your settings (theme, style, name shown in the greeting, quick links)
- the AI API key you paste, if any
- the last speed test result

The conversation with the AI is kept only in memory and is gone when you close the tab. Uninstalling the extension removes all stored data.

## What is sent to other services

The extension contacts these services only to do what you ask:

| When | Sent to | What |
| --- | --- | --- |
| You type in the search box (search mode) | Google (`suggestqueries.google.com`) | The text typed so far, to get search suggestions |
| You search | Google (`google.com`) | Your search, opened as a normal page |
| You ask the AI | The provider of your key: Google Gemini, OpenAI, Anthropic, Groq, OpenRouter, xAI, Perplexity, DeepSeek or Mistral | Your questions, the conversation so far and your API key |
| You run the speed test | Cloudflare (`speed.cloudflare.com`) | Test traffic used to measure your connection |

Each of these services handles that data under its own privacy policy.

## Permissions

- **storage**: save your settings on your device
- **bookmarks**: on first run, read the first five sites on your favorites bar to fill the quick links. Favorites are never changed or sent anywhere.
- **host access** to the services listed above, so the page can contact them directly

## Contact

Questions or concerns: open an issue on the project's GitHub repository.
