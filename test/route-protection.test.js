'use strict';
// Every staff route needs a permission, and nothing becomes public by accident. Loads the real route table (via
// test/route-dump.js in a child process with a throwaway data folder). Run: node --test test/route-protection.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'th-routes-'));
const out = execFileSync(process.execPath, [path.join(__dirname, 'route-dump.js')], {
  env: { ...process.env, TREEHOST_DATA: data, TREEHOST_PORT: String(20000 + Math.floor(Math.random() * 20000)), TREEHOST_HOST: '127.0.0.1', TREEHOST_TEAM: '1', BILLING_DEMO: '1', TREEHOST_PUBLIC_URL: 'http://localhost:1', TREEHOST_TEST_SITE: '' },
  encoding: 'utf8', timeout: 60000,
});
const routes = JSON.parse(out.trim().split('\n').pop());
const key = (r) => `${r.method} ${r.pattern}`;
const find = (method, pattern) => routes.find((r) => r.method === method && r.pattern === pattern);

// The routes anyone may call without signing in. Adding one here is a decision: what can a stranger do with it?
const PUBLIC = new Set([
  // signing in and up, and the emails that come with it (rate-limited where they send email)
  'GET /api/auth/me', 'POST /api/auth/firebase', 'POST /api/auth/login', 'POST /api/auth/accept-invite', 'POST /api/auth/signup',
  'POST /api/auth/forgot', 'POST /api/auth/reset', 'POST /api/auth/logout', 'GET /api/auth/invite', 'GET /api/auth/verify-email',
  'POST /api/auth/email-link', 'POST /api/auth/2fa/email/login-code', 'GET /api/account/discord/callback',
  // "can't use two-factor? ask support": rate-limited, and needs the password (or Firebase sign-in) again
  'POST /api/auth/2fa/help-request',
  // the public website
  'GET /api/plans', 'GET /api/site', 'GET /api/community/discord', 'GET /api/health', 'GET /api/public/status', 'GET /api/templates', 'GET /api/templates/:id/version',
  'GET /api/public/updates', 'GET /api/public/updates/:slug', 'GET /api/public/blog', 'GET /api/public/blog/:slug', 'GET /api/compare',
  'GET /api/team-page', 'GET /api/creator-wall', 'GET /api/creators/live/:code', 'GET /api/mc/:kind/:name/:size', 'GET /api/creator-card/:file', 'GET /api/oembed/creator',
  'GET /api/public/share/:id/:token', 'GET /api/public/servers', 'GET /api/public/servers/:id/icon', 'GET /api/support/sla',
  'GET /api/metrics/social', 'POST /api/metrics/event',
  // customer protection and advertising are intentionally public, read-only or event-only
  'GET /api/protection/public-report',
  'GET /api/ads/placements', 'GET /api/ads/image/:id', 'GET /api/ads/active', 'POST /api/ads/:id/event',
  // payments (Stripe's webhook is signed; donations are rate-limited)
  'POST /api/billing/webhook', 'GET /api/donations', 'POST /api/donations', 'POST /api/donations/confirm',
  // the pre-launch waitlist: anyone may join and see their place; join/skip are rate-limited,
  // the skip payment goes through Stripe (src/waitlist.js)
  'GET /api/waitlist/stats', 'GET /api/waitlist/recent', 'POST /api/waitlist/join', 'GET /api/waitlist/position', 'POST /api/waitlist/skip', 'POST /api/waitlist/skip/confirm',
  // Which jobs are open is a public page. APPLYING is not: /api/jobs/apply needs an account, like
  // every other route here that is not on this list.
  'GET /api/jobs',
  // the creator program's public parts (rate-limited) and the Discord bot (its own secret)
  'GET /api/creators/lookup', 'POST /api/creators/apply', 'GET /api/creators/consent', 'POST /api/creators/consent', 'GET /api/bot/linked',
  // stream overlays: read-only, what the stream shows (changing them is owner-only)
  // SFTPGo's login and file-event hooks: this machine only, with TREEHOST_SFTP_SECRET, 404 for anyone else (src/sftp.js)
  'POST /api/internal/sftp-auth', 'POST /api/internal/sftp-event',
  // /report in game. The caller is a Minecraft server, not a person, so there is no session to check:
  // the per-server token in the body is the whole of the authentication. A stranger with no token
  // gets 401 and can do nothing; a stranger WITH one can only file reports against that one server,
  // and those are rate-limited per reporter and capped per server (src/game-reports.js).
  'POST /api/game-reports', 'POST /api/game-reports/respond',
  'GET /api/overlay', 'GET /api/overlay/fund', 'GET /api/overlay/updates', 'GET /api/overlay/now-playing', 'GET /api/overlay/kick', 'POST /api/kick/webhook', 'POST /api/mail/inbound', 'GET /api/overlay/site', 'GET /api/kick/oauth/callback',
  // host agents (the Windows PC, future VPS): a bearer token is the whole authentication (src/infra.js).
  // They can only push metrics and pull a queue of whitelisted ops — no session, no user data.
  'POST /api/agent/heartbeat', 'GET /api/agent/actions', 'POST /api/agent/actions/:id',
  // creator events: spot counts are public (the invite page shows them to anonymous visitors);
  // joined-state is only filled in when a session is present. Claiming still needs a login.
  'GET /api/creator-events',
]);

test('nothing is public unless it is on the list', () => {
  const extra = routes.filter((r) => r.public && !PUBLIC.has(key(r))).map(key);
  assert.deepEqual(extra, [], `New public routes: decide whether anyone may call them, then add them to PUBLIC: ${extra.join(', ')}`);
});

test('every staff route needs a permission (in the route, or checked first thing in the handler)', () => {
  const staff = routes.filter((r) => /^\/api\/(admin|team|staff)\//.test(r.pattern) || /^\/api\/team\b/.test(r.pattern));
  assert.ok(staff.length > 40, 'the staff routes were found');
  const open = staff.filter((r) => !r.public && !r.perm && !/requirePerm\(|\bcan\(req\.user/.test(r.src)).map(key);
  assert.deepEqual(open, [], `Staff routes without a permission: ${open.join(', ')}`);
  const publicStaff = staff.filter((r) => r.public && r.pattern !== '/api/team-page').map(key);
  assert.deepEqual(publicStaff, []);
});

test('publishing on the site needs "Publish on the site", not "See system info"', () => {
  for (const [m, p] of [['POST', '/api/admin/blog'], ['PUT', '/api/admin/blog/:slug'], ['DELETE', '/api/admin/blog/:slug'], ['POST', '/api/admin/status/incidents'], ['PATCH', '/api/admin/status/incidents/:id']]) {
    assert.equal(find(m, p).perm, 'site.publish', `${m} ${p}`);
  }
});

test('stream overlays: changing them is owner-only; the emailed sign-in code is rate-limited', () => {
  for (const kind of ['topic', 'theme', 'scene', 'countdown', 'agenda', 'challenge', 'now-playing']) {
    const r = find('POST', `/api/overlay/${kind}`);
    assert.ok(r && !r.public && /overlayJson\(req\)/.test(r.src), `POST /api/overlay/${kind} goes through the owner check`);
  }
  assert.match(find('POST', '/api/auth/2fa/email/login-code').src, /checkRate\(/);
  // asking support to turn two-factor off: rate-limited, and only after the first sign-in step
  assert.match(find('POST', '/api/auth/2fa/help-request').src, /checkRate\(/);
  assert.match(find('POST', '/api/auth/2fa/help-request').src, /firstFactorUser\(/);
  // turning it off for someone is a staff action that needs Manage accounts
  assert.equal(find('POST', '/api/team/users/:uid/disable-2fa').perm, 'users.manage');
  assert.equal(find('POST', '/api/admin/account-requests/:id/disable-2fa').perm, 'users.manage');
  // the overlays' data: the owner, their private key, or the tester PC (public route, gated inside)
  for (const p of ['/api/overlay', '/api/overlay/fund', '/api/overlay/updates', '/api/overlay/now-playing']) assert.match(find('GET', p).src, /overlayGate\(req, q\)/, p);
  assert.equal(find('GET', '/api/overlay/key').public, false);
});

test('sensitive People actions enforce account hierarchy in addition to permission checks', () => {
  for (const pattern of [
    '/api/admin/users/:uid/reset-password',
    '/api/admin/users/:uid/change-email',
    '/api/admin/users/:uid/secure',
    '/api/admin/users/:uid/send-verification',
  ]) {
    const route = find('POST', pattern);
    assert.equal(route.perm, 'users.manage', pattern + ' still needs Manage accounts');
    assert.match(route.src, /requireOutranks\(req, p\.uid\)/, pattern + ' must not let staff act on equal/higher-ranked accounts');
  }
});
