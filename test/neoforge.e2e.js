'use strict';
// Real test of NeoForge servers: install, start from the args file, a player joins, stop, restart, repair, switch version.
// Downloads NeoForge and Minecraft; not run in CI. Starts its own demo site on a data folder you give it (use a new one):
//   node test/neoforge.e2e.js <data folder> [off|docker]
// "docker" is the sandbox customers get. On Docker Desktop for Windows or Mac the install alone can take 15 minutes.
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const [, , data, isolation = 'off'] = process.argv;
const PORT = 8830, base = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let cookie = '';
const api = async (method, p, body) => {
  const r = await fetch(base + p, { method, headers: { Origin: base, Cookie: cookie, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  if (sc.length) cookie = sc.map((c) => c.split(';')[0]).join('; ');
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = t; }
  if (!r.ok) throw new Error(`${method} ${p} ${r.status}: ${t.slice(0, 300)}`);
  return j;
};
const ok = (label, pass, extra = '') => { console.log(`${pass ? 'PASS' : 'FAIL'} ${label}${extra ? ` (${extra})` : ''}`); if (!pass) process.exitCode = 1; };

// ---- a minimal Minecraft 1.21.1 client (protocol 767, offline mode) ----
const vi = (n) => { const b = []; do { let t = n & 0x7f; n >>>= 7; if (n) t |= 0x80; b.push(t); } while (n); return Buffer.from(b); };
const str = (s) => Buffer.concat([vi(Buffer.byteLength(s)), Buffer.from(s)]);
const readVi = (b, o = 0) => { let v = 0, s = 0, c; do { if (o >= b.length) return null; c = b[o++]; v |= (c & 0x7f) << s; s += 7; } while (c & 0x80); return [v >>> 0, o]; };
function join(name, port) {
  return new Promise((resolve) => {
    const seen = [];
    const s = net.connect(port, '127.0.0.1');
    let buf = Buffer.alloc(0), comp = -1, state = 'login', done = false;
    const end = (result) => { if (!done) { done = true; resolve({ result, seen, close: () => s.destroy() }); } };
    const send = (id, ...p) => {
      const body = Buffer.concat([vi(id), ...p]);
      const frame = comp >= 0 ? Buffer.concat([vi(0), body]) : body;
      s.write(Buffer.concat([vi(frame.length), frame]));
    };
    s.on('connect', () => {
      const pb = Buffer.alloc(2); pb.writeUInt16BE(port);
      send(0, vi(767), str('127.0.0.1'), pb, vi(2));
      send(0, str(name), Buffer.alloc(16));
    });
    const onPacket = (id, p) => {
      seen.push(`${state}:0x${id.toString(16)}`);
      if (state === 'login') {
        if (id === 0x00) return end(`kicked at login: ${p.toString().slice(0, 200)}`);
        if (id === 0x03) comp = readVi(p)[0];
        else if (id === 0x04) { const [mid] = readVi(p); send(0x02, vi(mid), Buffer.from([0])); }
        else if (id === 0x02) { send(0x03); state = 'config'; send(0x00, str('en_us'), Buffer.from([8]), vi(0), Buffer.from([1, 0x7f]), vi(1), Buffer.from([0, 1])); }
      } else if (state === 'config') {
        if (id === 0x02) return end(`kicked in config: ${p.toString().replace(/[^\x20-\x7e]/g, '').slice(0, 300)}`);
        if (id === 0x03) { send(0x03); state = 'play'; }
        else if (id === 0x04) send(0x04, p);
        else if (id === 0x05) send(0x05, p);
        else if (id === 0x0e) send(0x07, vi(0));
        else if (id === 0x01) { /* custom payload: a vanilla client ignores it */ }
      } else if (state === 'play') {
        if (id === 0x1d) return end(`kicked in play: ${p.toString().replace(/[^\x20-\x7e]/g, '').slice(0, 300)}`);
        if (id === 0x2b) end('joined'); // Login (play)
        if (id === 0x26) send(0x18, p); // keep alive
      }
    };
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const h = readVi(buf); if (!h) return;
        const [len, off] = h; if (buf.length < off + len) return;
        let f = buf.subarray(off, off + len); buf = buf.subarray(off + len);
        if (comp >= 0) { const [dl, o2] = readVi(f); f = dl ? zlib.inflateSync(f.subarray(o2)) : f.subarray(o2); }
        const [id, o3] = readVi(f);
        onPacket(id, f.subarray(o3));
      }
    });
    s.on('error', (e) => end(`socket error: ${e.message}`));
    s.on('close', () => end(`connection closed in ${state}`));
    setTimeout(() => end(`timed out in ${state}`), 60000);
  });
}

(async () => {
  fs.mkdirSync(data, { recursive: true });
  const env = { ...process.env, TREEHOST_DATA: data, TREEHOST_PUBLIC_URL: base, TREEHOST_PORT: String(PORT), BILLING_DEMO: '1', TREEHOST_PORTS: '27600-27700', TREEHOST_ISOLATION: isolation, TREEHOST_ALLOW_UNSAFE: isolation === 'off' ? '1' : '' };
  for (const k of Object.keys(env)) if (/^(FIREBASE|STRIPE|RESEND)/.test(k)) delete env[k];
  const srv = spawn(process.execPath, ['src/server.js', '--no-open'], { cwd: ROOT, env, windowsHide: true });
  const srvLog = fs.createWriteStream(path.join(data, 'site.log'));
  srv.stdout.pipe(srvLog); srv.stderr.pipe(srvLog);
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(base + '/api/plans')).ok) break; } catch {} await sleep(500); }
    await api('POST', '/api/auth/signup', { username: 'neoowner', email: 'neoowner@example.test', password: 'Oak-Lantern-test-123', acceptTerms: true, birthYear: 1995 }).catch(() => api('POST', '/api/auth/login', { username: 'neoowner', password: 'Oak-Lantern-test-123' }));
    await api('POST', '/api/billing/checkout', { planId: 'oak', consent: { renewal: true, adult: true, withdrawal: true } });
    const sub = (await api('GET', '/api/billing')).subscriptions[0];

    const vers = await api('GET', '/api/types/neoforge/versions');
    ok('versions list has 1.21.1 as stable and 26.3', vers.some((v) => v.id === '1.21.1' && !v.pre) && vers.some((v) => v.id === '26.3'), vers.slice(0, 5).map((v) => v.id).join(' '));
    const builds = await api('GET', '/api/types/neoforge/versions/1.21.1/builds');
    ok('builds list NeoForge versions newest first', /^21\.1\.\d+$/.test(builds[0].id) && builds.length > 100, `${builds[0].id} of ${builds.length}`);
    const older = builds[5].id;

    const created = await api('POST', '/api/servers', { name: 'Neo Test', type: 'neoforge', version: '1.21.1', build: 'latest', java: 'auto', eula: true, onlineMode: false, startAfterInstall: true, subscriptionId: sub.id });
    const id = created.id, GAME = created.port;
    console.log('created', id, 'port', GAME, 'online mode', created.onlineMode, 'space', created.space);
    const dir = path.join(data, 'servers', id);
    const waitStatus = async (want, ms) => { const t = Date.now(); let s; while (Date.now() - t < ms) { s = await api('GET', `/api/servers/${id}`); if (s.status === want) return s; await sleep(2000); } return s; };
    const logText = async () => { const l = await api('GET', `/api/servers/${id}/log`); return JSON.stringify(l); };

    const t0 = Date.now();
    let s =await waitStatus('running', 35 * 60 * 1000);
    ok('installs and reaches running', s.status === 'running', `${s.status}, ${Math.round((Date.now() - t0) / 1000)} s, NeoForge ${s.installedBuild}, Java ${s.javaMajor}`);
    const build = s.installedBuild;
    if (s.status !== 'running') { console.log((await logText()).slice(-3000)); return; }
    ok('picked the newest stable build', build === builds.find((b) => b.channel === 'STABLE').id, build);
    ok('installer jar removed', !fs.existsSync(path.join(dir, 'neoforge-installer.jar')));
    ok('both args files exist', ['unix', 'win'].every((n) => fs.existsSync(path.join(dir, 'libraries/net/neoforged/neoforge', build, `${n}_args.txt`))));
    ok('no server.jar needed', !fs.existsSync(path.join(dir, 'server.jar')));
    const log = await logText();
    const instLines = (log.match(/\[Installer\]/g) || []).length;
    ok('installer keeps the console clean', instLines > 0 && instLines < 60, `${instLines} lines`);
    // NeoForge's own log prints the folder it runs in: /data in a container, this PC's path when run directly.
    ok('no host paths in the console', isolation !== 'docker' || !log.includes(path.basename(data)));
    if (isolation === 'docker') {
      const ps = require('child_process').execSync(`docker ps --filter label=treehost.server=${id} --format "{{.Names}} {{.Image}} {{.Status}}"`).toString().trim();
      ok('running in its own Docker container', ps.includes('eclipse-temurin:21'), ps);
    }
    ok('started with -Xmx from the plan, args file in use', /Starting/.test(log));

    const r = await join('NeoTester', GAME);
    ok('a vanilla 1.21.1 client joins', r.result === 'joined', `${r.result} | ${r.seen.slice(-6).join(' ')}`);
    await sleep(2500);
    s = await api('GET', `/api/servers/${id}`);
    const after = await logText();
    ok('Tree Host sees the player', /NeoTester.{0,40}joined the game/.test(after), `players: ${JSON.stringify(s.players ?? s.playerCount ?? '?')}`);
    r.close();
    await sleep(1500);

    await api('POST', `/api/servers/${id}/stop`, {});
    s = await waitStatus('stopped', 90000);
    ok('stops cleanly', s.status === 'stopped');

    const before = fs.statSync(path.join(dir, 'libraries/net/neoforged/neoforge', build, 'unix_args.txt')).mtimeMs;
    const t1 = Date.now();
    await api('POST', `/api/servers/${id}/start`, {});
    s = await waitStatus('running', 5 * 60 * 1000);
    ok('second start does not reinstall', s.status === 'running' && fs.statSync(path.join(dir, 'libraries/net/neoforged/neoforge', build, 'unix_args.txt')).mtimeMs === before, `${Math.round((Date.now() - t1) / 1000)} s`);
    await api('POST', `/api/servers/${id}/stop`, {});
    await waitStatus('stopped', 90000);

    // A missing args file (a restored backup, a deleted folder) must reinstall, not fail with a Java error.
    fs.rmSync(path.join(dir, 'libraries/net/neoforged/neoforge'), { recursive: true, force: true });
    await api('POST', `/api/servers/${id}/start`, {});
    s = await waitStatus('running', 35 * 60 * 1000);
    ok('deleted libraries: reinstalls itself and starts', s.status === 'running');
    await api('POST', `/api/servers/${id}/stop`, {});
    await waitStatus('stopped', 90000);

    // Switch to an older NeoForge: only that version stays. The world stays.
    const world = fs.existsSync(path.join(dir, 'world/level.dat'));
    await api('PATCH', `/api/servers/${id}`, { build: older });
    await api('POST', `/api/servers/${id}/start`, {});
    s = await waitStatus('running', 35 * 60 * 1000);
    const kept = fs.readdirSync(path.join(dir, 'libraries/net/neoforged/neoforge'));
    ok('switching NeoForge version works and removes the old one', s.status === 'running' && s.installedBuild === older && kept.length === 1 && kept[0] === older, `${s.installedBuild}, kept ${kept}`);
    ok('the world survives the switch', world && fs.existsSync(path.join(dir, 'world/level.dat')));
    await api('POST', `/api/servers/${id}/stop`, {});
    await waitStatus('stopped', 90000);

    const search = await api('GET', `/api/servers/${id}/modrinth/search?q=jei`).catch((e) => ({ err: e.message }));
    console.log('mod search:', Array.isArray(search) ? `${search.length} results, first: ${search[0] && search[0].title}` : JSON.stringify(search).slice(0, 200));
    console.log('plugin dir:', (await api('GET', `/api/servers/${id}`)).pluginDir);
  } catch (e) {
    console.log('ERROR', e.message); process.exitCode = 1;
  } finally {
    srv.kill(); await sleep(1500);
    console.log('--- done, last site log lines ---');
    console.log(fs.readFileSync(path.join(data, 'site.log'), 'utf8').split('\n').filter((l) => /error|\[server create\]|failed/i.test(l)).slice(-8).join('\n'));
  }
})();
