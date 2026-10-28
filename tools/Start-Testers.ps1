
# ============================================================
# TREE HOST - PRIVATE TESTER ENVIRONMENT
# ============================================================
#
# Runs a private Tree Host for invited testers on this PC.
#
# Dashboard:
#   https://testers.treehost.online
#
# Cloudflare:
#   Tunnel: treehost-testers
#   Hostname: testers.treehost.online
#   Local service: http://127.0.0.1:8770
#
# Features:
#   - Permanent Cloudflare domain (no Quick Tunnel).
#   - Private registration using tester invite code.
#   - Isolated Docker Minecraft servers.
#   - Game ports 26000-26019.
#   - Automatic playit.gg integration.
#   - Free demo billing.
#   - Persistent tester accounts and data.
#   - Testers' servers are never deleted on a schedule; they keep them until they delete them.
#   - Persistent tester accounts, servers and data (nothing is deleted on a schedule).
#   - Production Firebase, Stripe and email credentials removed.
#
# Run:
#   Start-Testers.bat
#
# Or:
#   powershell -ExecutionPolicy Bypass -File tools\Start-Testers.ps1
#
# Ctrl+C stops the environment.
#
# ============================================================

param(
    [string]$Data = 'D:\tree-host-testers',

    [int]$Port = 8770,

    [string]$GamePorts = '26000-26019',

    [string]$Cloudflared = 'D:\cloudflared\cloudflared.exe',

    [string]$Playitd = 'C:\Program Files\playit_gg\bin\playitd.exe',

    [string]$TunnelName = 'treehost-testers',

    [string]$TesterDomain = 'testers.treehost.online',

    [string]$TunnelTokenFile = '',

    # Stop the detached server this script started (and its playit agent), then exit.
    [switch]$Stop
)

$ErrorActionPreference = 'Stop'

# ============================================================
# INITIALIZATION
# ============================================================

$App = Split-Path $PSScriptRoot -Parent

New-Item -ItemType Directory -Force $Data | Out-Null

# ------------------------------------------------------------
# -Stop: shut down what a previous run left behind.
# ------------------------------------------------------------
# The Node server is started DETACHED (see the bottom of this script): it keeps running after
# this window closes, which is what testers need. -Stop is how you turn it back off - there is
# no Ctrl+C to catch because nothing is in the foreground any more.

if ($Stop) {

    $pidFile = Join-Path $Data 'treehost-node.pid'

    if (Test-Path $pidFile) {
        $nodePid = [int](Get-Content $pidFile -Raw).Trim()
        $proc = Get-Process -Id $nodePid -ErrorAction SilentlyContinue
        if ($proc) {
            Write-Host "[Stop] Stopping Tree Host (PID $nodePid)..." -ForegroundColor Yellow
            Stop-Process -Id $nodePid -Force
        }
        Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    }
    else {
        Write-Host '[Stop] No PID file found; nothing this script started appears to be running.' -ForegroundColor Gray
    }

    # The playit agent this script starts is hidden but still ours: it carries our pipe name.
    Get-CimInstance Win32_Process -Filter "Name='playitd.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match 'playitd-treehost' } |
        ForEach-Object {
            Write-Host "[Stop] Stopping playit agent (PID $($_.ProcessId))..." -ForegroundColor Gray
            Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        }

    Write-Host '[Stop] Done. The Cloudflare tunnel is a service and was left running.' -ForegroundColor Green
    exit 0
}

if ([string]::IsNullOrWhiteSpace($TunnelTokenFile)) {
    $TunnelTokenFile = Join-Path $Data 'cloudflared-tunnel-token.txt'
}

$env:TREEHOST_PUBLIC_URL = "https://$TesterDomain"

$tunnel = $null
$agent = $null
$locationPushed = $false

Write-Host ''
Write-Host '============================================' -ForegroundColor DarkGreen
Write-Host '       TREE HOST PRIVATE TEST ENVIRONMENT' -ForegroundColor Green
Write-Host '============================================' -ForegroundColor DarkGreen
Write-Host ''
Write-Host "Dashboard: $($env:TREEHOST_PUBLIC_URL)" -ForegroundColor Cyan
Write-Host "Data:      $Data" -ForegroundColor Gray
Write-Host ''

# ============================================================
# VALIDATE REQUIRED FILES
# ============================================================

if (-not (Test-Path $Cloudflared)) {
    throw "cloudflared.exe not found: $Cloudflared"
}

# A tunnel token is OPTIONAL. The tunnel is remotely managed in Cloudflare and on this machine
# it normally runs as the installed cloudflared Windows service, which keeps its own token under
# C:\ProgramData\cloudflared\token (ACL-protected, and neither readable nor needed from here).
# A token file is only consulted when no connector is already live for the tunnel - see the
# CLOUDFLARE NAMED TUNNEL section below.

$TunnelToken = $null

if (Test-Path $TunnelTokenFile) {

    $TunnelToken = (Get-Content $TunnelTokenFile -Raw).Trim()

    if ([string]::IsNullOrWhiteSpace($TunnelToken)) {
        Write-Host '[Cloudflare] Tunnel token file is empty; ignoring it.' -ForegroundColor Yellow
        $TunnelToken = $null
    }
}

# ============================================================
# DOCKER
# ============================================================

function Test-Docker {
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'

    try {
        docker info *> $null
        return $LASTEXITCODE -eq 0
    }
    catch {
        return $false
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }
}

if (-not (Test-Docker)) {

    Write-Host '[Docker] Starting Docker Desktop...' -ForegroundColor Yellow

    $DockerDesktop = 'C:\Program Files\Docker\Docker\Docker Desktop.exe'

    if (-not (Test-Path $DockerDesktop)) {
        throw "Docker Desktop not found: $DockerDesktop"
    }

    Start-Process $DockerDesktop

    $ready = $false

    for ($i = 0; $i -lt 60 -and -not $ready; $i++) {

        Start-Sleep -Seconds 3

        $ready = Test-Docker

        if ($ready) {
            Write-Host '[Docker] Engine is running.' -ForegroundColor Green
        }
    }

    if (-not $ready) {
        throw 'Docker Desktop failed to start. Check Docker Desktop and try again.'
    }
}
else {
    Write-Host '[Docker] Engine already running.' -ForegroundColor Green
}

# ============================================================
# PERSISTENT TESTER INVITE CODE
# ============================================================

$codeFile = Join-Path $Data 'tester-code.txt'

if (-not (Test-Path $codeFile)) {

    Write-Host '[Registration] Generating tester invite code...' -ForegroundColor Yellow

    $chars = 'abcdefghjkmnpqrstuvwxyz23456789'.ToCharArray()

    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()

    $bytes = New-Object byte[] 12

    $rng.GetBytes($bytes)

    $code = -join (
        $bytes | ForEach-Object {
            $chars[$_ % $chars.Length]
        }
    )

    $code | Set-Content -Encoding ascii -NoNewline $codeFile

    $rng.Dispose()
}
else {
    $code = (Get-Content $codeFile -Raw).Trim()
}

if ([string]::IsNullOrWhiteSpace($code)) {
    throw 'Tester registration code is empty.'
}

Write-Host '[Registration] Persistent invite code loaded.' -ForegroundColor Green

# ============================================================
# PLAYIT.GG CONFIGURATION
# ============================================================

$playitKey = Join-Path $Data 'playit\playit.toml'

$agent = $null

$playitAvailable = (
    (Test-Path $playitKey) -and
    (Test-Path $Playitd)
)

$ip = $null

if (-not $playitAvailable) {

    Write-Host '[Game Networking] playit.gg is not configured.' -ForegroundColor Yellow

    Write-Host '[Game Networking] Detecting public IP...' -ForegroundColor Yellow

    try {
        $ip = (Invoke-RestMethod `
            -TimeoutSec 15 `
            'https://api.ipify.org').Trim()
    }
    catch {
        throw 'Unable to detect public IP. Configure playit.gg or check your internet connection.'
    }

    Write-Host "[Game Networking] Public IP detected: $ip" -ForegroundColor Green
}

# ============================================================
# START CLOUDFLARE NAMED TUNNEL
# ============================================================

Write-Host ''
Write-Host '[Cloudflare] Checking tunnel...' -ForegroundColor Cyan

$tunnelLog = Join-Path $Data 'tunnel.log'

$cloudflaredVersion = (& $Cloudflared --version 2>&1 | Out-String)

Write-Host "[Cloudflare] $($cloudflaredVersion.Trim())" -ForegroundColor Gray

# Ask Cloudflare how many connector connections this named tunnel already has.
# Returns -1 when the tunnel cannot be queried at all (cloudflared not logged in on this
# account, no cert.pem, or no network), which is a different case from 0 - a real
# "the tunnel exists but nothing is serving it".

function Get-TunnelConnections {

    param(
        [string]$Exe,
        [string]$Name
    )

    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'

    try {
        $listRaw = & $Exe tunnel --output json list 2>$null | Out-String

        if ([string]::IsNullOrWhiteSpace($listRaw)) {
            return -1
        }

        $list = $listRaw | ConvertFrom-Json

        foreach ($entry in $list) {
            if ($entry.name -eq $Name) {
                return @($entry.connections).Count
            }
        }

        return -1
    }
    catch {
        return -1
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }
}

function Get-TunnelId {

    param(
        [string]$Exe,
        [string]$Name
    )

    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'

    try {
        $listRaw = & $Exe tunnel --output json list 2>$null | Out-String

        if ([string]::IsNullOrWhiteSpace($listRaw)) {
            return $null
        }

        foreach ($entry in ($listRaw | ConvertFrom-Json)) {
            if ($entry.name -eq $Name) {
                return $entry.id
            }
        }

        return $null
    }
    catch {
        return $null
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }
}

$connections = Get-TunnelConnections -Exe $Cloudflared -Name $TunnelName

# ------------------------------------------------------------
# 1. Already connected: reuse it.
# ------------------------------------------------------------
# On this machine the tunnel runs as the installed cloudflared Windows service, which holds its
# own token. Starting a second cloudflared here would register a redundant replica and would
# need a token this script has no reason to hold, so when a connector is live we leave it alone.

if ($connections -gt 0) {

    Write-Host "[Cloudflare] Tunnel '$TunnelName' is already up ($connections connector connections)." -ForegroundColor Green

    $cloudflaredService = Get-Service -Name 'cloudflared' -ErrorAction SilentlyContinue

    if ($cloudflaredService -and $cloudflaredService.Status -eq 'Running') {
        Write-Host '[Cloudflare] Served by the installed cloudflared service.' -ForegroundColor Gray
    }

    Write-Host '[Cloudflare] Reusing the existing connector; not starting a replica.' -ForegroundColor Gray
}
else {

    # --------------------------------------------------------
    # 2. Not connected: try the installed service first.
    # --------------------------------------------------------
    # The service already has the tunnel's credentials, so starting it is always preferable to
    # standing up a replica from a token file this script would otherwise have to be handed.

    if ($connections -eq 0) {
        Write-Host "[Cloudflare] Tunnel '$TunnelName' exists but has no live connector." -ForegroundColor Yellow
    }
    else {
        Write-Host "[Cloudflare] Could not query tunnel '$TunnelName'." -ForegroundColor Yellow
        Write-Host '[Cloudflare] cloudflared may not be logged in on this account.' -ForegroundColor Gray
    }

    $cloudflaredService = Get-Service -Name 'cloudflared' -ErrorAction SilentlyContinue

    if ($cloudflaredService -and $cloudflaredService.Status -ne 'Running') {

        Write-Host '[Cloudflare] Starting the installed cloudflared service...' -ForegroundColor Yellow

        try {
            Start-Service -Name 'cloudflared' -ErrorAction Stop

            Start-Sleep -Seconds 6

            $connections = Get-TunnelConnections -Exe $Cloudflared -Name $TunnelName

            if ($connections -gt 0) {
                Write-Host '[Cloudflare] Service connected.' -ForegroundColor Green
            }
        }
        catch {
            Write-Host "[Cloudflare] Could not start the service: $($_.Exception.Message)" -ForegroundColor Yellow
            Write-Host '[Cloudflare] Starting a Windows service needs an elevated shell.' -ForegroundColor Gray
        }
    }

    # --------------------------------------------------------
    # 3. Still nothing: run our own replica, if we hold a secret for it.
    # --------------------------------------------------------

    if ($connections -le 0) {

        $credentialsFile = $null

        $tunnelId = Get-TunnelId -Exe $Cloudflared -Name $TunnelName

        if ($tunnelId) {

            $candidate = Join-Path $env:USERPROFILE ".cloudflared\$tunnelId.json"

            if (Test-Path $candidate) {
                $credentialsFile = $candidate
            }
        }

        if ((-not $TunnelToken) -and (-not $credentialsFile)) {

            throw @"
No live Cloudflare connector for tunnel '$TunnelName', and no local credential to start one.

Pick ONE of these:

  A. Start the installed connector (preferred - it already holds the tunnel token):
       Run this script from an elevated PowerShell, or run:
         Start-Service cloudflared

  B. Give this script its own replica token:
       Cloudflare dashboard -> Networking -> Tunnels -> $TunnelName -> Add a replica,
       then save ONLY the token into:
         $TunnelTokenFile

Nothing was started, and no tester data was touched.
"@
        }

        Remove-Item $tunnelLog -ErrorAction SilentlyContinue

        if ($TunnelToken) {

            Write-Host '[Cloudflare] Starting a replica from the local token file...' -ForegroundColor Yellow

            # --token-file requires cloudflared 2025.4.0 or newer. The token is passed by path,
            # so it never lands in the process table or in any log.

            $tunnelArguments = @(
                'tunnel'
                '--no-autoupdate'
                '--logfile'
                "`"$tunnelLog`""
                'run'
                '--token-file'
                "`"$TunnelTokenFile`""
            )
        }
        else {

            Write-Host '[Cloudflare] Starting a replica from the local credentials file...' -ForegroundColor Yellow

            # A tunnel started from a credentials file is locally managed, so it has no ingress
            # config of its own and must be told where its origin is.

            $tunnelArguments = @(
                'tunnel'
                '--no-autoupdate'
                '--logfile'
                "`"$tunnelLog`""
                'run'
                '--credentials-file'
                "`"$credentialsFile`""
                '--url'
                "http://127.0.0.1:$Port"
                $TunnelName
            )
        }

        $tunnel = Start-Process `
            -FilePath $Cloudflared `
            -ArgumentList $tunnelArguments `
            -WindowStyle Hidden `
            -PassThru

        # Give cloudflared time to register with the edge.

        $cloudflareReady = $false

        for ($i = 0; $i -lt 30; $i++) {

            Start-Sleep -Seconds 1

            if ($tunnel.HasExited) {
                break
            }

            if (Test-Path $tunnelLog) {

                $logContent = Get-Content $tunnelLog -Raw -ErrorAction SilentlyContinue

                if ($logContent -match 'Registered tunnel connection') {
                    $cloudflareReady = $true
                    break
                }
            }
        }

        if ($tunnel.HasExited) {

            $errorDetails = ''

            if (Test-Path $tunnelLog) {
                $errorDetails = Get-Content $tunnelLog -Raw
            }

            throw "Cloudflare tunnel exited unexpectedly.`n$errorDetails"
        }

        if ($cloudflareReady) {
            Write-Host '[Cloudflare] Replica connected successfully.' -ForegroundColor Green
        }
        else {
            Write-Host '[Cloudflare] Process started; waiting for connection.' -ForegroundColor Yellow
            Write-Host "[Cloudflare] Check log: $tunnelLog" -ForegroundColor Gray
        }
    }
}

Write-Host "[Cloudflare] Public URL: https://$TesterDomain" -ForegroundColor Green
Write-Host "[Cloudflare] Origin:     http://127.0.0.1:$Port" -ForegroundColor Gray

# ============================================================
# START TREE HOST PLAYIT AGENT
# ============================================================

if ($playitAvailable) {

    Write-Host ''
    Write-Host '[playit.gg] Starting Tree Host agent...' -ForegroundColor Cyan

    $playitLog = Join-Path $Data 'playit\agent.log'

    New-Item `
        -ItemType Directory `
        -Force `
        (Split-Path $playitLog -Parent) | Out-Null

    # An agent from an earlier run may still be alive (it is detached, so it survives this
    # script). It holds our named pipe, so a second copy would just exit - reuse it instead.
    $existingAgent = Get-CimInstance Win32_Process -Filter "Name='playitd.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match 'playitd-treehost' } |
        Select-Object -First 1

    if ($existingAgent) {
        Write-Host "[playit.gg] Agent already running (PID $($existingAgent.ProcessId)); reusing it." -ForegroundColor Green
        $agent = $null   # not ours to stop, but playit IS available - see $playitReady below
        $playitReady = $true
    }
    else {

    $agentArguments = @(
        '--secret-path'
        "`"$playitKey`""
        '--socket-path'
        '\\.\pipe\playitd-treehost'
        '--log-path'
        "`"$playitLog`""
    )

    $agent = Start-Process `
        -FilePath $Playitd `
        -ArgumentList $agentArguments `
        -WindowStyle Hidden `
        -PassThru

    Start-Sleep -Seconds 3

    if ($agent.HasExited) {

        Write-Host '[playit.gg] Agent exited. Using public IP fallback.' -ForegroundColor Yellow

        $agent = $null

        if (-not $ip) {
            $ip = (Invoke-RestMethod -TimeoutSec 15 'https://api.ipify.org').Trim()
        }
    }
    else {
        Write-Host '[playit.gg] Agent started.' -ForegroundColor Green
        $playitReady = $true
    }
    }
}
else {
    Write-Host '[playit.gg] No agent configuration found.' -ForegroundColor Yellow
}

$playitReady = [bool]$playitReady

# ============================================================
# CLEAN ENVIRONMENT
# ============================================================

Write-Host ''
Write-Host '[Environment] Preparing isolated tester configuration...' -ForegroundColor Cyan

# Remove inherited production credentials and configuration.

Get-ChildItem env: |
    Where-Object {
        $_.Name -match '^(TREEHOST_|MCPT_|FIREBASE|STRIPE|RESEND|BILLING_|MAIL_)'
    } |
    ForEach-Object {
        Remove-Item "env:$($_.Name)" -ErrorAction SilentlyContinue
    }

# ============================================================
# TREE HOST ENVIRONMENT VARIABLES
# ============================================================

$env:TREEHOST_PUBLIC_URL = "https://$TesterDomain"

$env:TREEHOST_PORT = "$Port"

$env:TREEHOST_PORTS = $GamePorts

$env:TREEHOST_DATA = $Data

$env:TREEHOST_TEST_SITE = '1'

$env:TREEHOST_FUND_URL = 'https://demo.treehost.online'

$env:TREEHOST_ISOLATION = 'docker'

$env:TREEHOST_TRUST_CLOUDFLARE = '1'

# Staff two-factor sign-in is optional in the test environment.

$env:TREEHOST_STAFF_2FA = '0'

# Only invited testers can register.

$env:TREEHOST_SIGNUP_CODE = $code

# No real payments on the test site, ever: Stripe keys in test-site.env are ignored completely
# (test AND live) so checkout always runs in demo mode. BILLING_DEMO makes plans activate instantly.

$env:BILLING_DEMO = '1'

# test-site.env is the tester environment: every KEY=VALUE line becomes an env var, EXCEPT the
# keys this script owns (ports, data dir, test-site flags, signup code, playit/public-IP choice,
# demo billing) and the Stripe keys, which get their own live-key guard below. This is how the
# testers site gets Firebase, Resend, Cloudflare, Discord and the rest of the demo configuration.
$scriptOwned = @(
    'TREEHOST_PUBLIC_URL', 'TREEHOST_PORT', 'TREEHOST_PORTS', 'TREEHOST_DATA', 'TREEHOST_TEST_SITE',
    'TREEHOST_FUND_URL', 'TREEHOST_ISOLATION', 'TREEHOST_TRUST_CLOUDFLARE', 'TREEHOST_STAFF_2FA',
    'TREEHOST_SIGNUP_CODE', 'TREEHOST_PLAYIT_SECRET_PATH', 'TREEHOST_GAME_HOST', 'BILLING_DEMO',
    'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'
)

$envFile = Join-Path $App 'test-site.env'
if (Test-Path $envFile) {
    $envLines = Get-Content $envFile
    foreach ($line in $envLines) {
        if ($line -match '^\s*#' -or $line -notmatch '=') { continue }
        $i = $line.IndexOf('=')
        $k = $line.Substring(0, $i).Trim()
        $v = $line.Substring($i + 1).Trim()
        if ($scriptOwned -contains $k -or $k -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { continue }
        if ($v.Length -ge 2 -and (($v.StartsWith("'") -and $v.EndsWith("'")) -or ($v.StartsWith('"') -and $v.EndsWith('"')))) {
            $v = $v.Substring(1, $v.Length - 2)
        }
        Set-Item -Path "env:$k" -Value $v
    }
    Write-Host '[Environment] Loaded test-site.env (demo credentials for testers).' -ForegroundColor Green

    # Testers never touch Stripe: any key in test-site.env (test or live) is ignored, demo billing only.
    $sk = ($envLines | Where-Object { $_ -match '^\s*STRIPE_SECRET_KEY\s*=' } | Select-Object -First 1) -replace '^\s*STRIPE_SECRET_KEY\s*=\s*', ''
    if ($sk.Trim().Trim('"').Trim("'")) {
        Write-Host '[Billing] Stripe key in test-site.env ignored - the test site always uses demo billing.' -ForegroundColor Yellow
    }
}

# Game connection configuration.

if ($playitReady) {

    $env:TREEHOST_PLAYIT_SECRET_PATH = $playitKey

    Write-Host '[Environment] Using playit.gg for game connections.' -ForegroundColor Green
}
else {

    $env:TREEHOST_GAME_HOST = $ip

    Write-Host '[Environment] Using public IP for game connections.' -ForegroundColor Yellow
}

# ============================================================
# SAVE TESTER LINKS
# ============================================================

$testerLink = "https://$TesterDomain/dashboard?code=$code"

$playerAddress = if ($agent) {
    'The playit.gg address displayed on each server page.'
}
else {
    "$ip (server ports: $GamePorts)"
}

$links = @"
==================================================
TREE HOST PRIVATE TESTER ENVIRONMENT
==================================================

Started: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')

Dashboard:
https://$TesterDomain

Tester registration link:
$testerLink

Registration:
Invite code required.

Players join at:
$playerAddress

Cloudflare:
Tunnel: $TunnelName
Hostname: $TesterDomain
Local service: http://127.0.0.1:$Port

Game ports:
$GamePorts

Docker isolation:
Enabled

Billing:
Demo mode (no real payments)

Server resets:
None - testers keep their servers until they delete them.

Data directory:
$Data

Stream overlays:
Hosted on demo.treehost.online

==================================================
"@

$linksFile = Join-Path $Data 'links.txt'

$links | Set-Content -Encoding utf8 $linksFile

Write-Host ''
Write-Host $links -ForegroundColor Green

Write-Host "Links saved to: $linksFile" -ForegroundColor Gray

# ============================================================
# START TREE HOST SERVER
# ============================================================

Write-Host ''
Write-Host '============================================' -ForegroundColor Green
Write-Host '       STARTING TREE HOST TEST SERVER' -ForegroundColor Green
Write-Host '============================================' -ForegroundColor Green
Write-Host ''

try {

    Push-Location $App

    $locationPushed = $true

    Write-Host "[Tree Host] Application directory: $App" -ForegroundColor Gray

    Write-Host '[Tree Host] Starting Node.js server...' -ForegroundColor Cyan

    # End-to-end self check: once the app is listening locally, confirm that the PUBLIC hostname
    # reaches it too. A tunnel can be happily connected and still serve nothing if Cloudflare
    # routes that hostname to a different tunnel, which looks identical from in here.

    $nodeLog = Join-Path $Data 'treehost.log'
    $nodeErr = Join-Path $Data 'treehost.err.log'
    $pidFile = Join-Path $Data 'treehost-node.pid'

    # Detached on purpose: the site has to stay up after this window closes. Closing the window
    # is safe now - node, the playit agent and the tunnel all outlive this script. To stop it:
    #   powershell -ExecutionPolicy Bypass -File tools\Start-Testers.ps1 -Stop
    $node = Start-Process `
        -FilePath 'node' `
        -ArgumentList 'src/server.js' `
        -WorkingDirectory $App `
        -WindowStyle Hidden `
        -RedirectStandardOutput $nodeLog `
        -RedirectStandardError $nodeErr `
        -PassThru

    $node.Id | Set-Content -Encoding ascii -NoNewline $pidFile

    Write-Host "[Tree Host] Node started detached (PID $($node.Id))." -ForegroundColor Green
    Write-Host "[Tree Host] Logs: $nodeLog" -ForegroundColor Gray
    Write-Host '[Tree Host] This window can be closed - the site keeps running.' -ForegroundColor Gray
    Write-Host '[Tree Host] Stop it later with:  .\Start-Testers.ps1 -Stop' -ForegroundColor Gray

    # Wait for the app to answer locally (first boot can take a while: Docker, jars, world scans).
    $localOk = $false
    for ($i = 0; $i -lt 90 -and -not $localOk -and -not $node.HasExited; $i++) {
        Start-Sleep -Seconds 2
        try {
            Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -TimeoutSec 5 -UseBasicParsing | Out-Null
            $localOk = $true
        }
        catch {
            $resp = $_.Exception.Response
            if ($resp) { $localOk = $true }   # answered at all: it is listening
        }
    }

    if (-not $localOk) {
        Write-Host ''
        Write-Host "[Self check] LOCAL FAIL: nothing answered on http://127.0.0.1:$Port" -ForegroundColor Red
        Write-Host "[Self check] Last log lines:" -ForegroundColor Red
        if (Test-Path $nodeLog) { Get-Content $nodeLog -Tail 25 | ForEach-Object { Write-Host "  $_" -ForegroundColor DarkGray } }
        if (Test-Path $nodeErr) { Get-Content $nodeErr -Tail 15 | ForEach-Object { Write-Host "  $_" -ForegroundColor DarkGray } }
    }
    else {
        Write-Host ''
        Write-Host '[Self check] Local server is up.' -ForegroundColor Green
        try {
            $r = Invoke-WebRequest -Uri "https://$TesterDomain/" -TimeoutSec 25 -UseBasicParsing
            Write-Host "[Self check] OK: https://$TesterDomain -> 127.0.0.1:$Port (HTTP $($r.StatusCode))" -ForegroundColor Green
        }
        catch {
            $resp = $_.Exception.Response
            $code = if ($resp) { [int]$resp.StatusCode } else { 0 }
            if ($code -eq 530 -or $code -eq 502 -or $code -eq 0) {
                Write-Host ''
                Write-Host "[Self check] PUBLIC FAIL: the app answers on 127.0.0.1:$Port, but https://$TesterDomain returned $code." -ForegroundColor Red
                Write-Host '[Self check] The origin is fine, so this is Cloudflare routing - the hostname may be' -ForegroundColor Red
                Write-Host "[Self check] routed to a different tunnel than '$TunnelName'. Check the dashboard." -ForegroundColor Red
            }
            else {
                Write-Host "[Self check] PUBLIC FAIL: https://$TesterDomain returned $code" -ForegroundColor Red
            }
        }
    }

    Write-Host ''
    Write-Host 'The tester environment is running in the background.' -ForegroundColor Green
    Write-Host "Dashboard: https://$TesterDomain" -ForegroundColor Cyan
}
finally {

    # ========================================================
    # CLEANUP - only what this script itself owns and only on a real failure.
    # ========================================================
    # Node, the playit agent and (usually) the tunnel are deliberately left running: they were
    # started detached and the whole point is that they survive this window closing. The finally
    # only runs its stops if we got here through an error before node was launched - after a
    # successful start $node is set and everything is meant to keep going.

    if ($locationPushed) {
        Pop-Location
    }

    if ($selfCheck) {
        Remove-Job -Job $selfCheck -Force -ErrorAction SilentlyContinue
    }
}
