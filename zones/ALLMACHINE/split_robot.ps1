# ===== ROBOT SOLDERING: แยกใบต้นฉบับเป็น "ฟอร์มเปล่า" ทีละชีต =====
#   powershell -ExecutionPolicy Bypass -File zones/ALLMACHINE/split_robot.ps1 [-Force]
#
#   อ่าน : Check sheet\ROBOT_SOLDERING\*.xlsx  (สมุดเดียว 9 ชีต)
#   เขียน: templates_xls\am_robot\<ชื่อ>.xlsx   (ไฟล์ละ 1 ชีต — ใบที่ export ออกไปจะได้มีแค่ใบของเครื่องนั้น)
#
# ทำไมต้องแยก: ตัวเติม (xls_fill_excel.ps1) ก๊อปทั้งไฟล์ฟอร์มแล้วเขียนเฉพาะชีตของเครื่อง
# ถ้าใช้สมุดเดิมตรง ๆ ใบของ APOLLO No.2 จะติดชีต Japan unix / Downtime record / Change tip ไปด้วยอีก 8 ชีต
# ใช้ Excel COM ลบชีตที่ไม่เอา (ไม่ก๊อปทีละช่อง) รูป merge สีและค่าตั้งพิมพ์จึงเหมือนต้นฉบับ 100%
#
# ⚠ ชีตที่เอา = แท็บ "สีเขียว" 3 ใบ · แท็บ "สีแดง" 2 ใบ (Japan unix 5,6 / Japan unit-1,4)
#   เป็นฟอร์มรุ่นเก่า (อุณหภูมิแยก Shift A/B/C) ที่ถูกก๊อปไปแก้เป็น (2)/(3) แล้ว — ไม่เอา
#   ชีต 1-4 = ใบ Downtime record / Change tip (ไม่ใช่ใบเช็ครายวัน) — ไม่เอา
param([switch]$Force)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$srcDir = Join-Path $root "Check sheet\ROBOT_SOLDERING"
$src = Get-ChildItem -Path $srcDir -File -Filter *.xlsx | Where-Object { $_.Name -notlike '~$*' } | Select-Object -First 1
if (-not $src) { throw "ไม่พบใบต้นฉบับใน $srcDir" }
$dst = Join-Path $root "templates_xls\am_robot"
New-Item -ItemType Directory -Force $dst | Out-Null

# ชื่อไฟล์ปลายทาง -> ชื่อชีตในสมุด (extract_robot.js อ่านตารางเดียวกันนี้จาก _files.json)
$pick = [ordered]@{
  "apollo"   = "Apollo-2,3,7,8,9,10"
  "japan_14" = "Japan unit-1,4 (2)"
  "japan_56" = "Japan unit-5,6 (3)"
}
$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false; $excel.DisplayAlerts = $false
$map = @()
try {
  foreach ($k in $pick.Keys) {
    $out = Join-Path $dst ($k + ".xlsx")
    $map += [pscustomobject]@{ file = ($k + ".xlsx"); src = $src.Name; sheet = $pick[$k] }
    if ((Test-Path $out) -and -not $Force) { continue }
    Copy-Item -LiteralPath $src.FullName -Destination $out -Force
    $wb = $excel.Workbooks.Open($out)
    $names = @(); foreach ($ws in $wb.Worksheets) { $names += $ws.Name }
    if ($names -notcontains $pick[$k]) { $wb.Close($false); throw ("ไม่เจอชีต '" + $pick[$k] + "' ในใบต้นฉบับ") }
    foreach ($n in $names) { if ($n -ne $pick[$k]) { $wb.Worksheets.Item($n).Delete() } }
    $wb.Save(); $wb.Close($false)
    Write-Host ("ok  {0}.xlsx  <-  ชีต '{1}'" -f $k, $pick[$k])
  }
} finally {
  $excel.Quit()
  [System.Runtime.Interopservices.Marshal]::ReleaseComObject($excel) | Out-Null
  [GC]::Collect(); [GC]::WaitForPendingFinalizers()
}
$map | ConvertTo-Json -Depth 3 | Set-Content -Encoding UTF8 (Join-Path $dst "_files.json")
Write-Host ("เสร็จ {0} ไฟล์ -> templates_xls/am_robot/" -f $map.Count)
