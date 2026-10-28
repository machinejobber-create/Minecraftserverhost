'use strict';
// The Creator Agreement (src/creators.js): nobody applies without agreeing, the dashboard shows nothing but the agreement
// until it's signed, payouts wait for it, and a new version asks again. Run: node --test test/creators-agreement.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');
const { Creators, AGREEMENT_VERSION } = require('../src/creators');

store.save = () => Promise.resolve();
store.load = () => Promise.resolve(undefined);

async function setup() {
  const m = new Creators();
  const notices = [];
  const log = [];
  m.hooks.notice = (n) => notices.push(n);
  m.hooks.activity = (kind, who, text) => log.push(text);
  m.hooks.userById = (id) => (id === 'u1' ? { id: 'u1', username: 'ender', creatorCode: 'SPARK' } : null);
  await m.create({ name: 'Alex', code: 'SPARK' }, 'owner');
  return { m, notices, log };
}
const sub = (id, priceCents) => ({ id, userId: 'u1', priceCents, discountCents: 0, planName: 'Sapling' });

test('the page and the code carry the same version', () => {
  const page = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'creator-agreement.html'), 'utf8');
  assert.match(page, new RegExp(`Version <b>${AGREEMENT_VERSION}</b>`));
});

test('applying needs the box ticked; the agreement is recorded with the application', async () => {
  const m = new Creators();
  const base = { name: 'Eve', email: 'eve@example.com', platform: 'YouTube', age: 'adult' };
  await assert.rejects(() => m.apply(base, '1.1.1.1'), /Creator Agreement/);
  await assert.rejects(() => m.apply({ ...base, agree: 'yes', age: 'adult' }, '1.1.1.2'), /Creator Agreement/); // exactly true
  await m.apply({ ...base, agree: true, age: 'adult' }, '1.1.1.3');
  assert.equal(m.applications[0].agreement.version, AGREEMENT_VERSION);
});

test('accepted from an application they agreed in: already signed', async () => {
  const m = new Creators();
  await m.apply({ name: 'Eve', email: 'eve@example.com', handle: '@eve', platform: 'YouTube', agree: true, age: 'adult' }, '2.2.2.2');
  const r = await m.review(m.applications[0].id, { accept: true }, 'staff');
  const c = m.byCode(r.creator.code);
  assert.equal(m.agreed(c), true);
  assert.equal(c.agreement.via, 'application');
  assert.equal(c.agreement.name, 'Eve');
  assert.equal(m.me(c.code).agreement.required, false);
});

test('not signed: the dashboard is only the agreement, with no money, links or payout details', async () => {
  const { m } = await setup();
  const me = m.me('SPARK');
  assert.deepEqual(Object.keys(me).sort(), ['agreement', 'code', 'found']);
  assert.equal(me.agreement.required, true);
  assert.equal(me.agreement.version, AGREEMENT_VERSION);
  assert.equal(me.agreement.url, '/creator-agreement');
  assert.equal(m.row(m.byCode('SPARK')).agreement, null); // staff see it isn't signed
  assert.equal(m.lookup('SPARK').stats.payingReferrals, 0); // the public code lookup is unaffected
});

test('signing: the current version and a name; then the dashboard opens and staff see who signed', async () => {
  const { m, log } = await setup();
  await assert.rejects(() => m.acceptAgreement('SPARK', { adult: true, version: '2000-01-01', name: 'Alex Smith' }, { id: 'u9' }), (e) => e.status === 409);
  await assert.rejects(() => m.acceptAgreement('SPARK', { adult: true, version: AGREEMENT_VERSION, name: ' ' }, { id: 'u9' }), /full name/);
  const r = await m.acceptAgreement('SPARK', { adult: true, version: AGREEMENT_VERSION, name: '  Alex   Smith\u0007 ' }, { id: 'u9', username: 'alex' });
  assert.equal(r.agreement.required, false);
  const me = m.me('SPARK');
  assert.equal(me.agreement.required, false);
  assert.ok(me.stats); // the dashboard is open
  const row = m.row(m.byCode('SPARK')).agreement;
  assert.equal(row.name, 'Alex Smith');
  assert.equal(row.userId, 'u9');
  assert.equal(row.via, 'dashboard');
  assert.equal(row.current, true);
  assert.ok(log.some((t) => /agreed to the Creator Agreement/.test(t)));
});

test('payouts wait for the agreement, and become due the moment it is signed', async () => {
  const { m, notices } = await setup();
  await m.setPayout('SPARK', { method: 'paypal', paypalEmail: 'alex@example.com', minCents: 500 }, 'alex');
  await m.postCommission(sub('sub_1', 9000)); // 900 owed, over the minimum
  assert.equal(m.byCode('SPARK').payout.dueSince, null);
  assert.equal(notices.length, 0);
  await m.acceptAgreement('SPARK', { adult: true, version: AGREEMENT_VERSION, name: 'Alex Smith' }, { id: 'u1' });
  assert.ok(m.byCode('SPARK').payout.dueSince);
  assert.equal(notices[0].title, 'Creator payout due');
});

test('an older version counts as not signed: the dashboard asks again and says it changed', async () => {
  const { m } = await setup();
  m.byCode('SPARK').agreement = { version: '2026-01-01', at: 1, name: 'Alex', via: 'dashboard' };
  const me = m.me('SPARK');
  assert.equal(me.agreement.required, true);
  assert.equal(me.agreement.previous, '2026-01-01');
  assert.equal(m.row(m.byCode('SPARK')).agreement.current, false);
  assert.equal(m.agreed(m.byCode('SPARK')), false);
});
test('saying no: the creator leaves the program. Code disabled, staff told what is still owed, the account is normal again', async () => {
  const { m, notices } = await setup();
  const mails = [];
  m.hooks.email = async (kind, payload) => mails.push({ kind, payload });
  m.hooks.updateViewerPromo = async () => null;
  await m.postCommission(sub('sub_1', 9000)); // 900 earned before
  const r = await m.declineAgreement('SPARK', { username: 'alex' });
  assert.equal(r.left, true);
  assert.equal(r.owedCents, 900);
  const c = m.byCode('SPARK');
  assert.equal(c.status, 'disabled');
  assert.equal(c.left.reason, 'declined');
  assert.equal(m.agreementStatus(c), 'declined');
  assert.deepEqual(m.me('SPARK'), { found: false }); // no agreement window any more
  const n = notices.find((x) => x.title === 'Creator declined the agreement');
  assert.match(n.text, /still owed 9\.00 USD/);
  assert.equal(mails.find((x) => x.kind === 'creatorLeft').payload.reason, 'declined');
  // a disabled code earns nothing new
  assert.equal(await m.postCommission(sub('sub_2', 9000)), null);
  // staff can still pay out what was earned before
  await m.markPayout('SPARK', { amountCents: 900, method: 'paypal', reference: 'PAYID-LEFT' }, 'staff');
  assert.equal(m.byCode('SPARK').stats.balanceCents, 0);
  // already agreed: declining isn't how you leave
  const { m: m2 } = await setup();
  await m2.acceptAgreement('SPARK', { adult: true, version: AGREEMENT_VERSION, name: 'Alex Smith' }, { id: 'u1' });
  await assert.rejects(() => m2.declineAgreement('SPARK', {}), (e) => e.status === 409);
});

test('no answer in 30 days: the code pauses; re-enabled by staff, they get a fresh 30 days and are asked again', async () => {
  const { m, notices } = await setup();
  m.hooks.updateViewerPromo = async () => null;
  const { AGREEMENT_DEADLINE } = require('../src/creators');
  const c = m.byCode('SPARK');
  const asked = m.askedAt(c);
  assert.ok(m.me('SPARK').agreement.deadline === asked + AGREEMENT_DEADLINE); // shown on the dashboard
  await m.enforceAgreementDeadline(asked + AGREEMENT_DEADLINE - 1000); // not yet
  assert.equal(c.status, 'active');
  await m.enforceAgreementDeadline(asked + AGREEMENT_DEADLINE + 1000);
  assert.equal(c.status, 'disabled');
  assert.equal(m.agreementStatus(c), 'lapsed');
  assert.ok(notices.some((x) => x.title === 'Creator paused: no answer to the agreement'));
  c.agreementAskedAt = 1; // long ago
  await m.setStatus('SPARK', false, 'staff');
  assert.equal(c.left, null);
  assert.ok(c.agreementAskedAt >= asked); // re-enabled: the 30 days start again now
  assert.equal(m.me('SPARK').agreement.required, true);
  // signed creators are never paused by the check
  await m.acceptAgreement('SPARK', { adult: true, version: AGREEMENT_VERSION, name: 'Alex Smith' }, { id: 'u1' });
  await m.enforceAgreementDeadline(Date.now() + 10 * AGREEMENT_DEADLINE);
  assert.equal(c.status, 'active');
});
