'use strict';
/**
 * The one screen support opens when somebody writes in.
 *
 * Whatever the question - "I can't get in", "my email changed and it wasn't me", "is this person
 * who they say they are", "why is my card failing" - the first move was the same: open five
 * different panels, read them in order, and build a picture in your head. This builds that picture
 * once, in one shape, so the person answering a ticket at 2am sees the same thing as the person who
 * answers the follow-up on Tuesday.
 *
 * Two deliberate limits:
 *
 * It states signals, it does not decide. "Signed in from 6 places this week" is a fact; whether
 * that means a compromise or a person with a laptop, a phone and a friend's PC is a judgement for
 * the human reading it. So every signal carries its own evidence, and `standing` is a summary of
 * what was found rather than a verdict to act on - nothing in the codebase reads it to gate
 * anything, and nothing should start.
 *
 * It never invents a reason to distrust somebody. A new account is new, not suspicious; no 2FA is
 * a thing to offer help with, not a mark against them. Signals that only mean "this account is
 * young" or "this person has not turned on an optional feature" are `info`, never `warn`.
 */

const DAY = 86400000;

/** How sure we are that the person in the chat is the account holder, from what the account itself shows. */
const PROOF = {
  email: 'Email address is verified',
  twoFactor: 'Two-factor is on',
  discord: 'A Discord account is linked',
  mcName: 'A Minecraft name is set',
  payment: 'Has paid at least once',
};

/** A signal is { id, level, title, detail }. level: 'good' | 'info' | 'warn' | 'bad'. */
const signal = (id, level, title, detail = '') => ({ id, level, title, detail });

const ago = (t) => {
  if (!t) return '';
  const d = Math.floor((Date.now() - t) / DAY);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 30) return `${d} days ago`;
  if (d < 365) return `${Math.floor(d / 30)} months ago`;
  return `${Math.floor(d / 365)} years ago`;
};

/**
 * What the account can prove about itself. Support asks for one or two of these before doing
 * anything that moves an account - which ones is a human's call, but the list should not be.
 */
function identity(user, { discordName = '', mcEdition = '', hasPaid = false } = {}) {
  return {
    username: user.username || '',
    email: user.email || '',
    emailVerified: !!user.emailVerified || !user.firebaseUid,
    createdAt: user.createdAt || null,
    accountAgeDays: user.createdAt ? Math.floor((Date.now() - user.createdAt) / DAY) : null,
    lastLogin: user.lastLogin || null,
    discord: user.discordId ? { linked: true, name: discordName || user.discordName || '', id: String(user.discordId) } : { linked: false, name: '', id: '' },
    minecraft: user.mcName ? { name: user.mcName, edition: mcEdition || user.mcEdition || 'java' } : null,
    twoFactor: !!(user.mfa && user.mfa.on),
    hasPaid: !!hasPaid,
    // Which of the PROOF list this account currently satisfies, so a chat can say "confirm two of these".
    proofs: Object.keys(PROOF).filter((k) => ({
      email: !!user.emailVerified || !user.firebaseUid,
      twoFactor: !!(user.mfa && user.mfa.on),
      discord: !!user.discordId,
      mcName: !!user.mcName,
      payment: !!hasPaid,
    })[k]),
  };
}

/**
 * Everything worth noticing about an account, each with the evidence that produced it.
 *
 * `ctx` is supplied by the caller so this stays testable without the whole server:
 *   { sessions, moderation, failedLogins, emailChangedAt, passwordChangedAt, sharedWith, hasPaid,
 *     paymentFailures, discordName, mcEdition }
 */
function signals(user, ctx = {}) {
  const out = [];
  const sessions = ctx.sessions || [];
  const mod = ctx.moderation || [];
  const shared = ctx.sharedWith || [];

  // --- who they are ---
  if (user.restriction) {
    out.push(signal('restricted', 'bad', `Account is ${user.restriction.type || 'restricted'}`,
      user.restriction.until ? `Until ${new Date(user.restriction.until).toLocaleDateString()}` : 'No end date set'));
  }
  const active = mod.filter((m) => !m.liftedAt);
  if (active.length) out.push(signal('moderation', 'warn', `${active.length} moderation action${active.length === 1 ? '' : 's'} on record`, mod.slice(0, 3).map((m) => m.type).join(', ')));
  else if (mod.length) out.push(signal('moderation-past', 'info', `${mod.length} past moderation action${mod.length === 1 ? '' : 's'}, all lifted`));

  // An account sharing a browser with a restricted one is the signal worth surfacing - not because
  // it proves anything (families, shared PCs, internet cafes) but because it is the thing a human
  // would want to have been told before handing back access.
  const badShares = shared.filter((a) => a.restricted);
  if (badShares.length) {
    out.push(signal('shared-restricted', 'warn', `Shares a browser with ${badShares.length} restricted account${badShares.length === 1 ? '' : 's'}`,
      `${badShares.map((a) => a.username).slice(0, 4).join(', ')} — a shared computer looks identical to this, so treat it as a question, not an answer.`));
  } else if (shared.length) {
    out.push(signal('shared', 'info', `Shares a browser with ${shared.length} other account${shared.length === 1 ? '' : 's'}`, shared.map((a) => a.username).slice(0, 4).join(', ')));
  }

  // --- can they prove it is them ---
  if (!identity(user, ctx).emailVerified) out.push(signal('email-unverified', 'warn', 'Email address is not verified', 'They cannot receive a password reset until it is.'));
  if (!(user.mfa && user.mfa.on)) out.push(signal('no-2fa', 'info', 'Two-factor is off', 'Worth offering once the account is back in their hands.'));
  if (user.discordId) out.push(signal('discord', 'good', 'Discord is linked', user.discordName ? `@${user.discordName}` : ''));

  // --- signs somebody else has been in it ---
  if (ctx.emailChangedAt && Date.now() - ctx.emailChangedAt < 7 * DAY) {
    out.push(signal('email-changed', 'warn', `Email address changed ${ago(ctx.emailChangedAt)}`, 'The first thing taken in a compromise. Check they made this change.'));
  }
  if (ctx.passwordChangedAt && Date.now() - ctx.passwordChangedAt < 7 * DAY) {
    out.push(signal('password-changed', 'info', `Password changed ${ago(ctx.passwordChangedAt)}`));
  }
  if ((ctx.failedLogins || 0) >= 5) {
    out.push(signal('failed-logins', 'warn', `${ctx.failedLogins} failed sign-ins recently`, 'Somebody is guessing, or they are locked out of their own account.'));
  }
  const ips = [...new Set(sessions.map((s) => s.ip).filter(Boolean))];
  if (ips.length >= 4) {
    out.push(signal('many-places', 'warn', `Signed in from ${ips.length} different addresses`, 'Could be a phone, a laptop and a friend’s PC. Could not be.'));
  } else if (sessions.length) {
    out.push(signal('sessions', 'info', `${sessions.length} active sign-in${sessions.length === 1 ? '' : 's'}`, ips.length ? `${ips.length} address${ips.length === 1 ? '' : 'es'}` : ''));
  }

  // --- money ---
  if ((ctx.paymentFailures || 0) > 0) out.push(signal('payment-failed', 'info', `${ctx.paymentFailures} failed payment${ctx.paymentFailures === 1 ? '' : 's'}`, 'A card problem, usually. Not a trust signal.'));
  if (ctx.hasPaid) out.push(signal('paid', 'good', 'Has paid before'));

  // --- age, stated plainly and never as a mark against them ---
  const days = user.createdAt ? Math.floor((Date.now() - user.createdAt) / DAY) : null;
  if (days !== null) out.push(signal('age', days < 2 ? 'info' : 'good', `Account made ${ago(user.createdAt)}`, days < 2 ? 'New accounts are new. This is context, not a concern.' : ''));

  return out;
}

/**
 * A one-word summary of the signals, for the top of the panel.
 *
 * It exists so a list of twelve rows has a headline, and for nothing else: no code reads this to
 * decide what somebody may do. 'restricted' is the only one that states a fact rather than an
 * impression, because it comes straight off the account.
 */
function standing(list) {
  if (list.some((s) => s.id === 'restricted')) return { level: 'restricted', label: 'Restricted', why: 'There is an active restriction on this account.' };
  const warns = list.filter((s) => s.level === 'warn');
  if (warns.length >= 2) return { level: 'look', label: 'Worth a look', why: `${warns.length} things to read before acting: ${warns.map((w) => w.title.toLowerCase()).slice(0, 3).join('; ')}.` };
  if (warns.length === 1) return { level: 'look', label: 'Worth a look', why: `${warns[0].title}.` };
  return { level: 'ok', label: 'Nothing standing out', why: 'No restrictions, and nothing in the account that needs reading first.' };
}

/** The whole picture, as the API returns it. */
function summary(user, ctx = {}) {
  const list = signals(user, ctx);
  return { identity: identity(user, ctx), signals: list, standing: standing(list), proofNames: PROOF };
}

module.exports = { summary, signals, standing, identity, PROOF, ago };
