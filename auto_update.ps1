# ============================================================
#  Daily Check Machine - AUTO-UPDATE for the SERVER PC
#
#  Runs every 3 minutes (task "MaintAutoUpdate", registered by
#  install_autoupdate.bat). When the development PC has sent new code
#  (update_send.bat) it brings the code here up to date and restarts the
#  server if the change needs it.
#
#  Everything stays inside the factory. The development PC leaves ONE
#  encrypted file on the shared drive (folder named in update_share.txt);
#  this script reads it. Only a file made with the key in config.local.json
#  opens (update_pack.js) - anything else on that drive is ignored. This PC
#  listens for nothing and nobody can push to it.
#
#  What it will NEVER do:
#    - touch a file git does not track (db/, config.local.json, uploads/,
#      templates*/, ALL_QR/ ... none of that is in git)
#    - overwrite a file that was edited on this PC (git refuses, we log)
#    - force anything: no reset, no clean, no "checkout ."
#  It only ever runs "git checkout --detach <commit>", which moves the
#  tracked code files from one commit to another and stops with an error
#  the moment anything local is in the way.
#
#  Restart only when needed:
#    root *.js, zones/*.json, package*.json, watchdog.ps1 -> restart
#    public/, docs/, *.md, *.bat, other *.ps1              -> no restart
#    (put "[restart]" in the commit message to force one)
#  A restart waits until no Excel / PDF export job is running.
#
#  If the server does not answer after the update, the previous code is
#  put back, the server is started again, and that commit is remembered as
#  bad so it is not tried a second time. Send a fixed commit to move on.
#
#  Log   : auto_update.log        State : auto_update_state.json
#  Test  : -Simulate ok | fail    (never stops/starts anything)
#
#  ASCII only (Windows PowerShell 5.1 reads .ps1 as ANSI).
#  Thai notes: docs/git-update.md
# ============================================================
param(
  [string]$Branch = "main",
  [int]$Port = 3000,
  [int]$HealthWaitSec = 300,
  [string]$Simulate = ""
)
$ErrorActionPreference = "Continue"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $here
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$logFile   = Join-Path $here "auto_update.log"
$stateFile = Join-Path $here "auto_update_state.json"
$healthUrl = "http://localhost:$Port/api/zones"

function Note([string]$msg) {
  $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
  Write-Host $line
  try { Add-Content -Path $logFile -Value $line -Encoding UTF8 } catch {}
}

# Only one updater at a time (a slow fetch must not pile up behind the next run).
$mtx = New-Object System.Threading.Mutex($false, "MaintAutoUpdate")
$got = $false
try { $got = $mtx.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $got = $true }
if (-not $got) { exit 0 }

try {
  if ((Test-Path $logFile) -and ((Get-Item $logFile).Length -gt 1MB)) { Move-Item $logFile "$logFile.1" -Force }
} catch {}

# ---- state: which commit failed, and the last thing we logged ----
$state = @{ bad = ""; lastKey = ""; lastOk = ""; pack = "" }
if (Test-Path $stateFile) {
  try {
    $j = Get-Content $stateFile -Raw | ConvertFrom-Json
    foreach ($k in @("bad", "lastKey", "lastOk", "pack")) { if ($j.$k) { $state[$k] = [string]$j.$k } }
  } catch {}
}
function Save-State { try { ($state | ConvertTo-Json) | Set-Content -Path $stateFile -Encoding UTF8 } catch {} }
# This script runs every few minutes: say a thing once, not 480 times a day.
function Note-Once([string]$key, [string]$msg) {
  if ($state.lastKey -ne $key) { Note $msg; $state.lastKey = $key; Save-State }
}

# cmd does the redirection (same reason as watchdog.ps1: PowerShell 5.1 turns
# anything a native program writes to stderr into an error record).
$script:rc = 0
function Git([string]$a) {
  $o = cmd /c "git -c core.quotepath=false $a 2>&1"
  $script:rc = $LASTEXITCODE
  return @($o)
}

if (-not (Test-Path (Join-Path $here ".git"))) { exit 0 }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Note-Once "nogit" "git is not installed (or not on PATH) - cannot update"; exit 1 }

# Never sit waiting for a password prompt nobody can see.
$env:GIT_TERMINAL_PROMPT = "0"
$env:GCM_INTERACTIVE = "never"
if (-not $env:GIT_SSH_COMMAND) { $env:GIT_SSH_COMMAND = "ssh -o BatchMode=yes -o ConnectTimeout=20" }

# ---- where the new code comes from ----
#   update_share.txt : one line, the shared-drive folder both PCs can reach.
#   <that folder>\update.pack : the encrypted update (a git bundle inside).
# A pack is opened once per version of the file (size + time), into
# deploy_inbox\update.bundle, which never leaves this PC.
$bundle = "deploy_inbox/update.bundle"
$shareFile = Join-Path $here "update_share.txt"
if (Test-Path $shareFile) {
  $share = [string](Get-Content $shareFile | Where-Object { $_.Trim() } | Select-Object -First 1)
  $share = $share.Trim()
  $pack = $share.TrimEnd("\") + "\update.pack"      # not Join-Path: it throws on a drive that is not there
  $item = $null
  try { $item = Get-Item -LiteralPath $pack -ErrorAction Stop } catch {}
  if (-not $item) {
    if (-not (Test-Path -LiteralPath $share)) { Note-Once "noshare" "cannot reach the shared folder named in update_share.txt - will keep trying quietly" }
  } else {
    $stamp = "{0}:{1}" -f $item.Length, $item.LastWriteTimeUtc.Ticks
    if ($state.pack -ne $stamp) {
      if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Note-Once "nonode" "node is not on PATH - cannot open the update"; exit 1 }
      $o = & node (Join-Path $here "update_pack.js") open $pack (Join-Path $here "deploy_inbox\update.bundle") 2>&1
      $code = $LASTEXITCODE
      if ($code -eq 0) {
        $state.pack = $stamp; Save-State
      } elseif ($code -eq 2) {
        # not ours / wrong key / tampered: remember it so the same file is not retried every 3 minutes
        $state.pack = $stamp
        Note-Once "badpack:$stamp" "the file on the shared drive was NOT made with this PC's key (or was altered) - ignored. Is config.local.json the same on both PCs?"
        exit 0
      } else {
        Note-Once "packerr" ("could not read the update from the shared drive - will try again: " + (($o | Select-Object -First 3) -join " | "))
        exit 0
      }
    }
  }
}
if (Test-Path (Join-Path $here $bundle)) {
  $o = @(Git "bundle verify --quiet $bundle")
  if ($script:rc -ne 0) {
    Note-Once "badbundle" ("the update does not fit this copy of the code - ignoring it: " + (($o | Select-Object -First 4) -join " | "))
    exit 0
  }
  $o = @(Git "fetch --quiet $bundle +refs/heads/${Branch}:refs/deploy/incoming")
  $ref = "refs/deploy/incoming"
} else {
  # optional: a git remote called "origin" (not used in the in-factory setup)
  $null = Git "remote get-url origin"
  if ($script:rc -ne 0) { exit 0 }      # nothing has been sent yet
  $o = @(Git "fetch --quiet origin $Branch")
  $ref = "origin/$Branch"
}
if ($script:rc -ne 0) {
  Note-Once "fetchfail" ("cannot read the update - will keep trying quietly: " + ($o -join " | "))
  exit 0
}

$old = [string](@(Git "rev-parse HEAD"))[0]
$new = [string](@(Git "rev-parse $ref"))[0]
if ($old -notmatch '^[0-9a-f]{40}$' -or $new -notmatch '^[0-9a-f]{40}$') {
  Note-Once "norev" "cannot read the current / incoming commit - is the .git folder of this copy intact?"
  exit 0
}

if ($old -eq $new) {
  if ($state.lastKey -eq "fetchfail") { Note "update source readable again - already up to date"; $state.lastKey = "uptodate"; Save-State }
  exit 0
}
if ($new -eq $state.bad) { exit 0 }   # tried it, rolled it back - wait for a newer commit

$null = Git "merge-base --is-ancestor $new $old"
if ($script:rc -eq 0) { exit 0 }      # an older update sent again - we already have it

$null = Git "merge-base --is-ancestor $old $new"
if ($script:rc -ne 0) {
  Note-Once "diverged:$new" "the incoming code does not continue from what runs here (history differs) - NOT touching anything. A person has to look."
  exit 0
}

$files = @(Git "diff --no-renames --name-only $old $new" | Where-Object { $_ })
$added = @(Git "diff --no-renames --name-only --diff-filter=A $old $new" | Where-Object { $_ })

# A file the update wants to CREATE already exists here and git does not track
# it = it is local data. git would overwrite an ignored file without asking,
# so stop before git gets the chance.
$clash = @($added | Where-Object { Test-Path -LiteralPath (Join-Path $here $_) })
if ($clash.Count -gt 0) {
  Note-Once "clash:$new" ("update would overwrite file(s) that already exist here and are not in git - NOT touching anything: " + (($clash | Select-Object -First 10) -join ", "))
  exit 0
}

# Syntax-check incoming server-side JavaScript BEFORE it lands. A typo in
# server.js would otherwise take the web down for the whole factory.
if (Get-Command node -ErrorAction SilentlyContinue) {
  $tmpDir = Join-Path $env:TEMP "maint_autoupdate"
  New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null
  foreach ($f in $files) {
    if ($f -notmatch '^[A-Za-z0-9_.-]+\.js$') { continue }
    $null = Git "cat-file -e ${new}:$f"
    if ($script:rc -ne 0) { continue }          # deleted by the update
    $tmp = Join-Path $tmpDir ("check_" + $f)
    & cmd /c "git show ${new}:$f > ""$tmp"" 2>nul"
    $chk = cmd /c "node --check ""$tmp"" 2>&1"
    if ($LASTEXITCODE -ne 0) {
      $state.bad = $new; Save-State
      Note-Once "syntax:$new" ("REFUSED update " + $new.Substring(0, 7) + ": syntax error in $f - nothing was changed. " + (($chk | Select-Object -First 4) -join " | "))
      exit 0
    }
  }
}

$subjects = @(Git "log --oneline $old..$new")
$needRestart = @($files | Where-Object {
    $_ -match '^[^/]+\.js$' -or $_ -match '^zones/.+\.(json|js)$' -or
    $_ -match '^package(-lock)?\.json$' -or $_ -eq 'watchdog.ps1'
  }).Count -gt 0
if (($subjects -join "`n") -match '\[restart\]') { $needRestart = $true }
$sim = ($Simulate -ne "")

if ($needRestart -and -not $sim) {
  cmd /c "schtasks /query /tn MaintTracker >nul 2>&1" | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Note-Once "notask:$new" "update needs a restart but the task MaintTracker is not registered (run install_autostart.bat) - NOT updating"
    exit 0
  }
  $busy = @(Get-CimInstance Win32_Process | Where-Object {
      $_.ProcessId -ne $PID -and $_.CommandLine -and
      $_.CommandLine -match 'xls_fill_excel|xls_images_excel|xls_detect_excel|xls_to_xlsx|xls_fill_worker|print-to-pdf'
    })
  if ($busy.Count -gt 0) {
    Note-Once "busy:$new" ("update " + $new.Substring(0, 7) + " is waiting for an Excel/PDF job to finish before restarting")
    exit 0
  }
}

# ---- apply ----
$o = @(Git "checkout --detach --quiet $new")
if ($script:rc -ne 0) {
  Note-Once "cofail:$new" ("git refused the update - nothing was changed. Usually a code file was edited on this PC: " + (($o | Select-Object -First 6) -join " | "))
  exit 0
}
Note ("updated {0} -> {1}: {2} file(s), restart={3}" -f $old.Substring(0, 7), $new.Substring(0, 7), $files.Count, $needRestart)
$subjects | Select-Object -First 10 | ForEach-Object { Note ("   " + $_) }
if ($files -contains "tray.ps1") { Note "   note: tray.ps1 changed - the corner icon keeps the old code until the next logon" }

if ($files -contains "package.json" -or $files -contains "package-lock.json") {
  Note "   package.json changed - running npm install"
  if (-not $sim) {
    $n = cmd /c "npm install --no-audit --no-fund 2>&1"
    Note ("   npm install exit code " + $LASTEXITCODE)
  }
}

if (-not $needRestart) {
  $state.lastOk = $new; $state.lastKey = "ok:$new"; Save-State
  exit 0
}

# ---- restart (same order as server_stop.bat: watchdog first, then node) ----
function Stop-Server {
  if ($sim) { return }
  cmd /c "schtasks /end /tn MaintTracker >nul 2>&1" | Out-Null
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.CommandLine -like '*watchdog.ps1*' -and $_.CommandLine -notlike '*-Command*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 500
  # only the node the watchdog started (it always carries --max-old-space-size)
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -like '*max-old-space*server.js*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  for ($i = 0; $i -lt 40; $i++) {
    if (-not (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 500
  }
}
function Start-Server {
  if ($sim) { return }
  cmd /c "schtasks /run /tn MaintTracker >nul 2>&1" | Out-Null
}
function Wait-Healthy {
  if ($sim) { return ($Simulate -eq "ok") }
  $until = (Get-Date).AddSeconds($HealthWaitSec)
  while ((Get-Date) -lt $until) {
    try {
      $r = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 5
      if ($r.StatusCode -eq 200) { return $true }
    } catch {}
    Start-Sleep -Seconds 3
  }
  return $false
}

$t0 = Get-Date
Stop-Server
Start-Server
if (Wait-Healthy) {
  Note ("   server is back on {0} after {1}s" -f $new.Substring(0, 7), [int]((Get-Date) - $t0).TotalSeconds)
  $state.lastOk = $new; $state.lastKey = "ok:$new"; Save-State
  exit 0
}

# ---- it did not come back: put the previous code back ----
Note ("   SERVER DID NOT ANSWER within {0}s on {1} - putting {2} back" -f $HealthWaitSec, $new.Substring(0, 7), $old.Substring(0, 7))
$state.bad = $new; $state.lastKey = "bad:$new"; Save-State
Stop-Server
$o = @(Git "checkout --detach --quiet $old")
if ($script:rc -ne 0) { Note ("   could not put the previous code back: " + (($o | Select-Object -First 6) -join " | ")) }
Start-Server
if (Wait-Healthy) {
  Note "   rolled back OK - the server is running the previous code. Fix the problem and send a new update."
} else {
  Note "   ROLLBACK DID NOT BRING THE SERVER BACK - a person must look now (server.out.log, server_watchdog.log)"
}
exit 1
