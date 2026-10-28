'use strict';
// Blog posts as files (src/blog-content.js) and the SEO bar a new post has to clear (tools/check-blog-post.js).
// Run: node --test test/blog-content.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadPosts, seoProblems, shapeProblems } = require('../src/blog-content');

const para = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const known = {
  posts: [{ slug: 'how-much-ram-does-a-minecraft-server-need', title: 'RAM' }, { slug: 'how-to-add-plugins-to-a-minecraft-server', title: 'Plugins' }],
  pages: ['/pricing', '/features', '/why', '/contribute'],
  docs: ['billing', 'troubleshooting'],
};
function goodPost(extra = {}) {
  return {
    slug: 'how-to-whitelist-a-minecraft-server',
    title: 'How to Whitelist a Minecraft Server (Java and Bedrock)',
    description: 'Turn on the whitelist, add and remove players by name, and fix the "You are not whitelisted" error on Paper, Fabric and Vanilla.',
    keywords: ['how to whitelist a minecraft server', 'minecraft whitelist command', 'minecraft whitelist bedrock'],
    published: '2026-11-06',
    updated: '2026-11-06',
    faq: [{ q: 'Does it work for Bedrock?', a: 'Yes, with Floodgate.' }, { q: 'Is it case sensitive?', a: 'No.' }, { q: 'Can I whitelist offline?', a: 'Yes.' }],
    body: [
      { p: 'Run `/whitelist on`, then `/whitelist add <name>` for each player. Only listed players can join.' },
      { h2: '1. Turn it on' }, { p: para(250) },
      { h2: '2. Add players' }, { p: `${para(250)} See [the plugins guide](/blog/how-to-add-plugins-to-a-minecraft-server).` },
      { h2: '3. Bedrock players' }, { p: `${para(250)} More in [the RAM guide](/blog/how-much-ram-does-a-minecraft-server-need).` },
      { h2: '4. Fix errors' }, { p: `${para(200)} Stuck? [Troubleshooting](/help/troubleshooting) or [plans](/pricing).` },
      { cta: { text: 'Try it on the demo server.', primary: 'See plans', demo: 'Try the demo server' } },
    ],
    ...extra,
  };
}

test('a well-made post passes the SEO bar', () => {
  assert.deepEqual(seoProblems(goodPost(), known), []);
});

test('the SEO bar catches what hurts ranking', () => {
  const p = goodPost({
    title: 'Whitelist',
    description: 'Too short.',
    keywords: ['how to whitelist a minecraft server'],
    faq: [{ q: 'No question mark', a: 'x' }],
  });
  p.body[0] = { p: para(90) };
  p.body.push({ p: 'see [a page](/blog/nope) and [outside](https://example.com)' });
  const out = seoProblems(p, known).join('\n');
  for (const want of [/title: 9 characters/, /description: 10 characters/, /keywords: 3-10/, /title: should contain the main search phrase/,
    /opening answer is 90 words/, /faq: 3-8/, /faq\[0\]: a question ends/, /end with a cta/, /link \/blog\/nope: no such page/, /only links to Tree Host's own pages/]) {
    assert.match(out, want);
  }
});

test('a post needs real length, sections and links to other guides', () => {
  const p = goodPost();
  p.body = [{ p: 'Short answer.' }, { h2: 'Only one' }, { p: 'Not much here.' }, { cta: { text: 'x', primary: 'See plans', demo: 'Demo' } }];
  const out = seoProblems(p, known).join('\n');
  assert.match(out, /1 headings/);
  assert.match(out, /length: \d+ words; write at least 900/);
  assert.match(out, /link to at least 2 other blog posts/);
  assert.match(out, /link to at least one of \/pricing/);
});

test('the loader reads post files, and skips a broken or misnamed one without failing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'th-blog-'));
  const good = goodPost();
  fs.writeFileSync(path.join(dir, `${good.slug}.json`), JSON.stringify(good));
  fs.writeFileSync(path.join(dir, 'broken.json'), '{ not json');
  fs.writeFileSync(path.join(dir, 'wrong-name.json'), JSON.stringify(goodPost({ slug: 'another-post' })));
  fs.writeFileSync(path.join(dir, 'notes.md'), '# not a post');
  const warn = console.warn;
  const warned = [];
  console.warn = (m) => warned.push(m);
  try {
    const posts = loadPosts(dir);
    assert.deepEqual(posts.map((p) => p.slug), [good.slug]);
    assert.equal(warned.length, 2);
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(shapeProblems(good), []);
});
