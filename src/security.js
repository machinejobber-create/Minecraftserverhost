'use strict';
// The Security dashboard (Staff Console → Security): the site's security posture in one place, with
// a risk check that runs on request. Read-only; every finding has a severity, an explanation and a
// fix path. Deps are injected so the whole thing unit-tests without a server or Docker.
//
// Findings: { id, severity: 'high'|'medium'|'low'|'info', title, detail, fix?, count? }
// Score: 100 minus weighted findings, floored at 0 — a direction indicator, not a certification.

const HIGH = 25;
const MEDIUM = 10;
const LOW = 3;

function checkAccounts({ users, staff2faEnforced, team }) {
  const out = [];
  if (!team) return out;
  const staff = users.filter((u) => u.role && !['customer', 'youtuber', 'streamer', 'tiktoker', 'creator'].includes(u.role));
  const no2fa = staff.filter((u) => !u.twoFactor);
  if (staff.length && no2fa.length) {
    out.push({
      id: 'staff-2fa',
      severity: staff2faEnforced ? 'low' : 'high',
      title: `${no2fa.length} staff account${no2fa.length === 1 ? '' : 's'} without two-factor sign-in`,
      detail: no2fa.length === 1
        ? `${no2fa[0].username} can sign in with a password alone. Staff accounts can see customer details and act on servers.`
        : `${no2fa.map((u) => u.username).join(', ')} can sign in with a password alone. Staff accounts can see customer details and act on servers.`,
      fix: staff2faEnforced ? 'They are blocked from the console until 2FA is on — nudge them.' : 'Turn on "Staff must use two-factor sign-in" (TREEHOST_STAFF_2FA=1) or have them enable it in Account → Security.',
      count: no2fa.length,
    });
  }
  const unverifiedStaff = staff.filter((u) => u.email && u.firebase && u.emailVerified === false);
  if (unverifiedStaff.length) {
    out.push({
      id: 'staff-unverified-email',
      severity: 'medium',
      title: `${unverifiedStaff.length} staff email${unverifiedStaff.length === 1 ? '' : 's'} not verified`,
      detail: 'Password-reset emails for these accounts go to an unconfirmed address.',
      fix: 'Have them click the verification link, or resend it from People.',
      count: unverifiedStaff.length,
    });
  }
  const disabled = users.filter((u) => u.restriction && u.sessions && u.sessions > 0);
  if (disabled.length) {
    out.push({
      id: 'restricted-active-sessions',
      severity: 'high',
      title: `${disabled.length} restricted account${disabled.length === 1 ? '' : 's'} still has active sessions`,
      detail: 'Suspended or banned users may still be signed in on other devices.',
      fix: 'Sign them out: take the "sign out everywhere" action on the account, or wait for session expiry.',
      count: disabled.length,
    });
  }
  return out;
}

function checkServers({ servers, dockerEnabled, team }) {
  const out = [];
  const customer = servers.filter((s) => s.isCustomer);
  if (team && dockerEnabled && customer.length) {
    const isolated = customer.filter((s) => s.isolated).length;
    if (isolated < customer.length) {
      out.push({
        id: 'isolation-gaps',
        severity: 'high',
        title: `${customer.length - isolated} customer server${customer.length - isolated === 1 ? '' : 's'} not in an isolated container`,
        detail: 'These servers share the host directly: a plugin could reach other servers or the host.',
        fix: 'Enable Docker isolation (TREEHOST_ISOLATION=docker) and restart those servers.',
        count: customer.length - isolated,
      });
    }
  }
  if (!dockerEnabled && team && customer.length) {
    out.push({
      id: 'no-isolation',
      severity: 'high',
      title: 'Server isolation is off',
      detail: 'Every server shares the host machine with full access to its own files and each other.',
      fix: 'Run with TREEHOST_ISOLATION=docker (Linux: on by default).',
    });
  }
  const openMode = servers.filter((s) => !s.isDemo && s.kind !== 'proxy' && s.onlineMode === false);
  if (openMode.length) {
    out.push({
      id: 'offline-mode',
      severity: 'medium',
      title: `${openMode.length} server${openMode.length === 1 ? '' : 's'} running with online-mode off`,
      detail: 'Anyone can join these servers with any username — including ops of other people\'s accounts.',
      fix: 'Turn "Online mode" back on in each server\'s settings unless you intentionally run offline mode.',
      count: openMode.length,
    });
  }
  return out;
}

function checkPlatform({ stripeWebhook, signupOpen, staging, mailEnabled, team, https }) {
  const out = [];
  if (team && !staging && !stripeWebhook) {
    out.push({
      id: 'stripe-webhook',
      severity: 'high',
      title: 'Stripe webhook secret is not configured',
      detail: 'Payments can complete but Tree Host never hears about them: plans may not activate and refunds won\'t propagate.',
      fix: 'Set STRIPE_WEBHOOK_SECRET (Staff docs → Running Tree Host).',
    });
  }
  if (team && !staging && signupOpen) {
    out.push({
      id: 'signup-open',
      severity: 'info',
      title: 'Sign-ups are open to everyone',
      detail: 'Anyone can create an account. Fine for launch; consider a signup code while capacity is limited.',
      fix: 'Settings → Sign-ups.',
    });
  }
  if (team && staging) {
    out.push({
      id: 'staging-mode',
      severity: 'info',
      title: 'Site is in staging mode',
      detail: 'Server creation and checkout are off. This is expected until launch.',
    });
  }
  if (team && https === false) {
    out.push({
      id: 'no-https',
      severity: 'high',
      title: 'Site is served over plain HTTP',
      detail: 'Passwords, session cookies and payment details would travel unencrypted.',
      fix: 'Serve behind HTTPS (Caddy does this automatically in the production installer).',
    });
  }
  return out;
}

function computeScore(findings) {
  const weight = { high: HIGH, medium: MEDIUM, low: LOW, info: 0 };
  return Math.max(0, 100 - findings.reduce((n, f) => n + (weight[f.severity] || 0), 0));
}

function runChecks(deps) {
  const findings = [
    ...checkAccounts(deps),
    ...checkServers(deps),
    ...checkPlatform(deps),
  ];
  const order = { high: 0, medium: 1, low: 2, info: 3 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return {
    checkedAt: Date.now(),
    score: computeScore(findings),
    findings,
    summary: {
      high: findings.filter((f) => f.severity === 'high').length,
      medium: findings.filter((f) => f.severity === 'medium').length,
      low: findings.filter((f) => f.severity === 'low').length,
    },
  };
}

module.exports = { runChecks, computeScore, checkAccounts, checkServers, checkPlatform };
