'use strict';
// Account data requests: a customer asks for a copy of their data (GDPR-style export, delivered as
// a PDF by staff within 14 days) or asks for their account to be deleted (staff approve, then the
// normal deletion path runs). Requests live here; the PDF itself is built by account-export.js and
// the deletion by the existing moderation action flow in server.js.
//
// One open request per person per kind: asking twice just returns the one already waiting, so a
// double-click or a refresh can't stack duplicates in the staff queue.

const crypto = require('crypto');
const store = require('./store');

const DAY = 86400000;
const WINDOW_DAYS = 14; // how long staff have to answer before the request is late
// mfa: someone stuck at the two-factor step of signing in asks for it to be turned off (filed from the sign-in
// page, since they can't get in to open a support chat). They are locked out, so it is due much sooner.
const KINDS = { export: 'Data export', delete: 'Account deletion', mfa: 'Two-factor reset' };
const WINDOWS = { mfa: 2 };
const NOTICE = {
  export: { title: 'Data export request', asked: 'a copy of their data' },
  delete: { title: 'Account deletion request', asked: 'their account to be deleted' },
  mfa: { title: 'Two-factor reset request', asked: 'two-factor sign-in to be turned off (they can\'t sign in)' },
};
const oneLine = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const OPEN = 'pending';
const DONE = ['fulfilled', 'declined', 'cancelled'];

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });

class AccountRequests {
  constructor() {
    this.requests = new Map(); // id -> request
    this.hooks = { userById: () => null, notice: () => {}, discord: () => {} };
  }

  async init() {
    const d = (await store.load('account-requests')) || {};
    const list = Array.isArray(d.requests) ? d.requests : Object.values(d.requests || {});
    this.requests = new Map(list.map((r) => [r.id, r]));
    return this;
  }

  save() {
    store.save('account-requests', { requests: [...this.requests.values()] }).catch(() => {});
  }

  get(id) {
    return this.requests.get(String(id || '')) || null;
  }

  /** The shape the customer sees: no staff internals. */
  view(r) {
    return {
      id: r.id,
      kind: r.kind,
      kindLabel: KINDS[r.kind] || r.kind,
      status: r.status,
      createdAt: r.createdAt,
      dueAt: r.dueAt,
      handledAt: r.handledBy ? r.handledAt : null,
    };
  }

  /** Everything this account has asked for, newest first. */
  forUser(userId) {
    return [...this.requests.values()]
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => this.view(r));
  }

  /** The request staff are looking at: pending ones first, then the recent history. */
  list() {
    return [...this.requests.values()]
      .sort((a, b) => (a.status === OPEN ? 0 : 1) - (b.status === OPEN ? 0 : 1) || b.createdAt - a.createdAt)
      .map((r) => ({
        ...this.view(r),
        userId: r.userId,
        username: r.username,
        email: r.email,
        handledByName: r.handledByName || '',
        note: r.note || '',
        contact: r.contact || '',
        message: r.message || '',
        daysLeft: r.status === OPEN ? Math.ceil((r.dueAt - Date.now()) / DAY) : null,
        user: this.hooks.userById(r.userId) ? { id: r.userId, username: r.username, exists: true } : { id: r.userId, username: r.username, exists: false },
      }));
  }

  open(userId, kind) {
    return [...this.requests.values()].find((r) => r.userId === userId && r.kind === kind && r.status === OPEN) || null;
  }

  /**
   * Files a request. Asking again while one is open returns that one (idempotent), so the UI can
   * just call this on every click. `kind` is 'export', 'delete' or 'mfa'.
   * extra (mfa): { contact, message } - how to reach them and what happened, both typed by the person asking.
   */
  create(user, kind, extra = {}) {
    if (!KINDS[kind]) throw httpError(400, 'Unknown request type.');
    const existing = this.open(user.id, kind);
    if (existing) return { request: this.view(existing), already: true };
    const now = Date.now();
    const r = {
      id: crypto.randomBytes(6).toString('hex'),
      kind,
      userId: user.id,
      username: user.username,
      email: user.email || '',
      status: OPEN,
      createdAt: now,
      dueAt: now + (WINDOWS[kind] || WINDOW_DAYS) * DAY,
      ...(extra.contact ? { contact: oneLine(extra.contact, 120) } : {}),
      ...(extra.message ? { message: oneLine(extra.message, 500) } : {}),
    };
    this.requests.set(r.id, r);
    this.save();
    this.hooks.notice({
      section: 'requests',
      perm: 'users.view',
      title: NOTICE[kind].title,
      who: user.username,
      text: `${user.username} asked for ${NOTICE[kind].asked}. Due ${new Date(r.dueAt).toLocaleDateString()}.`,
      link: 'requests',
    });
    this.hooks.discord(kind, r, user);
    return { request: this.view(r), already: false };
  }

  /** The customer takes back a request that is still waiting. */
  cancel(user, id) {
    const r = this.get(id);
    if (!r || r.userId !== user.id) throw httpError(404, 'Request not found.');
    if (r.status !== OPEN) throw httpError(400, 'That request was already handled.');
    r.status = 'cancelled';
    r.handledAt = Date.now();
    r.handledBy = user.id;
    r.handledByName = user.username;
    this.save();
    return this.view(r);
  }

  /** Staff close a request out: fulfilled (data sent / account deleted), declined, or cancelled. */
  resolve(id, status, by, note = '') {
    const r = this.get(id);
    if (!r) throw httpError(404, 'Request not found.');
    if (r.status !== OPEN) throw httpError(400, 'That request was already handled.');
    if (!['fulfilled', 'declined', 'cancelled'].includes(status)) throw httpError(400, 'Pick fulfilled, declined or cancelled.');
    r.status = status;
    r.handledAt = Date.now();
    r.handledBy = by ? by.id : null;
    r.handledByName = by ? by.username : '';
    if (note) r.note = String(note).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300);
    this.save();
    return this.view(r);
  }
}

module.exports = { AccountRequests, KINDS, OPEN, WINDOW_DAYS, NOTICE };
