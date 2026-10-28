@echo off
rem Points OBS at the hosted stream overlays (https://demo.treehost.online/overlay/...) with your private overlay key.
rem Nothing is hosted on this PC any more: it only rewrites OBS's browser source links and reloads them.
rem Needs OBS open (WebSocket server on) and your owner API token in promo\stream-music\site-token.txt.
rem The old local overlay server is still in tools\stream-overlays\serve.js if you ever need it offline.
setlocal
cd /d "%~dp0"
where node >nul 2>nul || set "PATH=%ProgramFiles%\nodejs;%PATH%"
title Tree Host stream overlays
rem Stop the old local overlay server if it's still running from before.
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'stream-overlays[\\/]serve\.js' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
node tools\stream-overlays\use-hosted.js
timeout /t 8 >nul
