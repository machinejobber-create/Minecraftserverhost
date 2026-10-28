@echo off
setlocal
title Tree Host (local only)
cd /d "%~dp0"

rem For a developer's own PC: no logins, only reachable from this PC, separate data folder.
where node >nul 2>nul
if not errorlevel 1 goto node_ok
if exist "%ProgramFiles%\nodejs\node.exe" goto node_path
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\install-node.ps1"
if not exist "%ProgramFiles%\nodejs\node.exe" goto node_fail
:node_path
set "PATH=%ProgramFiles%\nodejs;%PATH%"
:node_ok

rem ============ Local-only: disable Firebase so sign-in uses local files ============
set "FIREBASE_API_KEY="
set "FIREBASE_AUTH_DOMAIN="
set "FIREBASE_PROJECT_ID="
set "FIREBASE_DATABASE_URL="
set "FIREBASE_APP_ID="
set "FIREBASE_SERVICE_ACCOUNT_FILE="

rem ============ Data folder ============
set "TREEHOST_DATA=%~dp0local-data"

rem ============ Site URL (shown in the console and used for link generation) ============
if not defined TREEHOST_PUBLIC_URL set "TREEHOST_PUBLIC_URL=http://localhost:8766"

rem ============ Role for new accounts ============
rem Set this to quickly test a specific role without needing an invite or admin email.
rem Values: owner, admin, developer, security, staff, youtuber, customer
rem Leave blank to use normal defaults (first account becomes owner in local mode).
if not defined TREEHOST_DEFAULT_ROLE set "TREEHOST_DEFAULT_ROLE="

rem ============ Minecraft game host ============
rem The address players use to join servers on this machine (localhost for local testing).
if not defined TREEHOST_GAME_HOST set "TREEHOST_GAME_HOST=localhost"

rem ============ Server isolation ============
rem Use Docker when available (same as Start.bat). Without Docker, servers run directly.
if not defined TREEHOST_ISOLATION set "TREEHOST_ISOLATION=auto"

start "" "http://localhost:8766"
node src\server.js %*
if errorlevel 1 pause
exit /b

:node_fail
echo  Could not install Node.js automatically. Install it from https://nodejs.org and try again.
pause
exit /b 1
