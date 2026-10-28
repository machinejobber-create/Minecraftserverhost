'use strict';
// Linking a Tree Host account to a Discord account (OAuth2, `identify` only: a member ID and a name, nothing else), and
// which Discord roles each linked account should have. The bot asks for those roles with a shared secret; it never
// reads Tree Host's data directly.
const crypto = require('crypto');

const LINK_MINUTES = 10;
const CREATOR_ROLES = ['youtuber', 'streamer', 'tiktoker', 'creator'];
const FOUNDING_PLANS = ['lifetime', 'founding-lifetime'];

const api = () => (process.env.TREEHOST_DISCORD_API || 'https://discord.com/api/v10').replace(/\/$/, '');
const available = () => !!(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET);
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest();
const same = (a, b) => crypto.timingSafeEqual(sha256(a), sha256(b));

class LinkError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// state -> who started the link, in this browser. In memory: a restart only means pressing Link again.
const pending = new Map();

function dropExpired(now) {
  for (const [state, p] of pending) if (now - p.at > LINK_MINUTES * 60000) pending.delete(state);
}

/**
 * Starts a link. Returns the Discord address to send the browser to, and a nonce for a cookie on this browser, so
 * nobody can send someone else a link that attaches their Discord account to the sender's Tree Host account.
 */
function start(userId, redirectUri, now = Date.now()) {
  dropExpired(now);
  const state = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(24).toString('hex');
  pending.set(state, { userId, nonce, at: now });
  const query = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID, response_type: 'code', scope: 'identify', state, redirect_uri: redirectUri, prompt: 'consent',
  });
  return { url: `${api()}/oauth2/authorize?${query}`, nonce, maxAge: LINK_MINUTES * 60 };
}

/** Checks a returning browser and uses up its state. Returns the Tree Host user ID it was started for. */
function claim(state, nonce, now = Date.now()) {
  dropExpired(now);
  const p = pending.get(String(state || ''));
  if (!p) throw new LinkError('expired', 'That link has expired.');
  pending.delete(state);
  if (!nonce || !same(p.nonce, nonce)) throw new LinkError('browser', 'That link was started in a different browser.');
  return p.userId;
}

async function discordJson(route, init) {
  const response = await fetch(`${api()}${route}`, { ...init, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new LinkError('discord', `Discord answered ${response.status}`);
  return response.json();
}

/** Trades the one-time code for the member's ID and name. The access token isn't kept. */
async function identify(code, redirectUri) {
  const credentials = { client_id: process.env.DISCORD_CLIENT_ID, client_secret: process.env.DISCORD_CLIENT_SECRET };
  const form = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const token = await discordJson('/oauth2/token', {
    method: 'POST', headers: form,
    body: new URLSearchParams({ ...credentials, grant_type: 'authorization_code', code: String(code), redirect_uri: redirectUri }),
  });
  if (!token.access_token) throw new LinkError('discord', 'Discord sent no token');
  const me = await discordJson('/users/@me', { headers: { Authorization: `Bearer ${token.access_token}` } });
  await fetch(`${api()}/oauth2/token/revoke`, {
    method: 'POST', headers: form, body: new URLSearchParams({ ...credentials, token: token.access_token }), signal: AbortSignal.timeout(10000),
  }).catch(() => {});
  if (!/^\d{5,25}$/.test(String(me.id || ''))) throw new LinkError('discord', 'Discord sent an unusable member ID');
  const name = String(me.global_name || me.username || 'Discord user').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 40);
  return { discordId: String(me.id), discordName: name };
}

/**
 * Tree Host staff role -> the Discord role it earns (discord-bot/src/config.js ROLES).
 *
 * A Developer on a trial gets their own role. The reason is not labelling - it is that which staff
 * channels a trial can see has to be something you can decide separately, and you cannot do that if
 * they are wearing the same role as a full Developer. In game they still show as TH | DEV, because
 * players have no business knowing somebody's employment status.
 *
 * Community maps to Moderator because that is the job, and Assistant maps to nothing at all: it is
 * an integration with an API token, not a person who joins a server.
 */
const STAFF_DISCORD_ROLE = {
  owner: 'founder',
  admin: 'admin',
  'lead-developer': 'leadDeveloper',
  developer: 'developer',
  'developer-trial': 'developerTrial',
  security: 'security',
  staff: 'support',
  marketing: 'marketing',
  community: 'moderator',
  sysadmin: 'sysadmin',
  'sysadmin-trial': 'sysadminTrial',
};

/** Which Tree Host-managed Discord roles an account should have right now. */
function rolesFor(user, subs, usable) {
  if (user.restriction || user.disabled) return [];
  const paid = subs.filter((s) => usable(s) && !s.free);
  const roles = [];
  if (paid.length) roles.push('customer');
  if (paid.some((s) => s.oneTime && FOUNDING_PLANS.includes(s.planId))) roles.push('foundingLifetime');
  // Every creator type - YouTuber, Streamer, TikToker, Creator - gets the one Creator role in the
  // Discord. The platform someone makes videos on is on their own page and their stream card; it
  // does not need three near-identical roles in the member list, and a creator who moves from
  // YouTube to Twitch should not need a role swap to go with it.
  if (CREATOR_ROLES.includes(user.role)) roles.push('creator');
  // Staff get their Discord role from the account that holds it, so hiring somebody is one change
  // in one place rather than a role on the site and a second one somebody has to remember here.
  const staffRole = STAFF_DISCORD_ROLE[user.role];
  if (staffRole) roles.push(staffRole);
  return roles;
}

/** discordId -> roles for every linked account. */
function linkedRoles(users, subsOf, usable) {
  return users.filter((u) => u.discordId).map((u) => ({ discordId: u.discordId, roles: rolesFor(u, subsOf(u.id), usable) }));
}

/** The secret the bot sends. Without a long enough one configured, nothing is accepted. */
function botSecretOk(header) {
  const secret = process.env.BOT_API_SECRET || '';
  if (secret.length < 24) return false;
  const given = /^Bearer (.+)$/.exec(String(header || ''));
  return !!given && same(given[1], secret);
}

module.exports = { available, start, claim, identify, rolesFor, linkedRoles, botSecretOk, STAFF_DISCORD_ROLE, LinkError };
