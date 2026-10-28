@echo off
title Tree Host Keep-Alive
color 0A

echo ========================================
echo        TREE HOST KEEP-ALIVE
echo ========================================
echo.
echo  Pings the demo site every 50 seconds so Render's free plan
echo  does not spin it down after 15 minutes of inactivity.
echo  Target: https://demo.treehost.online/api/health
echo  Press Ctrl+C to stop.
echo.

:loop
echo [%date% %time%] Sending request...

curl -s -o NUL -w "HTTP Status: %%{http_code}\n" https://demo.treehost.online/api/health

echo [%date% %time%] Waiting 50 seconds...
echo.

timeout /t 50 /nobreak >nul
goto loop