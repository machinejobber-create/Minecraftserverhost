#!/usr/bin/env node
'use strict';
// Tree Host team email, as an MCP connection, so an assistant can READ support@, billing@, dmca@ and promotion@
// and DRAFT replies. It cannot send unless two separate gates are opened (see "Sending" below).
//
//   node tools/mail-mcp/server.js
// Settings (environment):
//   TREEHOST_URL            the site, e.g. https://demo.treehost.online   (default: that)
//   TREEHOST_TOKEN          an API token from the account the assistant uses (Account -> API tokens)
//   TREEHOST_MAIL_ALLOW_SEND=1   opens the connector's own send gate (off by default)
//
// SENDING IS BEHIND TWO GATES, and both are deliberately outside this file's control:
//   1. The account's role. Give it the "Assistant" role (console.access + mail.read) and the SITE refuses to
//      send: POST .../reply answers 403. Ticking "Answer team email" (mail.send) in Staff Console ->
//      Roles & permissions is the approval, and it is a person's decision, logged like any other role change.
//   2. This connector. send_reply does nothing unless TREEHOST_MAIL_ALLOW_SEND=1 *and* the call passes
//      confirm: true. With the Assistant role, gate 1 still refuses, which is the point: the connector can
//      never talk the site into sending.
// Nothing here writes to the mailbox. draft_reply composes the reply locally and hands it back as text.
//
// Zero npm dependencies, like the rest of Tree Host.

const SITE = (process.env.TREEHOST_URL || 'https://demo.treehost.online').replace(/\/$/, '');
const TOKEN = process.env.TREEHOST_TOKEN || '';
const ALLOW_SEND = process.env.TREEHOST_MAIL_ALLOW_SEND === '1';
const NAME = 'tree-host-mail';
const VERSION = '1.0.0';

// ---------------------------------------------------------------- the site's API
async function api(method, path, body) {
  if (!TOKEN) throw new Error('No TREEHOST_TOKEN set. Make one in Account -> API tokens and put it in the environment.');
  const r = await fetch(SITE + path, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  if (!r.ok) {
    const msg = (data && data.error) || text.slice(0, 200) || r.statusText;
    if (r.status === 401) throw new Error(`The site did not accept the token (401). Check TREEHOST_TOKEN. [${msg}]`);
    if (r.status === 403) throw new Error(`Not allowed (403): ${msg}`);
    throw new Error(`${method} ${path} failed (${r.status}): ${msg}`);
  }
  return data;
}

const plain = (s) => String(s == null ? '' : s).replace(/\r/g, '').trim();
const when = (ms) => (ms ? new Date(ms).toISOString().replace('T', ' ').slice(0, 16) : '');

/** One line per conversation, so a list stays readable in a chat. */
function threadLine(t) {
  const flags = [t.status === 'closed' ? 'closed' : null, t.unread ? `${t.unread} unread` : null,
    t.assigneeName ? `assigned: ${t.assigneeName}` : null, t.pending ? 'text not fetched yet' : null].filter(Boolean);
  return `- [${t.id}] ${t.box}@ · ${t.contactName || t.contact} · "${plain(t.subject) || '(no subject)'}"`
    + `  (${when(t.lastAt || t.at)}${flags.length ? ' · ' + flags.join(' · ') : ''})`;
}

function threadFull(t) {
  const head = `Conversation ${t.id}\nInbox:    ${t.box}@\nFrom:     ${t.contactName ? `${t.contactName} <${t.contact}>` : t.contact}\n`
    + `Subject:  ${plain(t.subject) || '(no subject)'}\nStatus:   ${t.status}${t.assigneeName ? ` · assigned to ${t.assigneeName}` : ''}\n`;
  const msgs = (t.messages || []).map((m) => {
    const who = m.outgoing ? `Tree Host${m.by ? ` (${m.by})` : ''}` : (t.contactName || t.contact);
    return `--- ${m.outgoing ? 'sent' : 'received'} · ${when(m.at)} · ${who} ---\n${plain(m.text) || '(no text)'}`;
  });
  return `${head}\n${msgs.join('\n\n') || '(no messages)'}`;
}

// ---------------------------------------------------------------- tools
const TOOLS = [
  {
    name: 'list_threads',
    description: 'List Tree Host team email conversations (support@, billing@, dmca@, promotion@). Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        box: { type: 'string', description: 'Only this inbox: support, billing, dmca or promotion. Omit for all.' },
        status: { type: 'string', enum: ['open', 'closed', 'all'], description: 'Default open.' },
        q: { type: 'string', description: 'Search sender, subject and text.' },
        assigned: { type: 'string', enum: ['me', 'none'], description: 'Only mine, or only unassigned.' },
        limit: { type: 'number', description: 'Most to return (default 25).' },
      },
    },
  },
  {
    name: 'read_thread',
    description: 'Read one conversation in full: every message, oldest first. Read-only. Does NOT mark it read.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'The conversation id from list_threads.' } }, required: ['id'] },
  },
  {
    name: 'mailbox_overview',
    description: 'Which inboxes exist and how many unread each has. Read-only.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'draft_reply',
    description: 'Compose a reply to a conversation and hand it back as text for a person to review. '
      + 'Sends nothing and writes nothing to the site — the draft only exists in this answer.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The conversation to reply to.' },
        text: { type: 'string', description: 'The reply body, in plain words.' },
      },
      required: ['id', 'text'],
    },
  },
  {
    name: 'send_reply',
    description: 'Send a reply for real. Refused unless the connector was started with TREEHOST_MAIL_ALLOW_SEND=1 '
      + 'AND confirm is true AND the account\'s role has "Answer team email". With the Assistant role the site refuses this.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        text: { type: 'string' },
        confirm: { type: 'boolean', description: 'Must be true. A person should have seen the exact text first.' },
        close: { type: 'boolean', description: 'Close the conversation after sending.' },
      },
      required: ['id', 'text', 'confirm'],
    },
  },
];

async function callTool(name, a = {}) {
  if (name === 'list_threads') {
    const qs = new URLSearchParams();
    if (a.box) qs.set('box', String(a.box));
    qs.set('status', a.status && ['open', 'closed', 'all'].includes(a.status) ? a.status : 'open');
    if (a.q) qs.set('q', String(a.q));
    if (a.assigned) qs.set('assigned', String(a.assigned));
    const d = await api('GET', `/api/admin/mail?${qs}`);
    const list = (d.threads || []).slice(0, Math.max(1, Math.min(100, Number(a.limit) || 25)));
    if (!list.length) return 'No conversations match.';
    return `${list.length} conversation(s)${d.unread ? ` · ${d.unread} unread in total` : ''}:\n${list.map(threadLine).join('\n')}`;
  }
  if (name === 'read_thread') return threadFull(await api('GET', `/api/admin/mail/${encodeURIComponent(a.id)}`));
  if (name === 'mailbox_overview') {
    const d = await api('GET', '/api/admin/mail?status=open');
    const boxes = (d.boxes || []).map((b) => `  ${b.address}  ${b.unread} unread`);
    const mine = d.mine ? `  ${d.mine.address}  ${d.mine.unread} unread  (this account's own work email)` : null;
    return `Inboxes this token can read:\n${[...boxes, mine].filter(Boolean).join('\n') || '  (none)'}\n`
      + `Unread in total: ${d.unread || 0}${d.assignedToMe ? ` · assigned to this account: ${d.assignedToMe}` : ''}`;
  }
  if (name === 'draft_reply') {
    const t = await api('GET', `/api/admin/mail/${encodeURIComponent(a.id)}`);
    const subject = /^re:/i.test(plain(t.subject)) ? plain(t.subject) : `Re: ${plain(t.subject) || '(no subject)'}`;
    return `DRAFT — nothing has been sent, and nothing was written to the site.\n\n`
      + `To:       ${t.contactName ? `${t.contactName} <${t.contact}>` : t.contact}\n`
      + `From:     ${t.box}@ (Tree Host)\nSubject:  ${subject}\n\n${plain(a.text)}\n\n`
      + `--\nTo actually send it, a person opens Staff Console -> Mail -> conversation ${t.id} and sends it there.`;
  }
  if (name === 'send_reply') {
    if (!ALLOW_SEND) {
      throw new Error('Sending is off in this connection. It was started without TREEHOST_MAIL_ALLOW_SEND=1, so no email can leave. '
        + 'Use draft_reply and let a person send it from Staff Console -> Mail.');
    }
    if (a.confirm !== true) throw new Error('send_reply needs confirm: true, and a person should have read the exact text first.');
    const d = await api('POST', `/api/admin/mail/${encodeURIComponent(a.id)}/reply`, { text: String(a.text), close: !!a.close });
    return `Sent to ${d.contact}. The conversation is now ${d.status}.`;
  }
  throw new Error(`No such tool: ${name}`);
}

// ---------------------------------------------------------------- MCP over stdio (JSON-RPC 2.0, one per line)
const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
const ok = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return ok(id, {
      protocolVersion: (params && params.protocolVersion) || '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: NAME, version: VERSION },
    });
  }
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return; // no reply to notifications
  if (method === 'ping') return ok(id, {});
  if (method === 'tools/list') return ok(id, { tools: TOOLS });
  if (method === 'tools/call') {
    const tool = (params && params.name) || '';
    try {
      const text = await callTool(tool, (params && params.arguments) || {});
      return ok(id, { content: [{ type: 'text', text }] });
    } catch (e) {
      // Tool errors go back as a result with isError, so the assistant can read and explain them.
      return ok(id, { content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true });
    }
  }
  if (id !== undefined) fail(id, -32601, `Method not found: ${method}`);
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    Promise.resolve(handle(msg)).catch((e) => { if (msg && msg.id !== undefined) fail(msg.id, -32603, e.message); });
  }
});
process.stdin.on('end', () => process.exit(0));
