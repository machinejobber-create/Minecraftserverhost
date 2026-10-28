'use strict';
// In-game player reports. A player on a customer's server runs /report, picks a reason from a menu
// and the report lands here: stored against that server, posted to the owner's Discord, and shown on
// the In Game Reports page so it can be claimed, resolved or dismissed.
//
// The plugin posts to /api/game-reports with the server's own report token, so no customer login is
// involved - the token is written into plugins/TreeHostStaff/staff.txt the same way the staff list is,
// and a server that never had one simply cannot file reports.
//
// Reports are about players on the customer's server, not about Tree Host accounts: src/moderation.js
// is the separate, heavier thing that suspends and bans customers.

const crypto = require('crypto');
const store = require('./store');
const { COLOR, plain, plainTitle, field, embed, message, post, valid } = require('./discord-embed');

// Shown in the menu in this order. The key is what the plugin sends; the label is what people read.
// These are the reasons Tree Host staff can actually act on - platform-level problems, not "he
// griefed my house on an anarchy server", which no staff member can or should do anything about.
const REASONS = {
  tos: { label: 'Terms of Service violation', emoji: '📜', color: 'red' },
  harassment: { label: 'Harassment or hate speech', emoji: '💬', color: 'red' },
  threats: { label: 'Threats or real-world harm', emoji: '⚠️', color: 'red' },
  inappropriate: { label: 'Inappropriate name, skin or build', emoji: '👤', color: 'amber' },
  spam: { label: 'Spam or advertising', emoji: '📢', color: 'amber' },
  cheating: { label: 'Cheating or hacks', emoji: '🛠️', color: 'grey' },
  other: { label: 'Something else', emoji: '❓', color: 'grey' },
};

// Older plugin jars still send the first version's keys. They keep working: the report lands under
// the reason it is really about instead of being refused.
const LEGACY_REASONS = { chat: 'harassment', griefing: 'other', skin: 'inappropriate' };

const STATUS = { open: 'Open', claimed: 'Being looked at', resolved: 'Resolved', dismissed: 'Dismissed' };

// A server that is being spammed with reports should not be able to fill the store, and one player
// should not be able to bury a moderator in them.
const MAX_PER_SERVER = 500;
const COOLDOWN_MS = 60 * 1000; // per reporter, per server
const MAX_NOTE = 400;
const MAX_CONTEXT = 10; // chat lines the plugin attaches
const MAX_RESPONSE = 1000;

const newId = () => crypto.randomBytes(6).toString('hex');
const list = (v) => (Array.isArray(v) ? v : Object.values(v || {}));
const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const isMcName = (s) => /^[A-Za-z0-9_]{3,16}$/.test(String(s || ''));

class GameReports {
  constructor() {
    this.reports = new Map();
    this.seq = 0;
  }

  async init() {
    const d = (await store.load('game-reports')) || {};
    this.seq = Number(d.seq) || 0;
    for (const r of list(d.reports)) {
      r.history = list(r.history);
      this.reports.set(r.id, r);
    }
  }

  save() {
    return store.save('game-reports', {
      seq: this.seq,
      reports: [...this.reports.values()],
    });
  }

  /** Every server gets its own token, made the first time it is asked for. */
  tokenFor(inst) {
    if (!inst || !inst.cfg) return '';
    if (!inst.cfg.reportToken) {
      inst.cfg.reportToken = crypto.randomBytes(24).toString('base64url');
      return inst.cfg.reportToken; // the caller saves; see server.js staffFileFor
    }
    return inst.cfg.reportToken;
  }

  /** The instance whose token this is, or null. Constant-time compare so the token cannot be guessed by timing. */
  instanceForToken(token, instances) {
    const given = Buffer.from(String(token || ''), 'utf8');
    if (!given.length) return null;
    for (const inst of instances) {
      const want = inst.cfg && inst.cfg.reportToken;
      if (!want) continue;
      const mine = Buffer.from(want, 'utf8');
      if (mine.length === given.length && crypto.timingSafeEqual(mine, given)) return inst;
    }
    return null;
  }

  /** Has this player reported on this server too recently? */
  onCooldown(serverId, reporter, now = Date.now()) {
    for (const r of this.reports.values()) {
      if (r.serverId !== serverId || r.reporter !== reporter) continue;
      if (now - r.at < COOLDOWN_MS) return Math.ceil((COOLDOWN_MS - (now - r.at)) / 1000);
    }
    return 0;
  }

  /** Oldest resolved/dismissed reports go first once a server is over the cap. */
  trim(serverId) {
    const mine = [...this.reports.values()].filter((r) => r.serverId === serverId).sort((a, b) => a.at - b.at);
    let over = mine.length - MAX_PER_SERVER;
    if (over <= 0) return;
    for (const r of mine) {
      if (over <= 0) break;
      if (r.status === 'open' || r.status === 'claimed') continue;
      this.reports.delete(r.id);
      over--;
    }
    // Still over: drop the oldest whatever their status, or the cap means nothing.
    for (const r of mine) {
      if (over <= 0) break;
      if (!this.reports.has(r.id)) continue;
      this.reports.delete(r.id);
      over--;
    }
  }

  create({ inst, reporter, reporterUuid = '', accused, accusedUuid = '', reason, note = '', world = '', serverName = '', serverAddress = '', context = null }) {
    if (!isMcName(reporter)) throw httpError(400, 'That reporter name is not a Minecraft name.');
    if (!isMcName(accused)) throw httpError(400, 'That player name is not a Minecraft name.');
    if (reporter.toLowerCase() === accused.toLowerCase()) throw httpError(400, 'You cannot report yourself.');
    reason = LEGACY_REASONS[reason] || reason;
    if (!REASONS[reason]) throw httpError(400, 'That is not one of the reasons.');

    const serverId = inst.cfg.id;
    const wait = this.onCooldown(serverId, reporter);
    if (wait) throw httpError(429, `Wait ${wait}s before reporting again.`);

    this.seq++;
    const r = {
      id: newId(),
      number: `GR-${String(this.seq).padStart(5, '0')}`,
      serverId,
      serverName: serverName || inst.cfg.name || '',
      serverAddress: String(serverAddress || '').slice(0, 120),
      owner: inst.cfg.owner || null,
      reporter,
      reporterUuid: String(reporterUuid || '').slice(0, 40),
      accused,
      accusedUuid: String(accusedUuid || '').slice(0, 40),
      reason,
      note: String(note || '').slice(0, MAX_NOTE),
      world: String(world || '').slice(0, 40),
      // The accused's last few chat lines, sent by the plugin at report time. Proof beats "trust me".
      context: Array.isArray(context)
        ? context.filter((l) => typeof l === 'string' && l.trim()).slice(-MAX_CONTEXT).map((l) => l.replace(/[\u0000-\u001f]/g, '').slice(0, 200))
        : [],
      at: Date.now(),
      status: 'open',
      claimedBy: null,
      history: [],
    };
    this.reports.set(r.id, r);
    this.trim(serverId);
    this.save();
    return r;
  }

  get(id) {
    return this.reports.get(id) || null;
  }

  /** Reports for one server, or for every server this person can see. */
  search({ serverIds = null, status = null, accused = null, limit = 200 } = {}) {
    let out = [...this.reports.values()];
    if (serverIds) {
      const set = new Set(serverIds);
      out = out.filter((r) => set.has(r.serverId));
    }
    if (status) out = out.filter((r) => r.status === status);
    if (accused) out = out.filter((r) => r.accused.toLowerCase() === String(accused).toLowerCase());
    return out.sort((a, b) => b.at - a.at).slice(0, limit);
  }

  /**
   * Every report that names this player - as the accused OR as the reporter. Serial reporters and
   * repeat offenders both matter when staff are deciding whether to believe a report.
   */
  involving(name) {
    const who = String(name || '').toLowerCase();
    if (!who) return [];
    return [...this.reports.values()]
      .filter((r) => r.accused.toLowerCase() === who || r.reporter.toLowerCase() === who)
      .sort((a, b) => b.at - a.at)
      .slice(0, 30)
      .map((r) => ({
        id: r.id,
        number: r.number,
        status: r.status,
        reason: r.reason,
        at: r.at,
        serverId: r.serverId,
        serverName: r.serverName,
        accused: r.accused,
        reporter: r.reporter,
        side: r.accused.toLowerCase() === who ? 'accused' : 'reporter',
      }));
  }

  /** How many open reports name this player on this server - the number that says "look at this one first". */
  countAgainst(serverId, accused) {
    const who = String(accused || '').toLowerCase();
    return [...this.reports.values()].filter(
      (r) => r.serverId === serverId && r.accused.toLowerCase() === who && (r.status === 'open' || r.status === 'claimed'),
    ).length;
  }

  /**
   * The accused player's side of the story, sent from /reportreply in game. They prove who they are
   * the same way the reporter does - the server's report token plus their own player name, which has
   * to be the name on the report. Latest answer wins; they can update it.
   */
  respond({ inst, number, player, contact = '', message = '' }) {
    const num = String(number || '').trim().toUpperCase();
    const who = String(player || '').toLowerCase();
    const r = [...this.reports.values()].find(
      (x) => x.serverId === inst.cfg.id && x.number === num && x.accused.toLowerCase() === who,
    );
    if (!r) throw httpError(404, 'No report with that number names you.');
    // They can update their answer, but not every second - each one is a disk write.
    if (r.response && Date.now() - r.response.at < 60000) throw httpError(429, 'You just responded. Wait a minute to change it.');
    const msg = String(message || '').trim().slice(0, MAX_RESPONSE);
    if (!msg) throw httpError(400, 'Say what happened first.');
    r.response = {
      at: Date.now(),
      contact: String(contact || '').trim().slice(0, 80),
      message: msg,
    };
    r.history.push({ at: r.response.at, by: r.accused, status: r.status, note: 'responded to the report' });
    if (r.history.length > 40) r.history = r.history.slice(-40);
    this.save();
    return r;
  }

  /**
   * When staff take a moderation action on an account, stamp it on any open report naming that
   * person's Minecraft name - so the report itself says "we did something about it" instead of
   * staff having to remember to come back and resolve it.
   */
  noteAction(action, user) {
    if (!action || !action.id || !user) return 0;
    const names = new Set([user.username, user.mcName].filter(Boolean).map((s) => String(s).toLowerCase()));
    if (!names.size) return 0;
    let changed = 0;
    for (const r of this.reports.values()) {
      if (!names.has(r.accused.toLowerCase()) || r.actionId === action.id) continue;
      r.actionId = action.id;
      r.action = { id: action.id, type: action.type || '', at: Date.now() };
      changed++;
    }
    if (changed) this.save();
    return changed;
  }

  setStatus(r, status, byName, note = '') {
    if (!STATUS[status]) throw httpError(400, 'That is not a status.');
    r.status = status;
    r.claimedBy = status === 'claimed' ? byName : r.claimedBy;
    r.history.push({ at: Date.now(), by: byName || 'someone', status, note: String(note || '').slice(0, MAX_NOTE) });
    if (r.history.length > 40) r.history = r.history.slice(-40);
    this.save();
    return r;
  }

  /**
   * Post the report into Discord - the server owner's channel and, when `staffUrl` is given,
   * the Tree Host staff channel too. Fire-and-forget: a dead webhook must never stop a player
   * filing a report, so this resolves either way and the caller does not wait on it.
   */
  notify(inst, r, { panelUrl = '', imageUrl = '', staffUrl = '' } = {}) {
    const ownerUrl = inst.cfg && inst.cfg.serverWebhook;
    const urls = [ownerUrl, staffUrl].filter((u) => u && valid(u));
    if (!urls.length) return Promise.resolve({ ok: false });
    const kind = REASONS[r.reason] || REASONS.other;
    const repeat = this.countAgainst(r.serverId, r.accused);
    const body = message(
      embed({
        author: 'Tree Host',
        title: `${kind.emoji} ${plainTitle(r.accused, 20)} was reported — ${kind.label}`,
        description: r.note ? plain(r.note, 600) : '',
        color: kind.color,
        thumbnail: `https://mc-heads.net/avatar/${encodeURIComponent(r.accused)}/128`,
        ...(imageUrl ? { image: imageUrl } : {}),
        ...(panelUrl ? { url: panelUrl } : {}),
        fields: [
          field('Reported', r.accused, true),
          field('By', r.reporter, true),
          field('Reason', kind.label, true),
          field('Server', `${plain(r.serverName, 40)}${r.serverAddress ? `\n${plain(r.serverAddress, 60)}` : ''}`, true),
          r.world ? field('World', plain(r.world, 30), true) : null,
          // The second report on the same player matters far more than the first.
          repeat > 1 ? field('Open reports on them', `${repeat}`, true) : null,
          // What they actually said in chat is the evidence; a bare "he cheated" is just an opinion.
          r.context && r.context.length
            ? field('Their recent chat', r.context.slice(-5).map((l) => `> ${plain(l, 120)}`).join('\n').slice(0, 1000))
            : null,
          r.response
            ? field('They responded', `${plain(r.response.message, 400)}${r.response.contact ? `\nContact: ${plain(r.response.contact, 80)}` : ''}`)
            : null,
        ],
        footer: r.number,
      }),
    );
    return Promise.all(urls.map((u) => post(u, body).catch(() => ({ ok: false }))));
  }
}

module.exports = { GameReports, REASONS, STATUS, COOLDOWN_MS, MAX_NOTE };
