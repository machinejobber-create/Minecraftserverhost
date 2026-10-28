#!/usr/bin/env node
'use strict';
// Render entry point: runs the website and the Discord bot in the ONE web service.
//
// Render bills per service, and the bot needs no port of its own, so there is nothing to gain from a
// second service. This starts both as child processes of one container:
//
//   - The WEBSITE is what Render health-checks (/api/health). It is the reason this service exists, so
//     if it stops, this process stops with the same exit code and Render restarts the whole thing.
//   - The BOT is optional and secondary. It only starts when its token and guild are configured, and if
//     it crashes it is restarted on a backoff WITHOUT touching the website. A bot that cannot start at
//     all (bad token, `npm run setup` never run - both of which make bot.js exit(1) immediately) must
//     not turn into a restart loop that buries the logs, so after a handful of instant failures we stop
//     retrying and say so. The website keeps serving either way.
//
// Running the bot anywhere else at the same time double-answers every button: see discord-bot/README.md.

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BOT_DIR = path.join(ROOT, 'discord-bot');

// The two children get different environments on purpose. They share a container now, but they do
// not need each other's secrets, and the bot is the only part of Tree Host with npm dependencies:
// discord.js and its tree. A bad release anywhere in that tree runs with whatever the bot can read,
// so it is handed the eight variables it actually uses (every `process.env.X` in discord-bot/src)
// and nothing else - in particular not STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET,
// FIREBASE_SERVICE_ACCOUNT or RESEND_API_KEY. The website, in turn, never reads DISCORD_TOKEN, so
// it is not given it: a flaw in the website cannot hand out control of the Discord server.
const BOT_ENV = [
  'DISCORD_TOKEN', 'DISCORD_CLIENT_ID', 'DISCORD_GUILD_ID',
  'BOT_API_SECRET', 'BOT_STATE_FILE', 'BOT_STATE_JSON',
  'TREEHOST_PUBLIC_URL', 'YOUTUBE_CHANNEL_ID',
];
// Not secrets - the things any Node process needs to run, resolve DNS and find its temp directory.
// The Windows entries keep this working when the launcher is run locally for testing.
const OS_ENV = [
  'PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'LANG', 'LC_ALL', 'TZ', 'NODE_ENV', 'NODE_EXTRA_CA_CERTS',
  'SystemRoot', 'windir', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'COMSPEC', 'PATHEXT', 'NUMBER_OF_PROCESSORS',
];

/** The bot's environment: an allowlist. Anything not named above is withheld. */
function botEnvironment(source = process.env) {
  const env = {};
  for (const key of [...OS_ENV, ...BOT_ENV]) if (source[key] !== undefined) env[key] = source[key];
  return env;
}

/** The website's environment: everything except the Discord bot token, which it never reads. */
function webEnvironment(source = process.env) {
  const { DISCORD_TOKEN, ...rest } = source;
  return rest;
}

const GIVE_UP_AFTER = 5;        // consecutive instant failures before we stop restarting the bot
const INSTANT_MS = 10_000;      // an exit sooner than this is "it never really started"
const BACKOFF_MS = [5_000, 10_000, 20_000, 60_000, 120_000];
const SHUTDOWN_GRACE_MS = 10_000;

let stopping = false;
const children = new Set();

/** Spawns a child, keeps it in `children` so shutdown can reach it. */
function start(args, opts = {}) {
  const child = spawn(process.execPath, args, { cwd: ROOT, windowsHide: true, ...opts });
  child.on('exit', () => children.delete(child));
  children.add(child);
  return child;
}

/** Tags each line of a stream so the Render log makes it obvious who said what. */
function label(stream, tag, out) {
  let buf = '';
  stream.on('data', (chunk) => {
    buf += chunk;
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) out.write(`${tag} ${line}\n`);
  });
  stream.on('end', () => { if (buf) out.write(`${tag} ${buf}\n`); });
}

// ---------------------------------------------------------------- the website
// stdio is inherited: its own output already identifies itself, and keeping it unbuffered means a crash
// trace reaches the Render log intact.
function startWebsite() {
  const web = start([path.join(ROOT, 'src', 'server.js')], { stdio: 'inherit', env: webEnvironment() });
  web.on('exit', (code, signal) => {
    if (stopping) return;
    console.error(`[launcher] The website exited (${signal || `code ${code}`}). Stopping so Render restarts the service.`);
    shutdown(signal ? 1 : (code == null ? 1 : code));
  });
  return web;
}

// ---------------------------------------------------------------- the Discord bot
// bot.js itself calls requireEnv('DISCORD_TOKEN', 'DISCORD_GUILD_ID') and exits when they are missing.
// Checking here too means an unconfigured bot is one clear log line at boot instead of a failed child.
let failures = 0;

// The bot writes its state file on a persistent disk, and the container runs as a non-root user, so a
// disk whose mount point is owned by root leaves the bot unable to save and looping on a restart it can
// never win. Checking once, up front, turns that into a single actionable line in the log.
function stateDirProblem() {
  const dir = path.dirname(process.env.BOT_STATE_FILE || path.join(BOT_DIR, 'state.json'));
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return null;
  } catch (e) {
    return `${dir} is not writable (${e.code || e.message})`;
  }
}

function startBot() {
  if (stopping) return;

  const bot = start([path.join(BOT_DIR, 'src', 'bot.js')], {
    cwd: BOT_DIR,                      // so it finds discord-bot/node_modules and its own .env
    stdio: ['ignore', 'pipe', 'pipe'],
    env: botEnvironment(),
  });
  label(bot.stdout, '[discord]', process.stdout);
  label(bot.stderr, '[discord]', process.stderr);

  const startedAt = Date.now();
  bot.on('exit', (code, signal) => {
    if (stopping) return;
    const ranFor = Date.now() - startedAt;

    // It stayed up long enough to have actually connected, so this is a crash, not a misconfiguration:
    // forget the earlier failures and restart promptly.
    if (ranFor >= INSTANT_MS) failures = 0;
    else failures += 1;

    if (failures >= GIVE_UP_AFTER) {
      console.error(
        `[launcher] The Discord bot exited immediately ${failures} times in a row (last: ${signal || `code ${code}`}). ` +
        'Not restarting it again - this is a configuration problem, not a crash: check DISCORD_TOKEN and ' +
        'DISCORD_GUILD_ID, and that the state file exists (BOT_STATE_FILE, seeded by BOT_STATE_JSON). ' +
        'The website is unaffected and keeps serving.');
      return;
    }

    const wait = BACKOFF_MS[Math.min(failures, BACKOFF_MS.length - 1)];
    console.error(`[launcher] The Discord bot exited (${signal || `code ${code}`}). Restarting in ${wait / 1000}s.`);
    setTimeout(startBot, wait).unref();
  });
}

function main() {
  startWebsite();

  const dirProblem = process.env.DISCORD_TOKEN ? stateDirProblem() : null;
  if (dirProblem) {
    console.error(
      `[launcher] Not starting the Discord bot: ${dirProblem}. Its state has to be writable or it cannot ` +
      'remember the server it built. On Render, check the disk is mounted at the directory BOT_STATE_FILE ' +
      'points at, and that the user the container runs as can write to it. The website is unaffected and keeps serving.');
  } else if (process.env.DISCORD_TOKEN && process.env.DISCORD_GUILD_ID) {
    startBot();
  } else {
    console.log('[launcher] DISCORD_TOKEN / DISCORD_GUILD_ID are not set, so the Discord bot is not being started. The website runs as normal.');
  }
}

// ---------------------------------------------------------------- shutdown
// Render sends SIGTERM on every deploy and scale-down. server.js has its own SIGTERM handler that stops
// the Minecraft containers and flushes the store, so it is given time to finish rather than killed.
function shutdown(code) {
  if (stopping) return;
  stopping = true;

  for (const child of children) child.kill('SIGTERM');

  const deadline = setTimeout(() => {
    for (const child of children) child.kill('SIGKILL');
    process.exit(code);
  }, SHUTDOWN_GRACE_MS);
  deadline.unref();

  const wait = setInterval(() => {
    if (children.size === 0) {
      clearTimeout(deadline);
      clearInterval(wait);
      process.exit(code);
    }
  }, 200);
}

// Required by a test (test/launcher.e2e.js) rather than run: export the parts worth asserting on and
// start nothing. Only a real `node deploy/render-start.js` launches anything.
module.exports = { botEnvironment, webEnvironment, BOT_ENV, OS_ENV };

if (require.main === module) {
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    process.on(sig, () => {
      console.log(`[launcher] ${sig} received - stopping the website and the Discord bot.`);
      shutdown(0);
    });
  }
  main();
}
