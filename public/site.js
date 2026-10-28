'use strict';
// Tree Host website: one header and footer for every public page, live plans, contact details and the animations.
(() => {
  /** Mobile menu button: opens the nav panel and keeps aria-expanded in step (the icon turns into an X). */
  function toggleNav() {
    const open = document.getElementById('nav-links').classList.toggle('open');
    document.getElementById('nav-toggle').setAttribute('aria-expanded', String(open));
  }
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  window.esc = esc;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const page = document.body.dataset.page || '';

  // ---------- shared animation helpers ----------
  // countUp: 0 → value with an ease-out over ~1.2s, gated on the element actually being
  // in view (the social strip on the homepage, the traction numbers on /investors, the
  // donate figures). Under reduced motion it jumps straight to the final value.
  // Pages without site.js helpers fall back to instant text (see donate.html).
  const easeOut = (p) => 1 - Math.pow(1 - p, 3);
  const countUp = (el, to, fmt = (v) => String(v), dur = 1200) => {
    const done = () => { el.textContent = fmt(to); };
    if (reduceMotion || !Number.isFinite(to)) return done();
    const run = () => {
      const t0 = performance.now();
      const tick = (t) => {
        const p = Math.min(1, (t - t0) / dur);
        el.textContent = fmt(p < 1 ? Math.round(to * easeOut(p)) : to);
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    if ('IntersectionObserver' in window) {
      const cio = new IntersectionObserver((es, o) => {
        if (es.some((e) => e.isIntersecting)) { o.disconnect(); run(); }
      }, { threshold: 0.4 });
      cio.observe(el);
    } else run();
  };
  window.TH_COUNT_UP = countUp;
  // TH_REVEAL_BAR: run set() the first time the bar scrolls into view (donate page's
  // founding progress bar animates when seen, not on load). Reduced motion: immediate.
  window.TH_REVEAL_BAR = (el, set) => {
    if (reduceMotion || !('IntersectionObserver' in window)) return set();
    const bio = new IntersectionObserver((es, o) => {
      if (es.some((e) => e.isIntersecting)) { o.disconnect(); requestAnimationFrame(set); }
    }, { threshold: 0.4 });
    bio.observe(el);
  };
  // stagger: index-based transition-delay for reveal siblings in a grid (capped at
  // 420ms), cleared again once the element has revealed so hover transforms stay snappy.
  const stagger = (els) => {
    if (!io) return;
    [...els].forEach((el, i) => {
      el.style.transitionDelay = `${Math.min(i * 70, 420)}ms`;
      el.addEventListener('transitionend', () => { el.style.transitionDelay = ''; }, { once: true });
    });
  };

  // ---------- header & footer ----------

  const NAV = [
    ['features', '/features', 'Features'],
    ['why', '/why', 'Why Tree Host'],
    ['pricing', '/pricing', 'Pricing'],
    ['creators', '/creators', 'Creators'],
    ['support', '/support', 'Support'],
  ];
  // Secondary pages, tucked into a "More" dropdown so the header stays scannable
  // (donate additionally keeps a visible ghost button in nav-actions).
  const NAV_MORE = [
    ['waitlist', '/waitlist', 'Waitlist'],
    ['servers', '/servers', 'Servers'],
    ['blog', '/blog', 'Blog'],
    ['updates', '/updates', 'Updates'],
    ['status', '/status', 'Status'],
    ['roadmap', '/roadmap', 'Roadmap'],
    ['about', '/about', 'About'],
    ['jobs', '/jobs', 'Work with us'],
    ['investors', '/investors', 'Invest'],
    ['founding-lifetime', '/founding-lifetime', 'Founding Lifetime'],
    ['contribute', '/contribute', 'Contribute'],
    ['advertise', '/advertise.html', 'Advertise'],
    ['customer-protection', '/customer-protection', 'Customer Protection'],
  ];
  const navMoreHtml = (cls) => `
    <div class="nav-more ${cls}">
      <button class="nav-more-btn" type="button" aria-haspopup="true" aria-expanded="false">More <span class="nav-caret">▾</span></button>
      <div class="nav-more-menu">
        ${NAV_MORE.map(([id, href, label]) => `<a href="${href}" class="${page === id ? 'active' : ''}">${label}</a>`).join('')}
      </div>
    </div>`;
  const header = document.getElementById('site-header');
  if (header) {
    header.className = 'site-header';
    header.innerHTML = `
      <div class="wrap nav">
        <a href="/" class="nav-brand"><img src="/brand/tree-host-icon.svg" alt="">Tree Host</a>
        <nav class="nav-links" id="nav-links">
          ${NAV.map(([id, href, label]) => `<a href="${href}" class="${page === id ? 'active' : ''}">${label}</a>`).join('')}
          ${navMoreHtml('')}
        </nav>
        <div class="nav-actions" id="nav-actions">
          <a href="/dashboard" class="btn-ghost btn-sm hide-sm">Sign in</a>
          <a href="/founding-lifetime" class="btn-ghost btn-sm hide-sm nav-donate">Founding Lifetime</a>
          <a href="/dashboard?signup" class="btn-cta btn-sm">Get started</a>
          <button class="nav-toggle" id="nav-toggle" aria-label="Menu" aria-expanded="false" aria-controls="nav-links"></button>
        </div>
      </div>`;
    // More dropdown: click to open (hover alone is hostile on touch), close on outside
    // click and on Escape. Works the same on desktop and inside the mobile panel.
    header.querySelectorAll('.nav-more').forEach((wrap) => {
      const btn = wrap.querySelector('.nav-more-btn');
      const setOpen = (open) => {
        wrap.classList.toggle('open', open);
        btn.setAttribute('aria-expanded', String(open));
      };
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        setOpen(!wrap.classList.contains('open'));
      });
      document.addEventListener('click', () => setOpen(false));
      wrap.addEventListener('keydown', (e) => e.key === 'Escape' && setOpen(false));
    });
    document.getElementById('nav-toggle').addEventListener('click', toggleNav);
    const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 10);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // Site-wide customer-protection announcement. It is informational, dismissible for this browser
  // session, and links to the public policy, case lookup, appeals and transparency report.
  if (!document.getElementById('treehost-protection-announcement')) {
    let dismissed = false;
    try { dismissed = sessionStorage.getItem('th-protection-announcement-dismissed') === '1'; } catch {}
    if (!dismissed) {
      const notice = document.createElement('aside');
      notice.id = 'treehost-protection-announcement';
      notice.className = 'protection-announcement';
      notice.setAttribute('aria-label', 'Tree Host customer protection announcement');
      notice.innerHTML = '<div class="protection-announcement-inner"><span class="protection-announcement-icon" aria-hidden="true">🛡️</span><div><b>Our customer protection commitment is live</b><span>Independent review of outside requests, customer privacy, human appeals and public transparency.</span></div><a href="/customer-protection">Read the commitment →</a><button type="button" aria-label="Dismiss announcement">×</button></div>';
      const headerEl = document.getElementById('site-header');
      if (headerEl) headerEl.insertAdjacentElement('afterend', notice);
      else document.body.prepend(notice);
      notice.querySelector('button').addEventListener('click', () => {
        try { sessionStorage.setItem('th-protection-announcement-dismissed', '1'); } catch {}
        notice.remove();
      });
    }
  }

  // Sponsored ads: rotate all currently active campaigns every 10 seconds.
  // Every click gets an explicit external-destination warning before leaving Tree Host.
  if (page !== 'advertise' && header) {
    const warnLeaving = (destination, onContinue) => {
      const url = String(destination || '');
      if (!url) return;
      let dialog = document.getElementById('treehost-ad-exit-dialog');
      if (!dialog) {
        dialog = document.createElement('dialog');
        dialog.id = 'treehost-ad-exit-dialog';
        dialog.style.cssText = 'max-width:min(520px,calc(100vw - 32px));width:100%;padding:0;border:1px solid var(--line);border-radius:18px;background:var(--panel);color:var(--text);box-shadow:0 24px 80px #0009';
        const inner = document.createElement('div');
        inner.style.cssText = 'padding:24px';
        const heading = document.createElement('h2');
        heading.textContent = 'You are leaving Tree Host';
        heading.style.cssText = 'margin:0 0 10px;font-size:21px';
        const copy = document.createElement('p');
        copy.textContent = 'This link will take you to an external website that is not operated by Tree Host.';
        copy.style.cssText = 'margin:0 0 12px;color:var(--muted);line-height:1.55';
        const destinationText = document.createElement('p');
        destinationText.id = 'treehost-ad-exit-destination';
        destinationText.style.cssText = 'margin:0 0 20px;padding:11px 12px;border:1px solid var(--line);border-radius:10px;overflow-wrap:anywhere;font-size:13px';
        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;justify-content:flex-end;gap:9px;flex-wrap:wrap';
        const stay = document.createElement('button');
        stay.type = 'button'; stay.textContent = 'Stay on Tree Host';
        stay.style.cssText = 'padding:10px 14px;border:1px solid var(--line);border-radius:9px;background:transparent;color:var(--text);font-weight:700;cursor:pointer';
        stay.addEventListener('click', () => dialog.close());
        const go = document.createElement('button');
        go.type = 'button'; go.id = 'treehost-ad-exit-continue'; go.textContent = 'Continue to website';
        go.style.cssText = 'padding:10px 14px;border:0;border-radius:9px;background:var(--accent);color:#07120b;font-weight:800;cursor:pointer';
        go.addEventListener('click', () => {
          const target = dialog.dataset.destination;
          dialog.close();
          if (target) { if (typeof dialog._onContinue === 'function') dialog._onContinue(); window.open(target, '_blank', 'noopener,noreferrer'); }
        });
        actions.append(stay, go);
        inner.append(heading, copy, destinationText, actions);
        dialog.append(inner);
        document.body.append(dialog);
      }
      dialog.dataset.destination = url;
      dialog._onContinue = onContinue;
      const label = dialog.querySelector('#treehost-ad-exit-destination');
      if (label) label.textContent = url;
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else if (window.confirm('You are leaving Tree Host and going to ' + url + '. This external site is not operated by Tree Host. Continue?')) { if (typeof dialog._onContinue === 'function') dialog._onContinue(); window.open(url, '_blank', 'noopener,noreferrer'); }
    };
    fetch('/api/ads/placements').then(r => r.ok ? r.json() : null).then(data => {
      const ads = data && Array.isArray(data.ads) ? data.ads : [];
      if (!ads.length) return;
      const slot = document.createElement('aside');
      slot.setAttribute('aria-label', 'Sponsored advertisements');
      slot.style.cssText = 'max-width:1080px;margin:14px auto;padding:0 22px';
      const render = (index) => {
        const ad = ads[index % ads.length];
        slot.replaceChildren();
        const link = document.createElement('a');
        link.href = ad.destination || '#';
        link.target = '_blank';
        link.rel = 'sponsored noopener noreferrer';
        link.addEventListener('click', (event) => { event.preventDefault(); warnLeaving(ad.destination, () => { fetch('/api/ads/'+encodeURIComponent(ad.id)+'/event',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'click'})}).catch(()=>{}); }); });
        link.style.cssText = 'position:relative;display:grid;grid-template-columns:minmax(90px,26%) minmax(0,1fr) auto;align-items:center;gap:16px;padding:14px 16px;border:1px solid var(--line);border-radius:16px;background:linear-gradient(115deg,var(--panel),color-mix(in srgb,var(--panel) 86%,var(--accent) 14%));text-decoration:none;color:var(--text);overflow:hidden;box-shadow:0 8px 26px #00000012';
        const top = document.createElement('span');
        top.textContent = 'SPONSORED';
        top.style.cssText = 'position:absolute;z-index:1;align-self:start;justify-self:start;margin:7px 0 0 7px;padding:5px 8px;border-radius:999px;background:#101813dd;color:#d8f6e2;font-size:9px;font-weight:900;letter-spacing:1.1px';
        link.append(top);
        if (ad.creativeUrl) {
          const img = document.createElement('img');
          img.src = ad.creativeUrl; img.alt = 'Sponsored advertisement'; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
          img.style.cssText = ad.imageOnly ? 'display:block;width:100%;height:78px;object-fit:cover;border-radius:10px;background:var(--bg);box-shadow:0 3px 12px #0002' : 'width:84px;height:60px;object-fit:cover;border-radius:8px;float:left;margin-right:12px';
          link.append(img);
        }
        if (ad.imageOnly || ad.title) {
          const copy = document.createElement('span');
          copy.style.cssText = 'display:block;min-width:0';
          const title = document.createElement('strong'); title.textContent = ad.title || 'Sponsored project';
          const description = document.createElement('span'); description.textContent = ad.creativeText || '';
          description.style.cssText = 'display:block;color:var(--muted);font-size:13px;line-height:1.45;margin-top:5px';
          copy.append(title, description); link.append(copy);
        }
        const visit = document.createElement('span');
        visit.textContent = 'Visit website →';
        visit.style.cssText = 'justify-self:end;align-self:center;padding:10px 13px;border-radius:10px;background:var(--accent);color:#07120b;font-size:12px;font-weight:900;white-space:nowrap';
        link.append(visit);
        slot.append(link);
        fetch('/api/ads/'+encodeURIComponent(ad.id)+'/event',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'impression'})}).catch(()=>{});
      };
      render(0);
      header.insertAdjacentElement('afterend', slot);
      if (ads.length > 1) {
        let index = 0;
        window.setInterval(() => { index = (index + 1) % ads.length; render(index); }, 10000);
      }
    }).catch(() => {});
  }

  const footer = document.getElementById('site-footer');
  if (footer) {
    footer.className = 'site-footer';
    footer.innerHTML = `
      <div class="wrap">
        <div class="footer-grid">
          <div class="footer-brand">
            <a href="/" class="nav-brand"><img src="/brand/tree-host-icon.svg" alt="">Tree Host</a>
            <p>Independent Minecraft server hosting, built by a small team. Paper, Fabric, Forge, NeoForge, Vanilla, proxies and more.</p>
            <a class="yt-sub" data-youtube-sub data-youtube-wrap hidden href="#" target="_blank" rel="noopener"><span class="yt-play" aria-hidden="true"></span>Subscribe on YouTube</a>
          </div>
          <div class="footer-col"><h2 class="footer-h">Product</h2>
            <a href="/features">Features</a><a href="/why">Why Tree Host</a><a href="/pricing">Pricing</a><a href="/founding-lifetime">Founding Lifetime</a><a href="/servers">Server list</a><a href="/dashboard?signup">Create a server</a><a href="/dashboard">Dashboard</a></div>
          <div class="footer-col"><h2 class="footer-h">Help</h2>
            <a href="/help.html">Guides</a><a href="/support">Contact &amp; FAQ</a><a href="/help/billing">Billing help</a><span id="ft-discord"></span></div>
          <div class="footer-col"><h2 class="footer-h">Company</h2>
            <a href="/about">About</a><a href="/team">Meet the team</a><a href="/founder-projects">Founder &amp; projects</a><a href="/blog">Blog</a><a href="/updates">Updates</a><a href="/status">Status</a><a href="/creators">Creators</a><a href="/jobs">Work with us</a><a href="/investors">Invest</a><a href="/contribute">Contribute</a><a href="/waitlist">Waitlist</a><a href="/advertise.html">Advertise</a><a href="https://forms.gle/tkGQGqU8ttQQx5mZ7" target="_blank" rel="noopener">Suggest an idea</a></div>
          <div class="footer-col"><h2 class="footer-h">Legal</h2>
            <a href="/terms">Terms of Service</a><a href="/privacy">Privacy Policy</a><a href="/ad-guidelines">Ad Guidelines</a><a href="/creator-agreement">Creator Agreement</a><a href="/terms#refunds">Refunds</a><a href="/dmca">Copyright (DMCA)</a><a href="/security">Security</a><a href="/music-license">Music License</a><a href="/legal">All legal documents</a></div>
        </div>
        <div class="footer-bottom">
          <span>© ${new Date().getFullYear()} <span data-company>Tree Host</span>. All rights reserved.</span>
          <span>Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.</span>
        </div>
      </div>`;
  }

  // Signed in? Swap "Sign in / Get started" for the dashboard.
  fetch('/api/auth/me')
    .then((r) => r.json())
    .then((me) => {
      if (!me.user) return;
      const actions = document.getElementById('nav-actions');
      if (actions) {
        actions.innerHTML = `<a href="/dashboard" class="btn-cta btn-sm">Dashboard →</a><button class="nav-toggle" id="nav-toggle" aria-label="Menu" aria-expanded="false" aria-controls="nav-links"></button>`;
        document.getElementById('nav-toggle').addEventListener('click', toggleNav);
      }
      document.querySelectorAll('[data-signed-in-href]').forEach((a) => (a.href = a.dataset.signedInHref));
    })
    .catch(() => {});

  // ---------- attribution: ?ref= capture + page-view beacon ----------
  // Session-scoped marker only (sessionStorage, dies with the tab. Never a cookie). The
  // ref value is NOT validated here: creator codes are not known client-side, so any
  // non-empty value is passed through (uppercased) and the server's refValue(). With the
  // creator registry. Is the single enforcement point. Nothing is stored when absent.

  const refFromUrl = () => {
    const raw = new URLSearchParams(location.search).get('ref');
    if (!raw) return null;
    const v = String(raw).trim().toUpperCase();
    return v || null;
  };
  // Last click wins: the ref survives browsing, new tabs and return visits (localStorage,
  // not a cookie. The privacy page says so). Each fresh ?ref= overwrites the old one, so
  // the creator whose link was clicked last gets the payout.
  try {
    const ref = refFromUrl();
    if (ref) {
      localStorage.setItem('th_ref', ref);
      try { sessionStorage.setItem('th_ref', ref); } catch {}
    }
  } catch {}

  // The server already counted this page view in serveStatic(); the beacon only carries
  // attribution (referrer host + ref) and is deduped server-side. Fire-and-forget: it must
  // never delay or break the page. The ref goes only with the page the link opened (it's in
  // the URL): a link visit. The kept ref is for the signup form, not for counting every page.
  fetch('/api/metrics/event', {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'pageview',
      path: location.pathname,
      referrerHost: (() => { try { return new URL(document.referrer).host || null; } catch { return null; } })(),
      ref: refFromUrl(),
    }),
  }).catch(() => {});

  // ---------- creator link banner ----------
  // Arrived through a creator's link (treehost.online/CODE): say whose link it is and what the viewer
  // discount is. Looked up once per click (the result is kept for the tab); nothing shows for a code
  // that isn't an active creator, or a creator without a discount.
  const showCreatorBanner = (c) => {
    if (!c || !c.found || !c.viewerCode || !c.viewerCode.active) return;
    const bar = document.createElement('div');
    bar.className = 'creator-bar';
    bar.innerHTML = `<b></b> <span></span>`;
    bar.querySelector('b').textContent = `${c.viewerCode.percentOff}% off your first payment`;
    bar.querySelector('span').textContent = `from ${c.code}'s link. Sign up and it's applied at checkout.`;
    document.body.prepend(bar);
  };
  try {
    const fresh = refFromUrl();
    const kept = sessionStorage.getItem('th_ref_info');
    if (fresh) {
      fetch(`/api/creators/lookup?code=${encodeURIComponent(fresh)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((c) => {
          try { sessionStorage.setItem('th_ref_info', JSON.stringify(c)); } catch {}
          showCreatorBanner(c);
        })
        .catch(() => {});
    } else if (kept) showCreatorBanner(JSON.parse(kept));
  } catch {}

  // ---------- social-proof strip (homepage only) ----------
  // Honest numbers from GET /api/metrics/social, used exactly as returned (already
  // rounded server-side). On ANY error the strip stays hidden. It must never break
  // the page or show made-up numbers.
  const strip = document.getElementById('social-strip');
  if (strip) {
    fetch('/api/metrics/social')
      .then((r) => { if (!r.ok) throw new Error('social ' + r.status); return r.json(); })
      .then((m) => {
        if (!m || typeof m !== 'object') throw new Error('bad social payload');
        let filled = 0;
        strip.querySelectorAll('[data-social]').forEach((el) => {
          const v = m[el.dataset.social];
          if (typeof v === 'number' && Number.isFinite(v) && v > 0) { countUp(el, v); filled++; }
          else el.parentElement.hidden = true;
        });
        if (filled) {
          strip.hidden = false;
          requestAnimationFrame(() => strip.classList.add('in'));
        }
      })
      .catch(() => {}); // strip stays hidden
  }

  // ---------- business details ----------

  fetch('/api/site')
    .then((r) => r.json())
    .then((site) => {
      document.querySelectorAll('[data-company]').forEach((el) => (el.textContent = site.company));
      // data-email="" (support), "billing" or "promo": fills in the right inbox
      const inbox = { '': site.supportEmail, support: site.supportEmail, billing: site.billingEmail, promo: site.promoEmail, dmca: site.dmcaEmail, security: site.securityEmail };
      document.querySelectorAll('[data-email]').forEach((el) => {
        const addr = inbox[el.dataset.email] || site.supportEmail;
        if (addr) {
          el.textContent = addr;
          if (el.tagName === 'A') el.href = `mailto:${addr}`;
        }
      });
      if (site.discord) {
        const d = document.getElementById('ft-discord');
        if (d) d.innerHTML = `<a href="${esc(site.discord)}" target="_blank" rel="noopener">Discord</a>`;
        document.querySelectorAll('[data-discord]').forEach((el) => (el.href = site.discord));
        document.querySelectorAll('[data-discord-wrap]').forEach((el) => (el.hidden = false));
        window.TH_DISCORD = site.discord; // pages without data-discord markup (donate founding card footer)
      }
      // Subscribe on YouTube: ?sub_confirmation=1 opens YouTube's own "Subscribe?" box, so it's one tap for the visitor.
      // (Only the visitor can subscribe themselves: a site can't do it for them.)
      if (site.youtube) {
        const sub = `${site.youtube.replace(/\/$/, '')}?sub_confirmation=1`;
        document.querySelectorAll('[data-youtube-sub]').forEach((el) => (el.href = sub));
        document.querySelectorAll('[data-youtube-wrap]').forEach((el) => (el.hidden = false));
      }
      const fill = (key, value) => {
        if (!value) return;
        document.querySelectorAll(`[data-${key}]`).forEach((el) => (el.textContent = value));
        document.querySelectorAll(`[data-${key}-wrap]`).forEach((el) => (el.hidden = false));
      };
      fill('address', site.address);
      fill('cpu', site.cpu);
      fill('cpu-detail', site.cpuDetail);
      fill('hardware', site.hardware);
      if (site.cpu) document.querySelectorAll('[data-hw-wrap]').forEach((el) => (el.hidden = false));
      window.TH_CPU = site.cpu;
      const article = (w) => (/^[aeiou]/i.test(w) ? 'an' : 'a');
      document.querySelectorAll('[data-plan-cpu]').forEach((el) => (el.textContent = site.cpu ? ` on ${article(site.cpu)} ${site.cpu}` : ''));
      fill('dmca-agent', site.dmcaAgent);
      if (site.jurisdiction) document.querySelectorAll('[data-jurisdiction]').forEach((el) => (el.textContent = site.jurisdiction));
      else document.querySelectorAll('[data-jurisdiction-text]').forEach((el) => el.remove());
      if (!site.allowSignup) document.querySelectorAll('a[href="/dashboard?signup"]').forEach((a) => (a.textContent = 'Sign-ups closed'));
    })
    .catch(() => {});

  // ---------- plans ----------

  function money(cents, currency) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency.toUpperCase(), minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
    } catch {
      return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
    }
  }
  const plansEl = document.getElementById('plans');
  if (plansEl || document.getElementById('hero-price')) {
    fetch('/api/plans')
      .then((r) => r.json())
      .then((data) => {
        const all = data.plans || [];
        const plans = all.filter((p) => !p.oneTime);
        const lifetime = all.filter((p) => p.oneTime);
        const cheapest = plans.filter((p) => !p.soldOut).sort((a, b) => a.priceCents - b.priceCents)[0];
        const hp = document.getElementById('hero-price');
        if (hp && cheapest) hp.textContent = `From ${money(cheapest.priceCents, data.currency)}/month`;
        if (!plansEl) return;
        // Pricing page: the plans failed → bring the static guide cards back as fallback.
        const guide = document.getElementById('plan-guide');
        if (!all.length) {
          plansEl.innerHTML = '<div class="loading">Plans are coming soon.</div>';
          if (guide) guide.hidden = false;
          return;
        }
        const popular = null; // no "Most popular" until real sales say which one is
        plansEl.innerHTML = plans
          .map(
            (p, i) => `<div class="plan reveal d${i + 1} ${p.id === popular ? 'popular' : ''} ${p.soldOut ? 'sold-out' : ''}" data-ram-mb="${p.ramMb}" data-plan-id="${esc(p.id)}">
              ${p.id === popular ? '<div class="tag">Most popular</div>' : ''}
              <h3>${esc(p.name)}</h3>
              <div class="price">${money(p.priceCents, data.currency)}<span>/month</span></div>
              <ul>
                <li><b>${+(p.ramMb / 1024).toFixed(1)} GB</b> RAM</li>
                <li><b>${p.cpus}</b> CPU core${p.cpus === 1 ? '' : 's'}<small class="plan-cpu" data-plan-cpu>${window.TH_CPU ? ` on ${/^[aeiou]/i.test(window.TH_CPU) ? 'an' : 'a'} ${esc(window.TH_CPU)}` : ''}</small></li>
                <li><b>${p.diskGb} GB</b> NVMe disk</li>
                <li><b>Unlimited</b> servers</li>
                <li>Plugins, mods &amp; backups</li>
              </ul>
              <p>${esc(p.description)}</p>
                  ${p.founding ? '<p class="founding-details"><a href="/contribute#founding-card">See all Founding Lifetime benefits and pre-launch refund terms</a>.</p>' : ''}
              ${p.soldOut ? '<span class="btn-ghost block disabled">Sold out</span>' : data.staging ? '<span class="btn-ghost block disabled">Available at launch</span>' : `<a href="/dashboard?signup" class="${p.id === popular ? 'btn-cta' : 'btn-ghost'} block">Choose ${esc(p.name)}</a>`}
            </div>`,
          )
          .join('') + lifetime
          .map(
            (p) => `<div class="plan lifetime ${p.founding ? 'founding' : ''} reveal">
              <div class="tag">${p.founding ? ('FOUNDING OFFER · ' + (p.soldOut ? 'SOLD OUT' : (Number(p.unitsLeft) || 0) + ' OF ' + (Number(p.capTotal) || 25) + ' SPOTS LEFT')) : (ic('infinity') + ' Pay once, keep forever')}</div>
              <div class="lifetime-body">
                <div>
                  <h3>${esc(p.name)}</h3>
                  <div class="price">${money(p.priceCents, data.currency)}<span> once</span></div>
                  <p>${esc(p.description)}</p>
                  ${p.soldOut
                    ? '<span class="btn-ghost block disabled">Sold out</span>'
                    : p.founding && data.mode !== 'off' && data.mode !== 'demo' && !data.staging
                      ? // In-app checkout can run: the dashboard collects consent and counts the spot.
                        `<a href="/dashboard?signup&plan=founding-lifetime" class="btn-cta block">Get ${esc(p.name)}</a>`
                      : p.founding
                        ? // Payments off, demo preview or staging: the Stripe payment link keeps the button working.
                          `<a href="${esc(data.foundingPaymentLink || '/dashboard?signup&plan=founding-lifetime')}" class="btn-cta block">Get ${esc(p.name)}</a>`
                        : data.staging
                          ? '<span class="btn-ghost block disabled">Available at launch</span>' // staging: plan checkout is off
                          : `<a href="/dashboard?signup" class="btn-cta block">Get ${esc(p.name)}</a>`}
                </div>
                <ul>
                  <li><b>${p.slots ? p.slots.servers : 0} servers</b> of any type and version</li>
                  <li><b>${+(p.ramMb / 1024).toFixed(1)} GB</b> RAM, ${p.cpus} CPU cores, ${p.diskGb} GB disk each</li>
                  <li><b>${p.slots ? p.slots.proxies : 0} proxies</b> (Velocity, BungeeCord, Waterfall)</li>
                  ${p.prioritySupport ? '<li><b>Priority support</b></li>' : ''}
                  <li>No monthly bills, ever</li>
                </ul>
              </div>
            </div>`,
          )
          .join('');
        observe(plansEl.querySelectorAll('.reveal'));
      })
      .catch(() => {
        if (plansEl) plansEl.innerHTML = '<div class="loading">Could not load plans. Please refresh.</div>';
        // Pricing page: plans failed → the static guide cards come back as the fallback.
        const guide = document.getElementById('plan-guide');
        if (guide) guide.hidden = false;
      });
  }

  // ---------- plan sizer (pricing page only) ----------
  // Drag to the number of players online at once (plus a modpack switch): the smallest plan with enough memory lifts in
  // the grid, with its price and what the same memory costs at other hosts (GET /api/compare, the Why page's data).
  // Memory: up to 5 players → 2 GB, up to 20 → 4 GB, more → 8 GB; a modpack needs at least 4 GB.
  const sizer = document.getElementById('sizer');
  if (sizer && page === 'pricing') {
    const STOPS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60];
    const range = document.getElementById('sizer-range');
    const mod = document.getElementById('sizer-mod');
    const $s = (id) => document.getElementById(id);
    const gb = (mb) => `${+(mb / 1024).toFixed(1)} GB`;
    let data = null;
    const needMb = (players) => Math.max(players <= 5 ? 2048 : players <= 20 ? 4096 : 8192, mod.checked ? 4096 : 0);
    const highlight = (plan) => {
      document.querySelectorAll('#plans .plan').forEach((el) => {
        const hit = plan && el.dataset.planId === plan.id;
        if (el.classList.contains('recommended') === hit) return;
        el.classList.toggle('recommended', hit);
        el.querySelectorAll('.reco-tag').forEach((t) => t.remove());
        if (hit) el.querySelector('h3').insertAdjacentHTML('beforebegin', '<div class="tag reco-tag">Fits your server</div>');
      });
      // The sizer's button does what the plan card's own button does (sign up, or "available at launch" before launch).
      const go = $s('sizer-go');
      const card = plan && document.querySelector(`#plans .plan[data-plan-id="${CSS.escape(plan.id)}"]`);
      const cta = card && card.querySelector('a.block, span.block');
      if (cta && cta.tagName === 'A') {
        go.href = cta.getAttribute('href');
        go.textContent = cta.textContent;
        go.classList.remove('disabled');
      } else {
        go.href = '#plans';
        go.textContent = cta ? `${plan.name}: ${cta.textContent.toLowerCase()}` : 'See this plan';
        go.classList.toggle('disabled', !!cta);
      }
    };
    const update = () => {
      const players = STOPS[Number(range.value)];
      const label = players === 60 ? '60+ players' : `${players} player${players === 1 ? '' : 's'}`;
      $s('sizer-players').textContent = label;
      range.setAttribute('aria-valuetext', label);
      range.style.setProperty('--fill', `${(Number(range.value) / (STOPS.length - 1)) * 100}%`);
      if (!data) return;
      const need = needMb(players);
      const monthly = data.plans.filter((p) => !p.oneTime && p.active !== false && !p.soldOut).sort((a, b) => a.ramMb - b.ramMb);
      const plan = monthly.find((p) => p.ramMb >= need) || monthly[monthly.length - 1];
      if (!plan) return;
      $s('sizer-plan').textContent = plan.name;
      $s('sizer-spec').textContent = `${gb(plan.ramMb)} memory · ${plan.cpus} CPU · ${plan.diskGb} GB disk`;
      $s('sizer-price').textContent = money(plan.priceCents, data.currency || 'usd');
      highlight(plan);
      // The same memory at other hosts: only hosts with a plan of that size count (flat-price services aren't the same server).
      const cmp = $s('sizer-cmp');
      const others = ((data.competitors && data.competitors.hosts) || []).filter((h) => h.prices && h.prices[plan.ramMb]);
      if (!others.length || (data.currency && data.currency.toLowerCase() !== 'usd')) return void (cmp.hidden = true);
      const prices = others.map((h) => h.prices[plan.ramMb]);
      const avg = prices.reduce((n, c) => n + c, 0) / prices.length;
      const lo = Math.min(...prices);
      const hi = Math.max(...prices);
      const range$ = lo === hi ? money(lo, 'usd') : `${money(lo, 'usd')} to ${money(hi, 'usd')}`;
      const save = Math.round((avg - plan.priceCents) * 12);
      cmp.innerHTML = `${gb(plan.ramMb)} at ${others.map((h) => esc(h.name)).join(', ')}: <b>${range$}/month</b>. ${
        save > 0 ? `On average that's about <b class="sizer-save">${money(save, 'usd')} a year</b> more than ${esc(plan.name)}, for one server. ` : ''}<a href="/why#cmp-pick">See the comparison and sources →</a>`;
      cmp.hidden = false;
    };
    range.addEventListener('input', update);
    mod.addEventListener('change', update);
    sizer.hidden = false;
    update();
    fetch('/api/compare')
      .then((r) => r.json())
      .then((d) => {
        data = d;
        update();
      })
      .catch(() => {});
    // The plan cards render after their own fetch: light the right one up once they're there.
    const grid = document.getElementById('plans');
    if (grid && 'MutationObserver' in window) new MutationObserver(() => data && update()).observe(grid, { childList: true });
  }

  // ---------- scroll reveal ----------

  const io = 'IntersectionObserver' in window && !reduceMotion
    ? new IntersectionObserver((entries) => {
        for (const e of entries) if (e.isIntersecting) {
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' })
    : null;
  function observe(list) {
    for (const el of list) io ? io.observe(el) : el.classList.add('in');
  }
  observe(document.querySelectorAll('.reveal, .steps'));
  // Automatic stagger inside the card grids (why-grid, plans, the feature grid): each
  // sibling gets a slightly longer transition-delay, capped at 420ms.
  for (const grid of document.querySelectorAll('.why-grid, .plans, .grid')) stagger(grid.querySelectorAll(':scope > .reveal'));

  // ---------- hero: load-in, rotating words and falling leaves ----------

  // One-time fade/rise of the hero columns once the page has settled. Only on the
  // homepage hero (a .hero section with a .hero-grid inside); reduced motion skips it.
  const hero = document.querySelector('.hero .hero-grid')?.closest('.hero');
  if (hero) {
    if (!reduceMotion) {
      // Hide first (double rAF so the hidden style is committed), then reveal.
      requestAnimationFrame(() => {
        hero.classList.add('hero-anim');
        requestAnimationFrame(() => requestAnimationFrame(() => hero.classList.add('ready')));
      });
    } else hero.classList.add('hero-anim', 'ready');
  }

  const rot = document.querySelector('.rotate[data-words]');
  if (rot && !reduceMotion) {
    const words = rot.dataset.words.split(',');
    let i = 0;
    setInterval(() => {
      rot.classList.remove('in');
      rot.classList.add('out');
      setTimeout(() => {
        i = (i + 1) % words.length;
        rot.textContent = words[i];
        rot.classList.remove('out');
        rot.classList.add('in');
      }, 340);
    }, 2600);
  }
  const leaves = document.querySelector('.leaves');
  if (leaves && !reduceMotion) {
    for (let n = 0; n < 14; n++) {
      const l = document.createElement('i');
      const size = 8 + Math.random() * 10;
      Object.assign(l.style, {
        left: `${Math.random() * 100}%`,
        width: `${size}px`,
        height: `${size}px`,
        animationDuration: `${12 + Math.random() * 14}s`,
        animationDelay: `${-Math.random() * 20}s`,
        opacity: (0.15 + Math.random() * 0.3).toFixed(2),
      });
      leaves.appendChild(l);
    }
  }

  // ---------- console typing demo ----------

  const consoleEl = document.getElementById('console-demo');
  if (consoleEl) {
    const lines = [
      ['', '[Tree Host] Installing Paper 26.2...'],
      ['', '[Tree Host] Starting in an isolated container (4096 MB)'],
      ['', '[Server] Preparing level "world"'],
      ['g', '[Server] Done (12.4s)! For help, type "help"'],
      ['', '[Server] Steve joined the game'],
      ['', '> op Steve'],
      ['', '[Server] Made Steve a server operator'],
      ['g', '[Tree Host] Installed LuckPerms v5.5 from Modrinth'],
      ['g', '[Tree Host] Automatic backup made (212 MB)'],
      ['y', '[Server] Alex joined the game'],
    ];
    let started = false;
    const run = async () => {
      if (started) return;
      started = true;
      const body = consoleEl.querySelector('.console-body');
      for (;;) {
        body.innerHTML = '';
        for (const [cls, text] of lines) {
          const div = document.createElement('div');
          if (cls) div.className = cls;
          body.appendChild(div);
          if (reduceMotion) {
            div.textContent = text;
            continue;
          }
          div.classList.add('c');
          for (let k = 1; k <= text.length; k += 2) {
            div.textContent = text.slice(0, k);
            await new Promise((r) => setTimeout(r, 14));
          }
          div.textContent = text;
          div.classList.remove('c');
          await new Promise((r) => setTimeout(r, 380));
        }
        if (reduceMotion) return;
        await new Promise((r) => setTimeout(r, 4000));
      }
    };
    if (io) new IntersectionObserver((e, o) => e[0].isIntersecting && (run(), o.disconnect()), { threshold: 0.3 }).observe(consoleEl);
    else run();
  }

  // ---------- donate page: Founding Lifetime card (TASK-004-008) ----------
  // State comes from GET /api/plans (the founding row), never /api/donations. On any
  // failure the card markup in donate.html simply stays hidden. The CTA is
  // context-aware: signed in → POST /api/billing/checkout with the same consent the
  // dashboard's checkout collects; signed out → the signup handoff
  // (/dashboard?signup&plan=founding-lifetime, per plan D10 / GAP-3).
  if (page === 'contribute' && !document.getElementById('founding-card')) {
    const fc = document.createElement('div');
    fc.className = 'card fund-card founding-card reveal';
    fc.id = 'founding-card';
    fc.hidden = true;
    fc.innerHTML = `
      <span class="founding-tag">FOUNDING PRE-SALE</span>
      <div class="founding-head"><h3>Founding Lifetime</h3><div class="founding-price"><b>$199</b><span> once</span></div></div>
      <p class="muted small" style="margin:0 0 10px">Everything in the Lifetime plan, at the founding price. Pay once, keep it forever.</p>
      <ul class="founding-perks">
        <li><b>4 servers</b> of any type and version (4 GB each)</li>
        <li><b>2 proxies</b> (Velocity, BungeeCord, Waterfall)</li>
        <li><b>Priority support</b></li>
        <li><b>FOUNDER</b> in-game badge on every Tree Host server</li>
      </ul>
      <div class="fund-bar founding-bar" role="progressbar" aria-label="Founding spots claimed" aria-valuemin="0" aria-valuemax="25"><div class="founding-fill"></div></div>
      <p class="muted small" data-founding-count style="margin:6px 0 12px"></p>
      <button type="button" class="btn-cta block" data-founding-cta>Get Founding Lifetime. $199</button>
      <p class="muted small" data-founding-foot style="margin:10px 0 0" hidden></p>`;
    const fundCard = document.getElementById('fund');
    if (fundCard && fundCard.parentNode) fundCard.parentNode.insertBefore(fc, fundCard);
  }

  // ---------- product video ----------

  // The demo CTA gets a gentle attention pulse (CSS .btn-pulse); after the visitor has
  // hovered it once it stops for good (.seen), and reduced motion never starts it.
  const demoCta = document.querySelector('.hero-cta a[href*="demo=1"]');
  if (demoCta && !reduceMotion) {
    demoCta.classList.add('btn-pulse');
    demoCta.addEventListener('mouseenter', () => demoCta.classList.add('seen'), { once: true });
    demoCta.addEventListener('focus', () => demoCta.classList.add('seen'), { once: true });
  }

  const heroVideo = document.querySelector('video[data-autoplay]');
  if (heroVideo) {
    if (reduceMotion) heroVideo.removeAttribute('autoplay');
    else if ('IntersectionObserver' in window) {
      // The hero video is 2 MB: load and play it only once it's actually on screen (it's below the
      // fold on small screens and costs mobile visitors their data plan otherwise).
      const vio = new IntersectionObserver((es) => {
        if (es.some((e) => e.isIntersecting)) {
          vio.disconnect();
          heroVideo.load();
          heroVideo.play().catch(() => {});
        }
      }, { threshold: 0.25 });
      vio.observe(heroVideo);
    } else heroVideo.play().catch(() => {});
  }
  // ---------- live server list (homepage hero) ----------
  // The visitor names a server and watches it in a Minecraft-style server list: playing, everyone leaves, it goes to
  // sleep (no memory used), someone joins and it wakes up. The texts are the ones the real server list shows
  // (src/waker.js). The name is kept in localStorage and prefilled when they create a server in the dashboard (app.js).
  const live = document.getElementById('mc-live');
  if (live) {
    const $l = (id) => document.getElementById(id);
    const nameIn = $l('mc-name');
    const KEY = 'th-server-name';
    const store = {
      get: () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } },
      set: (v) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* private mode */ } },
    };
    const saved = document.createElement('p');
    saved.className = 'mc-saved';
    saved.hidden = true;
    nameIn.insertAdjacentElement('afterend', saved);
    const showName = () => {
      const v = nameIn.value.trim();
      $l('mc-title').textContent = v || nameIn.placeholder;
      saved.hidden = !v;
      saved.textContent = v ? `We'll fill in "${v}" when you create your server.` : '';
    };
    nameIn.value = store.get().slice(0, 40);
    showName();
    nameIn.addEventListener('input', () => {
      store.set(nameIn.value.trim());
      showName();
    });

    const states = [
      { id: 'online', ms: 4000, count: '3/20', motd: 'A Tree Host server', motd2: 'Steve, Alex and Sam are playing', mem: 52, val: '2.1 GB',
        caption: 'Your friends are online. The server runs like any other.' },
      { id: 'empty', ms: 4000, count: '0/20', motd: 'Nobody online', motd2: 'Saving and stopping in 15 minutes...', mem: 52, val: '2.1 GB',
        caption: 'Everyone logs off. After 15 minutes with nobody online, Tree Host saves the world and stops the server.' },
      { id: 'asleep', ms: 4500, count: '0/20', motd: 'A Tree Host server', motd2: 'Zz Sleeping · Join to wake it up!', mem: 0, val: '0 GB',
        caption: 'Asleep, it uses no memory on the machine. The world is saved and the address still works.' },
      { id: 'waking', ms: 4000, count: '0/20', motd: 'Waking the server up!', motd2: 'It takes about 30 seconds. Join again in a moment.', mem: 30, val: '...',
        caption: 'Alex joins. The server starts again on its own, and everyone plays where they left off.' },
    ];
    const steps = [...live.querySelectorAll('.mc-steps li')];
    let i = 0;
    let timer = null;
    const show = () => {
      const s = states[i];
      live.dataset.state = s.id;
      $l('mc-count').textContent = s.count;
      $l('mc-motd').textContent = s.motd;
      $l('mc-motd2').textContent = s.motd2;
      $l('mc-use-fill').style.width = `${s.mem}%`;
      $l('mc-use-val').textContent = s.val;
      $l('mc-caption').textContent = s.caption;
      steps.forEach((el, n) => {
        el.classList.toggle('on', n === i);
        el.classList.toggle('done', n < i);
      });
    };
    const tick = () => {
      i = (i + 1) % states.length;
      show();
      timer = setTimeout(tick, states[i].ms);
    };
    const play = () => { if (!timer) timer = setTimeout(tick, states[i].ms); };
    const pause = () => { clearTimeout(timer); timer = null; };
    show();
    // Clicking a step jumps to it (and keeps cycling from there).
    steps.forEach((el, n) => {
      el.addEventListener('click', () => { pause(); i = n; show(); play(); });
    });
    // Only run while it's on screen and the tab is visible.
    let onScreen = true;
    if ('IntersectionObserver' in window) {
      new IntersectionObserver((es) => {
        onScreen = es.some((e) => e.isIntersecting);
        onScreen && !document.hidden ? play() : pause();
      }).observe(live);
    } else play();
    document.addEventListener('visibilitychange', () => (document.hidden || !onScreen ? pause() : play()));
  }

  document.querySelectorAll('[data-tour]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const m = document.createElement('div');
      m.className = 'vmodal';
      m.innerHTML = `<button aria-label="Close">×</button>
        <video controls autoplay playsinline poster="/media/tree-host-tour.jpg">
          <source src="/media/tree-host-tour.mp4" type="video/mp4"><source src="/media/tree-host-tour.webm" type="video/webm"></video>`;
      const close = () => {
        m.remove();
        document.removeEventListener('keydown', key);
      };
      const key = (ev) => ev.key === 'Escape' && close();
      m.addEventListener('click', (ev) => (ev.target === m || ev.target.tagName === 'BUTTON') && close());
      document.addEventListener('keydown', key);
      document.body.appendChild(m);
    }),
  );
})();
