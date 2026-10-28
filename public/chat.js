'use strict';

// Shared searchable replies are loaded from support-replies.js and support-replies.json.
function chatSupportQuickReplyControl(id, label = 'Quick replies') { return supportQuickReplyControl(id, label); }
const CHAT_SUPPORT_LINKS = [["home","Tree Host website","https://treehost.online"],["dashboard","Tree Host dashboard","https://demo.treehost.online"],["waitlist","Join the waitlist","https://demo.treehost.online/waitlist"],["contribute","Support Tree Host","https://demo.treehost.online/contribute"],["creators","Creator Program","https://demo.treehost.online/creators"],["creator-agreement","Creator agreement","https://demo.treehost.online/creator-agreement"],["security","Security policy","https://demo.treehost.online/security"],["jobs","Jobs","https://demo.treehost.online/jobs"]];
function chatSupportLinkControl(id) {
  return `<div class="support-link-tool">
    <label class="small muted" for="${id}">Attach a link</label>
    <select id="${id}" data-link-select aria-label="Choose a Tree Host page or custom link">
      <option value="">Choose a link…</option>
      ${CHAT_SUPPORT_LINKS.map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}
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
function insertCHATSupportLink(textarea, label, url) {
  let parsed;
  try { parsed = new URL(String(url || '').trim()); } catch { toast('Enter a valid link URL.', 'error'); return; }
  if (!['https:', 'http:'].includes(parsed.protocol)) { toast('Links must use http or https.', 'error'); return; }
  const line = `${String(label || 'Open link').trim().slice(0, 80) || 'Open link'}: ${parsed.href}`;
  textarea.value = textarea.value.trim() ? `${textarea.value.trim()}\n\n${line}` : line;
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  textarea.focus();
}
function bindCHATSupportLinks(root, textarea) {
  const select = root && root.querySelector('[data-link-select]');
  const custom = root && root.querySelector('[data-link-custom]');
  if (!select || !textarea) return;
  select.addEventListener('change', () => {
    const item = CHAT_SUPPORT_LINKS.find(([key]) => key === select.value);
    if (item) { insertCHATSupportLink(textarea, item[1], item[2]); select.value = ''; }
    custom.classList.toggle('hidden', select.value !== 'custom');
  });
  root.querySelector('[data-link-insert]')?.addEventListener('click', () => {
    const label = root.querySelector('[data-link-label]').value;
    const url = root.querySelector('[data-link-url]').value;
    const before = textarea.value;
    insertCHATSupportLink(textarea, label, url);
    if (textarea.value !== before) {
      root.querySelector('[data-link-label]').value = '';
      root.querySelector('[data-link-url]').value = '';
      select.value = '';
      custom.classList.add('hidden');
    }
  });
}

function bindCHATSupportQuickReply(button, textarea, context = {}) {
  bindSupportQuickReply(button, textarea, context);
}

// Live support chat. Customers: the chat bubble in the dashboard (initSupportChat). Staff: Staff Console → Support chat
// (consoleSupportChat). Server side: src/support-chat.js and the /api/support routes in server.js. New messages arrive
// as "chat" events on the dashboard's live connection; while a chat is open it also polls, in case a proxy holds the
// live connection back. Loaded before console.js and app.js; uses their helpers ($, esc, api, toast, ic...) at call time.

const CHAT_STATUS = { open: ['Waiting', 'yellow'], answered: ['Answered', 'green'], closed: ['Closed', ''] };
const chatTime = (t) => {
  const d = new Date(t);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
};
const chatText = (t) => esc(t).replace(/(https?:\/\/[^\s<]+[^\s<.,)])/g, '<a href="$1" target="_blank" rel="noopener nofollow">$1</a>');

/** The messages of a conversation. `me`: 'customer' or 'staff' (whose messages go on the right). */
function chatMessagesHtml(c, me) {
  let lastDay = '';
  return c.messages
    .map((m) => {
      const day = new Date(m.at).toDateString();
      const sep = day !== lastDay ? `<div class="cm-day">${day === new Date().toDateString() ? 'Today' : new Date(m.at).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}</div>` : '';
      lastDay = day;
      if (m.from === 'system') return `${sep}<div class="cm-system">${esc(m.text)}</div>`;
      const mine = m.from === me;
      const who = m.from === 'staff' ? `${esc(m.name)} <span class="badge ${ROLE_BADGE[m.roleLabel?.toLowerCase()] || 'green'}">${esc(m.roleLabel || 'Tree Host')}</span>` : esc(m.name);
      return `${sep}<div class="cm ${mine ? 'mine' : 'theirs'} ${m.from}">
        ${mine ? '' : `<div class="cm-who">${who}</div>`}
        ${m.text ? `<div class="cm-bubble">${chatText(m.text)}</div>` : ''}
        ${attachmentsHtml(c.id, m.files)}
        <div class="cm-time">${chatTime(m.at)}</div>
      </div>`;
    })
    .join('');
}

const fileSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * Sends one file's bytes straight up, with the name in the query string - the same shape the rest of
 * Tree Host uses for uploads. The server decides from the bytes whether to keep it, so a refusal
 * comes back as a message worth showing the person as-is.
 */
async function uploadAttachment(chatId, file) {
  const r = await fetch(`/api/support/chats/${encodeURIComponent(chatId)}/attachments?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `${file.name} could not be attached.`);
  return body;
}

/**
 * Attachments on a message. `inline` is decided by the server from the file's actual bytes, never
 * from its name or the type the uploader claimed, so only real images are shown as images; anything
 * else is a link that downloads.
 */
function attachmentsHtml(chatId, files) {
  if (!files || !files.length) return '';
  return `<div class="cm-files">${files.map((f) => {
    const url = `/api/support/chats/${encodeURIComponent(chatId)}/attachments/${encodeURIComponent(f.id)}`;
    return f.inline
      ? `<a class="cm-file-img" href="${esc(url)}" target="_blank" rel="noopener noreferrer">
           <img src="${esc(url)}" alt="${esc(f.name)}" loading="lazy"></a>`
      : `<a class="cm-file" href="${esc(url)}" target="_blank" rel="noopener noreferrer" download="${esc(f.name)}">
           ${ic('file')} <span>${esc(f.name)}</span> <em>${esc(fileSize(f.size))}</em></a>`;
  }).join('')}</div>`;
}

/** Enter sends, Shift+Enter is a new line; tells the other side "typing…" at most every 3 seconds. */
function bindChatInput(form, { onSend, onTyping, upload = null }) {
  const box = form.querySelector('textarea');
  let lastTyping = 0;
  const grow = () => {
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight, 140)}px`;
  };
  box.addEventListener('input', () => {
    grow();
    if (onTyping && Date.now() - lastTyping > 3000 && box.value.trim()) {
      lastTyping = Date.now();
      onTyping();
    }
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  // ---- attachments ----
  // `pending` holds files the server has already accepted and stored. Sending the message is what
  // attaches them, so an upload that is never sent stays out of the conversation.
  let pending = [];
  const picker = form.querySelector('input[type=file]');
  const tray = form.querySelector('[data-pending]');

  const drawPending = () => {
    if (!tray) return;
    tray.innerHTML = pending.map((f) =>
      `<span class="sc-chip">${esc(f.name)} <em>${esc(fileSize(f.size))}</em>
        <button type="button" class="sc-chip-x" data-drop="${esc(f.id)}" aria-label="Remove ${esc(f.name)}">&times;</button></span>`).join('');
    tray.classList.toggle('hidden', !pending.length);
    tray.querySelectorAll('[data-drop]').forEach((b) => b.addEventListener('click', () => {
      pending = pending.filter((f) => f.id !== b.dataset.drop);
      drawPending();
    }));
  };

  if (picker && upload) {
    form.querySelector('[data-attach]')?.addEventListener('click', () => picker.click());
    picker.addEventListener('change', async () => {
      const chosen = [...picker.files];
      picker.value = ''; // so picking the same file twice still fires
      for (const file of chosen) {
        try {
          const saved = await upload(file);
          pending.push(saved.file);
          // Worth saying: a customer who attaches a phone photo should know the location data went.
          if (saved.strippedBytes > 0) toast(`${saved.file.name} attached (metadata removed).`);
          drawPending();
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = box.value.trim();
    // A message can be attachments with nothing typed - "here's the crash report" - but not nothing.
    if (!text && !pending.length) return;
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await onSend(text, pending.map((f) => f.id));
      box.value = '';
      pending = [];
      drawPending();
      grow();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      box.focus();
    }
  });
}

// =====================================================================================================
// Customers: the chat bubble
// =====================================================================================================

const supportChat = { open: false, view: 'list', chats: [], current: null, agents: 0, typingUntil: 0, poll: null };

function initSupportChat() {
  if (!isTeam() || !state.me.user || hasPerm('support.chat')) return; // staff answer from the Staff Console
  const root = document.createElement('div');
  root.id = 'support-chat';
  root.innerHTML = `
    <button class="sc-bubble" id="sc-bubble" title="Chat with Tree Host support" aria-label="Chat with Tree Host support">${ic('chat')}<span class="sc-unread hidden" id="sc-unread"></span></button>
    <div class="sc-panel hidden" id="sc-panel" role="dialog" aria-label="Tree Host support chat"></div>`;
  document.body.appendChild(root);
  document.body.classList.add('has-chat-bubble'); // the console's bottom rows make room for it (style.css)
  $('#sc-bubble').addEventListener('click', () => (supportChat.open ? closeSupportChat() : openSupportChat()));
  refreshSupportChats().then(() => {
    const id = new URLSearchParams(location.search).get('chat');
    if (id) {
      history.replaceState(null, '', location.pathname);
      openSupportChat(id);
    }
  });
}

async function refreshSupportChats() {
  const d = await api('GET', '/api/support/chats').catch(() => null);
  if (!d) return;
  supportChat.chats = d.chats;
  supportChat.agents = d.agentsOnline;
  updateSupportUnread();
}

function updateSupportUnread() {
  const n = supportChat.chats.reduce((s, c) => s + c.unread, 0);
  const el = $('#sc-unread');
  if (!el) return;
  el.textContent = n > 9 ? '9+' : String(n);
  el.classList.toggle('hidden', !n);
  // The bubble's aria-label replaces its text, so the unread count has to be in the label to be heard.
  $('#sc-bubble').setAttribute('aria-label', `Chat with Tree Host support${n ? `, ${n} unread` : ''}`);
}

async function openSupportChat(chatId) {
  supportChat.open = true;
  $('#sc-panel').classList.remove('hidden');
  $('#sc-bubble').classList.add('on');
  await refreshSupportChats();
  if (chatId || (supportChat.view === 'chat' && supportChat.current)) await showSupportChat(chatId || supportChat.current.id);
  else drawSupportPanel(supportChat.chats.some((c) => c.status !== 'closed') || supportChat.chats.length ? 'list' : 'new');
  clearInterval(supportChat.poll);
  supportChat.poll = setInterval(() => {
    if (supportChat.view === 'chat' && supportChat.current) reloadSupportChat();
  }, 6000);
}

function closeSupportChat() {
  supportChat.open = false;
  clearInterval(supportChat.poll);
  $('#sc-panel').classList.add('hidden');
  $('#sc-bubble').classList.remove('on');
}

function supportHeader(back) {
  const on = supportChat.agents > 0;
  return `<div class="sc-head">
    ${back ? `<button class="sc-icon" id="sc-back" title="Back">${ic('arrow')}</button>` : `<div class="sc-logo">${ic('tree')}</div>`}
    <div class="sc-title"><b>Tree Host support</b><span class="sc-status ${on ? 'on' : ''}">${on ? "We're online: we usually reply in a few minutes" : "Leave a message: we'll reply here and by email"}</span></div>
    <button class="sc-icon" id="sc-close" title="Close">${ic('x')}</button>
  </div>`;
}

function drawSupportPanel(view) {
  supportChat.view = view;
  const p = $('#sc-panel');
  if (view === 'list') {
    const list = supportChat.chats;
    p.innerHTML = `${supportHeader(false)}
      <div class="sc-body">
        <p class="sc-hello">Hi ${esc(state.me.user.username)}! Questions about your server, billing or anything else? We're happy to help.</p>
        <button class="btn primary block" id="sc-new">${ic('plus')} Start a new chat</button>
        ${list.length ? `<div class="sc-list-title">Your chats</div>${list
          .map((c) => `<button class="sc-item" data-chat="${esc(c.id)}">
            <div class="sc-item-top"><b>${esc(c.subject)}</b>${c.unread ? `<span class="sc-dot">${c.unread}</span>` : ''}</div>
            <div class="sc-item-sub">${c.last ? `${c.last.from === 'staff' ? `${esc(c.last.name)}: ` : c.last.from === 'customer' ? 'You: ' : ''}${esc(c.last.text)}` : ''}</div>
            <div class="sc-item-meta"><span class="badge ${CHAT_STATUS[c.status][1]}">${CHAT_STATUS[c.status][0]}</span> ${chatTime(c.updatedAt)}</div>
          </button>`)
          .join('')}` : ''}
        <p class="sc-alt">Prefer email? <a href="mailto:support@treehost.online">support@treehost.online</a></p>
      </div>`;
    $('#sc-new', p).addEventListener('click', () => drawSupportPanel('new'));
    $$('[data-chat]', p).forEach((b) => b.addEventListener('click', () => showSupportChat(b.dataset.chat)));
  } else if (view === 'new') {
    const mine = [...state.servers.values()].filter((s) => s.owner === state.me.user.id);
    p.innerHTML = `${supportHeader(supportChat.chats.length > 0)}
      <form class="sc-body sc-new" id="sc-new-form">
        <p class="sc-hello">What can we help with? Tell us as much as you can, and we'll pick it up from there.</p>
        <label class="field">What do you need help with? <select name="category"><option value="general">General question</option><option value="account-security">Account hacked or security concern (urgent)</option><option value="login">Login & account access</option><option value="server">Server problems</option><option value="billing">Billing & payments</option><option value="safety">Safety or abuse report</option><option value="data">Privacy or data request</option><option value="creator">Creator program</option></select></label>
        <p class="small muted">If you think your account was hacked, choose Account security. Never include passwords, verification codes, recovery codes, or full payment details.</p>
        ${mine.length ? `<label class="field">Which server is it about? <select name="serverId"><option value="">None / not about a server</option>${mine.map((s) => `<option value="${esc(s.id)}" ${s.id === state.selected ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>` : ''}
        <label class="field">Your message <textarea name="text" rows="5" maxlength="2000" required placeholder="e.g. My server won't start since I added a plugin..."></textarea></label>
        <button class="btn primary block" type="submit">${ic('chat')} Start chat</button>
      </form>`;
    const f = $('#sc-new-form', p);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('[type=submit]', f);
      btn.disabled = true;
      try {
        const c = await api('POST', '/api/support/chats', { text: f.text.value, category: f.category.value, serverId: f.serverId ? f.serverId.value : '' });
        supportChat.chats.unshift(c);
        await showSupportChat(c.id, c);
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
      }
    });
    f.text.focus();
  }
  $('#sc-close', p).addEventListener('click', closeSupportChat);
  $('#sc-back', p)?.addEventListener('click', () => drawSupportPanel('list'));
}

async function showSupportChat(chatId, preloaded) {
  const c = preloaded || (await api('GET', `/api/support/chats/${encodeURIComponent(chatId)}`).catch((e) => toast(e.message, 'error')));
  if (!c) return drawSupportPanel('list');
  if (c.agentsOnline !== undefined) supportChat.agents = c.agentsOnline;
  supportChat.current = c;
  supportChat.view = 'chat';
  const p = $('#sc-panel');
  const closed = c.status === 'closed';
  p.innerHTML = `${supportHeader(true)}
    <div class="sc-subject"><b>${esc(c.subject)}</b> <span class="badge ${CHAT_STATUS[c.status][1]}">${CHAT_STATUS[c.status][0]}</span>
      ${closed ? '' : '<button class="sc-link" id="sc-end">End chat</button>'}</div>
    ${c.underReview ? `<div class="sc-review">${ic('shield')} <b>Being reviewed by our security team.</b>
      <div>You can keep writing here. Replies may take a little longer than usual while they look.</div></div>` : ''}
    <div class="sc-messages" id="sc-messages">${chatMessagesHtml(c, 'customer')}
      ${c.status === 'open' && !c.assignedTo ? `<div class="cm-system">${supportChat.agents ? 'Someone from Tree Host will be with you shortly.' : "We've got your message. We'll reply here, and email you when we do."}</div>` : ''}
    </div>
    <div class="sc-typing hidden" id="sc-typing"></div>
    ${closed
      ? `<div class="sc-closed">This chat is closed. <button class="btn sm primary" id="sc-again">Start a new chat</button></div>`
      : `<form class="sc-input" id="sc-form"><div class="sc-pending hidden" data-pending></div><input type="file" class="hidden" multiple accept="image/png,image/jpeg,image/gif,image/webp,.txt,.log,.yml,.yaml,.json,.properties,.zip"><textarea rows="1" maxlength="2000" placeholder="Write a message…" aria-label="Message"></textarea>
         <button class="btn sm" type="button" data-attach title="Attach a screenshot, log or config">${ic('clip')}</button>
         <button class="btn primary" type="submit" title="Send">${ic('arrow')}</button></form>`}`;
  $('#sc-close', p).addEventListener('click', closeSupportChat);
  $('#sc-back', p).addEventListener('click', async () => {
    await refreshSupportChats();
    drawSupportPanel('list');
  });
  $('#sc-again', p)?.addEventListener('click', () => drawSupportPanel('new'));
  $('#sc-end', p)?.addEventListener('click', () =>
    attempt(async () => {
      await api('POST', `/api/support/chats/${c.id}/close`);
      await showSupportChat(c.id);
    }),
  );
  const form = $('#sc-form', p);
  if (form) {
    bindChatInput(form, {
      onSend: async (text, files) => {
        const m = await api('POST', `/api/support/chats/${c.id}/messages`, { text, files });
        if (!c.messages.some((x) => x.id === m.id)) c.messages.push(m);
        redrawSupportMessages();
      },
      onTyping: () => api('POST', `/api/support/chats/${c.id}/typing`).catch(() => {}),
      upload: (file) => uploadAttachment(c.id, file),
    });
    $('textarea', form).focus();
  }
  scrollChat($('#sc-messages', p));
  markSupportRead(c);
}

async function reloadSupportChat() {
  const c = supportChat.current;
  if (!c) return;
  const fresh = await api('GET', `/api/support/chats/${c.id}`).catch(() => null);
  if (!fresh || !supportChat.open || supportChat.current?.id !== c.id) return;
  if (fresh.messages.length !== c.messages.length || fresh.status !== c.status) showSupportChat(c.id, fresh);
}

function redrawSupportMessages() {
  const el = $('#sc-messages');
  if (!el || !supportChat.current) return;
  el.innerHTML = chatMessagesHtml(supportChat.current, 'customer');
  scrollChat(el);
}

function markSupportRead(c) {
  const item = supportChat.chats.find((x) => x.id === c.id);
  if (item) item.unread = 0;
  updateSupportUnread();
  if (document.visibilityState === 'visible') api('POST', `/api/support/chats/${c.id}/read`).catch(() => {});
}

const scrollChat = (el) => el && (el.scrollTop = el.scrollHeight);

/** A live "chat" event for the customer. */
function onSupportChatEvent(ev) {
  if (!state.me?.user || ev.userId !== state.me.user.id || hasPerm('support.chat')) return;
  const open = supportChat.open && supportChat.view === 'chat' && supportChat.current?.id === ev.chatId;
  if (ev.type === 'message') {
    if (open) {
      const c = supportChat.current;
      if (!c.messages.some((m) => m.id === ev.message.id)) c.messages.push(ev.message);
      if (ev.chat) c.status = ev.chat.status;
      if (ev.message.from === 'system') showSupportChat(c.id, c); // e.g. closed or someone joined: redraw everything
      else redrawSupportMessages();
      $('#sc-typing')?.classList.add('hidden');
      markSupportRead(c);
    } else if (ev.message.from !== 'customer') {
      refreshSupportChats();
      if (ev.message.from === 'staff') toast(`Tree Host support: ${ev.message.text.slice(0, 80)}`);
    }
  } else if (ev.type === 'typing' && ev.side === 'staff' && open) {
    const t = $('#sc-typing');
    if (!t) return;
    t.textContent = `${ev.name} is typing…`;
    t.classList.remove('hidden');
    clearTimeout(supportChat.typingTimer);
    supportChat.typingTimer = setTimeout(() => t.classList.add('hidden'), 4500);
  }
}

// =====================================================================================================
// Staff: Staff Console → Support chat
// =====================================================================================================

const agentChat = { list: [], current: null, filter: 'active', q: '', es: null, body: null, poll: null, customer: null };

/** Live events for staff, started with the Staff Console (the badge in the menu stays current on every page). */
function startAgentChatEvents() {
  if (agentChat.es || !hasPerm('support.chat')) return;
  const es = new EventSource('/api/events');
  agentChat.es = es;
  es.addEventListener('chat', (e) => onAgentChatEvent(JSON.parse(e.data)));
  refreshAgentBadge();
  setInterval(refreshAgentBadge, 30000);
}

async function refreshAgentBadge() {
  const d = await api('GET', '/api/admin/support/chats?status=active').catch(() => null);
  if (!d) return;
  agentChat.list = agentChat.filter === 'active' ? d.chats : agentChat.list;
  setAgentBadge(d.chats.filter((c) => c.status === 'open').length);
}

function setAgentBadge(n) {
  const a = $('[data-sec="chat"]');
  if (!a) return;
  let b = $('.nav-count', a);
  if (!b) {
    b = document.createElement('span');
    b.className = 'nav-count';
    a.appendChild(b);
  }
  b.textContent = n;
  b.classList.toggle('hidden', !n);
  document.title = n ? `(${n}) Staff Console · Tree Host` : 'Staff Console · Tree Host';
}

async function consoleSupportChat(body, sub) {
  agentChat.body = body;
  body.innerHTML = `
    <div class="ac">
      <aside class="ac-side">
        <div class="ac-tools">
          <input type="search" id="ac-q" placeholder="Search name or message" value="${esc(agentChat.q)}">
          <div class="ac-tabs">${[['active', 'Active'], ['closed', 'Closed']].map(([k, l]) => `<button class="chip ${agentChat.filter === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
        </div>
        <div class="ac-list" id="ac-list"><div class="muted" style="padding:12px">Loading…</div></div>
      </aside>
      <section class="ac-main" id="ac-main"><div class="ac-empty">${ic('chat')}<p>Pick a chat on the left.<br><span class="muted small">New chats show up here instantly, with a count in the menu.</span></p></div></section>
    </div>`;
  $('#ac-q', body).addEventListener('input', (e) => {
    agentChat.q = e.target.value.trim().toLowerCase();
    drawAgentList();
  });
  $$('[data-f]', body).forEach((b) => b.addEventListener('click', async () => {
    agentChat.filter = b.dataset.f;
    $$('[data-f]', body).forEach((x) => x.classList.toggle('on', x === b));
    await loadAgentList();
  }));
  await loadAgentList();
  const open = sub || (agentChat.current && agentChat.current.id);
  if (open) openAgentChat(open);
  clearInterval(agentChat.poll);
  agentChat.poll = setInterval(() => {
    if (!document.body.contains(body)) return clearInterval(agentChat.poll);
    loadAgentList();
    if (agentChat.current) openAgentChat(agentChat.current.id, { quiet: true });
  }, 15000);
}

async function loadAgentList() {
  const d = await api('GET', `/api/admin/support/chats?status=${agentChat.filter}`).catch((e) => (toast(e.message, 'error'), null));
  if (!d) return;
  agentChat.list = d.chats;
  agentChat.agents = d.agentsOnline;
  if (agentChat.filter === 'active') setAgentBadge(d.chats.filter((c) => c.status === 'open').length);
  drawAgentList();
}

/**
 * The first message a customer sends becomes the subject, so the preview under it is usually the
 * same sentence cut in half. Shows it only when it says something new.
 */
function chatPreview(c) {
  if (!c.last) return '';
  const who = c.last.from === 'customer' ? '' : `${c.last.name || 'Tree Host'}: `;
  const text = String(c.last.text || '').trim();
  if (!text) return c.last.files ? `${who}${c.last.files} file${c.last.files === 1 ? '' : 's'}` : '';
  const subject = String(c.subject || '').trim();
  // Only the first message repeats the subject; once there is a reply the preview is worth showing.
  if (!who && (text === subject || text.startsWith(subject) || subject.startsWith(text))) return '';
  return `${who}${text}`;
}

/** One row. Everything that decides what to open first has to be visible without opening it. */
function chatRowHtml(c, me) {
  const preview = chatPreview(c);
  const flagged = c.security && !c.security.resolved;
  const threat = c.threat && c.threat.flag !== 'watch' && !c.threat.reviewed ? c.threat : null;
  return `<button class="ac-item ${agentChat.current?.id === c.id ? 'active' : ''} ${c.unread ? 'unread' : ''} ${flagged ? 'ac-item-flagged' : ''}" data-chat="${esc(c.id)}">
    <div class="ac-item-top"><b>${esc(c.username)}</b><span class="small muted">${chatTime(c.updatedAt)}</span></div>
    <div class="ac-item-subject">${esc(c.subject)}</div>
    ${c.categoryLabel ? `<div class="small muted">${esc(c.categoryLabel)}</div>` : ''}
    ${preview ? `<div class="ac-item-sub">${esc(preview)}</div>` : ''}
    <div class="ac-item-meta"><span class="badge ${CHAT_STATUS[c.status][1]}">${CHAT_STATUS[c.status][0]}</span>
      ${flagged ? `<span class="badge red" title="Flagged for Security by ${esc(c.security.flaggedBy || 'a colleague')}">${ic('shield')} Security</span>` : ''}
      ${threat ? `<span class="badge ${threat.flag === 'high' ? 'red' : 'yellow'}" title="${threat.events} attack attempt${threat.events === 1 ? '' : 's'} detected from this person, not yet reviewed">${ic('alert')} ${threat.flag === 'high' ? 'Attack attempts' : 'Suspicious'}</span>` : ''}
      ${c.creator ? `<span class="badge ac-creator ${c.creator.paused ? 'yellow' : ''}" title="Creator ${esc(c.creator.code)} - ${esc(c.creator.tier)} tier${c.creator.paused ? ', and their code is paused' : ''}">${ic('star')} Creator${c.creator.paused ? ' (paused)' : ''}</span>` : ''}
      ${c.priority ? `<span class="badge blue" title="This account has priority support, so it is sorted ahead of the rest">${ic('bolt')} Priority</span>` : ''}
      ${c.assignedTo ? `<span class="small muted">${c.assignedTo === me ? 'You' : esc(c.assignedName)}</span>` : '<span class="small ac-unassigned">Unassigned</span>'}
      ${c.unread ? `<span class="sc-dot">${c.unread}</span>` : ''}</div>
  </button>`;
}

function drawAgentList() {
  const el = $('#ac-list');
  if (!el) return;
  const me = state.me.user.id;
  const list = agentChat.list.filter((c) => !agentChat.q || [c.username, c.subject, c.last && c.last.text].some((x) => String(x || '').toLowerCase().includes(agentChat.q)));
  el.innerHTML = list.length
    ? list.map((c) => chatRowHtml(c, me)).join('')
    : `<div class="muted small" style="padding:14px">${agentChat.filter === 'closed' ? 'No closed chats.' : 'No active chats. Nice and quiet.'}</div>`;
  $$('[data-chat]', el).forEach((b) => b.addEventListener('click', () => openAgentChat(b.dataset.chat)));
}

async function openAgentChat(chatId, { quiet = false } = {}) {
  const c = await api('GET', `/api/support/chats/${encodeURIComponent(chatId)}`).catch((e) => (quiet ? null : toast(e.message, 'error')));
  const main = $('#ac-main');
  if (!c || !main) return;
  const same = agentChat.current && agentChat.current.id === c.id;
  if (quiet && same && agentChat.current.messages.length === c.messages.length && agentChat.current.status === c.status) return;
  const draft = same && $('#ac-form textarea') ? $('#ac-form textarea').value : '';
  agentChat.current = c;
  if (location.hash !== `#chat/${c.id}`) history.replaceState(null, '', `#chat/${c.id}`);
  const me = state.me.user.id;
  const closed = c.status === 'closed';
  main.innerHTML = `
    <div class="ac-head">
      <div style="min-width:0"><div class="ac-head-title"><b>${esc(c.username)}</b> <span class="badge ${CHAT_STATUS[c.status][1]}">${CHAT_STATUS[c.status][0]}</span></div>
        <div class="small muted ac-head-sub">${c.categoryLabel ? `${esc(c.categoryLabel)} · ` : ''}${esc(c.subject)} · started ${esc(new Date(c.createdAt).toLocaleString())}${c.assignedTo ? ` · ${c.assignedTo === me ? 'yours' : `with ${esc(c.assignedName)}`}` : ''}</div></div>
      <div class="row">
        ${!closed && c.assignedTo !== me ? `<button class="btn sm" id="ac-claim">${ic('hand')} ${c.assignedTo ? 'Take over' : 'Claim'}</button>` : ''}
        ${closed ? `<button class="btn sm" id="ac-reopen">Reopen</button>` : `<button class="btn sm" id="ac-close">${ic('check')} Close</button>`}
      </div>
    </div>
    <div class="ac-wrap">
      <div class="ac-convo">
        <div class="sc-messages ac-messages" id="ac-messages">${chatMessagesHtml(c, 'staff')}</div>
        <div class="sc-typing hidden" id="ac-typing"></div>
        ${closed
          ? '<div class="sc-closed">Closed. Reopen it to reply, or the customer can start a new chat.</div>'
          : `<form class="sc-input" id="ac-form"><div class="sc-pending hidden" data-pending></div>${chatSupportQuickReplyControl("ac-quick-reply")}${chatSupportLinkControl("ac-support-link")}<input type="file" class="hidden" multiple accept="image/png,image/jpeg,image/gif,image/webp,.txt,.log,.yml,.yaml,.json,.properties,.zip"><textarea rows="1" maxlength="2000" placeholder="Reply to ${esc(c.username)}… (Enter sends, Shift+Enter for a new line)">${esc(draft)}</textarea>
             <button class="btn sm" type="button" data-attach title="Attach a file">${ic('clip')}</button>
             <button class="btn primary" type="submit" title="Send">${ic('arrow')}</button></form>`}
      </div>
      <aside class="ac-customer" id="ac-customer"><div class="muted small">Loading customer…</div></aside>
    </div>`;
  $('#ac-claim', main)?.addEventListener('click', () => attempt(async () => {
    await api('POST', `/api/admin/support/chats/${c.id}/claim`);
    openAgentChat(c.id);
  }));
  $('#ac-close', main)?.addEventListener('click', () => attempt(async () => {
    await api('POST', `/api/support/chats/${c.id}/close`);
    await openAgentChat(c.id);
    loadAgentList();
  }));
  $('#ac-reopen', main)?.addEventListener('click', () => attempt(async () => {
    await api('POST', `/api/admin/support/chats/${c.id}/reopen`);
    await openAgentChat(c.id);
    loadAgentList();
  }));
  const form = $('#ac-form', main);
  if (form) {
    bindCHATSupportQuickReply($('#ac-quick-reply', form), $('textarea', form), { name: c.username, username: c.username, email: c.email || '', server: c.serverName || '', serverAddress: c.serverAddress || '', ticket: c.subject || '' });
    bindCHATSupportLinks(form, $('textarea', form));
    bindChatInput(form, {
      onSend: async (text, files) => {
        const m = await api('POST', `/api/support/chats/${c.id}/messages`, { text, files });
        if (!c.messages.some((x) => x.id === m.id)) c.messages.push(m);
        redrawAgentMessages();
        loadAgentList();
      },
      onTyping: () => api('POST', `/api/support/chats/${c.id}/typing`).catch(() => {}),
      upload: (file) => uploadAttachment(c.id, file),
    });
    if (!quiet) $('textarea', form).focus();
  }
  scrollChat($('#ac-messages', main));
  if (c.unread) api('POST', `/api/support/chats/${c.id}/read`).catch(() => {});
  const item = agentChat.list.find((x) => x.id === c.id);
  if (item) item.unread = 0;
  drawAgentList();
  drawAgentCustomer(c);
}

async function drawAgentCustomer(c) {
  const el = $('#ac-customer');
  const u = agentChat.customer && agentChat.customer.chat === c.id ? agentChat.customer.data : await api('GET', `/api/admin/support/chats/${c.id}/customer`).catch(() => null);
  agentChat.customer = { chat: c.id, data: u };
  if (!el || !u) return;
  if (u.deleted) return (el.innerHTML = `<b>${esc(u.username)}</b><p class="muted small">This account was deleted.</p>`);
  const about = c.serverId && u.servers.find((s) => s.id === c.serverId);
  el.innerHTML = `
    <div class="ac-cust-name"><b>${esc(u.username)}</b> <span class="badge ${ROLE_BADGE[u.role] || ''}">${esc(u.roleLabel)}</span>${u.restriction ? ` <span class="badge red">${esc(u.restriction)}</span>` : ''}</div>
    ${u.email ? `<div class="small"><a href="mailto:${esc(u.email)}">${esc(u.email)}</a></div>` : ''}
    <div class="small muted">Customer since ${u.createdAt ? esc(new Date(u.createdAt).toLocaleDateString()) : '?'}${u.mcName ? ` · Minecraft: ${esc(u.mcName)}` : ''}</div>
    ${about ? `<div class="ac-about">${ic('server')} About <b>${esc(about.name)}</b></div>` : ''}
    ${u.plans ? `<div class="ac-cust-h">Plans</div>
    <div class="small">${u.plans.length ? u.plans.map(esc).join(', ') : '<span class="muted">none</span>'}</div>` : ''}
    <div class="ac-cust-h">Servers (${u.servers.length})</div>
    ${u.servers.length ? u.servers.map((s) => `<div class="small ac-srv"><span class="dot ${s.running ? 'running' : 'stopped'}"></span> ${esc(s.name)} <span class="muted">${esc(s.type)} ${esc(s.version)}</span></div>`).join('') : '<div class="small muted">none</div>'}
    ${u.otherChats ? `<div class="small muted" style="margin-top:10px">${u.otherChats} other chat${u.otherChats === 1 ? '' : 's'} with us</div>` : ''}
    ${threatWarningHtml(u.threat)}
    ${c.security ? `<div class="ac-flagged">${ic('shield')} <b>Flagged for Security</b>
        <div class="small">by ${esc(c.security.flaggedBy)} · ${esc(new Date(c.security.at).toLocaleString())}</div>
        <div class="small">${esc(c.security.reason)}</div>
        <div class="small ${c.security.told ? 'muted' : 'code-warn'}">${c.security.told
          ? 'The customer has been told it is being reviewed.'
          : 'The customer has NOT been told. Do not mention it.'}</div>
        ${c.security.resolved
          ? `<div class="small muted">Cleared by ${esc(c.security.resolved.by)}</div>`
          : hasPerm('security.act') ? '<button class="btn sm block" style="margin-top:8px" id="ac-sec-resolve">Clear the flag</button>' : ''}</div>`
      : '<button class="btn sm block danger" style="margin-top:12px" id="ac-sec-flag">' + ic('shield') + ' Flag for Security</button>'}
    ${hasPerm('users.view') ? `<a class="btn sm block" style="margin-top:12px" href="#people/${encodeURIComponent(u.id)}">${ic('users')} See in People</a>` : ''}`;

  $('#ac-sec-flag', el)?.addEventListener('click', () => flagForSecurity(c, u));
  $('#ac-sec-resolve', el)?.addEventListener('click', () => attempt(async () => {
    const note = prompt('Anything to note for the record? (optional)', '') ?? '';
    await api('POST', `/api/admin/support/chats/${c.id}/resolve-security`, { note });
    toast('Flag cleared.');
    agentChat.customer = null;
    openAgentChat(c.id);
  }));
}

/**
 * What the attack detection has on this person, shown to the agent reading their ticket.
 *
 * This is here for one specific trick: a friendly message asking support to "just test this snippet
 * for me". The payload does nothing in the customer's own browser, so the only way it pays off is if
 * a staff member runs it in a staff session. Whoever is about to reply is exactly the person who
 * needs to know, before they are tempted to paste anything.
 */
/**
 * A creator asking Tree Host for help. Support could not tell before, and it changes the answer:
 * these are the people bringing the customers in, they may be writing in about money they are owed,
 * and if their code is paused that is very likely what the conversation is about.
 */
function creatorPanelHtml(cr) {
  if (!cr) return '';
  const where = [cr.handle, cr.platform].filter(Boolean).join(' on ');
  const problems = [
    cr.paused ? 'Their code is paused, so it earns nothing right now.' : '',
    cr.agreementStatus && cr.agreementStatus !== 'agreed' ? 'They have not agreed to the current Creator Agreement.' : '',
    cr.payoutDue ? 'They are owed a payout.' : '',
  ].filter(Boolean);
  return `<div class="ac-creator-card ${cr.paused ? 'paused' : ''}">
    <div class="ac-creator-top">${ic('star')} <b>Creator</b> <span class="badge ac-creator">${esc(cr.tier.label)} · ${cr.tier.percent}%</span></div>
    <div class="small"><b>${esc(cr.code)}</b>${cr.name ? ` · ${esc(cr.name)}` : ''}</div>
    ${where ? `<div class="small muted">${esc(where)}</div>` : ''}
    <div class="small ac-creator-stats">
      <span title="Accounts that signed up through their link and paid"><b>${cr.payingReferrals}</b> paying</span>
      <span title="Accounts that signed up through their link"><b>${cr.signups}</b> signups</span>
      <span title="Everything they have earned"><b>${money(cr.earnedCents)}</b> earned</span>
    </div>
    ${problems.length ? `<div class="small ac-creator-warn">${problems.map(esc).join(' ')}</div>` : ''}
    ${hasPerm('creators.manage') ? `<a class="btn sm block" style="margin-top:8px" href="#creators/${encodeURIComponent(cr.code)}">${ic('star')} Open in Creators</a>` : ''}
  </div>`;
}

/**
 * Sending a conversation to Security, and deciding whether the customer is told.
 *
 * That decision is the whole dialog, because it goes both ways and the agent is the only one who
 * knows which way. Somebody probing the site, told they have been escalated, learns that this
 * approach was spotted and changes it before Security has read anything. Somebody who reported a
 * problem, told nothing, watches a human stop replying and is left guessing.
 *
 * The default comes from what the attack detection already knows about this person, and the dialog
 * says why it picked what it picked. It is a default, not a decision: both choices are one click.
 */
function flagForSecurity(c, u) {
  const suspect = !!(u.threat && u.threat.flag && u.threat.flag !== 'watch');
  const { root, close } = openModal(`
    <h2>${ic('shield')} Send this chat to Security</h2>
    <form id="sf-form" class="stack">
      <label class="field">What should Security look at?
        <textarea name="reason" rows="3" maxlength="500" required placeholder="What you noticed, and why it looked wrong."></textarea>
        <span class="small muted">This goes to Security. The customer never sees it.</span></label>

      <div class="card stack" style="margin:0;padding:12px 14px;gap:8px">
        <b class="small">Tell ${esc(u.username)} it is being reviewed?</b>
        <label class="check"><input type="radio" name="tell" value="no" ${suspect ? 'checked' : ''}>
          <span><b>No, say nothing.</b> Right when this person is the problem: being told they were
          escalated teaches them the approach was noticed, and they change it before Security has read a word.</span></label>
        <label class="check"><input type="radio" name="tell" value="yes" ${suspect ? '' : 'checked'}>
          <span><b>Yes, tell them.</b> Right when they are not the problem: they reported something,
          their account may be taken over, a payment is disputed. They see a line in the chat saying
          it is being reviewed, and nothing about why.</span></label>
        <div class="small ${suspect ? 'code-warn' : 'muted'}">${suspect
          ? `${ic('alert')} Attack attempts have been detected from ${esc(u.username)}, so "say nothing" is pre-picked.`
          : 'Nothing has been detected from this person, so "tell them" is pre-picked.'}</div>
      </div>

      <label class="field" id="sf-note-wrap">Anything to add for them <span class="muted small" style="font-weight:400">optional</span>
        <input name="note" maxlength="300" placeholder="e.g. We've paused the charge while we look.">
        <span class="small muted">Goes in the chat after the standard line. Keep it to what happens next.</span></label>

      <div class="modal-actions">
        <button type="button" class="btn" data-close>Cancel</button>
        <button class="btn danger" id="sf-go">Send to Security</button>
      </div>
    </form>`);

  const form = $('#sf-form', root);
  const noteWrap = $('#sf-note-wrap', root);
  const syncNote = () => { noteWrap.hidden = form.tell.value !== 'yes'; };
  $$('[name=tell]', root).forEach((r) => r.addEventListener('change', syncNote));
  syncNote();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const btn = $('#sf-go', root);
    btn.disabled = true;
    attempt(async () => {
      const tell = form.tell.value === 'yes';
      await api('POST', `/api/admin/support/chats/${c.id}/flag-security`, {
        reason: form.reason.value, tell, note: tell ? form.note.value : '',
      });
      toast(tell ? `Sent to Security. ${u.username} has been told it is being reviewed.` : 'Sent to Security. The customer has not been told.');
      close();
      agentChat.customer = null;
      openAgentChat(c.id);
    }).catch(() => { btn.disabled = false; });
  });
}

function threatWarningHtml(t) {
  if (!t || t.flag === 'watch') return '';
  return `<div class="ac-threat ${t.flag === 'high' ? 'high' : ''}">
    ${ic('shield')} <b>${t.events} attack attempt${t.events === 1 ? '' : 's'} from this account</b> in the last 24 hours
    <div class="small">${esc(t.categories.join(', '))}</div>
    <div class="small muted">${esc(t.labels.slice(0, 4).join(' · '))}</div>
    <div class="small" style="margin-top:6px">Do not run, open or paste anything they send. Nothing they sent has worked
      — the chat escapes everything on output.</div>
    ${hasPerm('security.view') ? '<a class="small" href="#security">See the full timeline</a>' : ''}
  </div>`;
}

function redrawAgentMessages() {
  const el = $('#ac-messages');
  if (!el || !agentChat.current) return;
  el.innerHTML = chatMessagesHtml(agentChat.current, 'staff');
  scrollChat(el);
}

/** A live "chat" event for staff. */
function onAgentChatEvent(ev) {
  const open = agentChat.current && agentChat.current.id === ev.chatId && $('#ac-main');
  if (ev.type === 'new') {
    toast(`New support chat from ${ev.chat.username}: ${ev.chat.subject.slice(0, 60)}`);
  }
  if (ev.type === 'new' || ev.type === 'message') {
    if (ev.chat) {
      const i = agentChat.list.findIndex((c) => c.id === ev.chatId);
      if (i >= 0) agentChat.list[i] = { ...ev.chat, unread: open ? 0 : ev.chat.unread };
      else if (agentChat.filter === 'active') agentChat.list.unshift(ev.chat);
      agentChat.list.sort((a, b) => (b.status === 'open') - (a.status === 'open') || b.updatedAt - a.updatedAt);
      setAgentBadge(agentChat.list.filter((c) => c.status === 'open').length);
      drawAgentList();
    }
    if (open && ev.message) {
      const c = agentChat.current;
      if (!c.messages.some((m) => m.id === ev.message.id)) c.messages.push(ev.message);
      if (ev.message.from === 'system') openAgentChat(c.id, { quiet: true });
      else redrawAgentMessages();
      $('#ac-typing')?.classList.add('hidden');
      if (ev.message.from === 'customer' && document.visibilityState === 'visible') api('POST', `/api/support/chats/${c.id}/read`).catch(() => {});
    }
  } else if (ev.type === 'typing' && ev.side === 'customer' && open) {
    const t = $('#ac-typing');
    if (!t) return;
    t.textContent = `${ev.name} is typing…`;
    t.classList.remove('hidden');
    clearTimeout(agentChat.typingTimer);
    agentChat.typingTimer = setTimeout(() => t.classList.add('hidden'), 4500);
  }
}
