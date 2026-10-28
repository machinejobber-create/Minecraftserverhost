'use strict';
// The launcher runs the website and the Discord bot in one Render service (deploy/render-start.js).
// These checks are about what each child can READ: the bot is the only part of Tree Host with npm
// dependencies, so it must not be able to see the payment, email or Firebase credentials, and the
// website must not be able to see the Discord bot token. Run: npm run test:launcher
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { botEnvironment, webEnvironment, BOT_ENV } = require('../deploy/render-start.js');

// A stand-in for the service environment: every secret render.yaml puts on tree-host-web.
const SERVICE_ENV = {
  PATH: '/usr/bin', HOME: '/home/node', NODE_ENV: 'production',
  DISCORD_TOKEN: 'discord-token', DISCORD_CLIENT_ID: '1', DISCORD_GUILD_ID: '2',
  BOT_API_SECRET: 'x'.repeat(32), BOT_STATE_FILE: '/var/data/state.json',
  TREEHOST_PUBLIC_URL: 'https://demo.treehost.online', YOUTUBE_CHANNEL_ID: 'UC123',
  STRIPE_SECRET_KEY: 'sk_live_REAL', STRIPE_WEBHOOK_SECRET: 'whsec_REAL',
  FIREBASE_SERVICE_ACCOUNT: '{"private_key":"REAL"}', RESEND_API_KEY: 're_REAL',
  FIREBASE_API_KEY: 'AIzaREAL', TREEHOST_ADMIN_EMAILS: 'daniel@treehost.online',
};

const SECRETS_THE_BOT_MUST_NOT_SEE = [
  'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'FIREBASE_SERVICE_ACCOUNT', 'RESEND_API_KEY',
];

test('the bot cannot read the payment, email or Firebase credentials', () => {
  const env = botEnvironment(SERVICE_ENV);
  for (const key of SECRETS_THE_BOT_MUST_NOT_SEE) {
    assert.equal(env[key], undefined, `${key} must not be in the bot's environment`);
  }
  // and not by any other name: no value of theirs leaks through a different key
  const values = Object.values(env);
  for (const key of SECRETS_THE_BOT_MUST_NOT_SEE) {
    assert.ok(!values.includes(SERVICE_ENV[key]), `the value of ${key} appears in the bot's environment`);
  }
});

test('the bot still gets everything it actually reads', () => {
  const env = botEnvironment(SERVICE_ENV);
  for (const key of BOT_ENV) {
    assert.equal(env[key], SERVICE_ENV[key], `the bot needs ${key}`);
  }
  assert.equal(env.PATH, '/usr/bin', 'a Node process still needs PATH');
});

test('an allowlist, not a blocklist: a new secret is withheld without anyone remembering to', () => {
  const env = botEnvironment({ ...SERVICE_ENV, SOME_FUTURE_API_KEY: 'added-later' });
  assert.equal(env.SOME_FUTURE_API_KEY, undefined);
});

test('the website cannot read the Discord bot token', () => {
  const env = webEnvironment(SERVICE_ENV);
  assert.equal(env.DISCORD_TOKEN, undefined, 'the website never reads DISCORD_TOKEN');
  assert.ok(!Object.values(env).includes('discord-token'));
});

test('the website keeps the credentials it does need', () => {
  const env = webEnvironment(SERVICE_ENV);
  for (const key of ['STRIPE_SECRET_KEY', 'FIREBASE_SERVICE_ACCOUNT', 'RESEND_API_KEY', 'BOT_API_SECRET',
    'DISCORD_CLIENT_ID']) {
    assert.equal(env[key], SERVICE_ENV[key], `the website needs ${key}`);
  }
});

test('neither builder mutates the environment it was handed', () => {
  const before = JSON.stringify(SERVICE_ENV);
  botEnvironment(SERVICE_ENV);
  webEnvironment(SERVICE_ENV);
  assert.equal(JSON.stringify(SERVICE_ENV), before);
});

// The checks above assert on the object the launcher builds. This one crosses a real process
// boundary with it, the way spawn() does for the bot, so the mechanism is tested and not just the
// bookkeeping: a child started this way genuinely cannot read the live Stripe key.
test('a child spawned with the bot environment cannot see the Stripe key', () => {
  const r = spawnSync(process.execPath,
    ['-e', 'console.log(JSON.stringify({ stripe: process.env.STRIPE_SECRET_KEY ?? null, '
         + 'firebase: process.env.FIREBASE_SERVICE_ACCOUNT ?? null, resend: process.env.RESEND_API_KEY ?? null, '
         + 'token: process.env.DISCORD_TOKEN ?? null }))'],
    { env: botEnvironment(SERVICE_ENV), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const seen = JSON.parse(r.stdout);
  assert.equal(seen.stripe, null, 'the child could read STRIPE_SECRET_KEY');
  assert.equal(seen.firebase, null, 'the child could read FIREBASE_SERVICE_ACCOUNT');
  assert.equal(seen.resend, null, 'the child could read RESEND_API_KEY');
  assert.equal(seen.token, 'discord-token', 'the child still needs DISCORD_TOKEN');
});
