# Runs the demo site (https://demo.treehost.online) on this PC instead of Render, through a named Cloudflare tunnel.
#  - Same settings as render.yaml: team mode, staging (no servers or checkout until launch), pre-launch promise.
#  - Accounts, creators and the rest live in the Firebase Realtime Database like on Render, so nothing moves.
#  - The private keys come from demo-site.env next to Start-Demo.bat (git-ignored): copy them from Render's
#    Environment page. FIREBASE_SERVICE_ACCOUNT is the one that matters (without it, accounts aren't loaded).
#  - First run only: sets up the tunnel "tree-host-demo" and points demo.treehost.online at it
#    (needs `cloudflared tunnel login` done once; this script runs it if it hasn't been).
#  - The site is down whenever this window is closed or the PC is off/asleep.
# Run: Start-Demo.bat (or: powershell -ExecutionPolicy Bypass -File tools\Start-Demo.ps1). Ctrl+C stops it.
param(
  [string]$Data = 'D:\tree-host-demo',
  [int]$Port = 8780,
  [string]$Hostname = 'demo.treehost.online',
  [string]$Tunnel = 'tree-host-demo',
  [string]$Cloudflared = 'D:\cloudflared\cloudflared.exe'
)
$ErrorActionPreference = 'Stop'
$App = Split-Path $PSScriptRoot -Parent
New-Item -ItemType Directory -Force $Data | Out-Null
$cfDir = Join-Path $env:USERPROFILE '.cloudflared'

# Native tools write progress to stderr: don't let that end the script.
function Invoke-Cf([string[]]$CfArgs) {
  $ErrorActionPreference = 'Continue'
  $out = & $Cloudflared @CfArgs 2>&1 | ForEach-Object { "$_" }
  return @{ ok = ($LASTEXITCODE -eq 0); out = ($out -join "`n") }
}

# ---- The named tunnel (made once, then reused) ----
if (-not (Test-Path (Join-Path $cfDir 'cert.pem'))) {
  Write-Host 'Sign in to Cloudflare in the browser window that opens, and pick treehost.online...'
  & $Cloudflared tunnel login
  if (-not (Test-Path (Join-Path $cfDir 'cert.pem'))) { throw 'Cloudflare sign-in did not finish. Run this again.' }
}
$info = Invoke-Cf @('tunnel', 'info', $Tunnel)
if (-not $info.ok) {
  $made = Invoke-Cf @('tunnel', 'create', $Tunnel)
  if (-not $made.ok) { throw "Could not create the tunnel: $($made.out)" }
  Write-Host $made.out
}
$list = Invoke-Cf @('tunnel', 'list', '--name', $Tunnel, '--output', 'json')
$tunnelId = (($list.out | ConvertFrom-Json) | Select-Object -First 1).id
if (-not $tunnelId) { throw "Could not find the tunnel $Tunnel. $($list.out)" }
$creds = Join-Path $cfDir "$tunnelId.json"
if (-not (Test-Path $creds)) { throw "The tunnel's key ($creds) is missing. Delete the tunnel in Cloudflare (Zero Trust > Networks > Tunnels) and run this again." }
$routed = Join-Path $Data 'dns-routed.txt'
if (-not (Test-Path $routed)) {
  # Replaces the old record that pointed demo.treehost.online at Render.
  $r = Invoke-Cf @('tunnel', 'route', 'dns', '--overwrite-dns', $Tunnel, $Hostname)
  if (-not $r.ok) { throw "Could not point $Hostname at the tunnel: $($r.out)" }
  Write-Host $r.out
  Set-Content -Encoding ascii $routed $Hostname
}
$config = Join-Path $Data 'tunnel.yml'
@"
tunnel: $tunnelId
credentials-file: $creds
ingress:
  - hostname: $Hostname
    service: http://127.0.0.1:$Port
  - service: http_status:404
"@ | Set-Content -Encoding ascii $config

# ---- Settings: render.yaml's, plus the private keys from demo-site.env ----
Get-ChildItem env: | Where-Object { $_.Name -match '^(TREEHOST_|MCPT_|FIREBASE|STRIPE|RESEND|BILLING_|MAIL_)' } | ForEach-Object { Remove-Item "env:$($_.Name)" }
$envFile = Join-Path $App 'demo-site.env'
if (Test-Path $envFile) {
  foreach ($line in Get-Content $envFile) {
    if ($line -match '^\s*#' -or $line -notmatch '^\s*([A-Z0-9_]+)\s*=(.*)$') { continue }
    $v = $Matches[2].Trim()
    if ($v) { Set-Item "env:$($Matches[1])" $v }
  }
}
if (-not $env:FIREBASE_SERVICE_ACCOUNT -and -not $env:FIREBASE_SERVICE_ACCOUNT_FILE -and (Test-Path (Join-Path $App 'tree-host-firebase.json'))) {
  $env:FIREBASE_SERVICE_ACCOUNT_FILE = Join-Path $App 'tree-host-firebase.json'
}
if (-not $env:FIREBASE_SERVICE_ACCOUNT -and -not $env:FIREBASE_SERVICE_ACCOUNT_FILE) {
  Write-Host ''
  Write-Host 'No Firebase service account: the demo would start EMPTY (no accounts, no creators).' -ForegroundColor Yellow
  Write-Host "Put FIREBASE_SERVICE_ACCOUNT=... in $envFile (copy it from Render > tree-host-web > Environment)," -ForegroundColor Yellow
  Write-Host 'or save the key file as tree-host-firebase.json next to Start-Demo.bat, then run this again.' -ForegroundColor Yellow
  exit 1
}
$env:NODE_ENV = 'production'
$env:TREEHOST_PORT = "$Port"
$env:TREEHOST_DATA = $Data
$env:TREEHOST_TEAM = '1'
$env:TREEHOST_PUBLIC_URL = "https://$Hostname"
$env:TREEHOST_SEO_BASE = "https://$Hostname"
$env:TREEHOST_GAME_HOST = $Hostname
$env:TREEHOST_ADMIN_EMAILS = 'daniel@treehost.online'
$env:TREEHOST_TRUST_CLOUDFLARE = '1'
$env:TREEHOST_DISCORD_INVITE = 'https://discord.gg/a37pbwajKd'
$env:TREEHOST_YOUTUBE_URL = 'https://www.youtube.com/@TreeHost'
$env:TREEHOST_STAGING = '1'
$env:TREEHOST_PRELAUNCH = '1'
$env:TREEHOST_ISOLATION = 'docker' # staging blocks servers anyway; never run one unisolated on this PC
$env:TREEHOST_PORTS = '27000-27019'
if (-not $env:FIREBASE_AUTH_DOMAIN) { $env:FIREBASE_AUTH_DOMAIN = 'tree-host.firebaseapp.com' }
if (-not $env:FIREBASE_PROJECT_ID) { $env:FIREBASE_PROJECT_ID = 'tree-host' }
if (-not $env:FIREBASE_DATABASE_URL) { $env:FIREBASE_DATABASE_URL = 'https://tree-host-default-rtdb.firebaseio.com' }
if (-not $env:BILLING_CURRENCY) { $env:BILLING_CURRENCY = 'usd' }
if (-not $env:STRIPE_SECRET_KEY) { $env:BILLING_DEMO = '1' }

# ---- Run: the tunnel in the background, Tree Host in this window ----
$tunnelLog = Join-Path $Data 'tunnel.log'
$tp = Start-Process -FilePath $Cloudflared -ArgumentList 'tunnel', '--no-autoupdate', '--config', $config, '--logfile', $tunnelLog, 'run', $Tunnel -WindowStyle Hidden -PassThru
$host.UI.RawUI.WindowTitle = 'Tree Host demo site'
Write-Host ''
Write-Host "Tree Host demo: https://$Hostname  (keep this window open; Ctrl+C stops it)" -ForegroundColor Green
Write-Host ''
try {
  Set-Location $App
  node src/server.js
} finally {
  Stop-Process -Id $tp.Id -Force -ErrorAction SilentlyContinue
}
