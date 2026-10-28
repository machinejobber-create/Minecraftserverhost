'use strict';
const test = require('node:test');
const assert = require('node:assert');

const { AccountRequests, KINDS, WINDOW_DAYS } = require('../src/account-requests');
const { buildExportPdf } = require('../src/account-export');

const DAY = 86400000;
const user = (over = {}) => ({
  id: 'u1', username: 'jeff', email: 'j@example.com', role: 'customer',
  mcName: 'CodingJeff', createdAt: Date.now() - 100 * DAY, lastLogin: Date.now() - DAY,
  emailVerified: true, marketingOptOut: false, tokens: [{ name: 'Laptop', createdAt: Date.now() - 10 * DAY }],
  ...over,
});

const fresh = () => {
  const ar = new AccountRequests();
  ar.hooks.userById = (id) => (id === 'u1' ? user() : null);
  const seen = [];
  ar.hooks.notice = (n) => seen.push(n);
  ar.hooks.discord = (...a) => seen.push(['discord', ...a]);
  return { ar, seen };
};

// ---------- request lifecycle ----------

test('creating an export request files it with a 14-day window and notifies staff', () => {
  const { ar, seen } = fresh();
  const { request, already } = ar.create(user(), 'export');
  assert.equal(already, false);
  assert.equal(request.kind, 'export');
  assert.equal(request.status, 'pending');
  const stored = ar.get(request.id);
  assert.equal(stored.dueAt - stored.createdAt, WINDOW_DAYS * DAY);
  assert.equal(seen.length, 2); // staff notice + discord ping
  assert.equal(seen[0].section, 'requests');
  assert.equal(seen[1][0], 'discord');
});

test('asking twice returns the same open request instead of duplicating it', () => {
  const { ar } = fresh();
  const a = ar.create(user(), 'export');
  const b = ar.create(user(), 'export');
  assert.equal(a.request.id, b.request.id);
  assert.equal(b.already, true);
  assert.equal(ar.list().length, 1);
});

test('export and delete are separate requests', () => {
  const { ar } = fresh();
  ar.create(user(), 'export');
  ar.create(user(), 'delete');
  assert.equal(ar.list().length, 2);
});

test('the customer can cancel their own pending request', () => {
  const { ar } = fresh();
  const { request } = ar.create(user(), 'delete');
  const view = ar.cancel(user(), request.id);
  assert.equal(view.status, 'cancelled');
  // And a fresh request can be filed afterwards (covered by the next test).
});

test('a cancelled request frees the slot for a new one', () => {
  const { ar } = fresh();
  const { request } = ar.create(user(), 'export');
  ar.cancel(user(), request.id);
  const again = ar.create(user(), 'export');
  assert.equal(again.already, false);
  assert.notEqual(again.request.id, request.id);
});

test('nobody can cancel or resolve another person\'s request', () => {
  const { ar } = fresh();
  const { request } = ar.create(user(), 'export');
  assert.throws(() => ar.cancel({ ...user(), id: 'u2' }, request.id), /not found/i);
  const staff = { id: 's1', username: 'staff' };
  const view = ar.resolve(request.id, 'fulfilled', staff);
  assert.equal(view.status, 'fulfilled');
  assert.throws(() => ar.resolve(request.id, 'declined', staff), /already handled/i);
});

test('the customer view hides staff internals', () => {
  const { ar } = fresh();
  const { request } = ar.create(user(), 'export');
  ar.resolve(request.id, 'fulfilled', { id: 's1', username: 'admin' }, 'sent it');
  const v = ar.forUser('u1')[0];
  assert.equal(v.status, 'fulfilled');
  assert.equal(v.handledByName, undefined);
  assert.equal(v.note, undefined);
  assert.equal(v.userId, undefined);
});

test('the staff list shows who, when it is due and days left', () => {
  const { ar } = fresh();
  ar.create(user(), 'export');
  const [r] = ar.list();
  assert.equal(r.username, 'jeff');
  assert.equal(r.email, 'j@example.com');
  assert.equal(r.daysLeft, WINDOW_DAYS);
  assert.equal(r.user.exists, true);
});

test('bad kinds and states are refused', () => {
  const { ar } = fresh();
  assert.throws(() => ar.create(user(), 'nonsense'), /Unknown request/);
  const { request } = ar.create(user(), 'export');
  assert.throws(() => ar.resolve(request.id, 'bogus', { id: 's', username: 's' }), /fulfilled, declined or cancelled/);
});

test('a two-factor reset request is due in 2 days and keeps the contact and message, cleaned', () => {
  const { ar, seen } = fresh();
  assert.equal(KINDS.mfa, 'Two-factor reset');
  const { request } = ar.create(user(), 'mfa', { contact: '  jeff#1234\n', message: `lost my phone\u0000${'x'.repeat(600)}` });
  const stored = ar.get(request.id);
  assert.equal(stored.dueAt - stored.createdAt, 2 * DAY);
  assert.equal(stored.contact, 'jeff#1234');
  assert.equal(stored.message.length, 500);
  assert.ok(!/[\u0000-\u001f]/.test(stored.message));
  const [row] = ar.list();
  assert.equal(row.contact, 'jeff#1234');
  assert.ok(row.message.startsWith('lost my phone'));
  assert.match(seen[0].title, /Two-factor reset/);
  // The customer's own view never carries what they typed back out.
  assert.equal(request.contact, undefined);
  // Asking again while it's open is the same request; other kinds stay separate.
  assert.equal(ar.create(user(), 'mfa').already, true);
  assert.equal(ar.create(user(), 'export').already, false);
});

// ---------- the export PDF ----------

const deps = () => ({
  auth: { sessionCounts: () => new Map([['u1', 2]]) },
  billing: {
    forUser: () => [{ planName: 'Pro', status: 'active', createdAt: Date.now() - 30 * DAY, periodEnd: Date.now() + 5 * DAY }],
    donations: [{ userId: 'u1', name: 'Jeff', amountCents: 500, paidAt: Date.now() - 2 * DAY }],
  },
  activity: { events: [
    { kind: 'people', who: 'jeff', text: 'signed up', t: Date.now() - 90 * DAY },
    { kind: 'billing', who: 'someoneelse', text: 'bought a plan', t: Date.now() - DAY },
    { kind: 'crash', who: 'Tree Host', text: 'server crashed', t: Date.now(), owner: 'u1' },
  ] },
  manager: { instances: new Map([['s1', { cfg: { id: 's1', owner: 'u1', name: 'My Server', type: 'paper', version: '1.21', createdAt: Date.now() - 20 * DAY, members: [{ userId: 'u2' }] } }]]) },
  waitlist: { byEmail: () => ({ name: 'Jeff', email: 'j@example.com', mcName: 'CodingJeff', code: 'JEFF1', refs: 2, paid: true, createdAt: Date.now() - 5 * DAY, userId: 'u1' }), isCreator: () => false, positionOf: () => 3, entries: [] },
  supportChat: { forUser: () => [{ id: 'c1', subject: 'Help', status: 'closed', createdAt: Date.now() - 3 * DAY, messages: [{ from: 'customer', name: 'jeff', text: 'my server wont start', at: Date.now() - 3 * DAY }] }] },
  moderation: { forUser: () => [{ id: 'TH-1', type: 'warn', reason: 'other', status: 'lifted', createdAt: Date.now() - 10 * DAY, message: 'please be nicer' }] },
  creators: { applications: [{ email: 'j@example.com', channel: 'JeffPlays', accepted: true, at: Date.now() - 50 * DAY }], creators: [], ledger: [] },
  jobs: { forUser: () => [{ jobTitle: 'Support', at: Date.now() - 60 * DAY, status: 'declined', answers: { q1: 'hi' } }] },
  mailbox: { threads: [{ box: 'support', contact: 'j@example.com', subject: 'Question', createdAt: Date.now() - 4 * DAY, messages: [{ dir: 'in', fromName: 'Jeff', at: Date.now() - 4 * DAY, text: 'how do I mod?' }] }] },
});

test('the export PDF builds and covers every store', () => {
  const pdf = buildExportPdf(deps(), user());
  assert.ok(Buffer.isBuffer(pdf));
  assert.ok(pdf.length > 2000);
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
});

test('the export works with half the stores missing', () => {
  const pdf = buildExportPdf({ auth: {}, activity: null }, user({ email: '' }));
  assert.ok(pdf.length > 1000);
});
