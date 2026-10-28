'use strict';
// Shared code for the stream overlays: reads /api/overlay (it only answers OBS on the PC that runs Tree Host) every few
// seconds and fills in [data-o] elements. Pages add their own behavior with Overlay.on(fn).
const Overlay = (() => {
  const LOGO = '<svg class="logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="29" y="30" width="6" height="26" rx="2" fill="#2c9a5c"/><g fill="#46c37b"><circle cx="32" cy="23" r="16"/><circle cx="20" cy="31" r="11"/><circle cx="44" cy="31" r="11"/><rect x="20" y="29" width="24" height="12" rx="6"/></g><g fill="#0f1712"><rect x="22" y="20" width="20" height="5" rx="2"/><rect x="29.5" y="20" width="5" height="18" rx="2"/></g></svg>';
  const params = new URLSearchParams(location.search);
  // The hosted overlays' private key (in the OBS link): passed on to every data request. Overlay.key for other scripts.
  const KEY_PARAM = params.get('key') ? `&key=${encodeURIComponent(params.get('key'))}` : '';
  const listeners = [];
  let last = null;
  let lastQrFor = '';

  const short = (url) => String(url || '').replace(/^https?:\/\//, '');
  const left = (at) => {
    const ms = Math.max(0, at - Date.now());
    const d = Math.floor(ms / 86400000);
    const h = Math.floor((ms % 86400000) / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m` : `${m}m ${String(s).padStart(2, '0')}s`;
  };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function fill(d) {
    const set = (key, value) => document.querySelectorAll(`[data-o="${key}"]`).forEach((el) => (el.textContent = value));
    // A site stream (tools/stream-overlays/serve.js, no test site): the site's own numbers, the segment on screen,
    // and none of the test-site lines (.test-only); .site-only lines show instead.
    document.body.classList.toggle('site-show', d.show === 'site');
    useTheme(d.theme);
    if (Array.isArray(d.stats)) {
      document.querySelectorAll('[data-o="stats"]').forEach((el) => {
        el.innerHTML = d.stats.map((s) => `<div class="stat"><div class="n">${esc(s.n)}</div><div class="l">${esc(s.l)}</div></div>`).join('');
      });
    }
    const topic = (d.topic && d.topic.text) || '';
    set('topic', topic);
    set('topic-sub', (d.topic && d.topic.sub) || '');
    document.querySelectorAll('[data-o-topic]').forEach((el) => el.classList.toggle('on', !!topic));
    set('servers', d.servers);
    set('running', d.running);
    set('players', d.players);
    set('link', params.get('link') || short(d.link) || 'Link coming soon');
    if (d.kick) set('kick', `kick.com/${d.kick}`);
    // Kick's viewer count (next to LIVE on the scenes and the talking scene): shown while live on Kick.
    const kl = d.kickLive;
    const watching = kl && kl.live && Number.isFinite(kl.viewers);
    document.querySelectorAll('[data-o-viewers]').forEach((el) => el.classList.toggle('on', !!watching));
    if (watching) set('kick-viewers', kl.viewers.toLocaleString('en-US'));
    if (kl && Number.isFinite(kl.followers)) set('kick-followers', kl.followers.toLocaleString('en-US'));
    const qrFor = params.get('link') ? `https://${params.get('link').replace(/^https?:\/\//, '')}` : d.link;
    if (qrFor && qrFor !== lastQrFor && typeof QR !== 'undefined') {
      lastQrFor = qrFor;
      document.querySelectorAll('[data-o="qr"]').forEach((el) => (el.innerHTML = QR.svg(qrFor, Number(el.dataset.size) || 140)));
    }
  }

  async function poll() {
    try {
      const since = last ? last.seq : 0;
      const r = await fetch(`/api/overlay?since=${since}${KEY_PARAM}`, { cache: 'no-store' });
      if (r.ok) {
        const d = await r.json();
        const first = !last;
        last = d;
        fill(d);
        // Alerts only for what happens after the overlay opened (not the history).
        if (!first) for (const fn of listeners) fn(d);
      }
    } catch {}
    setTimeout(poll, 3000);
  }

  // The reset countdown ticks every second between polls.
  setInterval(() => last && fill(last), 1000);
  document.querySelectorAll('[data-logo]').forEach((el) => (el.innerHTML = LOGO));
  // The stream's look: picked once on the control page (every overlay follows it, live), or ?theme=devlog on one URL,
  // which wins. Kick is the default (we stream on Kick); "default" is the original Tree Host look. A page made for one
  // look (<body data-theme="kick">) always has it.
  let theme = null;
  const useTheme = (t) => {
    const pinned = document.body.dataset.theme;
    // Only real looks count: a typo like ?theme=kicks falls back to Kick instead of leaving the overlay unstyled.
    const LOOKS = ['kick', 'default', 'devlog'];
    const ok = (x) => LOOKS.includes(x);
    const next = ok(pinned) ? pinned : ok(params.get('theme')) ? params.get('theme') : ok(t) ? t : 'kick';
    if (next === theme) return;
    if (theme) document.body.classList.remove(`theme-${theme}`);
    document.body.classList.add(`theme-${next}`);
    theme = next;
  };
  useTheme(null);
  poll();
  return { on: (fn) => listeners.push(fn), params, LOGO, last: () => last, left, key: KEY_PARAM };
})();
