# Infrastructure management (Systems Administrator)

Staff Console → **Infrastructure** gives the sysadmin role a real view of the machines Tree Host
runs on: the website process itself, the Windows PC that hosts the Minecraft Docker containers
today, Cloudflare DNS, and a maintenance/change log. Everything shown comes from live probes or
the host agent — nothing is a placeholder.

## Pieces

| Piece | File | What it does |
|---|---|---|
| Host registry + action queue + maintenance log | `src/infra.js` | Stores hosts, latest metric snapshots, queued agent actions and maintenance entries in the `infra` RTDB document. |
| Staff + agent routes | `src/server.js` (`/api/agent/*`, `/api/admin/infra/*`) | Agent endpoints authenticate with a bearer token; staff endpoints use the normal session + `infra.*` permissions and are audited. |
| Windows host agent | `agent/host-agent.js` | Zero-dependency Node script: reports CPU/RAM/disk/Docker every 30 s, polls for queued actions. |
| Console UI | `public/infra-admin.js` | Overview, Hosts & containers, DNS, Firewall, Maintenance tabs. |
| DNS zone API | `src/cloudflare-dns.js` | Generic zone record list/create/update/delete plus Cloudflare custom firewall rules (WAF), on top of the existing tester-record code. |

## Roles & permissions (`src/rbac.js`)

- **`sysadmin`** (Systems Administrator): `console.access`, `hours.log`, `infra.view`,
  `infra.dns.manage`, `infra.firewall.manage`, `infra.containers.manage`, `infra.hosts.manage`,
  `infra.maintenance.manage`, `system.view`, `audit.view`. No billing, no user management, no settings, no roles.
- **`sysadmin-trial`** (Systems Administrator (trial)): `console.access`, `hours.log`,
  `infra.view`, `system.view` — read-only. Promote by editing the member's role to `sysadmin`.

Granular permissions (assignable to custom roles too):

- `infra.view` — read the whole Infrastructure section.
- `infra.dns.manage` — create/edit/delete Cloudflare DNS records (audited).
- `infra.firewall.manage` — create/edit/delete Cloudflare custom firewall rules (audited).
- `infra.containers.manage` — queue a container restart on a host (audited).
- `infra.hosts.manage` — register/revoke host agents (audited).
- `infra.maintenance.manage` — write to the maintenance log (audited).

## Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | website | Already used by tester DNS. Enables the DNS tab (**Zone → DNS → Edit**) and the Firewall tab (**Zone → Firewall Services → Edit**) on the zones you manage. Status is checked live; errors are shown scrubbed. |
| `TREEHOST_AGENT_TOKEN` | website | Optional. Pre-registers the host id `primary` so the first agent needs no console step. Only its SHA-256 is compared — set a long random value. |
| `TREEHOST_AGENT_URL` | host PC | Base URL of the Tree Host site the agent reports to, e.g. `https://treehost.online`. |
| `TREEHOST_AGENT_TOKEN` | host PC | The agent token (from `TREEHOST_AGENT_TOKEN` on the site, or the one-time token shown when registering a host in the console). |
| `TREEHOST_AGENT_INTERVAL` | host PC | Optional heartbeat seconds (default 30). |

## Installing the Windows agent

1. Copy `agent/host-agent.js` to the PC (any folder, e.g. `C:\treehost-agent\`).
2. Requires Node.js on PATH.
3. Set the two env vars above (or edit the defaults at the top of the file for a quick test).
4. Run `node host-agent.js` — it logs one line per heartbeat. For always-on, wrap it in Task
   Scheduler or NSSM; there is intentionally no installer yet.

What it reports: hostname/OS/uptime, CPU % + load, memory, disk free space, `docker ps`-style
container list (name, state, health, CPU/mem %, published ports), the Tree Host git commit/dirty
flag when run next to a checkout, and agent version. It never runs commands from the server —
it only *pulls* a queue of whitelisted ops.

## What staff can do from the console

- **Overview**: website uptime/memory/Node version, live service checks (same probes as the
  public status page), open incidents, host online/offline, last backup event, recent actions and
  maintenance entries.
- **Hosts**: register hosts (token shown once), revoke agents, view the latest metrics snapshot,
  list containers with state/health/resources/ports, queue `container.restart` for a named
  container (agent picks it up within one heartbeat interval, ~30 s).
- **DNS**: pick a Cloudflare zone, list records (type/name/content/proxy/TTL/comment), add/edit/
  delete with confirmation. MX/SRV/CAA get structured fields; everything else is content-based.
  Proxy toggle is offered but forced off for record types that can't be proxied.
- **Firewall**: pick a Cloudflare zone, list custom WAF rules in evaluation order, add/edit/delete
  with description, Cloudflare expression, action (block / managed_challenge / js_challenge /
  challenge / log / skip) and on-off toggle. Cloudflare only accepts whole-ruleset writes, so each
  change reads the entrypoint ruleset, edits the array and PUTs it back; every write is audited.
  Expressions are passed through to Cloudflare — it is the authority on rule syntax.
- **Maintenance**: log completed work, planned notices and incidents with timestamps and author.

## Security notes & current limits

- Agent tokens are stored as SHA-256 hashes; the plaintext is shown exactly once at registration.
- Agents can only push heartbeats and pull/finish a queue containing `container.restart <name>`.
  The name is validated (`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$`) on both sides. No shell, no
  arbitrary docker commands, no RDP/PowerShell exposure.
- All staff writes are audited (`audit` entries in the activity feed / Audit log section).
- DNS writes require `infra.dns.manage`; deletes ask for confirmation in the UI but are not
  separately approval-gated — trial admins can't reach them at all.
- Container restart affects live players; the UI warns, but there is no per-action owner
  approval step yet.
- "Software/dependency updates" and "SSL certificate monitoring" are covered indirectly:
  the agent reports the git commit + dirty flag, `npm outdated` isn't automated yet, and SSL
  expiry is visible via the service checks/Caddy rather than a dedicated monitor.
- Propagation checking is not implemented; DNS changes are live at Cloudflare immediately and
  the UI says so.
- Multiple hosts are supported by the data model (`hosts` is a map, actions/snapshots are keyed
  by host id) — adding a VPS later means installing the same agent with a new token.
