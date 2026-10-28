'use strict';
// Run npm run test:modpack-picker with TREEHOST_PLAYWRIGHT_PATH pointing to external Playwright.
// TREEHOST_CHROMIUM selects the browser. No packages are added to the main app.
if (process.env.NODE_TEST_CONTEXT) {
  console.log('SKIP modpack-picker.browser.js: run directly with Playwright and Chromium.');
  process.exit(0);
}

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
let chromium;
try {
  ({ chromium } = require(process.env.TREEHOST_PLAYWRIGHT_PATH || 'playwright'));
} catch {
  console.log('SKIP modpack-picker.browser.js: set TREEHOST_PLAYWRIGHT_PATH to an external Playwright installation.');
  process.exit(0);
}
const executablePath = process.env.TREEHOST_CHROMIUM || chromium.executablePath();
if (!fs.existsSync(executablePath)) {
  console.log('SKIP modpack-picker.browser.js: set TREEHOST_CHROMIUM to a Chromium/Chrome executable.');
  process.exit(0);
}

const root = path.resolve(__dirname, '..');
const PORT = 8837;
const base = `http://127.0.0.1:${PORT}`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hit = (id, title) => ({ id, title, author: 'Test', downloads: 1, gameVersions: ['1.20.1'], description: '', icon: null });

async function main() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'treehost-picker-'));
  const env = { ...process.env, TREEHOST_DATA: data, TREEHOST_PUBLIC_URL: base, TREEHOST_PORT: String(PORT), BILLING_DEMO: '1', TREEHOST_ISOLATION: 'off', TREEHOST_ALLOW_UNSAFE: '1', CURSEFORGE_API_KEY: 'browser-test' };
  for (const key of Object.keys(env)) if (/^(FIREBASE|STRIPE|RESEND)/.test(key)) delete env[key];
  const server = spawn(process.execPath, ['src/server.js', '--no-open'], { cwd: root, env, stdio: 'ignore', windowsHide: true });
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`${base}/api/plans`)).ok) break;
      } catch {}
      await pause(300);
    }
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const headers = { Origin: base };
    const signUp = (name) => context.request.post(`${base}/api/auth/signup`, { headers, data: { username: name, email: `${name}@example.test`, password: 'Oak-Lantern-test-123', acceptTerms: true, birthYear: 1995 } });
    await signUp('pickerowner');
    await context.clearCookies();
    await signUp('pickercustomer');
    await context.request.post(`${base}/api/billing/checkout`, { headers, data: { planId: 'oak', consent: { renewal: true, adult: true, withdrawal: true } } });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Modrinth's answers wait until the test lets them go. CurseForge answers straight away.
    const held = [];
    await page.route('**/api/modpacks/search*', (route) => {
      if (new URL(route.request().url()).searchParams.get('source') === 'curseforge') {
        return route.fulfill({ json: [hit('CurseForgePackId', 'CurseForge Pack')] });
      }
      held.push(route);
    });
    const versionRequests = [];
    await page.route('**/api/modpacks/*/versions*', (route) => {
      versionRequests.push(route.request().url());
      route.fulfill({ json: [] });
    });
    const release = async (answer) => {
      for (const route of held.splice(0)) await answer(route);
      await pause(400);
    };
    const results = () => page.locator('#mp-results').innerText();
    const expectCurseForge = async (when) => {
      const text = await results();
      assert.match(text, /CurseForge Pack/, when);
      assert.doesNotMatch(text, /Modrinth Pack|Search failed/, when);
    };

    await page.goto(`${base}/dashboard`);
    await pause(1500);
    await page.evaluate(() => openModpacks());
    await page.locator('#mp-source').waitFor({ timeout: 10000 });
    const switchTo = (source) => page.locator(`#mp-source button[data-source="${source}"]`).click();
    const waitForHeld = async () => {
      for (let i = 0; i < 50 && !held.length; i++) await pause(100);
      assert.ok(held.length, 'Modrinth was searched');
    };

    // A late failure from the old source must not replace the new source's results.
    await waitForHeld();
    await switchTo('curseforge');
    await page.locator('.mp-hit').first().waitFor({ timeout: 10000 });
    await release((route) => route.fulfill({ status: 500, json: { error: 'Search failed' } }));
    await expectCurseForge('after a late Modrinth failure');
    console.log('PASS a late failure from the old source is ignored');

    // Nor must late results.
    await switchTo('modrinth');
    await waitForHeld();
    await switchTo('curseforge');
    await page.locator('.mp-hit').first().waitFor({ timeout: 10000 });
    await release((route) => route.fulfill({ json: [hit('FabricPackId', 'Modrinth Pack')] }));
    await expectCurseForge('after late Modrinth results');
    console.log('PASS late results from the old source are ignored');

    // A hit keeps the source it came from, even if the source then changes.
    await page.locator('.mp-hit [data-pick]').first().click();
    for (let i = 0; i < 50 && !versionRequests.length; i++) await pause(100);
    assert.equal(versionRequests.length, 1);
    assert.match(versionRequests[0], /\/api\/modpacks\/CurseForgePackId\/versions\?source=curseforge/);
    console.log('PASS Choose asks the source that produced the pack');

    assert.deepEqual(errors, []);
    console.log('PASS no JavaScript errors');
  } finally {
    await browser.close();
    server.kill();
    await pause(500);
    try {
      fs.rmSync(data, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((e) => {
  console.error(`FAIL ${e.message}`);
  process.exitCode = 1;
});
