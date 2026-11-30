#!/usr/bin/env node
/* อ่านใบเช็คเครื่อง ROBOT SOLDERING (DAILY CHECK & CLEAN AUTO SOLDERING ROBOT MACHINE · F-EN-014)
 *   powershell -ExecutionPolicy Bypass -File zones/ALLMACHINE/split_robot.ps1 [-Force]
 *   node zones/ALLMACHINE/extract_robot.js
 * เขียนผลลง zones/ALLMACHINE/robot.json  (18 ก.ย. 2026)
 *
 * ใบต้นฉบับ: `Check sheet/ROBOT_SOLDERING/25. Check sheet clean auto soldering robot machine.xlsx`
 * หน้างานบอก *"เลขที่ชีทคือหมายเลขเครื่อง"* — ชื่อชีต "Apollo-2,3,7,8,9,10" = เครื่อง APOLLO
 * เบอร์ 2,3,7,8,9,10 ใช้ใบนี้ร่วมกัน (ในกระดาษคือปริ๊นใบเดียวหลายแผ่นแล้วเขียนเลขลงช่อง no.)
 * **เลขเครื่องจึงอ่านจากชื่อชีต ไม่ได้พิมพ์มือ** ชื่อยี่ห้ออ่านจากหัวใบ ("Machine name : APOLLO")
 *
 * ใช้ตัวอ่านกลาง read_form.js ตัวเดียวกับ FCT/CUTTING แล้วแก้ 2 อย่างที่ใบนี้ต่างจากใบอื่น:
 *   1. ป้ายข้อย่อยอยู่คอลัมน์ E ("อุณหภูมิที่ Setting" / "อุณหภูมิที่วัดได้" / "Shift : A")
 *      read_form.js เอาข้อความคอลัมน์มาตรฐาน (D) มาเป็นป้าย ซึ่ง 4.1 กับ 4.2 เขียนเหมือนกันเป๊ะ
 *      หน้าจอเลยขึ้นสองบรรทัดที่อ่านไม่ออกว่าต่างกันตรงไหน
 *   2. เลขเครื่องอยู่ในช่องเดียวกับชื่อยี่ห้อ (B4 "Machine name : APOLLO no. : ……")
 *      ไม่ได้แยกช่อง No. แบบใบ ICT -> ส่ง headCell/headText ให้ export เขียนทั้งช่องใหม่
 */
const path = require("path");
const fs = require("fs");
const ExcelJS = require("exceljs");
const { readForm, txt } = require("./read_form");

const ROOT = path.join(__dirname, "..", "..");
const TPL_DIR = path.join(ROOT, "templates_xls", "am_robot");
const TPL_REL = "am_robot/";
const COLORS = { APOLLO: "#f43f5e", JAPANUNIX: "#8b5cf6" };
const slugCode = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const PREFIX = { APOLLO: "RSAPL", JAPANUNIX: "RSJPU" };   // รหัสเครื่อง = PREFIX + เลขเครื่อง (ห้ามเปลี่ยนภายหลัง)
/* เครื่องที่เข้ามาใหม่แต่ชื่อชีตในสมุดยังไม่ได้เติมเลข — ใช้ใบเดียวกับยี่ห้อนั้น (2 ต.ค. 2026 หน้างาน: "Robot soldering เพิ่ม APOLLO No.11")
 * ชีต "Apollo-2,3,7,8,9,10" ยังไม่มีเลข 11 · ถ้าวันหน้าหน้างานแก้ชื่อชีตเป็น "…,10,11" แล้ว ตัวนี้ไม่ทำให้ซ้ำ (กรองเลขที่มีแล้วทิ้ง) */
const EXTRA_NOS = { APOLLO: [11] };

(async () => {
  const files = JSON.parse(fs.readFileSync(path.join(TPL_DIR, "_files.json"), "utf8").replace(/^﻿/, ""));
  const out = { source: "Check sheet/ROBOT_SOLDERING", brands: [], machines: [], checklists: {}, tpls: {} };
  const brandSeen = new Map();
  const skipped = [];

  for (const f of files) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(TPL_DIR, f.file));
    const ws = wb.worksheets[0];
    const r = readForm(ws);
    if (!r.ok) { skipped.push({ file: f.file, why: r.why }); continue; }

    // ---- 1. ป้ายข้อย่อยจากคอลัมน์ E (ถ้าต่างจากข้อความมาตรฐานในคอลัมน์ D) ----
    const cell = (row, col) => txt(ws.getRow(row).getCell(col).value);
    r.items.forEach((it) => {
      if (!it.subs) return;
      it.subs.forEach((s) => {
        const row = r.itemRowsExcel[s.no];
        const d = cell(row, 4), e = cell(row, 5);
        if (e && e !== d) s.label = d && !/^Check อุณหภูมิ/.test(d) ? `${d} (${e})` : e;
      });
      it.spec = [...new Set(it.subs.map((s) => cell(r.itemRowsExcel[s.no], 4)).filter(Boolean))].join(" / ");
    });

    // ---- 2. ยี่ห้อ (หัวใบ) + เลขเครื่อง (ชื่อชีต) ----
    const maker = String(r.mach || "").replace(/\s*no\.?\s*[:.].*$/i, "").trim().toUpperCase();   // "APOLLO" / "JAPAN UNIX"
    const bCode = slugCode(maker);
    /* "Japan unit-1,4 (2)" — เลขในวงเล็บคือเลขที่ Excel ต่อท้ายตอนก๊อปชีต ไม่ใช่เลขเครื่อง ตัดทิ้งก่อน */
    const nos = (String(f.sheet).replace(/\(\d+\)/g, "").match(/\d+/g) || []).map(Number);
    if (!maker || !nos.length) { skipped.push({ file: f.file, sheet: f.sheet, why: "อ่านยี่ห้อ/เลขเครื่องไม่ได้" }); continue; }
    (EXTRA_NOS[slugCode(maker)] || []).forEach((n) => { if (!nos.includes(n)) nos.push(n); });
    if (!brandSeen.has(bCode)) brandSeen.set(bCode, { code: bCode, label: maker, color: COLORS[bCode] || "#64748b" });

    const tplKey = "am_robot_" + f.file.replace(/\.xlsx$/, "");
    r.map.sheetIndex = 0;
    r.map.headCell = { row: 3, col: 1 };            // B4 (0-based) — ช่อง "Machine name : … no. : …"
    out.tpls[tplKey] = { file: TPL_REL + f.file, src: `${f.src} · ชีต "${f.sheet}"`, sheets: [r.map] };
    const cl = tplKey;
    out.checklists[cl] = r.items;

    nos.forEach((no) => {
      const code = (PREFIX[bCode] || "RS" + bCode.slice(0, 3)) + no;
      out.machines.push({
        code, name: `${maker} No.${no}`, brand: bCode, no, tpl: tplKey, sheets: [ws.name], cl,
        color: brandSeen.get(bCode).color, srcFile: f.src, srcSheet: f.sheet,
        headText: `Machine name : ${maker}  no. : ${no}`,
        itemRowsExcel: r.itemRowsExcel, headSheet: ws.name,
      });
    });
  }

  /* รูปคู่มือ — ใช้รูปที่ extract_images.js ดึงจากสมุดเล่มเดียวกันไว้แล้วตอนเป็นเครื่องของ FCT
   * (FCTAPOLLO / FCTJAPANUNIXB ใน guides.json) ไม่ต้องดึงใหม่ · ข้อ 7.2 (ปัดฝุ่นแปรง Shift A)
   * และข้อ 10 (ไฟ box brush) อยู่แถวเดียวกันในชีตที่ใช้อยู่ ความหมายตรงกัน */
  let fctG = {};
  try { fctG = JSON.parse(fs.readFileSync(path.join(__dirname, "guides.json"), "utf8")); } catch {}
  const FROM = { APOLLO: "FCTAPOLLO", JAPANUNIX: "FCTJAPANUNIXB" };
  out.guides = {};
  out.machines.forEach((m) => {
    const g = fctG[FROM[m.brand]] || {};
    const items = new Set(out.checklists[m.cl].flatMap((it) => [String(it.no), ...(it.subs || []).map((s) => s.no)]));
    const mine = {};
    Object.entries(g).forEach(([no, files]) => { if (items.has(no)) mine[no] = files; });
    if (Object.keys(mine).length) out.guides[m.code] = mine;
  });

  out.brands = [...brandSeen.values()];
  out.machines.sort((a, b) => a.brand.localeCompare(b.brand) || a.no - b.no);
  out.skipped = skipped;
  fs.writeFileSync(path.join(__dirname, "robot.json"), JSON.stringify(out, null, 1), "utf8");
  console.log(`เครื่อง ${out.machines.length} ตัว · ยี่ห้อ ${out.brands.length} · ฟอร์ม ${Object.keys(out.tpls).length} ไฟล์`);
  out.machines.forEach((m) => console.log(`  ${m.code.padEnd(8)} ${m.name.padEnd(18)} ข้อ ${String(out.checklists[m.cl].length).padStart(2)} · ชีต "${m.srcSheet}"`));
  if (skipped.length) { console.log("\n⚠ อ่านไม่ได้:"); skipped.forEach((s) => console.log("   ", JSON.stringify(s))); }
})().catch((e) => { console.error("ล้มเหลว:", e.message, e.stack); process.exit(1); });
