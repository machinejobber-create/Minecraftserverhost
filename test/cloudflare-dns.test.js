'use strict';
// DNS records are shared with production, and a wrong write here breaks a real domain rather than a
// test fixture, so every guard in src/cloudflare-dns.js is pinned down below.
// Run: node --test test/cloudflare-dns.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { CloudflareDns, checkEndpoint, isLabel, isPublicIpv4 } = require('../src/cloudflare-dns');

const TOKEN = 'cf-secret-token-value-do-not-leak';

/**
 * A stand-in Cloudflare. Records the calls it saw so a test can assert on what was sent, and never
 * touches the network.
 */
function fakeApi({ zones = [{ id: 'zone1', name: 'treehost.online' }], records = [], tokenStatus = 'active' } = {}) {
  const calls = [];
  let nextId = 1;
  const store = records.map((r) => ({ id: r.id || `rec${nextId++}`, ttl: 60, ...r }));

  const fetchImpl = async (url, opt = {}) => {
    const method = opt.method || 'GET';
    const path = String(url).replace('https://api.cloudflare.com/client/v4', '');
    const body = opt.body ? JSON.parse(opt.body) : undefined;
    calls.push({ method, path, body, auth: (opt.headers || {}).Authorization });

    const ok = (result) => ({ ok: true, status: 200, json: async () => ({ success: true, result, errors: [] }) });

    if (path === '/user/tokens/verify') return ok({ status: tokenStatus });

    if (path.startsWith('/zones?name=')) {
      const want = decodeURIComponent(path.split('=')[1]);
      return ok(zones.filter((z) => z.name === want));
    }

    const listMatch = /^\/zones\/([^/]+)\/dns_records\?(.*)$/.exec(path);
    if (listMatch && method === 'GET') {
      const q = new URLSearchParams(listMatch[2]);
      if (q.has('name')) return ok(store.filter((r) => r.name === q.get('name')));
      const page = Number(q.get('page') || 1);
      return ok(page === 1 ? store.slice() : []);
    }

    if (/^\/zones\/[^/]+\/dns_records$/.test(path) && method === 'POST') {
      const rec = { id: `new${nextId++}`, ...body };
      store.push(rec);
      return ok(rec);
    }

    const idMatch = /^\/zones\/[^/]+\/dns_records\/([^/?]+)$/.exec(path);
    if (idMatch && method === 'PUT') {
      const i = store.findIndex((r) => r.id === idMatch[1]);
      store[i] = { id: idMatch[1], ...body };
      return ok(store[i]);
    }
    if (idMatch && method === 'DELETE') {
      const i = store.findIndex((r) => r.id === idMatch[1]);
      const [del] = store.splice(i, 1);
      return ok({ id: del && del.id });
    }

    return { ok: false, status: 404, json: async () => ({ success: false, errors: [{ code: 7000, message: `no stub for ${method} ${path}` }] }) };
  };

  return { fetchImpl, calls, store };
}

const make = (opts = {}, api = fakeApi()) =>
  new CloudflareDns({ token: TOKEN, zoneName: 'treehost.online', testerDomain: 'testers.treehost.online', fetchImpl: api.fetchImpl, ...opts });

// ---------- configuration ----------

test('a tester domain outside the zone is refused at construction', () => {
  assert.throws(
    () => new CloudflareDns({ token: TOKEN, zoneName: 'treehost.online', testerDomain: 'testers.example.com' }),
    /not inside zone/,
  );
});

test('with no token the module is simply off, not broken', async () => {
  const d = new CloudflareDns({ token: '', zoneName: 'treehost.online', testerDomain: 'testers.treehost.online' });
  assert.equal(d.enabled, false);
  await assert.rejects(() => d.verify(), /CLOUDFLARE_API_TOKEN is unset/);
});

test('the token is read from the environment when none is passed', () => {
  const had = Object.prototype.hasOwnProperty.call(process.env, 'CLOUDFLARE_API_TOKEN');
  const old = process.env.CLOUDFLARE_API_TOKEN;
  process.env.CLOUDFLARE_API_TOKEN = 'from-env';
  try {
    assert.equal(new CloudflareDns({}).enabled, true);
  } finally {
    if (had) process.env.CLOUDFLARE_API_TOKEN = old;
    else delete process.env.CLOUDFLARE_API_TOKEN;
  }
});

// ---------- the token must never leak ----------

test('the token never appears in an error message', async () => {
  const api = fakeApi();
  const d = make({}, api);
  // Force a failure whose message would otherwise carry the request, token and all.
  d.fetch = async () => {
    throw new Error(`socket hang up while sending Bearer ${TOKEN}`);
  };
  await assert.rejects(
    () => d.verify(),
    (e) => {
      assert.ok(!e.message.includes(TOKEN), `token leaked into: ${e.message}`);
      assert.match(e.message, /<redacted>/);
      return true;
    },
  );
});

test('scrub removes the token from anything on its way to a log', () => {
  const d = make();
  assert.equal(d.scrub(`a ${TOKEN} b`), 'a <redacted> b');
  assert.equal(d.scrub(null), '');
});

test('the token travels only in the Authorization header, never in a URL or body', async () => {
  const api = fakeApi();
  const d = make({}, api);
  await d.ensureJava('srv-1', 'server1', { host: 'abc.tun.ply.gg', port: 25571 });
  for (const c of api.calls) {
    assert.ok(!c.path.includes(TOKEN), `token in URL: ${c.path}`);
    assert.ok(!JSON.stringify(c.body || {}).includes(TOKEN), 'token in request body');
    assert.equal(c.auth, `Bearer ${TOKEN}`);
  }
});

// ---------- verification and zone access ----------

test('verify finds the zone and reports it without the token', async () => {
  const d = make();
  const info = await d.verify();
  assert.deepEqual(info, { zone: 'treehost.online', zoneId: 'zone1', tokenStatus: 'active' });
  assert.ok(!JSON.stringify(info).includes(TOKEN));
});

test('a token that cannot see the zone fails with the permission it needs', async () => {
  const d = make({}, fakeApi({ zones: [] }));
  await assert.rejects(() => d.verify(), /cannot see zone treehost\.online.*Zone:DNS:Edit/s);
});

test('an inactive token is rejected', async () => {
  const d = make({}, fakeApi({ tokenStatus: 'disabled' }));
  await assert.rejects(() => d.verify(), /token is disabled/);
});

// ---------- requirement: never invent an endpoint ----------

test('no endpoint means no record, rather than a guessed one', async () => {
  const api = fakeApi();
  const d = make({}, api);
  await assert.rejects(() => d.ensureJava('srv-1', 'server1'), /no endpoint given/);
  await assert.rejects(() => d.ensureBedrock('srv-1', 'server1', null), /no endpoint given/);
  assert.equal(api.store.length, 0, 'nothing should have been written');
});

test('a malformed endpoint is refused', () => {
  assert.throws(() => checkEndpoint({ host: 'x.ply.gg' }, 'j'), /port must be 1-65535/);
  assert.throws(() => checkEndpoint({ host: '', port: 25565 }, 'j'), /no host/);
  assert.throws(() => checkEndpoint({ host: 'not a host', port: 25565 }, 'j'), /not a hostname/);
  assert.throws(() => checkEndpoint({ host: '10.0.0.999', port: 25565 }, 'j'), /not a valid IPv4/);
});

test('a hostname becomes CNAME and a bare IP becomes A', () => {
  assert.equal(checkEndpoint({ host: 'abc.tun.ply.gg', port: 1 }, 'j').type, 'CNAME');
  assert.equal(checkEndpoint({ host: '203.0.113.9', port: 1 }, 'j').type, 'A');
});

// ---------- requirement: never point at the dashboard's HTTP tunnel ----------

test('a cfargotunnel target is refused for both editions', async () => {
  const api = fakeApi();
  const d = make({}, api);
  const bad = { host: '7b37b02c-c14c-4f5a-95e0-4676c0cd0d2f.cfargotunnel.com', port: 25565 };
  await assert.rejects(() => d.ensureJava('srv-1', 'server1', bad), /HTTP tunnel/);
  await assert.rejects(() => d.ensureBedrock('srv-1', 'server1', bad), /HTTP tunnel/);
  assert.equal(api.store.length, 0);
});

test('reserved names are refused, including the tester dashboard itself', () => {
  const d = make();
  for (const name of ['www', 'demo', 'testers', 'api']) {
    assert.throws(() => d.nameFor(name), /reserved name/, `${name} should be reserved`);
  }
});

test('a label that is not DNS-safe is refused', () => {
  const d = make();
  assert.equal(isLabel('server12'), true);
  assert.equal(isLabel('-bad'), false);
  assert.equal(isLabel('Bad_Label'), false);
  assert.throws(() => d.nameFor('Server 1'), /not a usable subdomain label/);
});

// ---------- requirement: DNS-only, never proxied ----------

test('every host record is created grey-cloud', async () => {
  const api = fakeApi();
  const d = make({}, api);
  await d.ensureJava('srv-1', 'server1', { host: 'abc.tun.ply.gg', port: 25571 });
  await d.ensureBedrock('srv-1', 'server1', { host: 'udp.tun.ply.gg', port: 19132 });

  const hosts = api.store.filter((r) => r.type === 'CNAME' || r.type === 'A');
  assert.ok(hosts.length >= 2);
  for (const r of hosts) assert.equal(r.proxied, false, `${r.name} must be DNS-only`);
});

test('an SRV record carries no proxied flag at all', async () => {
  const api = fakeApi();
  const d = make({}, api);
  await d.ensureJava('srv-1', 'server1', { host: 'abc.tun.ply.gg', port: 25571 });
  const srv = api.store.find((r) => r.type === 'SRV');
  assert.ok(srv, 'an SRV record should exist');
  assert.ok(!('proxied' in srv), 'SRV has no proxy flag in the Cloudflare API');
});

// ---------- requirement: Java TCP and Bedrock UDP stay separate ----------

test('Java gets host plus SRV on the plain name', async () => {
  const api = fakeApi();
  const d = make({}, api);
  const r = await d.ensureJava('srv-1', 'server3', { host: 'abc.tun.ply.gg', port: 25573 });

  assert.equal(r.address, 'server3.testers.treehost.online');
  assert.equal(r.port, 25573);

  const host = api.store.find((x) => x.name === 'server3.testers.treehost.online');
  assert.equal(host.type, 'CNAME');
  assert.equal(host.content, 'abc.tun.ply.gg');

  const srv = api.store.find((x) => x.name === '_minecraft._tcp.server3.testers.treehost.online');
  assert.deepEqual(srv.data, { priority: 0, weight: 0, port: 25573, target: 'abc.tun.ply.gg' });
});

test('Bedrock gets its own name, no SRV, and says the port must be typed', async () => {
  const api = fakeApi();
  const d = make({}, api);
  const r = await d.ensureBedrock('srv-1', 'server3', { host: 'udp.tun.ply.gg', port: 19140 });

  assert.equal(r.address, 'bedrock.server3.testers.treehost.online');
  assert.equal(r.port, 19140);
  assert.equal(r.portMustBeTyped, true, 'Bedrock clients ignore SRV, so the dashboard must show the port');
  assert.equal(api.store.filter((x) => x.type === 'SRV').length, 0);
});

test('the two editions can sit on different tunnels without colliding', async () => {
  const api = fakeApi();
  const d = make({}, api);
  await d.ensureJava('srv-1', 'server1', { host: 'tcp-side.tun.ply.gg', port: 25571 });
  await d.ensureBedrock('srv-1', 'server1', { host: 'udp-side.tun.ply.gg', port: 19132 });

  assert.equal(api.store.find((r) => r.name === 'server1.testers.treehost.online').content, 'tcp-side.tun.ply.gg');
  assert.equal(api.store.find((r) => r.name === 'bedrock.server1.testers.treehost.online').content, 'udp-side.tun.ply.gg');
});

test('Java routing can exist without Bedrock routing', async () => {
  const api = fakeApi();
  const d = make({}, api);
  await d.ensureJava('srv-1', 'server1', { host: 'abc.tun.ply.gg', port: 25571 });
  assert.equal(api.store.some((r) => r.name.startsWith('bedrock.')), false);
});

// ---------- not clobbering anything we do not own ----------

test('a record owned by something else is never overwritten', async () => {
  const api = fakeApi({
    records: [{ name: 'server1.testers.treehost.online', type: 'A', content: '203.0.113.1' }], // no tag
  });
  const d = make({}, api);
  await assert.rejects(
    () => d.ensureJava('srv-1', 'server1', { host: 'abc.tun.ply.gg', port: 25571 }),
    /does not own/,
  );
  assert.equal(api.store[0].content, '203.0.113.1', 'the foreign record must be untouched');
});

test('owned() ignores every untagged record in the zone', async () => {
  const api = fakeApi({
    records: [
      { name: 'treehost.online', type: 'A', content: '203.0.113.1' },
      { name: 'demo.treehost.online', type: 'CNAME', content: 'x.onrender.com' },
      { name: 'server1.testers.treehost.online', type: 'CNAME', content: 'a.tun.ply.gg', comment: 'treehost-tester:srv-1:java-host' },
    ],
  });
  const d = make({}, api);
  const mine = await d.owned();
  assert.equal(mine.length, 1);
    assert.equal(mine[0].name, 'server1.testers.treehost.online');
});

// ---------- updates happen in place ----------

test('a changed endpoint updates the record instead of recreating it', async () => {
  const api = fakeApi();
  const d = make({}, api);
  await d.ensureJava('srv-1', 'server1', { host: 'old.tun.ply.gg', port: 25571 });
  const idBefore = api.store.find((r) => r.name === 'server1.testers.treehost.online').id;

  await d.ensureJava('srv-1', 'server1', { host: 'new.tun.ply.gg', port: 25999 });
  const after = api.store.find((r) => r.name === 'server1.testers.treehost.online');

  assert.equal(after.id, idBefore, 'the name must never stop resolving mid-change');
  assert.equal(after.content, 'new.tun.ply.gg');
  assert.equal(api.store.find((r) => r.type === 'SRV').data.port, 25999);
});

test('duplicate records on one name are collapsed to one', async () => {
  const api = fakeApi({
    records: [
      { id: 'dup1', name: 'server1.testers.treehost.online', type: 'CNAME', content: 'a.tun.ply.gg', comment: 'treehost-tester:srv-1:java-host' },
      { id: 'dup2', name: 'server1.testers.treehost.online', type: 'CNAME', content: 'b.tun.ply.gg', comment: 'treehost-tester:srv-1:java-host' },
    ],
  });
  const d = make({}, api);
  await d.ensureJava('srv-1', 'server1', { host: 'c.tun.ply.gg', port: 25571 });
  const hosts = api.store.filter((r) => r.name === 'server1.testers.treehost.online');
  assert.equal(hosts.length, 1);
  assert.equal(hosts[0].content, 'c.tun.ply.gg');
});

// ---------- allocation: unique and stable ----------

test('allocate gives the lowest free label', async () => {
  const api = fakeApi({
    records: [
      { name: 'server1.testers.treehost.online', type: 'CNAME', content: 'a', comment: 'treehost-tester:other-1:java-host' },
      { name: 'server2.testers.treehost.online', type: 'CNAME', content: 'b', comment: 'treehost-tester:other-2:java-host' },
    ],
  });
  const d = make({}, api);
  assert.equal(await d.allocate('srv-new'), 'server3');
});

test('allocate is stable, so a reset does not move a tester address', async () => {
  const api = fakeApi({
    records: [{ name: 'server7.testers.treehost.online', type: 'CNAME', content: 'a', comment: 'treehost-tester:srv-1:java-host' }],
  });
  const d = make({}, api);
  assert.equal(await d.allocate('srv-1'), 'server7');
  assert.equal(await d.allocate('srv-1'), 'server7');
});

test('a bedrock record does not make its label look free', async () => {
  const api = fakeApi({
    records: [{ name: 'bedrock.server1.testers.treehost.online', type: 'CNAME', content: 'a', comment: 'treehost-tester:other:bedrock-host' }],
  });
  const d = make({}, api);
  assert.equal(await d.allocate('srv-new'), 'server2');
});

test('two servers never get the same label', async () => {
  const api = fakeApi();
  const d = make({}, api);
  const a = await d.allocate('srv-a');
  await d.ensureJava('srv-a', a, { host: 'a.tun.ply.gg', port: 25571 });
  const b = await d.allocate('srv-b');
  assert.notEqual(a, b);
});

// ---------- removal and stale cleanup ----------

test('remove deletes every record for one server and nothing else', async () => {
  const api = fakeApi({
    records: [
      { name: 'server1.testers.treehost.online', type: 'CNAME', content: 'a', comment: 'treehost-tester:srv-1:java-host' },
      { name: '_minecraft._tcp.server1.testers.treehost.online', type: 'SRV', comment: 'treehost-tester:srv-1:java-srv' },
      { name: 'bedrock.server1.testers.treehost.online', type: 'CNAME', content: 'u', comment: 'treehost-tester:srv-1:bedrock-host' },
      { name: 'server2.testers.treehost.online', type: 'CNAME', content: 'b', comment: 'treehost-tester:srv-2:java-host' },
      { name: 'demo.treehost.online', type: 'CNAME', content: 'keep-me' },
    ],
  });
  const d = make({}, api);
  assert.equal(await d.remove('srv-1'), 3);
  assert.deepEqual(api.store.map((r) => r.name).sort(), ['demo.treehost.online', 'server2.testers.treehost.online']);
});

test('reconcile clears records of servers that are gone and keeps the live ones', async () => {
  const api = fakeApi({
    records: [
      { name: 'server1.testers.treehost.online', type: 'CNAME', content: 'a', comment: 'treehost-tester:srv-1:java-host' },
      { name: 'server2.testers.treehost.online', type: 'CNAME', content: 'b', comment: 'treehost-tester:gone-9:java-host' },
      { name: 'treehost.online', type: 'A', content: '203.0.113.1' },
    ],
  });
  const d = make({}, api);
  assert.equal(await d.reconcile(['srv-1']), 1);
  assert.deepEqual(api.store.map((r) => r.name).sort(), ['server1.testers.treehost.online', 'treehost.online']);
});

test('reconcile with nothing alive still leaves untagged records alone', async () => {
  const api = fakeApi({
    records: [
      { name: 'server1.testers.treehost.online', type: 'CNAME', content: 'a', comment: 'treehost-tester:srv-1:java-host' },
      { name: 'demo.treehost.online', type: 'CNAME', content: 'x.onrender.com' },
      { name: 'testers.treehost.online', type: 'CNAME', content: 'tunnel.cfargotunnel.com' },
    ],
  });
  const d = make({}, api);
  await d.reconcile([]);
  assert.deepEqual(api.store.map((r) => r.name).sort(), ['demo.treehost.online', 'testers.treehost.online']);
});

test('the dashboard tunnel record is never a candidate for cleanup', async () => {
  const api = fakeApi({
    records: [{ name: 'testers.treehost.online', type: 'CNAME', content: 'abc.cfargotunnel.com' }],
  });
  const d = make({}, api);
  assert.equal((await d.owned()).length, 0, 'it is untagged, so it is invisible to this module');
  await d.reconcile([]);
  assert.equal(api.store.length, 1);
});

// ---------- tag parsing ----------

test('the ownership tag round-trips', () => {
  assert.deepEqual(CloudflareDns.parseTag('treehost-tester:srv-1:java-host'), { serverId: 'srv-1', role: 'java-host' });
  assert.equal(CloudflareDns.parseTag('something else'), null);
  assert.equal(CloudflareDns.parseTag(''), null);
});

// ---------- dynamic DNS ----------
// A residential address moves, and the single origin record is what every tester name hangs off, so
// a wrong or private value written here would break or leak far more than one record.

/** Wraps a Cloudflare stub so the public-IP lookups can be stubbed in the same fetch. */
function withIpSources(api, replies) {
  const inner = api.fetchImpl;
  let i = 0;
  const ipCalls = [];
  const fetchImpl = async (url, opt) => {
    if (String(url).startsWith('https://api.cloudflare.com')) return inner(url, opt);
    const reply = replies[i++];
    ipCalls.push(String(url));
    if (reply instanceof Error) throw reply;
    return { ok: true, status: 200, text: async () => reply };
  };
  return { ...api, fetchImpl, ipCalls };
}

test('isPublicIpv4 accepts real addresses and refuses everything unroutable', () => {
  assert.equal(isPublicIpv4('97.80.164.248'), true);
  assert.equal(isPublicIpv4('8.8.8.8'), true);

  for (const bad of [
    '192.168.1.109', // the LAN address of this very PC
    '10.0.0.5',
    '172.16.4.4',
    '172.31.255.255',
    '100.64.0.1', // CGNAT
    '100.127.255.254',
    '127.0.0.1',
    '169.254.1.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '10.0.0.999',
    'not-an-ip',
    '',
    null,
  ]) {
    assert.equal(isPublicIpv4(bad), false, `${JSON.stringify(bad)} must never reach DNS`);
  }
});

test('172.15 and 172.32 are public, so the RFC1918 range is not over-wide', () => {
  assert.equal(isPublicIpv4('172.15.0.1'), true);
  assert.equal(isPublicIpv4('172.32.0.1'), true);
});

test('the public address needs two sources to agree', async () => {
  const api = withIpSources(fakeApi(), ['97.80.164.248', '97.80.164.248', '97.80.164.248']);
  const d = make({}, api);
  assert.equal(await d.publicIp(), '97.80.164.248');
});

test('sources that disagree produce no address at all, rather than a guess', async () => {
  const api = withIpSources(fakeApi(), ['97.80.164.248', '203.0.113.7', '198.51.100.3']);
  const d = make({}, api);
  assert.equal(await d.publicIp(), null, 'a wrong address is worse than a stale one');
});

test('one dead source does not stop the other two agreeing', async () => {
  const api = withIpSources(fakeApi(), [new Error('ENOTFOUND'), '97.80.164.248', '97.80.164.248']);
  const d = make({}, api);
  assert.equal(await d.publicIp(), '97.80.164.248');
});

test('a source answering with a private address is ignored', async () => {
  const api = withIpSources(fakeApi(), ['192.168.1.109', '192.168.1.109', '97.80.164.248']);
  const d = make({}, api);
  // Both private answers are discarded, so nothing reaches two agreeing votes.
  assert.equal(await d.publicIp(), null);
});

test('every source being unreachable gives null, not a throw', async () => {
  const api = withIpSources(fakeApi(), [new Error('a'), new Error('b'), new Error('c')]);
  const d = make({}, api);
  assert.equal(await d.publicIp(), null);
});

test('the origin record is a DNS-only A record on one name', async () => {
  const api = fakeApi();
  const d = make({}, api);
  await d.ensureOrigin('97.80.164.248');

  const rec = api.store.find((r) => r.name === 'direct.testers.treehost.online');
  assert.ok(rec, 'the origin record should exist');
  assert.equal(rec.type, 'A');
  assert.equal(rec.content, '97.80.164.248');
  assert.equal(rec.proxied, false);
  assert.match(rec.comment, /^treehost-tester:origin:origin/);
});

test('a private address is refused rather than published', async () => {
  const api = fakeApi();
  const d = make({}, api);
  for (const bad of ['192.168.1.109', '10.1.2.3', '100.64.0.9', '127.0.0.1']) {
    await assert.rejects(() => d.ensureOrigin(bad), /not a public IPv4/, `${bad} must be refused`);
  }
  assert.equal(api.store.length, 0, 'nothing should have been written');
});

test('syncOrigin writes nothing when the address has not moved', async () => {
  const api = withIpSources(
    fakeApi({
      records: [{ name: 'direct.testers.treehost.online', type: 'A', content: '97.80.164.248', comment: 'treehost-tester:origin:origin' }],
    }),
    ['97.80.164.248', '97.80.164.248'],
  );
  const d = make({}, api);
  const r = await d.syncOrigin();
  assert.deepEqual(r, { ok: true, ip: '97.80.164.248', changed: false });
  assert.equal(api.calls.some((c) => c.method === 'PUT' || c.method === 'POST'), false, 'no write expected');
});

test('syncOrigin corrects the record when the address moves, and says what it was', async () => {
  const api = withIpSources(
    fakeApi({
      records: [{ name: 'direct.testers.treehost.online', type: 'A', content: '97.80.164.248', comment: 'treehost-tester:origin:origin' }],
    }),
    ['203.0.113.7', '203.0.113.7'],
  );
  const d = make({}, api);
  const r = await d.syncOrigin();
  assert.equal(r.changed, true);
  assert.equal(r.ip, '203.0.113.7');
  assert.equal(r.previous, '97.80.164.248');
  assert.equal(api.store.find((x) => x.name === 'direct.testers.treehost.online').content, '203.0.113.7');
});

test('syncOrigin reports failure rather than clearing the record when detection fails', async () => {
  const api = withIpSources(
    fakeApi({
      records: [{ name: 'direct.testers.treehost.online', type: 'A', content: '97.80.164.248', comment: 'treehost-tester:origin:origin' }],
    }),
    [new Error('x'), new Error('y'), new Error('z')],
  );
  const d = make({}, api);
  const r = await d.syncOrigin();
  assert.equal(r.ok, false);
  assert.equal(r.changed, false);
  assert.equal(
    api.store.find((x) => x.name === 'direct.testers.treehost.online').content,
    '97.80.164.248',
    'a stale record must survive a failed lookup',
  );
});

test('reconcile never deletes the origin record', async () => {
  const api = fakeApi({
    records: [
      { name: 'direct.testers.treehost.online', type: 'A', content: '97.80.164.248', comment: 'treehost-tester:origin:origin' },
      { name: 'server1.testers.treehost.online', type: 'CNAME', content: 'direct.testers.treehost.online', comment: 'treehost-tester:gone-1:java-host' },
    ],
  });
  const d = make({}, api);
  // No servers alive at all: the harshest possible sweep.
  assert.equal(await d.reconcile([]), 1);
  assert.deepEqual(api.store.map((r) => r.name), ['direct.testers.treehost.online']);
});

test('the dynamic-DNS names cannot be handed out as server labels', () => {
  const d = make();
  for (const name of ['direct', 'origin', 'bedrock']) {
    assert.throws(() => d.nameFor(name), /reserved name/, `${name} must be reserved`);
  }
});

test('allocate skips the origin record instead of treating direct as a free label', async () => {
  const api = fakeApi({
    records: [{ name: 'direct.testers.treehost.online', type: 'A', content: '97.80.164.248', comment: 'treehost-tester:origin:origin' }],
  });
  const d = make({}, api);
  assert.equal(await d.allocate('srv-new'), 'server1');
});

test('the origin name is derived from the tester domain', () => {
  assert.equal(make().originName, 'direct.testers.treehost.online');
});

test('startDdns runs once immediately and stopDdns clears the timer', async () => {
  const api = withIpSources(fakeApi(), ['97.80.164.248', '97.80.164.248']);
  const d = make({}, api);
  const stop = d.startDdns({ intervalMs: 60_000 });
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(d.ddnsTimer, 'a timer should be running');
  assert.equal(api.store.some((r) => r.name === 'direct.testers.treehost.online'), true, 'the first tick should have run');
  stop();
  assert.equal(d.ddnsTimer, null);
});

test('startDdns twice does not stack two timers', () => {
  const api = withIpSources(fakeApi(), ['97.80.164.248', '97.80.164.248']);
  const d = make({}, api);
  d.startDdns({ intervalMs: 60_000 });
  const first = d.ddnsTimer;
  d.startDdns({ intervalMs: 60_000 });
  assert.equal(d.ddnsTimer, first);
  d.stopDdns();
});

test('a ddns tick failure is logged, not thrown', async () => {
  const api = withIpSources(fakeApi({ zones: [] }), ['97.80.164.248', '97.80.164.248']);
  const lines = [];
  const d = make({ log: (m) => lines.push(m) }, api);
  d.startDdns({ intervalMs: 60_000 });
  await new Promise((r) => setTimeout(r, 80));
  d.stopDdns();
  assert.ok(lines.some((l) => /ddns/.test(l)), `expected a ddns log line, got ${JSON.stringify(lines)}`);
});
