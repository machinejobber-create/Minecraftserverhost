'use strict';
// The creator stream card (creator.html?code=CODE): the creator's link, their viewer discount and a QR code.
// Only states what the site says right now: the discount comes from the creator lookup, and before launch it
// says plans open at launch (the discount is kept on the account until its first payment). Before launch it also
// flips every 10 seconds to "Tree Host isn't live yet" with the launch fund's QR code and progress.
(() => {
  const LOGO = '<svg class="logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="29" y="30" width="6" height="26" rx="2" fill="#2c9a5c"/><g fill="#46c37b"><circle cx="32" cy="23" r="16"/><circle cx="20" cy="31" r="11"/><circle cx="44" cy="31" r="11"/><rect x="20" y="29" width="24" height="12" rx="6"/></g><g fill="#0f1712"><rect x="22" y="20" width="20" height="5" rx="2"/><rect x="29.5" y="20" width="5" height="18" rx="2"/></g></svg>';
  const params = new URLSearchParams(location.search);
  // ?theme=kick (or devlog): the card in that look, like the other overlays (it doesn't follow the control page: creators use it too).
  if (/^[a-z]{1,20}$/.test(params.get('theme') || '')) document.body.classList.add(`theme-${params.get('theme')}`);
  const code = String(params.get('code') || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
  const $ = (id) => document.getElementById(id);
  document.querySelectorAll('[data-logo]').forEach((el) => (el.innerHTML = LOGO));
  // ?layout=: the card (default), a thin bar, a compact corner box, or a tall one beside the chat, so it fits around a
  // webcam or VTuber model, chat and other overlays. The OBS browser source size for each is in LAYOUTS (w x h).
  const LAYOUTS = {
    card: { w: 1000, h: 300, qr: 160, link: 40 },
    bar: { w: 1000, h: 100, qr: 84, link: 30 },
    compact: { w: 520, h: 160, qr: 112, link: 26 },
    tall: { w: 340, h: 520, qr: 200, link: 24 },
  };
  const layoutName = LAYOUTS[params.get('layout')] ? params.get('layout') : 'card';
  const L = LAYOUTS[layoutName];
  document.body.classList.add(`ccard-${layoutName}`);
  // A QR code with every square the same whole number of pixels (no blurry or uneven squares when it's small):
  // the largest such size up to target, and never less than 2 px a square.
  const crispQr = (url, target) => {
    const n = Number((qrSvg(url, target).match(/viewBox="0 0 (\d+)/) || [])[1]) || 0;
    return qrSvg(url, n ? Math.max(n * 2, Math.floor(target / n) * n) : target);
  };
  const money = (cents) => `$${Math.round(cents / 100).toLocaleString('en-US')}`;

  const json = (url) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  Promise.all([code ? json(`/api/creators/lookup?code=${encodeURIComponent(code)}`) : null, json('/api/plans'), json('/api/overlay/site')]).then(([c, plans, site]) => {
    const found = c && c.found;
    // The demo site's address (the same on every overlay), whichever address OBS opened this card on.
    const url = `${(site && site.link) || location.origin}/${found ? c.code : ''}`;
    $('link').textContent = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
    const vc = found && c.viewerCode && c.viewerCode.active ? c.viewerCode : null;
    $('deal').innerHTML = vc
      ? `<b>${vc.percentOff}% off</b> your first payment · code <b></b>`
      : 'Plans from $5 a month';
    if (vc) $('deal').querySelectorAll('b')[1].textContent = c.code;
    const staging = plans && plans.staging;
    $('fine').textContent = staging && vc
      ? 'Launching soon. Sign up now and the discount waits for your first payment.'
      : staging ? 'Launching soon. Sign up through the link now.'
      : vc ? 'Applied automatically when you sign up through the link.' : '';
    const noQr = params.get('qr') === '0';
    if (noQr) document.querySelectorAll('[data-qr-wrap]').forEach((el) => el.classList.add('hidden'));
    else $('qr').innerHTML = crispQr(url, L.qr);
    $('card').classList.remove('hidden');
    // Long codes: shrink the link until it fits on one line.
    const link = $('link');
    for (let size = L.link; size > 14 && link.scrollWidth > link.clientWidth; size -= 2) link.style.fontSize = `${size}px`;

    // Before launch: every 10 seconds, the other side says Tree Host isn't live yet and points at the launch fund
    // (the contribute page, with the creator's code as ?ref= so the visit counts for them). A short crossfade; nothing moves in between.
    if (!staging || params.get('flip') === '0') return;
    const fundUrl = `${location.origin}/contribute${found ? `?ref=${encodeURIComponent(c.code)}` : ''}`;
    if (!noQr) $('fund-qr').innerHTML = crispQr(fundUrl, L.qr);
    const showFund = (f) => {
      if (!f || !(f.targetCents > 0)) return;
      const pct = Math.max(0, Math.min(100, Math.round((f.raisedCents / f.targetCents) * 100)));
      $('fund-fill').style.width = `${Math.max(pct, 2)}%`;
      $('fund-text').textContent = `${money(f.raisedCents)} of ${money(f.targetCents)} raised`;
      $('fund-bar').classList.remove('hidden');
    };
    json('/api/donations').then(showFund);
    setInterval(() => json('/api/donations').then(showFund), 5 * 60 * 1000);
    const every = Math.min(120, Math.max(5, Number(params.get('every')) || 10)) * 1000;
    let fund = false;
    setInterval(() => {
      fund = !fund;
      $('face-link').classList.toggle('off', fund);
      $('face-fund').classList.toggle('off', !fund);
      $('face-link').setAttribute('aria-hidden', String(fund));
      $('face-fund').setAttribute('aria-hidden', String(!fund));
    }, every);
  });
})();
