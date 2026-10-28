'use strict';
// Readable Minecraft addresses for tester servers: "server3.testers.treehost.online" in place of a
// playit hostname that nobody can read out over voice chat.
//
// This module ONLY manages DNS records. It deliberately does not know how to reach a Minecraft
// server, and it will not guess: every call that creates a record demands a real endpoint from the
// caller, and throws if it is missing or malformed. The proxy/tunnel work owns endpoints; this file
// owns names. That split is why there is no default target anywhere below.
//
// Records are always DNS-only (proxied: false). Cloudflare's proxy speaks HTTP, so a proxied record
// would break Minecraft outright rather than merely routing it oddly - orange cloud is not a
// performance choice here, it is a correctness one.
//
// Java and Bedrock are kept on separate names on purpose:
//
//   server3.testers.treehost.online            CNAME/A -> the Java TCP endpoint
//   _minecraft._tcp.server3.testers…           SRV     -> that endpoint's port, so players type no port
//   bedrock.server3.testers.treehost.online    CNAME/A -> the Bedrock UDP endpoint
//
// Bedrock clients ignore SRV records entirely, so a Bedrock player always needs host + port typed
// in. There is no record that can hide that, which is why the port belongs in the dashboard rather
// than in DNS. Keeping the two editions on different names also means a server can have Java
// routing without Bedrock, or the reverse, and that the two can sit on different tunnels - which
// they generally do, since a TCP and a UDP tunnel get different hostnames.
//
// The token comes from the CLOUDFLARE_API_TOKEN environment variable and is never logged. Every
// error message this module raises is passed through scrub() first, so a token cannot reach a log
// file by way of an exception string.

const API = 'https://api.cloudflare.com/client/v4';

// Records this module created carry a comment starting with this, which is how it tells its own
// records apart from everything else in the zone. Nothing without this tag is ever touched - that
// is the whole safety story for sharing a zone with production.
const TAG = 'treehost-tester';

// Names that must never be created, changed or deleted here, however the caller asks. The tester
// dashboard's own hostname is in this list because its HTTP traffic belongs to the Cloudflare
// tunnel; pointing a Minecraft record at it would break the dashboard.
// "direct" and "origin" are the dynamic-DNS names below, and "bedrock" prefixes every Bedrock
// record, so none of them may be handed out as a server label.
const PROTECTED = new Set(['', '@', 'www', 'demo', 'api', 'mail', 'sftp', 'testers', 'direct', 'origin', 'bedrock']);

// A Cloudflare tunnel hostname. A Minecraft record pointing at one can never work: that tunnel
// carries HTTP for the dashboard, not TCP for a game.
const TUNNEL_HOST = /\.cfargotunnel\.com$/i;

const TTL = 60; // low, because a tester server's endpoint changes when it is reset

/** A DNS label that is safe to put in front of the tester domain. */
const isLabel = (s) => typeof s === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s);

/**
 * An endpoint the caller claims is real. Either a hostname (playit, a proxy) or an IPv4 address,
 * plus the port players actually connect to. No defaults: see the note at the top of the file.
 */
function checkEndpoint(endpoint, what) {
  if (!endpoint || typeof endpoint !== 'object') {
    throw new Error(`${what}: no endpoint given. DNS records are only created once the proxy/tunnel routing provides a real address and port.`);
  }
  const host = String(endpoint.host || '').trim().toLowerCase().replace(/\.$/, '');
  const port = Number(endpoint.port);

  if (!host) throw new Error(`${what}: endpoint has no host.`);
  if (TUNNEL_HOST.test(host)) {
    throw new Error(`${what}: refusing to point a Minecraft record at the dashboard's HTTP tunnel (${host}). That tunnel carries HTTP, not game traffic.`);
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${what}: endpoint port must be 1-65535, got ${JSON.stringify(endpoint.port)}.`);
  }

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    if (ipv4.slice(1).some((o) => Number(o) > 255)) throw new Error(`${what}: "${host}" is not a valid IPv4 address.`);
    return { host, port, type: 'A' };
  }
  if (!/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host)) {
    throw new Error(`${what}: "${host}" is not a hostname or an IPv4 address.`);
  }
  return { host, port, type: 'CNAME' };
}

/**
 * Is this an address that can legitimately be published to the world?
 *
 * This is the guard that stops a LAN address reaching public DNS. An IP detection service that
 * misbehaves, a VPN that answers with its own private range, or a proxy returning a loopback value
 * would otherwise be written straight into a record where it is both useless and revealing.
 */
function isPublicIpv4(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip || '').trim());
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (m.slice(1).some((o) => Number(o) > 255)) return false;

  if (a === 10) return false; // RFC1918
  if (a === 192 && b === 168) return false; // RFC1918
  if (a === 172 && b >= 16 && b <= 31) return false; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT, RFC6598
  if (a === 127) return false; // loopback
  if (a === 169 && b === 254) return false; // link-local
  if (a === 0 || a >= 224) return false; // this-network, multicast, reserved
  return true;
}

// Independent sources, because a single service can be wrong, stale, or blocked by an ISP filter.
// Two have to agree before anything is written to DNS.
const IP_SOURCES = ['https://api.ipify.org', 'https://ifconfig.me/ip', 'https://icanhazip.com'];

class CloudflareDns {
  /**
   * @param token        the Cloudflare API token. Defaults to CLOUDFLARE_API_TOKEN.
   * @param zoneName     the zone the records live in, e.g. treehost.online
   * @param testerDomain the subdomain tester names hang off, e.g. testers.treehost.online
   * @param fetchImpl    injected for tests; the real fetch otherwise
   */
  constructor({
    token = process.env.CLOUDFLARE_API_TOKEN,
    zoneName = 'treehost.online',
    testerDomain = 'testers.treehost.online',
    log = () => {},
    fetchImpl = null,
  } = {}) {
    this.token = token ? String(token).trim() : '';
    this.zoneName = String(zoneName).trim().toLowerCase().replace(/\.$/, '');
    this.testerDomain = String(testerDomain).trim().toLowerCase().replace(/\.$/, '');
    this.log = log;
    this.fetch = fetchImpl || ((...a) => fetch(...a));
    this.zoneId = null;
    this.verified = false;
    this.ddnsTimer = null;

    // A tester name has to sit inside the zone, or this module would be editing someone else's
    // domain. Checked here rather than at call time so a misconfiguration fails at startup.
    if (this.testerDomain !== this.zoneName && !this.testerDomain.endsWith(`.${this.zoneName}`)) {
      throw new Error(`testerDomain ${this.testerDomain} is not inside zone ${this.zoneName}.`);
    }
  }

  /** DNS management is simply off when no token is configured. Everything else keeps working. */
  get enabled() {
    return !!this.token;
  }

  /** Removes the token from any string before it can reach a log or an exception. */
  scrub(text) {
    const s = String(text == null ? '' : text);
    return this.token ? s.split(this.token).join('<redacted>') : s;
  }

  async call(method, path, body) {
    if (!this.enabled) throw new Error('Cloudflare DNS is not configured (CLOUDFLARE_API_TOKEN is unset).');

    let res;
    try {
      res = await this.fetch(API + path, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
    } catch (e) {
      // A network-level failure can carry the request (and so the header) in its message.
      throw new Error(this.scrub(`Cloudflare API unreachable: ${e.message}`));
    }

    const j = await res.json().catch(() => null);

    if (!j || j.success !== true) {
      const errs = (j && j.errors) || [];
      const detail = errs.length
        ? errs.map((e) => `${e.code ? e.code + ' ' : ''}${e.message || ''}`.trim()).join('; ')
        : `HTTP ${res.status}`;
      throw new Error(this.scrub(`Cloudflare API: ${detail}`));
    }
    return j.result;
  }

  /**
   * Checks the token is live and that it can actually see the zone. Returns a short summary that
   * is safe to log - it never contains the token.
   */
  async verify() {
    const token = await this.call('GET', '/user/tokens/verify');
    if (token && token.status && token.status !== 'active') {
      throw new Error(`Cloudflare token is ${token.status}, not active.`);
    }

    const zones = await this.call('GET', `/zones?name=${encodeURIComponent(this.zoneName)}`);
    const zone = (zones || []).find((z) => String(z.name).toLowerCase() === this.zoneName);
    if (!zone) {
      throw new Error(`The token cannot see zone ${this.zoneName}. It needs Zone:DNS:Edit on that zone.`);
    }

    this.zoneId = zone.id;
    this.verified = true;
    return { zone: zone.name, zoneId: zone.id, tokenStatus: (token && token.status) || 'active' };
  }

  async zone() {
    if (!this.zoneId) await this.verify();
    return this.zoneId;
  }

  /** The full name for a tester label, with the protected-name guard applied. */
  nameFor(label, { bedrock = false, srv = false } = {}) {
    const l = String(label || '').trim().toLowerCase();
    if (!isLabel(l)) throw new Error(`"${label}" is not a usable subdomain label (a-z, 0-9 and dashes).`);
    if (PROTECTED.has(l)) throw new Error(`"${l}" is a reserved name and will not be managed here.`);

    let name = `${l}.${this.testerDomain}`;
    if (bedrock) name = `bedrock.${name}`;
    if (srv) name = `_minecraft._tcp.${name}`;
    return name;
  }

  /** Every record this module owns, newest first. Records without our tag are not returned. */
  async owned() {
    const zoneId = await this.zone();
    const out = [];
    for (let page = 1; page <= 20; page++) {
      const rows = await this.call('GET', `/zones/${zoneId}/dns_records?per_page=100&page=${page}`);
      const list = rows || [];
      for (const r of list) {
        if (String(r.comment || '').startsWith(TAG)) out.push(r);
      }
      if (list.length < 100) break;
    }
    return out;
  }

  /** Parses our own comment tag back into its parts. */
  static parseTag(comment) {
    const m = /^treehost-tester:([^:]*):([^:\s]*)/.exec(String(comment || ''));
    return m ? { serverId: m[1], role: m[2] } : null;
  }

  /**
   * Creates or corrects one record, and returns it. Existing records are updated in place rather
   * than deleted and recreated, so a tester's address never briefly stops resolving.
   */
  async put({ name, type, content, data, serverId, role }) {
    const zoneId = await this.zone();
    const comment = `${TAG}:${serverId}:${role}`;

    const found = await this.call('GET', `/zones/${zoneId}/dns_records?name=${encodeURIComponent(name)}`);
    const mine = (found || []).filter((r) => String(r.comment || '').startsWith(TAG));
    const foreign = (found || []).filter((r) => !String(r.comment || '').startsWith(TAG));

    // Something else in the zone already owns this name. Overwriting it could take out a
    // production record, so this stops instead.
    if (foreign.length) {
      throw new Error(`${name} already has a record this module does not own (${foreign[0].type}). Not touching it.`);
    }

    const body = { name, type, ttl: TTL, comment, proxied: false };
    if (data) delete body.proxied; // SRV records have no proxy flag at all
    if (content !== undefined) body.content = content;
    if (data) body.data = data;

    // Keep the first of ours and correct it; drop any accidental duplicates on the same name.
    const keep = mine.find((r) => r.type === type) || mine[0];

    for (const dup of mine) {
      if (keep && dup.id === keep.id) continue;
      await this.call('DELETE', `/zones/${zoneId}/dns_records/${dup.id}`);
    }

    if (keep) return this.call('PUT', `/zones/${zoneId}/dns_records/${keep.id}`, body);
    return this.call('POST', `/zones/${zoneId}/dns_records`, body);
  }

  /**
   * Java routing for one tester server: a host record plus the SRV record that lets a player type
   * the bare name with no port. Needs a real TCP endpoint.
   */
  async ensureJava(serverId, label, endpoint) {
    const e = checkEndpoint(endpoint, `Java routing for ${serverId}`);
    const name = this.nameFor(label);

    const host = await this.put({ name, type: e.type, content: e.host, serverId, role: 'java-host' });

    // SRV carries the port, so the player types only "server3.testers.treehost.online".
    const srv = await this.put({
      name: this.nameFor(label, { srv: true }),
      type: 'SRV',
      data: { priority: 0, weight: 0, port: e.port, target: e.host },
      serverId,
      role: 'java-srv',
    });

    this.log(`[dns] java ${name} -> ${e.host}:${e.port}`);
    return { address: name, port: e.port, records: [host, srv] };
  }

  /**
   * Bedrock routing for one tester server. A host record only: Bedrock clients ignore SRV, so the
   * port has to be shown to the player and typed into the client's "Port" box. Needs a real UDP
   * endpoint, which is usually a different tunnel from the Java one.
   */
  async ensureBedrock(serverId, label, endpoint) {
    const e = checkEndpoint(endpoint, `Bedrock routing for ${serverId}`);
    const name = this.nameFor(label, { bedrock: true });

    const host = await this.put({ name, type: e.type, content: e.host, serverId, role: 'bedrock-host' });

    this.log(`[dns] bedrock ${name} -> ${e.host}:${e.port}`);
    // The port is returned so the dashboard can display it; DNS cannot convey it to a Bedrock client.
    return { address: name, port: e.port, portMustBeTyped: true, records: [host] };
  }

  // ----- dynamic DNS: one record carries the home address, every tester name points at it -----
  //
  // A residential connection's address changes without warning, which would break every tester
  // address at once. So exactly ONE record holds it:
  //
  //   direct.testers.treehost.online        A     -> the current public address
  //   server3.testers.treehost.online       CNAME -> direct.testers.treehost.online
  //   _minecraft._tcp.server3.testers…      SRV   -> port, target direct.testers.treehost.online
  //   bedrock.server3.testers.treehost…     CNAME -> direct.testers.treehost.online
  //
  // When the address changes, one record is updated and every tester name follows. That also keeps
  // the address in a single place rather than copied across N records, which is the smaller
  // exposure and the far easier thing to retract.

  /** The single name that holds the current public address. */
  get originName() {
    return `direct.${this.testerDomain}`;
  }

  /**
   * The current public address, agreed by at least two independent sources. Returns null rather
   * than a guess when they disagree or are unreachable: a wrong address in DNS is worse than a
   * stale one, because a stale record still points somewhere that was once right.
   */
  async publicIp() {
    const seen = [];
    for (const url of IP_SOURCES) {
      try {
        const r = await this.fetch(url, { signal: AbortSignal.timeout(8000) });
        const text = (await r.text()).trim();
        if (isPublicIpv4(text)) seen.push(text);
      } catch {
        // an unreachable source is not an error; the others may still agree
      }
    }
    for (const ip of seen) {
      if (seen.filter((x) => x === ip).length >= 2) return ip;
    }
    return null;
  }

  /**
   * Points the origin record at an address. The address must be a real public one - a private or
   * CGNAT value is refused rather than published.
   */
  async ensureOrigin(ip) {
    if (!isPublicIpv4(ip)) {
      throw new Error(`refusing to publish "${ip}": it is not a public IPv4 address.`);
    }
    const rec = await this.put({
      name: this.originName,
      type: 'A',
      content: ip,
      serverId: 'origin',
      role: 'origin',
    });
    this.log(`[dns] origin ${this.originName} -> ${ip}`);
    return rec;
  }

  /**
   * Detects the current address and updates the origin record only when it has actually changed.
   * Safe to call on a timer: an unchanged address costs one read and no write.
   */
  async syncOrigin() {
    const ip = await this.publicIp();
    if (!ip) return { ok: false, reason: 'could not agree on a public address', changed: false };

    const zoneId = await this.zone();
    const found = await this.call('GET', `/zones/${zoneId}/dns_records?name=${encodeURIComponent(this.originName)}`);
    const mine = (found || []).find((r) => String(r.comment || '').startsWith(TAG));

    if (mine && mine.content === ip) return { ok: true, ip, changed: false };

    await this.ensureOrigin(ip);
    return { ok: true, ip, changed: true, previous: mine ? mine.content : null };
  }

  /**
   * Checks the address every interval and corrects the record when it moves. Returns a stop
   * function. The timer is unref'd so it never holds the process open by itself.
   */
  startDdns({ intervalMs = 5 * 60 * 1000, onChange = null } = {}) {
    if (this.ddnsTimer) return () => this.stopDdns();

    const tick = async () => {
      try {
        const r = await this.syncOrigin();
        if (r.changed) {
          this.log(`[dns] public address moved ${r.previous || '(none)'} -> ${r.ip}`);
          if (onChange) onChange(r);
        } else if (!r.ok) {
          this.log(`[dns] ddns: ${r.reason}`);
        }
      } catch (e) {
        this.log(`[dns] ddns: ${this.scrub(e.message)}`);
      }
    };

    this.ddnsTimer = setInterval(tick, intervalMs);
    if (this.ddnsTimer.unref) this.ddnsTimer.unref();
    tick();
    return () => this.stopDdns();
  }

  stopDdns() {
    if (this.ddnsTimer) clearInterval(this.ddnsTimer);
    this.ddnsTimer = null;
  }

  /** Every record belonging to one server, for when it is deleted or reset. */
  async remove(serverId) {
    const zoneId = await this.zone();
    const want = String(serverId);
    let gone = 0;
    for (const r of await this.owned()) {
      const tag = CloudflareDns.parseTag(r.comment);
      if (!tag || tag.serverId !== want) continue;
      await this.call('DELETE', `/zones/${zoneId}/dns_records/${r.id}`);
      gone++;
    }
    if (gone) this.log(`[dns] removed ${gone} record(s) for ${want}`);
    return gone;
  }

  /**
   * Picks a free label for a server, and is stable: asked twice for the same server it returns the
   * same label, so a reset does not move a tester's address. Labels already present in the zone are
   * skipped even when another server owns them, which is what stops two servers colliding.
   */
  async allocate(serverId, { prefix = 'server', max = 200 } = {}) {
    const want = String(serverId);
    const taken = new Map(); // label -> serverId
    for (const r of await this.owned()) {
      const tag = CloudflareDns.parseTag(r.comment);
      if (!tag) continue;
      const m = new RegExp(`^(?:bedrock\\.)?(?:_minecraft\\._tcp\\.)?([a-z0-9-]+)\\.${this.testerDomain.replace(/\./g, '\\.')}$`).exec(String(r.name).toLowerCase());
      if (m) taken.set(m[1], tag.serverId);
    }

    for (const [label, owner] of taken) {
      if (owner === want) return label; // already has one: keep it
    }
    for (let n = 1; n <= max; n++) {
      const label = `${prefix}${n}`;
      if (!taken.has(label) && !PROTECTED.has(label)) return label;
    }
    throw new Error(`No free ${prefix}N label under ${this.testerDomain} (checked 1-${max}).`);
  }

  /**
   * Deletes records for servers that no longer exist. Called after a reset sweep or on startup, so
   * a deleted tester server does not leave a name resolving to somebody else's port later.
   */
  async reconcile(activeServerIds) {
    const alive = new Set([...activeServerIds].map(String));
    const zoneId = await this.zone();
    let gone = 0;
    for (const r of await this.owned()) {
      const tag = CloudflareDns.parseTag(r.comment);
      if (!tag || alive.has(tag.serverId)) continue;
      // The origin record belongs to the machine, not to any one server, so it is never stale.
      // Without this it would be deleted on the first sweep, taking every tester name down with it.
      if (tag.role === 'origin' || tag.serverId === 'origin') continue;
      await this.call('DELETE', `/zones/${zoneId}/dns_records/${r.id}`);
      gone++;
    }
    if (gone) this.log(`[dns] cleaned up ${gone} stale record(s)`);
    return gone;
  }

  // ----- generic zone management (Staff Console → Infrastructure → DNS) -----
  //
  // The methods above only ever touch records carrying our tester tag. These reach ANY record in a
  // zone the token can see, which is what a systems administrator needs — and why every caller must
  // be behind the infra.dns.manage permission and write to the audit log. The token itself never
  // leaves this file; errors are scrubbed on the way out.

  /** Record types the dashboard may create or edit. Anything else is refused. */
  static MANAGE_TYPES = new Set(['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'SRV', 'CAA']);
  /** Types Cloudflare can proxy. Proxying anything else is meaningless (and breaks game traffic). */
  static PROXIABLE = new Set(['A', 'AAAA', 'CNAME']);

  /** Token status + whether it can see its configured zone. Cached briefly; never throws the token. */
  async apiStatus() {
    if (!this.enabled) return { enabled: false };
    try {
      const v = await this.verify();
      return { enabled: true, ok: true, zone: v.zone, zoneId: v.zoneId, tokenStatus: v.tokenStatus };
    } catch (e) {
      return { enabled: true, ok: false, error: this.scrub(e.message) };
    }
  }

  /** Every zone the token can see (for picking which domain to manage). */
  async listZones() {
    const zones = await this.call('GET', '/zones?per_page=50');
    return (zones || []).map((z) => ({ id: z.id, name: z.name, status: z.status }));
  }

  /** All DNS records in a zone, paginated. */
  async listRecords(zoneId) {
    const out = [];
    for (let page = 1; page <= 20; page++) {
      const rows = await this.call('GET', `/zones/${zoneId}/dns_records?per_page=100&page=${page}`);
      const list = rows || [];
      out.push(...list);
      if (list.length < 100) break;
    }
    return out;
  }

  /**
   * Validates and shapes a record for the Cloudflare API. `rec` comes from the dashboard:
   * { type, name, content, ttl?, proxied?, priority?, data? }. The name must live inside `zoneName`.
   */
  static recordBody(rec, zoneName) {
    const type = String(rec && rec.type || '').toUpperCase();
    if (!CloudflareDns.MANAGE_TYPES.has(type)) {
      throw new Error(`Record type "${type}" can't be managed here. Allowed: ${[...CloudflareDns.MANAGE_TYPES].join(', ')}.`);
    }
    const zone = String(zoneName || '').toLowerCase().replace(/\.$/, '');
    let name = String(rec.name || '').trim().toLowerCase().replace(/\.$/, '');
    if (!name || name === '@') name = zone;
    if (name !== zone && !name.endsWith(`.${zone}`)) {
      throw new Error(`"${rec.name}" is not inside ${zone}.`);
    }
    // Label sanity: no spaces, no empty labels, nothing that isn't a DNS name.
    if (!/^[a-z0-9_.*-]+(\.[a-z0-9_.*-]+)*$/.test(name) || name.includes('..')) {
      throw new Error(`"${rec.name}" is not a valid DNS name.`);
    }

    const ttl = rec.ttl === undefined || rec.ttl === 'auto' || rec.ttl === 1 ? 1 : Number(rec.ttl);
    if (!(ttl === 1 || (Number.isInteger(ttl) && ttl >= 60 && ttl <= 86400))) {
      throw new Error('TTL must be Auto or 60-86400 seconds.');
    }

    const body = { type, name, ttl };
    const proxied = type === 'CNAME' || CloudflareDns.PROXIABLE.has(type) ? !!rec.proxied : false;
    if (CloudflareDns.PROXIABLE.has(type)) body.proxied = proxied;

    if (type === 'MX') {
      const priority = Number(rec.priority);
      if (!Number.isInteger(priority) || priority < 0 || priority > 65535) throw new Error('MX records need a priority (0-65535).');
      body.priority = priority;
      body.content = String(rec.content || '').trim().replace(/\.$/, '');
    } else if (type === 'SRV') {
      const d = rec.data || {};
      const port = Number(d.port);
      const priority = Number(d.priority || 0);
      const weight = Number(d.weight || 0);
      const target = String(d.target || rec.content || '').trim().replace(/\.$/, '');
      if (!target || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(target)) throw new Error('SRV records need a valid target hostname.');
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('SRV records need a port (1-65535).');
      body.data = { priority, weight, port, target };
    } else if (type === 'CAA') {
      const d = rec.data || {};
      const tag = String(d.tag || '').toLowerCase();
      const value = String(d.value || '');
      if (!['issue', 'issuewild', 'iodef'].includes(tag)) throw new Error('CAA tag must be issue, issuewild or iodef.');
      if (!value || value.length > 255) throw new Error('CAA records need a value.');
      body.data = { flags: Number(d.flags || 0), tag, value };
    } else {
      body.content = String(rec.content == null ? '' : rec.content).trim();
      if (!body.content) throw new Error(`${type} records need content.`);
      if (type === 'CNAME' && /\s/.test(body.content)) throw new Error('A CNAME target must be a single hostname.');
      if ((type === 'A' || type === 'AAAA') && body.proxied === false) {
        // DNS-only is allowed; nothing special to enforce here.
      }
    }
    return body;
  }

  async createZoneRecord(zoneId, zoneName, rec) {
    return this.call('POST', `/zones/${zoneId}/dns_records`, CloudflareDns.recordBody(rec, zoneName));
  }

  async updateZoneRecord(zoneId, zoneName, recordId, rec) {
    return this.call('PUT', `/zones/${zoneId}/dns_records/${recordId}`, CloudflareDns.recordBody(rec, zoneName));
  }

  async deleteZoneRecord(zoneId, recordId) {
    return this.call('DELETE', `/zones/${zoneId}/dns_records/${recordId}`);
  }

  // ----- firewall custom rules (WAF) -----
  //
  // Zone "custom rules" live in the http_request_firewall_custom phase's entrypoint ruleset.
  // Cloudflare only lets you replace a ruleset's whole rule list at once, so every change here
  // reads the entrypoint, edits the array, and PUTs it back - there is no per-rule endpoint.
  // Rules are still returned one-at-a-time to the dashboard; the write helpers merge.

  static FIREWALL_ACTIONS = new Set(['block', 'challenge', 'js_challenge', 'managed_challenge', 'log', 'skip']);

  /** The zone's custom-rules entrypoint, created empty if the zone has never had one. */
  async firewallEntrypoint(zoneId) {
    try {
      return await this.call('GET', `/zones/${zoneId}/rulesets/phases/http_request_firewall_custom/entrypoint`);
    } catch (e) {
      if (!/couldn't find|not found|404/i.test(e.message)) throw e;
      return this.call('POST', `/zones/${zoneId}/rulesets`, {
        name: 'default', kind: 'zone', phase: 'http_request_firewall_custom', rules: [],
      });
    }
  }

  /** Every custom firewall rule in a zone, in evaluation order. */
  async listFirewallRules(zoneId) {
    const rs = await this.firewallEntrypoint(zoneId);
    return (rs.rules || []).map((r) => ({
      id: r.id, expression: r.expression, action: r.action,
      description: r.description || '', enabled: r.enabled !== false,
      actionParameters: r.action_parameters || undefined,
    }));
  }

  /** Validates + shapes a rule for the API. Expressions are passed through - Cloudflare is the authority on syntax. */
  static firewallRuleBody(rule) {
    const action = String(rule && rule.action || '').toLowerCase();
    if (!CloudflareDns.FIREWALL_ACTIONS.has(action)) {
      throw new Error(`Action "${action}" isn't allowed here. Allowed: ${[...CloudflareDns.FIREWALL_ACTIONS].join(', ')}.`);
    }
    const expression = String(rule.expression || '').trim();
    if (!expression || expression.length > 4096) throw new Error('A firewall rule needs an expression (the Cloudflare rule language, e.g. ip.src eq 1.2.3.4).');
    const body = {
      expression,
      action,
      enabled: rule.enabled !== false,
      description: String(rule.description || '').slice(0, 255),
    };
    if (rule.actionParameters && typeof rule.actionParameters === 'object') body.action_parameters = rule.actionParameters;
    return body;
  }

  /** Replaces the entrypoint's rule list; `rules` must already be API-shaped bodies plus ids where kept. */
  async putFirewallRules(zoneId, rules) {
    const rs = await this.firewallEntrypoint(zoneId);
    const kept = (rs.rules || []).filter((r) => rules.some((n) => n.id === r.id));
    const merged = rules.map((n) => {
      const old = kept.find((r) => r.id === n.id);
      const body = { ...CloudflareDns.firewallRuleBody(n) };
      if (old) body.id = old.id;
      return body;
    });
    return this.call('PUT', `/zones/${zoneId}/rulesets/${rs.id}`, { rules: merged });
  }

  /** Adds one rule at the end of the list (lowest precedence). Returns the new rule id. */
  async createFirewallRule(zoneId, rule) {
    const rules = await this.listFirewallRules(zoneId);
    const rs = await this.putFirewallRules(zoneId, [...rules, rule]);
    const ids = new Set(rules.map((r) => r.id));
    const added = (rs.rules || []).find((r) => !ids.has(r.id));
    return added || (rs.rules || [])[ (rs.rules || []).length - 1 ];
  }

  async updateFirewallRule(zoneId, ruleId, rule) {
    const rules = await this.listFirewallRules(zoneId);
    const i = rules.findIndex((r) => r.id === ruleId);
    if (i < 0) throw new Error('No such firewall rule.');
    rules[i] = { ...rule, id: ruleId };
    await this.putFirewallRules(zoneId, rules);
    return { id: ruleId, ...CloudflareDns.firewallRuleBody(rule) };
  }

  async deleteFirewallRule(zoneId, ruleId) {
    const rules = await this.listFirewallRules(zoneId);
    const next = rules.filter((r) => r.id !== ruleId);
    if (next.length === rules.length) throw new Error('No such firewall rule.');
    await this.putFirewallRules(zoneId, next);
    return { ok: true };
  }
}

module.exports = { CloudflareDns, TAG, TTL, checkEndpoint, isLabel, isPublicIpv4, IP_SOURCES };
