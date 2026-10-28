'use strict';
// Infrastructure: registered hosts (the Windows PC today, VPS/dedicated machines later), the metrics
// their agents report, the small queue of whitelisted actions staff can ask an agent to run, and the
// maintenance log. Everything here is stored in one `infra` document through store.js, so it lives in
// Firebase RTDB with a local copy like the rest of the business data.
//
// Security model:
//   - An agent proves itself with a bearer token. Only its SHA-256 hash is stored; the token itself is
//     shown once at registration and never again. TREEHOST_AGENT_TOKEN in the environment pre-registers
//     the "primary" host so the first agent needs no console setup.
//   - Agents can only PUSH data and PULL a queue of actions the backend created. There is no endpoint
//     an agent can call to run anything: it polls, sees {op, params} pairs, and only executes ops from
//     its own whitelist (today: restart one named container).
//   - Staff routes are permission-gated in server.js (infra.* permissions, src/rbac.js) and audited.

const crypto = require('crypto');
const store = require('./store');

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });

const ONLINE_MS = 90 * 1000; // a heartbeat older than this means the host is offline
const MAX_CONTAINERS = 200;
const MAX_ACTIONS = 200;
const ACTION_TTL = 10 * 60000; // an unclaimed action expires after 10 minutes
const SNAPSHOT_FIELDS = ['hostname', 'version', 'os', 'uptimeSec', 'cpu', 'mem', 'disks', 'docker', 'git', 'agent'];
const REFRESH_MS = 20 * 1000; // re-read the shared doc so a second site (testers/demo) sees fresh heartbeats

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const rid = (p) => `${p}-${crypto.randomBytes(8).toString('hex')}`;

class Infra {
  constructor({ envToken = process.env.TREEHOST_AGENT_TOKEN || '', log = () => {} } = {}) {
    this.envToken = String(envToken || '').trim();
    this.log = log;
    this.doc = { hosts: {}, snapshots: {}, actions: {}, maintenance: [] };
    this._dirty = false; // true while local changes haven't been written to the store yet
    this._writes = 0;
    this.ready = this.load().then(() => {
      // Two sites can share one `infra` document (testers and demo share Firebase). Each only sees
      // its own writes otherwise, so re-read the doc periodically. Skipped while dirty so a local
      // change that hasn't landed can't be overwritten by a stale remote copy.
      const t = setInterval(() => this.refresh().catch(() => {}), REFRESH_MS);
      if (t.unref) t.unref();
      setTimeout(() => this.refresh().catch(() => {}), 5000).unref?.();
    });
  }

  async load() {
    const d = (await store.load('infra').catch(() => null)) || {};
    this.doc = {
      hosts: d.hosts || {},
      snapshots: d.snapshots || {},
      actions: d.actions || {},
      maintenance: Array.isArray(d.maintenance) ? d.maintenance : [],
    };
  }

  save() {
    this._dirty = true;
    const w = ++this._writes;
    return store.save('infra', this.doc)
      .then(() => { if (this._writes === w) this._dirty = false; })
      .catch((e) => this.log(`[infra] save failed: ${e.message}`));
  }

  /** Pulls the shared doc back in. Local unsaved changes always win over a stale remote copy. */
  async refresh() {
    if (this._dirty) return;
    const d = (await store.load('infra').catch(() => null)) || {};
    this.doc.hosts = d.hosts || {};
    this.doc.snapshots = d.snapshots || {};
    this.doc.actions = d.actions || {};
    this.doc.maintenance = Array.isArray(d.maintenance) ? d.maintenance : [];
  }

  // ----- hosts -----

  /** The host a bearer token belongs to, or null. The env token always maps to "primary". */
  hostForToken(token) {
    const t = String(token || '').trim();
    if (!t) return null;
    if (this.envToken && t === this.envToken) {
      // Lazily register the primary host on first use so it exists even before anyone opens the console.
      if (!this.doc.hosts.primary) {
        this.doc.hosts.primary = { id: 'primary', name: 'Primary host', kind: 'env', createdAt: Date.now(), lastSeen: null };
        this.save();
      }
      return this.doc.hosts.primary;
    }
    const h = sha256(t);
    for (const host of Object.values(this.doc.hosts)) {
      if (!host.revoked && host.tokenHash === h) return host;
    }
    return null;
  }

  /** Registers a new host and returns its token ONCE — only the hash is kept. */
  registerHost(name, by) {
    const id = rid('host');
    const token = crypto.randomBytes(24).toString('hex');
    this.doc.hosts[id] = {
      id, name: String(name || 'Host').slice(0, 80), kind: 'agent',
      tokenHash: sha256(token), createdAt: Date.now(), createdBy: by || null, lastSeen: null, revoked: false,
    };
    this.save();
    return { host: this.publicHost(this.doc.hosts[id]), token };
  }

  revokeHost(id, by) {
    const h = this.doc.hosts[id];
    if (!h) throw httpError(404, 'No such host.');
    if (h.kind === 'env') throw httpError(400, 'The primary host is registered by TREEHOST_AGENT_TOKEN and cannot be revoked here.');
    h.revoked = true;
    h.revokedAt = Date.now();
    h.revokedBy = by || null;
    this.save();
    return this.publicHost(h);
  }

  publicHost(h) {
    const snap = this.doc.snapshots[h.id];
    const online = !!(h.lastSeen && Date.now() - h.lastSeen < ONLINE_MS);
    return {
      id: h.id, name: h.name, kind: h.kind, createdAt: h.createdAt, createdBy: h.createdBy || null,
      lastSeen: h.lastSeen || null, online, version: snap ? snap.agent && snap.agent.version : null,
      pendingActions: Object.values(this.doc.actions).filter((a) => a.hostId === h.id && a.status === 'pending').length,
    };
  }

  listHosts() {
    return Object.values(this.doc.hosts).map((h) => this.publicHost(h));
  }

  /** Latest snapshot for a host, marked with when it was received and whether it's still fresh. */
  snapshotFor(hostId) {
    const s = this.doc.snapshots[hostId];
    const h = this.doc.hosts[hostId];
    if (!s) return null;
    const online = !!(h && h.lastSeen && Date.now() - h.lastSeen < ONLINE_MS);
    return { ...s, receivedAt: s.receivedAt, online, stale: !online };
  }

  // ----- agent ingest -----

  /** Stores a heartbeat: only known fields, bounded sizes, containers capped. */
  heartbeat(host, body) {
    const b = body && typeof body === 'object' ? body : {};
    const snap = { receivedAt: Date.now() };
    for (const k of SNAPSHOT_FIELDS) if (b[k] !== undefined) snap[k] = b[k];
    if (snap.docker && Array.isArray(snap.docker.containers)) {
      snap.docker = { ...snap.docker, containers: snap.docker.containers.slice(0, MAX_CONTAINERS) };
    }
    // Hard cap so a buggy agent can't grow the document without bound.
    const json = JSON.stringify(snap);
    if (json.length > 400 * 1024) throw httpError(413, 'Snapshot too large.');
    this.doc.snapshots[host.id] = snap;
    host.lastSeen = Date.now();
    this.save();
    return { ok: true, pending: this.pendingActions(host.id).length };
  }

  // ----- action queue (staff ask, agent polls, agent reports) -----

  /** Actions an agent should run now: pending, for this host, not expired. */
  pendingActions(hostId) {
    const now = Date.now();
    return Object.values(this.doc.actions)
      .filter((a) => a.hostId === hostId && a.status === 'pending' && now - a.createdAt < ACTION_TTL)
      .map((a) => ({ id: a.id, op: a.op, params: a.params }));
  }

  /**
   * Queues a whitelisted action for a host. `op` must be one the agent knows how to run safely —
   * today only 'container.restart' with a strict container-name pattern. Anything else is refused
   * here AND would be refused by the agent, so a compromised staff session can't invent commands.
   */
  queueAction(hostId, op, params, by) {
    const h = this.doc.hosts[hostId];
    if (!h || h.revoked) throw httpError(404, 'No such host.');
    if (op !== 'container.restart') throw httpError(400, `Unknown operation "${op}".`);
    const name = String(params && params.container || '');
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(name)) throw httpError(400, 'That is not a valid container name.');
    const a = {
      id: rid('act'), hostId, op, params: { container: name },
      status: 'pending', createdAt: Date.now(), createdBy: by || null, result: null, doneAt: null,
    };
    this.doc.actions[a.id] = a;
    // Bound the log: drop the oldest finished actions first.
    const all = Object.values(this.doc.actions).sort((x, y) => x.createdAt - y.createdAt);
    for (const old of all.slice(0, Math.max(0, all.length - MAX_ACTIONS))) delete this.doc.actions[old.id];
    this.save();
    return a;
  }

  /** The agent reports an action's outcome. Only the host it was queued for can close it. */
  finishAction(host, actionId, ok, output) {
    const a = this.doc.actions[actionId];
    if (!a || a.hostId !== host.id) throw httpError(404, 'No such action.');
    if (a.status !== 'pending') return { ok: true, already: true };
    a.status = ok ? 'done' : 'failed';
    a.result = String(output || '').slice(0, 2000);
    a.doneAt = Date.now();
    this.save();
    return { ok: true };
  }

  listActions(limit = 50) {
    return Object.values(this.doc.actions)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map((a) => ({
        ...a,
        hostName: (this.doc.hosts[a.hostId] || {}).name || a.hostId,
      }));
  }

  // ----- maintenance log -----

  listMaintenance() {
    return [...this.doc.maintenance].sort((a, b) => b.at - a.at);
  }

  addMaintenance({ kind, title, note, scheduledFor }, by) {
    const k = String(kind || 'note').slice(0, 40);
    const t = String(title || '').trim().slice(0, 160);
    if (!t) throw httpError(400, 'Give the entry a title.');
    const m = {
      id: rid('mnt'), kind: k, title: t,
      note: String(note || '').slice(0, 2000),
      scheduledFor: scheduledFor ? new Date(scheduledFor).getTime() || null : null,
      status: 'done', at: Date.now(), by: by || null,
    };
    this.doc.maintenance.unshift(m);
    if (this.doc.maintenance.length > 300) this.doc.maintenance.length = 300;
    this.save();
    return m;
  }
}

module.exports = { Infra, ONLINE_MS };
