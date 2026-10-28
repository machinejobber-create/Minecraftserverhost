'use strict';
// Automatic creator payouts beyond Stripe (src/payout-rails.js + src/creators.js): PayPal, Venmo through PayPal, bank
// transfers through Wise, payouts on their way and payouts that come back, the payout desk for methods with no API, and
// gift cards being retired. Fake services stand in for PayPal and Wise: no network, no keys.
// Run: node --test test/creators-payouts.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');
const { Creators, AGREEMENT_VERSION, payoutHintFor, payLink } = require('../src/creators');
const { paypalRail, wiseRail, stableUuid } = require('../src/payout-rails');

store.save = () => Promise.resolve();
store.load = () => Promise.resolve(undefined);
const flush = () => new Promise((r) => setTimeout(r, 20));

/** A fake rail (the shape creators.js uses): sends, then answers status() with whatever the test sets. */
function fakeRail() {
  const f = { sent: [], states: {}, failNext: null, ready: true };
  f.rail = {
    ready: () => f.ready,
    async send(args) {
      if (f.failNext) { const m = f.failNext; f.failNext = null; throw Object.assign(new Error(m), { status: 502 }); }
      const prior = f.sent.find((s) => s.key === args.key);
      if (prior) return { id: prior.id, state: 'pending' }; // the services answer a repeat with the first payout
      const id = `PAY-${f.sent.length + 1}`;
      f.sent.push({ ...args, id });
      return { id, state: 'pending' };
    },
    async status(id) { return f.states[id] || { state: 'pending' }; },
  };
  return f;
}

async function setup({ paypal = true, wise = true } = {}) {
  const m = new Creators();
  const pp = fakeRail();
  const wi = fakeRail();
  pp.ready = paypal;
  wi.ready = wise;
  const notices = [];
  const mails = [];
  m.hooks.rails = { paypal: pp.rail, wise: wi.rail };
  m.hooks.notice = (n) => notices.push(n);
  m.hooks.email = async (kind, payload) => mails.push({ kind, payload });
  m.hooks.userById = (id) => (id === 'u1' ? { id: 'u1', username: 'ender', creatorCode: 'SPARK' } : null);
  await m.create({ name: 'Alex', code: 'SPARK' }, 'owner');
  m.byCode('SPARK').agreement = { version: AGREEMENT_VERSION, at: 1, name: 'Alex', via: 'dashboard' };
  return { m, pp, wi, notices, mails };
}
const sub = (id, priceCents) => ({ id, userId: 'u1', priceCents, discountCents: 0, planName: 'Oak' });

test('PayPal: sent by itself the moment the minimum is reached, on its way until PayPal says it landed', async () => {
  const { m, pp, mails } = await setup();
  await m.setPayout('SPARK', { method: 'paypal', paypalEmail: 'alex@example.com', minCents: 500 }, 'alex');
  assert.equal(m.me('SPARK').payout.automatic, true);
  assert.equal(m.me('SPARK').payout.rail, 'PayPal');
  await m.postCommission(sub('s1', 6000)); // 10% = 600: due
  await flush();
  assert.equal(pp.sent.length, 1);
  assert.equal(pp.sent[0].amountCents, 600);
  assert.equal(pp.sent[0].wallet, 'PAYPAL');
  assert.equal(pp.sent[0].to, 'alex@example.com');
  const c = m.byCode('SPARK');
  assert.equal(c.stats.balanceCents, 0);
  const line = m.ledger.find((e) => e.type === 'payout');
  assert.equal(line.pending, true);
  assert.equal(line.rail, 'paypal');
  assert.equal(m.me('SPARK').payout.onTheWay.amountCents, 600);
  assert.match(m.me('SPARK').recent[0].label, /on its way/);
  assert.equal(mails.find((x) => x.kind === 'payoutSent').payload.via, 'PayPal');
  // Still pending: nothing changes. Landed: it's settled.
  await m.checkPendingPayouts();
  assert.equal(line.pending, true);
  pp.states[line.reference] = { state: 'paid' };
  await m.checkPendingPayouts();
  assert.equal(line.pending, false);
  assert.ok(line.settledAt);
  assert.equal(m.me('SPARK').payout.onTheWay, null);
  // Asked again: never sent twice.
  await m.retryPayouts();
  assert.equal(pp.sent.length, 1);
});

test('Venmo goes through PayPal Payouts to the Venmo username; bank transfers through Wise', async () => {
  const { m, pp, wi } = await setup();
  await m.setPayout('SPARK', { method: 'venmo', handle: '@alex-spark', minCents: 500 }, 'alex');
  await m.postCommission(sub('s1', 6000));
  await flush();
  assert.equal(pp.sent[0].wallet, 'VENMO');
  assert.equal(pp.sent[0].to, 'alex-spark');
  assert.match(pp.sent[0].note, /SPARK/);
  await m.setPayout('SPARK', { method: 'iban', iban: 'DE89 3704 0044 0532 0130 00', holder: 'Alex Spark', minCents: 500 }, 'alex');
  await m.postCommission(sub('s2', 9000));
  await flush();
  assert.equal(wi.sent.length, 1);
  assert.equal(wi.sent[0].iban, 'DE89370400440532013000');
  assert.equal(wi.sent[0].holder, 'Alex Spark');
  assert.equal(wi.sent[0].amountCents, 900);
});

test('a payout that comes back: back on the balance, staff and creator told, no resend to the same place', async () => {
  const { m, pp, notices, mails } = await setup();
  await m.setPayout('SPARK', { method: 'paypal', paypalEmail: 'wrong@example.com', minCents: 500 }, 'alex');
  await m.postCommission(sub('s1', 6000));
  await flush();
  const line = m.ledger.find((e) => e.type === 'payout');
  pp.states[line.reference] = { state: 'failed', reason: 'PayPal says returned' };
  await m.checkPendingPayouts();
  const c = m.byCode('SPARK');
  assert.equal(c.stats.balanceCents, 600);
  assert.equal(c.stats.paidOutCents, 0);
  assert.equal(m.ledger.filter((e) => e.type === 'payout_return').length, 1);
  assert.ok(notices.some((n) => n.title === 'Creator payout came back'));
  assert.equal(mails.find((x) => x.kind === 'payoutReturned').payload.amount, '6.00');
  const view = m.me('SPARK').payout;
  assert.ok(view.blocked);
  assert.equal(view.automatic, false);
  await flush();
  await m.retryPayouts();
  assert.equal(pp.sent.length, 1); // not sent to the same address again
  // The ledger is the truth: a reload gives the same balance.
  m.reconcile(true);
  assert.equal(c.stats.balanceCents, 600);
  // A new address clears the hold, and the balance is sent there.
  await m.setPayout('SPARK', { method: 'paypal', paypalEmail: 'alex@example.com', minCents: 500 }, 'alex');
  await flush();
  assert.equal(pp.sent.length, 2);
  assert.equal(pp.sent[1].to, 'alex@example.com');
  assert.equal(c.stats.balanceCents, 0);
});

test('a refusal is retried hourly and staff are told once', async () => {
  const { m, pp, notices } = await setup();
  pp.failNext = 'PayPal: INSUFFICIENT_FUNDS';
  await m.setPayout('SPARK', { method: 'paypal', paypalEmail: 'alex@example.com', minCents: 500 }, 'alex');
  await m.postCommission(sub('s1', 6000));
  await flush();
  assert.equal(pp.sent.length, 0);
  assert.equal(notices.filter((n) => n.title === 'Automatic creator payout failed').length, 1);
  assert.ok(m.me('SPARK').payout.problem);
  await m.retryPayouts();
  assert.equal(pp.sent.length, 1);
  assert.equal(m.me('SPARK').payout.problem, null);
});

test('the payout desk: Cash App, Ko-fi and Buy Me a Coffee get a pay link and daily reminders until marked', async () => {
  const { m, pp, notices } = await setup();
  await m.setPayout('SPARK', { method: 'cashapp', handle: '$alexspark', minCents: 500 }, 'alex');
  await m.postCommission(sub('s1', 6000));
  await flush();
  assert.equal(pp.sent.length, 0);
  const c = m.byCode('SPARK');
  const staff = m.payoutView(c, true);
  assert.equal(staff.automatic, false);
  assert.equal(staff.payLink, 'https://cash.app/$alexspark/6.00');
  assert.ok(notices.some((n) => n.title === 'Creator payout due'));
  const mine = m.me('SPARK').payout;
  assert.ok(mine.deskBy > Date.now());
  assert.equal(mine.payLink, undefined); // the creator never sees staff's link
  // A day later: reminded once; the same day again: not twice. Three days: overdue.
  const day = 24 * 60 * 60 * 1000;
  await m.remindPayoutDesk(c.payout.dueSince + day + 1);
  await m.remindPayoutDesk(c.payout.dueSince + day + 2);
  assert.equal(notices.filter((n) => n.title === 'Creator payout still due').length, 1);
  await m.remindPayoutDesk(c.payout.dueSince + 3 * day + 5);
  assert.equal(notices.filter((n) => n.title === 'Creator payout overdue').length, 1);
  // Staff mark it: no more reminders.
  await m.markPayout('SPARK', { amountCents: 600, method: 'cashapp', reference: 'CASH-123' }, 'owner');
  await m.remindPayoutDesk(c.payout.dueSince + 9 * day);
  assert.equal(c.payout.dueSince, null);
  assert.equal(notices.filter((n) => /still due|overdue/.test(n.title)).length, 2);
});

test('without PayPal or Wise keys those methods go to the payout desk too, and the hint says so', async () => {
  const { m, pp } = await setup({ paypal: false, wise: false });
  await m.setPayout('SPARK', { method: 'paypal', paypalEmail: 'alex@example.com', minCents: 500 }, 'alex');
  await m.postCommission(sub('s1', 6000));
  await flush();
  assert.equal(pp.sent.length, 0);
  assert.equal(m.me('SPARK').payout.automatic, false);
  assert.doesNotMatch(m.me('SPARK').payoutHint, /PayPal/);
  assert.deepEqual(m.me('SPARK').automaticMethods, { stripe: false, paypal: false, venmo: false, iban: false, cashapp: false, kofi: false, bmac: false });
  assert.match(payoutHintFor({ paypal: true, venmo: true, iban: true }), /^PayPal, Venmo and bank transfer payouts are sent automatically/);
  assert.equal(payLink({ method: 'venmo', handle: 'alex' }, 1234), 'https://venmo.com/alex?txn=pay&amount=12.34&note=Tree%20Host%20creator%20payout');
  assert.equal(payLink({ method: 'kofi', handle: 'alex' }, 1234), 'https://ko-fi.com/alex');
});

test('gift cards are retired: a gift card payout account is cleared on load and the creator is asked to choose again', async () => {
  const { m } = await setup();
  const c = m.byCode('SPARK');
  c.payout = { method: 'giftcard', giftcard: 'amazon', giftEmail: 'a@b.co', auto: true, minCents: 1000 };
  m.normalize(c);
  assert.equal(c.payout, null);
  assert.match(m.me('SPARK').payoutRetired, /Gift cards are no longer/);
  await assert.rejects(() => m.setPayout('SPARK', { method: 'giftcard', giftcard: 'amazon', giftEmail: 'a@b.co' }, 'alex'), (e) => e.status === 400);
  await m.setPayout('SPARK', { method: 'paypal', paypalEmail: 'alex@example.com' }, 'alex');
  assert.equal(m.me('SPARK').payoutRetired, null);
});

// ----- the PayPal and Wise clients, against fake APIs -----

function fakeFetch(handler) {
  const calls = [];
  const f = async (url, opts = {}) => {
    const call = { url, method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body ? (String(opts.body).startsWith('{') ? JSON.parse(opts.body) : opts.body) : null };
    calls.push(call);
    const [status, json] = handler(call);
    return { ok: status < 400, status, json: async () => json, headers: { get: () => null } };
  };
  f.calls = calls;
  return f;
}

test('PayPal client: one token, a payout batch with a request id, Venmo by username, statuses mapped', async () => {
  const f = fakeFetch((c) => {
    if (c.url.endsWith('/v1/oauth2/token')) return [200, { access_token: 'tok', expires_in: 3600 }];
    if (c.url.endsWith('/v1/payments/payouts') && c.method === 'POST') return [201, { batch_header: { payout_batch_id: 'BATCH1' } }];
    if (c.url.endsWith('/v1/payments/payouts/BATCH1')) return [200, { items: [{ transaction_status: 'SUCCESS' }] }];
    if (c.url.endsWith('/v1/payments/payouts/BATCH2')) return [200, { items: [{ transaction_status: 'UNCLAIMED' }] }];
    if (c.url.endsWith('/v1/payments/payouts/BATCH3')) return [200, { items: [{ transaction_status: 'RETURNED' }] }];
    return [404, { message: 'nope' }];
  });
  const r = paypalRail({ fetchImpl: f, settings: { id: 'id', secret: 'sec', live: false } });
  assert.equal(r.ready(), true);
  const sent = await r.send({ amountCents: 1234, key: 'cr_1-99', wallet: 'VENMO', to: 'alex', note: 'Thanks', code: 'SPARK' });
  assert.deepEqual(sent, { id: 'BATCH1', state: 'pending' });
  const post = f.calls.find((c) => c.url.endsWith('/v1/payments/payouts'));
  assert.ok(post.url.startsWith('https://api-m.sandbox.paypal.com'));
  assert.equal(post.headers['PayPal-Request-Id'], 'treehost-cr_1-99');
  assert.equal(post.body.sender_batch_header.sender_batch_id, 'cr_1-99');
  assert.deepEqual(post.body.items[0].amount, { value: '12.34', currency: 'USD' });
  assert.equal(post.body.items[0].recipient_wallet, 'VENMO');
  assert.equal(post.body.items[0].recipient_type, 'USER_HANDLE');
  assert.equal((await r.status('BATCH1')).state, 'paid');
  assert.equal((await r.status('BATCH2')).state, 'pending');
  assert.equal((await r.status('BATCH3')).state, 'failed');
  assert.equal(f.calls.filter((c) => c.url.endsWith('/oauth2/token')).length, 1); // the token is reused
  assert.equal(paypalRail({ settings: { id: '', secret: '' } }).ready(), false);
});

test('Wise client: quote, recipient, transfer with a stable id, paid from the balance; statuses mapped', async () => {
  const f = fakeFetch((c) => {
    if (c.url.endsWith('/v3/profiles/7/quotes')) return [200, { id: 'Q1' }];
    if (c.url.endsWith('/v1/accounts')) return [200, { id: 55 }];
    if (c.url.endsWith('/v1/transfers') && c.method === 'POST') return [200, { id: 900 }];
    if (c.url.endsWith('/v3/profiles/7/transfers/900/payments')) return [201, { status: 'COMPLETED' }];
    if (c.url.endsWith('/v1/transfers/900')) return [200, { status: 'outgoing_payment_sent' }];
    if (c.url.endsWith('/v1/transfers/901')) return [200, { status: 'bounced_back' }];
    return [404, {}];
  });
  const r = wiseRail({ fetchImpl: f, settings: { token: 't', profile: '7', live: false } });
  const sent = await r.send({ amountCents: 2500, key: 'cr_1-5', iban: 'DE89370400440532013000', holder: 'Alex Spark', code: 'SPARK' });
  assert.deepEqual(sent, { id: '900', state: 'pending' });
  const quote = f.calls.find((c) => c.url.endsWith('/quotes'));
  assert.deepEqual([quote.body.sourceCurrency, quote.body.targetCurrency, quote.body.sourceAmount], ['USD', 'EUR', 25]);
  const acct = f.calls.find((c) => c.url.endsWith('/v1/accounts'));
  assert.equal(acct.body.details.IBAN, 'DE89370400440532013000');
  const tr = f.calls.find((c) => c.url.endsWith('/v1/transfers'));
  assert.equal(tr.body.customerTransactionId, stableUuid('cr_1-5'));
  assert.match(tr.body.customerTransactionId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(stableUuid('cr_1-5'), stableUuid('cr_1-5'));
  assert.equal((await r.status('900')).state, 'paid');
  assert.equal((await r.status('901')).state, 'failed');
});
