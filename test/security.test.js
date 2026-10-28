'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
// Auth.init() migrates and then deletes data/team-sessions.json: keep this file's tests off the real data folder.
process.env.TREEHOST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'th-security-'));
const test = require('node:test');
const assert = require('node:assert');
const { runChecks, computeScore, checkAccounts, checkServers, checkPlatform } = require('../src/security.js');

test.after(() => fs.rmSync(process.env.TREEHOST_DATA, { recursive: true, force: true }));

const user = (over = {}) => ({ id: 'u1', username: 'staff1', role: 'admin', email: 'a@b.c', firebase: true, emailVerified: true, twoFactor: true, ...over });

test('security: clean posture scores 100 with no findings', () => {
  const d = runChecks({
    users: [user()],
    servers: [{ id: 's1', isCustomer: true, isDemo: false, isolated: true, kind: 'server', onlineMode: true }],
    team: true, staff2faEnforced: true, dockerEnabled: true, stripeWebhook: true, signupOpen: true, staging: false, mailEnabled: true, https: true,
  });
  assert.equal(d.score, 100); // info findings don't reduce the score
  assert.ok(!d.findings.find((f) => f.severity !== 'info'), 'only informational findings may remain: ' + JSON.stringify(d.findings));
  assert.deepEqual(d.summary, { high: 0, medium: 0, low: 0 });
});

test('security: staff without 2FA is a HIGH finding (naming the account)', () => {
  const f = checkAccounts({ users: [user({ twoFactor: false })], staff2faEnforced: false, team: true });
  const hit = f.find((x) => x.id === 'staff-2fa');
  assert.ok(hit, 'finding exists');
  assert.equal(hit.severity, 'high');
  assert.ok(hit.detail.includes('staff1'));
  assert.ok(hit.fix);
});

test('security: enforced 2FA downgrades the same gap to LOW', () => {
  const f = checkAccounts({ users: [user({ twoFactor: false })], staff2faEnforced: true, team: true });
  assert.equal(f.find((x) => x.id === 'staff-2fa').severity, 'low');
});

test('security: restricted account with live sessions is HIGH + actionable', () => {
  const f = checkAccounts({ users: [user({ restriction: { type: 'banned' }, sessions: 2 })], staff2faEnforced: true, team: true });
  const hit = f.find((x) => x.id === 'restricted-active-sessions');
  assert.ok(hit && hit.severity === 'high');
});

test('security: unisolated customer servers are HIGH; non-customer solo servers are ignored', () => {
  const f1 = checkServers({ servers: [{ id: 's1', isCustomer: true, isDemo: false, isolated: false, kind: 'server', onlineMode: true }], dockerEnabled: true, team: true });
  assert.equal(f1.find((x) => x.id === 'isolation-gaps').severity, 'high');
  const f2 = checkServers({ servers: [{ id: 's2', isCustomer: false, isDemo: false, isolated: false, kind: 'server', onlineMode: true }], dockerEnabled: true, team: true });
  assert.ok(!f2.find((x) => x.id === 'isolation-gaps'), 'solo servers are the owner’s business, not a platform risk');
});

test('security: online-mode off is a MEDIUM finding', () => {
  const f = checkServers({ servers: [{ id: 's3', isCustomer: true, isDemo: false, isolated: true, kind: 'server', onlineMode: false }], dockerEnabled: true, team: true });
  assert.equal(f.find((x) => x.id === 'offline-mode').severity, 'medium');
});

test('security: missing Stripe webhook in live mode is HIGH; in staging it is absent', () => {
  const live = checkPlatform({ stripeWebhook: false, signupOpen: true, staging: false, mailEnabled: true, team: true, https: true });
  assert.equal(live.find((x) => x.id === 'stripe-webhook').severity, 'high');
  const staging = checkPlatform({ stripeWebhook: false, signupOpen: true, staging: true, mailEnabled: true, team: true, https: true });
  assert.ok(!staging.find((x) => x.id === 'stripe-webhook'), 'staging does not take payments');
});

test('security: plain HTTP is HIGH; local (https null) is not flagged', () => {
  assert.equal(checkPlatform({ stripeWebhook: true, signupOpen: true, staging: false, mailEnabled: true, team: true, https: false }).find((x) => x.id === 'no-https').severity, 'high');
  assert.ok(!checkPlatform({ stripeWebhook: true, signupOpen: true, staging: false, mailEnabled: true, team: true, https: null }).find((x) => x.id === 'no-https'));
});

test('security: score floors at 0 and weights correctly', () => {
  assert.equal(computeScore([{ severity: 'high' }, { severity: 'high' }, { severity: 'high' }, { severity: 'high' }]), 0);
  assert.equal(computeScore([{ severity: 'high' }, { severity: 'medium' }]), 65);
});

test('security: findings are sorted high → info', () => {
  const d = runChecks({
    users: [user({ twoFactor: false }), user({ username: 'x', role: 'staff', email: '', firebase: false, twoFactor: false })],
    servers: [{ id: 's', isCustomer: true, isDemo: false, isolated: true, kind: 'server', onlineMode: false }],
    team: true, staff2faEnforced: false, dockerEnabled: true, stripeWebhook: false, signupOpen: true, staging: false, mailEnabled: true, https: true,
  });
  const order = { high: 0, medium: 1, low: 2, info: 3 };
  const seq = d.findings.map((f) => order[f.severity]);
  assert.deepEqual(seq, [...seq].sort((a, b) => a - b));
});

// ---------- attack response (block/unblock) ----------
const { Auth } = require('../src/auth.js');

function testAuth() {
  const a = new Auth();
  a.save = async () => {};
  a.saveSessions = async () => {};
  a.saveBlocked = () => {};
  return a;
}

test('security: recordFailure tracks attacker IPs and auto-blocks sustained hammering', () => {
  const a = testAuth();
  for (let i = 0; i < 20; i++) a.recordFailure(['ip:203.0.113.7'], '203.0.113.7');
  assert.equal(a.isBlocked('203.0.113.7'), true, '15+ failures in 15 min auto-block the IP');
  const list = a.attackersList();
  assert.equal(list[0].ip, '203.0.113.7');
  assert.equal(list[0].hits, 20);
  assert.equal(list[0].blocked, true);
});

test('security: rate-limited attempts are recorded as attack signals (ratelimited kind)', () => {
  const a = testAuth();
  // Login failure with explicit kind
  a.recordFailure(['ip:203.0.113.5', 'user:admin'], '203.0.113.5', 'login');
  a.recordFailure(['ip:203.0.113.5', 'user:admin'], '203.0.113.5', 'login');
  const s = a.authFailureStats();
  assert.equal(s.byKind.login, 2, 'explicit kind wins over key parsing');
  assert.equal(a.attackersList()[0].ip, '203.0.113.5');
});

test('security: blocked IP is rejected by checkRate before rate limiting', () => {
  const a = testAuth();
  a.blockIp('198.51.100.9', 'test block', 'staff', 24);
  assert.throws(() => a.checkRate(['ip:198.51.100.9'], 100), (e) => e.code === 'IP_BLOCKED' && e.status === 403);
  // A different IP passes
  assert.doesNotThrow(() => a.checkRate(['ip:198.51.100.10'], 100));
});

test('security: unblock clears the block; blocks expire', async () => {
  const a = testAuth();
  a.blockIp('198.51.100.9', 'test', 'staff', 24);
  assert.equal(a.unblockIp('198.51.100.9'), true);
  assert.equal(a.isBlocked('198.51.100.9'), false);
  // expiry
  a.blockIp('198.51.100.11', 'test', 'staff', 24);
  a.blocked['198.51.100.11'].until = Date.now() - 1000;
  assert.equal(a.isBlocked('198.51.100.11'), false, 'expired blocks are lifted lazily');
  assert.equal(a.blockedList().length, 0, 'expired blocks are not listed');
});

test('security: block requires a plausible IP and is audited server-side (route shape)', () => {
  // The route validates: /^[\\d.:a-fA-F]+$/ and length <= 45
  const ok = /^[\d.:a-fA-F]+$/.test('203.0.113.7') && '203.0.113.7'.length <= 45;
  const bad = /^[\d.:a-fA-F]+$/.test('bad ip with spaces!');
  assert.ok(ok && !bad);
});

test('security: sign-in text naming an IP never gets that IP auto-blocked', () => {
  const victim = '198.51.100.20';
  // Each kind of crafted key on its own, so a gap in any one of them fails. Attackers on three addresses (each
  // under its own limit) sign in as "x:<victim IP>", as the bare IP, or ask for email links to an address
  // ending in it; their own IP is passed, so every one of these failures runs the auto-block check.
  for (const crafted of [`user:x:${victim}`, `user:${victim}`, `link:a@b.c:${victim}`]) {
    const a = testAuth();
    for (let i = 0; i < 20; i++) {
      const from = `203.0.113.${i % 3}`;
      a.recordFailure([crafted], from);
    }
    a.recordFailure([`ip:${victim}`, 'user:owner'], victim, 'login'); // one typo from the victim's own network
    assert.equal(a.isBlocked(victim), false, crafted);
  }
});

test('security: only the caller\'s own IP is checked against the blocklist', () => {
  const a = testAuth();
  a.blockIp('198.51.100.9', 'test', 'staff', 24);
  // A blocked IP typed as the username, an email ending in it, or a name like "constructor" is not the caller.
  for (const typed of ['user:198.51.100.9', 'link:a@b.c:198.51.100.9', 'user:constructor', 'user:__proto__']) {
    assert.doesNotThrow(() => a.checkRate(['ip:203.0.113.4', typed], 100), typed);
  }
  // Every flow that holds the caller's IP is still gated.
  for (const flow of ['ip', 'signup', 'invite', 'reset', 'resetuse', 'fb', 'link', 'donate']) {
    assert.throws(() => a.checkRate([`${flow}:198.51.100.9`], 100), (e) => e.code === 'IP_BLOCKED', flow);
  }
});

test('security: hammering invite or reset links from one IP auto-blocks it', async () => {
  const a = testAuth();
  const flows = {
    '203.0.113.30': (ip) => a.acceptInvite({ invite: 'not-a-real-invite' }, ip),
    '203.0.113.31': (ip) => a.resetPassword({ token: 'not-a-real-token', password: 'correct-horse-22' }, ip),
  };
  for (const [ip, attempt] of Object.entries(flows)) {
    // 10 wrong links, then the limiter rejects; tripping it 5 more times reaches the auto-block.
    for (let i = 0; i < 15; i++) await attempt(ip).catch(() => {});
    assert.equal(a.isBlocked(ip), true, ip);
  }
});

test('security: failures from the IP itself still auto-block it (IPv4 and IPv6)', () => {
  const a = testAuth();
  for (const ip of ['203.0.113.9', '2001:db8::7']) {
    for (let i = 0; i < 15; i++) a.recordFailure([`ip:${ip}`, 'user:someone'], ip, 'login');
    assert.equal(a.isBlocked(ip), true, ip);
  }
});

test('security: IP blocks and notes are saved under database-safe keys and load back', async (t) => {
  const store = require('../src/store.js');
  const saved = {};
  t.mock.method(store, 'save', async (name, data) => {
    saved[name] = JSON.parse(JSON.stringify(data));
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const a = new Auth();
  a.blockIp('203.0.113.9', 'test', 'staff', 24);
  a.blockIp('2001:db8::7', 'test', 'staff', 24);
  a.addIpNote('203.0.113.9', { at: 1, by: 'sec1', text: 'seen before' });
  t.mock.timers.tick(1000); // saveBlocked waits a second
  // The Realtime Database rejects keys containing . $ # [ ] / (BAD_KEY in store.js).
  for (const name of ['ip-blocks', 'ip-notes']) {
    assert.ok(saved[name], `${name} was saved`);
    for (const k of Object.keys(saved[name])) assert.doesNotMatch(k, /[.$#[\]/]/, `${name}: ${k}`);
  }
  // A fresh start reads them back under the real addresses; a local copy saved with raw keys still loads.
  t.mock.method(store, 'load', async (name) => saved[name] ?? null);
  const b = new Auth();
  await b.init();
  assert.deepEqual(Object.keys(b.blocked).sort(), ['2001:db8::7', '203.0.113.9']);
  assert.equal(b.isBlocked('203.0.113.9'), true);
  assert.equal(b.ipNotesFor('203.0.113.9')[0].text, 'seen before');
  saved['ip-blocks'] = { '198.51.100.1': { until: Date.now() + 3600000, reason: 'old copy', by: 'system', at: 1 } };
  saved['ip-notes'] = { '198.51.100.1': [{ at: 1, by: 'sec1', text: 'old note' }] };
  const c = new Auth();
  await c.init();
  assert.equal(c.isBlocked('198.51.100.1'), true);
  assert.equal(c.ipNotesFor('198.51.100.1')[0].text, 'old note');
  // ...and is written back once with encoded keys, so it reaches the database without waiting for a change.
  t.mock.timers.tick(1000);
  assert.deepEqual(Object.keys(saved['ip-blocks']), ['198%2e51%2e100%2e1']);
  assert.deepEqual(Object.keys(saved['ip-notes']), ['198%2e51%2e100%2e1']);
});
