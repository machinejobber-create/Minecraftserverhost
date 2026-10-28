'use strict';
// Shareable per-server stats page (feature: "player-facing metrics"). The owner turns on sharing,
// gets a link like /s/<serverId>/<token>, and anyone with it sees: players online now, peak players
// over the last 24h, TPS-ish CPU/mem history and the server's name/icon. Read-only, unguessable,
// no account needed. Turning sharing off kills the old link immediately (token is regenerated).

const crypto = require('crypto');

const token = () => crypto.randomBytes(12).toString('base64url');

function enable(inst) {
  if (!inst.cfg.share) inst.cfg.share = { token: token(), enabledAt: Date.now() };
  else inst.cfg.share.enabledAt = Date.now();
  return `/s/${inst.cfg.id}/${inst.cfg.share.token}`;
}

function disable(inst) {
  inst.cfg.share = null;
}

/** The token check; also refuses suspended/moderated servers so a banned server can't be advertised. */
function check(inst, id, t) {
  if (!inst || !inst.cfg.share || !inst.cfg.share.token) return false;
  if (inst.cfg.id !== id) return false;
  if (inst.cfg.moderation || inst.cfg.suspended) return false;
  return crypto.timingSafeEqual(Buffer.from(inst.cfg.share.token), Buffer.from(String(t || ''))) && String(t).length === inst.cfg.share.token.length;
}

/** The public payload: same numbers the owner sees, minus addresses and settings. */
function publicStats(inst) {
  const s = inst.stats || [];
  const last24 = s.filter((x) => Date.now() - x.t < 24 * 3600 * 1000);
  const peak = last24.reduce((m, x) => Math.max(m, x.players || 0), 0);
  return {
    name: inst.cfg.name,
    icon: inst.cfg.iconAt || null,
    type: inst.provider.label,
    version: inst.cfg.version,
    online: !!inst.proc && inst.status === 'running',
    players: [...(inst.players || [])].slice(0, 50),
    playerCount: (inst.players || []).size,
    peak24h: peak,
    samples: last24.map((x) => ({ t: x.t, mem: x.mem, cpu: x.cpu, players: x.players })),
    motd: null,
  };
}

module.exports = { enable, disable, check, publicStats, token };
