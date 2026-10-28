'use strict';
// Creator events: the catalog of events Tree Host runs for creators (SMP seasons, build battles,
// collab weeks) plus who has claimed a spot. Spots are capped server-side — the number on the
// invite page is the real number, not a marketing figure.
//
// Stored as one `creator-events` document: { events: { <eventId>: { spots: { <userId>: {...} } } } }.
// Spots are keyed by user id (usernames change); the username is kept for display only.

const store = require('./store');

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });

/**
 * The events themselves are defined here, not in the database: adding one is a code change so the
 * wording and rules are reviewed like any other public promise. `spots` in the doc is the RSVP list.
 */
const EVENTS = [
  {
    id: 'creator-smp-1',
    slug: 'creator-smp',
    title: 'First Tree Host Creator SMP',
    date: '2026-12-10',
    dateLabel: 'December 10, 2026',
    cap: 20,
    tag: 'SMP',
    summary: 'The first SMP built just for Tree Host creators. Twenty spots, one shared world, and a rule that keeps it honest: while you are online, you are live or recording.',
    rules: [
      'Only 20 spots — first come, first served.',
      'While you are online in the SMP you must be live or recording. No silent AFK farming.',
      'Tree Host creators are welcome to join, and to invite other creators to join the program.',
      'Tree Host provides the server and the world. You provide the content.',
      'Anything you film can be featured on Tree Host channels and socials.',
    ],
    link: '/creator-smp.html',
  },
];

class CreatorEvents {
  constructor({ log = () => {} } = {}) {
    this.log = log;
    this.doc = { events: {} };
    this.ready = this.load();
  }

  async load() {
    const d = (await store.load('creator-events').catch(() => null)) || {};
    this.doc = { events: d.events && typeof d.events === 'object' ? d.events : {} };
  }

  save() {
    return store.save('creator-events', this.doc).catch((e) => this.log(`[creator-events] save failed: ${e.message}`));
  }

  _spots(eventId) {
    const e = (this.doc.events[eventId] = this.doc.events[eventId] || { spots: {} });
    e.spots = e.spots && typeof e.spots === 'object' ? e.spots : {};
    return e.spots;
  }

  _public(e, user) {
    const spots = this._spots(e.id);
    const taken = Object.keys(spots).length;
    // Claim order = spot number: sorted by when each spot was taken, 1-based.
    const order = Object.entries(spots).sort((a, b) => (a[1].at || 0) - (b[1].at || 0));
    const mine = user ? spots[user.id] : null;
    const n = mine ? order.findIndex(([uid]) => uid === user.id) + 1 : 0;
    return {
      id: e.id, slug: e.slug, title: e.title, date: e.date, dateLabel: e.dateLabel,
      cap: e.cap, tag: e.tag, summary: e.summary, rules: e.rules, link: e.link,
      spotsTaken: taken, spotsLeft: Math.max(0, e.cap - taken),
      joined: !!mine,
      spot: mine ? { at: mine.at, n: n > 0 ? n : null } : null,
      // The line, in claim order: who is joining (display name only — mc name, else username).
      claimants: order.map(([uid, s], i) => ({ n: i + 1, name: s.mc || s.u || 'Creator' })),
    };
  }

  /** Every event with live spot counts and whether this user holds a spot. */
  listFor(user) {
    return EVENTS.map((e) => this._public(e, user));
  }

  _event(idOrSlug) {
    return EVENTS.find((e) => e.id === idOrSlug || e.slug === idOrSlug) || null;
  }

  join(idOrSlug, user) {
    const e = this._event(idOrSlug);
    if (!e) throw httpError(404, 'No such event.');
    const spots = this._spots(e.id);
    if (spots[user.id]) return this._public(e, user); // already in: idempotent
    if (Object.keys(spots).length >= e.cap) {
      throw httpError(409, `${e.title} is full — all ${e.cap} spots are taken.`, 'EVENT_FULL');
    }
    spots[user.id] = {
      u: String(user.username || '').slice(0, 40),
      mc: String(user.mcName || '').slice(0, 32) || null,
      role: String(user.role || '').slice(0, 30),
      at: Date.now(),
    };
    this.save();
    return this._public(e, user);
  }

  leave(idOrSlug, user) {
    const e = this._event(idOrSlug);
    if (!e) throw httpError(404, 'No such event.');
    const spots = this._spots(e.id);
    if (spots[user.id]) {
      delete spots[user.id];
      this.save();
    }
    return this._public(e, user);
  }

  /** Staff view: who holds each spot (names only — no emails). */
  adminList() {
    return EVENTS.map((e) => ({
      ...this._public(e, null),
      spotsList: Object.entries(this._spots(e.id)).map(([uid, s]) => ({ userId: uid, ...s })),
    }));
  }
}

module.exports = { CreatorEvents, EVENTS };
