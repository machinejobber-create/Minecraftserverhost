'use strict';
// SFTP access: customers connect FileZilla, WinSCP or VS Code to sftp.treehost.online:2022 and see only their own
// server's folder. The SFTP server is SFTPGo (deploy/sftp-setup.sh), not our code: on every login it POSTs
// { username, password, ip, user } to /api/internal/sftp-auth and we answer with the user it should let in (the
// folder, locked to it; read or read-write; the disk the plan has left), or refuse. File changes come back to
// /api/internal/sftp-event and go to the server's activity log.
//
// The login name is "<Tree Host username>.<server id>" and the password is the account's SFTP password, which is
// separate from the sign-in password: Google and passkey accounts have none, and 2FA can't work over SFTP.
// Everything that touches the rest of Tree Host is passed in, so this unit-tests without SFTPGo, Docker or a server.

const crypto = require('crypto');

// SFTPGo permission names. No create_symlinks (links could point outside the folder), chmod or chown.
const READ_PERMS = ['list', 'download'];
const WRITE_PERMS = ['list', 'download', 'upload', 'overwrite', 'create_dirs', 'rename', 'delete'];

// Brute force: five wrong passwords from one address in 10 minutes block it (1 hour, on the Security dashboard).
// FileZilla retries a failed login by itself, so the same wrong password again counts once, not three times.
const FAIL_LIMIT = 5;
const FAIL_WINDOW = 10 * 60000;
const BLOCK_HOURS = 1;

const PASSWORD_CHARS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A new SFTP password: 20 characters without look-alikes (l/1, O/0), about 115 bits. */
function newPassword() {
  let s = '';
  for (let i = 0; i < 20; i++) s += PASSWORD_CHARS[crypto.randomInt(PASSWORD_CHARS.length)];
  return s;
}

/** "steve.my-smp-1a2b" -> { login: 'steve', serverId: 'my-smp-1a2b' }. Usernames may contain dots; server ids don't. */
function parseUsername(name) {
  const s = String(name || '').trim();
  const i = s.lastIndexOf('.');
  if (i <= 0 || i === s.length - 1) return null;
  return { login: s.slice(0, i), serverId: s.slice(i + 1) };
}

/**
 * SFTPGo's quota for the plan's disk. SFTPGo only counts what goes through it (used_quota_size, kept between
 * logins), not what's already on disk, so the quota is set each login to leave exactly the plan's free space:
 * quota - tracked = limit - on disk. 0 means "no limit" to SFTPGo, so a full disk gets 1 byte, not 0.
 */
function quotaBytes(limitBytes, onDiskBytes, trackedBytes) {
  if (!limitBytes) return 0;
  return Math.max(1, Math.floor(limitBytes - onDiskBytes + (Number(trackedBytes) || 0)));
}

/** Counts wrong passwords per address; a retry of the same wrong password counts once. */
class FailureCounter {
  constructor({ limit = FAIL_LIMIT, windowMs = FAIL_WINDOW, now = Date.now } = {}) {
    Object.assign(this, { limit, windowMs, now });
    this.byIp = new Map(); // ip -> [{ t, fp }]
  }

  /** Records a failure and returns true when the address has reached the limit. */
  record(ip, username, password) {
    const t = this.now();
    const fp = crypto.createHash('sha256').update(`${username}\0${password}`).digest('hex');
    const list = (this.byIp.get(ip) || []).filter((f) => t - f.t < this.windowMs);
    if (!list.some((f) => f.fp === fp)) list.push({ t, fp });
    this.byIp.set(ip, list);
    if (this.byIp.size > 10000) this.byIp.delete(this.byIp.keys().next().value);
    return list.length >= this.limit;
  }

  clear(ip) {
    this.byIp.delete(ip);
  }
}

/**
 * Decides one SFTP login. Returns { ok: true, user, account, inst, write } with the SFTPGo user to answer with,
 * or { ok: false, wrongPassword, reason }: wrongPassword marks the failures that count toward a block (unknown
 * name, no SFTP password, wrong password), not people who signed in correctly but may not open that server.
 *
 * deps: findUser(login), getServer(id), verify(password, hash) -> Promise<bool>, access(account, inst) ->
 * 'write' | 'read' | null, refusal(account, inst) -> reason or null, limitBytes(inst), diskUsed(inst) -> Promise<bytes>
 */
async function authorize(body, deps) {
  const b = body || {};
  const parsed = parseUsername(b.username);
  const account = parsed ? deps.findUser(parsed.login) : null;
  const hash = account && account.sftp && account.sftp.passHash;
  // Same work whether or not the account exists, so timing doesn't tell who has one.
  const ok = await deps.verify(String(b.password || ''), hash || 'scrypt$AAAA$AAAA');
  if (!parsed || !account || !hash || !ok) return { ok: false, wrongPassword: true, reason: 'wrong username or password' };
  const inst = deps.getServer(parsed.serverId);
  if (!inst) return { ok: false, reason: `no server ${parsed.serverId}` };
  const access = deps.access(account, inst);
  if (!access) return { ok: false, reason: `${account.username} has no access to ${parsed.serverId}` };
  const refused = deps.refusal(account, inst);
  if (refused) return { ok: false, reason: refused };
  const write = access === 'write';
  const limit = deps.limitBytes(inst);
  const tracked = b.user && b.user.used_quota_size;
  const user = {
    status: 1,
    username: String(b.username),
    home_dir: inst.dir,
    // 0: files keep the owner SFTPGo runs as (treehost, like the server's container), no chown.
    uid: 0,
    gid: 0,
    permissions: { '/': write ? WRITE_PERMS : READ_PERMS },
    quota_size: write && limit ? quotaBytes(limit, await deps.diskUsed(inst), tracked) : 0,
    quota_files: 0,
    description: `Tree Host server ${inst.cfg.id}`,
    filters: { denied_protocols: ['FTP', 'DAV', 'HTTP'] },
  };
  return { ok: true, user, account, inst, write };
}

// ----- activity log: SFTPGo reports every upload/delete/rename; a FileZilla upload of a world is hundreds of files,
// so they're gathered for a few seconds and logged as one line per person, server and kind of change -----

const VERBS = { upload: 'uploaded', delete: 'deleted', rename: 'renamed', mkdir: 'made the folder', rmdir: 'deleted the folder' };

class EventBatcher {
  constructor(log, { delayMs = 5000 } = {}) {
    this.log = log; // (inst, who, text)
    this.delayMs = delayMs;
    this.pending = new Map();
  }

  add(inst, who, action, file) {
    if (!VERBS[action]) return;
    const key = `${inst.cfg.id}\0${who}\0${action}`;
    let p = this.pending.get(key);
    if (!p) {
      p = { inst, who, action, files: [] };
      this.pending.set(key, p);
      p.timer = setTimeout(() => this.flush(key), this.delayMs);
      if (p.timer.unref) p.timer.unref();
    }
    p.files.push(String(file || ''));
  }

  flush(key) {
    const p = this.pending.get(key);
    if (!p) return;
    this.pending.delete(key);
    clearTimeout(p.timer);
    this.log(p.inst, p.who, describe(p.action, p.files));
  }

  flushAll() {
    for (const key of [...this.pending.keys()]) this.flush(key);
  }
}

function describe(action, files) {
  const verb = VERBS[action];
  if (files.length === 1) return `${verb} ${files[0]} over SFTP`;
  const noun = action === 'mkdir' || action === 'rmdir' ? 'folders' : 'files';
  const shown = files.slice(0, 3).join(', ');
  return `${verb.replace(' the folder', '')} ${files.length} ${noun} over SFTP (${shown}${files.length > 3 ? ', ...' : ''})`;
}

module.exports = { authorize, parseUsername, quotaBytes, newPassword, FailureCounter, EventBatcher, describe, READ_PERMS, WRITE_PERMS, FAIL_LIMIT, BLOCK_HOURS };
