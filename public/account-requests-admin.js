'use strict';
// Staff Console → Requests: the account data requests customers file on /account
// (src/account-requests.js). Exports are answered with a PDF of their data, deletions are
// approved through the normal account-deletion path. Staff have 14 days per request.

const arWhen = (ms) => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function consoleAccountRequests(body) {
  const canManage = hasPerm('users.manage');
  let last = null;

  const render = () => {
    const list = last || [];
    const pending = list.filter((r) => r.status === 'pending');
    const done = list.filter((r) => r.status !== 'pending');

    const row = (r) => {
      const late = r.daysLeft !== null && r.daysLeft < 0;
      const soon = r.daysLeft !== null && r.daysLeft <= 3;
      const due = r.status === 'pending'
        ? `<span class="${late ? 'code-warn' : soon ? '' : 'muted'}">due ${arWhen(r.dueAt)}${late ? ' — LATE' : soon ? ` (${r.daysLeft}d)` : ''}</span>`
        : `<span class="muted">${{ fulfilled: 'done', declined: 'declined', cancelled: 'cancelled' }[r.status] || r.status}${r.handledAt ? ` ${arWhen(r.handledAt)}` : ''}${r.handledByName ? ` by ${esc(r.handledByName)}` : ''}</span>`;
      const actions = r.status === 'pending' && canManage ? `
        <div class="actions-cell" style="white-space:nowrap">
          ${r.kind === 'export'
            ? `<button class="btn sm primary" data-send="${esc(r.id)}">Email the PDF</button>`
            : r.kind === 'mfa'
              ? `<button class="btn sm primary" data-mfa="${esc(r.id)}">Turn off two-factor</button>`
              : `<button class="btn sm danger" data-del="${esc(r.id)}">Approve deletion</button>`}
          <button class="btn sm" data-dec="${esc(r.id)}">Decline</button>
          <button class="btn sm" data-can="${esc(r.id)}">Cancel</button>
        </div>` : '';
      return `<tr>
        <td><span class="badge ${r.kind === 'delete' ? 'red' : r.kind === 'mfa' ? 'yellow' : 'blue'}">${esc(r.kindLabel || r.kind)}</span></td>
        <td><b>${esc(r.username)}</b><div class="small muted">${esc(r.email || '—')}</div>
          ${r.contact ? `<div class="small">Reach them at: ${esc(r.contact)}</div>` : ''}
          ${r.message ? `<div class="small muted" style="max-width:320px;white-space:normal">“${esc(r.message)}”</div>` : ''}</td>
        <td class="small">${r.user && r.user.exists ? `<a href="#people/${encodeURIComponent(r.userId)}">account</a>` : '<span class="muted">account gone</span>'}</td>
        <td class="small">${arWhen(r.createdAt)}</td>
        <td class="small">${due}</td>
        ${actions ? `<td>${actions}</td>` : '<td></td>'}
      </tr>`;
    };

    body.innerHTML = `
      <div class="stat-row">
        <div class="stat"><div class="stat-num">${pending.length}</div><div class="stat-label">Waiting</div></div>
        <div class="stat"><div class="stat-num">${pending.filter((r) => r.daysLeft !== null && r.daysLeft <= 3).length}</div><div class="stat-label">Due within 3 days</div></div>
        <div class="stat"><div class="stat-num">${done.length}</div><div class="stat-label">Handled</div></div>
      </div>
      <div class="card">
        <table><thead><tr><th>Request</th><th>Customer</th><th>Account</th><th>Filed</th><th>Due</th><th></th></tr></thead><tbody>
          ${pending.map(row).join('')}
          ${done.length ? `<tr><td colspan="6" class="muted small" style="padding-top:10px">Recently handled</td></tr>` + done.slice(0, 25).map(row).join('') : ''}
          ${!list.length ? `<tr><td colspan="6" class="muted">Nobody has asked for their data or deletion yet.</td></tr>` : ''}
        </tbody></table>
        <p class="hint" style="margin:10px 0 0">Customers file these under Account → Privacy &amp; your data. <b>Email the PDF</b> builds a full copy of
          everything we store about them and sends it to their email. <b>Approve deletion</b> runs the normal account deletion —
          plans cancelled, servers removed, sign-in ended — and the customer is emailed first. Declining emails them the reason;
          cancelling closes it silently. Everything has a 14-day window from the filing date.</p>
        <p class="hint" style="margin:6px 0 0"><b>Two-factor reset</b> requests come from the sign-in page, from people who got their
          password right but can't get a code. Check it's really them first (open the account: verified email, Discord, Minecraft
          name, payments, and the contact they gave). <b>Turn off two-factor</b> signs them out everywhere and emails them; they then
          sign in with just their password. These are due within 2 days, since the person is locked out.</p>
        ${!canManage ? '<p class="hint">You can see the queue; answering requests needs the Manage accounts permission.</p>' : ''}
      </div>`;

    const find = (id) => (last || []).find((r) => r.id === id);
    $$('[data-send]', body).forEach((b) => b.addEventListener('click', async () => {
      const r = find(b.dataset.send);
      if (!r || !confirm(`Email ${r.username} their full data export now?\n\nA PDF of everything we store about the account goes to ${r.email}. This closes the request.`)) return;
      b.disabled = true;
      try {
        await api('POST', `/api/admin/account-requests/${encodeURIComponent(r.id)}/export`);
        toast(`Export emailed to ${r.email}`);
        draw();
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    $$('[data-del]', body).forEach((b) => b.addEventListener('click', async () => {
      const r = find(b.dataset.del);
      if (!r) return;
      const why = prompt(`Delete ${r.username}'s account (${r.email})?\n\nThey asked for it themselves. This cancels their plans, removes their customer servers and ends their sign-in — the same as a staff deletion. Type a note for the record (optional):`);
      if (why === null) return;
      b.disabled = true;
      try {
        await api('POST', `/api/admin/account-requests/${encodeURIComponent(r.id)}/delete`, { note: why });
        toast(`${r.username}'s account is being deleted`);
        draw();
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    $$('[data-mfa]', body).forEach((b) => b.addEventListener('click', async () => {
      const r = find(b.dataset.mfa);
      if (!r || !(await confirmTwoFactorOff({ username: r.username, email: r.email, contact: r.contact, message: r.message, closesRequest: true }))) return;
      b.disabled = true;
      try {
        await api('POST', `/api/admin/account-requests/${encodeURIComponent(r.id)}/disable-2fa`);
        toast(`Two-factor sign-in is off for ${r.username}`);
        draw();
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    $$('[data-dec]', body).forEach((b) => b.addEventListener('click', async () => {
      const r = find(b.dataset.dec);
      if (!r) return;
      const note = prompt(`Decline ${r.username}'s ${{ export: 'data export', delete: 'deletion', mfa: 'two-factor reset' }[r.kind] || r.kind} request?\n\nThey get an email with this reason (or leave it blank):`);
      if (note === null) return;
      try {
        await api('POST', `/api/admin/account-requests/${encodeURIComponent(r.id)}/decline`, { note });
        toast('Request declined');
        draw();
      } catch (e) { toast(e.message, 'error'); }
    }));
    $$('[data-can]', body).forEach((b) => b.addEventListener('click', async () => {
      const r = find(b.dataset.can);
      if (!r || !confirm(`Cancel ${r.username}'s ${r.kind} request without telling them?`)) return;
      try {
        await api('POST', `/api/admin/account-requests/${encodeURIComponent(r.id)}/cancel`);
        toast('Request cancelled');
        draw();
      } catch (e) { toast(e.message, 'error'); }
    }));
  };

  const draw = async () => {
    body.innerHTML = '<div class="muted">Loading…</div>';
    try {
      last = await api('GET', '/api/admin/account-requests');
    } catch (e) {
      body.innerHTML = `<div class="warn-box">${esc(e.message)}</div>`;
      return;
    }
    render();
  };

  await draw();
}
