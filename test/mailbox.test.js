'use strict';
// Team email (src/mailbox.js): Resend webhook signatures, filing emails into conversations, replies that thread,
// and HTML email turned into plain text. Nothing goes to the internet or the database here.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Mailbox, verifySvix, htmlToText, baseSubject } = require('../src/mailbox');

const SECRET = `whsec_${Buffer.from('a test signing secret 1234').toString('base64')}`;
const svix = (body, { id = 'msg_1', ts = Math.floor(Date.now() / 1000), secret = SECRET } = {}) => {
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const sig = crypto.createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64');
  return { 'svix-id': id, 'svix-timestamp': String(ts), 'svix-signature': `v1,${sig}` };
};
const email = (over = {}) => ({
  id: crypto.randomUUID(), from: 'Alex Player <alex@example.com>', to: ['support@treehost.online'], subject: 'My server will not start',
  text: 'Hi, it crashes on boot.', message_id: `<${crypto.randomUUID()}@example.com>`, created_at: new Date().toISOString(), headers: {}, ...over,
});

test('Resend webhook signatures: valid, tampered, wrong secret, too old, missing', () => {
  const body = JSON.stringify({ type: 'email.received', data: { email_id: 'x' } });
  assert.equal(verifySvix(svix(body), body, SECRET), true);
  assert.equal(verifySvix(svix(body), body.replace('x', 'y'), SECRET), false);
  assert.equal(verifySvix(svix(body, { secret: `whsec_${Buffer.from('other').toString('base64')}` }), body, SECRET), false);
  assert.equal(verifySvix(svix(body, { ts: Math.floor(Date.now() / 1000) - 3600 }), body, SECRET), false);
  assert.equal(verifySvix({}, body, SECRET), false);
  assert.equal(verifySvix(svix(body), body, ''), false);
  // Several signatures in the header (secret rotation): any valid one is enough.
  const h = svix(body);
  h['svix-signature'] = `v1,AAAA ${h['svix-signature']}`;
  assert.equal(verifySvix(h, body, SECRET), true);
});

test('an email opens a conversation in the inbox it was sent to', () => {
  const mb = new Mailbox();
  const t = mb.ingest(email({ to: ['Tree Host Billing <billing@treehost.online>'] }));
  assert.equal(t.box, 'billing');
  assert.equal(t.contact, 'alex@example.com');
  assert.equal(t.contactName, 'Alex Player');
  assert.equal(t.unread, 1);
  // An address we don't have an inbox for goes to support.
  assert.equal(mb.ingest(email({ to: ['hello@treehost.online'], subject: 'other' })).box, 'support');
});

test('the same email delivered twice is filed once; our own mail coming back is ignored', () => {
  const mb = new Mailbox();
  const e = email();
  assert.ok(mb.ingest(e));
  assert.equal(mb.ingest(e), null);
  assert.equal(mb.ingest(email({ from: 'support@treehost.online' })), null);
  assert.equal(mb.threads.length, 1);
});

test('replies thread by In-Reply-To, then by sender and subject', () => {
  const mb = new Mailbox();
  const first = email();
  const t = mb.ingest(first);
  const d = mb.draftReply(t, 'Try updating Java.', 'daniel');
  assert.equal(d.email.from, 'support@treehost.online');
  assert.equal(d.email.to, 'alex@example.com');
  assert.equal(d.email.subject, 'Re: My server will not start');
  assert.equal(d.email.inReplyTo, first.message_id);
  assert.deepEqual(d.email.references, [first.message_id]);
  mb.recordSent(t, d.message);
  assert.equal(t.unread, 0);
  // Their reply quotes our Message-ID, even with a different subject.
  const back = mb.ingest(email({ subject: 'thanks!!', headers: { 'in-reply-to': d.message.messageId } }));
  assert.equal(back, t);
  // A mail app that drops the headers: same sender, same inbox, "Re:" subject.
  assert.equal(mb.ingest(email({ subject: 'RE: Fwd: My server will not start' })), t);
  // A new subject is a new conversation.
  assert.notEqual(mb.ingest(email({ subject: 'Billing question' })), t);
  assert.equal(t.messages.length, 4);
});

test('reply drafts stay clean and old threads can be removed', () => {
  const mb = new Mailbox();
  const t = mb.ingest(email({ subject: 'Old issue' }));
  const d = mb.draftReply(t, 'This should be a fresh reply.', 'daniel');
  assert.equal(d.email.quote, null);
  assert.equal(d.message.text, 'This should be a fresh reply.');
  mb.removeThread(t.id);
  assert.equal(mb.list().length, 0);
});

test('a closed conversation reopens when the customer writes again', () => {
  const mb = new Mailbox();
  const t = mb.ingest(email());
  mb.setStatus(t, 'closed');
  assert.equal(mb.list().length, 0);
  assert.equal(mb.list({ status: 'closed' }).length, 1);
  mb.ingest(email({ subject: 'Re: My server will not start' }));
  assert.equal(t.status, 'open');
  assert.throws(() => mb.setStatus(t, 'deleted'), /open or closed/);
});

test('new emails from staff: valid address, never to our own inboxes', () => {
  const mb = new Mailbox();
  const d = mb.draftNew({ box: 'promotion', to: 'creator@example.com', subject: 'Collab?', text: 'Hey!' }, 'daniel');
  assert.equal(d.email.from, 'promotion@treehost.online');
  assert.equal(d.email.subject, 'Collab?');
  assert.equal(d.email.inReplyTo, null);
  assert.equal(mb.draftNew({ box: 'nope', to: 'a@b.co', subject: 's', text: 't' }, 'x').thread.box, 'support');
  assert.throws(() => mb.draftNew({ to: 'not an email', subject: 's', text: 't' }, 'x'), /valid email/);
  assert.throws(() => mb.draftNew({ to: 'billing@treehost.online', subject: 's', text: 't' }, 'x'), /shared or system inbox/);
  assert.throws(() => mb.draftReply(mb.ingest(email()), '   ', 'x'), /Write a reply/);
});

test('internal work email delivers privately in both inboxes and replies stay internal', () => {
  const mb = new Mailbox();
  mb.addAccount('alex', { id: 'u1', username: 'Alex' });
  mb.addAccount('sam', { id: 'u2', username: 'Sam' });
  const d = mb.draftNew({ box: 'alex', to: 'sam@treehost.online', subject: 'Build review', text: 'Can you check this?', attachments: [] }, 'Alex', { mine: 'alex', owner: 'u1', shared: false });
  assert.equal(d.internal.userId, 'u2');
  const recipient = mb.deliverInternal(d.thread, d.message, { name: 'sam', userId: 'u2' }, 'alex@treehost.online', 'Alex');
  assert.equal(d.thread.owner, 'u1');
  assert.equal(d.thread.contact, 'sam@treehost.online');
  assert.equal(recipient.owner, 'u2');
  assert.equal(recipient.contact, 'alex@treehost.online');
  assert.equal(recipient.messages[0].dir, 'in');
  assert.equal(mb.canSee(recipient, 'u2', false), true);
  assert.equal(mb.canSee(recipient, 'u1', false), false);
  const reply = mb.draftReply(recipient, 'Looks good.', 'Sam');
  const peer = mb.deliverInternalReply(recipient, reply.message, 'Sam');
  assert.equal(peer.id, d.thread.id);
  assert.equal(peer.messages.at(-1).dir, 'in');
  assert.equal(peer.messages.at(-1).from, 'sam@treehost.online');
  assert.equal(recipient.messages.at(-1).dir, 'out');
  assert.equal(peer.unread, 1);
});

test('mail attachments are validated, stored, and limited', () => {
  const mb = new Mailbox();
  const pdf = Buffer.from('%PDF-1.4 test').toString('base64');
  const d = mb.draftNew({ box: 'support', to: 'person@example.com', subject: 'Document', text: 'See attached.', attachments: [{ name: 'report.pdf', type: 'application/pdf', content: pdf }] }, 'Staff');
  assert.equal(d.email.files[0].filename, 'report.pdf');
  assert.equal(d.message.attachments[0].name, 'report.pdf');
  assert.equal(d.message.attachments[0].size, Buffer.from(pdf, 'base64').length);
  assert.throws(() => mb.draftNew({ box: 'support', to: 'person@example.com', subject: 'x', text: 'x', attachments: [{ name: 'run.exe', type: 'application/x-msdownload', content: pdf }] }, 'Staff'), /Unsupported attachment type/);
  assert.throws(() => mb.draftNew({ box: 'support', to: 'person@example.com', subject: 'x', text: 'x', attachments: Array(6).fill({ name: 'a.pdf', type: 'application/pdf', content: pdf }) }, 'Staff'), /no more than 5/);
});

test('HTML-only email becomes plain text; scripts and styles are dropped', () => {
  const t = htmlToText('<html><head><style>p{color:red}</style></head><body><p>Hello &amp; welcome</p><script>alert(1)</script><p>See <a href="https://treehost.online/x">our site</a><br>Thanks</p><ul><li>One</li><li>Two</li></ul></body></html>');
  assert.equal(t, 'Hello & welcome\nSee our site (https://treehost.online/x)\nThanks\n• One\n• Two');
  const mb = new Mailbox();
  const th = mb.ingest(email({ text: '', html: '<b>Bold</b> <img src=x onerror=alert(1)>text' }));
  assert.equal(th.messages[0].text, 'Bold text');
});

test('subjects match without Re:/Fwd: prefixes', () => {
  assert.equal(baseSubject('Re: RE: Fwd: Hello'), 'hello');
  assert.equal(baseSubject('AW: Sv: hello'), 'hello');
  assert.equal(baseSubject('Regarding my plan'), 'regarding my plan');
});

test('the list is newest first, filters by inbox and search, and counts unread', () => {
  const mb = new Mailbox();
  mb.ingest(email({ subject: 'One' }), 1000);
  mb.ingest(email({ subject: 'Two', to: ['dmca@treehost.online'] }), 2000);
  assert.deepEqual(mb.list().map((t) => t.subject), ['Two', 'One']);
  assert.deepEqual(mb.list({ box: 'dmca' }).map((t) => t.subject), ['Two']);
  assert.deepEqual(mb.list({ q: 'one' }).map((t) => t.subject), ['One']);
  assert.equal(mb.unreadCount(), 2);
});

test('blocked senders are ignored and work-email avatars persist', () => {
  const mb = new Mailbox();
  assert.deepEqual(mb.blockSender('NOPE@example.com'), ['nope@example.com']);
  assert.equal(mb.isBlockedSender('nope@example.com'), true);
  assert.equal(mb.ingest(email({ from: 'Nope Example <nope@example.com>', to: ['support@treehost.online'], subject: 'Blocked badly' })), null);
  const alex = { id: 'u1', username: 'Alex', displayName: 'Alex Smith' };
  const a = mb.addAccount('alex', alex, 'owner', Date.now(), 'https://example.com/avatar.png');
  assert.equal(a.avatarUrl, 'https://example.com/avatar.png');
  assert.equal(mb.listAccounts()[0].avatarUrl, 'https://example.com/avatar.png');
});

test('work emails: valid names only, one per person, never a team or system address', () => {
  const mb = new Mailbox();
  const alex = { id: 'u1', username: 'Alex', displayName: 'Alex Smith' };
  const a = mb.addAccount('Alex.Smith', alex, 'owner');
  assert.equal(a.address, 'alex.smith@treehost.online');
  assert.equal(mb.accountOf('u1'), 'alex.smith');
  assert.throws(() => mb.addAccount('other', alex, 'owner'), /already has/);
  assert.throws(() => mb.addAccount('alex.smith', { id: 'u2', username: 'B' }, 'owner'), /already belongs/);
  for (const bad of ['support', 'postmaster', 'no-reply', 'admin']) assert.throws(() => mb.addAccount(bad, { id: 'u3', username: 'C' }), /team or system/);
  for (const bad of ['', '.alex', 'alex.', 'a..b', 'a b', 'x'.repeat(31), 'al<ex']) assert.throws(() => mb.addAccount(bad, { id: 'u3', username: 'C' }), /letters, numbers/);
  mb.removeAccount('alex.smith');
  assert.equal(mb.accountOf('u1'), null);
  assert.throws(() => mb.removeAccount('alex.smith'), /No such/);
});

test('mail to a work address is private to its owner', () => {
  const mb = new Mailbox();
  mb.addAccount('alex', { id: 'u1', username: 'Alex' });
  const t = mb.ingest(email({ to: ['Alex <alex@treehost.online>'], subject: 'Your verification code' }));
  assert.equal(t.box, 'alex');
  assert.equal(t.owner, 'u1');
  mb.ingest(email({ subject: 'Support question' }));
  // Alex (no team inbox access) sees only his own; support staff don't see Alex's; Alex with mail.read sees both.
  assert.deepEqual(mb.list({ viewer: { userId: 'u1', shared: false } }).map((x) => x.subject), ['Your verification code']);
  assert.deepEqual(mb.list({ viewer: { userId: 'u9', shared: true } }).map((x) => x.subject), ['Support question']);
  assert.equal(mb.list({ viewer: { userId: 'u1', shared: true } }).length, 2);
  assert.equal(mb.unreadCount({ userId: 'u9', shared: true }), 1);
  assert.equal(mb.canSee(t, 'u9', true), false);
  // A reply quoting a personal message can't be pulled into someone else's (or a team) conversation.
  const d = mb.draftReply(t, 'Thanks', 'Alex');
  mb.recordSent(t, d.message);
  mb.removeAccount('alex');
  const stray = mb.ingest(email({ to: ['support@treehost.online'], headers: { 'in-reply-to': d.message.messageId } }));
  assert.notEqual(stray, t);
  assert.equal(stray.owner, null);
  // Once the address is removed, new mail to it goes to support.
  assert.equal(mb.ingest(email({ to: ['alex@treehost.online'], subject: 'later' })).box, 'support');
});

test('new email from a work address: only your own; team addresses need team access', () => {
  const mb = new Mailbox();
  mb.addAccount('alex', { id: 'u1', username: 'Alex' });
  const d = mb.draftNew({ box: 'alex', to: 'site@example.com', subject: 'Hi', text: 'Hello' }, 'Alex', { mine: 'alex', owner: 'u1', shared: false });
  assert.equal(d.email.from, 'alex@treehost.online');
  assert.equal(d.thread.owner, 'u1');
  assert.throws(() => mb.draftNew({ box: 'support', to: 'a@b.co', subject: 's', text: 't' }, 'Alex', { mine: 'alex', owner: 'u1', shared: false }), /You can send from alex@/);
  assert.throws(() => mb.draftNew({ box: 'alex', to: 'a@b.co', subject: 's', text: 't' }, 'Bob', { mine: null, owner: 'u2', shared: false }), /don't have a work email/);
  // Someone else's work address is not theirs to use: falls back to support when they have team access.
  assert.equal(mb.draftNew({ box: 'alex', to: 'a@b.co', subject: 's', text: 't' }, 'Bob', { mine: 'bob', owner: 'u2', shared: true }).email.from, 'support@treehost.online');
});

test("reading staff inboxes (mail.staff.read): only when that inbox is picked, never mixed into the list", () => {
  const mb = new Mailbox();
  mb.addAccount('sam', { id: 'u1', username: 'Sam' });
  const t = mb.ingest(email({ to: ['sam@treehost.online'], subject: 'Private' }));
  mb.ingest(email({ subject: 'Team' }));
  const owner = { userId: 'u0', shared: true, all: true };
  assert.deepEqual(mb.list({ viewer: owner }).map((x) => x.subject), ['Team']);
  assert.deepEqual(mb.list({ viewer: owner, box: 'sam' }).map((x) => x.subject), ['Private']);
  assert.equal(mb.list({ viewer: { userId: 'u0', shared: true }, box: 'sam' }).length, 0);
  assert.equal(mb.canSee(t, 'u0', true, true), true);
  assert.equal(mb.canSee(t, 'u0', true, false), false);
  assert.equal(mb.isOthers(t, 'u0'), true);
  assert.equal(mb.isOthers(t, 'u1'), false);
  assert.equal(mb.unreadCount(owner), 1); // Sam's unread mail doesn't count for the Owner
});

test('an email filed before its text could be read is completed later, never filed twice', () => {
  const mb = new Mailbox();
  const t = mb.ingest({ id: 'r1', from: 'Kim <kim@example.com>', to: ['support@treehost.online'], subject: 'Help', pending: true, pendingReason: 'key is send-only', headers: {} });
  assert.equal(t.messages[0].pending, true);
  assert.match(t.messages[0].text, /couldn't be loaded yet: key is send-only/);
  assert.equal(mb.isPending('r1'), true);
  assert.equal(mb.ingest({ id: 'r1', from: 'kim@example.com', to: ['support@treehost.online'], subject: 'Help' }), null); // same id
  assert.equal(mb.complete({ id: 'r1', text: 'The real text', message_id: '<k@example.com>', attachments: [{ filename: 'a.png', size: 10 }] }), t);
  assert.equal(t.messages[0].text, 'The real text');
  assert.equal(t.messages[0].messageId, '<k@example.com>');
  assert.equal(t.messages[0].pending, undefined);
  assert.equal(mb.isPending('r1'), false);
  assert.equal(mb.complete({ id: 'r1', text: 'again' }), null);
});

test('out-of-office: once per sender every 4 days, never to lists, bulk, auto-replies or no-reply', () => {
  const mb = new Mailbox();
  mb.addAccount('sam', { id: 'u1', username: 'Sam' });
  const mk = (from, headers = {}) => {
    const e = { id: crypto.randomUUID(), from, to: ['sam@treehost.online'], subject: crypto.randomUUID(), text: 'x', headers };
    return [mb.ingest(e), e];
  };
  const now = Date.now();
  let [t, e] = mk('pat@example.com');
  assert.equal(mb.shouldAutoReply(t, e, now), true);
  [t, e] = mk('pat@example.com');
  assert.equal(mb.shouldAutoReply(t, e, now + 3600000), false);
  assert.equal(mb.shouldAutoReply(t, e, now + 5 * 86400000), true);
  for (const [from, headers] of [
    ['noreply@github.com', {}], ['mailer-daemon@example.com', {}],
    ['a@example.com', { 'Auto-Submitted': 'auto-replied' }], ['b@example.com', { 'List-Id': '<x>' }],
    ['c@example.com', { Precedence: 'bulk' }], ['d@example.com', { 'List-Unsubscribe': '<mailto:x>' }],
  ]) {
    [t, e] = mk(from, headers);
    assert.equal(mb.shouldAutoReply(t, e, now), false, from);
  }
  [t, e] = mk('e@example.com', { 'Auto-Submitted': 'no' });
  assert.equal(mb.shouldAutoReply(t, e, now), true);
});

test('mark as unread reopens and keeps it counted', () => {
  const mb = new Mailbox();
  const t = mb.ingest(email());
  mb.markRead(t);
  mb.setStatus(t, 'closed');
  mb.markUnread(t);
  assert.equal(t.unread, 1);
  assert.equal(t.status, 'open');
});

test('email HTML keeps its design, images and links but loses anything that could run', () => {
  const { sanitizeEmailHtml } = require('../src/mailbox');
  const out = sanitizeEmailHtml(`<style>.a{color:red}</style><p class="a" onclick="x()">Hi</p><img src="https://x.test/a.png" onerror="y()">
    <a href="https://x.test/b">ok</a><a href=" javascript:alert(1)">js</a><a href="data:text/html,<b>">d</a><img src="data:image/png;base64,AAAA">
    <script>z()</script><iframe src="https://evil"></iframe><form action="https://evil"><input name="p"><button>Go</button></form>
    <meta http-equiv="refresh" content="0;url=https://evil"><base href="https://evil/"><svg onload="q()"></svg><div style="width:expression(alert(1))">e</div>`);
  assert.match(out, /<style>\.a\{color:red\}<\/style>/);
  assert.match(out, /src="https:\/\/x\.test\/a\.png"/);
  assert.match(out, /href="https:\/\/x\.test\/b"/);
  assert.match(out, /src="data:image\/png;base64,AAAA"/);
  assert.doesNotMatch(out, /onclick|onerror|onload|<script|z\(\)|<iframe|<form|<input|<button|<meta|<base|<svg|javascript:|data:text|expression\(/i);
  assert.equal(sanitizeEmailHtml(''), '');
  assert.equal(sanitizeEmailHtml('x'.repeat(400 * 1024)), ''); // too big: the text version is shown instead
});

test('team email can be assigned, moved and unassigned; work inbox email cannot', () => {
  const mb = new Mailbox();
  const t = mb.ingest(email());
  const alex = { id: 'u1', username: 'alex' };
  assert.equal(mb.assign(t, alex, 'owner'), true);
  assert.equal(mb.assign(t, alex, 'owner'), false); // no change
  assert.equal(mb.list({ assigned: 'me', viewer: { userId: 'u1', shared: true } }).length, 1);
  assert.equal(mb.list({ assigned: 'none', viewer: { userId: 'u1', shared: true } }).length, 0);
  assert.equal(mb.list({ viewer: { userId: 'u1', shared: true } })[0].assignee.username, 'alex');
  assert.equal(mb.assignedCount('u1'), 1);
  mb.assign(t, null, 'owner');
  assert.equal(t.assignee, null);
  assert.deepEqual(t.events.map((e) => e.to), ['alex', null]);
  assert.equal(mb.list({ assigned: 'none', viewer: { userId: 'u1', shared: true } }).length, 1);
  mb.addAccount('sam', { id: 'u2', username: 'Sam' });
  const p = mb.ingest(email({ to: ['sam@treehost.online'], subject: 'mine' }));
  assert.throws(() => mb.assign(p, alex, 'owner'), /can't be assigned/);
});
