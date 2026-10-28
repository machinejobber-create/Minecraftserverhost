'use strict';
// /link and /links (src/commands.js): the buttons go to the right Tree Host pages, and both commands are for everyone.
const test = require('node:test');
const assert = require('node:assert/strict');
const { definitions, linkMessage, linksMessage } = require('../src/commands');

test('/link sends people to the Link Discord button on the site', () => {
  const m = linkMessage().components[0].toJSON().components[0];
  assert.equal(m.url, 'https://treehost.online/dashboard?link=discord');
});

test('/links lists the demo, guides, status and launch fund', () => {
  const text = linksMessage().embeds[0].toJSON().description;
  for (const p of ['/dashboard?demo=1', '/help.html', '/status', '/contribute', '/creators']) assert.ok(text.includes(`https://treehost.online${p}`), p);
});

test('everyone can use /link and /links', () => {
  for (const name of ['link', 'links']) {
    const d = definitions.find((c) => c.name === name).toJSON();
    assert.equal(d.default_member_permissions ?? null, null, name);
  }
});

test('the site address comes from TREEHOST_PUBLIC_URL when set', () => {
  process.env.TREEHOST_PUBLIC_URL = 'https://demo.treehost.online/';
  try {
    assert.equal(linkMessage().components[0].toJSON().components[0].url, 'https://demo.treehost.online/dashboard?link=discord');
  } finally {
    delete process.env.TREEHOST_PUBLIC_URL;
  }
});

test('/suggest opens the suggestions form, /links lists it, and everyone can use it', () => {
  const { suggestMessage } = require('../src/commands');
  const { SUGGEST_URL } = require('../src/config');
  assert.equal(SUGGEST_URL, 'https://forms.gle/tkGQGqU8ttQQx5mZ7');
  assert.equal(suggestMessage().components[0].toJSON().components[0].url, SUGGEST_URL);
  assert.ok(linksMessage().embeds[0].toJSON().description.includes(SUGGEST_URL));
  const d = definitions.find((c) => c.name === 'suggest').toJSON();
  assert.equal(d.default_member_permissions ?? null, null);
});
