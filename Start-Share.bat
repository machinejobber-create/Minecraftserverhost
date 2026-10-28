@echo off
setlocal
title Tree Host (LAN share)
cd /d "%~dp0"

rem ============ Node.js (installed automatically if missing) ============
where node >nul 2>nul
if not errorlevel 1 goto node_ok
if exist "%ProgramFiles%\nodejs\node.exe" goto node_path
echo.
echo  Node.js is needed and is not installed yet. Installing it now...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\install-node.ps1"
if not exist "%ProgramFiles%\nodejs\node.exe" goto node_fail
:node_path
set "PATH=%ProgramFiles%\nodejs;%PATH%"
:node_ok

rem ============ Optional settings (copy test-site.env.example to test-site.env) ============
if exist "%~dp0test-site.env" (
  for /f "usebackq eol=# tokens=1,* delims==" %%a in ("%~dp0test-site.env") do if not "%%b"=="" set "%%a=%%b"
)

rem ============ Find this PC's LAN IP ============
for /f %%i in ('powershell -NoProfile -Command "& { try { (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Sort-Object InterfaceMetric | Select-Object -First 1).IPAddress } catch { '127.0.0.1' } }"') do set "LOCAL_IP=%%i"
if not defined LOCAL_IP set "LOCAL_IP=127.0.0.1"

rem ============ Site settings ============
rem TEAM=1 binds to all interfaces (0.0.0.0) and allows connections from other PCs.
set "TREEHOST_TEAM=1"
set "TREEHOST_DATA=%~dp0share-data"
if not defined TREEHOST_PUBLIC_URL set "TREEHOST_PUBLIC_URL=http://%LOCAL_IP%:8766"
if not defined TREEHOST_GAME_HOST set "TREEHOST_GAME_HOST=%LOCAL_IP%"
if not defined TREEHOST_ISOLATION set "TREEHOST_ISOLATION=auto"
rem Allow customer servers to run without Docker (LAN test mode — real site always uses Docker).
set "TREEHOST_ALLOW_UNSAFE=1"

rem ============ Disable Firebase: sign-in uses local files only ============
set "FIREBASE_API_KEY="
set "FIREBASE_AUTH_DOMAIN="
set "FIREBASE_PROJECT_ID="
set "FIREBASE_DATABASE_URL="
set "FIREBASE_APP_ID="
set "FIREBASE_SERVICE_ACCOUNT_FILE="

rem ============ Payments ============
if defined STRIPE_SECRET_KEY (
  echo %STRIPE_SECRET_KEY% | findstr /b "sk_live_ rk_live_" >nul && (
    echo.
    echo  test-site.env has a LIVE Stripe key. Use your TEST key ^(sk_test_...^) on this PC.
    pause
    exit /b 1
  )
) else (
  set "BILLING_DEMO=1"
)

echo.
echo  Tree Host  -  LAN share
echo  ─────────────────────────────────────────────────────────────
echo.
echo  Share this address with people on your network:
echo.
echo    http://%LOCAL_IP%:8766
echo.
echo  The first person to sign up gets Owner. To set a specific
echo  owner email, add  TREEHOST_ADMIN_EMAILS=you@email.com
echo  to test-site.env and restart.
echo.
echo  Port 8766 must be open in Windows Firewall.
echo  To open it, run this in an admin terminal:
echo    netsh advfirewall firewall add rule name="Tree Host" protocol=TCP dir=in localport=8766 action=allow
echo.
echo  ─────────────────────────────────────────────────────────────
echo.

start "" "http://%LOCAL_IP%:8766"
node src\server.js %*
if errorlevel 1 pause
exit /b

:node_fail
echo.
echo  Could not install Node.js automatically.
echo  Install the LTS version from https://nodejs.org, then run Start-Share.bat again.
pause
exit /b 1
