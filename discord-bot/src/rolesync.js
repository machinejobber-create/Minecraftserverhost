'use strict';
// Gives and removes the Discord roles of linked Tree Host accounts. Tree Host says who should have what
// (GET /api/bot/linked); state.linkedRoles remembers what the bot looks after, so a role typed by hand for someone who
// never linked is left alone.
const MANAGED = [
  'customer', 'foundingLifetime', 'youtuber', 'streamer', 'tiktoker', 'creator',
  // Staff. The site works out who gets what (src/discord-link.js rolesFor); the bot only hands out
  // what is on this list, so a role the site starts sending that nobody has agreed to here is
  // ignored rather than silently given to people.
  'founder', 'admin', 'leadDeveloper', 'developer', 'developerTrial', 'security', 'support', 'marketing', 'moderator', 'sysadmin', 'sysadminTrial',
];
const UNKNOWN_MEMBER = 10007;
// One sync removing this many people's roles means the site's list is wrong, not that they all left.
const MAX_REMOVALS = (tracked) => Math.max(5, Math.ceil(tracked / 2));

/** The list from the site as { discordId: roles }, or null if it can't be trusted. A failure must never read as "nobody". */
async function readLinks({ siteUrl, secret, fetchImpl = fetch, timeoutMs = 20000 }) {
  const response = await fetchImpl(new URL('/api/bot/linked', siteUrl), {
    headers: { Accept: 'application/json', Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(timeoutMs),
  }).catch(() => null);
  if (!response || !response.ok) return null;
  const data = await response.json().catch(() => null);
  if (!data || !Array.isArray(data.links)) return null;
  const links = {};
  for (const link of data.links) {
    if (!link || !/^\d{5,25}$/.test(String(link.discordId)) || !Array.isArray(link.roles)) return null;
    links[link.discordId] = link.roles.filter((r) => MANAGED.includes(r));
  }
  return links;
}

/** Who needs a change. With full, everyone linked is checked too, in case a role was removed or they rejoined. */
function planSync(links, tracked, { full = false } = {}) {
  const changes = [];
  for (const id of new Set([...Object.keys(links), ...Object.keys(tracked)])) {
    const want = links[id] || [];
    const had = tracked[id] || [];
    const add = full ? want : want.filter((r) => !had.includes(r));
    const remove = had.filter((r) => !want.includes(r));
    if (add.length || remove.length) changes.push({ id, want, add, remove });
  }
  return changes;
}

/**
 * Applies a sync to the Discord server and returns the new tracked list. `away` remembers linked people who aren't in
 * the server, so they aren't looked up every minute; a full sync checks them again.
 */
async function applySync({ guild, links, tracked, roleId, full = false, away = new Map(), log = () => {} }) {
  const changes = planSync(links, tracked, { full }).filter((c) => full || !away.has(c.id) || c.remove.length);
  const removing = changes.filter((c) => c.remove.length).length;
  if (removing > MAX_REMOVALS(Object.keys(tracked).length)) {
    log(`Role sync stopped: it would remove roles from ${removing} people at once, so the site's list may be wrong.`);
    return tracked;
  }
  const next = { ...tracked };
  for (const { id, want, add, remove } of changes) {
    const member = await guild.members.fetch({ user: id, force: true }).catch((e) => {
      if (e.code !== UNKNOWN_MEMBER) throw e;
      return null;
    });
    if (!member) {
      away.set(id, Date.now());
      // Gone from the server, so there's nothing left to remove. If they come back, a full sync gives them what they have.
      if (want.length) next[id] = (tracked[id] || []).filter((r) => want.includes(r));
      else delete next[id];
      if (next[id] && !next[id].length) delete next[id];
      continue;
    }
    away.delete(id);
    const reason = 'Linked Tree Host account';
    const toAdd = add.map(roleId).filter((r) => r && !member.roles.cache.has(r));
    const toRemove = remove.map(roleId).filter((r) => r && member.roles.cache.has(r));
    if (toAdd.length) await member.roles.add(toAdd, reason);
    if (toRemove.length) await member.roles.remove(toRemove, reason);
    if (want.length) next[id] = want.filter((r) => roleId(r));
    else delete next[id];
    if (toAdd.length || toRemove.length) log(`Roles for ${id}: +${toAdd.length} -${toRemove.length}`);
  }
  return next;
}

module.exports = { MANAGED, readLinks, planSync, applySync };
