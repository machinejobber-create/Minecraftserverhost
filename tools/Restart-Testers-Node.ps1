# Restarts the testers-site node process with the same environment tools\Start-Testers.ps1
# would give it: its own TREEHOST_* settings plus every KEY=VALUE in test-site.env (the demo
# credentials), minus the keys the script owns and the Stripe keys (live-key guard applies there).
$scriptOwned = @(
    'TREEHOST_PUBLIC_URL', 'TREEHOST_PORT', 'TREEHOST_PORTS', 'TREEHOST_DATA', 'TREEHOST_TEST_SITE',
    'TREEHOST_FUND_URL', 'TREEHOST_ISOLATION', 'TREEHOST_TRUST_CLOUDFLARE', 'TREEHOST_STAFF_2FA',
    'TREEHOST_SIGNUP_CODE', 'TREEHOST_PLAYIT_SECRET_PATH', 'TREEHOST_GAME_HOST', 'BILLING_DEMO',
    'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'
)

$env:TREEHOST_PUBLIC_URL = 'https://testers.treehost.online'
$env:TREEHOST_PORT = '8770'
$env:TREEHOST_PORTS = '26000-26019'
$env:TREEHOST_DATA = 'D:\tree-host-testers'
$env:TREEHOST_TEST_SITE = '1'
$env:TREEHOST_FUND_URL = 'https://demo.treehost.online'
$env:TREEHOST_ISOLATION = 'docker'
$env:TREEHOST_TRUST_CLOUDFLARE = '1'
$env:TREEHOST_STAFF_2FA = '0'
$env:TREEHOST_SIGNUP_CODE = (Get-Content 'D:\tree-host-testers\tester-code.txt' -Raw).Trim()
$env:BILLING_DEMO = '1'
$env:TREEHOST_PLAYIT_SECRET_PATH = 'D:\tree-host-testers\playit\playit.toml'

$envFile = 'D:\Tree Host Updated\Tree-Host\test-site.env'
if (Test-Path $envFile) {
    foreach ($line in (Get-Content $envFile)) {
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

    # Same rule as Start-Testers.ps1: Stripe keys are ignored entirely - the test site is always
    # demo billing, so checkout can never touch Stripe (test or live).
    $envLines = Get-Content $envFile
    $sk = ($envLines | Where-Object { $_ -match '^\s*STRIPE_SECRET_KEY\s*=' } | Select-Object -First 1) -replace '^\s*STRIPE_SECRET_KEY\s*=\s*', ''
    if ($sk.Trim().Trim('"').Trim("'")) {
        Write-Output '[Billing] Stripe key in test-site.env ignored - the test site always uses demo billing.'
    }
}

Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'src/server\.js' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1
$node = Start-Process -FilePath 'node' -ArgumentList 'src/server.js' -WorkingDirectory 'D:\Tree Host Updated\Tree-Host' -WindowStyle Hidden -RedirectStandardOutput 'D:\tree-host-testers\treehost.log' -RedirectStandardError 'D:\tree-host-testers\treehost.err.log' -PassThru
$node.Id | Set-Content -Encoding ascii -NoNewline 'D:\tree-host-testers\treehost-node.pid'
Write-Output "started PID $($node.Id)"
