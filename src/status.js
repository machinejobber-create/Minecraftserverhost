'use strict';
// Public status page data (GET /api/public/status) plus the uptime history it shows.
//
// What's tracked:
//   - this.node: the host itself (up = this process answering, which it is by definition when
//     asked; the interesting numbers are memory and running-server counts).
//   - this.services: customer-facing building blocks Tree Host depends on (billing, email, Firebase).
//   - this.uptime: 90 days of daily buckets { up, down, checks } — one bucket per day per check,
//     written by the checks() pass which runs every minute and is also the data behind the
//     homepage "last 90 days" bar.
//   - this.incidents: human-written incident entries (staff add them; the page shows open ones).
//
// The first 90 days of data only accrue from the moment this deploys — the page is honest about
// that ("tracking since <date>") instead of pretending to a history it doesn't have.

const store = require('./store');

const DAY_MS = 86400000;
const DAYS = 90;

// One check: id, label, and a probe. A probe returns { ok: true } or { ok: false, message }.
function buildChecks(deps) {
  return [
    {
      id: 'web',
      label: 'Website & dashboard',
      probe: async () => ({ ok: true }),
    },
    {
      id: 'billing',
      label: 'Billing (Stripe)',
      probe: async () => (deps.billingReady() ? { ok: true } : { ok: true, note: 'Running in demo mode' }),
    },
    {
      id: 'email',
      label: 'Email delivery',
      probe: async () => (deps.mailEnabled() ? { ok: true } : { ok: true, note: 'Not configured' }),
    },
    {
      id: 'accounts',
      label: 'Account sign-in',
      probe: async () => (deps.authEnabled() ? { ok: true } : { ok: true, note: 'Local mode' }),
    },
  ];
}

class Status {
  constructor() {
    this.checks = [];
    this.uptime = {}; // checkId -> { 'YYYY-MM-DD': { up, down, checks } }
    this.incidents = []; // { id, at, title, body, state: 'investigating'|'identified'|'monitoring'|'resolved' }
    this.since = Date.now();
    this.lastRun = 0;
  }

  async init() {
    const d = (await store.load('status')) || {};
    this.uptime = d.uptime || {};
    this.incidents = Array.isArray(d.incidents) ? d.incidents : [];
    this.since = d.since || Date.now();
    return this;
  }

  save() {
    return store.save('status', { uptime: this.uptime, incidents: this.incidents, since: this.since });
  }

  async runChecks(deps) {
    this.checks = buildChecks(deps);
    const day = new Date().toISOString().slice(0, 10);
    for (const c of this.checks) {
      let result;
      try {
        result = await c.probe();
      } catch (e) {
        result = { ok: false, message: e.message };
      }
      c.ok = result.ok !== false;
      c.note = result.note || null;
      c.message = result.ok === false ? result.message || 'Not working' : null;
      c.checkedAt = Date.now();
      const bucket = (this.uptime[c.id] = this.uptime[c.id] || {});
      const b = (bucket[day] = bucket[day] || { up: 0, down: 0, checks: 0 });
      b.checks += 1;
      if (c.ok) b.up += 1;
      else b.down += 1;
    }
    this.prune();
    this.lastRun = Date.now();
    this.save().catch(() => {});
    return this.checks;
  }

  prune() {
    const cutoff = Date.now() - DAYS * DAY_MS;
    for (const [id, days] of Object.entries(this.uptime)) {
      for (const day of Object.keys(days)) {
        if (new Date(`${day}T00:00:00Z`).getTime() < cutoff) delete days[day];
      }
      if (!Object.keys(days).length) delete this.uptime[id];
    }
    // Incidents: keep resolved ones for a year.
    this.incidents = this.incidents.filter((i) => i.state !== 'resolved' || Date.now() - i.at < 365 * DAY_MS);
  }

  /** The public view: no internal names, no probe internals. */
  public(deps) {
    const days = [];
    const now = new Date();
    for (let i = DAYS - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * DAY_MS).toISOString().slice(0, 10);
      days.push(d);
    }
    const overall = (id) => {
      const buckets = this.uptime[id] || {};
      let up = 0;
      let checks = 0;
      let worstDay = null;
      for (const d of days) {
        const b = buckets[d];
        if (!b) continue;
        up += b.up;
        checks += b.checks;
        const pct = b.checks ? b.up / b.checks : 1;
        if (pct < 1 && (!worstDay || pct < worstDay.pct)) worstDay = { day: d, pct };
      }
      const today = buckets[days[days.length - 1]];
      return {
        uptimePct: checks ? Math.round((up / checks) * 10000) / 100 : null,
        todayOk: today ? today.down === 0 : null,
        worstDay,
      };
    };
    return {
      since: this.since,
      lastRun: this.lastRun,
      overallPct: (() => {
        let up = 0;
        let checks = 0;
        for (const c of this.checks) {
          const o = overall(c.id);
          if (o.uptimePct !== null) {
            // weight by 1 per service: simple average of service uptimes
            up += o.uptimePct;
            checks += 1;
          }
        }
        return checks ? Math.round((up / checks) * 100) / 100 : null;
      })(),
      services: this.checks.map((c) => {
        const o = overall(c.id);
        const buckets = this.uptime[c.id] || {};
        return {
          id: c.id,
          label: c.label,
          ok: c.ok,
          note: c.note,
          message: c.message,
          uptimePct: o.uptimePct,
          todayOk: o.todayOk,
          // 90-day strip: null = no data (before tracking started), 1 = all checks passed that day, fraction otherwise.
          days: days.map((d) => {
            const b = buckets[d];
            if (!b || !b.checks) return null;
            return Math.round((b.up / b.checks) * 100) / 100;
          }),
        };
      }),
      incidents: this.incidents
        .slice()
        .sort((a, b) => b.at - a.at)
        .slice(0, 20)
        .map((i) => ({ id: i.id, at: i.at, title: i.title, body: i.body, state: i.state })),
    };
  }

  async addIncident({ title, body, state = 'investigating' }) {
    const inc = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), title: String(title).slice(0, 140), body: String(body || '').slice(0, 2000), state };
    this.incidents.push(inc);
    await this.save();
    return inc;
  }

  async updateIncident(id, patch) {
    const inc = this.incidents.find((i) => i.id === id);
    if (!inc) throw Object.assign(new Error('No such incident.'), { status: 404 });
    if (patch.title !== undefined) inc.title = String(patch.title).slice(0, 140);
    if (patch.body !== undefined) inc.body = String(patch.body).slice(0, 2000);
    if (patch.state !== undefined) inc.state = ['investigating', 'identified', 'monitoring', 'resolved'].includes(patch.state) ? patch.state : inc.state;
    await this.save();
    return inc;
  }
}

module.exports = { Status };
