# ===== แปลงใบเช็คของพื้นที่ ALL MACHINE (.xls) เป็น .xlsx แล้ววางเป็น "ฟอร์มเปล่า" =====
#   powershell -ExecutionPolicy Bypass -File zones/ALLMACHINE/convert.ps1 -Zone FCT [-Force]
#   powershell -ExecutionPolicy Bypass -File zones/ALLMACHINE/convert.ps1 -Zone CUTTING [-Force]
#
#   อ่าน : Check sheet\ALL_MACHINE\<Zone>\**\*.xls, *.xlsx
#   เขียน: templates_xls\am_<zone>\  (+ _files.json ที่ extract_<zone>.js ใช้)
#
# ใบส่วนใหญ่เป็น .xls รุ่นเก่า ซึ่ง exceljs (ที่ extract_*.js ใช้) อ่านไม่ได้
# จึงแปลงด้วย Excel COM ทีเดียว แล้ว **ใช้ไฟล์ที่แปลงแล้วเป็นทั้งต้นทางของ extract และฟอร์มเปล่า**
# — ไม่ต้องเก็บสองชุดให้หลุดกัน (ตัวเติมข้อมูลก๊อปฟอร์มก่อนแล้วค่อยเขียนช่อง รูปจึงไม่โดนแตะ)
#
# ชื่อไฟล์ปลายทาง = <ลำดับ>_<ชื่อไฟล์ต้นฉบับที่ตัดสั้น>.xlsx
# ⚠ ต้องตัดจาก "ชื่อไฟล์" ไม่ใช่ตัดท้ายของเส้นทางเต็ม — โฟลเดอร์ของ Makita ชื่อยาวมาก
#   ตัดแบบเดิมแล้วไฟล์ 6 ไฟล์ในนั้นได้ชื่อปลายทางเดียวกันหมด แล้วทับกันเองเงียบ ๆ
#   (เจอ 8 ก.ย. 2026 — หายไป 9 ไฟล์โดยไม่มี error) เลขลำดับข้างหน้าเป็นตัวกันซ้ำขั้นสุดท้าย
#   และ path รวมต้องสั้นพอ ไม่งั้น Excel เปิดไม่ได้ (ลิมิต 218 ตัวอักษร)
param(
  [Parameter(Mandatory = $true)][string]$Zone,
  [switch]$Force
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$src  = Join-Path $root ("Check sheet\ALL_MACHINE\" + $Zone)
if (-not (Test-Path $src)) { throw ("ไม่พบโฟลเดอร์ใบต้นฉบับ: " + $src) }
$dst  = Join-Path $root ("templates_xls\am_" + $Zone.ToLower())
New-Item -ItemType Directory -Force $dst | Out-Null

function Slug([string]$rel, [int]$i) {
  $leaf = Split-Path -Leaf $rel
  $s = $leaf -replace '\.(xls|xlsx)$',''
  $s = $s -replace '[^A-Za-z0-9_\-]+','_'
  $s = $s -replace '_+','_'
  $s = $s.Trim('_')
  if ($s.Length -gt 44) { $s = $s.Substring(0,44).Trim('_') }
  return ('{0:d2}_{1}' -f $i, $s.ToLower())
}

$files = Get-ChildItem -Path $src -Recurse -File -Include *.xls,*.xlsx | Sort-Object FullName
$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false; $excel.DisplayAlerts = $false
$map = @()
$i = 0
try {
  foreach ($f in $files) {
    $i++
    $rel  = $f.FullName.Substring($src.Length + 1)
    $name = (Slug $rel $i) + ".xlsx"
    $out  = Join-Path $dst $name
    $map += [pscustomobject]@{ file = $name; src = $rel }
    if ((Test-Path $out) -and -not $Force) { continue }
    try {
      $wb = $excel.Workbooks.Open($f.FullName, 0, $true)
      $wb.SaveAs($out, 51)          # 51 = xlOpenXMLWorkbook
      $wb.Close($false)
      Write-Host ("ok  {0}  <-  {1}" -f $name, $rel)
    } catch {
      Write-Host ("FAIL {0} :: {1}" -f $rel, $_.Exception.Message.Split("`n")[0])
    }
  }
} finally {
  $excel.Quit()
  [System.Runtime.Interopservices.Marshal]::ReleaseComObject($excel) | Out-Null
  [GC]::Collect(); [GC]::WaitForPendingFinalizers()
}
$map | ConvertTo-Json -Depth 3 | Set-Content -Encoding UTF8 (Join-Path $dst "_files.json")
Write-Host ("เสร็จ {0} ไฟล์ -> templates_xls/am_{1}/" -f $map.Count, $Zone.ToLower())
