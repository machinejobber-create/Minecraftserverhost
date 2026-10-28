'use strict';
// Isolated 10,000-account API test. Optional browser: TREEHOST_PLAYWRIGHT_PATH and TREEHOST_CHROMIUM.
// No Firebase, real mail, payments or Minecraft processes. Run: node test/people-list.e2e.js
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const net = require('node:net');
const { once } = require('node:events');
const { spawn } = require('node:child_process');

(async () => {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'treehost-people-list-'));
  process.env.TREEHOST_DATA = data;
  for (const key of Object.keys(process.env)) if (/^(FIREBASE_|STRIPE_|RESEND_)/.test(key)) delete process.env[key];
  const { Auth } = require('../src/auth');
  const store = require('../src/store');
  const auth = new Auth();
  const password = crypto.randomBytes(24).toString('hex');
  const owner = await auth.createUser({ username: 'PeopleOwner', email: 'owner@example.test', password }, 'owner');
  owner.birthDate = '1990-01-01';
  for (let i = 0; i < 9999; i++) auth.users.push({
    id: `person-${String(i).padStart(5, '0')}`, username: `Player${String(i).padStart(5, '0')}`,
    email: `player${i}@example.test`, role: i === 2 ? 'staff' : i === 3 ? 'developer' : 'customer',
    passHash: owner.passHash, birthDate: '1990-01-01', tokens: [], devices: {}, createdAt: Date.now() - i * 60000,
    lastLogin: i ? Date.now() - i * 60000 : null,
    ...(i === 1 ? { firebaseUid: 'local-fixture', emailVerified: false } : {}),
    ...(i === 10 ? { restriction: { type: 'suspended', until: Date.now() + 7 * 86400000 } } : {}),
    ...(i === 11 ? { restriction: { type: 'banned', until: null } } : {}),
    ...(i === 20 ? { creatorCode: 'SPARK' } : {}),
  });
  await auth.save(); await store.flushAll();
  await fs.writeFile(path.join(data, 'subscriptions.json'), JSON.stringify([{ id: 'plan-fixture', userId: 'person-00020', planId: 'oak', planName: 'Oak',
    status: 'active', ramMb: 4096, cpus: 2, diskGb: 30, priceCents: 900, currency: 'usd', createdAt: Date.now() }]));
  const socket = net.createServer().listen(0, '127.0.0.1'); await once(socket, 'listening');
  const port = socket.address().port; await new Promise(resolve => socket.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const env = {};
  for (const k of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE']) if (process.env[k]) env[k] = process.env[k];
  Object.assign(env, { TREEHOST_DATA: data, TREEHOST_PUBLIC_URL: base, TREEHOST_PORT: String(port), TREEHOST_HOST: '127.0.0.1', TREEHOST_ISOLATION: 'off', BILLING_DEMO: '1' });
  const server = spawn(process.execPath, ['src/server.js', '--no-open'], { cwd: path.resolve(__dirname, '..'), env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '', browser;
  server.stdout.on('data', b => { logs += b; }); server.stderr.on('data', b => { logs += b; });
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try { ready = (await fetch(base + '/api/health')).ok; } catch {}
      if (ready || server.exitCode !== null) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert(ready, logs);
    const login = async username => {
      const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
      assert.equal(r.status, 200, await r.text());
      return r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    };
    const cookie = await login('PeopleOwner');
    const get = (url, who = cookie) => fetch(base + url, { headers: { Cookie: who } });
    const first = await (await get('/api/admin/people')).json();
    assert.equal(first.total, 10000); assert.equal(first.users.length, 25); assert.equal(first.pages, 400);
    assert.equal(first.summary.suspended, 1); assert.equal(first.summary.banned, 1);
    assert(!JSON.stringify(first).includes('passHash'));
    const second = await (await get('/api/admin/people?page=2')).json();
    assert(!first.users.some(u => second.users.some(v => v.id === u.id)));
    const byId = await (await get('/api/admin/people?q=person-00020')).json();
    assert.equal(byId.total, 1); assert.equal(byId.users[0].creatorCode, 'SPARK');
    assert.deepEqual(byId.users[0].activePlans, ['Oak']);
    assert.equal((await (await get('/api/admin/people?status=suspended')).json()).total, 1);
    assert.equal((await (await get('/api/admin/people?group=unverified')).json()).total, 1);
    const csv = await get('/api/admin/people/export?role=customer&page=400');
    assert.equal(csv.status, 200); assert((await csv.text()).split('\r\n').length > 9900);
    const customerCookie = await login('Player00000');
    assert.equal((await get('/api/admin/people', customerCookie)).status, 403);
    assert.equal((await get('/api/admin/people/export', customerCookie)).status, 403);
    const times = [];
    for (let i = 0; i < 12; i++) {
      const started = performance.now();
      const r = await get(`/api/admin/people?page=${i + 1}`); await r.arrayBuffer();
      times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    console.log(`PASS 10k users: API pages, filters, full CSV, permissions; page median ${times[6].toFixed(1)}ms, max ${times[11].toFixed(1)}ms (local fixture)`);
    if (process.env.TREEHOST_PLAYWRIGHT_PATH) {
      const { chromium } = require(process.env.TREEHOST_PLAYWRIGHT_PATH);
      browser = await chromium.launch({ executablePath: process.env.TREEHOST_CHROMIUM, headless: true });
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
      await context.request.post(base + '/api/auth/login', { headers: { Origin: base }, data: { username: 'PeopleOwner', password } });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(base + '/admin#people');
      await page.waitForSelector('#ppl-list tbody tr');
      assert.equal(await page.locator('#ppl-list tbody tr').count(), 25);
      assert.equal(await page.locator('#ppl-summary .ppl-stat').count(), 4);
      assert.match(await page.locator('#ppl-count').innerText(), /of 10,000 users/);
      const columns = await page.locator('#ppl-list th').allTextContents();
      for (const name of ['Email', 'Plan', 'Role', 'Status', 'Joined', 'Last seen', 'Servers', 'Creator', 'Actions']) assert(columns.some(c => c.includes(name)));
      await page.getByRole('button', { name: 'Next page', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('#ppl-count').textContent.startsWith('Showing 26'));
      const refreshed = page.waitForResponse(r => r.url().includes('/api/admin/people?'));
      await page.evaluate(() => refreshOpenSection());
      await refreshed;
      await page.waitForFunction(() => document.querySelector('#ppl-count')?.textContent.startsWith('Showing 26'));
      await page.locator('#ppl-q').fill('person-00020');
      await page.waitForFunction(() => document.querySelector('#ppl-count').textContent.endsWith('of 1 users'));
      await page.locator('#ppl-list [data-view-details]').first().click();
      await page.getByRole('heading', { name: /Player00020/ }).waitFor();
      await page.locator('#modal-root [data-close]').last().click();
      await page.locator('#ppl-q').fill('');
      await page.selectOption('#ppl-filter', 'unverified');
      await page.waitForSelector('[data-user-id="person-00001"]');
      assert.match(await page.locator('#ppl-list').innerText(), /Unverified/);
      await page.selectOption('#ppl-filter', 'all');
      await page.waitForFunction(() => document.querySelectorAll('#ppl-list tbody tr').length === 25);
      await page.locator('#ppl-invite').click();
      await page.locator('#inv-role').waitFor({ state: 'visible' });
      await page.locator('#ppl-invite').click();
      for (const width of [375, 768, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `page overflow at ${width}`);
        await page.locator('#ppl-list').evaluate(el => { el.scrollLeft = el.scrollWidth; });
        await page.locator('#ppl-list details.menu summary').first().click();
        await page.waitForTimeout(180);
        const bounds = await page.locator('#ppl-list details.menu[open] .menu-body').evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom }; });
        assert(bounds.x >= 0 && bounds.right <= width + 1 && bounds.y >= 0 && bounds.bottom <= 1001, JSON.stringify(bounds));
        if (width === 375) {
          await page.locator('details.menu[open] [data-view-details]').click();
          await page.locator('#modal-root h2').waitFor();
          await page.locator('#modal-root [data-close]').last().click();
        }
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#ppl-list details.menu[open]').count(), 0);
        if (process.env.TREEHOST_PEOPLE_SCREENSHOTS) {
          await fs.mkdir(process.env.TREEHOST_PEOPLE_SCREENSHOTS, { recursive: true });
          await page.locator('#ppl-list').evaluate(el => { el.scrollLeft = 0; });
          await page.evaluate(() => { document.querySelector('#main').scrollTop = 0; });
          await page.screenshot({ path: path.join(process.env.TREEHOST_PEOPLE_SCREENSHOTS, `people-${width}.png`) });
        }
      }
      const download = page.waitForEvent('download'); await page.locator('#ppl-csv').click();
      assert.match((await download).suggestedFilename(), /treehost-people/);
      const support = await browser.newContext();
      await support.request.post(base + '/api/auth/login', { headers: { Origin: base }, data: { username: 'Player00002', password } });
      const staffPage = await support.newPage(); await staffPage.goto(base + '/admin#people');
      await staffPage.waitForSelector('#ppl-list tbody tr');
      assert.equal(await staffPage.locator('#ppl-invite').count(), 0);
      assert.equal(await staffPage.locator('[data-role]').count(), 0);
      await staffPage.locator('#ppl-q').fill('person-00000');
      await staffPage.waitForFunction(() => document.querySelector('#ppl-count').textContent.endsWith('of 1 users'));
      await staffPage.locator('details.menu summary').click();
      assert.equal(await staffPage.locator('[data-change-email]').count(), 0);
      assert.equal(await staffPage.locator('[data-grant]').count(), 0);
      assert.equal(await staffPage.locator('[data-take]').count(), 1);
      assert.deepEqual(errors, []);
      console.log('PASS browser: table, pagination, details, filters, invite, CSV, responsive menus, Support permissions');
    }
  } finally {
    if (browser) await browser.close();
    if (server.exitCode === null) { server.kill(); await once(server, 'exit'); }
    await fs.rm(data, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
