---
generated_by: codebase-mapper
generated_at: 2026-10-22T00:00:00Z
---

# CODEBASE — Tree-Host

## Sources

This document was assembled from:
- `CLAUDE.md` (human-curated) — **not present**
- `AGENTS.md` (agent instructions) — **not present**
- `README.md` — yes, mined for run commands and feature overview
- `docs/ARCHITECTURE.md` — the authoritative mental model (matches the code)
- `CONTRIBUTING.md` — code style rules and the "no npm dependencies" rule
- Code reading (`src/server.js`, `src/rbac.js`, `src/auth.js`, `src/firebase.js`, `src/store.js`, `src/mail.js`, `public/app.js`, `public/team.js`, `public/console.js`)
- Test files under `test/`

There is no CLAUDE.md, so there is no drift section. Where ARCHITECTURE.md and the code disagree, the code wins — currently they agree.

## What it is

Minecraft server hosting platform: one Node.js process with **zero npm dependencies** that serves the marketing site, the customer dashboard, a JSON API, and manages each customer's Minecraft server as a child process (in production, inside its own Docker container). Billing via Stripe, accounts via Firebase Auth (hand-rolled, no SDK on the server), data in Firebase Realtime Database with a local JSON fallback.

Three modes, one codebase (constant `HOSTED` / `TEAM` at the top of `src/server.js`):
- **Personal** — `node src/server.js` → localhost:8765, no accounts.
- **Team** — `TREEHOST_TEAM=1` → accounts + roles, no billing.
- **Hosted** — `TREEHOST_PUBLIC_URL=https://…` → the full business (accounts, billing, isolation). Port 8766.
- **Staging** — `TREEHOST_STAGING=1` seed, runtime-toggleable from the Staff Console (`setStaging`); everything works but no servers/plans can be created.

## Tech stack

- **Runtime:** Node.js ≥ 20 (ES2022 features in use: `AbortSignal.timeout`, `structuredClone`-era APIs, top-level await in tests). **Zero npm dependencies in the main app** — a hard CONTRIBUTING.md rule; everything uses Node built-ins and vanilla browser JS.
- **Server:** plain `http.createServer` + hand-rolled router in `src/server.js` (~4800 lines).
- **Auth:** Firebase Auth on the client (SDK loaded from Google CDN at runtime); the *server* verifies RS256 ID tokens by hand in `src/firebase.js` and keeps its own user records, sessions, scrypt password hashes, TOTP secrets.
- **Data:** Firebase Realtime Database via REST (`src/firebase.js`), wrapped by `src/store.js` (collections `team-users`, `auth-sessions`, `roles`, plans, subscriptions, activity…) with a local JSON copy under `data/`.
- **Frontend:** plain HTML/CSS/JS in `public/`, no build step, no framework. Script-load-order matters (see Conventions).
- **Email:** Resend HTTP API (`src/mail.js`), branded HTML templates.
- **Isolation:** Docker (`src/docker.js`), one container per server.

## Directory layout

```
src/               ← the whole backend; ~40 CommonJS modules, one per concern
public/            ← website + dashboard + Staff Console; no build step
  console.js       ← Staff Console (/admin) sections
  team.js          ← sign-in/account/billing UI + Staff Console people/billing/plans sections
  app.js           ← dashboard core, api() helper, boot logic
deploy/            ← install.sh, update.sh, doctor.sh, Caddyfile, systemd units, RTDB rules
discord-bot/       ← separate npm package (discord.js), NOT part of the zero-dep app
staff-docs/        ← staff-only guides, served behind a staff sign-in at /staff-docs
test/              ← node:test unit tests + no-deps e2e scripts + one Python Playwright browser test
tools/             ← staging build, stress tool, stream-deck, Windows node installer
docs/              ← ARCHITECTURE.md, ROADMAP.md
```

## Key modules

- `src/server.js` — HTTP server, the `route()` router, auth on every request, permission helpers (`can`, `requirePerm`, `canView`, `permissionError`, `getFor`), static serving, Server-Sent Events (`/api/events`: `snapshot`, `status`, `log`, `activity`, `staffnote`). All ~213 routes live here.
- `src/rbac.js` — the permission catalog (`PERMISSIONS`), roles (`DEFAULT_ROLES`: owner/admin/developer/staff/youtuber/customer), `can(user, perm)`, `checkRoleChange` (you can only grant roles below your own level). **Every staff check is a permission, never a role name.**
- `src/auth.js` — users, sessions (in-memory Map persisted as `auth-sessions`), invites, password resets, API tokens (`th_…`), scrypt passwords, TOTP + email-code 2FA, rate limiting, `firebaseLogin`.
- `src/firebase.js` — verifyIdToken (hand-rolled RS256 verification against Google's x509 certs), RTDB REST (`dbGet`/`dbSet`), service-account OAuth, `emailLink('verify'|'reset')` (Firebase oobCode links embedded in Tree Host's own branded emails).
- `src/store.js` — collection persistence: Firebase RTDB when configured, else local JSON; write-through with tmp-file atomic rename.
- `src/instances.js` — `Manager`/`Instance`: every Minecraft server, console, files, plugins, safe file access layer (symlink escape prevention).
- `src/billing.js` — plans, Stripe Checkout/portal/webhooks, grace, suspension, capacity.
- `src/mail.js` — Resend sender, branded HTML layout, sender allowlist (`SENDER_LABELS`).
- `public/app.js` — browser helpers every page uses: `api()` (fetch wrapper, 401→showAuth, RESTRICTED→reload), `toast`, `attempt`, `esc`, `$`, boot logic; routes `/admin` to `initConsole()`.
- `public/team.js` — auth UI (Firebase SDK dynamic import, sign-in screens, 2FA prompts), account/billing UI, and the Staff Console's People/Billing/Plans/Promos/Settings sections. Mirrors server permission rules client-side (`hasPerm`, `ACTION_PERMISSION`).
- `public/console.js` — Staff Console shell: `CONSOLE_SECTIONS` array (each section declares its `perm`), sidebar filtering by permission, staff notifications bell, live section refresh.
- `src/metrics.js` — analytics + `refValue` allowlist for `?ref=` attribution; `ref` allowlist is shared with auth.
- `test/rbac.e2e.js` — the canonical e2e pattern most other e2e scripts copy.

## Conventions

- **Module style:** CommonJS (`require`/`module.exports`), `'use strict'` first line, 2 spaces, single quotes, semicolons, ~120-char lines. Comments explain *why*.
- **No npm dependencies** in `src/`/`public/` (the discord-bot is the only npm package). Ask before adding one.
- **Errors:** `httpError(status, message, code)` everywhere; a thrown error from a route handler becomes `sendJson(res, e.status || 400, { error, code })`. `publicMessage()` hides internal words (firebase/docker/stripe/paths) from users without `system.view`. TypeError/ReferenceError without a status → 500 (it's a bug, not a bad request).
- **Routes:** `route(method, '/api/…', handler, opts)`; `opts.public` skips auth, `opts.perm` demands a permission, `opts.restrictedOk` allows restricted (suspended) accounts. Return a value → auto-JSON 200; return the `HANDLED` symbol → you already wrote the response. `:param` path segments arrive as `params`. Handlers get `(req, res, params, searchParams)`.
- **Permissions, not roles:** server checks use `requirePerm(req, 'billing.manage')` etc. The client mirrors this with `hasPerm()` from `state.me.user.permissions`. When adding a feature, add the permission id to `PERMISSIONS` in `src/rbac.js` and the section/route checks in both `src/server.js` and `public/console.js`/`team.js`.
- **Frontend load order (dashboard.html):** `streamer.js → icons.js → qr.js → team.js → creators.js → extras.js → chat.js → console.js → features.js → moderation.js → app.js`. app.js is last and calls `init()`. team.js/console.js define helpers that app.js uses and vice versa (call-time, not load-time). `esc`/`$`/`$$` are defensively redefined with `typeof` guards in several files.
- **HTML in JS:** UI is built as template-literal strings with `esc()` for any user data. No DOM framework.
- **State persistence:** session cookie `th_session` (HttpOnly, SameSite=Strict, Secure on HTTPS); multi-account per browser via `th_accounts` + `th_device` cookies (max 5, used for moderation device-linking).
- **Data safety:** never commit `data/`, `.env`, service account keys (gitignored). Safe file access lives in `instances.js` top section.

## How to run

```bash
# Dev server (hosted demo with fake payments; first account becomes the admin/owner)
TREEHOST_PUBLIC_URL=http://localhost:8766 BILLING_DEMO=1 node src/server.js

# Syntax check every JS file in src/ and public/ (the main "lint"; no ESLint configured)
npm run check

# Unit tests (node:test; e2e files self-skip when no demo server is running)
npm run test:unit          # node --test test/

# E2E suites — each needs its own fresh demo server started first, e.g.:
#   TREEHOST_PUBLIC_URL=http://localhost:8799 TREEHOST_PORT=8799 BILLING_DEMO=1 \
#   TREEHOST_DATA=/tmp/th-test node src/server.js &
npm run test:rbac          # node test/rbac.e2e.js
npm run test:growth        # node test/growth.e2e.js
npm run test:creators      # node test/creators.e2e.js
npm run test:browser       # node test/growth.browser.js (needs Chromium)
npm run test:creators-browser  # python3 test/creators.browser.py (Playwright + /usr/local/bin/chromium)

# Single unit test file
node --test test/sessions.test.js

# Format — not configured (EditorConfig + house style only)
# Lint — not configured beyond `npm run check` (node --check per file)
```

## Test infrastructure

- **Framework:** `node:test` + `node:assert/strict` for unit tests; **zero-dependency** e2e scripts that plain-`fetch()` a running demo server (cookie-jar per actor). One optional Python/Playwright browser test (`test/creators.browser.py`) using the system Chromium at `/usr/local/bin/chromium` (pass `--no-sandbox` as root).
- **Naming:** `*.test.js` = unit (run by `node --test test/`); `*.e2e.js` = needs a live server (they SKIP with exit 0 when the expected demo site isn't up — `assertUp()` pattern; `node --test test/` also picks these up, which is why they must self-skip). `*.browser.js`/`*.browser.py` = real browser tests. `creators-e2e-{helpers,scenarios}.js` are shared modules.
- **The e2e pattern to copy** (rbac.e2e.js / growth.e2e.js): start a fresh server with a temp `TREEHOST_DATA`, sign up an owner as the first account, then additional actors (admin, developer, support, customers), keep cookies in a `jar` object, and assert with a tiny `expect(label, got, want)` that prints PASS/FAIL and exits non-zero on failure.
- **No mocks/fixtures directory**; unit tests stub by direct monkey-patching (`store.save = …`, `auth.save = …`).
- **CI:** none (a GitHub Actions workflow was removed — push token lacked workflow scope). `npm run check` + clicking through the demo site is the documented pre-push gate (CONTRIBUTING.md).

## Focus area: Staff Console (public/console.js, public/team.js)

- `/admin` serves `dashboard.html` (PAGES map in server.js); `app.js` boot sees the pathname and calls `initConsole()` from console.js instead of the normal dashboard.
- **`CONSOLE_SECTIONS`** (console.js top) is the single source of the sidebar: `{ id, icon, label, perm, render }`. A section only appears if the user's permissions include its `perm` — and the server independently enforces the same permission on every API call. Never add a section without also adding `{ perm }` to its routes.
- `initConsole()` also gates on 2FA: if `state.me.user.needs2fa` (staff without MFA when `STAFF_2FA` is on), the whole console is replaced by the "Turn on two-factor sign-in" card.
- Section state: hash routing `#servers`, `#actions/TH-000012` (sub-route after `/`). `refreshOpenSection()` re-renders the open section ~800ms after live events, but never while a modal is open or an input is focused.
- Staff notifications (`startStaffNotices`): SSE `staffnote` events → bell count, per-section counts, toasts, optional desktop Notification; reading a section posts `/api/staff/notices/read`.
- **team.js** is loaded *before* console.js and app.js; it owns: `isTeam()`, `hasPerm()`, `isCustomer()`, `can(action, server)` (client mirror of the server's `permissionError` logic incl. demo-server read-only and member roles), `money`, `ic` (SVG icon helper from icons.svg), the Firebase sign-in screens (`showFirebaseAuth`, dynamic `import()` of the Firebase SDK from gstatic — only when `state.me.firebase` is set), account switcher, billing/plans UI, and the People/Billing/Plans/Promos/Settings admin sections.

## Focus area: API layer (src/server.js)

- `route(method, pattern, handler, opts)` (server.js ~L339): patterns use `:name` path params compiled to a regex; routes are matched in registration order; unmatched `/api/*` → 404 JSON; non-`/api/` paths → `serveStatic`.
- Request pipeline for non-public routes: `authenticate(req)` (session cookie, or `Authorization: Bearer th_…` API token) → 401 if none → 403 `RESTRICTED` if the account has a moderation restriction (unless `restrictedOk`) → `requirePerm(req, opts.perm)` → handler.
- `requirePerm` adds a special 2FA gate: staff with `needs2fa` get 403 `MFA_SETUP` telling them to turn on 2FA before staff tools work.
- Ownership model: customers act only on their own servers (`canView`), server *members* (co-owner/helper/viewer via `MEMBER_ROLES`) get per-action access, staff need `servers.viewAll` to see others'. `getFor(req, id, action)` is the standard "fetch instance + check access" helper and also blocks writes to suspended/banned servers (423) for non-staff.
- `audit(req, text, inst)` records staff actions to the audit feed; `requireOutranks` prevents acting on equal/higher roles.
- Cross-site protection: non-GET requests must carry an `Origin` matching the Host (or the configured public host); personal mode blocks non-localhost hosts (DNS-rebinding).
- Live updates: SSE at `/api/events`, broadcast filtered per-client by `canView`/`canSeeEvent`.

## Focus area: auth & email verification (src/auth.js, src/firebase.js)

- **Two auth paths.** When Firebase is configured (`FIREBASE_API_KEY` + `FIREBASE_PROJECT_ID`), password endpoints are closed (`passwordAuthOnly()` throws `USE_FIREBASE`): the browser signs in with the Firebase SDK and posts the ID token to `POST /api/auth/firebase`; the server hand-verifies the RS256 JWT in `firebase.verifyIdToken` (Google x509 certs, aud/iss/exp/iat checks — no Firebase admin SDK). Without Firebase, legacy scrypt password endpoints (`/api/auth/login|signup|forgot|reset`) work.
- **Account linking:** existing local accounts are linked by verified email (`user.firebaseUid = uid`); emails in `TREEHOST_ADMIN_EMAILS` become Owner once verified (or via Google provider); unverified Owner emails show `ownerPending: true` in `publicUser`.
- **Sessions:** opaque base64url tokens, stored sha256-hashed in the `auth-sessions` store (30-day TTL, sliding renewal — `GET /api/auth/me` re-issues the cookie after renewal; `renewedSession()`). Multi-account per browser via `th_accounts` cookie.
- **2FA:** TOTP (src/totp.js) + optional emailed codes + recovery codes; `mfaMethods(user)`, `checkSecondFactor` (throws 401 `MFA_REQUIRED` with `methods` so the UI can ask which method), enforced server-side by `can()`/`requirePerm` via `needs2fa()`.
- **Email verification & reset:** Firebase issues the one-time oobCode links (`firebase.emailLink('verify'|'reset', email, continueUrl)`) but Tree Host sends its *own branded* email via Resend (`POST /api/auth/email-link`, public). Without the service account or Resend, the client falls back to Firebase's plain emails (`{ fallback: true }`). Answers are deliberately identical whether or not the email exists (no account enumeration).
- **Pitfall (fixed by the staff-console-email-verified PR):** `enableTwoFactor` used to be defined **twice** in `src/auth.js` (L386 and L399 — identical bodies, the second silently shadowing the first). It now has a single definition; the duplication is guarded against by a source-level regression test in `test/people-verified.test.js`.
- **Rate limiting:** in-memory `attempts` map, 15-min windows: signup 10/15m, login 5 fails/15m per IP *and* per account, Firebase login separate `fb:`/`fb2fa:` keys. Resets on restart.
- **Moderation hooks:** restricted accounts (suspended/banned) can still sign in to see why and appeal (`restriction` on the user, 403 `RESTRICTED` on API calls); `linkDevice` propagates sanctions across accounts linked by the same browser.

## Cross-cutting concerns

- **Settings/env:** all config is `TREEHOST_*` env vars (legacy `MCPT_*` accepted via `env()` helper); template in `test-site.env.example` and `deploy/tree-host.env.example`. Never commit real env files.
- **Staging vs production:** `STAGING` blocks server creation/purchase with 403 `STAGING`; toggleable at runtime by the Owner (Staff Console → Settings → Site mode), seeded from `TREEHOST_STAGING`.
- **Regional blocks:** OFAC countries via Cloudflare `CF-IPCountry` (only when `TREEHOST_TRUST_CLOUDFLARE=1`); separate checkout-only block list.
- **Internal service names are secret-ish:** `publicMessage()` scrubs firebase/docker/stripe/resend/paths from error text unless the user has `system.view`.

## Pitfalls / gotchas

- **No CLAUDE.md/AGENTS.md exists** — `docs/ARCHITECTURE.md` and `CONTRIBUTING.md` are the human-written docs of record.
- **Zero npm deps is a hard rule.** No Express, no test frameworks beyond `node:test`, no Firebase SDK server-side. JWT verification, RTDB access, OAuth, Stripe, email are all hand-rolled — preserve that.
- **Duplicate `enableTwoFactor` in src/auth.js (L386 + L399)** — fixed: one definition remains, with a source-level regression test in `test/people-verified.test.js`.
- **RTDB drops empty arrays/objects** — `store.js`, `rbac.js` (`_roles`, `_known`, `_rev` bookkeeping) and `auth.js` all carry workaround logic; never assume a saved collection has `[]` where it had `[]`.
- **Script order in dashboard.html matters** and the `esc`/`$`/`$$` helpers are defined with `typeof` guards in `public/app.js` only — the duplicate guard blocks in `public/console.js` were removed by the staff-console-email-verified PR (also guarded by a regression test in `test/people-verified.test.js`).
- **e2e tests need a fresh server each run** (first account = Owner) and their own `TREEHOST_DATA`; they self-skip when the expected server isn't there — don't "fix" a SKIP as a failure.
- **server.js is ~4800 lines** with all 213 routes in one file; find things by `grep -n "route('" src/server.js`. Routes are order-sensitive.
- **Session-renewal subtlety:** cookies are re-issued only via `GET /api/auth/me` (`renewedSession`), at most once per hour, and a failed session save never logs anyone out — don't add aggressive session writes.
- **`passwordAuthOnly()`** means adding username/password flows that work when Firebase is on requires a deliberate decision, not just a new route.
