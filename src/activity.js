'use strict';
// Team activity feed ("who did what, when") plus Discord notifications for the events the team cares about.
const crypto = require('crypto');
const store = require('./store');
const hook = require('./discord-embed');

const MAX_EVENTS = 1000;

// Events a team can choose to get in Discord (keys match the "kind" of logged events).
const NOTIFY_KINDS = {
  crash: 'A server crashes',
  deploy: 'A plugin build is deployed',
  start: 'A server is started',
  stop: 'A server is stopped',
  claim: 'Someone starts or stops testing on a server',
  backup: 'A backup is made or restored',
  server: 'A server is created or deleted',
  people: 'Someone signs up or joins the staff',
  billing: 'A plan is bought, a payment fails or a plan ends',
  moderation: 'A customer appeals a staff action',
  security: 'A security event: IP blocked, attack detected, sessions revoked',
};

// Colour and a lead-in icon per kind, so the feed is readable at a glance in Discord rather than
// eleven identical green bars.
const LOOK = {
  crash: { color: 'red', emoji: '💥', label: 'Crash' },
  deploy: { color: 'blue', emoji: '🚀', label: 'Deploy' },
  start: { color: 'green', emoji: '🟢', label: 'Server started' },
  stop: { color: 'grey', emoji: '⚪', label: 'Server stopped' },
  claim: { color: 'green', emoji: '🔧', label: 'Testing' },
  backup: { color: 'purple', emoji: '💾', label: 'Backup' },
  server: { color: 'green', emoji: '🗄️', label: 'Server' },
  people: { color: 'green', emoji: '👤', label: 'People' },
  billing: { color: 'gold', emoji: '💳', label: 'Billing' },
  moderation: { color: 'red', emoji: '⚖️', label: 'Moderation' },
  security: { color: 'red', emoji: '🛡️', label: 'Security' },
};

class Activity {
  constructor() {
    this.events = [];
    this.settings = { discordWebhook: '', kinds: { crash: true, deploy: true, people: true, claim: true, billing: true } };
    this.listeners = new Set();
  }

  async init() {
    // Saved keyed by event id (older saves are a list); either way, back into time order.
    this.events = Object.values((await store.load('activity')) || {})
      .filter((e) => e && typeof e === 'object')
      .sort((a, b) => (a.t || 0) - (b.t || 0));
    const st = (await store.load('notifications')) || {};
    this.settings = { ...this.settings, ...st, kinds: { ...this.settings.kinds, ...(st.kinds || {}) } };
  }

  save() {
    // At most every 2 s, never pushed back by later events (a busy host logs more often than that).
    if (this.timer) return;
    // Keyed by id, not a list: dropping the oldest event would shift every index and resend all 1,000 events;
    // keyed, a new event is one small database update (store.js sends only what changed).
    this.timer = setTimeout(() => {
      this.timer = null;
      const byId = {};
      this.events.forEach((e, i) => (byId[e.id || `e${e.t || 0}-${i}`] = e));
      store.save('activity', byId).catch(() => {});
    }, 2000);
  }

  /**
   * Records an event. kind: one of NOTIFY_KINDS (or 'other'); who: username or 'Tree Host';
   * server: an Instance (optional); text: human-readable sentence.
   */
  log(kind, who, text, server) {
    const e = {
      id: crypto.randomBytes(6).toString('hex'),
      t: Date.now(),
      kind,
      who: who || 'Tree Host',
      text,
      serverId: server ? server.cfg.id : null,
      serverName: server ? server.cfg.name : null,
      space: server ? server.cfg.space || 'team' : null,
      owner: server ? server.cfg.owner || null : null,
    };
    this.events.push(e);
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    this.save();
    for (const fn of this.listeners) fn(e);
    // Solo and customer servers are private: never announce them in the staff Discord (crashes excepted for support).
    const privateSpace = e.space === 'solo' || (e.space === 'customer' && kind !== 'crash');
    if (this.settings.discordWebhook && this.settings.kinds[kind] && !privateSpace) this.discord(e).catch(() => {});
    return e;
  }

  /**
   * One event, posted to the staff Discord.
   *
   * Everything interpolated here was typed by somebody else: a server name is free text up to 40
   * characters that a customer chooses, and customer crashes DO reach this staff webhook. It went
   * in unescaped, so a name full of markdown could restyle the message the team reads. It does not
   * ping - mentions inside an embed never do - but "it only mangles the message" is a thin reason
   * to skip escaping on the one field a stranger controls.
   */
  async discord(e) {
    const look = LOOK[e.kind] || { color: 'green', emoji: '•', label: e.kind };
    const r = await hook.post(this.settings.discordWebhook, hook.message(hook.embed({
      author: 'Tree Host activity',
      title: `${look.emoji} ${look.label}`,
      description: `**${hook.plain(e.who, 40)}** ${hook.plain(e.text, 500)}`,
      color: look.color,
      fields: [
        hook.field('Server', hook.plain(e.serverName, 40), true),
        hook.field('Where', e.space === 'customer' ? 'A customer server' : e.space === 'solo' ? 'A personal server' : e.space || '', true),
      ],
      footer: 'Tree Host',
      timestamp: e.t,
    })));
    // A webhook Discord says is gone is cleared, so the team is told once on the settings page
    // rather than silently losing every notification from then on.
    if (!r.ok && r.gone) {
      this.settings.discordWebhook = '';
      this.settings.lastError = r.message;
      await store.save('notifications', this.settings);
    } else if (!r.ok) {
      this.settings.lastError = r.message;
    } else if (this.settings.lastError) {
      delete this.settings.lastError;
    }
    return r;
  }

  async setSettings({ discordWebhook, kinds }) {
    if (discordWebhook !== undefined) {
      const url = String(discordWebhook || '').trim();
      if (url) {
        const checked = hook.checkWebhook(url);
        if (!checked.ok) throw Object.assign(new Error(checked.message), { status: 400 });
        this.settings.discordWebhook = checked.url;
      } else {
        this.settings.discordWebhook = '';
      }
      delete this.settings.lastError;
    }
    if (kinds && typeof kinds === 'object') {
      for (const k of Object.keys(NOTIFY_KINDS)) if (kinds[k] !== undefined) this.settings.kinds[k] = !!kinds[k];
    }
    await store.save('notifications', this.settings);
    return this.publicSettings();
  }

  /** The staff Discord webhook, for modules that post their own richer embeds (in-game reports). */
  staffWebhook() {
    return this.settings.discordWebhook || '';
  }

  publicSettings() {
    return { discordConnected: !!this.settings.discordWebhook, kinds: this.settings.kinds, available: NOTIFY_KINDS, lastError: this.settings.lastError || null };
  }

  async testDiscord(who) {
    if (!this.settings.discordWebhook) throw Object.assign(new Error('Add a Discord webhook link first.'), { status: 400 });
    const res = await fetch(this.settings.discordWebhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'Tree Host', content: `👋 Test message from Tree Host, sent by **${who}**. Notifications are working!` }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw Object.assign(new Error(`Discord answered ${res.status}. Check the webhook link.`), { status: 400 });
  }
}

module.exports = { Activity, NOTIFY_KINDS };
