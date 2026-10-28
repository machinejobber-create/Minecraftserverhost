# Scaling Tree Host

Where Tree Host runs out of room as it grows, what has been fixed, and the plan for what comes next.

## The short version

| Limit | When it bites | Status |
|---|---|---|
| **RAM on the one game machine** | ~15–30 paying customers (one OVH RISE-S: 64 GB, ~57 GB sellable) | **Next big project: multi-node** (below). Billing already stops selling at capacity, so nothing breaks; sales just pause. |
| Whole-collection database writes | Thousands of accounts | Fixed: only changes are sent |
| Console output sent to every dashboard | Hundreds of servers + several staff tabs | Fixed: each tab gets only the console it shows |
| Saves that never happen on a busy host | Any steady activity | Fixed |
| Static files re-downloaded on every visit | Traffic growth | Fixed: ETag/304, streamed video |
| One web process | Tens of thousands of customers | Fine for a long time (see below) |

## What was fixed (October 2026)

**Database writes send only what changed** (`src/store.js`). Every save used to upload the whole collection to
Firebase: with 5,000 accounts that was ~1.3 MB per login, logout or settings change. The store now remembers what
the database holds and sends one multi-path update with just the changed entries (one level deep, so one account
in the `users` list is one `users/42` path). Measured with 5,000 accounts and 8,000 sessions:

| Change | Before | After |
|---|---|---|
| One account edits a setting | 1,291 KB | 0.3 KB |
| One session renewed / new login / logout | 1,342 KB | 0.1 KB |
| Save with nothing changed | 1,342 KB | nothing sent |

The local backup copy is still the whole collection (compact JSON, built from the same pieces, so the data is
serialized once). The first save after a start, and collections with keys a database path can't hold, are still
written whole. `test/store-diff.test.js` checks that the updates always leave the database exactly as a full write
would, including deletions, emptied lists and values changing type.

**The activity log is stored by event id** (`src/activity.js`). It was a list capped at 1,000 events: once full,
every new event shifted every index, so the whole list was resent. Keyed by id, a new event is one small update.
Older saves (lists) still load.

**Console lines go only where they are shown** (`/api/events` in `src/server.js`). Every 100 ms, every server's
console output went to every connected dashboard that could see that server, and staff can see all of them, so
each staff tab received every customer's console and threw almost all of it away. Each live connection now gets
an id (`hello` event) and the dashboard says which console it shows (`POST /api/events/watch`). A connection
that never says (an older dashboard open during a deploy) keeps getting everything, as before.

**Saves on a busy host** (`instances.json`, activity, player lists, staff notices). These saved on a debounce:
every change pushed the write back, so on a host where something changes more often than the delay they would
never save, and a crash would lose everything since the last quiet moment. They now save within the delay of the
first change. `instances.json` writes are also queued so two never overlap.

**Static files** (`serveAsset` in `src/server.js`). Scripts, styles, images and fonts carry an ETag: a repeat
visit is a 304 instead of the whole file (`app.js` + `team.js` are ~350 KB per dashboard load). Video and audio
stream from disk with Range support: no copy in memory per viewer, seeking works, and Safari plays MP4. Pages
(`.html`) are unchanged (they get per-request SEO and CSP). Compression is done by Caddy (`encode gzip`).

## How far one web process goes

The website, API and dashboard are one Node.js process holding accounts and servers in memory. That is fine well
into the thousands of customers: requests are small, sessions are in memory, and the expensive work (Minecraft)
runs in containers, not in this process. Things to watch as it grows:

- **Startup loads every collection** from Firebase. Fine to ~100k accounts; beyond that, load on demand.
- **Firebase Realtime Database** limits: ~1,000 writes/second and 200k concurrent connections per database.
  With change-only writes, Tree Host is far below both.
- **The 30-second staff-plugin sync** visits every server (cheap: file hashes are cached by size and mtime).

The process is not the bottleneck; the game machine's RAM is.

## Next: multi-node (running customer servers on more than one machine)

Today every Minecraft server is a Docker container on the same machine as the website. Multi-node keeps one
**control plane** (the website, API, billing, accounts: this process, as now) and adds **game nodes**: more
machines that only run Minecraft containers.

### Phase 1: nodes and placement (control plane only)
- A `nodes` collection: id, address, total/sellable RAM, region, status, agent token.
- Capacity becomes per node; billing's `capacityMb()` is the sum; sold-out means every node is full.
- New servers are placed on the node with the most free sellable RAM (`inst.cfg.node`). Existing servers belong
  to the `local` node, so nothing changes until a second node exists.
- Staff Console: a Nodes page (add a node, its token, RAM used, servers on it, drain it).

### Phase 2: the node agent
A small Node.js program on each game machine (no npm dependencies, like Tree Host) that does what
`src/instances.js` and `src/docker.js` do locally today:
- start/stop/kill containers with the same isolation (`docker.js` arguments move into a shared module),
- stream console output and status to the control plane over one authenticated, outbound HTTPS/WebSocket
  connection (game nodes need no inbound port except Minecraft's),
- file manager, plugin installs, backups and world uploads as authenticated requests,
- report RAM/disk/CPU so placement and the status page see real numbers.

The control plane talks to an `Instance` the same way whether it is local or remote: a `RemoteInstance` with the
same methods, backed by the agent. That keeps `server.js` almost unchanged.

### Phase 3: moving servers between nodes
Stop, copy the server folder (rsync over the agent connection), start on the new node, update its join address.
Needed to drain a machine for maintenance or rebalance.

### Phase 4: more than one control plane (much later)
Only needed for very high traffic or zero-downtime deploys: sessions and live events would move to shared
storage (Redis or the Realtime Database), and a load balancer would sit in front. Not needed for a long time.

### A business lever before buying machine #2
Capacity counts RAM **sold**, but sleeping servers use none. Counting only RAM that is awake (with a safety
margin, and a check that wakes can always be served) would let one machine hold more customers. That is a policy
decision with a risk (everyone waking at once), so it is not done automatically.
