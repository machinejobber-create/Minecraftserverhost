'use strict';
// Staff hours: staff check in when they start working and check out when they stop, with a note on what they did.
// Staff Console → Hours shows your own hours and who's on now; people with hours.manage see everyone's, correct
// mistakes (every correction is recorded on the shift) and export a CSV. A shift left open for MAX_HOURS is closed
// by itself and flagged, so a forgotten check-out doesn't count a whole night. Stored like the rest of the business
// data (store.js), keyed by shift id.

const crypto = require('crypto');
const store = require('./store');
const hook = require('./discord-embed');

const MAX_HOURS = 12;
const httpError = (status, message) => Object.assign(new Error(message), { status });
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
/** A note someone has to write: a dot or a space doesn't count. */
const requiredNote = (note, max, message) => {
  const text = clean(note, max);
  if (text.length < 3) throw httpError(400, message);
  return text;
};
const toTime = (v) => {
  const t = typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(t) ? t : NaN;
};

class Shifts {
  constructor() {
    this.shifts = [];
    this.timer = null;
    // Wired by server.js. notice: a staff notice when a shift is closed by itself. changed: tells Discord about a
    // check-in or check-out. Neither may ever stop someone checking in.
    this.hooks = { notice: () => {}, changed: () => {} };
  }

  async init() {
    const d = (await store.load('staff-shifts')) || {};
    this.shifts = Object.values(d).filter((s) => s && s.id).map((s) => ({ ...s, edits: Object.values(s.edits || {}) })).sort((a, b) => a.start - b.start);
    return this;
  }

  save() {
    // Within 1.5 s of the first change, not pushed back by later ones.
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      store.save('staff-shifts', Object.fromEntries(this.shifts.map((s) => [s.id, s]))).catch(() => {});
    }, 1500);
  }

  openFor(userId) {
    return this.shifts.find((s) => s.userId === userId && !s.end) || null;
  }

  checkIn(user, note) {
    if (this.openFor(user.id)) throw httpError(409, "You're already checked in. Check out first.");
    const startNote = requiredNote(note, 300, "Say what you're working on before you check in.");
    const s = {
      id: crypto.randomBytes(6).toString('hex'),
      userId: user.id,
      username: user.username,
      role: user.role,
      start: Date.now(),
      end: null,
      startNote,
      endNote: '',
      auto: false,
      edits: [],
    };
    this.shifts.push(s);
    this.save();
    this.hooks.changed(s, 'in');
    return s;
  }

  checkOut(user, note) {
    const s = this.openFor(user.id);
    if (!s) throw httpError(409, "You aren't checked in.");
    const endNote = requiredNote(note, 1000, 'Say what you did before you check out.');
    s.end = Date.now();
    s.endNote = endNote;
    this.save();
    this.hooks.changed(s, 'out');
    return s;
  }

  /** Closes shifts left open for MAX_HOURS at the MAX_HOURS mark and flags them. Returns the ones it closed. */
  autoClose(now = Date.now()) {
    const closed = [];
    for (const s of this.shifts) {
      if (s.end || now - s.start < MAX_HOURS * 3600000) continue;
      s.end = s.start + MAX_HOURS * 3600000;
      s.auto = true;
      s.endNote = s.endNote || `Not checked out: closed by itself after ${MAX_HOURS} hours.`;
      closed.push(s);
    }
    if (closed.length) {
      this.save();
      for (const s of closed) {
        this.hooks.notice({
          section: 'hours', perm: 'hours.manage', title: 'Shift closed by itself',
          text: `${s.username} didn't check out, so their shift was closed after ${MAX_HOURS} hours. Check and correct it in Hours.`,
        });
        this.hooks.changed(s, 'auto');
      }
    }
    return closed;
  }

  /** Shifts overlapping [from, to), newest first, optionally for one person. */
  list({ from = 0, to = Infinity, userId = null } = {}) {
    const now = Date.now();
    return this.shifts
      .filter((s) => (!userId || s.userId === userId) && s.start < to && (s.end || now) > from)
      .sort((a, b) => b.start - a.start);
  }

  /** Time a shift counts for inside [from, to) (open shifts count up to now). */
  static msIn(s, from = 0, to = Infinity, now = Date.now()) {
    const end = Math.min(s.end || now, to, now);
    return Math.max(0, end - Math.max(s.start, from));
  }

  /** Hours per person in [from, to). */
  totals({ from = 0, to = Infinity } = {}) {
    const by = new Map();
    for (const s of this.list({ from, to })) {
      const p = by.get(s.userId) || { userId: s.userId, username: s.username, role: s.role, ms: 0, shifts: 0, open: false, auto: 0 };
      p.ms += Shifts.msIn(s, from, to);
      p.shifts += 1;
      if (!s.end) p.open = true;
      if (s.auto) p.auto += 1;
      by.set(s.userId, p);
    }
    return [...by.values()].sort((a, b) => b.ms - a.ms);
  }

  /** Who is checked in right now. */
  onNow() {
    return this.shifts.filter((s) => !s.end).map((s) => ({ username: s.username, role: s.role, since: s.start, note: s.startNote }));
  }

  // ----- corrections (hours.manage) -----

  validRange(start, end) {
    if (!Number.isFinite(start)) throw httpError(400, 'Enter when the shift started.');
    if (end !== null && !Number.isFinite(end)) throw httpError(400, 'Enter when the shift ended.');
    if (start > Date.now() + 60000) throw httpError(400, "A shift can't start in the future.");
    if (end !== null && end <= start) throw httpError(400, 'The end has to be after the start.');
    if (end !== null && end - start > 24 * 3600000) throw httpError(400, 'One shift can be 24 hours at most. Add two shifts instead.');
  }

  /** Changes a shift's times or notes; the change and who made it are kept on the shift. */
  edit(id, patch, by) {
    const s = this.shifts.find((x) => x.id === id);
    if (!s) throw httpError(404, 'Shift not found.');
    const start = patch.start !== undefined ? toTime(patch.start) : s.start;
    const end = patch.end !== undefined ? (patch.end === null || patch.end === '' ? null : toTime(patch.end)) : s.end;
    this.validRange(start, end);
    if (end === null && s.end !== null && this.openFor(s.userId)) throw httpError(409, `${s.username} already has an open shift.`);
    const reason = clean(patch.reason, 300);
    if (!reason) throw httpError(400, 'Say why you are changing it (it is kept with the shift).');
    const before = { start: s.start, end: s.end };
    s.start = start;
    s.end = end;
    if (patch.endNote !== undefined) s.endNote = clean(patch.endNote, 1000);
    if (end !== null) s.auto = false;
    s.edits.push({ at: Date.now(), by, reason, before, after: { start, end } });
    this.save();
    return s;
  }

  /** A shift someone forgot to check in for, added afterwards. */
  addManual(user, { start, end, endNote, reason }, by) {
    const st = toTime(start);
    const en = toTime(end);
    this.validRange(st, en);
    const why = clean(reason, 300);
    if (!why) throw httpError(400, 'Say why you are adding it (it is kept with the shift).');
    const s = {
      id: crypto.randomBytes(6).toString('hex'),
      userId: user.id,
      username: user.username,
      role: user.role,
      start: st,
      end: en,
      startNote: '',
      endNote: clean(endNote, 1000),
      auto: false,
      edits: [{ at: Date.now(), by, reason: `Added afterwards: ${why}`, before: null, after: { start: st, end: en } }],
    };
    this.shifts.push(s);
    this.shifts.sort((a, b) => a.start - b.start);
    this.save();
    return s;
  }

  remove(id) {
    const s = this.shifts.find((x) => x.id === id);
    if (!s) throw httpError(404, 'Shift not found.');
    this.shifts = this.shifts.filter((x) => x !== s);
    this.save();
    return s;
  }

  /** CSV of the shifts in a range (times in UTC, ISO 8601; hours to two decimals). */
  csv(range) {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const iso = (t) => (t ? new Date(t).toISOString() : '');
    const ROLE = { owner: 'Owner', admin: 'Admin', developer: 'Developer', security: 'Security', staff: 'Support' };
    const rows = this.list(range).slice().reverse().map((s) => [
      s.username, ROLE[s.role] || s.role, iso(s.start), iso(s.end), (Shifts.msIn(s, range.from, range.to) / 3600000).toFixed(2),
      s.end ? (s.auto ? 'closed by itself' : 'done') : 'open', s.startNote, s.endNote, s.edits.length ? `${s.edits.length} correction(s)` : '',
    ].map(q).join(','));
    return ['Name,Role,Start (UTC),End (UTC),Hours,Status,Check-in note,What they did,Corrections', ...rows].join('\n');
  }
}

/** "2 h 05 m" */
function duration(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} m`;
}

// So a name like some_name_here shows as written, not in italics.
const plainName = (name) => String(name || '').replace(/([\\*_~`|>])/g, '\\$1');
// Discord shows these in each reader's own time zone: "2:30 PM" and "5 minutes ago".
const clock = (t) => `<t:${Math.floor(t / 1000)}:t>`;
const clockAgo = (t) => `${clock(t)} (<t:${Math.floor(t / 1000)}:R>)`;

/**
 * The Discord message for a check-in, a check-out, or a shift closed by itself. Names and notes are the staff member's
 * own text, so allowed_mentions turns off every ping: nobody can reach @everyone through a note.
 * Extras, all optional: roleLabel, onNow (staff checked in now), weekMs (their last 7 days), headUrl, logoUrl.
 */
function discordMessage(s, kind, { roleLabel = s.role, onNow = null, weekMs = null, headUrl = '', logoUrl = '' } = {}) {
  // Shift notes are free text a staff member typed, and the username comes from an account. Both
  // go out through the shared escaper now, so a note containing @here cannot ping the server it is
  // reported into - the same guard every other Tree Host webhook gets.
  // Escape the parts somebody typed, once, and add our own markdown around them afterwards -
  // escaping a value we had already wrapped in ** would show the reader the backslashes.
  const f = hook.field;
  const name = plainName(s.username);
  const who = [f('👤 Staff member', `**${name}**`, true), f('🏷️ Role', roleLabel, true)];
  const stats = [
    ...(onNow === null ? [] : [f('👥 Staff on now', String(onNow), true)]),
    ...(weekMs === null ? [] : [f('📊 Last 7 days', duration(weekMs), true)]),
  ];
  const shapes = {
    in: {
      title: `🟢 ${s.username} checked in`,
      color: 'green',
      fields: [...who, f('🕒 Started', clockAgo(s.start), true), f('📝 Working on', s.startNote), ...stats],
    },
    out: {
      title: `🔴 ${s.username} checked out`,
      color: 'red',
      fields: [
        ...who,
        f('⏱️ Time worked', `**${duration(s.end - s.start)}**`, true),
        f('🕒 Started', clock(s.start), true),
        f('🏁 Finished', clockAgo(s.end), true),
        f('📝 Was working on', s.startNote),
        f('✅ What they did', s.endNote),
        ...stats,
      ],
    },
    auto: {
      title: `⚠️ ${s.username} didn't check out`,
      color: 'amber',
      description: `Their shift closed by itself after ${MAX_HOURS} hours. An Admin needs to correct it in Hours.`,
      fields: [
        ...who,
        f('⏱️ Time counted', `**${duration(s.end - s.start)}**`, true),
        f('🕒 Started', clock(s.start), true),
        f('📝 Was working on', s.startNote),
        ...stats,
      ],
    },
  };
  return hook.message(hook.embed({
    author: 'Tree Host staff hours',
    ...(logoUrl ? { authorIcon: logoUrl } : {}),
    ...(headUrl ? { thumbnail: headUrl } : {}),
    ...shapes[kind],
    footer: kind === 'in' ? 'Checked in' : kind === 'out' ? 'Checked out' : 'Closed by itself',
    timestamp: kind === 'in' ? s.start : s.end,
  }));
}

module.exports = { Shifts, MAX_HOURS, discordMessage };
