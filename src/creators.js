'use strict';
// Creator (affiliate) program: staff-managed creator codes, tiered commission on a referred
// account's first payment, payouts (sent automatically through Stripe Connect, PayPal, Venmo and Wise; the payout desk for
// methods with no API), and an append-only ledger. The ledger is the source
// of truth — in-memory stats are caches, reconciled from the ledger on every load.
const crypto = require('crypto');
const store = require('./store');

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });
// Written for the creator, who just pressed "Connect with Stripe": shown as is (the server otherwise hides any error that names Stripe).
const creatorError = (status, message, code) => Object.assign(httpError(status, message, code), { expose: true });

// Static ?ref= channels (src/metrics.js REFS): a creator code can never take one of these.
const RESERVED_CODES = ['discord', 'youtube', 'reddit', 'serverlist', 'launchstag', 'tiktok'];
// Gift cards were a method until 2026-11; old ledger lines keep their label, and a gift card payout account is retired on load.
const PAYOUT_METHODS = ['paypal', 'iban', 'stripe', 'bmac', 'kofi', 'cashapp', 'venmo'];
const PAYOUT_METHOD_LABELS = {
  paypal: 'PayPal', iban: 'bank transfer', giftcard: 'gift card', stripe: 'Stripe',
  bmac: 'Buy Me a Coffee', kofi: 'Ko-fi', cashapp: 'Cash App', venmo: 'Venmo',
};
// The payout desk: methods no service can pay by itself (or whose keys aren't set). The team pays them with a one-tap
// link and the creator is told it comes within DESK_DAYS; staff are reminded every day until it's marked as sent.
const DESK_DAYS = 3;
const DESK_REMIND = 24 * 60 * 60 * 1000;
const METHOD_NAMES = { stripe: 'Stripe', paypal: 'PayPal', venmo: 'Venmo', iban: 'bank transfer' };
const listWords = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
/** What a creator is told about how they're paid, from which methods are automatic on this site right now. */
function payoutHintFor(auto = {}) {
  const yes = ['paypal', 'venmo', 'iban', 'stripe'].filter((m) => auto[m]).map((m) => METHOD_NAMES[m]);
  const desk = `the team sends it within ${DESK_DAYS} days of it being due`;
  if (!yes.length) return `Connect a payout account and your balance is paid once it reaches your minimum: ${desk}. You never have to ask.`;
  return `${listWords(yes)} payouts are sent automatically the moment your balance reaches your minimum. With the other methods, ${desk}. Either way, you never have to ask.`;
}
const PAY_NOTE = (code) => `Your Tree Host creator payout (${code}). Thank you for sharing Tree Host!`;
// Methods paid to a public handle: what the creator may type (a full page link is accepted too).
const HANDLE_METHODS = {
  bmac: { re: /^[A-Za-z0-9_-]{2,40}$/, strip: /^(?:https?:\/\/)?(?:www\.)?buymeacoffee\.com\//i, show: (h) => `buymeacoffee.com/${h}`, what: 'Buy Me a Coffee page (buymeacoffee.com/yourname)' },
  kofi: { re: /^[A-Za-z0-9_-]{2,40}$/, strip: /^(?:https?:\/\/)?(?:www\.)?ko-fi\.com\//i, show: (h) => `ko-fi.com/${h}`, what: 'Ko-fi page (ko-fi.com/yourname)' },
  cashapp: { re: /^[A-Za-z][A-Za-z0-9]{0,19}$/, strip: /^(?:https?:\/\/)?(?:www\.)?(?:cash\.app\/)?\$?/i, show: (h) => `$${h}`, what: 'Cash App $cashtag' },
  venmo: { re: /^[A-Za-z0-9_-]{5,30}$/, strip: /^(?:https?:\/\/)?(?:www\.)?(?:venmo\.com\/(?:u\/)?)?@?/i, show: (h) => `@${h}`, what: 'Venmo username' },
};
const TIER_LADDER = [
  { id: 'bronze', label: 'Bronze', percent: 10, minPaying: 0 },
  { id: 'silver', label: 'Silver', percent: 15, minPaying: 5 },
  { id: 'gold', label: 'Gold', percent: 20, minPaying: 25 },
];
// How long the Stripe option stays hidden after Stripe refuses for want of Connect. Long enough that
// a queue of creators does not keep hitting it, short enough that switching Connect on needs nothing
// done here afterwards.
const CONNECT_RETRY_HOURS = 6;
const RATE_WINDOW = 15 * 60 * 1000;
const APPLY_MAX = 10; // applications per IP per window, like signup
const LOOKUP_MAX = 10;
const APPLY_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/; // same shape as auth.js account emails
const LEDGER_PAGE = 500;
// Stripe Connect (Express): the creator signs up on Stripe's own pages, and Tree Host sends their payouts as transfers.
const STRIPE_ACCOUNT_RE = /^acct_[A-Za-z0-9]{6,40}$/;
const COUNTRY_RE = /^[A-Z]{2}$/;
const AUTO_BY = 'Tree Host (automatic)';
// Plans that earn no creator commission: the Founding Lifetime pre-sale (its price is already the launch discount, and
// the money builds the first server). Checked by plan id too, for purchases made before the plan carried the flag.
const NO_COMMISSION_PLANS = ['founding-lifetime'];
const RAIL_LABELS = { stripe: 'Stripe', paypal: 'PayPal', venmo: 'Venmo (through PayPal)', iban: 'Wise' };
// The Creator Agreement (public/creator-agreement.html): every creator agrees to the current version before they can
// use their dashboard (links, kit, payouts) or be paid. Change it together with the page; a new version asks again.
const AGREEMENT_VERSION = '2026-11-20'; // 11-20: what creators get, written out; see AGREEMENT_CHANGES
/**
 * What changed since the version before this one, shown to creators as a short list before they are
 * asked to agree again (public/creators.js).
 *
 * Being asked to re-agree to a wall of legal text with no idea what moved is how people click yes
 * without reading, which is worth nothing to them and nothing to us. `section` points at the heading
 * it happened in so they can go and read the actual words.
 *
 * Keep this in step with public/creator-agreement.html. When nothing a creator would care about
 * changed, say so rather than listing nothing.
 */
const AGREEMENT_CHANGES = {
  version: AGREEMENT_VERSION,
  previous: '2026-11-05',
  summary: 'This update only adds things. Nothing is being asked of you that was not already there.',
  added: [
    { section: '2. What you get', text: 'Your own page on treehost.online, with the video you choose playing on it and your stream when you go live - built to be found in search.' },
    { section: '2. What you get', text: 'A Discord webhook: your own server is told when someone signs up through your link, when you earn, and when you move up a tier.' },
    { section: '2. What you get', text: 'We tell you the moment your commission rate goes up, instead of leaving you to notice.' },
    { section: '2. What you get', text: 'Priority support while you are in the Program: your support chats go to the front of the queue.' },
    { section: '6. How we check', text: 'If we hold commission, we now tell you which content it was and what would fix it - the 7 days to fix it was already there, the explanation was not.' },
  ],
  changed: [
    { section: '2. What you get', text: 'Rewritten as plain sentences. The commission, payouts and kit are the same as before.' },
  ],
};
// Under 18 (13-17): the creator can't agree themselves; a parent or legal guardian approves it from a link we email
// them. Under 13 can't join. The link holds a random token (only its hash is stored) and lasts 14 days.
const AGES = ['adult', 'minor', 'child'];
const RELATIONSHIPS = { parent: 'parent', guardian: 'legal guardian' };
const CONSENT_TTL = 14 * 24 * 60 * 60 * 1000;
const CONSENT_REMIND_AFTER = 10 * 24 * 60 * 60 * 1000; // no answer after 10 days: one reminder, 4 days before the link expires
const GUARDIAN_MAILS_PER_DAY = 3; // per guardian address: the form can't be used to flood someone's inbox
// No answer to the Creator Agreement within this long (from when it was first asked of them): the creator code pauses.
const AGREEMENT_DEADLINE = 30 * 24 * 60 * 60 * 1000;
const tokenHash = (t) => crypto.createHash('sha256').update(String(t || '')).digest('hex');
// A connected payout account pays out on its own once the balance reaches the creator's minimum.
const PAYOUT_MIN = { floor: 500, ceil: 50000, dflt: 1000 }; // cents: $5-$500, $10 by default
const IBAN_RE = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/;
const CODE_RE = /^[A-Z0-9-]{3,32}$/;

const cleanCode = (c) => String(c || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32);
const newId = (p) => `${p}_${crypto.randomBytes(6).toString('hex')}`;
const stripControls = (s) => String(s ?? '').replace(/[\x00-\x1f\x7f]/g, '');
const rank = (ladder, tierId) => ladder.findIndex((t) => t.id === tierId);

/** ISO 13616 check digits: the rearranged IBAN, letters as 10-35, mod 97 must be 1. */
function ibanValid(iban) {
  if (!IBAN_RE.test(iban)) return false;
  let r = 0;
  for (const ch of iban.slice(4) + iban.slice(0, 4)) {
    const n = ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of n) r = (r * 10 + Number(d)) % 97;
  }
  return r === 1;
}

const maskEmail = (e) => {
  const [user, domain] = String(e || '').split('@');
  return domain ? `${user.slice(0, 1)}***@${domain}` : '';
};

/** Validates what a creator typed into "Connect a payout account". Throws 400 with the reason. */
function cleanPayout(body = {}) {
  const method = String(body.method || '');
  if (!PAYOUT_METHODS.includes(method)) throw httpError(400, 'Choose how you want to be paid.');
  const min = Math.round(Number(body.minCents ?? PAYOUT_MIN.dflt));
  if (!(min >= PAYOUT_MIN.floor && min <= PAYOUT_MIN.ceil)) throw httpError(400, `The payout minimum must be between $${PAYOUT_MIN.floor / 100} and $${PAYOUT_MIN.ceil / 100}.`);
  const out = { method, auto: body.auto !== false, minCents: min };
  const email = (v, what) => {
    const m = stripControls(v).trim().toLowerCase();
    if (!m || m.length > 254 || !APPLY_EMAIL_RE.test(m)) throw httpError(400, `Enter the email address of your ${what}.`);
    return m;
  };
  if (method === 'paypal') out.paypalEmail = email(body.paypalEmail, 'PayPal account');
  if (method === 'iban') {
    const iban = String(body.iban || '').toUpperCase().replace(/[\s-]/g, '');
    if (!ibanValid(iban)) throw httpError(400, 'That IBAN does not look right. Check it against your bank app (it starts with a country code, like DE89...).');
    const holder = stripControls(body.holder).trim().slice(0, 70);
    if (holder.length < 2) throw httpError(400, 'Enter the account holder name, exactly as your bank has it.');
    out.iban = iban;
    out.holder = holder;
  }
  if (method === 'stripe') out.stripeEmail = email(body.stripeEmail, 'Stripe account');
  const hm = HANDLE_METHODS[method];
  if (hm) {
    const h = String(body.handle || '').trim().replace(hm.strip, '').replace(/[/?#].*$/, '');
    if (!hm.re.test(h)) throw httpError(400, `Enter your ${hm.what}.`);
    out.handle = h;
  }
  return out;
}

/** Where the money goes, in one line. Masked for the creator's own view, full for staff. */
function payoutDestination(p, full) {
  if (!p) return '';
  if (p.method === 'paypal') return `PayPal ${full ? p.paypalEmail : maskEmail(p.paypalEmail)}`;
  if (p.method === 'iban') return `Bank transfer to ${full ? `${p.holder}, ${p.iban.replace(/(.{4})/g, '$1 ').trim()}` : `${p.iban.slice(0, 4)} •••• ${p.iban.slice(-4)}`}`;
  if (p.method === 'stripe' && p.stripeAccount) return `Stripe (connected${full ? `: ${p.stripeAccount}` : `, ••••${p.stripeAccount.slice(-4)}`})`;
  if (p.method === 'stripe') return `Stripe ${full ? p.stripeEmail : maskEmail(p.stripeEmail)}`;
  if (HANDLE_METHODS[p.method]) return `${PAYOUT_METHOD_LABELS[p.method]} ${HANDLE_METHODS[p.method].show(p.handle)}`; // public handles: nothing to mask
  return PAYOUT_METHOD_LABELS[p.method] || '';
}

/** The payout desk's one-tap link: opens the app or page to pay, with the amount filled in where the service allows it. */
function payLink(p, amountCents) {
  if (!p || !p.handle) return null;
  const d = (amountCents / 100).toFixed(2);
  if (p.method === 'cashapp') return `https://cash.app/$${encodeURIComponent(p.handle)}/${d}`;
  if (p.method === 'venmo') return `https://venmo.com/${encodeURIComponent(p.handle)}?txn=pay&amount=${d}&note=${encodeURIComponent('Tree Host creator payout')}`;
  if (p.method === 'kofi') return `https://ko-fi.com/${encodeURIComponent(p.handle)}`;
  if (p.method === 'bmac') return `https://buymeacoffee.com/${encodeURIComponent(p.handle)}`;
  return null;
}

/** Highest tier whose threshold the paying-referral count has reached. */
function tierFor(paying, ladder = TIER_LADDER) {
  const p = Math.max(0, Math.round(Number(paying) || 0));
  let out = ladder[0];
  for (const t of ladder) if (p >= t.minPaying) out = t;
  return out;
}

class Creators {
  constructor() {
    this.creators = [];
    this.ledger = [];
    this.applications = [];
    this.settings = { creatorTiers: null };
    this.attempts = new Map(); // 'apply:<ip>' / 'lookup:<ip>' -> recent attempt timestamps
    // Wired by server.js. Everything is fire-and-forget-safe: a missing or throwing hook
    // must never take a creator call down with it.
    this.hooks = {
      userById: () => null, // userId -> user record (commission attribution)
      promoExists: () => false, // code -> bool, so creator codes can't collide with promos
      createPromo: async () => null, // ({ code, percentOff, note, maxUses }, by) -> promo
      updateViewerPromo: async () => null, // (promoCode, { percentOff?, active? }) -> promo
      viewerPromo: () => null, // promoCode -> { percentOff, active } | null
      metricsMaps: () => ({}), // () -> { pvRef, signupRef } decoded maps (funnelFor)
      notice: () => {}, // staff notice { section, perm, title, text, link }
      activity: () => {}, // activity log (kind, who, text)
      email: async () => {}, // (kind, payload)
      stripe: null, // (method, path, params, opts) -> Stripe JSON: billing's Stripe helper, for Connect payouts
      stripeReady: () => false, // a Stripe key is set
      rails: {}, // { paypal, wise }: src/payout-rails.js (PayPal + Venmo, bank transfers), for automatic payouts
      setCreatorRole: async () => {}, // (account, platform): an accepted creator's account gets its creator role
      tierUp: () => {}, // (creator, newTier, fromTier): they crossed into a higher commission tier
      commissionPosted: () => {}, // (creator, entry, tier): a referred account's first payment earned them money
    };
  }

  /**
   * Is the "Connect with Stripe" button worth offering?
   *
   * Stripe refuses account creation outright when Connect is not switched on for the platform
   * account, which is a thing only the Owner can fix in Stripe's dashboard. Offering a button that
   * cannot work means every creator in the program discovers that one at a time, and each of them
   * reads it as Tree Host being broken.
   *
   * It is a memory, not a verdict: after CONNECT_RETRY_HOURS the button comes back by itself, so
   * switching Connect on in Stripe needs nothing done here. If it is still off, the next creator to
   * try sets it again and staff are told again.
   */
  stripeConnectOff(now = Date.now()) {
    const off = this.settings.stripeConnectOff;
    if (!off) return false;
    if (now - off.at > CONNECT_RETRY_HOURS * 3600000) return false;
    return true;
  }

  /** Connect worked, so forget it was ever off. */
  clearStripeConnectOff() {
    if (!this.settings.stripeConnectOff) return false;
    delete this.settings.stripeConnectOff;
    this.save().catch(() => {});
    this.hooks.activity('billing', 'Tree Host', 'Stripe Connect is working again: the Stripe payout option is back');
    return true;
  }

  /** Tier ladder, overridable per deployment via settings.creatorTiers (like billing.founderTiers). */
  ladder() {
    return Array.isArray(this.settings.creatorTiers) && this.settings.creatorTiers.length ? this.settings.creatorTiers : TIER_LADDER;
  }

  async init() {
    const d = (await store.load('creators')) || {};
    this.creators = Object.values(d.creators || {});
    this.ledger = Object.values(d.ledger || {});
    this.applications = Object.values(d.applications || {});
    // Applications created before ids existed (early T19 data) have no id — the review
    // buttons then carry "undefined" and every click says "no longer in the list" while
    // the row is right there. Backfill once and persist.
    let idsAdded = 0;
    for (const a of this.applications) {
      if (!a.id) { a.id = newId('app'); idsAdded++; }
    }
    if (idsAdded) {
      console.log(`  Migrated ${idsAdded} creator application${idsAdded === 1 ? '' : 's'} to ids.`);
      await this.save();
    }
    this.settings = { ...this.settings, ...(d.settings || {}) };
    for (const c of this.creators) this.normalize(c);
    this.reconcile();
    // Creators accepted with an account before ownership existed: that account is theirs.
    let changed = false;
    for (const c of this.creators) {
      if (c.ownerId) continue;
      const app = this.applications.find((a) => a.accepted && a.creatorCode === c.code && a.accountUsername);
      const acct = app && this.hooks.findAccount ? this.hooks.findAccount(app.accountUsername) : null;
      if (acct && !this.ownedBy(acct.id)) { c.ownerId = acct.id; changed = true; }
    }
    for (const c of this.creators) if (this.checkDue(c)) changed = true;
    if (changed) await this.save();
  }

  save() {
    // Fire-and-forget: a failed write must never fail the request that triggered it.
    return store.save('creators', {
      v: 1, creators: this.creators, ledger: this.ledger, applications: this.applications, settings: this.settings,
    }).catch(() => {});
  }

  // ----- normalization + reconciliation (ledger is the source of truth) -----

  normalize(c) {
    c.id = c.id || newId('cr');
    c.code = cleanCode(c.code);
    c.name = stripControls(c.name).slice(0, 40);
    c.handle = stripControls(c.handle).slice(0, 40);
    c.platform = stripControls(c.platform).slice(0, 20);
    c.note = stripControls(c.note).slice(0, 200);
    c.status = c.status === 'disabled' ? 'disabled' : 'active';
    c.viewerCode = c.viewerCode || null;
    c.bestTier = c.bestTier || null;
    c.createdBy = c.createdBy || null;
    c.createdAt = c.createdAt || Date.now();
    c.disabledAt = c.disabledAt || null;
    c.ownerId = c.ownerId || null; // the creator's own Tree Host account (not the accounts they referred)
    // Gift cards are no longer a payout method: the account is retired, the creator is asked to choose another one.
    if (c.payout && c.payout.method === 'giftcard') { c.payoutRetired = 'giftcard'; c.payout = null; }
    c.payoutRetired = c.payoutRetired === 'giftcard' ? 'giftcard' : null;
    c.payout = c.payout && PAYOUT_METHODS.includes(c.payout.method) ? c.payout : null;
    if (c.payout) c.payout.sending = false; // a send cut off by a restart: the hourly retry looks it up before sending again
    c.stripeAccount = STRIPE_ACCOUNT_RE.test(c.stripeAccount || '') ? c.stripeAccount : null; // kept when the payout account changes
    // The Creator Agreement they accepted: { version, at, name, userId, via } (the latest one only; the activity log keeps the rest).
    c.agreement = c.agreement && typeof c.agreement.version === 'string' && c.agreement.at ? c.agreement : null;
    c.consent = c.consent && c.consent.tokenHash && c.consent.guardian ? c.consent : null; // a parent/guardian request waiting for their answer
    // When the current agreement was first asked of them (creators from before it existed: from this start-up), and how
    // they left if they did: { reason: 'declined' | 'no-answer', at, version }.
    c.agreementAskedAt = Number(c.agreementAskedAt) || Date.now();
    c.left = c.left && c.left.reason ? c.left : null;
    c.stats = {
      signups: Math.max(0, Math.round(Number(c.stats && c.stats.signups) || 0)),
      payingReferrals: Math.max(0, Math.round(Number(c.stats && c.stats.payingReferrals) || 0)),
      earnedCents: Math.round(Number(c.stats && c.stats.earnedCents) || 0),
      balanceCents: Math.round(Number(c.stats && c.stats.balanceCents) || 0),
      paidOutCents: Math.round(Number(c.stats && c.stats.paidOutCents) || 0),
    };
  }

  /** Recomputes every creator's cached stats from the ledger; warns (C-RECON-001) when they disagreed. */
  reconcile(quiet) {
    for (const c of this.creators) {
      const rows = this.ledger.filter((e) => e.creatorId === c.id);
      let earned = 0, paidOut = 0, paying = 0, best = null, bestRank = -1;
      for (const e of rows) {
        if (e.type === 'commission') {
          earned += e.amountCents;
          if (!e.clawedBack) paying += 1;
        } else if (e.type === 'clawback') {
          earned += e.amountCents; // negative
        } else if (e.type === 'payout') {
          paidOut += -e.amountCents;
        } else if (e.type === 'payout_return') {
          paidOut -= e.amountCents; // the money came back (positive): it was never paid out
        }
        if (e.type === 'commission' && e.tierAtPost) {
          const r = rank(this.ladder(), e.tierAtPost);
          if (r > bestRank) { bestRank = r; best = e.tierAtPost; }
        }
      }
      const balance = earned - paidOut;
      const drifted = c.stats.earnedCents !== earned || c.stats.balanceCents !== balance || c.stats.paidOutCents !== paidOut;
      if (drifted && !quiet) {
        console.warn(`  ⚠️  Creator ${c.code}: cached stats disagreed with the ledger (C-RECON-001) — repaired from the ledger (earned ${c.stats.earnedCents}→${earned}, balance ${c.stats.balanceCents}→${balance}, paidOut ${c.stats.paidOutCents}→${paidOut}).`);
      }
      c.stats.earnedCents = earned;
      c.stats.balanceCents = balance;
      c.stats.paidOutCents = paidOut;
      // bestTier never demotes: it is the max tier any commission ever posted at.
      if (best && (!c.bestTier || rank(this.ladder(), best) > rank(this.ladder(), c.bestTier))) c.bestTier = best;
      if (paying > c.stats.payingReferrals) c.stats.payingReferrals = paying;
    }
  }

  // ----- lookups -----

  byCode(code) {
    const c = cleanCode(code);
    return this.creators.find((x) => x.code === c) || null;
  }

  byId(id) {
    return this.creators.find((x) => x.id === id) || null;
  }

  /** The creator whose own account this is (null for everyone else, including accounts they referred). */
  ownedBy(userId) {
    return (userId && this.creators.find((x) => x.ownerId === userId)) || null;
  }

  /**
   * Does this account belong to the creator program — for things like waitlist priority. Same
   * proof claimFor() demands: owning a creator profile, or a verified email matching an accepted
   * application (unverified emails can't claim a creator's place, so they can't claim its priority).
   */
  isCreator(user) {
    if (!user || !user.id) return false;
    if (this.ownedBy(user.id)) return true;
    const email = String(user.email || '').trim().toLowerCase();
    if (!email || !user.firebaseUid || !user.emailVerified) return false;
    return this.applications.some((a) => a.accepted && a.creatorCode && (a.email || '').toLowerCase() === email);
  }

  /**
   * The creator this account owns, linking it first when the account's (verified) email is the
   * one an accepted application was sent from: an applicant accepted without an account attached
   * (or who signed up afterwards) gets their dashboard on their next page load, no staff step.
   */
  claimFor(user) {
    if (!user || !user.id) return null;
    const own = this.ownedBy(user.id);
    if (own) return own;
    const email = String(user.email || '').trim().toLowerCase();
    // Only a proven email: password accounts never verify theirs, so anyone could sign up with an
    // applicant's address first and take their earnings. Those are linked by staff (Edit → owner).
    if (!email || !user.firebaseUid || !user.emailVerified) return null;
    const app = this.applications.find((a) => a.accepted && a.creatorCode && (a.email || '').toLowerCase() === email
      && (() => { const c = this.byCode(a.creatorCode); return c && !c.ownerId; })());
    if (!app) return null;
    const c = this.byCode(app.creatorCode);
    c.ownerId = user.id;
    app.accountUsername = app.accountUsername || user.username;
    this.save();
    this.hooks.activity('people', 'Tree Host', `linked ${user.username} to creator ${c.code} (same email as their accepted application)`);
    return c;
  }

  /** Active creator codes, for the metrics refValue allowlist. */
  activeCodes() {
    return this.creators.filter((c) => c.status === 'active').map((c) => c.code);
  }

  commissionEntry(subId) {
    return this.ledger.find((e) => e.type === 'commission' && e.subId === subId) || null;
  }

  // ----- create / edit / status -----

  async create({ name, handle, platform, code, note, viewerCode }, by) {
    const raw = cleanCode(code);
    if (!raw) throw httpError(400, 'Enter a creator code.');
    if (raw.length < 3) throw httpError(400, 'Creator codes need 3-32 letters, numbers or dashes.');
    // Junk that cleanCode would silently strip (spaces, symbols) is rejected, not silently repaired:
    // the stored code must be exactly what the staff member typed (uppercased).
    if (String(code).trim().toUpperCase() !== raw) throw httpError(400, 'Creator codes can only use letters, numbers and dashes.');
    if (RESERVED_CODES.includes(raw.toLowerCase())) throw httpError(409, `The code ${raw} is a reserved channel name. Pick another.`);
    if (this.byCode(raw)) throw httpError(409, `The code ${raw} is already in use by another creator.`);
    if (this.hooks.promoExists(raw)) throw httpError(409, `The code ${raw} is already a promo code. Pick another.`);
    const nm = stripControls(name).trim().slice(0, 40);
    if (!nm) throw httpError(400, 'Enter a name for this creator.');
    const c = {
      id: newId('cr'),
      name: nm,
      handle: stripControls(handle).trim().slice(0, 40),
      platform: stripControls(platform).trim().slice(0, 20),
      code: raw,
      status: 'active',
      note: stripControls(note).trim().slice(0, 200),
      viewerCode: null,
      bestTier: null,
      stats: { signups: 0, payingReferrals: 0, earnedCents: 0, balanceCents: 0, paidOutCents: 0 },
      createdBy: by || null,
      createdAt: Date.now(),
      disabledAt: null,
      ownerId: null,
      payout: null,
    };
    this.creators.push(c);
    // Optional viewer discount: minted through the billing promo machinery (note 'creator:<CODE>').
    if (viewerCode) c.viewerCode = await this.mintViewerPromo(c, viewerCode, by);
    await this.save();
    this.hooks.activity('people', by || 'Tree Host', `created creator ${c.code} (${nm})`);
    return this.row(c);
  }

  /** Mints (or re-points) the percent-off viewer promo for a creator via the injected hook. */
  async mintViewerPromo(c, { code, percentOff }, by) {
    const vc = cleanCode(code);
    if (!vc || vc.length < 4) throw httpError(400, 'Viewer codes need at least 4 letters or numbers.');
    const pct = Math.round(Number(percentOff));
    if (!(pct >= 1 && pct <= 99)) throw httpError(400, 'The viewer discount must be between 1 and 99 percent.');
    const promo = await this.hooks.createPromo({ code: vc, percentOff: pct, note: `creator:${c.code}`, maxUses: 10000 }, by);
    if (!promo) throw httpError(400, `The viewer code ${vc} could not be created (it may already exist as a promo).`);
    return promo.code;
  }

  /** Editable: name, handle, platform, note, and the viewer promo's percentOff + active flag. The code is IMMUTABLE. */
  async edit(code, patch = {}, by) {
    const c = this.byCode(code);
    if (!c) throw httpError(404, 'Creator not found');
    if (patch.name !== undefined) {
      const nm = stripControls(patch.name).trim().slice(0, 40);
      if (!nm) throw httpError(400, 'Enter a name for this creator.');
      c.name = nm;
    }
    if (patch.handle !== undefined) c.handle = stripControls(patch.handle).trim().slice(0, 40);
    if (patch.platform !== undefined) c.platform = stripControls(patch.platform).trim().slice(0, 20);
    if (patch.note !== undefined) c.note = stripControls(patch.note).trim().slice(0, 200);
    if (patch.owner !== undefined) {
      const login = String(patch.owner || '').trim();
      if (!login) c.ownerId = null;
      else {
        const acct = this.hooks.findAccount ? this.hooks.findAccount(login) : null;
        if (!acct) throw httpError(404, `No Tree Host account matches ${login}.`);
        const other = this.ownedBy(acct.id);
        if (other && other.id !== c.id) throw httpError(409, `${acct.username} already owns creator ${other.code}.`);
        c.ownerId = acct.id;
      }
    }
    if (patch.viewerCode !== undefined) {
      const vc = patch.viewerCode || {};
      if (c.viewerCode && (vc.percentOff !== undefined || vc.active !== undefined)) {
        await this.hooks.updateViewerPromo(c.viewerCode, {
          percentOff: vc.percentOff !== undefined ? Math.round(Number(vc.percentOff)) : undefined,
          active: vc.active !== undefined ? !!vc.active : undefined,
        });
      } else if (!c.viewerCode && vc.code) {
        c.viewerCode = await this.mintViewerPromo(c, vc, by);
      }
    }
    await this.save();
    this.hooks.activity('people', by || 'Tree Host', `updated creator ${c.code}`);
    return this.row(c);
  }

  /** Disable / re-enable toggle. A disabled code resolves to 'other' and its viewer promo deactivates. */
  async setStatus(code, disabled, by) {
    const c = this.byCode(code);
    if (!c) throw httpError(404, 'Creator not found');
    const want = disabled ? 'disabled' : 'active';
    if (c.status !== want) {
      c.status = want;
      c.disabledAt = disabled ? Date.now() : null;
      if (!disabled) {
        c.left = null;
        c.agreementAskedAt = Date.now();
      }
      if (c.viewerCode) await this.hooks.updateViewerPromo(c.viewerCode, { active: !disabled });
      await this.save();
      this.hooks.activity('people', by || 'Tree Host', `${disabled ? 'disabled' : 're-enabled'} creator ${c.code}`);
    }
    return this.row(c);
  }

  // ----- commission / clawback -----

  /**
   * Posts the first-payment commission for a sub (called from billing's was==='pending' branch).
   * Idempotent twice over (GAP-3): the sub's marker AND a ledger lookup by subId.
   */
  async postCommission(s) {
    try {
      if (!s || s.commissionPosted) return null;
      const user = this.hooks.userById(s.userId);
      const code = user && user.creatorCode;
      const c = code && this.byCode(code);
      if (!c || c.status !== 'active') return null; // disabled creators earn nothing new
      if (s.noCommission || NO_COMMISSION_PLANS.includes(s.planId)) {
        // Not a paying referral either: nothing is written for the creator. A later plan the same player buys still counts.
        s.commissionPosted = true;
        this.hooks.activity('billing', 'Tree Host', `no commission for creator ${c.code}: ${s.planName || 'Founding Lifetime'} earns no creator commission`);
        return null;
      }
      if (this.commissionEntry(s.id)) { s.commissionPosted = true; return null; }
      const paying = c.stats.payingReferrals + 1;
      const tier = tierFor(c.stats.payingReferrals, this.ladder()); // percent = tier at post time
      // The 5th paying referral posts at 10% and simultaneously promotes to Silver: bestTier
      // reads the count AFTER this payment (promote-only, never demoted by clawbacks).
      const newTier = tierFor(paying, this.ladder());
      const baseCents = Math.max(0, Math.round(Number(s.priceCents) || 0) - Math.max(0, Math.round(Number(s.discountCents) || 0)));
      const amount = Math.round((baseCents * tier.percent) / 100);
      const entry = {
        id: newId('le'),
        creatorId: c.id,
        at: Date.now(),
        type: 'commission',
        amountCents: amount,
        balanceAfterCents: c.stats.balanceCents + amount,
        subId: s.id,
        userId: s.userId || null,
        username: user ? (user.username || null) : null,
        planName: s.planName || null,
        priceCents: Math.round(Number(s.priceCents) || 0),
        discountCents: Math.max(0, Math.round(Number(s.discountCents) || 0)),
        percent: tier.percent,
        tierAtPost: tier.id,
      };
      this.ledger.push(entry);
      s.commissionPosted = true;
      c.stats.payingReferrals = paying;
      c.stats.earnedCents += amount;
      c.stats.balanceCents += amount;
      // Promote-only: bestTier is the highest tier ever reached, never demoted by clawbacks.
      const promoted = !c.bestTier || rank(this.ladder(), newTier.id) > rank(this.ladder(), c.bestTier);
      const from = c.bestTier ? this.ladder().find((t) => t.id === c.bestTier) || tier : tier;
      if (promoted) c.bestTier = newTier.id;
      this.checkDue(c);
      await this.save();
      // A ladder nobody is told they climbed is just a table on a page. This is the moment the
      // creator's rate actually changed, so it is the moment to say so.
      try { this.hooks.commissionPosted(c, entry, tier); } catch (e) { console.error(`  commission notice failed: ${e.message}`); }
      if (promoted && newTier.id !== from.id) {
        try { this.hooks.tierUp(c, newTier, from); } catch (e) { console.error(`  tier-up notice failed: ${e.message}`); }
      }
      this.hooks.activity('billing', 'Tree Host', `commission of ${(amount / 100).toFixed(2)} USD posted to creator ${c.code} (${(paying)} paying referrals, ${tier.label})`);
      return entry;
    } catch (e) {
      console.error(`  ⚠️  Commission posting failed: ${e.message}`); // never throw into billing
      return null;
    }
  }

  /**
   * Reverses the exact original commission (charge.refunded). Balance may go negative; the
   * payingReferrals count and tiers are never touched. No commission entry → no-op.
   */
  async clawback(s) {
    try {
      if (!s) return null;
      const entry = this.commissionEntry(s.id);
      if (!entry || entry.clawedBack) return null;
      const c = this.byId(entry.creatorId);
      if (!c) return null;
      entry.clawedBack = true;
      const undo = {
        id: newId('le'),
        creatorId: c.id,
        at: Date.now(),
        type: 'clawback',
        amountCents: -entry.amountCents,
        balanceAfterCents: c.stats.balanceCents - entry.amountCents,
        subId: entry.subId,
        ofEntry: entry.id,
        percent: entry.percent,
        tierAtPost: entry.tierAtPost,
      };
      this.ledger.push(undo);
      c.stats.earnedCents -= entry.amountCents;
      c.stats.balanceCents -= entry.amountCents; // may go negative (payout already sent)
      this.checkDue(c);
      await this.save();
      this.hooks.activity('billing', 'Tree Host', `clawed back ${(entry.amountCents / 100).toFixed(2)} USD from creator ${c.code} (refund of ${entry.planName || 'a payment'})`);
      return undo;
    } catch (e) {
      console.error(`  ⚠️  Clawback failed: ${e.message}`); // never throw into billing
      return null;
    }
  }

  // ----- payouts -----

  /**
   * Is a payout owed without anyone asking? A connected account with auto payouts on and a
   * balance at the creator's minimum. The first time that becomes true, staff are told once
   * (dueSince); it clears when the payout is marked or the balance drops. Returns true when
   * dueSince changed (the caller saves).
   */
  checkDue(c) {
    const p = c.payout;
    const due = !!(p && p.auto && c.status === 'active' && this.agreed(c) && c.stats.balanceCents >= p.minCents);
    if (!due) {
      if (p && p.dueSince) { p.dueSince = null; return true; }
      return false;
    }
    if (p.dueSince) return false;
    p.dueSince = Date.now();
    const amount = (c.stats.balanceCents / 100).toFixed(2);
    if (p.blocked) return true; // the last payout came back: it waits for the creator to fix their details (staff were told)
    if (this.autoPay(c)) {
      this.hooks.activity('billing', 'Tree Host', `creator ${c.code} reached their ${(p.minCents / 100).toFixed(2)} USD payout minimum: sending ${amount} USD through ${RAIL_LABELS[this.railOf(p)]}`);
      setImmediate(() => this.sendPayout(c).catch(() => {}));
      return true;
    }
    p.remindedAt = Date.now();
    this.hooks.notice({
      section: 'people', perm: 'creators.manage', title: 'Creator payout due',
      text: `${c.name} (${c.code}) is owed ${amount} USD: ${payoutDestination(p, false)}. Open Creators, press Pay now (it opens ${PAYOUT_METHOD_LABELS[p.method]} with the amount filled in where it can), then mark it as sent. The creator was told within ${DESK_DAYS} days.`,
      link: 'creators',
    });
    this.hooks.activity('billing', 'Tree Host', `creator ${c.code} reached their ${(p.minCents / 100).toFixed(2)} USD payout minimum (${amount} USD owed, ${PAYOUT_METHOD_LABELS[p.method]})`);
    Promise.resolve(this.hooks.email('payoutDue', { code: c.code, name: c.name, amount, destination: payoutDestination(p, true), payLink: payLink(p, c.stats.balanceCents), days: DESK_DAYS })).catch(() => {});
    return true;
  }

  /** The creator connects (or changes) where their money goes. */
  async setPayout(code, body, by) {
    const c = this.byCode(code);
    if (!c) throw httpError(404, 'Creator not found');
    // { keep: true } pauses/resumes or changes the minimum without re-entering the destination.
    if (body && body.keep && c.payout && c.payout.stripeAccount) {
      const min = Math.round(Number(body.minCents ?? c.payout.minCents));
      if (!(min >= PAYOUT_MIN.floor && min <= PAYOUT_MIN.ceil)) throw httpError(400, `The payout minimum must be between $${PAYOUT_MIN.floor / 100} and $${PAYOUT_MIN.ceil / 100}.`);
      c.payout.auto = body.auto !== false;
      c.payout.minCents = min;
      this.checkDue(c);
      await this.save();
      this.hooks.activity('billing', by || c.code, `changed payout settings for creator ${c.code}: ${c.payout.auto ? `paid automatically from ${(min / 100).toFixed(2)} USD` : 'automatic payouts off'}`);
      return { moved: false, payout: this.payoutView(c, false) };
    }
    if (body && body.method === 'stripe' && !body.stripeEmail) throw creatorError(400, 'Use "Connect with Stripe" to connect a Stripe account.');
    const next = cleanPayout(body && body.keep && c.payout ? { ...c.payout, auto: body.auto, minCents: body.minCents ?? c.payout.minCents } : body);
    const moved = !c.payout || payoutDestination(c.payout, true) !== payoutDestination(next, true);
    // A new destination clears a hold from a payout that came back (the old one didn't work).
    c.payout = { ...next, updatedAt: moved ? Date.now() : c.payout.updatedAt, dueSince: c.payout ? c.payout.dueSince || null : null, blocked: moved || !c.payout ? null : c.payout.blocked || null };
    c.payoutRetired = null;
    // Already due (for example after a payout came back): a new automatic destination is paid right away.
    if (!this.checkDue(c) && this.autoPay(c) && c.payout.dueSince) setImmediate(() => this.sendPayout(c).catch(() => {}));
    await this.save();
    this.hooks.activity('billing', by || c.code, `${moved ? 'connected a payout account' : 'changed payout settings'} for creator ${c.code}: ${payoutDestination(c.payout, false)}, ${c.payout.auto ? `paid automatically from ${(c.payout.minCents / 100).toFixed(2)} USD` : 'automatic payouts off'}`);
    return { moved, payout: this.payoutView(c, false) };
  }

  async removePayout(code, by) {
    const c = this.byCode(code);
    if (!c) throw httpError(404, 'Creator not found');
    if (!c.payout) return { payout: null };
    c.payout = null;
    await this.save();
    this.hooks.activity('billing', by || c.code, `disconnected the payout account of creator ${c.code}`);
    return { payout: null };
  }

  /** Payout account as the creator (masked) or staff (full, plus the raw fields to send money) see it. */
  payoutView(c, full) {
    const p = c.payout;
    if (!p) return null;
    const rail = this.railOf(p);
    const automatic = this.autoPay(c);
    const onTheWay = this.ledger.filter((e) => e.creatorId === c.id && e.type === 'payout' && e.pending).sort((x, y) => y.at - x.at)[0];
    const link = !automatic && p.dueSince ? payLink(p, c.stats.balanceCents) : null;
    return {
      method: p.method,
      label: PAYOUT_METHOD_LABELS[p.method],
      destination: payoutDestination(p, full),
      auto: !!p.auto,
      minCents: p.minCents,
      due: !!p.dueSince,
      dueSince: p.dueSince || null,
      connected: !!p.stripeAccount, // a Stripe account the creator connected themselves
      automatic, // Tree Host sends it itself (otherwise the payout desk: the team sends it)
      rail: rail ? RAIL_LABELS[rail] : null,
      deskBy: !automatic && p.dueSince ? p.dueSince + DESK_DAYS * DESK_REMIND : null, // the team sends it by then
      onTheWay: onTheWay ? { amountCents: -onTheWay.amountCents, at: onTheWay.at, reason: onTheWay.pendingReason || null } : null,
      blocked: p.blocked ? (full ? p.blocked : 'Your last payout came back, so the money is back on your balance. Check your payout details and save them again, or choose another method, to be paid.') : null,
      problem: p.lastError ? (full ? p.lastError : 'The last automatic payout did not go through. We retry every hour, and the team has been told.') : null,
      updatedAt: p.updatedAt || null,
      ...(p.handle ? { handle: p.handle } : {}),
      ...(full ? {
        paypalEmail: p.paypalEmail, iban: p.iban, holder: p.holder, stripeEmail: p.stripeEmail,
        // what staff paste to send it: the address, IBAN, or the page / tag to pay
        stripeAccount: p.stripeAccount || undefined,
        sendTo: automatic ? `Sent automatically through ${RAIL_LABELS[rail]}` : p.paypalEmail || p.iban || p.stripeEmail || (HANDLE_METHODS[p.method] ? HANDLE_METHODS[p.method].show(p.handle) : ''),
        payLink: link, // the payout desk's one-tap link (Cash App and Venmo with the amount filled in)
      } : {}),
    };
  }

  /**
   * Records a manual payout (staff sends the money outside the system; this documents it).
   * Guards (GAP-4): 400 on validation, 409 when the amount exceeds the balance or is negative.
   */
  async markPayout(code, { amountCents, method, reference, note } = {}, by) {
    const c = this.byCode(code);
    if (!c) throw httpError(404, 'Creator not found');
    const amount = Math.round(Number(amountCents));
    if (!Number.isInteger(amount) || amount <= 0) throw httpError(400, 'Enter a payout amount greater than zero.');
    if (!PAYOUT_METHODS.includes(method)) throw httpError(400, 'Choose a payout method.');
    const ref = stripControls(reference).trim().slice(0, 100);
    if (!ref) throw httpError(400, 'Enter a payment reference (transaction id, IBAN last 4, or card code).');
    if (amount > c.stats.balanceCents) throw httpError(409, `That is more than the creator's balance of ${(c.stats.balanceCents / 100).toFixed(2)}. Payouts are capped at the balance.`);
    return this.recordPayout(c, amount, method, ref, by, note);
  }

  /** Writes a payout to the ledger (after the money left): staff's mark, or an automatic Stripe transfer. */
  async recordPayout(c, amount, method, ref, by, note, extra = {}) {
    const text = stripControls(note).trim().slice(0, 200);
    const entry = {
      id: newId('le'),
      creatorId: c.id,
      at: Date.now(),
      type: 'payout',
      amountCents: -amount,
      balanceAfterCents: c.stats.balanceCents - amount,
      method,
      reference: ref,
      by: by || null,
      note: text || undefined,
      // Sent through PayPal or Wise: on its way until the service says it landed (checkPendingPayouts).
      ...(extra.rail ? { rail: extra.rail } : {}),
      ...(extra.pending ? { pending: true, pendingReason: extra.pendingReason || null } : {}),
    };
    this.ledger.push(entry);
    c.stats.balanceCents -= amount;
    c.stats.paidOutCents += amount;
    if (c.payout) c.payout.dueSince = null; // paid: the next one is due when the balance reaches the minimum again
    this.checkDue(c);
    await this.save();
    this.hooks.activity('billing', by || 'Tree Host', `marked a ${(amount / 100).toFixed(2)} USD ${PAYOUT_METHOD_LABELS[method]} payout to creator ${c.code} (ref ${ref})`);
    return entry;
  }

  // ----- automatic payouts: the rails -----

  /**
   * The service that pays this payout account by itself, when its keys are set: 'stripe' (a connected Stripe account),
   * 'paypal', 'venmo' (PayPal Payouts) or 'iban' (Wise). null: the payout desk (Cash App, Ko-fi, Buy Me a Coffee, or a
   * service whose keys aren't set yet).
   */
  railOf(p) {
    if (!p) return null;
    if (p.method === 'stripe') return p.stripeAccount && this.hooks.stripe && this.hooks.stripeReady() ? 'stripe' : null;
    const r = this.hooks.rails || {};
    if ((p.method === 'paypal' || p.method === 'venmo') && r.paypal && r.paypal.ready()) return p.method;
    if (p.method === 'iban' && r.wise && r.wise.ready()) return 'iban';
    return null;
  }

  /** Which methods are paid automatically on this site right now (what the creator's dashboard says). */
  automaticMethods() {
    const r = this.hooks.rails || {};
    const paypal = !!(r.paypal && r.paypal.ready());
    return { stripe: !!(this.hooks.stripe && this.hooks.stripeReady()), paypal, venmo: paypal, iban: !!(r.wise && r.wise.ready()), cashapp: false, kofi: false, bmac: false };
  }

  /** The "how you're paid" line, for the creator's dashboard and the welcome email. */
  payoutHint() {
    return payoutHintFor(this.automaticMethods());
  }

  /** Paid by Tree Host itself: a rail for the method, automatic payouts on, not on hold, the agreement accepted. */
  autoPay(c) {
    const p = c.payout;
    return !!(p && p.auto && !p.blocked && c.status === 'active' && this.agreed(c) && this.railOf(p));
  }

  /** Paid automatically through a connected Stripe account. */
  autoStripe(c) {
    return this.autoPay(c) && this.railOf(c.payout) === 'stripe';
  }

  // ----- the Creator Agreement -----

  /** Checks a parent or guardian's details from a form. */
  cleanGuardian(g = {}, childEmail) {
    const name = stripControls(g.name).trim().replace(/\s+/g, ' ').slice(0, 70);
    if (name.length < 2) throw httpError(400, "Enter your parent or guardian's full name.");
    const email = stripControls(g.email).trim().toLowerCase();
    if (!email || email.length > 254 || !APPLY_EMAIL_RE.test(email)) throw httpError(400, "Enter your parent or guardian's email address.");
    if (childEmail && email === String(childEmail).trim().toLowerCase()) throw httpError(400, 'Your parent or guardian needs to use their own email address, not yours.');
    if (!RELATIONSHIPS[g.relationship]) throw httpError(400, 'Choose whether they are your parent or your legal guardian.');
    return { name, email, relationship: g.relationship };
  }

  /**
   * Emails a parent/guardian the link to read and approve the agreement. Returns the request to store. When the email
   * can't go out (no email service, or it failed), the request is still returned, marked unsent: it's retried every
   * hour (retryGuardianEmails) and staff are told, so a creator under 18 is never stuck. `previous` keeps the first
   * request's expiry and staff notice on a retry.
   */
  async sendGuardianRequest(guardian, childName, origin, previous = null, { reminder = false } = {}) {
    const key = `guardian:${guardian.email}`;
    const now = Date.now();
    const recent = (this.attempts.get(key) || []).filter((t) => now - t < 24 * 60 * 60 * 1000);
    if (recent.length >= GUARDIAN_MAILS_PER_DAY) throw httpError(429, 'We already emailed that address a few times today. Ask them to check their inbox and spam folder, or try again tomorrow.');
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = previous ? previous.expiresAt : now + CONSENT_TTL;
    let sent;
    try {
      sent = await this.hooks.email('guardianConsent', {
        to: guardian.email, guardianName: guardian.name, relationship: RELATIONSHIPS[guardian.relationship], childName,
        link: `${origin}/creator-consent?t=${token}`, version: AGREEMENT_VERSION, expiresAt, reminder,
      });
    } catch {
      sent = false;
    }
    const request = { tokenHash: tokenHash(token), guardian, sentAt: now, expiresAt, version: AGREEMENT_VERSION, origin, childName };
    if (reminder) {
      if (sent === false) return { ...previous, remindedAt: now }; // couldn't remind: the first link still works; not retried
      // The reminder has its own link; the first email's link keeps working too, until either is used or both expire.
      request.sentAt = previous.sentAt;
      request.remindedAt = now;
      request.earlierHashes = [...(previous.earlierHashes || []), previous.tokenHash].slice(-3);
      if (previous.unsentTold) request.unsentTold = true;
    }
    if (sent === false) {
      request.unsent = true;
      request.tokenHash = tokenHash(crypto.randomBytes(32)); // nobody has a link for this one: the retry makes a new token
      if (!(previous && previous.unsentTold)) {
        request.unsentTold = true;
        this.hooks.notice({ section: 'people', perm: 'users.view', title: "Couldn't email a parent/guardian",
          text: `${childName} (under 18) asked their ${RELATIONSHIPS[guardian.relationship]}, ${guardian.name} (${guardian.email}), to approve the Creator Agreement, but the email couldn't be sent. It's retried every hour. Check the email settings, or contact them.`,
          link: 'creators' });
      }
      return request;
    }
    recent.push(now);
    this.attempts.set(key, recent);
    return request;
  }

  /**
   * The hourly job: requests to a parent/guardian whose email couldn't be sent yet are retried, and a request with no
   * answer 10 days after it was sent gets one reminder (4 days before its link expires).
   */
  async retryGuardianEmails() {
    let changed = false;
    const now = Date.now();
    for (const x of [...this.applications, ...this.creators]) {
      const c = x.consent;
      if (!c || now > c.expiresAt) continue;
      const remind = !c.unsent && !c.remindedAt && now - c.sentAt >= CONSENT_REMIND_AFTER;
      if (!c.unsent && !remind) continue;
      try {
        x.consent = await this.sendGuardianRequest(c.guardian, c.childName || x.name, c.origin || '', c, { reminder: remind });
        changed = true;
      } catch {}
    }
    if (changed) await this.save();
  }

  /** A creator under 18 asks a parent or guardian to approve the agreement from their dashboard. */
  async requestGuardianConsent(code, body = {}, user, origin) {
    const c = this.byCode(code);
    if (!c) throw httpError(404, 'Creator not found');
    if (this.agreed(c)) throw httpError(409, 'The Creator Agreement is already signed.');
    const guardian = this.cleanGuardian(body.guardian || body, user && user.email);
    c.consent = await this.sendGuardianRequest(guardian, c.name, origin);
    await this.save();
    this.hooks.activity('people', (user && user.username) || c.code, `creator ${c.code} asked their ${RELATIONSHIPS[guardian.relationship]} to approve the Creator Agreement`);
    return { guardian: this.guardianView(c.consent) };
  }

  /** What the creator (or applicant) sees of a waiting request: who, masked, and when. */
  guardianView(consent) {
    if (!consent) return null;
    return { name: consent.guardian.name, email: maskEmail(consent.guardian.email), relationship: RELATIONSHIPS[consent.guardian.relationship], sentAt: consent.sentAt, remindedAt: consent.remindedAt || null, expiresAt: consent.expiresAt, expired: Date.now() > consent.expiresAt, unsent: !!consent.unsent };
  }

  /** The application or creator a consent link belongs to (only while it hasn't expired). */
  consentFor(token) {
    const h = tokenHash(token);
    if (!token || String(token).length < 20) return null;
    // The latest link, or an earlier one from before a reminder (they all stop once one is used).
    const live = (x) => x && x.consent && (x.consent.tokenHash === h || (x.consent.earlierHashes || []).includes(h)) && Date.now() <= x.consent.expiresAt;
    const app = this.applications.find(live);
    if (app) return { app, consent: app.consent, childName: app.name };
    const c = this.creators.find(live);
    if (c) return { creator: c, consent: c.consent, childName: c.name };
    return null;
  }

  /** The parent/guardian page: who is asking and which version, nothing else. */
  consentInfo(token) {
    const f = this.consentFor(token);
    if (!f) throw httpError(404, 'This link has expired or was already used. Ask for a new one from the creator dashboard or the application form.');
    return { childName: f.childName, guardianName: f.consent.guardian.name, relationship: RELATIONSHIPS[f.consent.guardian.relationship], version: AGREEMENT_VERSION, url: '/creator-agreement' };
  }

  /** The parent or guardian approves (with their full name as signature) or declines. The link works once. */
  async consentDecide(token, { approve, name, version } = {}) {
    const f = this.consentFor(token);
    if (!f) throw httpError(404, 'This link has expired or was already used. Ask for a new one from the creator dashboard or the application form.');
    const g = f.consent.guardian;
    const who = f.creator ? `creator ${f.creator.code}` : `the application from ${f.childName}`;
    if (approve !== true) {
      if (f.app) { f.app.consent = null; f.app.consentDeclined = Date.now(); }
      if (f.creator) f.creator.consent = null;
      await this.save();
      this.hooks.notice({ section: 'people', perm: 'users.view', title: 'Parent/guardian declined', text: `The ${RELATIONSHIPS[g.relationship]} of ${f.childName} declined the Creator Agreement for ${who}.`, link: 'creators' });
      this.hooks.activity('people', 'Tree Host', `the ${RELATIONSHIPS[g.relationship]} of ${f.childName} declined the Creator Agreement for ${who}`);
      return { approved: false };
    }
    if (version !== AGREEMENT_VERSION) throw httpError(409, 'The Creator Agreement was just updated. Reload the page and read the new version.', 'AGREEMENT_CHANGED');
    const signed = stripControls(name).trim().replace(/\s+/g, ' ').slice(0, 70);
    if (signed.length < 2) throw httpError(400, 'Type your full name to sign.');
    const agreement = { version: AGREEMENT_VERSION, at: Date.now(), name: signed, userId: null, via: 'guardian', minor: true, guardian: { name: signed, email: g.email, relationship: g.relationship } };
    const creator = f.creator || (f.app.creatorCode ? this.byCode(f.app.creatorCode) : null);
    if (f.app) { f.app.agreement = agreement; f.app.consent = null; }
    if (creator) {
      creator.agreement = agreement;
      creator.consent = null;
      this.checkDue(creator);
    }
    await this.save();
    const stage = creator ? 'creator' : 'application'; // a creator already: their dashboard opens; else staff review next
    this.hooks.notice({ section: 'people', perm: 'users.view', title: 'Parent/guardian approved', text: `The ${RELATIONSHIPS[g.relationship]} of ${f.childName} (${signed}) approved the Creator Agreement for ${who}.${stage === 'application' ? ' Review the application now: Staff Console → Creators → Applications.' : ''}`, link: 'creators' });
    if (f.app && f.app.email) Promise.resolve(this.hooks.email('guardianApproved', { to: f.app.email, childName: f.childName, stage })).catch(() => {});
    this.hooks.activity('people', 'Tree Host', `the ${RELATIONSHIPS[g.relationship]} of ${f.childName} (${signed}) approved the Creator Agreement (version ${AGREEMENT_VERSION}) for ${who}`);
    return { approved: true, stage, childName: f.childName };
  }

  /** The tag on an account: 'signed', 'waiting' (under 18, their parent/guardian hasn't answered yet) or 'unsigned'. */
  agreementStatus(c) {
    if (!c) return null;
    if (this.agreed(c)) return 'signed';
    if (c.status === 'disabled' && c.left) return c.left.reason === 'declined' ? 'declined' : 'lapsed';
    return c.consent ? 'waiting' : 'unsigned';
  }

  /**
   * The creator says no to the Creator Agreement: they leave the creator program. Their code stops earning and its
   * viewer discount pauses (like staff disabling it), their dashboard is a normal account again, and commission they
   * earned before is still theirs: staff are told to pay it out by hand.
   */
  async declineAgreement(code, user) {
    const c = this.byCode(code);
    if (!c) throw httpError(404, 'Creator not found');
    if (this.agreed(c)) throw httpError(409, "You've already agreed to the Creator Agreement. To leave the program, write to us.");
    return this.leaveProgram(c, 'declined', (user && user.username) || c.code);
  }

  /** Leaving because of the agreement (declined, or no answer in time). Shared by both; returns the new tag. */
  async leaveProgram(c, reason, by) {
    c.left = { reason, at: Date.now(), version: AGREEMENT_VERSION };
    c.consent = null;
    await this.setStatus(c.code, true, by);
    const owed = c.stats.balanceCents;
    const why = reason === 'declined' ? 'declined the Creator Agreement' : `didn't answer the Creator Agreement within ${AGREEMENT_DEADLINE / 86400000} days`;
    this.hooks.notice({
      section: 'people', perm: 'creators.manage', title: reason === 'declined' ? 'Creator declined the agreement' : 'Creator paused: no answer to the agreement',
      text: `${c.name} (${c.code}) ${why}, so their creator code is now disabled.${owed > 0 ? ` They're still owed ${(owed / 100).toFixed(2)} USD earned before: send it and mark the payout.` : ''}`,
      link: 'creators',
    });
    this.hooks.activity('people', by, `creator ${c.code} ${why}: code disabled${owed > 0 ? ` (${(owed / 100).toFixed(2)} USD still owed)` : ''}`);
    Promise.resolve(this.hooks.email('creatorLeft', { ownerId: c.ownerId, code: c.code, name: c.name, reason, owedCents: owed })).catch(() => {});
    return { left: true, reason, agreement: this.agreementStatus(c), owedCents: owed };
  }

  /** When the current agreement was first asked of this creator (set the first time it's needed, e.g. a creator made today). */
  askedAt(c) {
    if (!c.agreementAskedAt) c.agreementAskedAt = Date.now();
    return c.agreementAskedAt;
  }

  /** The hourly check: creators who haven't answered the current agreement within the deadline are paused. */
  async enforceAgreementDeadline(now = Date.now()) {
    for (const c of this.creators) {
      if (c.status !== 'active' || this.agreed(c)) continue;
      if (now - this.askedAt(c) > AGREEMENT_DEADLINE) await this.leaveProgram(c, 'no-answer', 'Tree Host');
    }
  }

  /** Has this creator agreed to the current version? */
  agreed(c) {
    return !!(c && c.agreement && c.agreement.version === AGREEMENT_VERSION);
  }

  /**
   * The creator agrees on their dashboard: the version they read (it must be the current one) and their full name as
   * a signature. Recorded with the account and time; payouts that were waiting for it can go out now.
   */
  async acceptAgreement(code, { version, name, adult } = {}, user) {
    const c = this.byCode(code);
    if (!c) throw httpError(404, 'Creator not found');
    if (adult !== true) throw httpError(400, "Only creators 18 or older can agree themselves. If you're under 18, ask your parent or guardian to approve it.");
    if (version !== AGREEMENT_VERSION) throw httpError(409, 'The Creator Agreement was just updated. Reload the page and read the new version.', 'AGREEMENT_CHANGED');
    const signed = stripControls(name).trim().replace(/\s+/g, ' ').slice(0, 70);
    if (signed.length < 2) throw httpError(400, 'Type your full name to sign the agreement.');
    c.agreement = { version: AGREEMENT_VERSION, at: Date.now(), name: signed, userId: (user && user.id) || null, via: 'dashboard' };
    c.consent = null;
    this.checkDue(c);
    await this.save();
    this.hooks.activity('people', (user && user.username) || c.code, `creator ${c.code} agreed to the Creator Agreement (version ${AGREEMENT_VERSION}) as "${signed}"`);
    return { agreement: { version: AGREEMENT_VERSION, required: false, acceptedAt: c.agreement.at } };
  }

  /**
   * Starts (or continues) connecting a Stripe account: makes the creator an Express account once, and returns the
   * link to Stripe's own onboarding (identity and bank details stay with Stripe). origin: where Stripe sends them back.
   */
  async stripeConnectStart(code, { country, email } = {}, origin) {
    const c = this.byCode(code);
    if (!c) throw httpError(404, 'Creator not found');
    if (!this.hooks.stripe || !this.hooks.stripeReady()) throw creatorError(400, 'Stripe payouts are not set up on this site yet. Use another payout method for now.');
    if (!c.stripeAccount) {
      const cc = String(country || '').toUpperCase();
      if (!COUNTRY_RE.test(cc)) throw httpError(400, 'Choose the country your bank account is in.');
      const acct = await this.hooks.stripe('POST', '/accounts', {
        type: 'express',
        country: cc,
        ...(email && APPLY_EMAIL_RE.test(email) ? { email } : {}),
        capabilities: { transfers: { requested: true } },
        // Outside the US, a creator is paid as a recipient (transfers only, no card payments).
        ...(cc === 'US' ? {} : { tos_acceptance: { service_agreement: 'recipient' } }),
        metadata: { treehost_creator: c.code },
      }, { idempotencyKey: `creator-account-${c.id}-${cc}`, rawErrors: true }).catch((e) => {
        // Connect isn't switched on for Tree Host's Stripe account: Stripe's answer is written for us, not the creator.
        // The creator gets a plain message, and staff are told once (per start of the site) what to switch on.
        if (/signed up for Connect|enable Connect/i.test(e.message || '')) {
          // Remember it, so the next creator is not walked into the same wall. The button stops
          // being offered until this clears (see stripeConnectOff), rather than every creator in
          // the program finding out for themselves that it does not work.
          const first = !this.settings.stripeConnectOff;
          this.settings.stripeConnectOff = { at: Date.now(), code: c.code };
          this.save().catch(() => {});
          if (first) {
            this.hooks.notice({
              section: 'people', perm: 'creators.manage', title: 'Stripe Connect is off', urgent: true,
              text: `${c.name} (${c.code}) pressed "Connect with Stripe", but Stripe Connect isn't switched on for Tree Host's Stripe account, so Stripe refused. Switch it on at dashboard.stripe.com/connect (in test mode AND in live mode). Until then the Stripe option is hidden and creators are asked to pick another method. It comes back by itself within ${CONNECT_RETRY_HOURS} hours of being switched on.`,
              link: 'creators',
            });
            this.hooks.activity('billing', 'Tree Host', `creator ${c.code} could not connect a Stripe account: Stripe Connect is not switched on`);
          }
          throw creatorError(400, "Stripe payouts aren't switched on yet. Please choose another payout method for now - we've told the team and nothing you've earned is affected.", 'STRIPE_CONNECT_OFF');
        }
        throw httpError(502, `Stripe could not start the account: ${e.message}`);
      });
      c.stripeAccount = acct.id;
      this.clearStripeConnectOff(); // Stripe took it, so Connect is on
      await this.save();
      this.hooks.activity('billing', c.code, `started connecting a Stripe account for creator ${c.code} (${cc})`);
    }
    const link = await this.hooks.stripe('POST', '/account_links', {
      account: c.stripeAccount,
      type: 'account_onboarding',
      refresh_url: `${origin}/dashboard?creator=stripe-again`,
      return_url: `${origin}/dashboard?creator=stripe`,
    });
    return { url: link.url };
  }

  /**
   * Back from Stripe (or the dashboard opened): asks Stripe whether the account can receive payouts yet. When it
   * can, it becomes the creator's payout account. Returns { ready, moved, waiting, payout }.
   */
  async stripeConnectCheck(code, by) {
    const c = this.byCode(code);
    if (!c) throw httpError(404, 'Creator not found');
    if (!c.stripeAccount || !this.hooks.stripe || !this.hooks.stripeReady()) return { ready: false, started: !!c.stripeAccount, moved: false, payout: this.payoutView(c, false) };
    const acct = await this.hooks.stripe('GET', `/accounts/${c.stripeAccount}`);
    const ready = !!(acct.payouts_enabled && acct.capabilities && acct.capabilities.transfers === 'active');
    const waiting = ((acct.requirements && acct.requirements.currently_due) || []).length;
    let moved = false;
    if (ready && !(c.payout && c.payout.stripeAccount === c.stripeAccount)) {
      const prev = c.payout || {};
      c.payout = {
        method: 'stripe', stripeAccount: c.stripeAccount,
        auto: prev.auto !== false, minCents: prev.minCents || PAYOUT_MIN.dflt,
        updatedAt: Date.now(), dueSince: prev.dueSince || null,
      };
      moved = true;
      this.checkDue(c);
      await this.save();
      this.hooks.activity('billing', by || c.code, `connected a Stripe account for creator ${c.code}: payouts are now sent automatically`);
    }
    return { ready, started: true, moved, waiting, payout: this.payoutView(c, false) };
  }

  /** An earlier try that Stripe carried out but whose answer never came back (timeout, restart): found by its key. */
  async findStripeTransfer(account, key) {
    const list = await this.hooks.stripe('GET', '/transfers', { destination: account, limit: 30 }, { rawErrors: true });
    return ((list && list.data) || []).find((t) => t.metadata && t.metadata.treehost_payout === key) || null;
  }

  /** Sends one payout through its rail. Returns { id, amount, state: 'paid' | 'pending', reason }. */
  async sendByRail(rail, c, amount, key) {
    const p = c.payout;
    if (rail === 'stripe') {
      let t = await this.findStripeTransfer(p.stripeAccount, key);
      if (!t) {
        t = await this.hooks.stripe('POST', '/transfers', {
          amount, currency: 'usd', destination: p.stripeAccount,
          description: `Tree Host creator payout (${c.code})`,
          metadata: { treehost_creator: c.code, treehost_payout: key },
        }, { idempotencyKey: `creator-payout-${key}-${p.tries}`, rawErrors: true });
      }
      return { id: t.id, amount: t.amount, state: 'paid' };
    }
    const r = this.hooks.rails || {};
    const sent = rail === 'iban'
      ? await r.wise.send({ amountCents: amount, key, iban: p.iban, holder: p.holder, code: c.code })
      : await r.paypal.send({ amountCents: amount, key, wallet: rail === 'venmo' ? 'VENMO' : 'PAYPAL', to: rail === 'venmo' ? p.handle : p.paypalEmail, note: PAY_NOTE(c.code), code: c.code });
    return { id: sent.id, amount, state: sent.state === 'paid' ? 'paid' : 'pending', reason: sent.reason || null };
  }

  /**
   * Sends a due payout by itself, through the creator's rail (Stripe, PayPal, Venmo or Wise). Safe to call again at any
   * time: one payout per due date (its key, which every rail uses to never pay twice), and Stripe's earlier transfer is
   * looked up before sending. When the service refuses (most often: not enough balance yet), staff are told once and it
   * retries hourly. PayPal and Wise payouts are written in the ledger as on their way, and checked hourly until they land.
   */
  async sendPayout(c) {
    const p = c.payout;
    if (!this.autoPay(c) || !p.dueSince || p.sending) return null;
    const rail = this.railOf(p);
    const amount = c.stats.balanceCents;
    if (amount < p.minCents) return null;
    const key = `${c.id}-${p.dueSince}`;
    p.sending = true;
    p.tries = (p.tries || 0) + 1;
    try {
      const t = await this.sendByRail(rail, c, amount, key);
      p.sending = false;
      p.lastError = null;
      p.tries = 0;
      if (!this.ledger.some((e) => e.type === 'payout' && e.reference === t.id)) {
        await this.recordPayout(c, t.amount, p.method, t.id, AUTO_BY, `Sent automatically through ${RAIL_LABELS[rail]}`, { rail, pending: t.state !== 'paid', pendingReason: t.reason });
      }
      Promise.resolve(this.hooks.email('payoutSent', { code: c.code, name: c.name, ownerId: c.ownerId, amount: (t.amount / 100).toFixed(2), via: RAIL_LABELS[rail] })).catch(() => {});
      return t;
    } catch (e) {
      p.sending = false;
      p.lastError = String(e.message || e).slice(0, 300);
      p.lastErrorAt = Date.now();
      if (p.failTold !== p.dueSince) {
        p.failTold = p.dueSince;
        this.hooks.notice({
          section: 'people', perm: 'creators.manage', title: 'Automatic creator payout failed',
          text: `${c.name} (${c.code}) is owed ${(amount / 100).toFixed(2)} USD, but ${RAIL_LABELS[rail]} refused it: ${p.lastError}. It retries every hour. To pay it by hand, send it and mark the payout.`,
          link: 'creators',
        });
        this.hooks.activity('billing', 'Tree Host', `the automatic ${RAIL_LABELS[rail]} payout to creator ${c.code} failed: ${p.lastError}`);
      }
      await this.save();
      return null;
    }
  }

  /** Kept for older callers: the Stripe payout is now one of the rails. */
  payStripe(c) { return this.sendPayout(c); }

  /**
   * PayPal and Wise payouts on their way: asks the service how each one is doing. Landed: done. Came back (wrong
   * address, account closed, never claimed): the money goes back on the creator's balance, automatic payouts to that
   * address stop until the creator changes it, and staff are told.
   */
  async checkPendingPayouts() {
    const r = this.hooks.rails || {};
    let changed = false;
    for (const e of this.ledger.filter((x) => x.type === 'payout' && x.pending && x.rail && x.rail !== 'stripe')) {
      const rail = e.rail === 'iban' ? r.wise : r.paypal;
      if (!rail || !rail.ready()) continue;
      let st;
      try { st = await rail.status(e.reference); } catch { continue; } // the service is down: ask again next hour
      if (st.state === 'pending') {
        if ((st.reason || null) !== (e.pendingReason || null)) { e.pendingReason = st.reason || null; changed = true; }
        continue;
      }
      const c = this.byId(e.creatorId);
      e.pending = false;
      e.pendingReason = null;
      changed = true;
      if (st.state === 'paid') { e.settledAt = Date.now(); continue; }
      e.failed = String(st.reason || 'The payout came back').slice(0, 200);
      if (!c) continue;
      const back = -e.amountCents;
      this.ledger.push({
        id: newId('le'), creatorId: c.id, at: Date.now(), type: 'payout_return', amountCents: back,
        balanceAfterCents: c.stats.balanceCents + back, method: e.method, reference: e.reference, ofEntry: e.id,
        by: AUTO_BY, note: e.failed,
      });
      c.stats.balanceCents += back;
      c.stats.paidOutCents -= back;
      if (c.payout && c.payout.method === e.method) c.payout.blocked = e.failed; // don't send it to the same place again
      this.hooks.notice({
        section: 'people', perm: 'creators.manage', title: 'Creator payout came back',
        text: `The ${(back / 100).toFixed(2)} USD ${PAYOUT_METHOD_LABELS[e.method]} payout to ${c.name} (${c.code}) came back: ${e.failed}. It's back on their balance, and automatic payouts wait until they change their payout account.`,
        link: 'creators',
      });
      this.hooks.activity('billing', 'Tree Host', `the ${PAYOUT_METHOD_LABELS[e.method]} payout to creator ${c.code} came back (${e.failed}): ${(back / 100).toFixed(2)} USD back on their balance`);
      Promise.resolve(this.hooks.email('payoutReturned', { code: c.code, name: c.name, ownerId: c.ownerId, amount: (back / 100).toFixed(2), reason: e.failed })).catch(() => {});
      this.checkDue(c);
    }
    if (changed) await this.save();
  }

  /** The payout desk: payouts no service can send by itself. Staff are reminded once a day until they're marked as sent. */
  async remindPayoutDesk(now = Date.now()) {
    let changed = false;
    for (const c of this.creators) {
      const p = c.payout;
      if (!p || !p.dueSince || this.autoPay(c) || c.status !== 'active' || !this.agreed(c)) continue;
      if (now - (p.remindedAt || p.dueSince) < DESK_REMIND) continue;
      p.remindedAt = now;
      changed = true;
      const days = Math.max(1, Math.floor((now - p.dueSince) / DESK_REMIND));
      const late = days >= DESK_DAYS;
      this.hooks.notice({
        section: 'people', perm: 'creators.manage', title: late ? 'Creator payout overdue' : 'Creator payout still due',
        text: `${c.name} (${c.code}) has been owed ${(c.stats.balanceCents / 100).toFixed(2)} USD for ${days} day${days === 1 ? '' : 's'} (${payoutDestination(p, false)}).${late ? ` They were told it comes within ${DESK_DAYS} days.` : ''} Open Creators and press Pay now.`,
        link: 'creators',
      });
    }
    if (changed) await this.save();
  }

  /** The hourly job: due automatic payouts that haven't gone out, payouts on their way, and the payout desk. */
  async retryPayouts() {
    for (const c of this.creators) {
      if (this.autoPay(c) && c.payout.dueSince && !c.payout.sending) await this.sendPayout(c).catch(() => {});
    }
    await this.checkPendingPayouts().catch(() => {});
    await this.remindPayoutDesk().catch(() => {});
  }

  retryStripePayouts() { return this.retryPayouts(); }

  /** Newest-first ledger page for one creator, capped at 500, with a ?before=<entryId> cursor. */
  ledgerFor(code, { before, limit = LEDGER_PAGE } = {}) {
    const c = this.byCode(code);
    if (!c) return null;
    let rows = this.ledger.filter((e) => e.creatorId === c.id).sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
    if (before) {
      const cut = rows.findIndex((e) => e.id === before);
      if (cut >= 0) rows = rows.slice(cut + 1);
    }
    const max = Math.max(1, Math.min(LEDGER_PAGE, Math.round(Number(limit) || LEDGER_PAGE)));
    const page = rows.slice(0, max);
    return {
      creator: { code: c.code, tier: tierFor(c.stats.payingReferrals, this.ladder()).id, balanceCents: c.stats.balanceCents },
      entries: page.map((e) => ({
        id: e.id, at: e.at, type: e.type, amountCents: e.amountCents, balanceAfterCents: e.balanceAfterCents,
        detail: e.type === 'commission' ? {
          subId: e.subId, username: e.username, planName: e.planName,
          priceCents: e.priceCents, discountCents: e.discountCents, percent: e.percent, tierAtPost: e.tierAtPost,
        } : {
          method: e.method, reference: e.reference, by: e.by, note: e.note || undefined, subId: e.subId || undefined,
          ...(e.rail ? { rail: RAIL_LABELS[e.rail] || e.rail } : {}),
          ...(e.pending ? { pending: true, pendingReason: e.pendingReason || undefined } : {}),
          ...(e.failed ? { failed: e.failed } : {}),
          ...(e.ofEntry ? { ofEntry: e.ofEntry } : {}),
        },
      })),
      hasMore: rows.length > page.length,
      cursor: page.length ? page[page.length - 1].id : null,
    };
  }

  /**
   * How many accounts signed up through this creator: the accounts themselves (each keeps the creatorCode it signed up
   * with), so the number is real. Without that hook (tests): the signup counter per ref.
   */
  signupsOf(c) {
    if (this.hooks.signupsFor) return Math.max(0, Math.round(Number(this.hooks.signupsFor(c.code)) || 0));
    const maps = this.hooks.metricsMaps() || {};
    return Math.round(Number((maps.signupRef || {})[c.code]) || 0) || Math.round(Number(c.stats.signups) || 0);
  }

  /** Per-creator funnel: visits through their link (metrics), signups (the accounts), payments/earned from own stats. */
  funnelFor(c) {
    const maps = this.hooks.metricsMaps() || {};
    const pvCode = maps.pvCode || {};
    const code = (c.code || '').toUpperCase();
    return {
      linkPageviews: Math.round(Number(pvCode[code]) || 0),
      signups: this.signupsOf(c),
      firstPayments: c.stats.payingReferrals,
      earnedCents: c.stats.earnedCents,
    };
  }

  /**
   * Recent ledger activity for the creator's own eyes (money amounts included). Only ever
   * returned through me() — the public lookup must never carry a single amount.
   */
  recentFor(c, limit = 5) {
    return this.ledger
      .filter((e) => e.creatorId === c.id)
      .sort((a, b) => b.at - a.at)
      .slice(0, limit)
      .map((e) => ({
        at: e.at,
        amountCents: e.amountCents,
        label: e.type === 'commission' ? `First payment · ${e.planName || 'a plan'}`
          : e.type === 'payout' ? `${e.pending ? 'Payout on its way' : e.failed ? 'Payout (came back)' : 'Payout sent'} (${PAYOUT_METHOD_LABELS[e.method] || e.method})`
            : e.type === 'payout_return' ? `Payout came back: back on your balance (${PAYOUT_METHOD_LABELS[e.method] || e.method})` : 'Commission refunded',
      }));
  }

  // ----- public / staff views -----

  /**
   * Public lookup: NON-SENSITIVE aggregates only. No balance, no paid-out total, no ledger
   * amounts, no earnings of any kind — only the logged-in creator sees money. The code is the
   * only credential here, so unknown AND disabled codes both get the identical
   * { found: false } shape+timing (GAP-1): no existence oracle for a public endpoint.
   */
  lookup(code) {
    const c = this.byCode(code);
    if (!c || c.status !== 'active') return { found: false };
    const tier = tierFor(c.stats.payingReferrals, this.ladder());
    const vp = c.viewerCode ? this.hooks.viewerPromo(c.viewerCode) : null;
    return {
      found: true,
      code: c.code,
      tier: { id: tier.id, label: tier.label, percent: tier.percent },
      stats: {
        signups: this.signupsOf(c),
        payingReferrals: c.stats.payingReferrals,
      },
      viewerCode: vp ? { code: c.viewerCode, percentOff: vp.percentOff, active: !!vp.active } : null,
    };
  }

  /**
   * Full self-service data for the AUTHENTICATED creator (GET /api/creators/me). This is the
   * only public-facing surface that carries money: the server passes the signed-in user's own
   * creatorCode (user.creatorCode), so the earnings are never visible to someone who merely
   * knows the code. An unknown or disabled code (or an account with no creatorCode) gets the
   * identical { found: false } shape — same wording either way in the UI.
   */
  me(code) {
    const c = this.byCode(code);
    if (!c || c.status !== 'active') return { found: false };
    // Before the Creator Agreement is signed, the dashboard is only the agreement: no money, links or payout details.
    if (!this.agreed(c)) {
      return {
        found: true,
        code: c.code,
        agreement: {
          required: true, version: AGREEMENT_VERSION, url: '/creator-agreement',
          previous: c.agreement ? c.agreement.version : null,
          guardian: this.guardianView(c.consent), deadline: this.askedAt(c) + AGREEMENT_DEADLINE,
          // Someone being asked to AGREE AGAIN gets told what moved. Someone agreeing for the first
          // time does not: there is no "what changed" when you have not read any of it yet.
          changes: c.agreement && c.agreement.version === AGREEMENT_CHANGES.previous ? AGREEMENT_CHANGES : null,
        },
      };
    }
    const tier = tierFor(c.stats.payingReferrals, this.ladder());
    const next = this.ladder().filter((t) => t.minPaying > c.stats.payingReferrals).sort((a, b) => a.minPaying - b.minPaying)[0] || null;
    const vp = c.viewerCode ? this.hooks.viewerPromo(c.viewerCode) : null;
    return {
      found: true,
      code: c.code,
      tier: { id: tier.id, label: tier.label, percent: tier.percent },
      stats: {
        signups: this.signupsOf(c),
        payingReferrals: c.stats.payingReferrals,
        balanceCents: c.stats.balanceCents,
        paidOutCents: c.stats.paidOutCents,
        nextTier: next ? next.id : null,
        nextTierAt: next ? next.minPaying : null,
      },
      recent: this.recentFor(c),
      viewerCode: vp ? { code: c.viewerCode, percentOff: vp.percentOff, active: !!vp.active } : null,
      agreement: { required: false, version: AGREEMENT_VERSION, acceptedAt: c.agreement.at },
      payoutHint: payoutHintFor(this.automaticMethods()),
      automaticMethods: this.automaticMethods(), // which payout methods Tree Host sends by itself on this site
      payoutRetired: c.payoutRetired ? 'Gift cards are no longer a payout method. Choose another one to keep getting paid: your balance is safe.' : null,
      // "Connect with Stripe" is offered only when it can actually work.
      stripeConnect: !!(this.hooks.stripe && this.hooks.stripeReady()) && !this.stripeConnectOff(),
      stripeConnectOff: this.stripeConnectOff()
        ? "Stripe payouts aren't available right now - it's something on our side, not yours. Pick another method and you'll be paid the same way. We'll turn it back on."
        : null,
      stripeStarted: !!c.stripeAccount && !(c.payout && c.payout.stripeAccount), // started on Stripe, not finished
      payout: this.payoutView(c, false),
      payoutLimits: { minCents: PAYOUT_MIN.floor, maxCents: PAYOUT_MIN.ceil, defaultCents: PAYOUT_MIN.dflt },
    };
  }

  /** Staff list: rows + totals + the ladder (spec §4). */
  adminList() {
    const ladder = this.ladder();
    const rows = this.creators.map((c) => this.row(c));
    const totals = {
      creators: rows.length,
      signups: rows.reduce((n, r) => n + r.stats.signups, 0),
      payingReferrals: rows.reduce((n, r) => n + r.stats.payingReferrals, 0),
      earnedCents: rows.reduce((n, r) => n + r.stats.earnedCents, 0),
      balanceCents: rows.reduce((n, r) => n + r.stats.balanceCents, 0),
      payoutsDue: rows.filter((r) => r.payout && r.payout.due).length,
    };
    return { creators: rows, totals, tiers: ladder };
  }

  /** One staff row (console table + detail view). */
  row(c) {
    const ladder = this.ladder();
    const tier = tierFor(c.stats.payingReferrals, ladder);
    const next = ladder.filter((t) => t.minPaying > c.stats.payingReferrals).sort((a, b) => a.minPaying - b.minPaying)[0] || null;
    const vp = c.viewerCode ? this.hooks.viewerPromo(c.viewerCode) : null;
    return {
      id: c.id,
      name: c.name,
      handle: c.handle,
      platform: c.platform,
      code: c.code,
      viewerCode: vp ? { code: c.viewerCode, percentOff: vp.percentOff, active: !!vp.active } : null,
      tier: { id: tier.id, label: tier.label, percent: tier.percent },
      bestTier: c.bestTier || tier.id,
      status: c.status,
      note: c.note,
      stats: {
        ...c.stats,
        signups: this.signupsOf(c), // the accounts, not a cached counter
        nextTier: next ? next.id : null,
        nextTierAt: next ? next.minPaying : null,
      },
      funnel: this.funnelFor(c),
      ledgerCount: this.ledger.filter((e) => e.creatorId === c.id).length,
      payout: this.payoutView(c, true),
      agreement: c.agreement ? { ...c.agreement, current: this.agreed(c) } : null,
      agreementStatus: this.agreementStatus(c),
      ownerAge: this.hooks.ageGroupOf ? this.hooks.ageGroupOf(c.ownerId) : null, // 'minor' | 'adult' | 'unknown'
      agreementDeadline: this.agreed(c) ? null : this.askedAt(c) + AGREEMENT_DEADLINE,
      left: c.left,
      guardianPending: c.consent ? { ...this.guardianView(c.consent), email: c.consent.guardian.email } : null, // under 18, waiting for their parent/guardian
      owner: c.ownerId ? (this.hooks.userById(c.ownerId) || {}).username || null : null,
      createdBy: c.createdBy,
      createdAt: c.createdAt,
      disabledAt: c.disabledAt,
    };
  }

  // ----- public application + rate limits -----

  checkRate(keys, max) {
    const now = Date.now();
    for (const key of keys) {
      const recent = (this.attempts.get(key) || []).filter((t) => now - t < RATE_WINDOW);
      this.attempts.set(key, recent);
      if (recent.length >= max) throw httpError(429, 'Too many attempts. Try again in 15 minutes.');
    }
  }

  /** Records a rate-limit attempt (called after checkRate passed, like auth.recordFailure). */
  recordRate(key) {
    const now = Date.now();
    const recent = (this.attempts.get(key) || []).filter((t) => now - t < RATE_WINDOW);
    recent.push(now);
    this.attempts.set(key, recent);
  }

  checkLookupRate(ip) {
    this.checkRate([`lookup:${ip}`], LOOKUP_MAX);
    this.recordRate(`lookup:${ip}`);
  }

  /**
   * Public application. Never creates a creator record — a staff notice + activity entry
   * (and an email when mail is on) are the whole outcome. Message capped at 500 chars (GAP-6).
   */
  async apply({ name, handle, platform, message, email, agree, age, guardian } = {}, ip, origin = '', account = null) {
    this.checkRate([`apply:${ip}`], APPLY_MAX);
    this.recordRate(`apply:${ip}`);
    const nm = stripControls(name).trim().slice(0, 40);
    if (!nm) throw httpError(400, 'Enter your name.');
    // Contact email (required): staff need a way to reach applicants without an account.
    const mail = stripControls(email).trim().toLowerCase();
    if (!mail) throw httpError(400, 'Enter your email address so we can get back to you.');
    if (mail.length > 254 || !APPLY_EMAIL_RE.test(mail)) throw httpError(400, 'That email address does not look right.');
    const msg = stripControls(message).trim().slice(0, 500);
    if (!AGES.includes(age)) throw httpError(400, 'Tell us how old you are.');
    if (age === 'child') throw httpError(400, 'You need to be 13 or older to join the creator program.');
    // 18+: they agree themselves. 13-17: a parent or guardian approves it by email instead (the box can't be ticked).
    const adult = age === 'adult';
    if (adult && agree !== true) throw httpError(400, 'Read and agree to the Creator Agreement to apply.');
    const g = adult ? null : this.cleanGuardian(guardian, mail);
    // The message is optional (the form says so); name + email are what staff need.
    const app = {
      id: newId('app'),
      at: Date.now(),
      name: nm,
      email: mail,
      handle: stripControls(handle).trim().slice(0, 40),
      platform: stripControls(platform).trim().slice(0, 20),
      message: msg,
      // agreed to apply; carried to the creator when accepted. Under 18: set when their parent/guardian approves.
      agreement: adult ? { version: AGREEMENT_VERSION, at: Date.now() } : null,
      minor: !adult,
      // Sent while signed in: that account is the creator's own, linked when staff accept (no username to type).
      accountId: (account && account.id) || null,
      accountUsername: (account && account.username) || undefined,
      reviewed: false,
    };
    if (!adult) app.consent = await this.sendGuardianRequest(g, nm, origin);
    this.applications.push(app);
    await this.save();
    this.hooks.notice({
      section: 'people', perm: 'users.view', title: 'New creator application',
      text: `${nm} (${app.platform || 'unknown platform'}, ${app.handle || 'no handle'}) applied to the creator program.`,
      link: 'creators',
    });
    this.hooks.activity('people', 'Tree Host', `new creator application from ${app.handle || nm} (${app.platform || 'unknown platform'})${adult ? '' : ', under 18: waiting for their parent/guardian'}`);
    Promise.resolve(this.hooks.email('creatorApplication', app)).catch(() => {});
    return { ok: true, guardian: adult ? null : this.guardianView(app.consent) };
  }

  /**
   * Suggests a code for an application: handle or name, sanitized to the creator-code rules
   * ([A-Z0-9-], 3-32). Junk that sanitizes below 3 chars (or to nothing) gets 'CREATOR'.
   * Suggestion only — create() still validates it (reserved words, collisions).
   */
  suggestCode(app) {
    const fromHandle = cleanCode(app.handle || '').slice(0, 32);
    const fromName = cleanCode(app.name || '').slice(0, 32);
    const raw = fromHandle.length >= 3 ? fromHandle : fromName;
    return raw.length >= 3 ? raw : 'CREATOR';
  }

  /** Staff view: pending first (newest first), then reviewed (newest decision first). */
  applicationsList() {
    const byNewest = (a, b) => b.at - a.at || (a.id < b.id ? 1 : -1);
    const appRow = (a) => ({
      id: a.id, at: a.at, name: a.name, email: a.email || null, handle: a.handle, platform: a.platform, message: a.message,
      reviewed: !!a.reviewed,
      // The Creator Agreement: agreed when applying (18+), or under 18 and waiting for / approved by a parent or guardian.
      minor: !!a.minor,
      agreed: !!(a.agreement && a.agreement.version === AGREEMENT_VERSION),
      guardian: a.consent ? { ...this.guardianView(a.consent), email: a.consent.guardian.email } : a.agreement && a.agreement.guardian ? { name: a.agreement.guardian.name, email: a.agreement.guardian.email, relationship: RELATIONSHIPS[a.agreement.guardian.relationship], approvedAt: a.agreement.at } : null,
      guardianDeclined: a.consentDeclined || null,
      agreementVersion: a.agreement ? a.agreement.version : null,
      agreementAt: a.agreement ? a.agreement.at : null,
      appliedAs: a.accountUsername || null, // signed in when applying: linked on Accept
      notifiedGuardian: !!a.notifiedGuardian,
      ...(a.reviewed ? {
        accepted: !!a.accepted, reason: a.reason || null, by: a.by || null, decidedAt: a.decidedAt || null,
        creatorCode: a.creatorCode || null, accountUsername: a.accountUsername || null,
        notifiedEmail: !!a.notifiedEmail, notifiedInbox: !!a.notifiedInbox,
      } : { suggestedCode: this.suggestCode(a) }),
    });
    return {
      pending: this.applications.filter((a) => !a.reviewed).sort(byNewest).map(appRow),
      reviewed: this.applications.filter((a) => a.reviewed).sort(byNewest).map(appRow),
    };
  }

  /**
   * Accepts or denies an application. Accept creates the creator (staff code override or the
   * suggested one, with a -2, -3… suffix on a collision), optionally attaches an existing
   * account (server.js does the account lookup + save through hooks, the same field-setting
   * path as the TASK-018 attach route), and hands back everything the caller needs to notify
   * the applicant. The application is marked reviewed either way.
   */
  async review(id, { accept, reason, code, accountEmail, accountUsername } = {}, by) {
    const app = this.applications.find((a) => a.id === id);
    if (!app) throw httpError(404, 'Application not found');
    if (app.reviewed) throw httpError(409, 'That application was already reviewed.');
    if (accept === undefined) throw httpError(400, 'Decide the application: accept or deny it.');
    const reasonText = stripControls(reason).trim().slice(0, 500);
    const out = { id: app.id, application: app };
    // Under 18: their parent or guardian is told the decision too (approved already, or still waiting for them).
    const g = (app.agreement && app.agreement.guardian) || (app.consent && app.consent.guardian) || null;
    if (app.minor && g) out.guardian = { name: g.name, email: g.email, relationship: RELATIONSHIPS[g.relationship] || 'parent', approved: !!(app.agreement && app.agreement.guardian) };

    if (accept) {
      // The account is resolved BEFORE the creator is created, so a bad attach (unknown
      // username/email) leaves nothing behind: no creator, no review, nothing to clean up.
      const login = String(accountUsername || accountEmail || '').trim();
      const account = login ? (this.hooks.findAccount ? this.hooks.findAccount(login) : null)
        : app.accountId ? this.hooks.userById(app.accountId) : null; // applied while signed in
      if (login && !account) throw httpError(404, `No Tree Host account matches ${login}.`);
      // The code: staff override, else the suggested one. Collisions get a numeric suffix so an
      // application can always be accepted without staff renaming things by hand first. A staff
      // override must be typed exactly as stored (like create()); the auto-suggestion is allowed
      // to be the sanitized form of the handle/name.
      const override = code !== undefined && code !== null && String(code).trim() !== '';
      let chosen = cleanCode(override ? code : this.suggestCode(app));
      if (!CODE_RE.test(chosen)) throw httpError(400, 'Creator codes need 3-32 letters, numbers or dashes.');
      if (override && String(code).trim().toUpperCase() !== chosen) throw httpError(400, 'Creator codes can only use letters, numbers and dashes.');
      for (let n = 2; this.byCode(chosen) || this.hooks.promoExists(chosen) || RESERVED_CODES.includes(chosen.toLowerCase()); n++) {
        const stem = chosen.replace(/-\d+$/, '');
        const suffix = String(n);
        if (stem.length + 1 + suffix.length > 32) throw httpError(409, `The code ${chosen} is taken and no suffix fits. Pick another.`);
        chosen = `${stem}-${suffix}`;
      }
      const created = await this.create({
        name: app.name, handle: app.handle, platform: app.platform, code: chosen, note: `from application ${app.id}`,
      }, by);
      app.creatorCode = created.code;
      out.creator = created;
      if (app.agreement && app.agreement.version === AGREEMENT_VERSION) {
        this.byCode(created.code).agreement = app.agreement.via === 'guardian'
          ? { ...app.agreement }
          : { version: app.agreement.version, at: app.agreement.at, name: app.name, userId: null, via: 'application' };
      } else if (app.consent) {
        this.byCode(created.code).consent = app.consent; // the parent/guardian's link now signs for the creator
        app.consent = null;
      }

      // Account attach: the same field-setting path as the TASK-018 attach route — the account
      // was resolved above; setting the fields + save is the whole attach.
      if (account) {
        const prev = account.creatorCode || null;
        account.creatorCode = created.code;
        account.creatorId = created.id;
        const own = this.byCode(created.code);
        if (own && !this.ownedBy(account.id)) own.ownerId = account.id; // saved with the review below
        await this.hooks.saveAccount();
        app.accountUsername = account.username;
        // A customer account becomes a creator account (the badge, the perks): YouTuber, Streamer, TikToker or Creator.
        await Promise.resolve(this.hooks.setCreatorRole(account, app.platform)).catch(() => {});
        out.account = { username: account.username, email: account.email || null, creatorCode: created.code, was: prev };
      }
    }

    app.reviewed = true;
    if (!accept) app.consent = null; // denied: the parent's approval link (if any) stops working
    app.accepted = !!accept;
    app.reason = reasonText;
    app.by = by || null;
    app.decidedAt = Date.now();
    await this.save();
    this.hooks.activity('people', by || 'Tree Host', `${accept ? 'accepted' : 'denied'} the creator application from ${app.handle || app.name}${out.creator ? ` (code ${out.creator.code})` : ''}${reasonText ? `: ${reasonText}` : ''}`);
    return out;
  }

  /** Notification outcome, recorded on the application after the caller did (or skipped) it. */
  async markNotified(id, { email = false, inbox = false, guardian = false } = {}) {
    const app = this.applications.find((a) => a.id === id);
    if (!app) throw httpError(404, 'Application not found');
    app.notifiedEmail = !!email;
    app.notifiedInbox = !!inbox;
    app.notifiedGuardian = !!guardian;
    await this.save();
    return app;
  }
}

module.exports = { NO_COMMISSION_PLANS, AGREEMENT_VERSION, AGREEMENT_CHANGES, AGREEMENT_DEADLINE, AGES, CONNECT_RETRY_HOURS, Creators, TIER_LADDER, tierFor, RESERVED_CODES, PAYOUT_METHODS, payoutHintFor, payLink, ibanValid, cleanPayout };
