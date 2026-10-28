'use strict';
// A real import, not in CI because it downloads Minecraft: makes a real Paper server, zips it, and moves it to a new one.
//   node test/import.e2e.js <data folder> [off|docker]     (the folder is kept: delete it yourself)
// It starts its own Tree Host on port 8841, directly on this machine.
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { once } = require('node:events');
const { writeZip, crc32 } = require('../src/zip');

const data = path.resolve(process.argv[2] || '');
const isolation = process.argv[3] || 'off';
if (!process.argv[2]) {
  console.log('SKIP test/import.e2e.js: give it a data folder.');
  process.exit(0);
}
const PORT = 8841;
const base = `http://127.0.0.1:${PORT}`;
const VERSION = '1.21.1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let cookie = '';
let fails = 0;
const ok = (label, pass, extra = '') => {
  if (!pass) fails++;
  console.log(`${pass ? 'PASS' : 'FAIL'} ${label}${extra ? ` (${extra})` : ''}`);
};
async function api(method, route, body) {
  const res = await fetch(base + route, {
    method, headers: { 'Content-Type': 'application/json', Origin: base, Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.getSetCookie().find((c) => c.startsWith('th_session='));
  if (set) cookie = set.split(';')[0];
  const json = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(`${method} ${route}: ${res.status} ${JSON.stringify(json).slice(0, 300)}`), { status: res.status, json });
  return json;
}
const upload = async (zip, query) => {
  const res = await fetch(`${base}/api/servers/import?${new URLSearchParams(query)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/zip', Origin: base, Cookie: cookie }, body: fs.readFileSync(zip),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
};
const zipFolder = async (folder, file, names = fs.readdirSync(folder)) => {
  const out = fs.createWriteStream(file);
  const closed = once(out, 'close');
  await writeZip(out, folder, names);
  out.end();
  await closed;
};
/** A zip holding names no normal tool would write, like ../../evil.txt. */
function rawZip(file, entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const n = Buffer.from(name);
    const b = Buffer.from(text);
    const crc = crc32(b);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(b.length, 18); lh.writeUInt32LE(b.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(b.length, 20); ch.writeUInt32LE(b.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, n, b);
    central.push(ch, n);
    offset += lh.length + n.length + b.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  fs.writeFileSync(file, Buffer.concat([...locals, cd, end]));
}
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const serverCount = async () => (await api('GET', '/api/servers')).length;

(async () => {
  fs.mkdirSync(data, { recursive: true });
  const env = { ...process.env, TREEHOST_DATA: data, TREEHOST_PUBLIC_URL: base, TREEHOST_PORT: String(PORT), TREEHOST_HOST: '127.0.0.1', BILLING_DEMO: '1', TREEHOST_ISOLATION: isolation, TREEHOST_ALLOW_UNSAFE: isolation === 'off' ? '1' : '' };
  for (const k of Object.keys(env)) if (/^(FIREBASE|STRIPE|RESEND)/.test(k)) delete env[k];
  const srv = spawn(process.execPath, ['src/server.js', '--no-open'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore', windowsHide: true });
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(`${base}/api/plans`)).ok) break; } catch {} await sleep(500); }
    const account = { email: 'importer@example.test', password: 'Oak-Lantern-test-123', acceptTerms: true, birthYear: 1995 };
    await api('POST', '/api/auth/signup', { ...account, username: 'importowner', email: 'importowner@example.test' });
    cookie = '';
    await api('POST', '/api/auth/signup', { ...account, username: 'importer' });
    await api('POST', '/api/billing/checkout', { planId: 'redwood', consent: { renewal: true, adult: true, withdrawal: true } });
    const sub = (await api('GET', '/api/billing')).subscriptions[0];
    const q = { subscriptionId: sub.id, eula: '1', onlineMode: '0' };
    const wait = async (id, test, ms) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await api('GET', `/api/servers/${id}`); if (test(v)) return v; await sleep(2000); } return v; };
    const stage = path.join(data, 'stage');
    fs.mkdirSync(stage, { recursive: true });

    // --- refusals: none of these may make a server ---
    const noZip = path.join(stage, 'not-a-zip.zip');
    fs.writeFileSync(noZip, 'hello');
    ok('a file that isn\'t a zip is refused', (await upload(noZip, q)).status === 400);
    const evil = path.join(stage, 'evil.zip');
    rawZip(evil, [['world/level.dat', 'x'], ['../../evil.txt', 'evil']]);
    ok('a zip with ../ paths is refused', (await upload(evil, { ...q, type: 'paper', version: VERSION })).status === 400);
    ok('and writes nothing outside', !fs.existsSync(path.join(data, 'evil.txt')) && !fs.existsSync(path.join(data, 'cache', 'evil.txt')));
    const big = await new Promise((resolve, reject) => {
      const req = http.request(`${base}/api/servers/import?${new URLSearchParams(q)}`, { method: 'POST', headers: { Origin: base, Cookie: cookie, 'Content-Length': String(500 * 1024 ** 3) } }, (res) => {
        let b = '';
        res.on('data', (c) => (b += c));
        res.on('end', () => resolve({ status: res.statusCode, body: b }));
      });
      req.on('error', reject);
      req.flushHeaders();
    });
    ok('a zip bigger than the plan is refused before it uploads, naming the limit', big.status === 413 && new RegExp(`${sub.diskGb} GB`).test(big.body), big.body.slice(0, 120));
    const noEula = await upload(evil, { subscriptionId: sub.id });
    ok('the EULA has to be accepted', noEula.status === 400);
    const wrongPlan = await upload(evil, { subscriptionId: 'nope', eula: '1' });
    ok('it has to be your own plan', wrongPlan.status === 400);
    ok('nothing made a server', (await serverCount()) === 0);
    ok('nothing was left in the staging area', !fs.readdirSync(path.join(data, 'cache')).some((f) => f.startsWith('import-')));

    // --- a real Paper server to move ---
    const made = await api('POST', '/api/servers', { type: 'paper', version: VERSION, name: 'Old host', subscriptionId: sub.id, eula: true, onlineMode: false });
    const oldDir = path.join(data, 'servers', made.id);
    await wait(made.id, (v) => v.status === 'stopped', 300000);
    await api('POST', `/api/servers/${made.id}/start`, {});
    const running = await wait(made.id, (v) => v.status === 'running', 300000);
    ok('the old server runs and makes a world', running.status === 'running');
    await api('POST', `/api/servers/${made.id}/stop`, {});
    await wait(made.id, (v) => v.status === 'stopped', 120000);

    const old = path.join(stage, 'old-server');
    fs.cpSync(oldDir, old, { recursive: true });
    fs.writeFileSync(path.join(old, 'start.sh'), 'java -jar server.jar\n');
    fs.mkdirSync(path.join(old, 'logs'), { recursive: true });
    fs.writeFileSync(path.join(old, 'logs', 'latest.log'), 'old log\n');
    fs.writeFileSync(path.join(old, 'whitelist.json'), '[{"uuid":"00000000-0000-0000-0000-000000000001","name":"Steve"}]');
    let props = fs.readFileSync(path.join(old, 'server.properties'), 'utf8').replace(/^server-port=.*$/m, 'server-port=25599').replace(/^motd=.*$/m, 'motd=Moved from my old host');
    fs.writeFileSync(path.join(old, 'server.properties'), props);
    fs.mkdirSync(path.join(old, 'plugins', 'MyPlugin'), { recursive: true });
    fs.writeFileSync(path.join(old, 'plugins', 'MyPlugin', 'config.yml'), 'kept: yes\n');
    const plugin = path.join(stage, 'plugin');
    fs.mkdirSync(plugin, { recursive: true });
    fs.writeFileSync(path.join(plugin, 'plugin.yml'), 'name: Nothing\nversion: 1\nmain: x.Y\n');
    await zipFolder(plugin, path.join(old, 'plugins', 'Good.jar'));
    fs.writeFileSync(path.join(plugin, 'note.txt'), 'skyrage.de'); // only the text the scanner looks for
    await zipFolder(plugin, path.join(old, 'plugins', 'Bad.jar'));
    const levelHash = hash(path.join(old, 'world', 'level.dat'));
    const wrapped = path.join(stage, 'wrapped');
    fs.mkdirSync(wrapped, { recursive: true });
    fs.cpSync(old, path.join(wrapped, 'My Old Server'), { recursive: true });
    const paperZip = path.join(stage, 'paper.zip');
    await zipFolder(wrapped, paperZip);
    console.log(`  zip is ${(fs.statSync(paperZip).size / 1024 ** 2).toFixed(0)} MB`);

    // --- the import ---
    const t0 = Date.now();
    const done = await upload(paperZip, { ...q, name: 'Moved server', host: 'aternos' });
    ok('the import makes a server', done.status === 200 && !!done.json.server, JSON.stringify(done.json).slice(0, 200));
    if (done.status !== 200) throw new Error('import refused');
    const moved = done.json.server;
    ok('it found the type and version', done.json.detected.type === 'paper' && done.json.detected.version === VERSION, `${done.json.detected.type} ${done.json.detected.version}`);
    ok('it uses the detected type and version', moved.type === 'paper' && moved.version === VERSION);
    const newDir = path.join(data, 'servers', moved.id);
    const logs = async () => (await api('GET', `/api/servers/${moved.id}/log`)).lines.map((l) => l.t);
    for (let i = 0; i < 150; i++) { if ((await logs()).some((t) => /moved to Tree Host\.|import didn't finish/.test(t))) break; await sleep(2000); }
    const log = await logs();
    ok('the move finishes', log.some((t) => /has moved to Tree Host/.test(t)), `${Math.round((Date.now() - t0) / 1000)} s`);
    ok('the world came across unchanged', hash(path.join(newDir, 'world', 'level.dat')) === levelHash);
    ok('with its other dimensions', fs.existsSync(path.join(newDir, 'world_nether', 'level.dat')) && fs.existsSync(path.join(newDir, 'world_the_end', 'level.dat')));
    ok('plugins and their configs came across', fs.existsSync(path.join(newDir, 'plugins', 'Good.jar')) && fs.readFileSync(path.join(newDir, 'plugins', 'MyPlugin', 'config.yml'), 'utf8').includes('kept'));
    ok('the whitelist came across', fs.readFileSync(path.join(newDir, 'whitelist.json'), 'utf8').includes('Steve'));
    const newProps = fs.readFileSync(path.join(newDir, 'server.properties'), 'utf8');
    ok('settings came across', /motd=Moved from my old host/.test(newProps));
    ok('the old port did not', !/server-port=25599/.test(newProps));
    ok('the malware jar is disabled, kept and named', fs.existsSync(path.join(newDir, 'plugins', 'Bad.jar.disabled')) && !fs.existsSync(path.join(newDir, 'plugins', 'Bad.jar')) && log.some((t) => /Disabled plugins\/Bad\.jar/.test(t)));
    ok('start scripts and logs were dropped', !fs.existsSync(path.join(newDir, 'start.sh')) && !(fs.existsSync(path.join(newDir, 'logs', 'latest.log')) && fs.readFileSync(path.join(newDir, 'logs', 'latest.log'), 'utf8').includes('old log')));
    ok('the server jar is a clean install', fs.existsSync(path.join(newDir, 'server.jar')));
    const backups = await api('GET', `/api/servers/${moved.id}/backups`);
    const list = backups.backups || backups;
    ok('a backup was taken', list.some((b) => b.label === 'Imported from Aternos'), JSON.stringify(list.map((b) => b.label)));
    ok('the staging area is cleaned up', !fs.readdirSync(path.join(data, 'cache')).some((f) => f.startsWith('import-')));

    await api('POST', `/api/servers/${moved.id}/start`, {});
    const up = await wait(moved.id, (v) => v.status === 'running' || v.status === 'crashed', 300000);
    ok('the moved server starts', up.status === 'running', up.status);
    const startedProps = fs.readFileSync(path.join(newDir, 'server.properties'), 'utf8');
    ok('on its own port', startedProps.includes(`server-port=${moved.port}`) && String(moved.port) !== '25599', `port ${moved.port}`);
    const startLog = await logs();
    ok('and loads the moved world, not a new one', !startLog.some((t) => /Preparing level "(?!world)/.test(t)) && !startLog.some((t) => /No existing world data, creating new world/.test(t)));
    await api('POST', `/api/servers/${moved.id}/stop`, {});
    await wait(moved.id, (v) => v.status === 'stopped', 120000);

    // --- a world on its own, as Aternos hands them out ---
    const worldZip = path.join(stage, 'world-only.zip');
    await zipFolder(path.join(old, 'world'), worldZip);
    const unknown = await upload(worldZip, q);
    ok('a world with no server files asks what to run', unknown.status === 422 && unknown.json.code === 'NEEDS_CHOICE' && unknown.json.detected.version === VERSION, JSON.stringify(unknown.json).slice(0, 180));
    const worldDone = await upload(worldZip, { ...q, type: 'paper', name: 'World only' });
    ok('choosing the type makes the server, keeping the detected version', worldDone.status === 200 && worldDone.json.server.version === VERSION);
    if (worldDone.status === 200) {
      const id = worldDone.json.server.id;
      const dir = path.join(data, 'servers', id);
      for (let i = 0; i < 150; i++) { if ((await api('GET', `/api/servers/${id}/log`)).lines.some((l) => /moved to Tree Host\.|import didn't finish/.test(l.t))) break; await sleep(2000); }
      ok('the world lands in the world folder', fs.existsSync(path.join(dir, 'world', 'level.dat')) && hash(path.join(dir, 'world', 'level.dat')) === levelHash);
    }
    const tooOld = await upload(worldZip, { ...q, type: 'paper', version: '1.20.1' });
    ok('an older Minecraft than the world is refused', tooOld.status === 409, JSON.stringify(tooOld.json).slice(0, 140));
  } catch (e) {
    ok('the test ran to the end', false, e.message.slice(0, 400));
  } finally {
    srv.kill();
    await sleep(1500);
  }
  console.log(fails ? `${fails} failed` : 'All passed');
  process.exitCode = fails ? 1 : 0;
})();
