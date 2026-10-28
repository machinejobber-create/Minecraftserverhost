#!/usr/bin/env node
'use strict';
// Tree Host host agent — runs on the machine that hosts the Minecraft servers (the Windows PC
// today; any Linux box later). It does exactly two things:
//
//   1. Every INTERVAL seconds it reports host health to Tree Host: uptime, CPU, memory, disks,
//      Docker state and the containers it is running. Staff see this on Staff Console →
//      Infrastructure. A missed heartbeat simply marks the host offline — nothing breaks.
//   2. It polls for queued actions and runs ONLY whitelisted ones. Today that is a single
//      operation: `docker restart <exact container name>`. There is no shell, no arbitrary
//      command channel, and the name is validated before docker ever sees it.
//
// Setup (Windows, in the folder with this file):
//   set TREEHOST_AGENT_URL=https://testers.treehost.online
//   set TREEHOST_AGENT_TOKEN=<token from Staff Console → Infrastructure → Add host>
//   node host-agent.js
// Or make a host-agent.env file next to it (never commit it):
//   TREEHOST_AGENT_URL=https://testers.treehost.online
//   TREEHOST_AGENT_TOKEN=...
//
// It needs Node.js (any recent LTS) and Docker Desktop running. No npm install.

const os = require('os');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

// ----- configuration -----

const ENV_FILE = path.join(__dirname, 'host-agent.env');
if (fs.existsSync(ENV_FILE)) {
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const URL_BASE = String(process.env.TREEHOST_AGENT_URL || '').replace(/\/+$/, '');
const TOKEN = String(process.env.TREEHOST_AGENT_TOKEN || '').trim();
const INTERVAL = Math.max(10, Number(process.env.TREEHOST_AGENT_INTERVAL) || 30) * 1000;
const VERSION = '1.0.0';

if (!URL_BASE || !TOKEN) {
  console.error('Set TREEHOST_AGENT_URL and TREEHOST_AGENT_TOKEN (env vars or host-agent.env next to this file).');
  process.exit(1);
}

const AGENT_VERSION = VERSION;

// ----- small helpers -----

function sh(cmd, args, { timeout = 15000, max = 4000 } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || '').slice(0, max), err: String(stderr || err && err.message || '').slice(0, max) });
    });
  });
}

async function api(method, p, body) {
  const res = await fetch(URL_BASE + p, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status} ${res.statusText}`);
  return data;
}

// ----- metrics -----

let lastCpu = null;
function cpuPct() {
  const now = os.cpus().map((c) => ({ idle: c.times.idle, total: c.times.user + c.times.nice + c.times.sys + c.times.idle }));
  if (!lastCpu) { lastCpu = now; return null; }
  let idle = 0, total = 0;
  for (let i = 0; i < now.length; i++) {
    idle += now[i].idle - lastCpu[i].idle;
    total += now[i].total - lastCpu[i].total;
  }
  lastCpu = now;
  return total > 0 ? Math.round((1 - idle / total) * 1000) / 10 : null;
}

async function disks() {
  // Windows: PowerShell CIM (wmic is gone on newer builds). Linux/macOS: df.
  if (process.platform === 'win32') {
    const r = await sh('powershell', ['-NoProfile', '-Command',
      "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Select-Object DeviceID,Size,FreeSpace | ConvertTo-Json -Compress"], { timeout: 20000 });
    try {
      const j = JSON.parse(r.out || 'null');
      const arr = Array.isArray(j) ? j : j ? [j] : [];
      return arr.map((d) => ({
        mount: d.DeviceID, totalBytes: Number(d.Size) || 0, freeBytes: Number(d.FreeSpace) || 0,
      }));
    } catch { return []; }
  }
  const r = await sh('df', ['-k', '-P'], { timeout: 10000 });
  return r.out.split('\n').slice(1).map((l) => {
    const p = l.trim().split(/\s+/);
    if (p.length < 6) return null;
    return { mount: p[5], totalBytes: Number(p[1]) * 1024, freeBytes: Number(p[3]) * 1024 };
  }).filter(Boolean);
}

async function dockerInfo() {
  const ver = await sh('docker', ['version', '--format', '{{.Server.Version}}'], { timeout: 15000 });
  if (!ver.ok || !ver.out.trim()) return { available: false };
  const [ncpu, serverOs] = (await sh('docker', ['info', '--format', '{{.NCPU}}|{{.OSType}}|{{.OperatingSystem}}'], { timeout: 15000 })).out.trim().split('|');

  const ps = await sh('docker', ['ps', '-a', '--format', '{{json .}}'], { timeout: 20000, max: 200000 });
  const containers = ps.out.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean).map((c) => ({
    id: c.ID, name: c.Names, image: c.Image, state: c.State, status: c.Status,
    ports: c.Ports, created: c.CreatedAt,
    healthy: /\(healthy\)/i.test(c.Status || '') ? true : /\(unhealthy\)/i.test(c.Status || '') ? false : null,
  })).slice(0, 200);

  // Live resource numbers, one shot. Names come back like "th-abc" or "/th-abc".
  const stats = await sh('docker', ['stats', '--no-stream', '--format', '{{json .}}'], { timeout: 30000, max: 200000 });
  const byName = {};
  for (const line of stats.out.split('\n')) {
    try {
      const s = JSON.parse(line.trim());
      if (s && s.Name) byName[String(s.Name).replace(/^\//, '')] = s;
    } catch { /* partial line */ }
  }
  for (const c of containers) {
    const s = byName[c.name];
    if (s) {
      c.cpuPct = parseFloat(String(s.CPUPerc || '0')) || 0;
      c.memUsage = String(s.MemUsage || '');
      c.memPct = parseFloat(String(s.MemPerc || '0')) || 0;
      c.netIo = String(s.NetIO || '');
    }
  }

  return {
    available: true,
    engine: { version: ver.out.trim(), cpus: Number(ncpu) || null, os: serverOs || null },
    containers,
  };
}

async function gitInfo() {
  const dir = process.env.TREEHOST_REPO || path.join(__dirname, '..');
  const head = await sh('git', ['-C', dir, 'rev-parse', '--short', 'HEAD'], { timeout: 10000 });
  const dirty = await sh('git', ['-C', dir, 'status', '--porcelain'], { timeout: 10000 });
  return head.ok && head.out.trim() ? { commit: head.out.trim(), dirty: !!dirty.out.trim() } : null;
}

async function collect() {
  const snap = {
    hostname: os.hostname(),
    version: AGENT_VERSION,
    os: `${os.type()} ${os.release()} (${os.arch()})`,
    uptimeSec: Math.round(os.uptime()),
    cpu: { cores: os.cpus().length, loadavg: os.loadavg().map((n) => Math.round(n * 100) / 100), pct: cpuPct() },
    mem: { totalBytes: os.totalmem(), freeBytes: os.freemem(), usedBytes: os.totalmem() - os.freemem() },
    agent: { version: AGENT_VERSION, pid: process.pid },
  };
  snap.disks = await disks();
  snap.docker = await dockerInfo();
  snap.git = await gitInfo().catch(() => null);
  return snap;
}

// ----- whitelisted actions -----

const NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;

async function runAction(a) {
  if (a.op === 'container.restart') {
    const name = String(a.params && a.params.container || '');
    if (!NAME_RE.test(name)) return { ok: false, output: 'Refused: invalid container name.' };
    const r = await sh('docker', ['restart', name], { timeout: 120000, max: 8000 });
    return { ok: r.ok, output: (r.out + '\n' + r.err).trim().slice(-2000) || (r.ok ? 'restarted' : 'failed') };
  }
  return { ok: false, output: `Unknown operation: ${a.op}` };
}

async function pollActions() {
  try {
    const { actions } = await api('GET', '/api/agent/actions');
    for (const a of actions || []) {
      const r = await runAction(a).catch((e) => ({ ok: false, output: e.message }));
      await api('POST', `/api/agent/actions/${a.id}`, r).catch(() => {});
      console.log(`[agent] ${a.op} ${a.params && a.params.container || ''}: ${r.ok ? 'ok' : 'FAILED'} ${r.output || ''}`);
    }
  } catch (e) {
    // Actions are best-effort; the next heartbeat's "pending" count will show anything missed.
  }
}

// ----- main loop -----

async function tick() {
  try {
    const snap = await collect();
    const r = await api('POST', '/api/agent/heartbeat', snap);
    process.stdout.write(`\r[agent] reported ${new Date().toISOString()} (${(snap.docker.containers || []).length} containers, ${r.pending || 0} pending actions)   `);
  } catch (e) {
    process.stdout.write(`\r[agent] heartbeat failed: ${e.message} — retrying in ${INTERVAL / 1000}s   `);
  }
  await pollActions();
}

console.log(`[agent] Tree Host host agent v${AGENT_VERSION} -> ${URL_BASE} every ${INTERVAL / 1000}s`);
tick();
setInterval(tick, INTERVAL);
process.on('unhandledRejection', (e) => console.error('[agent] unhandled:', e && e.message));
