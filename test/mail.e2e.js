'use strict';
// Team email end to end (Staff Console → Mail), with a fake Resend so nothing leaves the machine:
// a signed `email.received` webhook files the email, staff read it and reply, the reply threads.
// Starts its own site on :8811 (data in a temp folder) and its own fake Resend on :8812.
//   node test/mail.e2e.js
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');

const PORT = 8811, FAKE = 8812, B = `http://localhost:${PORT}`;
const SECRET = `whsec_${Buffer.from('e2e mail secret').toString('base64')}`;
const password = 'Oak-Lantern-test-123';
let fails = 0;
const ok = (label, good, extra = '') => { if (!good) fails++; console.log(`${good ? 'PASS' : 'FAIL'}  ${label}${good ? '' : `  ${extra}`}`); };

const sent = [];
const inbox = {
  'em_1': { id: 'em_1', from: 'Alex <alex@example.com>', to: ['support@treehost.online'], subject: 'Server crashed', html: '<p>It <b>crashed</b></p><script>x()</script>', text: '', message_id: '<abc@example.com>', created_at: new Date().toISOString(), headers: {}, attachments: [{ filename: 'log.txt', content_type: 'text/plain', size: 2048 }] },
  'em_2': { id: 'em_2', from: 'alex@example.com', to: ['support@treehost.online'], subject: 'Re: Server crashed', text: 'Thanks, fixed!', message_id: '<def@example.com>', created_at: new Date().toISOString(), headers: {} },
};
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const m = req.url.match(/^\/emails\/receiving\/([\w-]+)$/);
    // A "Sending access" key: Resend refuses to read received email with it.
    if (req.method === 'GET' && m && restricted) { res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end('{"statusCode":401,"message":"This API key is restricted to only send emails","name":"restricted_api_key"}'); }
    if (req.method === 'GET' && m && inbox[m[1]]) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(inbox[m[1]])); }
    if (req.method === 'POST' && req.url === '/emails') { sent.push(JSON.parse(body)); res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{"id":"sent"}'); }
    res.writeHead(404).end('{}');
  });
});

const jar = {};
let who = 'c';
async function call(method, p, body, headers = {}) {
  const res = await fetch(B + p, { method, headers: { 'Content-Type': 'application/json', Origin: B, ...(jar[who] ? { Cookie: jar[who] } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const s = res.headers.getSetCookie().find((c) => c.startsWith('th_session='));
  if (s) jar[who] = s.split(';')[0];
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}
let restricted = false;
let hookN = 0;
// extra: the details Resend puts in the webhook itself (from, to, subject...), used when the email can't be fetched.
const hook = (emailId, { secret = SECRET, extra = {} } = {}) => {
  const body = JSON.stringify({ type: 'email.received', created_at: new Date().toISOString(), data: { email_id: emailId, ...extra } });
  const id = `msg_${emailId}_${hookN++}`, ts = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', Buffer.from(secret.replace(/^whsec_/, ''), 'base64')).update(`${id}.${ts}.${body}`).digest('base64');
  return call('POST', '/api/mail/inbound', body, { 'svix-id': id, 'svix-timestamp': String(ts), 'svix-signature': `v1,${sig}` });
};

(async () => {
  await new Promise((r) => fake.listen(FAKE, '127.0.0.1', r));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'th-mail-'));
  const srv = spawn(process.execPath, ['src/server.js'], {
    env: { ...process.env, TREEHOST_PUBLIC_URL: B, TREEHOST_PORT: String(PORT), TREEHOST_DATA: data, TREEHOST_TEST_SITE: '1', BILLING_DEMO: '1',
      TREEHOST_RESEND_API: `http://127.0.0.1:${FAKE}/emails`, RESEND_API_KEY: 're_test_stub', TREEHOST_RESEND_INBOUND_SECRET: SECRET },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  srv.stdout.on('data', (d) => (log += d));
  srv.stderr.on('data', (d) => (log += d));
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/health'); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
    const su = await call('POST', '/api/auth/signup', { username: 'mailowner', email: 'owner@example.com', password, acceptTerms: true, birthYear: 1995 });
    ok('owner signs up', su.status === 200, JSON.stringify(su.data));

    ok('unsigned webhook is refused', (await call('POST', '/api/mail/inbound', '{"type":"email.received","data":{"email_id":"em_1"}}')).status === 401);
    ok('webhook signed with another secret is refused', (await hook('em_1', { secret: `whsec_${Buffer.from('nope').toString('base64')}` })).status === 401);
    const h1 = await hook('em_1');
    ok('signed webhook is accepted', h1.status === 200, JSON.stringify(h1));
    ok('the same webhook again files nothing new', (await hook('em_1')).status === 200);

    const list = await call('GET', '/api/admin/mail');
    ok('inbox lists one conversation', list.status === 200 && list.data.threads.length === 1, JSON.stringify(list.data));
    ok('receiving and sending show as set up', list.data.configured.receiving && list.data.configured.sending);
    const t = list.data.threads[0];
    ok('it is in support@, unread', t.box === 'support' && t.unread === 1);
    const full = (await call('GET', `/api/admin/mail/${t.id}`)).data;
    ok('HTML email is shown as text (script dropped)', full.messages[0].text === 'It crashed', JSON.stringify(full.messages[0].text));
    ok('attachment listed', full.messages[0].attachments[0].name === 'log.txt');
    ok('opening it marks it read', (await call('GET', '/api/admin/mail')).data.unread === 0);

    const r = await call('POST', `/api/admin/mail/${t.id}/reply`, { text: 'Update Java and restart.' });
    ok('reply sends', r.status === 200, JSON.stringify(r.data));
    const out = sent[sent.length - 1] || {};
    ok('reply comes from support@', out.from === 'Tree Host <support@treehost.online>', out.from);
    ok('reply goes to the customer', JSON.stringify(out.to) === '["alex@example.com"]');
    ok('reply threads (In-Reply-To)', out.headers && out.headers['In-Reply-To'] === '<abc@example.com>', JSON.stringify(out.headers));
    ok('reply subject is Re:', out.subject === 'Re: Server crashed');
    ok('reply stays clean and does not quote the previous thread', /Update Java and restart\./.test(out.text) && !/It crashed/.test(out.text) && !/^On .* wrote:/.test(out.text), out.text);

    await hook('em_2');
    const again = (await call('GET', `/api/admin/mail/${t.id}`)).data;
    ok('their answer lands in the same conversation', again.messages.length === 3, String(again.messages.length));

    // Assigning team email: replying claimed it; it can be moved, unassigned and filtered.
    const ownerId = (await call('GET', '/api/auth/me')).data.user.id;
    ok('replying to an unassigned email assigns it to you', again.assignee && again.assignee.userId === ownerId, JSON.stringify(again.assignee));
    const lm = (await call('GET', '/api/admin/mail?assigned=me')).data;
    ok('"Assigned to me" lists it, with a count', lm.threads.some((x) => x.id === t.id) && lm.assignedToMe >= 1 && lm.canAssign, JSON.stringify({ n: lm.threads.length, c: lm.assignedToMe }));
    ok('people it can go to are listed', lm.assignable.some((s) => s.id === ownerId));
    const ua = await call('POST', `/api/admin/mail/${t.id}/assign`, { userId: null });
    ok('unassign', ua.status === 200 && ua.data.assignee === null, JSON.stringify(ua.data && ua.data.assignee));
    ok('"Unassigned" lists it', (await call('GET', '/api/admin/mail?assigned=none')).data.threads.some((x) => x.id === t.id));
    ok('assign to someone who cannot read team mail is refused', (await call('POST', `/api/admin/mail/${t.id}/assign`, { userId: 'nobody' })).status === 400);
    ok('assign back to me', (await call('POST', `/api/admin/mail/${t.id}/assign`, { userId: ownerId })).data.assignee.userId === ownerId);

    // Emails with their own design: shown in a locked-down frame, with images and links, never scripts.
    inbox.em_h = { id: 'em_h', from: 'Shop <news@shop.example>', to: ['support@treehost.online'], subject: 'Your receipt', text: 'Receipt', html: '<html><head><style>.b{color:red}</style><script>steal()</script></head><body onload="x()"><p class="b">Thanks!</p><img src="https://shop.example/logo.png"><a href="https://shop.example/order">View order</a><a href="javascript:alert(1)">bad</a><form action="https://evil"><input name="pw"></form></body></html>', message_id: '<h1@shop.example>', created_at: new Date().toISOString(), headers: {} };
    await hook('em_h');
    const ht = (await call('GET', '/api/admin/mail?status=all')).data.threads.find((x) => x.subject === 'Your receipt');
    const hfull = (await call('GET', `/api/admin/mail/${ht.id}`)).data;
    ok('the thread says it has HTML but does not carry it', hfull.messages[0].hasHtml === true && hfull.messages[0].html === undefined);
    const hres = await fetch(`${B}/api/admin/mail/${ht.id}/html/${hfull.messages[0].id}`, { headers: { Cookie: jar.c } });
    const hbody = await hres.text();
    const csp = hres.headers.get('content-security-policy') || '';
    ok('the email page is sandboxed with no scripts', /sandbox allow-same-origin allow-popups/.test(csp) && /script-src 'none'/.test(csp) && /form-action 'none'/.test(csp) && !/allow-scripts/.test(csp), csp);
    ok('images load, links open in a new tab', /img-src https: data:/.test(csp) && /<base target="_blank">/.test(hbody) && /https:\/\/shop\.example\/logo\.png/.test(hbody) && /href="https:\/\/shop\.example\/order"/.test(hbody));
    ok('scripts, handlers, javascript: links and forms are removed', !/steal\(\)|onload=|javascript:|<form|<input/i.test(hbody), hbody.slice(0, 400));
    ok('it can be framed by our own pages only', hres.headers.get('x-frame-options') === 'SAMEORIGIN' && /frame-ancestors 'self'/.test(csp));
    const noimg = await fetch(`${B}/api/admin/mail/${ht.id}/html/${hfull.messages[0].id}?images=0`, { headers: { Cookie: jar.c } });
    ok('images can be blocked', /img-src data:;/.test(noimg.headers.get('content-security-policy') || ''));
    ok('signed out: no email page', (await fetch(`${B}/api/admin/mail/${ht.id}/html/${hfull.messages[0].id}`)).status === 401);

    ok('close it', (await call('POST', `/api/admin/mail/${t.id}/status`, { status: 'closed' })).data.status === 'closed');
    ok('closed list has it', (await call('GET', '/api/admin/mail?status=closed')).data.threads.length === 1);

    const n = await call('POST', '/api/admin/mail/send', { box: 'billing', to: 'someone@example.com', subject: 'Your invoice', text: 'Here it is.' });
    ok('new email from billing@', n.status === 200 && sent[sent.length - 1].from === 'Tree Host <billing@treehost.online>', JSON.stringify(n.data));
    ok('cannot email our own inbox', (await call('POST', '/api/admin/mail/send', { to: 'support@treehost.online', subject: 's', text: 't' })).status === 400);

    // Work emails: the Owner gives a staff member (a Developer: no team inbox access) their own address.
    who = 'dev';
    const dsu = await call('POST', '/api/auth/signup', { username: 'devsam', email: 'sam@example.com', password, acceptTerms: true, birthYear: 1995 });
    ok('second account signs up', dsu.status === 200, JSON.stringify(dsu.data));
    ok('it becomes a Developer (local test site)', (await call('POST', '/api/auth/set-role', { role: 'developer' })).status === 200);
    ok('no work email yet: Mail says so', (await call('GET', '/api/admin/mail')).status === 403);
    const devId = dsu.data.user ? dsu.data.user.id : (await call('GET', '/api/auth/me')).data.user.id;
    ok('a Developer cannot see the work email list', (await call('GET', '/api/admin/mail/accounts')).status === 403);
    ok('a Developer cannot make work emails', (await call('POST', '/api/admin/mail/accounts', { userId: devId, name: 'sam' })).status === 403);
    who = 'c';
    const acc = await call('GET', '/api/admin/mail/accounts');
    ok('owner sees staff without a work email', acc.status === 200 && acc.data.staff.some((s) => s.id === devId && !s.address), JSON.stringify(acc.data));
    ok('team names are refused', (await call('POST', '/api/admin/mail/accounts', { userId: devId, name: 'billing' })).status === 400);
    const mk = await call('POST', '/api/admin/mail/accounts', { userId: devId, name: 'Sam', displayName: 'Sam Lee' });
    ok('owner makes sam@treehost.online', mk.status === 200 && mk.data.address === 'sam@treehost.online', JSON.stringify(mk.data));
    inbox.em_3 = { id: 'em_3', from: 'GitHub <noreply@github.com>', to: ['sam@treehost.online'], subject: 'Your code: 123456', text: 'Code 123456', message_id: '<gh@github.com>', created_at: new Date().toISOString(), headers: {} };
    await hook('em_3');
    ok("owner does not see Sam's private mail", !(await call('GET', '/api/admin/mail?status=all')).data.threads.some((x) => x.subject === 'Your code: 123456'));
    // The Owner has "Read staff work inboxes": Sam's inbox is listed separately and opens read only, logged.
    const ol = (await call('GET', '/api/admin/mail')).data;
    ok("owner sees Sam's inbox as a separate (staff) inbox", ol.staffBoxes.some((b) => b.id === 'sam'), JSON.stringify(ol.staffBoxes));
    const samList = (await call('GET', '/api/admin/mail?box=sam&status=all')).data.threads;
    ok("owner can list Sam's inbox on purpose", samList.length === 1 && samList[0].subject === 'Your code: 123456', JSON.stringify(samList));
    const peek = await call('GET', `/api/admin/mail/${samList[0].id}`);
    ok('opening it is read only and says whose it is', peek.status === 200 && peek.data.canReply === false && peek.data.othersInbox.address === 'sam@treehost.online', JSON.stringify(peek.data.othersInbox));
    ok("owner can't reply as Sam", (await call('POST', `/api/admin/mail/${samList[0].id}/reply`, { text: 'hi' })).status === 403);
    ok("owner can't close Sam's email", (await call('POST', `/api/admin/mail/${samList[0].id}/status`, { status: 'closed' })).status === 403);
    ok("owner can't send from Sam's address", (await call('POST', '/api/admin/mail/send', { box: 'sam', to: 'x@example.com', subject: 's', text: 't' })).status === 200 && sent[sent.length - 1].from === 'Tree Host <support@treehost.online>');
    const logs = await call('GET', '/api/activity?limit=50');
    ok('the open is in the action log', JSON.stringify(logs.data || '').includes("opened devsam's work email"), JSON.stringify(logs.data).slice(0, 300));
    who = 'dev';
    const mine = await call('GET', '/api/admin/mail');
    ok("Sam's email is still unread for him", mine.data.mine.unread === 1, JSON.stringify(mine.data.mine));
    ok('Sam sees only his inbox', mine.status === 200 && mine.data.mine.address === 'sam@treehost.online' && mine.data.boxes.length === 0 && mine.data.threads.length === 1 && mine.data.threads[0].personal, JSON.stringify(mine.data));
    ok("Sam can't open the support conversation", (await call('GET', `/api/admin/mail/${t.id}`)).status === 404);
    const st = mine.data.threads[0];
    ok('Sam replies from his address', (await call('POST', `/api/admin/mail/${st.id}/reply`, { text: 'Thanks' })).status === 200);
    ok('sent as "Sam Lee (Tree Host)" <sam@treehost.online>', sent[sent.length - 1].from === '"Sam Lee (Tree Host)" <sam@treehost.online>', sent[sent.length - 1].from);
    const sn = await call('POST', '/api/admin/mail/send', { box: 'sam', to: 'friend@example.com', subject: 'Hi', text: 'Hello' });
    ok('Sam writes a new email', sn.status === 200 && sent[sent.length - 1].from.endsWith('<sam@treehost.online>'), JSON.stringify(sn.data));
    ok("Sam can't send from support@", (await call('POST', '/api/admin/mail/send', { box: 'support', to: 'x@example.com', subject: 's', text: 't' })).status === 403);
    // Mail settings (Account): names keep every letter, last name is optional, a photo saves on its own.
    const prof = await call('PUT', '/api/account/staff-email-profile', { firstName: 'Darren', lastName: '' });
    ok('first name keeps its r and n letters', prof.status === 200 && prof.data.firstName === 'Darren' && prof.data.lastName === '', JSON.stringify(prof.data));
    ok('a photo saves without the names', (await call('PUT', '/api/account/staff-email-profile', { avatarData: '' })).status === 200);
    ok('a first name is still required', (await call('PUT', '/api/account/staff-email-profile', { firstName: '  ' })).status === 400);
    ok('close-after-sending default saves', (await call('PUT', '/api/account/staff-email-profile', { closeAfterSend: true })).data.closeAfterSend === true);
    ok('out-of-office needs a message', (await call('PUT', '/api/account/staff-email-profile', { autoReply: { on: true, text: '' } })).status === 400);
    const away = await call('PUT', '/api/account/staff-email-profile', { autoReply: { on: true, subject: 'Away until Monday', text: 'I am away.' } });
    ok('out-of-office turns on', away.status === 200 && away.data.autoReply.on === true, JSON.stringify(away.data));
    ok('Mail shows it is on', (await call('GET', '/api/admin/mail')).data.prefs.autoReplyOn === true);

    // Out-of-office: one reply per sender, marked Auto-Submitted, never to mailing lists.
    const before = sent.length;
    inbox.em_5 = { id: 'em_5', from: 'Pat <pat@example.com>', to: ['sam@treehost.online'], subject: 'Quick question', text: 'Hi Sam', message_id: '<p1@example.com>', created_at: new Date().toISOString(), headers: {} };
    await hook('em_5');
    const auto = sent[sent.length - 1] || {};
    ok('an out-of-office reply goes out', sent.length === before + 1 && auto.subject === 'Away until Monday' && JSON.stringify(auto.to) === '["pat@example.com"]', JSON.stringify(auto.subject));
    ok('it is marked Auto-Submitted', auto.headers && auto.headers['Auto-Submitted'] === 'auto-replied', JSON.stringify(auto.headers));
    inbox.em_6 = { ...inbox.em_5, id: 'em_6', subject: 'Another one', message_id: '<p2@example.com>' };
    await hook('em_6');
    ok('the same sender does not get a second one', sent.length === before + 1, String(sent.length - before));
    inbox.em_7 = { id: 'em_7', from: 'news@example.com', to: ['sam@treehost.online'], subject: 'Newsletter', text: 'News', message_id: '<n1@example.com>', created_at: new Date().toISOString(), headers: { 'list-id': '<news.example.com>' } };
    await hook('em_7');
    ok('mailing lists never get one', sent.length === before + 1);
    const mineNow = (await call('GET', '/api/admin/mail')).data;
    ok('the auto-replied email is still unread', mineNow.threads.find((x) => x.subject === 'Quick question').unread >= 1);
    const back = await call('PUT', '/api/account/staff-email-profile', { autoReply: { on: false, subject: 'Away until Monday', text: 'I am away.' } });
    ok('out-of-office turns off and keeps its saved message', back.status === 200 && back.data.autoReply.on === false && back.data.autoReply.subject === 'Away until Monday' && back.data.autoReply.text === 'I am away.', JSON.stringify(back.data));
    ok('Mail shows out-of-office is off', (await call('GET', '/api/admin/mail')).data.prefs.autoReplyOn === false);
    const afterOff = sent.length;
    inbox.em_off = { id: 'em_off', from: 'new-person@example.com', to: ['sam@treehost.online'], subject: 'Are you there?', text: 'Hello', message_id: '<off1@example.com>', created_at: new Date().toISOString(), headers: {} };
    await hook('em_off');
    ok('no automatic reply is sent after turning it off', sent.length === afterOff, String(sent.length - afterOff));

    // Mark as unread.
    const qt = mineNow.threads.find((x) => x.subject === 'Quick question');
    await call('GET', `/api/admin/mail/${qt.id}`);
    ok('opening marks it read', (await call('GET', '/api/admin/mail')).data.threads.find((x) => x.id === qt.id).unread === 0);
    ok('mark unread works', (await call('POST', `/api/admin/mail/${qt.id}/unread`)).status === 200 && (await call('GET', '/api/admin/mail')).data.threads.find((x) => x.id === qt.id).unread === 1);

    // Branded replies carry the logo images they show.
    const rp = await call('POST', `/api/admin/mail/${qt.id}/reply`, { text: 'Hello Pat' });
    const last = sent[sent.length - 1] || {};
    ok('reply sends with the Tree Host logo attached', rp.status === 200 && (last.attachments || []).some((a) => a.content_id === 'th-logo'), JSON.stringify((last.attachments || []).map((a) => a.content_id)));

    // A send-only Resend key: the email is still filed (sender + subject), Mail says why, and the retry fills it in.
    who = 'c';
    restricted = true;
    const rh = await hook('em_8', { extra: { from: 'Kim <kim@example.com>', to: ['support@treehost.online'], subject: 'Need help', message_id: '<k1@example.com>' } });
    ok('webhook answers 503 so Resend retries', rh.status === 503, JSON.stringify(rh));
    const pl = (await call('GET', '/api/admin/mail')).data;
    const pt = pl.threads.find((x) => x.subject === 'Need help');
    ok('the email is filed anyway', !!pt && pt.contact === 'kim@example.com', JSON.stringify(pl.threads.map((x) => x.subject)));
    ok('Mail explains the key problem', pl.problem && /Full access/.test(pl.problem.message), JSON.stringify(pl.problem));
    ok('a second retry does not file it twice', (await hook('em_8', { extra: { from: 'kim@example.com', to: ['support@treehost.online'], subject: 'Need help' } })).status === 503 && (await call('GET', '/api/admin/mail')).data.threads.filter((x) => x.subject === 'Need help').length === 1);
    restricted = false;
    inbox.em_8 = { id: 'em_8', from: 'Kim <kim@example.com>', to: ['support@treehost.online'], subject: 'Need help', text: 'My world is gone', message_id: '<k1@example.com>', created_at: new Date().toISOString(), headers: {} };
    ok('the retry succeeds', (await hook('em_8')).status === 200);
    const filled = (await call('GET', `/api/admin/mail/${pt.id}`)).data;
    ok('its text is filled in', filled.messages.length === 1 && filled.messages[0].text === 'My world is gone' && !filled.messages[0].pending, JSON.stringify(filled.messages));
    ok('the problem notice clears', (await call('GET', '/api/admin/mail')).data.problem === null);

    const bulk = (action, ids) => call('POST', '/api/admin/mail/bulk', { action, ids });
    const bulkIds = [ht.id, pt.id];
    const bulkList = async () => (await call('GET', '/api/admin/mail?box=support&status=all')).data.threads
      .filter((x) => bulkIds.includes(x.id));
    const bothMatch = async (predicate) => (await bulkList()).filter(predicate).length === 2;
    const marked = await bulk('unread', [...bulkIds, ht.id]);
    ok('bulk mark unread updates two conversations once each', marked.status === 200 &&
      marked.data.updated.length === 2 && await bothMatch((x) => x.canChange && x.unread > 0));
    await bulk('read', bulkIds);
    ok('bulk mark read clears both unread counts', await bothMatch((x) => x.unread === 0));
    await bulk('close', bulkIds);
    ok('bulk close moves both conversations to Closed', await bothMatch((x) => x.status === 'closed'));
    await bulk('reopen', bulkIds);
    ok('bulk reopen moves both conversations to Open', await bothMatch((x) => x.status === 'open'));

    inbox.em_report = { ...inbox.em_8, id: 'em_report', to: ['security@treehost.online'], subject: 'Security report', message_id: '<report@example.com>' };
    await hook('em_report');
    const report = (await call('GET', '/api/admin/mail?box=security')).data.threads[0];
    ok('Owner can select a Security conversation', report.canChange === true);
    who = 'reader';
    await call('POST', '/api/auth/signup', { username: 'mailreader', email: 'reader@example.com', password, acceptTerms: true, birthYear: 1995 });
    await call('POST', '/api/auth/set-role', { role: 'assistant' });
    ok('read-only team inbox has no eligible conversations', await bothMatch((x) => x.canChange === false));
    const readOnly = await bulk('close', [ht.id, report.id]);
    ok('bulk write refuses read-only team mail and hides restricted mail', readOnly.status === 200 &&
      readOnly.data.updated.length === 0 && readOnly.data.skipped[0].reason === 'read-only' &&
      readOnly.data.skipped[1].reason === 'unavailable' && await bothMatch((x) => x.status === 'open'));
    await call('POST', '/api/auth/set-role', { role: 'staff' });
    const restrictedDelete = await bulk('delete', [report.id]);
    ok('mail.send cannot bulk-delete Security conversations', restrictedDelete.status === 200 &&
      restrictedDelete.data.updated.length === 0 && restrictedDelete.data.skipped[0].reason === 'unavailable');

    who = 'c';
    const partial = await bulk('delete', [...bulkIds, st.id, 'ffffffffffff']);
    ok('bulk delete removes allowed conversations and reports skipped items', partial.status === 200 &&
      partial.data.updated.length === 2 && partial.data.skipped[0].reason === 'read-only' &&
      partial.data.skipped[1].reason === 'unavailable' && (await bulkList()).length === 0);
    ok('bulk delete leaves staff work mail and restricted mail intact', (await call('GET', `/api/admin/mail/${st.id}`)).status === 200 &&
      (await call('GET', `/api/admin/mail/${report.id}`)).status === 200);
    const retry = await bulk('delete', bulkIds);
    ok('bulk delete retry reports both conversations unavailable', retry.data.updated.length === 0 &&
      retry.data.skipped.length === 2 && retry.data.skipped.every((x) => x.reason === 'unavailable'));
    ok('bulk rejects invalid requests', (await bulk('assign', [t.id])).status === 400 &&
      (await bulk('delete', [])).status === 400 && (await bulk('delete', Array(301).fill(t.id))).status === 400);
    const deleteLogs = JSON.stringify((await call('GET', '/api/activity?limit=50')).data);
    ok('bulk deletion is audited for each changed conversation', deleteLogs.includes('deleted thread Your receipt') &&
      deleteLogs.includes('deleted thread Need help'));

    ok('owner removes it', (await call('DELETE', '/api/admin/mail/accounts/sam')).status === 200);
    who = 'dev';
    ok('Sam is back to "no work email"', (await call('GET', '/api/admin/mail')).status === 403);
    who = 'c';
    if (process.env.KEEP) { console.log('COOKIE ' + jar.c); }
    delete jar.c;
    ok('signed out: inbox is 401', (await call('GET', '/api/admin/mail')).status === 401);
    ok('signed out: bulk actions are 401', (await bulk('delete', [t.id])).status === 401);
  } catch (e) {
    fails++;
    console.log('ERROR', e);
  } finally {
    if (process.env.KEEP) { console.log('KEEP: site left running on ' + B); return; }
    srv.kill();
    fake.close();
    if (fails) console.log(log.slice(-3000));
    console.log(fails ? `${fails} failed` : 'all passed');
    process.exit(fails ? 1 : 0);
  }
})();
