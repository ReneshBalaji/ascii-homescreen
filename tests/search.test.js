import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, looksLikeUrl, GOOGLE_SEARCH } from '../js/search.js';

const links = [
  { name: 'YouTube', key: 'yt', url: 'https://www.youtube.com/', search: 'https://www.youtube.com/results?search_query=%s' },
  { name: 'Docs', key: 'docs', url: 'https://docs.example.com/', search: '' },
];

test('searches Google in search mode', () => {
  assert.deepEqual(parse('hello world', { links }), { type: 'navigate', url: `${GOOGLE_SEARCH}hello%20world` });
});

test('asks the AI in AI mode', () => {
  assert.deepEqual(parse('hello world', { mode: 'ai', links }), { type: 'ai', text: 'hello world' });
});

test('prefixes override the mode', () => {
  assert.deepEqual(parse('ai what is dp', { links }), { type: 'ai', text: 'what is dp' });
  assert.deepEqual(parse('ask what is dp', { links }), { type: 'ai', text: 'what is dp' });
  assert.deepEqual(parse('s cats', { mode: 'ai', links }), { type: 'navigate', url: `${GOOGLE_SEARCH}cats` });
});

test('Ctrl+Enter always asks the AI', () => {
  assert.deepEqual(parse('hello', { links, askAI: true }), { type: 'ai', text: 'hello' });
});

test('quick link keywords open or search the link', () => {
  assert.deepEqual(parse('yt', { links }), { type: 'navigate', url: 'https://www.youtube.com/' });
  assert.deepEqual(parse('YT lofi beats', { links }), {
    type: 'navigate',
    url: 'https://www.youtube.com/results?search_query=lofi%20beats',
  });
  assert.deepEqual(parse('docs', { mode: 'ai', links }), { type: 'navigate', url: 'https://docs.example.com/' });
});

test('a keyword with text but no search URL falls back to a normal search', () => {
  assert.deepEqual(parse('docs setup guide', { links }), { type: 'navigate', url: `${GOOGLE_SEARCH}docs%20setup%20guide` });
});

test('addresses are opened directly', () => {
  assert.deepEqual(parse('github.com/torvalds', { links }), { type: 'navigate', url: 'https://github.com/torvalds' });
  assert.deepEqual(parse('example.com', { mode: 'ai', links }), { type: 'navigate', url: 'https://example.com' });
  assert.deepEqual(parse('localhost:3000', { links }), { type: 'navigate', url: 'http://localhost:3000' });
});

test('file-like words are searched, not opened', () => {
  assert.equal(looksLikeUrl('node.js'), false);
  assert.equal(looksLikeUrl('notes.txt'), false);
  assert.equal(looksLikeUrl('www.example.xyz'), true);
});

test('empty input does nothing', () => {
  assert.deepEqual(parse('   ', { links }), { type: 'none' });
});
