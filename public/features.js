'use strict';
// Server-page features added on top of app.js: the Players tab, the lag doctor, plugin updates and the upgrade
// assistant, restoring single files from backups, world tools, free subdomains, Discord, and the live map.
// Loaded before app.js; app.js calls these when their tab or card is shown. Staff can use them on anyone's server
// (the server checks the same permissions as everywhere else: src/server.js getFor).

/** True while the server is up. Server data has a status, not a "running" flag; the live copy wins over a stale one. */
function isUp(s) {
  const live = typeof current === 'function' ? current() : null;
  return (live && live.id === s.id ? live : s).status === 'running';
}

const fmtDur = (ms) => {
  const m = Math.floor(ms / 60000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} days ${h % 24} h`;
};
const head = (name, size = 32) => `<img class="pl-head" src="/api/mc/avatar/${encodeURIComponent(name)}/${size}" width="${size}" height="${size}" alt="" loading="lazy">`;

/** Full-body render of a Minecraft skin (mc-heads.net body render, transparent PNG). */
const bodyRender = (name, size = 180) => `<img src="/api/mc/body/${encodeURIComponent(name)}/${size}" width="${size}" alt="" loading="lazy" style="image-rendering:pixelated">`;
/**
 * In-game preview of how a staff member appears on a server: body render, the floating badge
 * (with role color and alias), the glow (CSS box-shadow approximation of Minecraft's outline),
 * and the tab-list row. Used by Account → In Minecraft and the Roles page.
 * opts: { role: 'Security'|'Owner'|'Support'..., alias, hideName, tabTag: bool, glow: 'blue'|'gold'|null, glowScope: 'staff'|'everyone', floating: bool }
 */
function glowText(sec, own, glowOn, glowVisible, scope, staffRole, dev) {
  if (!staffRole) return '<i>none. Not staff</i>';
  if (!glowOn) return '<i>off</i>';
  if (!glowVisible) return 'on, but hidden (staff-only scope. You are viewing as a visitor)';
  if (sec) return '<b style="color:#22d3ee">blue</b>. Staff only';
  if (dev) return '<b style="color:#55ff55">green</b>, everyone';
  return '<b style="color:#ffd75e">gold</b>' + (scope === 'staff' ? ', staff only' : ', everyone');
}

function rolePreview(name, opts = {}) {
  const role = opts.role || 'Support';
  const sec = role === 'Security';
  const own = role === 'Owner';
  const dev = role === 'Developer';
  const staffRole = sec || own || ['Admin', 'Developer', 'Support'].includes(role);
  // Creator roles (YouTuber, Streamer, TikToker, Creator) wear a TH | badge in their platform's in-game color.
  const CREATOR_COLOR = { YouTuber: '#ff5555', Streamer: '#ff55ff', TikToker: '#55ffff', Creator: '#55ff55' };
  const youtuber = role in CREATOR_COLOR;
  const cColor = CREATOR_COLOR[role] || '#ffffff';
  const cBadge = `TH | ${String(role).toUpperCase()}`; // the plugin's creator badge: TH | TIKTOKER
  const shown = opts.hideName ? '' : (opts.alias || name);
  // The staff plugin's badges: TH | OWNER gold, TH | SECURITY blue, TH | DEV green, TH | STAFF gold for the rest.
  const color = sec ? '#22d3ee' : dev ? '#55ff55' : '#ffd75e';
  const label = sec ? 'TH | SECURITY' : own ? 'TH | OWNER' : dev ? 'TH | DEV' : 'TH | STAFF';
  const glowOn = opts.glow !== false && staffRole && (sec || own || dev);
  const glowVisible = glowOn && (!own || opts.glowScope !== 'staff' || opts.staffViewing);
  // Only real staff carry the STAFF/SECURITY tag. Creators get their TH | badge; customers get
  // no badge at all (the preview shows the plain name, like any player).
  const tag = !staffRole
    ? `<div class="rp-tag" style="color:#fff">${youtuber ? `<b style="color:${cColor}">${cBadge}</b> ` : ''}${esc(shown)}</div>`
    : shown
      ? `<div class="rp-tag" style="color:${color}"><b>${label}</b> ${esc(shown)}</div>`
      : `<div class="rp-tag rp-hidden-note" style="color:${color}"><b>${label}</b> <span class="rp-dim">(name hidden)</span></div>`;
  const body = `<div class="rp-body" style="${glowVisible ? `filter:drop-shadow(0 0 5px ${color}) drop-shadow(0 0 1.5px ${color})` : ''}">${bodyRender(name, 140)}</div>`;
  const tab = staffRole && opts.tabTag === false
    ? `<div class="rp-tab">${esc(opts.alias || name)} <span class="rp-dim">← no tag in the tab list</span></div>`
    : !staffRole
    ? `<div class="rp-tab"><span class="rp-tab-badge" style="color:${cColor}">${youtuber ? cBadge : ''}</span> ${esc(opts.hideName ? (opts.alias || '§k???') : name)}</div>`
    : `<div class="rp-tab"><span class="rp-tab-badge" style="color:${color}">${label}</span> ${esc(opts.hideName ? (opts.alias || '§k???') : name)}${sec ? ' <span class="rp-dim">← blue for Security</span>' : own ? ' <span class="rp-dim">← gold for Owner</span>' : dev ? ' <span class="rp-dim">← green for Developer</span>' : ''}</div>`;
  // Join message: staff and creators get one (both toggleable). Shown in the preview.
  const join = (staffRole || youtuber) && opts.announce !== false
    ? `<div class="rp-join">${youtuber
        ? `<span style="color:${cColor}"><b>TH | </b></span><b>${esc(name)}</b> <span class="rp-dim">joined the game. <b style="color:${cColor}">${esc(role)}</b> on Tree Host</span>`
        : `<b style="color:${color}">${esc(name)}</b> <span class="rp-dim">(${esc(role)}) joined the game</span>`}</div>`
    : '';
  const caption = `
    <div class="rp-caption">
      <div class="rp-row"><span class="rp-k">Role</span><span>${esc(role)}</span></div>
      <div class="rp-row"><span class="rp-k">Above head</span><span>${opts.hideName ? '<i>hidden (investigating)</i>' : esc(opts.alias ? `${opts.alias} (alias for ${name})` : name)}</span></div>
      <div class="rp-row"><span class="rp-k">Glow</span><span>${glowText(sec, own, glowOn, glowVisible, opts.glowScope, staffRole, dev)}</span></div>
      ${join ? `<div class="rp-row"><span class="rp-k">Join message</span><span class="rp-join-inline">${join}</span></div>` : ''}
    </div>`;
  if (opts.compact) {
    // Horizontal: scene left, details right, member name as the heading. For grids of previews.
    return `<div class="rp rp-compact">
      <div class="rp-scene"><div class="rp-sky"></div><div class="rp-ground"></div>${body}${tag}</div>
      <div class="rp-side">
        <div class="rp-name">${esc(opts.name || name)}</div>
        ${caption}
        <div class="rp-tabline">${tab}</div>
      </div>
    </div>`;
  }
  return `<div class="rp">
    <div class="rp-scene"><div class="rp-sky"></div><div class="rp-ground"></div>${body}${tag}</div>
    ${caption}
    <div class="rp-tabwrap"><span class="rp-k small">Tab list</span>${tab}</div>
  </div>`;
}
window.rolePreview = rolePreview;

// =====================================================================================================
// Players tab
// =====================================================================================================

async function renderPlayers(body) {
  const s = current();
  body.innerHTML = '<div class="muted">Loading players…</div>';
  const d = await api('GET', `/api/servers/${s.id}/players`);
  if (current() !== s || state.tab !== 'players') return;
  const act = can('command', s) && d.running;
  const btn = (action, name, label, cls = '') => (act ? `<button class="btn sm ${cls}" data-pa="${action}" data-name="${esc(name)}">${label}</button>` : '');
  const isOp = (n) => d.ops.some((x) => x.toLowerCase() === n.toLowerCase());
  const isWl = (n) => d.whitelist.some((x) => x.toLowerCase() === n.toLowerCase());
  // Role setter: available on localhost and LAN share (TREEHOST_ALLOW_UNSAFE) test modes.
  const allowRoleSet = !!(state.me && state.me.allowRoleSet);
  const roleCard = allowRoleSet ? `<div class="card stack" style="margin-bottom:14px;border-color:var(--accent)">
    <h3 style="margin:0">${ic('tools')} Set your role (test mode)</h3>
    <p class="hint" style="margin:0">Switch roles without needing admin emails or invite links. Test mode only. Not available on the live site.</p>
    <form class="row" id="role-set-form" style="flex-wrap:wrap;gap:10px;margin-top:10px">
      <select name="role" aria-label="Your role" style="width:auto">
        <option value="owner">Owner</option>
        <option value="admin">Admin</option>
        <option value="developer">Developer</option>
        <option value="security">Security</option>
        <option value="staff">Support</option>
        <option value="youtuber">YouTuber</option>
        <option value="streamer">Streamer</option>
        <option value="tiktoker">TikToker</option>
        <option value="creator">Creator</option>
        <option value="customer">Customer</option>
      </select>
      <button class="btn primary" type="submit">Set role</button>
    </form>
  </div>` : '';
  // Local mode (Start-Local.bat): set staff roles on players via staff.txt
  let staffCard = '';
  if (!isTeam() && allowRoleSet) {
    try {
      const staff = await api('GET', `/api/servers/${s.id}/staff-list`);
      staffCard = `<div class="card stack" style="margin-bottom:14px;border-color:var(--accent)">
      <h3 style="margin:0">${ic('users')} Staff roles (local testing)</h3>
      <p class="hint" style="margin:0">Set roles on players to test in-game staff features. Changes apply to plugins/TreeHostStaff/staff.txt.</p>
      <form class="row" id="staff-add-form" style="flex-wrap:wrap;gap:10px;margin-top:10px">
        <label class="field" style="flex:1;min-width:180px">Player name <input name="name" maxlength="16" placeholder="Steve" required></label>
        <select name="role" style="width:auto">
          <option value="Owner">Owner</option>
          <option value="Admin">Admin</option>
          <option value="Developer">Developer</option>
          <option value="Security">Security</option>
          <option value="Support">Support</option>
          <option value="YouTuber">YouTuber</option>
        </select>
        <button class="btn primary" type="submit">Add staff</button>
      </form>
      ${staff.length ? `<div style="margin-top:10px">${staff.map((st) => `<div class="row" style="align-items:center;gap:8px;flex-wrap:wrap">
        <span class="badge green">${esc(st.role)}</span>
        <b>${esc(st.name)}</b>
        <button class="btn sm" data-staff-remove="${esc(st.name)}">Remove</button>
      </div>`).join('')}</div>` : '<p class="muted small" style="margin:0">No staff set yet.</p>'}
    </div>`;
    } catch (e) {
      // If the endpoint doesn't exist, don't show the card
    }
  }
  body.innerHTML = `
    ${roleCard}
    ${staffCard}
    ${!d.running ? '<div class="warn-box">The server is stopped. Start it to kick, ban, op or whitelist players (the lists below are read from its files).</div>' : ''}
    <div class="card stack">
      <div class="row" style="justify-content:space-between;align-items:center"><h3 style="margin:0">${ic('users')} Online now <span class="muted small">(${d.online.length})</span></h3>
        ${act ? `<button class="btn sm" data-pa="${d.whitelistOn ? 'whitelist-off' : 'whitelist-on'}" data-name="">${d.whitelistOn ? 'Turn whitelist off' : 'Turn whitelist on'}</button>` : ''}</div>
      ${d.online.length
        ? `<div class="pl-online">${d.online.map((p) => `<div class="pl-card">${head(p.name, 40)}<div class="pl-info"><b>${esc(p.name)}</b>
            <span class="muted small">${p.since ? `online for ${fmtDur(Date.now() - p.since)}` : 'online'}${isOp(p.name) ? ' · op' : ''}</span></div>
            <div class="row" style="gap:6px;flex-wrap:wrap">${btn('kick', p.name, 'Kick')}${btn(isOp(p.name) ? 'deop' : 'op', p.name, isOp(p.name) ? 'De-op' : 'Op')}${btn('ban', p.name, 'Ban', 'danger')}</div></div>`).join('')}</div>`
        : '<p class="muted" style="margin:0">Nobody is online right now.</p>'}
    </div>
    ${act ? `<form class="card row" id="pl-add" style="align-items:flex-end;flex-wrap:wrap;gap:10px">
        <label class="field" style="flex:1;min-width:180px">Player name <input name="name" maxlength="16" placeholder="Steve" required></label>
        <button class="btn" data-add="whitelist-add">Add to whitelist</button><button class="btn" data-add="op">Make op</button><button class="btn danger" data-add="ban">Ban</button></form>` : ''}
    <div class="grid2">
      <div class="card stack"><h3 style="margin:0">Whitelist <span class="muted small">(${d.whitelistOn ? 'on' : 'off'})</span></h3>
        ${d.whitelist.length ? d.whitelist.map((n) => `<div class="pl-row">${head(n, 20)}<span>${esc(n)}</span>${btn('whitelist-remove', n, 'Remove')}</div>`).join('') : '<p class="muted small" style="margin:0">Nobody yet.</p>'}</div>
      <div class="card stack"><h3 style="margin:0">Operators</h3>
        ${d.ops.length ? d.ops.map((n) => `<div class="pl-row">${head(n, 20)}<span>${esc(n)}</span>${btn('deop', n, 'De-op')}</div>`).join('') : '<p class="muted small" style="margin:0">No ops.</p>'}</div>
    </div>
    <div class="card stack"><h3 style="margin:0">Bans</h3>
      ${d.bans.length ? d.bans.map((b) => `<div class="pl-row">${head(b.name, 20)}<span><b>${esc(b.name)}</b> <span class="muted small">${esc(b.reason)}</span></span>${btn('pardon', b.name, 'Unban')}</div>`).join('') : '<p class="muted small" style="margin:0">Nobody is banned.</p>'}</div>
    ${d.known.length ? `<div class="card stack"><h3 style="margin:0">Most played</h3>
      <div class="pl-board">${[...d.known].sort((a, b) => (b.playMs || 0) - (a.playMs || 0)).slice(0, 5).map((p, i) =>
        `<div class="pl-board-row" data-pl="${esc(p.name)}"><span class="pl-rank">${i + 1}</span>${head(p.name, 20)}<b>${esc(p.name)}</b><span class="muted small">${fmtDur(p.playMs)} · ${p.sessions || 0} visits</span></div>`).join('')}
      </div></div>` : ''}
    <div class="card stack"><div class="row" style="justify-content:space-between;align-items:center"><h3 style="margin:0">Everyone who has played <span class="muted small">(${d.known.length})</span></h3>
      <input type="search" id="pl-known-q" placeholder="Search players" style="max-width:200px"></div>
      ${d.known.length ? `<table id="pl-known"><thead><tr><th>Player</th><th>Playtime</th><th>Visits</th><th>First seen</th><th>Last seen</th></tr></thead><tbody>
        ${d.known.map((p) => `<tr data-pl="${esc(p.name)}" title="Click for their profile" style="cursor:pointer"><td>${head(p.name, 20)} ${esc(p.name)} ${p.online ? '<span class="badge green">online</span>' : ''}</td><td>${fmtDur(p.playMs)}</td><td>${p.sessions || 0}</td>
          <td class="small muted">${p.first ? new Date(p.first).toLocaleDateString() : ''}</td><td class="small muted">${p.last ? timeAgo(p.last) : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="muted small" style="margin:0">Nobody has joined yet. Playtime is counted from now on.</p>'}</div>
    <div class="card stack"><div class="row" style="justify-content:space-between;align-items:center"><h3 style="margin:0">Chat log</h3>
      <input type="search" id="pl-chat-q" placeholder="Search name or message" style="max-width:240px"></div>
      <div class="pl-chat" id="pl-chat"></div></div>`;
  const drawChat = (q = '') => {
    const lines = d.chat.filter((c) => !q || c.name.toLowerCase().includes(q) || c.text.toLowerCase().includes(q)).slice(-150).reverse();
    $('#pl-chat', body).innerHTML = lines.length
      ? lines.map((c) => `<div><span class="muted small">${new Date(c.t).toLocaleString()}</span> <b>${esc(c.name)}</b> ${esc(c.text)}</div>`).join('')
      : `<p class="muted small" style="margin:0">${d.chat.length ? 'No messages match.' : 'No chat yet.'}</p>`;
  };
  drawChat();
  $('#pl-chat-q', body).addEventListener('input', (e) => drawChat(e.target.value.trim().toLowerCase()));
  // Search the "everyone who has played" table and open profiles by clicking a name.
  const knownQ = $('#pl-known-q', body);
  if (knownQ) knownQ.addEventListener('input', () => {
    const q = knownQ.value.trim().toLowerCase();
    $$('#pl-known tbody tr', body).forEach((tr) => tr.classList.toggle('f-hidden', !!q && !tr.dataset.pl.toLowerCase().includes(q)));
  });
  $$('[data-pl]', body).forEach((el) => el.addEventListener('click', () => openPlayerProfile(s, d, el.dataset.pl, run)));
  const run = (action, name, reason) => attempt(async () => {
    if (action === 'ban' && reason === undefined) {
      reason = prompt(`Ban ${name}? You can add a reason (shown to them):`, '');
      if (reason === null) return;
    }
    await api('POST', `/api/servers/${s.id}/players/action`, { action, name, reason });
    toast(`Done: ${action.replace('-', ' ')} ${name}`.trim());
    setTimeout(() => state.tab === 'players' && renderPlayers(body), 1200); // the server needs a moment to write its files
  });
  $$('[data-pa]', body).forEach((b) => b.addEventListener('click', () => run(b.dataset.pa, b.dataset.name)));
  const form = $('#pl-add', body);
  if (form) $$('[data-add]', form).forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    run(b.dataset.add, form.elements.name.value.trim());
  }));
  // Role setter for local testing (team mode)
  const roleForm = $('#role-set-form', body);
  if (roleForm) {
    roleForm.elements.role.value = state.me.user?.role || 'customer';
    roleForm.addEventListener('submit', (e) => {
      e.preventDefault();
      attempt(async () => {
        const newRole = roleForm.elements.role.value;
        await api('POST', '/api/auth/set-role', { role: newRole });
        toast(`Role set to ${newRole}. Refreshing...`);
        setTimeout(() => location.reload(), 1000);
      });
    });
  }
  // Staff list manager for local mode (Start-Local.bat)
  const staffForm = $('#staff-add-form', body);
  if (staffForm) {
    staffForm.addEventListener('submit', (e) => {
      e.preventDefault();
      attempt(async () => {
        const name = staffForm.elements.name.value.trim();
        const role = staffForm.elements.role.value;
        await api('POST', `/api/servers/${s.id}/staff-list`, { name, role });
        toast(`Added ${name} as ${role}`);
        renderPlayers(body);
      });
    });
    $$('[data-staff-remove]', body).forEach((b) => b.addEventListener('click', () => {
      attempt(async () => {
        await api('DELETE', `/api/servers/${s.id}/staff-list`, { name: b.dataset.staffRemove });
        toast(`Removed ${b.dataset.staffRemove} from staff`);
        renderPlayers(body);
      });
    }));
  }
}

// A player's profile: their tracked stats, recent chat on this server, and quick moderation actions.
function openPlayerProfile(s, d, name, run) {
  const p = (d.known || []).find((x) => x.name.toLowerCase() === name.toLowerCase()) || { name };
  const online = d.online.find((x) => x.name.toLowerCase() === name.toLowerCase());
  const isOp = d.ops.some((x) => x.toLowerCase() === name.toLowerCase());
  const isWl = d.whitelist.some((x) => x.toLowerCase() === name.toLowerCase());
  const ban = d.bans.find((x) => x.name.toLowerCase() === name.toLowerCase());
  const chat = (d.chat || []).filter((c) => c.name.toLowerCase() === name.toLowerCase()).slice(-40).reverse();
  const act = can('command', s) && d.running;
  const btn = (action, label, cls = '') => (act ? `<button class="btn sm ${cls}" data-pp="${action}">${label}</button>` : '');
  const { close } = openModal(`<h2>${head(name, 48)} ${esc(name)} ${online ? '<span class="badge green">online</span>' : ''}</h2>
    <div class="grid2" style="margin-bottom:10px">
      <div class="card stack" style="margin:0"><h3 style="margin:0">Stats</h3>
        <div class="small">Playtime <b>${fmtDur(p.playMs || 0)}</b></div>
        <div class="small">Visits <b>${p.sessions || 0}</b></div>
        <div class="small">First seen <b>${p.first ? new Date(p.first).toLocaleDateString() : '–'}</b></div>
        <div class="small">Last seen <b>${p.last ? timeAgo(p.last) : '–'}</b></div>
        <div class="small">Status <b>${ban ? 'banned' : isOp ? 'op' : isWl ? 'whitelisted' : 'player'}</b></div>
      </div>
      <div class="card stack" style="margin:0"><h3 style="margin:0">Moderation</h3>
        ${ban ? `<div class="small">Banned: ${esc(ban.reason || 'no reason')}</div>${btn('pardon', 'Unban')}` : ''}
        <div class="row" style="gap:6px;flex-wrap:wrap">
          ${online ? btn('kick', 'Kick', 'danger') : ''}
          ${btn(isOp ? 'deop' : 'op', isOp ? 'De-op' : 'Op')}
          ${btn(isWl ? 'whitelist-remove' : 'whitelist-add', isWl ? 'Remove whitelist' : 'Whitelist')}
          ${ban ? '' : btn('ban', 'Ban', 'danger')}
        </div>
        ${!act ? '<p class="muted small" style="margin:0">Start the server to run actions.</p>' : ''}
      </div>
    </div>
    <h3 style="margin:10px 0 6px">Their chat on this server</h3>
    <div class="pl-chat" style="max-height:220px;overflow:auto">
      ${chat.length ? chat.map((c) => `<div><span class="muted small">${new Date(c.t).toLocaleString()}</span> <b>${esc(c.name)}</b> ${esc(c.text)}</div>`).join('') : '<p class="muted small" style="margin:0">No chat from them yet.</p>'}
    </div>
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`);
  $$('#modal-root [data-pp]', document).forEach((b) => b.addEventListener('click', () => {
    const action = b.dataset.pp;
    close();
    run(action, name);
  }));
}

// =====================================================================================================
// Lag doctor (on the Performance tab)
// =====================================================================================================

const LAG_COLORS = { bad: 'var(--danger)', warn: '#e3a008', info: 'var(--accent2, #4a9eff)', good: 'var(--accent)' };

/** The lag doctor card, added at the top of the Performance tab. */
async function lagDoctorCard(box, s) {
  if (s.kind === 'proxy') return;
  const last = await api('GET', `/api/servers/${s.id}/lag-doctor`).catch(() => null);
  const draw = (r, busy) => {
    box.innerHTML = `<div class="card stack lag-card">
      <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
        <div><h3 style="margin:0">${ic('pulse')} Lag doctor</h3>
          <p class="muted small" style="margin:4px 0 0">Checks TPS, tick times, entities, memory and settings while the server runs, and explains what's slowing it down.</p></div>
        ${can('command', s) ? `<button class="btn primary sm" id="lag-run" ${busy || !isUp(s) ? 'disabled' : ''}>${busy ? 'Checking… (about 10 s)' : r ? 'Check again' : 'Check for lag'}</button>` : ''}
      </div>
      ${!isUp(s) && !r ? '<p class="muted small" style="margin:0">Start the server to check it.</p>' : ''}
      ${r ? `<div class="lag-nums">${[
        r.numbers.tps != null ? ['TPS', r.numbers.tps.toFixed(1)] : null,
        r.numbers.mspt ? ['ms a tick', r.numbers.mspt.avg.toFixed(1)] : null,
        r.numbers.entities != null ? ['entities', r.numbers.entities] : null,
        r.numbers.items != null ? ['dropped items', r.numbers.items] : null,
        r.numbers.memMaxMb ? ['memory', `${Math.round(r.numbers.memUsedMb || 0)} / ${r.numbers.memMaxMb} MB`] : null,
        ['view / sim distance', `${r.numbers.viewDistance} / ${r.numbers.simulationDistance}`],
      ].filter(Boolean).map(([k, v]) => `<div class="stat"><div class="stat-num">${esc(v)}</div><div class="stat-label">${esc(k)}</div></div>`).join('')}</div>
      ${r.findings.map((f, i) => `<div class="lag-item" style="border-left-color:${LAG_COLORS[f.severity]}">
        <div><b>${esc(f.title)}</b> <span class="muted small">${esc(f.detail)}</span></div>
        <div class="small">${ic('arrow')} ${esc(f.fix)}</div>
        ${f.action && f.action.type === 'command' && can('command', s) && isUp(s) ? `<button class="btn sm" data-lag-cmd="${i}" style="margin-top:6px">${esc(f.action.label)}</button>` : ''}
        ${f.action && f.action.type === 'settings' && can('settings', s) ? '<button class="btn sm" data-lag-settings style="margin-top:6px">Open Settings</button>' : ''}
      </div>`).join('')}
      <p class="muted small" style="margin:0">Checked ${timeAgo(r.at)}.</p>` : ''}
    </div>`;
    const run = $('#lag-run', box);
    if (run) run.addEventListener('click', () => attempt(async () => {
      draw(r, true);
      try {
        draw(await api('POST', `/api/servers/${s.id}/lag-doctor`), false);
      } catch (e) {
        draw(r, false);
        throw e;
      }
    }));
    $$('[data-lag-cmd]', box).forEach((b) => b.addEventListener('click', () => attempt(async () => {
      const f = r.findings[Number(b.dataset.lagCmd)];
      await api('POST', `/api/servers/${s.id}/command`, { command: f.action.command });
      toast('Done.');
    })));
    $$('[data-lag-settings]', box).forEach((b) => b.addEventListener('click', () => $('.tab[data-tab="settings"]')?.click()));
  };
  draw(last, false);
}

// =====================================================================================================
// Plugin updates (Plugins tab) and the upgrade assistant (Settings → Server software)
// =====================================================================================================

async function pluginUpdatesCard(box, s) {
  const pending = s.pluginUpdate;
  const draw = (list, busy) => {
    const ups = (list || []).filter((p) => p.update);
    box.innerHTML = `<div class="card stack">
      <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
        <h3 style="margin:0">${ic('refresh')} Updates</h3>
        <div class="row" style="gap:8px">
          ${list && ups.length > 1 && can('plugins', s) ? `<button class="btn sm primary" id="pu-all">Update all (${ups.length})</button>` : ''}
          <button class="btn sm" id="pu-check" ${busy ? 'disabled' : ''}>${busy ? 'Checking…' : list ? 'Check again' : 'Check for updates'}</button>
        </div>
      </div>
      ${pending ? `<div class="warn-box">Updated ${timeAgo(pending.at)}: ${pending.items.map((i) => esc(`${i.newFile} (${i.from} → ${i.to})`)).join(', ')}.
        ${isUp(s) ? 'Restart to load it.' : ''} If the next start crashes, the old version comes back by itself.
        ${can('plugins', s) && !s.pid ? '<button class="btn sm" id="pu-undo" style="margin-left:6px">Undo now</button>' : ''}</div>` : ''}
      ${list ? (list.length ? list.map((p) => `<div class="pl-row">
          ${p.icon ? `<img src="${esc(p.icon)}" width="22" height="22" alt="" style="border-radius:4px">` : ic('puzzle')}
          <span><b>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)}</a>` : esc(p.title)}</b>
            <span class="muted small">${p.onModrinth ? `${esc(p.current || '')}${p.update ? ` → <b>${esc(p.latest)}</b>` : ' · up to date'}` : 'not on Modrinth: update it from its own page'}</span></span>
          ${p.update && can('plugins', s) ? `<button class="btn sm" data-pu="${esc(p.file)}">Update</button>` : ''}
        </div>`).join('') : '<p class="muted small" style="margin:0">No plugins installed.</p>')
        : '<p class="muted small" style="margin:0">Checks Modrinth for newer versions that fit this server type and Minecraft version, including plugins you uploaded yourself.</p>'}
    </div>`;
    $('#pu-check', box).addEventListener('click', () => attempt(async () => {
      draw(list, true);
      try {
        draw(await api('GET', `/api/servers/${s.id}/plugin-updates`), false);
      } catch (e) {
        draw(list, false);
        throw e;
      }
    }));
    const doUpdate = (files) => attempt(async () => {
      const r = await api('POST', `/api/servers/${s.id}/plugin-updates`, { files });
      toast(r.updated.length ? `Updated ${r.updated.length}. ${isUp(s) ? 'Restart to load it.' : ''}` : 'Nothing to update.');
      renderTab();
    });
    $$('[data-pu]', box).forEach((b) => b.addEventListener('click', () => doUpdate([b.dataset.pu])));
    if ($('#pu-all', box)) $('#pu-all', box).addEventListener('click', () => doUpdate(null));
    if ($('#pu-undo', box)) $('#pu-undo', box).addEventListener('click', () => attempt(async () => {
      await api('POST', `/api/servers/${s.id}/plugin-updates/rollback`);
      toast('Update undone: the old version is back.');
      renderTab();
    }));
  };
  draw(null, false);
}

/** Under the version picker: check every plugin against the version you're about to switch to. */
function upgradeAssistant(box, s, getVersion) {
  if (!box) return;
  const draw = (r, busy) => {
    const v = getVersion();
    const changed = v && v !== s.version;
    box.innerHTML = changed || r ? `<div class="upgrade-box">
      <div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <span>${ic('puzzle')} <b>Upgrade assistant</b> <span class="muted small">Do your plugins work on ${esc(v)}?</span></span>
        <button type="button" class="btn sm" id="ua-run" ${busy ? 'disabled' : ''}>${busy ? 'Checking…' : 'Check plugins'}</button></div>
      ${r ? `<p class="small" style="margin:8px 0 4px">${r.ok} ready · <b style="color:${r.missing ? 'var(--danger)' : 'inherit'}">${r.missing} without a ${esc(r.version)} version</b> · ${r.unknown} can't be checked</p>
        ${r.items.map((i) => `<div class="small ua-item ua-${i.status}">${i.status === 'ok' ? '✅' : i.status === 'missing' ? '⛔' : '❔'} <b>${esc(i.title)}</b> <span class="muted">${esc(i.note)}</span></div>`).join('')}
        ${r.items.some((i) => i.update) ? '<p class="small muted" style="margin:6px 0 0">After switching, use Plugins → Updates to get the versions that fit.</p>' : ''}` : ''}
    </div>` : '';
    const btn = $('#ua-run', box);
    if (btn) btn.addEventListener('click', () => attempt(async () => {
      draw(r, true);
      try {
        draw(await api('GET', `/api/servers/${s.id}/upgrade-check?version=${encodeURIComponent(getVersion())}`), false);
      } catch (e) {
        draw(r, false);
        throw e;
      }
    }));
  };
  draw(null, false);
  return () => draw(null, false);
}

// =====================================================================================================
// Backups: browse one backup and restore a single file or folder
// =====================================================================================================

function openBackupBrowser(s, backup) {
  const { root } = openModal(`
    <h2>${ic('folder')} ${esc(backup.label)}</h2>
    <p class="muted small" style="margin-top:-6px">Made ${esc(new Date(backup.createdAt).toLocaleString())}. Restore just the file or folder you need: it replaces the current copy, the rest stays as it is.</p>
    <div class="bb-crumbs" id="bb-crumbs"></div>
    <div class="bb-list" id="bb-list"><div class="muted">Loading…</div></div>
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`);
  const open = (rel) => attempt(async () => {
    const d = await api('GET', `/api/servers/${s.id}/backups/${backup.id}/files?path=${encodeURIComponent(rel)}`);
    const parts = d.path ? d.path.split('/') : [];
    $('#bb-crumbs', root).innerHTML = [`<a href="#" data-go="">${esc(backup.label)}</a>`, ...parts.map((p, i) => `<a href="#" data-go="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</a>`)].join(' / ');
    $('#bb-list', root).innerHTML = d.entries.length ? d.entries.map((e) => {
      const full = d.path ? `${d.path}/${e.name}` : e.name;
      return `<div class="pl-row">${ic(e.dir ? 'folder' : 'file')}
        <span>${e.dir ? `<a href="#" data-go="${esc(full)}">${esc(e.name)}</a>` : esc(e.name)} <span class="muted small">${e.size != null ? fmtSize(e.size) : ''}</span></span>
        <button class="btn sm" data-rf="${esc(full)}">Restore${e.dir ? ' folder' : ''}</button></div>`;
    }).join('') : '<p class="muted small">This folder is empty.</p>';
    $$('[data-go]', root).forEach((a) => a.addEventListener('click', (ev) => {
      ev.preventDefault();
      open(a.dataset.go);
    }));
    $$('[data-rf]', root).forEach((b) => b.addEventListener('click', () => {
      if (!confirm(`Restore ${b.dataset.rf} from this backup?\n\nIt replaces the current copy of that ${b.textContent.includes('folder') ? 'folder' : 'file'}.`)) return;
      attempt(async () => {
        const r = await api('POST', `/api/servers/${s.id}/backups/${backup.id}/restore-file`, { path: b.dataset.rf });
        toast(`Restored ${r.path}.`);
      });
    }));
  });
  open('');
}
