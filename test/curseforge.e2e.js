'use strict';
// Real test of CurseForge modpacks: a pack with a server pack, one without, and the blocked-mods list. Downloads a lot;
// not run in CI. Needs CURSEFORGE_API_KEY. Starts its own demo site on a data folder you give it (use a new one):
//   node test/curseforge.e2e.js <data folder> [off|docker]
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const curseforge = require('../src/curseforge');

const ROOT = path.resolve(__dirname, '..');
const [, , data, isolation = 'off'] = process.argv;
if (!process.env.CURSEFORGE_API_KEY) {
  console.log('SKIP test/curseforge.e2e.js: set CURSEFORGE_API_KEY.');
  process.exit(0);
}
const PORT = 8834;
const base = `http://127.0.0.1:${PORT}`;
const PACKS = [
  { title: 'The Pixelmon Modpack', mod: 389615, file: 5954570, type: 'forge', how: 'server pack' },
  { title: 'FTB Presents Direwolf20 1.12', mod: 281999, file: 6643304, type: 'forge', how: 'file list' },
];
const BLOCKED = { title: 'Create: Above and Beyond', mod: 542763, file: 3567550, blocked: 2 };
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

async function blockedList() {
  // The server pack is skipped on purpose, so this goes through the file list and meets the blocked mods.
  const cache = path.join(data, 'cache');
  fs.mkdirSync(cache, { recursive: true });
  const pack = await curseforge.readPack(BLOCKED.mod, BLOCKED.file, cache);
  pack.serverPackFileId = null;
  const dir = path.join(data, 'blocked-test');
  fs.mkdirSync(dir, { recursive: true });
  const lines = [];
  const inst = { dir, sysLog: (l) => lines.push(l), logActivity: () => {} };
  const r = await curseforge.installPack(inst, pack, cache);
  ok(`${BLOCKED.title}: lists blocked mods instead of failing`, r.blocked.length === BLOCKED.blocked, r.blocked.map((b) => b.name).join(', '));
  ok(`${BLOCKED.title}: each has a name and a CurseForge link`, r.blocked.every((b) => b.name && /^https:\/\/www\.curseforge\.com\//.test(b.url || '')), r.blocked.map((b) => b.url).join(' '));
  ok(`${BLOCKED.title}: the console names them`, r.blocked.every((b) => lines.some((l) => l.includes(b.name))));
  const jars = fs.readdirSync(path.join(dir, 'mods')).filter((f) => f.endsWith('.jar')).length;
  ok(`${BLOCKED.title}: the other mods download`, jars > 100, `${jars} jars, ${r.files} files`);
  ok(`${BLOCKED.title}: the pack's configs arrive`, fs.existsSync(path.join(dir, 'config')));
}

(async () => {
  fs.mkdirSync(data, { recursive: true });
  const env = { ...process.env, TREEHOST_DATA: data, TREEHOST_PUBLIC_URL: base, TREEHOST_PORT: String(PORT), BILLING_DEMO: '1', TREEHOST_PORTS: '27600-27700', TREEHOST_ISOLATION: isolation, TREEHOST_ALLOW_UNSAFE: isolation === 'off' ? '1' : '' };
  for (const k of Object.keys(env)) if (/^(FIREBASE|STRIPE|RESEND)/.test(k)) delete env[k];
  const srv = spawn(process.execPath, ['src/server.js', '--no-open'], { cwd: ROOT, env, stdio: 'ignore', windowsHide: true });
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(`${base}/api/plans`)).ok) break; } catch {} await sleep(500); }
    await api('POST', '/api/auth/signup', { username: 'cfowner', email: 'cfowner@example.test', password: 'Oak-Lantern-test-123', acceptTerms: true, birthYear: 1995 })
      .catch(() => api('POST', '/api/auth/login', { username: 'cfowner', password: 'Oak-Lantern-test-123' }));
    await api('POST', '/api/billing/checkout', { planId: 'redwood', consent: { renewal: true, adult: true, withdrawal: true } });
    const sub = (await api('GET', '/api/billing')).subscriptions[0];
    ok('the site offers CurseForge', (await api('GET', '/api/modpacks/sources')).curseforge === true);
    const byId = await api('GET', `/api/modpacks/search?source=curseforge&q=${PACKS[0].mod}`);
    ok('a pasted Project ID finds the pack', byId.length === 1 && byId[0].title === PACKS[0].title, byId[0] && byId[0].title);
    const words = await api('GET', '/api/modpacks/search?source=curseforge&q=pixelmon').then((h) => `${h.length} results`, (e) => `refused: ${e.message.slice(0, 140)}`);
    console.log(`  word search: ${words}`);
    await blockedList();

    for (const pack of PACKS) {
      const versions = await api('GET', `/api/modpacks/${pack.mod}/versions?source=curseforge`);
      ok(`${pack.title}: versions name their loader`, versions.length > 0 && versions.every((v) => v.loader), `${versions.length} versions, first ${versions[0] && versions[0].loader}`);
      const s = await api('POST', '/api/servers', { modpack: { source: 'curseforge', modId: String(pack.mod), versionId: String(pack.file) }, name: pack.title.slice(0, 40), subscriptionId: sub.id, eula: true, onlineMode: false });
      ok(`${pack.title}: the pack decides the server`, s.type === pack.type, `${s.typeLabel} ${s.version}, loader ${s.build}`);
      const logs = async () => (await api('GET', `/api/servers/${s.id}/log`)).lines.map((x) => x.t);
      const t0 = Date.now();
      let lines = [];
      for (;;) {
        lines = await logs();
        if (lines.some((t) => /Modpack .* installed|Modpack install failed/.test(t)) || Date.now() - t0 > 25 * 60000) break;
        await sleep(3000);
      }
      const done = lines.find((t) => /Modpack .* installed|Modpack install failed/.test(t));
      ok(`${pack.title}: files install through the ${pack.how}`, !!done && /installed/.test(done) && (pack.how === 'server pack') === /server pack/.test(done), done && done.slice(0, 150));
      const dir = path.join(data, 'servers', s.id);
      const mods = fs.existsSync(path.join(dir, 'mods')) ? fs.readdirSync(path.join(dir, 'mods')).filter((f) => f.endsWith('.jar')).length : 0;
      console.log(`  ${mods} mod jars, ${Math.round((Date.now() - t0) / 1000)} s`);
      const wait = async (test, ms) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await api('GET', `/api/servers/${s.id}`); if (test(v)) return v; await sleep(3000); } return v; };
      const idle = await wait((v) => v.status === 'stopped', 35 * 60000);
      ok(`${pack.title}: the loader finishes installing`, idle.status === 'stopped' && !idle.needsInstall, `${idle.status}, loader ${idle.installedBuild}`);
      ok(`${pack.title}: no leftover start scripts or second loader`, !fs.readdirSync(dir).some((f) => /\.(sh|bat|cmd)$/i.test(f) && !/^run\.(sh|bat)$/i.test(f)));
      await api('POST', `/api/servers/${s.id}/start`, {});
      let started = false;
      const up = await wait((v) => {
        if (v.status === 'starting') started = true;
        return v.status === 'running' || (started && v.status === 'stopped');
      }, 20 * 60000);
      ok(`${pack.title}: starts with its mods`, up.status === 'running', `${up.status}, Java ${up.javaMajor}`);
      if (up.status !== 'running') console.log((await logs()).slice(-25).join('\n').slice(-2500));
      else {
        await api('POST', `/api/servers/${s.id}/stop`, {});
        await wait((v) => v.status === 'stopped', 240000);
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
