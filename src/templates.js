'use strict';
// Server templates (docs/ROADMAP.md "Server templates"): a ready-made setup one click away at
// server creation — starter plugins and a welcome MOTD. The server itself is created exactly as
// today (route POST /api/servers); the template then installs its plugins through the same
// Modrinth flow as the plugin browser (src/modrinth.js install()) and applies its MOTD.
//
// Nothing here can touch an existing server: templates apply only at creation time, and a plugin
// that fails to resolve is skipped with a line in the server's log, never a failed creation.

const modrinth = require('./modrinth');

const TEMPLATES = [
  {
    id: 'vanilla-smp',
    name: 'Vanilla SMP',
    icon: 'leaf',
    blurb: 'Plain survival, no plugins. Friends, a world, nothing else.',
    type: 'paper', // Paper over Vanilla so Tree Host tools (sleep/wake, staff plugin) keep working; gameplay is untouched
    version: 'latest',
    plugins: [],
    motd: 'A Tree Host survival server',
  },
  {
    id: 'smp-essentials',
    name: 'SMP with essentials',
    icon: 'sprout',
    blurb: 'Survival with homes, warps, chat formatting and town protection.',
    type: 'paper',
    version: 'latest',
    plugins: ['essentialsx', 'essentialsx-spawn', 'essentialsx-chat-module', 'towny'],
    motd: 'Survival with homes, warps and towns',
  },
  {
    id: 'minigames',
    name: 'Minigames hub',
    icon: 'gamepad',
    blurb: 'Multi-world lobby setup, placeholders and protocol support for minigame plugins.',
    type: 'paper',
    version: 'latest',
    plugins: ['multiverse-core', 'placeholderapi', 'packetevents'],
    motd: 'Minigames — pick a game and play',
  },
  {
    id: 'modded-fabric',
    name: 'Modded (Fabric)',
    icon: 'box',
    blurb: 'Fabric with Fabric API and the Lithium and FerriteCore performance mods; add a full modpack any time.',
    type: 'fabric',
    version: 'latest',
    plugins: ['fabric-api', 'lithium', 'ferrite-core'], // server-side mods only: Sodium etc. are client-only
    motd: 'A modded Fabric server',
  },
  {
    id: 'creative-plots',
    name: 'Creative building',
    icon: 'star',
    blurb: 'Creative mode with fast world editing and region protection.',
    type: 'paper',
    version: 'latest',
    plugins: ['fastasyncworldedit', 'worldguard'],
    properties: { gamemode: 'creative' },
    motd: 'Creative building server',
  },
];

const byId = (id) => TEMPLATES.find((t) => t.id === id) || null;

/** Applies a template to a freshly created instance. Best-effort per plugin; returns a report. */
async function apply(inst, template) {
  const report = { template: template.id, installed: [], skipped: [] };
  for (const slug of template.plugins || []) {
    try {
      const r = await modrinth.install(inst, slug);
      report.installed.push({ slug, file: r.file, version: r.version });
    } catch (e) {
      report.skipped.push({ slug, reason: e.message });
      inst.sysLog(`Template plugin "${slug}" was skipped: ${e.message}`);
    }
  }
  if (template.properties) {
    try {
      // Tree Host's defaults (port, online mode, whitelist) are written only into a missing server.properties,
      // so write them first; the template's settings then go on top.
      await inst.writeInitialFiles();
      await inst.setProperties(template.properties);
    } catch (e) {
      inst.sysLog(`Template settings were not applied: ${e.message}`);
    }
  }
  return report;
}

/**
 * The newest release (from the software's version list, newest first) that every one of the template's plugins
 * has a build for, so "SMP with essentials" doesn't default to a Minecraft version EssentialsX hasn't caught up
 * with yet. A plugin whose versions can't be looked up doesn't hold the choice back. Null: no constraint found.
 */
async function bestVersion(template, versionList) {
  if (!template || !(template.plugins || []).length) return null;
  const sets = (await Promise.all(template.plugins.map((slug) => modrinth.gameVersionsOf(slug)))).filter(Boolean);
  if (!sets.length) return null;
  const pick = (versionList || []).find((v) => !v.pre && sets.every((set) => set.has(v.id)));
  return pick ? pick.id : null;
}

module.exports = { TEMPLATES, byId, apply, bestVersion };
