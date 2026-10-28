'use strict';
// Unit tests for the staff email-link leak gate (src/util.js staffLinkField) —
// the single staging/live gate shared by the /api/admin/users/:uid/* endpoints.
// Pure unit tests: no server, no disk, no network.
//   node --test test/people-verified.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { staffLinkField } = require('../src/util');

test('staffLinkField staging/live gate', () => {
  assert.deepEqual(staffLinkField(true, 'http://x/link'), { link: 'http://x/link' }, 'staging passes the link through');

  const live = staffLinkField(false, 'http://x/link');
  assert.deepEqual(live, {}, 'live mode returns an empty object');
  assert.ok(!('link' in live), 'live mode has no link key at all, not link: undefined');

  assert.deepEqual(staffLinkField(false, null), {}, 'live mode with a null link is still {} with no key');
  assert.ok(!('link' in staffLinkField(false, null)));
});

// ---- cleanup guards (TASK-004-004, spec A8/A9) ----
// Source-level regression guards for the staff-console cleanup: exactly one `async enableTwoFactor(` in
// src/auth.js (the TOTP one — the duplicate inside the "email codes" section silently shadowed it), and the
// esc/$/$$ typeof-guard redefinitions living only in public/app.js (they were deleted from public/console.js,
// which loads before app.js but only uses the helpers at call time).

test('cleanup: duplicate enableTwoFactor and esc/$/$$ guard blocks', () => {
  const fs = require('fs');
  const path = require('path');
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

  // A9: src/auth.js must have exactly one enableTwoFactor definition (the TOTP one).
  const count = read('src/auth.js').match(/async enableTwoFactor\(/g) || [];
  assert.equal(count.length, 1, `src/auth.js should define async enableTwoFactor( exactly once, found ${count.length}`);

  // A8: public/console.js must not redefine esc/$/$$ behind typeof guards anymore.
  const consoleJs = read('public/console.js');
  assert.ok(!consoleJs.includes("if (typeof esc === 'undefined')"), 'public/console.js should no longer guard-define esc');
  assert.ok(!consoleJs.includes("if (typeof $ === 'undefined')"), 'public/console.js should no longer guard-define $');

  // public/app.js keeps the guarded definitions — they are now the only source.
  const appJs = read('public/app.js');
  assert.ok(appJs.includes("if (typeof esc === 'undefined')"), 'public/app.js should still guard-define esc');
  assert.ok(appJs.includes("if (typeof $ === 'undefined')"), 'public/app.js should still guard-define $');
  assert.ok(appJs.includes("if (typeof $$ === 'undefined')"), 'public/app.js should still guard-define $$');
});

// ---- send-verification handler branches (TASK-004-002, spec 4.2) ----
// Every branch of the sendVerificationFor behaviour table pinned with NO HTTP
// server, no Firebase, no network — the route in src/server.js just wires deps.
const { sendVerificationFor } = require('../src/staff-email');

const BASE_DEPS = () => ({
  linksEnabled: () => true,
  mailEnabled: () => true,
  emailLink: async (type, email, cont) => { lastEmailLink = { type, email, cont }; return 'https://treehost.online/dashboard?oobCode=abc'; },
  sendEmail: async (to, msg) => { lastSend = { to, msg }; },
  staging: false,
  baseUrl: 'https://treehost.online',
});
let lastEmailLink = null;
let lastSend = null;

test('TASK-004-002: sendVerificationFor non-Firebase account rejects 400', async () => {
  await assert.rejects(
    () => sendVerificationFor({ username: 'steve', email: 's@x.com' }, BASE_DEPS()),
    (e) => e.status === 400 && e.message === "This account doesn't use email sign-in, so there's nothing to verify."
  );
});

test('TASK-004-002: sendVerificationFor no email on file rejects 400', async () => {
  await assert.rejects(
    () => sendVerificationFor({ username: 'steve', firebaseUid: 'fb1' }, BASE_DEPS()),
    (e) => e.status === 400 && e.message === 'This account has no email address on file.'
  );
});

test('TASK-004-002: sendVerificationFor already verified rejects 400', async () => {
  await assert.rejects(
    () => sendVerificationFor({ username: 'steve', firebaseUid: 'fb1', email: 's@x.com', emailVerified: true }, BASE_DEPS()),
    (e) => e.status === 400 && e.message === 'This email address is already verified.'
  );
});

test('TASK-004-002: sendVerificationFor links disabled rejects 503', async () => {
  const deps = BASE_DEPS();
  deps.linksEnabled = () => false;
  await assert.rejects(
    () => sendVerificationFor({ username: 'steve', firebaseUid: 'fb1', email: 's@x.com' }, deps),
    (e) => e.status === 503 && e.message === "Verification emails aren't set up on this site yet."
  );
});

test('TASK-004-002: sendVerificationFor mail disabled rejects 503', async () => {
  const deps = BASE_DEPS();
  deps.mailEnabled = () => false;
  await assert.rejects(
    () => sendVerificationFor({ username: 'steve', firebaseUid: 'fb1', email: 's@x.com' }, deps),
    (e) => e.status === 503 && e.message === "Verification emails aren't set up on this site yet."
  );
});

test('TASK-004-002: sendVerificationFor happy path live mode sends once, no link key', async () => {
  lastEmailLink = null;
  lastSend = null;
  const r = await sendVerificationFor({ username: 'steve', firebaseUid: 'fb1', email: 'steve@example.com' }, BASE_DEPS());
  assert.deepEqual(lastEmailLink, { type: 'verify', email: 'steve@example.com', cont: 'https://treehost.online/dashboard' });
  assert.equal(lastSend.to, 'steve@example.com');
  assert.equal(lastSend.msg[0], 'Confirm your email for Tree Host');
  assert.deepEqual(r, { ok: true, sentTo: 'steve@example.com', message: 'Verification email sent to steve@example.com' });
  assert.ok(!('link' in r), 'live mode must not leak the oobCode link');
});

test('TASK-004-002: sendVerificationFor staging mode includes the link via staffLinkField', async () => {
  const deps = BASE_DEPS();
  deps.staging = true;
  const r = await sendVerificationFor({ username: 'steve', firebaseUid: 'fb1', email: 'steve@example.com' }, deps);
  assert.equal(r.link, 'https://treehost.online/dashboard?oobCode=abc');
  assert.equal(r.message, 'Verification email sent to steve@example.com');
});

// ---- reset-password / change-email response decisions (TASK-004-003, spec §4.3/§4.4, plan A6/A7) ----
// The endpoints keep token storage + audit + the actual oobCode/send calls in server.js; these pure
// helpers own the response shape: staging-only links (staffLinkField) and honest messages that never
// claim an email was sent when it wasn't, and never expose internal service names.
const { resetPasswordResponse, changeEmailResponse } = require('../src/staff-email');

test('TASK-004-003: resetPasswordResponse live mode returns no link key and points at the row action', () => {
  const r = resetPasswordResponse({ staging: false, link: 'https://treehost.online/reset-password?token=t' });
  assert.equal(r.success, true);
  assert.ok(!('link' in r) && !('resetLink' in r), 'live mode must not leak the one-time reset link');
  assert.equal(
    r.message,
    'Password reset link stored, but no email was sent from this endpoint. Use "Send password reset email" on the People row — that one emails the real link.'
  );
  assert.ok(!/firebase|resend|stripe|docker/i.test(r.message), 'message must not expose internal service names');
});

test('TASK-004-003: resetPasswordResponse staging mode includes the reset link', () => {
  const r = resetPasswordResponse({ staging: true, link: 'https://treehost.online/reset-password?token=t' });
  assert.equal(r.link, 'https://treehost.online/reset-password?token=t');
  assert.equal(r.message, 'Staging: reset link below for testing (not emailed).');
});

test('TASK-004-003: changeEmailResponse live mode with a sent email confirms it, no link key', () => {
  const r = changeEmailResponse({ staging: false, newEmail: 'new@example.com', link: 'https://treehost.online/dashboard?oobCode=x' });
  assert.equal(r.success, true);
  assert.ok(!('link' in r) && !('verifyLink' in r), 'live mode must not leak the oobCode link');
  assert.equal(r.message, 'Email change saved and a verification email sent to new@example.com.');
});

test('TASK-004-003: changeEmailResponse when sending was unavailable stays honest and does not fail', () => {
  const r = changeEmailResponse({ staging: false, newEmail: 'new@example.com', link: null });
  assert.equal(r.success, true, 'a missing email must not fail the request — the change is already persisted');
  assert.ok(!('link' in r), 'no link when nothing was generated');
  assert.equal(r.message, 'Email change saved and a verification token stored, but no email was sent from this endpoint.');
  assert.ok(!/firebase|resend|stripe|docker/i.test(r.message), 'message must not expose internal service names');
});

test('TASK-004-003: changeEmailResponse staging mode includes the oobCode link', () => {
  const r = changeEmailResponse({ staging: true, newEmail: 'new@example.com', link: 'https://treehost.online/dashboard?oobCode=x' });
  assert.equal(r.link, 'https://treehost.online/dashboard?oobCode=x');
  assert.equal(r.message, 'Email change saved and a verification email sent to new@example.com.');
});

test('TASK-004-003: server routes use the extracted responses and no TODO-send stubs remain', () => {
  const fs = require('fs');
  const path = require('path');
  const server = fs.readFileSync(path.join(__dirname, '..', 'src', 'server.js'), 'utf8');
  assert.ok(server.includes('resetPasswordResponse({ staging, link: resetLink })'), 'reset-password route must use the shared response helper');
  assert.ok(server.includes('changeEmailResponse({ staging, newEmail, link })'), 'change-email route must use the shared response helper');
  assert.ok(!server.includes('TODO: Send actual email'), 'the TODO send stubs must be gone');
  assert.ok(server.includes(".emailLink('verify', newEmail"), 'change-email must request a Firebase oobCode link for the NEW address');
  assert.ok(server.includes('EMAIL.verify(u.username, link)'), 'change-email must send the branded verify email');
});

// ---- code-review fixes (TASK-006) ----

test('TASK-006-001: sendVerificationFor null oobCode link rejects 503 and never emails', async () => {
  const sent = [];
  const deps = {
    linksEnabled: () => true,
    mailEnabled: () => true,
    // firebase.emailLink resolves to null on EMAIL_NOT_FOUND (account gone from Firebase).
    emailLink: async () => null,
    sendEmail: async (to, msg) => { sent.push({ to, msg }); },
    staging: false,
    baseUrl: 'https://treehost.online',
  };
  await assert.rejects(
    () => sendVerificationFor({ username: 'steve', firebaseUid: 'fb1', email: 'steve@example.com' }, deps),
    (e) => e.status === 503 && !/firebase|resend/i.test(e.message) && e.message.includes("aren't set up"),
    'a null link must fail honestly like the links-disabled branch'
  );
  assert.equal(sent.length, 0, 'no email must be sent with a null link (no href="null")');
});

test('TASK-006-005: server.js no longer destructures the dead staffLinkField from ./util', () => {
  const fs = require('fs');
  const path = require('path');
  const server = fs.readFileSync(path.join(__dirname, '..', 'src', 'server.js'), 'utf8');
  assert.ok(!server.includes("const { readZipEntries, staffLinkField } = require('./util')"), 'dead staffLinkField destructure must be gone');
  assert.ok(server.includes("const { readZipEntries } = require('./util')"), 'readZipEntries import stays');
  assert.ok(server.includes('sendVerificationFor'), 'send-verification still routes through src/staff-email.js');
});

test('TASK-006-002/003: change-email send failure is caught and reset-password audit text is honest', () => {
  const fs = require('fs');
  const path = require('path');
  const server = fs.readFileSync(path.join(__dirname, '..', 'src', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  // Finding 2: the branded send in change-email must be try/catch-wrapped — the pending change is
  // already persisted, so a Resend failure must surface the honest no-email message, not a 500.
  assert.match(server, /if \(link\) \{\n    try \{\n      await sendEmail\(newEmail, EMAIL\.verify\(u\.username, link\)\);\n    \} catch \{\n      link = null;/, 'change-email sendEmail must be catch-wrapped and downgrade link to null');
  // Finding 3: the reset-password endpoint stores a token and sends nothing — the audit line must say so.
  assert.ok(server.includes('audit(req, `stored a password reset token for ${u.username}`)'), 'audit text must describe token storage, not a sent email');
  assert.ok(!server.includes("sent a password reset email to"), 'dishonest audit text must be gone');
});

test('TASK-POSTMERGE: Firebase rate-limit (TOO_MANY_ATTEMPTS_TRY_LATER) answers an honest 429, not raw jargon', async () => {
  const { sendVerificationFor } = require('../src/staff-email.js');
  const sent = [];
  const deps = {
    linksEnabled: () => true,
    mailEnabled: () => true,
    emailLink: async () => { const e = new Error('Could not make the verify link: TOO_MANY_ATTEMPTS_TRY_LATER'); e.status = 502; throw e; },
    sendEmail: async (...a) => sent.push(a),
    staging: false,
    baseUrl: 'https://treehost.online',
  };
  await assert.rejects(
    () => sendVerificationFor({ username: 'steve', firebaseUid: 'fb1', email: 'steve@example.com' }, deps),
    (e) => e.status === 429 && /rate-limit/i.test(e.message) && /steve@example\.com/.test(e.message) && !/TOO_MANY_ATTEMPTS/i.test(e.message),
    'a throttled link request must map to an honest 429 naming the address, without raw Firebase codes'
  );
  assert.equal(sent.length, 0, 'no email is sent when the link request was throttled');
});

test('TASK-POSTMERGE: other emailLink failures still pass through unchanged (502 stays 502)', async () => {
  const { sendVerificationFor } = require('../src/staff-email.js');
  const deps = {
    linksEnabled: () => true,
    mailEnabled: () => true,
    emailLink: async () => { const e = new Error('Could not make the verify link: INTERNAL_ERROR'); e.status = 502; throw e; },
    sendEmail: async () => assert.fail('must not be called'),
    staging: false,
    baseUrl: 'https://treehost.online',
  };
  await assert.rejects(
    () => sendVerificationFor({ username: 'steve', firebaseUid: 'fb1', email: 'steve@example.com' }, deps),
    (e) => e.status === 502 && /INTERNAL_ERROR/.test(e.message),
    'non-throttle errors must surface as-is for support diagnosis'
  );
});
