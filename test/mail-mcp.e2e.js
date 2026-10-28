// End-to-end: the Tree Host mail MCP connection (tools/mail-mcp/server.js).
// Starts its own Tree Host, makes an account with the Assistant role, gives it an API token, files a real
// inbound email through the signed Resend webhook, then drives the connector over stdio the way a client does.
// Proves the assistant can READ and DRAFT, and that sending is refused by the connector AND by the site.
//   node test/mail-mcp.e2e.js
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = path.resolve(__dirname, '..');
const PORT = 20000 + Math.floor(Math.random() * 20000);
const B = `http://localhost:${PORT}`;
const SECRET = 'whsec_' + Buffer.from('mail-inbound-test-secret-0123456789').toString('base64');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'th-mail-'));
let fails = 0;
const ok = (label, cond, extra = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? `  (${extra})` : ''}`); };

function client() {
  let ck = '';
  return async (m, p, b) => {
    const r = await fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', Origin: B, Cookie: ck }, body: b === undefined ? undefined : JSON.stringify(b) });
    const s = (r.headers.getSetCookie?.() || []).find((c) => c.startsWith('th_session='));
    if (s) ck = s.split(';')[0];
    let d = null;
    try { d = await r.json(); } catch {}
    return { status: r.status, data: d };
  };
}
const signup = (c, u) => c('POST', '/api/auth/signup', { username: u, email: `${u}@e.test`, password: 'Oak-Lantern-test-123', acceptTerms: true, birthYear: 1995 });

function mcp(token, allowSend) {
  const p = spawn(process.execPath, [path.join(REPO, 'tools/mail-mcp/server.js')], {
    env: { ...process.env, TREEHOST_URL: B, TREEHOST_TOKEN: token, ...(allowSend ? { TREEHOST_MAIL_ALLOW_SEND: '1' } : {}) },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buf = '';
  const waiters = new Map();
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      const m = JSON.parse(line);
      if (waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
    }
  });
  let id = 0;
  const rpc = (method, params) => new Promise((res) => { const i = ++id; waiters.set(i, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: i, method, params }) + '\n'); });
  return { rpc, call: async (name, args) => (await rpc('tools/call', { name, arguments: args || {} })).result, kill: () => p.kill() };
}

const srv = spawn(process.execPath, [path.join(REPO, 'src/server.js')], {
  env: { ...process.env, TREEHOST_DATA: data, TREEHOST_PORT: String(PORT), TREEHOST_HOST: '127.0.0.1', TREEHOST_TEAM: '1',
    BILLING_DEMO: '1', TREEHOST_PUBLIC_URL: B, TREEHOST_ISOLATION: 'none', TREEHOST_RESEND_INBOUND_SECRET: SECRET },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));

(async () => {
try {
  for (let i = 0; i < 60; i++) { if (await fetch(`${B}/api/health`).then((r) => r.ok, () => false)) break; await new Promise((r) => setTimeout(r, 500)); }

  const owner = client(); await signup(owner, 'bosslady');
  const bot = client(); await signup(bot, 'mailbot');
  const users = (await owner('GET', '/api/team/users')).data || [];
  const botId = (users.find((u) => u.username === 'mailbot') || {}).id;
  const setRole = await owner('PUT', `/api/team/users/${botId}/role`, { role: 'assistant' });
  ok('Owner can give the Assistant role', setRole.status === 200, `${setRole.status} ${(setRole.data || {}).error || ''}`);
  const me = (await bot('GET', '/api/auth/me')).data.user;
  ok('assistant account has role=assistant', me.role === 'assistant', me.role);
  ok('  ...and has mail.read', (me.permissions || []).includes('mail.read'));
  ok('  ...and does NOT have mail.send', !(me.permissions || []).includes('mail.send'));

  const token = ((await bot('POST', '/api/auth/tokens', { name: 'assistant mail connector' })).data || {}).token;
  ok('assistant can make an API token', !!token && token.startsWith('th_'));

  const payload = JSON.stringify({ type: 'email.received', data: { email_id: 'em_test_1', from: 'steve@example.com',
    to: ['support@treehost.online'], subject: 'My server will not start', created_at: new Date().toISOString() } });
  const svixId = 'msg_test_1';
  const ts = Math.floor(Date.now() / 1000);
  const key = Buffer.from(SECRET.replace(/^whsec_/, ''), 'base64');
  const sig = crypto.createHmac('sha256', key).update(`${svixId}.${ts}.${payload}`).digest('base64');
  const inb = await fetch(`${B}/api/mail/inbound`, { method: 'POST', headers: { 'Content-Type': 'application/json',
    'svix-id': svixId, 'svix-timestamp': String(ts), 'svix-signature': `v1,${sig}` }, body: payload });
  ok('inbound webhook accepted and filed the email', [200, 503].includes(inb.status), `status ${inb.status}`);

  const m = mcp(token, false);
  const init = await m.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'verify', version: '1' } });
  ok('MCP initialize works', ((init.result || {}).serverInfo || {}).name === 'tree-host-mail', JSON.stringify((init.result || {}).serverInfo));
  const tools = (await m.rpc('tools/list')).result.tools.map((t) => t.name);
  ok('tools are listed', tools.length === 5, tools.join(', '));

  const ov = await m.call('mailbox_overview');
  ok('mailbox_overview reads the inboxes', !ov.isError && /support@treehost.online/.test(ov.content[0].text), ov.content[0].text.split('\n')[1]);
  const list = await m.call('list_threads', {});
  ok('list_threads shows the new email', !list.isError && /My server will not start/.test(list.content[0].text), list.content[0].text.slice(0, 100));
  const tid = (list.content[0].text.match(/\[([^\]]+)\]/) || [])[1];
  const read = await m.call('read_thread', { id: tid });
  ok('read_thread opens it', !read.isError && /steve@example\.com/.test(read.content[0].text), (read.content[0].text || '').split('\n')[2]);
  const draft = await m.call('draft_reply', { id: tid, text: 'Hi Steve - can you send the console log?' });
  ok('draft_reply composes without sending', !draft.isError && /DRAFT/.test(draft.content[0].text) && /Re: My server/.test(draft.content[0].text));

  const blocked = await m.call('send_reply', { id: tid, text: 'nope', confirm: true });
  ok('send_reply BLOCKED by the connector gate', blocked.isError === true && /TREEHOST_MAIL_ALLOW_SEND/.test(blocked.content[0].text));
  m.kill();

  const m2 = mcp(token, true);
  await m2.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'v', version: '1' } });
  const stillBlocked = await m2.call('send_reply', { id: tid, text: 'nope', confirm: true });
  ok('send_reply STILL refused by the SITE (role has no mail.send)',
    stillBlocked.isError === true && /403|not allowed/i.test(stillBlocked.content[0].text), stillBlocked.content[0].text.slice(0, 110));
  const reads = await m2.call('list_threads', {});
  ok('  ...while reading still works', !reads.isError);
  m2.kill();
} catch (e) {
  fails++;
  console.log('FAIL  crashed:', e.stack);
} finally {
  srv.kill();
  if (fails) console.log('\n--- server log tail ---\n' + log.split('\n').slice(-12).join('\n'));
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
}
})();
