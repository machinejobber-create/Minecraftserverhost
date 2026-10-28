'use strict';
// Staff Console → Waitlist: the pre-launch queue (src/waitlist.js). The public page only ever shows
// names and Minecraft names; this is where staff see emails, referral codes and who paid to skip.

const wlWhen = (ms) => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function consoleWaitlist(body) {
  const state = { q: '', filter: 'all' };
  let last = null;

  const FILTERS = [
    ['all', 'Everyone'],
    ['waiting', 'Waiting'],
    ['paid', 'Skipped'],
    ['creator', 'Creators'],
    ['invited', 'Via invite'],
  ];

  const match = (e) => {
    if (state.filter === 'waiting' && e.paid) return false;
    if (state.filter === 'paid' && !e.paid) return false;
    if (state.filter === 'creator' && !e.creator) return false;
    if (state.filter === 'invited' && !e.referredBy) return false;
    const q = state.q.trim().toLowerCase();
    if (q && ![e.name, e.email, e.mcName, e.username].some((v) => String(v || '').toLowerCase().includes(q))) return false;
    return true;
  };

  const render = () => {
    body.innerHTML = `
      <div class="stat-row" data-wl-stats></div>
      <section class="waitlist-panel" aria-label="Waitlist entries">
        <div class="waitlist-toolbar">
          <div class="waitlist-filters" role="group" aria-label="Filter waitlist">
            ${FILTERS.map(([key, label]) => `<button type="button" data-f="${key}" aria-pressed="${key === state.filter}">${label}</button>`).join('')}
          </div>
          <label class="waitlist-search">
            ${ic('search')}
            <span class="sr-only">Search waitlist</span>
            <input id="wl-q" type="search" autocomplete="off"
              placeholder="Search name, email, Minecraft or account" value="${esc(state.q)}">
          </label>
        </div>
        <div class="waitlist-scroll" role="region" aria-label="Waitlist results" tabindex="0">
          <table class="waitlist-table">
            <thead><tr>
              <th scope="col">Place</th><th scope="col">Name</th><th scope="col">Email</th>
              <th scope="col">Account</th><th scope="col">Minecraft</th><th scope="col">Invites</th>
              <th scope="col">Status</th><th scope="col">Joined</th>
              <th scope="col"><span class="sr-only">Actions</span></th>
            </tr></thead>
            <tbody data-wl-rows></tbody>
          </table>
        </div>
        <div class="waitlist-note">
          <strong data-wl-count role="status"></strong>
          Paid skips come first, followed by creator accounts, friend invites and join order.
          Matching signup emails link to accounts automatically. Emails are visible only to staff.
          Removing an entry permanently removes its queue place.
        </div>
      </section>`;

    $$('[data-f]', body).forEach((button) => button.addEventListener('click', () => {
      state.filter = button.dataset.f;
      $$('[data-f]', body).forEach((filter) => filter.setAttribute('aria-pressed', filter === button));
      renderRows();
    }));
    $('#wl-q', body).addEventListener('input', (event) => {
      state.q = event.target.value;
      renderRows();
    });
    $('[data-wl-rows]', body).addEventListener('click', async (event) => {
      const button = event.target.closest('[data-rm]');
      if (!button || button.disabled) return;
      const entry = (last.entries || []).find((item) => item.id === button.dataset.rm);
      if (!entry || !confirm(`Remove ${entry.email} from the waitlist? Their place is gone for good.`)) return;
      button.disabled = true;
      try {
        await api('DELETE', `/api/admin/waitlist/${encodeURIComponent(entry.id)}`);
        toast(`${entry.email} removed.`);
        await draw();
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        button.disabled = false;
      }
    });
  };

  const renderRows = () => {
    const entries = last.entries || [];
    const rows = entries.filter(match);
    const empty = '<span class="waitlist-muted">&mdash;</span>';
    $('[data-wl-count]', body).textContent = `${rows.length} of ${entries.length} shown.`;
    $('[data-wl-rows]', body).innerHTML = rows.map((entry) => `
      <tr>
        <td class="waitlist-place">#${esc(entry.position)}</td>
        <th scope="row" class="waitlist-name">
          ${esc(entry.name)}
          ${entry.invitedBy ? `<div class="waitlist-muted waitlist-inviter">Invited by ${esc(entry.invitedBy)}</div>` : ''}
        </th>
        <td><a href="mailto:${esc(entry.email)}">${esc(entry.email)}</a></td>
        <td>${entry.userId
          ? `<a href="#people/${encodeURIComponent(entry.userId)}">${esc(entry.username || 'Linked account')}</a>`
          : empty}</td>
        <td>${entry.mcName ? esc(entry.mcName) : empty}</td>
        <td class="waitlist-invites">${esc(entry.refs || 0)}</td>
        <td><div class="waitlist-status">
          ${entry.paid
            ? '<span class="waitlist-badge is-skipped">Skipped</span>'
            : '<span class="waitlist-badge">Waiting</span>'}
          ${entry.creator ? '<span class="waitlist-badge is-creator">Creator</span>' : ''}
        </div></td>
        <td class="waitlist-joined">${esc(wlWhen(entry.createdAt))}</td>
        <td class="actions-cell">
          <button type="button" class="waitlist-remove" data-rm="${esc(entry.id)}"
            aria-label="Remove ${esc(entry.name)} from waitlist">Remove</button>
        </td>
      </tr>`).join('') || `<tr><td colspan="9" class="waitlist-empty">${entries.length
        ? 'No entries match these filters.'
        : 'Nobody has joined the waitlist yet.'}</td></tr>`;
  };

  const draw = async () => {
    const data = await api('GET', '/api/admin/waitlist');
    if (!last) render();
    last = data;
    const stats = data.stats || {};
    const count = stats.count || 0;
    const paid = stats.paid || 0;
    $('[data-wl-stats]', body).innerHTML = `
      <div class="stat"><div class="stat-num">${count}</div><div class="stat-label">On the list</div></div>
      <div class="stat"><div class="stat-num">${paid}</div><div class="stat-label">Paid to skip</div></div>
      <div class="stat"><div class="stat-num">${count ? Math.round((paid / count) * 100) : 0}%</div><div class="stat-label">Skip rate</div></div>
      <div class="stat"><div class="stat-num">${data.skipCents
        ? `$${(data.skipCents / 100).toFixed(data.skipCents % 100 ? 2 : 0)}` : '&mdash;'}</div>
        <div class="stat-label">Skip price</div></div>`;
    renderRows();
  };

  await draw();
}
