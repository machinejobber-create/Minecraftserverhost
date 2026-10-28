'use strict';
// The Creator SMP invite popup (dashboard). Shown once per browser to creator accounts — people
// whose role is a creator role or who hold an accepted creator code (creatorOwner). Data is real:
// spot counts and the claim itself come from /api/creator-events (src/creator-events.js).
// Loaded before app.js; uses app.js/team.js helpers ($, esc, ic, api, openModal, state) at call time.

const CREATOR_EVENT_KEY = 'th.creatorEvent.smp1';

async function maybeShowCreatorEvent() {
  const u = state.me && state.me.user;
  if (!u) return;
  const isCreator = CREATOR_ROLES.includes(u.role) || !!u.creatorOwner;
  if (!isCreator) return;
  try { if (localStorage.getItem(CREATOR_EVENT_KEY)) return; } catch { return; }

  let ev = null;
  try {
    const { events } = await api('GET', '/api/creator-events');
    ev = (events || []).find((e) => e.slug === 'creator-smp');
  } catch { return; }
  if (!ev) return;

  const inviteText = `I'm joining the first Tree Host Creator SMP on ${ev.dateLabel} — only ${ev.cap} spots for creators. If you make Minecraft videos, grab a spot: ${location.origin}/creator-smp`;
  const markSeen = () => { try { localStorage.setItem(CREATOR_EVENT_KEY, '1'); } catch {} };

  const { close } = openModal(`
    <h2>${ic('sparkle')} You're invited: the first Creator SMP</h2>
    <p class="muted" style="margin-top:-6px">Tree Host is running its first SMP just for creators — ${esc(ev.dateLabel)},
      ${ev.cap} spots. While you're online you have to be live or recording. No silent AFK.</p>
    <div class="grid2" style="margin:12px 0">
      <div class="stat"><div class="stat-num">${ev.spotsLeft}</div><div class="stat-label">spots left of ${ev.cap}</div></div>
      <div class="stat"><div class="stat-num">${esc((ev.dateLabel || '').split(' ')[0])}</div><div class="stat-label">${esc((ev.dateLabel || '').replace(/^\w+ /, ''))}</div></div>
    </div>
    <ul class="small muted" style="margin:0 0 6px;padding-left:18px;line-height:1.8">
      <li>Tree Host creators welcome — and bring other creators into the program.</li>
      <li>Free server slot, creator badge in-game, footage may be featured.</li>
    </ul>
    <div id="ce-status" class="small" style="min-height:18px"></div>
    <div class="modal-actions" style="flex-wrap:wrap">
      <button class="btn" id="ce-invite">Copy invite for creators</button>
      <button class="btn" data-close>Maybe later</button>
      <button class="btn primary" id="ce-claim" ${ev.joined || !ev.spotsLeft ? 'disabled' : ''}>${ev.joined ? (ev.spot && ev.spot.n ? `Spot #${ev.spot.n} — you're in` : "You're in") : 'Claim a spot'}</button>
    </div>`);

  const status = $('#ce-status', document);
  const say = (m, ok) => { if (status) { status.textContent = m || ''; status.style.color = ok ? 'var(--accent2)' : '#ff9d9d'; } };

  $('#ce-invite', document).addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(inviteText); e.target.textContent = 'Copied!'; setTimeout(() => (e.target.textContent = 'Copy invite for creators'), 1600); }
    catch { say('Copy this link instead: ' + location.origin + '/creator-smp.html'); }
  });

  $('#ce-claim', document)?.addEventListener('click', async () => {
    const btn = $('#ce-claim', document);
    btn.disabled = true;
    say('Claiming your spot…');
    try {
      const r = await api('POST', '/api/creator-events/creator-smp/join', {});
      markSeen();
      close();
      openModal(`
        <h2>${ic('check')} You're in the first Creator SMP</h2>
        <p class="muted" style="margin-top:-6px">${r.spot && r.spot.n ? `Spot #${r.spot.n} claimed` : 'Spot claimed'} — ${esc(r.dateLabel || 'December 10, 2026')}, ${r.cap} spots total.
          We'll whitelist you on the SMP server before then. While you're online: be live or recording.</p>
        <div class="modal-actions">
          <button class="btn" data-close>Close</button>
          <a class="btn primary" href="/creator-smp.html" target="_blank">Event page</a>
        </div>`);
    } catch (e) {
      say(e.message || 'Could not claim the spot.', false);
      btn.disabled = false;
    }
  });

  // Closing without claiming still counts as seen — it pops once, not on every visit.
  markSeen();
}
