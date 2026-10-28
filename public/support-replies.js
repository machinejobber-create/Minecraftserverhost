'use strict';

// Shared support reply picker. Reply content lives in /data/support-replies.json.
(() => {
  const pinKey = 'treehost:support-reply-pins:v1';
  const recentKey = 'treehost:support-reply-recent:v1';
  let libraryPromise;
  let active = null;
  let drawer;
  const escReply = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pinsGet = () => { try { const v = JSON.parse(localStorage.getItem(pinKey) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const pinsSet = (v) => { try { localStorage.setItem(pinKey, JSON.stringify(v)); } catch {} };
  const recentGet = () => { try { const v = JSON.parse(localStorage.getItem(recentKey) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const recentSet = (v) => { try { localStorage.setItem(recentKey, JSON.stringify(v.slice(0, 8))); } catch {} };
  const loadLibrary = () => {
    if (!libraryPromise) libraryPromise = fetch('/data/support-replies.json', { credentials: 'same-origin' })
      .then((r) => { if (!r.ok) throw new Error('Could not load the support reply library.'); return r.json(); })
      .then((d) => {
        if (!d || !Array.isArray(d.replies)) throw new Error('The support reply library is not in the expected format.');
        return d.replies.filter((x) => x && typeof x.id === 'string' && typeof x.title === 'string' && typeof x.message === 'string' && typeof x.category === 'string');
      })
      .catch((e) => { libraryPromise = null; throw e; });
    return libraryPromise;
  };
  const personalize = (message, context) => {
    const values = {
      name: context.name || 'there',
      email: context.email || '',
      username: context.username || context.name || '',
      server: context.server || '',
      serverAddress: context.serverAddress || '',
      plan: context.plan || '',
      creatorCode: context.creatorCode || '',
      ticket: context.ticket || ''
    };
    return String(message).replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (whole, key) =>
      Object.prototype.hasOwnProperty.call(values, key) && values[key] !== '' ? String(values[key]) : whole);
  };
  const ensureDrawer = () => {
    if (drawer) return drawer;
    drawer = document.createElement('div');
    drawer.className = 'support-reply-overlay hidden';
    drawer.innerHTML = '<div class="support-reply-backdrop" data-reply-close></div><aside class="support-reply-drawer" role="dialog" aria-modal="true" aria-label="Quick replies"><header class="support-reply-head"><div><b>Quick replies</b><div class="small muted" data-reply-summary>Loading saved responses…</div></div><button type="button" class="btn sm" data-reply-close aria-label="Close quick replies">✕</button></header><div class="support-reply-tools"><input type="search" data-reply-search placeholder="Search by topic or phrase…" aria-label="Search replies"><select data-reply-category aria-label="Filter by category"><option value="">All categories</option></select><div class="support-reply-toggles"><label class="support-reply-pinned"><input type="checkbox" data-reply-pinned> Pinned</label><label class="support-reply-pinned"><input type="checkbox" data-reply-recent> Recently used</label></div></div><div class="support-reply-hint small muted">Choose a response to add it to your draft. Personalization is filled in when available. Always review before sending.</div><div class="support-reply-results" data-reply-results aria-live="polite"></div></aside>';
    document.body.append(drawer);
    drawer.addEventListener('click', (event) => {
      const close = event.target.closest('[data-reply-close]');
      if (close) { closeDrawer(); return; }
      const pin = event.target.closest('[data-reply-pin]');
      if (pin) { togglePin(pin.dataset.replyPin); renderResults(); return; }
      const insert = event.target.closest('[data-reply-insert]');
      if (insert) { insertReply(insert.dataset.replyInsert); return; }
    });
    drawer.querySelector('[data-reply-search]').addEventListener('input', renderResults);
    drawer.querySelector('[data-reply-category]').addEventListener('change', renderResults);
    drawer.querySelector('[data-reply-pinned]').addEventListener('change', () => { if (drawer.querySelector('[data-reply-pinned]').checked) drawer.querySelector('[data-reply-recent]').checked = false; renderResults(); });
    drawer.querySelector('[data-reply-recent]').addEventListener('change', () => { if (drawer.querySelector('[data-reply-recent]').checked) drawer.querySelector('[data-reply-pinned]').checked = false; renderResults(); });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && drawer && !drawer.classList.contains('hidden')) closeDrawer(); });
    return drawer;
  };
  const togglePin = (id) => {
    const pins = pinsGet();
    pinsSet(pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id]);
  };
  const closeDrawer = () => {
    if (!drawer) return;
    drawer.classList.add('hidden');
    active = null;
  };
  const renderResults = () => {
    if (!drawer || !active) return;
    const search = drawer.querySelector('[data-reply-search]').value.trim().toLowerCase();
    const category = drawer.querySelector('[data-reply-category]').value;
    const pinnedOnly = drawer.querySelector('[data-reply-pinned]').checked;
    const recentOnly = drawer.querySelector('[data-reply-recent]').checked;
    const pins = pinsGet(), recent = recentGet();
    const filtered = active.replies.filter((r) => {
      if (category && r.category !== category) return false;
      if (pinnedOnly && !pins.includes(r.id)) return false;
      if (recentOnly && !recent.includes(r.id)) return false;
      return !search || (r.title + ' ' + r.category + ' ' + r.message).toLowerCase().includes(search);
    }).sort((a, b) => (recentOnly ? recent.indexOf(a.id) - recent.indexOf(b.id) : Number(pins.includes(b.id)) - Number(pins.includes(a.id))) || a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
    const target = drawer.querySelector('[data-reply-results]');
    const summary = drawer.querySelector('[data-reply-summary]');
    if (summary) summary.textContent = filtered.length + ' of ' + active.replies.length + ' saved responses';
    target.innerHTML = filtered.length ? filtered.map((r) => '<article class="support-reply-item"><div class="support-reply-item-top"><div><span class="support-reply-category">' + escReply(r.category) + '</span><b>' + escReply(r.title) + '</b></div><button type="button" class="support-reply-pin ' + (pins.includes(r.id) ? 'is-pinned' : '') + '" data-reply-pin="' + escReply(r.id) + '" aria-label="' + (pins.includes(r.id) ? 'Unpin ' : 'Pin ') + escReply(r.title) + '" title="' + (pins.includes(r.id) ? 'Remove pin' : 'Pin for later') + '">' + (pins.includes(r.id) ? '★' : '☆') + '</button></div><p>' + escReply(personalize(r.message, active.context)) + '</p><button type="button" class="btn sm primary" data-reply-insert="' + escReply(r.id) + '">Add to draft</button></article>').join('') : '<div class="support-reply-empty"><b>No matching replies</b><span>Try a different search, category, or filter.</span></div>';
  };
  const insertReply = (id) => {
    const reply = active && active.replies.find((r) => r.id === id);
    if (!reply || !active.textarea) return;
    const text = personalize(reply.message, active.context);
    recentSet([id, ...recentGet().filter((x) => x !== id)]);
    const current = active.textarea.value.trim();
    active.textarea.value = current ? current + '\n\n' + text : text;
    active.textarea.dispatchEvent(new Event('input', { bubbles: true }));
    active.textarea.focus();
    closeDrawer();
  };
  window.openSupportReplyPicker = async (textarea, context = {}) => {
    if (!textarea) return;
    const root = ensureDrawer();
    root.classList.remove('hidden');
    root.querySelector('[data-reply-search]').value = '';
    root.querySelector('[data-reply-pinned]').checked = false;
    root.querySelector('[data-reply-recent]').checked = false;
    try {
      const replies = await loadLibrary();
      active = { textarea, context: context || {}, replies };
      const category = root.querySelector('[data-reply-category]');
      const selected = category.value;
      const categories = [...new Set(replies.map((r) => r.category))].sort();
      category.innerHTML = '<option value="">All categories</option>' + categories.map((c) => '<option value="' + escReply(c) + '">' + escReply(c) + '</option>').join('');
      category.value = categories.includes(selected) ? selected : '';
      renderResults();
      root.querySelector('[data-reply-search]').focus();
    } catch (error) {
      root.querySelector('[data-reply-results]').innerHTML = '<div class="support-reply-empty" role="alert">' + escReply(error.message) + ' <button type="button" class="btn sm" data-reply-retry>Retry</button></div>';
      root.querySelector('[data-reply-retry]')?.addEventListener('click', () => window.openSupportReplyPicker(textarea, context), { once: true });
    }
  };
  window.supportQuickReplyControl = (id, label = 'Quick replies') =>
    '<div class="support-quick-reply"><button type="button" class="btn sm" id="' + escReply(id) + '" data-support-replies>' + escReply(label) + ' <span aria-hidden="true">⌕</span></button><span class="small muted">Search and insert a saved reply. Review before sending.</span></div>';
  window.bindSupportQuickReply = (button, textarea, context = {}) => {
    if (!button || !textarea) return;
    button.addEventListener('click', () => window.openSupportReplyPicker(textarea, typeof context === 'function' ? context() : context));
  };
})();