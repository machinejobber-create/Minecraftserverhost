'use strict';
// Which Discord roles an account should have, the bot's secret, and linking state that can't be reused.
const test = require('node:test');
const assert = require('node:assert/strict');
const { rolesFor, linkedRoles, botSecretOk, start, claim } = require('../src/discord-link');

const usable = (s) => s.status === 'active';
const monthly = { planId: 'oak', status: 'active' };
const secret = 'a-long-test-secret-for-the-bot';

test('an active paid plan means Customer', () => {
  assert.deepEqual(rolesFor({ role: 'customer' }, [monthly], usable), ['customer']);
});

test('no plan, a pending-style or canceled plan, or a free plan gives no Customer role', () => {
  assert.deepEqual(rolesFor({ role: 'customer' }, [], usable), []);
  assert.deepEqual(rolesFor({ role: 'customer' }, [{ ...monthly, status: 'canceled' }], usable), []);
  assert.deepEqual(rolesFor({ role: 'customer' }, [{ ...monthly, free: true }], usable), []);
});

test('a lifetime or founding purchase also means Founding Lifetime', () => {
  for (const planId of ['lifetime', 'founding-lifetime']) {
    assert.deepEqual(rolesFor({ role: 'customer' }, [{ planId, status: 'active', oneTime: true }], usable), ['customer', 'foundingLifetime']);
  }
  assert.deepEqual(rolesFor({ role: 'customer' }, [{ planId: 'lifetime', status: 'active', oneTime: true, free: true }], usable), []);
});

test('a creator role follows the account\'s Tree Host role', () => {
  // Every creator type gets the one Creator role. The platform they make videos on is on their own
  // page and their stream card; three near-identical roles in the member list said nothing extra,
  // and a creator moving from YouTube to Twitch should not need a role swap to go with it.
  for (const role of ['youtuber', 'streamer', 'tiktoker', 'creator']) assert.deepEqual(rolesFor({ role }, [], usable), ['creator']);
  assert.deepEqual(rolesFor({ role: 'youtuber' }, [monthly], usable), ['customer', 'creator']);
  // Staff used to get nothing here. They get their own Discord role now (STAFF_DISCORD_ROLE), which
  // is the point: hiring somebody is one change on the site rather than two in two places.
  assert.deepEqual(rolesFor({ role: 'owner' }, [], usable), ['founder']);
  assert.deepEqual(rolesFor({ role: 'staff' }, [], usable), ['support']);
  // An Assistant is an API token, not somebody who joins a server.
  assert.deepEqual(rolesFor({ role: 'assistant' }, [], usable), []);
});

test('a banned or suspended account gets no roles', () => {
  assert.deepEqual(rolesFor({ role: 'youtuber', restriction: { type: 'ban' } }, [monthly], usable), []);
  assert.deepEqual(rolesFor({ role: 'customer', disabled: true }, [monthly], usable), []);
});

test('only linked accounts are listed, with nothing but an ID and roles', () => {
  const users = [{ id: 'a', role: 'customer', email: 'a@example.test' }, { id: 'b', role: 'customer', discordId: '123456', discordName: 'B', email: 'b@example.test' }];
  assert.deepEqual(linkedRoles(users, () => [monthly], usable), [{ discordId: '123456', roles: ['customer'] }]);
});

test('the bot\'s secret must be set, long enough and exact', (t) => {
  const old = process.env.BOT_API_SECRET;
  t.after(() => { if (old === undefined) delete process.env.BOT_API_SECRET; else process.env.BOT_API_SECRET = old; });
  delete process.env.BOT_API_SECRET;
  assert.equal(botSecretOk('Bearer '), false);
  assert.equal(botSecretOk('Bearer undefined'), false);
  process.env.BOT_API_SECRET = 'short';
  assert.equal(botSecretOk('Bearer short'), false);
  process.env.BOT_API_SECRET = secret;
  assert.equal(botSecretOk(`Bearer ${secret}`), true);
  assert.equal(botSecretOk(secret), false);
  assert.equal(botSecretOk(`Bearer ${secret}x`), false);
  assert.equal(botSecretOk(undefined), false);
});

test('a link works once, in the browser that started it, for 10 minutes', (t) => {
  const old = process.env.DISCORD_CLIENT_ID;
  t.after(() => { if (old === undefined) delete process.env.DISCORD_CLIENT_ID; else process.env.DISCORD_CLIENT_ID = old; });
  process.env.DISCORD_CLIENT_ID = 'client';
  const begin = (now) => {
    const s = start('user-1', 'https://site.test/cb', now);
    return { ...s, state: new URL(s.url).searchParams.get('state') };
  };
  const a = begin(1000);
  assert.equal(claim(a.state, a.nonce, 2000), 'user-1');
  assert.throws(() => claim(a.state, a.nonce, 3000), { code: 'expired' });
  const b = begin(1000);
  assert.throws(() => claim(b.state, 'another-browser', 2000), { code: 'browser' });
  assert.throws(() => claim(b.state, b.nonce, 3000), { code: 'expired' });
  const c = begin(1000);
  assert.throws(() => claim(c.state, c.nonce, 1000 + 11 * 60000), { code: 'expired' });
});
