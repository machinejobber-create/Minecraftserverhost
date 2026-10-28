'use strict';
// Two things the creator program did not do.
//
// 1. A creator crossing into a higher commission tier was told nothing. bestTier was updated in the
//    ledger and the ladder sat on their dashboard, but the moment their rate actually changed passed
//    in silence. A ladder nobody is told they climbed is a table on a page.
//
// 2. "Priority support" was a plan feature, a badge and a sentence. Nothing anywhere sorted a
//    priority chat ahead of anyone, and support had no way to tell a creator with forty paying
//    referrals from an account that signed up this morning.
//
// Run: node --test test/creator-support.e2e.js

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');

store.save = () => Promise.resolve();
store.load = () => Promise.resolve(undefined);

const { Creators, TIER_LADDER, tierFor } = require('../src/creators');

// ---------- a creator with a referred, paying subscription ----------

function sub(id, priceCents = 10000) {
  return { id, userId: 'u-fan-' + id, planName: 'Oak', priceCents, discountCents: 0, commissionPosted: false };
}

function freshCreator() {
  const cs = new Creators();
  // Commission is attributed through the referred account's own creatorCode, not through the
  // subscription - every referred account here signed up with ALEX's link.
  cs.hooks.userById = (id) => ({ id, username: 'fan', creatorCode: 'ALEX' });
  const c = {
    id: 'cr_1', code: 'ALEX', name: 'Alex', ownerId: 'u-alex', status: 'active',
    bestTier: null, createdAt: 1, stats: { payingReferrals: 0, signups: 0, earnedCents: 0, balanceCents: 0, paidCents: 0 },
  };
  cs.creators = [c];
  return { cs, c };
}

/** Posts n paying referrals and returns every tier-up the hook was called with. */
async function climb(cs, c, n) {
  const ups = [];
  cs.hooks.tierUp = (creator, tier, from) => ups.push({ to: tier.id, from: from.id, at: creator.stats.payingReferrals });
  for (let i = 0; i < n; i++) await cs.postCommission(sub('s' + i));
  return ups;
}

test('the ladder is what this suite assumes it is', () => {
  assert.deepEqual(TIER_LADDER.map((t) => [t.id, t.percent, t.minPaying]), [
    ['bronze', 10, 0], ['silver', 15, 5], ['gold', 20, 25],
  ], 'if the ladder changed, the expectations below need changing with it');
});

test('a creator is told the moment they cross into a higher tier, and only then', async () => {
  const { cs, c } = freshCreator();
  const ups = await climb(cs, c, 6);
  assert.equal(c.stats.payingReferrals, 6);
  assert.deepEqual(ups, [{ to: 'silver', from: 'bronze', at: 5 }], 'one notice, on the fifth paying referral');
});

test('every referral before and after a promotion is silent', async () => {
  const { cs, c } = freshCreator();
  const ups = await climb(cs, c, 4);
  assert.deepEqual(ups, [], 'four referrals is still Bronze');
  assert.equal(c.bestTier, 'bronze');
});

test('both promotions happen, in order, on the way to the top tier', async () => {
  const { cs, c } = freshCreator();
  const ups = await climb(cs, c, 26);
  assert.deepEqual(ups.map((u) => `${u.from}->${u.to}@${u.at}`), ['bronze->silver@5', 'silver->gold@25']);
  assert.equal(c.bestTier, 'gold');
});

test('the commission that promotes you posts at the old rate, and the next one at the new one', async () => {
  const { cs, c } = freshCreator();
  await climb(cs, c, 6);
  const percents = cs.ledger.filter((e) => e.type === 'commission').map((e) => e.percent);
  assert.deepEqual(percents, [10, 10, 10, 10, 10, 15], 'the 5th posts at Bronze and promotes; the 6th earns Silver');
});

test('a tier-up notice that throws never takes the commission down with it', async () => {
  const { cs, c } = freshCreator();
  cs.hooks.tierUp = () => { throw new Error('mail is down'); };
  for (let i = 0; i < 5; i++) await cs.postCommission(sub('s' + i));
  assert.equal(c.stats.payingReferrals, 5, 'the money was still posted');
  assert.equal(c.bestTier, 'silver');
  assert.equal(cs.ledger.filter((e) => e.type === 'commission').length, 5);
});

test('a clawback does not demote, so nobody is congratulated twice for the same tier', async () => {
  const { cs, c } = freshCreator();
  const ups = [];
  cs.hooks.tierUp = (creator, tier, from) => ups.push(`${from.id}->${tier.id}`);
  for (let i = 0; i < 5; i++) await cs.postCommission(sub('s' + i));
  assert.deepEqual(ups, ['bronze->silver']);

  // A refund takes a referral back off the count...
  c.stats.payingReferrals = 4;
  assert.equal(tierFor(c.stats.payingReferrals, cs.ladder()).id, 'bronze', 'by the count they are Bronze again');
  assert.equal(c.bestTier, 'silver', 'but bestTier never demotes');

  // ...and re-crossing the line must not send a second "you are Silver now".
  await cs.postCommission(sub('s-again'));
  assert.deepEqual(ups, ['bronze->silver'], 'still one notice in total');
});

test('the hook carries what the message needs: the new tier, the old one, and the count', async () => {
  const { cs, c } = freshCreator();
  let seen = null;
  cs.hooks.tierUp = (creator, tier, from) => { seen = { creator, tier, from }; };
  for (let i = 0; i < 5; i++) await cs.postCommission(sub('s' + i));
  assert.equal(seen.tier.label, 'Silver');
  assert.equal(seen.tier.percent, 15);
  assert.equal(seen.from.label, 'Bronze');
  assert.equal(seen.from.percent, 10);
  assert.equal(seen.creator.code, 'ALEX');
  assert.equal(seen.creator.ownerId, 'u-alex');
  assert.equal(seen.creator.stats.payingReferrals, 5);
});

test('a creator with no Tree Host account still promotes, and is simply not messaged', async () => {
  const { cs, c } = freshCreator();
  c.ownerId = null; // accepted by staff, no account attached yet
  const ups = await climb(cs, c, 5);
  assert.equal(c.bestTier, 'silver');
  assert.equal(ups.length, 1, 'the hook still fires; server.js decides there is nobody to message');
});

test('ownedBy finds the creator behind an account, and nobody else', () => {
  const { cs } = freshCreator();
  assert.equal(cs.ownedBy('u-alex').code, 'ALEX');
  assert.equal(cs.ownedBy('u-fan-s0'), null, 'an account a creator referred is not that creator');
  assert.equal(cs.ownedBy(null), null);
  assert.equal(cs.ownedBy(''), null, 'an empty id must not match a creator with no owner');
});

test('a creator with no owner is not matched by an empty user id', () => {
  const cs = new Creators();
  cs.creators = [{ id: 'cr_2', code: 'NOBODY', ownerId: null, status: 'active', stats: { payingReferrals: 0 } }];
  assert.equal(cs.ownedBy(undefined), null);
  assert.equal(cs.ownedBy(''), null);
});
