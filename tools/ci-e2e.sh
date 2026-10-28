#!/usr/bin/env bash
# Each matrix job owns its demo server, local mail stubs and fresh account/billing data.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v ss > /dev/null
suite="${1:?Usage: bash tools/ci-e2e.sh <suite>}"
case "$suite" in
  rbac|growth|creators|people|sessions|share|mfa|broadcast|broadcast-off|discord) ;;
  *) echo "Unknown CI suite: $suite" >&2; exit 1 ;;
esac

logs="$(mktemp -d "${RUNNER_TEMP:-/tmp}/treehost-${suite}-XXXXXX")"
export TREEHOST_DATA="$logs/data"
export TREEHOST_STAGING_DATA="$logs/staging"
export TREEHOST_TEST_DATA="$TREEHOST_DATA"
export TREEHOST_PUBLIC_URL=http://localhost:8799 TREEHOST_TEST_URL=http://localhost:8799 TREEHOST_PORT=8799
export TREEHOST_HOST=127.0.0.1 BILLING_DEMO=1 TREEHOST_ISOLATION=off TREEHOST_LIVE_CHECK=0
mkdir -p "$TREEHOST_DATA"
# A missing local test service must fail CI rather than silently skip a suite.
for port in 8799 8798; do
  if ss -H -ltn "sport = :$port" | grep -q .; then
    echo "Test port $port is already in use" >&2
    exit 1
  fi
done

cleanup() {
  status=$?
  trap - EXIT
  # People/sessions restart the demo, so its original PID may no longer own the port.
  for port in 8799 8798; do
    while read -r pid; do
      [[ -z "$pid" ]] || kill "$pid" 2>/dev/null || true
    done < <(ss -H -ltnp "sport = :$port" | grep -oP 'pid=\K[0-9]+' | sort -u || true)
  done
  if [[ "$status" != 0 ]]; then
    echo '--- demo server log ---'
    cat "$logs/server.log" 2>/dev/null || true
    cat "$logs/mail.log" 2>/dev/null || true
  fi
  echo "Test logs: $logs"
  exit "$status"
}
trap cleanup EXIT

# These values exist only for this job. Mail goes exclusively to local fake endpoints.
export TREEHOST_TEST_PASSWORD="$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")"
case "$suite" in
  growth) export TREEHOST_FOUNDING_CAP=2 ;;
  creators)
    export TREEHOST_TEST_SITE=1
    export STRIPE_WEBHOOK_SECRET="$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")"
    export RESEND_API_KEY="$TREEHOST_TEST_PASSWORD" TREEHOST_RESEND_API=http://127.0.0.1:8796/emails
    ;;
  sessions) export TREEHOST_TEST_SITE=1 ;;
  discord)
    export DISCORD_CLIENT_ID=test-client TREEHOST_DISCORD_API=http://127.0.0.1:8795/api/v10
    export DISCORD_CLIENT_SECRET="$TREEHOST_TEST_PASSWORD" BOT_API_SECRET="$TREEHOST_TEST_PASSWORD"
    ;;
  broadcast) export TREEHOST_TEST_SITE=1 RESEND_API_KEY="$TREEHOST_TEST_PASSWORD" TREEHOST_RESEND_API=http://127.0.0.1:8797/emails ;;
  broadcast-off) export TREEHOST_TEST_SITE=1 TREEHOST_BCAST_OFF=1 ;;
  mfa)
    export TREEHOST_MAIL_LOG="$logs/mail.jsonl"
    export RESEND_API_KEY="$TREEHOST_TEST_PASSWORD" TREEHOST_RESEND_API=http://127.0.0.1:8798/emails
    node <<'JS' > "$logs/mail.log" 2>&1 &
const fs = require('fs');
fs.writeFileSync(process.env.TREEHOST_MAIL_LOG, '');
require('http').createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    fs.appendFileSync(process.env.TREEHOST_MAIL_LOG, JSON.stringify(JSON.parse(body)) + '\n');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
}).listen(8798, '127.0.0.1');
JS
    ;;
esac

node src/server.js > "$logs/server.log" 2>&1 &
export TREEHOST_SERVER_PID=$!
ready=false
for attempt in {1..60}; do
  if curl --fail --silent "$TREEHOST_TEST_URL/api/health" > /dev/null; then ready=true; break; fi
  kill -0 "$TREEHOST_SERVER_PID" 2>/dev/null || break
  sleep 1
done
if [[ "$ready" != true ]]; then echo 'Demo server did not become ready' >&2; exit 1; fi

if [[ "$suite" == broadcast* ]]; then
  # The broadcast probe expects an existing owner; seed it before its fake mail service starts.
  node <<'JS'
(async () => {
  const response = await fetch(process.env.TREEHOST_TEST_URL + '/api/auth/signup', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: process.env.TREEHOST_TEST_URL },
    body: JSON.stringify({ username: 'bcowner', email: 'owner@example.test',
      password: process.env.TREEHOST_TEST_PASSWORD, acceptTerms: true, birthYear: 1995 }),
  });
  if (!response.ok) throw new Error('Broadcast owner setup failed: ' + await response.text());
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
JS
fi

node "test/${suite%-off}.e2e.js" | tee "$logs/suite.log"
# Some legacy probes exit zero after printing skips or failures. Do not count those as a CI pass.
if grep -Eq '^(FAIL[[:space:]]|NOTE[[:space:]]|SKIP[[:space:]]+(test/|scenarios |scenario [0-9]))' "$logs/suite.log"; then
  echo 'Suite reported a failed or skipped required check' >&2
  exit 1
fi
