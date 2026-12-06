// Small, safe markdown → HTML renderer for AI replies.
// Everything is HTML-escaped first; only the tags generated here are emitted.

export function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

export function renderMarkdown(src) {
  src = (src || '').replace(/\r/g, '');
  // close an unfinished code fence while streaming
  if (((src.match(/^\s*```/gm) || []).length) % 2) src += '\n```';

  const blocks = [];
  src = src.replace(/^[ \t]*```([\w+#.-]*)[^\n]*\n([\s\S]*?)^[ \t]*```[ \t]*$/gm, (_, lang, code) => {
    blocks.push(codeBlock(lang, code.replace(/\n$/, '')));
    return `\u0000${blocks.length - 1}\u0000`;
  });

  const lines = escapeHtml(src).split('\n');
  let out = '';
  let para = [];
  const flush = () => {
    if (para.length) out += `<p>${para.map(inline).join('<br>')}</p>`;
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;

    if ((m = line.match(/^\s*\u0000(\d+)\u0000\s*$/))) { flush(); out += blocks[+m[1]]; continue; }
    if (!line.trim()) { flush(); continue; }
    if ((m = line.match(/^(#{1,6})\s+(.*)$/))) { flush(); const n = Math.min(4, m[1].length + 1); out += `<h${n}>${inline(m[2])}</h${n}>`; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out += '<hr>'; continue; }

    if (/^&gt;/.test(line)) {
      flush();
      const q = [];
      while (i < lines.length && /^&gt;/.test(lines[i])) q.push(lines[i++].replace(/^&gt;\s?/, ''));
      i--;
      out += `<blockquote>${q.map(inline).join('<br>')}</blockquote>`;
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
      flush();
      const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => inline(c.trim()));
      let html = '<table><thead><tr>' + cells(line).map((c) => `<th>${c}</th>`).join('') + '</tr></thead><tbody>';
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        html += '<tr>' + cells(lines[i]).map((c) => `<td>${c}</td>`).join('') + '</tr>';
        i++;
      }
      i--;
      out += html + '</tbody></table>';
      continue;
    }

    if (LIST_RE.test(line)) {
      flush();
      const stack = [];
      let html = '';
      while (i < lines.length) {
        const l = lines[i];
        const lm = l.match(LIST_RE);
        if (lm) {
          const indent = lm[1].replace(/\t/g, '    ').length;
          const type = /\d/.test(lm[2]) ? 'ol' : 'ul';
          if (stack.length && indent <= stack[0].indent && type !== stack[0].type) break; // new list kind
          while (stack.length && indent < stack[stack.length - 1].indent) html += `</li></${stack.pop().type}>`;
          if (!stack.length || indent > stack[stack.length - 1].indent) {
            const start = type === 'ol' && parseInt(lm[2], 10) !== 1 ? ` start="${parseInt(lm[2], 10)}"` : '';
            html += `<${type}${start}>`;
            stack.push({ type, indent });
          } else {
            html += '</li>';
          }
          html += `<li>${inline(lm[3])}`;
          i++;
        } else if (!l.trim()) {
          // blank line: keep the list going only if the next non-blank line belongs to it
          let j = i + 1;
          while (j < lines.length && !lines[j].trim()) j++;
          if (j < lines.length && (LIST_RE.test(lines[j]) || /^\s{2,}\S/.test(lines[j]))) { i = j; continue; }
          break;
        } else if (/^\s{2,}\S/.test(l)) {
          html += `<br>${inline(l.trim())}`; // continuation of the current item
          i++;
        } else break;
      }
      while (stack.length) html += `</li></${stack.pop().type}>`;
      out += html;
      i--;
      continue;
    }

    para.push(line);
  }
  flush();
  return out;
}

function codeBlock(lang, code) {
  return `<div class="code"><div class="code-head"><span>${escapeHtml(lang || 'code')}</span>` +
    `<button type="button" class="text-btn" data-copy-code>copy</button></div>` +
    `<pre><code>${escapeHtml(code)}</code></pre></div>`;
}

// Inline formatting on already-escaped text.
function inline(s) {
  const keep = [];
  const hold = (html) => `\u0001${keep.push(html) - 1}\u0001`;
  s = s.replace(/`([^`]+)`/g, (_, c) => hold(`<code>${c}</code>`));
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => hold(`<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`));
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?'"])/g, (_, pre, u) => pre + hold(`<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`));
  s = s.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__(?=\S)([\s\S]*?\S)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^\w*])\*(?=\S)([^*]*?\S)\*(?!\w)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^\w])_(?=\S)([^_]*?\S)_(?!\w)/g, '$1<em>$2</em>');
  s = s.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
  return s.replace(/\u0001(\d+)\u0001/g, (_, n) => keep[+n]);
}
