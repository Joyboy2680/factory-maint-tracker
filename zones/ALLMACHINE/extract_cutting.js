#!/usr/bin/env node
/* อ่านใบเช็คเครื่องตัด (CUTTING MACHINE DAILY CHECK SHEET · CM-PS-F001)
 *   powershell -File zones/ALLMACHINE/convert.ps1 -Zone CUTTING
 *   node zones/ALLMACHINE/extract_cutting.js
 * เขียนผลลง zones/ALLMACHINE/cutting.json
 *
 * ⚠ 9 ก.ย. 2026 เขียนใหม่ให้ใช้ตัวอ่านกลาง read_form.js ตัวเดียวกับ FCT
 *   ของเดิมอ่านเองแยกอีกชุด แล้วพลาด 2 เรื่อง:
 *     - ใบ SAM-CT23V no.26 **ฟอร์มลืมพิมพ์เลข "1" ของข้อแรก** เลยได้มา 4 ข้อแค่ 3
 *     - ชีตครึ่งหลังเดือนบางใบไม่ถูกจับคู่ (export วันที่ 16-31 ไม่มีที่ลง)
 *
 * ตัวตนของเครื่อง = ช่อง "No." ในหัวใบ (เลขเครื่องที่หน้างานใช้เรียกจริง)
 * ⚠ ใบที่ช่อง No. ว่าง = ยังไม่รู้ว่าเป็นเครื่องเบอร์อะไร -> **ไม่สร้างเครื่องให้ ไม่เดา**
 *   เก็บไว้ใน pending ของ cutting.json ให้หน้างานมาบอกเลข (เลขเครื่องฝังใน record ถาวร)
 */
const path = require("path");
const fs = require("fs");
const ExcelJS = require("exceljs");
const { readForm } = require("./read_form");

const ROOT = path.join(__dirname, "..", "..");
const TPL_DIR = path.join(ROOT, "templates_xls", "am_cutting");
const TPL_REL = "am_cutting/";

const COLORS = ["#3b82f6", "#22c55e", "#f97316", "#a855f7", "#ec4899", "#0ea5e9", "#eab308", "#14b8a6"];
const slugCode = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/* "Sayaka : SAM-CT23V" -> { maker:"Sayaka", model:"SAM-CT23V" } */
function splitMach(s) {
  const p = String(s || "").split(":");
  if (p.length > 1) return { maker: p[0].trim(), model: p.slice(1).join(":").trim() };
  return { maker: "", model: String(s || "").trim() };
}

(async () => {
  const files = JSON.parse(fs.readFileSync(path.join(TPL_DIR, "_files.json"), "utf8").replace(/^﻿/, ""));
  const out = { source: "Check sheet/ALL_MACHINE/CUTTING", brands: [], machines: [], checklists: {}, tpls: {} };
  const skipped = [], pending = [], brandSeen = new Map();
  let sheetsRead = 0, sheetsOk = 0;

  for (const f of files) {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.readFile(path.join(TPL_DIR, f.file)); }
    catch (e) { skipped.push({ file: f.src, why: "อ่านไฟล์ไม่ได้: " + e.message }); continue; }

    const tplKey = "am_cutting_" + f.file.replace(/\.xlsx$/, "");
    const tplSheets = [];
    const read = [];
    wb.eachSheet((ws) => {
      sheetsRead++;
      let r;
      try { r = readForm(ws); } catch (e) { r = { ok: false, why: "อ่านพัง: " + e.message }; }
      if (!r.ok) { skipped.push({ file: f.src, sheet: ws.name, why: r.why }); return; }
      sheetsOk++;
      r.map.sheetIndex = wb.worksheets.indexOf(ws);
      r.sheetName = ws.name;
      tplSheets.push(r.map);
      read.push(r);
    });
    if (!read.length) continue;
    out.tpls[tplKey] = { file: TPL_REL + f.file, src: f.src, sheets: tplSheets };

    // จัดกลุ่มตาม "เลขเครื่อง" ในหัวใบ — ใบเดียวกันครึ่งเดือนแรก/หลังจะมีเลขเดียวกัน
    const byNo = new Map();
    read.forEach((r) => {
      const no = (String(r.noText || "").match(/\d+/) || [])[0] || "";
      if (!no) { pending.push({ file: f.src, sheet: r.sheetName, mach: r.mach, items: r.items.length,
        why: "ช่อง No. ในหัวใบว่าง — ยังไม่รู้เลขเครื่อง" }); return; }
      if (!byNo.has(no)) byNo.set(no, []);
      byNo.get(no).push(r);
    });

    byNo.forEach((list, no) => {
      list.sort((a, b) => a.dayStart - b.dayStart);
      const head = list[0];
      const { maker, model } = splitMach(head.mach);
      const label = [maker, model].filter(Boolean).join(" ") || "อื่นๆ";
      const bCode = slugCode(model) || slugCode(label) || "OTHER";
      if (!brandSeen.has(bCode)) brandSeen.set(bCode, { code: bCode, label, color: COLORS[brandSeen.size % COLORS.length] });
      const code = "CUT" + no;
      out.checklists[code] = head.items;
      out.machines.push({
        code, name: `${label} No.${no}`, brand: bCode, no: +no, tpl: tplKey,
        sheets: list.map((x) => x.sheetName), cl: code,
        color: brandSeen.get(bCode).color, srcFile: f.src,
        days: list.map((x) => `${x.dayStart}-${x.dayEnd}`).join(","),
        itemRowsExcel: head.itemRowsExcel, headSheet: head.sheetName,
      });
    });
  }

  out.brands = [...brandSeen.values()].sort((a, b) => a.label.localeCompare(b.label));
  out.machines.sort((a, b) => a.no - b.no);
  out.skipped = skipped;
  out.pending = pending;

  fs.writeFileSync(path.join(__dirname, "cutting.json"), JSON.stringify(out, null, 1), "utf8");
  console.log(`อ่าน ${files.length} ไฟล์ · ${sheetsRead} ชีต (ใช้ได้ ${sheetsOk})`);
  console.log(`เครื่อง ${out.machines.length} ตัว · รุ่น ${out.brands.length} · ฟอร์ม ${Object.keys(out.tpls).length} ไฟล์`);
  out.machines.forEach((m) => console.log(`  ${m.code.padEnd(7)} ${m.name.padEnd(28)} ข้อ ${String(out.checklists[m.cl].length).padStart(3)} · ชีต ${m.sheets.join("+")} (วัน ${m.days})`));
  if (pending.length) {
    console.log(`\n⚠ ใบที่ยังไม่รู้เลขเครื่อง ${pending.length} ใบ — ไม่ได้สร้างเครื่องให้:`);
    pending.forEach((p) => console.log(`   ${String(p.mach || "").padEnd(24)} ชีต ${String(p.sheet).padEnd(12)} ${p.items} ข้อ  <- ${p.file.split(/[\\/]/).pop()}`));
  }
})().catch((e) => { console.error("ล้มเหลว:", e.message, e.stack); process.exit(1); });
