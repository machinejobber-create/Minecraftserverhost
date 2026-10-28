#!/usr/bin/env node
'use strict';
// Creator payouts, end to end, in Stripe TEST mode: the whole path a real creator's money takes, with nothing faked.
//   1. A test creator account is made in Stripe (a connected account with test identity and a test bank account).
//   2. A local Tree Host starts with the test key, in a fresh data folder: owner, creator code, creator account.
//   3. The creator agrees to the Creator Agreement, starts "Connect with Stripe" (Stripe makes an Express account:
//      checks that call works), then the test account from step 1 is swapped in and Tree Host asks Stripe if it can
//      be paid (it can), so payouts are automatic. The payout minimum is set to $5.
//   4. A buyer signs up through the creator's link (?ref=CODE) and buys Lifetime on Stripe's real checkout
//      page in headless Chrome, with Stripe's test card 4000 0000 0000 0077 (its money is available right away, so
//      the platform balance can pay the transfer).
//   5. Tree Host confirms the checkout with Stripe, posts the commission, sees the minimum reached and sends the
//      payout. The check: a payout line in the ledger, and a Stripe transfer of that amount to the test account.
// Only ever runs with an sk_test_ key: STRIPE_SECRET_KEY, or the one in test-site.env. Takes about a minute.
// Needs Chrome (CHROME=/path overrides). No npm packages.
// Usage: node tools/stripe-payout-check.js        (npm run test:stripe-payouts)

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { AGREEMENT_VERSION } = require('../src/creators');
const PORT = Number(process.env.PORT) || 8797;
const B = `http://127.0.0.1:${PORT}`;
const CODE = 'PAYTEST';
const PLAN = 'lifetime'; // Founding Lifetime earns no creator commission
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function testKey() {
  let key = process.env.STRIPE_SECRET_KEY || '';
  if (!key) {
    const file = path.join(ROOT, 'test-site.env');
    const line = fs.existsSync(file) && fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => /^STRIPE_SECRET_KEY=/.test(l));
    key = line ? line.slice('STRIPE_SECRET_KEY='.length).trim() : '';
  }
  if (!key.startsWith('sk_test_')) {
    console.error('This check only runs with a Stripe TEST key (sk_test_...). Set STRIPE_SECRET_KEY or put one in test-site.env.');
    process.exit(2);
  }
  return key;
}
const KEY = testKey();

let passes = 0, fails = 0;
function expect(label, ok, detail = '') {
  if (ok) passes++; else fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `: ${detail}` : ''}`);
  return ok;
}

// ----- Stripe (test mode), straight from this script -----
function form(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const name = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, name, out);
    else out.push(`${encodeURIComponent(name)}=${encodeURIComponent(v)}`);
  }
  return out.join('&');
}
async function stripe(method, p, params) {
  const get = method === 'GET';
  const res = await fetch(`https://api.stripe.com/v1${p}${get && params ? `?${form(params)}` : ''}`, {
    method,
    headers: { Authorization: `Bearer ${KEY}`, ...(get ? {} : { 'Content-Type': 'application/x-www-form-urlencoded' }) },
    body: get || !params ? undefined : form(params),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Stripe ${method} ${p}: ${json.error ? json.error.message : res.status}`);
  return json;
}

/** A connected account Stripe can pay at once: Stripe's documented test identity, address and bank token. */
async function testCreatorAccount() {
  const acct = await stripe('POST', '/accounts', {
    type: 'custom', country: 'US', email: 'paytest-creator@example.com', business_type: 'individual',
    capabilities: { transfers: { requested: true } },
    business_profile: { mcc: '5734', url: 'https://demo.treehost.online', product_description: 'Minecraft videos' },
    individual: {
      first_name: 'Pay', last_name: 'Test', email: 'paytest-creator@example.com', phone: '0000000000',
      dob: { day: 1, month: 1, year: 1901 }, ssn_last_4: '0000', id_number: '000000000',
      address: { line1: 'address_full_match', city: 'New York', state: 'NY', postal_code: '10001', country: 'US' },
    },
    external_account: 'btok_us_verified',
    tos_acceptance: { date: Math.floor(Date.now() / 1000), ip: '127.0.0.1' },
    metadata: { treehost_test: 'stripe-payout-check' },
  });
  for (let i = 0; i < 30; i++) {
    const a = await stripe('GET', `/accounts/${acct.id}`);
    if (a.payouts_enabled && a.capabilities && a.capabilities.transfers === 'active') return a;
    await sleep(2000);
  }
  throw new Error(`test account ${acct.id} never became payable (transfers capability not active)`);
}

// ----- the local Tree Host -----
const jar = {};
async function call(who, method, p, body) {
  const res = await fetch(B + p, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: B, 'X-Forwarded-For': `10.9.0.${Object.keys(jar).indexOf(who) + 2}`, ...(jar[who] ? { Cookie: jar[who] } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const session = res.headers.getSetCookie().find((c) => c.startsWith('th_session='));
  if (session) jar[who] = session.split(';')[0];
  let data = null;
  try { data = await res.json(); } catch {}
  if (res.status >= 400) throw new Error(`${method} ${p} as ${who}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}
async function callRaw(who, method, p, body) {
  try { return { status: 200, data: await call(who, method, p, body) }; }
  catch (e) { const m = /: (\d{3}) (.*)$/s.exec(e.message); return { status: m ? Number(m[1]) : 0, data: m ? JSON.parse(m[2]) : null }; }
}
let connectOff = false;
const signup = (u, extra = {}) => {
  jar[u] = jar[u] || '';
  return call(u, 'POST', '/api/auth/signup', { username: u, email: `${u}@example.com`, password: 'Oak-Lantern-test-123', acceptTerms: true, birthYear: 1990, ...extra });
};

let server = null;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'th-payout-'));
async function startServer() {
  server = spawn(process.execPath, [path.join(ROOT, 'src', 'server.js')], {
    cwd: ROOT,
    env: {
      ...process.env, STRIPE_SECRET_KEY: KEY, STRIPE_WEBHOOK_SECRET: '', BILLING_DEMO: '', RESEND_API_KEY: '',
      TREEHOST_TEAM: '1', TREEHOST_PORT: String(PORT), TREEHOST_HOST: '127.0.0.1', TREEHOST_DATA: DATA,
      TREEHOST_PUBLIC_URL: B, TREEHOST_TEST_SITE: '1', FIREBASE_SERVICE_ACCOUNT: '', TREEHOST_FIREBASE: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  server.log = () => log;
  for (let i = 0; i < 100; i++) {
    await sleep(300);
    try { if ((await fetch(`${B}/api/health`)).status < 500) return; } catch {}
  }
  throw new Error(`the local server did not start:\n${log.slice(-2000)}`);
}
async function stopServer() {
  if (!server) return;
  server.kill();
  await new Promise((r) => server.once('exit', r));
  server = null;
}

// ----- Stripe's checkout page, in headless Chrome -----
const CHROMES = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);

async function payOnStripe(url) {
  const chrome = CHROMES.find((c) => fs.existsSync(c));
  if (!chrome) throw new Error('Chrome not found. Set CHROME=/path/to/chrome.');
  const cport = 9800 + Math.floor(Math.random() * 150);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'th-pay-chrome-'));
  const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--window-size=1280,1000', `--remote-debugging-port=${cport}`, `--user-data-dir=${profile}`, 'about:blank']);
  try {
    let target;
    for (let i = 0; i < 100 && !target; i++) {
      await sleep(200);
      try { target = (await (await fetch(`http://127.0.0.1:${cport}/json`)).json()).find((t) => t.type === 'page'); } catch {}
    }
    if (!target) throw new Error('Chrome did not start');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    let id = 0;
    const pending = {};
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending[d.id]) { pending[d.id](d.result); delete pending[d.id]; } };
    const send = (method, params = {}) => new Promise((r) => { pending[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
    const evaluate = async (expression) => ((await send('Runtime.evaluate', { expression, returnByValue: true })).result || {}).value;
    const waitFor = async (expr, ms = 30000) => {
      for (let t = 0; t < ms; t += 250) { if (await evaluate(expr)) return true; await sleep(250); }
      return false;
    };
    const type = async (selector, text) => {
      if (!(await waitFor(`!!document.querySelector(${JSON.stringify(selector)})`, 5000))) return false;
      await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: 'center' }); e.focus(); e.select && e.select(); })()`);
      await send('Input.insertText', { text });
      await sleep(250);
      return true;
    };
    await send('Page.enable');
    await send('Page.navigate', { url });
    if (!(await waitFor("!!document.querySelector('#cardNumber') || !!document.querySelector('[data-testid=card-accordion-item-button]')", 40000))) throw new Error('Stripe checkout page did not load');
    // The card form can sit behind a "Card" choice when other payment methods are on.
    await evaluate("(() => { const b = document.querySelector('[data-testid=card-accordion-item-button]'); if (b) b.click(); })()");
    await waitFor("!!document.querySelector('#cardNumber')", 10000);
    await type('#email', 'paytest-buyer@example.com'); // only there when Stripe doesn't have it yet
    await type('#cardNumber', '4000000000000077');
    await type('#cardExpiry', '12 / 34');
    await type('#cardCvc', '123');
    await type('#billingName', 'Pay Test');
    await evaluate("(() => { const s = document.querySelector('#billingCountry'); if (s && s.value !== 'US') { s.value = 'US'; s.dispatchEvent(new Event('change', { bubbles: true })); } })()");
    await sleep(400);
    await type('#billingPostalCode', '10001');
    // Don't sign up for Link (it would ask for a phone number).
    await evaluate("(() => { const c = document.querySelector('#enableStripePass'); if (c && c.checked) c.click(); })()");
    await evaluate("document.querySelector('.SubmitButton, button[type=submit]').click()");
    const back = await waitFor(`location.href.startsWith(${JSON.stringify(B)})`, 60000);
    const at = await evaluate('location.href');
    ws.close();
    if (!back) throw new Error(`Stripe did not send the buyer back (still at ${String(at).slice(0, 80)})`);
    return new URL(at).searchParams.get('session_id');
  } finally {
    proc.kill();
    setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }, 800);
  }
}

// ----- the run -----
(async () => {
  console.log('Making a test creator account in Stripe (test mode)...');
  let acct = null;
  try {
    acct = await testCreatorAccount();
    expect('Stripe test creator account can be paid', true, acct.id);
  } catch (e) {
    if (!/signed up for Connect|enable Connect/i.test(e.message)) throw e;
    connectOff = true;
    expect('Stripe Connect is switched on for this Stripe account', false, 'it is off: switch it on at dashboard.stripe.com/connect (test mode), then run this again');
  }

  await startServer();
  await signup('payowner');
  expect('first account is the owner', (await call('payowner', 'GET', '/api/auth/me')).user.role === 'owner');
  await call('payowner', 'POST', '/api/admin/creators', { name: 'Pay Test', code: CODE, handle: '@paytest', platform: 'YouTube' });
  await signup('paycreator');
  await call('payowner', 'PUT', `/api/admin/creators/${CODE}`, { owner: 'paycreator' });
  await call('paycreator', 'POST', '/api/creators/me/agreement', { version: AGREEMENT_VERSION, name: 'Pay Test', adult: true });

  if (connectOff) {
    // What a creator sees today: a plain message, not Stripe's note to us.
    const r = await callRaw('paycreator', 'POST', '/api/creators/me/stripe/connect', { country: 'US' });
    expect('creator sees a plain "not switched on yet" message', r.status === 400 && /switched on yet/.test(r.data && r.data.error || '') && !/dashboard\.stripe\.com/.test(r.data.error), `${r.status} ${JSON.stringify(r.data)}`);
    console.log('Skipping the payout half (needs Connect). Testing the purchase and commission half...');
  } else {
    const link = await call('paycreator', 'POST', '/api/creators/me/stripe/connect', { country: 'US' });
    expect('Connect with Stripe gives an onboarding link', /^https:\/\/connect\.stripe\.com\//.test(link.url || ''), (link.url || '').slice(0, 40));

    // Stripe's Express onboarding can't be filled in from a script: swap in the account from step 1.
    await stopServer();
    const file = path.join(DATA, 'creators.json');
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    const row = (saved.creators || []).find((c) => c.code === CODE);
    expect('Tree Host saved the Express account it made', /^acct_/.test(row.stripeAccount || ''), row.stripeAccount);
    row.stripeAccount = acct.id;
    fs.writeFileSync(file, JSON.stringify(saved));
    await startServer();
    await call('paycreator', 'POST', '/api/auth/login', { username: 'paycreator', password: 'Oak-Lantern-test-123' });
    await call('payowner', 'POST', '/api/auth/login', { username: 'payowner', password: 'Oak-Lantern-test-123' });

    const check = await call('paycreator', 'POST', '/api/creators/me/stripe/check');
    expect('Tree Host asks Stripe and finds the account ready', check.ready === true && check.payout && check.payout.automatic === true, JSON.stringify({ ready: check.ready, automatic: check.payout && check.payout.automatic }));
    await call('paycreator', 'PUT', '/api/creators/me/payout', { keep: true, auto: true, minCents: 500 });
  }

  // The buyer, through the creator's link.
  await signup('paybuyer', { ref: CODE.toLowerCase() });
  expect('buyer is attributed to the creator', (await call('paybuyer', 'GET', '/api/auth/me')).user.creatorCode === CODE);
  const start = await call('paybuyer', 'POST', '/api/billing/checkout', { planId: PLAN, consent: { renewal: true, adult: true, withdrawal: true } });
  expect('checkout goes to Stripe', /^https:\/\/checkout\.stripe\.com\//.test(start.url || ''));
  console.log('Paying on Stripe checkout with the test card...');
  const sessionId = await payOnStripe(start.url);
  expect('Stripe sends the buyer back with the session', /^cs_test_/.test(sessionId || ''), sessionId);
  const sub = await call('paybuyer', 'POST', '/api/billing/confirm', { sessionId });
  expect('the purchase is active', sub.status === 'active', sub.status);

  // Commission, then the automatic payout (sent right after the minimum is reached).
  let ledger, payout;
  for (let i = 0; i < (connectOff ? 6 : 40) && !payout; i++) {
    ledger = await call('payowner', 'GET', `/api/admin/creators/${CODE}/ledger`);
    payout = ledger.entries.find((e) => e.type === 'payout');
    if (!payout) await sleep(500);
  }
  const commission = ledger.entries.find((e) => e.type === 'commission');
  expect('commission posted (Bronze 10% of $750)', commission && commission.amountCents === 7500, commission && `${commission.amountCents} cents`);
  if (connectOff) {
    // nothing more to check without Connect
  } else if (!expect('payout sent automatically', !!payout, payout ? `${payout.amountCents} cents, ${payout.reference || (payout.detail && payout.detail.reference)}` : 'none in the ledger')) {
    const rowNow = (await call('payowner', 'GET', '/api/admin/creators')).creators.find((c) => c.code === CODE);
    console.log('  creator row:', JSON.stringify({ balance: rowNow.stats.balanceCents, payout: rowNow.payout }));
  } else {
    const ref = payout.reference || (payout.detail && payout.detail.reference);
    const t = await stripe('GET', `/transfers/${ref}`);
    expect('Stripe has the transfer to the creator', t.destination === acct.id && t.amount === commission.amountCents, `${t.id}: ${t.amount} cents to ${t.destination}`);
    const bal = await stripe('GET', '/balance', null);
    const theirs = await fetch('https://api.stripe.com/v1/balance', { headers: { Authorization: `Bearer ${KEY}`, 'Stripe-Account': acct.id } }).then((r) => r.json());
    const got = [...(theirs.available || []), ...(theirs.pending || [])].reduce((n, b) => n + (b.currency === 'usd' ? b.amount : 0), 0);
    expect("the money is in the creator's Stripe balance", got >= t.amount, `${got} cents`);
    void bal;
    const after = (await call('payowner', 'GET', '/api/admin/creators')).creators.find((c) => c.code === CODE);
    expect('creator balance back to 0 after the payout', after.stats.balanceCents === 0, `${after.stats.balanceCents} cents`);
  }
  if (!connectOff) {
    // Paying again must not pay twice: the hourly retry finds nothing due.
    await stopServer();
    await startServer();
    await sleep(1500);
    const again = (await call('payowner', 'GET', `/api/admin/creators/${CODE}/ledger`)).entries.filter((e) => e.type === 'payout');
    expect('a restart does not pay twice', again.length === 1, `${again.length} payout line(s)`);
  }

  console.log(`
${passes} passed, ${fails} failed.${acct ? ` Stripe test account: ${acct.id} (test mode, left in place).` : ''}${connectOff ? ' The payout half was skipped: switch on Stripe Connect.' : ''}`);
  await stopServer();
  fs.rmSync(DATA, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})().catch(async (e) => {
  console.error(`\nFAILED: ${e.message}`);
  if (server) console.error(`--- server log (last part) ---\n${server.log().slice(-3000)}`);
  await stopServer().catch(() => {});
  process.exit(1);
});
