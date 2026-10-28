'use strict';
// Tree Host's Kick channel on the stream overlays, through Kick's official Public API (https://docs.kick.com).
//
//   - An app access token (client credentials: TREEHOST_KICK_CLIENT_ID / _SECRET from kick.com/settings/developer)
//     subscribes this app to the channel's events (TREEHOST_KICK_CHANNEL, e.g. "treehost").
//   - Kick posts each event to POST /api/kick/webhook. Every request is checked against Kick's signature (RSA SHA-256
//     over "<message id>.<timestamp>.<raw body>", with the public key from /public/v1/public-key) before it's used.
//   - The overlays (public/overlay/kick-*.html) read GET /api/overlay/kick: chat, follows, subs, gifts, Kicks, and
//     whether the stream is live with how many watching.
//
//   - Channel point rewards: the owner connects the Kick account once (OAuth with PKCE, scopes for rewards only), and
//     the site creates Tree Host's rewards on the channel (REWARDS below). Redemptions arrive as webhooks like the
//     rest: they pop up on the Kick alerts, and the Minecraft ones run a fixed command on the stream's server.
//
// Nothing here can post to chat, read the stream key or moderate: the app token only reads and subscribes, and the
// account token only manages rewards. The stream key that Kick's channel API returns is never kept or passed on.

const crypto = require('crypto');

const ID_URL = 'https://id.kick.com';
const API = 'https://api.kick.com/public/v1';
const EVENTS = [
  'channel.reward.redemption.updated', 'chat.message.sent', 'channel.followed', 'channel.subscription.new', 'channel.subscription.renewal',
  'channel.subscription.gifts', 'kicks.gifted', 'livestream.status.updated', 'livestream.metadata.updated', 'moderation.banned',
];
/** The account sign-in asks for these only (no chat, stream key, moderation or ads). */
const SCOPES = ['user:read', 'channel:read', 'channel:rewards:read', 'channel:rewards:write', 'events:subscribe'];

/** Tree Host's channel point rewards (Kick: title up to 50, description up to 200). `mc`: commands run on the stream's
 * Minecraft server when redeemed ({player} is the streamer's Minecraft name); only made when that server is set up.
 * Viewers' words never go into a command. */
const REWARDS = [
  { key: 'hydrate', title: 'Hydrate! 💧', cost: 300, color: '#1d9bf0', description: "Make the streamer stop whatever they're doing and take a big sip of water. Stay hydrated, builders! 💧" },
  { key: 'question', title: 'Ask a question on screen ❓', cost: 800, input: true, color: '#53fc18', description: "Ask anything: hosting, Minecraft servers, plugins, coding or running Tree Host. Your question pops up on stream and gets answered live. Keep it friendly!" },
  { key: 'feature', title: 'Suggest a Tree Host feature 💡', cost: 1500, input: true, color: '#f5c542', description: "Got an idea for Tree Host? Type it in. It shows on stream, we talk about it live and it goes on the team's list. The best ideas get built!" },
  { key: 'topic', title: 'Pick what we do next 🗳️', cost: 2000, input: true, color: '#9cc4ff', description: "You choose what happens next: a feature to build, a plugin to test or something to play. Type it in and it shows on stream." },
  { key: 'shoutout', title: 'Shout out your channel 📣', cost: 5000, input: true, color: '#ff7ab2', description: "Type your Kick, YouTube or Twitch channel name and get a shoutout on stream, so everyone watching can go follow you." },
  { key: 'day', title: 'Make it day in Minecraft ☀️', cost: 700, color: '#ffd84a', mc: ['time set day'], description: "The sun comes up on the Minecraft server we're playing on. Happens instantly, right on stream. ☀️" },
  { key: 'night', title: 'Make it night in Minecraft 🌙', cost: 1000, color: '#3b3f8f', mc: ['time set midnight'], description: "Instant midnight on the Minecraft server we're playing on. The mobs come out and the streamer has to survive. Good luck! 🌙" },
  { key: 'storm', title: 'Summon a thunderstorm ⛈️', cost: 1500, color: '#5d6b8a', mc: ['weather thunder 300'], description: "Summon five minutes of thunder, rain and lightning on the Minecraft server we're playing on. Very dramatic. ⛈️" },
  { key: 'diamond', title: 'Give the streamer a diamond 💎', cost: 1200, color: '#5fc9e8', mc: ['give {player} minecraft:diamond 1'], description: "Send one shiny diamond straight into the streamer's Minecraft inventory. Every diamond helps! 💎" },
  { key: 'chickens', title: 'Chicken rain 🐔', cost: 2500, color: '#ffffff', mc: Array(6).fill('execute at {player} run summon minecraft:chicken ~ ~12 ~'), description: "Six chickens fall out of the sky right on top of the streamer in Minecraft. Pure chaos. 🐔" },
  { key: 'creeper', title: 'Spawn a creeper next to me 💥', cost: 3000, color: '#2c9a5c', mc: ['execute at {player} run summon minecraft:creeper ~3 ~ ~'], description: "A creeper spawns right next to the streamer in Minecraft. Will they hear the hiss in time? 💥" },
];

const CHAT_KEEP = 60;
const EVENTS_KEEP = 50;

const str = (v, max = 200) => String(v ?? '').slice(0, max);
const userName = (u) => (u && !u.is_anonymous && u.username ? str(u.username, 40) : null);
const color = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : null);

/** "hi [emote:4148074:HYPERCLAP] gg" -> [{ t: 'hi ' }, { e: '4148074', n: 'HYPERCLAP' }, { t: ' gg' }] */
function chatParts(content) {
  const out = [];
  const text = str(content, 500);
  const re = /\[emote:(\d{1,12}):([^\]\s]{1,40})\]/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) out.push({ t: text.slice(at, m.index) });
    out.push({ e: m[1], n: m[2] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ t: text.slice(at) });
  return out;
}

/** A Kick username or address as Kick's channel slug: "Tree_Host", "tree_host" and "kick.com/tree-host" are all "tree-host". */
function kickSlug(v) {
  return String(v || '').trim().replace(/^.*kick\.com\//i, '').split(/[/?#]/)[0].toLowerCase().replace(/_/g, '-').replace(/[^a-z0-9-]/g, '').slice(0, 25);
}

/** Kick's public key as PEM (the endpoint may give the PEM itself or the bare base64). */
function toPem(key) {
  const k = String(key || '').trim();
  if (k.includes('BEGIN')) return k;
  return `-----BEGIN PUBLIC KEY-----\n${k.replace(/\s+/g, '').match(/.{1,64}/g).join('\n')}\n-----END PUBLIC KEY-----\n`;
}

class Kick {
  constructor({ clientId = '', clientSecret = '', channel = '', fetch: fetchFn = globalThis.fetch, now = Date.now, log = () => {} } = {}) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.slug = kickSlug(channel);
    this.fetch = fetchFn;
    this.now = now;
    this.log = log;
    this.tok = null; // { value, until }
    this.key = null; // { pem, at }
    this.broadcasterId = null;
    this.state = { live: false, viewers: null, title: '', category: '', followers: null, checkedAt: 0, followersAt: 0 };
    this.seq = this.now(); // starts at the time, not 0: still going up after a restart, so open overlays keep up
    this.chat = [];
    this.events = [];
    this.seen = new Set();
    this.lastWebhookAt = 0;
    this.subscribed = [];
    this.lastError = '';
    this.auth = null; // the channel owner's account token (rewards): { access, refresh, until, user: { id, name } }
    this.onAuth = () => {}; // saves this.auth (set by the server)
    this.onReward = () => {}; // a redemption to act on (set by the server)
    this.redeemed = new Set();
    this.received = {}; // event type -> how many Kick has sent since the site started (shown on the overlay page)
  }

  get configured() {
    return !!(this.clientId && this.clientSecret && this.slug);
  }

  async token() {
    if (this.tok && this.now() < this.tok.until) return this.tok.value;
    const r = await this.fetch(`${ID_URL}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: this.clientId, client_secret: this.clientSecret }).toString(),
      signal: AbortSignal.timeout(10000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(`Kick sign-in failed (${r.status}): check TREEHOST_KICK_CLIENT_ID and _SECRET`);
    this.tok = { value: j.access_token, until: this.now() + Math.max(60, Number(j.expires_in) || 3600) * 1000 - 60000 };
    return this.tok.value;
  }

  async api(method, path, body) {
    const r = await this.fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${await this.token()}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
    if (r.status === 401) this.tok = null;
    if (r.status === 204) return {};
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Kick ${method} ${path.split('?')[0]}: ${r.status} ${str(j.message, 120)}`);
    return j;
  }

  // ---------- the channel owner's account (channel point rewards) ----------

  /** Where to send the owner to connect the Kick account. Returns { url, verifier } (keep the verifier for the callback). */
  authorize(redirectUri, state) {
    const verifier = crypto.randomBytes(48).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const q = new URLSearchParams({ response_type: 'code', client_id: this.clientId, redirect_uri: redirectUri, scope: SCOPES.join(' '), code_challenge: challenge, code_challenge_method: 'S256', state });
    return { url: `${ID_URL}/oauth/authorize?${q}`, verifier };
  }

  async tokenRequest(params) {
    const r = await this.fetch(`${ID_URL}/oauth/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.clientId, client_secret: this.clientSecret, ...params }).toString(), signal: AbortSignal.timeout(10000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(`Kick said no (${r.status}${j.error ? `: ${str(j.error_description || j.error, 120)}` : ''})`);
    return j;
  }

  setAuth(j, user) {
    this.auth = { access: j.access_token, refresh: j.refresh_token || (this.auth && this.auth.refresh) || null, until: this.now() + Math.max(60, Number(j.expires_in) || 3600) * 1000 - 60000, user: user || (this.auth && this.auth.user) || null };
    this.onAuth(this.auth);
  }

  /** The callback: swap the code for the account token, and check it's the channel's own account. */
  async connect(code, verifier, redirectUri) {
    const j = await this.tokenRequest({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri });
    const me = await this.fetch(`${API}/users`, { headers: { Authorization: `Bearer ${j.access_token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) }).then((r) => r.json()).catch(() => ({}));
    const u = Array.isArray(me.data) ? me.data[0] : null;
    const name = u && str(u.name || u.username, 40);
    if (name && this.slug && kickSlug(name) !== this.slug) throw new Error(`That's the Kick account "${name}", but the overlays are for kick.com/${this.slug}. Sign in to Kick as ${this.slug} and try again.`);
    this.setAuth(j, u ? { id: u.user_id, name } : null);
    return this.auth.user;
  }

  disconnect() {
    this.auth = null;
    this.onAuth(null);
  }

  async userApi(method, path, body) {
    if (!this.auth) throw new Error('Connect the Kick account first (Connect Kick account on the overlay page).');
    if (this.now() >= this.auth.until) {
      if (!this.auth.refresh) throw new Error('The Kick account connection ran out: connect it again.');
      this.setAuth(await this.tokenRequest({ grant_type: 'refresh_token', refresh_token: this.auth.refresh }));
    }
    const r = await this.fetch(`${API}${path}`, {
      method, headers: { Authorization: `Bearer ${this.auth.access}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000),
    });
    if (r.status === 204) return {};
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { this.auth.until = 0; throw new Error('Kick turned down the account connection: connect it again.'); }
    if (!r.ok) throw new Error(`Kick ${method} ${path.split('?')[0]}: ${r.status} ${str(j.message, 120)}`);
    return j;
  }

  /** Creates Tree Host's rewards that the channel doesn't have yet (by title). Minecraft ones only with `minecraft`. */
  async syncRewards({ minecraft = false } = {}) {
    const have = await this.userApi('GET', '/channels/rewards');
    const titles = new Set((have.data || []).map((r) => String(r.title || '').toLowerCase()));
    const want = REWARDS.filter((r) => minecraft || !r.mc);
    const created = [];
    const errors = [];
    for (const r of want) {
      if (titles.has(r.title.toLowerCase())) continue;
      if (titles.size + created.length >= 50) { errors.push(`${r.title}: Kick allows 50 rewards`); break; }
      try {
        await this.userApi('POST', '/channels/rewards', {
          title: r.title, description: r.description, cost: r.cost, background_color: r.color, is_enabled: true,
          is_user_input_required: !!r.input, should_redemptions_skip_request_queue: true,
        });
        created.push(r.title);
      } catch (e) {
        errors.push(`${r.title}: ${e.message}`);
      }
    }
    return { created, already: want.filter((r) => titles.has(r.title.toLowerCase())).map((r) => r.title), errors };
  }

  /** The channel: its broadcaster id, and whether it's live, with viewers, title and category. */
  async lookup() {
    const j = await this.api('GET', `/channels?slug=${encodeURIComponent(this.slug)}`);
    const c = Array.isArray(j.data) ? j.data[0] : null;
    if (!c) throw new Error(`No Kick channel called "${this.slug}"`);
    this.broadcasterId = c.broadcaster_user_id;
    const s = c.stream || {};
    Object.assign(this.state, {
      live: !!s.is_live,
      startedAt: s.is_live && s.start_time ? Date.parse(s.start_time) || null : null,
      viewers: s.is_live && Number.isFinite(s.viewer_count) ? s.viewer_count : null,
      title: str(c.stream_title, 140),
      category: str(c.category && c.category.name, 60),
      checkedAt: this.now(),
    });
    return c;
  }

  /** Followers: not in the public API, so read from the channel's public page data. Best effort. */
  async followers() {
    try {
      const r = await this.fetch(`https://kick.com/api/v2/channels/${encodeURIComponent(this.slug)}`, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: '*/*' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) return;
      const j = await r.json();
      const n = Number(j.followers_count ?? j.followersCount);
      if (Number.isFinite(n)) this.state.followers = n;
    } catch {}
    this.state.followersAt = this.now();
  }

  /** Keeps the live state fresh for the overlays (at most every 30 s; followers every 2 minutes). Never waits. */
  refresh() {
    if (!this.configured || this.busy) return;
    const now = this.now();
    const jobs = [];
    if (now - this.state.checkedAt > 30000) jobs.push(this.lookup());
    if (now - this.state.followersAt > 120000) jobs.push(this.followers());
    if (!jobs.length) return;
    this.busy = Promise.allSettled(jobs).then((r) => {
      const bad = r.find((x) => x.status === 'rejected');
      if (bad) this.lastError = bad.reason.message;
      this.state.checkedAt = Math.max(this.state.checkedAt, now); // a failure waits 30 s too
      this.busy = null;
    });
  }

  /** Subscribes this app to every event the overlays use (the ones it's missing). Run at start and every few hours:
   * Kick drops a subscription whose webhook keeps failing for a day. */
  async subscribe() {
    if (!this.configured) throw new Error('Kick is not set up: add TREEHOST_KICK_CLIENT_ID, TREEHOST_KICK_CLIENT_SECRET and TREEHOST_KICK_CHANNEL');
    await this.lookup();
    const have = await this.api('GET', `/events/subscriptions?broadcaster_user_id=${this.broadcasterId}`);
    const existing = new Set((have.data || []).filter((s) => s.method === 'webhook').map((s) => s.event));
    const missing = EVENTS.filter((e) => !existing.has(e));
    let errors = [];
    if (missing.length) {
      const r = await this.api('POST', '/events/subscriptions', { broadcaster_user_id: this.broadcasterId, method: 'webhook', events: missing.map((name) => ({ name, version: 1 })) });
      errors = (r.data || []).filter((x) => x.error).map((x) => `${x.name}: ${x.error}`);
    }
    this.subscribed = EVENTS.filter((e) => existing.has(e) || (missing.includes(e) && !errors.some((x) => x.startsWith(`${e}:`))));
    this.lastError = errors.join('; ');
    return { channel: this.slug, broadcasterId: this.broadcasterId, subscribed: this.subscribed, added: missing.filter((e) => this.subscribed.includes(e)), errors };
  }

  async publicKey(force = false) {
    if (!force && this.key && this.now() - this.key.at < 6 * 3600000) return this.key.pem;
    const r = await this.fetch(`${API}/public-key`, { signal: AbortSignal.timeout(10000) });
    const text = await r.text();
    let key = text;
    try { key = JSON.parse(text).data.public_key; } catch {}
    if (!r.ok || !key) throw new Error(`Kick public key: ${r.status}`);
    this.key = { pem: toPem(key), at: this.now() };
    return this.key.pem;
  }

  /** Is this webhook really from Kick? (The key is fetched again once if it fails: Kick may have rotated it.) */
  async verify(headers, raw) {
    const id = headers['kick-event-message-id'];
    const ts = headers['kick-event-message-timestamp'];
    const sig = headers['kick-event-signature'];
    if (!id || !ts || !sig) return false;
    const check = (pem) => {
      try {
        return crypto.createVerify('RSA-SHA256').update(`${id}.${ts}.${raw}`).verify(pem, String(sig), 'base64');
      } catch {
        return false;
      }
    };
    if (check(await this.publicKey())) return true;
    if (this.now() - this.key.at < 60000) return false; // just fetched: really a bad signature
    return check(await this.publicKey(true));
  }

  push(e) {
    this.events.push({ ...e, seq: ++this.seq, at: this.now() });
    if (this.events.length > EVENTS_KEEP) this.events.shift();
  }

  /** One webhook's event, already verified. Repeats (same message id) are ignored. */
  ingest(type, p, messageId) {
    if (messageId) {
      if (this.seen.has(messageId)) return false;
      this.seen.add(messageId);
      if (this.seen.size > 1000) this.seen.delete(this.seen.values().next().value);
    }
    this.lastWebhookAt = this.now();
    this.received[type] = (this.received[type] || 0) + 1;
    p = p || {};
    switch (type) {
      case 'chat.message.sent': {
        const s = p.sender || {};
        const user = userName(s);
        if (!user) return false;
        const badges = ((s.identity && s.identity.badges) || []).map((b) => str(b.type, 20)).filter((b) => /^[a-z_]+$/.test(b)).slice(0, 4);
        this.chat.push({ seq: ++this.seq, id: str(p.message_id, 60), user, userId: s.user_id, color: color(s.identity && s.identity.username_color), badges, parts: chatParts(p.content), at: this.now() });
        if (this.chat.length > CHAT_KEEP) this.chat.shift();
        return true;
      }
      case 'channel.reward.redemption.updated': {
        // Once per redemption (it can arrive again when its status changes); a rejected one does nothing.
        const id = str(p.id, 60);
        if (!id || p.status === 'rejected' || this.redeemed.has(id)) return false;
        this.redeemed.add(id);
        if (this.redeemed.size > 1000) this.redeemed.delete(this.redeemed.values().next().value);
        const reward = p.reward || {};
        const preset = REWARDS.find((r) => r.title.toLowerCase() === String(reward.title || '').toLowerCase()) || null;
        const e = { type: 'reward', user: userName(p.redeemer), title: str(reward.title, 50), cost: Number(reward.cost) || 0, input: str(p.user_input, 140).trim(), key: preset ? preset.key : null };
        this.push(e);
        try { this.onReward(e, preset); } catch {}
        return true;
      }
      case 'moderation.banned': {
        // A banned or timed-out viewer's messages come off the screen at once.
        const gone = p.banned_user && p.banned_user.user_id;
        if (gone != null) this.chat = this.chat.filter((m) => m.userId !== gone);
        this.push({ type: 'clear', userId: gone });
        return true;
      }
      case 'channel.followed':
        this.push({ type: 'follow', user: userName(p.follower) });
        if (this.state.followers != null) this.state.followers += 1;
        return true;
      case 'channel.subscription.new':
        this.push({ type: 'sub', user: userName(p.subscriber), months: Number(p.duration) || 1 });
        return true;
      case 'channel.subscription.renewal':
        this.push({ type: 'resub', user: userName(p.subscriber), months: Number(p.duration) || 1 });
        return true;
      case 'channel.subscription.gifts':
        this.push({ type: 'gift', user: userName(p.gifter), count: Array.isArray(p.giftees) ? p.giftees.length : 1 });
        return true;
      case 'kicks.gifted': {
        const g = p.gift || {};
        this.push({ type: 'kicks', user: userName(p.sender), amount: Number(g.amount) || 0, name: str(g.name, 40), message: str(g.message, 140) });
        return true;
      }
      case 'livestream.status.updated':
        this.state.live = !!p.is_live;
        this.state.startedAt = p.is_live ? Date.parse(p.started_at || '') || this.now() : null;
        if (p.title) this.state.title = str(p.title, 140);
        if (!p.is_live) this.state.viewers = null;
        this.push({ type: p.is_live ? 'live' : 'offline' });
        return true;
      case 'livestream.metadata.updated': {
        const m = p.metadata || {};
        if (m.title) this.state.title = str(m.title, 140);
        if (m.category && m.category.name) this.state.category = str(m.category.name, 60);
        return true;
      }
      default:
        return false;
    }
  }

  /** A pretend alert from the overlay page, to check the Kick alerts in OBS before going live. Not counted as received. */
  test(type) {
    const SAMPLES = {
      follow: { type: 'follow', user: 'TestViewer' },
      sub: { type: 'sub', user: 'TestViewer', months: 1 },
      gift: { type: 'gift', user: 'TestViewer', count: 5 },
      kicks: { type: 'kicks', user: 'TestViewer', amount: 100, name: 'Test', message: 'This is a test alert' },
      reward: { type: 'reward', user: 'TestViewer', title: 'Ask a question on screen ❓', cost: 800, input: 'Is this the test alert?', key: 'question' },
    };
    if (!SAMPLES[type]) throw new Error(`Pick one of: ${Object.keys(SAMPLES).join(', ')}`);
    this.push({ ...SAMPLES[type], test: true });
    return { ok: true };
  }

  /** What the overlays read: the channel, the newest chat, and alerts after `since`. */
  view(since = 0) {
    return {
      configured: this.configured,
      channel: this.slug,
      url: this.slug ? `https://kick.com/${this.slug}` : null,
      live: this.state.live,
      viewers: this.state.viewers,
      followers: this.state.followers,
      title: this.state.title,
      startedAt: this.state.startedAt || null,
      category: this.state.category,
      seq: this.seq,
      chat: this.chat.slice(-30),
      events: this.events.filter((e) => e.seq > since),
    };
  }

  /** For the owner's overlay page: is it working? */
  status() {
    return {
      configured: this.configured, channel: this.slug, broadcasterId: this.broadcasterId, subscribed: this.subscribed,
      lastWebhookAt: this.lastWebhookAt || null, lastError: this.lastError || null, received: { ...this.received },
      account: this.auth ? { name: (this.auth.user && this.auth.user.name) || null, connected: true } : null,
    };
  }
}

module.exports = { Kick, EVENTS, REWARDS, SCOPES, chatParts, toPem, kickSlug };
