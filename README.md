# 🌳 Tree Host

Minecraft server hosting, built from scratch. Customers sign up at **[treehost.online](https://treehost.online)**,
pick a monthly plan, and get their own Minecraft server on any type and version in about a minute.

**Status: pre-launch.** The website, dashboard, billing and server isolation are built and work end to end; we're
getting our first production server. Follow along on [YouTube](https://www.youtube.com/@TreeHost) and
[Discord](https://discord.gg/a37pbwajKd).

## 🤝 Join the team

Tree Host is a small project looking for people who want to build a hosting company with us. Useful skills:

| Role | What you'd work on |
|---|---|
| **Backend (Node.js)** | API, server management, billing, Docker isolation, security ([`src/`](src)) |
| **Frontend (HTML/CSS/JS)** | Website and dashboard, no framework ([`public/`](public)) |
| **Linux / DevOps** | Install scripts, monitoring, backups, security ([`deploy/`](deploy)) |
| **Discord bot (discord.js)** | Tickets, verification, notifications ([`discord-bot/`](discord-bot)) |
| **Content** | YouTube videos, Shorts, thumbnails, devlogs |
| **Community & support** | Moderating the Discord, helping customers |

**How to join:** hop into the [Discord](https://discord.gg/a37pbwajKd), open a ticket in **#get-help** and tell us what
you'd like to do. Team members get invited to this (private) GitHub repo. Developers: read [CONTRIBUTING.md](CONTRIBUTING.md) and look at the
[roadmap](docs/ROADMAP.md) for good first tasks.

## Quick start (development)

You need [Node.js](https://nodejs.org) 20+. The main app has **no npm dependencies**: nothing to install.

```bash
git clone <this repo> tree-host && cd tree-host
TREEHOST_PUBLIC_URL=http://localhost:8766 BILLING_DEMO=1 node src/server.js
```

Open http://localhost:8766: that's the full hosted site with fake payments. The first account you create becomes the
admin. On Windows, just double-click **`Start.bat`** (installs Node.js if needed, keeps its data in `test-site-data/`,
signs in with Firebase, and works with or without Docker Desktop). For Stripe test payments, copy
[`test-site.env.example`](test-site.env.example) to `test-site.env` (never committed) and add your **test** keys.

**Testing different roles locally:** Set `TREEHOST_DEFAULT_ROLE=owner|admin|developer|security|staff|youtuber|streamer|tiktoker|creator|customer` in
`test-site.env` to create new accounts with that role (useful for testing staff features without setting up admin emails).
You can also change your role at any time by opening the **Players** tab on a server and using the "Set your role" card
(only visible on localhost for local testing).

**Testing in-game staff features with Start-Local.bat:** When running in local mode (no accounts), open the **Players** tab
to manage the staff list (`plugins/TreeHostStaff/staff.txt`). Add players as Owner, Admin, Developer, Security, or Support
to test in-game badges, join announcements, and other staff features.

**Simulating roles in local mode (Start-Local.bat):** A role selector in the sidebar lets you simulate different roles
(Owner, Admin, Developer, Security, Support, YouTuber, Streamer, TikToker, Creator, Customer) to test UI permissions and features without needing
accounts. This affects what buttons and options are shown in the dashboard.

- `node src/server.js` without settings runs **personal mode** (http://localhost:8765, no accounts).
- Real Minecraft servers need Java (downloaded automatically) and, for isolation, Docker
  (`TREEHOST_ISOLATION=docker` on Windows/macOS with Docker Desktop running; on Linux it's on by default).
- `npm run check` syntax-checks every JavaScript file; `npm run test:unit` runs the unit tests; `npm run test:people`
  runs the staff-console e2e (needs a local demo server); `npm run test:people-browser` drives the real UI.

How the code fits together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

CI runs `npm run test:unit` and the HTTP e2e suites on every push and pull request. Each e2e job starts a fresh
local demo; billing is simulated and email tests use local stubs, with no service credentials needed. The suites
cover RBAC, growth, creators, people, sessions, share pages, MFA and broadcast emails (enabled and disabled).
To reproduce a job on Linux with `ss` installed, run `bash tools/ci-e2e.sh <suite>` (for example, `growth`).
Browser suites and the real-Minecraft probes explicitly marked "not run in CI" remain separate manual checks.

Dashboard phone checks: run `npm run test:dashboard-mobile` with `TREEHOST_PLAYWRIGHT_PATH` pointing to an
external Playwright installation and `TREEHOST_CHROMIUM` to its Chromium/Chrome executable. It starts its own local
demo with temporary data and checks every server tab at 320, 375, 667, 768 and 1280 px as a customer and staff.
It covers breadcrumb navigation, Copy buttons, touch controls and console/chat overlap while scrolling.
Set `TREEHOST_MOBILE_SCREENSHOTS` to save screenshots. Without browser tooling it skips; no main-app packages are added.

## What's in this repo

| Path | What it is |
|---|---|
| [`src/`](src) | The Tree Host server: HTTP API, accounts, billing, Minecraft server management |
| [`public/`](public) | Website, customer dashboard, and the Help guides ([`public/docs/`](public/docs)) |
| [`deploy/`](deploy) | Production installer, updater, health check, nightly backups, systemd units, Caddy config |
| [`discord-bot/`](discord-bot) | Bot that builds and runs the Tree Host Discord (its own README) |
| [`docs/`](docs) | Developer docs: architecture and roadmap |
| [`minecraft-plugin/`](minecraft-plugin) | The TreeHostStaff server plugin: in-game badges, glow, staff tools ([its build](minecraft-plugin/build.js)) |
| [`test/`](test) | Unit tests (`node --test`), zero-dependency HTTP e2e, Playwright browser suites |
| [`tools/`](tools) | Helper scripts (Node.js installer, stream deck, staging build) |

## Features

- **Every server type and version:** Paper, Purpur, Folia, Spigot, CraftBukkit, Vanilla, Fabric, Forge, NeoForge, Velocity, Waterfall,
  BungeeCord. The right Java version is picked automatically.
- **Accounts:** Firebase Authentication (email/password and Google, verification and reset emails), Customer / Support /
  Admin roles. Accounts, plans, subscriptions and activity are stored in the Firebase Realtime Database.
- **Billing:** monthly plans by memory/CPU/disk through Stripe Checkout and the Stripe customer portal, a 3-day grace
  period for failed payments, automatic suspension and cleanup, free plans for giveaways, capacity limits ("sold out").
- **Isolation:** one Docker container per server with memory, CPU and process limits, a read-only system, no Linux
  capabilities, a private network, and protection against symlink tricks.
- **Dashboard:** live console, plugin manager and Modrinth plugin browser, file editor, game settings, backups (manual
  and scheduled) with restore, auto-restart after crashes, memory and disk usage.
- **Developers:** upload plugins straight from Gradle/Maven with personal API tokens.
- **Staff Console (`/admin`) with role-based access:** Owner, Admin, Developer, Security and Support roles made of
  permissions (editable by the Owner, stored in Firebase), an overview with a growth funnel, every server, people with
  email-verification badges, billing, plans, promo codes, a blog editor, an audit log, a **Security dashboard** (risk
  checks, brute-force monitoring, attacker IP blocking) and system info. See [Roles & permissions](staff-docs/roles.md).
- **Customer protection:** an external enforcement request review process, account-linked customer appeals, restricted disclosure records, legal-hold-aware retention, a public transparency report, and a site-wide announcement ([policy](/customer-protection), [staff playbook](staff-docs/external-enforcement-playbook.md)).
- **Trust built in:** a public [status page](public/status.html) with 90-day uptime history, support response times on
  the support page, and a pre-launch buyer-protection promise (100% automatic refund if the project doesn't launch)
  shown at checkout and recorded with every purchase.
- **In-game staff identity:** the TreeHostStaff plugin gives staff a badge above their head, a glow (Security blue,
  Owner gold — the owner chooses who sees it), in-game staff chat, vanish, and creator perks for YouTubers
  (**TH | YOUTUBER** badge with a toggleable join announcement).

## Deploy (production)

On a fresh Ubuntu 22.04/24.04 server, with `treehost.online`, `www` and `play` pointing at its IP:

```bash
git clone <this repo> /opt/tree-host
sudo bash /opt/tree-host/deploy/install.sh
```

Settings live in `/etc/tree-host.env` (template: [deploy/tree-host.env.example](deploy/tree-host.env.example)).
Full steps: [Running Tree Host](staff-docs/hosting-guide.md).

| Command (on the server) | What it does |
|---|---|
| `sudo bash /opt/tree-host/deploy/doctor.sh` | Health check: services, settings, DNS, HTTPS, firewall, disk, backups |
| `sudo bash /opt/tree-host/deploy/update.sh` | Pull the newest code and restart (servers stop cleanly) |
| `sudo bash /opt/tree-host/deploy/deploy-key.sh` | One time: lets the server pull from the private GitHub repo |
| `sudo systemctl start tree-host-backup` | Back up now (also runs every night) |
| `journalctl -u tree-host -f` | Live log |

## Guides

Also on the website under **Help**.

| Guide | For |
|---|---|
| [Getting started](public/docs/getting-started.md) | Customers: sign up, pick a plan, create and join a server |
| [Your server](public/docs/servers.md) | Customers: console, plugins, backups, files, settings |
| [Billing](public/docs/billing.md) | Customers: plans, cards, canceling, failed payments |
| [Troubleshooting](public/docs/troubleshooting.md) | Common problems and fixes |

**Staff-only guides** live in [staff-docs/](staff-docs/) (never in `public/`). Staff read them at `/staff-docs`, behind a
staff sign-in:

| Guide | For |
|---|---|
| [Support playbook](staff-docs/support-playbook.md) | Support staff: inboxes, checking who you're talking to, common fixes, escalation |
| [Roles & permissions](staff-docs/roles.md) | All staff: what customers, support staff and admins can do |
| [External enforcement requests](staff-docs/external-enforcement-playbook.md) | Security staff: intake, authority review, customer notice, disclosure, appeals and escalation |
| [Running Tree Host](staff-docs/hosting-guide.md) | Developers and admins (needs *See system info*): rent a server, DNS, install, Stripe, email, go-live checklist |

## License

This is a **private repository**. The Tree Host code is proprietary (all rights reserved): please don't share or
reuse it outside the team.

## Security

- Never commit `data/`, `.env` files, `/etc/tree-host.env` or Firebase service account keys: they hold accounts,
  worlds and payment keys. They're all in `.gitignore`.
- Keep Docker isolation on for any server open to the public.
- Found a security problem? Please **don't** open a public issue: open a private ticket in the Discord instead.
- The Terms of Service and Privacy Policy are templates: have them reviewed for your country before launch.
