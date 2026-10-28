'use strict';
// Server-side text for the pages whose content used to arrive only through JavaScript: blog posts and the blog index,
// the weekly updates, and the help guides. Search engines rank what's in the HTML they get first, and AI assistants
// (ChatGPT, Claude, Perplexity) don't run JavaScript at all, so without this they saw "Loading...".
// The browser scripts (blog.js, updates.js, help.js) render the same markup; they leave a page alone when it
// arrives with data-ssr (blog, updates) and redraw help guides with the same renderer.
const fs = require('fs');
const path = require('path');
const markdown = require('../public/markdown.js');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtDate = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
};

// ----- blog (the same markup as public/blog.js) -----

/** One body block. Post blocks arrive pre-escaped (the server's md() escapes, then adds the few allowed tags). */
function blogBlock(b) {
  if (b.h2) return `<h2>${b.h2}</h2>`;
  if (b.p) return `<p>${b.p}</p>`;
  if (b.list) return `<ul>${b.list.map((li) => `<li>${li}</li>`).join('')}</ul>`;
  if (b.table) return `<table><thead><tr>${b.table.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${b.table.rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  if (b.cta) return `<div class="b-cta"><p>${b.cta.text}</p><div class="row"><a class="b-primary" href="/pricing">${esc(b.cta.primary)}</a><a class="b-demo" href="/servers" target="_blank" rel="noopener">${esc(b.cta.demo)}</a></div></div>`;
  return '';
}

/** A post, with its escaped body (publicBlogPost in server.js) and the other posts to link to. */
function blogPostHtml(p, others = []) {
  const more = others.filter((o) => o.slug !== p.slug).slice(0, 4);
  return `
          <nav class="b-crumb" aria-label="Breadcrumb"><a href="/">Tree Host</a> · <a href="/blog">Blog</a> · ${esc(p.title)}</nav>
          <span class="b-pill">Tree Host</span>
          <h1>${esc(p.title)}</h1>
          <div class="b-meta">Updated <time datetime="${esc(p.updated)}">${fmtDate(p.updated)}</time> · by the Tree Host team</div>
          ${p.body.map(blogBlock).join('')}
          ${more.length ? `<h2>More guides</h2><ul>${more.map((o) => `<li><a href="/blog/${esc(o.slug)}">${esc(o.title)}</a></li>`).join('')}</ul>` : ''}
          <a class="b-back" href="/blog">← More guides</a>`;
}

function blogListHtml(posts) {
  return `
          <div class="page-hero" style="padding:34px 0 10px"><div><span class="eyebrow">Blog</span>
          <h1 style="font-size:32px;margin:6px 0 8px">Guides for Minecraft server owners</h1>
          <p style="color:var(--muted);margin:0">RAM sizing, hosting comparisons and the setups that work. Written by the people running Tree Host.</p></div></div>
          <div class="b-strip"><span><b>Written by the team running the hosting.</b> Every guide ends with what it costs and how pre-launch payments are protected.</span></div>
          ${posts.map((p) => `<a class="b-card" href="/blog/${esc(p.slug)}">
            <h2>${esc(p.title)}</h2><p>${esc(p.description)}</p>
            <div class="b-meta">Updated ${fmtDate(p.updated)}</div></a>`).join('')}`;
}

/** Puts rendered content into the blog shell's #b-body (and marks it, so blog.js doesn't fetch it again). */
function intoBlogShell(html, inner, post) {
  return html.replace('<div id="b-body" class="b-list"><div class="loading">Loading…</div></div>',
    `<main id="b-body" class="${post ? 'b-post' : 'b-list'}" data-ssr="1">${post ? `<article>${inner}</article>` : inner}</main>`);
}

// ----- weekly updates (the same markup as public/updates.js) -----

const NAMES = { added: 'Added', changed: 'Changed', fixed: 'Fixed', removed: 'Removed' };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const who = (people) => `<div class="u-who">${(people || []).map((p) => `<span class="u-person">${esc(p.name)}: ${plural(p.count, 'update')}</span>`).join('')}</div>`;

function weekListHtml(weeks) {
  return `
      <div class="page-hero" style="padding:34px 0 16px"><div><span class="eyebrow">Updates</span>
      <h1 style="font-size:32px;margin:6px 0 8px">What changed each week</h1>
      <p style="color:var(--muted);margin:0">Everything we added, changed, fixed and removed, and who did it. A new post goes up when each week ends.</p></div></div>
      ${weeks.map((w) => `<a class="u-card" href="/updates/${esc(w.slug)}">
        <span class="u-range">${esc(w.range)}</span>
        <h2>${esc(w.title)}</h2>
        <p>${esc(w.summary)}</p>
        <div class="u-counts">${Object.keys(NAMES).filter((k) => w.counts && w.counts[k]).map((k) => `<span><b>${w.counts[k]}</b> ${NAMES[k].toLowerCase()}</span>`).join('')}</div>
        ${who(w.people)}
      </a>`).join('')}`;
}

function weekHtml(w) {
  return `
      <nav class="u-crumb" aria-label="Breadcrumb"><a href="/updates">Updates</a> · ${esc(w.range)}</nav>
      <h1>${esc(w.title)}</h1>
      <p class="u-lead">${esc(w.summary)}</p>
      ${who(w.people)}
      ${(w.sections || []).map((s) => `<h2>${esc(NAMES[s.id])} <span class="u-n">${s.items.length}</span></h2>
        <ul class="u-items">${s.items.map((i) => `<li><span>${esc(i.text)}</span><span class="u-by">${esc(i.by)}</span></li>`).join('')}</ul>`).join('')}
      <div class="u-nav">
        ${w.newer ? `<a class="u-back" href="/updates/${esc(w.newer)}">← Newer week</a>` : '<span></span>'}
        ${w.older ? `<a class="u-back" href="/updates/${esc(w.older)}">Older week →</a>` : '<span></span>'}
      </div>`;
}

function intoUpdatesShell(html, inner, week) {
  return html.replace('<main id="u-body" class="u-wrap"><div class="loading">Loading…</div></main>',
    `<main id="u-body" class="u-wrap${week ? ' u-post' : ''}" data-ssr="1">${inner}</main>`);
}

// ----- help guides -----

const DOCS_DIR = path.join(__dirname, '..', 'public', 'docs');
const docCache = new Map(); // id -> { mtime, md }

/** A public guide's Markdown (public/docs/<id>.md), re-read when the file changes. null when there's none. */
function docMarkdown(id) {
  if (!/^[\w-]+$/.test(id)) return null;
  const file = path.join(DOCS_DIR, `${id}.md`);
  try {
    const st = fs.statSync(file);
    const hit = docCache.get(id);
    if (hit && hit.mtime === st.mtimeMs) return hit.md;
    const md = fs.readFileSync(file, 'utf8');
    docCache.set(id, { mtime: st.mtimeMs, md });
    return md;
  } catch {
    return null;
  }
}

/** The guide's text for the page, plus every guide as plain links (the menu help.js draws, readable without it). */
function helpHtml(html, id, docs) {
  const md = docMarkdown(id);
  if (!md) return html;
  const body = markdown.render(md, { docHref: (d) => `/help/${d}` });
  const nav = docs.map(([d, title]) => `<a class="doc${d === id ? ' active' : ''}" href="/help/${d}">${esc(title)}</a>`).join('');
  return html
    .replace('<article id="doc">Loading...</article>', `<article id="doc" data-ssr="${esc(id)}">${body}</article>`)
    .replace('<div id="nav-links"></div>', `<div id="nav-links">${nav}</div>`);
}

/** A guide as plain text for llms-full.txt (the Markdown is already readable). */
function helpText(id) {
  return docMarkdown(id);
}

module.exports = { blogPostHtml, blogListHtml, intoBlogShell, weekHtml, weekListHtml, intoUpdatesShell, helpHtml, helpText, fmtDate };
