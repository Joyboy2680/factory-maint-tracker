@echo off
REM ============================================================
REM  Stop the server properly.
REM
REM  The watchdog must be stopped FIRST - kill node on its own and
REM  the watchdog just starts it again 5 seconds later, which looks
REM  like "it will not die".
REM
REM  It comes back at the next logon (that is the point). To stop
REM  that too, run uninstall_autostart.bat.
REM  Start it again now: schtasks /run /tn "MaintTracker"
REM
REM  Thai notes: docs/auto-restart.md
REM ============================================================
cd /d "%~dp0"
echo Stopping watchdog, then server ...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
 "schtasks /end /tn 'MaintTracker' 2>$null | Out-Null;" ^
 "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.CommandLine -like '*watchdog.ps1*' -and $_.CommandLine -notlike '*-Command*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host ('stopped watchdog pid ' + $_.ProcessId) };" ^
 "Start-Sleep -Milliseconds 500;" ^
 "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*server.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host ('stopped server pid ' + $_.ProcessId) };" ^
 "Start-Sleep -Milliseconds 500;" ^
 "$p=Get-NetTCPConnection -State Listen -LocalPort 3000 -ErrorAction SilentlyContinue;" ^
 "if($p){ Write-Host '[!] something is still listening on port 3000' -ForegroundColor Yellow } else { Write-Host '[OK] stopped' -ForegroundColor Green }"
echo.
pause
