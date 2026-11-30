#!/usr/bin/env node
/* รายงาน "ใบไหนอ่านได้ / อ่านไม่ได้ เพราะอะไร" ของทั้งโฟลเดอร์ — ไม่เขียนอะไรทั้งนั้น
 *   node zones/ALLMACHINE/scan_forms.js fct      (หรือ cutting / ict)
 * มีไว้ตอบคำถามหน้างานว่า "ไฟล์ที่ให้ไปกับจำนวนการเช็คตรงกันไหม" ให้เห็นเป็นรายใบ
 */
const path = require("path");
const fs = require("fs");
const ExcelJS = require("exceljs");
const { readForm } = require("./read_form");

const zone = (process.argv[2] || "fct").toLowerCase();
const ROOT = path.join(__dirname, "..", "..");
const DIR = path.join(ROOT, "templates_xls", "am_" + zone);

(async () => {
  const files = JSON.parse(fs.readFileSync(path.join(DIR, "_files.json"), "utf8").replace(/^﻿/, ""));
  let okSheets = 0, badSheets = 0, okFiles = 0;
  const badBy = {};
  for (const f of files) {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.readFile(path.join(DIR, f.file)); }
    catch (e) { console.log("อ่านไฟล์ไม่ได้: " + f.src + " — " + e.message); continue; }
    const lines = [];
    let good = 0;
    wb.eachSheet((ws) => {
      let r;
      try { r = readForm(ws); } catch (e) { r = { ok: false, why: "พัง: " + e.message }; }
      if (r.ok) {
        good++; okSheets++;
        lines.push(`    OK   ${ws.name.padEnd(18)} ${String(r.items.length).padStart(3)} ข้อ · วัน ${r.dayStart}-${r.dayEnd}`
          + ` · ${(r.reg || r.mach || r.checker || "(ไม่มีชื่อ)").slice(0, 34)}` + (r.cust ? ` · ${r.cust}` : ""));
      } else {
        badSheets++;
        badBy[r.why] = (badBy[r.why] || 0) + 1;
        lines.push(`    --   ${ws.name.padEnd(18)} ${r.why}`);
      }
    });
    if (good) okFiles++;
    console.log((good ? "[" + good + " ชีต] " : "[ไม่ได้เลย] ") + f.src);
    lines.forEach((l) => console.log(l));
  }
  console.log("\n===== สรุป =====");
  console.log(`ไฟล์ ${files.length} · ได้ใบเช็ค ${okFiles} ไฟล์ · ชีตที่อ่านได้ ${okSheets} · อ่านไม่ได้ ${badSheets}`);
  Object.entries(badBy).sort((a, b) => b[1] - a[1]).forEach(([w, n]) => console.log(`  ${String(n).padStart(4)}  ${w}`));
})().catch((e) => { console.error(e); process.exit(1); });
