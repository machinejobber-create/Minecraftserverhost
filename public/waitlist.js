'use strict';
// The /waitlist page (src/waitlist.js): join the line, look up your place, share your invite
// link and buy the paid skip. Referral links land here as /waitlist?r=<code> (?wl= still works
// for links shared before the page existed), and Stripe returns to ?joined=thanks.
(function () {
  const $ = (id) => document.getElementById(id);
  const money = (c) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
  const esc = window.esc || ((v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]));

  const api = async (path, body) => {
    const r = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Something went wrong (${r.status})`);
    return j;
  };
  const showErr = (box, msg) => { box.textContent = msg || ''; box.hidden = !msg; };

  const q = new URLSearchParams(location.search);
  const ref = q.get('r') || q.get('wl') || '';
  let myEmail = '';

  // Back from Stripe: confirm the skip payment went through, then show the thanks note.
  if (q.get('joined') === 'thanks') {
    const sid = q.get('session_id');
    history.replaceState(null, '', '/waitlist');
    if (sid) api('/api/waitlist/skip/confirm', { sessionId: sid }).catch(() => {});
    $('wl-thanks').hidden = false;
    $('wl-thanks').scrollIntoView({ block: 'center' });
  }

  const renderPlace = (v) => {
    $('wl-join').hidden = true;
    $('wl-lookup-card').hidden = true;
    $('wl-place').hidden = false;
    $('wl-pos-num').textContent = v.position;
    $('wl-posline').innerHTML =
      `of ${v.total} waiting` +
      (v.paid ? ' <span class="wl-badge">SKIPPED THE LINE</span>' : '') +
      (v.creator ? ' <span class="wl-badge wl-badge-creator">CREATOR</span>' : '') +
      `<span class="wl-sub"> · ${esc(v.refs)} friend${v.refs === 1 ? '' : 's'} joined through your link</span>`;
    $('wl-total').textContent = `${v.total} ${v.total === 1 ? 'person is' : 'people are'} waiting`;
    // The queue bar: the filled stretch is the crowd ahead of you, the dot is you. Front = left.
    const ahead = Math.max(0, v.position - 1);
    $('wl-ahead').innerHTML = ahead
      ? `<b>${ahead}</b> ${ahead === 1 ? 'person is' : 'people are'} ahead of you`
      : `You're at the <b>front</b> of the line`;
    const pct = v.total > 1 ? ((v.position - 1) / (v.total - 1)) * 100 : 0;
    $('wl-queue-fill').style.width = `${pct}%`;
    $('wl-queue-you').style.left = `${pct}%`;
    $('wl-link').value = `${location.origin}/waitlist?r=${v.code}`;
    $('wl-skip-price').textContent = money(v.skipCents);
    $('wl-skip').hidden = v.paid;
    $('wl-paid-note').hidden = !v.paid;
    $('wl-place').scrollIntoView({ block: 'nearest' });
  };

  $('wl-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    showErr($('wl-error'));
    const f = new FormData(e.target);
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      myEmail = String(f.get('email') || '').trim();
      renderPlace(await api('/api/waitlist/join', {
        name: f.get('name'), email: myEmail, mcName: f.get('mcName'), ref: ref || undefined,
      }));
    } catch (err) {
      showErr($('wl-error'), err.message);
    } finally {
      btn.disabled = false;
    }
  });

  $('wl-lookup').addEventListener('submit', async (e) => {
    e.preventDefault();
    showErr($('wl-lookup-error'));
    const email = String(new FormData(e.target).get('email') || '').trim();
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      myEmail = email;
      renderPlace(await api(`/api/waitlist/position?email=${encodeURIComponent(email)}`));
    } catch (err) {
      showErr($('wl-lookup-error'), err.message);
    } finally {
      btn.disabled = false;
    }
  });

  $('wl-link').addEventListener('click', function () { this.select(); });

  $('wl-copy').addEventListener('click', async (e) => {
    const input = $('wl-link');
    try {
      await navigator.clipboard.writeText(input.value);
    } catch {
      input.select();
      document.execCommand('copy');
    }
    e.target.textContent = 'Copied';
    setTimeout(() => { e.target.textContent = 'Copy'; }, 1500);
  });

  $('wl-skip').addEventListener('click', async () => {
    if (!myEmail) return;
    showErr($('wl-skip-error'));
    const btn = $('wl-skip');
    btn.disabled = true;
    try {
      const r = await api('/api/waitlist/skip', { email: myEmail });
      if (r.paid) { $('wl-paid-note').hidden = false; $('wl-skip').hidden = true; return; }
      if (r.url) location.href = r.url;
    } catch (err) {
      showErr($('wl-skip-error'), err.message);
      btn.disabled = false;
    }
  });

  // A shared link can carry the email too (?email=): look the place up straight away.
  const sharedEmail = q.get('email');
  if (sharedEmail) {
    const lookupEmail = $('wl-lookup').elements.email;
    lookupEmail.value = sharedEmail;
    $('wl-lookup').requestSubmit ? $('wl-lookup').requestSubmit() : $('wl-lookup').dispatchEvent(new Event('submit', { cancelable: true }));
  }

  // Live count in the hero, and a closed notice once Tree Host has launched.
  api('/api/waitlist/stats').then((s) => {
    if (s && s.count > 0) {
      $('wl-count-num').textContent = s.count.toLocaleString();
      $('wl-count-label').textContent = s.count === 1 ? 'person waiting' : 'people waiting';
      $('wl-count').hidden = false;
    }
  }).catch(() => {});

  // "Who's in line": newest joiners as chips — MC head when they gave a name, initial otherwise.
  api('/api/waitlist/recent').then((d) => {
    const people = (d && d.people) || [];
    if (!people.length) return;
    $('wl-people').innerHTML = people.map((p) => {
      const initial = esc((p.name || '?').trim().charAt(0).toUpperCase());
      const ava = p.mcName
        ? `<img src="/api/mc/avatar/${encodeURIComponent(p.mcName)}/64" width="32" height="32" alt="" loading="lazy" data-initial="${initial}">`
        : `<span class="wl-ava">${initial}</span>`;
      return `<span class="wl-person">${ava}<span><b>${esc(p.name)}</b>${p.mcName ? ` <span class="muted">· ${esc(p.mcName)}</span>` : ''}${p.creator ? ' <span class="wl-person-tag">CREATOR</span>' : ''}</span></span>`;
    }).join('');
    $('wl-people-sec').hidden = false;
  }).catch(() => {});
  // CSP blocks inline onerror: swap a failed Minecraft head for the initial avatar instead.
  $('wl-people').addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName !== 'IMG' || !img.dataset.initial) return;
    const span = document.createElement('span');
    span.className = 'wl-ava';
    span.textContent = img.dataset.initial;
    img.replaceWith(span);
  }, true);

  fetch('/api/site').then((r) => r.json()).then((site) => {
    if (site && site.launched) {
      document.querySelector('.wl-grid').hidden = true;
      $('wl-about').hidden = true;
      $('wl-launch-sec').hidden = true;
      $('wl-people-sec').hidden = true;
      $('wl-closed').hidden = false;
    }
  }).catch(() => {});
})();
