'use strict';
// Kick on the stream overlays (src/kick.js): webhook signatures, the events the overlays show, subscribing to the
// channel, and the live numbers. Kick's API is a fake here: nothing goes to the internet.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Kick, chatParts, toPem, EVENTS } = require('../src/kick');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = publicKey.export({ type: 'spki', format: 'pem' });
const sign = (id, ts, body, key = privateKey) => crypto.createSign('RSA-SHA256').update(`${id}.${ts}.${body}`).sign(key, 'base64');
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });

function fakeKick(over = {}) {
  const calls = [];
  const subs = [];
  const fetch = async (url, o = {}) => {
    calls.push([o.method || 'GET', url, o.body]);
    if (url.endsWith('/oauth/token')) return json(200, { access_token: 'app-token', token_type: 'bearer', expires_in: 3600 });
    if (url.endsWith('/public-key')) return json(200, { data: { public_key: over.key || PEM }, message: 'OK' });
    if (url.includes('/channels?slug=')) {
      return json(200, { data: [{ broadcaster_user_id: 4242, slug: 'treehost', stream_title: 'Building a host', category: { name: 'Minecraft' },
        stream: { is_live: true, viewer_count: 37, key: 'SECRET-STREAM-KEY' } }] });
    }
    if (url.includes('/events/subscriptions') && (o.method || 'GET') === 'GET') return json(200, { data: subs.map((event) => ({ event, method: 'webhook' })) });
    if (url.includes('/events/subscriptions') && o.method === 'POST') {
      const b = JSON.parse(o.body);
      b.events.forEach((e) => subs.push(e.name));
      return json(200, { data: b.events.map((e) => ({ name: e.name, version: 1, subscription_id: `sub-${e.name}` })) });
    }
    if (url.includes('kick.com/api/v2/channels/')) return json(200, { followers_count: 1200 });
    return json(404, {});
  };
  const k = new Kick({ clientId: 'id', clientSecret: 'secret', channel: 'TreeHost', fetch, ...over.opts });
  return { k, calls, subs };
}

test('chat text and Kick emotes are split apart (never HTML)', () => {
  assert.deepEqual(chatParts('hi [emote:4148074:HYPERCLAP] gg <b>'), [{ t: 'hi ' }, { e: '4148074', n: 'HYPERCLAP' }, { t: ' gg <b>' }]);
  assert.deepEqual(chatParts('[emote:x:bad] plain'), [{ t: '[emote:x:bad] plain' }]);
  assert.equal(chatParts('a'.repeat(900))[0].t.length, 500);
});

test('the public key works as PEM or bare base64', () => {
  const bare = PEM.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  assert.equal(crypto.createPublicKey(toPem(bare)).export({ type: 'spki', format: 'pem' }), PEM);
  assert.equal(toPem(PEM), PEM.trim());
});

test('only webhooks signed by Kick are accepted', async () => {
  const { k } = fakeKick();
  const body = JSON.stringify({ follower: { username: 'Mia' } });
  const h = (sig, id = '01HX', ts = '2026-11-07T10:00:00Z') => ({ 'kick-event-message-id': id, 'kick-event-message-timestamp': ts, 'kick-event-signature': sig });
  assert.equal(await k.verify(h(sign('01HX', '2026-11-07T10:00:00Z', body)), body), true);
  assert.equal(await k.verify(h(sign('01HX', '2026-11-07T10:00:00Z', body)), body.replace('Mia', 'Bob')), false, 'body changed');
  assert.equal(await k.verify(h(sign('01HX', '2026-11-07T10:00:00Z', body), '01HY'), body), false, 'message id changed');
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  assert.equal(await k.verify(h(sign('01HX', '2026-11-07T10:00:00Z', body, other)), body), false, 'someone else\'s key');
  assert.equal(await k.verify({}, body), false, 'no headers');
  assert.equal(await k.verify(h('not base64 at all!!'), body), false);
});

test('a rotated Kick key is fetched again once', async () => {
  let t = 0;
  const { k, calls } = fakeKick({ opts: { now: () => t } });
  const old = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'pem' });
  k.key = { pem: old, at: 0 };
  t = 5 * 60000;
  const body = '{}';
  assert.equal(await k.verify({ 'kick-event-message-id': 'a', 'kick-event-message-timestamp': 'b', 'kick-event-signature': sign('a', 'b', body) }, body), true);
  assert.equal(calls.filter((c) => c[1].endsWith('/public-key')).length, 1);
});

test('events become chat lines and alerts; repeats are ignored; bans clear that viewer', () => {
  const { k } = fakeKick();
  const sender = { user_id: 7, username: 'TreeFan', identity: { username_color: '#FF5733', badges: [{ type: 'subscriber', text: 'Sub' }, { type: '<script>' }] } };
  assert.equal(k.ingest('chat.message.sent', { message_id: 'm1', sender, content: 'gg [emote:1:Kappa]' }, 'w1'), true);
  assert.equal(k.ingest('chat.message.sent', { message_id: 'm1', sender, content: 'gg' }, 'w1'), false, 'same webhook twice');
  k.ingest('chat.message.sent', { sender: { ...sender, identity: { username_color: 'red;background:url(x)' } }, content: 'hi' }, 'w2');
  const v = k.view();
  assert.equal(v.chat.length, 2);
  assert.deepEqual(v.chat[0].badges, ['subscriber']);
  assert.equal(v.chat[0].color, '#FF5733');
  assert.equal(v.chat[1].color, null, 'only real colours');
  k.ingest('channel.followed', { follower: { username: 'Mia' } }, 'w3');
  k.ingest('channel.subscription.new', { subscriber: { username: 'Rob' }, duration: 1 }, 'w4');
  k.ingest('channel.subscription.renewal', { subscriber: { username: 'Rob' }, duration: 6 }, 'w5');
  k.ingest('channel.subscription.gifts', { gifter: { is_anonymous: true, username: null }, giftees: [{}, {}, {}] }, 'w6');
  k.ingest('kicks.gifted', { sender: { username: 'Pat' }, gift: { amount: 100, name: 'Rage Quit', message: 'for the fund' } }, 'w7');
  const seqAfterChat = v.seq;
  const ev = k.view(seqAfterChat).events;
  assert.deepEqual(ev.map((e) => [e.type, e.user]), [['follow', 'Mia'], ['sub', 'Rob'], ['resub', 'Rob'], ['gift', null], ['kicks', 'Pat']]);
  assert.equal(ev[3].count, 3);
  assert.equal(ev[4].amount, 100);
  k.ingest('moderation.banned', { banned_user: { user_id: 7 } }, 'w8');
  assert.equal(k.view().chat.length, 0, 'banned viewer\'s messages are gone');
  assert.equal(k.ingest('something.new', {}, 'w9'), false);
});

test('live status and title follow the stream events', () => {
  const { k } = fakeKick();
  k.ingest('livestream.status.updated', { is_live: true, title: 'Break my server' }, 'a');
  assert.equal(k.view().live, true);
  assert.equal(k.view().title, 'Break my server');
  k.ingest('livestream.metadata.updated', { metadata: { title: 'SMP night', category: { name: 'Minecraft' } } }, 'b');
  assert.equal(k.view().title, 'SMP night');
  k.ingest('livestream.status.updated', { is_live: false }, 'c');
  assert.equal(k.view().live, false);
  assert.equal(k.view().viewers, null);
});

test('subscribe: signs in as the app, finds the channel, subscribes only to what is missing, never keeps the stream key', async () => {
  const { k, calls, subs } = fakeKick();
  subs.push('chat.message.sent');
  const r = await k.subscribe();
  assert.equal(r.broadcasterId, 4242);
  assert.equal(r.channel, 'treehost');
  assert.deepEqual(r.added, EVENTS.filter((e) => e !== 'chat.message.sent'));
  assert.deepEqual(r.subscribed.sort(), [...EVENTS].sort());
  const post = calls.find((c) => c[0] === 'POST' && c[1].includes('/events/subscriptions'));
  const body = JSON.parse(post[2]);
  assert.equal(body.broadcaster_user_id, 4242);
  assert.equal(body.method, 'webhook');
  const again = await k.subscribe();
  assert.deepEqual(again.added, [], 'nothing new the second time');
  assert.equal(k.view().viewers, 37);
  assert.doesNotMatch(JSON.stringify(k.view()) + JSON.stringify(k.status()), /SECRET-STREAM-KEY/);
});

test('not set up: nothing is fetched and the overlays say so', async () => {
  const k = new Kick({ channel: 'treehost', fetch: async () => { throw new Error('should not fetch'); } });
  assert.equal(k.configured, false);
  k.refresh();
  assert.equal(k.view().configured, false);
  await assert.rejects(k.subscribe(), /not set up/);
});

// ---------- channel point rewards ----------
const { REWARDS, SCOPES } = require('../src/kick');

function rewardKick({ account = 'treehost', existing = [] } = {}) {
  const made = [];
  const fetch = async (url, o = {}) => {
    if (url.endsWith('/oauth/token')) {
      const b = new URLSearchParams(o.body);
      return json(200, { access_token: `user-${b.get('grant_type')}`, refresh_token: 'refresh-1', expires_in: 3600 });
    }
    if (url.endsWith('/public/v1/users')) return json(200, { data: [{ user_id: 99, name: account }] });
    if (url.endsWith('/channels/rewards') && (o.method || 'GET') === 'GET') return json(200, { data: existing.map((title) => ({ title })) });
    if (url.endsWith('/channels/rewards') && o.method === 'POST') { made.push(JSON.parse(o.body)); return json(200, { data: {} }); }
    return json(404, {});
  };
  let saved;
  const k = new Kick({ clientId: 'id', clientSecret: 'secret', channel: 'treehost', fetch });
  k.onAuth = (a) => { saved = a; };
  return { k, made, saved: () => saved };
}

test('every reward fits Kick: title up to 50, description up to 200, cost at least 1; viewer text never goes into a command', () => {
  for (const r of REWARDS) {
    assert.ok(r.title.length <= 50 && r.description.length <= 200 && r.cost >= 1, r.title);
    for (const c of r.mc || []) assert.doesNotMatch(c, /\{(input|user)\}/);
  }
  assert.deepEqual(SCOPES, ['user:read', 'channel:read', 'channel:rewards:read', 'channel:rewards:write', 'events:subscribe']);
});

test('connect: PKCE sign-in for the channel account only, then the token is saved', async () => {
  const { k, saved } = rewardKick();
  const { url, verifier } = k.authorize('https://demo.treehost.online/api/kick/oauth/callback', 'st8');
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://id.kick.com/oauth/authorize');
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('code_challenge'), crypto.createHash('sha256').update(verifier).digest('base64url'));
  assert.equal(u.searchParams.get('state'), 'st8');
  assert.doesNotMatch(u.searchParams.get('scope'), /streamkey|chat:write|moderation|ads/);
  const user = await k.connect('code', verifier, 'https://demo.treehost.online/api/kick/oauth/callback');
  assert.equal(user.name, 'treehost');
  assert.equal(saved().access, 'user-authorization_code');
  assert.equal(k.status().account.connected, true);
  const other = rewardKick({ account: 'someoneelse' });
  await assert.rejects(other.k.connect('code', 'v', 'r'), /someoneelse.*kick\.com\/treehost/);
  assert.equal(other.k.auth, null);
});

test('create the rewards: only the missing ones, Minecraft ones only when that server is set up', async () => {
  const { k, made } = rewardKick({ existing: ['Hydrate! 💧'] });
  await assert.rejects(k.syncRewards(), /Connect the Kick account/);
  await k.connect('code', 'v', 'r');
  const r = await k.syncRewards();
  assert.ok(!r.created.includes('Hydrate! 💧'));
  assert.deepEqual(r.already, ['Hydrate! 💧']);
  assert.ok(made.every((m) => !REWARDS.find((x) => x.title === m.title).mc), 'no Minecraft rewards');
  assert.ok(made.every((m) => m.should_redemptions_skip_request_queue === true));
  assert.equal(made.find((m) => m.title.startsWith('Ask a question')).is_user_input_required, true);
  const mc = rewardKick();
  await mc.k.connect('code', 'v', 'r');
  assert.equal((await mc.k.syncRewards({ minecraft: true })).created.length, REWARDS.length);
});

test('an expired account token is refreshed before use', async () => {
  let t = 0;
  const { k } = rewardKick();
  k.now = () => t;
  await k.connect('code', 'v', 'r');
  t = 2 * 3600000;
  await k.syncRewards();
  assert.equal(k.auth.access, 'user-refresh_token');
});

test('a redemption pops up once (its status can change), rejected ones do nothing, Minecraft presets reach the server hook', () => {
  const { k } = fakeKick();
  const acted = [];
  k.onReward = (e, preset) => acted.push([e.user, preset && preset.key]);
  const base = { id: 'r1', status: 'accepted', user_input: '', reward: { title: 'Summon a thunderstorm ⛈️', cost: 1500 }, redeemer: { username: 'Mia' } };
  assert.equal(k.ingest('channel.reward.redemption.updated', base, 'h1'), true);
  assert.equal(k.ingest('channel.reward.redemption.updated', { ...base, status: 'accepted' }, 'h2'), false, 'same redemption again');
  assert.equal(k.ingest('channel.reward.redemption.updated', { ...base, id: 'r2', status: 'rejected' }, 'h3'), false);
  k.ingest('channel.reward.redemption.updated', { id: 'r3', status: 'pending', user_input: 'how do servers sleep?', reward: { title: 'Ask a question on screen ❓', cost: 800 }, redeemer: { username: 'Rob' } }, 'h4');
  const ev = k.view().events.filter((e) => e.type === 'reward');
  assert.deepEqual(ev.map((e) => [e.user, e.key, e.input]), [['Mia', 'storm', ''], ['Rob', 'question', 'how do servers sleep?']]);
  assert.deepEqual(acted, [['Mia', 'storm'], ['Rob', 'question']]);
});

test('the Kick channel works from the username or the address (Tree_Host is kick.com/tree-host)', async () => {
  const { kickSlug } = require('../src/kick');
  for (const v of ['Tree_Host', 'tree_host', 'tree-host', 'https://kick.com/Tree_Host', 'kick.com/tree-host/videos?x=1']) assert.equal(kickSlug(v), 'tree-host', v);
  assert.equal(new Kick({ channel: 'Tree_Host' }).slug, 'tree-host');
  // signing in as "Tree_Host" for the channel tree-host is the same account
  const { k } = rewardKick({ account: 'Tree_Host' });
  k.slug = 'tree-host';
  assert.equal((await k.connect('code', 'v', 'r')).name, 'Tree_Host');
});

test('test alerts reach the overlays (not counted as received from Kick); what Kick sent is counted by type', () => {
  const { k } = fakeKick();
  const before = k.view().seq;
  k.test('follow');
  k.test('reward');
  const ev = k.view(before).events;
  assert.deepEqual(ev.map((e) => [e.type, e.test]), [['follow', true], ['reward', true]]);
  assert.throws(() => k.test('nope'), /Pick one of/);
  assert.deepEqual(k.status().received, {});
  k.ingest('chat.message.sent', { sender: { username: 'A', user_id: 1 }, content: 'hi' }, 'a');
  k.ingest('chat.message.sent', { sender: { username: 'B', user_id: 2 }, content: 'yo' }, 'b');
  k.ingest('channel.followed', { follower: { username: 'C' } }, 'c');
  assert.deepEqual(k.status().received, { 'chat.message.sent': 2, 'channel.followed': 1 });
});
