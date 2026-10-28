'use strict';

// Staff "Send verification email" handler, extracted so every §4.2 branch can be
// unit-tested without HTTP, Firebase or mail (spec §4.2, plan A2–A4).
// The route in src/server.js wires deps to the real firebase/mail/staging config.

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });
const { staffLinkField } = require('./util');

// Firebase Identity Toolkit throttles verification emails per address. TOO_MANY_ATTEMPTS_TRY_LATER
// (and QUIET_HOURS for some account types) means "too many emails to this address, try later" —
// that's on the recipient's side, not ours, so the message must say that instead of raw jargon.
const THROTTLED = /TOO_MANY_ATTEMPTS|QUIET_HOURS|TOO_MANY_REQUESTS/i;

/**
 * Send (or stage) a verification email for one staff-visible user.
 * deps: { linksEnabled, mailEnabled, emailLink, sendEmail, staging, baseUrl }
 * Returns { ok: true, sentTo, message, [link] } — the oobCode link is included
 * only in staging mode, via the shared staffLinkField gate.
 */
async function sendVerificationFor(u, deps) {
  if (!u) throw httpError(404, 'User not found');
  if (!u.firebaseUid) throw httpError(400, "This account doesn't use email sign-in, so there's nothing to verify.");
  if (!u.email) throw httpError(400, 'This account has no email address on file.');
  if (u.emailVerified) throw httpError(400, 'This email address is already verified.');
  if (!deps.linksEnabled() || !deps.mailEnabled()) {
    throw httpError(503, "Verification emails aren't set up on this site yet.");
  }
  // firebase.emailLink resolves to null (EMAIL_NOT_FOUND — e.g. the account was deleted in Firebase
  // since we read it). That's the same "links aren't usable here" situation as the 503 branch above:
  // sending would embed href="null" and the handler would still report success. Fail honestly instead.
  let link;
  try {
    link = await deps.emailLink('verify', u.email, deps.baseUrl + '/dashboard');
  } catch (e) {
    if (e && THROTTLED.test(`${e.message || ''} ${e.code || ''}`)) {
      throw httpError(429, `Google is rate-limiting verification emails for ${u.email} right now (too many were sent recently). Try again in an hour or so.`);
    }
    throw e;
  }
  if (!link) throw httpError(503, "Verification emails aren't set up on this site yet.");
  await deps.sendEmail(u.email, [
    'Confirm your email for Tree Host',
    [`Hi${u.username ? ` **${u.username}**` : ''}, please confirm this is your email address by pressing the button below.`],
    { text: 'Confirm my email', url: link },
    { heading: 'Confirm your email', preheader: 'One click to confirm your email address.', after: ["If you didn't create a Tree Host account, you can ignore this email."] },
  ]);
  return {
    ok: true,
    sentTo: u.email,
    message: `Verification email sent to ${u.email}`,
    ...staffLinkField(deps.staging, link),
  };
}

module.exports = { sendVerificationFor, resetPasswordResponse, changeEmailResponse };

/**
 * Response shape for the staff reset-password endpoint (A7): token storage and audit stay in the
 * route; the route hands us the already-built link plus staging/mail state, and we decide the
 * message and whether the one-time link is returned (staging-only, via staffLinkField).
 * deps: { staging }
 */
function resetPasswordResponse(deps) {
  return {
    success: true,
    ...staffLinkField(deps.staging, deps.link),
    message: deps.staging
      ? 'Staging: reset link below for testing (not emailed).'
      : 'Password reset link stored, but no email was sent from this endpoint. Use "Send password reset email" on the People row — that one emails the real link.',
  };
}

/**
 * Response shape for the staff change-email endpoint (A6/GAP-1): the pending change is already
 * persisted when we get here, so a missing email (links or mail not configured, or the oobCode
 * call failed) never fails the request — the message stays honest about what actually happened.
 * deps: { staging, newEmail, link }
 */
function changeEmailResponse(deps) {
  return {
    success: true,
    ...staffLinkField(deps.staging, deps.link),
    message: deps.link
      ? `Email change saved and a verification email sent to ${deps.newEmail}.`
      : 'Email change saved and a verification token stored, but no email was sent from this endpoint.',
  };
}
