'use strict';
// Run npm run test:dashboard-mobile with TREEHOST_PLAYWRIGHT_PATH pointing to external Playwright.
// TREEHOST_CHROMIUM selects the browser. No packages are added to the main app.
if (process.env.NODE_TEST_CONTEXT) {
  console.log('SKIP dashboard-mobile.browser.js: run directly with Playwright and Chromium.');
  process.exit(0);
}

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const net = require('node:net');
let chromium;
try {
  ({ chromium } = require(process.env.TREEHOST_PLAYWRIGHT_PATH || 'playwright'));
} catch {
  console.log('SKIP dashboard-mobile.browser.js: set TREEHOST_PLAYWRIGHT_PATH to an external Playwright installation.');
  process.exit(0);
}
const executablePath = process.env.TREEHOST_CHROMIUM || chromium.executablePath();
if (!require('node:fs').existsSync(executablePath)) {
  console.log('SKIP dashboard-mobile.browser.js: set TREEHOST_CHROMIUM to a Chromium/Chrome executable.');
  process.exit(0);
}
const root = path.resolve(__dirname, '..');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'treehost-mobile-'));
  // Seed local-only accounts before loading modules that capture the data path.
  process.env.TREEHOST_DATA = data;
  for (const key of Object.keys(process.env)) {
    if (/^(FIREBASE_|RESEND_|STRIPE_)/.test(key)) delete process.env[key];
  }
  const { Auth } = require('../src/auth');
  const store = require('../src/store');
  const auth = new Auth();
  const password = crypto.randomBytes(24).toString('hex');
  const customer = await auth.createUser({ username: 'MobilePlayer', email: 'mobile@example.test', password }, 'customer');
  await auth.createUser({ username: 'MobileOwner', email: 'owner@example.test', password }, 'owner');
  await store.flushAll();
  const id = 'mobile-layout';
  const dir = path.join(data, 'servers', id);
  await fs.mkdir(path.join(dir, 'plugins'), { recursive: true });
  const { writeZip } = require('../src/zip');
  const pluginSource = path.join(data, 'plugin-source');
  await fs.mkdir(pluginSource);
  await fs.writeFile(path.join(pluginSource, 'plugin.yml'),
    'name: MobileLayoutPlugin\nversion: 1.0\nmain: example.Layout\ndescription: Layout fixture only\n');
  const pluginFile = require('node:fs').createWriteStream(path.join(dir, 'plugins', 'mobile-layout-plugin.jar'));
  const pluginClosed = once(pluginFile, 'close');
  await writeZip(pluginFile, pluginSource, ['plugin.yml']);
  pluginFile.end();
  await pluginClosed;
  await fs.writeFile(path.join(dir, 'server.properties'), 'motd=Mobile test\nmax-players=20\nonline-mode=true\n');
  const longName = 'a-very-long-configuration-file-name-for-testing-phone-layout.properties';
  await fs.writeFile(path.join(dir, longName), 'long-setting=' + 'x'.repeat(300) + '\n');
  await fs.mkdir(path.join(dir, 'plugins', 'MobileLayout'));
  await fs.writeFile(path.join(dir, 'plugins', 'MobileLayout', 'config.yml'), 'enabled: true\n');
  await fs.writeFile(path.join(dir, 'whitelist.json'), JSON.stringify([{ name: 'MobilePlayer' }]));
  await fs.writeFile(path.join(dir, 'ops.json'), JSON.stringify([{ name: 'MobileOwner' }]));
  await fs.writeFile(path.join(dir, 'banned-players.json'), '[]');
  await fs.writeFile(path.join(data, 'instances.json'), JSON.stringify({ servers: [{
    id, name: 'A long Minecraft server name for phone testing', type: 'paper', version: '1.21.1',
    build: 'latest', memoryMb: 2048, port: 25600, java: 'auto', eula: true, watches: [],
    owner: customer.id, createdBy: customer.id, space: 'solo', createdAt: Date.now(),
    publicAddress: 'a-long-minecraft-address.example.test:25600',
    schedules: [{ id: 'daily', action: 'broadcast', text: 'Remember to back up your worlds!', enabled: true,
      when: { type: 'daily', time: '04:00', days: [1, 3, 5] } }],
  }] }));
  const backup = path.join(data, 'backups', id, 'initial');
  await fs.mkdir(backup, { recursive: true });
  await fs.writeFile(path.join(backup, 'backup.json'), JSON.stringify({ id: 'initial',
    label: 'Before upgrading the community Minecraft server', createdAt: Date.now(),
    version: '1.21.1', by: 'MobilePlayer', size: 1024 * 1024 }));

  const socket = net.createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const env = {};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'HOME', 'USERPROFILE']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  Object.assign(env, { TREEHOST_DATA: data, TREEHOST_PUBLIC_URL: base, TREEHOST_PORT: String(port),
    TREEHOST_ISOLATION: 'off', BILLING_DEMO: '1' });
  const server = spawn(process.execPath, ['src/server.js', '--no-open'], { cwd: root, env,
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  for (const stream of [server.stdout, server.stderr]) stream.on('data', (chunk) => { logs += chunk; });
  let browser;
  const failures = [];
  const check = (label, ok, detail) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${ok ? '' : ': ' + JSON.stringify(detail)}`);
    if (!ok) failures.push(label);
  };
  try {
    let ready = false;
    for (let n = 0; n < 100; n++) {
      try { ready = (await fetch(base + '/api/plans')).ok; } catch {}
      if (ready || server.exitCode !== null) break;
      await pause(200);
    }
    assert(ready, 'Test server did not start: ' + logs);
    browser = await chromium.launch({ executablePath, headless: true });
    for (const username of ['MobilePlayer', 'MobileOwner']) {
      const context = await browser.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true });
      const login = await context.request.post(base + '/api/auth/login', {
        headers: { Origin: base }, data: { username, password },
      });
      assert(login.ok(), `Login failed: ${await login.text()}`);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      // Version catalogs are external and irrelevant to layout; keep this run offline and deterministic.
      await page.route('**/api/types/*/versions*', (route) => route.fulfill({ json: [{ id: '1.21.1' }] }));
      await page.route('**/api/types/*/builds*', (route) => route.fulfill({ json: [{ id: 'latest' }] }));
      // Populated charts exercise the grid even while the fixture's Minecraft process is stopped.
      await page.route('**/api/servers/*/stats*', (route) => route.fulfill({ json: {
        samples: [{ t: Date.now() - 60000, mem: 256, cpu: 10, players: 2 },
          { t: Date.now(), mem: 384, cpu: 20, players: 3 }],
        now: { running: true, mem: 384, cpu: 20, players: 3 }, memLimitMb: 2048, cpuLimit: 100, maxPlayers: 20,
      } }));
      await page.goto(base + '/dashboard');
      if (username === 'MobileOwner') await page.locator('[data-space="all"]').click();
      await page.locator(`.server-item[data-id="${id}"]`).click();
      for (const width of [320, 375, 667, 768, 1280]) {
        const height = width === 667 ? 375 : width === 768 ? 1024 : width <= 375 ? 667 : 900;
        await page.setViewportSize({ width, height });
        for (const tab of ['console', 'players', 'stats', 'plugins', 'backups', 'files', 'settings']) {
          await page.locator(`[data-tab="${tab}"]`).click();
          if (tab === 'files') {
            await page.locator('.file-row[data-dir="plugins"]').click();
            await page.locator('.file-row[data-dir="plugins/MobileLayout"]').click();
            const crumbs = page.locator('.crumbs a');
            await page.locator('.crumbs a[data-dir="plugins/MobileLayout"]').waitFor();
            const sizes = await crumbs.evaluateAll((links) => links.map((a) => {
              const r = a.getBoundingClientRect();
              return { width: r.width, height: r.height };
            }));
            check(`${username} ${width}px files: breadcrumb tap targets`,
              sizes.every((r) => r.width >= 43.5 && r.height >= 43.5), sizes);
            await page.locator('.crumbs a[data-dir="plugins"]').click();
            await page.locator('.file-row[data-dir="plugins/MobileLayout"]').waitFor();
            await page.locator('.crumbs a[data-dir=""]').click();
            await page.locator(`[data-file="${longName}"]`).click();
            await page.locator('#file-content').waitFor();
          } else if (tab === 'players') await page.locator('.pl-row').first().waitFor();
          else if (tab === 'stats') await page.locator('.stat-chart').first().waitFor();
          else if (tab === 'plugins') await page.locator('#plugin-table table').waitFor();
          else if (tab === 'backups') await page.locator('#bk-list table').waitFor();
          else if (tab === 'settings') await page.locator('#props-grid input').first().waitFor();
          await pause(100);
          const overflow = await page.evaluate(() => {
            const boxes = ['html', 'body', '.app', '#main', '.srv-header', '#tab-body', '.files', '.editor',
              '#tab-body .card:not(:has(table))'];
            return boxes.flatMap((selector) => [...document.querySelectorAll(selector)].flatMap((el) =>
              el.scrollWidth > el.clientWidth + 1 ? [{ selector, width: el.clientWidth,
                content: el.scrollWidth }] : []));
          });
          check(`${username} ${width}px ${tab}: no page or tab overflow`, !overflow.length, overflow);
          if (width <= 768) {
            const small = await page.locator('#tab-body').evaluate((body) => [...body.querySelectorAll(
              'button, input:not([type=checkbox]):not([type=radio]):not([type=file]), select, a.btn, .crumbs a,' +
              ' label.btn, .file-row',
            )].flatMap((el) => {
              const r = el.getBoundingClientRect();
              return r.width && r.height && !el.disabled && (r.height < 43.5 || r.width < 43.5)
                ? [{ text: (el.textContent || el.id || el.name).trim().slice(0, 45), w: r.width, h: r.height }] : [];
            }));
            check(`${username} ${tab}: 44px controls`, !small.length, small);
            if (width <= 520 && (tab === 'plugins' || tab === 'backups')) {
              const table = page.locator(tab === 'plugins' ? '#plugin-table' : '#bk-list');
              const scrolls = await table.evaluate((el) => {
                el.scrollLeft = el.scrollWidth;
                return el.scrollLeft > 0 && getComputedStyle(el).overflowX === 'auto';
              });
              check(`${username} ${tab}: table scrolls inside its container`, scrolls);
            }
          }
          if (tab === 'files') {
            if (width === 375) {
              check(`${username} files: editor text avoids iOS focus zoom`,
                await page.locator('#file-content').evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 16));
            }
            const content = `long-setting=${'x'.repeat(300)}\n# Saved at ${width}px by ${username}\n`;
            await page.locator('#file-content').fill(content);
            const saved = page.waitForResponse((res) => res.url().includes('/file?') &&
              res.request().method() === 'PUT');
            await page.locator('#file-save').click();
            check(`${username} ${width}px files: save succeeds`, (await saved).ok());
            check(`${username} ${width}px files: saved content persists`,
              await fs.readFile(path.join(dir, longName), 'utf8') === content);
          }
          if (tab === 'plugins') {
            await page.locator('#tab-body details').evaluateAll((items) => items.forEach((el) => { el.open = true; }));
            const overlaps = await page.locator('#tab-body pre.code').evaluateAll((blocks) => blocks.map((el) => {
              const button = el.querySelector('.copy-code').getBoundingClientRect();
              const text = [...el.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
              const range = document.createRange();
              range.selectNodeContents(text);
              const rects = [...range.getClientRects()];
              return !button.width || !button.height || !rects.length ||
                rects.some((r) => r.left < button.right && r.right > button.left &&
                  r.top < button.bottom && r.bottom > button.top);
            }));
            check(`${username} ${width}px plugins: Copy buttons leave code readable`, !overlaps.some(Boolean), overlaps);
          }
          if (process.env.TREEHOST_MOBILE_SCREENSHOTS) {
            await fs.mkdir(process.env.TREEHOST_MOBILE_SCREENSHOTS, { recursive: true });
            await page.screenshot({ path: path.join(process.env.TREEHOST_MOBILE_SCREENSHOTS,
              `${username}-${width}-${tab}.png`), fullPage: true });
          }
        }
        await page.locator('[data-tab="console"]').click();
        const input = page.locator('#cmd-input');
        await input.focus();
        await page.keyboard.press('Tab');
        check(`${username} ${width}px console: Send is keyboard reachable`,
          await page.locator('#cmd-form button').evaluate((el) => el === document.activeElement));
        if (username === 'MobilePlayer') {
          // Align Send vertically with the fixed bubble, not just at the bottom of the document.
          // Extra scroll room makes this position reachable even when the footer has large padding.
          await page.evaluate(() => {
            const spacer = document.createElement('div');
            spacer.id = 'mobile-scroll-fixture';
            spacer.style.height = '100vh';
            document.body.appendChild(spacer);
            const button = document.querySelector('#cmd-form button').getBoundingClientRect();
            const bubble = document.querySelector('.sc-bubble').getBoundingClientRect();
            window.scrollBy(0, (button.top + button.bottom - bubble.top - bubble.bottom) / 2);
          });
          const spacing = await page.locator('#cmd-form button').evaluate((el) => {
            const r = el.getBoundingClientRect();
            const bubble = document.querySelector('.sc-bubble').getBoundingClientRect();
            const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
            return { gap: bubble.left - r.right,
              covered: !el.contains(document.elementFromPoint(x, y)) };
          });
          check(`${width}px console: Send stays reachable beside the bubble while scrolling`,
            !spacing.covered && spacing.gap >= 8 && spacing.gap <= 32, spacing);
          await page.locator('#mobile-scroll-fixture').evaluate((el) => el.remove());
        }
      }
      if (username === 'MobilePlayer') {
        const made = await context.request.post(base + '/api/servers/demo', { headers: { Origin: base } });
        assert(made.ok(), await made.text());
        const demo = await made.json();
        await page.locator(`.server-item[data-id="${demo.id}"]`).click();
        await page.setViewportSize({ width: 375, height: 360 });
        await page.locator('[data-tab="console"]').click();
        // The shared demo is simulated: this exercises sending without downloading or starting Minecraft.
        const started = await context.request.post(base + `/api/servers/${demo.id}/start`, {
          headers: { Origin: base }, data: {},
        });
        assert(started.ok(), await started.text());
        await page.waitForFunction((id) => state.servers.get(id)?.status === 'running', demo.id);
        const message = 'mobile-layout-'.repeat(8);
        const command = 'say ' + message;
        await page.locator('#cmd-input').fill(command);
        const sent = page.waitForResponse((res) => res.url().endsWith('/command') &&
          res.request().method() === 'POST');
        await page.locator('#cmd-form button').click();
        const commandResponse = await sent;
        check('375px shortened viewport: console command sends', commandResponse.ok(), await commandResponse.text());
        await page.waitForFunction((text) => document.querySelector('#console').textContent.includes(text), message);
        check('375px console: long output wraps', await page.locator('#console').evaluate((el) =>
          el.scrollWidth <= el.clientWidth + 1));
        await page.locator('#sc-bubble').click();
        check('375px shortened viewport: support panel fits', await page.locator('#sc-panel').evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
        }));
      }
      check(`${username}: no browser JavaScript errors`, !errors.length, errors);
      await context.close();
    }
    // A touch context keeps pointer:coarse even at desktop width; also cover a real mouse context.
    const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await desktop.request.post(base + '/api/auth/login', { headers: { Origin: base },
      data: { username: 'MobilePlayer', password } });
    const mousePage = await desktop.newPage();
    await mousePage.goto(base + '/dashboard');
    await mousePage.locator(`.server-item[data-id="${id}"]`).click();
    check('Desktop mouse: phone-only tap sizing stays off', await mousePage.locator('#cmd-form button').evaluate((el) =>
      !matchMedia('(pointer: coarse)').matches && el.getBoundingClientRect().height < 44));
    await desktop.close();
    assert(!failures.length, `${failures.length} mobile layout checks failed`);
  } finally {
    try {
      if (browser) await browser.close();
    } finally {
      try {
        if (server.exitCode === null) {
          const stopped = once(server, 'exit');
          server.kill();
          await stopped;
        }
      } finally {
        // Only this run's freshly created temporary folder is removed.
        await fs.rm(data, { recursive: true, force: true });
      }
    }
  }
}

main().catch((err) => { console.error(err); process.exitCode = 1; });
