// Markdown for the Help guides (public/docs/*.md), shared by the browser (help.js) and the server (src/prerender.js,
// which puts each guide's text in the page itself so search engines and AI assistants can read it without JavaScript).
// A small, safe subset: headings, lists, tables, code, callouts (> **Tip:** ...), links and /media pictures.
(function (root) {
'use strict';
// How a link to another guide (other.md) is written: /help/other on the public site, ?doc=other in the staff docs.
let opts = { docHref: (id) => `/help/${id}` };

const escHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const slugify = (s) =>
  s
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');

// ---------- Markdown ----------

function inline(text) {
  const codes = [];
  let s = escHtml(text).replace(/`([^`]+)`/g, (_, c) => {
    codes.push(c);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = s
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    // Allow images from the site's /media folder and from external or email content.
    .replace(/!\[([^\]]*)\]\(((?:\/media\/[\w.-]+|https?:\/\/[^\s)]+|data:image\/[^\s)]+))\)/g, '<img class="doc-img" src="$2" alt="$1" loading="lazy" referrerpolicy="no-referrer">')
    .replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
      const m = /^([\w-]+)\.md(#.*)?$/.exec(href);
      if (m) return `<a href="${opts.docHref(m[1])}${m[2] || ''}">${label}</a>`;
      if (href.startsWith('#')) return `<a href="${href}">${label}</a>`;
      return `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
    });
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}

function codeBlock(code) {
  return `<div class="code-wrap"><button class="btn sm copy-btn" type="button">Copy</button><pre><code>${escHtml(code)}</code></pre></div>`;
}

function callout(text) {
  const html = inline(text);
  const m = /^<b>(Tip|Note|Important|Warning):<\/b>\s*/i.exec(html);
  const label = m ? m[1] : 'Note';
  const kind = /tip/i.test(label) ? 'tip' : /important|warning/i.test(label) ? 'warn' : 'note';
  const body = m ? html.slice(m[0].length) : html;
  return `<div class="callout ${kind}"><p><span class="c-label">${label}:</span> ${body}</p></div>`;
}

function table(rows) {
  const cells = (r) =>
    r
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim());
  const align = cells(rows[1]).map((c) => (/^:-+:$/.test(c) ? 'center' : ''));
  const head = cells(rows[0]);
  const body = rows.slice(2).map(cells);
  const cls = (i) => (align[i] ? ` class="${align[i]}"` : '');
  return `<div class="table-wrap"><table><thead><tr>${head.map((h, i) => `<th${cls(i)}>${inline(h)}</th>`).join('')}</tr></thead><tbody>${body
    .map((r) => `<tr>${r.map((c, i) => `<td${cls(i)}>${inline(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
}

function render(md, o) {
  if (o) opts = { ...opts, ...o };
  const lines = md.replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  const isBlockStart = (l) => /^(#{1,4} |```|> |\||---\s*$|\s*([-*]|\d+\.) )/.test(l);
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    let m;
    if (line.startsWith('```')) {
      const code = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) code.push(lines[i++]);
      i++;
      out.push(codeBlock(code.join('\n')));
    } else if ((m = /^(#{1,4}) (.*)$/.exec(line))) {
      const level = m[1].length;
      const id = slugify(m[2]);
      const anchor = level === 2 || level === 3 ? `<a class="anchor" href="#${id}">#</a>` : '';
      out.push(`<h${level} id="${id}">${inline(m[2])}${anchor}</h${level}>`);
      i++;
    } else if (/^---\s*$/.test(line)) {
      out.push('<hr>');
      i++;
    } else if (line.startsWith('> ') || line === '>') {
      const quote = [];
      while (i < lines.length && (lines[i].startsWith('> ') || lines[i] === '>')) quote.push(lines[i++].replace(/^> ?/, ''));
      out.push(callout(quote.join(' ')));
    } else if (line.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      out.push(table(rows));
    } else if ((m = /^(\s*)([-*]|\d+\.) /.exec(line))) {
      const ordered = /\d/.test(m[2]);
      const items = [];
      let sawBlank = false;
      while (i < lines.length) {
        const l = lines[i];
        const im = /^\s*([-*]|\d+\.) (.*)$/.exec(l);
        if (im && /^\s{0,1}\S/.test(l)) {
          items.push({ text: [im[2]], blocks: [] });
          sawBlank = false;
          i++;
        } else if (
          l.trim() &&
          /^\s{2,}/.test(l) &&
          items.length &&
          !sawBlank &&
          !items[items.length - 1].blocks.length &&
          !/^\s*([-*]|\d+\.) |^\s*```|^\s*> |^\s*\|/.test(l)
        ) {
          items[items.length - 1].text.push(l.trim());
          i++;
        } else if (l.trim() && /^\s{2,}/.test(l) && items.length) {
          const block = [];
          while (i < lines.length && (lines[i].trim() === '' || /^\s{2,}/.test(lines[i]))) {
            if (lines[i].trim() === '' && !(lines[i + 1] && /^\s{2,}/.test(lines[i + 1]))) break;
            block.push(lines[i].replace(/^ {1,3}/, ''));
            i++;
          }
          items[items.length - 1].blocks.push(render(block.join('\n')));
        } else if (!l.trim() && lines[i + 1] && (/^\s*([-*]|\d+\.) /.test(lines[i + 1]) || /^\s{2,}\S/.test(lines[i + 1]))) {
          sawBlank = true;
          i++;
        } else if (l.trim() && !isBlockStart(l) && items.length) {
          items[items.length - 1].text.push(l.trim());
          i++;
        } else break;
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${items.map((it) => `<li>${inline(it.text.join(' '))}${it.blocks.join('')}</li>`).join('')}</${tag}>`);
    } else {
      const para = [];
      while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) para.push(lines[i++]);
      out.push(`<p>${inline(para.join(' '))}</p>`);
    }
  }
  return out.join('\n');
}


const api = { render, inline, escHtml, slugify };
if (typeof module === 'object' && module.exports) module.exports = api;
else root.TreeHostMarkdown = api;
})(typeof window !== 'undefined' ? window : globalThis);
