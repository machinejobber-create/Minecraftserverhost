'use strict';
// security@treehost.online is a team inbox with a lock on it. A vulnerability report describes a hole
// that is still open, so "Read team email" is deliberately not enough to see one: only the permission
// that opens the Security dashboard does, and that same permission is what answers it, so Security
// never needs Mail access to billing and support just to keep the 2-working-day promise.
//
// Run: node --test test/security-inbox.e2e.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { Mailbox, RESTRICTED_BOXES } = require('../src/mailbox');

const box = () => new Mailbox({ domain: 'treehost.online' });

// The four people this suite cares about, as the viewer object src/server.js builds from permissions.
const supportAgent = { userId: 'u-support', shared: true, all: false, restricted: [] };
const securityStaff = { userId: 'u-sec', shared: false, all: false, restricted: ['security'] };
const owner = { userId: 'u-owner', shared: true, all: true, restricted: ['security'] };
const nobody = { userId: 'u-new', shared: false, all: false, restricted: [] };

const thread = (b, fields) => ({ id: 't-' + b, box: b, owner: null, status: 'open', unread: 1, subject: 'Report', contact: 'finder@example.com', contactName: 'A researcher', messages: [{ id: 'm1', dir: 'in', text: 'Your file manager lets me read /etc/passwd', at: Date.now() }], createdAt: 1, updatedAt: 2, ...fields });

const see = (m, t, v) => m.canSee(t, v.userId, v.shared, v.all, v.restricted);

test('security@ is a real inbox, so mail to it stops landing in support@', () => {
  const m = box();
  assert.ok(m.boxes.includes('security'), 'the inbox exists');
  assert.equal(m.address('security'), 'security@treehost.online');
  // boxFor() used to fall back to support for any name it did not know.
  assert.equal(m.boxFor(['security@treehost.online']).box, 'security');
});

test('reading team email does not open the security inbox', () => {
  const m = box();
  const report = thread('security');
  assert.equal(see(m, report, supportAgent), false, 'a support agent with mail.read cannot see a report');
  assert.equal(see(m, report, nobody), false);
  assert.equal(see(m, report, securityStaff), true, 'security.view can');
  assert.equal(see(m, report, owner), true, 'and so can the Owner');
});

test('the other team inboxes are unchanged by this', () => {
  const m = box();
  for (const b of ['support', 'billing', 'dmca', 'promotion']) {
    assert.equal(see(m, thread(b), supportAgent), true, `mail.read still opens ${b}@`);
    assert.equal(see(m, thread(b), securityStaff), false, `security.view alone does not open ${b}@`);
  }
});

test('a personal work inbox is still only its owner (and mail.staff.read)', () => {
  const m = box();
  const personal = thread('dan', { owner: 'u-dan' });
  assert.equal(see(m, personal, { ...supportAgent, userId: 'u-dan' }), true);
  assert.equal(see(m, personal, supportAgent), false);
  assert.equal(see(m, personal, owner), true, 'mail.staff.read opens it, and that is logged elsewhere');
  assert.equal(see(m, personal, securityStaff), false, 'security.view is not a way into personal mail');
});

test('the list leaves reports out for anyone without the permission', () => {
  const m = box();
  m.threads = [thread('security'), thread('support'), thread('billing')];
  assert.deepEqual(m.list({ viewer: supportAgent }).map((t) => t.box).sort(), ['billing', 'support']);
  assert.deepEqual(m.list({ viewer: securityStaff }).map((t) => t.box), ['security']);
  assert.deepEqual(m.list({ viewer: owner }).map((t) => t.box).sort(), ['billing', 'security', 'support']);
});

test('a viewer object with no restricted list at all sees no reports, rather than all of them', () => {
  // Any caller that forgets to pass the field must fail closed.
  const m = box();
  m.threads = [thread('security'), thread('support')];
  assert.deepEqual(m.list({ viewer: { userId: 'u1', shared: true } }).map((t) => t.box), ['support']);
  assert.equal(m.canSee(thread('security'), 'u1', true), false);
});

test('the unread badge does not count reports a person cannot open', () => {
  const m = box();
  m.threads = [thread('security', { unread: 3 }), thread('support', { unread: 2 })];
  assert.equal(m.unreadCount(supportAgent), 2, 'a support agent is not told there is unread mail they cannot read');
  assert.equal(m.unreadCount(securityStaff), 3);
  assert.equal(m.unreadCount(owner), 5);
});

test('the inbox list offered to each person matches what they can open', () => {
  const m = box();
  assert.deepEqual(m.boxesFor([]), ['support', 'billing', 'dmca', 'promotion']);
  assert.deepEqual(m.boxesFor(['security']), ['support', 'billing', 'dmca', 'promotion', 'security']);
});

test('writing a new email from security@ needs the permission, and falls back rather than leaking', () => {
  const m = box();
  const staff = { firstName: 'Dan', lastName: '', role: 'Owner', contactEmail: 'security@treehost.online', domain: 'treehost.online' };
  const fields = { to: 'finder@example.com', subject: 'About your report', text: 'Thanks - we are on it.' };

  const allowed = m.draftNew({ ...fields, box: 'security' }, staff, { shared: true, restricted: ['security'] });
  assert.equal(allowed.email.from, 'security@treehost.online');

  // mail.send without security.view: the request for security@ is not honoured.
  const refused = m.draftNew({ ...fields, box: 'security' }, staff, { shared: true, restricted: [] });
  assert.equal(refused.email.from, 'support@treehost.online', 'it falls back to support@ instead of sending as security@');
});

test('restrictedPerm names the permission for the inbox, and nothing for the ordinary ones', () => {
  const m = box();
  assert.equal(m.restrictedPerm('security'), 'security.view');
  assert.equal(m.restrictedPerm('SECURITY'), 'security.view', 'case does not matter');
  for (const b of ['support', 'billing', 'dmca', 'promotion', 'dan', '']) assert.equal(m.restrictedPerm(b), null);
  assert.deepEqual(Object.keys(RESTRICTED_BOXES), ['security'], 'if this grows, the Mail UI and the assign shortlist need checking');
});

test('security@ cannot be handed out as a staff work address', () => {
  const m = box();
  const staff = { id: 'u1', username: 'alex', displayName: 'Alex' };
  assert.throws(() => m.addAccount('security', staff, 'owner'), /team or system address/i);
  // It was already refused by name before this change; now it is refused as a team inbox too.
  assert.ok(m.boxes.includes('security'));
  m.addAccount('alex', staff, 'owner'); // an ordinary name still works
  assert.equal(m.accountOf('u1'), 'alex');
});
