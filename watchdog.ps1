# ============================================================
#  Daily Check Machine - server watchdog (AUTO-RESTART)
#
#  Keeps "node server.js" alive. If it crashes or exits with a
#  non-zero code, it is started again. A clean exit (code 0, i.e.
#  someone stopped it on purpose) ends the watchdog too.
#
#  Server output  -> server.out.log (stdout+stderr, appended)
#  Restart events -> server_watchdog.log
#
#  Normally launched by start_forever.bat, which is what
#  install_autostart.bat registers to run at logon.
#
#  ASCII only on purpose: Windows PowerShell 5.1 reads .ps1 as ANSI
#  and mangles Thai in string literals into a parse error.
#  Thai notes: docs/auto-restart.md
# ============================================================
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $here

$wdLog  = Join-Path $here "server_watchdog.log"
$outLog = Join-Path $here "server.out.log"
# (stderr goes into the same file as stdout, so a crash reason sits
#  right under the last normal line, in order)

function Note([string]$msg) {
  $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
  Write-Host $line
  try { Add-Content -Path $wdLog -Value $line -Encoding UTF8 } catch {}
}

# Consecutive *fast* failures only. A server that ran fine for a
# while and then died resets the counter, so a one-off crash after
# months of uptime restarts immediately instead of waiting a minute.
$fails = 0
$FAST_SEC   = 30    # died sooner than this = "fast failure"
$WAIT_SHORT = 5
$WAIT_LONG  = 60
$FAST_LIMIT = 4     # this many fast failures in a row -> back off

# Hang check (17 Nov 2026). node can be alive but never answer again (an endless
# loop, a sync call that never returns) and then nobody restarts it. So we ask
# GET /api/health every PROBE_SEC and kill node when it has not answered ONCE for
# HANG_MIN minutes (and at least HANG_PROBES probes in a row failed).
# Why so long: this PC is short on RAM and node regularly freezes 2-22 minutes
# while Windows pages, then recovers by itself (server.out.log "[slow]" lines,
# 1334.9 s on 17 Nov). Killing it then only adds a restart that itself takes
# minutes under the same RAM pressure. Do not lower HANG_MIN below the longest
# self-recovering freeze in the log. The probe count guards against this script
# itself being paged out: the clock jumps, but the probes did not happen.
$PORT          = if ($env:PORT) { [int]$env:PORT } else { 3000 }
$HEALTH_URL    = "http://127.0.0.1:$PORT/api/health"
$PROBE_SEC     = 30
$PROBE_TIMEOUT = 10000   # ms
$HANG_MIN      = 30
$HANG_PROBES   = 40
$NOTE_MIN      = 5       # write one "not answering" line after this many minutes

function Test-Alive {
  try {
    $req = [System.Net.HttpWebRequest]::Create($HEALTH_URL)
    $req.Timeout = $PROBE_TIMEOUT
    $req.ReadWriteTimeout = $PROBE_TIMEOUT
    $res = $req.GetResponse()
    $ok = ([int]$res.StatusCode -eq 200)
    $res.Close()
    return $ok
  } catch { return $false }
}

function Get-NodeInfo([int]$cmdPid) {
  try {
    $n = Get-CimInstance Win32_Process -Filter "ParentProcessId=$cmdPid AND Name='node.exe'" | Select-Object -First 1
    $os = Get-CimInstance Win32_OperatingSystem
    $free = [int]($os.FreePhysicalMemory / 1KB)
    if (-not $n) { return "node not found, free RAM ${free}MB" }
    $gp = Get-Process -Id $n.ProcessId -ErrorAction Stop
    return ("node pid {0} cpu {1:N0}s ram {2}MB, free RAM {3}MB" -f $n.ProcessId, $gp.CPU, [int]($gp.WorkingSet64 / 1MB), $free)
  } catch { return "no info" }
}

# Only ever one watchdog. Two of them fight over port 3000: the loser
# crashes on EADDRINUSE every 5 seconds forever and floods the log,
# while the log makes it look like the server itself is broken.
# (Happens easily - a stale watchdog from before plus a fresh task run.)
# The -notlike '*-Command*' matters: server_status.bat / server_stop.bat run
# PowerShell with the text "watchdog.ps1" inside their -Command string, so a
# plain name match counts THEM as a watchdog and makes the real one bow out.
$mine = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
        Where-Object { $_.CommandLine -like '*watchdog.ps1*' -and $_.CommandLine -notlike '*-Command*' -and $_.ProcessId -ne $PID }
if ($mine) {
  # The scheduled task starts a watchdog every 10 minutes on purpose (it revives a
  # killed one). Finding one already running is the normal case, so say nothing:
  # logging it here wrote 144 identical lines a day into server_watchdog.log.
  exit 0
}

# Log rotation (checked every time the server (re)starts). server.out.log is
# held open by cmd while node runs, so it can only be rotated between runs.
# Keeps the current file + 2 old ones (.1 newest, .2 oldest).
function Rotate([string]$file, [long]$maxBytes) {
  try {
    if (-not (Test-Path $file)) { return }
    if ((Get-Item $file).Length -lt $maxBytes) { return }
    if (Test-Path "$file.2") { Remove-Item "$file.2" -Force }
    if (Test-Path "$file.1") { Move-Item "$file.1" "$file.2" -Force }
    Move-Item $file "$file.1" -Force
  } catch {}
}

Rotate $wdLog (1MB)
Note "watchdog started (pid $PID)"

while ($true) {
  Rotate $outLog (5MB)
  Rotate $wdLog (1MB)
  Note "starting server.js"
  $t0 = Get-Date

  # Let cmd.exe do the redirection, not PowerShell. Two reasons,
  # both found the hard way:
  #   - Start-Process -RedirectStandardOutput TRUNCATES the log on
  #     every restart, and appending is the point of these logs.
  #   - PowerShell's own ">>"/"*>>" re-encodes the bytes (Thai in the
  #     server banner comes out as garbage) and wraps anything node
  #     writes to stderr in a NativeCommandError block.
  # cmd's ">>" appends raw bytes and cares about neither.
  # Start-Process (not "& cmd") so this loop stays free to run the hang check
  # while node runs. Still cmd doing the ">>" for the reasons above.
  $p = Start-Process -FilePath "cmd.exe" -ArgumentList "/c node --max-old-space-size=8192 server.js >> ""$outLog"" 2>&1" -NoNewWindow -PassThru
  $null = $p.Handle   # PowerShell quirk: without touching Handle, ExitCode stays empty
  $lastOk = Get-Date; $missed = 0; $noted = $false; $killed = $false
  while (-not $p.WaitForExit($PROBE_SEC * 1000)) {
    if ($killed) { continue }
    if (Test-Alive) {
      if ($noted) { Note ("server answers again after {0:N0} min" -f ((Get-Date) - $lastOk).TotalMinutes) }
      $lastOk = Get-Date; $missed = 0; $noted = $false
      continue
    }
    $missed++
    $quiet = ((Get-Date) - $lastOk).TotalMinutes
    if (-not $noted -and $quiet -ge $NOTE_MIN) {
      $noted = $true
      Note ("server not answering for {0:N0} min - waiting, restart only after {1} min ({2})" -f $quiet, $HANG_MIN, (Get-NodeInfo $p.Id))
    }
    if ($missed -ge $HANG_PROBES -and $quiet -ge $HANG_MIN) {
      $why = "HANG: no answer for {0:N0} min, {1} probes failed - killing node to restart it ({2})" -f $quiet, $missed, (Get-NodeInfo $p.Id)
      Note $why
      # server.js reads this on its next start, mails the central recipients once,
      # then renames it to hang_restart.txt.sent (reportHangRestart in server.js)
      try { Set-Content -Path (Join-Path $here "hang_restart.txt") -Value ("[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $why) -Encoding ASCII } catch {}
      # try: with ErrorActionPreference=Stop, PS 5.1 turns taskkill's stderr into a throw
      try { & taskkill.exe /T /F /PID $p.Id 2>&1 | Out-Null } catch {}
      $killed = $true
    }
  }
  $code = $p.ExitCode
  if ($killed -and $code -eq 0) { $code = 1 }   # our own kill must never read as "stopped on purpose"
  $ran  = [int]((Get-Date) - $t0).TotalSeconds

  Note ("server.js exited (code {0}) after {1}s" -f $code, $ran)

  if ($code -eq 0) { Note "clean exit - watchdog stops here"; break }

  if ($ran -lt $FAST_SEC) { $fails++ } else { $fails = 0 }

  if ($fails -ge $FAST_LIMIT) {
    Note ("{0} fast failures in a row - waiting {1}s (port 3000 busy? syntax error? check server.out.log)" -f $fails, $WAIT_LONG)
    Start-Sleep -Seconds $WAIT_LONG
  } else {
    Start-Sleep -Seconds $WAIT_SHORT
  }
}
