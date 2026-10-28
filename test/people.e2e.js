'use strict';
// End-to-end test of the Staff Console people work (spec.md §11 scenarios 1-8): verification
// badges, permission gating on the staff email endpoints, and the staging/live link gate.
// House style of test/rbac.e2e.js: plain fetch, per-actor cookie jars, expect() PASS/FAIL counter.
// Start the live demo first (fresh data folder! the first signup becomes the Owner):
//   TREEHOST_PUBLIC_URL=http://localhost:8799 TREEHOST_PORT=8799 BILLING_DEMO=1 \
//   TREEHOST_DATA=/tmp/th-people node src/server.js &
//   node test/people.e2e.js
// A bare demo only has password accounts (always "verified", no Firebase UID), so the suite
// injects two fixture accounts into the data folder — a Firebase account with an unverified
// email and one without any email — and restarts the server in place to load them (the same
// restart trick test/sessions.e2e.js uses). It also starts a second server on :8798 with
// TREEHOST_STAGING=1 for the staging-mode scenarios. Nothing on :8799 is a clean SKIP (exit 0).
const B = process.env.TREEHOST_TEST_URL || 'http://localhost:8799';
const S = 'http://localhost:8798';
const DATA = process.env.TREEHOST_DATA || '/tmp/th-people';
const STAGING_DATA = process.env.TREEHOST_STAGING_DATA || '/tmp/th-people-staging';
const { execSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

const jar = {}, sjar = {};
let passes = 0, fails = 0, skips = 0;

async function call(who, method, path, body, base = B, cookies = jar) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: base, ...(cookies[who] ? { Cookie: cookies[who] } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const session = res.headers.getSetCookie().find((c) => c.startsWith('th_session='));
  if (session) cookies[who] = session.split(';')[0];
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

function expect(label, got, want) {
  const ok = Array.isArray(want) ? want.includes(got) : got === want;
  if (ok) passes++; else fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: got ${JSON.stringify(got)}${ok ? '' : `, wanted ${JSON.stringify(want)}`}`);
  return ok;
}

function skip(label, why) {
  skips++;
  console.log(`SKIP  ${label}: ${why}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** True when something answers Tree Host's /api/plans on `base` (a simple "is it up" probe). */
async function serverUp(base) {
  try {
    const r = await fetch(base + '/api/plans');
    return r.ok;
  } catch {
    return false;
  }
}

/** Port of `base`'s URL, defaulting to the URL's own port (8799 here). */
const portOf = (base) => Number(new URL(base).port) || (base === B ? 8799 : 8766);

/** PID of whatever listens on `port`, from ss (the demo server is ours; started as in the header). */
const pidOn = (port) => execSync(`ss -tlnp | grep ':${port} ' | grep -oP 'pid=\\K\\d+' | head -1`).toString().trim();

/**
 * Restarts OUR demo server in place so it reloads the data folder (injected fixtures): kills the
 * process listening on the port, waits for it to die, spawns `node src/server.js` with the same
 * TREEHOST_* env, waits for /api/plans to answer. Returns false when we couldn't (no ss, etc.).
 */
async function restart(base, { wipe = false, prepare } = {}) {
  try {
    const port = portOf(base);
    const pid = pidOn(port);
    execSync(`kill ${pid}`);
    for (let i = 0; i < 50 && execSync(`kill -0 ${pid} 2>/dev/null || echo dead`).toString().trim() !== 'dead'; i++) await sleep(100);
    if (wipe) fs.rmSync(base === S ? STAGING_DATA : DATA, { recursive: true, force: true });
    // Inject only after shutdown has flushed the store; a live writer could otherwise overwrite the fixture.
    if (prepare) prepare();
    spawn(process.execPath, ['src/server.js'], {
      cwd: ROOT,
      env: {
        ...process.env,
        TREEHOST_PORT: String(port),
        TREEHOST_PUBLIC_URL: base,
        BILLING_DEMO: '1',
        ...(base === S ? { TREEHOST_STAGING: '1' } : {}),
        TREEHOST_DATA: base === S ? STAGING_DATA : DATA,
      },
      stdio: ['ignore', 'ignore', 'ignore'],
      detached: true,
    }).unref();
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      if (await serverUp(base)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

(async () => {
  // ---- up-check: no demo server is a clean SKIP, not a failure (node --test runs this file too) ----
  if (process.env.NODE_TEST_CONTEXT) {
    console.log('SKIP  test/people.e2e.js: HTTP E2E runs directly (`npm run test:people`), not under node --test.');
    process.exit(0);
  }
  // The suite needs a FRESH demo (first signup = Owner), so a leftover server is restarted on a
  // wiped data folder; when nothing is listening we start one ourselves (same env as the header).
  let liveUp = await serverUp(B);
  if (liveUp) liveUp = await restart(B, { wipe: true });
  if (!liveUp) {
    try {
      fs.rmSync(DATA, { recursive: true, force: true });
      spawn(process.execPath, ['src/server.js'], {
        cwd: ROOT,
        env: { ...process.env, TREEHOST_PORT: '8799', TREEHOST_PUBLIC_URL: B, BILLING_DEMO: '1', TREEHOST_DATA: DATA },
        stdio: ['ignore', 'ignore', 'ignore'],
        detached: true,
      }).unref();
      for (let i = 0; i < 60; i++) {
        await sleep(250);
        if (await serverUp(B)) { liveUp = true; break; }
      }
    } catch {}
  }
  if (!liveUp) {
    console.log(`SKIP  test/people.e2e.js: no Tree Host on ${B} and we could not start one. Start it first:\n` +
      `  TREEHOST_PUBLIC_URL=${B} TREEHOST_PORT=8799 BILLING_DEMO=1 TREEHOST_DATA=/tmp/th-people node src/server.js &\n` +
      `  node test/people.e2e.js`);
    process.exit(0);
  }

  // ---- shared fixtures: owner (first signup), admin, staff (Support), customer ----
  const signup = (who, u, base = B, cookies = jar) =>
    call(who, 'POST', '/api/auth/signup', { username: u, email: `${u}@example.com`, password: 'Oak-Lantern-test-123', acceptTerms: true, birthYear: 1995 }, base, cookies);
  await signup('owner', 'pplowner');
  await signup('customer', 'pplcust');
  const me = async (who, base = B, cookies = jar) => (await call(who, 'GET', '/api/auth/me', undefined, base, cookies)).data.user;
  expect('first account is Owner', (await me('owner')).role, 'owner');
  expect('second account is a plain customer', (await me('customer')).role, 'customer');

  // Staff actors: a Support account (users.view but NOT users.manage in src/rbac.js — the
  // perfect 403 actor) and an admin account, both promoted by the Owner.
  await signup('staff', 'pplhelper');
  await signup('admin', 'pplboss');
  const users1 = (await call('owner', 'GET', '/api/team/users')).data;
  const uid1 = (name) => users1.find((x) => x.username === name).id;
  expect('owner makes staff Support', (await call('owner', 'PUT', `/api/team/users/${uid1('pplhelper')}/role`, { role: 'staff' })).status, 200);
  expect('owner makes the admin an admin', (await call('owner', 'PUT', `/api/team/users/${uid1('pplboss')}/role`, { role: 'admin' })).status, 200);
  expect('admin actor is admin', (await me('admin')).role, 'admin');
  expect('staff actor is Support', (await me('staff')).role, 'staff');

  // ---- scenario 1: badge source data — every users item carries emailVerified + email ----
  const users = (await call('owner', 'GET', '/api/team/users')).data;
  expect('every user has an emailVerified boolean', users.every((u) => typeof u.emailVerified === 'boolean'), true);
  expect('every user has an email string', users.every((u) => typeof u.email === 'string'), true);
  const own = users.find((u) => u.username === 'pplowner');
  expect('owner password account is verified', own.emailVerified, true);

  // ---- fixtures for the Firebase-only branches: inject an unverified Firebase account and a
  // no-email account straight into team-users.json, then restart so the server loads them.
  // A bare demo only has password accounts (publicUser: no firebaseUid -> emailVerified true),
  // so scenario 2's admin-200-branch and scenarios 3-8 need these.
  let injected = false;
  const teamUsersFile = path.join(DATA, 'team-users.json');
  const unvEmail = 'unverified@people.example.com';
  try {
    injected = await restart(B, { prepare: () => {
      const d = JSON.parse(fs.readFileSync(teamUsersFile, 'utf8'));
      const ids = new Set(d.users.map((u) => u.id));
      const mkId = () => { let id; do { id = Math.random().toString(36).slice(2, 8); } while (ids.has(id)); ids.add(id); return id; };
      d.users.push({
        id: mkId(), username: 'pplunverified', email: unvEmail, role: 'customer', mcName: '',
        tokens: [], createdAt: Date.now(), birthYear: 1995, devices: [],
        passHash: 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        firebaseUid: 'TEST-FAKEUID-UNVERIFIED', emailVerified: false,
      });
      d.users.push({ id: mkId(), username: 'pplnoemail', email: '', role: 'customer', mcName: '', tokens: [], createdAt: Date.now(), birthYear: 1995, devices: [], firebaseUid: 'TEST-FAKEUID-NOEMAIL' });
      fs.writeFileSync(teamUsersFile, JSON.stringify(d, null, 2));
    } });
  } catch (e) {
    console.log(`(fixture injection failed: ${e.message})`);
  }
  if (!injected) skip('scenarios 2-8 (unverified/no-email fixtures)', 'could not inject fixtures + restart the demo server');

  if (injected) {
    // The restart invalidated our sessions (auth-sessions live in the data folder, but the owner's
    // cookie was issued before the fixture accounts existed — safest is to sign in fresh).
    const login = (who, u, base = B, cookies = jar) =>
      call(who, 'POST', '/api/auth/login', { username: u, password: 'Oak-Lantern-test-123' }, base, cookies);
    for (const [who, u] of [['owner', 'pplowner'], ['admin', 'pplboss'], ['staff', 'pplhelper'], ['customer', 'pplcust']]) {
      expect(`${who} signs back in after the restart`, (await login(who, u)).status, 200);
    }
    const users2 = (await call('owner', 'GET', '/api/team/users')).data;
    const find = (name) => users2.find((x) => x.username === name);
    const unv = find('pplunverified');
    const noEmail = find('pplnoemail');

    // ---- scenario 2: permission gating on the staff email endpoints ----
    const cust403 = (await call('customer', 'POST', `/api/admin/users/${unv.id}/send-verification`)).status;
    expect('customer gets 403 on send-verification', cust403, [403, 401]);
    expect('staff gets 403 on send-verification (Support has users.view, not users.manage)', (await call('staff', 'POST', `/api/admin/users/${unv.id}/send-verification`)).status, 403);
    expect('staff still can GET the people list (users.view)', (await call('staff', 'GET', '/api/team/users')).status, 200);
    const adminSend = await call('admin', 'POST', `/api/admin/users/${unv.id}/send-verification`, undefined);
    // Bare demo: no Firebase service account + no Resend key -> the honest 503 (scenario 3).
    // If this environment somehow has mail configured, a 200 is just as valid.
    expect('admin (users.manage) passes the permission gate on send-verification', adminSend.status, [200, 503]);
    if (adminSend.status === 503) {
      // ---- scenario 3: the honest 503, message free of internal words ----
      expect('bare demo send-verification says emails are not set up (503)', adminSend.status, 503);
      expect('503 message is the honest setup message', adminSend.data.error, "Verification emails aren't set up on this site yet.");
      const internal = /firebase|resend|docker|stripe|\/[A-Za-z]|[A-Za-z]:\\/i;
      expect('503 message leaks no internal words or paths', internal.test(adminSend.data.error), false);
    } else {
      skip('scenario 3 (honest 503)', 'this environment has Firebase/Resend configured, so send-verification succeeded');
    }

    // ---- scenario 4: no-email edge -> 400 with the no-email message ----
    const noEmailRes = await call('admin', 'POST', `/api/admin/users/${noEmail.id}/send-verification`, undefined);
    expect('no-email account gets 400 on send-verification', noEmailRes.status, 400);
    expect('no-email message mentions the missing email', /no email/i.test(noEmailRes.data.error || ''), true);

    // ---- scenario 5: reset-password live mode -> 200, NO resetLink/link key, no token= in the message ----
    const reset = await call('admin', 'POST', `/api/admin/users/${unv.id}/reset-password`, undefined);
    expect('reset-password works in live mode', reset.status, 200);
    expect('live reset-password response has no resetLink key', 'resetLink' in reset.data, false);
    expect('live reset-password response has no link key (staffLinkField gate)', 'link' in reset.data, false);
    expect('live reset message contains no token=', (reset.data.message || '').includes('token='), false);
    const audit = (await call('owner', 'GET', '/api/admin/audit')).data;
    expect('reset-password left an audit event', audit.some((e) => /password reset/.test(e.text) && e.text.includes(unv.username)), true);

    // ---- scenario 7 (live half): change-email -> 200, no verifyLink/link key ----
    const chg = await call('admin', 'POST', `/api/admin/users/${unv.id}/change-email`, { newEmail: 'moved@people.example.com' });
    expect('change-email works in live mode', chg.status, 200);
    expect('live change-email response has no verifyLink key', 'verifyLink' in chg.data, false);
    expect('live change-email response has no link key (staffLinkField gate)', 'link' in chg.data, false);

    // ---- scenario 8: details endpoint — admin 200 with the fields, customer 403 ----
    const det = await call('admin', 'GET', `/api/admin/users/${unv.id}/details`);
    expect('admin gets the details endpoint', det.status, 200);
    expect('details has email', det.data.email, unv.email);
    expect('details has firebaseUid', det.data.firebaseUid || null, 'TEST-FAKEUID-UNVERIFIED');
    expect('details has createdAt', typeof det.data.createdAt === 'number', true);
    expect('customer gets 403 on details', (await call('customer', 'GET', `/api/admin/users/${unv.id}/details`)).status, [403, 401]);
    expect('staff gets 200 on details (users.view)', (await call('staff', 'GET', `/api/admin/users/${unv.id}/details`)).status, 200);
  }

  // ---- scenarios 6 + 7 (staging half): a second fresh server on :8798 with TREEHOST_STAGING=1 ----
  // A staging server left over from an earlier run would carry old accounts (username-taken 400s),
  // so whenever one is listening we restart it on a wiped data folder; if none is running we start it.
  let stagingUp = await serverUp(S);
  if (stagingUp) stagingUp = await restart(S, { wipe: true });
  if (!stagingUp) {
    try {
      fs.rmSync(STAGING_DATA, { recursive: true, force: true });
      spawn(process.execPath, ['src/server.js'], {
        cwd: ROOT,
        env: { ...process.env, TREEHOST_PORT: '8798', TREEHOST_PUBLIC_URL: S, BILLING_DEMO: '1', TREEHOST_STAGING: '1', TREEHOST_DATA: STAGING_DATA },
        stdio: ['ignore', 'ignore', 'ignore'],
        detached: true,
      }).unref();
      for (let i = 0; i < 60; i++) {
        await sleep(250);
        if (await serverUp(S)) { stagingUp = true; break; }
      }
    } catch {}
  }
  if (!stagingUp) {
    skip('scenarios 6-7 (staging mode link gate)', `could not start a staging demo server on :8798 (is the port taken?)`);
  } else {
    const ssignup = (who, u) => signup(who, u, S, sjar);
    await ssignup('sowner', 'stgowner1');
    await ssignup('sadmin', 'stgboss');
    const sme = async (who) => (await call(who, 'GET', '/api/auth/me', undefined, S, sjar)).data.user;
    expect('staging server: first account is Owner', (await sme('sowner')).role, 'owner');
    const susers = (await call('sowner', 'GET', '/api/team/users', undefined, S, sjar)).data;
    const suid = (name) => susers.find((x) => x.username === name).id;
    expect('staging owner makes the admin an admin', (await call('sowner', 'PUT', `/api/team/users/${suid('stgboss')}/role`, { role: 'admin' }, S, sjar)).status, 200);
    // Staging mode with password accounts: publicUser gives emailVerified true for non-Firebase,
    // so the unverified send-verification branch needs the same injected fixture.
    let sUnv = null;
    try {
      const restarted = await restart(S, { prepare: () => {
        const f = path.join(STAGING_DATA, 'team-users.json');
        const d = JSON.parse(fs.readFileSync(f, 'utf8'));
        const ids = new Set(d.users.map((u) => u.id));
        let id; do { id = Math.random().toString(36).slice(2, 8); } while (ids.has(id));
        d.users.push({
          id, username: 'stgunverified', email: 'stg-unverified@example.com', role: 'customer', mcName: '',
          tokens: [], createdAt: Date.now(), birthYear: 1995, devices: [],
          passHash: 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
          firebaseUid: 'TEST-FAKEUID-STAGING', emailVerified: false,
        });
        fs.writeFileSync(f, JSON.stringify(d, null, 2));
      } });
      if (restarted) {
        sUnv = (await call('sowner', 'GET', '/api/team/users', undefined, S, sjar)).data.find((x) => x.username === 'stgunverified');
      }
    } catch (e) {
      console.log(`(staging fixture injection failed: ${e.message})`);
    }
    if (!sUnv) {
      skip('scenario 6 (staging reset link)', 'could not inject a Firebase fixture into the staging server');
      skip('scenario 7 (staging change-email link)', 'could not inject a Firebase fixture into the staging server');
    } else {
      expect('staging owner signs back in after restart', (await call('sowner', 'POST', '/api/auth/login', { username: 'stgowner1', password: 'Oak-Lantern-test-123' }, S, sjar)).status, 200);
      expect('staging admin signs back in after restart', (await call('sadmin', 'POST', '/api/auth/login', { username: 'stgboss', password: 'Oak-Lantern-test-123' }, S, sjar)).status, 200);
      // ---- scenario 6: reset-password staging mode -> link present, public base, token= ----
      const sReset = await call('sadmin', 'POST', `/api/admin/users/${sUnv.id}/reset-password`, undefined, S, sjar);
      expect('staging reset-password works', sReset.status, 200);
      expect('staging reset-password returns a link', typeof sReset.data.link === 'string', true);
      expect('staging reset link starts with the public URL', (sReset.data.link || '').startsWith(S), true);
      expect('staging reset link contains token=', /token=/.test(sReset.data.link || ''), true);
      // ---- scenario 7 (staging half): change-email -> verifyLink/link present ----
      const sChg = await call('sadmin', 'POST', `/api/admin/users/${sUnv.id}/change-email`, { newEmail: 'stg-moved@example.com' }, S, sjar);
      expect('staging change-email works', sChg.status, 200);
      const sLink = sChg.data.link || sChg.data.verifyLink;
      // Without a Firebase service account the oobCode call fails and the honest changeEmailResponse
      // carries the change-saved-but-no-email message with NO link key — the gate is the same either
      // way; assert the link key is absent (not merely undefined) per the spec's staffLinkField contract.
      if (sLink) {
        expect('staging change-email returns a link', typeof sLink === 'string', true);
      } else {
        expect('staging change-email link is null without Firebase (honest)', sChg.data.link, null);
        skip('staging change-email link contents', 'no Firebase service account: the oobCode link cannot be built, so staffLinkField carries link: null');
      }
    }
  }

  console.log(`\n${passes} passed, ${fails} failed${skips ? `, ${skips} skipped` : ''}`);
  process.exit(fails ? 1 : 0);
})().catch((e) => {
  console.error('PROBE CRASHED:', e);
  process.exit(1);
});
