'use strict';
// Creator payouts through Stripe Connect (src/creators.js): connecting an account, automatic transfers, failures,
// retries and never paying twice. A fake Stripe stands in for the API: no network, no keys.
// Run: node --test test/creators-stripe.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');
const { Creators, AGREEMENT_VERSION } = require('../src/creators');

store.save = () => Promise.resolve();
store.load = () => Promise.resolve(undefined);

const flush = () => new Promise((r) => setTimeout(r, 20));
const httpError = (status, message) => Object.assign(new Error(message), { status });

/** A fake Stripe: accounts, account links and transfers, with switches for the failure cases. */
function fakeStripe() {
  const f = { calls: [], ready: false, transfers: [], failNext: null, loseAnswerNext: false, accounts: 0 };
  f.api = async (method, path, params = {}, opts = {}) => {
    f.calls.push({ method, path, params, opts });
    if (method === 'POST' && path === '/accounts') { f.accounts++; return { id: 'acct_TEST1234567' }; }
    if (method === 'POST' && path === '/account_links') return { url: 'https://connect.stripe.com/setup/e/test' };
    if (method === 'GET' && path.startsWith('/accounts/')) {
      return { id: path.split('/')[2], payouts_enabled: f.ready, capabilities: { transfers: f.ready ? 'active' : 'pending' }, requirements: { currently_due: f.ready ? [] : ['external_account', 'individual.dob.day'] } };
    }
    if (method === 'GET' && path === '/transfers') return { data: f.transfers.filter((t) => t.destination === params.destination) };
    if (method === 'POST' && path === '/transfers') {
      if (f.failNext) { const m = f.failNext; f.failNext = null; throw httpError(502, m); }
      const t = { id: `tr_${f.transfers.length + 1}`, amount: params.amount, destination: params.destination, metadata: params.metadata };
      f.transfers.push(t);
      if (f.loseAnswerNext) { f.loseAnswerNext = false; throw httpError(502, 'The connection timed out'); } // made, but no answer
      return t;
    }
    throw new Error(`fake Stripe: no ${method} ${path}`);
  };
  return f;
}

async function setup() {
  const m = new Creators();
  const s = fakeStripe();
  const notices = [];
  const mails = [];
  m.hooks.stripe = s.api;
  m.hooks.stripeReady = () => true;
  m.hooks.notice = (n) => notices.push(n);
  m.hooks.email = async (kind, payload) => mails.push({ kind, payload });
  m.hooks.userById = (id) => (id === 'u1' ? { id: 'u1', username: 'ender', creatorCode: 'SPARK' } : null);
  await m.create({ name: 'Alex', code: 'SPARK' }, 'owner');
  m.byCode('SPARK').agreement = { version: AGREEMENT_VERSION, at: 1, name: 'Alex', via: 'dashboard' };
  return { m, s, notices, mails };
}
const sub = (id, priceCents) => ({ id, userId: 'u1', priceCents, discountCents: 0, planName: 'Sapling' });

async function connect(m, s) {
  await m.stripeConnectStart('SPARK', { country: 'GB', email: 'alex@example.com' }, 'https://treehost.online');
  s.ready = true;
  return m.stripeConnectCheck('SPARK', 'alex');
}

test('connecting: one Express account, a recipient outside the US, then Stripe onboarding', async () => {
  const { m, s } = await setup();
  assert.equal(m.me('SPARK').stripeConnect, true);
  await assert.rejects(() => m.stripeConnectStart('SPARK', {}, 'https://x'), /country/);
  const r = await m.stripeConnectStart('SPARK', { country: 'gb', email: 'alex@example.com' }, 'https://treehost.online');
  assert.equal(r.url, 'https://connect.stripe.com/setup/e/test');
  const acct = s.calls.find((c) => c.path === '/accounts');
  assert.equal(acct.params.type, 'express');
  assert.equal(acct.params.country, 'GB');
  assert.equal(acct.params.tos_acceptance.service_agreement, 'recipient');
  assert.equal(acct.params.capabilities.transfers.requested, true);
  assert.ok(acct.opts.idempotencyKey);
  const link = s.calls.find((c) => c.path === '/account_links');
  assert.equal(link.params.return_url, 'https://treehost.online/dashboard?creator=stripe');
  // Pressing it again (or "Finish connecting") reuses the same account.
  await m.stripeConnectStart('SPARK', {}, 'https://treehost.online');
  assert.equal(s.accounts, 1);
  assert.equal(m.me('SPARK').stripeStarted, true);
});

test('Stripe Connect switched off: the creator gets a plain message, staff are told once', async () => {
  const { m, s, notices } = await setup();
  const real = s.api;
  m.hooks.stripe = async (method, p, params, opts) => {
    if (method === 'POST' && p === '/accounts') throw httpError(502, "You can only create new accounts if you've signed up for Connect, which you can do at https://dashboard.stripe.com/connect.");
    return real(method, p, params, opts);
  };
  for (let i = 0; i < 2; i++) {
    await assert.rejects(() => m.stripeConnectStart('SPARK', { country: 'US' }, 'https://treehost.online'), (e) => {
      assert.equal(e.status, 400);
      assert.equal(e.code, 'STRIPE_CONNECT_OFF');
      assert.doesNotMatch(e.message, /dashboard\.stripe\.com|signed up/); // Stripe's note to us never reaches the creator
      return true;
    });
  }
  const told = notices.filter((n) => n.title === 'Stripe Connect is off');
  assert.equal(told.length, 1);
  assert.match(told[0].text, /dashboard\.stripe\.com\/connect/);
  assert.ok(!m.byCode('SPARK').stripeAccount); // nothing half-made
  // Any other refusal keeps Stripe's own reason.
  m.hooks.stripe = async () => { throw httpError(502, 'Country not supported'); };
  await assert.rejects(() => m.stripeConnectStart('SPARK', { country: 'US' }, 'https://x'), /Stripe could not start the account: Country not supported/);
});

test('not ready on Stripe yet: nothing changes; ready: it becomes the automatic payout account', async () => {
  const { m, s } = await setup();
  await m.stripeConnectStart('SPARK', { country: 'US' }, 'https://treehost.online');
  assert.equal(s.calls.find((c) => c.path === '/accounts').params.tos_acceptance, undefined); // US: the full agreement
  const waiting = await m.stripeConnectCheck('SPARK', 'alex');
  assert.equal(waiting.ready, false);
  assert.equal(waiting.waiting, 2);
  assert.equal(m.me('SPARK').payout, null);
  s.ready = true;
  const r = await m.stripeConnectCheck('SPARK', 'alex');
  assert.equal(r.ready, true);
  assert.equal(r.moved, true);
  assert.equal(r.payout.method, 'stripe');
  assert.equal(r.payout.connected, true);
  assert.equal(r.payout.automatic, true);
  assert.equal(r.payout.destination, 'Stripe (connected, ••••4567)');
  assert.equal(m.row(m.byCode('SPARK')).payout.stripeAccount, 'acct_TEST1234567'); // staff see the account
  assert.equal((await m.stripeConnectCheck('SPARK', 'alex')).moved, false); // checked again: no second "changed" email
});

test('due: Tree Host sends the transfer itself, writes it in the ledger and tells the creator', async () => {
  const { m, s, notices, mails } = await setup();
  await connect(m, s);
  await m.postCommission(sub('sub_1', 9000)); // 10% = 900: below the 10 USD default minimum
  await flush();
  assert.equal(s.transfers.length, 0);
  await m.postCommission(sub('sub_2', 3000)); // 1200: due
  await flush();
  assert.equal(s.transfers.length, 1);
  assert.equal(s.transfers[0].amount, 1200);
  assert.equal(s.transfers[0].destination, 'acct_TEST1234567');
  const me = m.me('SPARK');
  assert.equal(me.stats.balanceCents, 0);
  assert.equal(me.stats.paidOutCents, 1200);
  assert.equal(me.payout.due, false);
  const entry = m.ledger.find((e) => e.type === 'payout');
  assert.equal(entry.reference, 'tr_1');
  assert.equal(entry.method, 'stripe');
  assert.equal(entry.by, 'Tree Host (automatic)');
  assert.equal(notices.length, 0); // nothing for staff to do
  assert.ok(mails.some((x) => x.kind === 'payoutSent' && x.payload.amount === '12.00' && x.payload.ownerId === null));
});

test('Stripe refuses: staff are told once, the creator sees it is waiting, and the hourly retry pays it', async () => {
  const { m, s, notices } = await setup();
  await connect(m, s);
  s.failNext = 'Insufficient available funds in your Stripe account';
  await m.postCommission(sub('sub_1', 12000));
  await flush();
  assert.equal(s.transfers.length, 0);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Automatic creator payout failed');
  assert.match(notices[0].text, /Insufficient available funds/);
  assert.match(m.me('SPARK').payout.problem, /retry every hour/); // the creator gets the plain version
  assert.match(m.row(m.byCode('SPARK')).payout.problem, /Insufficient/); // staff get Stripe's words
  s.failNext = 'Still not available';
  await m.retryStripePayouts();
  assert.equal(notices.length, 1); // told once per payout, not every hour
  await m.retryStripePayouts();
  assert.equal(s.transfers.length, 1);
  assert.equal(m.me('SPARK').stats.balanceCents, 0);
  assert.equal(m.me('SPARK').payout.problem, null);
  // each try had its own idempotency key, so a refused try doesn't block the next
  const keys = s.calls.filter((c) => c.method === 'POST' && c.path === '/transfers').map((c) => c.opts.idempotencyKey);
  assert.equal(new Set(keys).size, keys.length);
});

test('never twice: a transfer Stripe made but whose answer was lost is found, not sent again', async () => {
  const { m, s } = await setup();
  await connect(m, s);
  s.loseAnswerNext = true;
  await m.postCommission(sub('sub_1', 12000));
  await flush();
  assert.equal(s.transfers.length, 1); // the money went out...
  assert.equal(m.me('SPARK').stats.balanceCents, 1200); // ...but Tree Host didn't hear back
  await m.retryStripePayouts();
  await m.retryStripePayouts();
  assert.equal(s.transfers.length, 1); // still one transfer
  assert.equal(m.ledger.filter((e) => e.type === 'payout').length, 1);
  assert.equal(m.me('SPARK').stats.balanceCents, 0);
});

test('paused, or no Stripe key: nothing is sent; Stripe is only connected with its button', async () => {
  const { m, s } = await setup();
  await connect(m, s);
  const r = await m.setPayout('SPARK', { keep: true, auto: false, minCents: 500 }, 'alex');
  assert.equal(r.payout.connected, true);
  assert.equal(r.payout.minCents, 500);
  await m.postCommission(sub('sub_1', 12000));
  await flush();
  await m.retryStripePayouts();
  assert.equal(s.transfers.length, 0);
  m.hooks.stripeReady = () => false;
  await m.setPayout('SPARK', { keep: true, auto: true }, 'alex');
  await flush();
  assert.equal(s.transfers.length, 0);
  assert.equal(m.me('SPARK').stripeConnect, false);
  await assert.rejects(() => m.setPayout('SPARK', { method: 'stripe' }, 'alex'), /Connect with Stripe/);
  await assert.rejects(() => m.stripeConnectStart('SPARK', { country: 'US' }, 'https://x'), /not set up/);
});
