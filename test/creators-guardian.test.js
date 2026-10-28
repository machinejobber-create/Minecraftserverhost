'use strict';
// Creators under 18 (src/creators.js): they can't agree to the Creator Agreement themselves; their parent or legal
// guardian approves it from a one-time emailed link. Under 13 can't join. Run: node --test test/creators-guardian.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');
const { Creators, AGREEMENT_VERSION } = require('../src/creators');

store.save = () => Promise.resolve();
store.load = () => Promise.resolve(undefined);

function setup() {
  const m = new Creators();
  const mails = [];
  const notices = [];
  m.hooks.email = async (kind, payload) => { mails.push({ kind, payload }); return true; };
  m.hooks.notice = (n) => notices.push(n);
  m.hooks.userById = () => null;
  // The token only exists in the emailed link.
  const tokenOf = (mail) => new URL(mail.payload.link).searchParams.get('t');
  return { m, mails, notices, tokenOf };
}
const kid = { name: 'Sam', email: 'sam@example.com', handle: '@samplays', platform: 'YouTube' };
const mom = { name: 'Pat Doe', email: 'pat@example.com', relationship: 'parent' };

test('ages: under 13 refused, 13-17 cannot tick the box themselves and needs a guardian, a missing age refused', async () => {
  const { m } = setup();
  await assert.rejects(() => m.apply({ ...kid, agree: true }, '1.0.0.1', 'https://x'), /how old/);
  await assert.rejects(() => m.apply({ ...kid, age: 'child', agree: true }, '1.0.0.2', 'https://x'), /13 or older/);
  await assert.rejects(() => m.apply({ ...kid, age: 'minor' }, '1.0.0.3', 'https://x'), /parent or guardian's full name/);
  await assert.rejects(() => m.apply({ ...kid, age: 'minor', guardian: { ...mom, email: 'SAM@example.com' } }, '1.0.0.4', 'https://x'), /their own email/);
  await assert.rejects(() => m.apply({ ...kid, age: 'minor', guardian: { ...mom, relationship: 'uncle' } }, '1.0.0.5', 'https://x'), /legal guardian/);
  assert.equal(m.applications.length, 0);
});

test('a minor applies: the guardian is emailed a one-time link; nothing is agreed until they approve', async () => {
  const { m, mails, notices, tokenOf } = setup();
  const r = await m.apply({ ...kid, age: 'minor', agree: true, guardian: mom }, '2.0.0.1', 'https://treehost.online');
  assert.equal(r.guardian.email, 'p***@example.com'); // masked back to the applicant
  const app = m.applications[0];
  assert.equal(app.minor, true);
  assert.equal(app.agreement, null); // ticking the box as a minor counts for nothing
  const mail = mails.find((x) => x.kind === 'guardianConsent');
  assert.equal(mail.payload.to, 'pat@example.com');
  assert.equal(mail.payload.childName, 'Sam');
  assert.match(mail.payload.link, /^https:\/\/treehost\.online\/creator-consent\?t=/);
  const token = tokenOf(mail);
  assert.ok(!JSON.stringify(m.applications).includes(token)); // only its hash is stored
  const row = m.applicationsList().pending[0];
  assert.equal(row.minor, true);
  assert.equal(row.agreed, false);
  assert.equal(row.guardian.email, 'pat@example.com'); // staff see who to contact
  assert.equal(row.consent, undefined);

  const info = m.consentInfo(token);
  assert.equal(info.childName, 'Sam');
  assert.equal(info.relationship, 'parent');
  await assert.rejects(() => m.consentDecide(token, { approve: true, name: 'x', version: AGREEMENT_VERSION }), /full name/);
  await assert.rejects(() => m.consentDecide(token, { approve: true, name: 'Pat Doe', version: '2000-01-01' }), (e) => e.status === 409);
  const ok = await m.consentDecide(token, { approve: true, name: 'Pat Doe', version: AGREEMENT_VERSION });
  assert.equal(ok.approved, true);
  assert.equal(ok.stage, 'application'); // not a creator yet: staff review the application next (the parent page says so)
  assert.equal(m.applicationsList().pending[0].agreed, true);
  assert.ok(notices.some((n) => n.title === 'Parent/guardian approved'));
  // The link works once.
  assert.throws(() => m.consentInfo(token), /expired or was already used/);

  // Accepted: the creator starts with the guardian's approval, and their dashboard is open.
  const acc = await m.review(app.id, { accept: true }, 'staff');
  const c = m.byCode(acc.creator.code);
  assert.equal(m.agreed(c), true);
  assert.equal(c.agreement.via, 'guardian');
  assert.equal(c.agreement.guardian.email, 'pat@example.com');
  assert.equal(m.me(c.code).agreement.required, false);
});

test('accepted before the guardian answered: the same link then signs for the creator', async () => {
  const { m, mails, tokenOf } = setup();
  await m.apply({ ...kid, age: 'minor', guardian: mom }, '3.0.0.1', 'https://x');
  const acc = await m.review(m.applications[0].id, { accept: true }, 'staff');
  const c = m.byCode(acc.creator.code);
  assert.equal(m.me(c.code).agreement.required, true);
  assert.equal(m.me(c.code).agreement.guardian.name, 'Pat Doe'); // the dashboard says who it's waiting for
  assert.equal(m.row(c).guardianPending.email, 'pat@example.com');
  await m.consentDecide(tokenOf(mails[0]), { approve: true, name: 'Pat Doe', version: AGREEMENT_VERSION });
  assert.equal(m.agreed(c), true);
  assert.equal(m.row(c).guardianPending, null);
});

test('declined: nothing is agreed, staff are told, and the link is spent', async () => {
  const { m, mails, notices, tokenOf } = setup();
  await m.apply({ ...kid, age: 'minor', guardian: mom }, '4.0.0.1', 'https://x');
  const token = tokenOf(mails[0]);
  assert.deepEqual(await m.consentDecide(token, { approve: false }), { approved: false });
  const row = m.applicationsList().pending[0];
  assert.equal(row.agreed, false);
  assert.ok(row.guardianDeclined);
  assert.ok(notices.some((n) => n.title === 'Parent/guardian declined'));
  await assert.rejects(() => m.consentDecide(token, { approve: true, name: 'Pat Doe', version: AGREEMENT_VERSION }), /expired/);
});

test('from the dashboard: a minor asks their guardian; an adult-only signature is refused for them', async () => {
  const { m, mails, tokenOf } = setup();
  await m.create({ name: 'Sam', code: 'SAMP' }, 'owner');
  await assert.rejects(() => m.acceptAgreement('SAMP', { version: AGREEMENT_VERSION, name: 'Sam Kid' }, { id: 'u1' }), /18 or older/);
  const r = await m.requestGuardianConsent('SAMP', { guardian: mom }, { id: 'u1', username: 'sam', email: 'sam@example.com' }, 'https://x');
  assert.equal(r.guardian.relationship, 'parent');
  await assert.rejects(() => m.requestGuardianConsent('SAMP', { guardian: { ...mom, email: 'sam@example.com' } }, { id: 'u1', email: 'sam@example.com' }, 'https://x'), /their own email/);
  await m.consentDecide(tokenOf(mails[0]), { approve: true, name: 'Pat Doe', version: AGREEMENT_VERSION });
  assert.equal(m.agreed(m.byCode('SAMP')), true);
  await assert.rejects(() => m.requestGuardianConsent('SAMP', { guardian: mom }, { id: 'u1' }, 'https://x'), (e) => e.status === 409);
});

test('a guardian address gets at most 3 emails a day; a dead link or no email service is a clear error', async () => {
  const { m } = setup();
  for (let i = 0; i < 3; i++) await m.apply({ ...kid, email: `k${i}@example.com`, age: 'minor', guardian: mom }, `5.0.0.${i}`, 'https://x');
  await assert.rejects(() => m.apply({ ...kid, email: 'k9@example.com', age: 'minor', guardian: mom }, '5.0.1.0', 'https://x'), (e) => e.status === 429);
  assert.throws(() => m.consentInfo('not-a-real-token-at-all-0000'), (e) => e.status === 404);
  // expired
  const { m: m2, mails, tokenOf } = setup();
  await m2.apply({ ...kid, age: 'minor', guardian: mom }, '6.0.0.1', 'https://x');
  m2.applications[0].consent.expiresAt = Date.now() - 1;
  assert.throws(() => m2.consentInfo(tokenOf(mails[0])), /expired/);
});

test("the email can't be sent: never a dead end. The request is kept, staff are told once, and the hourly retry sends it", async () => {
  const m = new Creators();
  const notices = [];
  const mails = [];
  let mailWorks = false;
  m.hooks.notice = (n) => notices.push(n);
  m.hooks.email = async (kind, payload) => { if (!mailWorks) return false; mails.push({ kind, payload }); return true; };
  const r = await m.apply({ ...kid, age: 'minor', guardian: mom }, '7.0.0.1', 'https://treehost.online');
  assert.equal(r.ok, true);
  assert.equal(r.guardian.unsent, true);
  assert.equal(m.applications.length, 1);
  assert.equal(notices.filter((n) => n.title === "Couldn't email a parent/guardian").length, 1);
  await m.retryGuardianEmails(); // still no email: no second notice
  assert.equal(notices.filter((n) => n.title === "Couldn't email a parent/guardian").length, 1);
  mailWorks = true;
  await m.retryGuardianEmails();
  assert.equal(mails.length, 1);
  assert.equal(mails[0].payload.to, 'pat@example.com');
  assert.equal(m.applications[0].consent.unsent, undefined);
  const token = new URL(mails[0].payload.link).searchParams.get('t');
  assert.equal(m.consentInfo(token).childName, 'Sam');
  // the same from the dashboard
  mailWorks = false;
  await m.create({ name: 'Sam', code: 'SAMQ' }, 'owner');
  const d = await m.requestGuardianConsent('SAMQ', { guardian: { ...mom, email: 'pat2@example.com' } }, { id: 'u2' }, 'https://x');
  assert.equal(d.guardian.unsent, true);
  assert.equal(m.me('SAMQ').agreement.guardian.unsent, true);
});
test('applied while signed in: accepting links that account and makes it a creator; staff roles are never changed', async () => {
  const { m } = setup();
  const kidAcct = { id: 'u-kid', username: 'testkid', role: 'customer' };
  const staffAcct = { id: 'u-staff', username: 'helper', role: 'staff' };
  const accounts = { 'u-kid': kidAcct, 'u-staff': staffAcct };
  const roles = [];
  m.hooks.userById = (id) => accounts[id] || null;
  m.hooks.saveAccount = async () => {};
  m.hooks.promoExists = () => false;
  m.hooks.setCreatorRole = async (acct, platform) => { if (acct.role === 'customer') { roles.push([acct.username, platform]); acct.role = 'youtuber'; } };
  await m.apply({ ...kid, age: 'adult', agree: true }, '8.0.0.1', 'https://x', kidAcct);
  assert.equal(m.applications[0].accountId, 'u-kid');
  const r = await m.review(m.applications[0].id, { accept: true }, 'staff');
  assert.equal(r.account.username, 'testkid'); // linked without staff typing it
  assert.equal(kidAcct.creatorCode, r.creator.code);
  assert.equal(m.byCode(r.creator.code).ownerId, 'u-kid'); // their own creator dashboard
  assert.deepEqual(roles, [['testkid', 'YouTube']]);
  assert.equal(kidAcct.role, 'youtuber');
  // a staff member applying keeps their staff role
  await m.apply({ ...kid, name: 'Helper', email: 'helper@example.com', handle: '@helper', age: 'adult', agree: true }, '8.0.0.2', 'https://x', staffAcct);
  await m.review(m.applications[1].id, { accept: true }, 'staff');
  assert.equal(staffAcct.role, 'staff');
});

test('no answer after 10 days: one reminder with its own link; both links work until one is used', async () => {
  const { m, mails, tokenOf } = setup();
  await m.apply({ ...kid, age: 'minor', agree: true, guardian: mom }, '2.0.0.9', 'https://treehost.online');
  const app = m.applications[0];
  const first = tokenOf(mails.find((x) => x.kind === 'guardianConsent'));
  const expiresAt = app.consent.expiresAt;

  // Day 9: nothing yet.
  app.consent.sentAt = Date.now() - 9 * 24 * 60 * 60 * 1000;
  await m.retryGuardianEmails();
  assert.equal(mails.filter((x) => x.kind === 'guardianConsent').length, 1);

  // Day 10: one reminder, same expiry, its own link.
  app.consent.sentAt = Date.now() - 10 * 24 * 60 * 60 * 1000;
  await m.retryGuardianEmails();
  const sent = mails.filter((x) => x.kind === 'guardianConsent');
  assert.equal(sent.length, 2);
  assert.equal(sent[1].payload.reminder, true);
  assert.equal(sent[1].payload.expiresAt, expiresAt);
  const second = tokenOf(sent[1]);
  assert.notEqual(second, first);
  assert.ok(m.consentInfo(first) && m.consentInfo(second)); // both work
  assert.ok(m.applicationsList().pending[0].guardian); // still waiting

  // Only one reminder.
  await m.retryGuardianEmails();
  assert.equal(mails.filter((x) => x.kind === 'guardianConsent').length, 2);

  // The first email's link signs; then neither works.
  await m.consentDecide(first, { approve: true, name: 'Pat Doe', version: AGREEMENT_VERSION });
  assert.throws(() => m.consentInfo(first), /expired or was already used/);
  assert.throws(() => m.consentInfo(second), /Ask for a new one/);
});

test('an expired request gets no reminder', async () => {
  const { m, mails } = setup();
  await m.apply({ ...kid, age: 'minor', agree: true, guardian: mom }, '2.0.0.10', 'https://treehost.online');
  const app = m.applications[0];
  app.consent.sentAt = Date.now() - 15 * 24 * 60 * 60 * 1000;
  app.consent.expiresAt = Date.now() - 1;
  await m.retryGuardianEmails();
  assert.equal(mails.filter((x) => x.kind === 'guardianConsent').length, 1);
});
