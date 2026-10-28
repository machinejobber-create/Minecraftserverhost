@echo off
rem The demo site (demo.treehost.online) on this PC instead of Render, through a Cloudflare tunnel. See tools\Start-Demo.ps1.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\Start-Demo.ps1" %*
pause
