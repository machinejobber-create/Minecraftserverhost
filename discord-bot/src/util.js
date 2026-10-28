'use strict';
const fs = require('fs');
const path = require('path');
const { PermissionFlagsBits } = require('discord.js');
const { STAFF } = require('./config');

const ROOT = path.join(__dirname, '..');
// Where the bot remembers the server it built (role, channel and message IDs). Next to the code by default.
// BOT_STATE_FILE moves it somewhere that survives a redeploy — on Render that's the mounted disk
// (/var/data/state.json), because everything else in the container is wiped every time it deploys.
const STATE_FILE = process.env.BOT_STATE_FILE || path.join(ROOT, 'state.json');

/** Reads KEY=value lines from .env into process.env (no extra package needed). */
function loadEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

function requireEnv(...names) {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length) {
    console.error(`Missing ${missing.join(', ')}. Copy .env.example to .env and fill it in (see README.md).`);
    process.exit(1);
  }
}

/** IDs of everything setup created (roles, channels, messages), so later runs update instead of duplicating. */
function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    // Nothing on disk. On a host with a fresh disk (Render) that would mean the bot can't find the roles
    // and channels it already made and would stop, so BOT_STATE_JSON lets you hand it the state once:
    // paste the contents of state.json in, and the first run writes it to BOT_STATE_FILE and uses that
    // from then on. Without it, this is just a first run and `npm run setup` fills it in.
    const seed = process.env.BOT_STATE_JSON;
    if (seed) {
      try {
        const state = JSON.parse(seed);
        saveState(state);
        console.log(`Seeded ${STATE_FILE} from BOT_STATE_JSON.`);
        return state;
      } catch (e) {
        console.error(`BOT_STATE_JSON is not valid JSON (${e.message}); ignoring it.`);
      }
    }
    return { roles: {}, channels: {}, messages: {}, automod: {}, youtube: { seen: [] } };
  }
}
function saveState(state) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true }); // the disk's mount point may be empty
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

const bits = (names) => names.reduce((acc, n) => {
  if (PermissionFlagsBits[n] === undefined) throw new Error(`Unknown permission "${n}"`);
  return acc | PermissionFlagsBits[n];
}, 0n);

const READ = ['ViewChannel', 'ReadMessageHistory'];
const POST = ['SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'AddReactions', 'AttachFiles', 'EmbedLinks'];
const VOICE = ['ViewChannel', 'Connect', 'Speak', 'Stream', 'UseVAD'];
const STAFF_EXTRA = ['ViewChannel', 'ReadMessageHistory', 'SendMessages', 'ManageMessages', 'ManageThreads', 'Connect', 'Speak'];

/**
 * Permission overwrites for an access preset (see config.js). roleId(key) gives a role ID; everyone = guild ID.
 * Staff can always see and moderate everything.
 */
function overwrites(access, everyone, roleId) {
  return presetOverwrites(access, everyone, roleId).filter(Boolean);
}

function presetOverwrites(access, everyone, roleId) {
  // A role that failed to create has no ID yet: leave it out rather than failing the whole channel.
  const ow = (id, allow = [], deny = []) => (id ? { id, allow: bits(allow), deny: bits(deny) } : null);
  const staff = STAFF.map((k) => ow(roleId(k), STAFF_EXTRA));
  const member = roleId('member');
  switch (access) {
    case 'info':
      return [ow(everyone, READ, ['SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'CreatePrivateThreads']), ...staff];
    case 'open':
      // Everyone, verified or not, can read and post. Discord's Onboarding needs at least one channel like this.
      return [ow(everyone, [...READ, ...POST]), ...staff];
    case 'members':
      return [ow(everyone, [], ['ViewChannel']), ow(member, [...READ, ...POST]), ...staff];
    case 'membersReadonly':
      return [ow(everyone, [], ['ViewChannel', 'SendMessages']), ow(member, READ, ['SendMessages', 'CreatePublicThreads']), ...staff];
    case 'membersForum':
      // Forums: "SendMessages" = create a post. Unverified people can read but not post.
      return [ow(everyone, READ, ['SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads']), ow(member, [...READ, ...POST]), ...staff];
    case 'voice':
      return [ow(everyone, [], ['ViewChannel']), ow(member, VOICE), ...staff];
    case 'afk':
      return [ow(everyone, [], ['ViewChannel']), ow(member, ['ViewChannel', 'Connect'], ['Speak', 'Stream']), ...staff];
    case 'staff':
      return [ow(everyone, [], ['ViewChannel']), ...staff];
    default:
      throw new Error(`Unknown access preset "${access}"`);
  }
}

module.exports = { ROOT, STATE_FILE, loadEnv, requireEnv, loadState, saveState, bits, overwrites };
