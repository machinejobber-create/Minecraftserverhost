// Blog renderer (public/blog.js): the shell (blog.html) + data from /api/public/blog.
// The post body arrives pre-escaped as blocks; this file only wraps them in HTML.
(() => {
  const esc = window.esc || ((v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]));
  const seg = location.pathname.split('/').filter(Boolean); // /blog or /blog/<slug>
  const slug = seg[1] || null;
  const url = slug ? `/api/public/blog/${encodeURIComponent(slug)}` : '/api/public/blog';

  const block = (b) => {
    if (b.h2) return `<h2>${esc(b.h2)}</h2>`;
    if (b.p) return `<p>${b.p}</p>`; // already escaped server-side
    if (b.list) return `<ul>${b.list.map((li) => `<li>${li}</li>`).join('')}</ul>`;
    if (b.table) return `<table><thead><tr>${b.table.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${b.table.rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    if (b.cta) return `<div class="b-cta"><p>${b.cta.text}</p><div class="row"><a class="b-primary" href="/pricing">${esc(b.cta.primary)}</a><a class="b-demo" href="/servers" target="_blank" rel="noopener">${esc(b.cta.demo)}</a></div></div>`;
    return '';
  };

  const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

  // The server already put the post (or the list) in the page (src/prerender.js): nothing to fetch.
  if (document.getElementById('b-body').dataset.ssr) return;

  fetch(url)
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((d) => {
      if (slug && d.post) {
        const p = d.post;
        document.title = `${p.title} | Tree Host`;
        const desc = document.querySelector('meta[name=description]');
        if (desc) desc.content = p.description;
        document.getElementById('b-body').className = 'b-post';
        document.getElementById('b-body').innerHTML = `
          <div class="b-crumb"><a href="/blog">Blog</a> · ${esc(p.title)}</div>
          <span class="b-pill">Tree Host</span>
          <h1>${esc(p.title)}</h1>
          <div class="b-meta">Updated ${fmtDate(p.updated)}</div>
          ${p.body.map(block).join('')}
          <a class="b-back" href="/blog">← More guides</a>`;
      } else if (!slug && d.posts) {
        document.getElementById('b-body').innerHTML = `
          <div class="page-hero" style="padding:34px 0 10px"><div><span class="eyebrow">Blog</span>
          <h1 style="font-size:32px;margin:6px 0 8px">Guides for Minecraft server owners</h1>
          <p style="color:var(--muted);margin:0">RAM sizing, hosting comparisons and the setups that work. Written by the people running Tree Host.</p></div></div>
          <div class="b-strip"><span><b>Written by the team running the hosting.</b> Every guide ends with what it costs and how pre-launch payments are protected.</span></div>
          ${d.posts.map((p) => `<a class="b-card" href="/blog/${esc(p.slug)}">
            <h2>${esc(p.title)}</h2><p>${esc(p.description)}</p>
            <div class="b-meta">Updated ${fmtDate(p.updated)}</div></a>`).join('')}`;
      } else {
        document.getElementById('b-body').innerHTML = '<p class="loading">Not found.</p>';
      }
    })
    .catch(() => {
      document.getElementById('b-body').innerHTML = '<p class="loading">Could not load the blog right now.</p>';
    });
})();
