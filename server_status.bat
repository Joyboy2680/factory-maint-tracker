@echo off
REM ============================================================
REM  Is the server running? Since it runs with no window, this is
REM  how you check. Shows the node process, the port, the watchdog,
REM  and the last lines of the restart log.
REM
REM  Thai notes: docs/auto-restart.md
REM ============================================================
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
 "$n=Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*server.js*' };" ^
 "if($n){ Write-Host ('[OK] server is running - pid ' + $n.ProcessId) -ForegroundColor Green } else { Write-Host '[X] server is NOT running' -ForegroundColor Red };" ^
 "$p=Get-NetTCPConnection -State Listen -LocalPort 3000 -ErrorAction SilentlyContinue;" ^
 "if($p){ Write-Host '[OK] port 3000 is listening' -ForegroundColor Green } else { Write-Host '[X] nothing is listening on port 3000' -ForegroundColor Red };" ^
 "$w=Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.CommandLine -like '*watchdog.ps1*' -and $_.CommandLine -notlike '*-Command*' };" ^
 "if($w){ Write-Host ('[OK] watchdog is running - pid ' + $w.ProcessId) -ForegroundColor Green } else { Write-Host '[!] watchdog is NOT running - the server will not come back if it crashes' -ForegroundColor Yellow };" ^
 "Write-Host ''; Write-Host '--- last restart events ---';" ^
 "if(Test-Path server_watchdog.log){ Get-Content server_watchdog.log -Tail 8 } else { Write-Host '(no log yet)' }"
echo.
pause
