'use strict';
// SFTP logins (src/sftp.js): who SFTPGo lets in, where, read or read-write, the disk quota, and the brute-force count.
// Run: node --test test/sftp.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const sftp = require('../src/sftp');

const inst = { dir: '/var/lib/tree-host/servers/smp-1a2b', cfg: { id: 'smp-1a2b' } };
const steve = { id: 'u1', username: 'steve.mc', sftp: { passHash: 'hash:right' } };
function deps(over = {}) {
  return {
    findUser: (login) => (login.toLowerCase() === 'steve.mc' ? steve : null),
    getServer: (id) => (id === 'smp-1a2b' ? inst : null),
    verify: async (pw, hash) => hash === `hash:${pw}`,
    access: () => 'write',
    refusal: () => null,
    limitBytes: () => 10 * 1024 ** 3,
    diskUsed: async () => 4 * 1024 ** 3,
    ...over,
  };
}
const login = (body, over) => sftp.authorize({ username: 'steve.mc.smp-1a2b', password: 'right', ip: '1.2.3.4', ...body }, deps(over));

test('the login name is "<username>.<server id>", and usernames may have dots', () => {
  assert.deepEqual(sftp.parseUsername('steve.mc.smp-1a2b'), { login: 'steve.mc', serverId: 'smp-1a2b' });
  for (const bad of ['', 'steve', '.smp', 'steve.', null]) assert.equal(sftp.parseUsername(bad), null, String(bad));
});

test('the right password opens exactly that server folder, read-write, with no symlinks, chmod or other protocols', async () => {
  const r = await login();
  assert.equal(r.ok, true);
  assert.equal(r.user.username, 'steve.mc.smp-1a2b');
  assert.equal(r.user.home_dir, inst.dir);
  assert.equal(r.user.status, 1);
  assert.deepEqual(r.user.permissions, { '/': sftp.WRITE_PERMS });
  for (const p of ['create_symlinks', 'chmod', 'chown', '*']) assert.ok(!sftp.WRITE_PERMS.includes(p), p);
  assert.deepEqual(r.user.filters.denied_protocols, ['FTP', 'DAV', 'HTTP']);
  assert.equal(r.user.uid, 0);
});

test('read access lists and downloads only', async () => {
  const r = await login({}, { access: () => 'read' });
  assert.deepEqual(r.user.permissions, { '/': ['list', 'download'] });
  assert.equal(r.user.quota_size, 0, 'nothing to limit when nothing can be uploaded');
});

test('wrong password, unknown name, no SFTP password: refused and counted as a wrong password', async () => {
  assert.deepEqual(await login({ password: 'wrong' }), { ok: false, wrongPassword: true, reason: 'wrong username or password' });
  assert.equal((await login({ username: 'alex.smp-1a2b' })).wrongPassword, true);
  assert.equal((await login({ username: 'nodots' })).wrongPassword, true);
  const noPw = { ...steve, sftp: undefined };
  assert.equal((await login({}, { findUser: () => noPw })).wrongPassword, true);
});

test('the right password still checks the server: no access, unknown server, suspended. Not counted as brute force', async () => {
  const none = await login({}, { access: () => null });
  assert.equal(none.ok, false);
  assert.ok(!none.wrongPassword);
  assert.equal((await login({ username: 'steve.mc.other-0000' })).ok, false);
  const susp = await login({}, { refusal: () => "the server's plan is unpaid" });
  assert.deepEqual([susp.ok, susp.reason, !!susp.wrongPassword], [false, "the server's plan is unpaid", false]);
});

test('timing: an unknown account still runs the password check', async () => {
  let checked = 0;
  await login({ username: 'ghost.smp-1a2b' }, { verify: async () => (checked++, false) });
  assert.equal(checked, 1);
});

test('quota leaves exactly the plan free space, whatever SFTPGo has counted so far', async () => {
  const GB = 1024 ** 3;
  assert.equal(sftp.quotaBytes(10 * GB, 4 * GB, 0), 6 * GB);
  // SFTPGo counted 1 GB of uploads already (also on disk): its remaining room stays 6 GB.
  assert.equal(sftp.quotaBytes(10 * GB, 4 * GB, 1 * GB) - 1 * GB, 6 * GB);
  assert.equal(sftp.quotaBytes(10 * GB, 12 * GB, 0), 1, 'a full disk is 1 byte, never 0 (0 is "no limit" to SFTPGo)');
  assert.equal(sftp.quotaBytes(0, 4 * GB, 0), 0, 'no plan limit: no quota (staff or local servers)');
  const r = await login({ user: { used_quota_size: 512 } });
  assert.equal(r.user.quota_size, 6 * GB + 512);
});

test('brute force: 5 different wrong passwords from one address in 10 minutes; FileZilla retries count once', () => {
  let now = 0;
  const c = new sftp.FailureCounter({ now: () => now });
  for (let i = 0; i < 3; i++) assert.equal(c.record('1.2.3.4', 'steve.smp', 'same-wrong'), false);
  for (let i = 1; i <= 3; i++) assert.equal(c.record('1.2.3.4', 'steve.smp', `wrong${i}`), false);
  assert.equal(c.record('5.6.7.8', 'steve.smp', 'other'), false, 'another address has its own count');
  assert.equal(c.record('1.2.3.4', 'steve.smp', 'wrong4'), true, 'the 5th different wrong password');
  now += 11 * 60000;
  assert.equal(c.record('1.2.3.4', 'steve.smp', 'wrong5'), false, 'older than 10 minutes no longer counts');
  c.clear('1.2.3.4');
  assert.equal(c.byIp.has('1.2.3.4'), false);
});

test('new SFTP passwords are long, random and easy to read', () => {
  const a = sftp.newPassword();
  assert.match(a, /^[a-km-zA-HJ-NP-Z2-9]{20}$/);
  assert.notEqual(a, sftp.newPassword());
});

test('activity: a burst of uploads is one line', () => {
  const lines = [];
  const b = new sftp.EventBatcher((i, who, text) => lines.push(`${who} ${text}`), { delayMs: 60000 });
  for (const f of ['/world/level.dat', '/world/region/r.0.0.mca', '/world/region/r.0.1.mca', '/world/region/r.1.0.mca']) b.add(inst, 'steve', 'upload', f);
  b.add(inst, 'steve', 'delete', '/old.zip');
  b.add(inst, 'steve', 'chmod', '/x');
  b.flushAll();
  assert.deepEqual(lines, [
    'steve uploaded 4 files over SFTP (/world/level.dat, /world/region/r.0.0.mca, /world/region/r.0.1.mca, ...)',
    'steve deleted /old.zip over SFTP',
  ]);
  assert.equal(sftp.describe('mkdir', ['/a', '/b']), 'made 2 folders over SFTP (/a, /b)');
});
