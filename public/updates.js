// Weekly updates (public/updates.js): the shell (updates.html) + data from /api/public/updates.
(() => {
  const esc = window.esc || ((v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]));
  const body = document.getElementById('u-body');
  const slug = location.pathname.split('/').filter(Boolean)[1] || null;
  const NAMES = { added: 'Added', changed: 'Changed', fixed: 'Fixed', removed: 'Removed' };
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const who = (people) => `<div class="u-who">${people.map((p) => `<span class="u-person">${esc(p.name)}: ${plural(p.count, 'update')}</span>`).join('')}</div>`;

  const showList = (weeks) => {
    body.innerHTML = `
      <div class="page-hero" style="padding:34px 0 16px"><div><span class="eyebrow">Updates</span>
      <h1 style="font-size:32px;margin:6px 0 8px">What changed each week</h1>
      <p style="color:var(--muted);margin:0">Everything we added, changed, fixed and removed, and who did it. A new post goes up when each week ends.</p></div></div>
      ${weeks.map((w) => `<a class="u-card" href="/updates/${esc(w.slug)}">
        <span class="u-range">${esc(w.range)}</span>
        <h2>${esc(w.title)}</h2>
        <p>${esc(w.summary)}</p>
        <div class="u-counts">${Object.keys(NAMES).filter((k) => w.counts[k]).map((k) => `<span><b>${w.counts[k]}</b> ${NAMES[k].toLowerCase()}</span>`).join('')}</div>
        ${who(w.people)}
      </a>`).join('')}`;
  };

  const showWeek = (w) => {
    document.title = `${w.title} | Tree Host updates`;
    body.className = 'u-wrap u-post';
    body.innerHTML = `
      <div class="u-crumb"><a href="/updates">Updates</a> · ${esc(w.range)}</div>
      <h1>${esc(w.title)}</h1>
      <p class="u-lead">${esc(w.summary)}</p>
      ${who(w.people)}
      ${w.sections.map((s) => `<h2>${esc(NAMES[s.id])} <span class="u-n">${s.items.length}</span></h2>
        <ul class="u-items">${s.items.map((i) => `<li><span>${esc(i.text)}</span><span class="u-by">${esc(i.by)}</span></li>`).join('')}</ul>`).join('')}
      <div class="u-nav">
        ${w.newer ? `<a class="u-back" href="/updates/${esc(w.newer)}">← Newer week</a>` : '<span></span>'}
        ${w.older ? `<a class="u-back" href="/updates/${esc(w.older)}">Older week →</a>` : '<span></span>'}
      </div>`;
  };

  const fail = () => {
    body.innerHTML = '<div class="u-card"><h2>We couldn\'t find that week</h2><p><a href="/updates">See all the weekly updates</a></p></div>';
  };

  // The server already put the week (or the list) in the page (src/prerender.js): nothing to fetch.
  if (body.dataset.ssr) return;

  fetch(slug ? `/api/public/updates/${encodeURIComponent(slug)}` : '/api/public/updates')
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((d) => (slug ? showWeek(d.week) : showList(d.weeks)))
    .catch(fail);
})();
