'use strict';

// Shared searchable replies are loaded from support-replies.js and support-replies.json.
function mailSupportQuickReplyControl(id, label = 'Quick replies') { return supportQuickReplyControl(id, label); }
const MAIL_SUPPORT_LINKS = [["home","Tree Host website","https://treehost.online"],["dashboard","Tree Host dashboard","https://demo.treehost.online"],["waitlist","Join the waitlist","https://demo.treehost.online/waitlist"],["contribute","Support Tree Host","https://demo.treehost.online/contribute"],["creators","Creator Program","https://demo.treehost.online/creators"],["creator-agreement","Creator agreement","https://demo.treehost.online/creator-agreement"],["security","Security policy","https://demo.treehost.online/security"],["jobs","Jobs","https://demo.treehost.online/jobs"]];
function mailSupportLinkControl(id) {
  return `<div class="support-link-tool">
    <label class="small muted" for="${id}">Attach a link</label>
    <select id="${id}" data-link-select aria-label="Choose a Tree Host page or custom link">
      <option value="">Choose a link…</option>
      ${MAIL_SUPPORT_LINKS.map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}
      <option value="custom">Custom link / invite…</option>
    </select>
    <div class="support-link-custom hidden" data-link-custom>
      <input type="text" maxlength="80" data-link-label placeholder="Link title (e.g. Your server invite)">
      <input type="url" maxlength="1000" data-link-url placeholder="https://…">
      <button type="button" class="btn sm" data-link-insert>Insert link</button>
    </div>
    <span class="small muted">Adds a clickable link to your message draft.</span>
  </div>`;
}
function insertMAILSupportLink(textarea, label, url) {
  let parsed;
  try { parsed = new URL(String(url || '').trim()); } catch { toast('Enter a valid link URL.', 'error'); return; }
  if (!['https:', 'http:'].includes(parsed.protocol)) { toast('Links must use http or https.', 'error'); return; }
  const safeLabel = String(label || 'Open link').replace(/[\[\]\\\\\r\n]/g, '').trim().slice(0, 80) || 'Open link';
  const safeUrl = parsed.href.replace(/\)/g, '%29');
  const line = `[${safeLabel}](${safeUrl})`;
  textarea.value = textarea.value.trim() ? `${textarea.value.trim()}\n\n${line}` : line;
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  textarea.focus();
}
function bindMAILSupportLinks(root, textarea) {
  const select = root && root.querySelector('[data-link-select]');
  const custom = root && root.querySelector('[data-link-custom]');
  if (!select || !textarea) return;
  select.addEventListener('change', () => {
    const item = MAIL_SUPPORT_LINKS.find(([key]) => key === select.value);
    if (item) { insertMAILSupportLink(textarea, item[1], item[2]); select.value = ''; }
    custom.classList.toggle('hidden', select.value !== 'custom');
  });
  root.querySelector('[data-link-insert]')?.addEventListener('click', () => {
    const label = root.querySelector('[data-link-label]').value;
    const url = root.querySelector('[data-link-url]').value;
    const before = textarea.value;
    insertMAILSupportLink(textarea, label, url);
    if (textarea.value !== before) {
      root.querySelector('[data-link-label]').value = '';
      root.querySelector('[data-link-url]').value = '';
      select.value = '';
      custom.classList.add('hidden');
    }
  });
}

function bindMAILSupportQuickReply(button, textarea, context = {}) {
  bindSupportQuickReply(button, textarea, context);
}

// Staff Console → Mail: each staff member's own work inbox (name@treehost.online, only they see it) plus the team
// inboxes (support@, billing@, dmca@, promotion@treehost.online) for staff with Mail permission, plus
// security@, which only "See the Security dashboard" opens - Mail permission alone never shows it.
// Email arrives through Resend receiving (src/mailbox.js); staff read it here and reply from the same address.
// Signing in to Tree Host is signing in to your work email. Every email is shown as plain text (the server turns HTML
// mail into text), so nothing in an email can run here.

const teamMail = {
  box: '', status: 'open', q: '', list: [], current: null, info: null, poll: null,
  selected: new Set(), listQuery: null, listRequest: 0, bulkBusy: false,
};
const mailListQuery = () => new URLSearchParams({
  status: teamMail.status, box: teamMail.box, q: teamMail.q, assigned: teamMail.assigned || '',
}).toString();
const mailTime = (t) => {
  const d = new Date(t);
  return Date.now() - t < 86400000 ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};
const mailSize = (n) => (!n ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
async function mailReadAttachments(input) {
  const files = [...(input && input.files || [])];
  if (files.length > 5) throw new Error('Attach no more than 5 files.');
  const total = files.reduce((n, f) => n + f.size, 0);
  if (files.some((f) => f.size > 5 * 1024 * 1024) || total > 10 * 1024 * 1024) throw new Error('Each file must be 5 MB or less and all attachments together must be 10 MB or less.');
  return Promise.all(files.map((file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read ' + file.name + '.'));
    reader.onload = () => resolve({ name: file.name, type: file.type || 'application/octet-stream', content: String(reader.result || '').split(',')[1] || '' });
    reader.readAsDataURL(file);
  })));
}
function mailAttachmentPicker(id) {
  return '<label class="tm-filepick">' + ic('paperclip') + ' Attach files <input id="' + id + '" type="file" accept=".pdf,.txt,.csv,.rtf,.jpg,.jpeg,.png,.gif,.webp,.zip,.doc,.docx,.xls,.xlsx,.ppt,.pptx" multiple hidden><span class="small muted">Up to 5 files · 5 MB each · 10 MB total</span></label><div class="tm-filelist" id="' + id + '-list"></div>';
}
function mailDrawPickedFiles(input) {
  const list = input && document.getElementById(input.id + '-list');
  if (list) list.textContent = [...input.files].map((f) => f.name + ' · ' + mailSize(f.size)).join('  |  ');
}
// Unsent replies and new emails are kept per conversation in this browser, so switching emails doesn't lose them.
const mailDraft = {
  key: (id) => `th-mail-draft:${(state.me && state.me.user && state.me.user.id) || ''}:${id}`,
  get(id) { try { return localStorage.getItem(this.key(id)) || ''; } catch { return ''; } },
  set(id, v) { try { if (String(v || '').trim()) localStorage.setItem(this.key(id), v); else localStorage.removeItem(this.key(id)); } catch {} },
  clear(id) { try { localStorage.removeItem(this.key(id)); } catch {} },
};
/** Ctrl+Enter (Cmd+Enter on a Mac) sends from any textarea in Mail. */
const sendOnCtrlEnter = (textarea, form) => textarea && textarea.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); }
});
/** Account → Mail settings, opened from inside Mail. */
async function openMailSettings() {
  await openAccount();
  const card = document.querySelector('#acc-mail-profile');
  if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
/** The addresses I may send new email from: my work address first, then the team inboxes if I may answer them. */
const mailFromChoices = () => {
  const i = teamMail.info || {};
  return [...(i.mine ? [i.mine] : []), ...(i.canSend ? i.boxes || [] : [])];
};

async function consoleMail(body, sub) {
  teamMail.body = body;
  teamMail.selected.clear();
  teamMail.listQuery = null;
  body.innerHTML = `
    <div class="ac tm">
      <aside class="ac-side">
        <div class="ac-tools">
          <div class="tm-boxes" id="tm-boxes"></div>
          <div class="tm-searchrow">
            <input type="search" id="tm-q" placeholder="Search…" title="Search by sender or subject" aria-label="Search by sender or subject" value="${esc(teamMail.q)}">
            <span id="tm-actions" class="tm-actions"></span>
          </div>
          <div class="tm-filters">
            <div class="tm-seg" role="group" aria-label="Status">${[['open', 'Open'], ['closed', 'Closed'], ['all', 'All']].map(([k, l]) => `<button class="${teamMail.status === k ? 'on' : ''}" data-mf="${k}">${l}</button>`).join('')}</div>
            <div class="tm-seg" role="group" aria-label="Assigned" id="tm-assignf"></div>
          </div>
          <div class="tm-selection" id="tm-selection" hidden>
            <label><input type="checkbox" id="tm-select-all"> Select all shown</label>
            <span class="small muted" id="tm-selected-count" role="status"></span>
            <div class="tm-bulk-actions" id="tm-bulk-actions" role="group" aria-label="Selected conversations" hidden>
              <button type="button" class="btn sm" data-mail-action="read">Mark read</button>
              <button type="button" class="btn sm" data-mail-action="unread">Mark unread</button>
              <button type="button" class="btn sm" data-mail-action="close">Close</button>
              <button type="button" class="btn sm" data-mail-action="reopen">Reopen</button>
              <button type="button" class="btn sm danger" data-mail-action="delete">Delete</button>
            </div>
          </div>
        </div>
        <div class="ac-list" id="tm-list"><div class="muted" style="padding:12px">Loading…</div></div>
      </aside>
      <section class="ac-main" id="tm-main"><div class="ac-empty">${ic('mail')}<p>Pick an email on the left.<br><span class="muted small">Email to your @treehost.online address lands here.</span></p></div></section>
    </div>`;
  let typing;
  $('#tm-q', body).addEventListener('input', (e) => {
    teamMail.q = e.target.value.trim();
    clearMailSelection();
    clearTimeout(typing);
    typing = setTimeout(loadMailList, 250);
  });
  $$('[data-mf]', body).forEach((b) => b.addEventListener('click', () => {
    teamMail.status = b.dataset.mf;
    clearMailSelection();
    $$('[data-mf]', body).forEach((x) => x.classList.toggle('on', x === b));
    loadMailList();
  }));
  $('#tm-select-all', body).addEventListener('change', (e) => {
    teamMail.selected.clear();
    if (e.target.checked) {
      for (const checkbox of $$('[data-mail-select]', body)) teamMail.selected.add(checkbox.dataset.mailSelect);
    }
    drawMailSelection();
  });
  $$('[data-mail-action]', body).forEach((b) => b.addEventListener('click', () => bulkMail(b.dataset.mailAction)));
  if (!(await loadMailList())) return;
  if (sub === 'accounts') drawWorkEmails();
  else {
    const open = sub || (teamMail.current && teamMail.current.id);
    if (open) openMail(open);
  }
  // Refreshing (list and the open email) is done by mail-live.js every few seconds while the tab is visible.
  clearInterval(teamMail.poll);
}

async function loadMailList() {
  const qs = mailListQuery();
  const request = ++teamMail.listRequest;
  const list = $('#tm-list');
  let failed = null;
  const d = await api('GET', `/api/admin/mail?${qs}`).catch((e) => { failed = e; return null; });
  if (request !== teamMail.listRequest || qs !== mailListQuery() || list !== $('#tm-list')) return true;
  if (!d) {
    // Keep a loaded inbox and its selections through a temporary refresh failure.
    if (teamMail.listQuery === qs && failed && (!failed.status || failed.status >= 500)) return false;
    // No work email and no team inboxes: say how to get one instead of an empty screen.
    if (list && failed) list.innerHTML = `<div class="muted small" style="padding:14px">${esc(failed.message)}</div>`;
    teamMail.listQuery = null;
    clearMailSelection();
    const main = $('#tm-main');
    if (main && failed) main.innerHTML = `<div class="ac-empty">${ic('mail')}<p>${esc(failed.message)}</p></div>`;
    return false;
  }
  teamMail.info = d;
  teamMail.list = d.threads;
  teamMail.listQuery = qs;
  drawMailBoxes();
  drawMailList();
  return true;
}

/** Who an email in this inbox can be handed to. security@ has its own list: mail.read is not what opens it. */
function mailAssignees(box) {
  const i = teamMail.info || {};
  return ((i.assignableIn || {})[box]) || i.assignable || [];
}

function drawMailBoxes() {
  const el = $('#tm-boxes');
  const i = teamMail.info;
  if (!el || !i) return;
  const chips = [
    ...(i.mine && i.boxes.length ? [{ id: '', label: 'All', title: 'Every inbox you can see', unread: i.unread }] : []),
    ...(i.mine ? [{ id: i.mine.id, label: 'My inbox', title: i.mine.address, unread: i.mine.unread, me: true }] : []),
    ...(!i.mine && i.boxes.length ? [{ id: '', label: 'All', title: 'All team inboxes', unread: i.unread }] : []),
    ...i.boxes.map((b) => ({ id: b.id, label: `${b.id}@`, title: b.restricted ? `${b.address} - only staff who can see the Security dashboard` : b.address, unread: b.unread, restricted: b.restricted })),
  ];
  // Other staff members' work inboxes (Read staff work inboxes permission): one menu instead of a chip each, since
  // the list grows with the team. Read only; every email opened there is logged.
  const staff = i.staffBoxes || [];
  const onStaff = staff.find((b) => b.id === teamMail.box);
  el.innerHTML = chips.map((b) => `<button class="chip ${teamMail.box === b.id ? 'on' : ''} ${b.me ? 'tm-me' : ''} ${b.restricted ? 'tm-restricted' : ''}" data-box="${esc(b.id)}" title="${esc(b.title)}">${b.me ? ic('user') : b.restricted ? ic('shield') : ''}${esc(b.label)}${b.unread ? ` <span class="sc-dot">${b.unread}</span>` : ''}</button>`).join('')
    + (staff.length ? `<select id="tm-staffbox" class="tm-staffbox ${onStaff ? 'on' : ''}" title="Staff work inboxes (read only, every open is logged)">
        <option value="">${staff.length} staff inbox${staff.length === 1 ? '' : 'es'}…</option>
        ${staff.map((b) => `<option value="${esc(b.id)}" ${onStaff === b ? 'selected' : ''}>${esc(b.name || b.username)} · ${esc(b.id)}@</option>`).join('')}
      </select>` : '');
  $$('[data-box]', el).forEach((b) => b.addEventListener('click', () => {
    teamMail.box = b.dataset.box;
    clearMailSelection();
    loadMailList();
  }));
  const sb = $('#tm-staffbox', el);
  if (sb) sb.addEventListener('change', () => {
    teamMail.box = sb.value;
    clearMailSelection();
    loadMailList();
  });
  // Assigned filters (team inboxes only): everything, assigned to me, nobody's yet.
  const af = $('#tm-assignf');
  if (af) {
    af.hidden = !i.boxes.length || !!onStaff || (i.mine && teamMail.box === i.mine.id);
    af.innerHTML = [['', 'Anyone'], ['me', `Mine${i.assignedToMe ? ` <span class="sc-dot">${i.assignedToMe}</span>` : ''}`], ['none', 'Unassigned']]
      .map(([k, l]) => `<button class="${(teamMail.assigned || '') === k ? 'on' : ''}" data-ma="${k}" title="${k === 'me' ? 'Team email assigned to you' : k === 'none' ? 'Team email nobody has taken yet' : 'All email'}">${l}</button>`).join('');
    $$('[data-ma]', af).forEach((b) => b.addEventListener('click', () => {
      teamMail.assigned = b.dataset.ma;
      clearMailSelection();
      loadMailList();
    }));
  }
  const act = $('#tm-actions');
  if (act && !act.dataset.ready) {
    act.dataset.ready = '1';
    act.innerHTML = `${mailFromChoices().length ? `<button class="btn sm primary" id="tm-new" title="New email">${ic('plus')} New</button>` : ''}<button class="btn sm icon" id="tm-settings" title="Mail settings: signature, out-of-office" aria-label="Mail settings">${ic('gear')}</button>${i.canViewAccounts ? `<button class="btn sm icon" id="tm-accounts" title="Work emails for staff" aria-label="Work emails">${ic('users')}</button>` : ''}`;
    const nb = $('#tm-new', act);
    if (nb) nb.addEventListener('click', () => drawNewMail());
    $('#tm-settings', act).addEventListener('click', () => openMailSettings());
    const ab = $('#tm-accounts', act);
    if (ab) ab.addEventListener('click', () => drawWorkEmails());
  }
}

function clearMailSelection() {
  teamMail.selected.clear();
  drawMailSelection();
}

function drawMailSelection() {
  const controls = $('#tm-selection');
  if (!controls) return;
  const checkboxes = $$('[data-mail-select]', $('#tm-list'));
  const currentList = teamMail.listQuery === mailListQuery();
  const count = teamMail.selected.size;
  const all = $('#tm-select-all', controls);
  controls.hidden = !checkboxes.length || !currentList;
  all.disabled = teamMail.bulkBusy || !currentList;
  all.checked = count > 0 && count === checkboxes.length;
  all.indeterminate = count > 0 && count < checkboxes.length;
  const countLabel = $('#tm-selected-count', controls);
  const label = count ? `${count} selected` : '';
  if (countLabel.textContent !== label) countLabel.textContent = label;
  $('#tm-bulk-actions', controls).hidden = !count;
  for (const button of $$('[data-mail-action]', controls)) button.disabled = teamMail.bulkBusy || !count;
  for (const box of checkboxes) {
    box.checked = teamMail.selected.has(box.dataset.mailSelect);
    box.disabled = teamMail.bulkBusy || !currentList;
  }
}

function confirmMailDelete(count) {
  const noun = count === 1 ? 'conversation' : 'conversations';
  const dialog = document.createElement('dialog');
  dialog.className = 'modal tm-delete-dialog';
  dialog.setAttribute('aria-labelledby', 'tm-delete-title');
  dialog.setAttribute('aria-describedby', 'tm-delete-description');
  dialog.innerHTML = `
    <h2 id="tm-delete-title">Delete ${count} ${noun}?</h2>
    <p id="tm-delete-description" class="muted">Every message in the selected ${noun} will be permanently deleted.</p>
    <form class="modal-actions" method="dialog">
      <button type="submit" class="btn" value="cancel" autofocus>Cancel</button>
      <button type="submit" class="btn danger" value="delete">Delete ${noun}</button>
    </form>`;

  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      const confirmed = dialog.returnValue === 'delete';
      dialog.remove();
      resolve(confirmed);
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  });
}

async function bulkMail(action) {
  if (teamMail.bulkBusy || !teamMail.selected.size || teamMail.listQuery !== mailListQuery()) return;
  const ids = [...teamMail.selected];
  if (action === 'delete' && !(await confirmMailDelete(ids.length))) return;

  teamMail.bulkBusy = true;
  drawMailSelection();
  try {
    const { updated, skipped } = await api('POST', '/api/admin/mail/bulk', { action, ids });
    for (const id of updated) teamMail.selected.delete(id);
    for (const { id } of skipped) teamMail.selected.delete(id);

    if (action !== 'read' && updated.includes(teamMail.current?.id)) {
      const current = teamMail.current;
      teamMail.current = null;
      const main = $('#tm-main');
      if (main && location.hash === `#mail/${current.id}`) {
        history.replaceState(null, '', '#mail');
        main.innerHTML = `<div class="ac-empty">${ic('mail')}<p>Pick another email on the left.</p></div>`;
      }
    }
    const verb = { read: 'Marked as read', unread: 'Marked as unread', close: 'Closed', reopen: 'Reopened', delete: 'Deleted' }[action];
    const summary = `${verb} ${updated.length} conversation${updated.length === 1 ? '' : 's'}.`;
    const readOnly = skipped.filter((item) => item.reason === 'read-only').length;
    const unavailable = skipped.length - readOnly;
    const details = [readOnly && `${readOnly} read-only`, unavailable && `${unavailable} no longer available`].filter(Boolean).join(', ');
    toast(skipped.length ? `${summary} Skipped ${skipped.length} (${details}).` : summary, skipped.length ? 'error' : 'info');
    await loadMailList();
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    teamMail.bulkBusy = false;
    drawMailSelection();
  }
}

function drawMailList() {
  const el = $('#tm-list');
  if (!el) return;
  const i = teamMail.info || {};
  const focused = document.activeElement?.dataset?.mailSelect;
  const selectable = new Set(teamMail.list.filter((t) => t.canChange).map((t) => t.id));
  for (const id of teamMail.selected) if (!selectable.has(id)) teamMail.selected.delete(id);
  const cfg = i.configured;
  const setup = cfg && !cfg.receiving
    ? `<div class="tm-setup small">${ic('alert')} Receiving isn't switched on yet: set <code>TREEHOST_RESEND_INBOUND_SECRET</code> and point the domain's MX at Resend.</div>` : '';
  const problem = i.problem
    ? `<div class="tm-setup small">${ic('alert')} Received email couldn't be read: ${esc(i.problem.message)}. Those emails show their sender and subject; the text appears once it works.</div>` : '';
  const away = i.prefs && i.prefs.autoReplyOn
    ? `<div class="tm-away small">${ic('clock')} Your out-of-office reply is on. <a href="#" id="tm-away-edit">Change</a></div>` : '';
  const me = i.mine && !teamMail.q
    ? `<div class="tm-myaddr small muted">Your address: <b>${esc(i.mine.address)}</b> <button class="btn sm" id="tm-copy" title="Copy your address">${ic('copy')}</button></div>` : '';
  el.innerHTML = setup + problem + away + me + (teamMail.list.length
    ? teamMail.list.map((t) => `<div class="tm-row">
      ${t.canChange ? `<label class="tm-row-select"><input type="checkbox" data-mail-select="${esc(t.id)}" aria-label="Select conversation: ${esc(t.subject)}"></label>` : ''}
      <button class="ac-item ${teamMail.current?.id === t.id ? 'active' : ''} ${t.unread ? 'unread' : ''}" data-mail="${esc(t.id)}">
        <div class="ac-item-top"><b>${esc(t.contactName || t.contact)}</b><span class="small muted">${mailTime(t.updatedAt)}</span></div>
        <div class="ac-item-subject">${esc(t.subject)}</div>
        <div class="ac-item-sub">${t.lastDir === 'out' ? 'You: ' : ''}${esc(t.preview)}</div>
        <div class="ac-item-meta"><span class="badge ${t.personal ? 'tm-me' : ''}">${t.personal ? 'My inbox' : `${esc(t.box)}@`}</span>${t.status === 'closed' ? '<span class="badge">Closed</span>' : ''}${t.assignee ? `<span class="badge tm-assignee" title="Assigned to ${esc(t.assignee.username)}">${ic('user')} ${t.assignee.userId === state.me.user.id ? 'You' : esc(t.assignee.username)}</span>` : t.status === 'open' && (i.boxes || []).some((b) => b.id === t.box) ? '<span class="small tm-unassigned">Unassigned</span>' : ''}${t.count > 1 ? `<span class="small muted">${t.count}</span>` : ''}${t.unread ? `<span class="sc-dot">${t.unread}</span>` : ''}</div>
      </button></div>`).join('')
    : `<div class="muted small" style="padding:14px">${teamMail.q ? 'Nothing matches.' : teamMail.status === 'open' ? 'Inbox zero. Nice.' : 'No emails here.'}</div>`);
  $$('[data-mail]', el).forEach((b) => b.addEventListener('click', () => openMail(b.dataset.mail)));
  for (const checkbox of $$('[data-mail-select]', el)) {
    checkbox.addEventListener('change', () => {
      const id = checkbox.dataset.mailSelect;
      if (checkbox.checked) teamMail.selected.add(id);
      else teamMail.selected.delete(id);
      drawMailSelection();
    });
  }
  drawMailSelection();
  if (focused) $$('[data-mail-select]', el).find((box) => box.dataset.mailSelect === focused)?.focus({ preventScroll: true });
  const cp = $('#tm-copy', el);
  if (cp) cp.addEventListener('click', () => {
    navigator.clipboard.writeText(i.mine.address).then(() => toast(`Copied ${i.mine.address}`), () => toast(i.mine.address));
  });
  const ae = $('#tm-away-edit', el);
  if (ae) ae.addEventListener('click', (e) => { e.preventDefault(); openMailSettings(); });
}

function renderMailBody(raw) {
  const text = String(raw || '').trim() || '(empty email)';
  if (window.TreeHostMarkdown && typeof window.TreeHostMarkdown.render === 'function') {
    return window.TreeHostMarkdown.render(text, { docHref: () => '#' });
  }
  return `<p>${esc(text).replace(/\n/g, '<br>')}</p>`;
}

async function openMail(id) {
  const t = await api('GET', `/api/admin/mail/${encodeURIComponent(id)}`).catch((e) => toast(e.message, 'error'));
  const main = $('#tm-main');
  if (!t || !main) return;
  teamMail.current = t;
  if (location.hash.slice(1) !== `mail/${t.id}`) history.replaceState(null, '', `#mail/${t.id}`);
  const item = teamMail.list.find((x) => x.id === t.id);
  if (item && item.unread) { item.unread = 0; drawMailList(); drawMailBoxes(); }
  $$('.ac-item', $('#tm-list')).forEach((b) => b.classList.toggle('active', b.dataset.mail === t.id));
  const authWarn = (m) => m.auth && (m.auth.spf === 'fail' || m.auth.dkim === 'fail' || m.auth.dmarc === 'fail')
    ? `<div class="tm-warn small">${ic('alert')} This email failed sender checks (SPF/DKIM/DMARC). It may not really be from ${esc(m.from)}. Don't trust links or requests in it.</div>` : '';
  const blocked = (teamMail.info && teamMail.info.blocked || []).includes(t.contact);
  const addr = `${t.box}@${(teamMail.info && teamMail.info.mine && teamMail.info.mine.address.split('@')[1]) || 'treehost.online'}`;
  const others = t.othersInbox
    ? `<div class="tm-warn small" style="margin:10px 16px 0">${ic('eye')} You're reading ${esc(t.othersInbox.username || 'a former staff member')}'s work inbox (${esc(t.othersInbox.address)}). Read only. Opening it was written to the Action logs.</div>` : '';
  main.innerHTML = `${others}
    <div class="ac-head">
      <div style="min-width:0"><div class="ac-head-title"><b>${esc(t.subject)}</b></div>
        <div class="ac-head-sub small muted">${esc(t.contactName ? `${t.contactName} <${t.contact}>` : t.contact)} · to ${t.othersInbox ? esc(t.othersInbox.address) : t.owner ? 'you' : `${esc(t.box)}@`}</div></div>
      <div style="display:flex;gap:6px;align-items:center">
        ${hasPerm('mail.block') ? `<button class="btn sm ${blocked ? 'danger' : ''}" id="tm-block">${blocked ? 'Unblock sender' : 'Block sender'}</button>` : ''}
        ${!t.owner && teamMail.info && teamMail.info.canAssign ? `<select id="tm-assign" class="tm-assign" title="Who is handling this email">
          <option value="">Unassigned</option>
          ${mailAssignees(t.box).map((s) => `<option value="${esc(s.id)}" ${t.assignee && t.assignee.userId === s.id ? 'selected' : ''}>${s.id === state.me.user.id ? 'Me' : esc(s.name || s.username)}${s.name && s.id !== state.me.user.id ? ` (${esc(s.username)})` : ''}</option>`).join('')}
        </select>` : t.assignee ? `<span class="badge tm-assignee">${ic('user')} ${esc(t.assignee.username)}</span>` : ''}
        ${t.canReply ? `<button class="btn sm" id="tm-unread" title="Keep it bold in the list until you open it again">Mark unread</button>` : ''}
        ${t.canDelete ? `<button class="btn sm danger" id="tm-delete">Delete</button>` : ''}
        ${t.canReply ? `<button class="btn sm" id="tm-status">${t.status === 'closed' ? 'Reopen' : `${ic('check')} ${t.owner ? 'Done' : 'Close'}`}</button>` : ''}
      </div>
    </div>
    <div class="tm-thread" id="tm-thread">
      ${t.messages.map((m) => `<article class="tm-msg ${m.dir} ${m.pending ? 'tm-pending' : ''} ${m.auto ? 'tm-auto' : ''}">
        <div class="tm-msg-head">${m.avatarUrl ? `<img class="tm-avatar" src="${esc(m.avatarUrl)}" alt="" loading="lazy">` : ''}<b>${esc(m.dir === 'out' ? `${m.by || 'Tree Host'} (${m.from})` : m.fromName ? `${m.fromName} <${m.from}>` : m.from)}</b><span class="small muted">${new Date(m.at).toLocaleString()}</span></div>
        ${m.dir === 'in' ? authWarn(m) : ''}
        <div class="tm-body"></div>
        ${m.attachments && m.attachments.length ? `<div class="tm-att small muted">${ic('clip')} ${m.attachments.map((a) => a.downloadUrl ? `<a href="${esc(a.downloadUrl)}" download>${ic('download')} ${esc(a.name)}${a.size ? ` (${mailSize(a.size)})` : ''}</a>` : `${esc(a.name)}${a.size ? ` (${mailSize(a.size)})` : ''}`).join(' · ')}${m.attachments.some((a) => !a.downloadUrl) ? '<br><span>Some received attachments are retained by the email provider and are not downloadable here yet.</span>' : ''}</div>` : ''}
      </article>`).join('')}
    </div>
    ${t.canReply ? `<form class="tm-reply" id="tm-reply">
      ${mailSupportQuickReplyControl("tm-quick-reply")}${mailSupportLinkControl("tm-support-link")}
      <textarea id="tm-text" rows="5" placeholder="Reply to ${esc(t.contact)} from ${esc(addr)}… (Ctrl+Enter sends)" required></textarea>${mailAttachmentPicker("tm-reply-files")}
      <div class="tm-reply-bar"><span class="small muted">Signed as ${esc((teamMail.info && teamMail.info.prefs && teamMail.info.prefs.signatureName) || state.me.user.username)} · <a href="#" class="tm-sig-edit">change</a></span>
        <label class="small"><input type="checkbox" id="tm-close" ${teamMail.info && teamMail.info.prefs && teamMail.info.prefs.closeAfterSend ? 'checked' : ''}> ${t.owner ? 'Mark done' : 'Close'} after sending</label>
        <button class="btn primary" type="submit">${ic('mail')} Send</button></div>
    </form>` : ''}`;
  $$('.tm-body', main).forEach((el, i) => { el.innerHTML = mailBodyHtml(t, t.messages[i]); });
  const th = $('#tm-thread', main);
  th.scrollTop = th.scrollHeight;
  const sb = $('#tm-status', main);
  if (sb) sb.addEventListener('click', async () => {
    const r = await api('POST', `/api/admin/mail/${encodeURIComponent(t.id)}/status`, { status: t.status === 'closed' ? 'open' : 'closed' }).catch((e) => toast(e.message, 'error'));
    if (r) { toast(r.status === 'closed' ? 'Done.' : 'Reopened.'); await loadMailList(); openMail(t.id); }
  });
  const blockBtn = $('#tm-block', main);
  if (blockBtn) blockBtn.addEventListener('click', async () => {
    const isBlocked = (teamMail.info && teamMail.info.blocked || []).includes(t.contact);
    const r = await api(isBlocked ? 'DELETE' : 'POST', isBlocked ? `/api/admin/mail/block/${encodeURIComponent(t.contact)}` : '/api/admin/mail/block', { address: t.contact }).catch((e) => toast(e.message, 'error'));
    if (!r) return;
    toast(isBlocked ? `Unblocked ${t.contact}.` : `Blocked ${t.contact}.`);
    await loadMailList();
    openMail(t.id);
  });
  const assignSel = $('#tm-assign', main);
  if (assignSel) assignSel.addEventListener('change', async () => {
    const userId = assignSel.value || null;
    const r = await api('POST', `/api/admin/mail/${encodeURIComponent(t.id)}/assign`, { userId }).catch((e) => toast(e.message, 'error'));
    if (!r) { assignSel.value = t.assignee ? t.assignee.userId : ''; return; }
    t.assignee = r.assignee;
    toast(r.assignee ? `Assigned to ${r.assignee.userId === state.me.user.id ? 'you' : r.assignee.username}.` : 'Unassigned.');
    loadMailList();
  });
  const unreadBtn = $('#tm-unread', main);
  if (unreadBtn) unreadBtn.addEventListener('click', async () => {
    const r = await api('POST', `/api/admin/mail/${encodeURIComponent(t.id)}/unread`).catch((e) => toast(e.message, 'error'));
    if (!r) return;
    teamMail.current = null;
    history.replaceState(null, '', '#mail');
    main.innerHTML = `<div class="ac-empty">${ic('mail')}<p>Marked as unread.</p></div>`;
    loadMailList();
  });
  const sigEdit = $('.tm-sig-edit', main);
  if (sigEdit) sigEdit.addEventListener('click', (e) => { e.preventDefault(); openMailSettings(); });
  const form = $('#tm-reply', main);
  if (form) {
    const ta = $('#tm-text', form);
    bindMAILSupportQuickReply($('#tm-quick-reply', form), ta, { name: t.fromName || String(t.contact || '').split('@')[0], email: t.contact || '', username: t.fromName || '', ticket: t.subject || '' });
    bindMAILSupportLinks(form, ta);
    ta.value = mailDraft.get(t.id);
    ta.addEventListener('input', () => mailDraft.set(t.id, ta.value));
    $('#tm-reply-files', form).addEventListener('change', () => mailDrawPickedFiles($('#tm-reply-files', form)));
    sendOnCtrlEnter(ta, form);
  }
  if (form) form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    if (btn.disabled) return;
    btn.disabled = true;
    let attachments;
    try { attachments = await mailReadAttachments($('#tm-reply-files', form)); } catch (err) { toast(err.message, 'error'); btn.disabled = false; return; }
    const r = await api('POST', `/api/admin/mail/${encodeURIComponent(t.id)}/reply`, { text: $('#tm-text', form).value, close: $('#tm-close', form).checked, attachments }).catch((err) => toast(err.message, 'error'));
    btn.disabled = false;
    if (!r) return;
    mailDraft.clear(t.id);
    toast(`Sent to ${t.contact}.`);
    const newMsg = { id: r.id || t.id, dir: 'out', by: state.me.user.username, from: `${t.box}@${(teamMail.info && teamMail.info.mine && teamMail.info.mine.address.split('@')[1]) || 'treehost.online'}`, at: Date.now(), text: $('#tm-text', form).value, attachments: [] };
    t.messages.push(newMsg);
    t.updatedAt = Date.now();
    t.unread = 0;
    teamMail.current = t;
    await loadMailList();
    openMail(t.id);
  });
  const del = $('#tm-delete', main);
  if (del) del.addEventListener('click', async () => {
    if (!confirm(`Delete this email thread with ${t.contact}?`)) return;
    const r = await api('DELETE', `/api/admin/mail/${encodeURIComponent(t.id)}`).catch((err) => toast(err.message, 'error'));
    if (!r) return;
    toast('Thread deleted.');
    await loadMailList();
    const next = teamMail.list[0];
    if (next) openMail(next.id);
    else {
      teamMail.current = null;
      $('#tm-main').innerHTML = `<div class="ac-empty">${ic('mail')}<p>Thread deleted.<br><span class="muted small">Pick another email on the left.</span></p></div>`;
    }
  });
}

function drawNewMail() {
  const main = $('#tm-main');
  const from = mailFromChoices();
  if (!main || !from.length) return;
  teamMail.current = null;
  $$('.ac-item', $('#tm-list')).forEach((b) => b.classList.remove('active'));
  const pick = from.find((b) => b.id === teamMail.box) || from[0];
  main.innerHTML = `
    <div class="ac-head"><div class="ac-head-title"><b>New email</b></div></div>
    <form class="tm-new" id="tm-newform">
      <label>From <select id="tm-from">${from.map((b) => `<option value="${esc(b.id)}" ${b === pick ? 'selected' : ''}>${esc(b.address)}</option>`).join('')}</select></label>
      <label>To <input type="email" id="tm-to" list="tm-work-recipients" required placeholder="name@example.com"><datalist id="tm-work-recipients">${(teamMail.info?.recipients || []).map((r) => `<option value="${esc(r.address)}">${esc(r.name || r.username)}</option>`).join('')}</datalist><span class="small muted">Tree Host staff work addresses are delivered internally.</span></label>
      <label>Subject <input type="text" id="tm-subj" required maxlength="300"></label>
      ${mailSupportQuickReplyControl("tm-new-quick-reply")}
      <textarea id="tm-body" rows="10" required placeholder="Write your email… (Ctrl+Enter sends)"></textarea>${mailAttachmentPicker("tm-new-files")}
      ${mailSupportLinkControl("tm-new-support-link")}
      <div class="tm-reply-bar"><span class="small muted">Signed as ${esc((teamMail.info && teamMail.info.prefs && teamMail.info.prefs.signatureName) || state.me.user.username)} · <a href="#" class="tm-sig-edit">change</a></span><button class="btn primary" type="submit">${ic('mail')} Send</button></div>
    </form>`;
  const nf = $('#tm-newform', main);
  // The unsent new email survives switching away and back.
  let saved = {};
  try { saved = JSON.parse(mailDraft.get('new') || '{}'); } catch {}
  for (const [k, sel] of [['to', '#tm-to'], ['subject', '#tm-subj'], ['text', '#tm-body']]) if (saved[k]) $(sel, nf).value = saved[k];
  const keep = () => {
    const d = { to: $('#tm-to', nf).value, subject: $('#tm-subj', nf).value, text: $('#tm-body', nf).value };
    mailDraft.set('new', d.to || d.subject || d.text ? JSON.stringify(d) : '');
  };
  nf.addEventListener('input', keep);
  $('#tm-new-files', nf).addEventListener('change', () => mailDrawPickedFiles($('#tm-new-files', nf)));
  sendOnCtrlEnter($('#tm-body', nf), nf);
  bindMAILSupportQuickReply($('#tm-new-quick-reply', nf), $('#tm-body', nf), () => ({ name: String($('#tm-to', nf).value || '').split('@')[0], email: $('#tm-to', nf).value || '' }));
  bindMAILSupportLinks(nf, $('#tm-body', nf));
  $('.tm-sig-edit', nf).addEventListener('click', (e) => { e.preventDefault(); openMailSettings(); });
  (saved.to ? $('#tm-body', nf) : $('#tm-to', nf)).focus();
  nf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', nf);
    if (btn.disabled) return;
    btn.disabled = true;
    let attachments;
    try { attachments = await mailReadAttachments($('#tm-new-files', nf)); } catch (err) { toast(err.message, 'error'); btn.disabled = false; return; }
    const r = await api('POST', '/api/admin/mail/send', { box: $('#tm-from').value, to: $('#tm-to').value, subject: $('#tm-subj').value, text: $('#tm-body').value, attachments }).catch((err) => toast(err.message, 'error'));
    btn.disabled = false;
    if (!r) return;
    mailDraft.clear('new');
    toast(`Sent to ${r.contact}.`);
    await loadMailList();
    openMail(r.id);
  });
}

/** Owner/Admin: give staff their own name@treehost.online, or take it away. */
async function drawWorkEmails() {
  const main = $('#tm-main');
  if (!main) return;
  teamMail.current = null;
  if (location.hash.slice(1) !== 'mail/accounts') history.replaceState(null, '', '#mail/accounts');
  const d = await api('GET', '/api/admin/mail/accounts').catch((e) => toast(e.message, 'error'));
  if (!d) return;
  const free = d.staff.filter((s) => !s.address);
  main.innerHTML = `
    <div class="ac-head"><div><div class="ac-head-title"><b>Work emails</b></div>
      <div class="ac-head-sub small muted" style="white-space:normal">Each staff member gets their own @${esc(d.domain)} address. They read and send it here in Mail after signing in to Tree Host. Work email belongs to Tree Host: only they and people with <b>Read staff work inboxes</b> (the Owner unless you give it out) can open it, and every time someone else opens it, it goes in the Action logs.</div></div></div>
    <div class="tm-new">
      ${d.accounts.length ? `<table class="tm-acc"><thead><tr><th>Staff member</th><th>Address</th><th>Name on emails</th><th></th></tr></thead><tbody>
        ${d.accounts.map((a) => `<tr>
          <td><div class="tm-person">${a.photo ? `<img class="tm-face" src="${esc(a.photo)}" alt="">` : `<span class="tm-face tm-face-i">${esc((a.signatureName || a.username || '?').slice(0, 1).toUpperCase())}</span>`}
            <div><b>${esc(a.username)}</b><div class="small muted">${esc(a.role || '')}${a.missing ? ' · account deleted' : ''}</div></div></div></td>
          <td><span class="tm-addrcell"><b>${esc(a.address)}</b><button class="btn sm icon" data-copy="${esc(a.address)}" title="Copy address" aria-label="Copy ${esc(a.address)}">${ic('copy')}</button></span></td>
          <td>${a.signatureName ? esc(a.signatureName) : `<span class="muted small" title="They set this in Account → Mail settings">Not set yet</span>`}</td>
          <td>${d.canManage ? `<button class="btn sm danger" data-rm="${esc(a.name)}">Remove</button>` : ''}</td></tr>`).join('')}</tbody></table>
        <p class="hint" style="margin:6px 0 0">The name and photo come from each person's own <b>Account → Mail settings</b>, so they stay up to date.</p>`
        : '<p class="muted small">No work emails yet.</p>'}
      ${!d.canManage ? '<p class="muted small">You can see this list. Making or removing work emails needs the <b>Make and remove work emails</b> permission.</p>' : `<h3 style="margin:14px 0 4px;font-size:14px">Make a work email</h3>
      ${free.length ? `<form id="tm-accform" class="tm-accform">
        <label>Staff account <select id="tm-acc-user">${free.map((s) => `<option value="${esc(s.id)}">${esc(s.username)} (${esc(s.role)})</option>`).join('')}</select></label>
        <label>Address <span class="tm-addr"><input type="text" id="tm-acc-name" required maxlength="30" placeholder="alex"><span>@${esc(d.domain)}</span></span></label>
        <label>Name on their emails <input type="text" id="tm-acc-display" maxlength="60" placeholder="Alex Smith"></label>
        <label class="field">
          <span style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span>Profile picture URL</span>
            <span id="tm-acc-avatar-status" class="muted small">Optional</span>
          </span>
          <span class="tm-addr">
            <input type="url" id="tm-acc-avatar" maxlength="500" placeholder="https://.../avatar.png">
            <button type="button" class="btn sm" id="tm-acc-avatar-file">Choose</button>
          </span>
          <input type="file" id="tm-acc-avatar-file-input" accept="image/*" hidden>
        </label>
        <div><button class="btn primary" type="submit">${ic('plus')} Make it</button></div>
      </form>` : '<p class="muted small">Every staff account already has one. Give someone a staff role (People) to add more.</p>'}`}
    </div>`;
  const nameIn = $('#tm-acc-name', main);
  const userSel = $('#tm-acc-user', main);
  const form = $('#tm-accform', main);
  const avatarInput = $('#tm-acc-avatar', main);
  const avatarFilePicker = $('#tm-acc-avatar-file', main);
  const avatarFileInput = $('#tm-acc-avatar-file-input', main);
  const avatarStatus = $('#tm-acc-avatar-status', main);
  const updateAvatarPreview = () => {
    const value = String(avatarInput?.value || '').trim();
    if (avatarStatus) avatarStatus.textContent = value ? 'Preview' : 'Optional';
    if (!value) return;
  };
  const suggest = () => {
    const s = free.find((x) => x.id === userSel.value);
    if (s && !nameIn.dataset.typed) nameIn.value = s.username.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30);
  };
  if (userSel && nameIn && form) {
    userSel.addEventListener('change', suggest);
    nameIn.addEventListener('input', () => { nameIn.dataset.typed = '1'; });
    avatarInput?.addEventListener('input', updateAvatarPreview);
    avatarFilePicker?.addEventListener('click', () => avatarFileInput?.click());
    avatarFileInput?.addEventListener('change', () => {
      const file = avatarFileInput.files && avatarFileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (avatarInput) avatarInput.value = String(reader.result || '');
        updateAvatarPreview();
      };
      reader.readAsDataURL(file);
    });
    updateAvatarPreview();
    suggest();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const avatarUrl = (avatarInput?.value || '').trim();
      const r = await api('POST', '/api/admin/mail/accounts', { userId: userSel.value, name: nameIn.value, displayName: $('#tm-acc-display', main).value, avatarUrl }).catch((err) => toast(err.message, 'error'));
      if (!r) return;
      toast(`Made ${r.address} for ${r.username}.`);
      drawWorkEmails();
    });
  }
  $$('[data-copy]', main).forEach((b) => b.addEventListener('click', () => {
    navigator.clipboard.writeText(b.dataset.copy).then(() => toast(`Copied ${b.dataset.copy}`), () => toast(b.dataset.copy));
  }));
  $$('[data-rm]', main).forEach((b) => b.addEventListener('click', async () => {
    if (!confirm(`Remove ${b.dataset.rm}@${d.domain}? Email to it will go to support@ from now on. Their old email stays private to them.`)) return;
    const r = await api('DELETE', `/api/admin/mail/accounts/${encodeURIComponent(b.dataset.rm)}`).catch((err) => toast(err.message, 'error'));
    if (r) { toast('Removed.'); drawWorkEmails(); loadMailList(); }
  }));
}

// Account → Mail settings ------------------------------------------------------------------------------------------
// The name and photo in your email signature, an out-of-office reply for your work inbox, and Mail defaults.
// Every part saves on its own (a new photo doesn't need the rest filled in).

/** Any picture → a square JPG data URL small enough for the server (120 KB). */
function mailPhotoToJpeg(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\//.test(file.type)) return reject(new Error('Choose a picture (JPG, PNG, WebP or GIF).'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read that picture.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not open that picture.'));
      img.onload = () => {
        // Centre-crop to a square, 256 px: it's shown as a circle in emails and in the inbox.
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const size = Math.min(256, side);
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const g = c.getContext('2d');
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, size, size);
        g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
        let q = 0.85;
        let out = c.toDataURL('image/jpeg', q);
        while (out.length > 160000 && q > 0.35) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
        if (out.length > 160000) return reject(new Error('That picture is too detailed to shrink. Try another one.'));
        resolve(out);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function mailSettingsHtml(p) {
  const ar = p.autoReply || {};
  const until = ar.until ? new Date(ar.until).toISOString().slice(0, 10) : '';
  const name = [p.firstName, p.lastName].filter(Boolean).join(' ');
  const initial = (p.firstName || state.me.user.username || '?').slice(0, 1).toUpperCase();
  return `<div id="acc-mail-profile" class="card stack ms">
    <h3>${ic('mail')} Mail settings</h3>
    <p class="hint" style="margin:0">${p.hasWorkEmail ? `Your work address is <b>${esc(p.contactEmail)}</b>.` : "You don't have a work address yet (the Owner makes them in Staff Console → Mail)."} These settings apply to every email you send from Mail.</p>

    <form id="ms-sig" class="stack">
      <h4>${ic('image')} Signature</h4>
      <p class="hint" style="margin:0">Your photo and name appear at the bottom of every email you send from Mail.</p>
      <div class="ms-sig">
        <div class="ms-photo">
          <img id="ms-photo-img" alt="" ${p.avatarData ? `src="${esc(p.avatarData)}"` : 'hidden'}>
          <span id="ms-photo-none" class="ms-initial" ${p.avatarData ? 'hidden' : ''}>${esc(initial)}</span>
        </div>
        <div class="stack" style="gap:10px;flex:1;min-width:0">
          <div class="grid2">
            <label class="field">First name <input type="text" name="firstName" maxlength="50" required value="${esc(p.firstName)}" autocomplete="given-name"></label>
            <label class="field">Last name (optional) <input type="text" name="lastName" maxlength="50" value="${esc(p.lastName)}" autocomplete="family-name"></label>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            <label class="btn sm" for="ms-photo-file">${ic('image')} Choose photo</label>
            <input id="ms-photo-file" type="file" accept="image/*" hidden>
            <button type="button" class="btn sm" id="ms-photo-remove" ${p.avatarData ? '' : 'hidden'}>Remove photo</button>
            <span class="muted small" style="align-self:center">JPG, PNG or WebP — shown as a circle.</span>
          </div>
        </div>
      </div>
      <div>
        <div class="muted small" style="margin:0 0 6px">Preview — this is what recipients see:</div>
        <div class="ms-preview" aria-label="Signature preview">
          <img id="ms-prev-img" alt="" ${p.avatarData ? `src="${esc(p.avatarData)}"` : 'hidden'}>
          <div><b id="ms-prev-name">${esc(name || 'Your name')}</b><br><span class="muted small">${esc(p.role)}</span><br><span class="muted small">${esc(p.contactEmail)}</span><br><span class="muted small">${esc(p.domain)}</span></div>
        </div>
      </div>
      <div><button class="btn primary">Save signature</button></div>
    </form>

    <form id="ms-away" class="stack">
      <h4>Out-of-office reply</h4>
      ${p.hasWorkEmail ? `
      <label class="ms-switch"><input type="checkbox" name="on" ${ar.on ? 'checked' : ''}> Automatically reply to people who email <b>${esc(p.contactEmail)}</b></label>
      <div class="ms-away-fields stack" ${ar.on ? '' : 'hidden'}>
        <label class="field">Subject (optional, default "Re: …")<input type="text" name="subject" maxlength="120" value="${esc(ar.subject)}" placeholder="Out of office until Monday"></label>
        <label class="field">Message<textarea name="text" rows="4" maxlength="2000" placeholder="Thanks for your email! I'm away until Monday. For anything urgent, write to support@${esc(p.domain)}.">${esc(ar.text)}</textarea></label>
        <label class="field" style="max-width:240px">Turn off automatically after <input type="date" name="until" value="${esc(until)}"></label>
        <p class="hint" style="margin:0">Each sender gets it at most once every 4 days. Mailing lists, newsletters and other auto-replies never get one.</p>
      </div>
      <div><button class="btn">Save out-of-office</button></div>` : `<div class="ms-locked">${ic('lock')}<div><b>Out-of-office replies need a work address.</b><br><span class="muted small">A <b>@${esc(p.domain)}</b> address is made for you by the Owner (Staff Console → Mail → Work addresses). Once yours exists, you can set an automatic reply here — everyone who emails you while you're away gets it, at most once every 4 days.</span></div></div>`}
    </form>

    <form id="ms-prefs" class="stack">
      <h4>Mail</h4>
      <label class="ms-switch"><input type="checkbox" name="closeAfterSend" ${p.closeAfterSend ? 'checked' : ''}> Tick "Close after sending" by default</label>
      <p class="hint" style="margin:0">Ctrl+Enter sends. Unsent replies are kept as drafts in this browser.</p>
    </form>
  </div>`;
}

function wireMailSettings(root, p) {
  const card = $('#acc-mail-profile', root);
  if (!card) return;
  const save = (body, msg) => api('PUT', '/api/account/staff-email-profile', body).then((r) => {
    Object.assign(p, r);
    if (teamMail.info && teamMail.info.prefs) {
      teamMail.info.prefs.closeAfterSend = r.closeAfterSend;
      teamMail.info.prefs.signatureName = [r.firstName, r.lastName].filter(Boolean).join(' ');
      teamMail.info.prefs.autoReplyOn = !!(r.autoReply.on && r.autoReply.text && (!r.autoReply.until || Date.now() < r.autoReply.until));
      if ($('#tm-list')) drawMailList();
    }
    if (msg) toast(msg);
    return r;
  }, (e) => { toast(e.message, 'error'); throw e; });

  // Signature: name and photo, with a live preview.
  const sig = $('#ms-sig', card);
  const showPhoto = (data) => {
    for (const id of ['#ms-photo-img', '#ms-prev-img']) {
      const im = $(id, card);
      im.hidden = !data;
      if (data) im.src = data;
    }
    $('#ms-photo-none', card).hidden = !!data;
    $('#ms-photo-remove', card).hidden = !data;
  };
  const prevName = () => { $('#ms-prev-name', card).textContent = [sig.firstName.value.trim(), sig.lastName.value.trim()].filter(Boolean).join(' ') || 'Your name'; };
  sig.firstName.addEventListener('input', prevName);
  sig.lastName.addEventListener('input', prevName);
  sig.addEventListener('submit', (e) => {
    e.preventDefault();
    save({ firstName: sig.firstName.value, lastName: sig.lastName.value }, 'Signature saved').catch(() => {});
  });
  $('#ms-photo-file', card).addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    let data;
    try { data = await mailPhotoToJpeg(f); } catch (err) { toast(err.message, 'error'); return; }
    save({ avatarData: data }, 'Photo saved').then(() => showPhoto(data), () => {});
  });
  $('#ms-photo-remove', card).addEventListener('click', () => save({ avatarData: '' }, 'Photo removed').then(() => showPhoto(''), () => {}));

  // Out-of-office reply.
  const away = $('#ms-away', card);
  const awayValue = () => {
    const f = away.elements;
    const until = f.until.value ? new Date(`${f.until.value}T23:59:59`).getTime() : null;
    return { autoReply: { on: f.on.checked, subject: f.subject.value, text: f.text.value, until } };
  };
  away.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!away.elements.on) return;
    save(awayValue(), away.elements.on.checked ? 'Out-of-office reply is on' : 'Out-of-office reply is off').catch(() => {});
  });
  if (away.elements.on) {
    away.elements.on.addEventListener('change', () => {
      const fields = $('.ms-away-fields', away);
      fields.hidden = !away.elements.on.checked;
      if (away.elements.on.checked) {
        away.elements.text.focus();
        return;
      }

      // Turning this off is the important action, so persist it immediately instead of requiring a second click on Save.
      // Keep the message and subject for next time. If saving fails, put the switch back so the screen stays truthful.
      const submit = $('button', away);
      away.elements.on.disabled = true;
      if (submit) submit.disabled = true;
      save(awayValue(), 'Out-of-office reply is off').catch(() => {
        away.elements.on.checked = true;
        fields.hidden = false;
      }).finally(() => {
        away.elements.on.disabled = false;
        if (submit) submit.disabled = false;
      });
    });
  }

  // Mail defaults save as soon as they change.
  const prefs = $('#ms-prefs', card);
  prefs.addEventListener('submit', (e) => e.preventDefault());
  prefs.elements.closeAfterSend.addEventListener('change', () => save({ closeAfterSend: prefs.elements.closeAfterSend.checked }, 'Saved').catch(() => {}));
}

// Emails with their own design (HTML) --------------------------------------------------------------------------------
// Shown in a sandboxed frame (GET /api/admin/mail/:id/html/:mid): images and styles load, links and buttons open in a
// new tab, and nothing in the email can run. "Show plain text" switches one email to its text version. Emails that
// failed sender checks start with remote images blocked (images can tell the sender you opened it).
const mailView = { plain: new Set(), images: new Set() };
const mailAuthFailed = (m) => !!(m.auth && [m.auth.spf, m.auth.dkim, m.auth.dmarc].includes('fail'));

function mailBodyHtml(t, m) {
  if (!m.hasHtml || mailView.plain.has(m.id)) {
    const back = m.hasHtml ? `<div class="tm-html-bar small"><button type="button" class="linkbtn" data-tm-view="html" data-mid="${esc(m.id)}">Show the original design</button></div>` : '';
    return renderMailBody(m.text || '(empty email)') + back;
  }
  const images = !mailAuthFailed(m) || mailView.images.has(m.id);
  const src = `/api/admin/mail/${encodeURIComponent(t.id)}/html/${encodeURIComponent(m.id)}${images ? '' : '?images=0'}`;
  return `<iframe class="tm-html" title="Email from ${esc(m.from || '')}" src="${src}" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"></iframe><div class="tm-html-bar small">${images ? '' : `${ic('alert')} Images are hidden because this email failed sender checks. <button type="button" class="linkbtn" data-tm-view="images" data-mid="${esc(m.id)}">Show images</button> · `}<button type="button" class="linkbtn" data-tm-view="plain" data-mid="${esc(m.id)}">Show plain text</button></div>`;
}

/** Fits a frame to its email (it's the same site, so its height can be read; it can't run anything itself). */
function fitMailFrame(f) {
  try {
    const d = f.contentDocument;
    if (!d || !d.documentElement) return;
    // The body, not the page: a short email in a tall frame would otherwise report the frame's own height.
    const h = Math.ceil(Math.max(d.body ? d.body.getBoundingClientRect().height : 0, d.body ? d.body.scrollHeight : 0));
    f.style.height = `${Math.min(6000, Math.max(60, h + 4))}px`;
  } catch {}
}
document.addEventListener('load', (e) => {
  if (e.target && e.target.matches && e.target.matches('iframe.tm-html')) fitMailFrame(e.target);
}, true);
window.addEventListener('resize', () => document.querySelectorAll('iframe.tm-html').forEach(fitMailFrame));
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-tm-view]');
  if (!b || !teamMail.current) return;
  const id = b.dataset.mid;
  if (b.dataset.tmView === 'plain') mailView.plain.add(id);
  if (b.dataset.tmView === 'html') mailView.plain.delete(id);
  if (b.dataset.tmView === 'images') mailView.images.add(id);
  const m = teamMail.current.messages.find((x) => x.id === id);
  const body = m && b.closest('.tm-body');
  if (body) body.innerHTML = mailBodyHtml(teamMail.current, m);
});
