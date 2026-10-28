'use strict';
// Staff Console (/admin): a full-page view for Owners, Admins, Developers and Support. Every section is shown only
// if your role has the permission it needs (the server checks the same permissions on every request: src/rbac.js).
// Loaded before app.js; app.js calls initConsole() when the page is /admin. Uses app.js and team.js helpers.

const CONSOLE_SECTIONS = [
  { id: 'overview', icon: 'chart', label: 'Overview', perm: 'console.access', render: consoleOverview },
  { id: 'servers', icon: 'server', label: 'Servers', perm: 'servers.viewAll', render: consoleServers },
  { id: 'chat', icon: 'chat', label: 'Support chat', perm: 'support.chat', render: (b, sub) => consoleSupportChat(b, sub) },
  { id: 'mail', icon: 'mail', label: 'Mail', perm: 'console.access', render: (b, sub) => consoleMail(b, sub) },
  { id: 'hours', icon: 'clock', label: 'Hours', perm: 'hours.log', render: (b) => consoleHours(b) },
  { id: 'people', icon: 'users', label: 'People', perm: 'users.view', render: (b, sub) => adminPeople(b, sub) },
  { id: 'waitlist', icon: 'bolt', label: 'Waitlist', perm: 'users.view', render: (b) => consoleWaitlist(b) },
  { id: 'requests', icon: 'shield', label: 'Requests', perm: 'users.view', render: (b) => consoleAccountRequests(b) },
  { id: 'jobs', icon: 'inbox', label: 'Jobs', perm: 'jobs.manage', render: (b, sub) => consoleJobs(b, sub) },
  { id: 'billing', icon: 'card', label: 'Billing', perm: 'billing.view', render: (b) => adminBilling(b) },
  { id: 'ads', icon: 'image', label: 'Ad review', perm: 'billing.manage', render: consoleAdsReview },
  { id: 'plans', icon: 'box', label: 'Plans', perm: 'billing.manage', render: (b) => adminPlans(b) },
  { id: 'promos', icon: 'ticket', label: 'Promo codes', perm: 'promos.manage', render: (b) => adminPromos(b) },
  { id: 'apps', icon: 'inbox', label: 'Applications', perm: 'creators.manage', render: (b, sub) => adminApplications(b, sub) },
  { id: 'creators', icon: 'star', label: 'Creators', perm: 'creators.manage', render: (b, sub) => adminCreators(b, sub) },
  { id: 'actions', icon: 'scroll', label: 'Action logs', perm: 'moderation.view', render: (b, sub) => consoleActions(b, sub) },
  { id: 'reports', icon: 'flag', label: 'In-game reports', perm: 'moderation.view', render: (b, sub) => consoleReports(b, sub) },
  { id: 'roles', icon: 'key', label: 'Roles & permissions', perm: 'console.access', render: consoleRoles },
  { id: 'audit', icon: 'receipt', label: 'Audit log', perm: 'audit.view', render: consoleAudit },
  { id: 'system', icon: 'gear', label: 'System', perm: 'system.view', render: consoleSystem },
  { id: 'settings', icon: 'sliders', label: 'Settings', perm: 'settings.manage', render: (b) => adminSettings(b) },
  { id: 'staff-plugin', icon: 'puzzle', label: 'Managed Plugins', perm: 'system.view', render: consoleStaffPlugin },
  { id: 'blog', icon: 'note', label: 'Blog', perm: 'site.publish', render: consoleBlog },
  { id: 'security', icon: 'shield', label: 'Security', perm: 'security.view', render: consoleSecurity },
  { id: 'enforcement', icon: 'shield-check', label: 'External requests', perm: 'security.view', render: consoleEnforcement },
  { id: 'infra', icon: 'cpu', label: 'Infrastructure', perm: 'infra.view', render: (b, sub) => consoleInfra(b, sub) },
];

// ---------- external enforcement requests ----------
// The register lives in /admin alongside the rest of the staff tools. The API independently
// enforces security.view / security.act; hiding controls here is only a usability measure.
async function consoleEnforcement(body) {
  const d = await api('GET', '/api/admin/protection');
  const canManage = !!d.canManage;
  const types = ['informal_request','eula_or_guidelines','copyright','trademark','court_order','law_enforcement','other'];
  const statuses = ['received','reviewing','clarification_requested','challenged','action_required','resolved','rejected'];
  body.innerHTML = `
    <p class="muted">Review requests from outside organizations, keep an internal record, and document any customer-data disclosure. Verify the sender and legal authority independently before taking action. Organization registration or a submitted document is not proof of authority.</p>
    ${canManage ? `
    <div class="card stack">
      <h2>Log an external request</h2>
      <form id="enf-new" class="stack">
        <label>Organization / sender<input name="organization" required maxlength="160"></label>
        <label>Request type<select name="type">${types.map(x=>`<option value="${x}">${x.replaceAll('_',' ')}</option>`).join('')}</select></label>
        <label>Sender / contact<input name="sender" maxlength="200"></label>
        <label>Reference number<input name="reference" maxlength="200"></label>
        <label>Stated legal or contractual basis<textarea name="basis" required maxlength="2000"></textarea></label>
        <label>Evidence summary<textarea name="evidenceSummary" maxlength="3000"></textarea></label>
        <label>Requested action<textarea name="requestedAction" required maxlength="2000"></textarea></label>
        <label>Customer account ID (optional)<input name="customerId" maxlength="100"></label>
        <label>Customer-facing summary (only if notice is permitted)<textarea name="customerSummary" maxlength="500"></textarea></label>
        <label>Deadline / response date<input name="deadline" maxlength="100"></label>
        <label>Internal notes<textarea name="internalNotes" maxlength="4000"></textarea></label>
        <label><input type="checkbox" name="legalHold"> Legal hold — pause routine deletion</label>
        <button class="btn primary" type="submit">Log request</button>
      </form>
    </div>
    <div class="card stack">
      <h2>Record a disclosure</h2>
      <form id="enf-disclosure" class="stack">
        <label>Case ID (optional)<input name="caseId" maxlength="100"></label>
        <label>Recipient<input name="recipient" required maxlength="200"></label>
        <label>Data categories disclosed<input name="dataCategories" required maxlength="1000"></label>
        <label>Stated legal basis<input name="legalBasis" required maxlength="2000"></label>
        <label>Scope / necessity<textarea name="scope" required maxlength="2000"></textarea></label>
        <button class="btn" type="submit">Record disclosure</button>
      </form>
    </div>` : '<div class="warn-box">You can view the register, but your role cannot create or change records.</div>'}
    <div class="card stack"><h2>Requests (${d.cases.length})</h2><div id="enf-cases">${d.cases.map(c=>`
      <article class="card stack">
        <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><b>${esc(c.organization)}</b><span class="badge">${esc(c.status)}</span></div>
        <p class="muted small">${esc(c.type)} · ${esc(c.reference||'No reference')} · ${new Date(c.createdAt).toLocaleString()}</p>
        <p><b>Basis:</b> ${esc(c.basis)}</p><p><b>Requested:</b> ${esc(c.requestedAction)}</p>
        <p><b>Customer:</b> ${esc(c.customerId||'Not linked')}</p>
        <p><b>Internal notes:</b> ${esc(c.internalNotes||'—')}</p>
        ${canManage ? `<label>Status<select data-enf-status="${esc(c.id)}">${statuses.map(s=>`<option ${c.status===s?'selected':''}>${s}</option>`).join('')}</select></label>
        <label>Customer-facing summary<textarea data-enf-summary="${esc(c.id)}">${esc(c.customerSummary||'')}</textarea></label>
        <button class="btn sm" data-enf-save="${esc(c.id)}">Save case</button>` : ''}
      </article>`).join('') || '<p class="muted">No requests have been logged.</p>'}</div></div>
    <div class="card stack"><h2>Customer appeals (${d.appeals.length})</h2>${d.appeals.map(a=>`
      <article class="card stack"><b>${esc(a.username)} · ${esc(a.status)}</b><p>${esc(a.message)}</p>
      ${canManage ? `<label>Status<select data-enf-appeal-status="${esc(a.id)}">${['submitted','reviewing','upheld','changed','closed'].map(s=>`<option ${a.status===s?'selected':''}>${s}</option>`).join('')}</select></label>
      <label>Response to customer<textarea data-enf-appeal-response="${esc(a.id)}">${esc(a.response||'')}</textarea></label>
      <button class="btn sm" data-enf-appeal-save="${esc(a.id)}">Update appeal</button>` : ''}</article>`).join('') || '<p class="muted">No appeals have been submitted.</p>'}</div>
    <div class="card stack"><h2>Disclosure log (${d.disclosures.length})</h2>${d.disclosures.slice(0,50).map(x=>`
      <article class="card"><b>${esc(x.recipient)}</b><p>${esc(x.dataCategories)}</p><p>${esc(x.legalBasis)}</p><p class="muted small">${new Date(x.createdAt).toLocaleString()} · Approved by ${esc(x.approvedBy)}</p></article>`).join('') || '<p class="muted">No disclosures recorded.</p>'}</div>`;
  if (!canManage) return;
  const form=body.querySelector('#enf-new');
  form.addEventListener('submit',async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(form));data.legalHold=!!form.legalHold.checked;try{await api('POST','/api/admin/protection/requests',data);toast('External request logged.');consoleRefresh?.();}catch(err){toast(err.message,'error');}});
  body.querySelector('#enf-disclosure').addEventListener('submit',async e=>{e.preventDefault();try{await api('POST','/api/admin/protection/disclosures',Object.fromEntries(new FormData(e.currentTarget)));toast('Disclosure recorded.');consoleRefresh?.();}catch(err){toast(err.message,'error');}});
  body.querySelectorAll('[data-enf-save]').forEach(btn=>btn.addEventListener('click',async()=>{const id=btn.dataset.enfSave;try{await api('PATCH','/api/admin/protection/requests/'+encodeURIComponent(id),{status:body.querySelector('[data-enf-status="'+id+'"]').value,customerSummary:body.querySelector('[data-enf-summary="'+id+'"]').value});toast('Case updated.');consoleRefresh?.();}catch(err){toast(err.message,'error');}}));
  body.querySelectorAll('[data-enf-appeal-save]').forEach(btn=>btn.addEventListener('click',async()=>{const id=btn.dataset.enfAppealSave;try{await api('POST','/api/admin/protection/appeals/'+encodeURIComponent(id),{status:body.querySelector('[data-enf-appeal-status="'+id+'"]').value,response:body.querySelector('[data-enf-appeal-response="'+id+'"]').value});toast('Appeal updated.');consoleRefresh?.();}catch(err){toast(err.message,'error');}}));
}

// Helper functions
function fmtSize(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1073741824) return `${(b / 1048576).toFixed(1)} MB`;
  return `${(b / 1073741824).toFixed(2)} GB`;
}

function initConsole() {
  document.title = 'Staff Console · Tree Host';
  const side = $('.sidebar');
  if (isTeam() && state.me.user && state.me.user.needs2fa) {
    // Staff must turn on two-factor sign-in before the Staff Console opens (src/server.js: STAFF_2FA).
    $('#main').innerHTML = `<div class="card stack" style="max-width:620px;margin:60px auto">
      <h2>${ic('lock')} Turn on two-factor sign-in</h2>
      <p class="muted" style="margin:0">Staff accounts can see customers' details and act on their servers, so the Staff Console needs
      two-factor sign-in: a 6-digit code from an authenticator app each time you sign in. It takes a minute.</p>
      <div class="card stack" id="acc-2fa"></div>
      <a class="help-link" href="/dashboard">← Back to dashboard</a></div>`;
    side.classList.add('hidden');
    renderTwoFactorCard($('#acc-2fa'));
    return;
  }
  if (!isTeam() || !hasPerm('console.access')) {
    $('#main').innerHTML = `<div class="card stack" style="max-width:520px;margin:60px auto">
      <h2>Staff Console</h2>
      <p class="muted" style="margin:0">Your account doesn't have access to the Staff Console.</p>
      <a class="btn primary" href="/dashboard">Back to your dashboard</a></div>`;
    side.classList.add('hidden');
    return;
  }
  const sections = CONSOLE_SECTIONS.filter((s) => hasPerm(s.perm));
  side.innerHTML = `
    <a href="/" class="brand" style="text-decoration:none;color:inherit"><div class="logo"></div><div><div class="brand-name">Tree Host</div><div class="brand-sub">Staff Console</div></div></a>
    <button class="sn-bell" id="sn-bell" type="button">${ic('bell')} Notifications<span class="nav-count hidden" id="sn-count"></span></button>
    ${hasPerm('hours.log') ? '<a class="sn-bell shift-chip" id="shift-chip" href="#hours"></a>' : ''}
    <nav class="console-nav">${sections.map((s) => `<a href="#${s.id}" data-sec="${s.id}">${ic(s.icon)} ${s.label}</a>`).join('')}</nav>
    <a class="help-link" href="/dashboard">← Back to dashboard</a>
    <a class="help-link" href="/staff-docs" target="_blank">${ic('books')} Staff docs</a>
    <a class="help-link" href="help.html" target="_blank">${ic('book')} Customer help &amp; guides</a>
    <div id="user-box" class="user-box"></div>`;
  renderUserBox();
  startAgentChatEvents(); // the Support chat count in the menu stays live on every page
  startStaffNotices(); // the bell, and the counts on Billing, People, Action logs and Servers
  refreshShiftChip(); // "Check in" / "On shift · 1 h 05 m" under the bell
  $('#main').addEventListener('click', (e) => e.target.closest('#ov-2fa') && openSecurity()); // the 2FA reminder on Overview
  const show = () => {
    $('#modal-root').innerHTML = ''; // a dialog from the previous section must not stay open over this one
    const [id, sub] = location.hash.slice(1).split('/'); // e.g. #actions/TH-000012
    const sec = sections.find((s) => s.id === id) || sections[0];
    $$('[data-sec]', side).forEach((a) => a.classList.toggle('active', a.dataset.sec === sec.id));
    markNoticesRead(sec.id); // opening a section clears its count
    const main = $('#main');
    main.innerHTML = `<div class="console-page">${sec.id === 'people' ? '' : `<h1 class="console-title">${sec.label}</h1>`}<div id="console-body"><div class="muted">Loading...</div></div></div>`;
    sec.render($('#console-body'), sub).catch((e) => ($('#console-body').innerHTML = `<div class="warn-box">${esc(e.message)}</div>`));
  };
  window.addEventListener('hashchange', show);
  consoleRefresh = show;
  show();
}

// Re-draws the open section when something new happens there (a new subscription while Billing is open), but never
// while someone is typing or has a dialog open, so nothing they're doing is lost.
let consoleRefresh = null;
let refreshTimer = null;
function refreshOpenSection() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    const busy = $('#modal-root').children.length || document.querySelector('details.menu[open]') || (document.activeElement && document.activeElement.matches('input, textarea, select'));
    if (consoleRefresh && !busy) consoleRefresh();
  }, 800);
}

// ---------- staff notifications (src/staff-notices.js) ----------
// A new support chat, a failed payment, a sign-up, an appeal or a crash: the bell counts them, each menu section shows
// its own count, a pop-up appears the moment one arrives, and (if turned on) a desktop alert when the tab is hidden.

const staffNotes = { items: [], unread: 0, sections: {} };
const NOTE_ICON = { chat: 'chat', billing: 'card', people: 'users', actions: 'scroll', servers: 'crash' };

async function startStaffNotices() {
  $('#sn-bell').addEventListener('click', openNoticePanel);
  applyNotices(await api('GET', '/api/staff/notices').catch(() => null));
  const es = agentChat.es || new EventSource('/api/events'); // one live connection (the chat one) when it exists
  es.addEventListener('staffnote', (e) => onStaffNote(JSON.parse(e.data)));
  // A people event (sign-up, email verified by firebaseLogin, role change...) means the People list
  // is stale: refresh the open People section so badges/dates update without a manual reload.
  es.addEventListener('activity', (e) => {
    try {
      const a = JSON.parse(e.data);
      if (a && ['people', 'moderation', 'billing', 'server'].includes(a.kind) && location.hash.slice(1).split('/')[0] === 'people') refreshOpenSection();
    } catch {}
  });
  setInterval(() => api('GET', '/api/staff/notices').then(applyNotices).catch(() => {}), 60000);
}

function applyNotices(d) {
  if (!d) return;
  Object.assign(staffNotes, { items: d.items, unread: d.unread, sections: d.sections || {} });
  renderNoticeCounts();
  if ($('#sn-list')) renderNoticeList();
}

function renderNoticeCounts() {
  const c = $('#sn-count');
  if (!c) return;
  c.textContent = staffNotes.unread > 99 ? '99+' : staffNotes.unread;
  c.classList.toggle('hidden', !staffNotes.unread);
  for (const a of $$('.console-nav [data-sec]')) {
    if (a.dataset.sec === 'chat') continue; // Support chat keeps its own count (chats waiting for an answer)
    const n = staffNotes.sections[a.dataset.sec] || 0;
    let b = $('.nav-count', a);
    if (!b && !n) continue;
    if (!b) {
      b = document.createElement('span');
      b.className = 'nav-count';
      a.appendChild(b);
    }
    b.textContent = n;
    b.classList.toggle('hidden', !n);
  }
}

async function markNoticesRead(section) {
  if (section ? !staffNotes.sections[section] : !staffNotes.unread) return;
  applyNotices(await api('POST', '/api/staff/notices/read', section ? { section } : {}).catch(() => null));
}

function onStaffNote(n) {
  const here = !document.hidden && location.hash.slice(1).split('/')[0] === n.section;
  staffNotes.items = [{ ...n, unread: !here }, ...staffNotes.items].slice(0, 60);
  const open = location.hash.slice(1).split('/')[0] || 'overview';
  if ((here && n.section !== 'chat') || open === 'overview') refreshOpenSection(); // chat updates itself live already
  if (here) api('POST', '/api/staff/notices/read', { section: n.section }).catch(() => {});
  else {
    staffNotes.unread++;
    staffNotes.sections[n.section] = (staffNotes.sections[n.section] || 0) + 1;
  }
  renderNoticeCounts();
  if ($('#sn-list')) renderNoticeList();
  // A pop-up you can click to go straight there (new chats already get one from the chat code: chat.js)
  if (n.section !== 'chat') showNoticeToast(n);
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    const d = new Notification(`Tree Host: ${n.title}`, { body: n.text, tag: n.id, icon: '/brand/tree-host-logo-512.png' });
    d.onclick = () => {
      window.focus();
      location.hash = n.link;
      d.close();
    };
  }
}

function showNoticeToast(n) {
  const el = document.createElement('div');
  el.className = `toast sn-toast ${n.urgent ? 'error' : 'info'}`;
  el.innerHTML = `<b>${esc(n.title)}</b><br>${esc(n.text)}`;
  el.addEventListener('click', () => {
    location.hash = n.link;
    el.remove();
  });
  pageLayer('toasts', 'toasts').appendChild(el);
  setTimeout(() => el.remove(), n.urgent ? 12000 : 7000);
}

function openNoticePanel() {
  const { root, close } = openModal(`
    <div class="row" style="justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <h2 style="margin:0">${ic('bell')} Notifications</h2>
      <div class="row" style="gap:8px">
        <span id="sn-desk"></span>
        <button class="btn sm" id="sn-all">Mark all read</button>
      </div>
    </div>
    <p class="muted small" style="margin:6px 0 12px">New support chats, billing, sign-ups, appeals and crashes. You only see what your role can open.</p>
    <div class="sn-list" id="sn-list"></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-close>Close</button></div>`);
  renderNoticeList();
  renderDesktopToggle();
  $('#sn-all', root).addEventListener('click', () => markNoticesRead(null));
  $('#sn-list', root).addEventListener('click', (e) => {
    const a = e.target.closest('[data-link]');
    if (!a) return;
    close();
    location.hash = a.dataset.link;
  });
}

function renderNoticeList() {
  const list = $('#sn-list');
  if (!list) return;
  list.innerHTML = staffNotes.items.length
    ? staffNotes.items.map((n) => `<button class="sn-item ${n.unread ? 'unread' : ''} ${n.urgent ? 'urgent' : ''}" data-link="${esc(n.link)}">
        <span class="sn-ic">${ic(NOTE_ICON[n.section] || 'bell')}</span>
        <span class="sn-body"><b>${esc(n.title)}</b><span class="muted small">${esc(n.text)}</span></span>
        <span class="muted small sn-when">${esc(timeAgo(n.t))}</span></button>`).join('')
    : '<div class="muted" style="padding:20px;text-align:center">Nothing yet. New support chats, payments, sign-ups and appeals show up here.</div>';
}

function renderDesktopToggle() {
  const el = $('#sn-desk');
  if (!el || !('Notification' in window)) return;
  if (Notification.permission === 'granted') el.innerHTML = `<span class="badge green">${ic('check')} Desktop alerts on</span>`;
  else if (Notification.permission === 'denied') el.innerHTML = '<span class="badge" title="Allow notifications for this site in your browser settings">Desktop alerts blocked</span>';
  else {
    el.innerHTML = '<button class="btn sm" id="sn-desk-on">Turn on desktop alerts</button>';
    $('#sn-desk-on').addEventListener('click', async () => {
      await Notification.requestPermission();
      renderDesktopToggle();
    });
  }
}

// ---------- overview ----------
async function consoleOverview(body) {
  const [d, growth, plans] = await Promise.all([
    api('GET', '/api/admin/overview'),
    api('GET', '/api/admin/metrics').catch(() => null), // the growth card is additive: the rest of the overview still renders without it
    api('GET', '/api/plans').catch(() => null), // founding row supplies the price for the "X of 25 sold · $Y" line
  ]);
  const stat = (num, label, extra = '') => `<div class="stat"><div class="stat-num">${num}</div><div class="stat-label">${label}</div>${extra}</div>`;
  const cards = [
    stat(d.servers.total, 'servers'),
    stat(d.servers.running, 'running now'),
    d.servers.suspended ? stat(d.servers.suspended, 'suspended') : '',
  ];
  if (d.people) {
    cards.push(stat(d.people.customer || 0, 'customers'));
    const creators = ['youtuber', 'streamer', 'tiktoker', 'creator'].reduce((n, r) => n + (d.people[r] || 0), 0);
    if (creators) cards.push(stat(creators, 'Creators'));
    const staff = ['owner', 'admin', 'developer', 'staff'].reduce((n, r) => n + (d.people[r] || 0), 0);
    cards.push(stat(staff, 'staff'));
  }
  if (d.billing) {
    const mrr = Object.entries(d.billing.mrr).map(([c, v]) => money(v, c)).join(' + ') || money(0, d.billing.currency);
    const pct = Math.min(100, Math.round((d.billing.soldMb / Math.max(1, d.billing.capacityMb)) * 100));
    cards.push(stat(mrr, 'per month (MRR)'));
    cards.push(stat(d.billing.activeCount, `active plans${d.billing.pastDueCount ? ` · ${d.billing.pastDueCount} unpaid` : ''}`));
    cards.push(stat(`${pct}%`, 'memory sold', `<div class="mem-bar ${pct > 90 ? 'high' : pct > 75 ? 'mid' : ''}"><div style="width:${pct}%"></div></div>`));
  }
  if (d.system) {
    const used = d.system.totalMemMb - d.system.freeMemMb;
    cards.push(stat(`${fmtMem(used)} / ${fmtMem(d.system.totalMemMb)}`, 'machine memory used'));
    cards.push(stat(fmtUptime(d.system.uptimeSec * 1000), `Tree Host uptime · Node ${esc(d.system.node)}`));
  }
  const me = state.me.user;
  const remind2fa = !me.twoFactor
    ? `<div class="warn-box sn-2fa"><b>${ic('lock')} Protect your staff account.</b> Turn on two-factor sign-in, so a stolen password isn't enough to get in.
       <button class="btn sm primary" id="ov-2fa">Set it up</button></div>`
    : '';
  body.innerHTML = `${remind2fa}
    <p class="muted" style="margin-top:0">Signed in as <b>${esc(me.username)}</b> · <span class="badge ${ROLE_BADGE[me.role] || ''}">${esc(me.roleLabel)}</span>
      · you see the parts of the console your role allows (<a href="#roles">what can each role do?</a>).</p>
    <div class="stat-row">${cards.join('')}</div>
    ${growthCard(growth, plans)}
    ${d.billing && d.billing.mode === 'demo' ? '<div class="warn-box">Demo mode: plans activate without payment. Turn it off before going live.</div>' : ''}
    <div class="card"><h3 style="margin-bottom:8px">Recent activity</h3>
      ${d.activity.length ? d.activity.map((e) => activityItem(e)).join('') : '<div class="muted">Nothing yet.</div>'}</div>`;
  // The funnel bars grow from 0 with a stagger: the fill starts at scaleX(0) (style.css)
  // and flipping to .in one frame later animates them in.
  const funnel = body.querySelector('.grow-funnel[data-animate]');
  if (funnel) requestAnimationFrame(() => requestAnimationFrame(() => funnel.classList.add('in')));
}

// ---------- growth funnel card (read-only) ----------
// Fed by GET /api/admin/metrics (perm console.access — src/metrics.js adminSummary()). Everything on it is a count or
// a price; no buttons, no actions, no personal data. Returns '' when the API is unavailable so the rest of the
// overview is untouched. Anonymous cookie-free counters: page path + referrer host only (src/metrics.js header).
function growthCard(m, plans) {
  if (!m || !m.funnel) return '';
  const money = (cents) => {
    const currency = ((plans && plans.currency) || 'usd').toUpperCase();
    const dollars = (cents || 0) / 100;
    const dp = Number.isInteger(dollars) ? 0 : 2; // founding prices are whole dollars: "$398", not "$398.00"
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: dp, maximumFractionDigits: 2 }).format(dollars);
    } catch {
      return `$${dollars.toFixed(dp)}`;
    }
  };
  const stages = [
    ['Visitors', m.funnel.visitors, ''],
    ['Demos', m.funnel.demos, 'green'],
    ['Signups', m.funnel.signups, 'deep'],
    ['Paid', m.funnel.paid, 'gold'],
  ];
  const top = Math.max(1, ...stages.map(([, v]) => (v && v.total) || 0));
  const bars = stages.map(([label, v, cls], i) => {
    const total = (v && v.total) || 0;
    const week = (v && v.week) || 0;
    return `<div class="grow-funnel-row">
      <span class="grow-funnel-label">${label}</span>
      <span class="grow-funnel-bar"><span class="grow-funnel-fill ${cls}" style="width:${Math.round((total / top) * 100)}%; transition-delay:${i * 90}ms"></span></span>
      <span class="grow-funnel-nums">${week} this week · ${total} all-time</span>
    </div>`;
  }).join('');
  const refNames = { discord: 'Discord', youtube: 'YouTube', reddit: 'Reddit', serverlist: 'Serverlist', launchstag: 'Launchstag', tiktok: 'TikTok', other: 'Other' };
  const refs = Object.entries(m.refs || {}).sort((a, b) => b[1] - a[1]);
  const refLine = refs.length
    ? refs.map(([k, n]) => `${refNames[k] || esc(k)} (${n})`).join(', ')
    : '<span class="muted">no attributed signups yet</span>';
  const founding = m.founding || {};
  const foundingRow = plans && plans.plans && plans.plans.some((p) => p.founding)
    ? plans.plans.filter((p) => p.founding)
        .map((p) => `<div><b>Founding:</b> ${founding.sold || 0} of ${founding.capTotal || p.capTotal || 25} sold · ${money((founding.sold || 0) * p.priceCents)}${founding.unitsLeft === 0 ? ' · sold out' : ''}</div>`)
        .join('')
    : `<div><b>Founding:</b> ${founding.sold || 0} of ${founding.capTotal || 25} sold${founding.unitsLeft === 0 ? ' · sold out' : ''}</div>`;
  return `<div class="card" id="growth-card"><h3 style="margin-bottom:4px">${ic('chart')} Growth funnel</h3>
    <p class="muted small" style="margin:0 0 10px">visitors → demos → signups → paid</p>
    <div class="grow-funnel" data-animate>${bars}</div>
    <div class="grow-facts">
      <div><b>Signups by source:</b> ${refLine}</div>
      ${foundingRow}
      <div><b>Donations:</b> ${(m.donations && m.donations.started) || 0} started · ${(m.donations && m.donations.completed) || 0} completed</div>
    </div>
    <p class="muted small" style="margin:8px 0 0">Read-only · cookie-free counters (page path + referrer host only, no IPs, no personal data)</p>
  </div>`;
}

// ---------- every server (support's main tool) ----------
async function consoleServers(body) {
  const list = await api('GET', '/api/admin/servers');
  let q = '';
  let filter = 'all';
  const statusBadge = (s) =>
    s.moderation ? restrictionBadge(s.moderation)
      : s.suspended ? '<span class="badge red">not paid</span>'
      : s.running ? `<span class="badge green">${esc(s.status || 'running')}</span>`
        : '<span class="badge">stopped</span>';
  const draw = () => {
    const rows = list
      .filter((s) => filter === 'all' || (filter === 'running' ? s.running : filter === 'suspended' ? s.suspended || s.moderation : !s.running))
      .filter((s) => !q || [s.name, s.owner && s.owner.username, s.owner && s.owner.email, s.type, s.version, s.id].some((x) => String(x || '').toLowerCase().includes(q)));
    $('#srv-list', body).innerHTML = rows.length
      ? `<table><thead><tr><th>Server</th><th>Owner</th><th>Plan</th><th>Status</th><th>Memory</th><th></th></tr></thead><tbody>${rows
          .map((s) => `<tr>
            <td><b>${esc(s.name)}</b><div class="small muted">${esc(s.type)} ${esc(s.version)} · port ${s.port}${s.running ? ` · ${ic('users')} ${s.players}${s.maxPlayers ? `/${s.maxPlayers}` : ''} online` : ''}</div></td>
            <td class="small">${s.owner ? `${esc(s.owner.username)}${s.owner.email ? `<div class="muted">${esc(s.owner.email)}</div>` : ''}` : '<span class="muted">-</span>'}</td>
            <td class="small">${s.plan ? `${esc(s.plan.planName)}${s.plan.usable ? '' : ' <span class="badge red">not paid</span>'}` : '<span class="muted">-</span>'}</td>
            <td>${statusBadge(s)}</td>
            <td class="small">${s.memUsedMb ? `${fmtMem(s.memUsedMb)} / ` : ''}${s.memoryMb ? fmtMem(s.memoryMb) : '-'}</td>
            <td class="actions-cell">
              ${hasPerm('servers.operate') && !s.suspended && !s.moderation ? `<button class="btn sm" data-act="${s.running ? 'stop' : 'start'}" data-id="${esc(s.id)}">${s.running ? 'Stop' : 'Start'}</button>` : ''}
              ${s.owner && s.owner.id !== state.me.user.id && canTakeAction('server') ? `<button class="btn sm" data-take-srv="${esc(s.id)}" title="Warn, suspend, ban or delete">Action</button>` : ''}
              ${hasPerm('servers.transfer') ? `<button class="btn sm" data-transfer="${esc(s.id)}" title="Give this server to another account">Transfer</button>` : ''}
              <button class="btn sm primary" data-open="${esc(s.id)}">Open</button></td>
          </tr>`)
          .join('')}</tbody></table>`
      : '<p class="muted" style="margin:0">No servers match.</p>';
    $$('[data-open]', body).forEach((b) => b.addEventListener('click', () => {
      // The dashboard opens on this server, with the "All servers" list showing.
      localStorage.setItem('mcpt.selected', b.dataset.open);
      localStorage.setItem('hh.space', 'all');
      location.href = '/dashboard';
    }));
    $$('[data-take-srv]', body).forEach((b) => b.addEventListener('click', () => {
      const s = list.find((x) => x.id === b.dataset.takeSrv);
      openTakeAction({ target: 'server', server: { id: s.id, name: s.name, ownerName: s.owner.username }, user: s.owner, onDone: () => consoleServers(body) });
    }));
    $$('[data-transfer]', body).forEach((b) => b.addEventListener('click', () => {
      const s = list.find((x) => x.id === b.dataset.transfer);
      const to = prompt(`Transfer "${s.name}" to which account? Enter their username or email.`);
      if (!to || !to.trim()) return;
      if (!confirm(`Give "${s.name}" to ${to.trim()}?\n\nThey become the owner with full control, and the server's plan moves to their account. The old owner loses access unless you also make them a member. This is audited.`)) return;
      attempt(async () => {
        await api('POST', `/api/admin/servers/${s.id}/transfer`, { to: to.trim() });
        toast('Ownership transferred.');
        consoleServers(body);
      });
    }));
    $$('[data-act]', body).forEach((b) => b.addEventListener('click', () => attempt(async () => {
      await api('POST', `/api/servers/${b.dataset.id}/${b.dataset.act}`);
      toast(b.dataset.act === 'start' ? 'Starting...' : 'Stopping...');
      setTimeout(() => consoleServers(body), 1500);
    })));
  };
  body.innerHTML = `
    <div class="row" style="margin-bottom:10px">
      <input type="search" id="srv-q" placeholder="Search server, owner, email, version" style="max-width:320px">
      <select id="srv-filter" style="max-width:170px"><option value="all">All</option><option value="running">Running</option><option value="stopped">Stopped</option><option value="suspended">Suspended</option></select>
      <span class="muted small">${list.length} server${list.length === 1 ? '' : 's'}</span>
    </div>
    <div class="card" id="srv-list"></div>`;
  $('#srv-q', body).addEventListener('input', (e) => ((q = e.target.value.trim().toLowerCase()), draw()));
  $('#srv-filter', body).addEventListener('change', (e) => ((filter = e.target.value), draw()));
  draw();
}

// ---------- roles & permissions ----------
async function consoleRoles(body) {
  const d = await api('GET', '/api/admin/roles');
  const editable = hasPerm('roles.manage');
  const roles = d.roles;
  const groups = [...new Set(d.permissions.map((p) => p.group))];
  body.innerHTML = `
    <p class="muted" style="margin-top:0">${editable
      ? 'Tick what each role may do. Changes apply right away to everyone with that role and are saved to the database. Owner always has everything; Customers only ever manage their own servers.'
      : 'What each role may do. Only people with <b>Edit roles</b> can change this.'}</p>
    <div class="role-cards">${roles.map((r) => `<div class="stat"><div class="stat-num" style="font-size:16px"><span class="badge ${ROLE_BADGE[r.id] || ''}">${esc(r.label)}</span></div>
      <div class="stat-label" style="margin-top:6px">${esc(r.description)}</div></div>`).join('')}</div>
    <div class="card stack" style="margin-top:12px">
      <h3 style="margin-bottom:2px">How each role looks in-game</h3>
      <p class="hint" style="margin:0 0 10px">Each member's own skin with their role badge above the head, the glow (Security blue, Owner gold) and the tab-list entry. Staff can hide their name or use an alias while investigating — the preview shows the default look.</p>
      <div class="rp-grid" id="role-previews"></div>
    </div>
    <div class="card" style="margin-top:12px;overflow-x:auto">
      <table class="perm-table"><thead><tr><th>Permission</th>${roles.map((r) => `<th class="c">${esc(r.label)}</th>`).join('')}</tr></thead><tbody>
      ${groups.map((g) => `<tr class="perm-group"><td colspan="${roles.length + 1}">${esc(g)}</td></tr>${d.permissions.filter((p) => p.group === g).map((p) => `<tr>
        <td><b>${esc(p.label)}</b><div class="small muted">${esc(p.description)}</div></td>
        ${roles.map((r) => `<td class="c"><input type="checkbox" data-role="${r.id}" data-perm="${p.id}" ${r.permissions.includes(p.id) ? 'checked' : ''} ${!editable || r.locked ? 'disabled' : ''} title="${esc(r.label)}: ${esc(p.label)}"></td>`).join('')}
      </tr>`).join('')}`).join('')}
      </tbody></table>
    </div>
    ${editable ? '<div class="row" style="margin-top:10px"><button class="btn sm" id="roles-reset">Reset all roles to the defaults</button></div>' : ''}`;
  // Role previews: one example player per role (CodingJeff-style body renders via mc-heads.net, by the current skin through /api/mc).
  // In-game previews: staff-only (they reveal which accounts hold which role). Each card shows a
  // role's ACTUAL members rendering THEIR OWN Minecraft skin from their mcName — never a role-based
  // or hardcoded skin. Roles with several members get a pager (one preview at a time).
  if (typeof rolePreview === 'function' && hasPerm('users.view')) {
    const users = await api('GET', '/api/team/users').catch(() => []);
    const memberOf = (roleId) => users.filter((u) => u.role === roleId && u.mcName).map((u) => ({ name: u.mcName, username: u.username }));
    const pagerMembers = {}; // idx key -> { members, role, sec, own }
    const flip = (idx, dir) => {
      const st = pagerMembers[idx];
      if (!st) return;
      st.i = (st.i + dir + st.members.length) % st.members.length;
      const m = st.members[st.i];
      $(`#${idx}-view`, body).innerHTML = rolePreview(m.name, {
        role: st.role, glow: st.sec || st.own, glowScope: 'everyone', staffViewing: true, compact: true, name: m.username,
      });
      $(`#${idx}-count`, body).textContent = `${st.i + 1} / ${st.members.length}`;
    };
    window.__rpFlip = flip;
    const box = $('#role-previews', body);
    if (box) box.innerHTML = roles.filter((r) => !r.customer || ['youtuber', 'streamer', 'tiktoker', 'creator'].includes(r.id)).map((r) => {
      const sec = r.id === 'security';
      const own = r.id === 'owner';
      const members = memberOf(r.id);
      let cells;
      if (!members.length) {
        cells = `<div class="rp-empty">No members with a Minecraft name yet — the preview appears once someone with this role sets one in Account.</div>`;
      } else if (members.length === 1) {
        const m = members[0];
        cells = rolePreview(m.name, { role: r.label, glow: sec || own, glowScope: 'everyone', staffViewing: true, compact: true, name: m.username });
      } else {
        // Multiple members: a pager — one member's preview at a time, flip with the arrows.
        const idx = `rp${r.id}`;
        cells = `<div class="rp-pager" data-pager="${idx}">
          <div class="rp-pager-view" id="${idx}-view">${rolePreview(members[0].name, { role: r.label, glow: sec || own, glowScope: 'everyone', staffViewing: true, compact: true, name: members[0].username })}</div>
          <div class="rp-pager-bar">
            <button class="btn sm" data-flip="${idx}" data-dir="-1" title="Previous member" ${members.length < 2 ? 'disabled' : ''}>←</button>
            <span class="rp-pager-count" id="${idx}-count">1 / ${members.length}</span>
            <button class="btn sm" data-flip="${idx}" data-dir="1" title="Next member" ${members.length < 2 ? 'disabled' : ''}>→</button>
          </div>
        </div>`;
      }
      if (members.length > 1) pagerMembers[`rp${r.id}`] = { members, role: r.label, sec, own, i: 0 };
      return `<div class="rp-cell"><div class="rp-cell-head"><span class="badge ${ROLE_BADGE[r.id] || ''}">${esc(r.label)}</span>${members.length ? ` <span class="muted small">${members.length} member${members.length === 1 ? '' : 's'}</span>` : ''}</div>${cells}</div>`;
    }).join('');
    $$('[data-flip]', body).forEach((b) => b.addEventListener('click', () => flip(b.dataset.flip, Number(b.dataset.dir))));
  }
  $$('input[data-role]', body).forEach((box) => box.addEventListener('change', () => attempt(async () => {
    const role = box.dataset.role;
    const perms = $$(`input[data-role="${role}"]`, body).filter((b) => b.checked).map((b) => b.dataset.perm);
    await api('PUT', `/api/admin/roles/${role}`, { permissions: perms });
    toast(`${roles.find((r) => r.id === role).label} updated`);
  }).catch(() => (box.checked = !box.checked))));
  if ($('#roles-reset', body)) $('#roles-reset', body).addEventListener('click', () => {
    if (!confirm('Reset every role to the default permissions?')) return;
    attempt(async () => {
      await api('POST', '/api/admin/roles/reset');
      toast('Roles reset');
      consoleRoles(body);
    });
  });
}

// ---------- audit log ----------
async function consoleAudit(body) {
  const list = await api('GET', '/api/admin/audit?limit=500');
  let q = '';
  const draw = () => {
    const rows = list.filter((e) => !q || `${e.who} ${e.text}`.toLowerCase().includes(q));
    $('#audit-list', body).innerHTML = rows.length
      ? `<table><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>${rows.map((e) => `<tr>
          <td class="small" title="${esc(new Date(e.t).toLocaleString())}">${esc(timeAgo(e.t))}</td>
          <td><b>${esc(e.who)}</b></td><td>${esc(e.text)}${e.serverName ? ` <span class="muted small">(${esc(e.serverName)})</span>` : ''}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted" style="margin:0">No staff actions yet.</p>';
  };
  body.innerHTML = `
    <p class="muted" style="margin-top:0">Every staff action: role changes, suspensions, free plans, promo codes, plan and setting changes.</p>
    <div class="row" style="margin-bottom:10px"><input type="search" id="audit-q" placeholder="Search who or what" style="max-width:320px"><span class="muted small">${list.length} entries</span></div>
    <div class="card" id="audit-list"></div>`;
  $('#audit-q', body).addEventListener('input', (e) => ((q = e.target.value.trim().toLowerCase()), draw()));
  draw();
}

// ---------- system ----------
async function consoleSystem(body) {
  const [sys, ov] = await Promise.all([api('GET', '/api/system'), api('GET', '/api/admin/overview')]);
  const row = (k, v) => `<tr><td class="muted">${k}</td><td>${v}</td></tr>`;
  body.innerHTML = `
    <div class="card"><table>
      ${row('Platform', esc(sys.platform))}
      ${row('Node.js', esc(ov.system ? ov.system.node : '-'))}
      ${row('Tree Host uptime', ov.system ? fmtUptime(ov.system.uptimeSec * 1000) : '-')}
      ${row('Memory', `${fmtMem(sys.totalMemMb - sys.freeMemMb)} used of ${fmtMem(sys.totalMemMb)}`)}
      ${row('Server isolation', sys.isolated ? '<span class="badge green">Docker: every server in its own container</span>' : '<span class="badge yellow">off (servers run directly on the machine)</span>')}
      ${row('Data folder', `<code>${esc(sys.dataDir)}</code>`)}
      ${row('Java', `System: ${sys.java && sys.java.system ? `<code>Java ${esc(sys.java.system)}</code>` : '<span class="muted">none</span>'}
        · Downloaded by Tree Host: ${sys.java && sys.java.managed && sys.java.managed.length ? sys.java.managed.map((m) => `<code>Java ${esc(m)}</code>`).join(' ') : '<span class="muted">none yet (downloaded when a server needs it)</span>'}`)}
    </table></div>
    <div class="card" style="margin-top:12px"><h3 style="margin-bottom:8px">Running servers</h3>
      ${sys.servers.length ? `<table><thead><tr><th>Server</th><th>Memory</th></tr></thead><tbody>${sys.servers.map((s) => `<tr><td>${esc(s.name)}</td><td class="small">${s.usedMb ? fmtMem(s.usedMb) : '?'} / ${s.maxMb ? fmtMem(s.maxMb) : '?'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted" style="margin:0">None running.</p>'}</div>`;
}

// ---------- managed plugins (#staff-plugin) ----------
// Every plugin Tree Host puts on servers by itself: the built-in Tree Host Staff plugin and any staff add here.
// Server side: src/managed-plugins.js. Viewing needs system.view; changes need system.manage.

const MP_STATES = {
  current: { label: 'Up to date', badge: 'green' },
  outdated: { label: 'Different version', badge: 'yellow' },
  missing: { label: 'Missing', badge: 'red' },
  disabled: { label: 'Turned off by owner', badge: '' },
  removed: { label: 'Removed by owner', badge: '' },
};

async function consoleStaffPlugin(body) {
  const canManage = hasPerm('system.manage');
  let data = await api('GET', '/api/admin/managed-plugins');
  let q = '';
  const typeLabel = (id) => (data.types.find((t) => t.id === id) || { label: id }).label;
  const fitsLabel = (p) => mpFits(p.platforms);

  const reload = async () => {
    data = await api('GET', '/api/admin/managed-plugins');
    draw();
  };

  const coverageBar = (c) => {
    if (!c.total) return '<div class="mp-cov"><div class="mp-bar empty"></div><div class="small muted">No servers it applies to yet.</div></div>';
    const seg = (n, cls) => (n ? `<div class="${cls}" style="flex:${n}"></div>` : '');
    const off = c.disabled + c.removed;
    const issues = [c.outdated && `${c.outdated} different version`, c.missing && `${c.missing} missing`, off && `${off} turned off or removed by the owner`].filter(Boolean);
    return `<div class="mp-cov">
      <div class="mp-bar">${seg(c.current, 'ok')}${seg(c.outdated, 'warn')}${seg(c.missing, 'bad')}${seg(off, 'off')}</div>
      <div class="small"><b>${c.current}</b> <span class="muted">of ${c.total} server${c.total === 1 ? '' : 's'} up to date${issues.length ? ` · ${issues.join(' · ')}` : ''}</span></div>
    </div>`;
  };

  const card = (p) => {
    const badges = [
      p.builtIn ? '<span class="badge blue">Built in</span>' : '',
      p.locked ? `<span class="badge yellow" title="Customers can't remove, turn off or replace it; it's put back if it goes missing">${ic('lock')} Locked</span>` : '<span class="badge" title="Owners may remove or turn it off">Optional</span>',
      p.paused ? '<span class="badge red" title="Not installed anywhere new and not enforced">Paused</span>' : '',
      !p.builtIn && !p.autoInstall && !p.paused ? '<span class="badge" title="Only installed when you push it">Manual</span>' : '',
      p.builtIn && p.source === 'uploaded' ? '<span class="badge green" title="A build uploaded here, not the one bundled with Tree Host">Uploaded build</span>' : '',
      p.builtIn && p.source === 'missing' ? '<span class="badge red">Jar missing</span>' : '',
    ].join('');
    const types = p.serverTypes.length ? p.serverTypes.map((t) => `<span class="tag">${esc(typeLabel(t))}</span>`).join('') : `<span class="tag">${esc(fitsLabel(p))}</span>`;
    return `<div class="mp-card${p.paused ? ' paused' : ''}" data-id="${esc(p.id)}">
      <div class="mp-icon${p.builtIn ? ' builtin' : ''}">${ic(p.builtIn ? 'shield' : 'puzzle')}</div>
      <div class="mp-main">
        <div class="mp-title"><b>${esc(p.name)}</b>${p.version ? `<span class="mp-ver">v${esc(p.version)}</span>` : ''}${badges}</div>
        ${p.description ? `<p class="mp-desc">${esc(p.description)}</p>` : ''}
        <div class="mp-meta small muted"><code>${esc(p.filename)}</code> · ${fmtSize(p.size)}${p.uploadedAt ? ` · updated ${esc(timeAgo(p.uploadedAt))}${p.uploadedBy ? ` by ${esc(p.uploadedBy)}` : ''}` : ''}</div>
        <div class="plugin-tags">${types}</div>
        ${coverageBar(p.coverage)}
      </div>
      <div class="mp-actions">
        <button class="btn sm" data-mp="details">${ic('eye')} Details</button>
        ${canManage ? `<button class="btn sm" data-mp="version">${ic('upload')} New version</button>` : ''}
        ${canManage && !p.builtIn ? `<button class="btn sm" data-mp="edit">${ic('sliders')} Settings</button>` : ''}
        ${canManage && !p.paused ? `<button class="btn sm" data-mp="push" title="Install it on every server it belongs on now${p.locked ? '' : ', including where an owner removed it'}">${ic('refresh')} Push now</button>` : ''}
        ${canManage && !p.builtIn ? `<button class="btn sm danger" data-mp="remove">${ic('trash')} Remove</button>` : ''}
      </div>
    </div>`;
  };

  function draw() {
    const all = data.plugins;
    const list = all.filter((p) => !q || [p.name, p.filename, p.description, p.version].some((v) => String(v || '').toLowerCase().includes(q)));
    const sum = all.reduce((a, p) => ((a.total += p.coverage.total), (a.current += p.coverage.current), (a.bad += p.coverage.outdated + p.coverage.missing), a), { total: 0, current: 0, bad: 0 });
    const pct = sum.total ? Math.round((sum.current / sum.total) * 100) : 100;
    const stat = (num, label, cls = '') => `<div class="stat ${cls}"><div class="stat-num">${num}</div><div class="stat-label">${label}</div></div>`;
    body.innerHTML = `
      <p class="muted" style="margin-top:0;max-width:760px">Plugins Tree Host installs on customer, demo and team servers by itself. Every server is checked when it starts and every 30 seconds.
        <b>Locked</b> plugins are put back if they go missing and can't be removed by owners; <b>optional</b> ones are installed once per version.</p>
      <div class="stat-row">
        ${stat(all.length, `managed plugin${all.length === 1 ? '' : 's'}`)}
        ${stat(all.filter((p) => p.locked && !p.paused).length, 'locked on servers')}
        ${stat(`${pct}%`, 'installs up to date', pct < 100 ? 'mp-stat-warn' : '')}
        ${stat(sum.bad, 'installs needing attention', sum.bad ? 'mp-stat-bad' : '')}
      </div>
      <div class="mp-toolbar">
        <input type="search" id="mp-q" placeholder="Search plugins..." value="${esc(q)}">
        <span style="flex:1"></span>
        ${canManage ? `<button class="btn" id="mp-sync" title="Check every server for every managed plugin now">${ic('refresh')} Check all servers</button>
        <button class="btn primary" id="mp-add">${ic('plus')} Add plugin</button>` : ''}
      </div>
      <div class="mp-list">${list.length ? list.map(card).join('') : `<div class="card muted">No plugins match "${esc(q)}".</div>`}</div>
      ${!canManage ? '<p class="hint small">You can look, but adding or changing managed plugins needs the "Manage required plugins" permission.</p>' : ''}`;

    const search = $('#mp-q', body);
    search.addEventListener('input', () => {
      q = search.value.trim().toLowerCase();
      const pos = search.selectionStart;
      draw();
      $('#mp-q', body).focus();
      $('#mp-q', body).setSelectionRange(pos, pos);
    });
    $('#mp-add', body)?.addEventListener('click', () => mpAddModal(data.types, reload));
    $('#mp-sync', body)?.addEventListener('click', (e) =>
      mpBusy(e.currentTarget, async () => {
        const r = await api('POST', '/api/admin/managed-plugins-sync');
        toast(`Checked ${r.servers} server${r.servers === 1 ? '' : 's'}: ${r.installed} installed, ${r.restored} put back${r.failed ? `, ${r.failed} failed` : ''}.`);
        await reload();
      }),
    );
    $$('.mp-card', body).forEach((el) => {
      const p = data.plugins.find((x) => x.id === el.dataset.id);
      $$('[data-mp]', el).forEach((b) =>
        b.addEventListener('click', () => {
          const act = b.dataset.mp;
          if (act === 'details') mpDetailsModal(p.id, { typeLabel, fitsLabel, canManage, reload });
          if (act === 'version') mpVersionModal(p, reload);
          if (act === 'edit') mpSettingsModal(p, data.types, reload);
          if (act === 'remove') mpRemoveModal(p, reload);
          if (act === 'push')
            mpBusy(b, async () => {
              const r = await api('POST', `/api/admin/managed-plugins/${encodeURIComponent(p.id)}/push`);
              toast(`${p.name}: ${r.installed + r.restored} server${r.installed + r.restored === 1 ? '' : 's'} updated, ${r.servers} checked${r.failed ? `, ${r.failed} failed` : ''}.`);
              await reload();
            });
        }),
      );
    });
  }
  draw();
}

/** Disables a button while its action runs (and shows errors as toasts). */
async function mpBusy(btn, fn) {
  btn.disabled = true;
  try {
    await fn();
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

/**
 * plugin.yml from a .jar picked in the browser, so the form can fill itself in. Reads the zip's central directory
 * and inflates just that one entry. Returns { name, version, description } or null (old browser, odd jar...).
 */
async function mpReadPluginYml(file) {
  try {
    const tail = new DataView(await file.slice(Math.max(0, file.size - 65557)).arrayBuffer());
    let eocd = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return null;
    const count = tail.getUint16(eocd + 10, true);
    const cdSize = tail.getUint32(eocd + 12, true);
    const cdOff = tail.getUint32(eocd + 16, true);
    const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
    const dec = new TextDecoder();
    let hit = null;
    for (let i = 0, p = 0; i < count && p + 46 <= cd.byteLength; i++) {
      const nameLen = cd.getUint16(p + 28, true);
      const name = dec.decode(new Uint8Array(cd.buffer, p + 46, nameLen));
      const rank = { 'plugin.yml': 4, 'paper-plugin.yml': 3, 'velocity-plugin.json': 2, 'bungee.yml': 1 }[name] || 0;
      if (rank > (hit ? hit.rank : 0)) hit = { name, rank, method: cd.getUint16(p + 10, true), size: cd.getUint32(p + 20, true), local: cd.getUint32(p + 42, true) };
      p += 46 + nameLen + cd.getUint16(p + 30, true) + cd.getUint16(p + 32, true);
    }
    if (!hit || hit.size > 1 << 20) return null;
    const lh = new DataView(await file.slice(hit.local, hit.local + 30).arrayBuffer());
    const start = hit.local + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    let blob = file.slice(start, start + hit.size);
    if (hit.method === 8) {
      if (typeof DecompressionStream === 'undefined') return null;
      blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    } else if (hit.method !== 0) return null;
    const text = await blob.text();
    if (hit.name.endsWith('.json')) {
      const j = JSON.parse(text);
      return { file: hit.name, name: j.name || j.id || '', version: j.version || '', description: j.description || '' };
    }
    const field = (k) => {
      const m = new RegExp(`^${k}\\s*:\\s*(.*)$`, 'm').exec(text);
      return m ? m[1].replace(/\s+#.*$/, '').trim().replace(/^['"]|['"]$/g, '') : '';
    };
    return { file: hit.name, name: field('name'), version: field('version'), description: field('description') };
  } catch {
    return null;
  }
}

/** A drop area for one .jar; onFile(file, pluginYml) runs when one is picked. */
function mpJarPicker(root, onFile) {
  const dz = $('.mp-drop', root);
  const input = $('input[type=file]', dz);
  const pick = async (f) => {
    if (!f) return;
    if (!/\.jar$/i.test(f.name)) return toast('Pick a .jar file.', 'error');
    if (f.size > 50 * 1024 * 1024) return toast('Plugins can be up to 50 MB.', 'error');
    const yml = await mpReadPluginYml(f);
    dz.classList.add('has-file');
    $('.mp-drop-text', dz).innerHTML = `${ic('check')} <b>${esc(f.name)}</b> <span class="muted">· ${fmtSize(f.size)}${yml && yml.name ? ` · ${esc(yml.file)}: ${esc(yml.name)} ${esc(yml.version)}` : ''}</span>`;
    onFile(f, yml);
  };
  dz.addEventListener('dragover', (e) => (e.preventDefault(), dz.classList.add('over')));
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('over');
    pick(e.dataTransfer.files[0]);
  });
  input.addEventListener('change', () => pick(input.files[0]));
}
const MP_DROP = `<div class="mp-drop"><input type="file" accept=".jar" hidden id="mp-file">
  <div class="mp-drop-text">${ic('upload')} Drop a <b>.jar</b> here or <label for="mp-file">choose a file</label> <span class="muted">(up to 50 MB)</span></div></div>`;

/** Where a plugin goes when no server types are picked: every server its jar is a plugin for. */
function mpFits(platforms) {
  const names = { bukkit: 'Paper-family servers', velocity: 'Velocity proxies', bungee: 'BungeeCord and Waterfall proxies' };
  const list = (platforms && platforms.length ? platforms : ['bukkit']).map((x) => names[x]).filter(Boolean);
  return `Every one of: ${list.join(', ')}`;
}

const mpTypePicks = (types, picked) =>
  `<div class="row" style="flex-wrap:wrap;gap:6px">${types.map((t) => `<label class="tag-pick"><input type="checkbox" name="type" value="${esc(t.id)}" ${picked.includes(t.id) ? 'checked' : ''}> ${esc(t.label)}${t.family !== 'bukkit' ? ' <span class="muted small">(proxy)</span>' : ''}</label>`).join('')}</div>
   <div class="hint small" style="margin:4px 0 0">None picked = every server the jar is a plugin for: plugin.yml → Paper family, velocity-plugin.json → Velocity, bungee.yml → BungeeCord and Waterfall.</div>`;

function mpAddModal(types, reload) {
  const { root, close } = openModal(`
    <h2>${ic('plus')} Add a managed plugin</h2>
    <form id="mp-add-form" class="stack">
      ${MP_DROP}
      <div class="grid2">
        <label class="field">Name <input type="text" name="name" maxlength="60" placeholder="Read from the jar" required></label>
        <label class="field">Version <input type="text" name="version" maxlength="40" placeholder="Read from the jar"></label>
      </div>
      <label class="field">Description <textarea name="description" rows="2" maxlength="500" placeholder="What it does (owners see this on their Plugins tab)"></textarea></label>
      <div class="mp-field"><span>Server types</span>${mpTypePicks(types, [])}</div>
      <label class="check"><input type="checkbox" name="locked" checked> <span><b>Locked</b><br><span class="muted small">Owners can't remove, turn off or replace it, and it's put back if it goes missing.</span></span></label>
      <label class="check"><input type="checkbox" name="autoInstall" checked> <span><b>Install automatically</b><br><span class="muted small">On every matching server now and on new ones. Off: only when you press Push now.</span></span></label>
      <label class="field">Notes for staff (optional) <textarea name="notes" rows="2" maxlength="1000" placeholder="Why we run it, config tips, ..."></textarea></label>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary" disabled>Add plugin</button></div>
    </form>`);
  const form = $('#mp-add-form', root);
  let file = null;
  mpJarPicker(root, (f, yml) => {
    file = f;
    if (yml) {
      if (yml.name && !form.name.value) form.name.value = yml.name;
      if (yml.version) form.version.value = yml.version;
      if (yml.description && !form.description.value) form.description.value = yml.description;
    }
    if (!form.name.value) form.name.value = f.name.replace(/\.jar$/i, '');
    $('[type=submit]', form).disabled = false;
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!file) return toast('Pick the plugin .jar first.', 'error');
    mpBusy($('[type=submit]', form), async () => {
      const qs = new URLSearchParams({
        filename: file.name,
        name: form.name.value.trim(),
        version: form.version.value.trim(),
        description: form.description.value.trim(),
        notes: form.notes.value.trim(),
        locked: form.locked.checked ? '1' : '0',
        autoInstall: form.autoInstall.checked ? '1' : '0',
        types: $$('[name=type]:checked', form).map((c) => c.value).join(','),
      });
      const p = await api('POST', `/api/admin/managed-plugins?${qs}`, file);
      toast(`${p.name} added${p.autoInstall ? ': servers get it within a minute' : ''}.`);
      close();
      await reload();
    });
  });
}

function mpVersionModal(p, reload) {
  const { root, close } = openModal(`
    <h2>${ic('upload')} New version of ${esc(p.name)}</h2>
    <p class="muted" style="margin-top:0">Servers have <b>${p.version ? `v${esc(p.version)}` : 'the current build'}</b> (<code>${esc(p.filename)}</code>).
      The new build replaces it on every server within a minute${p.locked ? '' : ' (and on servers where the owner removed the old one)'}.
      ${p.builtIn ? 'It must be the Tree Host staff plugin (<code>name: TreeHostStaff</code> in plugin.yml).' : ''}</p>
    <form id="mp-ver-form" class="stack">
      ${MP_DROP}
      <label class="field">Version <input type="text" name="version" maxlength="40" placeholder="Read from plugin.yml"></label>
      ${p.builtIn ? '' : '<label class="check hidden" id="mp-rename"><input type="checkbox" name="rename" checked> <span>Use the new file name <code id="mp-newname"></code> on servers (the old file is removed)</span></label>'}
      <label class="field">What changed (optional) <textarea name="notes" rows="3" maxlength="1000" placeholder="Release notes for staff"></textarea></label>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary" disabled>Upload and roll out</button></div>
    </form>`);
  const form = $('#mp-ver-form', root);
  let file = null;
  mpJarPicker(root, (f, yml) => {
    file = f;
    if (yml && yml.version) form.version.value = yml.version;
    if (yml && yml.name && p.builtIn && yml.name !== 'TreeHostStaff') toast(`That jar is "${yml.name}", not TreeHostStaff.`, 'error');
    const rn = $('#mp-rename', root);
    if (rn) {
      rn.classList.toggle('hidden', f.name === p.filename);
      $('#mp-newname', root).textContent = f.name;
    }
    $('[type=submit]', form).disabled = false;
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!file) return toast('Pick the new .jar first.', 'error');
    mpBusy($('[type=submit]', form), async () => {
      const qs = new URLSearchParams({ version: form.version.value.trim(), notes: form.notes.value.trim() });
      if (form.rename && form.rename.checked && file.name !== p.filename) qs.set('filename', file.name);
      const r = await api('POST', `/api/admin/managed-plugins/${encodeURIComponent(p.id)}/jar?${qs}`, file);
      toast(`${r.name} ${r.version ? `v${r.version} ` : ''}is rolling out to servers.`);
      close();
      await reload();
    });
  });
}

function mpSettingsModal(p, types, reload) {
  const { root, close } = openModal(`
    <h2>${ic('sliders')} ${esc(p.name)} settings</h2>
    <form id="mp-set-form" class="stack">
      <div class="grid2">
        <label class="field">Name <input type="text" name="name" maxlength="60" value="${esc(p.name)}" required></label>
        <label class="field">Version label <input type="text" name="version" maxlength="40" value="${esc(p.version)}"></label>
      </div>
      <label class="field">Description <textarea name="description" rows="2" maxlength="500">${esc(p.description)}</textarea></label>
      <div class="mp-field"><span>Server types</span>${mpTypePicks(types, p.serverTypes)}</div>
      <label class="check"><input type="checkbox" name="locked" ${p.locked ? 'checked' : ''}> <span><b>Locked</b><br><span class="muted small">Owners can't remove, turn off or replace it, and it's put back if it goes missing.</span></span></label>
      <label class="check"><input type="checkbox" name="autoInstall" ${p.autoInstall ? 'checked' : ''}> <span><b>Install automatically</b><br><span class="muted small">Off: only installed when you press Push now.</span></span></label>
      <label class="check"><input type="checkbox" name="paused" ${p.paused ? 'checked' : ''}> <span><b>Paused</b><br><span class="muted small">Not installed or enforced anywhere. Copies already on servers stay, and owners can remove them.</span></span></label>
      <label class="field">Notes for staff <textarea name="notes" rows="3" maxlength="1000">${esc(p.notes || '')}</textarea></label>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></div>
    </form>`);
  const form = $('#mp-set-form', root);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    mpBusy($('[type=submit]', form), async () => {
      await api('PUT', `/api/admin/managed-plugins/${encodeURIComponent(p.id)}`, {
        name: form.name.value.trim(),
        version: form.version.value.trim(),
        description: form.description.value.trim(),
        notes: form.notes.value.trim(),
        locked: form.locked.checked,
        autoInstall: form.autoInstall.checked,
        paused: form.paused.checked,
        serverTypes: $$('[name=type]:checked', form).map((c) => c.value),
      });
      toast('Saved.');
      close();
      await reload();
    });
  });
}

function mpRemoveModal(p, reload) {
  const { root, close } = openModal(`
    <h2>${ic('trash')} Stop managing ${esc(p.name)}?</h2>
    <p class="muted" style="margin-top:0">Tree Host stops installing and enforcing it. What should happen to the copies on ${p.coverage.total} server${p.coverage.total === 1 ? '' : 's'}?</p>
    <form id="mp-rm-form" class="stack">
      <label class="check"><input type="radio" name="purge" value="0" checked> <span><b>Leave them</b><br><span class="muted small">They become the owners' own plugin: they can keep or delete it.</span></span></label>
      <label class="check"><input type="radio" name="purge" value="1"> <span><b>Delete them from every server too</b><br><span class="muted small">Running servers keep it loaded until their next restart.</span></span></label>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn danger">Remove</button></div>
    </form>`);
  const form = $('#mp-rm-form', root);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    mpBusy($('[type=submit]', form), async () => {
      const purge = $('[name=purge]:checked', form).value === '1';
      const r = await api('DELETE', `/api/admin/managed-plugins/${encodeURIComponent(p.id)}${purge ? '?purge=1' : ''}`);
      toast(`${p.name} is no longer managed${purge ? ` (deleted ${r.removedFrom} file${r.removedFrom === 1 ? '' : 's'} from servers)` : ''}.`);
      close();
      await reload();
    });
  });
}

async function mpDetailsModal(id, { typeLabel, fitsLabel, canManage, reload }) {
  const p = await api('GET', `/api/admin/managed-plugins/${encodeURIComponent(id)}`).catch((e) => toast(e.message, 'error'));
  if (!p) return;
  let filter = 'all';
  const row = (k, v) => `<tr><td class="muted" style="width:150px">${k}</td><td>${v}</td></tr>`;
  const { root, close } = openModal(`
    <h2>${ic(p.builtIn ? 'shield' : 'puzzle')} ${esc(p.name)} ${p.version ? `<span class="mp-ver">v${esc(p.version)}</span>` : ''}</h2>
    ${p.description ? `<p style="margin-top:0">${esc(p.description)}</p>` : ''}
    <div class="card"><table>
      ${row('File on servers', `<code>${esc(p.filename)}</code> · ${fmtSize(p.size)}`)}
      ${row('SHA-256', `<code class="mp-hash" title="Click to copy">${esc(p.hash || 'unknown')}</code>`)}
      ${row('Rules', `${p.locked ? `${ic('lock')} Locked: owners can't remove it` : 'Optional: owners may remove or turn it off'}${p.paused ? ' · <b>paused</b>' : ''}${!p.builtIn && !p.autoInstall ? ' · installed only when pushed' : ''}`)}
      ${row('Server types', p.serverTypes.length ? p.serverTypes.map((t) => esc(typeLabel(t))).join(', ') : esc(fitsLabel(p)))}
      ${p.builtIn ? row('Source', p.source === 'uploaded' ? 'Uploaded in the Staff Console' : p.source === 'bundled' ? 'Bundled with Tree Host (<code>minecraft-plugin/TreeHostStaff.jar</code>)' : '<span class="badge red">missing</span>') : ''}
      ${p.uploadedAt ? row('Uploaded', `${esc(new Date(p.uploadedAt).toLocaleString())}${p.uploadedBy ? ` by <b>${esc(p.uploadedBy)}</b>` : ''}`) : ''}
      ${p.notes ? row('Notes', `<div style="white-space:pre-wrap">${esc(p.notes)}</div>`) : ''}
    </table></div>
    ${p.history && p.history.length ? `<div class="card" style="margin-top:12px"><h3 style="margin-bottom:8px">Earlier versions</h3><table>
      ${p.history.map((h) => `<tr><td>${h.version ? `v${esc(h.version)}` : '<span class="muted">unnamed</span>'}</td><td class="small muted">${h.uploadedAt ? esc(new Date(h.uploadedAt).toLocaleDateString()) : 'bundled'}${h.uploadedBy ? ` · ${esc(h.uploadedBy)}` : ''}</td><td class="small"><code title="${esc(h.hash || '')}">${esc((h.hash || '').slice(0, 12))}</code></td></tr>`).join('')}
    </table></div>` : ''}
    <div class="card" style="margin-top:12px">
      <div class="row" style="justify-content:space-between;flex-wrap:wrap;margin-bottom:8px"><h3 style="margin:0">Servers (${p.servers.length})</h3>
        <div class="row" id="mp-filter" style="flex-wrap:wrap;gap:6px"></div></div>
      <div id="mp-servers"></div>
    </div>
    <div class="modal-actions">
      <a class="btn" href="/api/admin/managed-plugins/${encodeURIComponent(p.id)}/jar">${ic('download')} Download jar</a>
      ${canManage && p.builtIn && p.canRevert ? `<button class="btn danger" id="mp-revert">Go back to the bundled build</button>` : ''}
      <span style="flex:1"></span>
      <button class="btn primary" data-close>Close</button>
    </div>`);
  const drawServers = () => {
    const counts = p.servers.reduce((a, s) => ((a[s.state] = (a[s.state] || 0) + 1), a), {});
    $('#mp-filter', root).innerHTML = ['all', ...Object.keys(MP_STATES).filter((k) => counts[k])]
      .map((k) => `<button type="button" class="chip${filter === k ? ' on' : ''}" data-f="${k}">${k === 'all' ? `All ${p.servers.length}` : `${MP_STATES[k].label} ${counts[k]}`}</button>`).join('');
    $$('[data-f]', root).forEach((b) => b.addEventListener('click', () => ((filter = b.dataset.f), drawServers())));
    const rows = p.servers.filter((s) => filter === 'all' || s.state === filter);
    $('#mp-servers', root).innerHTML = rows.length
      ? `<table><thead><tr><th>Server</th><th>Type</th><th>Status</th></tr></thead><tbody>${rows
          .map((s) => `<tr><td><b>${esc(s.name)}</b> <span class="small muted">${esc(s.space)}${s.running ? ' · running' : ''}</span></td><td class="small">${esc(typeLabel(s.type))}</td><td><span class="badge ${MP_STATES[s.state].badge}">${MP_STATES[s.state].label}</span></td></tr>`)
          .join('')}</tbody></table>`
      : '<p class="muted" style="margin:0">No servers here.</p>';
  };
  drawServers();
  $('.mp-hash', root).addEventListener('click', () => navigator.clipboard && navigator.clipboard.writeText(p.hash).then(() => toast('Hash copied.')));
  $('#mp-revert', root)?.addEventListener('click', (e) =>
    mpBusy(e.currentTarget, async () => {
      await api('DELETE', `/api/admin/managed-plugins/${encodeURIComponent(p.id)}/jar`);
      toast('Servers are going back to the bundled staff plugin.');
      close();
      await reload();
    }),
  );
}

// ---------- blog (Staff Console → Blog): write the traffic-engine posts ----------
async function consoleBlog(body) {
  const list = await api('GET', '/api/admin/blog');
  const pill = (p) => (p.custom ? '<span class="badge green">staff post</span>' : '<span class="badge">built-in</span>');
  body.innerHTML = `
    <p class="muted" style="margin-top:0">Posts go live at <b>/blog/&lt;slug&gt;</b> the moment you publish: they enter the sitemap, get Article + FAQ structured data, and end on the pricing / demo / buyer-protection CTAs. Write for the questions people search ("how much RAM does a Minecraft server need") — that is where the traffic comes from.</p>
    <div class="card stack">
      <h3>Posts (${list.posts.length})</h3>
      <div id="blog-list">${list.posts.map((p) => `<div class="row" style="gap:10px;align-items:center;padding:6px 0;border-bottom:1px solid var(--border)">
        <div style="flex:1;min-width:0"><b>${esc(p.title)}</b> ${pill(p)}<div class="small muted">/blog/${esc(p.slug)} · updated ${esc(p.updated)}${p.by ? ` · by ${esc(p.by)}` : ''}</div></div>
        <a class="btn sm" href="/blog/${esc(p.slug)}" target="_blank">View</a>
        ${p.custom ? `<button class="btn sm" data-edit="${esc(p.slug)}">Edit</button><button class="btn sm danger" data-del="${esc(p.slug)}">Delete</button>` : ''}
      </div>`).join('')}</div>
    </div>
    <div class="card stack" id="blog-editor">
      <div class="row" style="align-items:baseline;gap:10px"><h3 id="be-title" style="margin:0">Write a post</h3><span class="muted small" id="be-msg"></span></div>
      <div class="be-grid">
        <div class="stack" style="gap:10px">
          <div class="grid2" style="gap:10px">
            <label class="field">URL slug <span class="muted small" style="font-weight:400">/blog/…</span><input id="be-slug" class="mono-input" placeholder="how-to-protect-your-world" pattern="[\\w-]{3,80}"></label>
            <label class="field">Title <input id="be-head" maxlength="140" placeholder="How to Protect Your Minecraft World From Griefers"></label>
          </div>
          <label class="field">Description <span class="muted small" style="font-weight:400">Google result text, aim for ~150 characters</span><input id="be-desc" maxlength="300" placeholder="Six ways to keep your world safe: backups, permissions, claims plugins and what to do after a griefing."><span class="small muted be-count" id="be-desc-count"></span></label>
          <label class="field">Keywords <span class="muted small" style="font-weight:400">comma-separated, optional</span><input id="be-kw" placeholder="minecraft world protection, minecraft backups, griefing"></label>
          <label class="field">Body <span class="be-help">
            <code># heading</code> · <code>- list item</code> · <code>| col | col</code> table (first line = header) · plain text = paragraph · <code>[CTA] text</code> = ending call-to-action · <b>**bold**</b> works</span></label>
          <textarea id="be-body" class="be-editor" rows="16" spellcheck="true" placeholder="# How to protect your world
Backups are the number one protection...

## 1. Turn on automatic backups
- Daily backups keep the last 3
- Restore takes one click

[CTA] Tree Host keeps automatic backups on every plan. See the plans, or try the demo first."></textarea>
          <details style="margin:0"><summary class="muted small">FAQ <span class="muted">(optional — becomes FAQPage structured data for Google)</span></summary>
            <div id="be-faq" class="stack" style="gap:6px;margin-top:8px"></div>
            <button class="btn sm" id="be-faq-add" type="button">+ Add question</button>
          </details>
        </div>
        <div class="be-preview-wrap">
          <div class="small muted" style="font-weight:700;text-transform:uppercase;letter-spacing:.05em;font-size:11px">Live preview <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:400">— how Google sees it</span></div>
          <div class="be-serp">
            <div class="be-serp-url" id="pv-url">demo.treehost.online › blog › …</div>
            <div class="be-serp-title" id="pv-title">Your post title appears here</div>
            <div class="be-serp-desc" id="pv-desc">Your description appears in Google results — the one line that decides whether someone clicks. Aim for ~150 characters.</div>
          </div>
          <div class="small muted" style="font-weight:700;text-transform:uppercase;letter-spacing:.05em;font-size:11px">Article preview</div>
          <div class="be-article" id="pv-article"></div>
        </div>
      </div>
      <div class="row" style="margin-top:4px"><button class="btn primary" id="be-save">Publish post</button><a class="btn sm" id="be-view" href="/blog" target="_blank" style="display:none">View on site ↗</a></div>
    </div>`;

  const faqRow = (q = '', a = '') => {
    const row = document.createElement('div');
    row.className = 'row';
    row.style.gap = '8px';
    row.innerHTML = `<input class="f-q" placeholder="Question" value="${esc(q)}" style="flex:1"><input class="f-a" placeholder="Answer" value="${esc(a)}" style="flex:2"><button class="btn sm" type="button" title="Remove">✕</button>`;
    row.querySelector('button').addEventListener('click', () => row.remove());
    return row;
  };
  $('#be-faq-add', body).addEventListener('click', () => $('#be-faq', body).appendChild(faqRow()));

  // Simple block parser for the textarea format.
  const parseBody = () => {
    const blocks = [];
    let table = null;
    const flushTable = () => { if (table) { blocks.push(table); table = null; } };
    for (const raw of $('#be-body', body).value.split('\n')) {
      const line = raw.trim();
      if (!line) { flushTable(); continue; }
      if (line.startsWith('# ')) { flushTable(); blocks.push({ h2: line.slice(2) }); continue; }
      if (line.startsWith('- ')) { flushTable(); const last = blocks[blocks.length - 1]; if (last && last.list) last.list.push(line.slice(2)); else blocks.push({ list: [line.slice(2)] }); continue; }
      if (line.startsWith('|')) { flushTable(); const cells = line.split('|').slice(1, -1).map((c) => c.trim()); if (!table) table = { table: { head: cells, rows: [] } }; else table.table.rows.push(cells); continue; }
      if (line.startsWith('[CTA]')) { flushTable(); blocks.push({ cta: { text: line.slice(5).trim() } }); continue; }
      flushTable();
      const last = blocks[blocks.length - 1];
      if (last && last.p && !last.h2 && !last.list && !last.table && !last.cta) last.p += ' ' + line;
      else blocks.push({ p: line });
    }
    flushTable();
    return blocks;
  };

  // Live preview: SERP snippet + rendered article, updated as the staff member types.
  const mdInline = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const renderPreview = () => {
    const title = $('#be-head', body).value.trim();
    const desc = $('#be-desc', body).value.trim();
    const slug = $('#be-slug', body).value.trim();
    $('#pv-title', body).textContent = title || 'Your post title appears here';
    $('#pv-desc', body).textContent = desc || 'Your description appears in Google results — the one line that decides whether someone clicks. Aim for ~150 characters.';
    $('#pv-title', body).style.color = title.length > 60 ? '#e8c27a' : '';
    $('#pv-desc', body).style.color = desc.length > 160 ? '#e8c27a' : '';
    $('#be-desc-count', body).textContent = desc ? `${desc.length} chars` : '';
    $('#pv-url', body).textContent = `demo.treehost.online › blog › ${slug || '…'}`;
    // article
    let html = '';
    let table = null;
    const flush = () => {
      if (!table) return;
      html += `<table><thead><tr>${table.head.map((h) => `<th>${mdInline(h)}</th>`).join('')}</tr></thead><tbody>${table.rows
        .map((r) => `<tr>${r.map((c) => `<td>${mdInline(c)}</td>`).join('')}</tr>`)
        .join('')}</tbody></table>`;
      table = null;
    };
    let inList = false;
    for (const raw of $('#be-body', body).value.split('\n')) {
      const line = raw.trim();
      if (!line) { flush(); if (inList) { html += '</ul>'; inList = false; } continue; }
      if (line.startsWith('# ')) { flush(); if (inList) { html += '</ul>'; inList = false; } html += `<h2>${mdInline(line.slice(2))}</h2>`; continue; }
      if (line.startsWith('- ')) { flush(); if (!inList) { html += '<ul>'; inList = true; } html += `<li>${mdInline(line.slice(2))}</li>`; continue; }
      if (line.startsWith('|')) { if (inList) { html += '</ul>'; inList = false; } const cells = line.split('|').slice(1, -1).map((c) => c.trim()); if (!table) table = { head: cells, rows: [] }; else table.rows.push(cells); continue; }
      if (line.startsWith('[CTA]')) { flush(); if (inList) { html += '</ul>'; inList = false; } html += `<div class="be-cta"><b>Call-to-action:</b> ${mdInline(line.slice(5).trim())}</div>`; continue; }
      if (inList) { html += '</ul>'; inList = false; }
      flush();
      // Merge consecutive non-empty plain lines into one paragraph; otherwise start a new one.
      html = html.endsWith('</p>') ? html.slice(0, -4) + ' ' + mdInline(line) + '</p>' : html + `<p>${mdInline(line)}</p>`;
    }
    flush();
    if (inList) html += '</ul>';
    $('#pv-article', body).innerHTML = html || '<span class="muted small">Start typing — the preview renders as you write.</span>';
    // view link
    const v = $('#be-view', body);
    const s = $('#be-save', body).dataset.slug || slug;
    if (s) { v.href = '/blog/' + s; v.style.display = ''; }
  };

  const fillForm = (p) => {
    $('#be-slug', body).value = p ? p.slug : '';
    $('#be-slug', body).readOnly = !!p;
    $('#be-head', body).value = p ? p.title : '';
    $('#be-desc', body).value = p ? p.description : '';
    $('#be-kw', body).value = p && p.keywords ? p.keywords.join(', ') : '';
    let text = '';
    for (const b of p ? p.body : []) {
      if (b.h2) text += `# ${b.h2}\n`;
      else if (b.list) text += b.list.map((li) => `- ${li}`).join('\n') + '\n';
      else if (b.table) { text += `| ${b.table.head.join(' | ')} |\n`; for (const r of b.table.rows) text += `| ${r.join(' | ')} |\n`; }
      else if (b.cta) text += `[CTA] ${b.cta.text}\n`;
      else if (b.p) text += `${b.p}\n`;
      text += '\n';
    }
    $('#be-body', body).value = text.trim();
    const faq = $('#be-faq', body);
    faq.innerHTML = '';
    for (const f of (p && p.faq) || []) faq.appendChild(faqRow(f.q, f.a));
    $('#be-title', body).textContent = p ? `Edit: ${p.title}` : 'Write a post';
    $('#be-save', body).textContent = p ? 'Save changes' : 'Publish post';
    $('#be-save', body).dataset.slug = p ? p.slug : '';
    $('#be-msg', body).textContent = '';
    renderPreview();
  };

  $$('[data-edit]', body).forEach((b) => b.addEventListener('click', async () => {
    attempt(async () => {
      const d = await api('GET', `/api/public/blog/${encodeURIComponent(b.dataset.edit)}`);
      fillForm(d.post);
      $('#blog-editor', body).scrollIntoView({ behavior: 'smooth' });
    });
  }));
  $$('[data-del]', body).forEach((b) => b.addEventListener('click', () => {
    if (!confirm(`Delete the post "${b.dataset.del}"? The link /blog/${b.dataset.del} stops working immediately.`)) return;
    attempt(async () => {
      await api('DELETE', `/api/admin/blog/${encodeURIComponent(b.dataset.del)}`);
      toast('Post deleted.');
      consoleRefresh();
    });
  }));

  ['be-head', 'be-desc', 'be-slug', 'be-body'].forEach((id) => $(`#${id}`, body).addEventListener('input', renderPreview));
  renderPreview();

  $('#be-save', body).addEventListener('click', () => {
    attempt(async () => {
      const slug = $('#be-slug', body).value.trim();
      const faq = $$('#be-faq .row', body).map((r) => ({ q: $('.f-q', r).value.trim(), a: $('.f-a', r).value.trim() })).filter((f) => f.q && f.a);
      const payload = {
        slug,
        title: $('#be-head', body).value.trim(),
        description: $('#be-desc', body).value.trim(),
        keywords: $('#be-kw', body).value,
        faq,
        body: parseBody(),
      };
      const editing = $('#be-save', body).dataset.slug;
      if (editing) {
        if (!editing) return toast('No slug to update.', 'error');
        await api('PUT', `/api/admin/blog/${encodeURIComponent(editing)}`, payload);
        toast('Saved. Live at /blog/' + (payload.slug || editing));
      } else {
        if (!slug) return toast('Pick a URL slug first.', 'error');
        await api('POST', '/api/admin/blog', payload);
        toast('Published! Live at /blog/' + slug);
        fillForm(null);
      }
      $('#be-msg', body).textContent = 'Saved ' + new Date().toLocaleTimeString();
      setTimeout(() => consoleRefresh(), 400);
    });
  });
}

// ---------- security (Staff Console → Security): posture, risk check, traffic signals ----------
async function consoleSecurity(body) {
  const d = await api('GET', '/api/admin/security');
  const SEV = { high: ['red', 'Critical'], medium: ['yellow', 'Warning'], low: ['', 'Low'], info: ['', 'Info'] };
  const scoreColor = d.score >= 80 ? 'green' : d.score >= 50 ? 'yellow' : 'red';
  const scoreLabel = d.score >= 80 ? 'Good' : d.score >= 50 ? 'Needs attention' : 'At risk';
  const escFix = (f) => (f.fix ? `<div class="small" style="margin-top:6px"><b>Fix:</b> ${esc(f.fix)}</div>` : '');
  const finding = (f) => {
    const [cls, label] = SEV[f.severity] || ['', f.severity];
    return `<div class="card stack" style="border-left:3px solid ${f.severity === 'high' ? '#e5534b' : f.severity === 'medium' ? '#e8c27a' : 'var(--border)'};padding:14px 16px;margin:0 0 10px">
      <div class="row" style="gap:8px;align-items:center"><span class="badge ${cls}">${label}</span><b>${esc(f.title)}</b></div>
      <p class="small muted" style="margin:4px 0 0">${esc(f.detail)}</p>
      ${escFix(f)}
      ${f.id === 'restricted-active-sessions' ? '<button class="btn sm" id="sec-signout" style="margin-top:8px">Sign them all out now</button>' : ''}
    </div>`;
  };

  const cfgRow = (k, v, ok) => `<tr><td class="muted">${k}</td><td>${ok === null ? v : `<span class="badge ${ok ? 'green' : 'yellow'}">${esc(v)}</span>`}</td></tr>`;
  const traffic = d.traffic || { total24h: 0, byKind: {}, lastHour: 0 };
  const kindLabels = { login: 'password sign-in failures', signup: 'signup attempts blocked', mfa: '2FA code failures', reset: 'password-reset attempts', invite: 'invite-code attempts', fb: 'Firebase sign-in failures', fb2fa: 'Firebase 2FA failures', resetuse: 'reset-link uses' };
  const trafficRows = Object.entries(traffic.byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) =>
    `<tr><td>${esc(kindLabels[k] || k)}</td><td><b>${n}</b> in 24h</td></tr>`);

  body.innerHTML = `
    <p class="muted" style="margin-top:0">The security posture of this Tree Host, checked live on every open. Read-only — the only action is force-sign-out, and it's audited.</p>
    <div class="stat-row">
      <div class="stat"><div class="stat-num ${scoreColor === 'red' ? '' : ''}" style="color:${scoreColor === 'green' ? '#34c77b' : scoreColor === 'yellow' ? '#e8c27a' : '#e5534b'}">${d.score}</div><div class="stat-label">security score · ${scoreLabel}</div></div>
      <div class="stat"><div class="stat-num">${d.summary.high}</div><div class="stat-label">critical</div></div>
      <div class="stat"><div class="stat-num">${d.summary.medium}</div><div class="stat-label">warnings</div></div>
      <div class="stat"><div class="stat-num">${traffic.total24h}</div><div class="stat-label">failed auth attempts (24h)</div></div>
    </div>

    <h3 style="margin:20px 0 10px">Risk check</h3>
    ${d.findings.length ? d.findings.map(finding).join('') : '<div class="card" style="padding:16px"><span class="badge green">✓ No findings</span> <span class="muted small">Every check passed.</span></div>'}

    <h3 style="margin:20px 0 10px">Traffic signals (failed sign-in attempts)</h3>
    <div class="card">
      ${traffic.total24h ? `<table><tbody>${trafficRows.join('')}</tbody></table><p class="small muted" style="margin:8px 0 0">Rate limiting trips these automatically at 10 per 15 minutes per IP. A sustained high count usually means bots brute-forcing sign-in — Tree Host drops them, but watch for one account being targeted.</p>`
        : '<p class="muted" style="margin:0">No failed sign-in attempts in the last 24 hours.</p>'}
    </div>

    <h3 style="margin:20px 0 10px">Attack attempts in chat (24h)
      ${d.probeStats && d.probeStats.needsReview ? `<span class="badge red">${d.probeStats.needsReview} to review</span>` : ''}</h3>
    <div class="card">
      ${d.probeProfiles && d.probeProfiles.length ? `<table><thead><tr><th>Who</th><th>Flag</th><th>Attempts</th><th>What they tried</th><th>Last seen</th><th></th></tr></thead><tbody>${d.probeProfiles.map((pr) => `<tr>
        <td>${pr.username ? `<b>${esc(pr.username)}</b>` : `<code class="small">${esc(pr.who)}</code>`}
          ${pr.ips.length ? `<div class="small muted"><code>${esc(pr.ips.slice(0, 2).join(', '))}</code></div>` : ''}</td>
        <td><span class="badge ${pr.flag === 'high' ? 'red' : pr.flag === 'medium' ? 'yellow' : 'blue'}">${esc(pr.flag)}</span>
          ${pr.reviewed ? `<div class="small muted">reviewed by ${esc(pr.reviewed.by)}</div>` : ''}</td>
        <td><b>${pr.events}</b></td>
        <td class="small">${esc(pr.categories.join(', ') || pr.kindLabels.join(', '))}
          <div class="small muted">${esc(pr.labels.slice(0, 3).join(' · '))}</div></td>
        <td class="small" title="${esc(new Date(pr.last).toLocaleString())}">${esc(timeAgo(pr.last))}</td>
        <td class="actions-cell">
          <button class="btn sm" data-probe-view="${esc(pr.who)}">Timeline</button>
          ${pr.userId && hasPerm('users.view') ? `<a class="btn sm" href="#people/${encodeURIComponent(pr.userId)}">See in People</a>` : ''}
          ${pr.reviewed ? '' : `<button class="btn sm" data-probe-review="${esc(pr.who)}">Mark reviewed</button>`}
          ${pr.ips.length ? `<button class="btn sm danger" data-block="${esc(pr.ips[0])}">Block 24h</button>` : ''}</td></tr>`).join('')}</tbody></table>
        <p class="small muted" style="margin:8px 0 0">Messages are never blocked or rewritten: the chat escapes everything on output, so what you see here already failed. These are people <b>trying</b>, grouped so a run of attempts reads as one story. A new attempt reopens a profile you have signed off.</p>`
        : '<p class="muted" style="margin:0">Nothing has tripped the attack detection in the last 24 hours.</p>'}
    </div>

    <h3 style="margin:20px 0 10px">Attackers (failed attempts by IP, 24h)</h3>
    <div class="card">
      ${d.attackers && d.attackers.length ? `<table><thead><tr><th>IP</th><th>Attempts</th><th>Kinds</th><th>Last seen</th><th></th></tr></thead><tbody>${d.attackers.map((a) => `<tr>
        <td><code class="small">${esc(a.ip)}</code>${a.blocked ? ' <span class="badge red">blocked</span>' : ''}</td>
        <td><b>${a.hits}</b></td>
        <td class="small muted">${esc(a.kinds.join(', '))}</td>
        <td class="small" title="${esc(new Date(a.last).toLocaleString())}">${esc(timeAgo(a.last))}</td>
        <td class="actions-cell">${a.blocked
          ? `<button class="btn sm" data-unblock="${esc(a.ip)}">Unblock</button>`
          : `<button class="btn sm danger" data-block="${esc(a.ip)}">Block 24h</button><button class="btn sm" data-block7="${esc(a.ip)}">Block 7d</button>`}</td></tr>`).join('')}</tbody></table>
        <p class="small muted" style="margin:8px 0 0">Blocking stops every sign-in, signup, password-reset and invite action from this IP for the chosen time. The rate limiter already throttles them; blocking escalates to a hard rejection.</p>`
        : '<p class="muted" style="margin:0">No suspicious activity in the last 24 hours.</p>'}
    </div>

    <h3 style="margin:20px 0 10px">Blocked IPs</h3>
    <div class="card">
      ${d.blocked && d.blocked.length ? `<table><thead><tr><th>IP</th><th>Reason</th><th>By</th><th>Expires</th><th></th></tr></thead><tbody>${d.blocked.map((b) => `<tr>
        <td><code class="small">${esc(b.ip)}</code></td>
        <td class="small">${esc(b.reason)}</td>
        <td class="small muted">${esc(b.by)}</td>
        <td class="small" title="${esc(new Date(b.until).toLocaleString())}">${esc(timeAgo(b.until))}</td>
        <td class="actions-cell"><button class="btn sm" data-unblock="${esc(b.ip)}">Unblock</button></td></tr>`).join('')}</tbody></table>`
        : '<p class="muted" style="margin:0">No IPs are blocked right now.</p>'}
    </div>

    <h3 style="margin:20px 0 10px">Taking action on an attack</h3>
    <div class="card stack">
      <p class="small" style="margin:0">If a site or server is under attack:</p>
      <ol class="small" style="margin:6px 0 0;padding-left:20px;color:var(--muted)">
        <li><b>Block the IP</b> above — stops their auth attempts instantly and notifies staff.</li>
        <li><b>Suspect an account is compromised?</b> Open <a href="#people">People</a>, take action on the account (suspend), then use this page's force-sign-out so stolen sessions die.</li>
        <li><b>A specific server is being attacked (DDoS / bot joins)?</b> Stop it from its dashboard, or suspend it via People → Take action on the owner's server.</li>
        <li><b>Everything on fire?</b> Set site mode to staging (Settings) to close sign-ups and servers while you investigate.</li>
      </ol>
    </div>

    <h3 style="margin:20px 0 10px">Platform configuration</h3>
    <div class="card"><table>
      ${cfgRow('Staff two-factor enforcement', d.config.staff2faEnforced ? 'enforced' : 'not enforced', d.config.staff2faEnforced)}
      ${cfgRow('Server isolation (Docker)', d.config.docker ? 'on — every server in its own container' : 'off', d.config.docker)}
      ${cfgRow('Stripe webhook', d.config.stripeWebhook ? 'configured' : 'missing', d.config.stripeWebhook)}
      ${cfgRow('HTTPS', d.config.https === null ? 'unknown (local)' : d.config.https ? 'yes' : 'no — passwords unencrypted', d.config.https)}
      ${cfgRow('Email delivery', d.config.mailEnabled ? 'configured' : 'not configured', d.config.mailEnabled)}
      ${cfgRow('Site mode', d.config.staging ? 'staging' : 'live', null)}
      ${cfgRow('Sign-ups', d.config.signupOpen ? 'open to everyone' : 'closed / code required', null)}
      ${cfgRow('Accounts', `${d.config.accounts} total · ${d.config.staffAccounts} staff`, null)}
      ${cfgRow('Servers', String(d.config.servers), null)}
    </table></div>`;

  $$('[data-block]', body).forEach((b) => b.addEventListener('click', () => attempt(async () => {
    const reason = prompt(`Reason for blocking ${b.dataset.block} (staff + audit log):`, 'repeated failed auth attempts');
    if (reason === null) return;
    const r = await api('POST', '/api/admin/security/block', { ip: b.dataset.block, hours: 24, reason });
    toast(`${b.dataset.block} blocked for 24h.`);
    consoleRefresh();
  })));
  $$('[data-block7]', body).forEach((b) => b.addEventListener('click', () => attempt(async () => {
    if (!confirm(`Block ${b.dataset.block} for 7 days?`)) return;
    const reason = prompt(`Reason for blocking ${b.dataset.block} (staff + audit log):`, 'sustained attack');
    if (reason === null) return;
    await api('POST', '/api/admin/security/block', { ip: b.dataset.block, hours: 168, reason });
    toast(`${b.dataset.block} blocked for 7 days.`);
    consoleRefresh();
  })));
  $$('[data-unblock]', body).forEach((b) => b.addEventListener('click', () => attempt(async () => {
    if (!confirm(`Unblock ${b.dataset.unblock}? They can sign in again immediately.`)) return;
    await api('POST', '/api/admin/security/unblock', { ip: b.dataset.unblock });
    toast(`${b.dataset.unblock} unblocked.`);
    consoleRefresh();
  })));

  // Attack attempts: open one person's whole timeline, or sign the profile off.
  $$('[data-probe-view]', body).forEach((b) => b.addEventListener('click', () => attempt(async () => {
    const who = b.dataset.probeView;
    const pr = await api('GET', `/api/admin/security/profile/${encodeURIComponent(who)}`);
    const rows = pr.timeline.map((e) => `<tr>
      <td class="small" title="${esc(new Date(e.at).toLocaleString())}">${esc(timeAgo(e.at))}</td>
      <td><span class="badge ${e.severity === 'high' ? 'red' : e.severity === 'medium' ? 'yellow' : 'blue'}">${esc(e.severity)}</span></td>
      <td class="small">${esc(e.labels.join(', '))}</td>
      <td class="small muted">${esc(e.source)}</td>
      <td><code class="small">${esc(e.sample)}</code></td></tr>`).join('');
    openModal(`<h2>${ic('shield')} Attack attempts by ${esc(pr.username || pr.who)}</h2>
      <p class="small muted">${pr.events} in the last 24 hours · flag <b>${esc(pr.flag)}</b>
        ${pr.ips.length ? `· <code>${esc(pr.ips.join(', '))}</code>` : ''}</p>
      <p class="small">${esc(pr.categories.join(', '))}</p>
      <div style="max-height:50vh;overflow:auto"><table><thead><tr><th>When</th><th></th><th>What they tried</th><th>Where</th><th>Text sent</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <p class="small muted">Nothing here reached a customer or ran: the chat escapes on output. This is a record of attempts.</p>`);
  })));
  $$('[data-probe-review]', body).forEach((b) => b.addEventListener('click', () => attempt(async () => {
    const who = b.dataset.probeReview;
    await api('POST', `/api/admin/security/profile/${encodeURIComponent(who)}/review`, {});
    toast('Marked reviewed. A new attempt will reopen it.');
    consoleRefresh();
  })));

  const so = $('#sec-signout', body);
  if (so) so.addEventListener('click', () => attempt(async () => {
    if (!confirm('Sign out every session of the restricted account(s)? They will need to sign in again (and cannot, while restricted).')) return;
    // The finding lists the user(s); the endpoint takes one uid — take the first restricted user with sessions.
    const users = await api('GET', '/api/team/users');
    const target = users.find((u) => u.restriction && u.sessions > 0);
    if (!target) return toast('No restricted account holds a session anymore.', 'info');
    const r = await api('POST', `/api/admin/security/sign-out/${encodeURIComponent(target.id)}`);
    toast(`Signed out ${target.username} (${r.revoked} session${r.revoked === 1 ? '' : 's'}).`);
    consoleRefresh();
  }));
}

// ---------- attack case file: the investigation view for one IP ----------
async function openAttackCase(ip) {
  try {
    const d = await api('GET', `/api/admin/security/attacker/${encodeURIComponent(ip)}`);
    const kindLabels = { login: 'password sign-in', signup: 'signup', mfa: '2FA code', reset: 'password reset', invite: 'invite code', fb: 'Firebase sign-in', fb2fa: 'Firebase 2FA', ratelimited: 'rate-limited (blocked by the limiter)' };
    const { root, close } = openModal(`
      <h2>${ic('shield')} Case file — <code>${esc(ip)}</code> ${d.blocked ? '<span class="badge red">blocked</span>' : '<span class="badge yellow">not blocked</span>'}</h2>
      <div class="stat-row">
        <div class="stat"><div class="stat-num">${d.total}</div><div class="stat-label">failed attempts (24h)</div></div>
        <div class="stat"><div class="stat-num">${d.blocked ? 'Yes' : 'No'}</div><div class="stat-label">currently blocked</div></div>
        <div class="stat"><div class="stat-num">${Object.keys(d.byKind).length}</div><div class="stat-label">attack types</div></div>
      </div>
      <div class="card stack">
        <h3>Attempts by type</h3>
        <table><tbody>${Object.entries(d.byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<tr><td>${esc(kindLabels[k] || k)}</td><td><b>${n}</b></td></tr>`).join('')}</tbody></table>
        <p class="small muted" style="margin:0">First seen ${d.first ? new Date(d.first).toLocaleString() : '—'} · last ${d.last ? new Date(d.last).toLocaleString() : '—'}</p>
      </div>
      <div class="card stack">
        <h3>Attempts by hour</h3>
        <div style="display:flex;gap:2px;align-items:flex-end;height:60px">${Object.entries(d.byHour).slice(-24).map(([h, n]) => {
          const max = Math.max(...Object.values(d.byHour));
          return `<div title="${esc(h)}: ${n} attempts" style="flex:1;background:${n > max * 0.7 ? '#e5534b' : n > max * 0.3 ? '#e8c27a' : 'var(--accent)'};height:${Math.max(4, (n / max) * 60)}px"></div>`;
        }).join('') || '<span class="muted small">No data.</span>'}</div>
      </div>
      <div class="card stack">
        <h3>Investigation notes</h3>
        ${(d.notes || []).length ? `<div class="stack" style="gap:6px">${d.notes.slice().reverse().map((n) => `<div class="small" style="border-left:2px solid var(--border);padding-left:8px"><b>${esc(n.by)}</b> · <span class="muted">${new Date(n.at).toLocaleString()}</span><br>${esc(n.text)}</div>`).join('')}</div>` : '<p class="muted small" style="margin:0">No notes yet.</p>'}
        <textarea id="case-note" rows="3" placeholder="What did you find? (e.g. 'same IP hit 3 accounts, blocked 7d')"></textarea>
        <div class="row"><button class="btn sm primary" id="case-note-save">Add note</button></div>
      </div>
      <div class="modal-actions">
        ${d.blocked ? '<button class="btn" id="case-unblock">Unblock IP</button>' : '<button class="btn danger" id="case-block">Block 24h</button>'}
        <button class="btn primary" data-close>Close</button>
      </div>`);
    $('#case-note-save', root).addEventListener('click', () => attempt(async () => {
      const text = $('#case-note', root).value.trim();
      if (!text) return toast('Write a note first.', 'error');
      await api('POST', `/api/admin/security/attacker/${encodeURIComponent(ip)}/notes`, { text });
      toast('Note saved.');
      close();
      consoleRefresh();
    }));
    const blk = $('#case-block', root);
    if (blk) blk.addEventListener('click', () => attempt(async () => {
      await api('POST', '/api/admin/security/block', { ip, hours: 24, reason: 'blocked from case file' });
      toast(`${ip} blocked for 24h.`);
      close();
      consoleRefresh();
    }));
    const ub = $('#case-unblock', root);
    if (ub) ub.addEventListener('click', () => attempt(async () => {
      await api('POST', '/api/admin/security/unblock', { ip });
      toast(`${ip} unblocked.`);
      close();
      consoleRefresh();
    }));
  } catch (e) {
    toast(e.message, 'error');
  }
}

// ---------- staff hours: check in / check out (src/shifts.js) ----------
// Everyone with hours.log: check in and out (with a note), their own hours this week and month, and who's on now.
// With hours.manage: everyone's hours for a period, corrections (with a reason, kept on the shift), missed shifts, CSV.
// Weeks start on Monday in the browser's own time zone.

// Role ids as people know them (the Support role is stored as "staff").
const roleName = (r) => ({ owner: 'Owner', admin: 'Admin', developer: 'Developer', security: 'Security', staff: 'Support' }[r] || r);
const hoursFmt = (ms) => {
  const m = Math.round(ms / 60000);
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m`;
};
const shiftMs = (s, from = 0, to = Infinity) => Math.max(0, Math.min(s.end || Date.now(), to, Date.now()) - Math.max(s.start, from));
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const startOfWeek = (d) => {
  const day = startOfDay(d);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7)); // Monday
  return day;
};
const toLocalInput = (t) => (t ? new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
const fromLocalInput = (v) => (v ? new Date(v).getTime() : null);
const shiftTime = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const shiftDate = (t) => new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
const shiftFlags = (s) =>
  [!s.end ? '<span class="badge green">on now</span>' : '', s.auto ? '<span class="badge yellow" title="Not checked out: closed by itself">closed by itself</span>' : '',
    (s.edits || []).length ? `<span class="badge" title="${esc(s.edits.map((e) => `${new Date(e.at).toLocaleString()} · ${e.by}: ${e.reason}`).join('\n'))}">corrected</span>` : ''].join(' ');

/** Periods for the team view, in the browser's time zone. */
function hoursPeriods() {
  const now = new Date();
  const week = startOfWeek(now);
  const lastWeek = new Date(week);
  lastWeek.setDate(lastWeek.getDate() - 7);
  const month = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return {
    week: ['This week', +week, Date.now() + 60000],
    lastWeek: ['Last week', +lastWeek, +week],
    month: ['This month', +month, Date.now() + 60000],
    lastMonth: ['Last month', +lastMonth, +month],
  };
}

async function consoleHours(body) {
  const now = new Date();
  const week = +startOfWeek(now);
  const month = +new Date(now.getFullYear(), now.getMonth(), 1);
  const d = await api('GET', `/api/staff/hours/me?from=${Math.min(week, month)}&to=${Date.now() + 60000}`);
  const open = d.open;
  const weekMs = d.shifts.reduce((n, s) => n + shiftMs(s, week), 0);
  const monthMs = d.shifts.reduce((n, s) => n + shiftMs(s, month), 0);
  body.innerHTML = `
    <div class="card stack" style="max-width:760px">
      ${
        open
          ? `<h3 style="margin:0">${ic('clock')} You're checked in</h3>
             <p class="muted" style="margin:0">Since ${shiftTime(open.start)} (${hoursFmt(Date.now() - open.start)})${open.startNote ? `: ${esc(open.startNote)}` : ''}.
               If you forget to check out, the shift closes by itself after ${d.maxHours} hours and an Admin has to correct it.</p>
             <label class="field">What did you work on? <span class="small muted">(required, kept with your hours and posted to the staff Discord)</span>
               <textarea id="hr-note" rows="3" maxlength="1000" required placeholder="Answered 6 chats, fixed a crash on Steve's SMP, reviewed 2 appeals"></textarea></label>
             <div><button class="btn primary" id="hr-out">Check out</button></div>`
          : `<h3 style="margin:0">${ic('clock')} You're checked out</h3>
             <label class="field">What are you working on? <span class="small muted">(required, posted to the staff Discord)</span>
               <input type="text" id="hr-note" maxlength="300" required placeholder="Support chats and the inbox"></label>
             <div><button class="btn primary" id="hr-in">Check in</button></div>`
      }
    </div>
    <div class="stat-row" style="margin-top:12px;max-width:760px">
      <div class="stat"><div class="stat-num">${hoursFmt(weekMs)}</div><div class="stat-label">this week (from Monday)</div></div>
      <div class="stat"><div class="stat-num">${hoursFmt(monthMs)}</div><div class="stat-label">this month</div></div>
      <div class="stat"><div class="stat-num">${d.onNow.length}</div><div class="stat-label">staff on now</div></div>
    </div>
    <div class="card stack" style="margin-top:12px">
      <h3 style="margin:0">On now</h3>
      ${d.onNow.length ? d.onNow.map((o) => `<div class="row" style="gap:8px"><b>${esc(o.username)}</b><span class="muted small">${esc(roleName(o.role))} · since ${shiftTime(o.since)}${o.note ? ` · ${esc(o.note)}` : ''}</span></div>`).join('') : '<p class="muted" style="margin:0">Nobody is checked in.</p>'}
    </div>
    <div class="card stack" style="margin-top:12px;overflow-x:auto">
      <h3 style="margin:0">Your shifts this month</h3>
      ${
        d.shifts.length
          ? `<table><thead><tr><th>Day</th><th>Start</th><th>End</th><th>Hours</th><th>What you did</th><th></th></tr></thead><tbody>${d.shifts
              .map((s) => `<tr><td>${shiftDate(s.start)}</td><td>${shiftTime(s.start)}</td><td>${s.end ? shiftTime(s.end) : '–'}</td><td>${hoursFmt(shiftMs(s))}</td>
                <td class="small">${esc(s.endNote || s.startNote || '')}</td><td>${shiftFlags(s)}</td></tr>`).join('')}</tbody></table>`
          : '<p class="muted" style="margin:0">No shifts yet. Check in when you start working.</p>'
      }
      <p class="hint small" style="margin:0">Something wrong (forgot to check in or out)? Ask an Admin to correct it: corrections are kept with the shift.</p>
    </div>
    ${hasPerm('hours.manage') ? '<div class="card stack" style="margin-top:12px" id="hr-team"></div>' : ''}`;
  const note = () => ($('#hr-note', body) ? $('#hr-note', body).value : '');
  $('#hr-in', body)?.addEventListener('click', () => attempt(async () => {
    await api('POST', '/api/staff/hours/checkin', { note: note() });
    toast('Checked in');
    refreshShiftChip();
    consoleHours(body);
  }));
  $('#hr-out', body)?.addEventListener('click', () => attempt(async () => {
    const s = await api('POST', '/api/staff/hours/checkout', { note: note() });
    toast(`Checked out: ${hoursFmt(s.end - s.start)}`);
    refreshShiftChip();
    consoleHours(body);
  }));
  if ($('#hr-team', body)) hoursTeam($('#hr-team', body), 'week');
}

/** Everyone's hours for a period (hours.manage). */
async function hoursTeam(card, period, custom) {
  const periods = hoursPeriods();
  const [, from, to] = period === 'custom' ? [null, custom.from, custom.to] : periods[period];
  const userSel = card.dataset.user || '';
  const d = await api('GET', `/api/admin/hours?from=${from}&to=${to}${userSel ? `&user=${encodeURIComponent(userSel)}` : ''}`);
  const staff = await api('GET', '/api/admin/hours/staff').catch(() => []);
  const total = d.people.reduce((n, p) => n + p.ms, 0);
  card.innerHTML = `
    <div class="row" style="justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:8px">
      <h3 style="margin:0">Team hours</h3>
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end">
        <label class="field">Period<select id="ht-period">${Object.entries(periods).map(([k, [l]]) => `<option value="${k}" ${k === period ? 'selected' : ''}>${l}</option>`).join('')}<option value="custom" ${period === 'custom' ? 'selected' : ''}>Pick dates…</option></select></label>
        <span id="ht-custom" class="row" style="gap:6px;align-items:flex-end;${period === 'custom' ? '' : 'display:none'}">
          <label class="field">From<input type="date" id="ht-from" value="${period === 'custom' ? toLocalInput(from).slice(0, 10) : ''}"></label>
          <label class="field">To<input type="date" id="ht-to" value="${period === 'custom' ? toLocalInput(to - 1).slice(0, 10) : ''}"></label>
          <button class="btn sm" id="ht-go">Show</button>
        </span>
        <label class="field">Person<select id="ht-user"><option value="">Everyone</option>${staff.map((u) => `<option value="${esc(u.id)}" ${u.id === userSel ? 'selected' : ''}>${esc(u.username)}</option>`).join('')}</select></label>
        <button class="btn sm" id="ht-add">+ Add a missed shift</button>
        <a class="btn sm" href="/api/admin/hours.csv?from=${from}&to=${to}">${ic('download')} CSV</a>
      </div>
    </div>
    <div style="overflow-x:auto">${
      d.people.length
        ? `<table><thead><tr><th>Name</th><th>Role</th><th>Hours</th><th>Shifts</th><th></th></tr></thead><tbody>${d.people
            .map((p) => `<tr><td><b>${esc(p.username)}</b></td><td class="small">${esc(roleName(p.role))}</td><td>${hoursFmt(p.ms)}</td><td>${p.shifts}</td>
              <td>${p.open ? '<span class="badge green">on now</span>' : ''} ${p.auto ? `<span class="badge yellow">${p.auto} closed by itself</span>` : ''}</td></tr>`).join('')}
            <tr><td><b>Total</b></td><td></td><td><b>${hoursFmt(total)}</b></td><td>${d.people.reduce((n, p) => n + p.shifts, 0)}</td><td></td></tr></tbody></table>`
        : '<p class="muted" style="margin:0">No shifts in this period.</p>'
    }</div>
    ${
      d.shifts.length
        ? `<div style="overflow-x:auto"><table><thead><tr><th>Name</th><th>Day</th><th>Start</th><th>End</th><th>Hours</th><th>What they did</th><th></th><th></th></tr></thead><tbody>${d.shifts
            .map((s) => `<tr><td>${esc(s.username)}</td><td>${shiftDate(s.start)}</td><td>${shiftTime(s.start)}</td><td>${s.end ? shiftTime(s.end) : '–'}</td>
              <td>${hoursFmt(shiftMs(s, from, to))}</td><td class="small">${esc(s.endNote || s.startNote || '')}</td><td>${shiftFlags(s)}</td>
              <td class="actions-cell" style="white-space:nowrap"><button class="btn sm" data-hedit="${esc(s.id)}">Correct</button> <button class="btn sm danger" data-hdel="${esc(s.id)}">Delete</button></td></tr>`).join('')}</tbody></table></div>`
        : ''
    }
    <p class="hint small" style="margin:0">Times are shown in your time zone; the CSV is in UTC. Every correction is kept with the shift (hover <b>corrected</b>) and in the audit log.</p>`;
  const reload = () => hoursTeam(card, $('#ht-period', card).value, custom);
  $('#ht-period', card).addEventListener('change', (e) => {
    if (e.target.value === 'custom') $('#ht-custom', card).style.display = '';
    else hoursTeam(card, e.target.value);
  });
  $('#ht-go', card).addEventListener('click', () => {
    const f = $('#ht-from', card).value;
    const t = $('#ht-to', card).value;
    if (!f || !t) return toast('Pick both dates.', 'error');
    const end = new Date(t);
    end.setDate(end.getDate() + 1); // "to" includes that whole day
    hoursTeam(card, 'custom', { from: +new Date(`${f}T00:00`), to: +new Date(`${end.toISOString().slice(0, 10)}T00:00`) });
  });
  $('#ht-user', card).addEventListener('change', (e) => {
    card.dataset.user = e.target.value;
    reload();
  });
  $('#ht-add', card).addEventListener('click', () => shiftModal(null, staff, reload));
  $$('[data-hedit]', card).forEach((b) => b.addEventListener('click', () => shiftModal(d.shifts.find((s) => s.id === b.dataset.hedit), staff, reload)));
  $$('[data-hdel]', card).forEach((b) => b.addEventListener('click', () => {
    if (!confirm('Delete this shift? Its hours stop counting. This is written to the audit log.')) return;
    attempt(async () => {
      await api('DELETE', `/api/admin/hours/${b.dataset.hdel}`);
      toast('Shift deleted');
      reload();
    });
  }));
}

/** Correct a shift, or add a missed one (shift = null). */
function shiftModal(shift, staff, done) {
  const adding = !shift;
  const { root, close } = openModal(`
    <h2>${adding ? 'Add a missed shift' : `Correct ${esc(shift.username)}'s shift`}</h2>
    <form id="sh-form" class="stack">
      ${adding ? `<label class="field">Who<select name="userId" required>${staff.map((u) => `<option value="${esc(u.id)}">${esc(u.username)} (${esc(roleName(u.role))})</option>`).join('')}</select></label>` : ''}
      <div class="row" style="gap:10px;flex-wrap:wrap">
        <label class="field">Start<input type="datetime-local" name="start" required value="${adding ? '' : toLocalInput(shift.start)}"></label>
        <label class="field">End ${adding ? '' : '<span class="small muted">(empty = still on)</span>'}<input type="datetime-local" name="end" ${adding ? 'required' : ''} value="${adding ? '' : toLocalInput(shift.end)}"></label>
      </div>
      <label class="field">What they did<input type="text" name="endNote" maxlength="1000" value="${adding ? '' : esc(shift.endNote || '')}"></label>
      <label class="field">Why ${adding ? 'you are adding it' : 'you are changing it'} <span class="small muted">(required, kept with the shift)</span>
        <input type="text" name="reason" maxlength="300" required placeholder="${adding ? 'Forgot to check in; confirmed in the staff channel' : 'Forgot to check out at 18:00'}"></label>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${adding ? 'Add shift' : 'Save correction'}</button></div>
    </form>`);
  $('#sh-form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const payload = { start: fromLocalInput(f.start), end: fromLocalInput(f.end), endNote: f.endNote, reason: f.reason };
    attempt(async () => {
      if (adding) await api('POST', '/api/admin/hours', { ...payload, userId: f.userId });
      else await api('PUT', `/api/admin/hours/${shift.id}`, payload);
      toast(adding ? 'Shift added' : 'Shift corrected');
      close();
      done();
    });
  });
}

/** The sidebar button: "Check in", or "On shift · 1 h 05 m". Opens Hours. */
let shiftChipTimer = null;
async function refreshShiftChip() {
  const chip = $('#shift-chip');
  if (!chip) return;
  const d = await api('GET', `/api/staff/hours/me?from=${Date.now() - 86400000}`).catch(() => null);
  if (!d) return;
  const open = d.open;
  chip.innerHTML = open ? `${ic('clock')} On shift · ${hoursFmt(Date.now() - open.start)}` : `${ic('clock')} Check in`;
  chip.classList.toggle('on', !!open);
  clearInterval(shiftChipTimer);
  if (open) shiftChipTimer = setInterval(() => (chip.innerHTML = `${ic('clock')} On shift · ${hoursFmt(Date.now() - open.start)}`), 60000);
}


// ---------- advertising review ----------
async function consoleAdsReview(body) {
  const moneyAds = n => '$' + (Number(n || 0) / 100).toFixed(2);
  const escAds = v => esc(String(v ?? ''));
  const tabs = [['pending','Pending review'],['approved','Approved / unpaid'],['active','Live ads'],['history','History'],['credits','Grant credit']];
  let selectedTab = 'pending', ads = [], accounts = [], selectedCreditAccount = '';
  body.innerHTML = `
    <style>
      .ads-admin-head{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;margin-bottom:16px}
      .ads-admin-head h2{margin:0 0 5px}
      .ads-admin-tabs{display:flex;gap:7px;flex-wrap:wrap;border-bottom:1px solid var(--border);padding-bottom:10px;margin-bottom:16px}
      .ads-admin-tab{border:1px solid var(--border);background:var(--panel-2);color:var(--text);border-radius:9px;padding:9px 13px;font:inherit;cursor:pointer}
      .ads-admin-tab[aria-selected="true"]{background:var(--accent);border-color:var(--accent);color:#07130d;font-weight:700}
      .ads-tab-count{opacity:.75;font-size:12px;margin-left:5px}
      .ads-admin-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:16px}
      .ads-admin-stat{background:var(--panel-2);border:1px solid var(--border);border-radius:10px;padding:12px}
      .ads-admin-stat strong{display:block;font-size:22px;line-height:1.2}
      .ads-admin-stat span{color:var(--muted);font-size:12px}
      .ads-admin-card{display:grid;grid-template-columns:minmax(150px,230px) minmax(0,1fr);gap:16px;padding:14px;border:1px solid var(--border);border-radius:12px;background:var(--panel-2)}
      .ads-admin-preview{width:100%;height:132px;object-fit:contain;background:#090b0e;border-radius:8px}
      .ads-admin-meta{display:flex;gap:7px;flex-wrap:wrap;margin:8px 0}
      .ads-admin-pill{font-size:12px;border:1px solid var(--border);border-radius:999px;padding:4px 8px;color:var(--muted)}
      .ads-admin-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
      .ads-admin-empty{border:1px dashed var(--border);border-radius:12px;padding:30px 16px;text-align:center;color:var(--muted)}
      .ads-account-picker{max-width:620px}
      .ads-account-picker input{width:100%}
      @media(max-width:620px){.ads-admin-card{grid-template-columns:1fr}.ads-admin-preview{height:170px}}
    </style>
    <div class="ads-admin-head">
      <div><h2>Advertising</h2><p class="muted small" style="margin:0">Review submissions, manage live campaigns and issue advertiser credits.</p></div>
      <button class="btn sm" id="ads-refresh">Refresh data</button>
    </div>
    <div class="ads-admin-stats" id="ads-admin-stats"><div class="ads-admin-stat"><strong>—</strong><span>Loading campaigns</span></div></div>
    <div class="ads-admin-tabs" role="tablist" aria-label="Advertising tools">
      ${tabs.map(([id,label]) => `<button type="button" class="ads-admin-tab" role="tab" data-ads-tab="${id}" aria-selected="${id===selectedTab}">${label}<span class="ads-tab-count" id="ads-count-${id}"></span></button>`).join('')}
    </div>
    <section id="ads-admin-panel" role="tabpanel" aria-live="polite"><p class="muted">Loading advertising data…</p></section>`;
  const panel = $('#ads-admin-panel', body);
  const category = ad => ad.status === 'pending_review' ? 'pending' : ad.status === 'approved_unpaid' ? 'approved' : ad.status === 'active' ? 'active' : 'history';
  const counts = () => ({
    pending: ads.filter(a => category(a)==='pending').length,
    approved: ads.filter(a => category(a)==='approved').length,
    active: ads.filter(a => category(a)==='active').length,
    history: ads.filter(a => category(a)==='history').length
  });
  const renderStats = () => {
    const c = counts();
    $('#ads-admin-stats', body).innerHTML = [['Pending review',c.pending],['Approved / unpaid',c.approved],['Live campaigns',c.active],['Total campaigns',ads.length]]
      .map(([label,n]) => `<div class="ads-admin-stat"><strong>${n}</strong><span>${label}</span></div>`).join('');
    for (const key of ['pending','approved','active','history']) {
      const el = `#ads-count-${key}`, node = $(el, body);
      if (node) node.textContent = c[key] ? `(${c[key]})` : '';
    }
  };
  const renderQueue = () => {
    const filtered = ads.filter(a => category(a) === selectedTab).sort((a,b) => (b.createdAt||0)-(a.createdAt||0));
    if (!filtered.length) {
      const messages = {pending:'No advertisements are waiting for review.',approved:'No approved campaigns are waiting for payment.',active:'There are no live ad campaigns right now.',history:'No completed, rejected or removed campaigns yet.'};
      panel.innerHTML = `<div class="ads-admin-empty"><strong>${messages[selectedTab]}</strong><p class="small" style="margin:7px 0 0">Campaign activity will appear here.</p></div>`;
      return;
    }
    panel.innerHTML = `<div class="stack" style="gap:12px">${filtered.map(ad => {
      const stateLabel = String(ad.status||'').replaceAll('_',' ');
      const actions = ad.status === 'pending_review'
        ? `<button class="btn sm primary" data-ad-action="approve" data-ad-id="${escAds(ad.id)}">Approve campaign</button><button class="btn sm danger" data-ad-action="reject" data-ad-id="${escAds(ad.id)}">Reject</button>`
        : ad.status === 'approved_unpaid'
          ? `<button class="btn sm danger" data-ad-action="reject" data-ad-id="${escAds(ad.id)}">Revoke approval</button>`
          : ad.status === 'active'
            ? `<button class="btn sm danger" data-ad-action="remove" data-ad-id="${escAds(ad.id)}">Remove campaign</button>`
            : '<span class="muted small">No actions available for this campaign.</span>';
      return `<article class="ads-admin-card">
        <img class="ads-admin-preview" src="${escAds(ad.imageUrl)}" alt="Ad creative preview" loading="lazy">
        <div style="min-width:0">
          <div class="row" style="justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">
            <div><h3 style="margin:0 0 3px">${escAds(ad.advertiserProfile?.businessName || ad.username || 'Advertiser')}</h3><p class="muted small" style="margin:0">${escAds(ad.username || 'Unknown account')} · ${escAds(ad.email || 'No email')}</p></div>
            <span class="ads-admin-pill">${escAds(stateLabel)}</span>
          </div>
          <div class="ads-admin-meta"><span class="ads-admin-pill">${Number(ad.days)||0} day${Number(ad.days)===1?'':'s'}</span><span class="ads-admin-pill">${moneyAds(ad.totalCents)} campaign value</span><span class="ads-admin-pill">${moneyAds(ad.creditAppliedCents)} credit used</span></div>
          <p class="small" style="margin:5px 0">Website: ${escAds(ad.advertiserProfile?.website || 'Not provided')}</p>
          <p class="small" style="margin:5px 0;overflow-wrap:anywhere">Destination: <a href="${escAds(ad.destinationUrl)}" target="_blank" rel="noopener noreferrer">${escAds(ad.destinationUrl || 'Not provided')}</a></p>
          ${ad.statusReason ? `<p class="small muted" style="margin:6px 0">Review note: ${escAds(ad.statusReason)}</p>` : ''}
          <div class="ads-admin-actions">${actions}<button class="btn sm" type="button" data-ad-credit-account="${escAds(ad.username || '')}">Give ad credit</button></div>
        </div>
      </article>`;
    }).join('')}</div>`;
  };
  const renderCredits = () => {
    panel.innerHTML = `
      <div class="card stack" style="max-width:760px">
        <div><h3 style="margin:0 0 5px">Grant advertiser credit</h3><p class="muted small" style="margin:0">Choose a customer account, select an amount in $10 increments, and include a reason. Every grant is recorded in the audit log.</p></div>
        <form id="ads-credit-grant" class="stack">
          <label class="field ads-account-picker">Customer account
            <input id="ads-account-search" name="account" list="ads-account-options" autocomplete="off" required value="${escAds(selectedCreditAccount)}" placeholder="Search username or email…">
            <datalist id="ads-account-options">${accounts.map(u => `<option value="${escAds(u.username)}" label="${escAds([u.email,u.roleLabel||u.role].filter(Boolean).join(' · '))}"></option>`).join('')}</datalist>
            <span class="muted small" id="ads-account-hint">Start typing to find a customer account.</span>
          </label>
          <div class="grid-2">
            <label class="field">Credit amount ($)<input name="amountDollars" type="number" min="10" max="1000" step="10" value="10" required></label>
            <label class="field">Reason<input name="reason" required minlength="5" maxlength="300" placeholder="Why are you granting this credit?"></label>
          </div>
          <div class="row" style="align-items:center;gap:12px;flex-wrap:wrap"><button class="btn primary" type="submit">Grant credit</button><span id="ads-credit-result" class="muted small" role="status"></span></div>
        </form>
      </div>`;
    const input = $('#ads-account-search', panel);
    input.addEventListener('input', () => {
      const found = accounts.find(u => u.username.toLowerCase() === input.value.trim().toLowerCase());
      $('#ads-account-hint', panel).textContent = found ? `${found.username}${found.email ? ' · '+found.email : ''} · ${found.roleLabel || found.role}` : 'Choose a customer account from the dropdown suggestions.';
    });
    $('#ads-credit-grant', panel).addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget, button = form.querySelector('button[type="submit"]'), result = $('#ads-credit-result', panel);
      const values = Object.fromEntries(new FormData(form).entries());
      const selected = accounts.find(u => u.username.toLowerCase() === String(values.account).trim().toLowerCase());
      if (!selected) { result.textContent = 'Choose a customer account from the dropdown.'; return; }
      values.account = selected.username;
      values.amountDollars = Number(values.amountDollars);
      button.disabled = true;
      result.textContent = 'Granting credit…';
      try {
        const granted = await api('POST', '/api/admin/ads/credits', values);
        result.textContent = `$${values.amountDollars.toFixed(2)} granted to ${granted.username}. New balance: ${moneyAds(granted.credit.balanceCents)}.`;
        form.reset();
        selectedCreditAccount = '';
        form.elements.amountDollars.value = '10';
        $('#ads-account-hint', panel).textContent = 'Start typing to find a customer account.';
      } catch (error) { result.textContent = error.message; }
      finally { button.disabled = false; }
    });
  };
  const render = () => {
    $$('[data-ads-tab]', body).forEach(b => b.setAttribute('aria-selected', String(b.dataset.adsTab===selectedTab)));
    if (selectedTab === 'credits') renderCredits(); else renderQueue();
  };
  const load = async () => {
    panel.innerHTML = '<p class="muted">Refreshing advertising data…</p>';
    try {
      const [queueData, accountData] = await Promise.all([api('GET','/api/admin/ads/queue'),api('GET','/api/admin/ads/accounts')]);
      ads = Array.isArray(queueData.ads) ? queueData.ads : [];
      accounts = Array.isArray(accountData.accounts) ? accountData.accounts : [];
      renderStats(); render();
    } catch (error) { panel.innerHTML = `<div class="warn-box">${escAds(error.message)}</div>`; }
  };
  body.addEventListener('click', async event => {
    const tab = event.target.closest('[data-ads-tab]');
    if (tab) { selectedTab = tab.dataset.adsTab; render(); return; }
    if (event.target.closest('#ads-refresh')) { await load(); return; }
    const creditButton = event.target.closest('[data-ad-credit-account]');
    if (creditButton) { selectedCreditAccount = creditButton.dataset.adCreditAccount || ''; selectedTab = 'credits'; render(); const accountInput = $('#ads-account-search', panel); if (accountInput) { accountInput.focus(); accountInput.dispatchEvent(new Event('input', {bubbles:true})); } return; }
    const button = event.target.closest('[data-ad-action]');
    if (!button) return;
    const action = button.dataset.adAction;
    const reason = action === 'approve' ? '' : (prompt(action === 'remove' ? 'Reason for removing this ad:' : 'Reason for rejecting this ad:') || '');
    if (action !== 'approve' && !reason.trim()) return;
    button.disabled = true;
    try {
      await api('PATCH','/api/admin/ads/'+encodeURIComponent(button.dataset.adId),{action,reason});
      toast(action === 'approve' ? 'Ad approved. The advertiser can now pay.' : action === 'remove' ? 'Ad removed.' : 'Ad rejected.');
      await load();
    } catch (error) { toast(error.message,'error'); button.disabled = false; }
  });
  await load();
}
