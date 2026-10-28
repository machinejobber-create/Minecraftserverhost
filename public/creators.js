'use strict';
// Creator earnings: the dashboard panel for the creator's OWN account (user.creatorOwner, set by
// staff or on accepting their application; accounts that only signed up through the link don't get it). Data comes from /api/creators/me — the AUTHENTICATED
// endpoint, tied to the signed-in account, which is the only surface that carries money
// amounts (daniel, CREATORS-T16: the public lookup is non-sensitive aggregates only). The
// endpoint has no per-IP rate limit, but the fetch is still once per modal open and only
// re-fetched through the explicit Refresh button — never automatically.
// Loaded before app.js; uses app.js/team.js helpers ($, esc, ic, api, toast, money, openModal, state) at call time.

// The client-side copy of the creator tier ladder (src/creators.js TIER_LADDER). Deployments
// can override the ladder server-side (settings.creatorTiers), in which case the server's
// tier label still wins — this copy is only used to show progress to the next tier.
const CREATOR_TIER_LADDER = [
  { id: 'bronze', label: 'Bronze', percent: 10, minPaying: 0 },
  { id: 'silver', label: 'Silver', percent: 15, minPaying: 5 },
  { id: 'gold', label: 'Gold', percent: 20, minPaying: 25 },
];

// In-memory cache: one fetch per open unless Refresh is pressed. Cleared on sign-out
// indirectly (a fresh page load) — a code that stops resolving is handled per fetch below.
let creatorLookupCache = null; // { at, data } | null

// The public promo inbox, learned once from /api/site (the page already fetches it for the
// footer); the payout-request mailto needs a PUBLIC address — publicUser deliberately has
// no email on it.
let creatorPromoEmail = null;
if (typeof fetch === 'function') {
  fetch('/api/site').then((r) => r.json()).then((site) => { creatorPromoEmail = site.promoEmail || null; }).catch(() => {});
}

async function fetchCreatorMe() {
  const data = await api('GET', '/api/creators/me');
  creatorLookupCache = { at: Date.now(), data };
  return data;
}

function creatorNextTier(tierId) {
  const i = CREATOR_TIER_LADDER.findIndex((t) => t.id === tierId);
  return i >= 0 && i + 1 < CREATOR_TIER_LADDER.length ? CREATOR_TIER_LADDER[i + 1] : null;
}

/** A video description for the creator to paste: only what the site states, plus the disclosure line. */
function creatorDescription(data, link) {
  const vc = data.viewerCode && data.viewerCode.active ? data.viewerCode : null;
  const staging = !!(state.me && state.me.staging);
  return [
    `🌳 Tree Host: Minecraft server hosting${staging ? ' (launching soon)' : ''}. Servers sleep when nobody's online, plans from $5 a month.`,
    `👉 ${link}${vc ? ` (${vc.percentOff}% off your first payment with code ${vc.code})` : ''}`,
    '',
    'I earn a commission if you sign up through my link.',
  ].join('\n');
}

/** Fills the creator kit card: every file, grouped by folder, each with its own download link. */
async function loadCreatorKit(root) {
  const box = $('#kit-files', root);
  const mb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  try {
    const kit = await api('GET', '/api/creators/me/kit');
    if (!kit.files.length) {
      $('#kit-total', root).textContent = '';
      box.closest('#creator-kit').querySelectorAll('.btn').forEach((b) => b.remove());
      box.closest('details').replaceWith(Object.assign(document.createElement('p'), { className: 'small muted', textContent: "The kit isn't on this server right now. Ask us on Discord and we'll send you the files." }));
      return;
    }
    $('#kit-total', root).textContent = `${kit.files.length} files · ${mb(kit.totalBytes)}`;
    const groups = new Map();
    for (const f of kit.files) {
      const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : 'Guide';
      if (!groups.has(dir)) groups.set(dir, []);
      groups.get(dir).push(f);
    }
    box.innerHTML = [...groups].map(([dir, files]) => `<div><div class="small" style="font-weight:600">${esc(dir)}</div>${files
      .map((f) => `<div class="row small" style="justify-content:space-between;gap:8px"><a href="/api/creators/me/kit/file?path=${encodeURIComponent(f.path)}" download>${esc(f.path.split('/').pop())}</a><span class="muted">${mb(f.size)}</span></div>`)
      .join('')}</div>`).join('');
  } catch (e) {
    box.innerHTML = `<span class="small muted">${esc(e.message)}</span>`;
  }
}

function creatorActivityItem(e) {
  return `<div class="act-item">
    <span class="act-icon">${ic('sparkle')}</span>
    <div class="act-text">${esc(e.label)}
      <div class="small muted" title="${esc(new Date(e.at).toLocaleString())}">${timeAgo(e.at)} · ${e.amountCents < 0 ? '-' : ''}${money(Math.abs(e.amountCents))}</div>
    </div>
  </div>`;
}

const CREATOR_PAYOUT_OPTIONS = [
  ['paypal', 'PayPal'], ['venmo', 'Venmo'], ['iban', 'Bank transfer (IBAN)'], ['stripe', 'Stripe'],
  ['cashapp', 'Cash App'], ['kofi', 'Ko-fi'], ['bmac', 'Buy Me a Coffee'],
];
const dayText = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
// Methods paid to a public page or tag: one shared "handle" field, relabelled per method.
const CREATOR_HANDLE_FIELDS = {
  bmac: ['Your Buy Me a Coffee page', 'buymeacoffee.com/yourname'],
  kofi: ['Your Ko-fi page', 'ko-fi.com/yourname'],
  cashapp: ['Your $cashtag', '$yourname'],
  venmo: ['Your Venmo username', '@yourname'],
};
// The stream card's layouts (overlay/creator.js LAYOUTS): id, name, OBS source width and height.
const CREATOR_CARD_LAYOUTS = [['card', 'Card', 1000, 300], ['bar', 'Bar (top or bottom)', 1000, 100], ['compact', 'Compact (a corner)', 520, 160], ['tall', 'Tall (beside chat)', 340, 520]];
const CREATOR_PAYOUT_MINS = [500, 1000, 2500, 5000, 10000];
// Where the creator's bank account is, for Stripe Connect (Stripe asks for everything else on its own pages).
const CREATOR_STRIPE_COUNTRIES = [
  ['US', 'United States'], ['CA', 'Canada'], ['GB', 'United Kingdom'], ['IE', 'Ireland'], ['AU', 'Australia'], ['NZ', 'New Zealand'],
  ['DE', 'Germany'], ['FR', 'France'], ['NL', 'Netherlands'], ['BE', 'Belgium'], ['ES', 'Spain'], ['IT', 'Italy'], ['PT', 'Portugal'],
  ['AT', 'Austria'], ['CH', 'Switzerland'], ['SE', 'Sweden'], ['NO', 'Norway'], ['DK', 'Denmark'], ['FI', 'Finland'], ['PL', 'Poland'],
  ['CZ', 'Czech Republic'], ['SG', 'Singapore'], ['HK', 'Hong Kong'], ['JP', 'Japan'], ['MX', 'Mexico'], ['BR', 'Brazil'],
];

/** "Connect with Stripe": the automatic way. Shown when the site has Stripe set up. */
function creatorStripeConnectHtml(data) {
  // Connect is off on Tree Host's own Stripe account, so the button cannot work. Saying so beats
  // hiding it silently: a creator who was told to use Stripe and cannot find it assumes they are
  // looking in the wrong place.
  if (data.stripeConnectOff) {
    return `<div class="card stack" style="margin:0;padding:12px 14px">
      <div><b>Stripe payouts are off for a moment</b></div>
      <p class="hint small" style="margin:0">${esc(data.stripeConnectOff)}</p>
    </div>`;
  }
  if (!data.stripeConnect) return '';
  return `<div class="card stack" style="margin:0;padding:12px 14px">
      <div><b>Get paid automatically with Stripe</b> <span class="badge green">recommended</span></div>
      <p class="hint small" style="margin:0">Connect a Stripe account (free, takes a few minutes on Stripe's site). Once your balance reaches your minimum, Tree Host sends it to your bank by itself. Your bank details stay with Stripe, never with us.</p>
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:end">
        ${data.stripeStarted ? '' : `<label class="field" style="margin:0;min-width:200px">Your bank account is in
          <select id="creator-stripe-country">${CREATOR_STRIPE_COUNTRIES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`}
        <button class="btn sm primary" id="creator-stripe-connect">${data.stripeStarted ? 'Finish connecting Stripe' : 'Connect with Stripe'}</button>
      </div>
    </div>`;
}

/**
 * A mock stream (1920 x 1080, scaled to fit) with the creator's real card on it: a game, a webcam and a chat panel, so
 * they can try each layout and corner and see what fits their setup before adding it to OBS.
 */
function creatorCardPreview(code) {
  const STAGE = { w: 1920, h: 1080 };
  const M = 24; // the card's margin from the edge, on a 1920 x 1080 stream
  const POS = {
    'top-left': ['Top left', (w, h) => [M, M]],
    'top-right': ['Top right', (w, h) => [STAGE.w - w - M, M]],
    'bottom-left': ['Bottom left', (w, h) => [M, STAGE.h - h - M]],
    'bottom-right': ['Bottom right', (w, h) => [STAGE.w - w - M, STAGE.h - h - M]],
    top: ['Top', (w, h) => [(STAGE.w - w) / 2, M]],
    bottom: ['Bottom', (w, h) => [(STAGE.w - w) / 2, STAGE.h - h - M]],
  };
  let layout = 'card', pos = 'bottom-left';
  const { root } = openModal(`
    <h2>${ic('eye')} Your stream card on a stream</h2>
    <p class="muted" style="margin-top:-6px">Your real card on a pretend stream. Try the layouts and corners, and turn on what your stream has, to see what fits.
      Before launch it flips to the launch fund side every few seconds.</p>
    <div class="row" style="gap:6px;flex-wrap:wrap" id="cp-layouts">${CREATOR_CARD_LAYOUTS.map(([id, label]) => `<button class="btn sm" data-layout="${id}">${esc(label)}</button>`).join('')}</div>
    <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px" id="cp-pos"></div>
    <div class="row" style="gap:14px;flex-wrap:wrap;margin-top:6px">
      <label class="check small"><input type="checkbox" id="cp-cam" checked> Webcam / VTuber</label>
      <label class="check small"><input type="checkbox" id="cp-chat" checked> Chat</label>
    </div>
    <div id="cp-stage" style="position:relative;width:100%;aspect-ratio:16/9;margin-top:10px;border-radius:10px;overflow:hidden;border:1px solid var(--border);
      background:linear-gradient(rgba(255,255,255,.04) 1px,transparent 1px) 0 0/40px 40px,linear-gradient(90deg,rgba(255,255,255,.04) 1px,transparent 1px) 0 0/40px 40px,linear-gradient(160deg,#3a6ea5 0%,#6aa0d8 45%,#5c9b4c 46%,#4a7d3c 70%,#6b4f33 71%,#5a412b 100%)">
      <div id="cp-cam-box" style="position:absolute;display:flex;align-items:center;justify-content:center;background:#20262c;border:2px solid #46c37b;border-radius:8px;color:#c9d6cd;font:600 12px system-ui">Webcam</div>
      <div id="cp-chat-box" style="position:absolute;background:rgba(10,14,12,.82);border:1px solid rgba(255,255,255,.15);border-radius:8px;color:#c9d6cd;font:12px system-ui;padding:8px;overflow:hidden">
        <b>Chat</b><div style="opacity:.8;margin-top:6px;line-height:1.7">steve: gg<br>alex: what host is that?<br>sam: !discord<br>kim: lol</div></div>
      <iframe id="cp-frame" title="Your stream card" style="position:absolute;left:0;top:0;border:0;background:transparent;color-scheme:normal;transform-origin:0 0;pointer-events:none"></iframe>
    </div>
    <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px">
      <span class="small muted">OBS Browser source: <b id="cp-size"></b></span>
      <span class="copy small" id="cp-url" title="Click to copy" style="font-family:var(--mono)"></span>
    </div>
    <div class="modal-actions"><button class="btn" data-close>Close</button><button class="btn primary" id="cp-copy">${ic('clip')} Copy this link</button></div>`);
  const stage = $('#cp-stage', root), frame = $('#cp-frame', root);
  const urlFor = () => `${location.origin}/overlay/creator.html?code=${encodeURIComponent(code)}${layout === 'card' ? '' : `&layout=${layout}`}`;
  const draw = (reload) => {
    const [, , w, h] = CREATOR_CARD_LAYOUTS.find(([id]) => id === layout);
    const scale = stage.clientWidth / STAGE.w;
    // where things sit on a 1920 x 1080 stream, scaled to the preview
    const box = (el, x, y, bw, bh) => Object.assign(el.style, { left: `${x * scale}px`, top: `${y * scale}px`, width: `${bw * scale}px`, height: `${bh * scale}px` });
    box($('#cp-cam-box', root), 40, 600, 640, 360);
    box($('#cp-chat-box', root), STAGE.w - 460, 40, 420, 700);
    $('#cp-cam-box', root).style.display = $('#cp-cam', root).checked ? 'flex' : 'none';
    $('#cp-chat-box', root).style.display = $('#cp-chat', root).checked ? 'block' : 'none';
    const allowed = layout === 'bar' ? ['top', 'bottom'] : ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
    if (!allowed.includes(pos)) pos = layout === 'bar' ? 'bottom' : 'bottom-left';
    $('#cp-pos', root).innerHTML = allowed.map((p) => `<button class="btn sm${p === pos ? ' primary' : ''}" data-pos="${p}">${POS[p][0]}</button>`).join('');
    $$('[data-layout]', root).forEach((b) => b.classList.toggle('primary', b.dataset.layout === layout));
    const [x, y] = POS[pos][1](w, h);
    Object.assign(frame.style, { width: `${w}px`, height: `${h}px`, transform: `translate(${x * scale}px, ${y * scale}px) scale(${scale})` });
    if (reload) frame.src = `${urlFor()}&every=6`;
    $('#cp-size', root).textContent = `${w} × ${h}`;
    $('#cp-url', root).textContent = urlFor().replace(/^https?:\/\//, '');
  };
  $('#cp-layouts', root).addEventListener('click', (e) => { const b = e.target.closest('[data-layout]'); if (b) { layout = b.dataset.layout; draw(true); } });
  $('#cp-pos', root).addEventListener('click', (e) => { const b = e.target.closest('[data-pos]'); if (b) { pos = b.dataset.pos; draw(false); } });
  $('#cp-cam', root).addEventListener('change', () => draw(false));
  $('#cp-chat', root).addEventListener('change', () => draw(false));
  const copy = () => navigator.clipboard.writeText(urlFor()).then(() => toast('Link copied: add it to OBS as a Browser source')).catch(() => {});
  $('#cp-copy', root).addEventListener('click', copy);
  $('#cp-url', root).addEventListener('click', copy);
  window.addEventListener('resize', () => draw(false), { once: true });
  requestAnimationFrame(() => draw(true));
}

/** The Payouts card body: the connected account and its status, or the button to connect one. */
function creatorPayoutHtml(data) {
  const p = data.payout;
  const bal = data.stats.balanceCents;
  if (!p) {
    return `${data.payoutRetired ? `<div class="warn-box small">${esc(data.payoutRetired)}</div>` : ''}<p class="hint" style="margin:0">${esc(data.payoutHint)}</p>
      ${creatorStripeConnectHtml(data)}
      <div><button class="btn sm${data.stripeConnect ? '' : ' primary'}" id="creator-payout-connect">${ic('plus')} ${data.stripeConnect ? 'Use PayPal, a bank transfer or another method' : 'Connect a payout account'}</button></div>
      <form id="creator-payout-form" class="stack hidden"></form>`;
  }
  // Stripe, PayPal, Venmo and bank transfers (when their keys are set) are sent by Tree Host itself; the rest by the team.
  const auto = p.automatic;
  const way = p.onTheWay
    ? `<p class="hint" style="margin:0"><b>${money(p.onTheWay.amountCents)} is on its way</b> through ${esc(p.label)}.${p.onTheWay.reason ? ` ${esc(p.onTheWay.reason)}.` : ' It usually lands within minutes (bank transfers: 1 to 2 working days).'}</p>`
    : '';
  const status = p.blocked
    ? `<b>${esc(p.blocked)}</b>`
    : !p.auto
      ? `Payouts are paused. Turn them on to be paid once your balance reaches ${money(p.minCents)}.`
      : p.problem
        ? `<b>Your ${money(bal)} payout is waiting.</b> ${esc(p.problem)}`
        : p.due
          ? auto
            ? `<b>Your ${money(bal)} payout is being sent through ${esc(p.rail || p.label)}.</b> Nothing for you to do.`
            : `<b>Your ${money(bal)} payout is due.</b> The team sends it to your ${esc(p.label)}${p.deskBy ? ` by ${dayText(p.deskBy)}` : ' within a few days'}. Nothing for you to do.`
          : bal > 0
            ? `${money(p.minCents - bal)} more and your balance is ${auto ? 'sent automatically' : 'paid out'} (minimum ${money(p.minCents)}).`
            : `Your balance is ${auto ? 'sent automatically' : 'paid out by the team'} once it reaches ${money(p.minCents)}.`;
  const faster = !auto && !p.blocked && data.automaticMethods && ['paypal', 'venmo', 'iban'].some((m) => data.automaticMethods[m])
    ? `<p class="hint small" style="margin:0">Want it the moment it's due? ${esc(((a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0]))(['paypal', 'venmo', 'iban'].filter((m) => data.automaticMethods[m]).map((m) => ({ paypal: 'PayPal', venmo: 'Venmo', iban: 'bank transfer' })[m])))} payouts are sent automatically: press Change.</p>`
    : '';
  return `<div class="row" style="gap:10px;align-items:center;flex-wrap:wrap">
      <span class="badge green">Connected</span>${auto ? ' <span class="badge blue">automatic</span>' : ''}
      <b>${esc(p.destination)}</b>
    </div>
    ${way}
    <p class="hint" style="margin:0">${status}</p>
    ${faster}
    ${p.connected ? '' : creatorStripeConnectHtml({ ...data, stripeStarted: data.stripeStarted })}
    <div class="row" style="gap:8px;flex-wrap:wrap">
      <button class="btn sm" id="creator-payout-change">Change</button>
      <button class="btn sm" id="creator-payout-auto">${p.auto ? 'Pause payouts' : 'Turn payouts on'}</button>
      <button class="btn sm danger" id="creator-payout-remove">Disconnect</button>
    </div>
    <form id="creator-payout-form" class="stack hidden"></form>`;
}

function creatorPayoutForm(data) {
  const p = data.payout || {};
  const lim = data.payoutLimits || { defaultCents: 1000 };
  const method = p.method && !(p.connected && data.stripeConnect) ? p.method : 'paypal';
  // With Stripe Connect on, Stripe is connected with its own button, not typed in here.
  const options = data.stripeConnect ? CREATOR_PAYOUT_OPTIONS.filter(([v]) => v !== 'stripe') : CREATOR_PAYOUT_OPTIONS;
  const min = p.minCents || lim.defaultCents;
  const auto = data.automaticMethods || {};
  const mins = CREATOR_PAYOUT_MINS.includes(min) ? CREATOR_PAYOUT_MINS : [...CREATOR_PAYOUT_MINS, min].sort((a, b) => a - b);
  return `
    <div class="field">Pay me with
      <div class="pay-opts">
        ${options.map(([v, l]) => `<label class="pay-opt"><input type="radio" name="method" value="${v}" ${v === method ? 'checked' : ''}> ${l}${auto[v] ? ' <span class="badge blue" title="Sent automatically the moment your balance reaches your minimum">automatic</span>' : ''}</label>`).join('')}
      </div>
    </div>
    <label class="field" data-for="paypal">PayPal email<input type="email" name="paypalEmail" maxlength="254" autocomplete="email" placeholder="you@example.com"></label>
    <label class="field" data-for="stripe">Email of your Stripe account<input type="email" name="stripeEmail" maxlength="254" autocomplete="email" placeholder="you@example.com"></label>
    <label class="field" data-for="bmac kofi cashapp venmo"><span id="creator-handle-label">Your page</span><input type="text" name="handle" maxlength="80" autocomplete="off" spellcheck="false" value="${esc(p.handle || '')}"></label>
    <div class="stack" data-for="iban">
      <label class="field">Account holder name<input type="text" name="holder" maxlength="70" autocomplete="name" placeholder="As your bank has it"></label>
      <label class="field">IBAN<input type="text" name="iban" maxlength="42" autocomplete="off" spellcheck="false" placeholder="DE89 3704 0044 0532 0130 00" style="font-family:var(--mono)"></label>
    </div>
    <label class="field" style="max-width:280px">Pay me once my balance reaches
      <select name="minCents">${mins.map((c) => `<option value="${c}" ${c === min ? 'selected' : ''}>${money(c)}</option>`).join('')}</select>
    </label>
    <label class="check small"><input type="checkbox" name="auto" ${p.auto === false ? '' : 'checked'}> Pay me once my balance reaches it, without me having to ask</label>
    <p class="hint small" style="margin:0">${Object.values(auto).some(Boolean) ? 'Methods marked automatic are sent by Tree Host the moment your balance reaches your minimum. With the others, the team sends it within 3 days of it being due.' : 'The team sends your payout within 3 days of it being due.'} ${p.method ? 'For your safety, enter the full details again to change them. ' : ''}We email your account whenever the payout account changes.</p>
    <div class="row" style="gap:8px;justify-content:flex-end;margin-top:4px"><button type="button" class="btn sm" id="creator-payout-cancel">Cancel</button><button class="btn sm primary">Save payout account</button></div>`;
}

function wireCreatorPayout(root, data, redraw) {
  const form = $('#creator-payout-form', root);
  const connect = $('#creator-payout-connect', root);
  const openForm = () => {
    form.innerHTML = creatorPayoutForm(data);
    form.classList.remove('hidden');
    if (connect) connect.classList.add('hidden');
    const sync = () => {
      const m = $('[name=method]:checked', form).value;
      $$('[data-for]', form).forEach((el) => el.classList.toggle('hidden', !el.dataset.for.split(' ').includes(m)));
      const hf = CREATOR_HANDLE_FIELDS[m];
      if (hf) {
        $('#creator-handle-label', form).textContent = hf[0];
        $('[name=handle]', form).placeholder = hf[1];
      }
    };
    $$('[name=method]', form).forEach((r) => r.addEventListener('change', sync));
    sync();
    $('#creator-payout-cancel', form).addEventListener('click', () => {
      form.classList.add('hidden');
      form.innerHTML = '';
      if (connect) connect.classList.remove('hidden');
    });
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    attempt(async () => {
      const r = await api('PUT', '/api/creators/me/payout', { ...f, minCents: Number(f.minCents), auto: !!f.auto });
      toast(r.payout.auto ? 'Payout account connected. You are paid once your balance reaches your minimum.' : 'Payout account saved');
      redraw(r.payout);
    });
  });
  const on = (sel, fn) => {
    const el = $(sel, root);
    if (el) el.addEventListener('click', fn);
  };
  on('#creator-payout-connect', openForm);
  // Off to Stripe's onboarding; it sends the creator back to /dashboard?creator=stripe (app.js checks it there).
  on('#creator-stripe-connect', () =>
    attempt(async () => {
      const country = $('#creator-stripe-country', root);
      const r = await api('POST', '/api/creators/me/stripe/connect', { country: country ? country.value : undefined });
      location.href = r.url;
    }));
  on('#creator-payout-change', openForm);
  // Pausing or resuming keeps the saved destination: only the flag (and the saved minimum) is sent.
  on('#creator-payout-auto', () =>
    attempt(async () => {
      const r = await api('PUT', '/api/creators/me/payout', { keep: true, auto: !data.payout.auto, minCents: data.payout.minCents });
      toast(r.payout.auto ? 'Payouts are on' : 'Payouts paused');
      redraw(r.payout);
    }));
  on('#creator-payout-remove', () => {
    if (!confirm("Disconnect your payout account? Your balance stays yours. You just won't be paid until you connect one again.")) return;
    attempt(async () => {
      await api('DELETE', '/api/creators/me/payout');
      toast('Payout account disconnected');
      redraw(null);
    });
  });
}

/**
 * The creator's own Discord webhook: their server hears about their referrals without them having
 * to come and look.
 *
 * The URL is never shown back, because the server never sends it: anyone holding it can post into
 * that channel. Once one is saved this card can only say that there is one, test it, or remove it.
 */
function creatorWebhookHtml() {
  const p = (state.me && state.me.user && state.me.user.creatorProfile) || {};
  const on = !!p.webhook;
  return `<div class="card stack" style="margin-top:12px">
    <div class="row" style="justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap">
      <h3 style="margin:0">${ic('discord')} Discord notifications</h3>
      ${on ? '<span class="badge green">Connected</span>' : ''}
    </div>
    <p class="hint" style="margin:0">Get a message in your own Discord when someone signs up through your link, when a
      referral's first payment earns you money, and when you reach a new tier. We only ever send the username they
      chose on Tree Host &mdash; never their email or anything else about them.</p>
    ${on ? `
      <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap">
        <span class="small">Posting to ${p.webhookChannel ? `<b>${esc(p.webhookChannel)}</b>` : 'your channel'}.</span>
        <button class="btn sm" id="cw-test">${ic('bolt')} Send a test</button>
        <button class="btn sm danger" id="cw-remove">Remove</button>
      </div>` : `
      <form id="cw-form" class="stack" style="gap:8px">
        <label class="field">Webhook URL
          <input type="password" name="url" maxlength="300" autocomplete="off" spellcheck="false" placeholder="https://discord.com/api/webhooks/..."></label>
        <label class="field" style="max-width:260px">Channel name <span class="muted small" style="font-weight:400">optional, just so you remember</span>
          <input type="text" name="channel" maxlength="60" placeholder="#tree-host"></label>
        <p class="hint" style="margin:0">In Discord: <b>Server Settings</b> &rarr; <b>Integrations</b> &rarr; <b>Webhooks</b>
          &rarr; <b>New Webhook</b>, pick a channel, then <b>Copy Webhook URL</b>. We send a test message when you save,
          so you know straight away that it works.</p>
        <div><button class="btn primary" id="cw-save">Connect Discord</button></div>
      </form>`}
  </div>`;
}

/** The webhook card's buttons. Re-bound on every draw, like everything else in this window. */
function wireCreatorWebhook(body, redraw) {
  const refresh = async () => {
    const me = await api('GET', '/api/auth/me').catch(() => null);
    if (me && me.user) state.me.user = me.user;
    redraw();
  };
  $('#cw-form', body)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $('#cw-save', body);
    btn.disabled = true;
    try {
      await api('PUT', '/api/account/creator-webhook', { url: f.url.value.trim(), channel: f.channel.value.trim() });
      toast('Connected. Check Discord for the test message.');
      await refresh();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
  $('#cw-test', body)?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      await api('POST', '/api/account/creator-webhook/test');
      toast('Sent. Check Discord.');
    } catch (err) {
      toast(err.message, 'error');
      await refresh();
    }
    e.target.disabled = false;
  });
  $('#cw-remove', body)?.addEventListener('click', async () => {
    if (!confirm('Stop sending notifications to Discord?')) return;
    try {
      await api('PUT', '/api/account/creator-webhook', { remove: true });
      toast('Removed.');
      await refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

/**
 * What changed since the version this creator last agreed to.
 *
 * Being asked to agree again to several pages of legal text, with nothing to say what moved, is how
 * people click yes without reading. That is worth nothing to them and nothing to us: a creator who
 * has not read it cannot follow it. Each line names the section it happened in, so anyone who wants
 * the actual words knows where to look.
 *
 * Shown only to someone re-agreeing. There is no "what changed" for a creator reading it for the
 * first time, and pretending otherwise would be noise.
 */
function agreementChangesHtml(ch) {
  if (!ch || !(ch.added || []).length && !(ch.changed || []).length) return '';
  const group = (title, items, icon) => (items || []).length ? `
      <div class="ac-chg-group">
        <b class="small">${icon} ${title}</b>
        <ul style="margin:6px 0 0;padding-left:20px;line-height:1.55">
          ${items.map((i) => `<li>${esc(i.text)} <span class="small muted">(${esc(i.section)})</span></li>`).join('')}
        </ul>
      </div>` : '';
  return `<div class="card stack ac-changes">
    <h3 style="margin:0;font-size:16px">${ic('scroll')} What changed in version ${esc(ch.version)}</h3>
    ${ch.summary ? `<p class="hint" style="margin:0">${esc(ch.summary)}</p>` : ''}
    ${group('New', ch.added, ic('plus'))}
    ${group('Reworded', ch.changed, ic('refresh'))}
    <p class="small muted" style="margin:0">You last agreed to version ${esc(ch.previous)}. The full text is linked below; this list is a summary, and the agreement itself is what counts.</p>
  </div>`;
}

/** The Creator Agreement, before anything else on the dashboard: the main rules, the full text, and a signature. */
function creatorAgreementHtml(data) {
  const a = data.agreement;
  return `
    ${a.previous ? `<div class="warn-box">The Creator Agreement has changed. Read the new version and agree to keep using your dashboard and be paid.${a.changes ? ' Here is what moved.' : ''}</div>` : ''}
    ${agreementChangesHtml(a.changes)}
    <div class="card stack">
      <h3 style="margin:0">Before you start: the Creator Agreement</h3>
      <p class="hint" style="margin:0">Your link, discount code, kit and payouts open once you've agreed. While you're in the program:</p>
      <ul style="margin:0;padding-left:20px;line-height:1.6">
        <li><b>Every live stream</b> shows your Tree Host stream card on screen, for the whole stream. Pick the layout that fits around your webcam and chat: card, bar, compact or tall.</li>
        <li><b>Every video</b> has the Tree Host description from this dashboard in its description.</li>
        <li><b>Every video</b> has a Tree Host ad spot of <b>at least 30 seconds</b>, in its first half (or first 5 minutes). Shorts of 60 seconds or less just need a mention and the link.</li>
        <li>You always say it's sponsored, and only say things about Tree Host that are true.</li>
        <li>If something's missing you get 7 days to fix it. If it isn't fixed, commission from that content can be cancelled and payouts held.</li>
      </ul>
      <p style="margin:0"><a href="${esc(a.url || '/creator-agreement')}" target="_blank" rel="noopener">${ic('scroll')} Read the full Creator Agreement</a> <span class="small muted">(version ${esc(a.version)})</span></p>
      <div class="stack" style="gap:6px">
        <b>First: how old are you?</b>
        <div class="row" style="gap:10px;flex-wrap:wrap" id="creator-age">
          ${(() => {
            // The account's birthday decides it when we know it (and the other choice isn't offered).
            const known = state.me && state.me.user && state.me.user.ageGroup;
            const adultOk = known !== 'minor', minorOk = known !== 'adult';
            return `${adultOk ? `<label class="pay-opt"><input type="radio" name="creator-age" value="adult" ${known === 'adult' ? 'checked' : ''}> I'm 18 or older</label>` : ''}
              ${minorOk ? `<label class="pay-opt"><input type="radio" name="creator-age" value="minor" ${a.guardian || known === 'minor' ? 'checked' : ''}> I'm 13 to 17</label>` : ''}`;
          })()}
        </div>
        <span class="small muted">Under 18? You don't agree yourself: we email your parent or guardian to approve it for you.</span>
      </div>
      <form id="creator-agree-form" class="stack hidden" style="margin-top:4px">
        <label class="check"><input type="checkbox" name="read"> <span>I have read the Creator Agreement (version ${esc(a.version)}), I agree to it, and I am 18 or older.</span></label>
        <label class="field" style="max-width:360px">Your full name, as your signature<input type="text" name="name" maxlength="70" autocomplete="name"></label>
        <div><button class="btn primary">Agree and open my dashboard</button></div>
      </form>
      <form id="creator-guardian-form" class="stack hidden" style="margin-top:4px">
        ${a.guardian ? `<div class="hint" style="margin:0"><b>Waiting for your ${esc(a.guardian.relationship)}.</b> ${a.guardian.unsent
          ? `We couldn't email ${esc(a.guardian.name)} at ${esc(a.guardian.email)} yet. We keep trying every hour and our team has been told, so you don't need to do anything.`
          : `We emailed ${esc(a.guardian.name)} at ${esc(a.guardian.email)} ${a.guardian.expired ? 'but the link has expired: send a new one' : 'a link to approve the agreement. Ask them to check their inbox and spam folder'}.`}</div>` : ''}
        <p class="hint" style="margin:0">You're under 18, so you can't agree yourself. We'll email your parent or legal guardian a link to read the agreement and approve it for you. Your dashboard opens once they have.</p>
        <div class="row" style="gap:10px;flex-wrap:wrap">
          <label class="field" style="flex:1;min-width:200px">Their full name<input type="text" name="gname" maxlength="70" value="${esc(a.guardian ? a.guardian.name : '')}"></label>
          <label class="field" style="width:170px">They are your<select name="grel"><option value="parent">Parent</option><option value="guardian">Legal guardian</option></select></label>
        </div>
        <label class="field" style="max-width:360px">Their email (not yours)<input type="email" name="gemail" maxlength="254" placeholder="parent@example.com"></label>
        <div><button class="btn primary">${a.guardian ? 'Send a new link' : 'Email my parent or guardian'}</button></div>
      </form>
      <div class="row" style="justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;border-top:1px solid var(--border);padding-top:10px">
        <span class="small muted">${a.deadline ? `Please answer by <b>${esc(new Date(a.deadline).toLocaleDateString())}</b>: after that your creator code is paused.` : ''}</span>
        <button type="button" class="btn sm" id="creator-agree-decline">I don't agree: leave the creator program</button>
      </div>
    </div>`;
}

/**
 * The agreement form's behaviour, wherever it's shown (the forced window on the dashboard, Creator earnings):
 * 18+ tick the box and sign; 13-17 can't, and email their parent or guardian instead. done(freshData) after either.
 */
function wireCreatorAgreement(root, data, done) {
  const agreeForm = $('#creator-agree-form', root);
  const guardianForm = $('#creator-guardian-form', root);
  const syncAge = () => {
    const picked = $('[name=creator-age]:checked', root);
    const minor = !!picked && picked.value === 'minor';
    agreeForm.classList.toggle('hidden', !picked || minor);
    guardianForm.classList.toggle('hidden', !minor);
    agreeForm.read.disabled = minor;
    if (minor) agreeForm.read.checked = false;
  };
  $$('[name=creator-age]', root).forEach((r) => r.addEventListener('change', syncAge));
  syncAge();
  guardianForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    attempt(async () => {
      const r = await api('POST', '/api/creators/me/agreement/guardian', { guardian: { name: f.gname.value, email: f.gemail.value, relationship: f.grel.value } });
      toast(r.guardian.unsent
        ? `We couldn't email your ${r.guardian.relationship} yet: we'll keep trying, and our team has been told. Your dashboard opens once they approve.`
        : `We emailed your ${r.guardian.relationship} at ${r.guardian.email}. Your dashboard opens once they approve.`);
      setCreatorAgreementTag('waiting');
      done(await fetchCreatorMe());
    });
  });
  // Saying no is leaving the program: the code stops earning, the account is a normal one, earned commission is paid.
  $('#creator-agree-decline', root).addEventListener('click', () => {
    if (!confirm("Leave the creator program? Your creator code stops earning commission and its viewer discount turns off. Commission you've already earned is still paid to you. Your Tree Host account and servers are not affected.")) return;
    attempt(async () => {
      const r = await api('POST', '/api/creators/me/agreement/decline', {});
      toast(r.owedCents > 0 ? `You've left the creator program. We'll still send you the ${money(r.owedCents)} you earned.` : "You've left the creator program.");
      setCreatorAgreementTag('declined');
      done(await fetchCreatorMe());
    });
  });
  agreeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    if (!f.read.checked) return toast('Tick the box to agree.', 'error');
    attempt(async () => {
      await api('POST', '/api/creators/me/agreement', { version: data.agreement.version, name: f.name.value, adult: true });
      toast('Thanks! You agreed to the Creator Agreement. A copy is in your email.');
      setCreatorAgreementTag('signed');
      done(await fetchCreatorMe());
    });
  });
}

/** The account's tag (next to the name) and the dot on Creator earnings, after the agreement changes. */
function setCreatorAgreementTag(status) {
  if (state.me && state.me.user) state.me.user.creatorAgreement = status;
  const navLink = document.getElementById('creator-link');
  if (navLink) navLink.classList.toggle('needs-agreement', status === 'unsigned' || status === 'waiting');
  if (typeof renderUserBox === 'function') renderUserBox();
}

/**
 * A window that can't be closed: no Close button, no Escape, no click outside. For the Creator Agreement, which a
 * creator has to answer before anything else on the dashboard.
 */
function openLockedModal(html) {
  const root = pageLayer('modal-root');
  root.innerHTML = `<div class="modal-bg" id="modal-bg"><div class="modal">${html}</div></div>`;
  return { root, close: () => (root.innerHTML = '') };
}

/**
 * On opening the dashboard: a creator who hasn't agreed to the current Creator Agreement (most often one who joined
 * before it existed, or after it changed) gets a pop-up straight away, not only when they open Creator earnings.
 * Closed with "Later", it comes back on their next visit (once per browser session), until they've agreed.
 */
async function creatorAgreementNudge() {
  if (!state.me?.user?.creatorOwner) return;
  const data = await fetchCreatorMe();
  const a = data && data.found && data.agreement;
  const link = document.getElementById('creator-link');
  if (link) link.classList.toggle('needs-agreement', !!(a && a.required));
  if (!a || !a.required) return;
  const waiting = a.guardian && !a.guardian.expired;
  // Not signed and not waiting for a parent: the agreement itself, every time the dashboard opens, and it can't be
  // closed. 18+ sign it; 13-17 send it to their parent or guardian (the one thing they can do), which closes it.
  if (!waiting) {
    const { root, close } = openLockedModal(`
      <h2>${ic('scroll')} ${a.previous ? 'The Creator Agreement has changed' : 'Agree to the Creator Agreement to continue'}</h2>
      <p class="muted" style="margin-top:-6px">${a.previous
        ? 'We updated the Creator Agreement. Read the new version and agree to it to keep using Tree Host as a creator.'
        : "Every creator in the Tree Host creator program agrees to it, including creators who joined before it existed. You can't use your dashboard until you've answered it."}</p>
      <div id="locked-agreement">${creatorAgreementHtml(data)}</div>`);
    wireCreatorAgreement($('#locked-agreement', root), data, (fresh) => {
      close();
      if (!fresh || !fresh.found) return; // declined: they left the program
      const fa = fresh && fresh.agreement;
      if (!fa || !fa.required) setTimeout(() => creatorProfilePrompt().catch(() => {}), 400); // signed: now the profile
      if (fa && fa.required) toast(`Waiting for your ${fa.guardian ? fa.guardian.relationship : 'parent or guardian'} to approve it. Your creator dashboard opens once they have.`);
    });
    return;
  }
  // Under 18 and the request is with their parent or guardian: they've done what they can, so a reminder they can close.
  const { root, close } = openModal(`
    <h2>${ic('scroll')} Waiting for your ${esc(a.guardian.relationship)}</h2>
    <p>${a.guardian.unsent
      ? `We couldn't email ${esc(a.guardian.name)} yet. We keep trying every hour and our team has been told.`
      : `We emailed ${esc(a.guardian.name)} at ${esc(a.guardian.email)} a link to approve the Creator Agreement for you. Ask them to check their inbox and spam folder.`}</p>
    <p class="hint">Your creator dashboard, kit and payouts open once they've approved. Your link and code keep working meanwhile.</p>
    <div class="modal-actions">
      <button class="btn" data-close>OK</button>
      <button class="btn primary" id="agreement-go">Send a new link</button>
    </div>`);
  $('#agreement-go', root).addEventListener('click', () => {
    close();
    openCreatorEarnings().catch((err) => toast(err.message, 'error'));
  });
}
/** Back from Stripe's onboarding (?creator=stripe), or its link expired (?creator=stripe-again). */
async function creatorStripeReturn(again) {
  if (again) {
    const r = await api('POST', '/api/creators/me/stripe/connect', {});
    location.href = r.url;
    return;
  }
  const r = await api('POST', '/api/creators/me/stripe/check', {});
  if (r.ready) toast(r.moved ? 'Stripe connected. Your payouts are now sent automatically.' : 'Stripe is connected.');
  else toast(r.waiting ? `Almost there: Stripe still needs ${r.waiting} more detail${r.waiting === 1 ? '' : 's'}. Press "Finish connecting Stripe".` : 'Stripe is still checking your details. This page updates once it is done.', 'error');
  creatorLookupCache = null;
  await openCreatorEarnings();
}

async function openCreatorEarnings() {
  const code = state.me?.user?.creatorOwner;
  if (!code) return; // guarded in app.js too; only the creator's own account has this panel
  const { root, close } = openModal(`
    <h2>${ic('star')} Creator earnings — ${esc(code)}</h2>
    <div class="row" style="justify-content:flex-end;margin-top:-10px;gap:8px">${state.me.user.creatorPage && state.me.user.creatorPage.path ? `<a class="btn sm" href="${esc(state.me.user.creatorPage.path)}" target="_blank">${ic('eye')} My page</a>` : ''}${state.me.user.creatorProfile ? `<button class="btn sm" id="creator-profile">${ic('user')} Edit profile</button>` : ''}<button class="btn sm" id="creator-refresh">${ic('refresh')} Refresh</button></div>
    <div id="creator-body" class="muted">Loading...</div>
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`);
  const body = $('#creator-body', root);
  $('#creator-profile', root)?.addEventListener('click', () => { close(); creatorProfilePrompt(true).catch((err) => toast(err.message, 'error')); });
  // Anything with data-copy in this window (your link, the stream card links and their Copy buttons) copies on click.
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-copy]');
    if (!el || !root.contains(el)) return;
    const text = el.dataset.copy;
    const done = () => toast(/\/overlay\//.test(text) ? 'Copied: add it to OBS as a Browser source' : 'Copied');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => toast('Could not copy: select the link and copy it yourself', 'error'));
    else toast('Could not copy: select the link and copy it yourself', 'error');
  });
  let data = creatorLookupCache ? creatorLookupCache.data : null;

  const draw = () => {
    if (data.found && data.agreement && data.agreement.required) {
      body.classList.remove('muted');
      body.innerHTML = creatorAgreementHtml(data);
      wireCreatorAgreement(body, data, (fresh) => {
        data = fresh;
        draw();
      });
      return;
    }
    if (!data.found || !data.stats) {
      // Disabled (or removed) mid-session. The code is the credential, so unknown and
      // disabled answer the same { found: false } — same wording either way.
      body.classList.remove('muted');
      body.innerHTML = `
      <div class="warn-box">${ic('alert')} This creator code is no longer active.</div>
      <p class="hint" style="margin:0">If you think this is a mistake, write to <a href="mailto:${esc(creatorPromoEmail || 'promotion@treehost.online')}">${esc(creatorPromoEmail || 'promotion@treehost.online')}</a>.</p>`;
      return;
    }
    const next = creatorNextTier(data.tier.id);
    const ladder = CREATOR_TIER_LADDER;
    const cur = ladder.find((t) => t.id === data.tier.id) || ladder[0];
    const pct = next ? Math.min(100, Math.round((data.stats.payingReferrals / next.minPaying) * 100)) : 100;
    const s = data.stats;
    const earned = s.balanceCents + s.paidOutCents;
    const link = `${location.origin}/${data.code}`;
    const vc = data.viewerCode;
    const promo = creatorPromoEmail;
    body.classList.remove('muted');
    body.innerHTML = `
      <div class="stat-row">
        <div class="stat"><div class="stat-num">${s.signups}</div><div class="stat-label">Signups from your link</div></div>
        <div class="stat"><div class="stat-num">${s.payingReferrals}</div><div class="stat-label">Paying referrals</div></div>
        <div class="stat"><div class="stat-num">${money(earned)}</div><div class="stat-label">Total earned</div></div>
        <div class="stat"><div class="stat-num">${money(s.balanceCents)}</div><div class="stat-label">Current balance</div></div>
      </div>
      <div class="card">
        <div class="row" style="justify-content:space-between;align-items:baseline">
          <h3 style="margin:0">${esc(data.tier.label)} · ${data.tier.percent}%</h3>
          <span class="small muted">your cut of a referred plan's first payment</span>
        </div>
        ${
          next
            ? `<div class="progress" style="margin-top:10px">
                <div class="progress-label">${next.minPaying - s.payingReferrals} more paying customers to reach ${esc(next.label)} (${next.percent}%)</div>
                <div class="bar"><div style="width:${pct}%"></div></div>
              </div>`
            : '<p class="hint" style="margin:10px 0 0">Top tier reached — nice one.</p>'
        }
      </div>
      ${creatorWebhookHtml()}
      <div class="card stack" style="margin-top:12px">
        <h3 style="margin:0">Your links</h3>
        <div class="row" style="align-items:center;gap:8px">
          <span class="copy" data-copy="${esc(link)}" style="font-family:var(--mono)">${esc(link)}</span>
          <button class="btn sm" id="creator-copy-link">${ic('clip')} Copy link</button>
        </div>
        ${
          vc
            ? `<div class="hint">Viewer discount code: <b>${esc(vc.code)}</b> — ${vc.percentOff}% off for your viewers${vc.active ? '' : ' <span class="badge red">paused</span>'}.</div>`
            : ''
        }
        <div class="hint">Stream card for OBS (a Browser source, on screen for the whole stream). Pick the layout that fits around your webcam or VTuber model and chat, and set the source to its size:
          <div class="stack" style="gap:4px;margin-top:6px">${CREATOR_CARD_LAYOUTS.map(([id, label, w, h]) => {
            const u = `${location.origin}/overlay/creator.html?code=${data.code}${id === 'card' ? '' : `&layout=${id}`}`;
            return `<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><b style="min-width:150px">${label}</b><span class="small muted" style="min-width:80px">${w} × ${h}</span>
              <span class="copy small" data-copy="${esc(u)}" title="Click to copy" style="font-family:var(--mono);cursor:pointer;text-decoration:underline dotted">${esc(u.replace(/^https?:\/\//, ''))}</span>
              <button type="button" class="btn sm" data-copy="${esc(u)}">${ic('clip')} Copy</button>
              <a class="small" href="${esc(u)}" target="_blank" rel="noopener">Preview</a></div>`;
          }).join('')}</div>
          <button class="btn sm" id="creator-card-preview" style="margin-top:8px">${ic('eye')} See it on a stream</button></div>
        <label class="field">Video description, ready to paste
          <textarea id="creator-desc" rows="5" readonly style="font-family:var(--mono);font-size:12px">${esc(creatorDescription(data, link))}</textarea></label>
        <div class="row" style="gap:8px;align-items:center">
          <button class="btn sm" id="creator-copy-desc">${ic('clip')} Copy description</button>
          <span class="small muted">Keep the last line: viewers must be told you earn from the link. On YouTube also tick "Includes paid promotion".</span>
        </div>
        <div class="hint">Logos: <a href="/brand/tree-host-logo-1024.png" target="_blank" rel="noopener">PNG</a> · <a href="/brand/tree-host-logo.svg" target="_blank" rel="noopener">SVG</a> · <a href="/brand/social-card.png" target="_blank" rel="noopener">promo image</a></div>
      </div>
      <div class="card stack" style="margin-top:12px" id="creator-kit">
        <div class="row" style="justify-content:space-between;align-items:center">
          <h3 style="margin:0">Creator kit</h3>
          <span class="small muted" id="kit-total"></span>
        </div>
        <p class="hint" style="margin:0">Footage, overlays, end cards, logos and music for your videos, plus the guide with scripts and the rules.</p>
        <div class="row" style="gap:8px">
          <a class="btn sm primary" href="/api/creators/me/kit.zip" download>${ic('download')} Download everything</a>
          <a class="btn sm" href="/api/creators/me/kit/file?path=Creator-Guide.html&amp;view=1" target="_blank" rel="noopener">Open the guide</a>
        </div>
        <div class="stack" style="gap:6px;padding:10px 12px;border:1px solid var(--border);border-radius:10px">
          <b class="small">${ic('video')} QR end screen: end your ad on it</b>
          <span class="small muted">A QR code to the launch fund (demo.treehost.online/contribute). Keep it on screen for 4+ seconds, uncovered.</span>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <a class="btn sm" href="/api/creators/me/kit/file?path=cards/qr-end-screen-1920x1080.mp4" download>${ic('download')} Video 16:9</a>
            <a class="btn sm" href="/api/creators/me/kit/file?path=cards/qr-end-screen-vertical-1080x1920.mp4" download>${ic('download')} Video vertical</a>
            <a class="btn sm" href="/api/creators/me/kit/file?path=cards/qr-end-screen-1920x1080.png" download>Image 16:9</a>
            <a class="btn sm" href="/api/creators/me/kit/file?path=cards/qr-end-screen-vertical-1080x1920.png" download>Image vertical</a>
          </div>
        </div>
        <details><summary class="small">Download single files</summary><div id="kit-files" class="stack" style="margin-top:8px"><span class="small muted">Loading...</span></div></details>
      </div>
      <div class="card stack" style="margin-top:12px">
        <h3 style="margin:0">Recent activity</h3>
        ${
          (data.recent || []).length
            ? data.recent.map(creatorActivityItem).join('')
            : '<p class="hint" style="margin:0">Nothing yet. Share your link to get started.</p>'
        }
      </div>
      <div class="card stack" style="margin-top:12px">
        <div class="row" style="justify-content:space-between;align-items:center">
          <h3 style="margin:0">Payouts</h3>
          <span class="small muted">paid out so far: ${money(s.paidOutCents)}</span>
        </div>
        ${creatorPayoutHtml(data)}
      </div>
      <p class="hint small" style="margin:12px 0 0">Your code is <b>${esc(data.code)}</b> — keep it handy.</p>`;
    $('#creator-copy-link', root).addEventListener('click', () =>
      navigator.clipboard.writeText(link).then(() => toast('Link copied')));
    $('#creator-copy-desc', root).addEventListener('click', () =>
      navigator.clipboard.writeText($('#creator-desc', root).value).then(() => toast('Description copied')));
    loadCreatorKit(root);
    $('#creator-card-preview', root).addEventListener('click', () => creatorCardPreview(data.code));
    wireCreatorPayout(root, data, (payout) => {
      data = { ...data, payout };
      creatorLookupCache = { at: Date.now(), data };
      draw();
    });
    wireCreatorWebhook(body, draw);
  };

  const refresh = async (manual) => {
    body.classList.add('muted');
    body.textContent = 'Loading...';
    try {
      data = await fetchCreatorMe();
      draw();
    } catch (e) {
      body.classList.remove('muted');
      // 401 here means the session lapsed: say so plainly instead of the generic error text.
      body.innerHTML = e.status === 401 || e.code === 'AUTH'
        ? '<div class="warn-box">Please sign in again to see your earnings.</div>'
        : `<div class="warn-box">${esc(e.message)}</div>`;
    }
  };

  if (data) draw(); // cached from an earlier open: skip the fetch entirely (rate-limited endpoint)
  else refresh(false);
  $('#creator-refresh', root).addEventListener('click', () => refresh(true));
}

/**
 * Creators (signed the agreement) with no description or no Minecraft name get a pop-up to fill in their creator
 * profile: the name, description and channel on the creator wall and their stream card, and the Minecraft name their
 * in-game creator badge and head picture use. "Later" hides it for this browser session; it comes back next visit
 * until both are set. Also opened on purpose from Creator earnings (force = true).
 */
async function creatorProfilePrompt(force = false) {
  const u = state.me && state.me.user;
  if (!u || !u.creatorProfile) return; // not on the creator wall (not a creator role)
  if (!force) {
    if (u.creatorOwner && u.creatorAgreement !== 'signed') return; // the agreement comes first
    if (u.creatorProfile.bio && u.mcName) return;
    try { if (sessionStorage.getItem('creator-profile-later')) return; } catch {}
  }
  const p = u.creatorProfile;
  const { root, close } = openModal(`
    <h2>${ic('user')} Your creator profile</h2>
    <p class="muted" style="margin-top:-6px">This is how you show up on the <a href="/creators" target="_blank" rel="noopener">creator wall</a>, your stream card and on Tree Host servers.</p>
    <form id="cp-form" class="stack" style="gap:12px">
      <label class="field">Display name <input type="text" name="name" maxlength="40" value="${esc(p.name || '')}" placeholder="${esc(u.username)}"></label>
      <label class="field">Description <span class="muted small" style="font-weight:400" id="cp-count"></span>
        <textarea name="bio" maxlength="200" rows="3" placeholder="What you make, in a sentence or two. e.g. Hardcore survival and build tutorials every week.">${esc(p.bio || '')}</textarea></label>
      <label class="field">Channel link <input type="text" inputmode="url" name="channel" maxlength="200" value="${esc(p.channel || '')}" placeholder="https://www.youtube.com/@you" autocomplete="off" spellcheck="false"></label>
      <label class="field">Your best video <span class="muted small" style="font-weight:400">plays on your page</span>
        <input type="text" inputmode="url" name="videoUrl" maxlength="400" value="${esc(p.video ? p.video.url : '')}" placeholder="https://www.youtube.com/watch?v=..." autocomplete="off" spellcheck="false"></label>
      <label class="field">What to call it <span class="muted small" style="font-weight:400">optional</span>
        <input type="text" name="videoTitle" maxlength="100" value="${esc(p.video ? p.video.title : '')}" placeholder="Building a castle in 24 hours"></label>
      <p class="hint" style="margin:-4px 0 0">Pick the one video you want people to watch. It plays on your Tree Host page
        instead of being a link away, and we describe it to search engines as a video, so the page can turn up as a video
        result. A YouTube video or Short, or a Twitch video. Leave it empty for none.</p>
      <div class="row" style="gap:12px;align-items:flex-end">
        <img id="cp-head" alt="" width="44" height="44" style="border-radius:8px;image-rendering:pixelated;background:var(--panel2,#1b2420);flex:none" ${u.mcName ? `src="/api/mc/avatar/${encodeURIComponent(u.mcName)}/88"` : 'hidden'}>
        <label class="field" style="flex:1;margin:0">Minecraft username <input type="text" name="mcName" maxlength="16" value="${esc(u.mcName || '')}" placeholder="YourMinecraftName" autocomplete="off" spellcheck="false"></label>
      </div>
      <p class="hint" style="margin:0">${rbacIsStaffRole(u.role)
        ? 'Your Minecraft username puts your head on your stream card and the creator wall (on servers you wear your staff badge).'
        : 'Your Minecraft username gives you your creator badge and join message on Tree Host servers, and your head becomes your picture.'}</p>
      <label class="check"><input type="checkbox" name="show" ${p.show !== false ? 'checked' : ''}> Show me on the creator wall</label>
      <div class="modal-actions">
        <button type="button" class="btn" id="cp-later">Later</button>
        <button type="submit" class="btn primary" id="cp-save">Save profile</button>
      </div>
    </form>`);
  const f = $('#cp-form', root);
  const count = () => ($('#cp-count', root).textContent = `${f.bio.value.length}/200`);
  count();
  f.bio.addEventListener('input', count);
  let headTimer;
  f.mcName.addEventListener('input', () => {
    clearTimeout(headTimer);
    const name = f.mcName.value.trim();
    const img = $('#cp-head', root);
    if (!mcIsName(name)) { img.hidden = true; return; }
    // Through /api/mc: it looks up the player's current skin first (mc-heads by name can show an old or default skin).
    headTimer = setTimeout(() => { img.src = `/api/mc/avatar/${encodeURIComponent(name)}/88`; img.hidden = false; }, 400);
  });
  $('#cp-later', root).addEventListener('click', () => {
    try { sessionStorage.setItem('creator-profile-later', '1'); } catch {}
    close();
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mcName = f.mcName.value.trim();
    if (mcName && !mcIsName(mcName)) return toast(mcWhyNot(mcName), 'error');
    const btn = $('#cp-save', root);
    btn.disabled = true;
    try {
      const profile = await api('PUT', '/api/account/creator-profile', {
        name: f.name.value.trim(), bio: f.bio.value.trim(), channel: f.channel.value.trim(), show: f.show.checked,
        videoUrl: f.videoUrl.value.trim(), videoTitle: f.videoTitle.value.trim(),
      });
      state.me.user.creatorProfile = profile;
      if (mcName !== (u.mcName || '')) state.me.user = { ...state.me.user, ...(await api('PATCH', '/api/auth/me', { mcName })) };
      close();
      toast('Creator profile saved.');
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
}
