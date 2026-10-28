@echo off
rem Tree Host stream music: the original Tree Host tracks, shuffled, on repeat. See player.ps1 for the keys.
title Tree Host Stream Music
powershell -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0player.ps1" %*
