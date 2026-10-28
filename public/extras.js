'use strict';
// Team extras: activity feed, "I'm testing this" claims, backups, the Modrinth plugin browser and Discord notifications.
// Loaded before app.js; uses app.js/team.js helpers ($, esc, api, toast, attempt, state, openModal, can) at call time.

function timeAgo(t) {
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
}

// Relative time for "last seen"/"last login" style stamps: 'just now', '5 min ago', '3 h ago', '3 days ago', '2 months ago',
// up to 12 months, then the absolute date (spec §13). Returns '' for falsy/0 input — callers render 'Never' instead.
function relTime(t) {
  if (!t) return '';
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`;
  const m = Math.floor(d / 30);
  if (m <= 12) return `${m} month${m === 1 ? '' : 's'} ago`;
  return relTimeAbs(t);
}

// Absolute locale date for the >12-months fallback and for title tooltips (relTime callers show the exact value on hover).
function relTimeAbs(t) {
  return t ? new Date(t).toLocaleDateString() : '';
}

function fmtCount(n) {
  return n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(n);
}

// ---------- activity feed ----------

const ACTIVITY_ICON = { crash: '' + ic('crash') + '', deploy: '' + ic('puzzle') + '', start: '' + ic('play') + '', stop: '' + ic('stop') + '', claim: '' + ic('hand') + '', backup: '' + ic('save') + '', server: '' + ic('server') + '', people: '' + ic('user') + '' };

function activityItem(e, withServer = true) {
  return `<div class="act-item act-${esc(e.kind)}">
    <span class="act-icon">${ACTIVITY_ICON[e.kind] || '•'}</span>
    <div class="act-text"><b>${esc(e.who)}</b> ${esc(e.text)}${withServer && e.serverName ? ` <span class="muted">on</span> <a class="act-server" data-sid="${esc(e.serverId)}">${esc(e.serverName)}</a>` : ''}
      <div class="small muted" title="${esc(new Date(e.t).toLocaleString())}">${timeAgo(e.t)}</div></div>
  </div>`;
}

async function openActivity() {
  state.unseenActivity = 0;
  renderActivityLink();
  const { root, close } = openModal(`
    <h2>Activity</h2>
    <p class="hint" style="margin-top:-6px">What everyone has been doing: starts, stops, deploys, crashes, backups and more.</p>
    <div class="row" style="margin-bottom:10px">
      <select id="act-filter" style="max-width:220px">
        <option value="">Everything</option>
        ${Object.entries({ crash: 'Crashes', deploy: 'Deploys & plugin installs', start: 'Starts', stop: 'Stops', claim: 'Testing sessions', backup: 'Backups', server: 'Servers created / deleted', people: 'People' })
          .map(([k, v]) => `<option value="${k}">${v}</option>`)
          .join('')}
      </select>
    </div>
    <div id="act-list" class="act-list muted">Loading...</div>
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`);
  let events = [];
  const draw = () => {
    const f = $('#act-filter', root).value;
    const list = events.filter((e) => !f || e.kind === f);
    $('#act-list', root).innerHTML = list.length ? list.map((e) => activityItem(e)).join('') : '<div class="muted">Nothing here yet.</div>';
    $$('.act-server', root).forEach((a) =>
      a.addEventListener('click', () => {
        if (!state.servers.has(a.dataset.sid)) return toast('That server no longer exists.', 'error');
        const s = state.servers.get(a.dataset.sid);
        close();
        if (isTeam()) setSpace(s.space === 'solo' ? 'solo' : 'team');
        select(a.dataset.sid);
      }),
    );
  };
  $('#act-filter', root).addEventListener('change', draw);
  state.activityRefresh = (e) => {
    if (!document.body.contains(root.firstChild)) return (state.activityRefresh = null);
    events.unshift(e);
    draw();
  };
  try {
    events = await api('GET', '/api/activity?limit=300');
    draw();
  } catch (e) {
    $('#act-list', root).textContent = e.message;
  }
}

function renderActivityLink() {
  const el = $('#activity-link');
  if (!el) return;
  el.innerHTML = `${ic('activity')} Activity${state.unseenActivity ? ` <span class="count">${state.unseenActivity}</span>` : ''}`;
}

/** Live activity event from the server (SSE). */
function onActivity(e) {
  const mine = state.me?.user && e.who === state.me.user.username;
  if (!mine) {
    state.unseenActivity = (state.unseenActivity || 0) + 1;
    renderActivityLink();
  }
  if (state.activityRefresh) state.activityRefresh(e);
  if (e.kind === 'crash') toast(`${e.serverName || 'A server'} crashed. Check its console.`, 'error');
  else if (!mine && ['deploy', 'claim'].includes(e.kind) && e.serverId === state.selected) toast(`${e.who} ${e.text}`);
}

// ---------- backups ----------

/** Download the world as a zip, or upload a world zip (from single player, another host, or a backup). */
function worldCardHtml(s) {
  if (s.kind === 'proxy') return '';
  const edit = can('files', s);
  return `<div class="card stack" id="world-card">
    <h3>${ic('globe')} World</h3>
    <p class="hint" style="margin:0">Download the world to keep a copy on your computer, or upload one from single player or another host (a .zip of the world folder).</p>
    <div class="row" style="flex-wrap:wrap">
      ${edit ? `<a class="btn" href="/api/servers/${esc(s.id)}/world.zip" download>${ic('download')} Download world (.zip)</a>
        <label class="btn">${ic('upload')} Upload a world<input type="file" id="world-file" accept=".zip,application/zip" hidden></label>` : `<div class="readonly-note">${ic('lock')} Your access doesn't include the world files.</div>`}
    </div>
    <div class="small muted" id="world-status">${s.pid ? 'Uploading needs the server stopped. Downloading works while it runs (it saves first).' : 'Uploading replaces the current world. The current one is backed up first.'}</div>
  </div>`;
}

function bindWorldCard(s) {
  const input = $('#world-file');
  if (!input) return;
  input.addEventListener('change', () => {
    const f = input.files[0];
    if (!f) return;
    if (!/\.zip$/i.test(f.name)) return toast('Pick a .zip file.', 'error');
    if (!confirm(`Replace this server's world with ${f.name}? The current world is backed up first.`)) return;
    const status = $('#world-status');
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/servers/${s.id}/world`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) status.textContent = `Uploading... ${Math.round((e.loaded / e.total) * 100)}% (${fmtSize(e.loaded)} of ${fmtSize(e.total)})`;
    };
    xhr.onload = () => {
      let r = {};
      try {
        r = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) {
        status.textContent = 'World uploaded. Start the server to play it.';
        toast(`World uploaded${r.backedUp ? ' (the old one is in Backups)' : ''}. Start the server to play it.`);
        if (typeof renderBackups === 'function') renderBackups($('#tab-body'));
      } else {
        status.textContent = r.error || `Upload failed (${xhr.status}).`;
        toast(r.error || 'Upload failed.', 'error');
      }
      input.value = '';
    };
    xhr.onerror = () => toast('Upload failed: connection lost.', 'error');
    xhr.send(f);
  });
}

async function renderBackups(body) {
  const s = current();
  const canMake = can('control', s);
  const canRestore = can('manage', s);
  body.innerHTML = `
    ${worldCardHtml(s)}
    <div class="card stack">
      <h3>Make a backup</h3>
      <p class="hint" style="margin:0">Saves a copy of the world${s.kind === 'proxy' ? '' : 's (overworld, nether and end)'} and the <code>${esc(s.pluginDir)}/</code> folder, including plugin configs and data.
      Works while the server is running: the world is saved first.</p>
      ${
        canMake
          ? `<form id="bk-form" class="row">
              <input type="text" id="bk-label" maxlength="80" placeholder="Name (optional), e.g. before testing the new economy">
              <button class="btn primary" id="bk-make">${ic('save')} Back up now</button>
            </form>`
          : '<div class="readonly-note">' + ic('lock') + ' Your role can\'t make backups.</div>'
      }
      ${can('settings', s) ? `<label class="field" style="max-width:360px">Automatic backups
        <select id="bk-auto">
          ${[['off', 'Off'], ['6h', 'Every 6 hours'], ['12h', 'Every 12 hours'], ['daily', 'Once a day']]
            .map(([v, l]) => `<option value="${v}" ${s.autoBackup === v ? 'selected' : ''}>${l}</option>`)
            .join('')}
        </select>
        <span class="muted small" style="font-weight:400">${
          s.space === 'customer'
            ? 'The newest 3 automatic backups are kept, and up to 5 you make yourself.'
            : 'The newest 7 automatic backups are kept. Backups you make yourself are kept until you delete them.'
        }</span>
      </label>` : ''}
    </div>
    <div class="card">
      <h3 style="margin-bottom:8px">Backups</h3>
      <div id="bk-list" class="muted">Loading...</div>
    </div>`;
  bindWorldCard(s);

  const load = async () => {
    const list = await api('GET', `/api/servers/${s.id}/backups`);
    const el = $('#bk-list', body);
    if (!el) return;
    el.innerHTML = list.length
      ? `<table><thead><tr><th>Backup</th><th>Made</th><th>Size</th><th></th></tr></thead><tbody>${list
          .map(
            (b) => `<tr>
              <td><b>${esc(b.label)}</b>${b.automatic ? ' <span class="badge">auto</span>' : ''}<div class="small muted">${esc(b.version)} · by ${esc(b.by)}</div></td>
              <td title="${esc(new Date(b.createdAt).toLocaleString())}">${timeAgo(b.createdAt)}</td>
              <td>${fmtSize(b.size)}</td>
              <td class="actions-cell">${can('files', s) ? `<button class="btn sm" data-bverify="${esc(b.id)}">Verify</button> ` : ''}${
                can('files', s) ? `<a class="btn sm" href="/api/servers/${s.id}/backups/${esc(b.id)}/download" title="Download this backup as a zip">${ic('download')} Zip</a> ` : ''
              }${
                canRestore
                  ? `<button class="btn sm" data-restore="${esc(b.id)}">Restore</button> <button class="btn sm" data-restore-new="${esc(b.id)}" title="Copy this backup into a brand-new server — nothing on this one changes">To new server</button> <button class="btn sm danger" data-bdel="${esc(b.id)}">Delete</button>`
                  : ''
              }${can('files', s) ? ` <button class="btn sm" data-browse="${esc(b.id)}" title="Restore just one file or folder">Browse</button>` : ''}</td></tr>`,
          )
          .join('')}</tbody></table>`
      : 'No backups yet.';
    el.querySelectorAll('[data-bverify]').forEach((b) => b.addEventListener('click', () => {
      b.disabled = true;
      b.textContent = 'Checking…';
      attempt(async () => {
        const result = await api('POST', '/api/servers/' + s.id + '/backups/' + b.dataset.bverify + '/verify');
        if (result.status === 'verified') toast('Backup integrity check passed.');
        else toast(result.message || 'This backup could not be verified.', 'error');
        load();
      }).finally(() => { b.disabled = false; b.textContent = 'Verify'; });
    }));
    $('[data-browse]', el).forEach((b) => b.addEventListener('click', () => openBackupBrowser(s, list.find((x) => x.id === b.dataset.browse))));
    $$('[data-restore]', el).forEach((b) =>
      b.addEventListener('click', () => {
        const cur = current();
        if (cur.pid) return toast('Stop the server first, then restore.', 'error');
        if (!confirm('Replace the current world and plugins folder with this backup?\n\nAnything changed since the backup is lost. Tip: make a backup of the current state first.')) return;
        attempt(async () => {
          await api('POST', `/api/servers/${s.id}/backups/${b.dataset.restore}/restore`);
          toast('Backup restored. Start the server to use it.');
        });
      }),
    );
    $$('[data-restore-new]', el).forEach((b) =>
      b.addEventListener('click', () => {
        const name = prompt('Name for the new server:', `${current().name} restored`);
        if (name === null) return;
        const s = current();
        attempt(async () => {
          const body = { name };
          if (s.isCustomer) {
            const plan = prompt('Plan (subscription) id for the new server — find it in Billing:');
            if (!plan) return;
            body.subscriptionId = plan.trim();
          }
          const created = await api('POST', `/api/servers/${s.id}/backups/${b.dataset.restoreNew}/restore-to-new`, body);
          toast(`Created "${created.name}" with the backup restored. Open it from the server list.`);
        });
      }),
    );
    $$('[data-bdel]', el).forEach((b) =>
      b.addEventListener('click', () => {
        if (!confirm('Delete this backup permanently?')) return;
        attempt(async () => {
          await api('DELETE', `/api/servers/${s.id}/backups/${b.dataset.bdel}`);
          load();
        });
      }),
    );
  };

  if ($('#bk-form', body)) {
    $('#bk-form', body).addEventListener('submit', (e) => {
      e.preventDefault();
      const btn = $('#bk-make', body);
      btn.disabled = true;
      btn.textContent = 'Backing up...';
      api('POST', `/api/servers/${s.id}/backups`, { label: $('#bk-label', body).value })
        .then((b) => {
          toast(`Backup made (${fmtSize(b.size)})`);
          $('#bk-label', body).value = '';
          return load();
        })
        .catch((err) => toast(err.message, 'error'))
        .finally(() => {
          btn.disabled = false;
          btn.textContent = 'Back up now';
        });
    });
  }
  if ($('#bk-auto', body)) {
    $('#bk-auto', body).addEventListener('change', (e) =>
      attempt(async () => {
        await api('PATCH', `/api/servers/${s.id}`, { autoBackup: e.target.value });
        toast(e.target.value === 'off' ? 'Automatic backups turned off' : 'Automatic backups turned on');
      }),
    );
  }
  load().catch((e) => {
    const el = $('#bk-list', body);
    if (el) el.textContent = e.message;
  });
}

// ---------- plugin / mod browser (Modrinth) ----------

function openPluginBrowser(s) {
  const what = s.pluginDir === 'mods' ? 'mods' : 'plugins';
  const { root } = openModal(`
    <h2>Browse ${what}</h2>
    <p class="hint" style="margin-top:-6px">From <a href="https://modrinth.com" target="_blank" rel="noopener">Modrinth</a>, showing only ${what} that work on
      <b>${esc(s.typeLabel)} ${esc(s.version)}</b>. Installing downloads the newest matching version into <code>${esc(s.pluginDir)}/</code>.</p>
    <form id="mr-form" class="row" style="margin-bottom:10px">
      <input type="search" id="mr-q" placeholder="Search, e.g. LuckPerms, WorldEdit, Vault..." autofocus>
      <button class="btn primary">Search</button>
    </form>
    <div id="mr-results" class="mr-results muted">Loading popular ${what}...</div>
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`);
  root.querySelector('.modal').classList.add('wide');
  const search = async () => {
    const out = $('#mr-results', root);
    out.innerHTML = 'Searching...';
    try {
      const hits = await api('GET', `/api/servers/${s.id}/modrinth/search?q=${encodeURIComponent($('#mr-q', root).value.trim())}`);
      out.classList.remove('muted');
      out.innerHTML = hits.length
        ? hits
            .map(
              (h) => `<div class="mr-item">
                ${h.icon ? `<img src="${esc(h.icon)}" alt="" loading="lazy">` : '<div class="mr-noicon">' + ic('puzzle') + '</div>'}
                <div class="mr-body">
                  <div><a href="${esc(h.url)}" target="_blank" rel="noopener"><b>${esc(h.title)}</b></a> <span class="muted small">by ${esc(h.author)} · ${ic('download')} ${fmtCount(h.downloads)}</span></div>
                  <div class="small muted">${esc(h.description)}</div>
                </div>
                <button class="btn sm primary" data-install="${esc(h.id)}" data-title="${esc(h.title)}">Install</button>
              </div>`,
            )
            .join('')
        : `<div class="muted">No ${what} found for this version.</div>`;
      $$('[data-install]', out).forEach((b) =>
        b.addEventListener('click', () => {
          b.disabled = true;
          b.textContent = 'Installing...';
          api('POST', `/api/servers/${s.id}/modrinth/install`, { project: b.dataset.install, title: b.dataset.title })
            .then((r) => {
              b.textContent = '✓ Installed';
              toast(`Installed ${r.file}${current()?.pid ? '. Restart the server to load it.' : ''}`);
              if (state.tab === 'plugins') loadPlugins();
            })
            .catch((err) => {
              toast(err.message, 'error');
              b.disabled = false;
              b.textContent = 'Install';
            });
        }),
      );
    } catch (e) {
      out.textContent = e.message;
    }
  };
  $('#mr-form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    search();
  });
  search();
}

// ---------- Discord notifications (Team panel) ----------

async function renderNotifications(root) {
  const el = $('#notify-body', root);
  const st = await api('GET', '/api/team/notifications');
  el.classList.remove('muted');
  el.innerHTML = `
    <p class="hint" style="margin:0">Posts to a private channel in your Discord when something happens, so admins notice new customers, payments and crashes.
      To get a link: Discord → channel settings (${ic('gear')}) → Integrations → Webhooks → New Webhook → Copy Webhook URL.</p>
    ${st.lastError ? `<div class="warn-box" style="margin:10px 0"><b>Discord stopped accepting these.</b>
      <div style="margin-top:4px">${esc(st.lastError)}</div>
      ${st.discordConnected ? '' : '<div style="margin-top:4px">Notifications are off until a new link is saved.</div>'}</div>` : ''}
    <div class="row">
      <input type="password" id="dc-url" placeholder="${st.discordConnected ? 'Connected. Paste a new link to change it' : 'https://discord.com/api/webhooks/...'}" autocomplete="off">
      <button class="btn primary" id="dc-save">Save</button>
      ${st.discordConnected ? '<button class="btn" id="dc-test">Send test</button><button class="btn danger" id="dc-off">Disconnect</button>' : ''}
    </div>
    <div class="notify-kinds">${Object.entries(st.available)
      .map(([k, label]) => `<label class="check"><input type="checkbox" data-kind="${k}" ${st.kinds[k] ? 'checked' : ''}> ${esc(label)}</label>`)
      .join('')}</div>`;
  const redraw = () => renderNotifications(root).catch((e) => toast(e.message, 'error'));
  $('#dc-save', el).addEventListener('click', () =>
    attempt(async () => {
      const url = $('#dc-url', el).value.trim();
      if (!url) return toast('Paste the webhook link first.', 'error');
      await api('PUT', '/api/team/notifications', { discordWebhook: url });
      toast('Discord connected');
      redraw();
    }),
  );
  if ($('#dc-test', el))
    $('#dc-test', el).addEventListener('click', () =>
      attempt(async () => {
        await api('POST', '/api/team/notifications/test');
        toast('Test message sent. Check your Discord channel.');
      }),
    );
  if ($('#dc-off', el))
    $('#dc-off', el).addEventListener('click', () =>
      attempt(async () => {
        await api('PUT', '/api/team/notifications', { discordWebhook: '' });
        toast('Discord disconnected');
        redraw();
      }),
    );
  $$('[data-kind]', el).forEach((c) =>
    c.addEventListener('change', () => attempt(() => api('PUT', '/api/team/notifications', { kinds: { [c.dataset.kind]: c.checked } }))),
  );
}

// ---------- modpack browser (Modrinth: Fabric, Forge, NeoForge) ----------

async function openModpacks() {
  if (state.me && state.me.staging) return toast("This is the staging site: servers and plans open at launch. Everything else works, so look around!");
  const b = await api('GET', '/api/billing').catch((e) => (toast(e.message, 'error'), null));
  if (!b) return;
  const plans = b.subscriptions.filter((x) => x.usable && planHasRoom(x));
  if (!plans.length) return openPlans();
  const sources = await api('GET', '/api/modpacks/sources').catch(() => ({ curseforge: false }));
  let source = 'modrinth';
  const { root, close } = openModal(`
    <h2>${ic('box')} Install a modpack</h2>
    <p class="hint" style="margin-top:-8px">Fabric, Forge and NeoForge modpacks. Tree Host sets up the right Minecraft version and loader and installs every mod for you.</p>
    ${sources.curseforge ? '<div class="seg" id="mp-source" style="margin-bottom:10px"><button type="button" class="on" data-source="modrinth">Modrinth</button><button type="button" data-source="curseforge">CurseForge</button></div>' : ''}
    <input type="search" id="mp-q" placeholder="Search modpacks, e.g. Fabulously Optimized, Cobblemon, Better MC..." autocomplete="off">
    <div id="mp-results" class="stack" style="gap:8px;margin-top:10px"><div class="muted">Loading popular modpacks...</div></div>
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`);
  const box = $('#mp-results', root);
  let latestSearch = 0;
  const search = async () => {
    const input = $('#mp-q', root);
    if (!input) return; // the dialog closed before the delayed search ran
    const q = input.value.trim();
    // An older search can answer after a newer one, or after the source changes: only the newest may show.
    const thisSearch = ++latestSearch;
    const from = source;
    const hits = await api('GET', `/api/modpacks/search?source=${from}&q=${encodeURIComponent(q)}`).catch((e) => {
      if (thisSearch === latestSearch) box.innerHTML = `<div class="warn-box">${esc(e.message)}</div>`;
      return null;
    });
    if (!hits || thisSearch !== latestSearch) return;
    box.innerHTML = hits.length
      ? hits.map((h) => `<div class="mp-hit">
          ${h.icon ? `<img src="${esc(h.icon)}" alt="" loading="lazy">` : `<div class="mr-noicon">${ic('box')}</div>`}
          <div class="mp-info"><b>${esc(h.title)}</b> <span class="muted small">by ${esc(h.author)} · ${ic('download')} ${fmtCount(h.downloads)}${h.gameVersions.length ? ` · ${esc(h.gameVersions.join(', '))}` : ''}</span>
            <div class="small muted">${esc(h.description)}</div></div>
          <button class="btn sm primary" data-pick="${esc(h.id)}" data-title="${esc(h.title)}">Choose</button>
        </div>`).join('')
      : '<p class="muted">No modpacks found.</p>';
    $$('[data-pick]', box).forEach((btn) => btn.addEventListener('click', () => {
      close();
      pickModpackVersion(btn.dataset.pick, btn.dataset.title, plans, from);
    }));
  };
  $$('#mp-source button', root).forEach((btn) => btn.addEventListener('click', () => {
    source = btn.dataset.source;
    $$('#mp-source button', root).forEach((x) => x.classList.toggle("on", x === btn));
    $('#mp-q', root).placeholder = source === 'curseforge' ? 'Search CurseForge, or paste a Project ID' : 'Search modpacks, e.g. Fabulously Optimized, Cobblemon, Better MC...';
    box.innerHTML = '<div class="muted">Loading...</div>';
    search();
  }));
  let t;
  $('#mp-q', root).addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(search, 300);
  });
  search();
}

// ---------- move a server here: upload a zip, confirm what was found, and it becomes a server ----------

const MOVE_HOSTS = [
  ['aternos', 'Aternos', 'Open your server on Aternos and go to Worlds.\nDownload your world as a zip.\nAternos only gives you the world, so you\'ll choose the server type next.'],
  ['minehut', 'Minehut', 'Stop your server and open its files or world page.\nDownload what it offers.\nIf you get more than one file, put them in one zip.'],
  ['apex', 'Apex Hosting', 'Stop your server and open the file manager in your panel.\nSelect everything and compress it to a zip, or download it over FTP and zip it yourself.\nDownload the zip.'],
  ['shockbyte', 'Shockbyte', 'Stop your server and open the file manager in your panel.\nSelect everything and compress it to a zip, or download it over FTP and zip it yourself.\nDownload the zip.'],
  ['bisect', 'BisectHosting', 'Stop your server and open the file manager in your panel.\nSelect everything and compress it to a zip, or download it over FTP and zip it yourself.\nDownload the zip.'],
  ['pc', 'My own PC', 'Stop your server.\nOpen the folder your server runs from and zip everything in it.\nA world from single player works too: zip that world\'s folder.'],
  ['other', 'Somewhere else', 'Stop your server.\nGet all of its files in one zip, using its file manager or FTP.\nYou can also zip just the world.'],
];

function openMoveServer(plans) {
  const { root, close } = openModal(`
    <h2>${ic('upload')} Move my server here</h2>
    <p class="hint" style="margin-top:-8px">Upload one zip from your old host. Tree Host works out what it is and shows you before anything is made. Your old server isn't touched.</p>
    <form id="mv-form" class="stack">
      <label class="field">Where is it now? <select name="host">${MOVE_HOSTS.map(([id, label]) => `<option value="${esc(id)}">${esc(label)}</option>`).join('')}</select></label>
      <ol class="small muted" id="mv-howto" style="margin:0;padding-left:20px"></ol>
      <label class="field">Plan <select name="plan">${plans.map((x) => `<option value="${esc(x.id)}">${esc(x.planName)}: ${fmtMem(x.ramMb)}, ${x.diskGb} GB disk</option>`).join('')}</select></label>
      <label class="field">Your zip <input type="file" name="zip" accept=".zip,application/zip" required></label>
      <div class="small muted" id="mv-status" role="status"></div>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" id="mv-go">${ic('upload')} Upload and check</button></div>
    </form>`);
  const form = $('#mv-form', root);
  const howTo = () => {
    const host = MOVE_HOSTS.find(([id]) => id === form.host.value);
    $('#mv-howto', root).innerHTML = host[2].split('\n').map((l) => `<li>${esc(l)}</li>`).join('');
  };
  form.host.addEventListener('change', howTo);
  howTo();
  let xhr = null;
  // Closing the window stops an upload that's still going.
  const watch = new MutationObserver(() => {
    if (!document.body.contains(form)) {
      watch.disconnect();
      if (xhr) xhr.abort();
    }
  });
  watch.observe(document.body, { childList: true, subtree: true });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const file = form.zip.files[0];
    const status = $('#mv-status', root);
    if (!file) return;
    if (!/\.zip$/i.test(file.name)) return toast('Pick a .zip file.', 'error');
    const go = $('#mv-go', root);
    go.disabled = true;
    xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/servers/import/inspect?subscriptionId=${encodeURIComponent(form.plan.value)}`);
    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable) return;
      status.textContent = ev.loaded < ev.total ? `Uploading... ${Math.round((ev.loaded / ev.total) * 100)}% (${fmtSize(ev.loaded)} of ${fmtSize(ev.total)})` : 'Uploaded. Checking your server, and big zips can take a while...';
    };
    const failed = (message) => {
      xhr = null;
      go.disabled = false;
      status.textContent = message;
      toast(message, 'error');
    };
    xhr.onload = () => {
      let r = {};
      try {
        r = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status < 200 || xhr.status >= 300) return failed(r.error || `Upload failed (${xhr.status}).`);
      xhr = null;
      watch.disconnect();
      close();
      confirmMoveServer(r, { host: form.host.value, file: file.name });
    };
    xhr.onerror = () => failed('Upload failed: the connection was lost. Try again.');
    status.textContent = 'Uploading...';
    xhr.send(file);
  });
}

/** One sentence: "Paper 1.21.4, 3 worlds (2.1 GB), 23 plugins, whitelist on". */
function moveSummary(d, typeLabel) {
  const bytes = d.worldSizes.reduce((n, w) => n + w.bytes, 0);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  return [
    [typeLabel, d.version].filter(Boolean).join(' '),
    d.worlds.length ? `${plural(d.worlds.length, 'world')} (${fmtSize(bytes)})` : 'no world',
    d.plugins ? plural(d.plugins, 'plugin') : '',
    d.mods ? plural(d.mods, 'mod') : '',
    d.whitelist ? 'whitelist on' : '',
  ].filter(Boolean).join(', ');
}

function confirmMoveServer({ token, detected: d }, { host, file }) {
  const defaultType = d.type === 'bukkit' ? 'paper' : d.type;
  const types = state.types.filter((t) => t.id !== 'custom');
  const known = state.typeMap.get(defaultType);
  const { root, close } = openModal(`
    <h2>${ic('upload')} Is this your server?</h2>
    <p style="margin:-6px 0 12px"><b id="mv-found">${esc(moveSummary(d, known ? known.label : 'Unknown server'))}</b><br><span class="small muted">From ${esc(file)}, ${fmtSize(d.bytes)} unpacked</span></p>
    ${d.warnings.length ? `<div class="warn-box" id="mv-warn" style="margin-bottom:10px">${d.warnings.map((w) => `<div>${esc(w)}</div>`).join('')}</div>` : ''}
    ${d.disabled.length ? `<div class="warn-box" id="mv-bad" style="margin-bottom:10px"><b>These contain code from known Minecraft malware, so they'll be disabled:</b> ${d.disabled.map((x) => esc(x.file)).join(', ')}</div>` : ''}
    <form id="mv-confirm" class="stack">
      <div class="grid2">
        <label class="field">Server type <select name="type" required>
          ${known ? '' : '<option value="" selected disabled>Choose...</option>'}
          ${types.map((t) => `<option value="${esc(t.id)}" ${t.id === defaultType ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
        </select></label>
        <label class="field">Minecraft version <select name="version" required><option value="">Loading...</option></select></label>
      </div>
      <label class="field">Server name <input type="text" name="name" maxlength="40" required value="${esc(`My ${known ? known.label : 'moved'} server`).slice(0, 40)}"></label>
      <p class="small muted" style="margin:0">Your worlds, plugins or mods, and settings come across. Tree Host installs a clean server, drops old start scripts and logs, sets its own port, and takes a backup when it's done.</p>
      <label class="check"><input type="checkbox" name="eula" required> <span>I agree to the <a href="https://aka.ms/MinecraftEULA" target="_blank" rel="noopener">Minecraft EULA</a></span></label>
      <div class="modal-actions"><button type="button" class="btn" id="mv-cancel">Cancel</button><button class="btn primary" id="mv-make">Make my server</button></div>
    </form>`);
  const form = $('#mv-confirm', root);
  const discard = () => api('DELETE', `/api/servers/import/${token}`).catch(() => {});
  $('#mv-cancel', root).addEventListener('click', () => {
    discard();
    close();
  });
  const loadVersions = async () => {
    const type = form.type.value;
    const select = form.version;
    if (!type) {
      select.innerHTML = '<option value="">Choose a type first</option>';
      return;
    }
    select.innerHTML = '<option value="">Loading...</option>';
    const list = await api('GET', `/api/types/${encodeURIComponent(type)}/versions`).catch(() => []);
    if (form.type.value !== type) return; // they changed it again while this loaded
    const ids = (list || []).filter((v) => !v.pre || v.id === d.version).map((v) => v.id);
    if (d.version && !ids.includes(d.version)) ids.unshift(d.version);
    select.innerHTML = `${d.version ? '' : '<option value="" selected disabled>Choose...</option>'}${ids.map((id) => `<option value="${esc(id)}" ${id === d.version ? 'selected' : ''}>${esc(id)}</option>`).join('')}`;
  };
  form.type.addEventListener('change', loadVersions);
  loadVersions();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    attempt(async () => {
      const go = $('#mv-make', root);
      go.disabled = true;
      go.textContent = 'Making your server...';
      try {
        const s = await api('POST', `/api/servers/import/${token}/confirm`, { type: form.type.value, version: form.version.value, name: form.name.value, host, eula: form.eula.checked });
        close();
        toast(`Moving ${s.name}: watch the console, and it'll tell you when it's ready.`);
        state.servers.set(s.id, s);
        state.tab = 'console';
        select(s.id);
      } finally {
        if (document.body.contains(go)) {
          go.disabled = false;
          go.textContent = 'Make my server';
        }
      }
    });
  });
}

async function pickModpackVersion(projectId, title, plans, source = 'modrinth') {
  const versions = await api('GET', `/api/modpacks/${encodeURIComponent(projectId)}/versions?source=${source}`).catch((e) => (toast(e.message, 'error'), null));
  if (!versions) return;
  if (!versions.length) return toast(`${title} has no versions Tree Host can install.`, 'error');
  const { root, close } = openModal(`
    <h2>${ic('box')} ${esc(title)}</h2>
    <form id="mp-form" class="stack">
      <div class="grid2">
        <label class="field">Version <select name="version">${versions.map((v) => `<option value="${esc(v.id)}">${esc(v.number)} (${esc(v.loader)}, Minecraft ${esc(v.gameVersions.join(', '))})${v.type !== 'release' ? ` · ${esc(v.type)}` : ''}</option>`).join('')}</select></label>
        <label class="field">Server name <input type="text" name="name" maxlength="40" value="${esc(title).slice(0, 40)}"></label>
      </div>
      <label class="field">Plan <select name="plan">${plans.map((x) => `<option value="${esc(x.id)}" data-ram="${x.ramMb}">${esc(x.planName)}: ${fmtMem(x.ramMb)}${x.serverCount ? ` · ${x.serverCount} server${x.serverCount === 1 ? '' : 's'} already` : ''}</option>`).join('')}</select></label>
      <div class="warn-box hidden" id="mp-ram">Modpacks usually need at least 4 GB of memory. This plan may be too small.</div>
      <label class="check"><input type="checkbox" name="eula" required> <span>I agree to the <a href="https://aka.ms/MinecraftEULA" target="_blank" rel="noopener">Minecraft EULA</a></span></label>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" id="mp-go">${ic('download')} Install modpack</button></div>
    </form>`);
  const form = $('#mp-form', root);
  const ramCheck = () => $('#mp-ram', root).classList.toggle('hidden', Number(form.plan.selectedOptions[0].dataset.ram) >= 4096);
  form.plan.addEventListener('change', ramCheck);
  ramCheck();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    attempt(async () => {
      const go = $('#mp-go', root);
      go.disabled = true;
      go.textContent = 'Reading the modpack...';
      try {
        const s = await api('POST', '/api/servers', { modpack: { source, modId: projectId, versionId: form.version.value }, name: form.name.value, subscriptionId: form.plan.value, eula: form.eula.checked, onlineMode: true });
        close();
        toast(`Creating ${s.name}: the mods download in the background (watch the console).`);
        state.servers.set(s.id, s);
        state.tab = 'console';
        select(s.id);
      } finally {
        if (document.body.contains(go)) {
          go.disabled = false;
          go.innerHTML = `${ic('download')} Install modpack`;
        }
      }
    });
  });
}
