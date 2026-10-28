'use strict';
// Creators and the team in search engines (src/creator-seo.js): the relationship sentence, the structured data that
// ties a person to Tree Host, and the pages' HTML.
const test = require('node:test');
const assert = require('node:assert/strict');
const cs = require('../src/creator-seo');

const BASE = 'https://treehost.online';
const nina = {
  name: 'Nina Nights', code: 'NINAPLAYS', path: '/creators/ninaplays', role: 'Streamer', roleId: 'streamer',
  bio: 'Cozy survival every night.', channel: 'https://www.twitch.tv/ninaplays', mcName: 'NinaMC',
  since: Date.UTC(2026, 9, 12), discount: { code: 'NINA10', percentOff: 10 },
};

test('the relationship is stated plainly, with the role and since when', () => {
  assert.equal(cs.relationship(nina), 'Nina Nights is an official Tree Host Streamer, part of the Tree Host Creator Program since October 2026.');
  assert.match(cs.relationship({ ...nina, role: 'Creator', since: null }), /^Nina Nights is an official Tree Host creator\.$/);
});

test('a creator is a Person affiliated with Tree Host, a member of its Creator Program, the same as their channel', () => {
  const p = cs.creatorPerson(BASE, nina);
  assert.equal(p['@type'], 'Person');
  assert.equal(p.url, `${BASE}/creators/ninaplays`);
  assert.deepEqual(p.sameAs, ['https://www.twitch.tv/ninaplays']);
  assert.deepEqual(p.affiliation, { '@id': `${BASE}/#organization` });
  assert.equal(p.memberOf.programName, 'Tree Host Creator Program');
  assert.equal(p.memberOf.membershipNumber, 'NINAPLAYS');
  assert.equal(p.alternateName, 'NinaMC');
});

test('a team member works for Tree Host', () => {
  const p = cs.teamPerson(BASE, { username: 'CodingJeff', role: 'Owner', title: 'Founder', bio: '', mcName: 'CodingJeff' });
  assert.deepEqual(p.worksFor, { '@id': `${BASE}/#organization` });
  assert.equal(p.jobTitle, 'Founder (Owner)');
  assert.equal(p.alternateName, undefined);
});

test("a creator's page discloses the sponsorship and links their channel, link and code", () => {
  const pg = cs.profilePage(BASE, nina, [{ ...nina, name: 'Sparky', path: '/creators/spark', role: 'YouTuber' }]);
  assert.equal(pg.title, 'Nina Nights: Official Tree Host Streamer');
  assert.ok(pg.description.length <= 300);
  for (const s of ['Sponsored.', 'href="/NINAPLAYS"', 'https://www.twitch.tv/ninaplays', '10% off with code NINA10', 'href="/creators/spark"']) assert.ok(pg.body.includes(s), s);
  const types = pg.graph.map((n) => n['@type']);
  assert.deepEqual(types, ['ProfilePage', 'Person', 'FAQPage', 'BreadcrumbList']);
  assert.match(pg.graph[2].mainEntity[0].name, /Is Nina Nights sponsored by Tree Host\?/);
});

test('names and bios are escaped in the HTML', () => {
  const evil = { ...nina, name: '<img src=x onerror=alert(1)>', bio: '"><script>x</script>' };
  const pg = cs.profilePage(BASE, evil, []);
  assert.ok(!pg.body.includes('<img src=x') && !pg.body.includes('<script>x'));
  assert.ok(!cs.wallHtml([evil]).includes('<script>x'));
});

test('llms.txt lists creators as sponsored, and the team', () => {
  const t = cs.llmsSection(BASE, [nina], [{ username: 'CodingJeff', role: 'Owner', title: '', bio: '' }]);
  assert.match(t, /## Tree Host creators \(official, sponsored\)/);
  assert.match(t, /\[Nina Nights\]\(https:\/\/treehost\.online\/creators\/ninaplays\)/);
  assert.match(t, /CodingJeff: Owner at Tree Host\./);
  assert.equal(cs.llmsSection(BASE, [], []), '');
});
