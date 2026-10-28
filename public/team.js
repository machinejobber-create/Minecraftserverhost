'use strict';
// Accounts UI: sign-in screens, account, billing (plans and subscriptions) and the Staff Console sections.
// Loaded before app.js; uses app.js helpers ($, esc, api, toast, attempt, state) at call time.

function isTeam() {
  return !!(state.me && state.me.teamMode);
}

/** Role-based access: the server sends the signed-in user's permissions (see src/rbac.js). */
function hasPerm(permission) {
  if (!isTeam()) {
    // Local mode: simulate permissions based on role
    const role = state.localRole || 'customer';
    if (role === 'owner') return true;
    const rolePerms = {
      admin: ['console.access', 'servers.viewAll', 'servers.operate', 'servers.edit', 'servers.destroy', 'users.view', 'users.manage', 'users.roles', 'billing.view', 'billing.manage', 'promos.manage', 'creators.manage', 'moderation.view', 'moderation.act', 'moderation.ban', 'moderation.appeals', 'messages.send', 'activity.viewAll', 'audit.view', 'system.view', 'settings.manage'],
      developer: ['console.access', 'servers.viewAll', 'servers.operate', 'users.view', 'audit.view', 'system.view', 'system.manage', 'moderation.view'],
      security: ['console.access', 'servers.viewAll', 'servers.operate', 'users.view', 'audit.view', 'system.view', 'security.view', 'security.act', 'moderation.view', 'moderation.act', 'messages.send', 'support.chat'],
      staff: ['console.access', 'servers.viewAll', 'servers.operate', 'users.view', 'billing.view', 'moderation.view', 'moderation.act', 'messages.send', 'support.chat'],
      youtuber: [],
      streamer: [],
      tiktoker: [],
      creator: [],
      customer: [],
    };
    return (rolePerms[role] || []).includes(permission);
  }
  if (!state.me || !state.me.user) return false;
  return (state.me.user.permissions || []).includes(permission);
}

/** Staff roles carry the STAFF/SECURITY tag, glow and operator options; creators don't. */
function rbacIsStaffRole(role) {
  return !CUSTOMER_ROLES.includes(role);
}

/** Creator roles: customers with a creator badge. They differ only in what the badge says. */
const CREATOR_ROLES = ['youtuber', 'streamer', 'tiktoker', 'creator'];
/** Customer accounts: Customer, or a creator (a customer with a creator badge). */
const CUSTOMER_ROLES = ['customer', ...CREATOR_ROLES];

function isCustomer() {
  return isTeam() && CUSTOMER_ROLES.includes(state.me.user?.role);
}

/** Where a creator is found: the creator wall's dropdown and the Staff Console's creator editor. */
const CREATOR_PLATFORMS = ['YouTube', 'Twitch', 'Kick', 'TikTok', 'Instagram', 'X', 'Facebook'];
const PLATFORM_URL = { YouTube: 'https://www.youtube.com/@', Twitch: 'https://www.twitch.tv/', Kick: 'https://kick.com/', TikTok: 'https://www.tiktok.com/@', Instagram: 'https://www.instagram.com/', X: 'https://x.com/', Facebook: 'https://www.facebook.com/' };
/** The channel link for a platform and handle ("@Misfit" on YouTube → https://www.youtube.com/@Misfit). A pasted link is kept as it is. */
function channelLink(platform, handle) {
  const h = String(handle || '').trim();
  if (!h) return '';
  if (/^https?:\/\//i.test(h)) return h;
  const name = h.replace(/^@/, '');
  return /^[A-Za-z0-9._-]{1,60}$/.test(name) && PLATFORM_URL[platform] ? PLATFORM_URL[platform] + name : '';
}
/** A channel link back into { platform, handle } for the form. */
function channelParts(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www\.|m\.)/, '');
    const platform = { 'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'twitch.tv': 'Twitch', 'kick.com': 'Kick', 'tiktok.com': 'TikTok', 'instagram.com': 'Instagram', 'x.com': 'X', 'twitter.com': 'X', 'facebook.com': 'Facebook' }[host] || 'YouTube';
    const seg = u.pathname.split('/').filter(Boolean);
    // A plain handle when the link is the platform's usual shape; otherwise the whole link stays in the box.
    return seg.length === 1 && channelLink(platform, seg[0]) === `${PLATFORM_URL[platform]}${seg[0].replace(/^@/, '')}` ? { platform, handle: '@' + seg[0].replace(/^@/, '') } : { platform, handle: url };
  } catch {
    return { platform: 'YouTube', handle: '' };
  }
}
// Labels and badge colours for every role. The server sends roleLabel with most records and that
// wins; these are what is drawn when only the id is to hand (a dropdown, an old record). A role
// missing from here used to render its raw id - "developer-trial" in the middle of a sentence.
const ROLE_LABEL = {
  owner: 'Owner', admin: 'Admin', 'lead-developer': 'Lead Developer', developer: 'Developer',
  'developer-trial': 'Developer (trial)', security: 'Security', staff: 'Support',
  marketing: 'Marketing', community: 'Community', assistant: 'Assistant',
  sysadmin: 'Systems Administrator', 'sysadmin-trial': 'Systems Administrator (trial)',
  youtuber: 'YouTuber', streamer: 'Streamer', tiktoker: 'TikToker', creator: 'Creator', customer: 'Customer',
};
const ROLE_BADGE = {
  owner: 'role-owner', admin: 'role-admin', 'lead-developer': 'role-lead-developer', developer: 'role-developer',
  'developer-trial': 'role-developer-trial', security: 'role-security', staff: 'role-staff',
  marketing: 'role-marketing', community: 'role-community', assistant: 'role-assistant',
  sysadmin: 'role-sysadmin', 'sysadmin-trial': 'role-sysadmin-trial',
  youtuber: 'role-youtuber', streamer: 'role-streamer', tiktoker: 'role-tiktoker', creator: 'role-creator', customer: '',
};
const ROLE_OPTIONS = (selected, roles = ['customer', ...CREATOR_ROLES, 'community', 'marketing', 'staff', 'security', 'sysadmin-trial', 'sysadmin', 'developer-trial', 'developer', 'lead-developer', 'assistant', 'admin']) =>
  roles.map((r) => `<option value="${r}" ${r === selected ? 'selected' : ''}>${ROLE_LABEL[r] || r}</option>`).join('');

/**
 * Mirrors the server's permission rules so the dashboard only shows what you can use.
 * Actions: view, control, command, plugins, files, settings, deploy, manage (delete / reset world / change version).
 */
const ACTION_PERMISSION = {
  control: 'servers.operate', command: 'servers.operate',
  plugins: 'servers.edit', files: 'servers.edit', settings: 'servers.edit', deploy: 'servers.edit',
  manage: 'servers.destroy',
};
const MEMBER_ACTIONS = { coowner: ['view', 'control', 'command', 'plugins', 'files', 'settings', 'deploy'], helper: ['view', 'control', 'command'], viewer: ['view'] };
const MEMBER_LABEL = { coowner: 'Co-owner', helper: 'Helper', viewer: 'Viewer' };
/** My role on a server someone shared with me (null if it isn't shared with me). */
const myMembership = (s) => (s && s.members && state.me.user ? s.members.find((m) => m.id === state.me.user.id) : null) || null;

function can(action, s) {
  if (!isTeam()) {
    // Local mode: check simulated role
    const role = state.localRole || 'customer';
    if (role === 'owner') return true; // Owner can do everything
    // Basic permission simulation for local testing
    const rolePerms = {
      admin: ['view', 'control', 'command', 'plugins', 'files', 'settings', 'deploy', 'manage'],
      developer: ['view', 'control', 'command'],
      security: ['view', 'control', 'command'],
      staff: ['view', 'control', 'command'],
      youtuber: ['view', 'control', 'command'],
      streamer: ['view', 'control', 'command'],
      tiktoker: ['view', 'control', 'command'],
      creator: ['view', 'control', 'command'],
      customer: ['view', 'control', 'command', 'plugins', 'files', 'settings', 'deploy'],
    };
    const allowed = rolePerms[role] || rolePerms.customer;
    return allowed.includes(action);
  }
  const u = state.me && state.me.user;
  if (!u) return false;
  if (!s || action === 'view' || s.owner === u.id) return true;
  // The shared demo: anyone may start, stop and type commands (the server allows it too); the rest is read-only.
  if (s.isDemo && ['plugins', 'files', 'settings', 'manage'].includes(action)) return false;
  if (s.isDemo && ['control', 'command'].includes(action)) return true;
  const mine = myMembership(s);
  if (mine && !hasPerm('console.access')) return MEMBER_ACTIONS[mine.role].includes(action);
  return hasPerm(ACTION_PERMISSION[action] || 'servers.viewAll');
}

/** Features that act on the host machine itself (Play, open folder, watching build folders, custom paths). */
function hostFeatures() {
  return hasPerm('servers.host') && !state.me?.hosted;
}

function money(cents, currency = 'usd') {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

function fmtMem(mb) {
  return mb >= 1024 ? `${+(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
}

// Icon helper (uses icons.js which is loaded before team.js)
function ic(name, cls = '') {
  return `<svg class="ic${cls ? ` ${cls}` : ''}" aria-hidden="true" focusable="false"><use href="/icons.svg#${name}"/></svg>`;
}

// ---------- Firebase sign-in ----------

const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/10.12.2';
let fbPromise = null;

/** Loads Firebase Auth from Google's CDN (only on pages that need it). */
function firebaseAuth() {
  if (!state.me?.firebase) return Promise.resolve(null);
  if (!fbPromise) {
    fbPromise = (async () => {
      const app = await import(`${FIREBASE_SDK}/firebase-app.js`);
      const auth = await import(`${FIREBASE_SDK}/firebase-auth.js`);
      const instance = auth.getAuth(app.initializeApp(state.me.firebase));
      return { ...auth, auth: instance };
    })();
  }
  return fbPromise;
}

const FIREBASE_ERRORS = {
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'Wrong email or password.',
  'auth/invalid-email': 'That email address does not look right.',
  'auth/email-already-in-use': 'There is already an account with that email. Sign in instead.',
  'auth/weak-password': 'Please use a stronger password (at least 8 characters).',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
  'auth/popup-closed-by-user': 'The Google window was closed before signing in.',
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site and try again.',
  'auth/network-request-failed': 'Could not reach the sign-in service. Check your internet connection.',
  'auth/unauthorized-domain': "Sign-in isn't available on this website address yet. Please contact support.",
  'auth/operation-not-allowed': "This sign-in method isn't available yet. Try another one, or contact support.",
};
const fbMessage = (e) => FIREBASE_ERRORS[e && e.code] || (e && e.message) || String(e);

/**
 * Accounts whose email isn't verified yet: shows a reminder, and notices the moment the link in the email is clicked
 * (on load and whenever this tab gets focus again), so anything tied to the email (like the Owner role) applies
 * without signing out and in again.
 */
async function checkEmailVerified() {
  const u = state.me?.user;
  if (!u || !u.firebase || u.emailVerified) return;
  const fb = await firebaseAuth().catch(() => null);
  if (!fb) return;
  await fb.auth.authStateReady();
  const cur = fb.auth.currentUser;
  if (!cur || (cur.email || '').toLowerCase() !== (u.email || '').toLowerCase()) return; // another account is signed in to Firebase
  const refresh = async () => {
    await cur.reload();
    if (!cur.emailVerified) return false;
    await api('POST', '/api/auth/firebase', { idToken: await cur.getIdToken(true) });
    location.reload();
    return true;
  };
  if (await refresh().catch(() => false)) return;
  window.addEventListener('focus', () => refresh().catch(() => {}));
  const bar = document.createElement('div');
  bar.className = 'warn-box';
  bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:60;width:min(600px,calc(100vw - 32px));box-shadow:0 8px 30px rgba(0,0,0,.4)';
  bar.innerHTML = `<b>Verify your email.</b> We sent a link to <b>${esc(u.email)}</b> (check spam too).
    ${u.ownerPending ? 'This is an <b>Owner</b> email: you get the Owner role as soon as it is verified.' : ''}
    <div class="row" style="margin-top:8px;flex-wrap:wrap"><button class="btn sm primary" data-v="done">I've clicked the link</button>
    <button class="btn sm" data-v="send">Send the link again</button><button class="btn sm" data-v="hide">Later</button></div>`;
  document.body.appendChild(bar);
  bar.addEventListener('click', (e) => {
    const v = e.target.dataset && e.target.dataset.v;
    if (v === 'hide') bar.remove();
    if (v === 'send') sendEmailLink('verify', u.email, cur).then(() => toast(`Sent to ${u.email}`), (err) => toast(fbMessage(err), 'error'));
    if (v === 'done') refresh().then((ok) => ok || toast("It's not verified yet: open the link in the email first.", 'error'), (err) => toast(err.message, 'error'));
  });
}

/**
 * Age gate: a neutral birthday question (no hint about any age limit). The month and day tell us the day someone
 * turns 18. Under-13s are remembered on this device.
 */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function birthYearField(defaultYear = '') {
  const now = new Date().getFullYear();
  const years = Array.from({ length: 100 }, (_, i) => now - i);
  return `<div class="field">Your birthday
    <div class="row" style="gap:6px">
      <select name="birthMonth" required aria-label="Month"><option value="">Month</option>${MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('')}</select>
      <select name="birthDay" required aria-label="Day" style="width:88px"><option value="">Day</option>${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select>
      <select name="birthYear" required aria-label="Year" style="width:100px"><option value="">Year</option>${years.map((y) => `<option value="${y}"${y === Number(defaultYear) ? ' selected' : ''}>${y}</option>`).join('')}</select>
    </div></div>`;
}
/** Full years old from the birthday fields (a form's elements), or by the year alone when the day isn't chosen. */
function ageFromFields(f) {
  const y = Number(f.birthYear && f.birthYear.value);
  const m = Number(f.birthMonth && f.birthMonth.value);
  const d = Number(f.birthDay && f.birthDay.value);
  const now = new Date();
  if (!m || !d) return now.getFullYear() - y - 1; // the year alone: assume the birthday hasn't come yet
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
  return age;
}
const tooYoungKey = 'th_age_block';
const ageBlocked = () => {
  try {
    return localStorage.getItem(tooYoungKey) === '1';
  } catch {
    return false;
  }
};
function noteTooYoung(err) {
  if (!/at least 13/.test((err && err.message) || '')) return;
  try {
    localStorage.setItem(tooYoungKey, '1');
  } catch {}
}

/** Firebase sign-in screens: sign in, sign up, Google, forgot password and support-staff invites. */
function showFirebaseAuth(forceMode) {
  const params = new URLSearchParams(location.search);
  const invite = params.get('invite');
  const mode = forceMode || (invite ? 'invite' : params.has('signup') && state.me?.allowSignup ? 'signup' : 'login');
  const inv = invite ? state.inviteInfo || {} : {};
  const titles = {
    login: ['Sign in', invite && inv.customer ? 'Sign in to the account you want to use. You can accept the invite right after.' : 'Welcome back! Sign in to manage your servers.'],
    signup: ['Create your account', 'Sign up, pick a plan and create your Minecraft server.'],
    invite: inviteTitle(inv, 'Create your account or sign in.'),
    forgot: ['Forgot your password?', "Enter your account's email and we'll send you a link to choose a new password."],
    profile: ['Almost done', 'Pick a username for your Tree Host account.'],
  };
  const [title, sub] = titles[mode];
  const newAccount = ['signup', 'invite', 'profile'].includes(mode);
  // Pre-fill saved onboarding data if available (fallback for Firebase sync issues)
  const savedUsername = localStorage.getItem('th_onboarding_username') || '';
  const savedBirthYear = localStorage.getItem('th_onboarding_birth_year') || '';
  const aside = mode === 'signup' && !invite && !foundingIntent() ? signupAsideHtml() : '';
  document.body.innerHTML = `
    <div class="auth-screen${aside ? ' auth-split' : ''}">
      <form class="auth-card stack" id="auth-form" autocomplete="on">
        <a href="/" class="brand" style="text-decoration:none;color:inherit"><div class="logo"></div><div><div class="brand-name">Tree Host</div><div class="brand-sub">Minecraft server hosting</div></div></a>
        ${addAccountBanner()}
        <h2>${esc(title)}</h2>
        <p class="muted" style="margin:0">${esc(sub)}</p>
        ${invite ? invitePerksHtml(inv) : ''}
        ${newAccount ? `<label class="field">Username <input type="text" name="username" required minlength="3" maxlength="32" autocomplete="username" value="${esc(state.pendingProfile?.suggested || savedUsername)}"></label>` : ''}
        ${mode !== 'profile' ? '<label class="field">Email <input type="email" name="email" required autocomplete="email"></label>' : ''}
        ${!['forgot', 'profile'].includes(mode) ? `<label class="field">Password <input type="password" name="password" required minlength="${mode === 'login' ? 1 : 8}" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}"></label>` : ''}
        ${
          (['signup', 'profile'].includes(mode) && (!invite || inv.customer)) || (mode === 'invite' && inv.customer)
            ? `${birthYearField(savedBirthYear)}<label class="check"><input type="checkbox" name="acceptTerms" required>
                 <span>I agree to the <a href="/terms" target="_blank">Terms of Service</a> and <a href="/privacy" target="_blank">Privacy Policy</a></span></label>`
            : ''
        }
        <div id="auth-error" class="auth-error hidden"></div>
        <div id="auth-ok" class="auth-ok hidden"></div>
        <button class="btn primary block" id="auth-submit">${
          { login: 'Sign in', signup: 'Create account', invite: 'Create account', forgot: 'Send reset link', profile: 'Continue' }[mode]
        }</button>
        ${
          ['login', 'signup', 'invite'].includes(mode)
            ? `<div class="auth-or"><span>or</span></div>
               <button type="button" class="btn block google-btn" id="auth-google">
                 <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
                 Continue with Google</button>`
            : ''
        }
        ${mode === 'login' ? '<p class="small muted" style="margin:0;text-align:center"><a href="#" data-mode="forgot">Forgot your password?</a></p>' : ''}
        ${
          mode === 'login' && state.me?.allowSignup
            ? '<p class="small muted" style="margin:0;text-align:center">No account yet? <a href="#" data-mode="signup">Sign up</a></p>'
            : ['signup', 'forgot'].includes(mode)
              ? '<p class="small muted" style="margin:0;text-align:center">Already have an account? <a href="#" data-mode="login">Sign in</a></p>'
              : mode === 'profile'
                ? '<p class="small muted" style="margin:0;text-align:center"><a href="#" id="auth-cancel">Use a different account</a></p>'
                : mode === 'invite' && inv.customer
                  ? '<p class="small muted" style="margin:0;text-align:center">Already have a Tree Host account? <a href="#" id="auth-invite-login">Sign in</a></p>'
                  : ''
        }
      </form>
      ${aside}
    </div>
    <div id="toasts" class="toasts"></div>`;
  fillSignupAside();

  const errBox = $('#auth-error');
  const showError = (msg) => {
    errBox.textContent = msg;
    errBox.classList.remove('hidden');
  };
  const busy = (on) => {
    $('#auth-submit').disabled = on;
    if ($('#auth-google')) $('#auth-google').disabled = on;
  };
  const extra = () => {
    const f = $('#auth-form').elements;
    // Attribution: where the visitor came from (?ref=, kept in sessionStorage by site.js).
    let ref = null;
    try { ref = localStorage.getItem('th_ref') || sessionStorage.getItem('th_ref'); } catch {}
    return {
      username: f.username ? f.username.value.trim() : undefined,
      acceptTerms: f.acceptTerms ? f.acceptTerms.checked : undefined,
      birthYear: f.birthYear ? Number(f.birthYear.value) : undefined,
      birthMonth: f.birthMonth ? Number(f.birthMonth.value) : undefined,
      birthDay: f.birthDay ? Number(f.birthDay.value) : undefined,
      invite: invite || undefined,
      ...(ref ? { ref } : {}),
    };
  };
  /** Hands the Firebase sign-in to Tree Host, which answers with a session (or asks for a username). */
  const finish = async (user, more = {}) => {
    const idToken = await user.getIdToken();
    // The token (and the Firebase account's email) is what lets "Email me a code" find the account: the email was
    // typed into Firebase, not into Tree Host, so without it the code request went out with nothing to look up.
    const r = await withSecondFactor((code) => api('POST', '/api/auth/firebase', { idToken, signupCode: testerCode(), ...more, ...(code ? { code: code.code, method: code.method } : {}) }), { idToken, login: (more && more.email) || user.email || '' });
    if (r.needsProfile) {
      state.pendingProfile = { suggested: r.suggested || '' };
      // Check if we've saved the username locally (fallback for Firebase sync issues)
      const savedUsername = localStorage.getItem('th_onboarding_username');
      const savedBirthYear = localStorage.getItem('th_onboarding_birth_year');
      if (savedUsername && savedBirthYear) {
        // Auto-fill with saved data to help user
        state.pendingProfile.suggested = savedUsername;
        $('#auth-form').elements.username.value = savedUsername;
        if ($('#auth-form').elements.birthYear) {
          $('#auth-form').elements.birthYear.value = savedBirthYear;
        }
      }
      return showFirebaseAuth('profile');
    }
    // Clear saved onboarding data after successful profile completion
    try {
      localStorage.removeItem('th_onboarding_username');
      localStorage.removeItem('th_onboarding_birth_year');
    } catch {}
    // Explicit founding intent goes straight to checkout. Otherwise, new adults get the
    // dedicated Founding Lifetime page after their birthday has been validated and account created.
    const birthYear = Number(more.birthYear || 0);
    const birthMonth = Number(more.birthMonth || 0);
    const birthDay = Number(more.birthDay || 0);
    let adultSignup = false;
    if (birthYear && birthMonth && birthDay) {
      const today = new Date();
      let age = today.getFullYear() - birthYear;
      if (today.getMonth() + 1 < birthMonth || (today.getMonth() + 1 === birthMonth && today.getDate() < birthDay)) age--;
      adultSignup = age >= 18;
    }
    const destination = r.created && !invite && foundingIntent()
      ? '/dashboard?welcome&plan=founding-lifetime'
      : r.created && !invite && adultSignup
        ? '/founding-lifetime?welcome=1'
        : r.created ? '/dashboard?welcome' : invite ? `/dashboard?invite=${encodeURIComponent(invite)}` : '/dashboard';
    location.href = withDemo(destination);
  };

  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    busy(true);
    const f = e.target.elements;
    try {
      const fb = await firebaseAuth();
      if (mode === 'forgot') {
        await sendEmailLink('reset', f.email.value.trim());
        const ok = $('#auth-ok');
        ok.textContent = 'If an account uses that email, a reset link is on its way. Check your inbox (and spam).';
        ok.classList.remove('hidden');
        return;
      }
      // The age gate runs before any account exists anywhere (Tree Host checks it again).
      if (f.birthYear && (ageBlocked() || ageFromFields(f) < 13)) {
        noteTooYoung({ message: 'at least 13' });
        if (mode === 'profile') await fb.signOut(fb.auth).catch(() => {});
        return showError('Sorry, you need to be at least 13 to make a Tree Host account.');
      }
      if (mode === 'profile') return await finish(fb.auth.currentUser, extra());
      if (mode === 'login') {
        const cred = await fb.signInWithEmailAndPassword(fb.auth, f.email.value.trim(), f.password.value);
        return await finish(cred.user);
      }
      // New account (sign up, invite): create it in Firebase, or sign in if it already exists there.
      if (f.acceptTerms && !f.acceptTerms.checked) return showError('Please accept the Terms of Service and Privacy Policy.');
      let cred;
      try {
        cred = await fb.createUserWithEmailAndPassword(fb.auth, f.email.value.trim(), f.password.value);
        // With branded emails the welcome email carries the confirm button (sent when the account is made).
        if (!state.me.customEmails) fb.sendEmailVerification(cred.user).catch(() => {});
      } catch (err) {
        if (err.code !== 'auth/email-already-in-use') throw err;
        cred = await fb.signInWithEmailAndPassword(fb.auth, f.email.value.trim(), f.password.value);
      }
      await finish(cred.user, extra());
    } catch (err) {
      showError(fbMessage(err));
    } finally {
      busy(false);
    }
  });
  if ($('#auth-google')) {
    $('#auth-google').addEventListener('click', async () => {
      errBox.classList.add('hidden');
      busy(true);
      try {
        const fb = await firebaseAuth();
        const cred = await fb.signInWithPopup(fb.auth, new fb.GoogleAuthProvider());
        await finish(cred.user, { invite: invite || undefined });
      } catch (err) {
        showError(fbMessage(err));
      } finally {
        busy(false);
      }
    });
  }
  $('#auth-invite-login')?.addEventListener('click', (e) => {
    e.preventDefault();
    showFirebaseAuth('login'); // keeps ?invite=, so the invite can be accepted after signing in
  });
  if ($('#auth-cancel'))
    $('#auth-cancel').addEventListener('click', async (e) => {
      e.preventDefault();
      const fb = await firebaseAuth();
      await fb.signOut(fb.auth).catch(() => {});
      showFirebaseAuth('login');
    });
  const first = $('#auth-form input');
  if (first) first.focus();
  $$('[data-mode]').forEach((a) =>
    a.addEventListener('click', (e) => {
      e.preventDefault();
      history.replaceState(null, '', '/dashboard');
      showFirebaseAuth(a.dataset.mode);
    }),
  );
}

/** Firebase password reset email for an address (used by Account and by admins). */
/**
 * Password reset / email confirmation. With branded emails set up, Tree Host sends them (our design, from our address);
 * otherwise Firebase sends its plain ones.
 */
async function sendEmailLink(type, email, fbUser) {
  if (state.me?.customEmails) {
    const r = await api('POST', '/api/auth/email-link', { type, email });
    if (!r.fallback) return;
  }
  const fb = await firebaseAuth();
  if (type === 'verify') await fb.sendEmailVerification(fbUser || fb.auth.currentUser);
  else await fb.sendPasswordResetEmail(fb.auth, email);
}

async function sendResetEmail(email) {
  await sendEmailLink('reset', email);
}

// ---------- sign in / sign up / setup / invite / password reset (without Firebase) ----------

/**
 * GAP-3: is a Founding Lifetime signup handoff in progress? The donate page sets
 * th_founding_intent when a signed-out visitor clicks its CTA, and links to
 * /dashboard?signup&plan=founding-lifetime. Either marker alone is enough.
 */
const foundingIntent = () => {
  try {
    return new URLSearchParams(location.search).get('plan') === 'founding-lifetime' || sessionStorage.getItem('th_founding_intent') === '1';
  } catch {
    return false;
  }
};

/** The homepage's "Try the demo server" button signs people up with ?demo=1: keep it so the demo opens after. */
const withDemo = (url) => (new URLSearchParams(location.search).get('demo') === '1' ? `${url}${url.includes('?') ? '&' : '?'}demo=1` : url);

/**
 * GAP-3: live founding-spot count for the signup screen, from /api/plans.
 * Returns the founding plan row, or null when it's gone (sold out, or the API failed —
 * in both cases the signup falls back to its normal wording and the founding flow is dropped).
 */
async function foundingPlanRow() {
  if (!foundingIntent()) return null;
  try {
    const row = (await api('GET', '/api/plans')).plans.find((p) => p.founding);
    return row && !row.soldOut ? row : null;
  } catch {
    return null;
  }
}

/**
 * The sign-up screen's side panel: why sign up and what happens next, next to the form. Plain sign-ups only (not
 * invites or the Founding checkout, which have their own wording). With ?demo=1 it's about the demo server. The
 * server name typed on the homepage (site.js, localStorage th-server-name) shows as the server waiting to be made.
 */
function signupAsideHtml() {
  const demo = new URLSearchParams(location.search).get('demo') === '1';
  let name = '';
  try {
    name = (localStorage.getItem('th-server-name') || '').trim().slice(0, 40);
  } catch {
    /* private mode */
  }
  const check = (html, attrs = '') => `<li ${attrs}>${ic('check')}<span>${html}</span></li>`;
  const steps = demo
    ? [['Create your account', 'Free, and no card needed.'], ['Open the demo server', 'The real dashboard with a shared Paper server.'], ['Try everything', 'Start it, stop it, run commands, browse plugins.']]
    : [['Create your account', 'Free, and no card needed.'], ['Pick a plan', '<span data-aside-price>Monthly plans</span>, or try the demo first.'], ['Create your server', 'Pick the type and version, then copy the address into Minecraft.']];
  return `<aside class="auth-aside">
      <div class="aa-eyebrow">${demo ? 'Free demo' : 'Three steps'}</div>
      <h1 class="aa-title">${demo ? 'Try the real Tree Host dashboard' : 'Your own Minecraft server'}</h1>
      ${name && !demo ? `<div class="aa-server"><span class="aa-server-icon"></span><div><b>${esc(name)}</b><small>Waiting to be created · we'll fill in this name</small></div></div>` : ''}
      <ol class="aa-steps">${steps.map(([t, d], i) => `<li class="${i === 0 ? 'here' : ''}"><span class="aa-num">${i + 1}</span><div><b>${t}</b>${i === 0 ? '<em>You are here</em>' : ''}<small>${d}</small></div></li>`).join('')}</ol>
      <ul class="aa-trust">
        ${check('No card to create an account')}
        ${check('Monthly plans, cancel any time')}
        ${check('Every feature on every plan')}
        ${check('<b>Refunded in full</b> if we don\'t launch', 'data-aside-protect hidden')}
      </ul>
    </aside>`;
}

/** Fills the side panel's live bits: the cheapest plan's price, and the pre-launch refund promise while it applies. */
function fillSignupAside() {
  if (!document.querySelector('.auth-aside')) return;
  fetch('/api/plans')
    .then((r) => r.json())
    .then((d) => {
      const monthly = (d.plans || []).filter((p) => !p.oneTime && !p.soldOut).sort((a, b) => a.priceCents - b.priceCents)[0];
      const el = document.querySelector('[data-aside-price]');
      if (monthly && el) el.textContent = `From ${money(monthly.priceCents, d.currency).replace(/\.00(?=\D*$)/, '')}/month`;
    })
    .catch(() => {});
  fetch('/api/site')
    .then((r) => r.json())
    .then((s) => {
      const el = document.querySelector('[data-aside-protect]');
      if (el && s && s.prelaunch && !s.launched) el.hidden = false;
    })
    .catch(() => {});
}

function showAuth(forceMode) {
  if (state.me?.firebase) return showFirebaseAuth(forceMode === 'reset' ? 'login' : forceMode);
  const params = new URLSearchParams(location.search);
  const invite = params.get('invite');
  const reset = params.get('reset');
  const mode =
    forceMode ||
    (reset ? 'reset' : invite ? 'invite' : params.has('signup') && state.me?.allowSignup ? 'signup' : 'login');
  const inv = invite ? state.inviteInfo || {} : {};
  const founding = mode === 'signup' && foundingIntent();
  const titles = {
    login: ['Sign in', invite && inv.customer ? 'Sign in to the account you want to use. You can accept the invite right after.' : 'Welcome back! Sign in to manage your servers.'],
    invite: inviteTitle(inv, 'Create your account.'),
    signup: founding ? ['Create your account', 'Your Founding Lifetime spot is waiting.'] : ['Create your account', 'Sign up, pick a plan and create your Minecraft server.'],
    forgot: ['Forgot your password?', "Enter your account's email and we'll send you a link to choose a new password."],
    reset: ['Choose a new password', 'Enter a new password for your account.'],
  };
  const [title, sub] = titles[mode];
  const field = (html) => html;
  // Pre-fill saved onboarding data if available (fallback for Firebase sync issues)
  const savedUsername = localStorage.getItem('th_onboarding_username') || '';
  const savedBirthYear = localStorage.getItem('th_onboarding_birth_year') || '';
  const aside = mode === 'signup' && !founding && !invite ? signupAsideHtml() : '';
  document.body.innerHTML = `
    <div class="auth-screen${aside ? ' auth-split' : ''}">
      <form class="auth-card stack" id="auth-form" autocomplete="on">
        <a href="/" class="brand" style="text-decoration:none;color:inherit"><div class="logo"></div><div><div class="brand-name">Tree Host</div><div class="brand-sub">Minecraft server hosting</div></div></a>
        ${addAccountBanner()}
        <h2>${esc(title)}</h2>
        <p class="muted" style="margin:0" id="auth-sub">${esc(sub)}</p>
        ${invite ? invitePerksHtml(inv) : ''}
        ${
          mode === 'login'
            ? '<label class="field">Username or email <input type="text" name="username" required autocomplete="username"></label>'
            : ['invite', 'signup'].includes(mode)
              ? `<label class="field">Username <input type="text" name="username" required autocomplete="username" minlength="3" maxlength="32" value="${esc(savedUsername)}"></label>`
              : ''
        }
        ${
          ['invite', 'signup', 'forgot'].includes(mode)
            ? `<label class="field">Email <input type="email" name="email" ${mode === 'invite' ? '' : 'required'} autocomplete="email"></label>`
            : ''
        }
        ${
          mode !== 'forgot'
            ? `<label class="field">${mode === 'reset' ? 'New password' : 'Password'} <input type="password" name="password" required minlength="${mode === 'login' ? 1 : 8}" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}"></label>`
            : ''
        }
        ${
          mode === 'signup' || (mode === 'invite' && inv.customer)
            ? `${birthYearField(savedBirthYear)}<label class="check"><input type="checkbox" name="acceptTerms" required>
                 <span>I agree to the <a href="/terms" target="_blank">Terms of Service</a> and <a href="/privacy" target="_blank">Privacy Policy</a></span></label>`
            : ''
        }
        <div id="auth-error" class="auth-error hidden"></div>
        <div id="auth-ok" class="auth-ok hidden"></div>
        <button class="btn primary block">${
          { login: 'Sign in', signup: founding ? 'Create account & finish purchase' : 'Create account', forgot: 'Send reset link', reset: 'Save new password', invite: 'Create account' }[mode]
        }</button>
        ${founding ? '<p class="small muted" style="margin:0;text-align:center" id="auth-founding-note">You\'ll confirm the $199 Founding Lifetime checkout on the next screen.</p>' : ''}
        ${mode === 'login' ? '<p class="small muted" style="margin:0;text-align:center"><a href="#" data-mode="forgot">Forgot your password?</a></p>' : ''}
        ${
          mode === 'login' && state.me?.allowSignup
            ? '<p class="small muted" style="margin:0;text-align:center">No account yet? <a href="#" data-mode="signup">Sign up</a></p>'
            : ['signup', 'forgot', 'reset'].includes(mode)
              ? '<p class="small muted" style="margin:0;text-align:center">Already have an account? <a href="#" data-mode="login">Sign in</a></p>'
              : mode === 'invite' && inv.customer
                ? '<p class="small muted" style="margin:0;text-align:center">Already have a Tree Host account? <a href="#" id="auth-invite-login">Sign in</a></p>'
                : ''
        }
      </form>
      ${aside}
    </div>
    <div id="toasts" class="toasts"></div>`;
  fillSignupAside();
  // GAP-3: swap in the founding wording with the live spot count (mockup G). If the spots
  // sold out (or the fetch failed) while the visitor was travelling, the normal wording stays.
  if (founding) {
    foundingPlanRow().then((row) => {
      const sub = $('#auth-sub');
      const note = $('#auth-founding-note');
      if (!sub) return;
      if (row) sub.textContent = `Your Founding Lifetime spot is waiting — ${row.unitsLeft} of ${row.capTotal} left.`;
      else {
        sub.textContent = 'Sign up, pick a plan and create your Minecraft server.';
        const go = $('#auth-form .btn.primary');
        if (go) go.textContent = 'Create account';
        if (note) note.remove();
      }
    });
  }
  const showError = (msg) => {
    const box = $('#auth-error');
    box.textContent = msg;
    box.classList.remove('hidden');
  };
  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    $('#auth-error').classList.add('hidden');
    const body = {};
    for (const k of ['username', 'email', 'password', 'mcName']) if (f[k]) body[k] = f[k].value.trim();
    if (f.password) body.password = f.password.value;
    if (f.acceptTerms) body.acceptTerms = f.acceptTerms.checked;
    if (f.birthYear) body.birthYear = Number(f.birthYear.value);
    if (f.birthMonth) body.birthMonth = Number(f.birthMonth.value);
    if (f.birthDay) body.birthDay = Number(f.birthDay.value);
    if ((mode === 'signup' || (mode === 'invite' && inv.customer)) && ageBlocked()) return showError('Sorry, you need to be at least 13 to make a Tree Host account.');
    if (invite) body.invite = invite;
    if (reset) body.token = reset;
    if (mode === 'signup') body.signupCode = testerCode();
    if (mode === 'signup') {
      const referral = new URLSearchParams(location.search).get('referral');
      if (referral) body.customerReferralCode = referral;
    }
    // Attribution: where the visitor came from (?ref=, kept in sessionStorage by site.js).
    if (mode === 'signup') {
      try {
        const ref = localStorage.getItem('th_ref') || sessionStorage.getItem('th_ref');
        if (ref) body.ref = ref;
      } catch {}
    }
    const url = {
      login: '/api/auth/login',
      invite: '/api/auth/accept-invite',
      signup: '/api/auth/signup',
      forgot: '/api/auth/forgot',
      reset: '/api/auth/reset',
    }[mode];
    try {
      if (mode === 'login') await withSecondFactor((code) => api('POST', url, code ? { ...body, code: code.code, method: code.method } : body), { username: body && body.username, password: body && body.password });
      else await api('POST', url, body);
      if (mode === 'forgot') {
        const ok = $('#auth-ok');
        ok.textContent = 'If an account uses that email, a reset link is on its way. Check your inbox (and spam).';
        ok.classList.remove('hidden');
        return;
      }
      // Save onboarding data locally as fallback for Firebase sync issues
      if (body.username) {
        try {
          localStorage.setItem('th_onboarding_username', body.username);
          if (body.birthYear) localStorage.setItem('th_onboarding_birth_year', body.birthYear);
        } catch {}
      }
      // Clear saved data after successful login (not signup)
      if (mode === 'login') {
        try {
          localStorage.removeItem('th_onboarding_username');
          localStorage.removeItem('th_onboarding_birth_year');
        } catch {}
      }
      // GAP-3: coming from the donate page's founding CTA, land straight on the purchase step.
      location.href = withDemo(mode === 'signup' || mode === 'invite' ? (mode === 'signup' && founding ? '/dashboard?welcome&plan=founding-lifetime' : '/dashboard?welcome') : invite ? `/dashboard?invite=${encodeURIComponent(invite)}` : '/dashboard');
    } catch (err) {
      noteTooYoung(err);
      showError(err.message);
    }
  });
  const first = $('#auth-form input');
  if (first) first.focus();
  $('#auth-invite-login')?.addEventListener('click', (e) => {
    e.preventDefault();
    showAuth('login'); // keeps ?invite=, so the invite can be accepted after signing in
  });
  $$('[data-mode]').forEach((a) =>
    a.addEventListener('click', (e) => {
      e.preventDefault();
      history.replaceState(null, '', '/dashboard');
      showAuth(a.dataset.mode);
    }),
  );
}

// ---------- invite links ----------

/** Title and subtitle of the sign-up screen for an invite link. */
function inviteTitle(inv, staffSub) {
  if (inv.error) return ['Invite link', inv.error];
  if (inv.customer) return [`Join Tree Host as a ${inv.roleLabel}`, `${inv.invitedBy || 'The Tree Host team'} invited you${inv.note ? ` (${inv.note})` : ''}. Create your account, or sign in if you already have one.`];
  return [`Join the Tree Host team as ${inv.roleLabel || 'staff'}`, `You were invited to help run Tree Host. ${staffSub}`];
}

/** What a creator invite comes with. */
function invitePerksHtml(inv) {
  if (!inv.customer || inv.error) return '';
  const items = [
    `<b>TH | ${esc(String(inv.roleLabel || 'YouTuber').toUpperCase())}</b> badge above your head, in chat and in the player list on Tree Host servers that run plugins`,
    'Your listed servers are <b>featured</b> on the public server list',
    `A ${esc(inv.roleLabel || 'YouTuber')} badge on your Tree Host profile`,
    ...(inv.plan ? [`A free <b>${esc(inv.plan.name)}</b> plan for ${inv.plan.months} month${inv.plan.months === 1 ? '' : 's'}`] : []),
  ];
  return `<div class="invite-perks"><div class="small muted">What you get</div><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul></div>`;
}

/** Signed in and opened a creator invite: accept it on this account. */
function showInviteClaim(token) {
  const inv = state.inviteInfo;
  const u = state.me.user;
  const staffAccount = !CUSTOMER_ROLES.includes(u.role);
  document.body.innerHTML = `
    <div class="auth-screen">
      <div class="auth-card stack">
        <a href="/" class="brand" style="text-decoration:none;color:inherit"><div class="logo"></div><div><div class="brand-name">Tree Host</div><div class="brand-sub">Minecraft server hosting</div></div></a>
        <h2>${esc(inviteTitle(inv)[0])}</h2>
        <p class="muted" style="margin:0">${esc(inv.invitedBy || 'The Tree Host team')} invited you${inv.note ? ` (${esc(inv.note)})` : ''}.
          You're signed in as <b>${esc(u.username)}</b>${u.role === inv.role ? `, which is already a ${esc(inv.roleLabel)} account` : ''}.</p>
        ${invitePerksHtml(inv)}
        ${staffAccount ? `<div class="warn-box">This is a staff account, so it can't become a ${esc(inv.roleLabel)}. Sign in with the account the invite is for.</div>` : ''}
        <div id="auth-error" class="auth-error hidden"></div>
        <button class="btn primary block" id="claim-go" ${staffAccount ? 'disabled' : ''}>Accept on ${esc(u.username)}</button>
        <p class="small muted" style="margin:0;text-align:center"><a href="/dashboard?add-account&invite=${encodeURIComponent(token)}">Use a different account</a> · <a href="/dashboard">Not now</a></p>
      </div>
    </div>
    <div id="toasts" class="toasts"></div>`;
  $('#claim-go').addEventListener('click', async () => {
    $('#claim-go').disabled = true;
    try {
      const r = await api('POST', '/api/auth/invite/claim', { invite: token });
      sessionStorage.setItem('th.toast', `Welcome! You're now a Tree Host ${r.roleLabel}.${inv.plan ? ' Your free plan is in Billing.' : ''}`);
      location.href = '/dashboard';
    } catch (e) {
      $('#auth-error').textContent = e.message;
      $('#auth-error').classList.remove('hidden');
      $('#claim-go').disabled = false;
    }
  });
}

// ---------- sidebar user box ----------

function renderUserBox() {
  const el = $('#user-box');
  if (!el) return;
  if (!isTeam()) {
    el.classList.add('hidden');
    return;
  }
  const u = state.me.user;
  const canOpenStaff = hasPerm('console.access') || u.needs2fa;
  el.classList.remove('hidden');
  el.innerHTML = `
    <div class="ub-profile">
      <div class="ub-name">${esc(u.username)}</div>
      <div class="ub-badges">
        <span class="badge ${ROLE_BADGE[u.role] || ''}">${esc(u.roleLabel || ROLE_LABEL[u.role] || u.role)}</span>
        ${u.lifetime ? '<span class="badge lifetime-badge">Lifetime</span>' : ''}
        ${u.email ? (u.firebase && !u.emailVerified ? '<span class="badge yellow" title="Verify your email in Account settings">Email unverified</span>' : '<span class="badge green" title="Email verified">✓ Verified</span>') : ''}
        ${underAgeTag(u)}${creatorAgreementTag(u, true)}
      </div>
    </div>
    ${state.me.lanUrls?.length
      ? `<div class="ub-link small">Home network: <span class="copy" data-copy="${esc(state.me.lanUrls[1] || state.me.lanUrls[0])}" title="Click to copy">${esc((state.me.lanUrls[1] || state.me.lanUrls[0]).replace('http://', ''))}</span></div>`
      : ''}
    <details class="sidebar-disclosure account-disclosure tools-disclosure">
      <summary><svg class="ic" aria-hidden="true"><use href="/icons.svg#gear"></use></svg> Account & tools</summary>
      <div class="sidebar-disclosure-body account-actions">
        <a class="help-link" href="/account"><svg class="ic" aria-hidden="true"><use href="/icons.svg#user"></use></svg> Account settings</a>
        <button class="help-link" id="ub-security" type="button">${ic('lock')} Security ${u.needs2fa ? '<span class="nav-count">!</span>' : ''}</button>
        ${state.me.hosted ? '<button class="help-link" id="ub-billing" type="button">' + ic('card') + ' Billing</button>' : ''}
        ${canOpenStaff ? `<a class="help-link" href="/admin">${ic('shield')} Staff Console</a>` : ''}
        <button class="help-link" id="ub-streamer" type="button">${ic('monitor')} Streamer mode</button>
        <button class="help-link" id="ub-switch" type="button">${ic('users')} Switch account</button>
        <button class="help-link ub-signout" id="ub-logout" type="button">${ic('log-out')} Sign out</button>
      </div>
    </details>`;
  $('#ub-security').addEventListener('click', openSecurity);
  $('#ub-switch').addEventListener('click', () => openAccountSwitcher().catch((e) => toast(e.message, 'error')));
  $('#ub-streamer').addEventListener('click', () => window.streamerMode && window.streamerMode.toggle());
  if ($('#ub-billing')) $('#ub-billing').addEventListener('click', openBilling);
  $('#ub-logout').addEventListener('click', () => signOut(false));
  $$('[data-copy]', el).forEach((b) =>
    b.addEventListener('click', () => navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Copied'))),
  );
}

// ---------- several accounts: switch, add, sign out ----------

/** "Adding another account" note on the sign-in screen (with a way back). */
function addAccountBanner() {
  if (!new URLSearchParams(location.search).has('add-account') || !state.me?.user) return '';
  return `<div class="warn-box">Adding another account. You stay signed in as <b>${esc(state.me.user.username)}</b> and can switch between them.
    <a href="/dashboard">Cancel</a></div>`;
}

/** Signs out of this account (switching to another one on this browser if there is one), or of all of them. */
async function signOut(all) {
  const r = await api('POST', '/api/auth/logout', all ? { all: true } : undefined).catch(() => ({}));
  if (r.switchedTo) {
    sessionStorage.setItem('th.toast', `Signed out. You're now using ${r.switchedTo}.`);
    location.href = '/dashboard';
    return;
  }
  const fb = await firebaseAuth().catch(() => null);
  if (fb) await fb.signOut(fb.auth).catch(() => {});
  location.href = '/';
}

async function switchAccount(userId) {
  const r = await api('POST', '/api/auth/switch', { userId });
  sessionStorage.setItem('th.toast', `Switched to ${r.username}`);
  location.href = location.pathname.startsWith('/admin') ? '/dashboard' : location.pathname + location.hash;
}

async function openAccountSwitcher() {
  const { accounts, max } = await api('GET', '/api/auth/accounts');
  const { root } = openModal(`
    <h2>Switch account</h2>
    <p class="hint" style="margin-top:-8px">Accounts signed in on this browser. Tree Host treats accounts used together as linked.</p>
    <div class="stack" style="gap:8px">${accounts
      .map((a) => `<button class="acct-row ${a.active ? 'active' : ''}" data-switch="${esc(a.id)}" ${a.active ? 'disabled' : ''}>
        <span class="acct-avatar">${esc(a.username.slice(0, 1).toUpperCase())}</span>
        <span class="acct-text"><b>${esc(a.username)}</b><span class="small muted">${esc(a.email || 'no email')}</span></span>
        <span class="badge ${ROLE_BADGE[a.role] || ''}">${esc(a.roleLabel)}</span>
        ${a.restricted ? `<span class="badge red">${esc(a.restricted)}</span>` : ''}
        ${a.active ? '<span class="badge green">using now</span>' : ''}
      </button>`)
      .join('')}</div>
    <div class="row" style="margin-top:14px;flex-wrap:wrap">
      ${accounts.length < max ? '<a class="btn primary" href="/dashboard?add-account">＋ Add another account</a>' : `<span class="muted small">You can be signed in to ${max} accounts at once.</span>`}
      <span style="flex:1"></span>
      ${accounts.length > 1 ? '<button class="btn" id="sw-all">Sign out of all</button>' : ''}
    </div>
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`);
  $$('[data-switch]', root).forEach((b) => b.addEventListener('click', () => attempt(() => switchAccount(b.dataset.switch))));
  if ($('#sw-all', root)) $('#sw-all', root).addEventListener('click', () => confirm('Sign out of every account on this browser?') && signOut(true));
}

/**
 * The page-level container with this id (#modal-root, #toasts), created if it's missing. The sign-in screen replaces
 * the whole <body>, which removes them; without this, the 2FA code prompt crashed and staff couldn't sign in.
 */
function pageLayer(id, className = '') {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    if (className) el.className = className;
    document.body.appendChild(el);
  }
  return el;
}

/**
 * Minecraft names, both editions - the same rule as src/mc-name.js, which is the one that counts.
 * Java is letters, numbers and _; a Bedrock gamertag may contain single spaces, which is why the
 * Java rule alone turned every Bedrock player away with a message about their own name being wrong.
 */
const MC_JAVA_RE = /^[A-Za-z0-9_]{3,16}$/;
const mcIsJava = (n) => MC_JAVA_RE.test(String(n || ''));
const mcIsGamertag = (n) => /^[A-Za-z0-9 ]{3,16}$/.test(String(n || '')) && !/^ | $|  /.test(String(n || ''));
const mcIsName = (n) => mcIsJava(n) || mcIsGamertag(n);
/** Why a name was refused - said in terms of the edition they were evidently aiming at. */
function mcWhyNot(name) {
  const n = String(name || '');
  if (/^ | $/.test(n)) return 'A gamertag cannot start or end with a space.';
  if (/  /.test(n)) return 'A gamertag cannot have two spaces in a row.';
  if (n.includes(' ')) return 'Bedrock gamertags are 3-16 characters: letters, numbers and single spaces.';
  if (/[^A-Za-z0-9_]/.test(n)) return 'A Java username is letters, numbers and underscores only.';
  return '3-16 characters: a Java username, or a Bedrock gamertag.';
}

/** What we found, and - for Bedrock - the name a server will actually call them. */
function mcFoundText(r) {
  if (r.edition !== 'bedrock') return `That's ${r.name}. If the head is wrong, it is the skin Mojang has for that account.`;
  const as = `On a server you join as ${r.serverName || mcServerName(r.name)}, which is how Bedrock players appear on a Java server.`;
  return r.unverified
    ? `Saved as a Bedrock gamertag. We could not confirm it with Xbox just now, so check the spelling. ${as}`
    : `That's ${r.name} on Bedrock. ${as}`;
}

/** What a server calls a Bedrock player: Floodgate's prefix, spaces as underscores, cut to 16. */
const mcServerName = (n) => (mcIsJava(n) ? String(n) : ('.' + String(n || '').trim().replace(/ /g, '_')).slice(0, 16));

/**
 * `onClose` runs however the window goes away - the button, Escape, or a click on the backdrop.
 * Without it a caller waiting on a promise has no way to know the person dismissed it, and anything
 * chained after the window simply never runs.
 * opts.size: 'sm' for a narrow window (a question with two buttons), otherwise the usual width.
 */
function openModal(html, onClose, opts = {}) {
  const root = pageLayer('modal-root');
  root.innerHTML = `<div class="modal-bg" id="modal-bg"><div class="modal${opts.size === 'sm' ? ' modal-sm' : ''}" role="dialog" aria-modal="true">${html}</div></div>`;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    root.innerHTML = '';
    document.removeEventListener('keydown', onKey);
    if (typeof onClose === 'function') { try { onClose(); } catch {} }
  };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  $('#modal-bg').addEventListener('mousedown', (e) => e.target.id === 'modal-bg' && close());
  $$('[data-close]', root).forEach((b) => b.addEventListener('click', close));
  return { root, close };
}

/**
 * A yes/no question in the site's own window, instead of the browser's confirm(). Resolves true only when the
 * confirm button is pressed; Cancel, Escape and a click outside all resolve false. Every text is plain (escaped).
 *   note: a warning shown first; facts: [label, value] rows (skipped when the value is empty);
 *   points: what will happen, as a list; danger: the confirm button reads as a risky action.
 */
function confirmModal({ title, icon = '', note = '', facts = [], points = [], confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    const rows = facts.filter(([, v]) => v);
    const { root, close } = openModal(`
      <h2>${icon ? `${ic(icon)} ` : ''}${esc(title)}</h2>
      ${note ? `<div class="warn-box small cm-note">${ic('alert')} ${esc(note)}</div>` : ''}
      ${rows.length ? `<dl class="cm-facts">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
      ${points.length ? `<ul class="cm-points">${points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
      <div class="modal-actions">
        <button type="button" class="btn" data-close>Cancel</button>
        <button type="button" class="btn ${danger ? 'cm-danger' : 'primary'}" id="cm-ok">${esc(confirmLabel)}</button>
      </div>`, () => { if (!answered) resolve(false); }, { size: 'sm' });
    $('#cm-ok', root).addEventListener('click', () => { answered = true; resolve(true); close(); });
    // Cancel has focus, so Enter alone never confirms something risky.
    $('[data-close]', root).focus();
  });
}

/** The question asked before staff turn off someone's two-factor sign-in (People, and Requests). */
function confirmTwoFactorOff({ username, email, contact, message, closesRequest }) {
  return confirmModal({
    title: `Turn off two-factor for ${username}?`,
    icon: 'lock',
    note: "Only do this once you're sure it's really them: check their verified email, Discord, Minecraft name or payments.",
    facts: [['Account email', email], ['Reach them at', contact], ['They said', message]],
    points: [
      'They are signed out on every device.',
      'They can sign in with just their password.',
      `We email ${email || 'their address'} to say it was turned off.`,
      ...(closesRequest ? ['This closes their request.'] : []),
    ],
    confirmLabel: 'Turn off two-factor',
    danger: true,
  });
}

// ---------- two-factor sign-in (authenticator app codes, emailed codes, passkeys) ----------

/** The second-factor methods the account offers, from the server's MFA_REQUIRED answer. */
function mfaMethodsOf(err) {
  return Array.isArray(err.methods) && err.methods.length ? err.methods : ['totp'];
}

/** Asks for the 6-digit code (or a recovery code) during sign-in. Resolves with the code, or null if cancelled.
 *  methods: ['totp'] authenticator app only, ['totp','email'] app or a code we emailed, method: which is asked for. */
function askSecondFactor(message, methods = ['totp'], method = 'totp') {
  return new Promise((resolve) => {
    const emailOn = methods.includes('email');
    const { root, close } = openModal(`
      <h2>${ic('lock')} Two-factor sign-in</h2>
      <p class="muted" style="margin-top:-6px">${esc(message || (method === 'email'
        ? `Enter the code we just sent to your email${methods.includes('totp') ? ', or use your authenticator app' : ''}.`
        : 'Enter the 6-digit code from your authenticator app.'))}</p>
      <form id="tf-form" class="stack">
        <input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="11" placeholder="123456" required style="font-size:22px;letter-spacing:4px;text-align:center">
        <p class="hint" style="margin:0">Lost your phone? Type one of your recovery codes instead.</p>
        <div class="row" style="gap:10px;justify-content:center;flex-wrap:wrap">
          ${methods.includes('totp') ? `<button type="button" class="btn sm ${method === 'totp' ? 'primary' : ''}" id="tf-m-totp">${ic('phone')} Authenticator app</button>` : ''}
          ${emailOn ? `<button type="button" class="btn sm ${method === 'email' ? 'primary' : ''}" id="tf-m-email">${ic('mail')} Email me a code</button>` : ''}
          <button type="button" class="btn sm" disabled title="Passkeys (fingerprint or face sign-in) aren't finished yet">${ic('key')} Passkey</button>
        </div>
        <p class="hint" style="margin:0;text-align:center"><a href="#" id="tf-help">Can't use two-factor? Ask support to turn it off</a></p>
        <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Sign in</button></div>
      </form>`);
    let done = false;
    $('#tf-help', root).addEventListener('click', (e) => { e.preventDefault(); done = true; close(); resolve({ method: 'help' }); });
    $('#tf-form', root).addEventListener('submit', (e) => {
      e.preventDefault();
      done = true;
      resolve({ typed: e.target.elements.code.value.trim() });
      close();
    });
    if ($('#tf-m-totp', root)) $('#tf-m-totp', root).addEventListener('click', () => { done = true; close(); resolve({ method: 'totp' }); });
    if ($('#tf-m-email', root)) $('#tf-m-email', root).addEventListener('click', () => { done = true; close(); resolve({ method: 'email' }); });
    $$('[data-close]', root).forEach((b) => b.addEventListener('click', () => !done && resolve(null)));
    $('input', root).focus();
  });
}

/** "Can't use two-factor?": how to reach them and what happened. Resolves with { contact, message }, or null. */
function askTwoFactorHelp() {
  return new Promise((resolve) => {
    const { root, close } = openModal(`
      <h2>${ic('lock')} Ask support to turn off two-factor</h2>
      <p class="muted" style="margin-top:-6px">Can't get a code? Send us a request and a staff member will check it's really you, then turn two-factor sign-in off so you can sign in with your password. We'll email your account address when it's done.</p>
      <form id="tfh-form" class="stack">
        <label class="field">How can we reach you? <span class="muted small" style="font-weight:400">Optional. Your account email may be the thing that isn't working.</span>
          <input type="text" name="contact" maxlength="120" autocomplete="off" placeholder="Your Discord name, or another email address"></label>
        <label class="field">What happened? <span class="muted small" style="font-weight:400">Optional</span>
          <textarea name="message" rows="3" maxlength="500" placeholder="For example: I lost my phone, or the email code never arrives."></textarea></label>
        <div class="modal-actions"><button type="button" class="btn" data-close>Back</button><button class="btn primary">Send request</button></div>
      </form>`);
    let done = false;
    $('#tfh-form', root).addEventListener('submit', (e) => {
      e.preventDefault();
      done = true;
      const f = e.target.elements;
      resolve({ contact: f.contact.value.trim(), message: f.message.value.trim() });
      close();
    });
    $$('[data-close]', root).forEach((b) => b.addEventListener('click', () => !done && resolve(null)));
    $('input', root).focus();
  });
}

/**
 * Runs a sign-in request, handling the 2FA step (and retrying) when the account has it on. When several
 * methods are on, "Email me a code" fetches a code to the account's address first and the typed code is
 * sent back marked method=email. "Can't use two-factor?" files a request for support to turn it off.
 * proof: what the first sign-in step used - { username, password } for password sign-in, { idToken, login } for
 * Firebase - (a plain string is taken as the typed login). The emailed-code ask uses the login or the token; the
 * request to support sends all of it, since the server checks that first step again.
 * Resolves with the response, or throws CANCELLED.
 */
async function withSecondFactor(send, proof) {
  const p = typeof proof === 'string' || !proof ? { login: proof || '' } : proof;
  const login = p.login || p.username || '';
  let message;
  let method = 'totp';
  let methods = ['totp'];
  try {
    return await send(undefined);
  } catch (err) {
    if (err.code !== 'MFA_REQUIRED') throw err;
    methods = mfaMethodsOf(err);
  }
  for (;;) {
    const picked = await askSecondFactor(message, methods, method);
    if (!picked) throw Object.assign(new Error('Sign-in cancelled.'), { code: 'CANCELLED' });
    if (picked.method === 'email') {
      // Ask the server to email a code, then come back asking for it. The answer never says whether
      // the address has an account, so show the same thing either way.
      try {
        await api('POST', '/api/auth/2fa/email/login-code', { login, ...(p.idToken ? { idToken: p.idToken } : {}) });
      } catch (e) {
        if (e.status !== 503) toast(e.message, 'error');
        else message = e.message;
        continue;
      }
      method = 'email';
      message = `Enter the code we just sent to your email${methods.includes('totp') ? ', or use your authenticator app' : ''} — it also goes to your backup address if you have one.`;
      continue;
    }
    if (picked.method === 'totp') {
      method = 'totp';
      message = undefined;
      continue;
    }
    if (picked.method === 'help') {
      const help = await askTwoFactorHelp();
      if (!help) continue;
      try {
        const r = await api('POST', '/api/auth/2fa/help-request', {
          ...(p.idToken ? { idToken: p.idToken } : { username: p.username || login, password: p.password }),
          contact: help.contact,
          message: help.message,
        });
        message = r.already
          ? "You've already asked: a staff member will look at it soon. We'll email you when two-factor is off."
          : "Request sent. A staff member will check it's you and email you when two-factor is off, usually within 2 days.";
        toast('Request sent to support.');
      } catch (e) {
        message = e.message;
      }
      continue;
    }
    try {
      return await send({ code: picked.typed, method });
    } catch (e2) {
      if (e2.code !== 'MFA_INVALID') throw e2;
      message = e2.message;
    }
  }
}

/** Account → Security: two-factor sign-in. */
function openSecurity() {
  const { root } = openModal(`
    <h2>${ic('lock')} Security</h2>
    <p class="muted" style="margin-top:-6px">Keep your Tree Host account safe, even if someone learns your password.</p>
    <div class="card stack" id="sec-2fa"></div>
    <div class="card stack" id="sec-backup"></div>
    <div class="card stack" id="sec-passkeys"><h3>${ic('key')} Passkeys</h3>
      <p class="hint" style="margin:0">Passkeys (sign in with your fingerprint or face, nothing to type) are on our list.
        <b>Not finished yet</b> — while they're in the works, an authenticator app plus emailed codes and recovery codes keep
        your account safe.</p></div>
    <div class="card stack" id="sec-sessions"><h3>${ic('globe')} Signed-in browsers</h3><p class="muted" style="margin:0">Loading...</p></div>
    <div class="card stack">
      <h3>${ic('key')} Password</h3>
      <p class="hint" style="margin:0">${state.me.user.firebase ? 'You sign in with your email or Google: change your password from the sign-in page with <b>Forgot password</b>.' : 'Change it in <b>Account</b>. Use a long one you don\'t use anywhere else.'}</p>
    </div>
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`);
  renderTwoFactorCard($('#sec-2fa', root));
  renderBackupEmailCard($('#sec-backup', root));
  renderSessionsCard($('#sec-sessions', root));
}

/** Account → Security → Signed-in browsers: where this account is signed in (server-side sessions), with the
 *  option to sign out of one browser or all the others. 30 days after you last used one, it expires by itself. */
async function renderSessionsCard(box) {
  if (!box) return;
  let data;
  try {
    data = await api('GET', '/api/auth/sessions');
  } catch {
    box.innerHTML = `<h3>${ic('globe')} Signed-in browsers</h3><p class="hint" style="margin:0">Sessions are only tracked in accounts mode.</p>`;
    return;
  }
  const row = (s) => `<div class="row" style="align-items:center;gap:8px">
      <span style="flex:1;min-width:0">
        <b>${s.current ? 'This browser' : 'Another browser'}</b>
        ${s.current ? '<span class="badge green">using now</span>' : ''}
        <span class="small muted" style="display:block">signed in ${new Date(s.createdAt).toLocaleDateString()}
          · last used ${new Date(s.lastSeen).toLocaleString()}</span>
      </span>
      ${s.current ? '' : `<button class="btn sm danger" data-srev="${esc(s.id)}">Revoke</button>`}
    </div>`;
  const list = data.sessions;
  const others = list.filter((s) => !s.current).length;
  box.innerHTML = `<h3>${ic('globe')} Signed-in browsers</h3>
    <p class="hint" style="margin:0">Your account stays signed in for <b>${data.maxAgeDays} days</b> after each use, on each browser
      (2FA is only asked for when you sign in, never while the session lasts). Revoke a browser you don't recognise.</p>
    <div class="stack" style="gap:10px">${list.map(row).join('') || '<span class="muted small">No active sessions.</span>'}</div>
    ${others ? '<div class="row"><button class="btn sm" id="sec-revoke-others">Sign out everywhere else</button></div>' : ''}`;
  $$('[data-srev]', box).forEach((b) =>
    b.addEventListener('click', () => confirm('Sign this browser out of your account?') &&
      attempt(async () => {
        await api('POST', '/api/auth/sessions/revoke', { id: b.dataset.srev });
        toast('Signed out there.');
        renderSessionsCard(box);
      })));
  if ($('#sec-revoke-others', box)) {
    $('#sec-revoke-others', box).addEventListener('click', () => confirm(`Sign out of your account on all ${others} other browser${others > 1 ? 's' : ''}?`) &&
      attempt(async () => {
        const r = await api('POST', '/api/auth/sessions/revoke', { all: true });
        toast(`Signed out of ${r.revoked} other browser${r.revoked === 1 ? '' : 's'}.`);
        renderSessionsCard(box);
      }));
  }
}

function renderTwoFactorCard(box) {
  if (!box) return;
  const u = state.me.user;
  const required = !!u.needs2fa || (u.twoFactor && isTeam() && hasPerm('console.access') && /^https:/.test(state.me.publicUrl || ''));
  const methodsLine = u.twoFactor && u.email
    ? '<p class="hint" style="margin:0">At sign-in you can use the app <b>or</b> a code we email to <b>your email</b> — pick whichever is easier.</p>'
    : '';
  box.innerHTML = u.twoFactor
    ? `<h3>${ic('lock')} Two-factor sign-in</h3>
       <p style="margin:0"><span class="badge green">${ic('check')} On</span> Signing in asks for a code from your authenticator app.</p>
       ${methodsLine}
       ${required ? '<p class="hint" style="margin:0">Staff accounts must keep it on.</p>' : `<div class="row">
         <button class="btn sm" id="tf-off">Turn off</button>
       </div>`}`
    : `<h3>${ic('lock')} Two-factor sign-in</h3>
       <p class="hint" style="margin:0">Protects your account even if someone learns your password: signing in also asks for a 6-digit code
       from an app like Google Authenticator, Authy or 1Password.${u.needs2fa ? ' <b>Staff need it on to use the Staff Console.</b>' : ''}</p>
       <div class="row"><button class="btn primary sm" id="tf-on">Set up two-factor sign-in</button></div>`;
  if ($('#tf-on', box)) $('#tf-on', box).addEventListener('click', () => attempt(() => setUpTwoFactor(box)));
  if ($('#tf-off', box)) {
    $('#tf-off', box).addEventListener('click', () => attempt(async () => {
      const r = await askSecondFactor('Enter a current code to turn two-factor sign-in off.');
      if (!r || !r.typed) return;
      await api('POST', '/api/auth/2fa/disable', { code: r.typed });
      state.me.user.twoFactor = false;
      state.me.user.mfaEmail = false;
      toast('Two-factor sign-in is off.');
      reopenAccount();
    }));
  }
}

/** Account → Security: backup email — a second address that also gets two-factor sign-in codes,
 *  for when the main inbox can't be reached. The address proves it's theirs with a emailed code, and
 *  managing it asks for a current second factor when the account has one. */
function renderBackupEmailCard(box, mode = 'auto') {
  if (!box) return;
  const u = state.me.user;
  const set = u.backupEmail;
  const pending = mode === 'auto' ? u.backupEmailPending : null;
  const factorField = u.twoFactor
    ? `<label class="field">Prove it's you first <span class="muted small" style="font-weight:400">— enter a current authenticator or recovery code (not the one we're about to email)</span>
        <input type="text" name="factor" autocomplete="one-time-code" maxlength="11" placeholder="123456" required></label>`
    : '';
  box.innerHTML = `<h3>${ic('mail')} Backup email</h3>
    <p class="hint" style="margin:0">A second address that gets your two-factor sign-in codes too — handy when you can't reach your main inbox.
      It only counts once a code sent to it is entered, and your main email is told whenever it changes.</p>
    ${set && mode === 'auto' ? `<p style="margin:0">Sign-in codes also go to <b>${esc(set)}</b>.</p>
      <div class="row">
        <button class="btn sm" id="be-change">Change it</button>
        <button class="btn sm danger" id="be-remove">Remove</button>
      </div>` : pending ? `
      <form id="be-confirm" class="stack">
        <p class="hint" style="margin:0">We sent a 6-digit code to <b>${esc(pending)}</b>. Enter it to finish.</p>
        <label class="field">Confirmation code
          <input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" required style="max-width:180px;letter-spacing:3px"></label>
        <div class="row"><button class="btn primary">Confirm backup email</button><button type="button" class="btn sm" id="be-other">Use a different address</button></div>
      </form>` : `
      <form id="be-add" class="stack">
        <p class="hint" style="margin:0">${u.twoFactor ? 'Two steps: prove it\'s you with a current code, then we email a <b>separate</b> confirmation code to the new address.' : 'We\'ll email a 6-digit confirmation code to the new address.'}</p>
        <label class="field">Backup email address
          <input type="email" name="email" maxlength="200" placeholder="you@gmail.com" autocomplete="email" ${set ? `value="${esc(set)}"` : ''} required></label>
        ${factorField}
        <div class="row"><button class="btn primary">${set ? 'Send a new code' : 'Send confirmation code'}</button></div>
      </form>`}`;

  const rerender = () => renderBackupEmailCard(box);

  const add = $('#be-add', box);
  if (add) add.addEventListener('submit', (e) => {
    e.preventDefault();
    attempt(async () => {
      const r = await api('PUT', '/api/account/backup-email', {
        email: add.elements.email.value.trim(),
        code: add.elements.factor ? add.elements.factor.value.trim() : undefined,
      });
      state.me.user.backupEmailPending = r.sentTo;
      toast(`Confirmation code sent to ${r.sentTo}.`);
      rerender();
    });
  });

  const confirm = $('#be-confirm', box);
  if (confirm) confirm.addEventListener('submit', (e) => {
    e.preventDefault();
    attempt(async () => {
      const r = await api('POST', '/api/account/backup-email/confirm', { code: confirm.elements.code.value.trim() });
      state.me.user.backupEmail = r.backupEmail;
      state.me.user.backupEmailPending = null;
      toast('Backup email is on.');
      rerender();
    });
  });

  $('#be-other', box)?.addEventListener('click', () => renderBackupEmailCard(box, 'add'));
  $('#be-change', box)?.addEventListener('click', () => renderBackupEmailCard(box, 'add'));

  $('#be-remove', box)?.addEventListener('click', () => attempt(async () => {
    // Same rule as turning 2FA off: a working second factor proves it's really them.
    let code;
    if (u.twoFactor) {
      for (;;) {
        const r = await askSecondFactor('Enter a current code to remove the backup email.');
        if (!r) return;
        if (r.typed) { code = r.typed; break; }
      }
    }
    await api('DELETE', '/api/account/backup-email', code ? { code } : undefined);
    state.me.user.backupEmail = null;
    state.me.user.backupEmailPending = null;
    toast('Backup email removed.');
    rerender();
  }));
}

async function setUpTwoFactor(box) {
  const { secret, uri } = await api('POST', '/api/auth/2fa/setup');
  box.innerHTML = `<h3>${ic('lock')} Set up two-factor sign-in</h3>
    <div class="tf-setup">
      <div class="tf-qr">${typeof qrSvg === 'function' ? qrSvg(uri, 228) : ''}</div>
      <ol class="tf-steps">
        <li>Install an authenticator app on your phone if you don't have one: <b>Google Authenticator</b>, <b>Microsoft Authenticator</b>, <b>Authy</b> or <b>1Password</b>.</li>
        <li>In the app, add an account and <b>scan this QR code</b>.</li>
        <li>Type the 6-digit code the app shows below.</li>
      </ol>
    </div>
    <details class="tf-manual"><summary>Can't scan it?</summary>
      <p class="small" style="margin:6px 0">Choose <b>Enter a setup key</b> in the app, name it <b>Tree Host</b>, and type this key:</p>
      <code class="tf-key">${esc(secret.replace(/(.{4})/g, '$1 ').trim())}</code> <button type="button" class="btn sm" id="tf-copy">${ic('copy')} Copy</button>
      <br><a href="${esc(uri)}" class="small">On your phone? Open it in your authenticator app</a>
    </details>
    <form id="tf-enable" class="row"><input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" required style="max-width:160px;letter-spacing:3px">
      <button class="btn primary">Turn on</button></form>`;
  $('#tf-copy', box).addEventListener('click', () => navigator.clipboard.writeText(secret).then(() => toast('Key copied.')));
  $('#tf-enable', box).addEventListener('submit', (e) => {
    e.preventDefault();
    attempt(async () => {
      const { recovery } = await api('POST', '/api/auth/2fa/enable', { code: e.target.elements.code.value.trim() });
      state.me.user.twoFactor = true;
      delete state.me.user.needs2fa;
      box.innerHTML = `<h3>${ic('check')} Two-factor sign-in is on</h3>
        <p style="margin:0">Save these <b>recovery codes</b> somewhere safe (a password manager, or printed). Each one signs you in once
        if you lose your phone. They are only shown now.</p>
        <pre class="tf-codes">${recovery.map(esc).join('\n')}</pre>
        <div class="row"><button type="button" class="btn sm" id="tf-copy-codes">${ic('copy')} Copy codes</button>
        ${location.pathname.startsWith('/admin') ? '<button type="button" class="btn primary sm" id="tf-reload">Open the Staff Console</button>' : ''}</div>`;
      $('#tf-copy-codes', box).addEventListener('click', () => navigator.clipboard.writeText(recovery.join('\n')).then(() => toast('Recovery codes copied.')));
      if ($('#tf-reload', box)) $('#tf-reload', box).addEventListener('click', () => location.reload());
    });
  });
  $('input', box).focus();
}

// ---------- account ----------

/** Account → Discord: link once, and the bot keeps the account's Discord roles up to date. */
async function renderDiscordCard(box) {
  const d = await api('GET', '/api/account/discord');
  if (!d.available) return box.classList.add('hidden');
  box.classList.remove('hidden');
  const join = d.invite ? ` You need to be in <a href="${esc(d.invite)}" target="_blank" rel="noopener">the Tree Host Discord</a> to get them.` : '';
  box.innerHTML = d.linked
    ? `<h3>${ic('users')} Discord</h3>
       <p class="hint" style="margin:0">Linked to <b>${esc(d.name || 'your Discord account')}</b>. Your Tree Host roles update by themselves.${join}</p>
       <div class="row"><button class="btn sm" id="dc-unlink">Unlink</button></div>`
    : `<h3>${ic('users')} Discord</h3>
       <p class="hint" style="margin:0">Link your Discord account to get your Customer, Founding Lifetime or creator role automatically.${join}</p>
       <div class="row"><button class="btn primary sm" id="dc-link">Link Discord</button></div>`;
  if ($('#dc-link', box))
    $('#dc-link', box).addEventListener('click', () =>
      attempt(async () => {
        location.href = (await api('POST', '/api/account/discord/start')).url;
      }),
    );
  if ($('#dc-unlink', box))
    $('#dc-unlink', box).addEventListener('click', () => {
      if (!confirm('Unlink your Discord account? Your Tree Host roles in Discord will be removed.')) return;
      attempt(async () => {
        await api('DELETE', '/api/account/discord');
        toast('Discord unlinked');
        await renderDiscordCard(box);
      });
    });
}

/** Re-open the account UI wherever it currently lives: the /account page, or the modal. */
const reopenAccount = () => {
  const body = document.getElementById('account-body');
  return body ? openAccount(body) : openAccount();
};

async function openAccount(el) {
  const u = state.me.user;
  const staffMailProfile = u.staffPrefs ? await api('GET', '/api/account/staff-email-profile').catch(() => null) : null;
  const html = `
    <div class="card acc-overview" id="acc-overview">
      <div class="acc-ov-main">
        <div class="acc-ov-avatar">
          <img id="acc-ov-img" alt="" width="56" height="56" ${u.mcName ? `src="/api/mc/avatar/${encodeURIComponent(u.mcName)}/112"` : 'hidden'}>
          <span class="ms-initial" id="acc-ov-initial" ${u.mcName ? 'hidden' : ''}>${esc((u.username || '?').slice(0, 1).toUpperCase())}</span>
        </div>
        <div class="acc-ov-id">
          <h3 style="margin:0">${esc(u.username)} <span class="badge">${esc(u.roleLabel || u.role)}</span></h3>
          <p class="muted small" style="margin:5px 0 0">${esc(u.email || 'No email on file')}${u.mcName ? ` · Minecraft: <b>${esc(u.mcName)}</b>` : ''} · member since ${u.createdAt ? new Date(u.createdAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : '—'}</p>
        </div>
      </div>
      <div class="acc-ov-chips" id="acc-ov-chips"></div>
    </div>
    <section class="card acc-advertising" id="acc-advertising">
      <div class="acc-advertising-icon">${ic('megaphone')}</div>
      <div class="acc-advertising-copy">
        <h3>Advertising</h3>
        <p class="hint">Create your advertiser profile, add billing details, manage campaigns and track your promotional credit. Advertising is available to account holders aged 18 or older.</p>
        <div class="acc-advertising-meta"><span><b>$10</b> per day</span><span>First 100 eligible advertisers can claim $100 in ad credit</span></div>
      </div>
      <a class="btn primary" href="/advertise">Manage ads <span aria-hidden="true">→</span></a>
    </section>
    ${staffMailProfile && typeof mailSettingsHtml === 'function' ? mailSettingsHtml(staffMailProfile) : ''}
    <form id="acc-username" class="card stack">
      <h3>Username</h3>
      <div class="row" style="gap:10px;align-items:flex-end;flex-wrap:wrap">
        <label class="field" style="flex:1;min-width:200px;margin:0">Your username
          <input type="text" name="username" maxlength="32" value="${esc(u.username)}" autocomplete="username" spellcheck="false"></label>
        <button class="btn primary">Change it</button>
      </div>
      <p class="hint" style="margin:0">This is the name everyone sees, and the one you sign in with. You can change it
        <b>once every 30 days</b>, and the name you let go of is held for you for 30 days so nobody else can take it
        and be mistaken for you. Older records keep the name you had at the time.</p>
      <p class="hint" id="acc-uname-note" style="margin:0"></p>
      <div id="acc-username-msg" class="small" hidden></div>
    </form>
    <form id="acc-profile" class="card stack">
      <h3>Profile</h3>
      <div class="grid2">
        <label class="field">Email <input type="email" name="email" value="${esc(u.email || '')}" autocomplete="email" ${u.firebase ? 'disabled title="Your sign-in email"' : ''}></label>
        <label class="field">Minecraft name
          <div class="row" style="gap:10px;align-items:center;margin:0">
            <img id="acc-mc-head" alt="" width="36" height="36" style="border-radius:7px;image-rendering:pixelated;background:var(--panel-2);flex:none" ${u.mcName ? `src="/api/mc/avatar/${encodeURIComponent(u.mcName)}/72"` : 'hidden'}>
            <input type="text" name="mcName" maxlength="16" value="${esc(u.mcName)}" placeholder="YourMinecraftName" autocomplete="off" spellcheck="false" style="flex:1">
          </div>
          <span class="small" id="acc-mc-msg"></span></label>
      </div>
      <p class="hint" style="margin:0">Your email is used for receipts and password resets. Your Minecraft name is used by the
        <b>Whitelist me</b> and <b>OP me</b> buttons on your servers.</p>
      <div><button class="btn primary">Save</button></div>
    </form>
    ${
      u.teamProfile
        ? `<form id="acc-team" class="card stack">
             <h3>${ic('users')} Team page</h3>
             <p class="hint" style="margin:0">You're on the public <a href="/team" target="_blank">Meet the team</a> page as <b>${esc(u.username)}</b>
               (${esc(u.roleLabel)}), with your Minecraft head as your picture${u.mcName ? '' : ' (add your Minecraft name above)'}.</p>
             <label class="check"><input type="checkbox" name="show" ${u.teamProfile.show !== false ? 'checked' : ''}> Show me on the team page</label>
             <label class="field">Title <span class="muted small">(optional, e.g. Founder, Lead developer)</span>
               <input type="text" name="title" maxlength="40" value="${esc(u.teamProfile.title || '')}"></label>
             <label class="field">About you <span class="muted small">(a sentence or two, 280 characters)</span>
               <textarea name="bio" maxlength="280" rows="3">${esc(u.teamProfile.bio || '')}</textarea></label>
             <div><button class="btn primary">Save</button></div>
           </form>`
        : ''
    }
    ${
      u.creatorProfile
        ? `<form id="acc-creator" class="card stack">
             <h3>${ic('star')} Creator wall</h3>
             <p class="hint" style="margin:0">You're on the <a href="/creators#wall" target="_blank">creator wall</a> as a ${esc(u.roleLabel)},
               with your Minecraft head as your picture${u.mcName ? '' : ' (add your Minecraft name above)'}${u.creatorOwner ? ` and your code <b>${esc(u.creatorOwner)}</b>` : ''}.</p>
             ${
               u.creatorPage && u.creatorPage.path
                 ? `<p style="margin:0"><a class="btn sm" href="${esc(u.creatorPage.path)}" target="_blank">${ic('eye')} View your creator page</a>
                      <span class="muted small">Your own page on Google: ${esc(location.origin + u.creatorPage.path)}</span></p>`
                 : u.creatorPage
                   ? `<p class="hint" style="margin:0">You don't have a creator page yet: ${
                       u.creatorPage.reason === 'age' ? `creator pages are for creators 18 and over, and your account has no birthday saved yet.
                         <button type="button" class="btn sm" id="acc-creator-bday" style="margin-left:6px">${ic('user')} Add your birthday</button>`
                       : u.creatorPage.reason === 'minor' ? 'creator pages are for creators 18 and over. You stay on the creator wall.'
                       : u.creatorPage.reason === 'hidden' ? "you're hidden from the creator wall (tick the box below)."
                       : 'it appears once your creator code is active.'}</p>`
                   : ''
             }
             <label class="check"><input type="checkbox" name="show" ${u.creatorProfile.show !== false ? 'checked' : ''}> Show me on the creator wall</label>
             <label class="field">Name <span class="muted small">(your channel name; empty uses ${esc(u.username)})</span>
               <input type="text" name="name" maxlength="40" value="${esc(u.creatorProfile.name || '')}"></label>
             ${(() => {
               const ch = channelParts(u.creatorProfile.channel);
               return `<div class="row" style="gap:10px;flex-wrap:wrap">
                 <label class="field" style="flex:0 0 190px">Where people find you
                   <select name="platform">${CREATOR_PLATFORMS.map((p) => `<option ${p === ch.platform ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
                 <label class="field" style="flex:1;min-width:200px">Your handle <span class="muted small">(or paste your channel link)</span>
                   <input type="text" name="handle" maxlength="200" placeholder="@yourchannel" value="${esc(ch.handle)}"></label>
               </div>`;
             })()}
             <label class="field">About your channel <span class="muted small">(a sentence, 200 characters)</span>
               <textarea name="bio" maxlength="200" rows="2" placeholder="Minecraft roleplay series every Sunday and Wednesday.">${esc(u.creatorProfile.bio || '')}</textarea></label>
             <div><button class="btn primary">Save</button></div>
           </form>`
        : ''
    }
    ${
      u.staffPrefs
        ? `<form id="acc-staff" class="card stack">
             <h3>${ic('shield')} In Minecraft</h3>
             ${!rbacIsStaffRole(u.role) ? `<p class="hint" style="margin:0">Your creator badge and join message on Tree Host servers${u.mcName ? ` (as <b>${esc(u.mcName)}</b>)` : ''}.</p>` : ''}
             <p class="hint" style="margin:0">How you show up when you join customers' servers as Tree Host staff${u.mcName ? ` (as <b>${esc(u.mcName)}</b>)` : ' (add your Minecraft name above first)'}.
               You can also change these in-game: <code>/thstaff</code> opens the staff menu.</p>
             <div class="acc-group">
               <h5>When you join</h5>
               <label class="check"><input type="checkbox" name="announce" ${u.staffPrefs.announce ? 'checked' : ''}> <span><b>Announce me when I join</b><br><span class="muted small">${rbacIsStaffRole(u.role) ? '"A Tree Host staff member has joined your server".' : `"TH | <your name> joined the game. ${esc(u.roleLabel || 'YouTuber')} on Tree Host".`} Off: a normal join message.</span></span></label>
               ${!rbacIsStaffRole(u.role) && can('creator.badge') ? `<label class="check"><input type="checkbox" name="badge" ${u.staffPrefs.badge !== false ? 'checked' : ''}> <span><b>Badge above my head</b><br><span class="muted small">A "TH | ${esc(u.roleLabel || 'YOUTUBER').toUpperCase()}" tag in your platform's colors, visible above your head and in the tab list. Toggle here and it updates live on every server. Needs Minecraft 1.19.4 or newer.</span></span></label>` : ''}
               ${rbacIsStaffRole(u.role) ? `<label class="check"><input type="checkbox" name="badge" ${u.staffPrefs.badge ? 'checked' : ''}> <span><b>Badge above my head</b><br><span class="muted small">A floating role tag (like TH | DEV) that everyone sees, and you see it too in third person (F5). Needs Minecraft 1.19.4 or newer on the server.</span></span></label>` : ''}
               ${rbacIsStaffRole(u.role) ? `<label class="check"><input type="checkbox" name="tabTag" ${u.staffPrefs.tabTag !== false ? 'checked' : ''}> <span><b>Tag in the tab list</b><br><span class="muted small">Your role badge before your name in the player list (Tab). Off: just your name there. Chat and the badge above your head don't change.</span></span></label>` : ''}
             </div>
             ${rbacIsStaffRole(u.role) ? `
             <div class="acc-group">
               <h5>Permissions</h5>
               <label class="check"><input type="checkbox" name="autoOp" ${u.staffPrefs.autoOp ? 'checked' : ''} ${u.staffPrefs.canOp ? '' : 'disabled'}> <span><b>Make me operator while I'm on a server</b><br><span class="muted small">${u.staffPrefs.canOp ? 'Taken away again when you leave. The owner sees everything you run.' : "Your role can't run commands on customers' servers, so you aren't made operator."}</span></span></label>
             </div>
             <div class="acc-group">
               <h5>How you look</h5>
               <label class="check"><input type="checkbox" name="glow" ${u.staffPrefs.glow !== false ? 'checked' : ''}> <span><b>Glow outline</b><br><span class="muted small">A colored outline around you: blue for Security, gold for the Owner. Who sees it depends on the setting below (Owner only). Minecraft 1.9+.</span></span></label>
               ${u.role === 'owner' ? `<label class="check"><input type="checkbox" name="glowScope" ${u.staffPrefs.glowScope === 'staff' ? 'checked' : ''}> <span><b>Owner glow: staff-only</b><br><span class="muted small">On: only Tree Host staff see your gold glow. Off: everyone sees it.</span></span></label>` : ''}
               <label class="check"><input type="checkbox" name="hideName" ${u.staffPrefs.hideName ? 'checked' : ''}> <span><b>Hide my name while investigating</b><br><span class="muted small">Players see nothing above your head instead of your name (your badge stays). Staff still see you in the tab list.</span></span></label>
               <label class="field">Alias <span class="muted small" style="font-weight:400">(optional — shown instead of your name above your head, 3-16 characters)</span>
                 <input type="text" name="alias" maxlength="16" value="${esc(u.staffPrefs.alias || '')}" placeholder="Investigator" pattern="[A-Za-z0-9_ ]{0,16}"></label>
             </div>` : ''}
             <div><button class="btn primary">Save</button></div>
             <div id="rp-live"></div>
           </form>`
        : ''
    }
    <div class="card stack" id="acc-tokens">
      <h3>API tokens</h3>
      <p class="hint" style="margin:0">Let your build (Gradle, Maven or curl) upload plugins to your servers. Treat them like passwords.</p>
      <div id="tok-list" class="muted">Loading...</div>
      <form id="tok-form" class="row"><input type="text" name="name" placeholder="Token name, e.g. Laptop" maxlength="60"><button class="btn primary">Create token</button></form>
      <div id="tok-new" class="hidden"></div>
    </div>
    ${
      u.firebase
        ? `<div class="card stack" id="acc-password"><h3>Password</h3>
             <p class="hint" style="margin:0">We'll email <b>${esc(u.email)}</b> a link to choose a new password. (Signed in with Google? Manage your password at Google.)</p>
             <div><button class="btn" id="acc-reset">Send password reset email</button></div></div>`
        : ''
    }
    <form id="acc-pw" class="card stack ${u.firebase ? 'hidden' : ''}">
      <h3>Change password</h3>
      <div class="grid2">
        <input type="password" name="currentPassword" placeholder="Current password" autocomplete="current-password">
        <input type="password" name="password" placeholder="New password (8+ characters)" minlength="8" autocomplete="new-password">
      </div>
      <div><button class="btn">Change password</button></div>
    </form>
    <div class="card stack" id="acc-privacy">
      <h3>${ic('lock')} Privacy &amp; your data</h3>
      <label class="check"><input type="checkbox" id="acc-mkt" ${u.marketingOptOut ? '' : 'checked'}> <span><b>Product news and promotions</b><br><span class="muted small">Occasional emails about new features, plans and launches. Receipts, security alerts and replies to your support chats always arrive — they're part of the service.</span></span></label>
      <div>
        <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center">
          <button class="btn" id="acc-export" type="button">${ic('scroll')} Email me a copy of my data</button>
          <span class="small muted" id="acc-export-status"></span>
        </div>
        <p class="hint" style="margin:6px 0 0">We put everything we store about your account into a PDF and email it to you.
          The team has 14 days to send it; you'll see the request here while it's waiting.</p>
      </div>
      <div>
        <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center">
          <button class="btn danger" id="acc-delete" type="button">${ic('trash')} Request account deletion</button>
          <span class="small muted" id="acc-delete-status"></span>
        </div>
        <p class="hint" style="margin:6px 0 0">This can't be undone: your servers, plans and sign-in all end. The team reviews
          every request first — usually within 14 days — and confirms with you by email before anything is deleted.</p>
      </div>
    </div>
    <div class="card stack hidden" id="acc-discord"></div>
    <div class="card stack" id="acc-2fa"></div>
    <div class="card stack" id="acc-backup"></div>
    <div class="card stack" id="acc-updates">
      <h3>${ic('sparkle')} What's new</h3>
      <p class="hint" style="margin:0">Every week's changes — what the team added, fixed and improved — is on the updates page.</p>
      <p class="hint" id="acc-latest" style="margin:0"></p>
      <div><a class="btn" href="/updates.html" target="_blank" rel="noopener">${ic('scroll')} View change log</a></div>
    </div>
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`;
  let root, close;
  if (el) {
    // The /account page: same cards and handlers, no modal chrome.
    el.innerHTML = `<div class="account-body">${html}</div>`;
    root = el.firstElementChild;
    close = () => reopenAccount()
      .then(() => { if (typeof buildAccountNav === 'function') buildAccountNav(); })
      .catch(() => {});
    const ma = $('.modal-actions', root);
    if (ma) ma.remove();
  } else {
    ({ root, close } = openModal(`<h2>Your account</h2>${html}`));
  }
  renderTwoFactorCard($('#acc-2fa', root));
  renderBackupEmailCard($('#acc-backup', root));
  renderDiscordCard($('#acc-discord', root)).catch(() => {});

  const loadTokens = async () => {
    const list = await api('GET', '/api/auth/tokens');
    $('#tok-list', root).innerHTML = list.length
      ? `<table><tbody>${list
          .map(
            (t) => `<tr><td>${esc(t.name)}</td><td class="small muted">created ${new Date(t.createdAt).toLocaleDateString()}${
              t.lastUsed ? ` · last used ${new Date(t.lastUsed).toLocaleString()}` : ' · never used'
            }</td><td class="actions-cell"><button class="btn sm danger" data-tdel="${esc(t.id)}">Delete</button></td></tr>`,
          )
          .join('')}</tbody></table>`
      : 'No tokens yet.';
    $$('[data-tdel]', root).forEach((b) =>
      b.addEventListener('click', () => {
        if (!confirm('Delete this token? Builds using it will stop deploying.')) return;
        attempt(async () => {
          await api('DELETE', `/api/auth/tokens/${b.dataset.tdel}`);
          loadTokens();
        });
      }),
    );
  };
  loadTokens().catch((e) => toast(e.message, 'error'));

  // The head next to the Minecraft name box, checked as they type.
  //
  // This is the whole point of the check: an unknown name is not an error anywhere downstream -
  // mc-heads answers every name it does not know with the same default Steve - so without this a
  // typo, or a Bedrock gamertag, silently shows a head that is not yours and nothing says why.
  (() => {
    const f = $('#acc-profile', root);
    const img = $('#acc-mc-head', root);
    const msg = $('#acc-mc-msg', root);
    if (!f || !img || !msg) return;
    let timer;
    const show = (text, cls) => { msg.textContent = text; msg.className = `small ${cls}`; };
    const look = async () => {
      const name = f.mcName.value.trim();
      if (!name) { img.hidden = true; show('', 'muted'); return; }
      if (!mcIsName(name)) { img.hidden = true; show(mcWhyNot(name), 'code-warn'); return; }
      show('Checking…', 'muted');
      try {
        const r = await api('GET', `/api/mc/check/${encodeURIComponent(name)}`);
        if (r.ok) {
          img.src = `/api/mc/avatar/${encodeURIComponent(r.name)}/72`;
          img.hidden = false;
          // Mojang's own casing, so what shows here is what shows in game. Xbox has no canonical
          // casing, so a gamertag is left exactly as it was typed.
          if (r.name !== name) f.mcName.value = r.name;
          show(mcFoundText(r), 'muted');
        } else if (r.reason === 'unknown') {
          img.hidden = true;
          show('No Minecraft account has that name. A Java username is letters, numbers and _; a Bedrock gamertag can have spaces.', 'code-warn');
        } else {
          show("Could not reach Minecraft to check. You can still save it.", 'muted');
        }
      } catch {
        show("Could not check that right now. You can still save it.", 'muted');
      }
    };
    f.mcName.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(look, 500); });
    if (f.mcName.value.trim()) look();
  })();

  // Staff: Mail settings (signature, out-of-office, Mail defaults): public/mail.js.
  if (staffMailProfile && typeof wireMailSettings === 'function') wireMailSettings(root, staffMailProfile);
  $('#acc-username', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const msg = $('#acc-username-msg', root);
    const next = f.username.value.trim();
    msg.hidden = true;
    if (next === u.username) return;
    // Worth a confirm: it is the name other people know them by, and they cannot undo it for a month.
    if (!confirm(`Change your username to "${next}"?\n\nYou won't be able to change it again for 30 days, and you'll sign in with the new one.`)) {
      f.username.value = u.username;
      return;
    }
    attempt(async () => {
      const fresh = await api('POST', '/api/auth/me/username', { username: next });
      state.me.user = { ...state.me.user, ...fresh };
      u.username = fresh.username;
      toast(`You're ${fresh.username} now.`);
      close();
    }).catch((err) => {
      msg.textContent = err.message;
      msg.className = 'small code-warn';
      msg.hidden = false;
      f.username.value = u.username;
    });
  });

  $('#acc-profile', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target.elements;
    attempt(async () => {
      state.me.user = { ...state.me.user, ...(await api('PATCH', '/api/auth/me', { mcName: f.mcName.value.trim(), ...(u.firebase ? {} : { email: f.email.value.trim() }) })) };
      renderUserBox();
      toast('Saved');
    });
  });
  if ($('#acc-team', root))
    $('#acc-team', root).addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target.elements;
      attempt(async () => {
        state.me.user.teamProfile = await api('PUT', '/api/account/team-profile', { show: f.show.checked, title: f.title.value, bio: f.bio.value });
        toast('Team page updated');
      });
    });
  // No birthday saved (staff are never asked for it): add it here, and the creator page appears if they're 18 or over.
  $('#acc-creator-bday', root)?.addEventListener('click', () => {
    close();
    accountBirthdayPrompt(true)
      .then(async () => {
        state.me = await api('GET', '/api/auth/me');
        const page = state.me.user && state.me.user.creatorPage;
        if (page && page.path) toast('Your creator page is live.');
        reopenAccount();
      })
      .catch((err) => toast(err.message, 'error'));
  });
  if ($('#acc-creator', root))
    $('#acc-creator', root).addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target.elements;
      attempt(async () => {
        const channel = channelLink(f.platform.value, f.handle.value);
        if (f.handle.value.trim() && !channel) throw new Error(`That doesn't look like a ${f.platform.value} handle. Use letters, numbers, dots, dashes and underscores, or paste your channel link.`);
        state.me.user.creatorProfile = await api('PUT', '/api/account/creator-profile', { show: f.show.checked, name: f.name.value, channel, bio: f.bio.value });
        toast('Creator wall updated');
      });
    });
  if ($('#acc-staff', root))
    $('#acc-staff', root).addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target.elements;
      attempt(async () => {
        state.me.user.staffPrefs = await api('PUT', '/api/account/staff-prefs', {
          announce: f.announce.checked,
          badge: f.badge ? f.badge.checked : undefined,
          autoOp: f.autoOp ? f.autoOp.checked : undefined,
          glow: f.glow ? f.glow.checked : undefined,
          glowScope: f.glowScope ? (f.glowScope.checked ? 'staff' : 'everyone') : undefined,
          hideName: f.hideName ? f.hideName.checked : undefined,
          tabTag: f.tabTag ? f.tabTag.checked : undefined,
          alias: f.alias ? (f.alias.value || '').trim() : undefined,
        });
        toast('Saved. Servers pick it up within a few seconds.');
      });
    });
  // Live in-game preview: re-renders as the staff member flips their own settings.
  const renderRp = () => {
    const box = $('#rp-live', root);
    if (!box) return;
    if (!u.mcName) {
      box.innerHTML = '<p class="muted small" style="margin:12px 0 0">Add your Minecraft name above — the preview renders your own skin with your role badge and glow.</p>';
      return;
    }
    const f = $('#acc-staff', root).elements;
    box.innerHTML = `<h3 style="margin:14px 0 8px;font-size:14px">In-game preview</h3>` + rolePreview(u.mcName, {
      role: u.roleLabel || u.role,
      alias: f.alias ? (f.alias.value || '').trim() : '',
      hideName: f.hideName ? f.hideName.checked : false,
      tabTag: f.tabTag ? f.tabTag.checked : true,
      glow: f.glow ? f.glow.checked : false,
      announce: f.announce.checked,
      glowScope: f.glowScope && f.glowScope.checked ? 'staff' : 'everyone',
      staffViewing: true,
    });
  };
  if ($('#rp-live', root)) {
    ['announce', 'glow', 'hideName', 'tabTag', 'alias', 'glowScope'].forEach((n) => $(`#acc-staff [name=${n}]`, root)?.addEventListener('input', renderRp));
    if (u.mcName) renderRp();
  }
  if ($('#acc-reset', root))
    $('#acc-reset', root).addEventListener('click', () =>
      attempt(async () => {
        await sendResetEmail(u.email);
        toast('Reset email sent. Check your inbox.');
      }),
    );
  $('#acc-pw', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target.elements;
    attempt(async () => {
      await api('PATCH', '/api/auth/me', { currentPassword: f.currentPassword.value, password: f.password.value });
      f.currentPassword.value = '';
      f.password.value = '';
      toast('Password changed');
    });
  });
  $('#tok-form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const name = e.target.elements.name.value.trim() || 'Token';
    attempt(async () => {
      const { token } = await api('POST', '/api/auth/tokens', { name });
      e.target.elements.name.value = '';
      const box = $('#tok-new', root);
      box.classList.remove('hidden');
      box.innerHTML = `
        <div class="token-box">
          <div class="small"><b>Copy this token now.</b> It won't be shown again.</div>
          <code class="copy" data-copy="${esc(token)}" title="Click to copy">${esc(token)}</code>
        </div>`;
      $('[data-copy]', box).addEventListener('click', (ev) =>
        navigator.clipboard.writeText(ev.target.dataset.copy).then(() => toast('Token copied')),
      );
      loadTokens();
    });
  });

  // Privacy & data card: marketing opt-out plus the export/delete requests (src/account-requests.js).
  (() => {
    const card = $('#acc-privacy', root);
    if (!card) return;
    const mkt = $('#acc-mkt', root);
    const exportBtn = $('#acc-export', root);
    const exportStatus = $('#acc-export-status', root);
    const deleteBtn = $('#acc-delete', root);
    const deleteStatus = $('#acc-delete-status', root);
    if (!mkt || !exportBtn || !deleteBtn) return;

    const reqLine = (r) => {
      if (!r) return '';
      const made = new Date(r.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
      if (r.status === 'pending') {
        const due = new Date(r.dueAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
        return `Requested ${made} — the team has until ${due}. <button class="btn sm" data-rcancel="${esc(r.id)}">Cancel</button>`;
      }
      if (r.status === 'fulfilled') return r.kind === 'export' ? `Sent — check your email (and spam).` : '';
      if (r.status === 'declined') return `Couldn't be completed — reply to the email we sent you.`;
      return '';
    };

    const loadRequests = async () => {
      let list = [];
      try { list = await api('GET', '/api/account/requests'); } catch { return; }
      const ex = list.find((r) => r.kind === 'export');
      const del = list.find((r) => r.kind === 'delete');
      exportStatus.innerHTML = reqLine(ex);
      deleteStatus.innerHTML = reqLine(del);
      exportBtn.disabled = !!(ex && ex.status === 'pending');
      deleteBtn.disabled = !!(del && del.status === 'pending');
      $$('[data-rcancel]', card).forEach((b) => b.addEventListener('click', () => {
        attempt(async () => {
          await api('POST', `/api/account/requests/${encodeURIComponent(b.dataset.rcancel)}/cancel`);
          toast('Request cancelled');
          loadRequests();
        });
      }));
    };

    mkt.addEventListener('change', () => {
      attempt(async () => {
        const r = await api('PUT', '/api/account/email-prefs', { marketing: mkt.checked });
        if (state.me.user) state.me.user.marketingOptOut = r.marketingOptOut;
        toast(mkt.checked ? 'Product news turned on' : 'Product news turned off — receipts and security emails still arrive');
      }).catch(() => { mkt.checked = !mkt.checked; });
    });

    exportBtn.addEventListener('click', () => {
      if (!confirm('Email me a copy of my data?\n\nWe will build a PDF of everything we store about your account and send it to your email address. The team has 14 days to send it.')) return;
      attempt(async () => {
        await api('POST', '/api/account/data-request');
        toast('Request sent — watch this page for the update');
        loadRequests();
      });
    });

    deleteBtn.addEventListener('click', () => {
      if (!confirm('Request deletion of your whole account?\n\nThis is permanent: your servers, plans, sign-in and stored data are removed after the team approves. You can cancel the request here while it is still waiting.\n\nContinue?')) return;
      attempt(async () => {
        await api('POST', '/api/account/delete-request');
        toast('Deletion request sent — the team will review it');
        loadRequests();
      });
    });

    loadRequests().catch(() => {});
  })();

  // Overview card: avatar falls back to the initial when there's no Minecraft name or the head 404s.
  (() => {
    const img = $('#acc-ov-img', root);
    const ini = $('#acc-ov-initial', root);
    if (img && ini) {
      img.addEventListener('load', () => { img.hidden = false; ini.hidden = true; });
      img.addEventListener('error', () => { img.hidden = true; ini.hidden = false; });
      if (!u.mcName) { img.hidden = true; ini.hidden = false; }
    }
    const chips = $('#acc-ov-chips', root);
    if (chips) {
      const bits = [];
      bits.push(u.twoFactor ? '<span class="badge green">2FA on</span>' : '<span class="badge yellow">2FA off</span>');
      if (u.email) bits.push(u.emailVerified ? '<span class="badge green">Email verified</span>' : '<span class="badge yellow">Email unverified</span>');
      bits.push(u.marketingOptOut ? '<span class="badge">Marketing emails off</span>' : '');
      chips.innerHTML = bits.filter(Boolean).join(' ');
    }
  })();

  // Username card: where they stand in the 30-day cooldown (server enforces the same window).
  (() => {
    const note = $('#acc-uname-note', root);
    if (!note) return;
    const COOLDOWN = 30 * 86400000;
    const last = u.usernameChangedAt ? Number(u.usernameChangedAt) : 0;
    const left = COOLDOWN - (Date.now() - last);
    if (last && left > 0) {
      const days = Math.ceil(left / 86400000);
      note.innerHTML = `<span class="badge yellow">${ic('clock')} Cooldown</span> You can change it again in <b>${days} day${days === 1 ? '' : 's'}</b> (${new Date(last + COOLDOWN).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}).`;
    } else {
      note.innerHTML = `<span class="badge green">${ic('check')} Available</span> You can change it right now; your current name is held for you for 30 days after.`;
    }
  })();

  // What's new: the latest published week, straight from the public updates feed.
  (() => {
    const box = $('#acc-latest', root);
    if (!box) return;
    api('GET', '/api/public/updates').then((d) => {
      const w = d && d.weeks && d.weeks[0];
      if (w) box.innerHTML = `<b>Latest:</b> ${esc(w.title || w.summary || '')} <span class="muted small">(${esc(w.range || '')})</span>`;
    }).catch(() => {});
  })();
}

// ---------- plans & billing ----------

function planCardHtml(p, currency) {
  if (p.oneTime) {
    const sl = p.slots || { servers: 0, proxies: 0 };
    return `<div class="plan-card lifetime ${p.soldOut ? 'sold-out' : ''}">
    <div class="plan-ribbon">${ic('infinity')} Pay once, keep forever</div>
    <div class="plan-name">${esc(p.name)}</div>
    <div class="plan-price">${money(p.priceCents, currency)}<span> once</span></div>
    <ul class="plan-specs">
      <li><b>${sl.servers} servers</b> of any type and version · ${+(p.ramMb / 1024).toFixed(1)} GB each</li>
      <li><b>${sl.proxies} prox${sl.proxies === 1 ? 'y' : 'ies'}</b> (Velocity, BungeeCord, Waterfall) · ${+((p.proxyRamMb || 1024) / 1024).toFixed(1)} GB each</li>
      <li><b>${p.cpus}</b> CPU core${p.cpus === 1 ? '' : 's'} and <b>${p.diskGb} GB</b> disk per server</li>
      ${p.prioritySupport ? '<li><b>' + ic('star') + ' Priority support</b></li>' : ''}
      <li>No monthly bills, ever</li>
    </ul>
    <p class="small muted">${esc(p.description)}</p>
    <button class="btn ${p.soldOut ? '' : 'primary'} block" data-buy="${esc(p.id)}" ${p.soldOut ? 'disabled' : ''}>${p.soldOut ? 'Sold out' : 'Get Lifetime'}</button>
  </div>`;
  }
  return `<div class="plan-card ${p.soldOut ? 'sold-out' : ''}">
    <div class="plan-name">${esc(p.name)}</div>
    <div class="plan-price">${money(p.priceCents, currency)}<span>/month</span></div>
    <ul class="plan-specs">
      <li><b>${+(p.ramMb / 1024).toFixed(1)} GB</b> memory</li>
      <li><b>${p.cpus}</b> CPU core${p.cpus === 1 ? '' : 's'}</li>
      <li><b>${p.diskGb} GB</b> disk</li>
      <li><b>Unlimited</b> servers</li>
    </ul>
    <p class="small muted">${esc(p.description)}</p>
    <button class="btn ${p.soldOut ? '' : 'primary'} block" data-buy="${esc(p.id)}" ${p.soldOut ? 'disabled' : ''}>${p.soldOut ? 'Sold out' : 'Choose'}</button>
  </div>`;
}

/** Shows the plans; choosing one goes to Stripe Checkout (or activates instantly in demo mode). */
async function openPlans() {
  if (state.me && state.me.staging) return toast("This is the staging site: servers and plans open at launch. Everything else works, so look around!");
  const data = await api('GET', '/api/plans');
  const { root } = openModal(`
    <h2>Choose a plan</h2>
    <p class="hint" style="margin-top:-6px">On a monthly plan you can create as many servers as you like, each with the plan's memory (one can always run; more when the machine has room). Or pay once for Lifetime. Every server type and version.</p>
    ${data.mode === 'demo' ? '<div class="warn-box">Demo mode: no real payment is taken. Plans activate instantly.</div>' : ''}
    ${data.mode === 'off' ? '<div class="warn-box">Payments are not set up yet, so plans can\'t be bought right now.</div>' : ''}
    <div class="plan-grid">${data.plans.map((p) => planCardHtml(p, data.currency)).join('')}</div>
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`);
  root.querySelector('.modal').classList.add('wide');
  $$('[data-buy]', root).forEach((b) =>
    b.addEventListener('click', () => {
      const plan = data.plans.find((p) => p.id === b.dataset.buy);
      root.innerHTML = '';
      confirmCheckout(plan, data.currency);
    }),
  );
}

/** The last step before paying: price, renewal terms and the boxes the law asks for. Agreeing is recorded by Tree Host. */
function confirmCheckout(plan, currency) {
  const price = money(plan.priceCents, currency);
  const { root, close } = openModal(`
    <h2>${plan.oneTime ? ic('infinity') : ''} ${esc(plan.name)}</h2>
    <div class="checkout-summary">
      <div class="checkout-price">${price}<span>${plan.oneTime ? ' once' : ' / month'}</span></div>
      <p class="small" style="margin:6px 0 0">${
        plan.oneTime
          ? 'A single payment. It never renews and you are never charged again for this plan.'
          : `<b>Renews automatically every month at ${price}</b> until you cancel. Cancel any time in <b>Billing</b> with one click; you keep the plan until the end of the month you paid for. No refunds for part of a month, except where the law gives you one.`
      }</p>
    </div>
    <form id="co-form" class="stack" style="margin-top:12px">
      ${
        plan.oneTime
          ? ''
          : `<label class="check"><input type="checkbox" name="renewal" required> <span>I understand ${esc(plan.name)} renews automatically at ${price} per month until I cancel.</span></label>`
      }
      <label class="check"><input type="checkbox" name="adult" required> <span>I am 18 or older, or my parent or guardian agrees and is paying.</span></label>
      <label class="check"><input type="checkbox" name="withdrawal" required> <span>Start my server right away. If I live in the EU or UK, I understand I lose my 14-day right to cancel once it starts.</span></label>
      <p class="small muted" style="margin:0">By paying you agree to the <a href="/terms" target="_blank">Terms of Service</a>, including the <a href="/terms#refunds" target="_blank">refund policy</a>.</p>
      <div class="modal-actions"><button type="button" class="btn" data-close>Back</button><button class="btn primary" id="co-go">${plan.oneTime ? `Pay ${price}` : `Subscribe for ${price}/month`}</button></div>
    </form>`);
  const form = $('#co-form', root);
  // Optional creator / viewer discount code: % off this first payment. A free-plan code belongs in
  // Billing's redeem box, not here; a dead code never blocks the purchase — checkout continues at full price.
  const codeRow = document.createElement('div');
  codeRow.className = 'row';
  codeRow.style.cssText = 'align-items:center;margin:10px 0 0';
  // Signed up through a creator's link: their code is filled in already (first payment only).
  const auto = state.me && state.me.user && state.me.user.creatorDiscount;
  codeRow.innerHTML = `<input type="text" id="co-code" placeholder="Creator or discount code (optional)" autocomplete="off" style="max-width:260px;text-transform:uppercase" value="${auto ? esc(auto.code) : ''}">
    <span class="small muted" id="co-code-hint">${auto ? `${auto.percentOff}% off your first payment, from ${esc(auto.creator)}'s link.` : 'A creator code takes % off your first payment.'}</span>`;
  form.insertBefore(codeRow, form.querySelector('.modal-actions'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const go = $('#co-go', root);
    const label = go.textContent;
    go.disabled = true;
    go.textContent = 'Opening checkout...';
    const consent = { renewal: plan.oneTime ? false : form.renewal.checked, adult: form.adult.checked, withdrawal: form.withdrawal.checked };
    const hint = $('#co-code-hint', root);
    const goCheckout = (viewerCode) =>
      api('POST', '/api/billing/checkout', { planId: plan.id, consent, viewerCode: viewerCode || undefined, noCode: viewerCode ? undefined : true });
    const codeEntered = () => $('#co-code', root).value.trim();
    goCheckout(codeEntered())
      .catch((err) => {
        if (err.code === 'FREE_PLAN_CODE') {
          hint.textContent = `${err.message} Use the Have a code? box in Billing.`;
          hint.classList.add('code-warn');
          throw err;
        }
        if (err.code === 'DISCOUNT_CODE' && codeEntered()) {
          // Dead / expired / used-up code: say why and drop it. The checkout continues at full
          // price when the customer presses Pay again (a dead code never blocks the purchase).
          hint.textContent = `${err.message} Continuing at full price — press ${plan.oneTime ? 'Pay' : 'Subscribe'} again.`;
          hint.classList.add('code-warn');
          $('#co-code', root).value = '';
          go.disabled = false;
          go.textContent = label;
          return new Promise(() => {}); // stay open; the resubmit goes out without the code
        }
        throw err;
      })
      .then(async (r) => {
        if (r && r.demo) {
          // Demo mode activated instantly: read the sub back to confirm the discount the code bought.
          // Rendered through openModal so [data-close] is re-bound (the raw innerHTML swap loses the
          // handlers and would trap the customer in a modal they can't dismiss).
          const wanted = codeEntered().toUpperCase();
          const done = (disc) =>
            openModal(`
              <h2>You're in!</h2>
              <div class="checkout-summary">
                <div class="checkout-price">${money((disc ? disc.priceCents - disc.discountCents : plan.priceCents), plan.currency)}<span>${plan.oneTime ? ' once' : ' / month'}</span></div>
                ${
                  disc
                    ? `<p class="small" style="margin:6px 0 0"><span class="badge green">${esc(disc.promoCode)} — ${disc.percentOff}% off</span> your first payment: ${money(disc.priceCents, disc.currency)} → ${money(disc.priceCents - disc.discountCents, disc.currency)}</p>`
                    : ''
                }
              </div>
              <p class="small muted" style="margin:10px 0 0">${esc(plan.name)} is active. Create your server whenever you like.</p>
              <div class="modal-actions"><button class="btn primary" data-close>Create a server</button></div>`);
          toast('Plan activated (demo). Now create your server!');
          try {
            const b = await api('GET', '/api/billing');
            // Only a sub discounted by exactly the code entered counts: an earlier discount on the
            // account must never be presented as this purchase's price.
            const subs = (b.subscriptions || []).filter((x) => x.percentOff && wanted && x.promoCode === wanted);
            done(subs.sort((a, z) => z.createdAt - a.createdAt)[0] || null);
          } catch {
            done(null);
          }
        } else if (r && r.url) {
          if ($('#co-code', root).value.trim()) toast('Your discount code is applied to this checkout.');
          location.href = r.url;
        }
      })
      .catch((err) => {
        toast(err.message, 'error');
        go.disabled = false;
        go.textContent = label;
      });
  });
}

/** Monthly plans take any number of servers; bundles (Lifetime) up to their slots. */
const planHasRoom = (x) => !x.slots || x.slotsUsed.servers < x.slots.servers || x.slotsUsed.proxies < x.slots.proxies;

/** The big card on Billing for a lifetime plan: what's included and how much is in use. */
function lifetimeCardHtml(x) {
  const bar = (used, max) => `<div class="slot-bar"><span style="width:${max ? Math.min(100, (used / max) * 100) : 0}%"></span></div>`;
  return `<div class="card lifetime-card">
    <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
      <div><div class="lifetime-kicker">${ic('infinity')} LIFETIME MEMBER</div><h3 style="margin:2px 0 0">${esc(x.planName)}${x.free ? ' <span class="muted small">(gift)</span>' : ''}</h3></div>
      <span class="badge lifetime-badge">Paid once · yours forever</span>
    </div>
    <div class="lifetime-slots">
      <div><div class="small"><b>Servers</b> ${x.slotsUsed.servers} of ${x.slots.servers} · ${+(x.ramMb / 1024).toFixed(1)} GB each</div>${bar(x.slotsUsed.servers, x.slots.servers)}</div>
      <div><div class="small"><b>Proxies</b> ${x.slotsUsed.proxies} of ${x.slots.proxies} · ${+((x.proxyRamMb || 1024) / 1024).toFixed(1)} GB each</div>${bar(x.slotsUsed.proxies, x.slots.proxies)}</div>
    </div>
    ${x.prioritySupport ? `<div class="small" style="margin-top:10px">${ic('star')} <b>Priority support</b>: your tickets and emails go to the front of the line. Write to <a href="mailto:support@treehost.online">support@treehost.online</a> or open a ticket on Discord.</div>` : ''}
  </div>`;
}

const SUB_STATUS = {
  active: ['green', 'Active'],
  past_due: ['yellow', 'Payment failed'],
  canceled: ['red', 'Ended'],
  pending: ['', 'Waiting for payment'],
};

async function openBilling() {
  const { root, close } = openModal(`
    <h2>Billing</h2>
    <div id="bill-body" class="muted">Loading...</div>
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`);
  const b = await api('GET', '/api/billing').catch((e) => (toast(e.message, 'error'), null));
  if (!b) return;
  const el = $('#bill-body', root);
  el.classList.remove('muted');
  const lifetimes = b.subscriptions.filter((x) => x.oneTime && x.usable);
  el.innerHTML = `
    ${lifetimes.map((x) => lifetimeCardHtml(x)).join('')}
    <div class="card">
      <div class="row" style="justify-content:space-between;margin-bottom:8px">
        <h3>Your plans</h3>
        <div class="row">
          ${b.hasPortal ? '<button class="btn sm" id="bill-portal">Payment method & invoices</button>' : ''}
          <button class="btn sm primary" id="bill-buy">+ Buy a plan</button>
        </div>
      </div>
      ${
        b.subscriptions.length
          ? `<table><thead><tr><th>Plan</th><th>Status</th><th>Server</th><th>Renews</th></tr></thead><tbody>${b.subscriptions
              .map((x) => {
                const [cls, label] = SUB_STATUS[x.status] || ['', x.status];
                return `<tr>
                  <td><b>${esc(x.planName)}</b>${x.oneTime ? ' <span class="badge lifetime-badge">' + ic('infinity') + ' Lifetime</span>' : ''} <span class="muted small">${+(x.ramMb / 1024).toFixed(1)} GB · ${x.free ? 'free' : x.oneTime ? `${money(x.priceCents, x.currency)} once` : `${money(x.priceCents, x.currency)}/mo`}</span></td>
                  <td><span class="badge ${cls}">${label}</span>${
                    x.status === 'past_due' ? '<div class="small muted">Update your card to keep the server running.</div>' : ''
                  }${x.deleteAt ? `<div class="small muted">Server deleted on ${new Date(x.deleteAt).toLocaleDateString()}</div>` : ''}${
                    x.cancelAtPeriodEnd ? '<div class="small muted">Ends at the end of this period</div>' : ''
                  }</td>
                  <td>${x.servers.length ? `<div class="small">${x.servers.map((v) => esc(v.name)).join('<br>')}</div>` : ''}${
                    x.usable && planHasRoom(x) ? `<button class="btn sm ${x.servers.length ? '' : 'primary'}" data-create style="margin-top:4px">+ ${x.servers.length ? 'Another server' : 'Create server'}</button>` : x.servers.length ? '' : '<span class="muted">-</span>'
                  }</td>
                  <td class="small">${
                    x.status === 'canceled'
                      ? '<span class="muted">-</span>'
                      : x.oneTime
                        ? 'Never: yours for life'
                        : x.free
                          ? x.freeUntil ? `Free until ${new Date(x.freeUntil).toLocaleDateString()}` : 'Free (lifetime)'
                          : x.renewsAt ? new Date(x.renewsAt).toLocaleDateString() : '<span class="muted">-</span>'
                  }</td>
                </tr>`;
              })
              .join('')}</tbody></table>`
          : '<p class="muted" style="margin:0">No plans yet. Buy one to create your first server.</p>'
      }
      ${b.hasPortal ? '<p class="hint small" style="margin:8px 0 0">To cancel a plan or change your card, use <b>Payment method & invoices</b>.</p>' : ''}
    </div>
    <form class="card row" id="bill-code" style="margin-top:12px;align-items:center">
      <span><b>Have a code?</b></span>
      <input type="text" id="bill-code-in" placeholder="e.g. TREE-7K2P-QX9M" autocomplete="off" style="max-width:240px;text-transform:uppercase">
      <button class="btn sm primary">Redeem</button>
      <span class="small muted">Codes for a <b>free plan</b>. Buying a plan with a % off code? Enter it at checkout instead.</span>
    </form>`;
  $('#bill-code', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const code = $('#bill-code-in', root).value.trim();
    if (!code) return;
    // attempt() toasts anything we rethrow, so a handled case resolves silently instead.
    attempt(async () => {
      let handled = false;
      try {
        const s = await api('POST', '/api/billing/redeem', { code });
        toast(`Code redeemed: free ${s.planName}${s.freeUntil ? ` until ${new Date(s.freeUntil).toLocaleDateString()}` : ''}`);
        close();
        openBilling();
      } catch (err) {
        if (err.code === 'DISCOUNT_CODE') {
          handled = true;
          // A percent-off code was entered in the free-plan box: it redeems at checkout, not here.
          toast('That was a discount code — enter it during checkout instead.', 'error');
          close();
          openPlans();
        }
        if (!handled) throw err;
      }
    });
  });
  $('#bill-buy', root).addEventListener('click', () => {
    close();
    openPlans();
  });
  $$('[data-create]', root).forEach((btn) =>
    btn.addEventListener('click', () => {
      close();
      openNewServer();
    }),
  );
  if ($('#bill-portal', root))
    $('#bill-portal', root).addEventListener('click', () =>
      attempt(async () => {
        location.href = (await api('POST', '/api/billing/portal')).url;
      }),
    );
}

// ---------- Staff Console sections (rendered by console.js) ----------

// A `<details>` menu does not close when you click somewhere else, which leaves a row menu looking
// stuck open - and with one per row, several can be open at once. Bound once for the whole console:
// clicking outside, choosing an item, opening another menu, or pressing Escape closes them.
let menuDismissBound = false;
function bindMenuDismiss() {
  if (menuDismissBound) return;
  menuDismissBound = true;

  document.addEventListener('click', (e) => {
    const inside = e.target.closest('details.menu');
    const chose = e.target.closest('.menu-body .btn, .menu-body a');
    // Clicking the summary is the browser's own toggle, so that menu is left alone unless the click
    // was on one of its items - choosing something should close the menu behind it.
    $$('details.menu[open]').forEach((d) => {
      if (d !== inside || chose) d.open = false;
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = $$('details.menu[open]');
    if (!open.length) return;
    const summary = open[0].querySelector('summary');
    open.forEach((d) => { d.open = false; });
    // Focus goes back to the button it came from, so Escape does not also lose their place.
    summary?.focus();
  });

  // In a list of a few hundred accounts most rows are near the bottom of the screen, where a menu
  // that always opens downwards runs off it. `toggle` does not bubble, so this listens in the
  // capture phase. Measured rather than guessed, because the menu's height depends on how many
  // actions that particular row offers.
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (!(d instanceof HTMLElement) || !d.matches('details.menu')) return;
    d.classList.remove('menu-up');
    if (!d.open) return;
    const panel = d.querySelector('.menu-body');
    if (!panel) return;
    if (d.closest('.people-page')) {
      const button = d.querySelector('summary').getBoundingClientRect();
      panel.style.position = 'fixed';
      panel.style.maxHeight = `${window.innerHeight - 24}px`;
      panel.style.overflowY = 'auto';
      panel.style.bottom = 'auto';
      panel.style.right = 'auto';
      panel.style.top = '12px';
      panel.style.left = '12px';
      const menu = panel.getBoundingClientRect();
      panel.style.left = `${Math.max(12, Math.min(button.right - menu.width, window.innerWidth - menu.width - 12))}px`;
      panel.style.top = `${Math.max(12, Math.min(button.bottom + 4, window.innerHeight - menu.height - 12))}px`;
      panel.style.zIndex = '60';
      return;
    }
    const menu = panel.getBoundingClientRect();
    const button = d.getBoundingClientRect();
    // Only flip when there is genuinely more room above: flipping into an even smaller gap is worse.
    if (menu.bottom > window.innerHeight - 8 && button.top > menu.height + 16) d.classList.add('menu-up');
  }, true);
}

// `openId`: a user id from the hash (#people/<id>), so a link from somewhere else in the console -
// "See in People" on a support chat, for instance - lands on that person instead of the whole list.
const peopleView = { q: '', group: 'all', role: 'all', status: 'all', sort: 'createdAt', direction: 'desc', page: 1 };
async function adminPeople(body, openId) {
  bindMenuDismiss();
  let all = [];
  const [plans, rbac] = await Promise.all([api('GET', '/api/plans'), api('GET', '/api/admin/roles')]);
  // You can only manage people (and hand out roles) below your own role; Owners can do everything.
  const me = state.me.user;
  const level = (role) => (rbac.roles.find((r) => r.id === role) || { level: 0 }).level;
  const iAmOwner = me.role === 'owner';
  const outranks = (u) => iAmOwner || level(u.role) < level(me.role);
  const assignable = rbac.roles.filter((r) => iAmOwner || r.level < level(me.role)).map((r) => r.id).reverse();
  const canRoles = hasPerm('users.roles');
  const invitable = assignable.filter((r) => [...CREATOR_ROLES, 'staff', 'developer', 'admin'].includes(r));
  const canManage = hasPerm('users.manage');
  const canGrant = hasPerm('billing.manage');
  let filter = peopleView.group, q = peopleView.q;
  let sortKey = peopleView.sort, sortDir = peopleView.direction === 'asc' ? 1 : -1;
  let requestId = 0;
  const params = () => new URLSearchParams({ q, group: filter, role: peopleView.role,
    status: peopleView.status, page: String(peopleView.page), sort: sortKey, direction: sortDir === 1 ? 'asc' : 'desc' });
  // Exactly one email-status badge per row (spec S1); text is escaped even though it's static.
  const emailBadge = (u) =>
    !u.email
      ? ` <span class="badge" title="This account has no email address">${esc('No email')}</span>`
      : u.emailVerified === true
        ? ` <span class="badge green" title="Email address is verified">${esc('✓ Verified')}</span>`
        : ` <span class="badge yellow" title="Email address not verified yet">${esc('Unverified')}</span>`;
  const draw = async () => {
    Object.assign(peopleView, { group: filter, q, sort: sortKey, direction: sortDir === 1 ? 'asc' : 'desc' });
    const serial = ++requestId;
    $('#ppl-list', body).setAttribute('aria-busy', 'true');
    try {
      const data = await api('GET', '/api/admin/people?' + params());
      if (serial !== requestId || !body.isConnected) return;
      all = data.users;
      peopleView.page = data.page;
      $('#ppl-summary', body).innerHTML = [
        ['total', 'Total users', 'users'], ['active', 'Active', 'check'],
        ['suspended', 'Suspended', 'pause'], ['banned', 'Banned', 'ban'],
      ].map(([key, label, icon]) => `<div class="ppl-stat ppl-stat-${key}"><span class="ppl-stat-icon">${ic(icon)}</span><div><strong>${data.summary[key].toLocaleString()}</strong><span>${label}</span></div></div>`).join('');
      const headers = [['User', 'username'], ['Email', 'email'], ['Plan', ''], ['Role', 'role'], ['Status', ''],
        ['Joined', 'createdAt'], ['Last seen', 'lastLogin'], ['Servers', 'servers'], ['Creator', ''], ['Actions', '']];
      const th = (label, key) => key
        ? `<th data-sort="${key}" aria-sort="${sortKey === key ? sortDir === 1 ? 'ascending' : 'descending' : 'none'}"><button type="button" class="ppl-sort" data-sort-button="${key}">${label}${sortKey === key ? sortDir === 1 ? ' ↑' : ' ↓' : ''}</button></th>`
        : `<th>${label}</th>`;
      const statusBadge = u => {
        const status = u.accountStatus;
        const labels = { active: 'Active', suspended: 'Suspended', banned: 'Banned', restricted: 'Restricted' };
        const cls = { active: 'green', suspended: 'yellow', banned: 'red', restricted: 'red' };
        const until = u.restriction && u.restriction.until;
        const title = until ? 'Until ' + new Date(until).toLocaleString() : labels[status];
        return `<span class="badge ${cls[status]}" title="${esc(title)}">${status === 'active' ? '✓ ' : ''}${labels[status]}${until ? ' · until ' + esc(new Date(until).toLocaleDateString()) : ''}</span>`;
      };
      $('#ppl-list', body).innerHTML = `<table class="ppl-table"><thead><tr>${headers.map(([label, key]) => th(label, key)).join('')}</tr></thead><tbody>${all.map(u => `<tr data-user-id="${esc(u.id)}">
        <td class="ppl-user"><div class="ppl-identity"><span class="ppl-avatar" aria-hidden="true">${esc((u.username || '?').slice(0, 1).toUpperCase())}</span><div>
          <button type="button" class="clickable-user ppl-user-name" data-view-details="${esc(u.id)}" data-ev="${u.emailVerified}">${esc(u.username)}</button>
          <div class="ppl-indicators">${u.twoFactor ? '<span class="badge blue">2FA</span>' : ''}${u.linked.length ? `<span class="badge blue" title="Used on the same device as: ${esc(u.linked.map(l => l.username).join(', '))}">${u.linked.length} linked</span>` : ''}${underAgeTag(u)}${creatorAgreementTag(u)}</div>
        </div></div></td>
        <td class="ppl-email"><span>${esc(u.email) || '—'}</span><div>${emailBadge(u)}</div></td>
        <td class="small">${u.activePlans.length ? esc(u.activePlans.join(', ')) : '<span class="muted">None</span>'}${u.lifetime ? '<div><span class="badge lifetime-badge">Lifetime</span></div>' : ''}${u.prioritySupport ? '<div><span class="badge yellow">Priority</span></div>' : ''}</td>
        <td>${u.id !== me.id && canRoles && outranks(u)
          ? `<select aria-label="Role for ${esc(u.username)}" data-role="${esc(u.id)}">${ROLE_OPTIONS(u.role, assignable)}</select>`
          : `<span class="badge ${ROLE_BADGE[u.role] || ''}">${esc(u.roleLabel || ROLE_LABEL[u.role] || u.role)}</span>`}</td>
        <td>${statusBadge(u)}</td>
        <td class="small ppl-date">${new Date(u.createdAt).toLocaleDateString()}</td>
        <td class="small ppl-date" title="Last login">${u.lastLogin ? `<span title="${esc(new Date(u.lastLogin).toLocaleString())}">${esc(relTime(u.lastLogin))}</span>` : '<span class="muted">Never</span>'}</td>
        <td>${u.servers}</td>
        <td>${u.creatorCode ? `<button class="badge green ppl-creator" data-creator="${esc(u.creatorCode)}" title="Show accounts attributed to this creator">${ic('star')} ${esc(u.creatorCode)}</button>` : '<span class="muted">—</span>'}</td>
          <td class="actions-cell">${(() => {
            const isMe = u.id === me.id;
            const manage = canManage && outranks(u);
            const items = [
              `<button class="btn sm" data-view-details="${esc(u.id)}">${ic('eye')} View details</button>`,
              hasPerm('creators.manage') ? `<button class="btn sm" data-attach="${esc(u.id)}">${ic('star')} Attach to creator</button>` : '',
              !isMe && hasPerm('promos.manage') ? `<button class="btn sm" data-code="${esc(u.id)}">${ic('ticket')} Give a free server code</button>` : '',
              !isMe && canGrant ? `<button class="btn sm" data-grant="${esc(u.id)}">${ic('box')} Give a free plan now</button>` : '',
              manage
                ? u.firebase
                  ? `<button class="btn sm" data-reset="${esc(u.email)}">${ic('key')} Send password reset email</button>`
                  : `<button class="btn sm" data-temp="${esc(u.id)}">${ic('key')} Temporary password</button>`
                : '',
              manage ? `<button class="btn sm" data-change-email="${esc(u.id)}">${ic('mail')} Change email address</button>` : '',
              // For someone locked out at the two-factor step (lost phone, codes not arriving). Their own requests
              // from the sign-in page land in Staff Console → Requests.
              manage && !isMe && u.twoFactor ? `<button class="btn sm" data-disable-2fa="${esc(u.id)}" data-name="${esc(u.username)}" data-email="${esc(u.email || '')}">${ic('lock')} Turn off two-factor</button>` : '',
              // Only for unverified Firebase accounts with an email (spec §5): the action just re-sends
              // the verify email, so there is nothing to do for password accounts, no-email or verified rows.
              manage && !isMe && u.firebase && u.email && u.emailVerified === false
                ? `<button class="btn sm" data-send-verification="${esc(u.id)}">${ic('mail')} Send verification email</button>`
                : '',
              !isMe && hasPerm('messages.send') ? `<button class="btn sm" data-msg="${esc(u.id)}">${ic('mail')} Send message</button>` : '',
              !isMe && outranks(u) && canTakeAction('account') ? `<button class="btn sm" data-take="${esc(u.id)}">${ic('shield')} Take action (warn, suspend, ban, delete)</button>` : '',
              u.restriction && !u.restriction.actionId && hasPerm('moderation.act') && outranks(u) ? `<button class="btn sm" data-legacy="${esc(u.id)}">${ic('check')} Lift old suspension</button>` : '',
            ].join('');
            if (isMe) return `<span class="muted small">you</span> ${items ? `<details class="menu"><summary class="btn sm ppl-more" aria-label="Actions for ${esc(u.username)}">⋯</summary><div class="menu-body">${items}</div></details>` : ''}`;
            return items ? `<details class="menu"><summary class="btn sm ppl-more" aria-label="Actions for ${esc(u.username)}">⋯</summary><div class="menu-body">${items}</div></details>` : '';
          })()}</td></tr>`
      ).join('') || '<tr><td colspan="10" class="ppl-empty">No accounts match. Try a different search or filter.</td></tr>'}</tbody></table>`;
      const first = data.total ? (data.page - 1) * 25 + 1 : 0;
      $('#ppl-count', body).textContent = `Showing ${first}–${Math.min(data.page * 25, data.total)} of ${data.total.toLocaleString()} users`;
      const windowSize = Math.min(5, data.pages);
      const windowStart = Math.max(1, Math.min(data.page - 2, data.pages - windowSize + 1));
      const nearby = Array.from({ length: windowSize }, (_, index) => windowStart + index);
      const pages = [...new Set([1, ...nearby, data.pages])];
      let previous = 0;
      $('#ppl-pages', body).innerHTML = `<button class="btn sm" data-page="${data.page - 1}" aria-label="Previous page" ${data.page === 1 ? 'disabled' : ''}>‹</button>` +
        pages.map(page => { const gap = previous && page - previous > 1 ? '<span class="muted">…</span>' : ''; previous = page;
          return gap + `<button class="btn sm ${page === data.page ? 'primary' : ''}" data-page="${page}" ${page === data.page ? 'aria-current="page"' : ''}>${page}</button>`; }).join('') +
        `<button class="btn sm" data-page="${data.page + 1}" aria-label="Next page" ${data.page === data.pages ? 'disabled' : ''}>›</button>`;
      $$('[data-page]', body).forEach(b => b.addEventListener('click', () => { peopleView.page = Number(b.dataset.page); draw(); }));
      bindSort(); bindRows();
    } catch (e) {
      if (serial === requestId && body.isConnected) $('#ppl-list', body).innerHTML = `<div class="warn-box" role="alert">${esc(e.message)} <button class="btn sm" id="ppl-retry">Retry</button></div>`;
      $('#ppl-retry', body)?.addEventListener('click', draw);
    } finally {
      if (serial === requestId) $('#ppl-list', body)?.setAttribute('aria-busy', 'false');
    }
  };
  const bindSort = () => {
    $$('[data-sort]', body).forEach((thEl) =>
      thEl.addEventListener('click', () => {
        const key = thEl.dataset.sort;
        peopleView.page = 1;
        // Same column: reverse; new column: sensible default (numbers newest-first, names A→Z).
        if (sortKey === key) sortDir = -sortDir;
        else {
          sortKey = key;
          sortDir = ['username', 'email', 'role'].includes(key) ? 1 : -1;
        }
        draw();
      }),
    );
  };
  const reload = () => draw();
  const bindRows = () => {
    // Clicking a creator badge filters the list to accounts attributed to that creator (re-bound per draw).
    $$('[data-creator]', body).forEach((b) =>
      b.addEventListener('click', () => {
        q = b.dataset.creator.toLowerCase();
        $('#ppl-q', body).value = b.dataset.creator;
        peopleView.page = 1;
        draw();
      }),
    );
    $$('[data-role]', body).forEach((sel) =>
      sel.addEventListener('change', () => {
        const r = rbac.roles.find((x) => x.id === sel.value);
        if (sel.value !== 'customer' && !confirm(`Make this person ${r.label}?\n\n${r.description}`)) return reload();
        attempt(async () => {
          await api('PUT', `/api/team/users/${sel.dataset.role}/role`, { role: sel.value });
          toast(`Role changed to ${ROLE_LABEL[sel.value]}`);
        }).then(reload);
      }),
    );
    $$('[data-grant]', body).forEach((b) =>
      b.addEventListener('click', () => openGrantPlan(all.find((x) => x.id === b.dataset.grant), plans.plans, reload)),
    );
    $$('[data-code]', body).forEach((b) => b.addEventListener('click', () => openAccountCode(all.find((x) => x.id === b.dataset.code), plans.plans)));
    $$('[data-reset]', body).forEach((b) =>
      b.addEventListener('click', () =>
        attempt(async () => {
          await sendResetEmail(b.dataset.reset);
          toast(`Reset email sent to ${b.dataset.reset}`);
        }),
      ),
    );
    $$('[data-send-verification]', body).forEach((b) =>
      b.addEventListener('click', async () => {
        // Spec §6 state machine: idle → sending → toast → idle. The button disables while sending so a
        // double-click can't fire the email twice; no reload after success (nothing visible changed —
        // the badge flips green on the next People reload once the user clicks the email link, spec §17).
        if (b.disabled) return;
        b.disabled = true;
        b.dataset.label = b.textContent;
        b.textContent = '⏳ Sending…';
        try {
          const { message } = await api('POST', `/api/admin/users/${b.dataset.sendVerification}/send-verification`);
          toast(message);
        } catch (e) {
          toast(e.message, 'error'); // 400 (no email / not Firebase / verified) or 503 (mail not set up)
        } finally {
          b.disabled = false;
          b.textContent = b.dataset.label;
          delete b.dataset.label;
        }
      }),
    );
    $$('[data-temp]', body).forEach((b) =>
      b.addEventListener('click', () => {
        if (!confirm('Set a temporary password? They are signed out everywhere and must use it to sign in.')) return;
        attempt(async () => {
          const { password } = await api('POST', `/api/team/users/${b.dataset.temp}/temp-password`);
          prompt('Temporary password (send it privately, they should change it after signing in):', password);
        });
      }),
    );
    $$('[data-disable-2fa]', body).forEach((b) =>
      b.addEventListener('click', async () => {
        b.closest('details.menu')?.removeAttribute('open');
        if (!(await confirmTwoFactorOff({ username: b.dataset.name, email: b.dataset.email }))) return;
        attempt(async () => {
          await api('POST', `/api/team/users/${encodeURIComponent(b.dataset.disable2fa)}/disable-2fa`);
          toast(`Two-factor sign-in is off for ${b.dataset.name}.`);
          draw();
        });
      }),
    );
    $$('[data-view-details]', body).forEach((b) =>
      b.addEventListener('click', () => showUserDetails(b.dataset.viewDetails, b.dataset.ev, outranks)),
    );
    $$('[data-change-email]', body).forEach((b) =>
      b.addEventListener('click', () => showChangeEmailModal(b.dataset.changeEmail)),
    );
    $$('[data-take]', body).forEach((b) =>
      b.addEventListener('click', () => {
        const u = all.find((x) => x.id === b.dataset.take);
        openTakeAction({ target: 'account', user: u, onDone: reload });
      }),
    );
    $$('[data-msg]', body).forEach((b) => b.addEventListener('click', () => openSendMessage(all.find((x) => x.id === b.dataset.msg))));
    $$('[data-attach]', body).forEach((b) =>
      b.addEventListener('click', () => openAttachCreator(all.find((x) => x.id === b.dataset.attach), reload)),
    );
    $$('[data-legacy]', body).forEach((b) =>
      b.addEventListener('click', () =>
        attempt(async () => {
          await api('POST', `/api/team/users/${b.dataset.legacy}/lift-legacy`);
          toast('Suspension lifted');
          reload();
        }),
      ),
    );
  };
  body.innerHTML = `
    <div class="ppl-heading"><div><h1>${ic('users')} People</h1><p class="muted">Manage accounts, roles and moderation.</p></div>
      <div class="row"><button class="btn sm" id="ppl-csv">${ic('download')} Export CSV</button>
      ${canRoles && invitable.length ? '<button class="btn primary" id="ppl-invite" aria-expanded="false" aria-controls="inv-card">+ Invite User</button>' : ''}</div></div>
    <div class="ppl-toolbar">
      <label class="sr-only" for="ppl-q">Search people</label><input type="search" id="ppl-q" maxlength="200" placeholder="Search by name, email or user ID…" value="${esc(q)}">
      <label class="sr-only" for="ppl-status">Status</label><select id="ppl-status"><option value="all">All Statuses</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="banned">Banned</option><option value="restricted">Other restrictions</option></select>
      <label class="sr-only" for="ppl-role">Role</label><select id="ppl-role"><option value="all">All Roles</option>${rbac.roles.map(r => `<option value="${esc(r.id)}">${esc(r.label)}</option>`).join('')}</select>
      <label class="sr-only" for="ppl-filter">Account group</label><select id="ppl-filter"><option value="all">Everyone</option><option value="customers">Customers</option><option value="youtubers">Creators</option><option value="staff">Staff</option><option value="unverified">Unverified emails</option></select>
    </div>
    <div id="ppl-summary" class="ppl-summary" aria-label="All account totals"></div>
    <div class="ppl-table-card"><div id="ppl-list"></div><div class="ppl-footer"><span class="muted small" id="ppl-count" role="status"></span><nav id="ppl-pages" aria-label="People pages"></nav></div></div>
    ${
      canRoles && invitable.length
        ? `<div class="card stack hidden" style="margin-top:14px" id="inv-card">
      <h3>Invite people</h3>
      <p class="hint" style="margin:0">A one-time link that gives the account this role. <b>Creator</b> links (YouTuber, Streamer, TikToker, Creator) also work for people who already have an account:
        they sign in and accept. See <b>Roles &amp; permissions</b> for what each role gets.</p>
      <div class="inv-grid">
        <label class="field">Role <select id="inv-role">${ROLE_OPTIONS(invitable.includes('youtuber') ? 'youtuber' : 'staff', invitable)}</select></label>
        <label class="field">Who it's for <span class="muted small" style="font-weight:400">(optional, only you see it)</span><input type="text" id="inv-note" maxlength="60" placeholder="e.g. Steve's channel, @CraftyFox"></label>
        <label class="field">Link works for <select id="inv-days"><option value="1">1 day</option><option value="3">3 days</option><option value="7" selected>7 days</option><option value="14">14 days</option><option value="30">30 days</option></select></label>
        ${canGrant ? `<label class="field inv-yt">Free plan <span class="muted small" style="font-weight:400">(creators)</span><select id="inv-plan"><option value="">None</option>${plans.plans.map((pl) => `<option value="${esc(pl.id)}">${esc(pl.name)}</option>`).join('')}</select></label>
        <label class="field inv-yt">For <select id="inv-months">${[1, 2, 3, 6, 12].map((m) => `<option value="${m}" ${m === 3 ? 'selected' : ''}>${m} month${m === 1 ? '' : 's'}</option>`).join('')}</select></label>` : ''}
      </div>
      <div class="row"><button class="btn primary" id="inv-create">Create invite link</button></div>
      <div id="inv-link" class="hidden"></div>
      <div id="inv-pending"></div>
    </div>`
        : ''
    }`;

  body.classList.add('people-page');
  $('#ppl-list', body).addEventListener('scroll', () => {
    $$('details.menu[open]', body).forEach(d => { d.open = false; });
  });
  $('#ppl-status', body).value = peopleView.status;
  $('#ppl-role', body).value = peopleView.role;
  $('#ppl-filter', body).value = filter;
  let searchTimer;
  $('#ppl-q', body).addEventListener('input', e => {
    q = e.target.value.trim().toLowerCase(); peopleView.q = q; peopleView.page = 1;
    requestId++;
    clearTimeout(searchTimer); searchTimer = setTimeout(draw, 200);
  });
  $('#ppl-filter', body).addEventListener('change', e => { filter = e.target.value; peopleView.page = 1; draw(); });
  for (const key of ['status', 'role']) $('#ppl-' + key, body).addEventListener('change', e => {
    peopleView[key] = e.target.value; peopleView.page = 1; draw();
  });
  $('#ppl-invite', body)?.addEventListener('click', () => {
    const card = $('#inv-card', body);
    card.classList.toggle('hidden');
    $('#ppl-invite', body).setAttribute('aria-expanded', String(!card.classList.contains('hidden')));
    if (!card.classList.contains('hidden')) { card.scrollIntoView({ block: 'nearest' }); $('#inv-role', body).focus(); }
  });
  $('#ppl-csv', body).addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = '/api/admin/people/export?' + params(); a.download = '';
    document.body.append(a); a.click(); a.remove();
  });
  const drawPending = async () => {
    const el = $('#inv-pending', body);
    if (!el) return;
    const list = await api('GET', '/api/team/invites').catch(() => []);
    const planName = (id) => (plans.plans.find((x) => x.id === id) || { name: id }).name;
    el.innerHTML = list.length
      ? `<h4 style="margin:6px 0">Waiting to be used (${list.length})</h4><table><tbody>${list
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
          .map((i) => `<tr><td><span class="badge ${ROLE_BADGE[i.role] || ''}">${esc(ROLE_LABEL[i.role] || i.role)}</span> ${i.note ? esc(i.note) : '<span class="muted">no note</span>'}
              ${i.plan ? `<div class="small muted">with a free ${esc(planName(i.plan.planId))} plan for ${i.plan.months} month${i.plan.months === 1 ? '' : 's'}</div>` : ''}</td>
            <td class="small muted">by ${esc(i.createdBy)} · expires ${new Date(i.expires).toLocaleDateString()}</td>
            <td class="actions-cell"><button class="btn sm danger" data-revoke="${esc(i.id)}">Revoke</button></td></tr>`)
          .join('')}</tbody></table>`
      : '';
    $$('[data-revoke]', el).forEach((b) => b.addEventListener('click', () => attempt(async () => {
      await api('DELETE', `/api/team/invites/${encodeURIComponent(b.dataset.revoke)}`);
      toast('Invite revoked: the link no longer works.');
      drawPending();
    })));
  };
  const syncInviteForm = () => $$('.inv-yt', body).forEach((el) => el.classList.toggle('hidden', !CREATOR_ROLES.includes($('#inv-role', body).value)));
  if ($('#inv-role', body)) {
    $('#inv-role', body).addEventListener('change', syncInviteForm);
    syncInviteForm();
    drawPending();
  }
  if ($('#inv-create', body)) $('#inv-create', body).addEventListener('click', () =>
    attempt(async () => {
      const role = $('#inv-role', body).value;
      const planId = CREATOR_ROLES.includes(role) && $('#inv-plan', body) ? $('#inv-plan', body).value : '';
      const { link, expires } = await api('POST', '/api/team/invites', {
        role,
        note: $('#inv-note', body).value.trim(),
        days: Number($('#inv-days', body).value),
        ...(planId ? { planId, months: Number($('#inv-months', body).value) } : {}),
      });
      const box = $('#inv-link', body);
      box.classList.remove('hidden');
      box.innerHTML = `<div class="token-box"><div class="small">${esc(ROLE_LABEL[role] || role)} invite link (one use, until ${new Date(expires).toLocaleDateString()}). Click to copy:</div>
        <code class="copy" data-copy="${esc(link)}" title="Click to copy">${esc(link)}</code></div>`;
      $('[data-copy]', box).addEventListener('click', (ev) => navigator.clipboard.writeText(ev.target.dataset.copy).then(() => toast('Invite link copied')));
      $('#inv-note', body).value = '';
      drawPending();
    }),
  );
  if (openId) {
    const wanted = (() => { try { return decodeURIComponent(openId); } catch { return openId; } })();
    q = wanted; filter = 'all';
    Object.assign(peopleView, { page: 1, role: 'all', status: 'all' });
    $('#ppl-q', body).value = q; $('#ppl-filter', body).value = 'all';
    $('#ppl-role', body).value = 'all'; $('#ppl-status', body).value = 'all';
    await draw();
    const who = all.find(u => u.id === wanted);
    if (who) showUserDetails(who.id, String(who.emailVerified), outranks);
    else toast('That account is no longer in People.', 'error');
  } else await draw();
}

async function adminBilling(body) {
  const d = await api('GET', '/api/admin/billing');
  const mrr = Object.entries(d.mrr).map(([c, v]) => money(v, c)).join(' + ') || money(0, d.currency);
  const pct = Math.min(100, Math.round((d.soldMb / Math.max(1, d.capacityMb)) * 100));
  body.innerHTML = `
    ${
      d.mode === 'off'
        ? '<div class="warn-box">Payments are off. Set <code>STRIPE_SECRET_KEY</code> and <code>STRIPE_WEBHOOK_SECRET</code> (see Staff docs → Running Tree Host), or <code>BILLING_DEMO=1</code> to test.</div>'
        : d.mode === 'demo'
          ? '<div class="warn-box">Demo mode: plans activate without payment. Turn it off before going live.</div>'
          : !d.webhookReady
            ? '<div class="warn-box">STRIPE_WEBHOOK_SECRET is missing: payments go through but Tree Host never hears about them.</div>'
            : ''
    }
    <div class="stat-row">
      <div class="stat"><div class="stat-num">${mrr}</div><div class="stat-label">per month (MRR)</div></div>
      <div class="stat"><div class="stat-num">${Object.entries(d.oneTime || {}).map(([c, v]) => money(v, c)).join(' + ') || money(0, d.currency)}</div><div class="stat-label">${ic('infinity')} lifetime sales (${d.lifetimeCount || 0} active)</div></div>
      <div class="stat"><div class="stat-num">${d.activeCount}</div><div class="stat-label">active plans${d.pastDueCount ? ` · ${d.pastDueCount} unpaid` : ''}</div></div>
      <div class="stat"><div class="stat-num">${+(d.soldMb / 1024).toFixed(1)} / ${+(d.capacityMb / 1024).toFixed(1)} GB</div><div class="stat-label">memory sold</div>
        <div class="mem-bar ${pct > 90 ? 'high' : pct > 75 ? 'mid' : ''}"><div style="width:${pct}%"></div></div></div>
      <div class="stat"><div class="stat-num">${d.mode}</div><div class="stat-label">payment mode</div></div>
    </div>
    <div class="card">
      <h3 style="margin-bottom:8px">Subscriptions</h3>
      ${
        d.subscriptions.length
          ? `<table><thead><tr><th>Customer</th><th>Plan</th><th>Status</th><th>Server</th><th></th></tr></thead><tbody>${d.subscriptions
              .map((x) => {
                const [cls, label] = SUB_STATUS[x.status] || ['', x.status];
                return `<tr><td>${esc(x.username)}</td>
                  <td>${esc(x.planName)} <span class="muted small">${x.free ? 'free' : `${money(x.priceCents, x.currency)}/mo`}</span></td>
                  <td><span class="badge ${cls}">${label}</span></td>
                  <td class="small">${x.serverName ? esc(x.serverName) : '<span class="muted">none</span>'}</td>
                  <td class="actions-cell">${x.status !== 'canceled' && hasPerm('billing.manage') ? `<button class="btn sm danger" data-cancel="${esc(x.id)}">Cancel</button>` : ''}</td></tr>`;
              })
              .join('')}</tbody></table>`
          : '<p class="muted" style="margin:0">No subscriptions yet.</p>'
      }
    </div>
    <p class="hint small">Unpaid plans keep running for ${d.graceDays} days, then the server is stopped. Servers of ended plans are deleted after ${d.deleteAfterDays} days.</p>
    <div class="card stack" id="fund-card"><h3>${ic('sprout')} Launch fund (donations)</h3><div class="muted">Loading...</div></div>`;
  adminDonations($('#fund-card', body)).catch((e) => ($('#fund-card', body).innerHTML = `<div class="warn-box">${esc(e.message)}</div>`));
  $$('[data-cancel]', body).forEach((b) =>
    b.addEventListener('click', () => {
      if (!confirm('Cancel this subscription now? Stripe stops charging, the server is stopped, and it is deleted later. No automatic refund is made.')) return;
      attempt(async () => {
        await api('DELETE', `/api/admin/subscriptions/${b.dataset.cancel}`);
        toast('Canceled');
        adminBilling(body);
      });
    }),
  );
}

/** One editable line of the donate page's cost receipt. */
function costRow(c = {}) {
  const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('');
  return `<tr data-id="${esc(c.id || '')}">
    <td><input type="text" data-k="name" maxlength="60" value="${esc(c.name || '')}" placeholder="Domain name" style="min-width:150px"></td>
    <td><input type="text" data-k="detail" maxlength="160" value="${esc(c.detail || '')}" placeholder="treehost.online, renewed yearly" style="min-width:220px"></td>
    <td><input type="number" data-k="amount" min="0" step="0.01" value="${c.cents !== undefined ? +(c.cents / 100).toFixed(2) : ''}" style="width:90px"></td>
    <td><select data-k="period">${opt([['month', 'Monthly'], ['year', 'Yearly'], ['once', 'One-time']], c.period)}</select></td>
    <td><select data-k="status">${opt([['unpaid', 'Not paid yet'], ['paid', 'Paid']], c.status)}</select></td>
    <td><button type="button" class="btn sm danger" data-crm>Remove</button></td></tr>`;
}

/** The donate page's goal, every donation, and hiding a public message that shouldn't be there. */
async function adminDonations(card) {
  const d = await api('GET', '/api/admin/donations');
  const g = d.goal || {};
  const dollars = (c) => (c ? +(c / 100).toFixed(2) : '');
  const manage = hasPerm('billing.manage');
  card.innerHTML = `
    <h3>${ic('sprout')} Launch fund (contributions)</h3>
    <p class="hint" style="margin:0">Shown on <a href="/contribute" target="_blank">/contribute</a>: <b>${money(d.raisedCents, d.currency)}</b>${d.targetCents ? ` of ${money(d.targetCents, d.currency)}` : ''} from ${d.count} supporter${d.count === 1 ? '' : 's'}.
      Contributions you add to the supporters wall below count toward the total by themselves. Use <b>Raised elsewhere</b> only for money you don't list on the wall (cash, Ko-fi), so nothing is counted twice.</p>
    ${
      manage
        ? `<form id="goal-form" class="row" style="flex-wrap:wrap;align-items:flex-end">
             <label class="small">Name<br><input type="text" name="title" maxlength="60" value="${esc(g.title || 'Launch fund')}" style="width:170px"></label>
             <label class="small">Goal ($)<br><input type="number" name="target" min="0" step="1" value="${dollars(g.targetCents)}" placeholder="none" style="width:110px"></label>
             <label class="small">Raised elsewhere ($)<br><input type="number" name="extra" min="0" step="0.01" value="${dollars(g.extraCents)}" placeholder="0" style="width:130px"></label>
             <label class="small">Supporters elsewhere<br><input type="number" name="extraCount" min="0" step="1" value="${g.extraCount || ''}" placeholder="0" style="width:120px"></label>
             <button class="btn primary">Save</button></form>`
        : ''
    }
    <div class="stack" style="gap:8px">
      <h4 style="margin:6px 0 0">Costs on the contribute page</h4>
      <p class="hint" style="margin:0">Shown as a receipt on /contribute, with what's paid and how far contributions go (one-time costs first, then months of running costs).
        Keep it honest and current: the date updates when you save.</p>
      <div style="overflow-x:auto"><table class="plans-edit"><thead><tr><th>Cost</th><th>What it's for</th><th>Amount ($)</th><th>How often</th><th>Status</th><th></th></tr></thead>
        <tbody id="cost-rows">${(d.costs.items || []).map(costRow).join('')}</tbody></table></div>
      ${manage ? '<div class="row"><button class="btn sm" id="cost-add">+ Add cost</button><button class="btn primary" id="cost-save">Save costs</button></div>' : ''}
    </div>
    <div class="stack" style="gap:8px">
      <h4 style="margin:6px 0 0">Supporters wall</h4>
      <p class="hint" style="margin:0">Contributions made on /contribute and Founding Lifetime purchases made through the website appear here and on the wall by themselves.
        Anyone who paid through the Stripe payment link (used while the site can't take payments) has to be added by hand: copy their name from the payment in Stripe.</p>
      ${
        manage
          ? `<form id="sup-form" class="row" style="flex-wrap:wrap;align-items:flex-end">
               <label class="small">What they bought<br><select name="kind"><option value="founding">Founding Lifetime</option><option value="donation">Contribution</option></select></label>
               <label class="small">Name on the wall<br><input type="text" name="name" maxlength="40" required style="width:160px"></label>
               <label class="small">Minecraft name (optional)<br><input type="text" name="mcName" maxlength="16" style="width:140px"></label>
               <label class="small" data-sup-amount>Amount ($)<br><input type="number" name="amount" min="1" step="0.01" style="width:100px"></label>
               <label class="small">Paid on<br><input type="date" name="at" style="width:150px"></label>
               <label class="small">Message (optional)<br><input type="text" name="message" maxlength="140" style="width:220px"></label>
               <button class="btn primary">Add to the wall</button></form>`
          : ''
      }
      ${
        (d.foundingBuyers || []).length
          ? `<div style="overflow-x:auto"><table><thead><tr><th>Founding Lifetime buyer (bought on the site)</th><th>When</th><th></th></tr></thead><tbody>${d.foundingBuyers
              .map((f) => `<tr><td>${esc(f.username || 'deleted account')}${f.hidden ? ' <span class="muted small">hidden</span>' : ''}</td><td class="small">${new Date(f.at).toLocaleDateString()}</td>
                <td class="actions-cell">${manage ? `<button class="btn sm" data-dhide="${esc(f.id)}" data-h="${f.hidden ? '' : '1'}">${f.hidden ? 'Show on wall' : 'Hide from wall'}</button>` : ''}</td></tr>`)
              .join('')}</tbody></table></div>`
          : ''
      }
    </div>
    ${
      d.donations.length
        ? `<div style="overflow-x:auto"><table><thead><tr><th>When</th><th>Amount</th><th>Name</th><th>Message</th><th>Status</th><th></th></tr></thead><tbody>${d.donations
            .map((x) => `<tr>
              <td class="small">${new Date(x.paidAt || x.createdAt).toLocaleString()}</td>
              <td>${x.kind === 'founding' ? 'Founding Lifetime' : money(x.amountCents, x.currency)}</td>
              <td>${esc(x.name || '')}${x.username ? ` <span class="muted small">(${esc(x.username)})</span>` : ''}${x.public ? '' : ' <span class="muted small">private</span>'}${x.manual ? ' <span class="muted small">added by hand</span>' : ''}</td>
              <td class="small">${x.message ? (x.hidden ? `<s class="muted">${esc(x.message)}</s>` : esc(x.message)) : ''}</td>
              <td><span class="badge ${x.status === 'paid' ? 'green' : ''}">${esc(x.status)}</span></td>
              <td class="actions-cell">${manage && x.public && x.status === 'paid' ? `<button class="btn sm" data-dhide="${esc(x.id)}" data-h="${x.hidden ? '' : '1'}">${x.hidden ? 'Show on page' : 'Hide from page'}</button>` : ''}${manage && x.manual ? ` <button class="btn sm danger" data-sup-rm="${esc(x.id)}">Remove</button>` : ''}</td></tr>`)
            .join('')}</tbody></table></div>`
        : '<p class="muted" style="margin:0">No contributions through the website yet.</p>'
    }`;
  const bindCostRm = () => $$('[data-crm]', card).forEach((b) => (b.onclick = () => b.closest('tr').remove()));
  bindCostRm();
  if ($('#cost-add', card))
    $('#cost-add', card).addEventListener('click', () => {
      $('#cost-rows', card).insertAdjacentHTML('beforeend', costRow({ period: 'month', status: 'unpaid' }));
      bindCostRm();
    });
  if ($('#cost-save', card))
    $('#cost-save', card).addEventListener('click', () =>
      attempt(async () => {
        const items = $$('#cost-rows tr', card).map((tr) => {
          const v = (k) => $(`[data-k="${k}"]`, tr).value;
          return { id: tr.dataset.id || '', name: v('name').trim(), detail: v('detail').trim(), cents: Math.round(Number(v('amount')) * 100), period: v('period'), status: v('status') };
        });
        await api('PUT', '/api/admin/costs', { items });
        toast('Costs saved');
        adminDonations(card);
      }),
    );
  const form = $('#goal-form', card);
  if (form)
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = form.elements;
      attempt(async () => {
        await api('PUT', '/api/admin/donation-goal', {
          title: f.title.value,
          targetCents: Math.round(Number(f.target.value) * 100),
          extraCents: Math.round(Number(f.extra.value) * 100),
          extraCount: Number(f.extraCount.value),
        });
        toast('Launch fund saved');
        adminDonations(card);
      });
    });
  const sup = $('#sup-form', card);
  if (sup) {
    const syncKind = () => ($('[data-sup-amount]', sup).hidden = sup.elements.kind.value === 'founding');
    sup.elements.kind.addEventListener('change', syncKind);
    syncKind();
    sup.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = sup.elements;
      attempt(async () => {
        await api('POST', '/api/admin/supporters', {
          kind: f.kind.value,
          name: f.name.value,
          mcName: f.mcName.value,
          amountCents: Math.round(Number(f.amount.value) * 100),
          at: f.at.value || undefined,
          message: f.message.value,
        });
        toast('Added to the supporters wall');
        adminDonations(card);
      });
    });
  }
  $$('[data-sup-rm]', card).forEach((b) =>
    b.addEventListener('click', () => {
      if (!confirm('Remove this supporter you added by hand?')) return;
      attempt(async () => {
        await api('DELETE', `/api/admin/supporters/${b.dataset.supRm}`);
        adminDonations(card);
      });
    }),
  );
  $$('[data-dhide]', card).forEach((b) =>
    b.addEventListener('click', () =>
      attempt(async () => {
        await api('PUT', `/api/admin/donations/${b.dataset.dhide}`, { hidden: !!b.dataset.h });
        adminDonations(card);
      }),
    ),
  );
}

// ---------- how long a free server lasts ----------
const FREE_DURATIONS = [
  [7, '1 week'], [14, '2 weeks'], [30, '1 month'], [90, '3 months'], [180, '6 months'], [365, '1 year'],
  [0, '' + ic('infinity') + ' Lifetime (never ends)'], ['custom', 'Custom number of days…'],
];
/** A "How long" field: presets, Lifetime, or a custom number of days. Read it with durationDays(form). */
function durationFieldHtml(defaultDays = 30) {
  return `<label class="small">How long<br>
    <select name="duration" style="width:auto">${FREE_DURATIONS.map(([v, l]) => `<option value="${v}" ${v === defaultDays ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <input type="number" name="customDays" min="1" max="3650" placeholder="days" class="hidden" style="width:90px"></label>`;
}
function bindDuration(form) {
  const sel = $('[name=duration]', form);
  const custom = $('[name=customDays]', form);
  sel.addEventListener('change', () => {
    custom.classList.toggle('hidden', sel.value !== 'custom');
    if (sel.value === 'custom') custom.focus();
  });
}
/** Days from the field (0 = lifetime). Throws a friendly error for an empty custom value. */
function durationDays(form) {
  const v = $('[name=duration]', form).value;
  if (v !== 'custom') return Number(v);
  const d = Math.round(Number($('[name=customDays]', form).value));
  if (!(d >= 1 && d <= 3650)) throw new Error('Enter how many days (1 to 3650), or pick Lifetime.');
  return d;
}
const durationLabel = (days) => (days ? (FREE_DURATIONS.find(([v]) => v === days) || [0, `${days} days`])[1] : 'Lifetime');

/** Give someone a free plan right away (no code needed). */
function openGrantPlan(user, planList, onDone) {
  const { root, close } = openModal(`
    <h2>Free plan for ${esc(user.username)}</h2>
    <p class="hint" style="margin-top:0">Activates right away in their Billing; they can create the server immediately.
      To let them claim it themselves, use <b>Give a free server code</b> instead.</p>
    <form id="gp-form" class="card stack">
      <div class="row" style="flex-wrap:wrap;align-items:flex-end">
        <label class="small">Plan<br><select name="planId" style="width:auto">${planList.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${+(p.ramMb / 1024).toFixed(1)} GB)</option>`).join('')}</select></label>
        ${durationFieldHtml(30)}
        <label class="small" style="flex:1;min-width:180px">Note<br><input type="text" name="note" placeholder="e.g. Staff server, partner"></label>
      </div>
      <div class="row"><button class="btn primary">Give free plan</button></div>
    </form>
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`);
  const form = $('#gp-form', root);
  bindDuration(form);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    attempt(async () => {
      const days = durationDays(form);
      await api('POST', '/api/admin/subscriptions', { userId: user.id, planId: form.planId.value, days, note: form.note.value });
      toast(`${user.username} got a free plan (${durationLabel(days)})`);
      close();
      if (onDone) onDone();
    });
  });
}

/** One-time code for one account: only that person can redeem it, once (Billing → Have a code?). */
function openAccountCode(user, planList) {
  const canEmail = !!(state.me.mailEnabled && user.email);
  const { root, close } = openModal(`
    <h2>Free server code for ${esc(user.username)}</h2>
    <p class="hint" style="margin-top:0">Creates a one-time code that <b>only ${esc(user.username)}</b> can redeem, under
      <b>Billing → Have a code?</b>. Anyone else who tries it is told it's for a different account.</p>
    <form id="ac-form" class="card stack">
      <div class="row" style="flex-wrap:wrap;align-items:flex-end">
        <label class="small">Plan<br><select name="planId" style="width:auto">${planList.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${+(p.ramMb / 1024).toFixed(1)} GB)</option>`).join('')}</select></label>
        ${durationFieldHtml(30)}
        <label class="small" style="flex:1;min-width:180px">Note<br><input type="text" name="note" placeholder="e.g. Creator promo, giveaway winner"></label>
      </div>
      ${canEmail ? `<label class="check"><input type="checkbox" name="email" checked> Email the code to ${esc(user.email)}</label>` : ''}
      <div class="row"><button class="btn primary">Create code</button></div>
    </form>
    <div id="ac-result"></div>
    <div class="modal-actions"><button class="btn" data-close>Close</button></div>`);
  bindDuration($('#ac-form', root));
  $('#ac-form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    attempt(async () => {
      const days = durationDays(e.target);
      const c = await api('POST', '/api/admin/promos', { planId: f.planId, days, note: f.note || `For ${user.username}`, forUserId: user.id, email: !!f.email });
      const msg = `Here's your free Tree Host server: ${c.planName}${c.days ? ` for ${c.length}` : ', for life'}! Sign in, open Billing → "Have a code?" and enter ${c.code}. It only works for your account.`;
      $('#ac-form', root).classList.add('hidden');
      $('#ac-result', root).innerHTML = `<div class="card stack">
        <div class="small muted">Code (one use, only for ${esc(user.username)})</div>
        <code class="copy" data-copy="${esc(c.code)}" style="font-size:20px;padding:8px 12px" title="Click to copy">${esc(c.code)}</code>
        ${c.emailed ? `<div class="badge green" style="align-self:flex-start">Emailed to ${esc(user.email)}</div>` : ''}
        <div class="small muted">Message to send them:</div>
        <textarea readonly rows="3" style="width:100%">${esc(msg)}</textarea>
        <div class="row"><button class="btn sm" id="ac-copy-msg">Copy message</button></div>
      </div>`;
      $('[data-copy]', root).addEventListener('click', (ev) => navigator.clipboard.writeText(ev.target.dataset.copy).then(() => toast('Code copied')));
      $('#ac-copy-msg', root).addEventListener('click', () => navigator.clipboard.writeText(msg).then(() => toast('Message copied')));
      toast(`Code ${c.code} created for ${user.username}`);
    });
  });
  return { root, close };
}

// Promo codes: free plans for creators, partners and giveaways. Customers redeem them in Billing.
async function adminPromos(body) {
  const [codes, plans] = await Promise.all([api('GET', '/api/admin/promos'), api('GET', '/api/admin/billing')]);
  body.innerHTML = `
    <form class="card stack" id="promo-new">
      <h3>New code</h3>
      <p class="hint" style="margin:0">Give it to a creator, partner or giveaway winner. They redeem it under <b>Billing → Have a code?</b> and get the plan for free.</p>
      <div class="row" style="flex-wrap:wrap;align-items:flex-end">
        <label class="small">Code<br><input type="text" name="code" placeholder="blank = random" style="max-width:180px;text-transform:uppercase"></label>
        <label class="small">Plan<br><select name="planId" style="width:auto">${plans.plans.filter((p) => p.active).map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>
        ${durationFieldHtml(90)}
        <label class="small">Uses<br><input type="number" name="maxUses" value="1" min="1" style="width:70px"></label>
        <label class="small">Redeem by (optional)<br><input type="date" name="expiresAt" style="width:auto"></label>
        <label class="small">Only for account (optional)<br><input type="text" name="forUser" placeholder="username or email" style="max-width:200px" title="The code then works once, and only for this account"></label>
        <label class="small" style="flex:1;min-width:160px">Note<br><input type="text" name="note" placeholder="e.g. Creator: Steve (YouTube)"></label>
        <button class="btn primary">Create code</button>
      </div>
    </form>
    <div class="card" style="margin-top:12px">
      <h3 style="margin-bottom:8px">Codes</h3>
      ${
        codes.length
          ? `<table><thead><tr><th>Code</th><th>Gives</th><th>Used</th><th>Note</th><th></th></tr></thead><tbody>${codes
              .map(
                (c) => `<tr>
                  <td><code class="copy" data-copy="${esc(c.code)}" title="Click to copy">${esc(c.code)}</code>
                    ${c.active ? '<span class="badge green">active</span>' : `<span class="badge">${c.disabled ? 'disabled' : 'used up / expired'}</span>`}</td>
                  <td class="small">${esc(c.planName)} · ${c.days ? esc(c.length) : 'lifetime'}${c.forUsername ? `<div><span class="badge blue" title="Only this account can redeem it">only for ${esc(c.forUsername)}</span></div>` : ''}${c.expiresAt ? `<div class="muted">redeem by ${new Date(c.expiresAt).toLocaleDateString()}</div>` : ''}</td>
                  <td class="small">${c.uses} / ${c.maxUses}${c.redeemedBy.length ? `<div class="muted">${c.redeemedBy.map((u) => esc(u.username)).join(', ')}</div>` : ''}</td>
                  <td class="small">${esc(c.note) || '<span class="muted">-</span>'}</td>
                  <td class="actions-cell">${c.disabled ? '' : `<button class="btn sm danger" data-pdis="${esc(c.code)}">Disable</button>`}</td>
                </tr>`,
              )
              .join('')}</tbody></table>`
          : '<p class="muted" style="margin:0">No codes yet.</p>'
      }
      <p class="hint small" style="margin:8px 0 0">When a free plan with an end date runs out, its server is stopped and the customer is emailed. They can buy a plan to keep it.</p>
    </div>`;
  bindDuration($('#promo-new', body));
  $('#promo-new', body).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    attempt(async () => {
      f.days = durationDays(e.target);
      delete f.duration;
      delete f.customDays;
      const c = await api('POST', '/api/admin/promos', f);
      await navigator.clipboard.writeText(c.code).catch(() => {});
      toast(`Code ${c.code} created and copied`);
      adminPromos(body);
    });
  });
  $$('[data-copy]', body).forEach((el) => el.addEventListener('click', () => navigator.clipboard.writeText(el.dataset.copy).then(() => toast('Copied'))));
  $$('[data-pdis]', body).forEach((b) =>
    b.addEventListener('click', () => {
      if (!confirm(`Disable ${b.dataset.pdis}? Nobody can redeem it anymore (plans already given keep working).`)) return;
      attempt(async () => {
        await api('DELETE', `/api/admin/promos/${encodeURIComponent(b.dataset.pdis)}`);
        adminPromos(body);
      });
    }),
  );
}

// ---------- Creators tab (src/creators.js; mockups C–F) ----------

/** Attach an existing account to a creator (People page action). Dropdown of active creators,
 *  Attach to switch/attach, Remove to clear — both hit POST /api/admin/creators/:code/attach. */
async function openAttachCreator(user, done) {
  let creators = [];
  try {
    creators = (await api('GET', '/api/admin/creators')).creators.filter((c) => c.status === 'active');
  } catch {}
  if (!creators.length) return toast('Add an active creator first.', 'error');
  const { root, close } = openModal(`
    <h2>${ic('star')} Attach to creator</h2>
    <p class="muted" style="margin-top:-6px"><b>${esc(user.username)}</b>'s future first payments earn commission for the picked creator.
      ${user.creatorCode ? `They are attached to <code>${esc(user.creatorCode)}</code> right now.` : 'They are not earning for anyone right now.'}
      Past earnings already in a ledger stay with the creator who earned them.</p>
    <form id="attach-form" class="stack">
      <label class="field">Creator
        <select name="code">${creators.map((c) => `<option value="${esc(c.code)}" ${c.code === user.creatorCode ? 'selected' : ''}>${esc(c.name)} (${esc(c.code)})</option>`).join('')}</select>
      </label>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button>
        ${user.creatorCode ? '<button type="button" class="btn danger" id="attach-remove">Remove</button>' : ''}
        <button class="btn primary">Attach</button></div>
    </form>`);
  $('#attach-form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const code = new FormData(e.target).get('code');
    attempt(async () => {
      const r = await api('POST', `/api/admin/creators/${encodeURIComponent(code)}/attach`, { username: user.username });
      toast(`${r.username} — now earning for ${r.creatorCode}`);
      close();
      done();
    });
  });
  const rm = $('#attach-remove', root);
  if (rm)
    rm.addEventListener('click', () =>
      attempt(async () => {
        // remove:true bypasses the :code lookup (nothing to resolve), but the path still needs one.
        await api('POST', `/api/admin/creators/${encodeURIComponent(user.creatorCode)}/attach`, { username: user.username, remove: true });
        toast(`${user.username} is no longer earning for ${user.creatorCode}`);
        close();
        done();
      }),
    );
}


const CREATOR_PAYOUT_METHODS = [
  ['paypal', 'PayPal'],
  ['stripe', 'Stripe'],
  ['iban', 'IBAN / bank transfer'],
  ['bmac', 'Buy Me a Coffee'],
  ['kofi', 'Ko-fi'],
  ['cashapp', 'Cash App'],
  ['venmo', 'Venmo'],
];
// Every method a ledger line can name (gift cards are no longer offered, but old payouts keep their label).
const CREATOR_METHOD_LABELS = { paypal: 'PayPal', stripe: 'Stripe', iban: 'bank transfer', bmac: 'Buy Me a Coffee', kofi: 'Ko-fi', cashapp: 'Cash App', venmo: 'Venmo', giftcard: 'gift card', other: 'other' };

function creatorBalanceHtml(c) {
  if (c.payout && c.payout.blocked) return `<b>${money(c.stats.balanceCents)}</b><div><span class="badge red" title="${esc(c.payout.blocked)}">payout came back</span></div>`;
  if (c.payout && c.payout.onTheWay) return `<b>${money(c.stats.balanceCents)}</b><div><span class="badge blue" title="${esc(c.payout.onTheWay.reason || 'Sent automatically, waiting for it to land')}">${money(c.payout.onTheWay.amountCents)} on its way</span></div>`;
  if (c.payout && c.payout.due && c.payout.automatic) return `<b>${money(c.stats.balanceCents)}</b><div><span class="badge blue">sending automatically</span></div>`;
  if (c.payout && c.payout.due) return `<b>${money(c.stats.balanceCents)}</b><div><span class="badge yellow">payout due</span>${c.payout.deskBy && Date.now() > c.payout.deskBy ? ' <span class="badge red">overdue</span>' : ''}</div>`;
  if (c.stats.balanceCents >= 0) return money(c.stats.balanceCents) + (c.payout ? '' : (c.stats.balanceCents > 0 ? '<div class="small muted">no payout account</div>' : ''));
  return `<span style="color:#f08a84;font-weight:700">${money(c.stats.balanceCents)}</span><div class="small muted">net against future commission</div>`;
}

/**
 * The tag on an account that owns a creator code: has it agreed to the Creator Agreement? short: the narrow sidebar
 * next to the name ("Creator ✓", the rest in the tooltip); otherwise the staff users list, where there's room.
 */
/** "Under 18" on an account whose birthday says so (it goes by itself on their 18th birthday). */
function underAgeTag(u) {
  if (!u || u.ageGroup !== 'minor') return '';
  const until = u.turns18At ? ` until ${esc(new Date(u.turns18At).toLocaleDateString())}` : '';
  return ` <span class="badge blue nowrap" title="Under 18${until}: the creator program needs a parent or guardian's approval. These limits lift by themselves on their 18th birthday.">Under 18</span>`;
}

const CREATOR_TAGS = {
  signed: ['green', 'Creator ✓', 'Creator ✓ agreed', 'Agreed to the Creator Agreement'],
  waiting: ['yellow', 'Creator …', 'Creator · waiting for parent', 'Under 18: waiting for their parent or guardian to approve the Creator Agreement'],
  unsigned: ['red', 'Creator !', 'Creator · not agreed', "Hasn't agreed to the Creator Agreement yet: the creator dashboard and payouts are closed"],
  declined: ['', 'Creator ✕', 'Creator · left (declined)', 'Declined the Creator Agreement and left the creator program: the code is disabled'],
  lapsed: ['', 'Creator ✕', 'Creator · paused (no answer)', "Didn't answer the Creator Agreement within 30 days: the code is paused"],
};
function creatorAgreementTag(u, short) {
  const t = u && CREATOR_TAGS[u.creatorAgreement];
  if (!t) return '';
  const title = `${t[3]}${u.creatorOwner ? ` (creator code ${esc(u.creatorOwner)})` : ''}`;
  return ` <span class="badge ${t[0]} nowrap" title="${title}">${short ? t[1] : t[2]}</span>`;
}

/** An application's Creator Agreement: agreed (18+), or under 18 and where their parent/guardian's approval stands. */
function appAgreementHtml(a) {
  if (!a.minor) return a.agreed ? '<div class="small muted">agreed to the Creator Agreement (18+)</div>' : '';
  const g = a.guardian;
  if (a.agreed && g) return `<div class="small"><span class="badge blue">under 18</span> approved by their ${esc(g.relationship)}, ${esc(g.name)} (${esc(g.email)})</div>`;
  if (g) return `<div class="small" style="color:#e8c27a"><span class="badge yellow">under 18</span> waiting for their ${esc(g.relationship)}, ${esc(g.name)} (${esc(g.email)})${g.expired ? ': the link expired' : ''}. Their dashboard stays closed until they approve.</div>`;
  if (a.guardianDeclined) return '<div class="small" style="color:#f08a84"><span class="badge red">under 18</span> their parent/guardian declined</div>';
  return '<div class="small" style="color:#e8c27a"><span class="badge yellow">under 18</span> no parent/guardian approval</div>';
}

/** Has the creator agreed to the current Creator Agreement? (Their dashboard and payouts wait until they have.) */
function creatorAgreementBadge(c) {
  const a = c.agreement;
  if (a && a.current) return `<div class="small muted" title="Signed as &quot;${esc(a.name)}&quot; ${a.via === 'guardian' ? `by their ${esc(a.guardian.relationship === 'guardian' ? 'legal guardian' : 'parent')} (${esc(a.guardian.email)})` : a.via === 'application' ? 'when applying' : 'on their dashboard'}, ${esc(new Date(a.at).toLocaleString())}, version ${esc(a.version)}">${a.via === 'guardian' ? 'under 18 · approved by parent/guardian' : 'agreement signed'}</div>`;
  if (c.left) return `<div class="small" style="color:#f08a84" title="${esc(new Date(c.left.at).toLocaleString())}, version ${esc(c.left.version)}">${c.left.reason === 'declined' ? 'left: declined the agreement' : 'paused: no answer to the agreement'}</div>`;
  if (c.guardianPending) return `<div class="small" style="color:#e8c27a" title="Emailed ${esc(c.guardianPending.name)} (${esc(c.guardianPending.email)})">under 18 · waiting for parent/guardian${c.guardianPending.expired ? ' (link expired)' : ''}</div>`;
  return `<div class="small" style="color:#e8c27a" title="Their dashboard and payouts wait until they agree to the current Creator Agreement${c.agreementDeadline ? `. If they don't answer by ${esc(new Date(c.agreementDeadline).toLocaleDateString())}, their code pauses.` : ''}">${a ? 'agreement out of date' : 'agreement not signed'}${c.agreementDeadline ? ` · by ${esc(new Date(c.agreementDeadline).toLocaleDateString())}` : ''}</div>`;
}

function creatorTierBadge(tier) {
  return `<span class="badge ${tier.id === 'gold' ? 'yellow' : tier.id === 'silver' ? 'blue' : ''}">${esc(tier.label)} ${tier.percent}%</span>`;
}

/** Applicant contact email from the application form (mailto), or "no email" on legacy rows. */
const appEmail = (a) => (a.email
  ? `<a class="app-email" href="mailto:${esc(a.email)}">${esc(a.email)}</a>`
  : '<span class="app-email muted">no email</span>');

/**
 * Everything about one application, in a window: who, where they post, their message, their age group and the
 * Creator Agreement (and their parent or guardian's answer), the account they applied from, and the decision and who
 * was told. Pending ones have Accept and Deny right here.
 */
function applicationDetailsModal(a, after) {
  const when = (t) => (t ? esc(new Date(t).toLocaleString()) : '-');
  const row = (label, value) => `<div class="row" style="gap:12px;align-items:flex-start;padding:6px 0;border-top:1px solid rgba(128,128,128,.15)"><b style="width:150px;flex:none" class="small muted">${label}</b><div style="flex:1;min-width:0">${value}</div></div>`;
  const g = a.guardian;
  const agreement = !a.minor
    ? (a.agreed ? `Agreed when applying (18 or older), version ${esc(a.agreementVersion || '')}, ${when(a.agreementAt)}` : 'Not agreed (applied before the agreement existed): they agree on their dashboard.')
    : a.agreed && g ? `<span class="badge blue">under 18</span> Approved by their ${esc(g.relationship)} <b>${esc(g.name)}</b>, ${when(g.approvedAt || a.agreementAt)}, version ${esc(a.agreementVersion || '')}`
      : g ? `<span class="badge yellow">under 18</span> Waiting for their ${esc(g.relationship)} <b>${esc(g.name)}</b>${g.unsent ? " (we couldn't email them yet: retried hourly)" : g.expired ? ' (the link expired)' : ''}. If you accept now, they can't use the program until their parent approves.`
      : a.guardianDeclined ? `<span class="badge red">under 18</span> Their parent or guardian declined, ${when(a.guardianDeclined)}.`
      : '<span class="badge yellow">under 18</span> No parent or guardian approval.';
  const decided = a.reviewed
    ? `<span class="badge ${a.accepted ? 'green' : 'red'}">${a.accepted ? 'Accepted' : 'Denied'}</span> ${when(a.decidedAt)}${a.by ? ` by ${esc(a.by)}` : ''}${a.creatorCode ? ` · code <code>${esc(a.creatorCode)}</code>` : ''}${a.accountUsername ? ` · account <b>${esc(a.accountUsername)}</b>` : ''}${a.reason ? `<div class="muted" style="margin-top:4px">Reason: ${esc(a.reason)}</div>` : ''}
       <div class="small muted" style="margin-top:4px">Told: ${[a.notifiedEmail && 'by email', a.notifiedInbox && 'in their Tree Host inbox', a.notifiedGuardian && 'their parent by email'].filter(Boolean).join(', ') || 'nobody (no address)'}</div>`
    : 'Pending';
  const { root, close } = openModal(`
    <h2>${ic('star')} Creator application: ${esc(a.name)}</h2>
    <div class="stack" style="gap:0">
      ${row('Name', esc(a.name))}
      ${row('Email', appEmail(a))}
      ${row('Channel', `${a.handle ? `${esc(a.handle)} · <a href="${socialUrl(a)}" target="_blank" rel="noopener">view channel ↗</a>` : '<span class="muted">none given</span>'}${a.platform ? ` <span class="badge">${esc(a.platform)}</span>` : ''}`)}
      ${row('Message', a.message ? `<div style="white-space:pre-wrap">${esc(a.message)}</div>` : '<span class="muted">none</span>')}
      ${row('Age', a.minor ? '13 to 17' : a.agreed ? '18 or older' : '<span class="muted">not asked (older application)</span>')}
      ${row('Creator Agreement', agreement)}
      ${g ? row('Parent or guardian', `${esc(g.name)} (${esc(g.relationship)}) · <a href="mailto:${esc(g.email)}">${esc(g.email)}</a>`) : ''}
      ${row('Account', a.appliedAs || a.accountUsername ? `<b>${esc(a.appliedAs || a.accountUsername)}</b>${a.reviewed ? '' : ' <span class="small muted">(applied while signed in: linked when you accept)</span>'}` : '<span class="muted">applied signed out: type their username when accepting to link an account</span>')}
      ${row('Applied', when(a.at))}
      ${a.reviewed ? '' : row('Suggested code', `<code>${esc(a.suggestedCode || '')}</code>`)}
      ${row('Decision', decided)}
    </div>
    <p class="hint small" style="margin-top:10px">Accepting or denying emails them${a.minor && g ? ', and their parent or guardian too' : ''}.</p>
    <div class="modal-actions">
      <button class="btn" data-close>Close</button>
      ${a.reviewed ? '' : '<button class="btn" id="appd-deny">Deny</button><button class="btn primary" id="appd-accept">Accept</button>'}
    </div>`);
  if (!a.reviewed) {
    $('#appd-accept', root).addEventListener('click', () => { close(); applicationAcceptModal(a, after); });
    $('#appd-deny', root).addEventListener('click', () => { close(); applicationDenyModal(a, after); });
  }
}

/** Applications review: its own console page (filter tabs pending / approved / denied / all). */
async function adminApplications(body, filter) {
  filter = ['pending', 'approved', 'denied', 'all'].includes(filter) ? filter : 'pending';
  const apps = await api('GET', '/api/admin/creators/applications?_=' + Date.now()).catch(() => ({ pending: [], reviewed: [] }));
  const all = [...apps.pending.map((a) => ({ ...a, outcome: 'pending' })), ...apps.reviewed.map((a) => ({ ...a, outcome: a.accepted ? 'approved' : 'denied' }))];
  const counts = { pending: apps.pending.length, approved: all.filter((a) => a.outcome === 'approved').length, denied: all.filter((a) => a.outcome === 'denied').length, all: all.length };
  const shown = filter === 'all' ? all : all.filter((a) => a.outcome === filter);
  const tab = (id, label) => `<a href="#apps/${id}" class="btn sm ${filter === id ? 'primary' : ''}" style="text-decoration:none">${label}${counts[id] !== undefined ? ` · ${counts[id]}` : ''}</a>`;
  body.innerHTML = `
    <div class="row" style="gap:8px;margin-bottom:14px;flex-wrap:wrap;align-items:center">
      ${tab('pending', 'Pending')}${tab('approved', 'Approved')}${tab('denied', 'Denied')}${tab('all', 'All')}
      <span class="small muted" style="margin-left:auto">Applications arrive from the public /creators page.</span>
    </div>
    <div class="card">
    ${
      shown.length
        ? shown.map((a) => a.outcome === 'pending'
          ? `<div class="row" style="gap:10px;align-items:flex-start;border-top:1px solid rgba(128,128,128,.2);padding:10px 0;flex-wrap:wrap">
              <div style="flex:1;min-width:220px">
                <b class="clickable-user" data-app-view="${esc(a.id)}" title="See everything about this application">${esc(a.name)}</b> ${a.handle ? `<span class="muted">${esc(a.handle)}</span>` : ''}${a.platform ? ` <span class="badge">${esc(a.platform)}</span>` : ''}${a.handle ? ` <a class="small" href="${socialUrl(a)}" target="_blank" rel="noopener">view channel ↗</a>` : ''}
                <div class="small" style="margin-top:2px">${appEmail(a)}</div>
                <div class="small" style="margin-top:2px">${esc(a.message)}</div>
                ${appAgreementHtml(a)}
                <div class="small muted">applied ${new Date(a.at).toLocaleDateString()} · suggested code <code class="copy" data-copy="${esc(a.suggestedCode)}">${esc(a.suggestedCode)}</code></div>
              </div>
              <div class="actions-cell" style="white-space:nowrap">
                <button class="btn sm" data-app-view="${esc(a.id)}">Details</button>
                <button class="btn sm primary" data-app-accept="${esc(a.id)}">Accept</button>
                <button class="btn sm" data-app-deny="${esc(a.id)}">Deny</button>
              </div>
            </div>`
          : `<div class="row small" style="gap:8px;border-top:1px solid rgba(128,128,128,.2);padding:8px 0;align-items:center;flex-wrap:wrap">
              <span class="badge ${a.outcome === 'approved' ? 'green' : 'red'}">${a.outcome === 'approved' ? 'Approved' : 'Denied'}</span>
              <b class="clickable-user" data-app-view="${esc(a.id)}" title="See everything about this application">${esc(a.name)}</b>${a.handle ? ` <span class="muted">${esc(a.handle)}</span>` : ''}
              ${appEmail(a)}
              <span class="muted">decided ${a.decidedAt ? new Date(a.decidedAt).toLocaleDateString() : '?'}${a.by ? ` by ${esc(a.by)}` : ''}</span>
              ${a.creatorCode ? `<span>code <code class="copy" data-copy="${esc(a.creatorCode)}">${esc(a.creatorCode)}</code></span>` : ''}
              ${a.reason ? `<span class="muted" style="flex-basis:100%">reason: ${esc(a.reason)}</span>` : ''}
              <span class="muted">${a.notifiedEmail ? 'emailed' : ''}${a.notifiedEmail && a.notifiedInbox ? ' + ' : ''}${a.notifiedInbox ? 'inboxed' : ''}${a.notifiedGuardian ? ' + parent emailed' : ''}${!a.notifiedEmail && !a.notifiedInbox ? 'not notified (no address)' : ''}</span>
              <button class="btn sm" style="margin-left:auto" data-app-view="${esc(a.id)}">Details</button>
            </div>`).join('')
          : `<p class="muted small" style="margin:6px 0">No ${filter === 'all' ? '' : filter + ' '}applications.</p>`
    }
    </div>`;
  const findApp = (id) => apps.pending.find((a) => a.id === id) || apps.reviewed.find((a) => a.id === id);
  // Delegated: one listener on the body container, so buttons work even if the list
  // re-renders under them (and a stale id gets a clear message instead of a crash).
  body.addEventListener('click', (e) => {
    const v = e.target.closest('[data-app-view]');
    if (v && body.contains(v)) {
      const app = findApp(v.dataset.appView);
      if (!app) return toast('That application is no longer in the list. Refresh to see the latest.', 'error');
      return applicationDetailsModal(app, () => adminApplications(body, filter));
    }
    const b = e.target.closest('[data-app-accept], [data-app-deny]');
    if (!b || !body.contains(b)) return;
    const app = findApp(b.dataset.appAccept || b.dataset.appDeny);
    if (!app) return toast('That application is no longer in the list — refresh to see the latest.', 'error');
    if (app.reviewed) {
      toast(`Already ${app.accepted ? 'approved' : 'denied'}${app.by ? ` by ${app.by}` : ''}.`, 'error');
      return adminApplications(body, filter);
    }
    const after = () => adminApplications(body, filter);
    if (b.dataset.appAccept) applicationAcceptModal(app, after);
    else applicationDenyModal(app, after);
  });
  $$('[data-copy]', body).forEach((el) => el.addEventListener('click', () => navigator.clipboard.writeText(el.dataset.copy).then(() => toast('Copied'))));
  // Re-fetch when the tab (or console section) regains focus: a decision made elsewhere
  // updates this list without a manual refresh.
  const onFocus = () => { if (!document.hidden) adminApplications(body, filter).catch(() => {}); };
  document.addEventListener('visibilitychange', onFocus, { once: true });
  window.addEventListener('focus', onFocus, { once: true });
}

async function adminCreators(body, sub) {
  if (sub) return creatorLedger(body, sub);
  const d = await api('GET', '/api/admin/creators');
  body.innerHTML = `
    <div class="row" style="justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px">
      <p class="muted" style="margin:0 0 10px;max-width:620px">The creator (affiliate) program. A creator shares their personal link — <code>${esc((state.me.publicUrl || location.origin).replace(/^https?:\/\//, ''))}/CODE</code> — and earns a % of every referred customer's first payment. An optional viewer discount code gives their audience % off at checkout.</p>
      <button class="btn primary" id="cr-add">+ Add creator</button>
    </div>
    <div class="card" style="margin-bottom:12px">
      <div class="row" style="flex-wrap:wrap;gap:10px;align-items:flex-end">
        <label class="field" style="min-width:230px">Share links
          <select id="cr-share-pick" style="width:auto;min-width:230px">
            <option value="">Pick a creator…</option>
            ${d.creators.filter((c) => c.status === 'active').map((c) => `<option value="${esc(c.code)}">${esc(c.name)}${c.handle ? ` (${esc(c.handle)})` : ''}</option>`).join('')}
          </select>
        </label>
        <label class="field" style="flex:1;min-width:260px">Referral link
          <input type="text" id="cr-share-link" readonly value="" placeholder="Pick a creator to see their link">
        </label>
        <button class="btn sm" id="cr-share-copylink" disabled>Copy link</button>
        <label class="field" style="flex:1;min-width:200px">Viewer discount code
          <input type="text" id="cr-share-code" readonly value="" placeholder="">
          <span class="small muted" id="cr-share-code-hint"></span>
        </label>
        <button class="btn sm" id="cr-share-copycode" disabled>Copy code</button>
        <button class="btn sm" id="cr-share-add">+ Add creator</button>
      </div>
      <div class="row" style="gap:10px;align-items:flex-end;margin-top:8px">
        <label class="field" style="flex:1;min-width:220px">Attach an existing account
          <input type="text" id="cr-attach-user" placeholder="username or email" style="max-width:260px">
        </label>
        <button class="btn sm" id="cr-attach" disabled>Attach</button>
        <span class="small muted" style="max-width:340px">Give an account that signed up without the link this creator's earnings — e.g. someone who already had an account. Future commission goes to the picked creator; what past earnings already in a ledger stay there.</span>
      </div>
    </div>
    <div class="stat-row">
      <div class="stat"><div class="stat-num">${d.totals.creators}</div><div class="stat-label">creators</div></div>
      <div class="stat"><div class="stat-num">${d.totals.signups}</div><div class="stat-label">referred signups</div></div>
      <div class="stat"><div class="stat-num">${d.totals.payingReferrals}</div><div class="stat-label">paying referrals</div></div>
      <div class="stat"><div class="stat-num">${money(d.totals.earnedCents)}</div><div class="stat-label">commission earned (all time)</div></div>
      <div class="stat"><div class="stat-num">${money(d.totals.balanceCents)}</div><div class="stat-label">unpaid balances</div></div>
      <div class="stat"><div class="stat-num">${d.totals.payoutsDue || 0}</div><div class="stat-label">payouts due</div></div>
    </div>
    <div class="card" style="overflow-x:auto">
      ${
        d.creators.length
          ? `<table>
        <thead><tr><th>Creator</th><th>Code</th><th>Tier</th><th>Signups</th><th>Paying</th><th>Earned</th><th>Balance</th><th>Viewer code</th><th>Status</th><th></th></tr></thead>
        <tbody>${d.creators
          .map(
            (c) => `<tr>
          <td><b>${esc(c.name)}</b>${c.handle ? `<div class="small muted">${esc(c.handle)}${c.platform ? ` · ${esc(c.platform)}` : ''}</div>` : ''}${c.owner ? `<div class="small muted">account: ${esc(c.owner)}</div>` : `<div class="small" style="color:#e8c27a" title="They have no Creator earnings dashboard until an account is linked: Edit → Creator's own account">no account linked</div>`}</td>
          <td><code class="copy" data-copy="${esc(c.code)}" title="Click to copy the code">${esc(c.code)}</code><div><a class="small" href="#" data-link="${esc(c.code)}">copy link</a></div></td>
          <td>${creatorTierBadge(c.tier)}</td>
          <td>${c.stats.signups}</td>
          <td>${c.stats.payingReferrals}</td>
          <td>${money(c.stats.earnedCents)}</td>
          <td>${creatorBalanceHtml(c)}</td>
          <td class="small">${c.viewerCode ? `<code class="copy" data-copy="${esc(c.viewerCode.code)}" title="Click to copy">${esc(c.viewerCode.code)}</code><div class="muted">${c.viewerCode.percentOff}% off${c.viewerCode.active ? '' : ' · paused'}</div>` : '<span class="muted">-</span>'}</td>
          <td>${c.status === 'active' ? '<span class="badge green">active</span>' : '<span class="badge red">disabled</span>'}${creatorAgreementBadge(c)}</td>
          <td class="actions-cell" style="white-space:nowrap">
            <button class="btn sm" data-ledger="${esc(c.code)}">Ledger</button>
            <button class="btn sm" data-edit="${esc(c.code)}">Edit</button>
            <button class="btn sm${c.payout && c.payout.due && !c.payout.automatic ? ' primary' : ''}" data-payout="${esc(c.code)}">${c.payout && c.payout.due && !c.payout.automatic ? 'Pay now' : 'Mark payout'}</button>
            <button class="btn sm danger" data-toggle="${esc(c.code)}" data-disable="${c.status === 'active' ? 1 : 0}">${c.status === 'active' ? 'Disable' : 'Enable'}</button>
          </td>
        </tr>`,
          )
          .join('')}</tbody></table>`
          : '<p class="muted" style="margin:0">No creators yet. Add the first one and send them their link.</p>'
      }
    </div>
    <p class="hint small" style="margin-top:8px">Balances are real money owed. Every creator must sign the <a href="/creator-agreement" target="_blank" rel="noopener">Creator Agreement</a> first: until then their dashboard is closed and nothing is paid. Creators connect a payout account on their dashboard and never have to ask. A connected Stripe account is paid automatically; for the other methods, a balance at their minimum shows <b>payout due</b> here (with a staff notice and an email to the promo inbox). Send it (PayPal, bank transfer or gift card) and mark it here, which keeps the ledger and the audit log truthful. A negative balance means a refund clawed back more than was left after a payout; it clears against future commission.</p>`;
  $('#cr-add', body).addEventListener('click', () => creatorModal(null, () => adminCreators(body)));
  $('#cr-share-add', body).addEventListener('click', () => creatorModal(null, () => adminCreators(body)));
  // Share links picker: selecting a creator fills their path-style referral link
  // ({publicUrl or origin}/CODE — same shape as the deploy endpoint and what creators
  // paste into YouTube descriptions) and their viewer discount code, if any.
  const base = state.me.publicUrl || location.origin;
  const shareLink = $('#cr-share-link', body);
  const shareCode = $('#cr-share-code', body);
  const codeHint = $('#cr-share-code-hint', body);
  const pick = $('#cr-share-pick', body);
  const copyBtns = [$('#cr-share-copylink', body), $('#cr-share-copycode', body)];
  const syncShare = () => {
    const c = d.creators.find((x) => x.code === pick.value);
    shareLink.value = c ? `${base}/${c.code}` : '';
    shareCode.value = c?.viewerCode?.code || '';
    codeHint.textContent = c ? (c.viewerCode ? `${c.viewerCode.percentOff}% off${c.viewerCode.active ? '' : ' · paused'}` : '') : '';
    shareCode.placeholder = c && !c.viewerCode ? 'No viewer code yet' : '';
    copyBtns[0].disabled = !c;
    copyBtns[1].disabled = !(c && c.viewerCode);
  };
  pick.addEventListener('change', syncShare);
  const attachBtn = $('#cr-attach', body);
  const attachInput = $('#cr-attach-user', body);
  attachInput.addEventListener('input', () => (attachBtn.disabled = !(pick.value && attachInput.value.trim())));
  attachBtn.addEventListener('click', () => {
    const code = pick.value;
    attempt(async () => {
      const r = await api('POST', `/api/admin/creators/${encodeURIComponent(code)}/attach`, { username: attachInput.value.trim() });
      toast(`${r.username} — now earning for ${r.creatorCode}`);
      attachInput.value = '';
      attachBtn.disabled = true;
      adminCreators(body);
    });
  });
  copyBtns[0].addEventListener('click', () => navigator.clipboard.writeText(shareLink.value).then(() => toast('Referral link copied')));
  copyBtns[1].addEventListener('click', () => navigator.clipboard.writeText(shareCode.value).then(() => toast('Viewer code copied')));
  $$('[data-copy]', body).forEach((el) => el.addEventListener('click', () => navigator.clipboard.writeText(el.dataset.copy).then(() => toast('Copied'))));
  $$('[data-link]', body).forEach((el) =>
    el.addEventListener('click', (e) => {
      e.preventDefault();
      navigator.clipboard.writeText(`${state.me.publicUrl || location.origin}/${el.dataset.link}`).then(() => toast('Referral link copied'));
    }),
  );
  $$('[data-ledger]', body).forEach((b) => b.addEventListener('click', () => (location.hash = `#creators/${b.dataset.ledger}`)));
  $$('[data-edit]', body).forEach((b) => b.addEventListener('click', () => creatorModal(d.creators.find((c) => c.code === b.dataset.edit), () => adminCreators(body))));
  $$('[data-payout]', body).forEach((b) => b.addEventListener('click', () => payoutModal(d.creators.find((c) => c.code === b.dataset.payout), () => adminCreators(body))));
  $$('[data-toggle]', body).forEach((b) =>
    b.addEventListener('click', () => {
      const off = b.dataset.disable === '1';
      if (off && !confirm(`Disable ${b.dataset.toggle}? Their link stops attributing new signups and their viewer code pauses. Stats, ledger and balance are kept, and payouts stay possible.`)) return;
      attempt(async () => {
        const row = await api('DELETE', `/api/admin/creators/${encodeURIComponent(b.dataset.toggle)}`);
        toast(`Creator ${row.code} ${row.status === 'active' ? 're-enabled' : 'disabled'}`);
        adminCreators(body);
      });
    }),
  );
}

/** Accept-application modal (daniel: suggestion editable, optional account attach, optional reason).
 *  Account attach: pick from the account list (GET /api/team/users, admin-only) or type an email
 *  manually for people without an account. */
async function applicationAcceptModal(app, done) {
  if (!app) return;
  let accounts = [];
  try {
    accounts = (await api('GET', '/api/team/users')).filter((u) => !u.role || u.role === 'customer' || CUSTOMER_ROLES.includes(u.role));
  } catch {} // the account search is best-effort: staff can always fall back to a manual email
  const { root, close } = openModal(`
    <h2>Accept ${esc(app.name)}</h2>
    ${app.handle ? `<p class="muted" style="margin-top:-6px"><a href="${socialUrl(app)}" target="_blank" rel="noopener">Open their channel ↗</a></p>` : ''}
    <p class="small" style="margin-top:-6px">Contact: ${appEmail(app)}</p>
    <p class="muted" style="margin-top:-6px">Creates creator <code>${esc(app.suggestedCode)}</code> (editable) and sends them their link and code.</p>
    <form id="cr-app-accept" class="stack">
      <label class="field">Creator code<input type="text" name="code" maxlength="32" value="${esc(app.suggestedCode)}" style="text-transform:uppercase"></label>
      <label class="field">Attach a Tree Host account <span class="muted small">(optional — their earnings then show on their dashboard)</span>
        <select name="account"><option value="">No account to attach</option>
          ${accounts.map((u) => `<option value="${esc(u.username)}">${esc(u.username)}${u.email ? ` · ${esc(u.email)}` : ''}</option>`).join('')}
        </select>
      </label>
      <label class="field">…or their email if they have no account <span class="muted small">(the welcome email goes here; defaults to the one on the application)</span>
        <input type="email" name="email" placeholder="them@example.com" value="${esc(app.email || '')}">
      </label>
      <label class="field">Note to include <span class="muted small">(optional)</span>
        <input type="text" name="reason" maxlength="200" placeholder="Welcome aboard!">
      </label>
      <p class="hint small" style="margin:0">If we have neither an account nor an email, we accept them without a notification and note it on the application.</p>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Accept application</button></div>
    </form>`);
  $('#cr-app-accept', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const account = f.get('account');
    attempt(async () => {
      const r = await api('POST', `/api/admin/creators/applications/${encodeURIComponent(app.id)}/review`, {
        accept: true,
        code: f.get('code').trim().toUpperCase(),
        accountUsername: account || undefined,
        email: !account ? f.get('email').trim() : undefined,
        reason: f.get('reason').trim() || undefined,
      });
      toast(`Accepted — creator ${r.creator.code} created${r.notified.email ? ', welcome email sent' : r.notified.inbox ? ', told in their inbox' : ' (no address to notify)'}`);
      close();
      done();
    });
  });
}

/** Deny-application modal: reason (strongly encouraged) + optional email for a no-account applicant. */
/** Best-effort channel URL for an application's handle/platform (opens in a new tab for review). */
function socialUrl(a) {
  const h = String(a.handle || '').replace(/^@/, '').trim();
  const p = String(a.platform || '').toLowerCase();
  if (!h) return '#';
  if (p.includes('you')) return `https://youtube.com/@${encodeURIComponent(h)}`;
  if (p.includes('twitch')) return `https://twitch.tv/${encodeURIComponent(h)}`;
  if (p.includes('tiktok')) return `https://tiktok.com/@${encodeURIComponent(h)}`;
  if (p.includes('insta')) return `https://instagram.com/${encodeURIComponent(h)}`;
  if (p.includes('x') || p.includes('twitter')) return `https://x.com/${encodeURIComponent(h)}`;
  if (p.includes('discord')) return '#';
  return `https://www.google.com/search?q=${encodeURIComponent(`${a.platform || ''} ${h}`.trim())}`;
}

function applicationDenyModal(app, done) {
  if (!app) return;
  const { root, close } = openModal(`
    <h2>Deny ${esc(app.name)}</h2>
    ${app.handle ? `<p class="muted" style="margin-top:-6px"><a href="${socialUrl(app)}" target="_blank" rel="noopener">Open their channel ↗</a> before deciding.</p>` : '<p class="muted" style="margin-top:-6px">The application is closed. They can apply again later.</p>'}
    ${app.handle ? '' : '<p class="muted" style="margin-top:-6px">The application is closed. They can apply again later.</p>'}
    <p class="small" style="margin-top:-6px">Contact: ${appEmail(app)}</p>
    <form id="cr-app-deny" class="stack">
      <label class="field">Reason <span class="muted small">(goes into the decline email)</span>
        <textarea name="reason" rows="3" maxlength="500" placeholder="We're focusing on channels with a bigger audience right now."></textarea>
      </label>
      <label class="field">Email to notify <span class="muted small">(defaults to the one on the application)</span>
        <input type="email" name="email" placeholder="them@example.com" value="${esc(app.email || '')}">
      </label>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn danger">Deny application</button></div>
    </form>`);
  $('#cr-app-deny', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    attempt(async () => {
      const r = await api('POST', `/api/admin/creators/applications/${encodeURIComponent(app.id)}/review`, {
        accept: false,
        reason: f.get('reason').trim() || undefined,
        email: f.get('email').trim() || undefined,
      });
      toast(`Application denied${r.notified.email ? ', decline email sent' : ' (no address to notify)'}`);
      close();
      done();
    });
  });
}

/** Add/Edit creator modal (mockup D). `existing` null = create; otherwise edit (code immutable). */
function creatorModal(existing, done) {
  const editing = !!existing;
  const { root, close } = openModal(`
    <h2>${editing ? 'Edit creator' : 'Add creator'}</h2>
    <p class="muted" style="margin-top:-6px">The code is what their audience puts in <code>?ref=</code>. Keep it short and easy to say out loud in videos.</p>
    <form id="cr-form" class="stack">
      <label class="field">Name<input type="text" name="name" maxlength="40" value="${esc(existing?.name || '')}" placeholder="Alex" required></label>
      <div class="row" style="gap:10px">
        <label class="field" style="flex:1">Channel handle<input type="text" name="handle" maxlength="40" value="${esc(existing?.handle || '')}" placeholder="@sparkbuilds"></label>
        <label class="field" style="flex:1">Where they're found<select name="platform">${[...CREATOR_PLATFORMS, ...(existing?.platform && !CREATOR_PLATFORMS.includes(existing.platform) ? [existing.platform] : [])].map((p) => `<option ${p === (existing?.platform || 'YouTube') ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
      </div>
      <label class="field">Creator code
        <input type="text" name="code" maxlength="32" value="${esc(existing?.code || '')}" placeholder="SPARK" style="text-transform:uppercase;max-width:220px" ${editing ? 'readonly class="readonly"' : ''}>
        <span class="small muted">${editing ? 'The code never changes — renaming it would break attribution on every link already shared.' : 'A–Z, 0–9 and dashes, 3–32 characters, unique (a collision with a channel name or promo code is rejected).'}</span>
      </label>
      <div class="row" style="gap:10px;align-items:flex-end">
        <label class="field" style="flex:1">Viewer discount code ${editing && existing.viewerCode ? `<span class="small muted">(exists: ${esc(existing.viewerCode.code)})</span>` : '<span class="small muted">(optional)</span>'}
          <input type="text" name="vcode" maxlength="32" value="${esc(existing?.viewerCode?.code || '')}" placeholder="SPARK10" style="text-transform:uppercase" ${editing && existing.viewerCode ? 'readonly' : ''}>
        </label>
        <label class="field" style="width:110px">% off<input type="number" name="pct" min="1" max="99" value="${existing?.viewerCode?.percentOff ?? 10}" style="width:100px"></label>
      </div>
      ${editing && existing.viewerCode ? `<label class="check small"><input type="checkbox" name="vactive" ${existing.viewerCode.active ? 'checked' : ''}> viewer code active</label>` : ''}
      <label class="field">Creator's own account <span class="small muted">(username or email: sees earnings and connects payouts)</span><input type="text" name="owner" maxlength="254" value="${esc(existing?.owner || '')}" placeholder="their Tree Host username"></label>
      <label class="field">Internal note <span class="small muted">(only staff see this)</span><input type="text" name="note" maxlength="200" value="${esc(existing?.note || '')}" placeholder="SMP series starting March — expect a spike"></label>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${editing ? 'Save changes' : 'Create creator'}</button></div>
    </form>`);
  $('#cr-form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const bodyReq = {
      name: f.name,
      handle: f.handle,
      platform: f.platform,
      note: f.note,
    };
    if (editing) bodyReq.owner = f.owner;
    if (!editing) {
      bodyReq.code = f.code;
      if (f.vcode.trim()) bodyReq.viewerCode = { code: f.vcode.trim(), percentOff: Number(f.pct) };
    } else if (existing.viewerCode) {
      bodyReq.viewerCode = { percentOff: Number(f.pct), active: !!f.vactive };
    } else if (f.vcode.trim()) {
      bodyReq.viewerCode = { code: f.vcode.trim(), percentOff: Number(f.pct) };
    }
    attempt(async () => {
      const row = editing
        ? await api('PUT', `/api/admin/creators/${encodeURIComponent(existing.code)}`, bodyReq)
        : await api('POST', '/api/admin/creators', bodyReq);
      toast(`Creator ${row.code} ${editing ? 'updated' : 'created'}${row.viewerCode ? ` — viewer code ${row.viewerCode.code} at ${row.viewerCode.percentOff}% off` : ''}`);
      close();
      done();
    });
  });
}

/** Mark-payout modal (mockup E). Amount is capped at the balance with a live "after saving" preview. */
function payoutModal(creator, done) {
  const bal = creator.stats.balanceCents;
  const { root, close } = openModal(`
    <h2>${creator.payout && creator.payout.due && !creator.payout.automatic ? 'Pay now' : 'Mark payout'} · ${esc(creator.name)}</h2>
    <p class="muted" style="margin-top:-6px">${creator.payout && creator.payout.automatic ? `Tree Host sends this creator's payouts by itself through ${esc(creator.payout.rail)}. Only record one here if you paid them another way.` : 'Send it, then record it here. This is the audit trail: who was paid, how much, how.'}</p>
    ${creator.payout ? `<div class="card stack" style="margin-bottom:10px">
      <div><b>Send to:</b> <span class="copy" data-copy="${esc(creator.payout.sendTo || '')}" title="Click to copy">${esc(creator.payout.destination)}</span></div>
      ${creator.payout.payLink ? `<div><a class="btn sm primary" style="text-decoration:none" href="${esc(creator.payout.payLink)}" target="_blank" rel="noopener" id="pay-open">Open ${esc(creator.payout.label)} to pay ${money(Math.max(0, bal))}</a> <span class="small muted">${creator.payout.method === 'cashapp' || creator.payout.method === 'venmo' ? 'the amount is filled in' : 'type the amount on their page'}</span></div>` : ''}
      ${creator.payout.blocked ? `<div class="warn-box small">The last payout came back: ${esc(creator.payout.blocked)}</div>` : ''}
      ${creator.payout.updatedAt && Date.now() - creator.payout.updatedAt < 48 * 3600e3 ? '<div class="warn-box small">This payout account was changed in the last 48 hours. Check with the creator before sending.</div>' : ''}
    </div>` : '<div class="warn-box small" style="margin-bottom:10px">This creator has not connected a payout account yet.</div>'}
    <form id="pay-form" class="stack">
      <label class="field">Amount (USD) <span class="small muted">balance is ${money(bal)}${bal < 0 ? ' — negative, clear it against future commission first' : ''}</span>
        <input type="number" name="amount" min="0" step="0.01" value="${(Math.max(0, bal) / 100).toFixed(2)}" style="max-width:180px">
      </label>
      <div class="field">Method
        <div class="pay-opts" id="pay-methods">
          ${CREATOR_PAYOUT_METHODS.map(([v, l], i) => `<label class="pay-opt"><input type="radio" name="method" value="${v}" ${(creator.payout ? creator.payout.method === v : i === 0) ? 'checked' : ''}> ${l}</label>`).join('')}
        </div>
      </div>
      <label class="field">Reference <span class="small muted">(the payment id from the app, PayPal transaction id, IBAN last 4, …)</span><input type="text" name="reference" maxlength="100" placeholder="PAYID-8KJ2194A" required></label>
      <label class="field">Note (optional)<input type="text" name="note" maxlength="200" placeholder="March earnings, paid in full"></label>
      <div class="hint small" id="pay-preview"></div>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save payout</button></div>
    </form>`);
  const amountEl = $('[name=amount]', root);
  const preview = $('#pay-preview', root);
  $$('[data-copy]', root).forEach((el) => el.addEventListener('click', () => navigator.clipboard.writeText(el.dataset.copy).then(() => toast('Copied'))));
  // Back from the pay link: the reference box is next.
  const opened = $('#pay-open', root);
  if (opened) opened.addEventListener('click', () => setTimeout(() => $('[name=reference]', root).focus(), 300));
  const update = () => {
    const cents = Math.round(parseFloat(amountEl.value || '0') * 100);
    const after = bal - cents;
    preview.innerHTML = cents > bal
      ? `<span style="color:#f08a84">That is more than the ${money(bal)} balance. Payouts are capped at the balance.</span>`
      : `After saving: balance <b>${money(after)}</b> · the ledger gains a payout entry of <b>-${money(cents)}</b>.`;
  };
  amountEl.addEventListener('input', update);
  update();
  $('#pay-form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const cents = Math.round(parseFloat(f.amount || '0') * 100);
    if (!(cents > 0)) return toast('Enter an amount above zero.', 'error');
    if (cents > bal) return toast(`That is more than the creator's balance of ${money(bal)}.`, 'error');
    attempt(async () => {
      const row = await api('POST', `/api/admin/creators/${encodeURIComponent(creator.code)}/payout`, {
        amountCents: cents,
        method: f.method,
        reference: f.reference,
        note: f.note,
      });
      toast(`Marked a ${money(cents)} payout to ${row.code} — balance now ${money(row.stats.balanceCents)}`);
      close();
      done();
    });
  });
}

/** Per-creator detail view (mockup F): stat row, funnel bars, ledger table newest-first, Load more cursor. */
async function creatorLedger(body, code, before) {
  const d = await api('GET', `/api/admin/creators/${encodeURIComponent(code)}/ledger${before ? `?before=${encodeURIComponent(before)}` : ''}`);
  let list = body.querySelector('.cr-ledger-rows');
  if (!list) {
    body.innerHTML = `
      <p><a href="#creators">← Back to all creators</a></p>
      <h2 style="margin:6px 0 2px">${esc(d.creator.code)}</h2>
      <div class="stat-row" style="margin-top:10px">
        <div class="stat"><div class="stat-num">${d.funnel.linkPageviews}</div><div class="stat-label">link visits</div></div>
        <div class="stat"><div class="stat-num">${d.funnel.signups}</div><div class="stat-label">signups</div></div>
        <div class="stat"><div class="stat-num">${d.funnel.firstPayments}</div><div class="stat-label">paying referrals</div></div>
        <div class="stat"><div class="stat-num">${money(d.funnel.earnedCents)}</div><div class="stat-label">earned (all time)</div></div>
        <div class="stat"><div class="stat-num">${money(d.creator.balanceCents)}</div><div class="stat-label">balance owed</div></div>
      </div>
      <div class="card">
        <h3 style="margin-bottom:8px">Funnel — link → signup → first payment</h3>
        <div id="cr-funnel"></div>
        <p class="hint small" style="margin:8px 0 0">Link visits: times someone opened the <code>${esc(d.creator.code)}</code> link (counted from Nov 5, 2026: earlier counts weren't reliable and were reset). Signups: accounts made through it. First payments: those accounts that paid.</p>
      </div>
      <div class="card" style="margin-top:12px">
        <h3 style="margin-bottom:8px">Ledger</h3>
        <table>
          <thead><tr><th>When</th><th>Type</th><th>Detail</th><th>Amount</th><th>Balance after</th></tr></thead>
          <tbody class="cr-ledger-rows"></tbody>
        </table>
        <p class="cr-more hidden" style="margin:10px 0 0"><button class="btn sm" id="cr-more">Load more</button></p>
      </div>`;
    const steps = [
      ['link visits', d.funnel.linkPageviews, ''],
      ['signups', d.funnel.signups, 'blue'],
      ['first payments', d.funnel.firstPayments, 'green'],
    ];
    const maxV = Math.max(1, d.funnel.linkPageviews);
    $('#cr-funnel', body).innerHTML = steps
      .map(([label, v, cls]) => `<div class="row" style="gap:8px;align-items:center;margin:4px 0">
        <span class="small" style="width:120px">${label}</span>
        <div style="flex:1;background:var(--panel-2);border:1px solid var(--border);border-radius:6px;overflow:hidden"><div class="${cls}" style="height:16px;width:${Math.max(1, Math.round((v / maxV) * 100))}%;background:${cls === 'green' ? 'rgba(52,199,123,.6)' : cls === 'blue' ? 'rgba(74,158,255,.6)' : 'var(--muted)'}"></div></div>
        <b class="small" style="width:40px;text-align:right">${v}</b></div>`)
      .join('');
    list = body.querySelector('.cr-ledger-rows');
  }
  list.insertAdjacentHTML(
    'beforeend',
    d.entries
      .map((e) => {
        const det = e.type === 'commission'
          ? `${esc(e.detail.username || 'a customer')} · ${esc(e.detail.planName || 'a plan')}${e.detail.discountCents ? ` (−${money(e.detail.discountCents)} discount)` : ''} · ${e.detail.percent}% ${esc(e.detail.tierAtPost || '')}`
          : e.type === 'clawback'
            ? `commission refunded — the ${e.detail.percent ? `${e.detail.percent}% ${esc(e.detail.tierAtPost || '')} commission` : 'commission'} for a ${esc(e.detail.planName || 'referred payment')} was reversed`
            : `${esc(CREATOR_METHOD_LABELS[e.detail.method] || e.detail.method || 'payout')}${e.detail.rail ? ` (automatic, ${esc(e.detail.rail)})` : ''} · ref ${esc(e.detail.reference || '-')}${e.detail.note ? ` · ${esc(e.detail.note)}` : ''}${e.detail.pending ? ` · <span class="badge blue">on its way</span>${e.detail.pendingReason ? ` ${esc(e.detail.pendingReason)}` : ''}` : ''}${e.detail.failed ? ` · <span class="badge red">came back</span> ${esc(e.detail.failed)}` : ''}`;
        return `<tr>
          <td class="small">${new Date(e.at).toLocaleString()}</td>
          <td><span class="badge ${e.type === 'commission' || e.type === 'payout_return' ? 'green' : e.type === 'clawback' ? 'yellow' : 'red'}">${esc(e.type === 'payout_return' ? 'payout came back' : e.type)}</span></td>
          <td class="small">${det}</td>
          <td class="small" style="color:${e.amountCents < 0 ? '#f08a84' : '#6fe0a5'}">${e.amountCents < 0 ? '−' : '+'}${money(Math.abs(e.amountCents))}</td>
          <td class="small">${money(e.balanceAfterCents)}</td>
        </tr>`;
      })
      .join(''),
  );
  const more = $('#cr-more', body);
  if (d.hasMore && d.cursor) {
    more?.closest('.cr-more').classList.remove('hidden');
    more.onclick = () => creatorLedger(body, code, d.cursor);
  } else if (more) more.closest('.cr-more').classList.add('hidden');
}

async function adminPlans(body) {
  const d = await api('GET', '/api/admin/billing');
  // Memory sizes to price: every plan's size (servers), so each plan can be compared like for like.
  const cmpSizes = [...new Set(d.plans.filter((p) => p.active !== false).map((p) => p.ramMb))].sort((a, b) => a - b);
  const dollars = (c) => (c ? +(c / 100).toFixed(2) : '');
  const cmpRow = (h = { prices: {} }) => `<tr class="cmp-edit-row">
    <td><input type="text" data-k="name" maxlength="40" value="${esc(h.name || '')}" placeholder="Host name" style="min-width:120px"></td>
    <td><input type="text" inputmode="url" data-k="url" maxlength="300" value="${esc(h.url || '')}" placeholder="https://..." style="min-width:200px"></td>
    ${cmpSizes.map((mb) => `<td><input type="number" data-mb="${mb}" min="0" step="0.01" value="${dollars((h.prices || {})[mb])}" style="width:80px"></td>`).join('')}
    <td><input type="number" data-k="flat" min="0" step="0.01" value="${dollars(h.flatCents)}" style="width:80px"></td>
    <td><input type="text" data-k="note" maxlength="120" value="${esc(h.note || '')}" placeholder="e.g. Up to 10 players" style="min-width:150px"></td>
    <td><button type="button" class="btn sm danger" data-cmprm>Remove</button></td></tr>`;
  const row = (p = {}) => `<tr class="plan-row">
    <td><input type="text" data-k="name" value="${esc(p.name || '')}" placeholder="Name">${
      p.oneTime
        ? `<input type="hidden" data-k="oneTime" value="1"><div class="small muted" style="margin-top:4px;white-space:nowrap">${ic('infinity')} Paid once ·
            <input type="number" data-k="slotServers" value="${p.slots ? p.slots.servers : 4}" min="0" style="width:52px"> servers +
            <input type="number" data-k="slotProxies" value="${p.slots ? p.slots.proxies : 2}" min="0" style="width:52px"> proxies of
            <input type="number" data-k="proxyGb" value="${+((p.proxyRamMb || 1024) / 1024).toFixed(2)}" min="0.5" step="0.5" style="width:60px"> GB ·
            <label><input type="checkbox" data-k="priority" ${p.prioritySupport ? 'checked' : ''}> priority support</label></div>`
        : ''
    }</td>
    <td><input type="number" data-k="ramGb" value="${p.ramMb ? +(p.ramMb / 1024).toFixed(2) : ''}" min="0.5" step="0.5" style="width:80px"></td>
    <td><input type="number" data-k="cpus" value="${p.cpus || 1}" min="0.5" step="0.5" style="width:70px"></td>
    <td><input type="number" data-k="diskGb" value="${p.diskGb || 10}" min="1" style="width:70px"></td>
    <td><input type="number" data-k="price" value="${p.priceCents !== undefined ? (p.priceCents / 100).toFixed(2) : ''}" min="0" step="0.01" style="width:90px"></td>
    <td><input type="text" data-k="description" value="${esc(p.description || '')}" placeholder="Who it's for"></td>
    <td><input type="checkbox" data-k="active" ${p.active !== false ? 'checked' : ''} title="Shown for sale"></td>
    <td><input type="hidden" data-k="id" value="${esc(p.id || '')}"><button type="button" class="btn sm danger" data-rm>${ic('x')}</button></td>
  </tr>`;
  body.innerHTML = `
    <div class="card">
      <h3 style="margin-bottom:4px">Plans</h3>
      <p class="hint small" style="margin:0 0 10px">Prices are monthly in ${esc(d.currency.toUpperCase())} (the ${ic('infinity')} Lifetime plan is a one-time price; its RAM is per server).
        Monthly plans run any number of servers. Changes apply to new purchases; existing customers keep what they bought.
        Untick "for sale" to hide a plan.</p>
      <div style="overflow-x:auto"><table class="plans-edit"><thead><tr><th>Name</th><th>RAM (GB)</th><th>CPUs</th><th>Disk (GB)</th><th>Price</th><th>Description</th><th>For sale</th><th></th></tr></thead>
        <tbody id="plan-rows">${d.plans.map(row).join('')}</tbody></table></div>
      <div class="row" style="margin-top:10px"><button class="btn sm" id="plan-add">+ Add plan</button><button class="btn primary" id="plan-save">Save plans</button></div>
    </div>
    <div class="card stack">
      <h3>Capacity</h3>
      <p class="hint" style="margin:0">The most memory Tree Host sells on this machine (each server also needs ~384 MB extra). When it's full, plans show as sold out.
        Default: about 90% of the RAM (${+(Math.floor(d.totalMemMb * 0.9) / 1024).toFixed(1)} GB of ${+(d.totalMemMb / 1024).toFixed(1)} GB).
        Every monthly plan always has room for one running server; extra servers on the same plan only start while there's unsold memory, and are refused when the machine is full.</p>
      <div class="row"><input type="number" id="cap-gb" min="1" step="1" placeholder="Automatic" value="${d.capacitySetting ? +(d.capacitySetting / 1024).toFixed(1) : ''}" style="max-width:160px"><span class="muted">GB</span></div>
      ${d.unlimited ? '<div class="warn-box">Test site on this PC: plans never sell out here, and the Lifetime limit is off. Type a capacity to try the real limits.</div>' : ''}
      <p class="small muted" style="margin:0">"Sold" is every paid plan, plus checkouts started in the last 30 minutes. A plan keeps its
        memory even with no servers on it (the customer can make one any time); canceling the plan frees it, deleting a server doesn't.</p>
      <p class="small muted" style="margin:0">Sold: ${+(d.soldMb / 1024).toFixed(1)} GB · extra servers running now: ${+((d.borrowedMb || 0) / 1024).toFixed(1)} GB · free: ${+((d.capacityMb - d.soldMb - (d.borrowedMb || 0)) / 1024).toFixed(1)} GB of ${+(d.capacityMb / 1024).toFixed(1)} GB</p>
      <label class="field">Lifetime plans sold on this machine (each holds its memory forever; 0 = no limit)
        <div class="row"><input type="number" id="cap-life" min="0" max="100" step="1" placeholder="2" value="${d.lifetimeSetting ?? ''}" style="max-width:160px"><span class="muted">${d.lifetimeCount} sold</span></div></label>
      <div class="row"><button class="btn" id="cap-save">Save</button></div>
    </div>
    <div class="card stack" id="cmp-card">
      <h3>Price comparison <span class="muted small" style="font-weight:400">(Why page → How we compare)</span></h3>
      <p class="hint" style="margin:0">Other hosts' <b>regular</b> monthly prices for the same memory as your plans (leave first-month discounts out).
        A host with a flat price (like Realms) uses <b>Flat price</b> instead. Check them every month or two, then update the date: the page shows it.</p>
      <div class="row"><label class="small">Checked on<br><input type="date" id="cmp-date" value="${esc(d.competitors.checkedAt || '')}"></label></div>
      <div style="overflow-x:auto"><table class="plans-edit"><thead><tr><th>Host</th><th>Pricing page (https)</th>${cmpSizes.map((mb) => `<th>${+(mb / 1024).toFixed(1)} GB ($)</th>`).join('')}<th>Flat price ($)</th><th>Note</th><th></th></tr></thead>
        <tbody id="cmp-rows">${d.competitors.hosts.map(cmpRow).join('')}</tbody></table></div>
      <div class="row"><button class="btn sm" id="cmp-add">+ Add host</button><button class="btn primary" id="cmp-save">Save comparison</button></div>
    </div>`;
  const bindRm = () => $$('[data-rm]', body).forEach((b) => (b.onclick = () => b.closest('tr').remove()));
  bindRm();
  $('#plan-add', body).addEventListener('click', () => {
    $('#plan-rows', body).insertAdjacentHTML('beforeend', row());
    bindRm();
  });
  $('#plan-save', body).addEventListener('click', () =>
    attempt(async () => {
      const plans = $$('.plan-row', body).map((tr) => {
        const v = (k) => $(`[data-k="${k}"]`, tr);
        return {
          id: v('id').value || v('name').value,
          name: v('name').value.trim(),
          ramMb: Math.round(Number(v('ramGb').value) * 1024),
          cpus: Number(v('cpus').value),
          diskGb: Number(v('diskGb').value),
          priceCents: Math.round(Number(v('price').value) * 100),
          description: v('description').value.trim(),
          active: v('active').checked,
          ...(v('oneTime')
            ? {
                oneTime: true,
                slots: { servers: Number(v('slotServers').value), proxies: Number(v('slotProxies').value) },
                proxyRamMb: Math.round(Number(v('proxyGb').value) * 1024),
                prioritySupport: v('priority').checked,
              }
            : {}),
        };
      });
      await api('PUT', '/api/admin/plans', { plans });
      toast('Plans saved');
      adminPlans(body);
    }),
  );
  const bindCmpRm = () => $$('[data-cmprm]', body).forEach((b) => (b.onclick = () => b.closest('tr').remove()));
  bindCmpRm();
  $('#cmp-add', body).addEventListener('click', () => {
    $('#cmp-rows', body).insertAdjacentHTML('beforeend', cmpRow());
    bindCmpRm();
  });
  $('#cmp-save', body).addEventListener('click', () =>
    attempt(async () => {
      const hosts = $$('#cmp-rows tr', body).map((tr) => {
        const prices = {};
        // Sizes no plan uses any more are kept as they were.
        const before = (d.competitors.hosts.find((h) => h.name === $('[data-k=name]', tr).value.trim()) || {}).prices || {};
        Object.assign(prices, before);
        $$('[data-mb]', tr).forEach((i) => {
          const c = Math.round(Number(i.value) * 100);
          if (c > 0) prices[i.dataset.mb] = c;
          else delete prices[i.dataset.mb];
        });
        return { name: $('[data-k=name]', tr).value.trim(), url: $('[data-k=url]', tr).value.trim(), note: $('[data-k=note]', tr).value.trim(), flatCents: Math.round(Number($('[data-k=flat]', tr).value) * 100), prices };
      });
      await api('PUT', '/api/admin/competitors', { hosts, checkedAt: $('#cmp-date', body).value });
      toast('Comparison saved');
    }),
  );
  $('#cap-save', body).addEventListener('click', () =>
    attempt(async () => {
      const gb = Number($('#cap-gb', body).value);
      const life = $('#cap-life', body).value.trim();
      await api('PUT', '/api/admin/billing-settings', { capacityMb: gb ? Math.round(gb * 1024) : null, lifetimePerNode: life === '' ? null : Number(life) });
      toast('Capacity saved');
    }),
  );
}

/**
 * The support panel: who this account is, anything worth reading before acting, and the one button
 * that matters when somebody else is in it.
 *
 * Signals are shown with their evidence and never collapsed to a score. "Shares a browser with a
 * restricted account" is a thing to ask about, not a verdict - a family on one PC looks identical
 * from here - so the panel states what was found and leaves the judgement to the person reading.
 */
function supportCard(d, canManageTarget = false) {
  const sup = d.support;
  if (!sup) return '';
  const LEVEL = { good: 'green', info: '', warn: 'yellow', bad: 'red' };
  const STANDING = { ok: 'green', look: 'yellow', restricted: 'red' };
  const sessions = d.sessions || [];
  return `
    <div class="card stack">
      <h3>${ic('shield')} Support</h3>
      <div class="row" style="gap:8px;align-items:center;margin:0">
        <span class="badge ${STANDING[sup.standing.level] || ''}">${esc(sup.standing.label)}</span>
        <span class="small muted">${esc(sup.standing.why)}</span>
      </div>

      <div class="small" style="margin-top:4px">
        <b>Can confirm:</b> ${sup.identity.proofs.length
          ? sup.identity.proofs.map((k) => `<span class="badge green">${esc(sup.proofNames[k] || k)}</span>`).join(' ')
          : '<span class="badge yellow">Nothing on this account can confirm who they are</span>'}
        <div class="muted" style="margin-top:4px">Ask them to confirm one or two of these before moving anything.</div>
      </div>

      <div class="sup-signals">${sup.signals.map((x) => `
        <div class="sup-signal">
          <span class="badge ${LEVEL[x.level]}">${x.level === 'good' ? '\u2713' : x.level === 'warn' || x.level === 'bad' ? '!' : 'i'}</span>
          <div><b>${esc(x.title)}</b>${x.detail ? `<div class="small muted">${esc(x.detail)}</div>` : ''}</div>
        </div>`).join('')}</div>

      ${sessions.length ? `<details class="sup-sessions"><summary class="small">Signed in from ${sessions.length} place${sessions.length === 1 ? '' : 's'}</summary>
        <table class="small" style="margin-top:6px">${sessions.map((x) => `<tr>
          <td>${esc(x.device || 'Unknown device')}</td>
          <td class="muted">${x.ip ? `<code>${esc(x.ip)}</code>` : '\u2014'}</td>
          <td class="muted">${x.lastSeen ? esc(relTime(x.lastSeen)) : ''}</td></tr>`).join('')}</table>
        <div class="small muted" style="margin-top:4px">Addresses are what the sign-in came from. A phone on mobile data looks different from the same person at home.</div>
      </details>` : ''}

      ${hasPerm('users.manage') && canManageTarget ? `<div class="row" style="gap:8px;margin-top:4px">
        <button class="btn danger" id="sup-secure">${ic('lock')} Secure this account</button>
        <span class="small muted">Signs out every session. Use when somebody else has got in.</span>
      </div>` : ''}
    </div>`;
}

/**
 * "Somebody else is in this account."
 *
 * Signing out every session is not optional and not a checkbox: while an attacker holds a live
 * session, everything else is theatre. The choices are the things that are only sometimes right -
 * unlinking Discord (which can sign them back in), putting a changed email back, and suspending
 * the account while it is sorted out.
 *
 * It deliberately offers no way to set a password. Support handing out a password is how the next
 * compromise starts; the owner gets a reset link to an address they control.
 */
function secureAccount(d, closeParent) {
  const sup = d.support || {};
  const changedEmail = (sup.signals || []).find((x) => x.id === 'email-changed');
  const { root, close } = openModal(`
    <h2>${ic('lock')} Secure ${esc(d.username)}'s account</h2>
    <p class="muted" style="margin-top:0">Every session is signed out. Anything else is up to you.</p>
    <form id="sec-form" class="stack">
      <label class="field">What happened
        <input type="text" name="reason" maxlength="300" placeholder="They say their account was taken over on 4 Nov" required>
        <span class="small muted">Goes on the account and in the audit log.</span></label>
      ${d.discord && d.discord.linked ? `<label class="check"><input type="checkbox" name="unlinkDiscord">
        Unlink Discord (<b>${esc(d.discord.name || d.discord.id)}</b>) — do this if the attacker could sign in with it</label>` : ''}
      ${changedEmail ? `<label class="check"><input type="checkbox" name="restoreEmail" checked>
        Put the email back to what it was — ${esc(changedEmail.title.toLowerCase())}</label>` : ''}
      ${d.restriction ? '' : `<label class="check"><input type="checkbox" name="suspend">
        Suspend the account while this is sorted out</label>`}
      <p class="form-err hidden" id="sec-err" style="color:#f08a84;margin:0"></p>
    </form>
    <div class="modal-actions">
      <button type="button" class="btn" data-close>Cancel</button>
      <button type="button" class="btn danger" id="sec-go">Secure the account</button>
    </div>`);
  $('#sec-go', root).addEventListener('click', async () => {
    const f = $('#sec-form', root).elements;
    const body = {
      reason: f.reason.value.trim(),
      unlinkDiscord: !!(f.unlinkDiscord && f.unlinkDiscord.checked),
      restoreEmail: !!(f.restoreEmail && f.restoreEmail.checked),
      suspend: !!(f.suspend && f.suspend.checked),
    };
    try {
      const r = await api('POST', `/api/admin/users/${d.id}/secure`, body);
      close();
      if (typeof closeParent === 'function') closeParent();
      toast(r.did && r.did.length ? `Done: ${r.did.join(', ')}` : 'Nothing needed changing');
    } catch (e) {
      const b = $('#sec-err', root);
      b.textContent = e.message;
      b.classList.remove('hidden');
    }
  });
}

// ---------- User Details Modal ----------

async function showUserDetails(userId, emailStatus, canManage = null) {
  try {
    const details = await api('GET', `/api/admin/users/${userId}/details`);
    const canManageTarget = typeof canManage === 'function' && canManage({ id: details.id, role: details.role });
    // Badge source: the details endpoint doesn't return emailVerified, so callers pass it via data-ev
    // (set from the People list's publicUser data); details.emailVerified wins if a future server adds it.
    const verified = details.emailVerified === true || details.emailVerified === false
      ? details.emailVerified
      : emailStatus === 'true' ? true : emailStatus === 'false' ? false : undefined;
    const emailBadge =
      !details.email
        ? ' <span class="badge" title="This account has no email address">No email</span>'
        : verified === true
          ? ' <span class="badge green" title="Email address is verified">✓ Verified</span>'
          : verified === false
            ? ' <span class="badge yellow" title="Email address not verified yet">Unverified</span>'
            : '';
    // Copy buttons copy the raw value from the data attribute (esc'd for display only); execCommand fallback
    // for plain-HTTP origins where navigator.clipboard is unavailable, prompt() when even that fails.
    const copyValue = (v) => {
      const fallback = () => {
        const ta = document.createElement('textarea');
        ta.value = v;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try {
          ok = document.execCommand('copy');
        } catch (e) {}
        ta.remove();
        if (ok) toast('Copied');
        else prompt('Copy this value:', v);
      };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(v).then(() => toast('Copied'), fallback);
      else fallback();
    };
    const copyBtn = (v, title) =>
      `<button class="btn sm" data-copy="${esc(v)}" title="${esc(title)}">Copy</button>`;
    // When there is no email, show a muted dash as the value (matching the People row) and keep the
    // grey badge — the value "No email" next to the "No email" badge read as a duplicated label.
    const emailValue = details.email ? esc(details.email) : '<span class="muted">—</span>';
    const { root, close } = openModal(`
      <h2>${ic('user')} ${esc(details.username)}</h2>
      <div class="card stack">
        <h3>Account information</h3>
        <table>
          <tr><td class="muted">Username</td><td><b>${esc(details.username)}</b></td></tr>
          <tr><td class="muted">Email</td><td>${emailValue}${details.email ? copyBtn(details.email, 'Copy email') : ''}${emailBadge}</td></tr>
          <tr><td class="muted">User ID</td><td><code class="small">${esc(details.id)}</code> ${copyBtn(details.id, 'Copy user ID')}</td></tr>
          <tr><td class="muted">Role</td><td><span class="badge ${ROLE_BADGE[details.role] || ''}">${esc(details.roleLabel || ROLE_LABEL[details.role] || details.role)}</span></td></tr>
          <tr><td class="muted">Joined</td><td>${new Date(details.createdAt).toLocaleString()}</td></tr>
          <tr><td class="muted">Last seen</td><td>${details.lastLogin ? `<span title="${esc(new Date(details.lastLogin).toLocaleString())}">${esc(relTime(details.lastLogin))}</span>` : 'Never'}</td></tr>
          ${details.twoFactor ? `<tr><td class="muted">Two-factor</td><td><span class="badge blue">2FA on</span></td></tr>` : ''}
          <tr><td class="muted">Discord</td><td>${(details.discord || {}).linked
            ? `<b>${esc(details.discord.name || 'Linked')}</b> <span class="badge green">Linked</span>
               <div class="small muted"><code>${esc(details.discord.id)}</code> ${copyBtn(details.discord.id, 'Copy Discord ID')}</div>`
            : '<span class="muted">Not linked</span>'}</td></tr>
          <tr><td class="muted">Minecraft name</td><td>${details.mcName
            ? `${esc(details.mcName)} <span class="badge">${details.mcEdition === 'bedrock' ? 'Bedrock' : 'Java'}</span>`
            : '<span class="muted">Not set</span>'}</td></tr>
          ${(details.pastNames || []).length ? `<tr><td class="muted">Also known as</td><td>${(details.pastNames).map(esc).join(', ')}
            <div class="small muted">Older records show these names.</div></td></tr>` : ''}
          ${details.firebaseUid ? `<tr><td class="muted">Firebase UID</td><td><code class="small">${esc(details.firebaseUid)}</code> ${copyBtn(details.firebaseUid, 'Copy Firebase UID')}</td></tr>` : ''}
          ${details.restriction ? `<tr><td class="muted">Status</td><td><span class="badge red">${esc(details.restriction.type)}: ${esc(details.restriction.actionId || 'system')}</span></td></tr>` : ''}
          ${details.prioritySupport ? `<tr><td class="muted">Support</td><td><span class="badge yellow">Priority</span></td></tr>` : ''}
          ${details.lifetime ? `<tr><td class="muted">Plan</td><td><span class="badge lifetime-badge">Lifetime</span></td></tr>` : ''}
        </table>
      </div>
      ${supportCard(details, canManageTarget)}
      <div class="card stack ${details.servers.length ? '' : 'ud-empty'}">
        <h3>Servers (${details.servers.length})</h3>
        ${details.servers.length ? `
        <table>
          ${details.servers.map(s => `
            <tr>
              <td><b>${esc(s.name)}</b></td>
              <td class="small">${esc(s.type)} ${esc(s.version)}</td>
              <td class="small">${esc(s.status)}</td>
              <td class="small">${fmtMem(s.memoryMb)}</td>
              <td class="small">${s.diskUsedMb ? fmtSize(s.diskUsedMb) : 'N/A'}</td>
            </tr>
          `).join('')}
        </table>
        ` : '<p class="muted" style="margin:0">No servers yet.</p>'}
      </div>
      <div class="card stack ${details.subscriptions.length ? '' : 'ud-empty'}">
        <h3>Subscriptions (${details.subscriptions.length})</h3>
        ${details.subscriptions.length ? `
        <table>
          ${details.subscriptions.map(s => `
            <tr>
              <td><b>${esc(s.planName)}</b></td>
              <td class="small">${esc(s.status)}</td>
              <td class="small">${fmtMem(s.ramMb)}</td>
              <td class="small">${s.startedAt ? new Date(s.startedAt).toLocaleDateString() : 'Not started'}</td>
              <td class="small">${s.endsAt ? new Date(s.endsAt).toLocaleDateString() : 'Ongoing'}</td>
            </tr>
          `).join('')}
        </table>
        ` : '<p class="muted" style="margin:0">No subscriptions yet.</p>'}
      </div>
      <div class="card stack ${details.activity.length ? '' : 'ud-empty'}">
        <h3>Recent activity${details.activity.length ? ` (last ${details.activity.length})` : ''}</h3>
        ${details.activity.length ? `
        <div class="stack" style="gap:6px">
          ${details.activity.map(a => `
            <div class="small muted" style="padding:4px;border-left:2px solid #ddd;margin-left:8px">
              <span class="muted">${new Date(a.t).toLocaleString()}</span> · ${esc(a.kind)}: ${esc(a.text)}
            </div>
          `).join('')}
        </div>
        ` : '<p class="muted" style="margin:0">No recent activity.</p>'}
      </div>
      ${details.linked && details.linked.length ? `
      <div class="card stack">
        <h3>Linked accounts (${details.linked.length})</h3>
        <p class="hint" style="margin:0">Signed in on the same browser. Tree Host treats them as one person, so a
          suspension or ban on one is applied to the others. If they are genuinely different people — a test account
          of your own, a family sharing a PC — separate them.</p>
        <table>
          ${details.linked.map((l) => `
            <tr>
              <td><b>${esc(l.username)}</b></td>
              <td><span class="badge ${ROLE_BADGE[l.role] || ''}">${esc(l.role)}</span></td>
              <td class="actions-cell">${hasPerm('users.manage') && canManageTarget && (!canManage || canManage({ id: l.id, role: l.role }))
                ? `<button class="btn sm" data-unlink="${esc(l.id)}" data-unlink-name="${esc(l.username)}">Not the same person</button>`
                : ''}</td>
            </tr>
          `).join('')}
        </table>
      </div>
      ` : ''}
      ${details.separated && details.separated.length ? `
      <div class="card stack">
        <h3>Separated (${details.separated.length})</h3>
        <p class="hint" style="margin:0">Staff have said these are different people, so they are not shown as linked and
          no longer pass actions to each other. The browser history behind it is still kept.</p>
        <table>
          ${details.separated.map((sepd) => `
            <tr>
              <td><b>${esc(sepd.username)}</b></td>
              <td class="small muted">by ${esc(sepd.by)} · ${esc(new Date(sepd.at).toLocaleDateString())}</td>
              <td class="actions-cell">${hasPerm('users.manage') && canManageTarget && (!canManage || canManage({ id: sepd.id, role: sepd.role || 'customer' }))
                ? `<button class="btn sm" data-relink="${esc(sepd.id)}" data-relink-name="${esc(sepd.username)}">Undo</button>`
                : ''}</td>
            </tr>
          `).join('')}
        </table>
      </div>
      ` : ''}
      <div class="modal-actions"><button class="btn" id="ud-send-verification" data-ev-uid="${esc(details.id)}" ${details.firebaseUid && details.email && details.emailVerified === false && hasPerm('users.manage') && canManageTarget ? '' : 'hidden'}>${ic('mail')} Send verification email</button><button class="btn primary" data-close>Close</button></div>
    `);
    const separate = (otherId, name, on) => attempt(async () => {
      if (on && !confirm(`Treat ${name} as a different person from ${details.username}?

They stay signed in and keep their account. They stop being shown as linked, and a suspension or ban on one will no longer be applied to the other. The record of the shared browser is kept, and this is written to the audit log.`)) return;
      if (!on && !confirm(`Link ${name} and ${details.username} back together?

Actions on one will apply to the other again.`)) return;
      await api('POST', `/api/admin/users/${details.id}/unlink`, { otherId, separate: on });
      toast(on ? `${name} is no longer linked to ${details.username}.` : `${name} is linked to ${details.username} again.`);
      close();
      showUserDetails(details.id, emailStatus, canManage);
    });
    $$('[data-unlink]', root).forEach((b) => b.addEventListener('click', () => separate(b.dataset.unlink, b.dataset.unlinkName, true)));
    $$('[data-relink]', root).forEach((b) => b.addEventListener('click', () => separate(b.dataset.relink, b.dataset.relinkName, false)));

    const sendBtn = $('#ud-send-verification', root);
    if (sendBtn && !sendBtn.hidden)
      sendBtn.addEventListener('click', async () => {
        if (sendBtn.disabled) return;
        sendBtn.disabled = true;
        sendBtn.textContent = '⏳ Sending…';
        try {
          const { message } = await api('POST', `/api/admin/users/${sendBtn.dataset.evUid}/send-verification`);
          toast(message);
          sendBtn.hidden = true; // verified or not, don't invite double sends
        } catch (e) {
          toast(e.message, 'error');
        } finally {
          sendBtn.disabled = false;
          if (!sendBtn.hidden) sendBtn.innerHTML = `${ic('mail')} Send verification email`;
        }
      });
    // openModal renders into #modal-root, but app.js only binds [data-copy] inside its own handlers, not
    // globally — bind ours here (house team.js pattern: read dataset.copy, toast on success).
    const secureBtn = $('#sup-secure', root);
    if (secureBtn) secureBtn.addEventListener('click', () => secureAccount(details, close));
    $$('[data-copy]', root).forEach((b) =>
      b.addEventListener('click', () => copyValue(b.dataset.copy)),
    );
  } catch (e) {
    toast(e.message, 'error');
  }
}

function showChangeEmailModal(userId) {
  const { root, close } = openModal(`
    <h2>${ic("mail")} Change email address</h2>
    <form id="change-email-form" class="stack">
      <p class="hint" style="margin:0">A verification email will be sent to the new address. The user must click the link to confirm the change.</p>
      <label class="field">New Email Address
        <input type="email" name="newEmail" placeholder="user@example.com" required>
      </label>
      <div class="modal-actions">
        <button type="button" data-close>Cancel</button>
        <button type="submit" class="btn primary">Send Verification Email</button>
      </div>
    </form>
  `);

  $('#change-email-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const newEmail = form.newEmail.value.trim();
    
    try {
      const result = await api('POST', `/api/admin/users/${userId}/change-email`, { newEmail });
      toast(result.message);
      // The link is staging-only (staffLinkField omits the key entirely in live mode) — only alert when present.
      if (result.link) {
        alert(`Verification link (for testing): ${result.link}`);
      }
      close();
    } catch (e) {
      toast(e.message, 'error');
    }
  });
}

async function adminSettings(body) {
  body.innerHTML = `
    <div class="card stack">
      <h3>Site mode</h3>
      <p class="hint" style="margin:0 0 10px">Staging: people can sign up and look around, but no servers can be created and nothing can be bought. Live: everything is open. Takes effect immediately, no restart.</p>
      <div class="row" style="gap:10px;align-items:center;flex-wrap:wrap">
        <span id="mode-badge" class="badge">…</span>
        <button class="btn" id="mode-toggle">…</button>
      </div>
      <p class="hint muted" id="mode-note" style="margin:8px 0 0"></p>
    </div>
    <div class="card stack">
      <h3>Sign-ups</h3>
      <label class="check"><input type="checkbox" id="allow-signup"> Anyone can create an account on the website</label>
    </div>
    <div class="card stack">
      <h3>Base URL</h3>
      <p class="hint" style="margin:0 0 10px">The base URL used for invite links and other generated URLs. Leave empty to use the current domain.</p>
      <div class="row" style="gap:8px">
        <input type="text" id="base-url" placeholder="https://yourdomain.com" style="flex:1">
        <button class="btn" id="save-base-url">Save</button>
      </div>
    </div>
    <div class="card stack" id="email-card">
      <h3>Emails</h3>
      <div id="email-body" class="muted">Loading...</div>
    </div>
    <div class="card stack" id="broadcast-card">
      <h3>Broadcast email</h3>
      <div id="broadcast-body" class="muted">Loading...</div>
    </div>
    <div class="card stack" id="notify-card">
      <h3>Discord alerts for admins</h3>
      <div id="notify-body" class="muted">Loading...</div>
    </div>
`;
  renderNotifications(body).catch((e) => toast(e.message, 'error'));
  renderEmailSettings(body).catch((e) => ($('#email-body', body).textContent = e.message));
  renderBroadcast(body);
  const st = await api('GET', '/api/team/settings');
  const modeBadge = $('#mode-badge', body);
  const modeBtn = $('#mode-toggle', body);
  const modeNote = $('#mode-note', body);
  const renderMode = (staging) => {
    modeBadge.textContent = staging ? 'STAGING' : 'LIVE';
    modeBadge.style.background = staging ? 'rgba(245, 181, 10, .18)' : 'rgba(70, 195, 123, .16)';
    modeBadge.style.color = staging ? '#f5b50a' : 'var(--accent2)';
    modeBtn.textContent = staging ? 'Switch to LIVE mode' : 'Switch to STAGING mode';
    modeNote.textContent = staging
      ? 'You are on staging: new servers and checkout are blocked everywhere with a friendly explanation.'
      : 'You are live: anyone can create servers and buy plans. Switch back to staging before public testing.';
  };
  renderMode(!!st.staging);
  modeBtn.addEventListener('click', () =>
    attempt(async () => {
      modeBtn.disabled = true;
      const r = await api('PUT', '/api/team/settings', { staging: !st.staging });
      st.staging = !!r.staging;
      renderMode(st.staging);
      modeBtn.disabled = false;
      toast(st.staging ? 'Site is now in STAGING mode' : 'Site is now LIVE 🎉');
    }),
  );
  const box = $('#allow-signup', body);
  box.checked = !!st.allowSignup;
  box.addEventListener('change', () =>
    attempt(async () => {
      await api('PUT', '/api/team/settings', { allowSignup: box.checked });
      toast(box.checked ? 'Sign-ups are open' : 'Sign-ups are closed');
    }),
  );
  const baseUrlInput = $('#base-url', body);
  baseUrlInput.value = st.baseUrl || '';
  $('#save-base-url', body).addEventListener('click', () =>
    attempt(async () => {
      await api('PUT', '/api/team/settings', { baseUrl: baseUrlInput.value });
      toast('Base URL saved');
    }),
  );
}

const EMAIL_NAMES = {
  welcome: 'Welcome (with "confirm your email")',
  verify: 'Confirm your email',
  reset: 'Reset your password',
  planActive: 'Plan is active',
  planEnded: 'Plan has ended',
  paymentFailed: 'Payment failed',
  action: 'Staff action (suspension)',
};

async function renderEmailSettings(body) {
  const e = await api('GET', '/api/admin/emails');
  $('#email-body', body).innerHTML = `
    <div class="row" style="flex-wrap:wrap;gap:8px">
      ${e.enabled ? '<span class="badge green">Sending is on</span>' : '<span class="badge red">Off: no email key set</span>'}
      ${e.brandedLinks ? '<span class="badge green">Branded password and confirm emails</span>' : '<span class="badge yellow">Password and confirm emails use the plain default</span>'}
    </div>
    <p class="hint" style="margin:10px 0">Sent from <b>${esc(e.from)}</b>. Replies go to ${esc(e.inboxes.support)} (billing emails: ${esc(e.inboxes.billing)}, creators: ${esc(e.inboxes.promo)}).</p>
    <div class="small muted" style="margin-bottom:6px">See every email:</div>
    <div class="row" style="flex-wrap:wrap;gap:6px">${e.previews.map((k) => `<a class="btn sm" href="/api/admin/emails/preview/${k}" target="_blank">${esc(EMAIL_NAMES[k] || k)}</a>`).join('')}</div>
    <div class="row" style="margin-top:12px;flex-wrap:wrap">
      <select id="email-test-kind" style="width:auto">${e.previews.map((k) => `<option value="${k}">${esc(EMAIL_NAMES[k] || k)}</option>`).join('')}</select>
      <button class="btn" id="email-test" ${e.enabled ? '' : 'disabled'}>Send it to me (${esc(state.me.user.email || 'no email')})</button>
    </div>`;
  $('#email-test', body).addEventListener('click', () =>
    attempt(async () => {
      const r = await api('POST', '/api/admin/emails/test', { kind: $('#email-test-kind', body).value });
      toast(`Sent to ${r.to}. Check your inbox (and spam).`);
    }),
  );
}

// ---------- broadcast email (Owner: Settings → Broadcast email) ----------

// The composer for emailing everyone who signed up, or a hand-typed list of addresses. Two-step send:
// Send… opens a confirm dialog showing how many inboxes this goes to; the request only goes out with
// confirm: true. Results list the addresses that failed so they can be retried.
function renderBroadcast(body) {
  const host = $('#broadcast-body', body);
  host.innerHTML = '<div class="muted">Loading...</div>';
  api('GET', '/api/admin/broadcast').then((b) => {
    host.innerHTML = `
      <div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">
        ${b.enabled ? '<span class="badge green">Sending is on</span>' : '<span class="badge red">Off: no email key set</span>'}
        <span class="badge">${b.count} account${b.count === 1 ? '' : 's'} with an email</span>
      </div>
      <div class="stack">
        <div class="row" style="flex-wrap:wrap;gap:14px;align-items:center">
          <label class="small">From
            <select id="bc-from">${b.fromOptions.map((o) => `<option value="${esc(o.address)}">${esc(o.address)} (${esc(o.label)})</option>`).join('')}</select>
          </label>
          <label class="check" style="margin:0"><input type="radio" name="bc-aud" value="signedup" checked> Everyone who signed up</label>
          <label class="check" style="margin:0"><input type="radio" name="bc-aud" value="manual"> A list I enter</label>
        </div>
        <textarea id="bc-emails" rows="4" style="display:none" placeholder="One email per line (comma-separated works too)&#10;steve@example.com&#10;anna@example.com"></textarea>
        <input type="text" id="bc-subject" maxlength="120" placeholder="Subject" style="width:100%">
        <textarea id="bc-bodytext" rows="6" style="width:100%" placeholder="Your message. A blank line starts a new paragraph; **bold** works like in the other emails."></textarea>
        <div class="row" style="flex-wrap:wrap;gap:8px">
          <input type="text" id="bc-btn-text" placeholder="Button text (optional)" style="flex:1;min-width:160px">
          <input type="text" id="bc-btn-url" placeholder="Button link https://…" style="flex:1;min-width:220px">
        </div>
        <div class="row" style="gap:8px">
          <button class="btn" id="bc-preview">Preview</button>
          <button class="btn primary" id="bc-send" ${b.enabled ? '' : 'disabled'}>Send…</button>
        </div>
        <div id="bc-result"></div>
      </div>`;
    const aud = () => host.querySelector('input[name="bc-aud"]:checked');
    $$('input[name="bc-aud"]', host).forEach((r) =>
      r.addEventListener('change', () => { $('#bc-emails', host).style.display = aud().value === 'manual' ? '' : 'none'; }));
    const payload = (confirm) => ({
      from: $('#bc-from', host).value,
      audience: aud().value,
      emails: $('#bc-emails', host).value,
      subject: $('#bc-subject', host).value,
      body: $('#bc-bodytext', host).value,
      button: { text: $('#bc-btn-text', host).value.trim(), url: $('#bc-btn-url', host).value.trim() },
      confirm,
    });
    const countRecipients = (p) =>
      p.audience === 'manual'
        ? new Set(p.emails.split(/[\n,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean)).size
        : b.count;
    $('#bc-preview', host).addEventListener('click', () =>
      attempt(async () => {
        const res = await fetch('/api/admin/broadcast/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload(false)) });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Preview failed');
        const w = window.open('', '_blank');
        if (!w) throw new Error('Allow pop-ups to see the preview.');
        w.document.write(await res.text());
        w.document.close();
      }));
    const doSend = () =>
      attempt(async () => {
        const r = await api('POST', '/api/admin/broadcast/send', payload(true));
        const fails = r.failed.map((f) => `<div class="small" style="color:#b23b3b">${esc(f.email)} — ${esc(f.error)}</div>`).join('');
        $('#bc-result', host).innerHTML = `
          <div class="card" style="margin-top:10px">
            <b>Sent to ${r.sent} of ${r.total}</b>${r.skipped ? ` · ${r.skipped} skipped` : ''}${r.failed.length ? ` · ${r.failed.length} failed` : ''}
            ${fails ? `<div style="margin-top:6px">${fails}<div class="hint" style="margin-top:6px">Fix the problem, then send again to just these addresses (paste them into “A list I enter”).</div></div>` : ''}
          </div>`;
        toast(`Broadcast sent: ${r.sent} ok${r.failed.length ? `, ${r.failed.length} failed` : ''}`, r.failed.length ? 'error' : 'info');
      });
    $('#bc-send', host).addEventListener('click', () =>
      attempt(async () => {
        const p = payload(false);
        const n = countRecipients(p);
        if (!n) throw new Error('There is nobody to send to.');
        const { close, root } = openModal(`
          <h2>${ic('mail')} Send to ${n} ${p.audience === 'manual' ? (n === 1 ? 'address' : 'addresses') : (n === 1 ? 'account' : 'accounts')}?</h2>
          <p class="muted" style="margin-top:-6px">From <b>${esc(p.from)}</b> · Subject: “${esc(p.subject)}”.</p>
          <p class="hint">This goes out to real inboxes and can't be taken back.</p>
          <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" id="bc-confirm">Send it</button></div>`);
        $('#bc-confirm', root).addEventListener('click', () => { close(); doSend(); });
      }));
  }).catch((e) => { host.textContent = e.message; });
}

// ---------- deploy from build ----------

function deployCardHtml(s) {
  const base = state.me.publicUrl || location.origin;
  const endpoint = `${base}/api/servers/${s.id}/deploy`;
  const gradle = `// Upload your plugin with: ./gradlew deployServer
// Needs the TREEHOST_TOKEN environment variable (Account → API tokens).
tasks.register("deployServer") {
    dependsOn("build")
    doLast {
        val jar = layout.buildDirectory.dir("libs").get().asFile.listFiles()!!
            .filter { it.name.endsWith(".jar") && !it.name.endsWith("-sources.jar") && !it.name.endsWith("-javadoc.jar") }
            .maxByOrNull { it.lastModified() } ?: throw GradleException("No jar found in build/libs")
        val token = System.getenv("TREEHOST_TOKEN") ?: throw GradleException("Set the TREEHOST_TOKEN environment variable")
        val url = "${endpoint}?name=" + java.net.URLEncoder.encode(jar.name, "UTF-8")
        val request = java.net.http.HttpRequest.newBuilder(java.net.URI(url))
            .header("Authorization", "Bearer $token")
            .POST(java.net.http.HttpRequest.BodyPublishers.ofFile(jar.toPath()))
            .build()
        val response = java.net.http.HttpClient.newHttpClient().send(request, java.net.http.HttpResponse.BodyHandlers.ofString())
        if (response.statusCode() !in 200..299) throw GradleException("Deploy failed: " + response.body())
        println("Deployed \${jar.name}: " + response.body())
    }
}`;
  const curlSh = `curl -f -X POST -H "Authorization: Bearer $TREEHOST_TOKEN" \\
  --data-binary @target/MyPlugin-1.0.jar \\
  "${endpoint}?name=MyPlugin-1.0.jar"`;
  const curlPs = `curl.exe -f -X POST -H "Authorization: Bearer $env:TREEHOST_TOKEN" \`
  --data-binary "@target\\MyPlugin-1.0.jar" \`
  "${endpoint}?name=MyPlugin-1.0.jar"`;
  const block = (code) => `<pre class="code"><button type="button" class="btn sm copy-code">Copy</button>${esc(code)}</pre>`;
  return `
    <div class="card">
      <details><summary><b>Developers: upload your plugin straight from your build</b></summary>
      <p class="hint">Older versions of the same plugin are replaced and the server restarts if it's running. First create a token under
      <a href="#" id="open-account">Account → API tokens</a> and set it as the <code>TREEHOST_TOKEN</code> environment variable.</p>
      <details open><summary>Gradle (build.gradle.kts): <code>./gradlew deployServer</code></summary>${block(gradle)}</details>
      <details><summary>Maven / any build: curl (macOS, Linux, Git Bash)</summary>${block(curlSh)}</details>
      <details><summary>Maven / any build: PowerShell (Windows)</summary>${block(curlPs)}</details>
      </details>
    </div>`;
}

function bindDeployCard(root) {
  const link = $('#open-account', root);
  if (link) {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      location.href = '/account';
    });
  }
  $$('.copy-code', root).forEach((b) =>
    b.addEventListener('click', () => {
      const text = b.parentElement.textContent.replace(/^Copy/, '');
      navigator.clipboard.writeText(text).then(() => toast('Copied'));
    }),
  );
}

function bindCopies(el) {
  $$('[data-copy]', el).forEach((b) =>
    b.addEventListener('click', () => navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Copied'))),
  );
}


/** The code from a tester link (/dashboard?code=...), kept for the visit so it survives switching to Sign up. */
function testerCode() {
  const fromUrl = new URLSearchParams(location.search).get('code');
  try {
    if (fromUrl) sessionStorage.setItem('th_signup_code', fromUrl);
    return fromUrl || sessionStorage.getItem('th_signup_code') || '';
  } catch {
    return fromUrl || '';
  }
}
testerCode();
// ---------- badge tooltips ----------
// Hovering any badge (Owner, ✓, Creator ✓, Lifetime, 2FA, tiers…) shows what it means, right away and readable,
// instead of the browser's small, slow title text. A badge's own title wins; the common ones are explained here by
// their text, so every place that draws them (sidebar, staff lists, chat) gets it without changes.
const BADGE_TIPS = {
  owner: 'Owner: runs Tree Host and can do everything.',
  admin: 'Admin: runs the day-to-day business: people, billing and servers.',
  developer: 'Developer: builds and fixes Tree Host, and can see every server and its console.',
  security: 'Security: keeps accounts and servers safe, and handles abuse reports.',
  support: 'Support: helps customers with their servers and accounts.',
  youtuber: 'YouTuber: a creator in the Tree Host creator program.',
  streamer: 'Streamer: a creator in the Tree Host creator program.',
  tiktoker: 'TikToker: a creator in the Tree Host creator program.',
  creator: 'Creator: in the Tree Host creator program.',
  customer: 'Customer: a Tree Host account that manages its own servers.',
  '✓': 'Email verified.',
  unverified: "Email not verified yet: check your inbox for the link.",
  lifetime: 'Lifetime: paid once, keeps their plan for good.',
  priority: 'Priority support: their questions are answered first.',
  '2fa': 'Two-factor sign-in is on.',
  active: 'Active: this creator code earns commission.',
  disabled: "Disabled: this creator code doesn't earn commission.",
  paused: 'Paused: switched off for now.',
  'payout due': "Payout due: their balance reached their minimum. Send it and mark the payout.",
  'under 18': 'Under 18: a parent or guardian approves the Creator Agreement for them.',
  live: 'Live right now.',
};
const BADGE_TIP_PATTERNS = [
  [/^(Bronze|Silver|Gold) \d+%$/, "Creator tier: their cut of each referred player's first payment."],
  [/^\d+ linked$/, 'Used on the same device as other accounts.'],
];
function badgeTip(el) {
  if (el.dataset.tip) return el.dataset.tip;
  const text = el.textContent.replace(/\s+/g, ' ').trim();
  const known = BADGE_TIPS[text.toLowerCase()];
  if (known) return known;
  const p = BADGE_TIP_PATTERNS.find(([re]) => re.test(text));
  return p ? p[1] : '';
}
(() => {
  if (typeof document === 'undefined') return;
  let tip = null;
  const hide = () => { if (tip) { tip.remove(); tip = null; } };
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest && e.target.closest('.badge');
    if (!el) return;
    // The badge's own title becomes the tooltip (and stops the browser's slow one from showing as well).
    if (el.title) { el.dataset.tip = el.title; el.removeAttribute('title'); }
    const text = badgeTip(el);
    if (!text) return;
    hide();
    tip = document.createElement('div');
    tip.className = 'badge-tip';
    tip.textContent = text;
    document.body.appendChild(tip);
    const r = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2));
    const above = r.top - t.height - 8;
    tip.style.left = `${left}px`;
    tip.style.top = `${above > 8 ? above : r.bottom + 8}px`;
  });
  document.addEventListener('mouseout', (e) => {
    const el = e.target.closest && e.target.closest('.badge');
    if (el && !el.contains(e.relatedTarget)) hide();
  });
  window.addEventListener('scroll', hide, true);
})();
