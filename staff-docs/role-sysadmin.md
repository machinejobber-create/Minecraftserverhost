# Systems Administrator: your guide

You keep Tree Host's machines and network running: the website process, the Windows PC that hosts
the Minecraft servers today (Docker containers), DNS in Cloudflare, and the record of what changed
and when. Read [Start here: onboarding](/staff-docs?doc=onboarding) first.

Everything you see lives in **Staff Console → Infrastructure**. If a tile says a host is offline or
a check is failing, that is real data from a real probe — not a placeholder. When something isn't
reported (no agent installed yet, Cloudflare token unset), the page says so instead of guessing.

---

## The four tabs

### Overview

The health of the whole platform at a glance: website uptime and memory, the live service checks
(sign-in, billing, email, website — the same ones the public status page uses), open incidents,
whether each registered host is online, the last backup event, and the recent action/maintenance
lists. Start every shift here.

### Hosts & containers

- **Registered hosts** — the machines agents report from. Today that is the Windows PC; the model
  is built so a VPS or dedicated server later is just another row and another agent install.
- **Metrics** — click a host for its latest snapshot: CPU, memory, disks, uptime, Docker engine
  version, and every container with state, health, CPU/memory % and published ports. A snapshot
  older than ~90 seconds is marked stale and the host shows offline.
- **Restart** — queues `docker restart <name>` for one container. The agent picks it up within
  about 30 seconds and reports the result back. **This disconnects every player on that server** —
  check the server isn't mid-event before you press it, and it is audited with your name on it.

### DNS

Cloudflare zone records for the domains Tree Host manages: list, add, edit, delete. Changes go
live at Cloudflare immediately — there is no staging step, and deletes ask for confirmation but no
second approver. MX, SRV and CAA records get structured fields; everything else is a name +
content pair. The proxy (orange cloud) toggle only appears where Cloudflare allows it — Minecraft
records must stay DNS-only.

If the tab says Cloudflare isn't configured, `CLOUDFLARE_API_TOKEN` isn't set on that site — tell
the Owner, don't work around it.

### Maintenance

The infrastructure change log: completed work, planned notices, incidents. Log what you did
("Windows updates + Docker restart", " bumped Caddy, renewed certs") with kind, title and notes.
This is the audit trail for infrastructure — an empty log makes the audit log lie by omission.

## The host agent

`agent/host-agent.js` in the repository is a zero-dependency Node script that runs on the Windows
PC. It reports metrics every 30 s and only ever *pulls* work — it cannot be told to run anything
except a container restart the backend queued. No shell, no remote desktop, no arbitrary commands.

Setup, once per host:

1. Owner registers the host in **Hosts → Add host** (or set `TREEHOST_AGENT_TOKEN` on the site to
   pre-register `primary`). The token is shown **once** — copy it somewhere safe immediately.
2. On the PC: `set TREEHOST_AGENT_URL=https://<site>` and `set TREEHOST_AGENT_TOKEN=<token>`, then
   `node agent/host-agent.js`. Keep it running (Task Scheduler or NSSM).
3. The host shows online within a minute and metrics appear under **Metrics**.

Full details — env vars, Docker requirements, limitations — are in `docs/INFRA.md` in the repo.

## Rules that apply to you specifically

- **Tokens are secrets.** An agent token in a screenshot, a chat message or a ticket is a compromised
  host. If one leaks, revoke the host and re-register — revoking kills it instantly.
- **DNS is production.** A bad record takes a domain down for everyone. Read the record back after
  you save it; when in doubt, don't touch records you don't understand (mail, verification TXT
  records especially).
- **Restarts have players on the other end.** Prefer restarting when the server is empty or quiet;
  the audit log records every queue, so "the agent did it" is never an answer.
- **You cannot see customer data, billing or accounts.** That's deliberate — infrastructure access
  without customer access is the whole point of the role. If a task needs both, hand it to an Admin.
- **Trial members watch only.** If your role says trial, every manage button is hidden and the API
  refuses the call — that is the design, not a bug. Ask the Owner to promote you when the trial ends.
- **Everything is audited.** DNS changes, restarts, host registration/revocation and maintenance
  entries all land in the Audit log with your username and a timestamp.

## When something looks wrong

- Host offline but the PC is on → is the agent process running? Check its console/log.
- Docker shows "not available" → Docker Desktop isn't running or the agent can't reach the pipe.
- DNS tab errors → the Cloudflare token expired or lost Zone→DNS→Edit; the status line says which.
- A restart stays "pending" → the agent is offline or on an old version; check the host's last-seen.
