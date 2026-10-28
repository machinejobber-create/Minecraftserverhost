'use strict';
// Per-user notification center. Each customer sees events about THEIR servers:
// crashes, restarts, backups, plugin updates, sleep/wake, low memory, maintenance.
// Stored in data/user-notifications.json as { userId: [ {id,t,kind,title,body,read,link} ] }.
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(__dirname, '..', 'data', 'user-notifications.json');
const MAX_PER_USER = 60;
const KINDS = new Set(['crash', 'start', 'stop', 'backup', 'plugin', 'sleep', 'performance', 'security', 'system', 'update']);

class UserNotifications {
  constructor() {
    this.byUser = new Map();
    this.dirty = false;
    this.timer = null;
  }

  async load() {
    try {
      const raw = JSON.parse(await fsp.readFile(FILE, 'utf8'));
      for (const [uid, list] of Object.entries(raw)) {
        if (Array.isArray(list)) this.byUser.set(uid, list.filter((n) => n && typeof n.title === 'string').slice(-MAX_PER_USER));
      }
    } catch {
      /* first run */
    }
  }

  markDirty() {
    this.dirty = true;
    if (!this.timer) this.timer = setTimeout(() => this.save().catch(() => {}), 2000);
  }

  async save() {
    this.timer = null;
    if (!this.dirty) return;
    this.dirty = false;
    const obj = {};
    for (const [uid, list] of this.byUser) obj[uid] = list;
    try {
      await fsp.mkdir(path.dirname(FILE), { recursive: true });
      await fsp.writeFile(FILE + '.tmp', JSON.stringify(obj));
      await fsp.rename(FILE + '.tmp', FILE);
    } catch {
      this.dirty = true;
    }
  }

  /** Adds one notification to a user's inbox. `link` may be {server, tab} for in-app navigation. */
  add(userId, { kind = 'system', title, body = '', link = null } = {}) {
    if (!userId || !title) return null;
    const list = this.byUser.get(userId) || [];
    const n = { id: crypto.randomBytes(6).toString('hex'), t: Date.now(), kind: KINDS.has(kind) ? kind : 'system', title: String(title).slice(0, 200), body: String(body).slice(0, 500), read: false, link };
    list.push(n);
    if (list.length > MAX_PER_USER) list.splice(0, list.length - MAX_PER_USER);
    this.byUser.set(userId, list);
    this.markDirty();
    return n;
  }

  /** Notifies the server owner and every member whose role is listed (member roles: coowner, helper, viewer). */
  addServer(inst, notif, roles = ['coowner', 'helper']) {
    const seen = new Set();
    const recipients = [inst.cfg.owner, ...(inst.cfg.members || []).map((m) => m.userId)];
    for (const uid of recipients) {
      if (!uid || seen.has(uid)) continue;
      const member = (inst.cfg.members || []).find((m) => m.userId === uid);
      if (uid !== inst.cfg.owner && member && !roles.includes(member.role)) continue;
      seen.add(uid);
      this.add(uid, { ...notif, link: notif.link || { server: inst.cfg.id } });
    }
  }

  list(userId, { unreadOnly = false, limit = 50 } = {}) {
    const list = (this.byUser.get(userId) || []).slice().reverse();
    return (unreadOnly ? list.filter((n) => !n.read) : list).slice(0, limit);
  }

  unreadCount(userId) {
    return (this.byUser.get(userId) || []).filter((n) => !n.read).length;
  }

  markRead(userId, ids) {
    const list = this.byUser.get(userId) || [];
    let changed = false;
    if (ids === 'all' || ids == null) {
      for (const n of list) if (!n.read) { n.read = true; changed = true; }
    } else {
      const set = new Set(Array.isArray(ids) ? ids : [ids]);
      for (const n of list) if (set.has(n.id) && !n.read) { n.read = true; changed = true; }
    }
    if (changed) this.markDirty();
    return changed;
  }

  clear(userId) {
    this.byUser.delete(userId);
    this.markDirty();
  }
}

module.exports = { UserNotifications };
