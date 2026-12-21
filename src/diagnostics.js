'use strict';

const SCHEMA_VERSION = 1;
const SECRET_KEY_RE = /(pass(?:word)?|secret|token|key|authorization|cookie)/i;

function isSecretKey(key) {
  return SECRET_KEY_RE.test(String(key || ''));
}

function redactValue(value) {
  if (value === undefined) return undefined;
  return '[REDACTED]';
}

function redactObject(input) {
  if (!input || typeof input !== 'object') return input;
  const output = Array.isArray(input) ? [] : {};
  for (const [key, value] of Object.entries(input)) {
    output[key] = isSecretKey(key)
      ? redactValue(value)
      : (value && typeof value === 'object' ? redactObject(value) : value);
  }
  return output;
}

function safeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function runtimeSection() {
  return {
    node: process.version,
    execArgv: process.execArgv.slice(),
  };
}

function platformSection(os) {
  return {
    platform: os.platform(),
    release: os.release(),
    arch: os.arch(),
  };
}

function memorySection(os) {
  return {
    totalBytes: safeNumber(os.totalmem()),
    freeBytes: safeNumber(os.freemem()),
  };
}

function cpuSection(os) {
  return {
    count: Array.isArray(os.cpus()) ? os.cpus().length : 0,
    model: os.cpus()[0]?.model || null,
  };
}

function processSection() {
  const memory = process.memoryUsage();
  return {
    pid: process.pid,
    uptimeSeconds: Math.floor(process.uptime()),
    heapUsedBytes: safeNumber(memory.heapUsed),
    rssBytes: safeNumber(memory.rss),
  };
}

function networkSection(os) {
  const addresses = [];
  for (const interfaces of Object.values(os.networkInterfaces())) {
    for (const item of interfaces || []) {
      if (item && item.family === 'IPv4' && !item.internal) addresses.push(item.address);
    }
  }
  return { ipv4Addresses: [...new Set(addresses)].sort() };
}

function environmentSection(env) {
  const keys = ['NODE_ENV', 'TREEHOST_ISOLATION', 'TREEHOST_TEAM', 'TREEHOST_TEST_SITE'];
  const values = {};
  for (const key of keys) values[key] = env[key] === undefined ? null : env[key];
  return values;
}

function featureFlagsSection(env) {
  return {
    teamMode: env.TREEHOST_TEAM === '1',
    testSite: env.TREEHOST_TEST_SITE === '1',
  };
}

function dataSection(dataDir) {
  return {
    configured: Boolean(dataDir),
    path: dataDir || null,
  };
}

function serverSection(instances) {
  const values = Array.from(instances || []);
  return {
    total: values.length,
    running: values.filter((item) => item && item.proc).length,
  };
}

function randomSample(random = Math.random) {
  return {
    requestCount: Math.floor(random() * 1000),
    latencyMs: Math.floor(random() * 250),
  };
}

function statusSection(status) {
  return {
    healthy: Boolean(status && status.healthy),
    message: status && status.message ? String(status.message) : null,
  };
}

function clockSection(now = Date.now()) {
  const timestamp = new Date(now);
  return {
    generatedAt: timestamp.toISOString(),
    epochMs: timestamp.getTime(),
  };
}

function normalizeOptions(options) {
  const input = options && typeof options === 'object' ? options : {};
  return {
    os: input.os || require('node:os'),
    env: input.env || process.env,
    dataDir: input.dataDir || null,
    instances: input.instances || [],
    status: input.status || null,
    includeSample: input.includeSample === true,
    now: input.now,
  };
}

