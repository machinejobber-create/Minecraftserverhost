'use strict';
// Real test of Forge servers: 1.20.1 (args file) and 1.12.2 (old jar on Java 8) install, start, a player joins, stop, restart.
// Downloads Forge and Minecraft; not run in CI. Starts its own demo site on a data folder you give it (use a new one):
//   node test/forge.e2e.js <data folder> [off|docker] [minecraft versions, default 1.20.1,1.12.2]
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const [, , data, isolation = 'off', list = '1.20.1,1.12.2'] = process.argv;
const PORT = 8832;
const base = `http://127.0.0.1:${PORT}`;
const PROTOCOL = { '1.20.1': 763, '1.12.2': 340 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let cookie = '';
const api = async (method, p, body) => {
  const r = await fetch(base + p, { method, headers: { Origin: base, Cookie: cookie, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.getSetCookie();
  if (sc.length) cookie = sc.map((c) => c.split(';')[0]).join('; ');
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${p} ${r.status}: ${t.slice(0, 300)}`);
  try { return JSON.parse(t); } catch { return t; }
};
const ok = (label, pass, extra = '') => {
  console.log(`${pass ? 'PASS' : 'FAIL'} ${label}${extra ? ` (${extra})` : ''}`);
  if (!pass) process.exitCode = 1;
};

// A minimal vanilla client: logs in (offline mode) and stays connected long enough for the server to log the join.
const vi = (n) => { const b = []; do { let t = n & 0x7f; n >>>= 7; if (n) t |= 0x80; b.push(t); } while (n); return Buffer.from(b); };
const str = (s) => Buffer.concat([vi(Buffer.byteLength(s)), Buffer.from(s)]);
const readVi = (b, o = 0) => { let v = 0, s = 0, c; do { if (o >= b.length) return null; c = b[o++]; v |= (c & 0x7f) << s; s += 7; } while (c & 0x80); return [v >>> 0, o]; };
function join(name, port, protocol) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    let buf = Buffer.alloc(0), comp = -1, done = false;
    const end = (result) => { if (!done) { done = true; resolve({ result, close: () => s.destroy() }); } };
    const send = (id, ...p) => {
      const body = Buffer.concat([vi(id), ...p]);
      const frame = comp >= 0 ? Buffer.concat([vi(0), body]) : body;
      s.write(Buffer.concat([vi(frame.length), frame]));
    };
    s.on('connect', () => {
      const pb = Buffer.alloc(2);
      pb.writeUInt16BE(port);
      send(0, vi(protocol), str('127.0.0.1'), pb, vi(2));
      send(0, str(name), ...(protocol >= 761 ? [Buffer.from([0])] : []));
    });
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const h = readVi(buf);
        if (!h) return;
        const [len, off] = h;
        if (buf.length < off + len) return;
        let f = buf.subarray(off, off + len);
        buf = buf.subarray(off + len);
        if (comp >= 0) {
          const [dl, o2] = readVi(f);
          f = dl ? zlib.inflateSync(f.subarray(o2)) : f.subarray(o2);
        }
        const [id, o3] = readVi(f);
        const p = f.subarray(o3);
        if (id === 0x00) return end(`kicked at login: ${p.toString().slice(0, 200)}`);
        if (id === 0x03) comp = readVi(p)[0];
        else if (id === 0x04) send(0x02, vi(readVi(p)[0]), Buffer.from([0])); // login plugin query: a vanilla client doesn't understand it
        else if (id === 0x02) return end('joined');
      }
    });
    s.on('error', (e) => end(`socket error: ${e.message}`));
    s.on('close', () => end('connection closed'));
    setTimeout(() => end('timed out'), 60000);
  });
}

(async () => {
  fs.mkdirSync(data, { recursive: true });
  const env = { ...process.env, TREEHOST_DATA: data, TREEHOST_PUBLIC_URL: base, TREEHOST_PORT: String(PORT), BILLING_DEMO: '1', TREEHOST_PORTS: '27600-27700', TREEHOST_ISOLATION: isolation, TREEHOST_ALLOW_UNSAFE: isolation === 'off' ? '1' : '' };
  for (const k of Object.keys(env)) if (/^(FIREBASE|STRIPE|RESEND)/.test(k)) delete env[k];
  const srv = spawn(process.execPath, ['src/server.js', '--no-open'], { cwd: ROOT, env, stdio: 'ignore', windowsHide: true });
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(`${base}/api/plans`)).ok) break; } catch {} await sleep(500); }
    await api('POST', '/api/auth/signup', { username: 'forgeowner', email: 'forgeowner@example.test', password: 'Oak-Lantern-test-123', acceptTerms: true, birthYear: 1995 })
      .catch(() => api('POST', '/api/auth/login', { username: 'forgeowner', password: 'Oak-Lantern-test-123' }));
    await api('POST', '/api/billing/checkout', { planId: 'oak', consent: { renewal: true, adult: true, withdrawal: true } });
    const sub = (await api('GET', '/api/billing')).subscriptions[0];
    const vers = await api('GET', '/api/types/forge/versions');
    ok('versions run from the newest down to 1.12.2', vers[vers.length - 1].id === '1.12.2' && vers.some((v) => v.id === '1.20.1'), `${vers[0].id} to ${vers[vers.length - 1].id}`);

    for (const version of list.split(',')) {
      const builds = await api('GET', `/api/types/forge/versions/${version}/builds`);
      const recommended = builds.find((b) => b.channel === 'STABLE');
      ok(`${version}: has builds, with a recommended one`, builds.length > 0 && !!recommended, recommended && recommended.id);
      const c = await api('POST', '/api/servers', { name: `Forge ${version}`, type: 'forge', version, build: 'latest', java: 'auto', eula: true, onlineMode: false, startAfterInstall: true, subscriptionId: sub.id });
      const id = c.id;
      const dir = path.join(data, 'servers', id);
      const wait = async (want, ms) => { const t = Date.now(); let s; while (Date.now() - t < ms) { s = await api('GET', `/api/servers/${id}`); if (s.status === want) return s; await sleep(2000); } return s; };
      const logText = async () => JSON.stringify(await api('GET', `/api/servers/${id}/log`));
      const t0 = Date.now();
      let s = await wait('running', 35 * 60 * 1000);
      ok(`${version}: installs and starts by itself`, s.status === 'running', `${s.status}, ${Math.round((Date.now() - t0) / 1000)} s, Forge ${s.installedBuild}, Java ${s.javaMajor}`);
      if (s.status !== 'running') { console.log((await logText()).slice(-2500)); continue; }
      ok(`${version}: picked the recommended build`, s.installedBuild === recommended.id, s.installedBuild);
      ok(`${version}: installer removed`, !fs.existsSync(path.join(dir, 'forge-installer.jar')));
      const old = version === '1.12.2';
      ok(`${version}: starts the right way`, old ? fs.existsSync(path.join(dir, 'server.jar')) : fs.existsSync(path.join(dir, 'libraries/net/minecraftforge/forge', `${version}-${s.installedBuild}`, 'unix_args.txt')), old ? 'server.jar' : 'args file');
      if (old) ok('1.12.2: runs on Java 8', s.javaMajor === 8, `Java ${s.javaMajor}`);
      const r = await join('ForgeTester', c.port, PROTOCOL[version]);
      ok(`${version}: a vanilla client logs in`, r.result === 'joined', r.result);
      await sleep(4000);
      const log = await logText();
      ok(`${version}: Tree Host sees the player`, /ForgeTester.{0,60}(joined the game|logged in with entity id)/.test(log));
      // Forge's own log prints the folder it runs in: /data in a container, this PC's path when run directly.
      ok(`${version}: console stays clean`, (log.match(/\[Installer\]/g) || []).length < 60 && (isolation !== 'docker' || !log.includes(path.basename(data))));
      r.close();
      await sleep(1500);
      await api('POST', `/api/servers/${id}/stop`, {});
      s = await wait('stopped', 180000);
      ok(`${version}: stops cleanly`, s.status === 'stopped');
      const t1 = Date.now();
      await api('POST', `/api/servers/${id}/start`, {});
      s = await wait('running', 10 * 60 * 1000);
      ok(`${version}: second start does not reinstall`, s.status === 'running' && !s.needsInstall, `${Math.round((Date.now() - t1) / 1000)} s`);
      await api('POST', `/api/servers/${id}/stop`, {});
      await wait('stopped', 180000);
      const search = await api('GET', `/api/servers/${id}/modrinth/search?q=jei`);
      ok(`${version}: mods tab searches Forge mods`, Array.isArray(search) && search.length > 0 && s.pluginDir === 'mods', `${search.length} results`);
    }
  } catch (e) {
    console.log('ERROR', e.message);
    process.exitCode = 1;
  } finally {
    srv.kill();
    await sleep(1500);
  }
})();
