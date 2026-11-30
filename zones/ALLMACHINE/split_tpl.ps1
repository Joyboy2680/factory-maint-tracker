# ===== แยกใบเช็คต้นฉบับออกเป็น "ฟอร์มเปล่าต่อยี่ห้อ" ใน templates_xls/ =====
#   powershell -ExecutionPolicy Bypass -File zones/ALLMACHINE/split_tpl.ps1
#
# รันหลัง node zones/ALLMACHINE/extract_ict.js (อ่านรายชื่อชีตจาก ict.json ที่มันเขียนไว้)
# ทำไมต้องแยก: ใบต้นฉบับ 10 ชีต หนัก 10 MB (ฝังรูปไว้ทุกชีต) ถ้าใช้ทั้งเล่มเป็นฟอร์มเปล่า
# ใบที่ export ของ FOCUS 1 จะมีชีตของ Willtech/Almax/TRI ติดมาด้วย และรอบ export
# 39 เครื่องจะเขียนไฟล์รวมกัน 400 MB
#
# ต้องใช้ Excel (COM) — ตัวเดียวกับที่ xls_fill_excel.ps1 ใช้เติมข้อมูล
param([switch]$Force)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$jsonPath = Join-Path $PSScriptRoot "ict.json"
if (-not (Test-Path $jsonPath)) { throw "ยังไม่มี ict.json — รัน node zones/ALLMACHINE/extract_ict.js ก่อน" }
$data = Get-Content -Raw -Encoding UTF8 -LiteralPath $jsonPath | ConvertFrom-Json
$srcFile = Join-Path $root $data.source
if (-not (Test-Path $srcFile)) { throw "ไม่พบใบต้นฉบับ: $srcFile" }
$outDir = Join-Path $root "templates_xls"

$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false; $excel.DisplayAlerts = $false
try {
  foreach ($p in $data.tpls.PSObject.Properties) {
    $brand = $p.Name; $t = $p.Value
    $out = Join-Path $outDir $t.file
    if ((Test-Path $out) -and -not $Force) { Write-Host "ข้าม (มีอยู่แล้ว) $($t.file)"; continue }
    $wb = $excel.Workbooks.Open($srcFile, 0, $true)   # read-only ต้นฉบับไม่โดนแตะ
    # ลบทุกชีตที่ไม่ใช่ของยี่ห้อนี้ (ชื่อชีตในไฟล์มีเว้นวรรคหน้า/หลังปนอยู่ ต้อง Trim ก่อนเทียบ)
    $keep = @($t.src | ForEach-Object { $_.Trim() })
    for ($i = $wb.Worksheets.Count; $i -ge 1; $i--) {
      $ws = $wb.Worksheets.Item($i)
      if ($keep -notcontains $ws.Name.Trim()) { $ws.Delete() }
    }
    # เรียงชีตให้ครึ่งเดือนแรกมาก่อนเสมอ (sheetIndex ใน ict.json คือ 0 = ครึ่งแรก, 1 = ครึ่งหลัง)
    if ($wb.Worksheets.Count -eq 2 -and $wb.Worksheets.Item(1).Name.Trim() -ne $keep[0]) {
      $wb.Worksheets.Item(2).Move($wb.Worksheets.Item(1))
    }
    $wb.SaveAs($out, 51)   # 51 = xlOpenXMLWorkbook (.xlsx)
    $wb.Close($false)
    $kb = [math]::Round((Get-Item $out).Length / 1KB)
    Write-Host ("{0,-10} -> {1}  ({2} KB, {3} ชีต)" -f $brand, $t.file, $kb, $keep.Count)
  }
} finally {
  $excel.Quit()
  [System.Runtime.Interopservices.Marshal]::ReleaseComObject($excel) | Out-Null
  [GC]::Collect(); [GC]::WaitForPendingFinalizers()
}
