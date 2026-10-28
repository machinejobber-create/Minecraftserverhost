(() => {
  'use strict';

  let ads = [];
  let nextAd = 0;
  let active = false;
  let overlay;
  let lastTrigger = '';

  const safeUrl = (value) => {
    try {
      const url = new URL(value, location.origin);
      return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
    } catch { return ''; }
  };

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'sponsored-interstitial';
    overlay.className = 'sponsored-interstitial';
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="sponsored-backdrop" data-ad-close></div>
      <section class="sponsored-dialog" role="dialog" aria-modal="true" aria-labelledby="sponsored-title">
        <div class="sponsored-dialog-head">
          <span class="sponsored-kicker">SPONSORED</span>
          <button class="sponsored-close" type="button" aria-label="Close sponsored message" data-ad-close>×</button>
        </div>
        <div class="sponsored-content"></div>
        <div class="sponsored-dialog-foot"><span>Tree Host partners help support the service.</span><button class="btn sm" type="button" data-ad-close>Continue to Tree Host</button></div>
      </section>`;
    overlay.addEventListener('click', (event) => {
      if (event.target.closest('[data-ad-close]')) close();
      const link = event.target.closest('[data-ad-link]');
      if (link) {
        event.preventDefault();
        const url = safeUrl(link.dataset.adLink);
        if (url && confirm('You are leaving Tree Host. This sponsored link opens an external website that Tree Host does not operate. Continue?')) {
          window.open(url, '_blank', 'noopener,noreferrer');
        }
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && active) close();
    });
    document.body.appendChild(overlay);
    return overlay;
  }

  function close() {
    if (!overlay) return;
    overlay.hidden = true;
    active = false;
    document.body.classList.remove('sponsored-open');
  }

  function showAd(reason) {
    if (!ads.length) return;
    const ad = ads[nextAd++ % ads.length];
    const destination = safeUrl(ad.destination);
    if (!destination) return;
    const root = ensureOverlay();
    const content = root.querySelector('.sponsored-content');
    content.replaceChildren();

    const link = document.createElement('a');
    link.className = 'sponsored-ad-link';
    link.href = destination;
    link.dataset.adLink = destination;
    link.setAttribute('aria-label', 'View sponsored website');
    if (ad.creativeUrl) {
      const image = document.createElement('img');
      image.className = 'sponsored-ad-image';
      image.src = safeUrl(ad.creativeUrl) || '';
      image.alt = ad.title || 'Sponsored advertisement';
      image.loading = 'eager';
      image.referrerPolicy = 'no-referrer';
      link.appendChild(image);
    }
    if (!ad.imageOnly) {
      const copy = document.createElement('div');
      copy.className = 'sponsored-ad-copy';
      const title = document.createElement('strong');
      title.textContent = ad.title || 'A Tree Host partner';
      const description = document.createElement('p');
      description.textContent = ad.creativeText || '';
      copy.append(title, description);
      link.appendChild(copy);
    }
    const visit = document.createElement('span');
    visit.className = 'sponsored-ad-visit';
    visit.textContent = 'Visit sponsor website →';
    link.appendChild(visit);
    content.appendChild(link);

    root.querySelector('.sponsored-kicker').textContent = reason === 'upload'
      ? 'SPONSORED · BEFORE YOUR UPLOAD'
      : 'SPONSORED';
    root.hidden = false;
    active = true;
    lastTrigger = reason;
    document.body.classList.add('sponsored-open');
    root.querySelector('[data-ad-close]')?.focus();
  }

  async function loadAds() {
    try {
      const response = await fetch('/api/ads/placements', { credentials: 'same-origin' });
      if (!response.ok) return;
      const data = await response.json();
      ads = Array.isArray(data.ads) ? data.ads.filter(ad => ad && safeUrl(ad.destination)) : [];
      if (ads.length) showAd('page');
    } catch { /* Ads are optional; never block the dashboard. */ }
  }

  // SPA navigation: server changes, dashboard tabs and workspace destinations.
  document.addEventListener('click', (event) => {
    const target = event.target.closest('.tab[data-tab], #server-list .server-item, #notif-link, #inbox-link, #activity-link, #creator-link, #referral-link');
    if (!target || target.matches('[aria-disabled="true"]')) return;
    if (active) close();
    if (ads.length) window.setTimeout(() => showAd('page'), 80);
  }, true);

  // Show the sponsored card after a file is selected, without cancelling the upload
  // handler or requiring the user to choose the file again.
  document.addEventListener('change', (event) => {
    if (!(event.target instanceof HTMLInputElement) || event.target.type !== 'file' || !event.target.files?.length) return;
    if (ads.length) showAd('upload');
  }, true);

  // File manager and plugin dropzones also support drag-and-drop uploads.
  document.addEventListener('drop', (event) => {
    const zone = event.target.closest('#dropzone, .dropzone, [data-file-dropzone]');
    if (!zone || !event.dataTransfer?.files?.length) return;
    if (ads.length) showAd('upload');
  }, true);

  loadAds();
})();