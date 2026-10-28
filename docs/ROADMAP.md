# Roadmap

Updated November 1, 2026. The public copy is `public/docs/roadmap.md` (same content, without links to staff docs);
change both together.

## 🚀 Launch (now)

- [ ] Raise the $2,000 launch fund
- [ ] Rent the first server (OVH RISE-S) and run `deploy/install.sh` ([hosting guide](../staff-docs/hosting-guide.md))
- [ ] Point `treehost.online`, `www` and `play` at it; `deploy/doctor.sh` all green
- [ ] Firebase service account key, Stripe live keys + webhook, Resend email
- [ ] Register the DMCA agent with the U.S. Copyright Office and set `TREEHOST_DMCA_AGENT` and the mailing address
- [ ] Have the Terms and Privacy pages reviewed
- [ ] Make one small real contribution and check it reaches the supporters wall
- [ ] Time a new server from "create" to "running" on the real machine, then put a real number on the site
- [ ] Turn staging off (Staff Console → Settings → Site mode)
- [ ] First paying customer 🎉

## ✅ Done (November 2026)

- **Discord `/stats`:** approximate members, open tickets, publicly listed servers online (excluding the demo),
  and the website's launch-fund total and goal. Automatic status posts remain planned.
- **CI:** unit tests and isolated HTTP end-to-end suites run on every push and pull request. Real-Minecraft and
  browser probes stay separate manual checks.

## ✅ Done (October 2026)

- **Demo server before launch:** visitors can start, stop and run commands on the shared demo while the site is in staging.
- **Creator program:** referral links and tiers, creators linked to their own account, payout accounts (PayPal, Stripe,
  IBAN, Buy Me a Coffee, Ko-fi, Cash App, Venmo, gift cards) with "payout due" notices for staff.
- **Supporters wall:** contributions and Founding Lifetime buyers, plus a staff form for payments made through the Stripe link.
- **Sleep when empty and crash restarts** are on by default for new servers.
- **Scaling the control plane:** database writes send only what changed, console output goes only to the tab showing it,
  saves can't be starved on a busy host, static files are cached. See [SCALING.md](SCALING.md).
- **Staff plugin:** custom resource-pack menus, nicknames everywhere, adaptive security, hidden staff chat.
- **Server templates:** SMP with essentials, minigames, Fabric, creative.
- **Public status page** (`/status`) with 90-day uptime history and incidents.
- **Bedrock players:** Geyser + Floodgate set up for you on Java servers.
- **Per-server Discord webhooks.**
- **Security dashboard:** risk checks, brute-force monitoring, attacker IP blocking with auto-block.
- **Blog** (`/blog`) with structured data and llms.txt.
- **Website truth pass:** every claim checked against the code; repeat-infringer strikes counted; records deleted on the
  schedule the Privacy Policy states.

## 🌱 Good first tasks

Small, self-contained, and a nice way to learn the codebase.

- **Fix a known test failure:** `TASK-006-002/003` in `test/people-verified.test.js`.
- **Dashboard:** the support-chat bubble covers the console's Send button.
- **Website:** an accessibility pass (contrast, focus outlines, alt text) and mobile polish on the dashboard.
- **Help center:** a guide for popular setups (e.g. "Fabric + mods", "Velocity network").

## 🧱 Bigger features

- **Multi-node:** run customer servers on more than one machine when the first is full. Plan and phases:
  [SCALING.md](SCALING.md).
- **Automatic creator payouts** through Stripe Connect (payouts are flagged as due and sent by hand today).
- **Count only awake servers toward capacity:** fits more customers on one machine; a business decision first
  (the risk is everyone waking at once).
- **Status in Discord:** post the status page's health to the Discord `#status` channel.
- **Link Discord ↔ Tree Host accounts:** customers get the Customer role automatically.
- **Split `src/instances.js`** (2,200 lines) into smaller modules: files, plugins, process/container, ports.

Want one of these? Say so in the Discord (or open an issue) so we can avoid double work.
