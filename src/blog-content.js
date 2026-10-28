'use strict';
// Blog posts kept as files: content/blog/<slug>.json, one post per file (the daily blog agent adds them by pull
// request; people can too). They join the built-in posts in src/blog.js. Same shape as a built-in post:
//   { slug, title, description, keywords: [...], published, updated, faq: [{ q, a }], body: [blocks] }
// Blocks: { h2 } | { p } | { list: [...] } | { table: { head, rows } } | { cta: { text, primary, demo } }.
// Text may use **bold**, `code` and links to the site's own pages: [text](/blog/other-post), [text](/help/billing).
//
// seoProblems() is the bar a new post has to clear (tools/check-blog-post.js runs it, and the tests): a title that
// fits in Google's results, a description that fits under it, a direct answer first (what AI assistants quote), real
// length, headings, an FAQ, links to other guides and to the money pages, and every link pointing at a real page.
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'content', 'blog');
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LINK_RE = /\[([^\]]+)\]\(([^)\s]+)\)/g;

const textOfBlock = (b) => (b.h2 ? b.h2 : b.p ? b.p : b.list ? b.list.join(' ') : b.table ? [...(b.table.head || []), ...(b.table.rows || []).flat()].join(' ') : b.cta ? b.cta.text : '');
const words = (s) => String(s || '').replace(LINK_RE, '$1').replace(/[*`]/g, '').split(/\s+/).filter(Boolean).length;

/** The shape a post must have to be shown at all (the loader skips a file that fails). Returns a list of problems. */
function shapeProblems(p) {
  const out = [];
  if (!p || typeof p !== 'object') return ['not a JSON object'];
  if (!SLUG_RE.test(p.slug || '') || p.slug.length < 3 || p.slug.length > 80) out.push('slug: lowercase words joined by dashes, 3-80 characters');
  for (const k of ['title', 'description']) if (typeof p[k] !== 'string' || !p[k].trim()) out.push(`${k}: required`);
  for (const k of ['published', 'updated']) if (!DATE_RE.test(p[k] || '')) out.push(`${k}: a date like 2026-11-05`);
  if (!Array.isArray(p.keywords)) out.push('keywords: a list');
  if (!Array.isArray(p.faq) || p.faq.some((f) => !f || typeof f.q !== 'string' || typeof f.a !== 'string')) out.push('faq: a list of { q, a }');
  if (!Array.isArray(p.body) || !p.body.length) out.push('body: a list of blocks');
  else {
    p.body.forEach((b, i) => {
      const ok = b && (typeof b.h2 === 'string' || typeof b.p === 'string'
        || (Array.isArray(b.list) && b.list.every((x) => typeof x === 'string'))
        || (b.table && Array.isArray(b.table.head) && Array.isArray(b.table.rows) && b.table.rows.every(Array.isArray))
        || (b.cta && typeof b.cta.text === 'string'));
      if (!ok) out.push(`body[${i}]: not a known block (h2, p, list, table, cta)`);
    });
  }
  return out;
}

/**
 * The SEO bar for a new post. known: { posts: [{ slug, title }], pages: ['/pricing', ...], docs: ['billing', ...] }.
 * Returns a list of problems (empty: good to publish).
 */
function seoProblems(p, known = {}) {
  const out = shapeProblems(p);
  if (out.length) return out;
  const posts = (known.posts || []).filter((x) => x.slug !== p.slug);
  const t = p.title.length;
  if (t < 30 || t > 65) out.push(`title: ${t} characters; keep it 30-65 so Google shows it whole`);
  const d = p.description.length;
  if (d < 110 || d > 160) out.push(`description: ${d} characters; keep it 110-160 (the line under the title in Google)`);
  if (posts.some((x) => x.slug === p.slug)) out.push(`slug: "${p.slug}" is already a post`);
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  if (posts.some((x) => norm(x.title) === norm(p.title))) out.push('title: another post already has this title');
  if (p.keywords.length < 3 || p.keywords.length > 10) out.push('keywords: 3-10 search phrases');
  const main = String(p.keywords[0] || '').toLowerCase();
  const mainWords = main.split(/\s+/).filter((w) => w.length > 3);
  const inTitle = mainWords.filter((w) => p.title.toLowerCase().includes(w)).length;
  if (mainWords.length && inTitle < Math.ceil(mainWords.length * 0.6)) out.push(`title: should contain the main search phrase ("${main}")`);
  if (p.updated < p.published) out.push('updated: can\'t be before published');
  // Answer first: the opening paragraph is what Google's snippets and AI assistants quote.
  if (!p.body[0].p) out.push('body: start with a paragraph that answers the question directly');
  else if (words(p.body[0].p) > 70) out.push(`body[0]: the opening answer is ${words(p.body[0].p)} words; keep it under 70`);
  const h2s = p.body.filter((b) => b.h2).length;
  if (h2s < 4) out.push(`body: ${h2s} headings (h2); use at least 4 so the page has sections`);
  const total = p.body.reduce((n, b) => n + words(textOfBlock(b)), 0) + p.faq.reduce((n, f) => n + words(f.q) + words(f.a), 0);
  if (total < 900) out.push(`length: ${total} words; write at least 900`);
  if (total > 3500) out.push(`length: ${total} words; keep it under 3500`);
  if (p.faq.length < 3 || p.faq.length > 8) out.push('faq: 3-8 questions');
  p.faq.forEach((f, i) => { if (!/\?$/.test(f.q.trim())) out.push(`faq[${i}]: a question ends with "?"`); });
  if (!p.body[p.body.length - 1].cta) out.push('body: end with a cta block (the plans and the demo)');
  // Links: to other guides (they rank together) and to a money page, and every one must exist.
  const links = [];
  for (const b of p.body) for (const m of textOfBlock(b).matchAll(LINK_RE)) links.push(m[2]);
  for (const f of p.faq) for (const m of f.a.matchAll(LINK_RE)) links.push(m[2]);
  for (const href of links) {
    const pathOnly = href.split('#')[0];
    if (!href.startsWith('/')) { out.push(`link ${href}: only links to Tree Host's own pages (start with /)`); continue; }
    const blog = /^\/blog\/([\w-]+)$/.exec(pathOnly);
    const help = /^\/help\/([\w-]+)$/.exec(pathOnly);
    const ok = blog ? posts.some((x) => x.slug === blog[1]) : help ? (known.docs || []).includes(help[1]) : (known.pages || []).includes(pathOnly) || /^\/dashboard(\?|$)/.test(href);
    if (!ok) out.push(`link ${href}: no such page`);
  }
  if (links.filter((h) => h.startsWith('/blog/')).length < 2) out.push('links: link to at least 2 other blog posts');
  if (!links.some((h) => /^\/(pricing|help\/|contribute|features|why)/.test(h))) out.push('links: link to at least one of /pricing, /features, /why, /contribute or a /help/ guide');
  return out;
}

/** Every post file in content/blog/ that has the right shape (a bad file is skipped with a warning, never fatal). */
function loadPosts(dir = DIR) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return []; }
  const out = [];
  for (const f of files.sort()) {
    try {
      const p = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const bad = shapeProblems(p);
      if (p.slug && `${p.slug}.json` !== f) bad.push(`the file should be named ${p.slug}.json`);
      if (bad.length) { console.warn(`  ⚠️  Blog post ${f} skipped: ${bad.join('; ')}`); continue; }
      out.push(p);
    } catch (e) {
      console.warn(`  ⚠️  Blog post ${f} skipped: ${e.message}`);
    }
  }
  return out;
}

module.exports = { DIR, loadPosts, shapeProblems, seoProblems, words };
