'use strict';
// The stream overlays' live state on the hosted site, so OBS can load them from https://demo.treehost.online instead
// of a server on the streaming PC: the segment on screen ("Now: ..."), the look, the full-screen scenes' words, the
// "starting in" countdown, today's segments, the challenge clock, and the song playing. Anyone can read it (it's what
// the stream shows); only staff change it (src/server.js checks), from the control page or the music player.
const crypto = require('crypto');
const store = require('./store');
const Challenge = require('./stream-challenge');

const THEMES = ['default', 'devlog', 'kick'];
const MODES = ['starting', 'brb', 'ending'];
const clean = (v, n) => String(v || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const httpError = (status, message) => Object.assign(new Error(message), { status });

class StreamOverlay {
  constructor() {
    this.topic = { text: '', sub: '', at: 0 };
    this.theme = 'kick'; // we stream on Kick: every overlay is in the Kick look unless another is picked
    this.scenes = {};
    this.countdownAt = 0;
    this.agenda = [];
    this.challenge = Challenge.create();
    this.nowPlaying = null; // from the music player on the streaming PC
    // The private key in the overlays' OBS links: without it (or the owner signed in) the overlays answer an error.
    // Made the first time the owner opens the overlay list; "New key" makes every old link stop working.
    this.key = null;
  }

  /** The key, made if there isn't one yet. */
  ensureKey() {
    if (!this.key) {
      this.key = crypto.randomBytes(18).toString('base64url');
      this.save();
    }
    return this.key;
  }

  /** A new key: every OBS link with the old one stops working. */
  rotateKey() {
    this.key = crypto.randomBytes(18).toString('base64url');
    this.save();
    return this.key;
  }

  /** Is this the overlay key? (Constant time, so it can't be guessed a character at a time.) */
  checkKey(k) {
    if (!this.key || typeof k !== 'string' || k.length !== this.key.length) return false;
    return crypto.timingSafeEqual(Buffer.from(k), Buffer.from(this.key));
  }

  async init() {
    const d = (await store.load('stream-overlay').catch(() => null)) || {};
    if (d.topic) this.topic = { ...this.topic, ...d.topic };
    // Saved as `look` since Kick became the default; an older `theme` (picked when Tree Host was the default) is left
    // behind once, so every overlay moves to the Kick look. Picking a look on the control page saves it again.
    if (THEMES.includes(d.look)) this.theme = d.look;
    if (d.scenes && typeof d.scenes === 'object') this.scenes = d.scenes;
    this.countdownAt = Number(d.countdownAt) || 0;
    if (Array.isArray(d.agenda)) this.agenda = d.agenda;
    if (d.challenge) this.challenge = Challenge.restore(d.challenge);
    if (typeof d.key === 'string' && d.key.length >= 16) this.key = d.key;
  }

  save() {
    return store.save('stream-overlay', { topic: this.topic, look: this.theme, scenes: this.scenes, countdownAt: this.countdownAt, agenda: this.agenda, challenge: this.challenge, key: this.key }).catch(() => {});
  }

  /** What the overlays read (the same shape as the local overlay server's /api/overlay). */
  view() {
    return { topic: this.topic, theme: this.theme, scenes: this.scenes, countdownAt: this.countdownAt, agenda: this.agenda, challenge: Challenge.view(this.challenge) };
  }

  setTopic(b) {
    this.topic = { text: clean(b.text, 60), sub: clean(b.sub, 90), at: Date.now() };
    this.save();
    return this.topic;
  }

  setTheme(b) {
    if (!THEMES.includes(b.theme)) throw httpError(400, `Pick one of: ${THEMES.join(', ')}`);
    this.theme = b.theme;
    this.save();
    return { theme: this.theme };
  }

  /** The full-screen scenes' words, the countdown and today's segments (one route on the local server). */
  setScene(kind, b) {
    if (kind === 'scene') {
      if (!MODES.includes(b.mode)) throw httpError(400, `Pick one of: ${MODES.join(', ')}`);
      this.scenes = { ...this.scenes, [b.mode]: { kicker: clean(b.kicker, 40), title: clean(b.title, 60), tag: clean(b.tag, 90) } };
    } else if (kind === 'countdown') {
      const minutes = Number(b.minutes);
      if (!Number.isFinite(minutes) || minutes < 0 || minutes > 180) throw httpError(400, 'Minutes from 0 to 180');
      this.countdownAt = minutes ? Date.now() + minutes * 60000 : 0;
    } else {
      if (!Array.isArray(b.items)) throw httpError(400, 'Send items');
      this.agenda = b.items.map((t) => clean(t, 40)).filter(Boolean).slice(0, 8);
    }
    this.save();
    return { scenes: this.scenes, countdownAt: this.countdownAt, agenda: this.agenda };
  }

  applyChallenge(b) {
    this.challenge = Challenge.apply(this.challenge, b);
    this.save();
    return Challenge.view(this.challenge);
  }

  /** The music player on the streaming PC says what's playing (kept in memory: it's sent again on every change). */
  setNowPlaying(b) {
    const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    this.nowPlaying = {
      playing: !!b.playing, key: clean(b.key, 80) || null, title: clean(b.title, 80) || null,
      duration: n(b.duration), position: n(b.position), at: n(b.at) || Date.now(), loop: !!b.loop, changed: n(b.changed),
    };
    return this.nowPlaying;
  }
}

module.exports = { StreamOverlay, THEMES, MODES };
