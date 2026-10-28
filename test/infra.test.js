'use strict';
// Unit tests for the infrastructure layer (node --test, zero deps):
//   Run: node --test test/infra.test.js
// Covers: the sysadmin roles' permission sets, host registration/token auth, heartbeat ingest,
// the whitelisted action queue, and the maintenance log.

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');
const { Rbac } = require('../src/rbac');
const { Infra } = require('../src/infra');
const { CloudflareDns } = require('../src/cloudflare-dns');

let db = {};
store.save = (name, data) => ((db[name] = JSON.parse(JSON.stringify(data))), Promise.resolve());
store.load = (name) => Promise.resolve(db[name]);

const freshInfra = async () => {
  db = {};
  const infra = new Infra({ envToken: 'env-secret-token' });
  await infra.ready;
  return infra;
};

// ----- roles -----

test('sysadmin has the infra permissions and none of the business ones', async () => {
  const rbac = new Rbac();
  const sys = { role: 'sysadmin' };
  for (const p of ['infra.view', 'infra.dns.manage', 'infra.containers.manage', 'infra.hosts.manage', 'infra.maintenance.manage', 'system.view', 'audit.view', 'console.access']) {
    assert.equal(rbac.can(sys, p), true, `sysadmin should have ${p}`);
  }
  for (const p of ['billing.view', 'billing.manage', 'users.view', 'users.manage', 'users.roles', 'servers.operate', 'settings.manage', 'roles.manage', 'security.act']) {
    assert.equal(rbac.can(sys, p), false, `sysadmin must NOT have ${p}`);
  }
});

test('sysadmin-trial can watch but not touch', async () => {
  const rbac = new Rbac();
  const t = { role: 'sysadmin-trial' };
  assert.equal(rbac.can(t, 'infra.view'), true);
  assert.equal(rbac.can(t, 'system.view'), true);
  for (const p of ['infra.dns.manage', 'infra.containers.manage', 'infra.hosts.manage', 'infra.maintenance.manage', 'audit.view']) {
    assert.equal(rbac.can(t, p), false, `trial must NOT have ${p}`);
  }
});

// ----- hosts & agent auth -----

test('registerHost returns the token once and only its hash is stored', async () => {
  const infra = await freshInfra();
  const { host, token } = infra.registerHost('Home PC', 'jeff');
  assert.ok(token.length >= 32);
  assert.equal(infra.hostForToken(token).id, host.id);
  assert.equal(JSON.stringify(infra.doc.hosts).includes(token), false, 'raw token must never be stored');
  assert.equal(infra.hostForToken('wrong-token'), null);
});

test('the env token maps to the primary host without registration', async () => {
  const infra = await freshInfra();
  const h = infra.hostForToken('env-secret-token');
  assert.equal(h.id, 'primary');
  assert.equal(h.kind, 'env');
  assert.throws(() => infra.revokeHost('primary'), /cannot be revoked/);
});

test('revoked hosts stop authenticating', async () => {
  const infra = await freshInfra();
  const { host, token } = infra.registerHost('Old box', 'jeff');
  infra.revokeHost(host.id, 'jeff');
  assert.equal(infra.hostForToken(token), null);
});

// ----- heartbeat & snapshots -----

test('heartbeat stores a bounded snapshot and marks the host seen', async () => {
  const infra = await freshInfra();
  const { token } = infra.registerHost('Home PC', 'jeff');
  const host = infra.hostForToken(token); // the stored record, as the agent routes see it
  const r = infra.heartbeat(host, {
    hostname: 'DESKTOP-1', os: 'Windows 11', uptimeSec: 3600,
    cpu: { cores: 8, pct: 12.5 }, mem: { totalBytes: 1e9, usedBytes: 5e8 },
    disks: [{ mount: 'C:', totalBytes: 1e9, freeBytes: 4e8 }],
    docker: { available: true, containers: [{ name: 'th-1', state: 'running' }] },
    unexpectedHuge: 'x'.repeat(10),
  });
  assert.equal(r.ok, true);
  const s = infra.snapshotFor(host.id);
  assert.equal(s.hostname, 'DESKTOP-1');
  assert.equal(s.online, true);
  assert.equal(s.docker.containers.length, 1);
  assert.equal(s.unexpectedHuge, undefined, 'unknown fields are dropped');
  assert.ok(infra.listHosts()[0].online);
});

// ----- action queue -----

test('only container.restart with a sane name can be queued', async () => {
  const infra = await freshInfra();
  const { host } = infra.registerHost('Home PC', 'jeff');
  const a = infra.queueAction(host.id, 'container.restart', { container: 'th-abc123' }, 'jeff');
  assert.equal(a.status, 'pending');
  assert.deepEqual(infra.pendingActions(host.id), [{ id: a.id, op: 'container.restart', params: { container: 'th-abc123' } }]);
  assert.throws(() => infra.queueAction(host.id, 'shell.exec', { cmd: 'rm -rf /' }), /Unknown operation/);
  assert.throws(() => infra.queueAction(host.id, 'container.restart', { container: 'bad;name' }), /valid container name/);
  assert.throws(() => infra.queueAction(host.id, 'container.restart', { container: '' }), /valid container name/);
});

test('an action can only be finished by the host it was queued for', async () => {
  const infra = await freshInfra();
  const a = infra.registerHost('A', 'jeff');
  const b = infra.registerHost('B', 'jeff');
  const act = infra.queueAction(a.host.id, 'container.restart', { container: 'th-1' }, 'jeff');
  assert.throws(() => infra.finishAction(b.host, act.id, true, 'x'), /No such action/);
  infra.finishAction(a.host, act.id, true, 'th-1\n');
  assert.equal(infra.doc.actions[act.id].status, 'done');
  assert.equal(infra.pendingActions(a.host.id).length, 0);
});

// ----- maintenance -----

test('maintenance entries are validated, stamped and listed newest-first', async () => {
  const infra = await freshInfra();
  assert.throws(() => infra.addMaintenance({ kind: 'note', title: '  ' }, 'jeff'), /title/);
  const m = infra.addMaintenance({ kind: 'update', title: 'Docker Desktop 4.x', note: 'restarted engine', scheduledFor: '2026-12-01T10:00' }, 'jeff');
  assert.equal(m.by, 'jeff');
  assert.equal(m.status, 'done');
  assert.ok(m.scheduledFor > 0);
  assert.equal(infra.listMaintenance()[0].id, m.id);
});

// ----- DNS record validation -----

test('recordBody enforces type, zone and shape', () => {
  const z = 'treehost.online';
  const ok = CloudflareDns.recordBody({ type: 'A', name: 'mc.treehost.online', content: '203.0.113.9', ttl: 300 }, z);
  assert.equal(ok.name, 'mc.treehost.online');
  assert.equal(ok.ttl, 300);
  assert.equal(ok.proxied, false);
  assert.throws(() => CloudflareDns.recordBody({ type: 'A', name: 'other.com', content: '1.2.3.4' }, z), /not inside/);
  assert.throws(() => CloudflareDns.recordBody({ type: 'NAPTR', name: 'x.treehost.online', content: 'x' }, z), /can't be managed/);
  assert.throws(() => CloudflareDns.recordBody({ type: 'MX', name: 'treehost.online', content: 'mail.x.com' }, z), /priority/);
  const mx = CloudflareDns.recordBody({ type: 'MX', name: 'treehost.online', content: 'mail.treehost.online', priority: 10 }, z);
  assert.equal(mx.priority, 10);
  const srv = CloudflareDns.recordBody({ type: 'SRV', name: '_minecraft._tcp.treehost.online', data: { port: 25565, target: 'mc.treehost.online' } }, z);
  assert.equal(srv.data.port, 25565);
  assert.throws(() => CloudflareDns.recordBody({ type: 'SRV', name: '_x._tcp.treehost.online', data: { port: 70000, target: 'mc.x.com' } }, z), /port/);
  // CNAME may be proxied; TXT may not.
  assert.equal(CloudflareDns.recordBody({ type: 'CNAME', name: 'www.treehost.online', content: 'x.com', proxied: true }, z).proxied, true);
  assert.equal(CloudflareDns.recordBody({ type: 'TXT', name: 'treehost.online', content: 'v=spf1', proxied: true }, z).proxied, undefined);
});
