'use strict';
// Tree Host's own team mailbox: email to support@, billing@, dmca@, promotion@ ... treehost.online arrives here and is
// read and answered by staff in the Staff Console (Mail), with no Gmail or hosted mailbox in between.
//
//   1. treehost.online's MX record points at Resend's receiving servers (Resend → Domains → Receiving).
//   2. Resend posts an `email.received` webhook to POST /api/mail/inbound. It's signed (Svix: HMAC-SHA256 over
//      "<svix-id>.<svix-timestamp>.<raw body>" with the webhook's whsec_ secret); anything unsigned is refused.
//   3. The webhook only carries metadata, so the site fetches the email itself (GET /emails/receiving/{id}) and files it
//      into a conversation: by In-Reply-To/References first, else same sender + same inbox + same subject (Re:/Fwd:
//      stripped) within 30 days, else a new conversation.
//   4. Staff reply from the Staff Console; replies go out through Resend from the inbox's own address, with
//      In-Reply-To/References so they thread in the customer's mail app.
//
// Email is shown as PLAIN TEXT only (HTML is turned into text here), so nothing in an email can run in the staff panel.
// Stored like the rest of the business data (store.js).

const crypto = require('crypto');
const store = require('./store');

const MAX_THREADS = 5000;
const MAIL_LIST_LIMIT = 300;
const MAX_MESSAGES = 200; // per conversation
const MAX_TEXT = 20000;
// Addresses that can't be a person's work email (mail systems and the usual role names).
const RESERVED = ['no-reply', 'noreply', 'postmaster', 'abuse', 'admin', 'administrator', 'root', 'hostmaster', 'webmaster', 'security', 'mailer-daemon', 'info', 'hello', 'contact', 'team', 'staff', 'help', 'sales', 'legal', 'privacy', 'owner'];
/**
 * Team inboxes that "Read team email" does NOT open. A vulnerability report describes a hole that is
 * not fixed yet, and the Security Policy promises the person who sent it a serious answer: it goes to
 * the people who can act on it, not to everyone who happens to answer billing mail. The permission
 * named here is the only way in, and it carries answering as well as reading - otherwise Security
 * would need Mail access to every other inbox just to reply to a report, which is backwards.
 */
const RESTRICTED_BOXES = { security: 'security.view' };
const err = (status, message) => Object.assign(new Error(message), { status });
const newId = () => crypto.randomBytes(6).toString('hex');
const clean = (t, n) => String(t ?? '').replace(/\r/g, '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, n);

// Attachments are stored with their message so they remain available in the work inbox after sending.
// Executables, scripts, HTML and SVG are deliberately excluded; files are never executed or rendered inline.
const MAIL_ATTACHMENT_MAX_FILE = 5 * 1024 * 1024;
const MAIL_ATTACHMENT_MAX_TOTAL = 10 * 1024 * 1024;
const MAIL_ATTACHMENT_MAX_COUNT = 5;
const MAIL_ATTACHMENT_TYPES = new Set([
  'application/pdf','text/plain','text/csv','application/rtf',
  'image/jpeg','image/png','image/gif','image/webp',
  'application/zip','application/x-zip-compressed',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/msword','application/vnd.ms-excel','application/vnd.ms-powerpoint',
]);
function mailAttachments(input) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > MAIL_ATTACHMENT_MAX_COUNT) throw err(400, `Attach no more than ${MAIL_ATTACHMENT_MAX_COUNT} files.`);
  let total = 0;
  return input.map((file) => {
    const name = clean(file && file.name, 160).replace(/[\\/\\\\\u0000-\u001f]/g, '').trim();
    const type = String(file && file.type || 'application/octet-stream').toLowerCase().split(';')[0];
    const content = String(file && file.content || '');
    if (!name || /\.(?:exe|dll|bat|cmd|ps1|sh|js|mjs|html?|svg|jar|msi|scr|com|vbs|apk|dmg)$/i.test(name) || !MAIL_ATTACHMENT_TYPES.has(type)) throw err(415, `Unsupported attachment type for ${name || 'file'}. Choose a PDF, office document, text file, ZIP or common image.`);
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(content) || content.length % 4 !== 0) throw err(400, `The attachment ${name} is not valid base64 data.`);
    const bytes = Buffer.from(content, 'base64');
    if (!bytes.length || bytes.length > MAIL_ATTACHMENT_MAX_FILE || bytes.toString('base64') !== content) throw err(413, `${name} must be under 5 MB and contain valid file data.`);
    total += bytes.length;
    if (total > MAIL_ATTACHMENT_MAX_TOTAL) throw err(413, 'Attachments must total 10 MB or less.');
    return { id: newId(), name, type, size: bytes.length, content };
  });
}

const addr = (s) => {
  const m = String(s || '').match(/<([^>]+)>/);
  return (m ? m[1] : String(s || '')).trim().toLowerCase();
};
const nameOf = (s) => {
  const m = String(s || '').match(/^\s*"?([^"<]+?)"?\s*</);
  return m ? m[1].trim().slice(0, 80) : '';
};
const baseSubject = (s) => String(s || '').replace(/^\s*((re|fwd?|aw|sv)\s*(\[\d+\])?\s*:\s*)+/i, '').trim().toLowerCase();

const MAX_HTML = 150 * 1024;
/**
 * The email's own design (HTML), cleaned for showing in Staff Console → Mail. This is the second line of defence: the
 * page it's shown in (GET /api/admin/mail/:id/html/:mid) is a sandboxed frame whose Content-Security-Policy allows no
 * scripts, no forms and nothing but images and styles. Here: no scripts, frames, forms, embeds, meta/base/link tags,
 * event handlers or javascript:/data: links. Returns '' for emails too big to keep (the text version is shown).
 */
function sanitizeEmailHtml(html) {
  let h = String(html || '');
  if (!h.trim() || h.length > MAX_HTML * 2) return '';
  h = h
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|noscript|iframe|frameset|frame|object|embed|applet|template|textarea|select|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?(script|noscript|iframe|frameset|frame|object|embed|applet|template|form|input|button|textarea|select|option|meta|base|link|svg|math)\b[^>]*>/gi, '')
    .replace(/\s(on[a-z]+|formaction|srcdoc|xmlns:xlink|xlink:href)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // Links and images: only http(s), mailto, tel, cid and data images.
    .replace(/\s(href|src|background|action|poster)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi, (m, attr, _v, d, s, u) => {
      const v = String(d ?? s ?? u ?? '').replace(/[\u0000- ]+/g, '').toLowerCase();
      const ok = /^(https?:|mailto:|tel:|cid:|#)/.test(v) || (/^data:image\/(png|jpe?g|gif|webp);/.test(v) && attr.toLowerCase() !== 'href');
      return ok ? m : ` data-blocked-${attr.toLowerCase()}=""`;
    })
    .replace(/expression\s*\(/gi, '(')
    .replace(/(java|vb)script\s*:/gi, 'blocked:');
  return h.length > MAX_HTML ? '' : h;
}

/** An HTML email as readable plain text (links kept as "text (url)"). Never rendered as HTML anywhere. */
function htmlToText(html) {
  return String(html || '')
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')    .replace(/<img\s+[^>]*src=["']([^"']+)["'][^>]*>/gi, (m, src) => `![image](${src})`)    .replace(/<a\s[^>]*href="(https?:[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (m, url, t) => {
      const txt = t.replace(/<[^>]+>/g, '').trim();
      return txt && txt !== url ? `${txt} (${url})` : url;
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Svix webhook signature check (Resend webhooks). secret: "whsec_<base64>". Rejects anything older than 5 minutes. */
function verifySvix(headers, raw, secret, now = Date.now()) {
  const id = headers['svix-id'];
  const ts = headers['svix-timestamp'];
  const sigs = String(headers['svix-signature'] || '');
  if (!id || !ts || !sigs || !secret) return false;
  if (Math.abs(now / 1000 - Number(ts)) > 300) return false;
  let key;
  try {
    key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64');
  } catch {
    return false;
  }
  const want = crypto.createHmac('sha256', key).update(`${id}.${ts}.${raw}`).digest();
  return sigs.split(' ').some((s) => {
    const [v, sig] = s.split(',');
    if (v !== 'v1' || !sig) return false;
    const got = Buffer.from(sig, 'base64');
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  });
}

class Mailbox {
  /** domain: the team's domain (treehost.online); boxes: its inbox names (support, billing, ...). */
  constructor({ domain = 'treehost.online', boxes = ['support', 'billing', 'dmca', 'promotion', 'security'] } = {}) {
    this.domain = String(domain).toLowerCase();
    this.boxes = boxes.map((b) => String(b).toLowerCase());
    this.threads = [];
    this.seen = new Set(); // Resend email ids already filed
    this.blocked = new Set();
    // Staff work addresses: { "<name>": { userId, username, name, createdAt, by } }. Mail to <name>@ is that person's
    // own inbox: only they see it (their Tree Host staff sign-in is their email sign-in).
    this.accounts = {};
    // Out-of-office replies already sent: "<box>|<sender>" -> time, so each sender gets one every few days at most.
    this.autoReplied = new Map();
  }

  async load() {
    const d = (await store.load('mailbox')) || {};
    this.threads = Array.isArray(d.threads) ? d.threads : Object.values(d.threads || {});
    for (const t of this.threads) t.messages = Array.isArray(t.messages) ? t.messages : Object.values(t.messages || {});
    this.seen = new Set(this.threads.flatMap((t) => t.messages.map((m) => m.resendId).filter(Boolean)));
    this.accounts = d.accounts && typeof d.accounts === 'object' ? d.accounts : {};
    this.blocked = new Set(Array.isArray(d.blocked) ? d.blocked : Object.values(d.blocked || {}).filter(Boolean).map(String).map((s) => s.toLowerCase()));
    // Stored as [key, time] pairs: the database can't use "." or "@" in key names.
    const ar = Array.isArray(d.autoReplied) ? d.autoReplied : Object.values(d.autoReplied || {});
    this.autoReplied = new Map(ar.map((x) => (Array.isArray(x) ? x : Object.values(x || {}))).filter((x) => x.length === 2).map(([k, t]) => [String(k), Number(t) || 0]));
    return this;
  }

  save() {
    const cutoff = Date.now() - 30 * 86400000;
    const autoReplied = [...this.autoReplied].filter(([, t]) => t > cutoff).slice(-2000);
    return store.save('mailbox', { threads: this.threads, accounts: this.accounts, blocked: [...this.blocked].sort(), autoReplied });
  }

  /**
   * Should this incoming email get an out-of-office reply? Never to mailing lists, bulk mail, other auto-replies,
   * bounces or no-reply senders (so two auto-responders can't loop), and at most once per sender every 4 days.
   */
  shouldAutoReply(t, email, now = Date.now()) {
    const m = t.messages[t.messages.length - 1];
    if (!m || m.dir !== 'in') return false;
    const from = m.from;
    const h = Object.fromEntries(Object.entries(email.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v || '').toLowerCase()]));
    if (/^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounce)/.test(from.split('@')[0])) return false;
    if (h['auto-submitted'] && h['auto-submitted'] !== 'no') return false;
    if (h['list-id'] || h['list-unsubscribe'] || /bulk|list|junk/.test(h.precedence || '') || h['x-autoreply'] || h['x-autorespond']) return false;
    const key = `${t.box}|${from}`;
    if (now - (this.autoReplied.get(key) || 0) < 4 * 86400000) return false;
    this.autoReplied.set(key, now);
    return true;
  }

  /**
   * The full text of an email filed before it could be read (the webhook arrived but fetching the body failed).
   * Returns the conversation it is in, or null when there's nothing waiting for this email.
   */
  complete(email) {
    for (const t of this.threads) {
      const m = t.messages.find((x) => x.resendId && x.resendId === email.id && x.pending);
      if (!m) continue;
      m.text = clean(email.text && email.text.trim() ? email.text : htmlToText(email.html), MAX_TEXT) || '(empty email)';
      const html = sanitizeEmailHtml(email.html);
      if (html) m.html = html;
      m.attachments = (email.attachments || []).slice(0, 20).map((a) => ({ name: clean(a.filename, 200), type: clean(a.content_type, 100), size: Number(a.size) || null }));
      m.auth = email.authentication ? { spf: email.authentication.spf, dkim: email.authentication.dkim, dmarc: email.authentication.dmarc } : m.auth || null;
      if (email.message_id) m.messageId = email.message_id;
      delete m.pending;
      return t;
    }
    return null;
  }

  /** Is this email already filed but still waiting for its text? */
  isPending(resendId) {
    return this.threads.some((t) => t.messages.some((m) => m.resendId === resendId && m.pending));
  }

  /** Which inbox an incoming email is for: the first To/Cc address on our domain. A staff work address is that
   *  person's own inbox; a team name (support, billing...) is the shared inbox; anything else goes to support. */
  boxFor(recipients) {
    for (const r of recipients) {
      const a = addr(r);
      if (a.endsWith(`@${this.domain}`)) {
        const local = a.split('@')[0];
        if (this.accounts[local]) return { box: local, owner: this.accounts[local].userId };
        return { box: this.boxes.includes(local) ? local : 'support', owner: null };
      }
    }
    return { box: 'support', owner: null };
  }

  // Staff work emails -----------------------------------------------------------------------------

  /** The work address name of this staff account (or null). One per person. */
  accountOf(userId) {
    const e = Object.entries(this.accounts).find(([, a]) => a.userId === userId);
    return e ? e[0] : null;
  }

  listAccounts() {
    return Object.entries(this.accounts)
      .map(([name, a]) => ({ name, address: this.address(name), userId: a.userId, username: a.username, displayName: a.name || '', avatarUrl: a.avatarUrl || '', createdAt: a.createdAt, by: a.by || '' }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Block senders by exact address so spam and impersonation goes nowhere. */
  blockSender(list) {
    const raw = Array.isArray(list) ? list : [list];
    const next = [...this.blocked];
    for (const item of raw) {
      const e = addr(item);
      if (!e) continue;
      if (!next.includes(e)) next.push(e);
    }
    this.blocked = new Set(next.sort());
    return [...this.blocked];
  }

  unblockSender(list) {
    const raw = Array.isArray(list) ? list : [list];
    const set = new Set(this.blocked);
    for (const item of raw) {
      const e = addr(item);
      if (e) set.delete(e);
    }
    this.blocked = set;
    return [...this.blocked].sort();
  }

  isBlockedSender(address) {
    const e = addr(address || '');
    return !!e && this.blocked.has(e);
  }

  listBlocked() { return [...this.blocked].sort(); }

  /** Gives a staff account its work address (name@domain). */
  addAccount(name, user, by, now = Date.now(), avatarUrl = '') {
    const n = String(name || '').trim().toLowerCase().replace(/@.*$/, '');
    if (!/^[a-z0-9](?:[a-z0-9._-]{0,28}[a-z0-9])?$/.test(n) || /\.\.|[._-]{2}/.test(n)) throw err(400, 'Use 1–30 letters, numbers, dots, dashes or underscores (like alex or alex.smith).');
    if (this.boxes.includes(n) || RESERVED.includes(n)) throw err(400, `${n}@ is a team or system address. Pick another name.`);
    if (this.accounts[n]) throw err(409, `${n}@${this.domain} already belongs to ${this.accounts[n].username}.`);
    if (!user || !user.id) throw err(404, 'No such account.');
    const had = this.accountOf(user.id);
    if (had) throw err(409, `${user.username} already has ${this.address(had)}. Remove it first to change it.`);
    this.accounts[n] = { userId: user.id, username: user.username, name: String(user.displayName || '').slice(0, 80), avatarUrl: String(avatarUrl || '').trim(), createdAt: now, by: by || '' };
    return this.listAccounts().find((a) => a.name === n);
  }

  /** Takes a work address away. Its old email stays with the person it belonged to, hidden from everyone else. */
  removeAccount(name) {
    const n = String(name || '').toLowerCase();
    if (!this.accounts[n]) throw err(404, 'No such work email.');
    delete this.accounts[n];
  }

  /**
   * Can this person see this conversation? Personal inboxes: their owner, or someone allowed to read
   * staff inboxes (all: mail.staff.read). Team inboxes: whoever has mail.read (shared) - except a
   * restricted one (see RESTRICTED_BOXES), which only its own permission opens, listed in `restricted`.
   */
  canSee(t, userId, shared, all = false, restricted = []) {
    if (t.owner) return t.owner === userId || !!all;
    if (RESTRICTED_BOXES[t.box]) return restricted.includes(t.box);
    return !!shared;
  }

  /** The permission a team inbox needs beyond mail.read, or null for the ordinary ones. */
  restrictedPerm(box) {
    return RESTRICTED_BOXES[String(box || '').toLowerCase()] || null;
  }

  /** The team inboxes this viewer may read and answer, restricted ones included where allowed. */
  boxesFor(restricted = []) {
    return this.boxes.filter((b) => !RESTRICTED_BOXES[b] || restricted.includes(b));
  }

  /** Is this someone else's work inbox (opened with mail.staff.read)? */
  isOthers(t, userId) {
    return !!t.owner && t.owner !== userId;
  }

  address(box) {
    return `${box}@${this.domain}`;
  }

  /** Files one received email (Resend's retrieve-received-email object). Returns the conversation, or null if seen. */
  ingest(email, now = Date.now()) {
    if (email.id && this.seen.has(email.id)) return null;
    const from = addr(email.from);
    if (!from || from.endsWith(`@${this.domain}`)) return null; // our own outgoing mail coming back: ignore
    if (this.isBlockedSender(from)) return null;
    const { box, owner } = this.boxFor([...(email.to || []), ...(email.cc || []), ...(email.received_for || [])]);
    const headers = email.headers || {};
    const refs = `${headers['in-reply-to'] || headers['In-Reply-To'] || ''} ${headers.references || headers.References || ''}`.match(/<[^>]+>/g) || [];
    // pending: only the webhook's details are known so far (sender, subject); the text is filled in by complete().
    const text = email.pending
      ? `(This email's text couldn't be loaded yet: ${clean(email.pendingReason || 'Resend did not return it', 300)}. It will appear here once it can be read.)`
      : clean(email.text && email.text.trim() ? email.text : htmlToText(email.html), MAX_TEXT);
    const msg = {
      id: newId(), dir: 'in', resendId: email.id || null, messageId: email.message_id || null, ...(email.pending ? { pending: true } : {}),
      from, fromName: nameOf(email.from), to: (email.to || []).map(addr).slice(0, 10), subject: clean(email.subject, 300),
      text, at: Date.parse(email.created_at || '') || now,
      ...(!email.pending && sanitizeEmailHtml(email.html) ? { html: sanitizeEmailHtml(email.html) } : {}),
      attachments: (email.attachments || []).slice(0, 20).map((a) => ({ name: clean(a.filename, 200), type: clean(a.content_type, 100), size: Number(a.size) || null })),
      auth: email.authentication ? { spf: email.authentication.spf, dkim: email.authentication.dkim, dmarc: email.authentication.dmarc } : null,
    };
    let t = refs.length ? this.threads.find((x) => (x.owner || null) === owner && x.messages.some((m) => m.messageId && refs.includes(m.messageId))) : null;
    if (!t) {
      const subj = baseSubject(msg.subject);
      t = this.threads.find((x) => x.box === box && (x.owner || null) === owner && x.contact === from && baseSubject(x.subject) === subj && now - x.updatedAt < 30 * 86400000);
    }
    if (!t) {
      t = { id: newId(), box, owner, contact: from, contactName: msg.fromName, subject: msg.subject || '(no subject)', status: 'open', unread: 0, createdAt: now, updatedAt: now, messages: [] };
      this.threads.unshift(t);
      if (this.threads.length > MAX_THREADS) {
        const drop = this.threads.map((x, i) => [x, i]).filter(([x]) => x.status === 'closed').sort((a, b) => a[0].updatedAt - b[0].updatedAt)[0];
        this.threads.splice(drop ? drop[1] : this.threads.length - 1, 1);
      }
    }
    t.messages.push(msg);
    if (t.messages.length > MAX_MESSAGES) t.messages.shift();
    t.status = 'open';
    t.unread = (t.unread || 0) + 1;
    t.updatedAt = now;
    if (!t.contactName && msg.fromName) t.contactName = msg.fromName;
    if (email.id) this.seen.add(email.id);
    return t;
  }

  get(id) {
    const t = this.threads.find((x) => x.id === id);
    if (!t) throw err(404, 'That conversation no longer exists.');
    return t;
  }

  /** Deletes an old or stale thread outright. */
  removeThread(id) {
    const start = this.threads.length;
    this.threads = this.threads.filter((x) => x.id !== id);
    return this.threads.length !== start;
  }

  /** The list for the Staff Console (newest first), without message bodies. */
  /** viewer: { userId, shared, all } — personal inboxes show to their owner; someone else's only with all
   *  (mail.staff.read) AND only when that inbox is picked, so staff mail never mixes into the everyday list. */
  /** assigned: '' (everything), 'me' (assigned to the viewer), 'none' (team email nobody has taken yet). */
  list({ box = '', status = 'open', q = '', assigned = '', viewer = { userId: null, shared: true }, canChange } = {}) {
    const needle = String(q || '').toLowerCase().trim();
    return this.threads
      .filter((t) => this.canSee(t, viewer.userId, viewer.shared, viewer.all, viewer.restricted || []))
      .filter((t) => !this.isOthers(t, viewer.userId) || (box && t.box === box))
      .filter((t) => (!box || t.box === box) && (status === 'all' || t.status === status))
      .filter((t) => !assigned || (assigned === 'me' ? t.assignee && t.assignee.userId === viewer.userId : !t.owner && !t.assignee))
      .filter((t) => !needle || `${t.subject} ${t.contact} ${t.contactName}`.toLowerCase().includes(needle))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAIL_LIST_LIMIT)
      .map((t) => {
        const last = t.messages[t.messages.length - 1] || {};
        return { id: t.id, box: t.box, personal: !!t.owner && t.owner === viewer.userId, contact: t.contact, contactName: t.contactName, subject: t.subject, status: t.status, unread: t.unread || 0,
          updatedAt: t.updatedAt, count: t.messages.length, preview: String(last.text || '').replace(/\s+/g, ' ').slice(0, 140), lastDir: last.dir || 'in',
          assignee: t.assignee ? { userId: t.assignee.userId, username: t.assignee.username } : null,
          ...(canChange ? { canChange: canChange(t) } : {}) };
      });
  }

  /** What to send for a staff reply: the email fields (for mail.sendReply) and the message to store once it's sent. */
  draftReply(t, text, staff, files = []) {
    const safeFiles = mailAttachments(files);
    const body = clean(text, MAX_TEXT).trim();
    if (!body) throw err(400, 'Write a reply first.');
    const msgIds = t.messages.map((m) => m.messageId).filter(Boolean);
    const lastIn = [...t.messages].reverse().find((m) => m.dir === 'in');
    const subject = /^re:/i.test(t.subject) ? t.subject : `Re: ${t.subject}`;
    const messageId = `<${crypto.randomBytes(12).toString('hex')}@${this.domain}>`;
    return {
      email: { from: this.address(t.box), to: t.contact, subject, text: body, signature: staff, inReplyTo: lastIn ? lastIn.messageId : null, references: msgIds.slice(-10), messageId, quote: null, files: safeFiles.map((f) => ({ filename: f.name, content_type: f.type, content: f.content })) },
      message: { id: newId(), dir: 'out', messageId, from: this.address(t.box), to: [t.contact], subject, text: body, at: Date.now(), by: staff, attachments: safeFiles.map(({ id, name, type, size, content }) => ({ id, name, type, size, content })) },
    };
  }

  /** A brand-new email from staff to someone (starts a conversation). */
  /** mine: the sender's own work address name (or null); shared: may they send from the team inboxes. */
  draftNew({ box, to, subject, text, attachments = [] }, staff, { mine = null, owner = null, shared = true, restricted = [] } = {}) {
    const want = String(box || '').toLowerCase();
    const personal = !!mine && want === mine;
    if (!personal && !shared && !(this.restrictedPerm(want) && restricted.includes(want))) throw err(403, mine ? `You can send from ${this.address(mine)}.` : "You don't have a work email yet.");
    const b = personal ? mine : this.boxesFor(restricted).includes(want) ? want : 'support';
    const contact = addr(to);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) throw err(400, 'Enter a valid email address.');
    const internalName = contact.endsWith(`@${this.domain}`) ? contact.slice(0, contact.lastIndexOf('@')) : '';
    const internal = internalName && this.accounts[internalName] ? this.accounts[internalName] : null;
    if (contact.endsWith(`@${this.domain}`) && !internal) throw err(400, 'You can send internally to a staff member’s work email, not a shared or system inbox.');
    const subj = clean(subject, 300).trim() || '(no subject)';
    const now = Date.now();
    const t = { id: newId(), box: b, owner: personal ? owner : null, contact, contactName: '', subject: subj, status: 'open', unread: 0, createdAt: now, updatedAt: now, messages: [] };
    const d = this.draftReply({ ...t, subject: subj }, text, staff, attachments);
    d.email.subject = subj;
    d.message.subject = subj;
    return { thread: t, internal: internal ? { name: internalName, ...internal } : null, ...d };
  }

  /** After a reply was sent: store it and mark the conversation answered. */
  deliverInternal(senderThread, message, recipient, senderAddress, senderName) {
    const now = message.at || Date.now();
    const t = {
      id: newId(), box: recipient.name, owner: recipient.userId, contact: senderAddress,
      contactName: senderName || senderAddress, subject: message.subject || '(no subject)',
      status: 'open', unread: 1, createdAt: now, updatedAt: now, messages: [],
      internal: true, internalPeerThreadId: senderThread.id,
    };
    senderThread.internal = true;
    senderThread.internalPeerThreadId = t.id;
    this.recordSent(senderThread, message);
    const incoming = {
      ...message, id: newId(), dir: 'in', from: senderAddress, fromName: senderName || '',
      to: [this.address(recipient.name)], at: now, by: undefined, internal: true,
      attachments: (message.attachments || []).map(({ content, ...a }) => ({ ...a, contentThreadId: senderThread.id })),
    };
    t.messages.push(incoming);
    this.threads.unshift(t);
    if (this.threads.length > MAX_THREADS) this.threads.pop();
    return t;
  }

  deliverInternalReply(thread, message, senderName) {
    const peer = this.threads.find((item) => item.id === thread.internalPeerThreadId && item.internal);
    if (!peer) throw err(409, 'The other side of this internal conversation is no longer available.');
    this.recordSent(thread, message);
    const incoming = {
      ...message, id: newId(), dir: 'in', from: this.address(thread.box), fromName: senderName || '',
      to: [peer.contact], at: message.at || Date.now(), by: undefined, internal: true,
      attachments: (message.attachments || []).map(({ content, ...a }) => ({ ...a, contentThreadId: thread.id })),
    };
    peer.messages.push(incoming);
    if (peer.messages.length > MAX_MESSAGES) peer.messages.shift();
    peer.updatedAt = incoming.at;
    peer.unread = (peer.unread || 0) + 1;
    peer.status = 'open';
    return peer;
  }

  recordSent(t, message) {
    t.messages.push(message);
    if (t.messages.length > MAX_MESSAGES) t.messages.shift();
    t.updatedAt = message.at;
    t.unread = 0;
    if (!this.threads.includes(t)) this.threads.unshift(t);
  }

  setStatus(t, status) {
    if (!['open', 'closed'].includes(status)) throw err(400, 'Status is open or closed.');
    t.status = status;
    if (status === 'closed') t.unread = 0;
  }

  markRead(t) {
    t.unread = 0;
  }

  /** "Mark as unread": keeps it bold in the list until it's opened again. */
  /**
   * Assigns a team-inbox conversation to a staff member (user: { id, username }), or unassigns it (null).
   * Personal work inboxes can't be assigned: they already belong to one person. Returns true if it changed.
   */
  assign(t, user, by, now = Date.now()) {
    if (t.owner) throw err(400, "Work inbox email belongs to its owner and can't be assigned.");
    const before = t.assignee ? t.assignee.userId : null;
    const after = user ? user.id : null;
    if (before === after) return false;
    t.assignee = user ? { userId: user.id, username: user.username, by: by || '', at: now } : null;
    // A short history on the conversation: who moved it to whom, and when.
    t.events = [...(t.events || []), { type: 'assign', to: user ? user.username : null, by: by || '', at: now }].slice(-50);
    return true;
  }

  /** Conversations assigned to this person that are still open (for the menu count and their list). */
  assignedCount(userId) {
    return this.threads.reduce((n, t) => n + (t.status === 'open' && t.assignee && t.assignee.userId === userId ? 1 : 0), 0);
  }

  markUnread(t) {
    t.unread = Math.max(1, t.unread || 0);
    if (t.status === 'closed') t.status = 'open';
  }

  unreadCount(viewer = { userId: null, shared: true }) {
    // `all` is deliberately not passed: mail.staff.read lets someone open another staff member's work
    // inbox on purpose, and that is logged - it should not quietly inflate their unread badge. A
    // restricted inbox does count, because it is the holder's own job to answer it.
    return this.threads.reduce((n, t) => n + (t.status === 'open' && this.canSee(t, viewer.userId, viewer.shared, false, viewer.restricted || []) ? t.unread || 0 : 0), 0);
  }
}

module.exports = { Mailbox, verifySvix, htmlToText, sanitizeEmailHtml, baseSubject, RESTRICTED_BOXES, MAIL_LIST_LIMIT };
