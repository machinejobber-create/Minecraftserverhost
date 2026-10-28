'use strict';
// Stripe refuses to create a Connect account at all when Connect is not switched on for the platform
// account. That is a setting only the Owner can change, in Stripe's dashboard - so until they do,
// the "Connect with Stripe" button cannot work for anybody.
//
// It used to be offered to every creator regardless, and each of them found out one at a time, with
// staff told once per process start and then silence. This is about not walking the next creator
// into the same wall.
//
// Run: node --test test/stripe-connect-off.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');

store.save = () => Promise.resolve();
store.load = () => Promise.resolve(undefined);

const { Creators, CONNECT_RETRY_HOURS } = require('../src/creators');

const CONNECT_OFF = 'Only Stripe accounts that have signed up for Connect can create other accounts.';

/** A creator who has agreed, with a Stripe helper that answers however the test wants. */
function setup({ stripeAnswer } = {}) {
  const cs = new Creators();
  const notices = [];
  const activity = [];
  cs.hooks.notice = (n) => notices.push(n);
  cs.hooks.activity = (kind, who, text) => activity.push(text);
  cs.hooks.stripeReady = () => true;
  cs.hooks.stripe = stripeAnswer || (async () => ({ id: 'acct_123', url: 'https://connect.stripe.test/x' }));
  const c = {
    id: 'cr_1', code: 'CODINGJEFFREAL', name: 'Jeff', ownerId: 'u1', status: 'active', bestTier: null,
    agreement: { version: require('../src/creators').AGREEMENT_VERSION, at: Date.now() },
    stats: { payingReferrals: 0, signups: 0, earnedCents: 0, balanceCents: 0, paidOutCents: 0 },
  };
  cs.creators = [c];
  return { cs, c, notices, activity };
}

const refuses = async (method, path) => {
  if (path === '/accounts') throw Object.assign(new Error(CONNECT_OFF), { status: 400 });
  return { id: 'acct_123', url: 'https://connect.stripe.test/x' };
};

test('a creator who tries while Connect is off gets a plain answer, not a Stripe error', async () => {
  const { cs, c } = setup({ stripeAnswer: refuses });
  await assert.rejects(
    () => cs.stripeConnectStart(c.code, { country: 'US' }, 'https://treehost.online'),
    (e) => {
      assert.equal(e.code, 'STRIPE_CONNECT_OFF');
      assert.match(e.message, /choose another payout method/i);
      // Stripe's own wording is written for us, not for them.
      assert.doesNotMatch(e.message, /signed up for Connect/i);
      // And they are told their money is fine, because that is the first thing they will wonder.
      assert.match(e.message, /nothing you've earned is affected/i);
      return true;
    },
  );
});

test('staff are told once, with what to switch on and where', async () => {
  const { cs, c, notices, activity } = setup({ stripeAnswer: refuses });
  await cs.stripeConnectStart(c.code, { country: 'US' }, 'https://treehost.online').catch(() => {});
  assert.equal(notices.length, 1);
  assert.match(notices[0].text, /dashboard\.stripe\.com\/connect/);
  assert.match(notices[0].text, /test mode AND in live mode/);
  assert.equal(notices[0].perm, 'creators.manage');
  assert.equal(notices[0].urgent, true);
  assert.match(activity.join(' '), /CODINGJEFFREAL could not connect a Stripe account/);
});

test('the second creator does not set off the same notice again', async () => {
  const { cs, c, notices } = setup({ stripeAnswer: refuses });
  await cs.stripeConnectStart(c.code, { country: 'US' }, 'https://treehost.online').catch(() => {});
  await cs.stripeConnectStart(c.code, { country: 'US' }, 'https://treehost.online').catch(() => {});
  assert.equal(notices.length, 1, 'staff are told it is off, not told repeatedly');
});

test('the button stops being offered once Stripe has refused', async () => {
  const { cs, c } = setup({ stripeAnswer: refuses });
  assert.equal(cs.me(c.code).stripeConnect, true, 'offered before anybody has hit the wall');
  await cs.stripeConnectStart(c.code, { country: 'US' }, 'https://treehost.online').catch(() => {});
  const me = cs.me(c.code);
  assert.equal(me.stripeConnect, false, 'the next creator is not walked into it');
  assert.ok(me.stripeConnectOff, 'and is told why rather than finding the option missing');
  assert.match(me.stripeConnectOff, /not yours/, 'the message does not read as their fault');
});

test('it is a memory, not a verdict: the option returns by itself', async () => {
  const { cs, c } = setup({ stripeAnswer: refuses });
  await cs.stripeConnectStart(c.code, { country: 'US' }, 'https://treehost.online').catch(() => {});
  assert.equal(cs.stripeConnectOff(), true);
  const later = Date.now() + (CONNECT_RETRY_HOURS * 3600000) + 1000;
  assert.equal(cs.stripeConnectOff(later), false, 'switching Connect on in Stripe needs nothing done here');
});

test('a Connect account that works clears it straight away', async () => {
  const { cs, c, activity } = setup({ stripeAnswer: refuses });
  await cs.stripeConnectStart(c.code, { country: 'US' }, 'https://treehost.online').catch(() => {});
  assert.equal(cs.stripeConnectOff(), true);

  cs.hooks.stripe = async () => ({ id: 'acct_ok', url: 'https://connect.stripe.test/ok' });
  c.stripeAccount = null;
  const r = await cs.stripeConnectStart(c.code, { country: 'US' }, 'https://treehost.online');
  assert.match(r.url, /^https:\/\//);
  assert.equal(cs.stripeConnectOff(), false, 'Stripe took the account, so Connect is on');
  assert.match(activity.join(' '), /Stripe Connect is working again/);
  assert.equal(cs.me(c.code).stripeConnect, true);
});

test('any other Stripe failure is not mistaken for Connect being off', async () => {
  const { cs, c, notices } = setup({
    stripeAnswer: async (method, path) => {
      if (path === '/accounts') throw Object.assign(new Error('Your card was declined.'), { status: 402 });
      return {};
    },
  });
  await assert.rejects(() => cs.stripeConnectStart(c.code, { country: 'US' }, 'https://treehost.online'), /card was declined/);
  assert.equal(notices.length, 0, 'staff are not told Connect is off when it is not');
  assert.equal(cs.stripeConnectOff(), false, 'and the button is not taken away for an unrelated failure');
  assert.equal(cs.me(c.code).stripeConnect, true);
});

test('with no Stripe key at all the option is simply absent, with nothing to explain', () => {
  const { cs, c } = setup();
  cs.hooks.stripeReady = () => false;
  const me = cs.me(c.code);
  assert.equal(me.stripeConnect, false);
  assert.equal(me.stripeConnectOff, null, 'a site with no Stripe is not a site with a broken Stripe');
});
