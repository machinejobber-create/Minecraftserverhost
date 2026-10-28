'use strict';
// Watches the website for the bot: is it up, and how much has the launch fund raised? Everything here is plain data,
// so bot.js only has to post what it returns.
const TIMEOUT_MS = 20000;
// Two readings a minute apart, so one slow answer doesn't ping everyone.
const READINGS_TO_CHANGE = 2;
// Anyone can reach Discord if their internet works, so a site that fails while this answers is really the site.
const REFERENCE_URL = 'https://discord.com/api/v10/gateway';

const unknown = (why) => ({ state: null, why });

async function get(url, fetchImpl, timeoutMs) {
  return fetchImpl(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
}

/**
 * One look at the site: { state: 'online' | 'degraded' | 'outage', problems } or, when this machine can't tell,
 * { state: null, why }. Only a failure that must be the site's own counts as an outage.
 */
async function readStatus({ siteUrl, fetchImpl = fetch, timeoutMs = TIMEOUT_MS, referenceUrl = REFERENCE_URL }) {
  let response;
  try {
    response = await get(new URL('/api/public/status', siteUrl), fetchImpl, timeoutMs);
  } catch (e) {
    // A broken TLS answer is an internet provider's filter in the way (Spectrum's Security Shield does this), not an outage.
    const code = (e.cause && e.cause.code) || '';
    if (/^(ERR_SSL_|ERR_TLS_|CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_VERIFY)/.test(code)) return unknown(`a TLS problem on this connection (${code})`);
    const online = await get(new URL(referenceUrl), fetchImpl, timeoutMs).then(() => true, () => false);
    return online ? { state: 'outage', problems: [] } : unknown('this machine seems to be offline');
  }
  if (response.status >= 500) return { state: 'outage', problems: [] };
  if (!response.ok) return unknown(`the site answered ${response.status}`);
  const data = await response.json().catch(() => null);
  if (!data || !Array.isArray(data.services)) return unknown('the site sent an unreadable status');
  const problems = data.services.filter((s) => s && s.ok === false).map((s) => String(s.label || s.id).slice(0, 60));
  return { state: problems.length ? 'degraded' : 'online', problems };
}

/**
 * Takes a reading and returns { watch, change }: the state to save, and what changed if it should be posted.
 * The first reading only sets the starting point, because nothing has changed yet.
 */
function nextWatch(watch, reading, now = Date.now()) {
  const current = watch && watch.current;
  if (!reading.state) return { watch: { ...watch, pending: null, count: 0 }, change: null };
  if (!current) return { watch: { ...watch, current: reading.state, since: now, pending: null, count: 0 }, change: null };
  if (reading.state === current) return { watch: { ...watch, pending: null, count: 0 }, change: null };
  const count = watch.pending === reading.state ? watch.count + 1 : 1;
  if (count < READINGS_TO_CHANGE) return { watch: { ...watch, pending: reading.state, count }, change: null };
  return {
    watch: { ...watch, current: reading.state, since: now, pending: null, count: 0 },
    change: { from: current, to: reading.state, problems: reading.problems || [], lastedMs: now - (watch.since ?? now) },
  };
}

function lasted(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.round(minutes / 6) / 10;
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}

/**
 * What #status should say after a change. Planned maintenance is announced by staff, so it's left alone. After a
 * recovery the channel goes back to what it said before: until launch, that's Pre-launch and not "operational".
 */
function statusAfter(change, status, watch, now = Date.now()) {
  const manual = (status && status.state) || 'prelaunch';
  if (manual === 'maintenance') return null;
  const resume = manual === 'outage' || manual === 'degraded' ? (watch && watch.resume) || 'online' : manual;
  if (change.to === 'online') {
    return {
      status: { state: resume === 'prelaunch' ? 'prelaunch' : 'online', message: null, updatedAt: now },
      resume: null,
      text: `All systems are back to normal, after ${lasted(change.lastedMs)}.`,
    };
  }
  const list = change.problems.join(', ');
  return {
    status: { state: change.to, message: list ? `Having trouble with: ${list}.` : null, updatedAt: now },
    resume,
    text: change.to === 'outage' ? "We can't reach the Tree Host website. We're looking into it." : `Having trouble with: ${list}.`,
  };
}

/** The fund's total and goal in dollars, or null if the site's answer can't be trusted. A failure must never read as $0. */
async function readFund({ siteUrl, fetchImpl = fetch, timeoutMs = TIMEOUT_MS }) {
  const response = await get(new URL('/api/donations', siteUrl), fetchImpl, timeoutMs).catch(() => null);
  if (!response || !response.ok) return null;
  const data = await response.json().catch(() => null);
  if (!data) return null;
  const valid = (n) => Number.isSafeInteger(n) && n >= 0;
  if (!valid(data.raisedCents) || !valid(data.targetCents) || !data.targetCents) return null;
  return { raised: data.raisedCents / 100, target: data.targetCents / 100 };
}

const sameFund = (a, b) => !!a && !!b && a.raised === b.raised && a.target === b.target;

module.exports = { readStatus, nextWatch, statusAfter, readFund, sameFund, lasted };
