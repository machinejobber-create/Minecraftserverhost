'use strict';
// Search engine and AI-assistant visibility for Tree Host's creators and team: who they are and how they're connected
// to Tree Host, so a search for a creator's name (or "<creator> Tree Host code") finds their official Tree Host page,
// and Google's knowledge graph and AI assistants can tie the person, their channel and Tree Host together.
//
//   /creators/<code>  each creator's own page: their role, since when, the sponsorship (stated plainly), their link and
//                     code, their channel, plus Person + ProfilePage + FAQ structured data
//   /creators, /team  the creator wall and the team written into the HTML (not only drawn by JavaScript), with Person
//                     structured data for everyone on them
//   sitemap.xml, llms.txt  every creator page, and who the creators and the team are
//
// Only adults are made findable this way. Creators under 18 stay on the wall as before (drawn in the browser), but get
// no page of their own, no structured data and no mention in sitemap.xml or llms.txt. Anyone who turns off "Show me
// on the creator wall" (or the team page) is left out everywhere.

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const monthYear = (t) => (t ? new Date(t).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
const { videoEmbed, liveEmbed } = require('./creator-video');
const ROLES = ['youtuber', 'streamer', 'tiktoker', 'creator'];
const PLATFORMS = { 'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'twitch.tv': 'Twitch', 'kick.com': 'Kick', 'tiktok.com': 'TikTok', 'instagram.com': 'Instagram', 'x.com': 'X', 'twitter.com': 'X', 'facebook.com': 'Facebook' };

function platformOf(url) {
  try {
    return PLATFORMS[new URL(url).hostname.replace(/^(www\.|m\.)/, '')] || '';
  } catch {
    return '';
  }
}
const headUrl = (base, mcName, size = 256) => (mcName ? `${base}/api/mc/avatar/${encodeURIComponent(mcName)}/${size}` : `${base}/brand/tree-host-logo-512.png`);
const watchLabel = (url) => (/twitch\.tv|kick\.com/.test(url) ? 'Watch live' : /tiktok|instagram/.test(url) ? 'Follow' : 'Watch');

/** Who a creator is to Tree Host, in one sentence (used on their page, in structured data and in llms.txt). */
function relationship(c) {
  const since = monthYear(c.since);
  return `${c.name} is an official Tree Host ${c.role === 'Creator' ? 'creator' : c.role}` +
    `${since ? `, part of the Tree Host Creator Program since ${since}` : ''}.`;
}

/** schema.org Person for a creator, tied to Tree Host by affiliation and their Creator Program membership. */
function creatorPerson(base, c) {
  const url = `${base}${c.path}`;
  return {
    '@type': 'Person',
    '@id': `${url}#person`,
    name: c.name,
    ...(c.mcName && c.mcName.toLowerCase() !== c.name.toLowerCase() ? { alternateName: c.mcName } : {}),
    url,
    image: headUrl(base, c.mcName),
    description: c.bio ? `${relationship(c)} ${c.bio}` : relationship(c),
    ...(c.channel ? { sameAs: [c.channel] } : {}),
    knowsAbout: 'Minecraft',
    affiliation: { '@id': `${base}/#organization` },
    memberOf: {
      '@type': 'ProgramMembership',
      programName: 'Tree Host Creator Program',
      hostingOrganization: { '@id': `${base}/#organization` },
      membershipNumber: c.code,
      url: `${base}/creators`,
    },
  };
}

/** schema.org Person for a team member (works for Tree Host, with their title). */
function teamPerson(base, m) {
  return {
    '@type': 'Person',
    '@id': `${base}/team#${encodeURIComponent(m.username.toLowerCase())}`,
    name: m.username,
    ...(m.mcName && m.mcName.toLowerCase() !== m.username.toLowerCase() ? { alternateName: m.mcName } : {}),
    jobTitle: m.title ? `${m.title} (${m.role})` : m.role,
    ...(m.bio ? { description: m.bio } : {}),
    image: headUrl(base, m.mcName),
    worksFor: { '@id': `${base}/#organization` },
    url: `${base}/team`,
  };
}

/** The creator wall's cards, as the page's JavaScript draws them, with each name linking to the creator's page. */
function wallHtml(list) {
  return list.map((c) => {
    const role = ROLES.includes(c.roleId) ? c.roleId : 'creator';
    const initial = esc((c.name || '?').charAt(0).toUpperCase());
    return `<article class="member">
            <div class="member-ava">${c.mcName ? `<img src="/api/mc/avatar/${encodeURIComponent(c.mcName)}/96" alt="${esc(c.name)}'s Minecraft head" width="88" height="88" loading="lazy">` : `<span>${initial}</span>`}</div>
            <h3><a href="${esc(c.path)}">${esc(c.name)}</a></h3>
            ${c.live && c.live.live ? `<a class="live-tag" href="${esc(c.live.watch)}" target="_blank" rel="noopener">LIVE on ${esc(c.live.platform)}</a>` : ''}
            <span class="role-tag role-${role}">TH | ${esc(String(c.role).toUpperCase())}</span>
            ${c.bio ? `<p>${esc(c.bio)}</p>` : ''}
            <div class="wall-links">
              ${c.channel ? `<a class="btn-ghost btn-sm" href="${esc(c.channel)}" target="_blank" rel="noopener">${watchLabel(c.channel)}</a>` : ''}
              <a class="btn-ghost btn-sm" href="${esc(c.path)}">Creator page</a>
              <a class="wall-code" href="/${encodeURIComponent(c.code)}" title="Sign up with ${esc(c.name)}'s link">Code ${esc(c.code)}</a>
            </div>
          </article>`;
  }).join('');
}

/** The team page's cards, as its JavaScript draws them. */
function teamHtml(members) {
  return members.map((m) => `
          <article class="member ${/owner/i.test(m.role) ? 'lead' : ''}">
            <div class="member-ava">${m.mcName ? `<img src="/api/mc/avatar/${encodeURIComponent(m.mcName)}/112" alt="${esc(m.username)}'s Minecraft head" width="112" height="112" loading="lazy">` : `<span>${esc(m.username.charAt(0).toUpperCase())}</span>`}</div>
            <h3>${esc(m.username)}</h3>
            <div class="member-role">${esc(m.role)}${m.title ? ` · ${esc(m.title)}` : ''}</div>
            ${m.bio ? `<p>${esc(m.bio)}</p>` : ''}
            ${m.since ? `<span class="small muted">On the team since ${esc(monthYear(m.since))}</span>` : ''}
          </article>`).join('');
}

/** Questions people search about a creator and Tree Host, answered plainly (shown on the page and as FAQ data). */
function faqFor(c, base) {
  const host = base.replace(/^https?:\/\//, '');
  return [
    [`Is ${c.name} sponsored by Tree Host?`, `Yes. ${relationship(c)} Tree Host sponsors their content, and they earn a commission on the first payment of each player who signs up through their link.`],
    [`What is ${c.name}'s Tree Host code?`, `${c.name}'s creator code is ${c.code}. Sign up through ${host}/${c.code} so ${c.name} gets credit${c.discount ? `, and use code ${c.discount.code} for ${c.discount.percentOff}% off your first payment` : ''}.`],
    [`What is Tree Host?`, 'Tree Host is Minecraft server hosting where servers sleep when nobody is playing and wake up when someone joins, so plans cost less. Every server type and version, one-click plugins and modpacks, automatic backups and a live console.'],
  ];
}

/**
 * Whether they are streaming, always answered. Live: the stream itself, playing on the page. Not
 * live: it says so, with a link to the channel so the visitor can follow them for next time.
 *
 * There is no third state and no past broadcast here on purpose. A page that quietly hides the
 * section when a creator is offline makes a visitor wonder whether it is broken, and yesterday's
 * stream sitting in a player labelled "live" is worse than an honest "not live right now".
 *
 * The page keeps itself right: it asks /api/creators/live/<code> every minute, and reloads when the
 * stream it framed is no longer the stream that is running.
 */
function liveSection(c, siteHost) {
  if (!c.live) return ''; // their channel is on a platform that cannot be checked at all
  const on = !!c.live.live;
  const platform = c.live.platform || platformOf(c.channel) || '';
  const frame = on ? liveEmbed(c.channel, c.live.watch, siteHost) : null;
  const started = frame ? String(c.live.watch || '') : '';
  return `<section class="cp-stream" aria-labelledby="cp-live-h">
    <h2 id="cp-live-h" class="cp-live-h">
      <span id="cp-dot" class="cp-dot ${on ? '' : 'off'}" aria-hidden="true"></span>
      <span id="cp-live-h-text">${on ? `${esc(c.name)} is live now${platform ? ` on ${esc(platform)}` : ''}` : `${esc(c.name)} is not live right now`}</span>
    </h2>
    <div id="cp-live-title" class="muted" style="margin:-4px 0 12px">${on ? esc(c.live.title || '') : ''}</div>
    ${frame ? `<div class="cp-frame"><iframe src="${esc(frame.embed)}" title="${esc(c.name)} live" loading="lazy" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>` : ''}
    <div id="cp-live-off" class="cp-off"${on ? ' hidden' : ''}>
      <p style="margin:0 0 10px">Nothing is streaming at the moment.${c.channel ? ' Follow the channel and catch the next one.' : ''}</p>
      ${c.channel ? `<a class="btn-ghost" href="${esc(c.channel)}" target="_blank" rel="noopener">${esc(platform ? `Open ${platform} channel` : 'Open channel')}</a>` : ''}
    </div>
    ${on && !frame && c.live.watch ? `<a class="btn-cta" href="${esc(c.live.watch)}" target="_blank" rel="noopener">Watch live</a>` : ''}
  </section>
  <script>
  (function () {
    var started = STARTED_JSON;
    var name = NAME_JSON;
    var dot = document.getElementById('cp-dot');
    var head = document.getElementById('cp-live-h-text');
    var title = document.getElementById('cp-live-title');
    var off = document.getElementById('cp-live-off');
    function tick() {
      return fetch('/api/creators/live/CODE_ENC', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (s) {
          if (!s) return;
          // The player on this page was framed for one broadcast. If a different one is running, or
          // one started or ended while this page was open, reload: never leave a finished stream in
          // a box labelled live.
          var framed = !!started;
          if (s.live && framed && s.watch && s.watch !== started) { location.reload(); return; }
          if (s.live && !framed) { location.reload(); return; }
          if (!s.live && framed) { location.reload(); return; }
          dot.className = 'cp-dot' + (s.live ? '' : ' off');
          head.textContent = s.live ? name + ' is live now' + (s.platform ? ' on ' + s.platform : '') : name + ' is not live right now';
          title.textContent = s.live ? (s.title || '') : '';
          off.hidden = !!s.live;
        })
        .catch(function () {});
    }
    setInterval(function () { if (!document.hidden) tick(); }, 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
  })();
  </script>`
    .replace('STARTED_JSON', JSON.stringify(started))
    .replace('NAME_JSON', JSON.stringify(c.name))
    .replace('CODE_ENC', encodeURIComponent(c.code));
}

/**
 * The one video the creator picked. Played on the page rather than linked, and described to search
 * engines as a VideoObject so the page can earn a video result of its own - which is the point. A
 * page that ranks and then sends the visitor away to watch has done the creator a favour.
 */
function bestVideo(c) {
  const v = c.video && videoEmbed(c.video.url);
  if (!v) return '';
  const short = v.kind === 'short';
  const label = c.video.title || `${c.name} on ${v.platform}`;
  return `<section class="cp-best" aria-labelledby="cp-best-h">
    <h2 id="cp-best-h">Watch ${esc(c.name)}</h2>
    ${c.video.title ? `<p class="muted" style="margin:-6px 0 12px">${esc(c.video.title)}</p>` : ''}
    <div class="cp-frame${short ? ' short' : ''}">
      <iframe src="${esc(v.embed)}" title="${esc(label)}" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
    </div>
    <p class="small muted" style="margin-top:8px"><a href="${esc(v.watch)}" target="_blank" rel="noopener">Watch on ${esc(v.platform)}</a></p>
  </section>`;
}

/** The featured video as search engines read it. Null when there is no video. */
function videoGraph(base, c) {
  const v = c.video && videoEmbed(c.video.url);
  if (!v) return null;
  return {
    '@type': 'VideoObject',
    '@id': `${base}${c.path}#video`,
    name: c.video.title || `${c.name} on ${v.platform}`,
    description: `A video by ${c.name}, official Tree Host ${c.role}.`,
    ...(v.thumb ? { thumbnailUrl: [v.thumb] } : {}),
    ...(c.video.at ? { uploadDate: new Date(c.video.at).toISOString() } : {}),
    embedUrl: v.embed,
    contentUrl: v.watch,
    url: `${base}${c.path}`,
  };
}

/** A creator's own page: the body for the site's page shell, plus its title, description and structured data. */
function profilePage(base, c, others, { prelaunch = false, siteHost = '' } = {}) {
  const url = `${base}${c.path}`;
  const platform = platformOf(c.channel);
  const since = monthYear(c.since);
  const deal = c.discount ? `${c.discount.percentOff}% off with code ${c.discount.code}` : '';
  const title = `${c.name}: Official Tree Host ${c.role}`;
  const description = `${relationship(c)} Join Tree Host with ${c.name}'s link and creator code ${c.code}${deal ? ` (${deal})` : ''}: Minecraft servers that sleep when empty.`.slice(0, 300);
  const faq = faqFor(c, base);
  const body = `
  <style>.cp-role{display:inline-block;font-family:var(--mono);font-size:12px;font-weight:800;letter-spacing:.5px;padding:4px 10px;border-radius:8px;border:1px solid}.cp-ava{margin:0}
  .cp-stream,.cp-best{margin:26px 0}
  .cp-live-h{display:flex;align-items:center;gap:10px;margin-bottom:10px;font-size:20px}
  .cp-frame{position:relative;width:100%;padding-top:56.25%;border-radius:14px;overflow:hidden;background:#000;border:1px solid var(--border)}
  .cp-frame.short{padding-top:0;aspect-ratio:9/16;max-width:360px;margin-inline:auto}
  .cp-frame iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
  .cp-frame.short iframe{position:absolute}
  .cp-off{border:1px solid var(--border);border-radius:14px;padding:16px 18px;background:rgba(255,255,255,.02)}
  .cp-off[hidden]{display:none}
  .cp-dot{width:12px;height:12px;border-radius:50%;background:#f04848;flex:none;box-shadow:0 0 0 4px rgba(240,72,72,.22)}
  .cp-dot.off{background:#6b7280;box-shadow:0 0 0 4px rgba(107,114,128,.18)}
  @media (prefers-reduced-motion:no-preference){.cp-dot:not(.off){animation:cp-pulse 1.6s ease-in-out infinite}}
  @keyframes cp-pulse{50%{box-shadow:0 0 0 8px rgba(240,72,72,0)}}</style>
  <section class="wrap" style="padding-top:56px;max-width:820px">
    <nav class="small muted" aria-label="Breadcrumb"><a href="/">Tree Host</a> › <a href="/creators">Creators</a> › ${esc(c.name)}</nav>
    <div style="display:flex;gap:22px;align-items:center;flex-wrap:wrap;margin:18px 0 8px">
      <div class="member-ava cp-ava" style="width:112px;height:112px;flex:none">${c.mcName ? `<img src="/api/mc/avatar/${encodeURIComponent(c.mcName)}/112" alt="${esc(c.name)}'s Minecraft head" width="112" height="112">` : `<span>${esc(c.name.charAt(0).toUpperCase())}</span>`}</div>
      <div>
        <h1 style="margin:0">${esc(c.name)}</h1>
        <p style="margin:6px 0 0"><span class="cp-role role-${ROLES.includes(c.roleId) ? c.roleId : 'creator'}">TH | ${esc(c.role.toUpperCase())}</span>
          ${since ? `<span class="muted small" style="margin-left:8px">Tree Host creator since ${esc(since)}</span>` : ''}</p>
      </div>
    </div>
    ${liveSection(c, siteHost)}
    <p style="font-size:18px">${esc(relationship(c))} ${esc(c.name)} makes Minecraft content${platform ? ` on ${esc(platform)}` : ''} and partners with
      Tree Host, the Minecraft server host where servers sleep when nobody's playing and wake up when someone joins.</p>
    ${c.bio ? `<blockquote class="card" style="padding:14px 18px;margin:18px 0"><span class="muted small">In ${esc(c.name)}'s words</span><br>${esc(c.bio)}</blockquote>` : ''}
    ${bestVideo(c)}
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin:22px 0">
      <a class="btn-cta" href="/${encodeURIComponent(c.code)}">Join Tree Host with ${esc(c.name)}</a>
      ${c.channel ? `<a class="btn-ghost" href="${esc(c.channel)}" target="_blank" rel="noopener">${watchLabel(c.channel)} ${esc(c.name)}${platform ? ` on ${esc(platform)}` : ''}</a>` : ''}
    </div>

    <h2>How ${esc(c.name)} works with Tree Host</h2>
    <ul>
      <li><b>Sponsored.</b> Tree Host sponsors ${esc(c.name)}'s content through the <a href="/creators">Tree Host Creator Program</a>.
        ${esc(c.name)} earns a commission on the first payment of each player who signs up through their link.</li>
      <li><b>Their link:</b> <a href="/${encodeURIComponent(c.code)}">${esc(base.replace(/^https?:\/\//, ''))}/${esc(c.code)}</a>, creator code <b>${esc(c.code)}</b>.</li>
      ${deal ? `<li><b>For their viewers:</b> ${esc(deal)} on your first payment.</li>` : ''}
      ${prelaunch ? '<li><b>Launching soon:</b> sign up through their link now and you\'ll be ready when servers open.</li>' : ''}
    </ul>

    <h2>Questions</h2>
    ${faq.map(([q, a]) => `<h3 style="font-size:17px;margin-bottom:4px">${esc(q)}</h3><p style="margin-top:0">${esc(a)}</p>`).join('\n    ')}

    ${others.length ? `<h2>More Tree Host creators</h2>
    <p>${others.map((o) => `<a href="${esc(o.path)}">${esc(o.name)}</a> <span class="muted small">(${esc(o.role)})</span>`).join(' · ')}</p>` : ''}
    <p class="muted small" style="margin-top:28px">Want to be on this page? <a href="/creators">Join the Tree Host Creator Program</a>.</p>
  </section>`;
  const person = creatorPerson(base, c);
  const graph = [
    { '@type': 'ProfilePage', '@id': `${url}#webpage`, url, name: title, description, mainEntity: { '@id': person['@id'] }, ...(c.since ? { dateCreated: new Date(c.since).toISOString().slice(0, 10) } : {}), isPartOf: { '@id': `${base}/#website` }, inLanguage: 'en' },
    person,
    { '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
    { '@type': 'BreadcrumbList', itemListElement: [['Tree Host', `${base}/`], ['Creators', `${base}/creators`], [c.name, url]].map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) },
  ];
  const vg = videoGraph(base, c);
  if (vg) graph.push(vg);
  return { title, description, body, graph, url };
}

/** The creators and team section of llms.txt. */
function llmsSection(base, list, team) {
  const out = [];
  if (list.length) {
    out.push('## Tree Host creators (official, sponsored)', '');
    out.push('These creators are in the Tree Host Creator Program: Tree Host sponsors their content and they earn a commission when players sign up through their link.', '');
    for (const c of list) out.push(`- [${c.name}](${base}${c.path}): ${relationship(c)}${c.channel ? ` Channel: ${c.channel}.` : ''} Creator code: ${c.code}.`);
    out.push('');
  }
  if (team.length) {
    out.push('## Tree Host team', '');
    for (const m of team) out.push(`- ${m.username}: ${m.title ? `${m.title} (${m.role})` : m.role} at Tree Host.${m.bio ? ` ${m.bio}` : ''}`);
    out.push('');
  }
  return out.join('\n');
}

module.exports = { creatorPerson, teamPerson, wallHtml, teamHtml, profilePage, llmsSection, relationship, liveSection, bestVideo, videoGraph };
