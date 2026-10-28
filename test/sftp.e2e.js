'use strict';
// End-to-end: SFTP logins (src/sftp.js) against a real Tree Host, asking exactly what SFTPGo asks on each login.
// Starts its own Tree Host (team mode, demo billing, a throwaway data folder) and stops it at the end:
//   node test/sftp.e2e.js
// Covers: only SFTPGo may ask (this machine + the secret), owner / Co-owner / Helper / Viewer / removed member,
// "..", other servers, the disk quota, the brute-force block and the activity log.
// What it can't cover without SFTPGo itself (chroot enforcement, refusing to follow links) is in the checklist on
// the Task Board card "SFTP safety", to run once on the real machine.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 20000 + Math.floor(Math.random() * 20000);
const B = `http://localhost:${PORT}`;
const SECRET = 'e2e-sftp-secret-0123456789';
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'th-sftp-'));
// A pretend FileZilla installer for the "Download FileZilla" button (src/downloads.js).
fs.mkdirSync(path.join(data, 'downloads', 'filezilla'), { recursive: true });
fs.writeFileSync(path.join(data, 'downloads', 'filezilla', 'FileZilla_3.70.0_win64-setup.exe'), 'pretend installer');
let failed = 0;
const check = (label, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? `  (${extra})` : ''}`);
};

function client() {
  let ck = '';
  return async (m, p, b) => {
    const r = await fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', Origin: B, Cookie: ck }, body: b && JSON.stringify(b) });
    const s = r.headers.getSetCookie().find((c) => c.startsWith('th_session='));
    if (s) ck = s.split(';')[0];
    let d = null;
    try { d = await r.json(); } catch {}
    return { status: r.status, data: d };
  };
}
const signup = (call, u) => call('POST', '/api/auth/signup', { username: u, email: `${u}@example.com`, password: 'Oak-Lantern-test-123', acceptTerms: true, birthYear: 1995 });

/** What SFTPGo sends: POST with the secret in the query, straight from 127.0.0.1. */
async function hook(body, { key = SECRET, headers = {}, route = 'sftp-auth' } = {}) {
  const r = await fetch(`http://127.0.0.1:${PORT}/api/internal/${route}?key=${encodeURIComponent(key)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  let d = null;
  try { d = await r.json(); } catch {}
  return { status: r.status, data: d };
}
const sftpLogin = (username, password, ip = '198.51.100.7', user) => hook({ username, password, ip, protocol: 'SSH', ...(user ? { user } : {}) });

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, TREEHOST_DATA: data, TREEHOST_PORT: String(PORT), TREEHOST_HOST: '127.0.0.1', TREEHOST_TEAM: '1', BILLING_DEMO: '1', TREEHOST_PUBLIC_URL: B, TREEHOST_TEST_SITE: '', TREEHOST_SFTP_SECRET: SECRET, TREEHOST_SFTP_HOST: 'sftp.example.test', TREEHOST_ISOLATION: 'none' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  srv.stdout.on('data', (d) => (log += d));
  srv.stderr.on('data', (d) => (log += d));
  try {
    for (let i = 0; i < 60; i++) {
      if (await fetch(`${B}/api/health`).then((r) => r.ok, () => false)) break;
      await new Promise((r) => setTimeout(r, 500));
    }

    // ----- only SFTPGo may ask -----
    check('the probe answers (deploy/doctor.sh)', (await hook({ probe: true })).data?.probe === true);
    check('a wrong secret gets 404', (await hook({ probe: true }, { key: 'nope' })).status === 404);
    check('through a proxy (X-Forwarded-For) gets 404', (await hook({ probe: true }, { headers: { 'X-Forwarded-For': '1.2.3.4' } })).status === 404);
    check('the event hook needs the secret too', (await hook({}, { key: 'nope', route: 'sftp-event' })).status === 404);

    const owner = client();
    await signup(owner, 'siteowner'); // the first account runs the site
    const a = client();
    const f = client();
    await signup(a, 'alice.mc'); // a dot in the username
    await signup(f, 'friend1');
    await a('POST', '/api/billing/checkout', { planId: 'sapling', consent: { renewal: true, adult: true, withdrawal: true } });
    const sub = (await a('GET', '/api/billing')).data.subscriptions[0];
    const created = await a('POST', '/api/servers', { name: 'Alice SMP', type: 'vanilla', version: '1.21.1', eula: true, subscriptionId: sub.id });
    const sid = created.data && created.data.id;
    check('alice has a server', !!sid, created.status);
    const bob = client();
    await signup(bob, 'bob1');
    await bob('POST', '/api/billing/checkout', { planId: 'sapling', consent: { renewal: true, adult: true, withdrawal: true } });
    const bsub = (await bob('GET', '/api/billing')).data.subscriptions[0];
    const otherId = (await bob('POST', '/api/servers', { name: 'Bob SMP', type: 'vanilla', version: '1.21.1', eula: true, subscriptionId: bsub.id })).data?.id;
    check('bob has a server too', !!otherId);

    // ----- the card and the password -----
    const card = (await a('GET', `/api/servers/${sid}/sftp`)).data;
    check('the card shows host, port and login name', card && card.enabled && card.host === 'sftp.example.test' && card.port === 2022 && card.username === `alice.mc.${sid}`, JSON.stringify(card));
    check('...owner access is read-write', card.access === 'write');
    check('...no SFTP password yet', card.hasPassword === false);
    check('no SFTP password: refused', (await sftpLogin(`alice.mc.${sid}`, 'Oak-Lantern-test-123')).status === 401);
    const pw = (await a('POST', '/api/account/sftp-password')).data.password;
    check('a new SFTP password is shown once', /^[A-Za-z0-9]{20}$/.test(pw || ''));
    check('...and the card knows', (await a('GET', `/api/servers/${sid}/sftp`)).data.hasPassword === true);
    check('the website password is not the SFTP password', (await sftpLogin(`alice.mc.${sid}`, 'Oak-Lantern-test-123')).status === 401);

    const ok = await sftpLogin(`alice.mc.${sid}`, pw);
    check('the owner logs in', ok.status === 200 && ok.data.username === `alice.mc.${sid}`, ok.status);
    check('...locked to the server folder', ok.data.home_dir === path.join(data, 'servers', sid), ok.data.home_dir);
    check('...read-write without symlinks or chmod', ok.data.permissions['/'].includes('upload') && !ok.data.permissions['/'].some((p) => ['create_symlinks', 'chmod', '*'].includes(p)));
    const planBytes = 15 * 1024 ** 3; // Sapling: 15 GB (src/billing.js)
    check('...with the plan disk as quota', ok.data.quota_size > planBytes - 1024 ** 3 && ok.data.quota_size <= planBytes, ok.data.quota_size);
    // (the new server's folder may still be filling in between the two logins, so allow a little drift)
    const counted = (await sftpLogin(`alice.mc.${sid}`, pw, undefined, { used_quota_size: 50 * 1024 ** 2 })).data.quota_size - ok.data.quota_size;
    check('...and it accounts for what SFTPGo already counted', Math.abs(counted - 50 * 1024 ** 2) < 10 * 1024 ** 2, counted);

    // ----- other folders -----
    { const r = await sftpLogin(`alice.mc.${otherId}`, pw); check("another person's server: refused", r.status === 403, `${otherId} ${r.status} ${JSON.stringify(r.data)}`); }
    { const r = await sftpLogin(`alice.mc.${sid}/../../etc`, pw); check('".." in the login name: refused', [401, 403].includes(r.status), r.status); }
    check('an unknown server: refused', (await sftpLogin('alice.mc.nope-0000', pw)).status === 403);

    // ----- friends -----
    const fpw = (await f('POST', '/api/account/sftp-password')).data.password;
    const friendLogin = () => sftpLogin(`friend1.${sid}`, fpw);
    check('not shared yet: refused', (await friendLogin()).status === 403);
    const roles = { coowner: 'write', helper: 'read', viewer: 'read' };
    for (const [role, want] of Object.entries(roles)) {
      await a('POST', `/api/servers/${sid}/members`, { user: 'friend1', role });
      const r = await friendLogin();
      const got = r.status === 200 ? (r.data.permissions['/'].includes('upload') ? 'write' : 'read') : r.status;
      check(`a ${role} gets ${want} access (same as the Files tab)`, got === want, got);
      check(`...and the card says so`, (await f('GET', `/api/servers/${sid}/sftp`)).data.access === want);
    }
    const fid = (await f('GET', '/api/auth/me')).data.user.id;
    await a('DELETE', `/api/servers/${sid}/members/${fid}`);
    check('a removed member is refused at the next login', (await friendLogin()).status === 403);

    // ----- activity -----
    await hook({ action: 'upload', username: `alice.mc.${sid}`, virtual_path: '/world/level.dat', status: 1 }, { route: 'sftp-event' });
    await hook({ action: 'upload', username: `alice.mc.${sid}`, virtual_path: '/world/region/r.0.0.mca', status: 1 }, { route: 'sftp-event' });
    await hook({ action: 'upload', username: `alice.mc.${sid}`, virtual_path: '/big.zip', status: 3 }, { route: 'sftp-event' });
    await new Promise((r) => setTimeout(r, 6000));
    const events = (await a('GET', `/api/activity?server=${sid}`)).data || [];
    check('the login is in the activity log', events.some((e) => /signed in over SFTP/.test(e.text)));
    check('uploads are one activity line', events.filter((e) => /uploaded 2 files over SFTP/.test(e.text)).length === 1, events.map((e) => e.text).join(' | '));
    check('an upload over quota is not logged as done', !events.some((e) => /big\.zip/.test(e.text)));

    // ----- brute force -----
    const bad = '203.0.113.9';
    for (let i = 0; i < 3; i++) await sftpLogin(`alice.mc.${sid}`, 'same-wrong', bad); // FileZilla retrying
    check('a retried wrong password counts once', (await sftpLogin(`alice.mc.${sid}`, pw, bad)).status === 200);
    for (let i = 1; i <= 5; i++) await sftpLogin(`alice.mc.${sid}`, `wrong-${i}`, bad);
    check('after 5 wrong passwords the right one is refused', (await sftpLogin(`alice.mc.${sid}`, pw, bad)).status === 403);
    check('...only for that address', (await sftpLogin(`alice.mc.${sid}`, pw, '198.51.100.8')).status === 200);
    const sec = (await owner('GET', '/api/admin/security')).data;
    check('...and the block shows on the Security dashboard', (sec.blocked || []).some((x) => x.ip === bad && /SFTP/.test(x.reason)), JSON.stringify(sec.blocked));

    // ----- FileZilla from Tree Host -----
    const fz = (await a('GET', '/api/downloads/filezilla')).data;
    check('FileZilla downloads are listed', fz && fz.installers.length === 1 && fz.installers[0].id === 'windows' && fz.installers[0].version === '3.70.0', JSON.stringify(fz));
    const dl = await fetch(`${B}/api/downloads/filezilla/windows`, { headers: { Cookie: (await (async () => { const r = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: B }, body: JSON.stringify({ username: 'alice.mc', password: 'Oak-Lantern-test-123' }) }); return r.headers.getSetCookie().find((c) => c.startsWith('th_session=')).split(';')[0]; })()) } });
    check('...and download as the file', dl.status === 200 && /attachment; filename="FileZilla_3\.70\.0_win64-setup\.exe"/.test(dl.headers.get('content-disposition')) && (await dl.text()) === 'pretend installer');
    check('a computer with no installer: 404', (await a('GET', '/api/downloads/filezilla/mac-arm')).status === 404);
    check('no path tricks', (await a('GET', '/api/downloads/filezilla/..%2F..%2Finstances.json')).status === 404);
    check('signed out: no download', (await fetch(`${B}/api/downloads/filezilla/windows`)).status === 401);

    // ----- turning it off -----
    await a('DELETE', '/api/account/sftp-password');
    check('removing the SFTP password stops logins', (await sftpLogin(`alice.mc.${sid}`, pw)).status === 401);
  } catch (e) {
    failed++;
    console.log('FAIL  crashed:', e.stack);
  } finally {
    srv.kill();
    if (failed) console.log(log.split('\n').slice(-30).join('\n'));
    console.log(failed ? `\n${failed} failed` : '\nAll passed');
    process.exitCode = failed ? 1 : 0;
  }
})();
