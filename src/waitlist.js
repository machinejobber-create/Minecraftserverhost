'use strict';
// The pre-launch waitlist: people leave their name, email and Minecraft name and get a place in
// line. Two things move you up: friends who join through your link (referrals), and the paid
// skip (one payment jumps you ahead of everyone who hasn't paid). The queue is just a score —
// referrals count ten points each, the paid skip counts a hundred — sorted high to low, oldest
// first on ties. Kept in store.js like the rest of the business data.
const store = require('./store');
const crypto = require('crypto');

const REF_POINTS = 10;    // each friend who joins through your link
const PAID_POINTS = 100;  // the paid skip, once
const CREATOR_POINTS = 50; // creator-program accounts: priority over regular signups
const SKIP_CENTS = Number(process.env.TREEHOST_WAITLIST_SKIP_CENTS) || 1000; // $10

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const emailOk = (e) => /^[^\s@<>]{1,64}@[^\s@<>]{1,190}\.[^\s@<>]{2,}$/.test(String(e || ''));
const newCode = (taken) => {
  for (;;) {
    const c = crypto.randomBytes(4).toString('hex');
    if (!taken.has(c)) return c;
  }
};

class Waitlist {
  constructor() {
    this.entries = [];
    // Injected by server.js: userFor(email) -> the account with that email (or null), and
    // creatorFor(entry) -> whether that account is in the creator program. Both sync.
    this.userFor = null;
    this.creatorFor = null;
  }

  async init() {
    const d = (await store.load('waitlist')) || {};
    this.entries = Array.isArray(d.entries) ? d.entries : [];
  }

  async save() {
    await store.save('waitlist', { entries: this.entries });
  }

  byId(id) {
    return this.entries.find((e) => e.id === id) || null;
  }

  byEmail(email) {
    const e = String(email || '').trim().toLowerCase();
    return this.entries.find((x) => x.email === e) || null;
  }

  byCode(code) {
    return this.entries.find((x) => x.code === String(code || '').toLowerCase()) || null;
  }

  /** Queue order: highest score first, oldest entry first on ties. */
  sorted() {
    const score = (e) => (e.paid ? PAID_POINTS : 0) + (e.refs || 0) * REF_POINTS + (this.isCreator(e) ? CREATOR_POINTS : 0);
    return [...this.entries].sort((a, b) => score(b) - score(a) || a.createdAt - b.createdAt);
  }

  /** Is this entry's linked account part of the creator program? (server.js injects creatorFor.) */
  isCreator(entry) {
    return !!(entry && entry.userId && this.creatorFor && this.creatorFor(entry));
  }

  /**
   * Attach the entry to the Tree Host account with the same email, if there is one. Mutates the
   * entry and returns true when it linked — the caller saves. Runs on every join and place lookup,
   * so an account created after joining still gets attached the next time they check their place.
   */
  attach(entry) {
    if (!entry || entry.userId || !this.userFor) return false;
    const user = this.userFor(entry.email);
    if (!user || !user.id) return false;
    entry.userId = user.id;
    entry.username = user.username || '';
    return true;
  }

  /** Link every unlinked entry to an account (once at startup, after auth loads). Returns how many linked. */
  attachAll() {
    let linked = 0;
    for (const e of this.entries) if (this.attach(e)) linked++;
    return linked;
  }

  positionOf(entry) {
    const i = this.sorted().findIndex((e) => e.id === entry.id);
    return i < 0 ? null : i + 1;
  }

  view(entry) {
    return {
      position: this.positionOf(entry),
      total: this.entries.length,
      refs: entry.refs || 0,
      paid: !!entry.paid,
      creator: this.isCreator(entry),
      code: entry.code,
      skipCents: SKIP_CENTS,
    };
  }

  /**
   * Join the list (or get your existing place back). `ref` is a friend's code from their share
   * link: joining through it counts as one referral for them. Returns { entry, view, joined }.
   */
  async join({ name, email, mcName, ref } = {}) {
    const em = String(email || '').trim().toLowerCase();
    if (!emailOk(em)) throw Object.assign(new Error('Enter your email address.'), { status: 400 });
    const nm = clean(name, 60);
    if (nm.length < 2) throw Object.assign(new Error('Enter your name.'), { status: 400 });
    const mc = clean(mcName, 16);
    const existing = this.byEmail(em);
    if (existing) {
      // Fill in blanks they left before; never move their place.
      if (!existing.mcName && mc) existing.mcName = mc;
      if (!existing.name || existing.name === 'Friend') existing.name = nm;
      this.attach(existing);
      await this.save();
      return { entry: existing, view: this.view(existing), joined: false };
    }
    const taken = new Set(this.entries.map((e) => e.code));
    const entry = {
      id: crypto.randomBytes(6).toString('hex'),
      name: nm,
      email: em,
      mcName: mc,
      code: newCode(taken),
      refs: 0,
      referredBy: null,
      paid: false,
      paidAt: null,
      createdAt: Date.now(),
    };
    this.attach(entry);
    const referrer = ref ? this.byCode(ref) : null;
    if (referrer && referrer.id !== entry.id) {
      entry.referredBy = referrer.id;
      referrer.refs = (referrer.refs || 0) + 1;
    }
    this.entries.push(entry);
    await this.save();
    return { entry, view: this.view(entry), joined: true };
  }

  async markPaid(entry) {
    if (entry.paid) return false;
    entry.paid = true;
    entry.paidAt = Date.now();
    await this.save();
    return true;
  }

  stats() {
    return { count: this.entries.length, paid: this.entries.filter((e) => e.paid).length };
  }

  /** Public "who's in line" strip: newest joiners, names and Minecraft names only — never emails. */
  recent(limit = 12) {
    return [...this.entries]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map((e) => ({ name: e.name, mcName: e.mcName || '', creator: this.isCreator(e), at: e.createdAt }));
  }

  /** Staff: take someone off the list entirely. Their place, referrals and paid flag go with them. */
  async remove(id) {
    const i = this.entries.findIndex((e) => e.id === id);
    if (i < 0) return null;
    const [e] = this.entries.splice(i, 1);
    await this.save();
    return e;
  }

  /** Staff view: the whole queue in order, with contact details. */
  list() {
    const byId = new Map(this.entries.map((e) => [e.id, e]));
    return this.sorted().map((e, i) => ({
      position: i + 1,
      id: e.id,
      name: e.name,
      email: e.email,
      mcName: e.mcName || '',
      refs: e.refs || 0,
      referredBy: e.referredBy || null,
      invitedBy: e.referredBy ? ((byId.get(e.referredBy) || {}).name || '') : '',
      paid: !!e.paid,
      userId: e.userId || null,
      username: e.username || '',
      creator: this.isCreator(e),
      createdAt: e.createdAt,
    }));
  }
}

module.exports = { Waitlist, SKIP_CENTS, REF_POINTS, PAID_POINTS, CREATOR_POINTS };
