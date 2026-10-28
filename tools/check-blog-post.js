#!/usr/bin/env node
'use strict';
// Checks blog post files (content/blog/*.json) against the SEO bar in src/blog-content.js: title and description
// lengths, the main search phrase in the title, a direct answer first, 900+ words, 4+ headings, an FAQ, links to other
// posts and to a money page, and that every link goes to a real page.
// Usage: node tools/check-blog-post.js                    every file in content/blog
//        node tools/check-blog-post.js content/blog/x.json  just these
// Exits 1 when a post has problems (each one listed).
const fs = require('fs');
const path = require('path');
const { DIR, seoProblems, shapeProblems, words } = require('../src/blog-content');
const { POSTS } = require('../src/blog');
const seo = require('../src/seo');

const files = process.argv.slice(2).length ? process.argv.slice(2) : (fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => path.join(DIR, f)) : []);
if (!files.length) {
  console.log('No blog post files to check.');
  process.exit(0);
}
const known = {
  posts: POSTS.map((p) => ({ slug: p.slug, title: p.title })),
  pages: seo.PAGES.map((p) => p.path).concat(['/', '/contribute', '/servers', '/help.html']),
  docs: seo.DOCS.map(([id]) => id),
};
let bad = 0;
for (const f of files) {
  let post;
  try {
    post = JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch (e) {
    console.log(`FAIL  ${f}: not valid JSON (${e.message})`);
    bad++;
    continue;
  }
  const problems = shapeProblems(post).length ? shapeProblems(post) : seoProblems(post, known);
  if (post.slug && path.basename(f) !== `${post.slug}.json`) problems.push(`file name: should be ${post.slug}.json`);
  // A built-in post (or another file) already uses this slug: the site would keep showing that one.
  const same = POSTS.find((x) => x.slug === post.slug);
  if (same && JSON.stringify(same) !== JSON.stringify(post)) problems.push(`slug: "${post.slug}" is already taken by another post`);
  if (problems.length) {
    bad++;
    console.log(`FAIL  ${f}`);
    for (const p of problems) console.log(`      - ${p}`);
  } else {
    const total = post.body.reduce((n, b) => n + words(b.h2 || b.p || (b.list || []).join(' ') || (b.cta && b.cta.text) || ''), 0);
    console.log(`PASS  ${f}  (${post.title.length}-char title, ${post.description.length}-char description, ~${total} words in the body, ${post.faq.length} FAQ)`);
  }
}
process.exit(bad ? 1 : 0);
