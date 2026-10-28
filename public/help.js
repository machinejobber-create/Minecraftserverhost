'use strict';
// Tree Host Help: renders the Markdown guides in public/docs with search, an "On this page" menu,
// callouts (> **Tip:** / **Note:** / **Important:** / **Warning:**), copyable code and previous/next links.
// At /staff-docs the same page shows the staff guides instead, loaded from a staff-only API (never public files).

const STAFF = location.pathname.replace(/\/$/, '') === '/staff-docs';
const PUBLIC_DOCS = [
  { id: 'getting-started', title: 'Getting started', icon: '' + ic('hand') + '', group: 'Start here' },
  { id: 'servers', title: 'Your server', icon: '' + ic('blocks') + '', group: 'Using Tree Host' },
  { id: 'fabric-mods', title: 'Fabric and mods', icon: '' + ic('blocks') + '', group: 'Using Tree Host' },
  { id: 'forge-neoforge', title: 'Forge or NeoForge?', icon: '' + ic('blocks') + '', group: 'Using Tree Host' },
  { id: 'curseforge-modpacks', title: 'Install a modpack', icon: '' + ic('box') + '', group: 'Using Tree Host' },
  { id: 'sftp', title: 'Connect with FileZilla (SFTP)', icon: '' + ic('folder') + '', group: 'Using Tree Host' },
  { id: 'link-discord', title: 'Link your Discord', icon: '' + ic('users') + '', group: 'Using Tree Host' },
  { id: 'velocity-network', title: 'Set up a Velocity network', icon: '' + ic('blocks') + '', group: 'Using Tree Host' },
  { id: 'billing', title: 'Billing', icon: '' + ic('card') + '', group: 'Using Tree Host' },
  { id: 'troubleshooting', title: 'Troubleshooting', icon: '' + ic('lifebuoy') + '', group: 'Help' },
];
let DOCS = STAFF ? [] : PUBLIC_DOCS; // staff: filled from /api/staff/docs (only the guides your role may read)

// Define $ helper if not already defined (for standalone help.html page)
if (typeof $ === 'undefined') {
  const $ = (sel, el = document) => el.querySelector(sel);
  window.$ = $;
}
if (typeof $$ === 'undefined') {
  window.$$ = (sel, el = document) => [...el.querySelectorAll(sel)];
}
// The Markdown renderer lives in markdown.js (loaded first), shared with the server.
const { render, escHtml, slugify } = window.TreeHostMarkdown;
// Where a guide lives: its own address on the public help (/help/<id>), ?doc=<id> in the staff docs.
const docHref = (id) => (STAFF ? `?doc=${id}` : `/help/${id}`);

// ---------- loading ----------

const cache = new Map();
async function loadDoc(id) {
  if (!cache.has(id)) {
    cache.set(
      id,
      STAFF
        ? fetch(`/api/staff/docs/${encodeURIComponent(id)}`, { cache: 'no-cache' }).then(async (r) => {
            if (!r.ok) throw new Error(r.statusText);
            return (await r.json()).markdown;
          })
        : fetch(`/docs/${id}.md`, { cache: 'no-cache' }).then((r) => {
            if (!r.ok) throw new Error(r.statusText);
            return r.text();
          }),
    );
  }
  return cache.get(id);
}

function currentId() {
  const m = /^\/help\/([\w-]+)$/.exec(location.pathname);
  const id = m ? m[1] : new URLSearchParams(location.search).get('doc');
  return DOCS.some((d) => d.id === id) ? id : DOCS[0].id;
}

// ---------- navigation ----------

/**
 * The guides, in order, one heading per group.
 *
 * This used to start a new heading whenever the group changed from the item BEFORE it, so a list
 * that went Start here / Your role / Start here printed "START HERE" twice with two guides stranded
 * under the second one. Grouping by adjacency only works if the list is already sorted by group,
 * which is a thing nobody can see from the list itself and nobody remembered.
 *
 * Now the items are collected per group and each group is printed once, in GROUP_ORDER. A guide in a
 * group nobody listed still appears, at the end, rather than vanishing.
 */
const GROUP_ORDER = ['Start here', 'Your role', 'Support', 'Technical', 'Business', 'Using Tree Host', 'Help'];

function groupedDocs() {
  const by = new Map();
  for (const d of DOCS) {
    if (!by.has(d.group)) by.set(d.group, []);
    by.get(d.group).push(d);
  }
  const known = GROUP_ORDER.filter((g) => by.has(g));
  const rest = [...by.keys()].filter((g) => !GROUP_ORDER.includes(g));
  return [...known, ...rest].map((g) => [g, by.get(g)]);
}

/** The guides in the order the sidebar shows them, which is what previous/next should follow too. */
const docOrder = () => groupedDocs().flatMap(([, items]) => items);

function renderNav(active) {
  $('#nav-links').innerHTML = groupedDocs().map(([group, items]) => `<div class="nav-section">
      <div class="nav-group">${escHtml(group)}<span class="nav-count">${items.length}</span></div>
      ${items.map((d) => `<a class="doc ${d.id === active ? 'active' : ''}" href="${docHref(d.id)}"><span class="ico">${d.icon}</span>${escHtml(d.title)}</a>`).join('')}
    </div>`).join('');
}

function renderPager(active) {
  const order = docOrder();
  const i = order.findIndex((d) => d.id === active);
  const prev = order[i - 1];
  const next = order[i + 1];
  $('#pager').innerHTML =
    (prev ? `<a class="prev" href="${docHref(prev.id)}"><div class="p-label">← Previous</div><div class="p-title">${prev.icon} ${prev.title}</div></a>` : '') +
    (next ? `<a class="next" href="${docHref(next.id)}"><div class="p-label">Next →</div><div class="p-title">${next.icon} ${next.title}</div></a>` : '');
}

function renderToc() {
  const heads = [...document.querySelectorAll('#doc h2')];
  const toc = $('#toc');
  if (heads.length < 2) {
    toc.innerHTML = '';
    return;
  }
  toc.innerHTML =
    '<div class="toc-title">On this page</div>' +
    heads.map((h) => `<a href="#${h.id}" data-for="${h.id}">${h.firstChild.textContent}</a>`).join('');
  const links = [...toc.querySelectorAll('a')];
  const spy = () => {
    let current = heads[0];
    for (const h of heads) if (h.getBoundingClientRect().top < 120) current = h;
    links.forEach((a) => a.classList.toggle('on', a.dataset.for === current.id));
  };
  window.onscroll = spy;
  spy();
}

async function show() {
  const id = currentId();
  const meta = DOCS.find((d) => d.id === id);
  renderNav(id);
  renderPager(id);
  const el = $('#doc');
  try {
    el.innerHTML = render(await loadDoc(id), { docHref });
  } catch (e) {
    el.textContent = `Could not load this guide: ${e.message}`;
    return;
  }
  // The first paragraph under the title is the page's intro.
  const h1 = el.querySelector('h1');
  if (h1 && h1.nextElementSibling && h1.nextElementSibling.tagName === 'P') h1.nextElementSibling.classList.add('lead');
  el.querySelectorAll('.copy-btn').forEach((b) =>
    b.addEventListener('click', () => {
      navigator.clipboard.writeText(b.nextElementSibling.textContent).then(() => {
        b.textContent = 'Copied!';
        setTimeout(() => (b.textContent = 'Copy'), 1500);
      });
    }),
  );
  // A guide the server already put in the page keeps the server's (search) title.
  if (el.dataset.ssr !== id) document.title = `${meta.title} · Tree Host ${STAFF ? 'Staff Docs' : 'Help'}`;
  renderToc();
  buildFilter(el);
  if (location.hash) {
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target) target.scrollIntoView();
  } else window.scrollTo(0, 0);
}

// ---------- situation filter ----------

/**
 * A filter bar for a guide written as a list of situations.
 *
 * It appears only on a guide that is shaped for it: an h3 whose first line is nothing but inline
 * code, like `Access` `Support` `Now`. Those become the tags. Any other guide is left alone, so
 * this is a convention a doc opts into by being written that way rather than a list of ids here
 * that somebody has to remember to update.
 *
 * The site-wide search already finds a word across every guide. This is the other question - "show
 * me only the things I can actually do, about billing, that are urgent" - which search cannot
 * answer because it has nothing to narrow by.
 */
function buildFilter(el) {
  const existing = $('#sit-filter');
  if (existing) existing.remove();

  // Group each h3 with everything under it, and read the tag line.
  const items = [];
  for (const h of el.querySelectorAll('h3')) {
    const first = h.nextElementSibling;
    if (!first || first.tagName !== 'P') continue;
    const codes = [...first.querySelectorAll('code')];
    if (!codes.length || first.textContent.trim() !== codes.map((c) => c.textContent).join(' ').trim()) continue;
    const nodes = [h];
    for (let n = h.nextElementSibling; n && n.tagName !== 'H3' && n.tagName !== 'H2'; n = n.nextElementSibling) nodes.push(n);
    items.push({ h, nodes, tags: codes.map((c) => c.textContent.trim()), text: nodes.map((n) => n.textContent).join(' ').toLowerCase() });
  }
  if (items.length < 3) return;

  // Keep the order they appear in the guide, not alphabetical: About reads as a list of topics,
  // When reads worst-first, and both are more useful that way round.
  const seen = (i) => [...new Set(items.flatMap((x) => x.tags[i] ? [x.tags[i]] : []))];
  const abouts = seen(0);
  const whos = seen(1);
  const whens = seen(2);

  const bar = document.createElement('div');
  bar.id = 'sit-filter';
  bar.className = 'sit-filter';
  bar.innerHTML = `
    <input type="search" id="sit-q" placeholder="What is the request about?" autocomplete="off">
    <div class="sit-chips">
      ${abouts.map((t) => `<button type="button" class="sit-chip" data-k="about" data-v="${t}">${t}</button>`).join('')}
    </div>
    <div class="sit-chips">
      ${whos.map((t) => `<button type="button" class="sit-chip who" data-k="who" data-v="${t}">${t}</button>`).join('')}
      ${whens.map((t) => `<button type="button" class="sit-chip when-${t.toLowerCase()}" data-k="when" data-v="${t}">${t}</button>`).join('')}
    </div>
    <div class="sit-count small muted"></div>`;

  // Above the first situation, under the guide's own introduction.
  items[0].h.parentNode.insertBefore(bar, items[0].h);

  const picked = { about: new Set(), who: new Set(), when: new Set() };
  const count = $('.sit-count', bar);

  const apply = () => {
    const term = $('#sit-q', bar).value.trim().toLowerCase();
    let shown = 0;
    for (const it of items) {
      const ok = (!term || it.text.includes(term))
        && (!picked.about.size || picked.about.has(it.tags[0]))
        && (!picked.who.size || picked.who.has(it.tags[1]))
        && (!picked.when.size || picked.when.has(it.tags[2]));
      for (const n of it.nodes) n.classList.toggle('sit-hidden', !ok);
      if (ok) shown++;
    }
    // A section heading whose situations have all gone hides too, so the page does not end up a
    // list of empty headings with nothing under them.
    for (const h2 of el.querySelectorAll('h2')) {
      const mine = items.filter((it) => {
        for (let n = it.h.previousElementSibling; n; n = n.previousElementSibling) {
          if (n.tagName === 'H2') return n === h2;
        }
        return false;
      });
      if (mine.length) h2.classList.toggle('sit-hidden', mine.every((it) => it.h.classList.contains('sit-hidden')));
    }
    // Keep the contents list honest: a section filtered off the page should not still be listed
    // down the side as somewhere you can jump to.
    for (const a of $$('#toc a')) {
      const h2 = document.getElementById(a.dataset.for);
      a.classList.toggle('sit-hidden', !!(h2 && h2.classList.contains('sit-hidden')));
    }
    const any = picked.about.size || picked.who.size || picked.when.size || term;
    count.textContent = !any ? `${items.length} situations`
      : shown ? `${shown} of ${items.length}`
      : 'Nothing matches that — try fewer filters, or search every guide at the top of the page.';
  };

  $('#sit-q', bar).addEventListener('input', apply);
  $$('.sit-chip', bar).forEach((b) => b.addEventListener('click', () => {
    const set = picked[b.dataset.k];
    if (set.has(b.dataset.v)) set.delete(b.dataset.v);
    else set.add(b.dataset.v);
    b.classList.toggle('on', set.has(b.dataset.v));
    apply();
  }));
  apply();
}

// ---------- search ----------

async function buildIndex() {
  const entries = [];
  for (const d of DOCS) {
    let md;
    try {
      md = await loadDoc(d.id);
    } catch {
      continue;
    }
    let anchor = '';
    let heading = d.title;
    for (const raw of md.split('\n')) {
      const h = /^(#{1,4}) (.*)$/.exec(raw);
      if (h) {
        heading = h[2];
        anchor = h[1].length > 1 ? slugify(h[2]) : '';
        entries.push({ doc: d, anchor, heading, text: h[2] });
        continue;
      }
      const text = raw
        .replace(/^[>\s|*-]+|\|/g, ' ')
        .replace(/^\d+\.\s/, '')
        .replace(/[`*]/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .trim();
      if (text.length > 3 && !/^:?-+:?$/.test(text)) entries.push({ doc: d, anchor, heading, text });
    }
  }
  return entries;
}

let indexPromise = null;
function setupSearch() {
  const q = $('#q');
  const box = $('#results');
  q.addEventListener('input', async () => {
    const term = q.value.trim().toLowerCase();
    if (term.length < 2) {
      box.classList.remove('show');
      box.innerHTML = '';
      return;
    }
    indexPromise = indexPromise || buildIndex();
    const index = await indexPromise;
    const seen = new Set();
    const hits = [];
    for (const e of index) {
      if (!e.text.toLowerCase().includes(term)) continue;
      const key = `${e.doc.id}#${e.anchor}#${e.text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push(e);
      if (hits.length >= 12) break;
    }
    const mark = (t) => {
      const i = t.toLowerCase().indexOf(term);
      const start = Math.max(0, i - 40);
      const snippet = (start ? '…' : '') + t.slice(start, i + term.length + 60) + (i + term.length + 60 < t.length ? '…' : '');
      return escHtml(snippet).replace(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), (m) => `<mark>${m}</mark>`);
    };
    box.classList.add('show');
    box.innerHTML = hits.length
      ? hits
          .map(
            (h) => `<a href="${docHref(h.doc.id)}${h.anchor ? `#${h.anchor}` : ''}"><span class="r-doc">${h.doc.icon} ${escHtml(h.doc.title)}${
              h.heading !== h.doc.title ? ` › ${escHtml(h.heading.replace(/[`*]/g, ''))}` : ''
            }</span><span class="r-text">${mark(h.text)}</span></a>`,
          )
          .join('')
      : '<div class="none">No matches.</div>';
  });
}

async function start() {
  if (STAFF) {
    document.title = 'Tree Host Staff Docs';
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex, nofollow';
    document.head.appendChild(robots);
    $('.brand-sub').textContent = 'Staff docs';
    $('#q').placeholder = 'Search the staff guides…';
    const back = $('.back');
    back.href = '/admin';
    back.textContent = '← Back to the Staff Console';
    const r = await fetch('/api/staff/docs', { cache: 'no-cache' }).catch(() => null);
    if (!r || !r.ok) {
      $('#nav-links').innerHTML = '';
      $('.search').classList.add('hidden');
      back.href = '/dashboard';
      back.textContent = '← Back to the dashboard';
      $('#doc').innerHTML = `<h1>Staff only</h1><p class="lead">These guides are for the Tree Host team. Sign in with your staff
        account, then open them from the Staff Console.</p><p><a class="btn primary" href="/dashboard">Sign in</a>
        <a class="btn" href="/help.html">Customer help &amp; guides</a></p>`;
      return;
    }
    DOCS = (await r.json()).docs.map((d) => ({ ...d, icon: typeof ic === 'function' ? ic(d.icon) : '' }));
  }
  setupSearch();
  show();
}
start();
