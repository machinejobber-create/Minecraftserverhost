'use strict';
// Per-server Discord webhooks (feature: "your server's events in YOUR Discord"). The owner pastes
// a webhook URL in Settings; Tree Host posts there when this server crashes, auto-restarts,
// finishes a backup, or is restored. Customer events stay private (activity.js never sees them).
//
// The URL is stored per server in cfg.serverWebhook. Escaping, the URL rule and the posting itself
// all live in src/discord-embed.js, so this file only has to decide what each event should say.

const { COLOR, plain, plainTitle, field, embed, message, post, valid } = require('./discord-embed');

/** Colour and lead-in per event, so a glance at the stripe says what happened. */
const KINDS = {
  crash: { color: 'red', emoji: '💥', label: 'Crashed' },
  restart: { color: 'amber', emoji: '⚡', label: 'Restarting' },
  backup: { color: 'purple', emoji: '💾', label: 'Backup' },
  restore: { color: 'green', emoji: '♻️', label: 'Restored' },
  start: { color: 'green', emoji: '🟢', label: 'Started' },
  stop: { color: 'grey', emoji: '⚪', label: 'Stopped' },
  test: { color: 'blue', emoji: '👋', label: 'Connected' },
};

/** "2d 4h", "6m" - short enough for an inline field. */
function uptime(since) {
  const ms = Date.now() - Number(since || 0);
  if (!since || ms < 0) return '';
  const m = Math.floor(ms / 60000);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/**
 * The state of the server at the moment the thing happened.
 *
 * It is here because the question anybody asks on seeing "crashed" is "was anyone on it?", and the
 * answer is already in hand - sending it means they do not have to open the panel to find out.
 */
function stateFields(inst) {
  const c = inst.cfg || {};
  const players = [...(inst.players || [])];
  return [
    field('Status', inst.status || 'unknown', true),
    field('Players', players.length ? `${players.length} online` : 'Nobody on', true),
    field('Uptime', uptime(inst.startedAt), true),
    field('Version', [c.type, c.version].filter(Boolean).join(' '), true),
    field('Memory', c.ram ? (c.ram >= 1024 ? `${(c.ram / 1024).toFixed(c.ram % 1024 ? 1 : 0)} GB` : `${c.ram} MB`) : '', true),
    // Names only when there are few enough to be useful rather than a wall.
    players.length && players.length <= 10 ? field('Who is on', players.map((p) => plain(p, 16)).join(', ')) : null,
  ];
}

/**
 * Fire-and-forget notify; never throws into the caller's flow.
 *
 * `onDead` lets the caller switch a webhook off once Discord says it is gone, instead of posting
 * into nothing forever - see src/server.js, which clears cfg.serverWebhook and tells the owner.
 */
function notify(inst, kind, description, { onDead = null, panelUrl = '' } = {}) {
  const url = inst.cfg.serverWebhook;
  if (!url || !valid(url)) return Promise.resolve({ ok: false });
  const k = KINDS[kind] || KINDS.start;
  return post(url, message(embed({
    author: 'Tree Host',
    title: `${k.emoji} ${plainTitle(inst.cfg.name, 60)} — ${k.label}`,
    // The name is escaped and mentions are stripped: a server name is free text the owner typed,
    // and this embed renders in a Discord we do not control.
    description: description ? plain(description, 600) : '',
    color: k.color,
    ...(panelUrl ? { url: panelUrl } : {}),
    fields: stateFields(inst),
    footer: 'Tree Host',
  }))).then((r) => {
    if (!r.ok) {
      inst.sysLog(`Could not post to the server's Discord webhook (${r.message}).`);
      if (r.gone && onDead) { try { onDead(r); } catch {} }
    }
    return r;
  });
}

/** Sent once when a webhook is saved, so a wrong URL is found now and not during an outage. */
async function setWebhook(inst, url) {
  const text = String(url || '').trim();
  if (!text) {
    inst.cfg.serverWebhook = null;
    return { ok: true, connected: false };
  }
  const checked = require('./discord-embed').checkWebhook(text);
  if (!checked.ok) throw Object.assign(new Error(checked.message), { status: 400 });

  const r = await post(checked.url, message(embed({
    author: 'Tree Host',
    title: `${KINDS.test.emoji} ${plainTitle(inst.cfg.name, 60)} — Connected`,
    description: `This channel will get updates about **${plain(inst.cfg.name, 60)}**: crashes, automatic restarts, backups and restores.`,
    color: KINDS.test.color,
    fields: stateFields(inst),
    footer: 'Tree Host',
  })));
  if (!r.ok) throw Object.assign(new Error(r.message), { status: r.gone ? 400 : 502 });

  inst.cfg.serverWebhook = checked.url;
  return { ok: true, connected: true };
}

module.exports = { notify, setWebhook, valid, KINDS, uptime, stateFields };
