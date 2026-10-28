'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { Collection, ChannelType, InteractionContextType } = require('discord.js');
const { statsMessage } = require('../src/stats');
const { definitions, handle } = require('../src/commands');

const fund = { raisedCents: 12345, targetCents: 200000, currency: 'usd' };
const listing = { servers: [
  { online: true, demo: false }, { online: false, demo: false }, { online: true, demo: true },
] };
const guild = () => ({
  memberCount: 9999, // A stale gateway count must not replace the freshly fetched count.
  fetch: async () => ({ approximateMemberCount: 1234 }),
  channels: { fetch: async () => new Collection([
    ['1', { type: ChannelType.GuildText, topic: 'ticket:123', name: 'private-ticket-name' }],
    ['2', { type: ChannelType.GuildText, topic: 'ticket:456', name: 'another-private-name' }],
    ['3', { type: ChannelType.GuildText, topic: 'ticket:closed' }],
    ['4', { type: ChannelType.GuildText, topic: 'ordinary channel' }],
    ['5', { type: ChannelType.GuildCategory, topic: 'ticket:789' }],
    ['6', null],
  ]) },
});
const site = (overrides = {}) => async (url, options) => {
  assert(options.signal instanceof AbortSignal);
  assert.equal(options.headers.Accept, 'application/json');
  const route = new URL(url).pathname;
  const data = route === '/api/public/servers' ? listing : fund;
  return new Response(JSON.stringify(Object.hasOwn(overrides, route) ? overrides[route] : data));
};
const fields = (message) => Object.fromEntries(message.embeds[0].toJSON().fields.map((field) =>
  [field.name, field.value]));

test('/stats is a public guild command and appears in help for ordinary members', async () => {
  const definition = definitions.find((command) => command.name === 'stats').toJSON();
  assert.equal(definition.default_member_permissions, undefined);
  assert.deepEqual(definition.contexts, [InteractionContextType.Guild]);
  let reply;
  await handle({ commandName: 'help', memberPermissions: { has: () => false }, reply: (value) => { reply = value; } },
    { channel: (name) => name });
  assert.match(reply.content, /\/stats/);
});

test('reports fresh counts and current website money without exposing ticket details', async () => {
  const message = await statsMessage(guild(), { fetchImpl: site() });
  assert.deepEqual(fields(message), {
    'Members (approx.)': '1,234', 'Open tickets': '2', 'Public servers online': '1',
    'Launch fund': '$123.45 of $2,000.00',
  });
  assert.match(message.embeds[0].toJSON().description, /publicly listed/);
  assert.doesNotMatch(JSON.stringify(message), /private-ticket-name|another-private-name|ticket:123/);
  assert.deepEqual(message.allowedMentions, { parse: [] });
});

test('zero is a valid count and an unset goal is shown as an amount raised', async () => {
  const g = guild();
  g.fetch = async () => ({ approximateMemberCount: 0 });
  g.channels.fetch = async () => new Collection();
  const message = await statsMessage(g, { fetchImpl: site({
    '/api/public/servers': { servers: [] },
    '/api/donations': { raisedCents: 0, targetCents: 0, currency: 'usd' },
  }) });
  assert.deepEqual(fields(message), {
    'Members (approx.)': '0', 'Open tickets': '0', 'Public servers online': '0', 'Launch fund': '$0.00 raised',
  });
});

test('one failed website endpoint does not erase the other numbers or fall back to a stale goal', async () => {
  const g = guild();
  const fetchImpl = async (url, options) => new URL(url).pathname === '/api/public/servers'
    ? new Response('Site down', { status: 503 }) : site()(url, options);
  const message = await statsMessage(g, { fetchImpl });
  assert.deepEqual(fields(message), {
    'Members (approx.)': '1,234', 'Open tickets': '2', 'Public servers online': 'Unavailable',
    'Launch fund': '$123.45 of $2,000.00',
  });
  assert.match(message.embeds[0].toJSON().footer.text, /Try \/stats again/);
});

test('Discord failures keep website data available without guessing a member or ticket count', async () => {
  const g = guild();
  g.fetch = async () => { throw new Error('Discord unavailable'); };
  g.channels.fetch = async () => { throw new Error('Missing access'); };
  assert.deepEqual(fields(await statsMessage(g, { fetchImpl: site() })), {
    'Members (approx.)': 'Unavailable', 'Open tickets': 'Unavailable', 'Public servers online': '1',
    'Launch fund': '$123.45 of $2,000.00',
  });
});

test('malformed API values are unavailable instead of plausible zeroes or NaN', async () => {
  const g = guild();
  g.fetch = async () => ({ approximateMemberCount: null });
  for (const badFund of [
    { ...fund, raisedCents: '12345' }, { ...fund, targetCents: -1 }, { ...fund, currency: 'invalid' }, null,
  ]) {
    const message = await statsMessage(g, { fetchImpl: site({
      '/api/public/servers': { servers: [{ online: 'false' }] }, '/api/donations': badFund,
    }) });
    assert.equal(fields(message)['Members (approx.)'], 'Unavailable');
    assert.equal(fields(message)['Public servers online'], 'Unavailable');
    assert.equal(fields(message)['Launch fund'], 'Unavailable');
    assert.equal(fields(message)['Open tickets'], '2');
  }
});

test('site requests read the configured origin and recover on the next command', async () => {
  const requests = [];
  let unavailable = true;
  const fetchImpl = async (url, options) => {
    requests.push(url.href);
    if (unavailable) throw new Error('Network failure');
    return site()(url, options);
  };
  const options = { siteUrl: 'http://127.0.0.1:8766', fetchImpl };
  const failed = fields(await statsMessage(guild(), options));
  assert.equal(failed['Public servers online'], 'Unavailable');
  assert.equal(failed['Launch fund'], 'Unavailable');
  unavailable = false;
  assert.equal(fields(await statsMessage(guild(), options))['Launch fund'], '$123.45 of $2,000.00');
  assert.deepEqual(requests, [
    'http://127.0.0.1:8766/api/public/servers', 'http://127.0.0.1:8766/api/donations',
    'http://127.0.0.1:8766/api/public/servers', 'http://127.0.0.1:8766/api/donations',
  ]);
});

test('acknowledges /stats before fetching and edits the public reply without changing bot state', async (t) => {
  const order = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(order[0], 'defer');
    return site()(url, options);
  });
  let reply;
  await handle({
    commandName: 'stats', guild: guild(),
    deferReply: async (options) => { assert.equal(options, undefined); order.push('defer'); },
    editReply: async (message) => { order.push('edit'); reply = message; },
  }, { state: { goal: { raised: 999999, target: 1 } }, save: () => assert.fail('Stats must be read-only') });
  assert.deepEqual(order, ['defer', 'edit']);
  assert.equal(fields(reply)['Launch fund'], '$123.45 of $2,000.00');
});

test('real HTTP JSON, status failures and request timeouts are handled without failing the command', async (t) => {
  let mode = 'ok';
  const server = http.createServer((req, res) => {
    if (req.url === '/api/public/servers') {
      if (mode === 'slow') return; // The request must be aborted rather than keeping /stats pending.
      if (mode === 'http-error') { res.writeHead(503); res.end('Unavailable'); return; }
      if (mode === 'bad-json') { res.end('<html>not JSON</html>'); return; }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(listing));
    } else {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(fund));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const options = { siteUrl: `http://127.0.0.1:${server.address().port}`, timeoutMs: 500 };
  assert.equal(fields(await statsMessage(guild(), options))['Public servers online'], '1');
  for (mode of ['http-error', 'bad-json', 'slow']) {
    const result = fields(await statsMessage(guild(), options));
    assert.equal(result['Public servers online'], 'Unavailable');
    assert.equal(result['Launch fund'], '$123.45 of $2,000.00');
    assert.equal(result['Open tickets'], '2');
  }
});
