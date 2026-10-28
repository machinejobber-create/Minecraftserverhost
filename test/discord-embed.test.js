'use strict';
const test = require('node:test');
const assert = require('node:assert');

const hook = require('../src/discord-embed');

const GOOD = 'https://discord.com/api/webhooks/123456789012345678/' + 'a'.repeat(60);
const reply = (status) => () => Promise.resolve({ ok: status < 300, status });

// --- the bug this module exists for ----------------------------------------

test('@everyone in somebody else\'s text is defused', () => {
  // A customer can name a server anything up to 40 characters. server-webhooks used to announce a
  // new connection with a `content` field holding that name, and content pings - so "@everyone"
  // as a server name would have pinged the customer's channel. Embeds never ping, but this runs
  // before anyone knows which of the two a given call site is building.
  const out = hook.plain('@everyone get in here');
  assert.ok(!out.includes('@everyone'), out);
  assert.match(out, /@​everyone/);
});

test('@here is defused the same way, whatever the casing', () => {
  for (const s of ['@here', '@HERE', '@HeRe']) {
    assert.ok(!/@here/i.test(hook.plain(s).replace(/​/g, 'X')), s);
  }
});

test('every message sets allowed_mentions, because the one time it is forgotten is the bad one', () => {
  const m = hook.message(hook.embed({ title: 'x' }));
  assert.deepEqual(m.allowed_mentions, { parse: [] });
});

test('allowed_mentions cannot be overridden by a caller passing extras', () => {
  // `extra` is spread after, so prove the guard is not quietly removable by accident. If this ever
  // fails, someone has made it possible to post a pinging message from a call site again.
  const m = hook.message(hook.embed({ title: 'x' }), { content: 'hi' });
  assert.deepEqual(m.allowed_mentions, { parse: [] });
  assert.equal(m.content, 'hi');
});

test('markdown in somebody else\'s text cannot restyle the message', () => {
  // Escaped, not removed: Discord renders a backslashed star as a star, so the name still reads
  // the way its owner typed it while losing its power to bold half the embed.
  const out = hook.plain('**bold** `code` ||spoiler||');
  assert.equal(out, '\\*\\*bold\\*\\* \\`code\\` \\|\\|spoiler\\|\\|');
  for (const ch of ['**', '||']) assert.ok(!out.includes(ch), `${ch} survived: ${out}`);
});

test('control characters are stripped', () => {
  assert.equal(hook.plain('a\u0000b\u001fc'), 'abc');
});

test('text is capped, so one long name cannot fill a message', () => {
  assert.equal(hook.plain('x'.repeat(500)).length, 100);
  assert.equal(hook.plain('x'.repeat(500), 20).length, 20);
});

// --- the URL rule ----------------------------------------------------------

test('only a Discord webhook URL is accepted', () => {
  assert.ok(hook.checkWebhook(GOOD).ok);
  for (const bad of ['', 'not a url', 'http://discord.com/api/webhooks/1/x', 'https://evil.com/api/webhooks/123456/abc', 'https://discord.com/channels/1/2']) {
    assert.equal(hook.checkWebhook(bad).ok, false, bad);
  }
});

test('a webhook URL is rebuilt from its parts, dropping query and fragment', () => {
  const r = hook.checkWebhook(`${GOOD}?wait=true#x`);
  assert.equal(r.ok, true);
  assert.equal(r.url, GOOD);
});

// --- embeds ----------------------------------------------------------------

test('a colour name becomes the brand colour, and a number is left alone', () => {
  assert.equal(hook.embed({ title: 'x', color: 'red' }).color, hook.COLOR.red);
  assert.equal(hook.embed({ title: 'x', color: 0x123456 }).color, 0x123456);
  assert.equal(hook.embed({ title: 'x', color: 'nonsense' }).color, hook.COLOR.green);
});

test('empty fields are dropped rather than shown as a row of dashes', () => {
  const e = hook.embed({ title: 'x', fields: [hook.field('A', 'yes'), hook.field('B', ''), hook.field('C', null)] });
  assert.equal(e.fields.length, 1);
  assert.equal(e.fields[0].name, 'A');
});

test('an embed with no fields has no fields key at all', () => {
  assert.ok(!('fields' in hook.embed({ title: 'x', fields: [hook.field('B', '')] })));
});

test('Discord\'s length limits are respected', () => {
  const e = hook.embed({ title: 'x'.repeat(400), description: 'y'.repeat(5000), footer: 'z'.repeat(3000) });
  assert.equal(e.title.length, 256);
  assert.equal(e.description.length, 4096);
  assert.equal(e.footer.text.length, 2048);
});

test('at most 25 fields and 10 embeds go out, which is all Discord accepts', () => {
  const e = hook.embed({ title: 'x', fields: Array.from({ length: 40 }, (_, i) => hook.field(`f${i}`, 'v')) });
  assert.equal(e.fields.length, 25);
  assert.equal(hook.message(Array.from({ length: 20 }, () => hook.embed({ title: 'x' }))).embeds.length, 10);
});

// --- posting ---------------------------------------------------------------

test('a webhook Discord says is gone is reported as gone', async () => {
  for (const status of [401, 403, 404]) {
    const r = await hook.post(GOOD, {}, { fetchFn: reply(status) });
    assert.equal(r.gone, true, String(status));
  }
});

test('a rate limit or a server error is not gone', async () => {
  for (const status of [429, 500, 502]) {
    const r = await hook.post(GOOD, {}, { fetchFn: reply(status) });
    assert.equal(r.ok, false);
    assert.notEqual(r.gone, true, String(status));
  }
});

test('posting to a URL that is not a webhook does not call out at all', async () => {
  let called = false;
  const r = await hook.post('https://evil.com/x', {}, { fetchFn: () => { called = true; return reply(200)(); } });
  assert.equal(r.ok, false);
  assert.equal(called, false, 'a settings box must not become a way to make the server call anywhere');
});

test('no failure message repeats the webhook URL back', async () => {
  const secret = GOOD.split('/').pop();
  for (const f of [reply(404), reply(500), () => Promise.reject(new Error(GOOD))]) {
    const r = await hook.post(GOOD, {}, { fetchFn: f });
    assert.doesNotMatch(r.message, new RegExp(secret), 'the token reaches browsers and logs from here');
  }
});

// --- titles are not descriptions -------------------------------------------

test('a title keeps markdown characters, because Discord does not render markdown in titles', () => {
  // plain() would turn **Survival** into \*\*Survival\*\* and the reader would see the backslashes.
  assert.equal(hook.plainTitle('**Survival**'), '**Survival**');
  assert.equal(hook.plain('**Survival**'), '\\*\\*Survival\\*\\*');
});

test('a title still defuses @everyone and strips control characters', () => {
  const out = hook.plainTitle('@everyone\u0000 hi');
  assert.ok(!out.includes('@everyone'));
  assert.ok(!out.includes('\u0000'));
});
