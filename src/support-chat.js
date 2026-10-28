'use strict';
// Live support chat: customers (and YouTubers) start a conversation from the dashboard's chat bubble, staff with
// "Answer support chats" (support.chat) answer it from the Staff Console. Messages reach both sides instantly through
// the dashboard's live connection (/api/events, see server.js); this file keeps the conversations themselves.
// Stored like the rest of the business data (store.js: Firebase Realtime Database plus a local copy).

const crypto = require('crypto');
const path = require('path');
const fsp = require('fs/promises');
const store = require('./store');
const { DATA } = require('./paths');

const MAX_TEXT = 2000;
const MAX_MESSAGES = 500; // per conversation (the oldest go first)
const MAX_CHATS = 3000; // kept in total (the oldest closed ones go first)
const MAX_OPEN_PER_USER = 3;
const MAX_ATTACHMENTS = 20; // per conversation, counting uploads not yet sent
const CHAT_CATEGORIES = Object.freeze({
  'account-security': 'Account security', login: 'Login & access', server: 'Server problems', billing: 'Billing & payments',
  safety: 'Safety & abuse', data: 'Privacy & data', creator: 'Creator program', general: 'General question',
});
const err = (status, message) => Object.assign(new Error(message), { status });
const id = () => crypto.randomBytes(6).toString('hex');
const cleanText = (t, n) => String(t ?? '').replace(/\r/g, '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n);

class SupportChat {
  constructor() {
    this.chats = [];
    this.rate = new Map(); // userId -> recent message times
  }

  async load() {
    const d = (await store.load('support-chats')) || {};
    this.chats = Array.isArray(d.chats) ? d.chats : Object.values(d.chats || {});
    for (const c of this.chats) c.messages = Array.isArray(c.messages) ? c.messages : Object.values(c.messages || {});
    return this;
  }

  save() {
    return store.save('support-chats', { chats: this.chats });
  }

  get(chatId) {
    const c = this.chats.find((x) => x.id === chatId);
    if (!c) throw err(404, 'That conversation no longer exists.');
    return c;
  }

  forUser(userId) {
    return this.chats.filter((c) => c.userId === userId).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** At most 12 messages a minute per person, so nobody floods the other side. */
  limit(userId) {
    const now = Date.now();
    const recent = (this.rate.get(userId) || []).filter((t) => now - t < 60000);
    if (recent.length >= 12) throw err(429, "You're sending messages very fast. Wait a moment, then try again.");
    recent.push(now);
    this.rate.set(userId, recent);
  }

  // ---------- customers ----------

  async create(user, { text, subject, serverId, category }) {
    text = cleanText(text, MAX_TEXT);
    if (!text) throw err(400, 'Write a message.');
    if (this.forUser(user.id).filter((c) => c.status !== 'closed').length >= MAX_OPEN_PER_USER) {
      throw err(400, `You already have ${MAX_OPEN_PER_USER} open conversations. Carry on in one of those, or close one first.`);
    }
    this.limit(user.id);
    const now = Date.now();
    const c = {
      id: id(),
      userId: user.id,
      username: user.username,
      subject: cleanText(subject, 80) || text.split('\n')[0].slice(0, 80),
      serverId: serverId ? String(serverId).slice(0, 64) : null,
      category: Object.prototype.hasOwnProperty.call(CHAT_CATEGORIES, category) ? category : 'general',
      status: 'open', // open: waiting for staff · answered: staff replied last · closed
      assignedTo: null,
      assignedName: null,
      createdAt: now,
      updatedAt: now,
      readByCustomer: now,
      readByStaff: 0,
      messages: [{ id: id(), from: 'customer', userId: user.id, name: user.username, text, at: now }],
    };
    this.chats.push(c);
    await this.trim();
    await this.save();
    return c;
  }

  // ---------- both sides ----------

  /**
   * A message from the customer or from staff. `staff`: { id, username, roleLabel } or null.
   * `files`: attachments already saved by addAttachment(), sent with this message.
   */
  async post(c, user, text, staff = null, files = []) {
    text = cleanText(text, MAX_TEXT);
    // A message may be just attachments ("here's the crash report"), but not empty altogether.
    if (!text && !files.length) throw err(400, 'Write a message.');
    this.limit(user.id);
    const now = Date.now();
    const m = { id: id(), from: staff ? 'staff' : 'customer', userId: user.id, name: user.username, ...(staff ? { roleLabel: staff.roleLabel } : {}), text, at: now, ...(files.length ? { files } : {}) };
    c.messages.push(m);
    if (c.messages.length > MAX_MESSAGES) {
      // The oldest messages go - and so do the files they carried, which would otherwise sit on the
      // data disk with nothing left pointing at them.
      const gone = c.messages.splice(0, c.messages.length - MAX_MESSAGES);
      await this.dropFiles(c, gone.flatMap((old) => old.files || []));
    }
    if (staff) {
      c.status = 'answered';
      c.readByStaff = now;
      if (!c.assignedTo) Object.assign(c, { assignedTo: user.id, assignedName: user.username }); // answering claims it
    } else {
      c.status = 'open';
      c.readByCustomer = now;
    }
    c.updatedAt = now;
    await this.save();
    return m;
  }

  // ---------- attachments ----------
  // The bytes live on disk under the data folder, one folder per conversation, named by a random id
  // we generate. The customer's filename is kept only as a label to show and to put in the
  // Content-Disposition header, so nothing they type ever reaches the filesystem.

  dirFor(chatId) {
    return path.join(DATA, 'support-attachments', chatId.replace(/[^a-z0-9]/gi, ''));
  }

  /** Saves accepted bytes (see src/attachments.js) and returns the record to attach to a message. */
  async addAttachment(c, user, accepted) {
    const held = c.messages.reduce((n, m) => n + ((m.files || []).length), 0) + (c.pendingFiles || []).length;
    if (held >= MAX_ATTACHMENTS) throw err(400, `There are already ${MAX_ATTACHMENTS} attachments in this conversation.`);
    this.limit(user.id); // uploads count against the same per-minute budget as messages

    const file = {
      id: id(),
      name: accepted.name,
      mime: accepted.mime,
      inline: accepted.inline,
      size: accepted.size,
      by: user.id,
      at: Date.now(),
    };
    const dir = this.dirFor(c.id);
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(path.join(dir, file.id), accepted.data);
    // Held on the conversation until a message carries it, so an upload that is never sent is still
    // accounted for and still goes when the conversation does (dropChatFiles).
    c.pendingFiles = [...(c.pendingFiles || []), file];
    await this.save();
    return file;
  }

  /** Moves the uploads a customer made into the message they pressed send on. */
  takePending(c, ids) {
    const wanted = new Set(ids || []);
    const taking = (c.pendingFiles || []).filter((f) => wanted.has(f.id));
    c.pendingFiles = (c.pendingFiles || []).filter((f) => !wanted.has(f.id));
    return taking;
  }

  /** An attachment by id, with the message it belongs to, or null. Used to authorise a download. */
  findAttachment(c, fileId) {
    for (const m of c.messages) {
      const f = (m.files || []).find((x) => x.id === fileId);
      if (f) return { file: f, message: m };
    }
    const pending = (c.pendingFiles || []).find((x) => x.id === fileId);
    return pending ? { file: pending, message: null } : null;
  }

  pathFor(c, fileId) {
    // fileId is matched against the stored records before this is called, so it is one of our own
    // hex ids - but the filter is kept anyway, because this builds a filesystem path.
    return path.join(this.dirFor(c.id), String(fileId).replace(/[^a-f0-9]/gi, ''));
  }

  // ---------- escalating to Security ----------

  /** Support flagging a conversation for Security to look at. */
  /**
   * Support sending a conversation to Security.
   *
   * `tell` decides whether the customer is told, and it is a real decision rather than a setting.
   *
   * When somebody is escalated because THEY are the problem - sending payloads, probing the API -
   * telling them does not protect anybody. It teaches them that this approach was noticed and that
   * the next one should look different, and it does it before Security has read a word.
   *
   * When they are not the problem - they reported something, their account looks taken over, a
   * payment is disputed - saying nothing is just bad manners. They can see a human stopped replying
   * and they are left guessing.
   *
   * So the person flagging chooses, the choice is recorded with their name, and the UI picks the
   * safer default from what the attack detection already knows about this person.
   */
  async flagSecurity(c, by, reason, { tell = false, note = '' } = {}) {
    c.security = {
      flaggedBy: by.username,
      flaggedById: by.id,
      at: Date.now(),
      reason: cleanText(reason, 500),
      told: !!tell,
      resolved: null,
    };
    if (tell) {
      // Plain, and never the staff-only reason: that text is written for Security and says what we
      // suspect. What the customer gets is that it is being looked at and what happens next.
      const extra = cleanText(note, 300);
      this.note(c, `This conversation has been passed to the Tree Host security team for review.${extra ? ` ${extra}` : ''} Someone will get back to you here. Your account and your servers are not affected by this on their own.`);
    }
    c.updatedAt = Date.now();
    await this.save();
    return c.security;
  }

  /** Security signing it off. The flag is kept, with who cleared it, so the history survives. */
  async resolveSecurity(c, by, note) {
    if (!c.security) throw err(400, 'This conversation is not flagged for Security.');
    c.security.resolved = { by: by.username, at: Date.now(), note: cleanText(note, 500) };
    c.updatedAt = Date.now();
    await this.save();
    return c.security;
  }

  /** Everything Security still has to look at, newest first. */
  flaggedForSecurity() {
    return this.chats
      .filter((c) => c.security && !c.security.resolved)
      .sort((a, b) => b.security.at - a.security.at)
      .map((c) => ({
        id: c.id,
        subject: c.subject,
        username: c.username,
        userId: c.userId,
        status: c.status,
        security: c.security,
      }));
  }

  /** A line in the conversation from Tree Host itself ("Alex joined", "closed"...). */
  note(c, text) {
    const m = { id: id(), from: 'system', text, at: Date.now() };
    c.messages.push(m);
    c.updatedAt = m.at;
    return m;
  }

  async claim(c, staffUser) {
    if (c.assignedTo === staffUser.id) return null;
    Object.assign(c, { assignedTo: staffUser.id, assignedName: staffUser.username });
    const m = this.note(c, `${staffUser.username} from Tree Host support joined the chat.`);
    await this.save();
    return m;
  }

  async close(c, by) {
    if (c.status === 'closed') return null;
    c.status = 'closed';
    c.closedAt = Date.now();
    const m = this.note(c, `${by} closed the chat.`);
    await this.save();
    return m;
  }

  async reopen(c, by) {
    if (c.status !== 'closed') return null;
    c.status = 'open';
    const m = this.note(c, `${by} reopened the chat.`);
    await this.save();
    return m;
  }

  async read(c, side) {
    c[side === 'staff' ? 'readByStaff' : 'readByCustomer'] = Date.now();
    await this.save();
  }

  /** The oldest closed conversations go once there are too many, attachments and all. */
  async trim() {
    if (this.chats.length <= MAX_CHATS) return [];
    const closed = this.chats.filter((c) => c.status === 'closed').sort((a, b) => a.updatedAt - b.updatedAt);
    const drop = new Set(closed.slice(0, this.chats.length - MAX_CHATS).map((c) => c.id));
    this.chats = this.chats.filter((c) => !drop.has(c.id));
    for (const chatId of drop) await this.dropChatFiles(chatId);
    return [...drop];
  }

  /**
   * Everything about an account goes when the account does - including the files it uploaded. The
   * Privacy Policy says deletion covers attachments, so this has to reach the disk, not just the rows.
   */
  async removeUser(userId) {
    const mine = this.chats.filter((c) => c.userId === userId);
    if (!mine.length) return 0;
    this.chats = this.chats.filter((c) => c.userId !== userId);
    for (const c of mine) await this.dropChatFiles(c.id);
    await this.save();
    return mine.length;
  }

  /** Removes one conversation's attachment folder. Safe when it never had attachments. */
  async dropChatFiles(chatId) {
    await fsp.rm(this.dirFor(chatId), { recursive: true, force: true }).catch(() => {});
  }

  /** Removes named attachment files from a conversation, leaving the folder for the rest. */
  async dropFiles(c, files) {
    for (const f of files) await fsp.rm(this.pathFor(c, f.id), { force: true }).catch(() => {});
  }

  /**
   * Attachment folders on disk with no conversation left to reach them. Returns the folder names removed.
   *
   * Does nothing when there are no conversations at all but there are folders: that means the
   * conversations did not load, and sweeping then would delete attachments that are still in use.
   */
  async sweepAttachments() {
    const root = path.join(DATA, 'support-attachments');
    let names;
    try {
      names = await fsp.readdir(root);
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
    if (!names.length) return [];
    if (!this.chats.length) {
      console.warn(`  [retention] ${names.length} support-attachment folder(s) on disk but not one conversation loaded - left alone. If conversations do exist, the records did not load and that is the thing to fix.`);
      return [];
    }
    const known = new Set(this.chats.map((c) => path.basename(this.dirFor(c.id))));
    const orphans = names.filter((name) => !known.has(name));
    for (const name of orphans) await fsp.rm(path.join(root, name), { recursive: true, force: true }).catch(() => {});
    return orphans;
  }

  // ---------- what each side sees ----------

  unreadFor(c, side) {
    const since = side === 'staff' ? c.readByStaff : c.readByCustomer;
    const other = side === 'staff' ? 'customer' : 'staff';
    return c.messages.filter((m) => m.from === other && m.at > since).length;
  }

  /** A conversation in a list (no messages). */
  summary(c, side) {
    const last = c.messages[c.messages.length - 1];
    const category = Object.prototype.hasOwnProperty.call(CHAT_CATEGORIES, c.category) ? c.category : 'general';
    return {
      id: c.id,
      subject: c.subject,
      category,
      categoryLabel: CHAT_CATEGORIES[category],
      status: c.status,
      userId: c.userId,
      username: c.username,
      serverId: c.serverId,
      assignedTo: c.assignedTo,
      assignedName: c.assignedName,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      unread: this.unreadFor(c, side),
      last: last ? { from: last.from, name: last.name, text: last.text.slice(0, 140), at: last.at, files: (last.files || []).length } : null,
      ...(c.security && side === 'staff' ? { security: c.security } : {}),
      // The customer sees THAT it is being reviewed, when they were told, and nothing else: not the
      // reason (written for Security), not who flagged it, not whether it has been signed off.
      ...(c.security && c.security.told && side !== 'staff' ? { underReview: { at: c.security.at } } : {}),
    };
  }

  full(c, side) {
    return {
      ...this.summary(c, side),
      messages: c.messages,
      readByCustomer: c.readByCustomer,
      readByStaff: c.readByStaff,
      pendingFiles: c.pendingFiles || [],
    };
  }

  /** Support SLA numbers for the Staff Console: median/average first-response time over the last
   *  30 days of conversations that got an answer, plus the open-queue age. The customer-facing
   *  "average reply" line comes from the same source (rounded, no per-chat detail). */
  stats() {
    const cutoff = Date.now() - 30 * 86400000;
    const firsts = [];
    for (const c of this.chats) {
      if (c.createdAt < cutoff) continue;
      const firstStaff = c.messages.find((m) => m.from === 'staff');
      if (firstStaff) firsts.push(firstStaff.at - c.createdAt);
    }
    const median = (arr) => {
      if (!arr.length) return null;
      const s = arr.slice().sort((a, b) => a - b);
      return s[Math.floor(s.length / 2)];
    };
    const open = this.chats.filter((c) => c.status === 'open');
    const oldestOpen = open.length ? Date.now() - Math.min(...open.map((c) => c.createdAt)) : 0;
    const ms = (n) => (n === null ? null : Math.round(n / 60000)); // minutes
    return {
      windowDays: 30,
      answered: firsts.length,
      firstResponseMinAvg: firsts.length ? Math.round(firsts.reduce((a, b) => a + b, 0) / firsts.length / 60000) : null,
      firstResponseMinMedian: ms(median(firsts)),
      openChats: open.length,
      oldestOpenMin: ms(oldestOpen) || 0,
    };
  }
}

module.exports = { SupportChat, MAX_TEXT };
