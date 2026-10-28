'use strict';
// End-to-end: the public stats page (/s/<id>/<code>) as a customer uses it from Settings.
// Run against a fresh Tree Host on :8799 in team mode with demo billing, e.g.
//   TREEHOST_TEAM=1 TREEHOST_PUBLIC_URL=http://localhost:8799 TREEHOST_PORT=8799 BILLING_DEMO=1 TREEHOST_DATA=<tmp> node src/server.js
//   node test/share.e2e.js
const B = 'http://localhost:8799';
let failed = 0;
const check = (label, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? `  (${extra})` : ''}`);
};
/** A signed-in browser: its own cookie jar. */
function client() {
  let ck = '';
  return async (m, p, b) => {
    const r = await fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', Origin: B, Cookie: ck }, body: b && JSON.stringify(b) });
    const s = r.headers.getSetCookie().find((c) => c.startsWith('th_session='));
    if (s) ck = s.split(';')[0];
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { status: r.status, data, text };
  };
}
const signup = (call, u) => call('POST', '/api/auth/signup', { username: u, email: `${u}@example.com`, password: 'Oak-Lantern-test-123', acceptTerms: true, birthYear: 1995 });

(async () => {
  const owner = client();
  await signup(owner, 'shareowner'); // the first account runs the site; the test is about customers
  const cust = client();
  await signup(cust, 'sharecust');
  await cust('POST', '/api/billing/checkout', { planId: 'sapling', consent: { renewal: true, adult: true, withdrawal: true } });
  const sub = (await cust('GET', '/api/billing')).data.subscriptions[0];
  const srv = (await cust('POST', '/api/servers', { name: 'Show Off SMP', type: 'paper', version: '1.21.1', eula: true, subscriptionId: sub.id })).data;
  check('customer created a server', srv && srv.id, srv && srv.id);

  const off = await cust('GET', `/api/servers/${srv.id}/share`);
  check('owner can read the share status (no staff permission needed)', off.status === 200 && off.data.enabled === false, `${off.status}`);

  const on = await cust('POST', `/api/servers/${srv.id}/share`);
  const url = on.data && on.data.url;
  check('turning it on gives a /s/<id>/<code> link', on.status === 200 && new RegExp(`/s/${srv.id}/[\\w-]{10,}$`).test(url || ''), url);
  const again = await cust('GET', `/api/servers/${srv.id}/share`);
  check('status now shows it on, with the same link', again.data.enabled === true && again.data.url === url);

  const [, , id, code] = new URL(url).pathname.split('/');
  const page = await fetch(url);
  check('the public page opens without signing in', page.status === 200 && /Server stats/.test(await page.text()));
  const pub = await (await fetch(`${B}/api/public/share/${id}/${code}`)).json().catch(() => null);
  check('its data has the name and no address', pub && pub.name === 'Show Off SMP' && !JSON.stringify(pub).includes('localhost'), pub && pub.name);
  // Always change the code, even when the real random token already ends in x.
  const wrongCode = code.slice(0, -1) + (code.endsWith('x') ? 'y' : 'x');
  const guess = await fetch(`${B}/api/public/share/${id}/${wrongCode}`);
  check('a wrong code is refused', guess.status >= 400, `${guess.status}`);

  const other = client();
  await signup(other, 'sharenosy');
  const peek = await other('GET', `/api/servers/${srv.id}/share`);
  check("another customer can't read someone else's link", peek.status === 403 || peek.status === 404, `${peek.status}`);
  const flip = await other('DELETE', `/api/servers/${srv.id}/share`);
  check("another customer can't turn it off", flip.status === 403 || flip.status === 404, `${flip.status}`);

  // On the public server list, the card links to the stats page while it's on.
  await cust('PUT', `/api/servers/${srv.id}/listing`, { public: true, description: 'Come show off', tags: [] });
  const listed = (await (await fetch(`${B}/api/public/servers`)).json()).servers.find((x) => x.id === srv.id);
  check('the server list has a View stats link while the page is on', listed && listed.statsUrl === new URL(url).pathname, listed && listed.statsUrl);

  const del = await cust('DELETE', `/api/servers/${srv.id}/share`);
  const unlisted = (await (await fetch(`${B}/api/public/servers`)).json()).servers.find((x) => x.id === srv.id);
  check('...and none once it is turned off', unlisted && unlisted.statsUrl === null, unlisted && String(unlisted.statsUrl));
  check('turning it off works', del.status === 200);
  const dead = await fetch(`${B}/api/public/share/${id}/${code}`);
  check('the old link stops working', dead.status >= 400, `${dead.status}`);
  const back = await cust('POST', `/api/servers/${srv.id}/share`);
  check('turning it on again makes a new link', back.data && back.data.url && back.data.url !== url);

  console.log(`\n${failed ? `${failed} failed` : 'all passed'}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
