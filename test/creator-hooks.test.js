'use strict';
// A creator's Discord webhook. Two things to get right, and they pull in opposite directions from
// convenience:
//
//   1. The URL is an address this server will POST to on its own. If it could be any URL, a creator
//      setting would be a way to make Tree Host send requests wherever someone liked. Only Discord's
//      own webhook addresses are accepted, and the saved URL is rebuilt from its parts.
//   2. The message lands in someone else's Discord. A username is whatever a stranger typed at
//      sign-up, so it goes out as plain text with its markup and its mentions defused.
//
// Run: node --test test/creator-hooks.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const hooks = require('../src/creator-hooks');

const GOOD = 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789-_ABCDEF';

test('a real webhook URL is accepted and kept as its own parts', () => {
  const r = hooks.checkWebhook(GOOD);
  assert.equal(r.ok, true);
  assert.equal(r.url, GOOD);
});

test('the query string and fragment are dropped rather than carried along', () => {
  const r = hooks.checkWebhook(`${GOOD}?wait=true&thread_id=999#x`);
  assert.equal(r.ok, true);
  assert.equal(r.url, GOOD, 'what is saved is built here, not pasted');
});

test('Discord mirrors are fine; everything else is not', () => {
  for (const host of ['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com', 'www.discord.com']) {
    assert.equal(hooks.checkWebhook(GOOD.replace('discord.com', host)).ok, true, host);
  }
  for (const bad of [
    GOOD.replace('https://discord.com', 'https://discord.com.evil.example'),
    GOOD.replace('https://discord.com', 'https://evil-discord.com'),
    GOOD.replace('https://discord.com', 'https://notdiscord.com'),
    GOOD.replace('https://', 'http://'),
    'https://example.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789',
    // The server's own address: a setting must not become a way to aim it at itself.
    'https://127.0.0.1/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789',
    'http://localhost:8080/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789',
    'https://169.254.169.254/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789',
  ]) {
    assert.equal(hooks.checkWebhook(bad).ok, false, bad);
  }
});

test('a Discord link that is not a webhook is refused, with where to find a real one', () => {
  const r = hooks.checkWebhook('https://discord.com/channels/123/456');
  assert.equal(r.ok, false);
  assert.match(r.message, /Server Settings/i, 'the message says where the webhook URL lives');
});

test('empty, junk and oversized input all say what to paste', () => {
  for (const bad of ['', '   ', 'webhook please', 'https://discord.com/api/webhooks/1/short', 'x'.repeat(400)]) {
    const r = hooks.checkWebhook(bad);
    assert.equal(r.ok, false, JSON.stringify(bad.slice(0, 30)));
    assert.ok(r.message.length > 10);
  }
});

// ---------- what goes into someone else's Discord ----------

test('a username cannot ping a creator entire server', () => {
  assert.equal(hooks.plain('@everyone'), '@​everyone');
  assert.equal(hooks.plain('@here'), '@​here');
  assert.equal(hooks.plain('@EVERYONE'), '@​EVERYONE');
});

test('a username cannot smuggle markdown or a link into the message', () => {
  assert.equal(hooks.plain('**bold**'), '\\*\\*bold\\*\\*');
  assert.equal(hooks.plain('[click](https://evil.example)'), '[click](https://evil.example)'.replace(/[<>]/g, ''), 'brackets are harmless without a scheme Discord renders');
  assert.equal(hooks.plain('<@&12345>'), '\\<@&12345\\>');
  assert.equal(hooks.plain('`code`'), '\\`code\\`');
  assert.equal(hooks.plain('a\u0000b'), 'ab', 'control characters are dropped');
});

test('a very long username cannot push the rest of the message out of view', () => {
  assert.equal(hooks.plain('x'.repeat(500)).length, 100);
});

test('the sign-up message carries the username and the code, and nothing else about them', () => {
  const m = hooks.signupMessage({ username: 'Steve', code: 'ALEX', total: 12 });
  const json = JSON.stringify(m);
  assert.match(json, /Steve/);
  assert.match(json, /ALEX/);
  assert.match(json, /12/);
  // The things a creator does not get to know about the person who used their link. Checked by
  // handing signupMessage a whole user record and looking for those VALUES in what comes out -
  // matching on field names would just hit the English in the message.
  const full = hooks.signupMessage({
    username: 'Steve', code: 'ALEX', total: 12,
    email: 'steve@example.com', userId: 'u_9f2c71', ip: '203.0.113.9', country: 'DE', planName: 'Oak',
  });
  const out = JSON.stringify(full);
  for (const value of ['steve@example.com', 'u_9f2c71', '203.0.113.9', 'Oak']) {
    assert.ok(!out.includes(value), `${value} must not reach a creator's Discord`);
  }
});

test('the commission message says what they earned and what it brings them to', () => {
  const m = hooks.commissionMessage({ username: 'Steve', amountCents: 1250, percent: 15, tierLabel: 'Silver', balanceCents: 4075 });
  const json = JSON.stringify(m);
  assert.match(json, /\$12\.50/);
  assert.match(json, /15%/);
  assert.match(json, /Silver/);
  assert.match(json, /\$40\.75/);
});

test('the tier message names the next rung, and copes with being at the top', () => {
  const up = JSON.stringify(hooks.tierMessage({ tierLabel: 'Silver', percent: 15, payingReferrals: 5, nextLabel: 'Gold', nextAt: 25 }));
  assert.match(up, /Silver/);
  assert.match(up, /Gold at 25 paying referrals/);
  const top = JSON.stringify(hooks.tierMessage({ tierLabel: 'Gold', percent: 20, payingReferrals: 25, nextLabel: null, nextAt: null }));
  assert.match(top, /Gold/);
  assert.doesNotMatch(top, /Next tier/);
});

// ---------- sending ----------

const reply = (status) => () => Promise.resolve({ ok: status >= 200 && status < 300, status });

test('a webhook Discord says is gone is reported as gone, so it is removed and not retried forever', async () => {
  for (const status of [401, 403, 404]) {
    const r = await hooks.send(GOOD, { content: 'x' }, { fetchFn: reply(status) });
    assert.equal(r.ok, false);
    assert.equal(r.gone, true, String(status));
  }
});

test('a temporary problem is not treated as gone', async () => {
  for (const status of [429, 500, 502]) {
    const r = await hooks.send(GOOD, { content: 'x' }, { fetchFn: reply(status) });
    assert.equal(r.ok, false);
    assert.notEqual(r.gone, true, String(status));
  }
});

test('a network failure is reported in words a creator can act on', async () => {
  const r = await hooks.send(GOOD, { content: 'x' }, { fetchFn: () => Promise.reject(Object.assign(new Error('nope'), { name: 'TimeoutError' })) });
  assert.equal(r.ok, false);
  assert.match(r.message, /timed out/i);
});

test('no failure message ever repeats the webhook URL back', async () => {
  const secret = GOOD.split('/').pop();
  for (const f of [reply(404), reply(500), () => Promise.reject(new Error(GOOD))]) {
    const r = await hooks.send(GOOD, { content: 'x' }, { fetchFn: f });
    assert.doesNotMatch(r.message, new RegExp(secret), 'the token reaches a browser and a log from here');
  }
});

test('a good send is a good send', async () => {
  const r = await hooks.send(GOOD, { content: 'x' }, { fetchFn: reply(204) });
  assert.deepEqual(r, { ok: true });
});
