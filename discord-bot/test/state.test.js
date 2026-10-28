'use strict';
// Where the bot keeps the server it built (src/util.js), and how it survives a host that wipes the disk.
// BOT_STATE_FILE moves state.json somewhere persistent (Render's mounted disk); BOT_STATE_JSON seeds it
// once so the bot adopts the existing Discord server instead of stopping with "Run npm run setup first".
// STATE_FILE is read when util.js loads, so each case runs in its own node process.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
/** Runs one line of code in a fresh process with `env` set, and returns what it printed. */
function run(code, env) {
  const r = spawnSync(process.execPath, ['-e', code], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env },
  });
  if (r.status !== 0) throw new Error(`child exited ${r.status}: ${r.stderr}`);
  return `${r.stdout}${r.stderr}`.trim();   // warnings go to stderr, so keep both
}

test('by default the state still sits next to the bot', () => {
  const out = run("console.log(require('./src/util').STATE_FILE)", { BOT_STATE_FILE: '' });
  assert.equal(out, path.join(ROOT, 'state.json'));
});

test('BOT_STATE_FILE moves it (so it can live on a disk that survives a redeploy)', () => {
  const target = path.join(os.tmpdir(), 'th-bot-state', 'state.json');
  const out = run("console.log(require('./src/util').STATE_FILE)", { BOT_STATE_FILE: target });
  assert.equal(out, target);
});

test('saving creates the folder, so an empty mount point works on the first run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'th-bot-'));
  const target = path.join(dir, 'nested', 'state.json'); // nested/ does not exist yet
  run("const u=require('./src/util'); u.saveState({ roles:{ member:'1' } });", { BOT_STATE_FILE: target });
  assert.ok(fs.existsSync(target), 'state file was written into a folder that did not exist');
  assert.equal(JSON.parse(fs.readFileSync(target, 'utf8')).roles.member, '1');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('BOT_STATE_JSON seeds a fresh disk once, and is then written to the real file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'th-bot-'));
  const target = path.join(dir, 'state.json');
  const seed = JSON.stringify({ roles: { member: '42' }, channels: { general: '7' }, messages: {}, automod: {}, youtube: { seen: [] } });
  const out = run("const s=require('./src/util').loadState(); console.log(s.roles.member + ' ' + s.channels.general);",
    { BOT_STATE_FILE: target, BOT_STATE_JSON: seed });
  assert.equal(out.split('\n').pop(), '42 7', 'the seeded state was loaded');
  assert.ok(fs.existsSync(target), 'the seed was persisted, so the next run reads the file');
  assert.equal(JSON.parse(fs.readFileSync(target, 'utf8')).roles.member, '42');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the file on disk wins over BOT_STATE_JSON, so a stale seed cannot roll the bot back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'th-bot-'));
  const target = path.join(dir, 'state.json');
  fs.writeFileSync(target, JSON.stringify({ roles: { member: 'live' }, channels: {}, messages: {}, automod: {}, youtube: { seen: [] } }));
  const out = run("console.log(require('./src/util').loadState().roles.member);",
    { BOT_STATE_FILE: target, BOT_STATE_JSON: JSON.stringify({ roles: { member: 'stale' } }) });
  assert.equal(out.split('\n').pop(), 'live');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a broken BOT_STATE_JSON is reported, not crashed on', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'th-bot-'));
  const target = path.join(dir, 'state.json');
  const out = run("const s=require('./src/util').loadState(); console.log('roles:' + Object.keys(s.roles).length);",
    { BOT_STATE_FILE: target, BOT_STATE_JSON: '{not json' });
  assert.match(out, /not valid JSON/);
  assert.match(out, /roles:0/); // falls back to an empty state, which makes bot.js ask for `npm run setup`
  fs.rmSync(dir, { recursive: true, force: true });
});
