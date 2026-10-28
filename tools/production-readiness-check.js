'use strict';
// Safe, read-only production configuration checks. This does not print secret values.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { DATA } = require('../src/paths');

const results = [];
const add = (level, name, detail) => results.push({ level, name, detail });
const env = (...names) => names.map((name) => process.env[name]).find((value) => value !== undefined && value !== '') || '';
const publicUrl = env('TREEHOST_PUBLIC_URL', 'MCPT_PUBLIC_URL', 'PUBLIC_URL');
const stripeKey = env('STRIPE_SECRET_KEY');
const webhookSecret = env('STRIPE_WEBHOOK_SECRET');
const staging = env('TREEHOST_STAGING', 'MCPT_STAGING', 'STAGING') === '1';
const nodeEnv = env('NODE_ENV');

if (publicUrl) {
  try {
    const url = new URL(publicUrl);
    add(url.protocol === 'https:' ? 'PASS' : 'FAIL', 'Public URL', url.protocol === 'https:' ? 'HTTPS configured.' : 'Production URL must use HTTPS.');
  } catch { add('FAIL', 'Public URL', 'Configured public URL is not a valid URL.'); }
} else add('FAIL', 'Public URL', 'Set TREEHOST_PUBLIC_URL to the production HTTPS origin.');

if (stripeKey) {
  const live = /^(sk|rk)_live_/.test(stripeKey);
  add(live ? 'PASS' : 'WARN', 'Stripe secret', live ? 'Live-mode key is configured (value hidden).' : 'A key exists but is not a live-mode key.');
} else add('FAIL', 'Stripe secret', 'STRIPE_SECRET_KEY is missing.');

add(webhookSecret ? 'PASS' : 'FAIL', 'Stripe webhook', webhookSecret ? 'Webhook signing secret is present (value hidden).' : 'STRIPE_WEBHOOK_SECRET is missing.');
add(staging ? 'FAIL' : 'PASS', 'Staging mode', staging ? 'Staging is enabled; do not accept production customers.' : 'Staging flag is not enabled.');
add(nodeEnv === 'production' ? 'PASS' : 'WARN', 'Node environment', nodeEnv === 'production' ? 'NODE_ENV=production.' : 'NODE_ENV is not production.');

try {
  fs.mkdirSync(DATA, { recursive: true });
  const probe = path.join(DATA, `.readiness-${process.pid}-${Date.now()}`);
  fs.writeFileSync(probe, 'ok', { flag: 'wx', mode: 0o600 });
  fs.unlinkSync(probe);
  add('PASS', 'Persistent data directory', 'Data directory is writable. Confirm separately that the mount survives host replacement.');
} catch (error) {
  add('FAIL', 'Persistent data directory', `Cannot write to the configured data directory: ${error.message}`);
}

const docker = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', timeout: 10000 });
if (docker.status === 0 && docker.stdout.trim()) add('PASS', 'Docker daemon', `Docker responds (version ${docker.stdout.trim()}).`);
else add('WARN', 'Docker daemon', 'Docker did not respond from this environment. Hosted server isolation still needs a production-host check.');

console.log('\nTree Host production readiness checks (configuration only)\n');
for (const item of results) console.log(`[${item.level}] ${item.name}: ${item.detail}`);
console.log('\nManual isolation, load, restore-drill, monitoring and disaster-recovery tests are still required. See staff-docs/production-readiness-audit.md.\n');
if (results.some((item) => item.level === 'FAIL')) process.exitCode = 1;
