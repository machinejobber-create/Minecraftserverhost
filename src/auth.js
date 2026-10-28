'use strict';
// Accounts: customers (public sign-up), staff and admins; login sessions, staff invite links,
// password resets and personal API tokens.
const fsp = require('fs').promises;
const path = require('path');
const crypto = require('crypto');
const { DATA } = require('./paths');
const store = require('./store');
const mcName = require('./mc-name');
const { refValue, enc, dec } = require('./metrics'); // ref allowlist (discord/youtube/reddit/serverlist); shared with the page-view beacon
const firebase = require('./firebase');
const totp = require('./totp');

const SESSIONS_FILE = path.join(DATA, 'team-sessions.json');
const SESSION_TTL = 30 * 86400000;
const INVITE_TTL = 7 * 86400000;
const RESET_TTL = 60 * 60000;
const RATE_WINDOW = 15 * 60000;
const RATE_MAX = 10;
// An IP reaching this many failures in the rate-limit window (15 min) is auto-blocked for 24h.
const ATTACK_LIMIT = 15;
// Rate-limit keys that hold the caller's own IP ('reset:1.2.3.4'). The others hold what was typed ('user:<login>',
// 'link:<email>') or an account id ('fb2fa:<id>'), so they are never read as an IP.
const IP_FLOWS = ['ip', 'signup', 'invite', 'reset', 'resetuse', 'fb', 'link', 'donate', 'sftp'];
const LOGIN_MAX = 5; // wrong passwords (or 2FA codes) per address and per account before a 15-minute lockout
const SCRYPT = { N: 16384, r: 8, p: 1 };

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });
/** An error written for the person who sees it: shown as is, even as a 5xx (server.js publicMessage). */
const shownError = (status, message, code) => Object.assign(httpError(status, message, code), { expose: true });
/** An address as it may appear in the server log: "ja***@gmail.com". */
const maskEmail = (e) => String(e || '').replace(/^([^@]{0,2})[^@]*@/, '$1***@');
// The IP-keyed collections (ip-blocks, ip-notes) are stored under enc()'d keys: the Realtime Database rejects
// the dots in an IPv4 address, so raw keys failed every save and blocks were lost on each redeploy.
const encKeys = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [enc(k), v]));
const decKeys = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [dec(k), v]));
// True when a stored collection still has keys from before encoding (they never reached the database).
const rawKeys = (o) => Object.keys(o || {}).some((k) => enc(dec(k)) !== k);
/** The caller's IP from a rate-limit key that holds one ('reset:1.2.3.4'), else null. */
function keyIp(key) {
  const i = key.indexOf(':');
  const ip = key.slice(i + 1);
  return i > 0 && IP_FLOWS.includes(key.slice(0, i)) && /^[\d.:a-f]+$/i.test(ip) ? ip : null;
}

// Roles (what each may do is in rbac.js): owner runs Tree Host, admin runs the business, developer builds it,
// staff is Support, customer is everyone who signs up, and a creator (YouTuber, Streamer...) is a customer with a creator badge.
// Creator roles are customers with creator perks; only their badge differs.
// From the role definitions (src/rbac.js), so a new creator role counts everywhere at once.
const { CREATOR_ROLES, CUSTOMER_ROLES, DEFAULT_ROLES } = require('./rbac');
/**
 * Every role there is, read from src/rbac.js rather than written out again here.
 *
 * This used to be a hand-kept list, and cleanRole() turns anything not on it into 'customer'
 * SILENTLY - so a role added in rbac.js but forgotten here did not fail, it quietly made people
 * customers. Accepting someone for a job and demoting them in the same breath is exactly the shape
 * of bug that costs an afternoon to find.
 */
const ROLES = DEFAULT_ROLES.map((r) => r.id);
const cleanRole = (r) => (ROLES.includes(r) ? r : 'customer');
const isStaff = (u) => !!u && !CUSTOMER_ROLES.includes(u.role);
// Roles that are allowed to manage everything; the last one of the highest kind can't be removed.
const isOwner = (u) => !!u && u.role === 'owner';

function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(password, salt, 64, SCRYPT, (err, key) =>
      err ? reject(err) : resolve(`scrypt$${salt.toString('base64')}$${key.toString('base64')}`),
    );
  });
}

function verifyPassword(password, stored) {
  return new Promise((resolve) => {
    const [alg, salt, hash] = String(stored || '').split('$');
    if (alg !== 'scrypt' || !salt || !hash) return resolve(false);
    const expected = Buffer.from(hash, 'base64');
    crypto.scrypt(String(password), Buffer.from(salt, 'base64'), expected.length, SCRYPT, (err, key) =>
      resolve(!err && crypto.timingSafeEqual(key, expected)),
    );
  });
}

// Names that look official ("admin", "TreeHost_Support") are reserved, so nobody can pose as the team.
const RESERVED_EXACT = new Set(['root', 'sysadmin', 'superuser', 'support', 'staff', 'mod', 'mods', 'owner', 'system', 'security', 'billing',
  'help', 'info', 'abuse', 'postmaster', 'webmaster', 'hostmaster', 'noreply', 'api', 'server', 'console', 'null', 'undefined', 'team']);
const RESERVED_START = ['admin', 'administrator', 'treehost', 'moderator', 'official', 'staffteam', 'supportteam'];
// How long before you can change your username again, and how long a name you let go of stays
// yours. The cooldown is what stops a rename being a clean slate; the hold is what stops the next
// person inheriting everything said about you.
const NAME_COOLDOWN = 30 * 86400000;
const NAME_HOLD = 30 * 86400000;
/**
 * "Chrome on Windows" from a user agent string, or null.
 *
 * Deliberately coarse. The point is to let somebody recognise their own sign-in in a list, which
 * a browser and an operating system do; the full string identifies a machine, which is more than
 * this needs to know and more than we should keep.
 */
function deviceName(ua) {
  const s = String(ua || '');
  if (!s) return null;
  const browser = /Edg\//.test(s) ? 'Edge'
    : /OPR\//.test(s) ? 'Opera'
    : /Firefox\//.test(s) ? 'Firefox'
    : /Chrome\//.test(s) ? 'Chrome'
    : /Safari\//.test(s) ? 'Safari'
    : null;
  const os = /Windows/.test(s) ? 'Windows'
    : /Android/.test(s) ? 'Android'
    : /iPhone|iPad|iOS/.test(s) ? 'iOS'
    : /Mac OS X|Macintosh/.test(s) ? 'macOS'
    : /Linux/.test(s) ? 'Linux'
    : null;
  if (!browser && !os) return null;
  return [browser, os].filter(Boolean).join(' on ');
}

function isReservedUsername(u) {
  const n = String(u || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/\d+$/, '');
  return RESERVED_EXACT.has(n) || RESERVED_START.some((r) => n.startsWith(r)) || n.endsWith('admin');
}

function validateUsername(u) {
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(String(u || ''))) throw httpError(400, 'Username must be 3-32 letters, numbers, dots, dashes or _');
  if (isReservedUsername(u)) throw httpError(400, "That username is reserved, so nobody can pretend to be the Tree Host team. Please pick another.");
}

function validatePassword(p) {
  if (String(p || '').length < 8) throw httpError(400, 'Password must be at least 8 characters');
  if (String(p).length > 200) throw httpError(400, 'Password is too long');
  // The usual first guesses. Not a breach-corpus check, but it stops the top of every list.
  if (/^(?:password|passwort|qwerty|abc123|iloveyou|admin|welcome|monkey|dragon|letmein|minecraft|server|treehost|12345678|123456789|11111111|00000000)/i.test(String(p))) {
    throw httpError(400, 'That password is too common. Pick something less guessable.');
  }
  if (/^(.)\1{7,}$/.test(String(p))) throw httpError(400, 'That password is too common. Pick something less guessable.');
}

/**
 * Either edition. A Bedrock gamertag can contain spaces, so the Java rule alone turned every
 * Bedrock player away at the door with a message that read like their own name was wrong.
 */
function validateMcName(n) {
  if (n && !mcName.isMcName(n)) {
    throw httpError(400, 'Minecraft name must be 3-16 characters: a Java username (letters, numbers and _) or a Bedrock gamertag (which may contain spaces).');
  }
}

function cleanEmail(e) {
  const email = String(e || '').trim().toLowerCase();
  if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200)) throw httpError(400, 'That email address does not look right');
  return email;
}

// ---------- age (from the birthday) ----------
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** 'YYYY-MM-DD' when the year, month and day make a real date, else null. */
function birthDateOf(y, m, d) {
  const mm = Math.round(Number(m));
  const dd = Math.round(Number(d));
  if (!(mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31)) return null;
  const date = new Date(y, mm - 1, dd);
  if (date.getMonth() !== mm - 1) return null; // 31 April, 30 February...
  return isoDay(date);
}
/** Full years old on `now`. */
function exactAge(birthDate, now = new Date()) {
  const [y, m, d] = birthDate.split('-').map(Number);
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
  return age;
}
/**
 * { group: 'minor' | 'adult' | 'unknown', turns18At }: from the birthday when we have it; from the year alone only when
 * it settles it (born 19+ years ago is an adult, 17 or fewer a minor; 18 years ago could be either).
 */
function ageInfo(u, now = new Date()) {
  if (u && u.birthDate) {
    const [y, m, d] = u.birthDate.split('-').map(Number);
    const turns18 = new Date(y + 18, m - 1, d).getTime();
    const minor = exactAge(u.birthDate, now) < 18;
    return { group: minor ? 'minor' : 'adult', turns18At: minor ? turns18 : null };
  }
  const y = u && Number(u.birthYear);
  if (!y) return { group: 'unknown', turns18At: null };
  const diff = now.getFullYear() - y;
  return { group: diff >= 19 ? 'adult' : diff <= 17 ? 'minor' : 'unknown', turns18At: null };
}

class Auth {
  constructor() {
    this.users = [];
    this.invites = [];
    this.resets = [];
    this.sessions = new Map();
    this.blocked = {}; // ip -> { until, reason, by, at } (loaded in init)
    this.attackers = new Map(); // ip -> { hits, first, last, kinds } (in-memory telemetry)
    this.renewed = null;
    this.attempts = new Map();
    // staging is set by init(): the TREEHOST_STAGING seed must not be pre-empted by a constructor default.
    this.settings = { allowSignup: true, baseUrl: '' };
    // Who becomes an admin: the emails in TREEHOST_ADMIN_EMAILS (once the email is verified).
    // allowFirstAdmin (local testing only): the very first account becomes an admin.
    this.adminEmails = new Set(
      String(process.env.TREEHOST_ADMIN_EMAILS || '')
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    );
    this.allowFirstAdmin = false;
    // TREEHOST_DEFAULT_ROLE (local testing only): the role to give new accounts when testing different roles.
    this.defaultRole = cleanRole(process.env.TREEHOST_DEFAULT_ROLE || '');
    // TREEHOST_SIGNUP_CODE (a test site for invited testers): new accounts need the code from the tester link.
    this.signupCode = '';
    // Passkey challenges (an honest stub, src/passkeys.js): issued and burned, nothing else yet.
    this.passkeyChallenges = new Map();
  }

  async init() {
    const d = (await store.load('team-users')) || {};
    // The Realtime Database drops empty arrays: put them back.
    this.users = Object.values(d.users || {}).map((u) => ({ ...u, tokens: Object.values(u.tokens || {}) }));
    this.invites = Object.values(d.invites || {}).filter((i) => i.expires > Date.now());
    this.resets = Object.values(d.resets || {}).filter((r) => r.expires > Date.now());
    this.settings = { allowSignup: true, baseUrl: '', staging: process.env.TREEHOST_STAGING === '1' || process.env.MCPT_STAGING === '1', ...this.settings, ...(d.settings || {}) };
    // Names released by a rename, still held for whoever let them go. Kept across a restart on
    // purpose: a hold that lasts only until the next deploy protects nobody.
    this.nameHolds = Object.values(d.nameHolds || {}).filter((h) => h && Date.now() - h.at < NAME_HOLD);
    // Roles from the old team-only version.
    let migrated = false;
    for (const u of this.users) {
      if (u.role === 'dev' || u.role === 'tester') (u.role = 'staff'), (migrated = true);
      if (u.role === 'pending') (u.role = 'customer'), (migrated = true);
      // Old-style suspensions become restrictions (people can sign in to see why and appeal).
      if (u.disabled) {
        u.restriction = { type: 'suspended', actionId: null, until: null, at: Date.now() };
        delete u.disabled;
        migrated = true;
      }
    }
    // Role-based access: there must always be an Owner. Emails in TREEHOST_ADMIN_EMAILS are Owners; if there is
    // none yet, the earliest admin becomes the Owner.
    for (const u of this.users) {
      if (u.role === 'admin' && u.email && this.adminEmails.has(u.email)) (u.role = 'owner'), (migrated = true);
    }
    if (!this.users.some(isOwner)) {
      const first = this.users.filter((u) => u.role === 'admin').sort((a, b) => a.createdAt - b.createdAt)[0];
      if (first) (first.role = 'owner'), (migrated = true);
    }
    if (migrated) await this.save();
    // Sessions live in the store (Firebase when set up), so a redeploy — which wipes the
    // ephemeral data folder — no longer signs everyone out. Local file stays as a migration
    // source for installs that had sessions saved the old way.
    try {
      const saved = await store.load('auth-sessions');
      for (const [hash, s] of Object.entries(saved || {})) {
        if (s && s.expires > Date.now()) this.sessions.set(hash, { ...s, userId: String(s.userId) });
      }
    } catch {
      /* none yet */
    }
    // One-time migration: sessions saved to the old local file move into the store.
    try {
      const list = JSON.parse(await fsp.readFile(SESSIONS_FILE, 'utf8'));
      let moved = 0;
      for (const [hash, s] of list) {
        if (s && s.expires > Date.now() && !this.sessions.has(hash)) {
          this.sessions.set(hash, s);
          moved++;
        }
      }
      if (moved) {
        await this.saveSessions();
        await fsp.unlink(SESSIONS_FILE).catch(() => {});
        console.log(`  Migrated ${moved} session${moved === 1 ? '' : 's'} to the store.`);
      }
    } catch {
      /* no legacy file */
    }
    // dec() leaves raw keys alone, so local copies saved before keys were encoded still load. They are written back
    // once in the new form: otherwise they would only reach the database when a block or note next changes.
    const blocks = await store.load('ip-blocks');
    const notes = await store.load('ip-notes');
    this.blocked = decKeys(blocks);
    this.ipNotes = decKeys(notes);
    if (rawKeys(blocks)) this.saveBlocked();
    if (rawKeys(notes)) this.saveIpNotes();
  }

  async write(file, data) {
    await fsp.mkdir(DATA, { recursive: true });
    const tmp = file + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fsp.rename(tmp, file);
  }

  save() {
    return store.save('team-users', { users: this.users, invites: this.invites, resets: this.resets, settings: this.settings, nameHolds: this.nameHolds || [] });
  }

  saveSessions() {
    return store.save('auth-sessions', Object.fromEntries(this.sessions));
  }

  publicUser(u) {
    const age = ageInfo(u);
    return {
      // Under 18 or not (from the birthday; 'unknown' when only a year that could go either way is known), the day they
      // turn 18, and whether the dashboard should ask for their birthday (customers only).
      ageGroup: age.group,
      turns18At: age.turns18At,
      needsBirthday: !u.birthDate && CUSTOMER_ROLES.includes(u.role),
      firebase: !!u.firebaseUid,
      id: u.id,
      username: u.username,
      email: u.email || '',
      role: u.role,
      mcName: u.mcName || '',
      mcEdition: u.mcEdition || (u.mcName ? mcName.editionOf(u.mcName) || 'java' : ''),
      createdAt: u.createdAt,
      disabled: !!u.restriction,
      restriction: u.restriction || null,
      lastLogin: u.lastLogin || null,
      emailVerified: u.firebaseUid ? !!u.emailVerified : true,
      marketingOptOut: !!u.marketingOptOut,
      // When the username was last changed, so the account page can show the 30-day cooldown.
      usernameChangedAt: u.nameHistory && u.nameHistory.length ? u.nameHistory[u.nameHistory.length - 1].at : null,
      twoFactor: !!(u.mfa && u.mfa.on),
      // Second-factor methods on the account, so the Security card can offer email codes and passkeys.
      mfaEmail: !!(u.mfa && u.mfa.email && u.mfa.email.on),
      mfaPasskey: false, // passkeys are an honest stub (see src/passkeys.js): nothing stored yet
      backupEmail: u.backupEmail || null,
      backupEmailPending: u.backupEmailPending ? u.backupEmailPending.email : null,
      ref: u.ref || null,
      // The creator this account was attributed to at signup (their own display code; spec §11 E1).
      creatorCode: u.creatorCode || null,
      // An Owner email that isn't verified yet: it becomes Owner as soon as the email is verified.
      ownerPending: !!u.email && this.adminEmails.has(u.email) && u.role !== 'owner',
    };
  }

  /** Minecraft names of support staff and admins (only used by the local personal mode). */
  /** Staff names as a server sees them - a Bedrock member under their Floodgate name. */
  mcNames() {
    return this.users.filter((u) => isStaff(u) && !u.disabled && !u.restriction)
      .map((u) => mcName.serverName(u.mcName, u.mcEdition)).filter(Boolean);
  }

  userById(id) {
    return this.users.find((u) => u.id === id) || null;
  }

  firstAdmin() {
    return this.users.find(isOwner) || this.users.find((u) => u.role === 'admin') || null;
  }

  /** True when someone can run the place (an Owner exists). */
  hasOwner() {
    return this.users.some(isOwner);
  }

  async setSettings({ allowSignup, baseUrl, staging }) {
    if (allowSignup !== undefined) this.settings.allowSignup = !!allowSignup;
    if (staging !== undefined) this.settings.staging = !!staging;
    if (baseUrl !== undefined) {
      // Validate and normalize the base URL
      const url = String(baseUrl || '').trim();
      if (url) {
        // Ensure it has a protocol and ends without a trailing slash
        let normalized = url;
        if (!normalized.startsWith('http://') && !normalized.startsWith('https://')) {
          normalized = 'https://' + normalized;
        }
        normalized = normalized.replace(/\/$/, '');
        this.settings.baseUrl = normalized;
      } else {
        this.settings.baseUrl = '';
      }
    }
    await this.save();
    return this.settings;
  }

  /** Age gate (COPPA): accounts are for people 13 and older, asked neutrally. Returns the birth year. */
  checkAge(body) {
    return this.checkBirth(body).birthYear;
  }

  /**
   * The birthday from a form: { birthYear, birthDate: 'YYYY-MM-DD' | null }. With the month and day the age is exact
   * (so we know the day someone turns 18); with only the year, someone who turns 13 this year counts as 12 (never let
   * an under-13 through).
   */
  checkBirth(body) {
    const y = Math.round(Number(body.birthYear));
    const now = new Date();
    if (!(y >= 1900 && y <= now.getFullYear())) throw httpError(400, 'Choose the year you were born.');
    const birthDate = birthDateOf(y, body.birthMonth, body.birthDay);
    if (body.birthMonth !== undefined && body.birthMonth !== '' && !birthDate) throw httpError(400, "That date doesn't exist. Check the day and month.");
    if (birthDate && birthDate > isoDay(now)) throw httpError(400, "That birthday hasn't happened yet.");
    const tooYoung = birthDate ? exactAge(birthDate, now) < 13 : now.getFullYear() - y <= 13;
    if (tooYoung) throw httpError(403, 'Sorry, you need to be at least 13 to make a Tree Host account.', 'TOO_YOUNG');
    return { birthYear: y, birthDate };
  }

  /**
   * An existing account adds its birthday (asked once on the dashboard). After that only staff change it, so a
   * minor can't make themselves 18 to get around their limits.
   */
  async setBirthday(id, body) {
    const user = this.userById(id);
    if (!user) throw httpError(404, 'User not found');
    if (user.birthDate) throw httpError(409, 'Your birthday is already saved. To correct it, contact support.');
    const { birthYear, birthDate } = this.checkBirth(body);
    if (!birthDate) throw httpError(400, 'Choose the day, month and year you were born.');
    user.birthYear = birthYear;
    user.birthDate = birthDate;
    await this.save();
    return user;
  }

  /**
   * Applies ?ref= attribution to a new user: static channels and active creator codes are kept
   * verbatim, everything else is 'other' (refValue). When the ref resolves to an active creator
   * (via the passed registry hook) the account is attributed to them for good — commissions and
   * stats read user.creatorCode/creatorId from then on. With no creators registered this is
   * exactly the old single-arg behavior.
   */
  applyRef(user, body, opts = {}) {
    const codes = Array.isArray(opts.creatorCodes) ? opts.creatorCodes : [];
    user.ref = refValue(body.ref, { creatorCodes: codes });
    const byCode = typeof opts.creatorByCode === 'function' ? opts.creatorByCode : null;
    const c = byCode && user.ref ? byCode(user.ref) : null;
    if (c && c.status === 'active') {
      user.creatorCode = c.code;
      user.creatorId = c.id;
    }
    return user;
  }

  /** Public sign-up: creates a customer account right away. */
  async signup(body, ip, opts = {}) {
    if (!this.settings.allowSignup) throw httpError(403, 'Sign-ups are closed right now. Please try again later.');
    if (!body.acceptTerms) throw httpError(400, 'Please accept the Terms of Service and Privacy Policy.');
    const { birthYear, birthDate } = this.checkBirth(body);
    this.checkRate([`signup:${ip}`]);
    this.checkSignupCode(body, [`signup:${ip}`]);
    this.recordFailure([`signup:${ip}`]);
    if (!cleanEmail(body.email)) throw httpError(400, 'Enter your email address');
    const first = !this.hasOwner();
    // Use TREEHOST_DEFAULT_ROLE if set, otherwise owner for first account in local testing, otherwise customer
    const defaultRole = this.defaultRole || (first && this.allowFirstAdmin ? 'owner' : '');
    const user = await this.createUser(body, defaultRole || 'customer');
    if (user.role === 'customer') {
      let code;
      do { code = crypto.randomBytes(5).toString('hex').toUpperCase(); }
      while (this.users.some((u) => u !== user && u.referralCode === code));
      user.referralCode = code;
      const requested = String(body.customerReferralCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
      const findReferrer = typeof opts.customerReferralByCode === 'function' ? opts.customerReferralByCode : null;
      const referrer = requested && findReferrer ? findReferrer(requested) : null;
      if (referrer && referrer.id !== user.id && referrer.role === 'customer' && !referrer.restriction) {
        user.referredBy = referrer.id;
      }
    }
    user.birthYear = birthYear;
    if (birthDate) user.birthDate = birthDate;
    // Where the visitor came from (?ref=discord etc.), sanitized against the allowlist. A bad
    // or missing ref never fails the signup: refValue returns 'other' for junk, null for absent.
    this.applyRef(user, body, opts);
    await this.save();
    return { user, token: await this.createSession(user, { ip, ua: opts.ua }) };
  }

  // ----- rate limiting -----

  checkRate(keys, max = RATE_MAX) {
    const now = Date.now();
    // Blocked IP? Every auth path calls checkRate, so this gates sign-in, signup, resets, invites.
    for (const key of keys) {
      const ip = keyIp(key);
      if (ip && this.isBlocked(ip)) {
        throw httpError(403, 'Your network is blocked from signing in for now. Contact support if you think this is a mistake.', 'IP_BLOCKED');
      }
    }
    for (const key of keys) {
      const recent = (this.attempts.get(key) || []).filter((t) => now - t < RATE_WINDOW);
      this.attempts.set(key, recent);
      if (recent.length >= max) {
        // The attempt is a signal even (especially) when the limiter rejects it: this is what a
        // brute-force looks like from the inside. Track it under the caller's IP (every flow, so tripping any
        // limiter repeatedly auto-blocks), then reject.
        this.recordFailure(keys, keys[0] ? keyIp(keys[0]) : null, 'ratelimited');
        throw httpError(429, 'Too many attempts. Try again in 15 minutes.');
      }
    }
  }

  // ----- two-factor sign-in (authenticator app codes via src/totp.js, and email codes) -----

  /** The second-factor methods this account can sign in with, in the order they're offered.
   *  Email is offered to every 2FA account with an email on file: the code only ever goes to that
   *  address, requested fresh at sign-in (mfa.email is the older per-account opt-in and still counts). */
  mfaMethods(user) {
    const m = user && user.mfa;
    if (!m || !m.on) return [];
    const methods = ['totp'];
    if (m.email || user.email || user.backupEmail) methods.push('email');
    return methods;
  }

  hasMfa(user) {
    return this.mfaMethods(user).length > 0;
  }

  /** Asks for (and checks) the 2FA code when the account has 2FA on. A wrong code counts like a wrong password.
   *  method: which method the code is for when several are on ('totp' default, 'email' fallback; recovery codes
   *  are accepted either way). Without a code the error carries the methods so the browser can ask which to use. */
  checkSecondFactor(user, code, keys, method, ip = null) {
    const methods = this.mfaMethods(user);
    if (!methods.length) return;
    if (!code) {
      throw Object.assign(
        new Error(methods.length > 1 ? 'Two-factor sign-in is on for this account.' : 'Enter the 6-digit code from your authenticator app.'),
        { status: 401, code: 'MFA_REQUIRED', methods },
      );
    }
    if (!this.useSecondFactor(user, code, method)) {
      this.recordFailure(keys, ip, 'mfa');
      throw httpError(401, "That code didn't work. Use the newest code in your authenticator app, a code we emailed you, or one of your recovery codes.", 'MFA_INVALID');
    }
  }

  /** A current authenticator code (each one works once), a one-time emailed code, or an unused recovery code.
   *  method: 'email' checks the emailed code first; anything else (or the default) checks the app first.
   *  session: true for checks inside an already-signed-in session (backup email, turning methods off) —
   *  there the code proves presence, not a fresh login, so the current step may be reused once. */
  useSecondFactor(user, code, method, session = false) {
    const c = String(code || '').trim();
    const order = method === 'email' ? ['email', 'totp'] : ['totp', 'email'];
    for (const kind of order) {
      if (kind === 'totp' && user.mfa.secret) {
        const step = totp.verify(user.mfa.secret, c);
        if (step !== null && (session ? step >= (user.mfa.lastStep || 0) : step > (user.mfa.lastStep || 0))) {
          user.mfa.lastStep = step;
          this.save().catch(() => {});
          return true;
        }
      } else if (kind === 'email' && (user.mfa.email || user.mfa.loginCode) && this.useEmailedCode(user, c)) return true;
    }
    const h = sha256(c.toUpperCase().replace(/[^A-Z0-9]/g, ''));
    const i = (user.mfa.recovery || []).indexOf(h);
    if (i >= 0) {
      user.mfa.recovery.splice(i, 1);
      this.save().catch(() => {});
      return true;
    }
    return false;
  }

  /** The emailed sign-in code (issued by sendLoginEmailCode), each one working once. */
  useEmailedCode(user, code) {
    const p = user.mfa.loginCode;
    if (!p || Date.now() > p.expires) return false;
    if (!crypto.timingSafeEqual(Buffer.from(sha256(String(code || '').trim())), Buffer.from(p.hash))) return false;
    delete user.mfa.loginCode;
    this.save().catch(() => {});
    return true;
  }

  /** Step 1: a new secret to add to the authenticator app (not on until a code from it is entered). */
  async startTwoFactor(user) {
    if (this.hasMfa(user)) throw httpError(400, 'Two-factor authentication is already on.');
    const secret = totp.newSecret();
    user.mfaPending = { secret, at: Date.now() };
    await this.save();
    return { secret, uri: totp.uri(secret, user.email || user.username) };
  }

  /** Step 2: a code from the app turns it on. Returns 8 one-time recovery codes (shown once). */
  async enableTwoFactor(user, code) {
    const p = user.mfaPending;
    if (!p || Date.now() - p.at > 30 * 60000) throw httpError(400, 'Start the setup again (it expires after 30 minutes).');
    const step = totp.verify(p.secret, code);
    if (step === null) throw httpError(400, "That code didn't match. Check the time on your phone is set automatically, then try the newest code.");
    const recovery = Array.from({ length: 8 }, () => crypto.randomBytes(5).toString('hex').toUpperCase().replace(/(.{5})(.{5})/, '$1-$2'));
    user.mfa = { on: true, secret: p.secret, at: Date.now(), lastStep: step, recovery: recovery.map((r) => sha256(r.replace('-', ''))) };
    delete user.mfaPending;
    await this.save();
    return { recovery };
  }

  // ----- email codes (a second-factor method for accounts with an email on file) -----
  /** A one-time emailed code: 6 digits, good for 10 minutes, single use, max 5 wrong tries per code. */
  async startEmailCode(user, send) {
    if (!user.email) throw httpError(400, 'Add your email address in Account first, then set this up.');
    if (!user.mfa || !user.mfa.on) throw httpError(400, 'Turn on two-factor sign-in with an authenticator app first.');
    if (user.mfa.email && user.mfa.email.on) throw httpError(400, 'Email codes are already set up.');
    if (!send) throw shownError(503, 'Email is not set up yet. Please contact support.');
    const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    user.mfa.emailPending = { hash: sha256(code), expires: Date.now() + 10 * 60000, tries: 0 };
    await this.save();
    // mail.send() answers false (rather than throwing) when no email key is set: that is not "sent" either.
    let sent;
    try {
      sent = await send(user.email, code);
    } catch (e) {
      this.note2fa(`couldn't email the setup code to ${maskEmail(user.email)} for ${user.username}: ${e.message}`);
      throw shownError(502, "We couldn't send the email just now. Try again in a few minutes, or contact support.");
    }
    if (sent === false) {
      this.note2fa(`couldn't email the setup code to ${maskEmail(user.email)} for ${user.username}: email sending is not set up`);
      throw shownError(503, 'Email is not set up yet. Please contact support.');
    }
    return { sentTo: user.email };
  }

  /** A code from the inbox turns email codes on. */
  async enableEmailCode(user, code) {
    const p = user.mfa && user.mfa.emailPending;
    if (!p || Date.now() - p.expires > 10 * 60000) throw httpError(400, 'The code expired. Send a new one and try again.');
    p.tries++;
    if (!crypto.timingSafeEqual(Buffer.from(sha256(String(code || '').trim())), Buffer.from(p.hash))) {
      // Five tries per code, then the pending code goes away: send a new one.
      if (p.tries >= 5) delete user.mfa.emailPending;
      await this.save();
      throw httpError(400, "That code didn't match. Send a new one and try again.");
    }
    user.mfa.email = { on: true, at: Date.now() };
    delete user.mfa.emailPending;
    await this.save();
    return { ok: true };
  }

  /** Turns email codes off. Needs any working second factor, so a stolen session can't weaken the account. */
  async disableEmailCode(user, code) {
    if (!user.mfa || !user.mfa.email || !user.mfa.email.on) return;
    if (!this.useSecondFactor(user, code, undefined, true)) throw httpError(400, "That code didn't work.");
    delete user.mfa.email;
    await this.save();
  }

  // ----- email codes at sign-in -----

  /**
   * Issues a sign-in code to the account's email and remembers it on the account (hashed, like every other
   * code here). The browser only gets a random handle — never the user id — and the answer is identical
   * whether or not the address has an account, so this can't confirm who has one.
   */
  async sendLoginEmailCode(loginOrUser, send) {
    const user = typeof loginOrUser === 'string' ? this.findByLogin(loginOrUser) : loginOrUser;
    if (!send) throw shownError(503, "We can't email codes right now. Use your authenticator app or a recovery code, or ask support to turn two-factor off (link below).");
    // One email a minute per account: asked again sooner, nothing is sent and the code already sent stays valid (so
    // nobody can flood someone's inbox, or keep replacing the code they're about to type).
    const recent = user && user.mfa && user.mfa.loginCode && user.mfa.loginCode.expires - 10 * 60000 > Date.now() - 60000;
    // The same code goes to the main email and the verified backup email: whoever can reach either
    // inbox can sign in, which is the whole point of a backup address.
    const targets = [...new Set([user && user.email, user && user.backupEmail].filter(Boolean))];
    if (user && targets.length && this.hasMfa(user) && !user.disabled && !recent) {
      const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
      user.mfa.loginCode = { hash: sha256(code), expires: Date.now() + 10 * 60000, tries: 0 };
      await this.save();
      // One bad address must not cost the other inbox its code. Failures stay out of the answer (it must not say
      // whether the account exists) but go to the server log, so "the code never came" can be looked up.
      await Promise.all(targets.map(async (to) => {
        try {
          if ((await send(to, code)) === false) throw new Error('email sending is not set up (RESEND_API_KEY)');
        } catch (e) {
          this.note2fa(`couldn't email the sign-in code to ${maskEmail(to)} for ${user.username}: ${e.message}`);
        }
      }));
    } else {
      // Why nothing was sent, for the server log only (never the code, never what was typed).
      const why = !user ? (typeof loginOrUser === 'string' && loginOrUser.trim() ? 'no account matches what was typed' : 'no username or email was given')
        : !targets.length ? `${user.username} has no email address on file`
          : !this.hasMfa(user) ? `${user.username} doesn't have two-factor sign-in on`
            : user.disabled ? `${user.username} is suspended`
              : `${user.username} was sent one less than a minute ago`;
      this.note2fa(`sign-in code not sent: ${why}`);
    }
    // Same shape (and same silence) either way, so this endpoint can't be used to find out who has an account.
    return { sent: true, handle: randomToken(12) };
  }

  /** Checks a sign-in code from the inbox (each one works once, max 5 wrong tries, 10 minutes). */
  checkLoginEmailCode(user, code) {
    const p = user.mfa && user.mfa.loginCode;
    if (!p || Date.now() > p.expires) throw httpError(400, 'That code expired. Send a new one and try again.');
    p.tries++;
    if (!crypto.timingSafeEqual(Buffer.from(sha256(String(code || '').trim())), Buffer.from(p.hash))) {
      if (p.tries >= 5) delete user.mfa.loginCode;
      this.save().catch(() => {});
      throw httpError(400, "That code didn't work. Send a new one and try again.");
    }
    delete user.mfa.loginCode;
    this.save().catch(() => {});
    return user;
  }

  // ----- backup email (a second address that also gets sign-in codes) -----

  /**
   * Starts adding or changing the backup email. The 6-digit code goes to THAT address, so it only
   * becomes the backup once its inbox proves it's theirs. Routes gate this behind a working second
   * factor when the account has one, so a stolen session can't quietly reroute sign-in codes.
   */
  async startBackupEmail(user, email, send) {
    const e = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) || e.length > 200) throw httpError(400, 'That email address does not look right.');
    if (e === String(user.email || '').toLowerCase()) throw httpError(400, 'That is already your main email address.');
    if (!send) throw httpError(503, 'Email is not set up yet. Please contact support.');
    const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    user.backupEmailPending = { email: e, hash: sha256(code), expires: Date.now() + 10 * 60000, tries: 0 };
    await this.save();
    await send(e, code);
    return { sentTo: e };
  }

  /** A code from the backup inbox confirms it (each one works once, max 5 wrong tries, 10 minutes). */
  async confirmBackupEmail(user, code) {
    const p = user.backupEmailPending;
    if (!p || Date.now() > p.expires) throw httpError(400, 'That code expired. Send a new one and try again.');
    p.tries++;
    if (!crypto.timingSafeEqual(Buffer.from(sha256(String(code || '').trim())), Buffer.from(p.hash))) {
      if (p.tries >= 5) delete user.backupEmailPending;
      await this.save();
      throw httpError(400, "That code didn't match. Send a new one and try again.");
    }
    user.backupEmail = p.email;
    delete user.backupEmailPending;
    await this.save();
    return { backupEmail: user.backupEmail };
  }

  async removeBackupEmail(user) {
    delete user.backupEmail;
    delete user.backupEmailPending;
    await this.save();
  }

  async disableTwoFactor(user, code) {
    if (!this.hasMfa(user)) return;
    if (!this.useSecondFactor(user, code, undefined, true)) throw httpError(400, "That code didn't work.");
    delete user.mfa;
    await this.save();
  }

  /**
   * Failed sign-ins against THIS account in the last day.
   *
   * From the rate limiter's per-username bucket, not authFailures - that one is site-wide telemetry
   * with no username on it, so showing it on a person's account would have told support that every
   * failed login on Tree Host was an attempt on them.
   */
  recentFailuresFor(user, withinMs = 86400000) {
    const key = `user:${String((user && user.username) || '').toLowerCase()}`;
    const now = Date.now();
    return (this.attempts.get(key) || []).filter((t) => now - t < withinMs).length;
  }

  recordFailure(keys, ip = null, kind = null) {
    for (const key of keys) this.attempts.set(key, [...(this.attempts.get(key) || []), Date.now()]);
    // Security telemetry: failed sign-in/auth attempts by kind (login, signup, mfa, reset...),
    // kept for the last 24h for the Security dashboard's traffic signals. Key format: 'kind:...'
    try {
      // The caller's flow name wins ('login' when only ip:/user: keys exist); else the first key
      // that names the flow ('signup:…', 'fb2fa:…', 'reset:…').
      const flow = kind || (keys.map((k) => String(k).split(':')[0]).find((k) => !['ip', 'user'].includes(k)) || 'other');
      const now = Date.now();
      this.authFailures = (this.authFailures || []).filter((f) => now - f.t < 86400000);
      this.authFailures.push({ t: now, kind, ip: ip || null });
      this.trackAttacker(ip, flow, now);
    } catch {}
  }

  /** Attack tracking: IPs behind failed auth attempts, most active first. An IP that trips the
   *  limiter repeatedly (>= ATTACK_LIMIT failures in 15 min) is auto-blocked for 24h. */
  trackAttacker(ip, kind, now) {
    if (!ip) return;
    this.attackers = this.attackers || new Map(); // ip -> { hits, first, last, kinds:Set }
    const a = this.attackers.get(ip) || { hits: 0, first: now, last: now, kinds: new Set() };
    a.hits += 1;
    a.last = now;
    a.kinds.add(kind);
    this.attackers.set(ip, a);
    // Auto-block: sustained hammering (the limiter already rejects them; this escalates to a hard block).
    // Only this IP's own keys count, looked up directly: matching the end of every key let anyone get an IP
    // blocked by failing sign-ins as 'x:<that IP>', and made each failure scan every username ever tried.
    const recent = IP_FLOWS.some((f) => (this.attempts.get(`${f}:${ip}`) || []).filter((t) => now - t < 900000).length >= ATTACK_LIMIT);
    if (recent && !this.isBlocked(ip)) this.blockIp(ip, 'auto: repeated failed attempts', null);
  }

  /** Blocked IPs: { ip -> { until, reason, by, at } }. Checked on every sign-in/signup API call. */
  blockIp(ip, reason, by, hours = 24) {
    if (!ip) return null;
    this.blocked = this.blocked || {};
    const entry = { until: Date.now() + hours * 3600000, reason: String(reason || '').slice(0, 200), by: by || 'system', at: Date.now() };
    this.blocked[ip] = entry;
    this.saveBlocked();
    return entry;
  }

  unblockIp(ip) {
    if (!this.blocked || !this.blocked[ip]) return false;
    delete this.blocked[ip];
    this.saveBlocked();
    return true;
  }

  isBlocked(ip) {
    if (!ip || !this.blocked) return false;
    const e = this.blocked[ip];
    if (!e) return false;
    if (e.until < Date.now()) { // expired: clean up lazily
      delete this.blocked[ip];
      this.saveBlocked();
      return false;
    }
    return true;
  }

  /** Investigation notes attached to an IP (Security dashboard case file). */
  addIpNote(ip, note) {
    this.ipNotes = this.ipNotes || {};
    (this.ipNotes[ip] = this.ipNotes[ip] || []).push(note);
    if (this.ipNotes[ip].length > 50) this.ipNotes[ip].splice(0, this.ipNotes[ip].length - 50);
    this.saveIpNotes();
  }

  ipNotesFor(ip) {
    return (this.ipNotes || {})[ip] || [];
  }

  blockedList() {
    const now = Date.now();
    return Object.entries(this.blocked || {})
      .filter(([, e]) => e.until > now)
      .map(([ip, e]) => ({ ip, ...e }))
      .sort((a, b) => b.until - a.until);
  }

  saveBlocked() {
    clearTimeout(this.blockedTimer);
    this.blockedTimer = setTimeout(() => store.save('ip-blocks', encKeys(this.blocked)).catch(() => {}), 1000);
  }

  saveIpNotes() {
    store.save('ip-notes', encKeys(this.ipNotes)).catch(() => {});
  }

  /** Attacker list for the Security dashboard: IPs by failed-attempt count, 24h window. */
  attackersList() {
    const now = Date.now();
    this.attackers = this.attackers || new Map();
    for (const [ip, a] of this.attackers) if (now - a.last > 86400000) this.attackers.delete(ip);
    return [...this.attackers.entries()]
      .map(([ip, a]) => ({ ip, hits: a.hits, first: a.first, last: a.last, kinds: [...a.kinds], blocked: this.isBlocked(ip) }))
      .sort((x, y) => y.hits - x.hits)
      .slice(0, 50);
  }

  /** Failed auth attempts in the last 24h grouped by kind (login, signup, mfa, reset, fb, fb2fa...). */
  authFailureStats() {
    const now = Date.now();
    const recent = (this.authFailures || []).filter((f) => now - f.t < 86400000);
    const byKind = {};
    for (const f of recent) byKind[f.kind] = (byKind[f.kind] || 0) + 1;
    // Rate-limit trips in the last hour: how many times the limiter itself said "too many".
    const rateTrips = recent.filter((f) => now - f.t < 3600000).length;
    return { total24h: recent.length, byKind, lastHour: rateTrips };
  }

  // ----- accounts -----

  findByLogin(login) {
    const l = String(login || '').trim().toLowerCase();
    if (!l) return null;
    return this.users.find((u) => u.username.toLowerCase() === l || (u.email && u.email === l)) || null;
  }

  async createUser({ username, email, password, mcName }, role) {
    validateUsername(username);
    validatePassword(password);
    email = cleanEmail(email);
    mcName = String(mcName || '').trim();
    validateMcName(mcName);
    if (this.users.some((u) => u.username.toLowerCase() === String(username).toLowerCase())) {
      throw httpError(400, 'That username is taken');
    }
    if (email && this.users.some((u) => u.email === email)) throw httpError(400, 'There is already an account with that email. Sign in instead.');
    const user = {
      id: randomToken(6),
      username: String(username),
      email,
      passHash: await hashPassword(password),
      role: cleanRole(role),
      mcName,
      tokens: [],
      createdAt: Date.now(),
    };
    this.users.push(user);
    await this.save();
    return user;
  }

  /** The password step of signing in, with its rate limits: returns the account, or throws like a wrong password. */
  async passwordUser(username, password, ip) {
    // The IP key is strict (5): stops the attacker. The per-account key is looser (10): a victim
    // whose name is being hammered shouldn't be locked out of their own account by the attacker.
    const keys = [`ip:${ip}`, `user:${String(username || '').toLowerCase()}`];
    this.checkRate([`ip:${ip}`], LOGIN_MAX);
    this.checkRate([`user:${String(username || '').toLowerCase()}`], LOGIN_MAX * 2);
    const user = this.findByLogin(username);
    const ok = user ? await verifyPassword(password, user.passHash) : await verifyPassword(password, 'scrypt$AAAA$AAAA');
    if (!user || !ok) {
      this.recordFailure(keys, ip, 'login');
      throw httpError(401, 'Wrong username, email or password', 'LOGIN');
    }
    if (user.disabled) throw httpError(403, 'This account has been suspended. Contact support.', 'DISABLED');
    return user;
  }

  /**
   * The first sign-in step only (a password, or a Firebase ID token), for people stuck at the two-factor step:
   * asking support to turn two-factor off needs this, so nobody can file that request for someone else's account
   * knowing just their username.
   */
  async firstFactorUser(body, ip) {
    if (body && body.idToken) {
      this.checkRate([`fb:${ip}`]);
      const id = await firebase.verifyIdToken(body.idToken);
      const user = this.findByFirebase(id.uid)
        || (id.email && (id.emailVerified || id.provider === 'google.com') ? this.users.find((u) => !u.firebaseUid && u.email === id.email) : null);
      if (!user) throw httpError(404, "There's no Tree Host account for this sign-in yet.");
      if (user.disabled) throw httpError(403, 'This account has been suspended. Contact support.', 'DISABLED');
      return user;
    }
    return this.passwordUser((body && (body.username || body.login)) || '', body && body.password, ip);
  }

  /**
   * Staff turn two-factor sign-in off for someone who can't use it (lost phone, codes not arriving): the app secret,
   * recovery codes and email codes all go, and every session ends. Routes check who may do this.
   */
  async resetTwoFactor(id) {
    const user = this.userById(id);
    if (!user) throw httpError(404, 'User not found');
    if (!(user.mfa && user.mfa.on)) throw httpError(400, `${user.username} doesn't have two-factor sign-in on.`);
    delete user.mfa;
    this.dropSessions(id);
    await this.save();
    await this.saveSessions();
    return user;
  }

  /** Two-factor email problems, for the server log (never a code). */
  note2fa(line) {
    console.warn(`[2fa] ${line}`);
  }

  async login({ username, password, code, method }, ip, opts = {}) {
    const user = await this.passwordUser(username, password, ip);
    this.checkSecondFactor(user, code, [`user:${String(username || '').toLowerCase()}`], method, ip);
    user.lastLogin = Date.now();
    this.save().catch(() => {});
    return this.createSession(user, { ip, ua: opts.ua });
  }

  /**
   * Invite links: staff (Support, Developer, Admin) or a creator. One use each. A creator invite may come with a free
   * plan (given by the caller when it's used) and works for an existing account too (see claimInvite).
   * Who may invite whom is checked by the caller (rbac).
   */
  async createInvite(byUser, role, { note = '', days = 7, plan = null } = {}) {
    if (!['admin', 'developer', 'security', 'staff', ...CREATOR_ROLES].includes(role)) throw httpError(400, 'Invites are for Support, Developer, Security, Admin or a creator role.');
    const token = randomToken(24);
    const ttl = [1, 3, 7, 14, 30].includes(Number(days)) ? Number(days) * 86400000 : INVITE_TTL;
    this.invites.push({
      id: randomToken(6),
      hash: sha256(token),
      role,
      note: String(note || '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 60),
      plan: plan && plan.planId ? { planId: String(plan.planId), months: Math.max(1, Math.min(24, Math.round(Number(plan.months) || 1))) } : null,
      createdBy: byUser.username,
      createdAt: Date.now(),
      expires: Date.now() + ttl,
    });
    await this.save();
    return token;
  }

  findInvite(token) {
    const hash = sha256(token || '');
    return this.invites.find((i) => i.hash === hash && i.expires > Date.now()) || null;
  }

  /** Pending invites, for the Staff Console (never the links themselves: only their hashes are kept). */
  listInvites() {
    return this.invites
      .filter((i) => i.expires > Date.now())
      .map((i) => ({ id: i.id || i.hash.slice(0, 8), role: i.role, note: i.note || '', plan: i.plan || null, createdBy: i.createdBy, createdAt: i.createdAt || null, expires: i.expires }));
  }

  async revokeInvite(id) {
    const before = this.invites.length;
    this.invites = this.invites.filter((i) => (i.id || i.hash.slice(0, 8)) !== id);
    if (this.invites.length === before) throw httpError(404, 'That invite was already used, revoked or has expired.');
    await this.save();
  }

  async acceptInvite(body, ip, opts = {}) {
    this.checkRate([`invite:${ip}`]);
    const invite = this.findInvite(body.invite);
    if (!invite) {
      this.recordFailure([`invite:${ip}`], ip);
      throw httpError(400, 'This invite link is invalid or has expired. Ask an admin for a new one.');
    }
    // A creator is a customer: the same terms and age check as signing up on the website.
    let birth = null;
    if (CUSTOMER_ROLES.includes(invite.role)) {
      if (!body.acceptTerms) throw httpError(400, 'Please accept the Terms of Service and Privacy Policy.');
      birth = this.checkBirth(body);
    }
    const user = await this.createUser(body, invite.role);
    if (birth) {
      user.birthYear = birth.birthYear;
      if (birth.birthDate) user.birthDate = birth.birthDate;
    }
    this.applyRef(user, body, opts);
    this.invites = this.invites.filter((i) => i !== invite);
    await this.save();
    return { token: await this.createSession(user, { ip, ua: opts.ua }), user, invite };
  }

  /** A signed-in customer uses a creator invite: their account gets that creator role. */
  async claimInvite(user, token) {
    const invite = this.findInvite(token);
    if (!invite) throw httpError(400, 'This invite link is invalid or has expired. Ask whoever sent it for a new one.');
    if (!CUSTOMER_ROLES.includes(invite.role)) throw httpError(400, 'This is a staff invite: it makes a new account. Sign out first, then open the link again.');
    if (!CUSTOMER_ROLES.includes(user.role)) throw httpError(400, "You're signed in with a staff account. Sign in with the account the invite is for.");
    user.role = invite.role;
    this.invites = this.invites.filter((i) => i !== invite);
    await this.save();
    return invite;
  }

  async updateUser(user, { mcName: name, mcEdition, email, password, currentPassword }) {
    if (name !== undefined) {
      name = String(name).trim();
      validateMcName(name);
      user.mcName = name;
      // Worked out by the lookup when there was one, otherwise from the shape of the name. Stored
      // rather than re-derived every time, because a gamertag with no spaces is indistinguishable
      // from a Java name and only the lookup can tell them apart.
      user.mcEdition = name ? (mcEdition || mcName.editionOf(name) || 'java') : '';
    }
    if (email !== undefined) {
      email = cleanEmail(email);
      if (!email && CUSTOMER_ROLES.includes(user.role)) throw httpError(400, 'Enter your email address');
      if (email && this.users.some((u) => u !== user && u.email === email)) throw httpError(400, 'Another account already uses that email.');
      // Keep the address it was and when it moved. The email going first is the shape of almost
      // every account takeover, and without this support cannot tell a takeover from a person who
      // changed provider - nor put it back when the owner says it was not them.
      if (email !== user.email) {
        user.previousEmail = user.email || '';
        user.emailChangedAt = Date.now();
      }
      user.email = email;
    }
    if (password) {
      if (!(await verifyPassword(currentPassword, user.passHash))) throw httpError(400, 'Current password is wrong');
      validatePassword(password);
      user.passHash = await hashPassword(password);
      user.passwordChangedAt = Date.now();
    }
    await this.save();
  }

  /**
   * Changing your own username.
   *
   * Three things make this more than a text field:
   *
   * 1. **Twenty-one places store the name as it was.** Moderation records, the audit log, support
   *    chats, activity - they keep a copy on purpose, so a record of what happened still reads
   *    correctly years later. That means a rename leaves a trail of old names behind, and the only
   *    way those stay connected to a person is NAME HISTORY on the account. Staff can follow it;
   *    nothing silently loses its subject.
   *
   * 2. **A freed name is an impersonation waiting to happen.** The moment "Steve" renames, "Steve"
   *    is available, and the next person to take it inherits every mention of Steve in the Discord
   *    and in old chats. So a released name is HELD: only its previous owner can take it back,
   *    until the hold expires.
   *
   * 3. **Renaming is how somebody outruns a reputation.** Warned in the community on Monday, new
   *    name on Tuesday, clean slate. The cooldown is what makes that not work, and it is why this
   *    is not simply unlimited.
   */
  async changeUsername(user, next, { now = Date.now() } = {}) {
    const wanted = String(next || '').trim();
    if (!wanted) throw httpError(400, 'Enter the username you want.');
    if (wanted === user.username) throw httpError(400, 'That is already your username.');
    validateUsername(wanted);

    const same = wanted.toLowerCase() === user.username.toLowerCase();
    // Changing only the capitalisation of your own name is free: it is not a new name, and none of
    // the reasons above apply to it.
    if (!same) {
      const history = user.nameHistory || [];
      const last = history[history.length - 1];
      const changedAt = last ? last.at : 0;
      if (now - changedAt < NAME_COOLDOWN) {
        const days = Math.ceil((NAME_COOLDOWN - (now - changedAt)) / 86400000);
        throw httpError(429, `You changed your username recently. You can change it again in ${days} day${days === 1 ? '' : 's'}.`, 'NAME_COOLDOWN');
      }
      const taken = this.users.some((u) => u !== user && u.username.toLowerCase() === wanted.toLowerCase());
      if (taken) throw httpError(409, 'That username is taken.');
      const held = this.heldName(wanted, now);
      if (held && held.userId !== user.id) {
        throw httpError(409, 'That username was in use recently and is still held. Try again later, or pick another.');
      }
    }

    const was = user.username;
    user.username = wanted;
    if (!same) {
      user.nameHistory = [...(user.nameHistory || []), { from: was, at: now }].slice(-20);
      // Hold the name they let go of, so nobody can pick it up and be mistaken for them.
      this.nameHolds = (this.nameHolds || []).filter((h) => now - h.at < NAME_HOLD);
      this.nameHolds.push({ name: was.toLowerCase(), userId: user.id, at: now });
    }
    await this.save();
    return { was, now: user.username, renamed: !same };
  }

  /** A name released by a rename and still held for its previous owner, or null. */
  heldName(name, now = Date.now()) {
    const key = String(name || '').toLowerCase();
    return (this.nameHolds || []).find((h) => h.name === key && now - h.at < NAME_HOLD) || null;
  }

  /** Every name this account has gone by, oldest first, for staff reading an old record. */
  pastNames(user) {
    return (user.nameHistory || []).map((h) => h.from);
  }

  /** Changes someone's role (the last Owner can't be demoted). Who may do it is checked by rbac in server.js. */
  async setRole(id, role) {
    const user = this.userById(id);
    if (!user) throw httpError(404, 'User not found');
    role = cleanRole(role);
    if (isOwner(user) && role !== 'owner' && this.users.filter(isOwner).length === 1) {
      throw httpError(400, 'You cannot demote the last Owner. Make someone else an Owner first.');
    }
    user.role = role;
    await this.save();
    return user;
  }

  /**
   * Suspends or bans an account (restriction: { type: 'suspended'|'banned', actionId, until }), or lifts it (null).
   * Restricted people can still sign in, but only see why, their inbox and the appeal form (checked in server.js).
   */
  async setRestriction(id, restriction) {
    const user = this.userById(id);
    if (!user) throw httpError(404, 'User not found');
    if (isOwner(user) && restriction) throw httpError(400, 'Owners cannot be suspended or banned. Change their role first.');
    if (restriction) {
      user.restriction = { ...restriction, at: Date.now() };
    } else {
      delete user.restriction;
    }
    await this.save();
    return user;
  }

  async removeUser(id) {
    const user = this.users.find((u) => u.id === id);
    if (!user) throw httpError(404, 'User not found');
    if (isOwner(user) && this.users.filter(isOwner).length === 1) {
      throw httpError(400, 'You cannot remove the last Owner');
    }
    this.users = this.users.filter((u) => u !== user);
    this.dropSessions(id);
    await this.save();
    await this.saveSessions();
    return user;
  }

  /**
   * Remembers that this account was used in a browser (the device id is stored hashed). Accounts that share a browser
   * are "linked": staff actions apply to all of them. Returns true if this browser is new for the account.
   */
  async recordDevice(user, deviceId) {
    if (!user || !deviceId) return false;
    const h = sha256(`device:${deviceId}`).slice(0, 32);
    const list = Object.values(user.devices || {});
    if (list.includes(h)) return false;
    user.devices = [...list, h].slice(-20);
    await this.save();
    return true;
  }

  /** Accounts used in one particular browser. */
  accountsOnDevice(deviceId) {
    const h = sha256(`device:${deviceId}`).slice(0, 32);
    return this.users.filter((u) => Object.values(u.devices || {}).includes(h));
  }

  /**
   * Other accounts used in the same browser as this one, minus any pair staff have separated.
   *
   * Sharing a browser is a signal, not a fact: an owner making a test account, a family on one PC
   * and two people in an internet cafe all look the same from here. Staff can say "these two are
   * not the same person", and that is remembered per pair.
   */
  linkedAccounts(user) {
    const mine = new Set(Object.values((user && user.devices) || {}));
    if (!mine.size) return [];
    return this.users.filter((u) => u !== user
      && Object.values(u.devices || {}).some((d) => mine.has(d))
      && !this.linkSeparated(user, u));
  }

  /** Has a staff member said these two accounts are not the same person? */
  linkSeparated(a, b) {
    if (!a || !b) return false;
    return !!((a.unlinked || {})[b.id] || (b.unlinked || {})[a.id]);
  }

  /**
   * Records that two accounts are not the same person, or takes that back. Written on both sides so
   * it reads the same from either account, and it keeps WHO decided it: the device history is left
   * untouched, so this hides nothing from a later investigation - it annotates it.
   */
  async separateAccounts(a, b, by, { separate = true } = {}) {
    if (!a || !b || a.id === b.id) throw httpError(400, 'Pick two different accounts.');
    for (const [one, other] of [[a, b], [b, a]]) {
      one.unlinked = { ...(one.unlinked || {}) };
      if (separate) one.unlinked[other.id] = { at: Date.now(), by: (by && by.username) || 'staff' };
      else delete one.unlinked[other.id];
    }
    await this.save();
    return separate ? a.unlinked[b.id] : null;
  }

  /** The separations recorded on this account, for the staff view. */
  separations(user) {
    return Object.entries((user && user.unlinked) || {}).map(([id, meta]) => {
      const other = this.userById(id);
      return { id, username: other ? other.username : '(deleted account)', role: other ? other.role : 'customer', at: meta.at, by: meta.by };
    });
  }

  dropSessions(userId) {
    for (const [hash, s] of this.sessions) if (s.userId === userId) this.sessions.delete(hash);
  }

  // ----- password resets -----

  /** Creates a one-hour reset token for the account with this email (null if there is none). */
  async createReset(email, ip) {
    // Rate-limit by IP and by the target email, so a victim's inbox can't be flooded with reset emails from
    // rotating IPs (the email-link path limits both the same way). keyIp() treats the email suffix as "not an IP",
    // so it only counts toward the limit and never trips the IP auto-block.
    const addr = cleanEmail(email);
    const keys = addr ? [`reset:${ip}`, `reset:${addr}`] : [`reset:${ip}`];
    this.checkRate(keys);
    this.recordFailure(keys);
    const user = this.users.find((u) => u.email && u.email === addr);
    if (!user || user.disabled) return null;
    const token = randomToken(24);
    this.resets = this.resets.filter((r) => r.userId !== user.id && r.expires > Date.now());
    this.resets.push({ hash: sha256(token), userId: user.id, expires: Date.now() + RESET_TTL });
    await this.save();
    return { user, token };
  }

  async resetPassword({ token, password }, ip, opts = {}) {
    this.checkRate([`resetuse:${ip}`]);
    const r = this.resets.find((x) => x.hash === sha256(token || '') && x.expires > Date.now());
    if (!r) {
      this.recordFailure([`resetuse:${ip}`], ip);
      throw httpError(400, 'This reset link is invalid or has expired. Request a new one.');
    }
    validatePassword(password);
    const user = this.userById(r.userId);
    if (!user) throw httpError(400, 'Account not found');
    user.passHash = await hashPassword(password);
    user.passwordChangedAt = Date.now();
    this.resets = this.resets.filter((x) => x !== r);
    this.dropSessions(user.id);
    await this.save();
    await this.saveSessions();
    return this.createSession(user, { ip, ua: opts.ua });
  }

  /** Admin help: sets a random temporary password and signs the user out everywhere. */
  async tempPassword(id) {
    const user = this.userById(id);
    if (!user) throw httpError(404, 'User not found');
    const password = randomToken(9);
    user.passHash = await hashPassword(password);
    user.passwordChangedAt = Date.now();
    this.dropSessions(id);
    await this.save();
    await this.saveSessions();
    return password;
  }

  // ----- Firebase sign-in -----

  /** True for a verified email listed in TREEHOST_ADMIN_EMAILS (Google accounts are always verified). */
  /** On a tester-only site, a new account needs the code from the tester link (a wrong one counts as a failed try). */
  checkSignupCode(body, rateKeys) {
    if (!this.signupCode) return;
    const a = sha256(String(body.signupCode || ''));
    const b = sha256(this.signupCode);
    if (crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))) return;
    this.recordFailure(rateKeys, keyIp(rateKeys[0]));
    throw httpError(403, 'This is a private test site: sign up with the tester link you were sent.', 'SIGNUP_CODE');
  }

  isAdminEmail(id) {
    return !!id.email && this.adminEmails.has(id.email) && (id.emailVerified || id.provider === 'google.com');
  }

  findByFirebase(uid) {
    return this.users.find((u) => u.firebaseUid === uid) || null;
  }

  /**
   * Signs in with a Firebase ID token. Existing accounts are found by their Firebase uid (or linked by a verified
   * email). New people get a customer account once they've picked a username and accepted the terms. Emails listed in
   * TREEHOST_ADMIN_EMAILS become admins (only once Firebase has verified the email); invite links make support staff.
   * Returns { token } or { needsProfile: true, email, suggested }.
   */
  async firebaseLogin(body, ip, opts = {}) {
    this.checkRate([`fb:${ip}`]);
    const id = await firebase.verifyIdToken(body.idToken);
    let user = this.findByFirebase(id.uid);
    if (!user && id.email && (id.emailVerified || id.provider === 'google.com')) {
      user = this.users.find((u) => !u.firebaseUid && u.email === id.email) || null;
      if (user) user.firebaseUid = id.uid;
    }
    const ownerEmail = this.isAdminEmail(id);
    if (user) {
      if (user.disabled) throw httpError(403, 'This account has been suspended. Contact support.', 'DISABLED');
      this.checkRate([`fb2fa:${user.id}`], LOGIN_MAX * 2);
      this.checkSecondFactor(user, body.code, [`fb2fa:${user.id}`], body.method, ip);
      if (id.email && user.email !== id.email) user.email = id.email;
      if (ownerEmail && user.role !== 'owner') user.role = 'owner';
      const wasVerified = user.emailVerified;
      user.emailVerified = !!(id.emailVerified || id.provider === 'google.com');
      user.lastLogin = Date.now();
      await this.save();
      // Signed-in staff see verification badges in the People list; announce the flip so their view
      // refreshes (src/server.js listens for people events). Harmless for local personal mode (no activity).
      if (!wasVerified && user.emailVerified && this.onEmailVerified) this.onEmailVerified(user);
      return { user, token: await this.createSession(user, { ip, ua: opts.ua }), needsDemoServer: !user.hasDemoServer };
    }

    // A new account.
    let role = 'customer';
    let invite = null;
    if (ownerEmail || (this.allowFirstAdmin && !this.hasOwner())) {
      role = 'owner';
    } else if (this.defaultRole) {
      role = this.defaultRole;
    } else if (body.invite) {
      invite = this.invites.find((i) => i.hash === sha256(body.invite) && i.expires > Date.now());
      if (!invite) throw httpError(400, 'This invite link is invalid or has expired. Ask an admin for a new one.');
      role = invite.role;
    } else if (!this.settings.allowSignup) {
      throw httpError(403, 'Sign-ups are closed right now. Please try again later.');
    } else {
      this.checkSignupCode(body, [`fb:${ip}`]);
    }
    const suggested = (id.name || id.email.split('@')[0] || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 32);
    if (!body.username) return { needsProfile: true, email: id.email, suggested };
    if (CUSTOMER_ROLES.includes(role) && !body.acceptTerms) throw httpError(400, 'Please accept the Terms of Service and Privacy Policy.');
    const birth = CUSTOMER_ROLES.includes(role) ? this.checkBirth(body) : {};
    const birthYear = birth.birthYear;
    validateUsername(body.username);
    if (this.users.some((u) => u.username.toLowerCase() === String(body.username).toLowerCase())) throw httpError(400, 'That username is taken');
    if (id.email && this.users.some((u) => u.email === id.email)) {
      throw httpError(400, 'There is already an account with that email. Verify your email (check your inbox), then sign in again.');
    }
    const mcName = String(body.mcName || '').trim();
    validateMcName(mcName);
    user = {
      id: randomToken(6),
      username: String(body.username),
      email: id.email,
      firebaseUid: id.uid,
      emailVerified: !!(id.emailVerified || id.provider === 'google.com'),
      role,
      mcName,
      birthYear,
      ...(birth.birthDate ? { birthDate: birth.birthDate } : {}),
      tokens: [],
      createdAt: Date.now(),
      lastLogin: Date.now(),
      hasDemoServer: false,
    };
    this.applyRef(user, body, opts);
    this.users.push(user);
    if (invite) this.invites = this.invites.filter((i) => i !== invite);
    await this.save();
    return { user, token: await this.createSession(user, { ip, ua: opts.ua }), created: true, invite };
  }

  // ----- sessions -----

  /**
   * `where` is { ip, ua }: where this sign-in came from.
   *
   * Recorded because the question in every hacked-account ticket is "was that you?", and without
   * it the honest answer from support was "I cannot tell". The user agent is reduced to a device
   * name before it is stored - "Chrome on Windows" answers the question; the full string is a
   * fingerprint we have no use for.
   */
  async createSession(user, where = {}) {
    const token = randomToken(32);
    const now = Date.now();
    // Cap sessions per account (20): evicts the oldest when someone signs in on many devices or a
    // token stealer keeps minting sessions.
    const mine = [...this.sessions.entries()].filter(([, s]) => s.userId === user.id).sort((a, b) => (a[1].createdAt || 0) - (b[1].createdAt || 0));
    for (const [hash] of mine.slice(0, Math.max(0, mine.length - 19))) this.sessions.delete(hash);
    this.sessions.set(sha256(token), {
      userId: user.id, expires: now + SESSION_TTL, createdAt: now, lastSeen: now,
      ip: where.ip ? String(where.ip).slice(0, 45) : null,
      device: deviceName(where.ua),
    });
    await this.saveSessions();
    return token;
  }

  /** The session store key for a cookie token (what listSessions/revoke compare against). */
  sessionHash(token) {
    return sha256(String(token || ''));
  }

  userFromSession(token) {
    if (!token) return null;
    const s = this.sessions.get(sha256(token));
    if (!s || s.expires < Date.now()) return null;
    const user = this.users.find((u) => u.id === s.userId) || null;
    if (!user || user.disabled) return null;
    // Sliding renewal + last-seen, throttled to once an hour so the busiest route (GET /api/auth/me on every
    // dashboard load) doesn't rewrite the sessions file on every hit. A session past half its 30-day TTL gets
    // a fresh 30 days, so an account in regular use never expires. 2FA plays no part here: the code is only
    // asked for at a fresh login, never for an already-valid session. Tradeoff: the cookie's Max-Age only
    // catches up on the next sign-in or account switch (signInCookies), so a browser that stays logged in for
    // months may have its cookie expire client-side before the server session does — it then just signs in
    // again. A failed save never logs anybody out: the in-memory session is already renewed.
    const now = Date.now();
    s.lastSeen = now;
    if (now - (s.lastSavedAt || s.createdAt || 0) > 3600000) {
      s.lastSavedAt = now;
      if (s.expires - now < SESSION_TTL / 2) {
        s.expires = now + SESSION_TTL;
        this.renewed = { hash: sha256(token) }; // GET /api/auth/me re-issues the cookie with a fresh 30-day Max-Age
      }
      this.saveSessions().catch(() => {});
    }
    return user;
  }

  /** This account's still-valid sessions, most recently used first, for Account → Security. */
  listSessions(user, currentHash = '') {
    return [...this.sessions.entries()]
      .filter(([, s]) => s.userId === user.id && s.expires > Date.now())
      .map(([hash, s]) => ({
        id: hash.slice(0, 12),
        createdAt: s.createdAt || null,
        lastSeen: s.lastSeen || s.createdAt || null,
        ip: s.ip || null,
        device: s.device || null,
        current: hash === currentHash,
      }))
      .sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
  }

  /**
   * What userFromSession renewed on the last hit, as the cookie token to re-issue (null when nothing was renewed).
   * Only the session token itself is kept (it's a hash on disk anyway), for the hour-throttled GET /api/auth/me
   * cookie refresh; the token never leaves the server memory.
   */
  renewedSession(token) {
    const h = sha256(String(token || ''));
    return this.renewed && this.renewed.hash === h ? { token } : null;
  }

  /** Signs one session of this account out (by the short id from listSessions). False if it's already gone. */
  async revokeSession(user, id) {
    for (const [hash, s] of this.sessions) {
      if (s.userId === user.id && hash.startsWith(String(id || ''))) {
        this.sessions.delete(hash);
        await this.saveSessions();
        return true;
      }
    }
    return false;
  }

  /** "Sign out everywhere else": every session of this account except the current one. Returns how many died. */
  /**
   * Signs this account out everywhere, the current browser included.
   *
   * Separate from revokeOtherSessions because the compromise case is the opposite of the
   * self-service one: there is no session worth keeping, and the one being kept might be theirs.
   */
  async revokeAllSessions(user) {
    let n = 0;
    for (const [hash, sess] of this.sessions) {
      if (sess.userId === user.id) {
        this.sessions.delete(hash);
        n++;
      }
    }
    if (n) await this.saveSessions();
    return n;
  }

  async revokeOtherSessions(user, currentHash = '') {
    let n = 0;
    for (const [hash, s] of this.sessions) {
      if (s.userId === user.id && hash !== currentHash) {
        this.sessions.delete(hash);
        n++;
      }
    }
    if (n) await this.saveSessions();
    return n;
  }

  async logout(token) {
    if (token && this.sessions.delete(sha256(token))) await this.saveSessions();
  }

  /** Staff action: kill every live session of an account (used by the Security dashboard's
   *  "restricted account still signed in" fix). Returns how many sessions died. */
  async revokeAllForUser(userId) {
    let n = 0;
    for (const [hash, s] of this.sessions) {
      if (s.userId === userId) {
        this.sessions.delete(hash);
        n++;
      }
    }
    if (n) await this.saveSessions();
    return n;
  }

  /** Live session counts per user id (Security dashboard: restricted accounts still signed in). */
  sessionCounts() {
    const counts = new Map();
    const now = Date.now();
    for (const s of this.sessions.values()) {
      if (s.expires > now) counts.set(s.userId, (counts.get(s.userId) || 0) + 1);
    }
    return counts;
  }

  // ----- API tokens (for deploying from builds) -----

  async createApiToken(user, name) {
    if (user.tokens.length >= 20) throw httpError(400, 'You can have at most 20 API tokens. Delete one first.');
    const token = `th_${randomToken(32)}`;
    user.tokens.push({ id: randomToken(6), name: String(name || 'Token').slice(0, 60), hash: sha256(token), createdAt: Date.now() });
    await this.save();
    return token;
  }

  listApiTokens(user) {
    return user.tokens.map(({ id, name, createdAt, lastUsed }) => ({ id, name, createdAt, lastUsed }));
  }

  async deleteApiToken(user, id) {
    user.tokens = user.tokens.filter((t) => t.id !== id);
    await this.save();
  }

  userFromApiToken(token) {
    if (!token || !/^(th|mcpt)_/.test(token)) return null;
    const hash = sha256(token);
    for (const u of this.users) {
      if (u.disabled || u.restriction) continue;
      const t = u.tokens.find((x) => x.hash === hash);
      if (t) {
        t.lastUsed = Date.now();
        return u;
      }
    }
    return null;
  }
}

module.exports = {
  deviceName, Auth, ageInfo, exactAge, isStaff, ROLES, CREATOR_ROLES, cleanRole, hashPassword, verifyPassword, NAME_COOLDOWN, NAME_HOLD };
