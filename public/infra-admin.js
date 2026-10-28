'use strict';
// Staff Console → Infrastructure: the Systems Administrator's dashboard (src/infra.js, src/rbac.js).
// Tabs: Overview (website + hosts health), Hosts (agents, metrics, containers, restarts),
// DNS (Cloudflare zone records) and Maintenance (the change log). Every write is permission-gated
// server-side and audited; this file only hides buttons the role can't use.

const infraTabs = ['overview', 'hosts', 'dns', 'firewall', 'maintenance'];

async function consoleInfra(body, sub) {
  // Self-guard: the console nav already hides this section without infra.view, but if this ever
  // runs anyway (stale hash, tampered client, permission revoked mid-session) no data is fetched —
  // the API would 403 regardless, this just makes the refusal clean.
  if (!hasPerm('infra.view')) {
    body.innerHTML = `<div class="warn-box">You don't have access to Infrastructure. Ask an owner if you need it.</div>`;
    return;
  }
  const tab = infraTabs.includes(sub) ? sub : 'overview';
  const canDns = hasPerm('infra.dns.manage');
  const canContainers = hasPerm('infra.containers.manage');
  const canHosts = hasPerm('infra.hosts.manage');
  const canMaint = hasPerm('infra.maintenance.manage');
  const canFirewall = hasPerm('infra.firewall.manage');

  body.innerHTML = `
    <div class="row" style="gap:8px;margin-bottom:14px;flex-wrap:wrap">
      ${infraTabs.map((t) => `<a class="btn sm ${t === tab ? 'primary' : ''}" href="#infra/${t}" style="text-decoration:none">${{ overview: 'Overview', hosts: 'Hosts & containers', dns: 'DNS', firewall: 'Firewall', maintenance: 'Maintenance' }[t]}</a>`).join('')}
    </div>
    <div id="infra-body"><div class="muted">Loading…</div></div>`;
  const box = $('#infra-body', body);

  if (tab === 'overview') await infraOverview(box);
  else if (tab === 'hosts') await infraHosts(box, { canHosts, canContainers });
  else if (tab === 'dns') await infraDns(box, { canDns });
  else if (tab === 'firewall') await infraFirewall(box, { canFirewall });
  else await infraMaintenance(box, { canMaint });
}

// ---------- shared bits ----------

const infraAgo = (ms) => {
  if (!ms) return 'never';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};
const infraBytes = (b) => {
  b = Number(b) || 0;
  if (b >= 1073741824) return `${(b / 1073741824).toFixed(1)} GB`;
  if (b >= 1048576) return `${(b / 1048576).toFixed(0)} MB`;
  return `${Math.round(b / 1024)} KB`;
};
const infraPct = (used, total) => (total ? Math.round((used / total) * 100) : null);
const infraBar = (pct, color) => `<div style="height:6px;border-radius:4px;background:var(--panel-2);overflow:hidden;min-width:80px"><div style="height:100%;width:${Math.min(100, pct || 0)}%;background:${color || 'var(--accent)'}"></div></div>`;

// ---------- Overview ----------

async function infraOverview(box) {
  const d = await api('GET', '/api/admin/infra/overview');
  const w = d.website;
  const hostsOnline = d.hosts.filter((h) => h.online).length;
  const unhealthy = (w.checks || []).filter((c) => c.ok === false);

  box.innerHTML = `
    <div class="stat-row">
      <div class="stat"><div class="stat-num">${hostsOnline}/${d.hosts.length}</div><div class="stat-label">Hosts online</div></div>
      <div class="stat"><div class="stat-num">${w.checks.filter((c) => c.ok !== false).length}/${w.checks.length}</div><div class="stat-label">Service checks ok</div></div>
      <div class="stat"><div class="stat-num">${unhealthy.length}</div><div class="stat-label">Checks failing</div></div>
      <div class="stat"><div class="stat-num">${(d.incidents || []).length}</div><div class="stat-label">Open incidents</div></div>
    </div>

    <div class="card">
      <h3>${ic('globe')} Website &amp; API</h3>
      <div class="grid2">
        <div><div class="muted small">Uptime</div><b>${Math.floor(w.uptimeSec / 3600)}h ${Math.floor((w.uptimeSec % 3600) / 60)}m</b></div>
        <div><div class="muted small">Node</div><b>${esc(w.node)}</b> <span class="muted small">${esc(w.platform)}</span></div>
        <div><div class="muted small">Memory (RSS)</div><b>${infraBytes(w.memory.rssBytes)}</b> <span class="muted small">heap ${infraBytes(w.memory.heapUsedBytes)}</span></div>
        <div><div class="muted small">Cloudflare DNS</div><b>${d.cloudflare === 'configured' ? 'Configured' : 'Not configured'}</b></div>
      </div>
      <table style="margin-top:12px"><thead><tr><th>Service check</th><th>Status</th><th>Note</th></tr></thead><tbody>
        ${(w.checks || []).map((c) => `<tr><td>${esc(c.label)}</td><td>${c.ok === false ? '<span class="badge red">Down</span>' : c.ok ? '<span class="badge green">Up</span>' : '<span class="badge">—</span>'}</td><td class="small muted">${esc(c.message || c.note || '')}</td></tr>`).join('')}
      </tbody></table>
      ${(d.incidents || []).length ? `<h4 style="margin:14px 0 6px">Open incidents</h4>${d.incidents.map((i) => `<p class="small" style="margin:4px 0"><span class="badge yellow">${esc(i.state)}</span> <b>${esc(i.title)}</b> <span class="muted">${infraAgo(i.at)}</span></p>`).join('')}` : ''}
    </div>

    <div class="card">
      <h3>${ic('server')} Hosts</h3>
      ${d.hosts.length ? `<table><thead><tr><th>Host</th><th>Status</th><th>Agent</th><th>Last seen</th><th></th></tr></thead><tbody>
        ${d.hosts.map((h) => `<tr>
          <td><b>${esc(h.name)}</b><div class="small muted">${esc(h.id)}</div></td>
          <td>${h.online ? '<span class="badge green">Online</span>' : '<span class="badge red">Offline</span>'}</td>
          <td class="small">${esc(h.version || '—')}</td>
          <td class="small muted">${h.lastSeen ? infraAgo(h.lastSeen) : 'never'}</td>
          <td><a class="btn sm" href="#infra/hosts">Details</a></td>
        </tr>`).join('')}
      </tbody></table>` : '<p class="muted">No hosts registered yet. Add the Windows PC under Hosts.</p>'}
      <p class="hint" style="margin-top:10px">Last backup event: ${d.lastBackup ? `<b>${infraAgo(d.lastBackup.at)}</b> — ${esc(d.lastBackup.text)}` : 'none recorded'}. Per-server backups live under Servers → each server → Backups.</p>
    </div>

    <div class="grid2">
      <div class="card">
        <h3>${ic('activity')} Recent actions</h3>
        ${(d.actions || []).length ? `<table><tbody>${d.actions.slice(0, 12).map((a) => `<tr><td class="small">${esc(a.op)} ${esc(a.params && a.params.container || '')}</td><td class="small"><span class="badge ${a.status === 'done' ? 'green' : a.status === 'failed' ? 'red' : 'yellow'}">${esc(a.status)}</span></td><td class="small muted">${esc(a.hostName)} · ${esc(a.createdBy || '')} · ${infraAgo(a.createdAt)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted small">No infrastructure actions yet.</p>'}
      </div>
      <div class="card">
        <h3>${ic('clock')} Recent maintenance</h3>
        ${(d.maintenance || []).length ? d.maintenance.slice(0, 12).map((m) => `<p class="small" style="margin:5px 0"><span class="badge">${esc(m.kind)}</span> <b>${esc(m.title)}</b> <span class="muted">${infraAgo(m.at)} · ${esc(m.by || '')}</span></p>`).join('') : '<p class="muted small">Nothing logged yet.</p>'}
        <p class="hint" style="margin-top:8px"><a href="#infra/maintenance">Open the maintenance log →</a></p>
      </div>
    </div>`;
}

// ---------- Hosts & containers ----------

async function infraHosts(box, { canHosts, canContainers }) {
  const hosts = await api('GET', '/api/admin/infra/hosts');

  const draw = async () => {
    box.innerHTML = `
      <div class="card">
        <div class="row" style="justify-content:space-between;align-items:center">
          <h3 style="margin:0">${ic('server')} Registered hosts</h3>
          ${canHosts ? '<button class="btn primary sm" id="ih-add">Add host</button>' : ''}
        </div>
        ${hosts.length ? `<table style="margin-top:10px"><thead><tr><th>Host</th><th>Status</th><th>Agent</th><th>Last seen</th><th>Pending</th><th></th></tr></thead><tbody>
          ${hosts.map((h) => `<tr>
            <td><b>${esc(h.name)}</b><div class="small muted">${esc(h.id)}${h.kind === 'env' ? ' · env token' : ''}</div></td>
            <td>${h.online ? '<span class="badge green">Online</span>' : '<span class="badge red">Offline</span>'}</td>
            <td class="small">${esc(h.version || '—')}</td>
            <td class="small muted">${h.lastSeen ? infraAgo(h.lastSeen) : 'never'}</td>
            <td class="small">${h.pendingActions || ''}</td>
            <td class="actions-cell" style="white-space:nowrap">
              <button class="btn sm" data-detail="${esc(h.id)}">Metrics</button>
              ${canHosts && h.kind !== 'env' ? `<button class="btn sm danger" data-revoke="${esc(h.id)}">Revoke</button>` : ''}
            </td>
          </tr>`).join('')}
        </tbody></table>` : '<p class="muted" style="margin-top:10px">No hosts yet. The first host is the Windows PC running the Minecraft servers — add it, install the agent, done.</p>'}
        <div id="ih-detail"></div>
      </div>
      <div class="card" id="ih-new" style="display:none;margin-top:14px"></div>`;

    $('#ih-add', box)?.addEventListener('click', () => {
      $('#ih-new', box).style.display = '';
      $('#ih-new', box).innerHTML = `
        <h3>${ic('plus')} Add a host</h3>
        <p class="hint" style="margin-top:-4px">For the Windows PC (or any future VPS): install <code>agent/host-agent.js</code>, set its URL + token, and it starts reporting within 30 seconds.</p>
        <form id="ih-add-form" class="row" style="gap:8px;flex-wrap:wrap">
          <input type="text" name="name" placeholder="Host name, e.g. Home PC" maxlength="80" required style="flex:1;min-width:200px">
          <button class="btn primary">Create agent token</button>
        </form>
        <div id="ih-token"></div>`;
      $('#ih-add-form', box).addEventListener('submit', (e) => {
        e.preventDefault();
        attempt(async () => {
          const r = await api('POST', '/api/admin/infra/hosts', { name: e.target.elements.name.value.trim() });
          $('#ih-token', box).innerHTML = `
            <div class="warn-box" style="margin-top:10px">
              <b>Copy this token now — it is shown once and never stored readable.</b><br><br>
              <code style="word-break:break-all;user-select:all">${esc(r.token)}</code><br><br>
              On the host: <code>set TREEHOST_AGENT_URL=${location.origin}</code> and <code>set TREEHOST_AGENT_TOKEN=${esc(r.token)}</code>, then run <code>node host-agent.js</code>.
            </div>`;
          toast('Host registered.');
        });
      });
    });

    $$('[data-revoke]', box).forEach((b) => b.addEventListener('click', () => {
      const h = hosts.find((x) => x.id === b.dataset.revoke);
      if (!confirm(`Revoke the agent token for "${h ? h.name : b.dataset.revoke}"? It will stop reporting immediately.`)) return;
      attempt(async () => {
        await api('POST', `/api/admin/infra/hosts/${b.dataset.revoke}/revoke`);
        toast('Host revoked.');
        const i = hosts.findIndex((x) => x.id === b.dataset.revoke);
        if (i >= 0) hosts.splice(i, 1);
        draw();
      });
    }));

    $$('[data-detail]', box).forEach((b) => b.addEventListener('click', async () => {
      const det = $('#ih-detail', box);
      det.innerHTML = '<div class="muted small" style="margin-top:10px">Loading metrics…</div>';
      try {
        det.dataset.hostId = b.dataset.detail;
        const s = await api('GET', `/api/admin/infra/hosts/${b.dataset.detail}/snapshot`);
        det.innerHTML = infraSnapshotHtml(s, { canContainers });
        wireSnapshot(det, s);
      } catch (e) {
        det.innerHTML = `<div class="warn-box" style="margin-top:10px">${esc(e.message)}</div>`;
      }
    }));
  };

  await draw();
}

function infraSnapshotHtml(s, { canContainers }) {
  const cpuPct = s.cpu && s.cpu.pct;
  const memPct = s.mem ? infraPct(s.mem.usedBytes, s.mem.totalBytes) : null;
  const diskRows = (s.disks || []).map((d) => {
    const pct = infraPct((d.totalBytes || 0) - (d.freeBytes || 0), d.totalBytes);
    return `<tr><td>${esc(d.mount)}</td><td>${infraBytes(d.totalBytes)}</td><td>${infraBytes(d.freeBytes)} free</td><td style="min-width:120px">${infraBar(pct, pct > 90 ? 'var(--danger)' : pct > 75 ? '#d9a21b' : 'var(--accent)')} <span class="small muted">${pct === null ? '—' : pct + '%'}</span></td></tr>`;
  }).join('');
  const containers = ((s.docker && s.docker.containers) || []).map((c) => {
    const stateBadge = c.state === 'running' ? '<span class="badge green">running</span>' : c.state === 'exited' ? '<span class="badge">exited</span>' : `<span class="badge yellow">${esc(c.state || '?')}</span>`;
    const health = c.healthy === true ? ' <span class="badge green">healthy</span>' : c.healthy === false ? ' <span class="badge red">unhealthy</span>' : '';
    return `<tr>
      <td><b>${esc(c.name)}</b><div class="small muted">${esc(c.image || '')}</div></td>
      <td>${stateBadge}${health}</td>
      <td class="small">${esc(c.status || '')}</td>
      <td class="small">${c.cpuPct !== undefined ? `${c.cpuPct}% CPU` : ''}${c.memPct !== undefined ? ` · ${c.memPct}% mem` : ''}</td>
      <td class="small muted">${esc(c.ports || '')}</td>
      <td>${canContainers && c.state !== 'running' ? '' : canContainers ? `<button class="btn sm" data-restart="${esc(c.name)}">Restart</button>` : ''}</td>
    </tr>`;
  }).join('');
  return `
    <div class="card" style="margin-top:14px">
      <div class="row" style="justify-content:space-between;align-items:center">
        <h3 style="margin:0">${esc(s.hostname || 'Host')} <span class="muted small">${esc(s.os || '')} · agent ${esc((s.agent && s.agent.version) || '?')}</span></h3>
        <span class="muted small">reported ${infraAgo(s.receivedAt)}${s.stale ? ' · <b>stale (host offline)</b>' : ''}</span>
      </div>
      <div class="grid2" style="margin-top:10px">
        <div><div class="muted small">CPU</div><b>${cpuPct === null || cpuPct === undefined ? '—' : cpuPct + '%'}</b> <span class="muted small">${s.cpu ? s.cpu.cores + ' cores' : ''} · load ${esc((s.cpu && s.cpu.loadavg || []).join(' / '))}</span></div>
        <div><div class="muted small">Memory</div><b>${memPct === null ? '—' : memPct + '%'}</b> <span class="muted small">${s.mem ? `${infraBytes(s.mem.usedBytes)} / ${infraBytes(s.mem.totalBytes)}` : ''}</span></div>
        <div><div class="muted small">Uptime</div><b>${s.uptimeSec ? Math.floor(s.uptimeSec / 3600) + 'h ' + Math.floor((s.uptimeSec % 3600) / 60) + 'm' : '—'}</b></div>
        <div><div class="muted small">Docker</div><b>${s.docker && s.docker.available ? `engine ${esc(s.docker.engine && s.docker.engine.version || '')}` : 'not available'}</b> <span class="muted small">${s.docker && s.docker.engine ? s.docker.engine.cpus + ' cpus' : ''}</span></div>
      </div>
      ${diskRows ? `<h4 style="margin:14px 0 6px">Disks</h4><table><thead><tr><th>Mount</th><th>Total</th><th>Free</th><th>Used</th></tr></thead><tbody>${diskRows}</tbody></table>` : ''}
      <h4 style="margin:14px 0 6px">Containers ${s.docker && s.docker.containers ? `(${s.docker.containers.length})` : ''}</h4>
      ${containers ? `<table><thead><tr><th>Container</th><th>State</th><th>Status</th><th>Resources</th><th>Ports</th><th></th></tr></thead><tbody>${containers}</tbody></table>` : '<p class="muted small">No containers reported' + (s.docker && !s.docker.available ? ' — Docker did not answer on the host.' : ' yet.') + '</p>'}
      ${s.git ? `<p class="hint" style="margin-top:10px">Tree Host checkout: commit <code>${esc(s.git.commit)}</code>${s.git.dirty ? ' <span class="badge yellow">uncommitted changes</span>' : ''}</p>` : ''}
    </div>`;
}

function wireSnapshot(det, s) {
  $$('[data-restart]', det).forEach((b) => b.addEventListener('click', () => {
    const name = b.dataset.restart;
    const hid = det.dataset.hostId;
    if (!hid) { toast('Reload and open the host again.', 'error'); return; }
    if (!confirm(`Restart container "${name}" on this host? Players on that server will be disconnected for a few seconds.`)) return;
    attempt(async () => {
      await api('POST', '/api/admin/infra/containers/restart', { hostId: hid, container: name });
      toast(`Restart queued for ${name}. The agent picks it up within ~30s.`);
    });
  }));
}

// ---------- DNS ----------

async function infraDns(box, { canDns }) {
  // DNS data is only fetched for staff with the Manage DNS permission — the API enforces the
  // same rule, this just keeps trial/view-only accounts from ever loading record contents.
  if (!canDns) {
    box.innerHTML = `<div class="card"><h3>${ic('globe')} Cloudflare DNS</h3><p class="muted">DNS zones and records are only loaded for staff with the <b>Manage DNS</b> permission. Ask an owner if you need access.</p></div>`;
    return;
  }
  let cf = null, zones = [], zoneId = null, records = [];

  const zoneName = () => (zones.find((z) => z.id === zoneId) || {}).name || '';

  const drawRecords = () => {
    box.innerHTML = `
      <div class="card">
        <h3>${ic('globe')} Cloudflare DNS</h3>
        <p class="small" style="margin-top:-4px">${cf && cf.ok ? `Token <span class="badge green">active</span> · zone <b>${esc(cf.zone)}</b> visible` : cf ? `<span class="badge red">token problem</span> ${esc(cf.error || '')}` : 'Checking…'}</p>
        ${zones.length ? `<div class="row" style="gap:8px;flex-wrap:wrap;margin:8px 0">
          ${zones.map((z) => `<button class="btn sm ${z.id === zoneId ? 'primary' : ''}" data-zone="${esc(z.id)}">${esc(z.name)}</button>`).join('')}
        </div>` : ''}
        <div id="dns-records"></div>
      </div>
      <div class="card" id="dns-form-card" style="display:none;margin-top:14px"></div>`;

    $$('[data-zone]', box).forEach((b) => b.addEventListener('click', async () => {
      zoneId = b.dataset.zone;
      drawRecords();
      await loadRecords();
    }));
    if (zoneId) loadRecords();
  };

  const loadRecords = async () => {
    const det = $('#dns-records', box);
    det.innerHTML = '<div class="muted small">Loading records…</div>';
    try {
      const r = await api('GET', `/api/admin/infra/dns/records?zoneId=${encodeURIComponent(zoneId)}`);
      records = r.records || [];
      det.innerHTML = `
        ${canDns ? `<div style="margin-bottom:10px"><button class="btn primary sm" id="dns-add">Add record</button></div>` : '<p class="hint">Read-only: changing DNS needs the Manage DNS permission.</p>'}
        ${records.length ? `<table><thead><tr><th>Type</th><th>Name</th><th>Content</th><th>Proxy</th><th>TTL</th><th>Comment</th><th></th></tr></thead><tbody>
          ${records.map((r) => `<tr>
            <td><span class="badge">${esc(r.type)}</span></td>
            <td class="small">${esc(r.name)}</td>
            <td class="small" style="word-break:break-all">${esc(r.content || JSON.stringify(r.data || ''))}</td>
            <td class="small">${r.proxied === undefined ? '—' : r.proxied ? '<span class="badge yellow">proxied</span>' : '<span class="badge">DNS only</span>'}</td>
            <td class="small">${r.ttl === 1 ? 'auto' : r.ttl}</td>
            <td class="small muted">${esc(r.comment || '')}</td>
            <td class="actions-cell" style="white-space:nowrap">${canDns ? `<button class="btn sm" data-edit="${esc(r.id)}">Edit</button> <button class="btn sm danger" data-del="${esc(r.id)}">Delete</button>` : ''}</td>
          </tr>`).join('')}
        </tbody></table>` : '<p class="muted">No records in this zone.</p>'}`;

      $('#dns-add', det)?.addEventListener('click', () => dnsForm(null));
      $$('[data-edit]', det).forEach((b) => b.addEventListener('click', () => dnsForm(records.find((r) => r.id === b.dataset.edit))));
      $$('[data-del]', det).forEach((b) => b.addEventListener('click', () => {
        const r = records.find((x) => x.id === b.dataset.del);
        if (!confirm(`Delete ${r.type} ${r.name} → ${r.content || ''}? This changes live DNS immediately.`)) return;
        attempt(async () => {
          await api('DELETE', `/api/admin/infra/dns/records/${b.dataset.del}?zoneId=${encodeURIComponent(zoneId)}`);
          toast('Record deleted.');
          await loadRecords();
        });
      }));
    } catch (e) {
      det.innerHTML = `<div class="warn-box">${esc(e.message)}</div>`;
    }
  };

  const dnsForm = (rec) => {
    const card = $('#dns-form-card', box);
    card.style.display = '';
    const types = ['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'SRV', 'CAA'];
    const isEdit = !!rec;
    const data = rec && rec.data ? rec.data : {};
    card.innerHTML = `
      <h3>${isEdit ? 'Edit' : 'Add'} DNS record</h3>
      <form id="dns-form" class="stack">
        <div class="grid2">
          <label class="field">Type
            <select name="type">${types.map((t) => `<option ${rec && rec.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label class="field">Name <span class="muted small">(blank = ${esc(zoneName())})</span>
            <input type="text" name="name" value="${rec ? esc(String(rec.name).replace(new RegExp(`\\.${zoneName().replace(/\./g, '\\.')}$`), '') || '@') : ''}" placeholder="@" maxlength="250"></label>
        </div>
        <div id="dns-content-fields">
          <label class="field">Content / target <input type="text" name="content" value="${rec ? esc(rec.content || '') : ''}" maxlength="500" required></label>
        </div>
        <div class="grid2">
          <label class="field">TTL <select name="ttl"><option value="1" ${!rec || rec.ttl === 1 ? 'selected' : ''}>Auto</option><option value="60" ${rec && rec.ttl === 60 ? 'selected' : ''}>60</option><option value="300" ${rec && rec.ttl === 300 ? 'selected' : ''}>300</option><option value="3600" ${rec && rec.ttl === 3600 ? 'selected' : ''}>3600</option><option value="86400" ${rec && rec.ttl === 86400 ? 'selected' : ''}>86400</option></select></label>
          <label class="check" style="align-items:center"><input type="checkbox" name="proxied" ${rec && rec.proxied ? 'checked' : ''}> <span>Proxied (orange cloud — web traffic only)</span></label>
        </div>
        <div class="row"><button class="btn primary">${isEdit ? 'Save changes' : 'Create record'}</button><button type="button" class="btn" id="dns-cancel">Cancel</button></div>
      </form>`;

    const contentBox = $('#dns-content-fields', card);
    const typeSel = card.querySelector('#dns-form select[name="type"]');
    const paintFields = () => {
      const t = typeSel.value;
      if (t === 'MX') {
        contentBox.innerHTML = `
          <div class="grid2">
            <label class="field">Priority <input type="number" name="priority" min="0" max="65535" value="${rec && rec.priority !== undefined ? rec.priority : 10}"></label>
            <label class="field">Mail server <input type="text" name="content" value="${rec ? esc(rec.content || '') : ''}" maxlength="253" required placeholder="mail.example.com"></label>
          </div>`;
      } else if (t === 'SRV') {
        contentBox.innerHTML = `
          <div class="grid2">
            <label class="field">Priority <input type="number" name="priority" min="0" max="65535" value="${data.priority || 0}"></label>
            <label class="field">Weight <input type="number" name="weight" min="0" max="65535" value="${data.weight || 0}"></label>
            <label class="field">Port <input type="number" name="port" min="1" max="65535" value="${data.port || ''}" required></label>
            <label class="field">Target <input type="text" name="content" value="${esc(data.target || rec && rec.content || '')}" maxlength="253" required placeholder="mc.example.com"></label>
          </div>`;
      } else if (t === 'CAA') {
        contentBox.innerHTML = `
          <div class="grid2">
            <label class="field">Tag <select name="caatag"><option value="issue" ${data.tag === 'issue' ? 'selected' : ''}>issue</option><option value="issuewild" ${data.tag === 'issuewild' ? 'selected' : ''}>issuewild</option><option value="iodef" ${data.tag === 'iodef' ? 'selected' : ''}>iodef</option></select></label>
            <label class="field">Flags <input type="number" name="flags" min="0" max="255" value="${data.flags || 0}"></label>
            <label class="field" style="grid-column:1/-1">Value <input type="text" name="content" value="${esc(data.value || rec && rec.content || '')}" maxlength="255" required placeholder="letsencrypt.org"></label>
          </div>`;
      } else {
        const ph = { A: '192.0.2.10', AAAA: '2001:db8::1', CNAME: 'target.example.com', TXT: 'v=spf1 ...' }[t] || '';
        contentBox.innerHTML = `<label class="field">Content / target <input type="text" name="content" value="${rec && !rec.data ? esc(rec.content || '') : ''}" maxlength="500" required placeholder="${ph}"></label>`;
      }
    };
    typeSel.addEventListener('change', paintFields);
    paintFields();

    $('#dns-cancel', card).addEventListener('click', () => { card.style.display = 'none'; card.innerHTML = ''; });
    $('#dns-form', card).addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target.elements;
      const t = f.type.value;
      const record = { type: t, name: f.name.value.trim() || '@', ttl: Number(f.ttl.value), proxied: f.proxied.checked };
      if (t === 'MX') { record.priority = Number(f.priority.value); record.content = f.content.value.trim(); }
      else if (t === 'SRV') { record.data = { priority: Number(f.priority.value || 0), weight: Number(f.weight.value || 0), port: Number(f.port.value), target: f.content.value.trim() }; }
      else if (t === 'CAA') { record.data = { flags: Number(f.flags.value || 0), tag: f.caatag.value, value: f.content.value.trim() }; }
      else record.content = f.content.value.trim();
      attempt(async () => {
        if (isEdit) await api('PUT', `/api/admin/infra/dns/records/${rec.id}`, { zoneId, record });
        else await api('POST', '/api/admin/infra/dns/records', { zoneId, record });
        toast(isEdit ? 'Record updated.' : 'Record created.');
        card.style.display = 'none'; card.innerHTML = '';
        await loadRecords();
      });
    });
  };

  // Boot: status + zones, then auto-pick the configured zone if there's only one sensible choice.
  try {
    cf = await api('GET', '/api/admin/infra/cloudflare');
  } catch (e) {
    box.innerHTML = `<div class="warn-box">${esc(e.message)}</div>`;
    return;
  }
  if (!cf.enabled) {
    box.innerHTML = `<div class="card"><h3>${ic('globe')} Cloudflare DNS</h3><p class="muted">Cloudflare isn't configured on this site (no <code>CLOUDFLARE_API_TOKEN</code>). DNS management turns on once the token is set — tester-server names already use it when present.</p></div>`;
    return;
  }
  try {
    const z = await api('GET', '/api/admin/infra/dns/zones');
    zones = z.zones || [];
  } catch (e) {
    box.innerHTML = `<div class="warn-box">${esc(e.message)}</div>`;
    return;
  }
  if (zones.length === 1) zoneId = zones[0].id;
  drawRecords();
}

// ---------- Firewall (Cloudflare custom rules) ----------

async function infraFirewall(box, { canFirewall }) {
  if (!canFirewall) {
    box.innerHTML = `<div class="card"><h3>${ic('shield')} Cloudflare firewall rules</h3><p class="muted">Firewall rules are only loaded for staff with the <b>Manage firewall rules</b> permission. Ask an owner if you need access.</p></div>`;
    return;
  }
  let zones = [], zoneId = null, rules = [];

  const zoneName = () => (zones.find((z) => z.id === zoneId) || {}).name || '';

  const drawRules = () => {
    box.innerHTML = `
      <div class="card">
        <h3>${ic('shield')} Cloudflare firewall rules</h3>
        <p class="small" style="margin-top:-4px">Custom WAF rules for <b>${esc(zoneName())}</b>, evaluated top to bottom. Rules here apply to the whole zone — be careful with <code>skip</code> and <code>block</code>.</p>
        ${zones.length ? `<div class="row" style="gap:8px;flex-wrap:wrap;margin:8px 0">
          ${zones.map((z) => `<button class="btn sm ${z.id === zoneId ? 'primary' : ''}" data-zone="${esc(z.id)}">${esc(z.name)}</button>`).join('')}
        </div>` : ''}
        <div id="fw-rules"></div>
      </div>
      <div class="card" id="fw-form-card" style="display:none;margin-top:14px"></div>`;

    $$('[data-zone]', box).forEach((b) => b.addEventListener('click', async () => {
      zoneId = b.dataset.zone;
      drawRules();
      await loadRules();
    }));
    if (zoneId) loadRules();
  };

  const loadRules = async () => {
    const det = $('#fw-rules', box);
    det.innerHTML = '<div class="muted small">Loading rules…</div>';
    try {
      const r = await api('GET', `/api/admin/infra/firewall/rules?zoneId=${encodeURIComponent(zoneId)}`);
      rules = r.rules || [];
      det.innerHTML = `
        <div style="margin-bottom:10px"><button class="btn primary sm" id="fw-add">Add rule</button></div>
        ${rules.length ? `<table><thead><tr><th>#</th><th>Status</th><th>Action</th><th>Description</th><th>Expression</th><th></th></tr></thead><tbody>
          ${rules.map((r, i) => `<tr>
            <td class="small muted">${i + 1}</td>
            <td>${r.enabled ? '<span class="badge green">on</span>' : '<span class="badge">off</span>'}</td>
            <td><span class="badge ${r.action === 'block' ? 'red' : r.action === 'log' ? '' : 'yellow'}">${esc(r.action)}</span></td>
            <td class="small">${esc(r.description || '—')}</td>
            <td class="small" style="word-break:break-all;font-family:monospace">${esc(r.expression)}</td>
            <td class="actions-cell" style="white-space:nowrap"><button class="btn sm" data-edit="${esc(r.id)}">Edit</button> <button class="btn sm danger" data-del="${esc(r.id)}">Delete</button></td>
          </tr>`).join('')}
        </tbody></table>` : '<p class="muted">No custom firewall rules in this zone.</p>'}`;

      $('#fw-add', det)?.addEventListener('click', () => fwForm(null));
      $$('[data-edit]', det).forEach((b) => b.addEventListener('click', () => fwForm(rules.find((r) => r.id === b.dataset.edit))));
      $$('[data-del]', det).forEach((b) => b.addEventListener('click', () => {
        const r = rules.find((x) => x.id === b.dataset.del);
        if (!confirm(`Delete firewall rule "${r.description || r.expression}" (${r.action})? Traffic matching it stops being filtered immediately.`)) return;
        attempt(async () => {
          await api('DELETE', `/api/admin/infra/firewall/rules/${b.dataset.del}?zoneId=${encodeURIComponent(zoneId)}`);
          toast('Rule deleted.');
          await loadRules();
        });
      }));
    } catch (e) {
      det.innerHTML = `<div class="warn-box">${esc(e.message)}</div>`;
    }
  };

  const ACTIONS = ['block', 'managed_challenge', 'js_challenge', 'challenge', 'log', 'skip'];
  const fwForm = (rec) => {
    const card = $('#fw-form-card', box);
    card.style.display = '';
    const isEdit = !!rec;
    card.innerHTML = `
      <h3>${isEdit ? 'Edit' : 'Add'} firewall rule</h3>
      <form id="fw-form" class="stack">
        <div class="grid2">
          <label class="field">Action
            <select name="action">${ACTIONS.map((a) => `<option value="${a}" ${rec && rec.action === a ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
          <label class="field">Description <input type="text" name="description" value="${rec ? esc(rec.description || '') : ''}" maxlength="255" placeholder="e.g. Block known bad scanners"></label>
        </div>
        <label class="field">Expression <span class="muted small">(Cloudflare rule language — e.g. <code>ip.src eq 1.2.3.4</code>, <code>ip.geoip.country eq "CN"</code>, <code>http.user_agent contains "bot"</code>)</span>
          <textarea name="expression" rows="3" maxlength="4096" required placeholder="ip.src eq 203.0.113.7">${rec ? esc(rec.expression) : ''}</textarea></label>
        <label class="check" style="align-items:center"><input type="checkbox" name="enabled" ${!rec || rec.enabled ? 'checked' : ''}> <span>Enabled</span></label>
        <div class="row"><button class="btn primary">${isEdit ? 'Save changes' : 'Create rule'}</button><button type="button" class="btn" id="fw-cancel">Cancel</button></div>
      </form>`;

    $('#fw-cancel', card).addEventListener('click', () => { card.style.display = 'none'; card.innerHTML = ''; });
    $('#fw-form', card).addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target.elements;
      const rule = { action: f.action.value, description: f.description.value.trim(), expression: f.expression.value.trim(), enabled: f.enabled.checked };
      attempt(async () => {
        if (isEdit) await api('PUT', `/api/admin/infra/firewall/rules/${rec.id}`, { zoneId, rule });
        else await api('POST', '/api/admin/infra/firewall/rules', { zoneId, rule });
        toast(isEdit ? 'Rule updated.' : 'Rule created.');
        card.style.display = 'none'; card.innerHTML = '';
        await loadRules();
      });
    });
  };

  try {
    const z = await api('GET', '/api/admin/infra/dns/zones');
    zones = z.zones || [];
  } catch (e) {
    box.innerHTML = `<div class="warn-box">${esc(e.message)}</div>`;
    return;
  }
  if (zones.length === 1) zoneId = zones[0].id;
  drawRules();
}

// ---------- Maintenance ----------

async function infraMaintenance(box, { canMaint }) {
  const KINDS = [['note', 'Note'], ['maintenance', 'Maintenance done'], ['update', 'Update applied'], ['planned', 'Planned / scheduled'], ['incident', 'Incident']];
  const load = async () => {
    const list = await api('GET', '/api/admin/infra/maintenance');
    box.innerHTML = `
      <div class="card">
        <h3>${ic('clock')} Infrastructure maintenance log</h3>
        ${canMaint ? `
        <form id="mnt-form" class="stack" style="margin-bottom:14px">
          <div class="grid2">
            <label class="field">Kind <select name="kind">${KINDS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
            <label class="field">Title <input type="text" name="title" maxlength="160" required placeholder="e.g. Windows updates + Docker restart"></label>
          </div>
          <label class="field">Details <textarea name="note" rows="2" maxlength="2000" placeholder="What was done, versions, anything worth remembering"></textarea></label>
          <label class="field" style="max-width:280px">Scheduled for (optional) <input type="datetime-local" name="when"></label>
          <div><button class="btn primary">Log it</button></div>
        </form>` : '<p class="hint">Read-only: logging maintenance needs the Record maintenance permission.</p>'}
        ${list.length ? list.map((m) => `
          <div style="padding:10px 0;border-top:1px solid var(--border)">
            <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap">
              <span class="badge">${esc(m.kind)}</span>
              <b>${esc(m.title)}</b>
              ${m.scheduledFor ? `<span class="small muted">scheduled ${new Date(m.scheduledFor).toLocaleString()}</span>` : ''}
              <span class="small muted" style="margin-left:auto">${new Date(m.at).toLocaleString()} · ${esc(m.by || '')}</span>
            </div>
            ${m.note ? `<p class="small muted" style="margin:4px 0 0;white-space:pre-wrap">${esc(m.note)}</p>` : ''}
          </div>`).join('') : '<p class="muted">Nothing logged yet.</p>'}
      </div>`;
    const f = $('#mnt-form', box);
    if (f) f.addEventListener('submit', (e) => {
      e.preventDefault();
      attempt(async () => {
        const el = f.elements;
        await api('POST', '/api/admin/infra/maintenance', {
          kind: el.kind.value, title: el.title.value.trim(), note: el.note.value.trim(),
          scheduledFor: el.when.value ? new Date(el.when.value).toISOString() : null,
        });
        toast('Logged.');
        await load();
      });
    });
  };
  await load();
}
