'use strict';
// Progressive enhancements for Staff Console → Mail. The normal mailbox remains usable without this script.
(() => {
  const REFRESH_MS = 8000;
  const NEAR_BOTTOM_PX = 80;
  let busy = false;
  let lastThreadVersion = '';

  function quoteParts(value) {
    const text = String(value || '');
    const lines = text.split('\n');
    const marker = lines.findIndex((line) =>
      /^\s*(?:On .{3,200}wrote:|[- ]*Original Message[- ]*|Begin forwarded message:)\s*$/i.test(line)
      || /^\s*>/.test(line),
    );
    if (marker <= 0) return null;
    const main = lines.slice(0, marker).join('\n').trim();
    const quoted = lines.slice(marker).join('\n').trim();
    return main && quoted ? { main, quoted } : null;
  }

  function renderEnhancedBody(value) {
    const parts = quoteParts(value);
    if (!parts) return renderMailBody(value);
    return `${renderMailBody(parts.main)}<details class="tm-quoted"><summary>Show quoted email</summary><div class="tm-quoted-body">${renderMailBody(parts.quoted)}</div></details>`;
  }

  function uniqueMessages(messages) {
    const seen = new Set();
    return (Array.isArray(messages) ? messages : []).filter((message, index) => {
      const key = message && message.id ? String(message.id) : `${message?.dir || ''}:${message?.at || ''}:${index}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function messageHtml(message, thread) {
    const sender = message.dir === 'out'
      ? `${message.by || 'Tree Host'} (${message.from || 'Tree Host'})`
      : message.fromName ? `${message.fromName} <${message.from}>` : message.from;
    const attachments = message.attachments && message.attachments.length
      ? `<div class="tm-att small muted">${ic('clip')} ${message.attachments.map((a) => `${esc(a.name)}${a.size ? ` (${mailSize(a.size)})` : ''}`).join(' · ')}<br><span>Attachments stay in Resend (Emails → Receiving).</span></div>`
      : '';
    const authWarning = message.dir === 'in' && message.auth
      && [message.auth.spf, message.auth.dkim, message.auth.dmarc].includes('fail')
      ? `<div class="tm-warn small">${ic('alert')} This email failed sender checks (SPF/DKIM/DMARC). Treat links and requests with caution.</div>`
      : '';
    return `<article class="tm-msg ${message.dir || 'in'}"><div class="tm-msg-head"><b>${esc(sender || 'Unknown sender')}</b><span class="small muted">${esc(new Date(message.at).toLocaleString())}</span></div>${authWarning}<div class="tm-body">${message.hasHtml && typeof mailBodyHtml === 'function' ? mailBodyHtml(thread, message) : renderEnhancedBody(message.text || '(empty email)')}</div>${attachments}</article>`;
  }

  function threadVersion(thread) {
    return JSON.stringify(uniqueMessages(thread.messages).map((m) => [m.id, m.at, m.dir, m.text, m.attachments]));
  }

  function statusNode() {
    const main = document.querySelector('#tm-main');
    if (!main) return null;
    let status = main.querySelector('#tm-live-status');
    if (!status) {
      status = document.createElement('div');
      status.id = 'tm-live-status';
      status.className = 'tm-live-status small muted';
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
      const thread = main.querySelector('#tm-thread');
      if (thread) main.insertBefore(status, thread);
      else main.prepend(status);
    }
    return status;
  }

  function setStatus(message, isError = false) {
    const status = statusNode();
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('error', isError);
    status.hidden = !message;
  }

  async function refresh() {
    if (busy || teamMail.bulkBusy || !document.querySelector('#tm-list') || !teamMail.info || document.visibilityState === 'hidden') return;
    busy = true;

    try {
      const listLoaded = await loadMailList();
      if (!listLoaded) {
        setStatus('Could not update the inbox. Your current view is unchanged; retrying shortly.', true);
        return;
      }
      const match = /^#mail\/([^/?#]+)/.exec(location.hash);
      // Only conversation ids (12 hex characters) are emails; "accounts" and other pages have nothing to refresh.
      if (!match || !/^[0-9a-f]{12}$/i.test(match[1]) || !teamMail.current || teamMail.current.id !== match[1]) {
        setStatus('');
        return;
      }
      const id = match[1];
      if (teamMail.bulkBusy) return;
      let thread;
      try {
        thread = await api('GET', `/api/admin/mail/${encodeURIComponent(id)}`);
      } catch (e) {
        // Deleted (by you in another tab, or a teammate) or no longer yours to see: leave it, stop asking for it.
        if (teamMail.current?.id !== id || location.hash !== `#mail/${id}`) return;
        if (e && e.status === 404) {
          teamMail.current = null;
          history.replaceState(null, '', '#mail');
          const main = document.querySelector('#tm-main');
          if (main) main.innerHTML = `<div class="ac-empty">${ic('mail')}<p>That conversation was deleted or moved.<br><span class="muted small">Pick another email on the left.</span></p></div>`;
          setStatus('');
          return;
        }
        throw e;
      }
      if (teamMail.current?.id !== id || location.hash !== `#mail/${id}`) return;
      if (!thread) {
        setStatus('Could not refresh this email. Retrying shortly.', true);
        return;
      }
      const container = document.querySelector('#tm-thread');
      if (!container) return;
      const version = threadVersion(thread);
      if (version !== lastThreadVersion) {
        const wasNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < NEAR_BOTTOM_PX;
        const oldHeight = container.scrollHeight;
        const oldTop = container.scrollTop;
        const messages = uniqueMessages(thread.messages);
        container.innerHTML = messages.map((m) => messageHtml(m, thread)).join('');
        lastThreadVersion = version;
        container.scrollTop = wasNearBottom ? container.scrollHeight : oldTop + (container.scrollHeight - oldHeight);
      }
      teamMail.current = thread;
      setStatus('');
    } catch (error) {
      console.warn('Mailbox background refresh failed', error);
      setStatus('Could not refresh the inbox. Retrying shortly.', true);
    } finally {
      busy = false;
    }
  }

  function addStyles() {
    if (document.getElementById('tm-live-styles')) return;
    const style = document.createElement('style');
    style.id = 'tm-live-styles';
    style.textContent = '.tm-quoted{margin-top:14px;border-left:3px solid var(--border);padding:8px 12px;color:var(--muted);font-size:12px}.tm-quoted summary{cursor:pointer;color:var(--muted);user-select:none}.tm-quoted-body{padding-top:10px}.tm-live-status{padding:4px 16px}.tm-live-status[hidden]{display:none}.tm-live-status.error{color:var(--danger,#d44)}';
    document.head.appendChild(style);
  }

  function begin() {
    addStyles();
    if (window.__treeHostMailRefresh) clearInterval(window.__treeHostMailRefresh);
    window.__treeHostMailRefresh = setInterval(refresh, REFRESH_MS);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refresh();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true });
  else begin();
  window.addEventListener('hashchange', () => { lastThreadVersion = ''; refresh(); });
})();
