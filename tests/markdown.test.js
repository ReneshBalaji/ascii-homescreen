import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../js/markdown.js';

test('escapes HTML', () => {
  const html = renderMarkdown('<script>alert(1)</script>');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('renders inline formatting', () => {
  const html = renderMarkdown('**bold**, *italic* and `code`');
  assert.ok(html.includes('<strong>bold</strong>'));
  assert.ok(html.includes('<em>italic</em>'));
  assert.ok(html.includes('<code>code</code>'));
});

test('renders nested and separate lists', () => {
  const html = renderMarkdown('- a\n- b\n  - nested\n- c\n\n1. one\n2. two');
  assert.ok(html.includes('<ul><li>a</li><li>b<ul><li>nested</li></ul></li><li>c</li></ul>'));
  assert.ok(html.includes('<ol><li>one</li><li>two</li></ol>'));
});

test('renders code blocks, closing one that is still streaming', () => {
  assert.ok(renderMarkdown('```js\nconst a = 1 < 2;\n```').includes('const a = 1 &lt; 2;'));
  assert.ok(renderMarkdown('text\n```py\nprint(1)').includes('<pre><code>print(1)</code></pre>'));
});

test('renders tables and links', () => {
  const html = renderMarkdown('| a | b |\n|---|---|\n| 1 | 2 |\n\nsee https://example.com/x.');
  assert.ok(html.includes('<table>'));
  assert.ok(html.includes('<a href="https://example.com/x"'));
});
