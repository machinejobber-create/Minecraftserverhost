'use strict';
// End-to-end test of linking a Discord account, against a running local demo site and a fake Discord this file starts.
// Run the site with:
//   TREEHOST_PUBLIC_URL=http://localhost:8799 TREEHOST_PORT=8799 BILLING_DEMO=1 TREEHOST_HOST=127.0.0.1 \
//   DISCORD_CLIENT_ID=test-client DISCORD_CLIENT_SECRET=test-client-secret BOT_API_SECRET=a-long-test-secret-for-the-bot \
//   TREEHOST_DISCORD_API=http://127.0.0.1:8795/api/v10 node src/server.js
const http = require('node:http');

const B = process.env.TREEHOST_TEST_URL || 'http://localhost:8799';
const BOT_SECRET = process.env.BOT_API_SECRET || 'a-long-test-secret-for-the-bot';
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || 'test-client-secret';
const PASSWORD = 'Oak-Lantern-test-123';
const MEMBER = { id: '100000000000000001', username: 'sparky', global_name: 'Sparky <b>Bold</b>' };

let fails = 0;
const ok = (label, pass, extra = '') => {
  if (!pass) fails++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${extra ? ` (${extra})` : ''}`);
};

// ---------- the fake Discord ----------
const seen = { tokenBodies: [], revoked: 0 };
const fakeDiscord = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (req.url === '/api/v10/oauth2/token') {
      const form = new URLSearchParams(body);
      seen.tokenBodies.push(form);
      if (form.get('client_secret') !== CLIENT_SECRET || form.get('code') !== 'good-code') return json(400, { error: 'invalid_grant' });
      return json(200, { access_token: 'token-for-sparky', token_type: 'Bearer' });
    }
    if (req.url === '/api/v10/users/@me') {
      return req.headers.authorization === 'Bearer token-for-sparky' ? json(200, MEMBER) : json(401, {});
    }
    if (req.url === '/api/v10/oauth2/token/revoke') {
      seen.revoked++;
      return json(200, {});
    }
    return json(404, {});
  });
});

// ---------- a browser, more or less ----------
function browser() {
  const cookies = {};
  const remember = (res) => {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      if (pair.slice(i + 1)) cookies[pair.slice(0, i)] = pair.slice(i + 1);
      else delete cookies[pair.slice(0, i)];
    }
  };
  const header = (only) => Object.entries(cookies).filter(([k]) => !only || only.includes(k)).map(([k, v]) => `${k}=${v}`).join('; ');
  return {
    cookies,
    async call(method, path, body) {
      const res = await fetch(B + path, {
        method, redirect: 'manual',
        headers: { 'Content-Type': 'application/json', Origin: B, Cookie: header() },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      remember(res);
      const data = await res.json().catch(() => null);
      return { status: res.status, data, res };
    },
    /** Coming back from discord.com: the Strict session cookie isn't sent, only the Lax link cookie. */
    async back(query) {
      const res = await fetch(`${B}/api/account/discord/callback?${new URLSearchParams(query)}`, {
        redirect: 'manual', headers: { Cookie: header(['th_discord_link']) },
      });
      remember(res);
      return res.headers.get('location');
    },
  };
}
const signUp = async (name) => {
  const b = browser();
  const r = await b.call('POST', '/api/auth/signup', { username: name, email: `${name}@example.test`, password: PASSWORD, acceptTerms: true, birthYear: 1995 });
  if (r.status !== 200) throw new Error(`Signup of ${name} failed: ${JSON.stringify(r.data)}`);
  return b;
};
const stateOf = (url) => new URL(url).searchParams.get('state');
const botList = async (authorization) => {
  const res = await fetch(`${B}/api/bot/linked`, { headers: authorization ? { Authorization: authorization } : {} });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const rolesOf = async (id) => {
  const { data } = await botList(`Bearer ${BOT_SECRET}`);
  const link = data.links.find((l) => l.discordId === id);
  return link ? link.roles : null;
};

(async () => {
  try {
    await fetch(`${B}/api/health`);
  } catch {
    console.log('SKIP test/discord.e2e.js: no local demo site is running.');
    return;
  }
  await new Promise((r) => fakeDiscord.listen(8795, '127.0.0.1', r));
  try {
    await signUp('dcowner'); // the first account runs the site; the test is about customers
    const anon = browser();
    ok('starting a link needs a sign-in', (await anon.call('POST', '/api/account/discord/start')).status === 401);

    const alice = await signUp('dcalice');
    const before = await alice.call('GET', '/api/account/discord');
    ok('the Account page offers linking', before.data.available === true && before.data.linked === false);

    // --- starting ---
    const started = await alice.call('POST', '/api/account/discord/start');
    const url = new URL(started.data.url);
    ok('asks Discord for the identify scope only', url.searchParams.get('scope') === 'identify');
    ok('the client secret never reaches the browser', !started.data.url.includes(CLIENT_SECRET));
    const cookie = started.res.headers.getSetCookie().find((c) => c.startsWith('th_discord_link='));
    ok('the link cookie is HttpOnly, SameSite=Lax and scoped', /HttpOnly/.test(cookie) && /SameSite=Lax/.test(cookie) && /Path=\/api\/account\/discord/.test(cookie));

    // --- someone else's browser can't finish it ---
    const mallory = await signUp('dcmallory');
    const stolen = await mallory.back({ state: url.searchParams.get('state'), code: 'good-code' });
    ok('a link started in another browser is refused', stolen === '/dashboard?discord=expired', stolen);
    ok('and it links nobody', (await rolesOf(MEMBER.id)) === null);

    const fresh = await alice.call('POST', '/api/account/discord/start');
    const noCookie = browser();
    ok('no link cookie is refused', (await noCookie.back({ state: stateOf(fresh.data.url), code: 'good-code' })) === '/dashboard?discord=expired');
    ok('a made-up state is refused', (await alice.back({ state: 'made-up', code: 'good-code' })) === '/dashboard?discord=expired');

    // --- pressing Cancel on Discord ---
    const cancel = await alice.call('POST', '/api/account/discord/start');
    ok('cancelling on Discord links nothing', (await alice.back({ state: stateOf(cancel.data.url), error: 'access_denied' })) === '/dashboard?discord=cancelled');

    // --- Discord refuses the code ---
    const bad = await alice.call('POST', '/api/account/discord/start');
    ok('a code Discord refuses links nothing', (await alice.back({ state: stateOf(bad.data.url), code: 'bad-code' })) === '/dashboard?discord=failed');
    ok('still not linked', (await alice.call('GET', '/api/account/discord')).data.linked === false);

    // --- the real thing ---
    const go = await alice.call('POST', '/api/account/discord/start');
    const state = stateOf(go.data.url);
    ok('the link succeeds', (await alice.back({ state, code: 'good-code' })) === '/dashboard?discord=linked');
    const after = await alice.call('GET', '/api/account/discord');
    ok('the Account page shows the Discord name', after.data.linked === true && after.data.name === 'Sparky  b Bold /b', after.data.name);
    const token = seen.tokenBodies[seen.tokenBodies.length - 1];
    ok('the redirect address matches the site', token.get('redirect_uri') === `${B}/api/account/discord/callback`);
    ok('the access token is given back to Discord', seen.revoked === 1);
    const me = await alice.call('GET', '/api/auth/me');
    ok('the member ID stays out of the session answer', !JSON.stringify(me.data).includes(MEMBER.id));

    const replay = await alice.call('POST', '/api/account/discord/start');
    await alice.back({ state: stateOf(replay.data.url), error: 'access_denied' });
    ok('a used link can\'t be used twice', (await alice.back({ state: stateOf(replay.data.url), code: 'good-code' })) === '/dashboard?discord=expired');

    // --- one Discord account, one Tree Host account ---
    const bob = await signUp('dcbob');
    const taken = await bob.call('POST', '/api/account/discord/start');
    ok('a Discord account already linked elsewhere is refused', (await bob.back({ state: stateOf(taken.data.url), code: 'good-code' })) === '/dashboard?discord=taken');
    ok('bob stays unlinked', (await bob.call('GET', '/api/account/discord')).data.linked === false);

    // --- what the bot sees ---
    ok('the bot route refuses calls with no secret', (await botList()).status === 401);
    ok('the bot route refuses a wrong secret', (await botList('Bearer wrong')).status === 401);
    const list = await botList(`Bearer ${BOT_SECRET}`);
    ok('the bot route answers the right secret', list.status === 200);
    ok('it gives IDs and roles, nothing about the person', JSON.stringify(list.data.links) === JSON.stringify([{ discordId: MEMBER.id, roles: [] }]), JSON.stringify(list.data.links));

    // --- a paid plan gives the role ---
    const bought = await alice.call('POST', '/api/billing/checkout', { planId: 'oak', consent: { renewal: true, adult: true, withdrawal: true } });
    ok('alice buys a plan', bought.status === 200);
    ok('a paid plan means the Customer role', JSON.stringify(await rolesOf(MEMBER.id)) === '["customer"]', JSON.stringify(await rolesOf(MEMBER.id)));

    // --- unlinking ---
    ok('unlinking works', (await alice.call('DELETE', '/api/account/discord')).status === 200);
    ok('the account no longer shows as linked', (await alice.call('GET', '/api/account/discord')).data.linked === false);
    ok('the bot no longer lists them', (await rolesOf(MEMBER.id)) === null);
    const relink = await bob.call('POST', '/api/account/discord/start');
    ok('the Discord account is free to link again', (await bob.back({ state: stateOf(relink.data.url), code: 'good-code' })) === '/dashboard?discord=linked');
  } catch (e) {
    ok('the suite ran to the end', false, e.message);
  } finally {
    fakeDiscord.close();
    fakeDiscord.closeAllConnections();
  }
  console.log(fails ? `${fails} failed` : 'All passed');
  process.exitCode = fails ? 1 : 0;
})();
