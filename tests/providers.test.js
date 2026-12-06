import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDERS, providerFromKey, detectProvider, chatModels } from '../js/providers.js';

test('recognises providers from the key format', () => {
  assert.equal(providerFromKey('AIzaSyExample'), 'gemini');
  assert.equal(providerFromKey('AQ.ExampleKey'), 'gemini');
  assert.equal(providerFromKey('sk-ant-api03-example'), 'anthropic');
  assert.equal(providerFromKey('sk-or-v1-example'), 'openrouter');
  assert.equal(providerFromKey('gsk_example'), 'groq');
  assert.equal(providerFromKey('xai-example'), 'xai');
  assert.equal(providerFromKey('pplx-example'), 'perplexity');
});

test('"sk-" keys are ambiguous until checked', () => {
  assert.equal(providerFromKey('sk-proj-example'), '');
});

test('detects an ambiguous key by asking each service', async () => {
  const fetchJson = async (url) => {
    if (url.startsWith('https://api.deepseek.com')) return { data: [{ id: 'deepseek-chat' }] };
    throw new Error('401');
  };
  assert.equal(await detectProvider('sk-example', fetchJson), 'deepseek');
});

test('Gemini ranks capable Flash models first, Lite first when faster', () => {
  const models = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3-flash-preview', 'gemini-2.5-pro'];
  const smart = PROVIDERS.gemini.rank(models, 'smart');
  assert.equal(smart[0], 'gemini-3.5-flash');
  assert.ok(!smart.includes('gemini-2.5-pro'));
  assert.equal(PROVIDERS.gemini.rank(models, 'fast')[0], 'gemini-3.5-flash-lite');
});

test('paid providers default to their cheaper models', () => {
  assert.equal(PROVIDERS.openai.rank(['gpt-5', 'gpt-5-mini', 'gpt-5-nano', 'o4-mini'], 'smart')[0], 'gpt-5-mini');
  assert.equal(PROVIDERS.openai.rank(['gpt-5', 'gpt-5-mini', 'gpt-5-nano'], 'fast')[0], 'gpt-5-nano');
  assert.match(PROVIDERS.anthropic.rank(['claude-opus-4-1', 'claude-sonnet-4-5', 'claude-haiku-4-5'], 'smart')[0], /sonnet/);
  assert.match(PROVIDERS.anthropic.rank(['claude-opus-4-1', 'claude-sonnet-4-5', 'claude-haiku-4-5'], 'fast')[0], /haiku/);
});

test('OpenRouter prefers free models', () => {
  assert.equal(PROVIDERS.openrouter.rank(['openai/gpt-5', 'meta-llama/llama-3.3-70b-instruct:free'])[0], 'meta-llama/llama-3.3-70b-instruct:free');
});

test('leaves out models that cannot chat', () => {
  assert.deepEqual(chatModels(['gpt-5-mini', 'whisper-1', 'text-embedding-3-small', 'gpt-4o-mini-tts']), ['gpt-5-mini']);
});

test('reads streamed text in each provider format', () => {
  assert.equal(PROVIDERS.openai.textOf({ choices: [{ delta: { content: 'hi' } }] }), 'hi');
  assert.equal(PROVIDERS.anthropic.textOf({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'hi' } }), 'hi');
  assert.equal(PROVIDERS.gemini.textOf({ candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: 'hi' }] } }] }), 'hi');
});
