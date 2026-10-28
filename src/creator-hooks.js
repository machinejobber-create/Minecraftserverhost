'use strict';
// A creator's own Discord webhook: Tree Host posts into their server when someone signs up through
// their link, and again when that person's first payment earns them a commission.
//
// This is NOT the per-server webhook in src/server-webhooks.js. That one is Tree Host telling a
// customer about their own server. This one hands a creator a feed of their own referrals, in the
// place their community already is.
//
// What it will never post: the referred person's email, their account id, or anything that would
// let a creator's Discord work out who a specific player is beyond the username they chose in
// public. A creator earning from a sign-up does not make that sign-up's details theirs.
//
// The URL is a bearer token. Anyone holding it can post into that channel as that webhook, so it is
// write-only everywhere above this file: saved, never read back to the browser, never logged, and
// never echoed in an error.

const hook = require('./discord-embed');

// The URL rule, the escaper and the posting itself are shared with every other webhook on the site
// (src/discord-embed.js). Re-exported here because this module's callers and tests know them by
// these names, and because one copy of "what is a webhook URL" is the whole point.
const { HOSTS, checkWebhook, plain, field } = hook;
const GREEN = hook.COLOR.green;
const GOLD = hook.COLOR.gold;


/**
 * Posts one message. Returns { ok } or { ok: false, message, gone } - `gone` means Discord says the
 * webhook no longer exists, so the caller should stop using it rather than retry forever.
 *
 * Never puts the URL in the message it returns: that text reaches a browser and a log.
 */
/** Posts a payload to a creator's webhook. The shared poster decides what each status means. */
async function send(url, payload, opts = {}) {
  return hook.post(url, payload, opts);
}

/** Sent once when a creator saves a webhook, so a wrong URL is found now and not in a month. */
function testMessage(username) {
  return hook.message(hook.embed({
    author: 'Tree Host creator program',
    title: '✅ Webhook connected',
    description: `This channel will now get a message when someone signs up for Tree Host through ${username ? `**${plain(username)}**'s` : 'your'} creator link, and again when one of them pays for the first time.`,
    color: GREEN,
    footer: 'You can change or remove this in your creator settings.',
  }));
}

/**
 * Someone signed up through their link.
 *
 * `username` is the name the new account chose, which is public on Tree Host anyway. Nothing else
 * about them goes out - no email, no id, no country, no plan they are looking at.
 */
function signupMessage({ username, code, total, headUrl = '' }) {
  return hook.message(hook.embed({
    author: 'Tree Host creator program',
    title: '🌱 New sign-up through your link',
    description: `**${plain(username)}** just made a Tree Host account with your link.`,
    color: GREEN,
    ...(headUrl ? { thumbnail: headUrl } : {}),
    fields: [
      field('Your code', plain(code), true),
      field('Sign-ups so far', total ? String(total) : '', true),
    ],
    footer: 'You earn when they make their first payment.',
  }));
}

/** Their first payment landed and it earned a commission. */
function commissionMessage({ username, amountCents, percent, tierLabel, balanceCents, payoutUrl = '' }) {
  const usd = (c) => `$${((Number(c) || 0) / 100).toFixed(2)}`;
  return hook.message(hook.embed({
    author: 'Tree Host creator program',
    title: `💰 You earned ${usd(amountCents)}`,
    description: `**${plain(username)}** made their first payment, so your ${percent}% commission is on your balance.`,
    color: GOLD,
    ...(payoutUrl ? { url: payoutUrl } : {}),
    fields: [
      field('Tier', plain(tierLabel || ''), true),
      field('Commission', `${percent}%`, true),
      field('Balance', usd(balanceCents), true),
    ],
    footer: 'Tree Host creator program',
  }));
}

/** A creator moved up a tier. */
function tierMessage({ tierLabel, percent, payingReferrals, nextLabel, nextAt }) {
  return hook.message(hook.embed({
    author: 'Tree Host creator program',
    title: `🏆 ${plain(tierLabel)} tier reached`,
    description: `${payingReferrals} people have signed up through your link and paid. You now earn **${percent}%** on a referred account's first payment.`,
    color: GOLD,
    fields: [
      field('Your rate', `${percent}%`, true),
      // Left out entirely at the top tier rather than filled with "there isn't one": a field that
      // exists only to say it does not apply is noise in a message meant to be good news.
      ...(nextLabel ? [field('Next tier', `${plain(nextLabel)} at ${nextAt} paying referrals`, true)] : []),
    ],
    footer: nextLabel ? 'Tree Host creator program' : 'That is the top tier - nothing above this one.',
  }));
}


module.exports = { checkWebhook, send, testMessage, signupMessage, commissionMessage, tierMessage, plain, HOSTS };
