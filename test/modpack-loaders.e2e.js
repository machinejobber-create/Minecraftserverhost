'use strict';
// Real test of Forge and NeoForge modpacks from Modrinth: search and versions name the loader, the pack decides the
// server type and loader, its mods download, and the server starts with them. Downloads a lot; not run in CI.
// Starts its own demo site on a data folder you give it (use a new one):
//   node test/modpack-loaders.e2e.js <data folder> [off|docker]
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const [, , data, isolation = 'off'] = process.argv;
const PORT = 8833;
const base = `http://127.0.0.1:${PORT}`;
// Small packs, so the test doesn't take all day. Modrinth version ids.
const PACKS = [
  { title: 'Zombie Invade', project: 'l9m9tuPN', version: 'M8j2mfGj', type: 'forge', loader: 'Forge' },
  { title: 'BlockFront', project: 'tT6OXNXX', version: 'RmZ04t4T', type: 'neoforge', loader: 'NeoForge' },
  // These two ship client-only mods without marking them, which used to crash the server.
  { title: 'Create+', project: 't1tOiUHZ', version: 'BSg2ZS8u', type: 'neoforge', loader: 'NeoForge' },
];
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

(async () => {
  fs.mkdirSync(data, { recursive: true });
  const env = { ...process.env, TREEHOST_DATA: data, TREEHOST_PUBLIC_URL: base, TREEHOST_PORT: String(PORT), BILLING_DEMO: '1', TREEHOST_PORTS: '27600-27700', TREEHOST_ISOLATION: isolation, TREEHOST_ALLOW_UNSAFE: isolation === 'off' ? '1' : '' };
  for (const k of Object.keys(env)) if (/^(FIREBASE|STRIPE|RESEND)/.test(k)) delete env[k];
  const srv = spawn(process.execPath, ['src/server.js', '--no-open'], { cwd: ROOT, env, stdio: 'ignore', windowsHide: true });
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(`${base}/api/plans`)).ok) break; } catch {} await sleep(500); }
    await api('POST', '/api/auth/signup', { username: 'packowner', email: 'packowner@example.test', password: 'Oak-Lantern-test-123', acceptTerms: true, birthYear: 1995 })
      .catch(() => api('POST', '/api/auth/login', { username: 'packowner', password: 'Oak-Lantern-test-123' }));
    await api('POST', '/api/billing/checkout', { planId: 'redwood', consent: { renewal: true, adult: true, withdrawal: true } });
    const sub = (await api('GET', '/api/billing')).subscriptions[0];
    const hits = await api('GET', '/api/modpacks/search?q=');
    ok('search returns modpacks', Array.isArray(hits) && hits.length > 0, `${hits.length} results`);

    for (const pack of PACKS) {
      const versions = await api('GET', `/api/modpacks/${pack.project}/versions`);
      const listed = versions.find((v) => v.id === pack.version);
      ok(`${pack.title}: version is listed with its loader`, listed && listed.loader === pack.loader, listed && `${listed.number}, ${listed.loader}, ${listed.gameVersions}`);
      const s = await api('POST', '/api/servers', { modpack: { versionId: pack.version }, name: pack.title, subscriptionId: sub.id, eula: true, onlineMode: false });
      ok(`${pack.title}: the pack decides the server type`, s.type === pack.type, `${s.typeLabel} ${s.version}, loader ${s.build}`);
      const logs = async () => (await api('GET', `/api/servers/${s.id}/log`)).lines.map((x) => x.t);
      let lines = [];
      const t0 = Date.now();
      for (;;) {
        lines = await logs();
        if (lines.some((t) => /Modpack .* installed|Modpack install failed/.test(t)) || Date.now() - t0 > 15 * 60000) break;
        await sleep(3000);
      }
      const done = lines.find((t) => /Modpack .* installed|Modpack install failed/.test(t));
      ok(`${pack.title}: mods download`, !!done && /installed/.test(done), done);
      const dir = path.join(data, 'servers', s.id);
      const modsDir = path.join(dir, 'mods');
      const mods = fs.existsSync(modsDir) ? fs.readdirSync(modsDir).filter((f) => f.endsWith('.jar')).length : 0;
      console.log(`  ${mods} mod jars`);
      const wait = async (test, ms) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await api('GET', `/api/servers/${s.id}`); if (test(v)) return v; await sleep(3000); } return v; };
      const idle = await wait((v) => v.status === 'stopped', 35 * 60000);
      ok(`${pack.title}: the loader finishes installing`, idle.status === 'stopped' && !idle.needsInstall, `${idle.status}, loader ${idle.installedBuild}`);
      await api('POST', `/api/servers/${s.id}/start`, {});
      let started = false; // back to "stopped" after starting means it crashed
      const up = await wait((v) => {
        if (v.status === 'starting') started = true;
        return v.status === 'running' || (started && v.status === 'stopped');
      }, 15 * 60000);
      const tail = (await logs()).slice(-200).join('\n');
      ok(`${pack.title}: starts with its mods`, up.status === 'running', `${up.status}, Java ${up.javaMajor}`);
      if (up.status !== 'running') console.log(tail.slice(-2500));
      else {
        await api('POST', `/api/servers/${s.id}/stop`, {});
        await wait((v) => v.status === 'stopped', 180000);
      }
    }
  } catch (e) {
    console.log('ERROR', e.message);
    process.exitCode = 1;
  } finally {
    srv.kill();
    await sleep(1500);
  }
})();
