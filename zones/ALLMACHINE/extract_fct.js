#!/usr/bin/env node
/* อ่านใบเช็ค FCT (FUNCTION CHECKER) ออกมาเป็นเครื่อง + checklist + แผนที่ช่อง
 *   powershell -File zones/ALLMACHINE/convert.ps1 -Zone FCT   (แปลง .xls -> .xlsx ครั้งเดียว)
 *   node zones/ALLMACHINE/extract_fct.js
 * เขียนผลลง zones/ALLMACHINE/fct.json — server.js อ่านไฟล์นั้น ไม่ได้อ่านใบตอนรัน
 *
 * ⚠ 9 ก.ย. 2026 เขียนใหม่ หน้างานทัก "ไฟล์ที่ให้ไปกับจำนวนการเช็คไม่เท่ากัน" — ถูกต้อง
 *   ตัวอ่านย้ายไปอยู่ที่ read_form.js แล้ว (เหตุผลที่ของเดิมพลาดเขียนไว้ในนั้น)
 *   ไฟล์นี้เหลือหน้าที่เดียว: **เอาชีตที่อ่านได้มาปั้นเป็น "เครื่อง"**
 *
 * 1 ชีต = 1 เครื่อง ยกเว้นชีตครึ่งเดือน (1595-1 วันที่ 1-15 / 1595-2 วันที่ 16-31)
 * ซึ่งเป็นเครื่องเดียวกัน — จับคู่ด้วย "ตัวตน" ของหัวใบ แล้วดูที่ dayStart ว่าใบไหนครึ่งไหน
 * ⚠ ถ้าตัวตนเดียวกันแต่เป็นครึ่งแรกทั้งคู่ = คนละเครื่อง
 *   (ของเดิมยุบรวมแล้วทิ้งใบที่ข้อน้อยกว่าไปเงียบ ๆ) -> แยกเครื่องให้ + ขึ้นเตือนใน warn
 */
const path = require("path");
const fs = require("fs");
const ExcelJS = require("exceljs");
const { readForm } = require("./read_form");

const ROOT = path.join(__dirname, "..", "..");
const TPL_DIR = path.join(ROOT, "templates_xls", "am_fct");
const TPL_REL = "am_fct/";

/* ⚠ โฟลเดอร์นี้คือ "ใบของพื้นที่ SIS" ที่มีเครื่องอยู่ในระบบแล้ว
 * (5G TEST / Thermal Pad / F-Rom / Honda EOL / MCU Burning / TSU FCT / OQC / auto screw
 *  = SIS5G, SISTHPAD, SISFROM, SISEOL, SISMCU, SISTSU, SISOQC, SISSCREW)
 * เอามาใส่ FCT ด้วยจะกลายเป็นเครื่องเดียวกันอยู่ 2 พื้นที่ ข้อมูลแยกกันคนละชุด
 * -> ข้ามไว้ก่อน ถ้าหน้างานยืนยันว่าต้องมีทั้งสองที่ ค่อยลบบรรทัดนี้ */
const SKIP_DIRS = [/^02\. Check sheet for FCT PJ\.SIS/i];
/* ใบที่ลืมกรอกช่อง Customer Name — เอาชื่อลูกค้าจากชื่อไฟล์แทน (ไม่ได้เดา ชื่อไฟล์เขียนตรง ๆ) */
const CUST_BY_FILE = [
  [/Transtron/i, "Transtron"],
];

/* โฟลเดอร์ที่ "หัวใบ" บอกตัวเครื่องได้จริง — ตั้งชื่อตาม Checker Name / Machine Name + Register No.
 * ปกติ FCT ตั้งชื่อเป็น "<ลูกค้า> <เลขทะเบียน>" เพราะช่อง Checker Name ของลูกค้าส่วนใหญ่กรอกเป็น
 * **รหัสชิ้นงาน** ("3E00" · "H35130460000000" · "97470-L/R") ไม่ใช่ชื่อเครื่อง เอามาตั้งชื่อแล้วอ่านไม่ออก
 * แต่ใบชุด KOITO กรอกเป็นชื่อเครื่องจริง ("OVEN ST-120 no.1" · "AIR LEAK DESTER LS-R700")
 * หน้างานทัก 16 ก.ย. 2026: *"KOITO ชื่อเครื่องอ่ะเอาเป็นตาม CHECKER NAME และ REGISTER NAME ตามชีท
 * ไม่งั้นจะรู้ได้ไงว่าเครื่องไหน"* — "Koito 1971" ไม่ได้บอกว่าเป็นเตาอบหรือเครื่องทดสอบรั่ว
 * ⚠ เปิดให้ทั้ง FCT ไม่ได้ — 248 จาก 287 ใบมี Checker Name และส่วนใหญ่เป็นรหัสชิ้นงาน
 * ⚠ ชื่อเครื่องซ้ำกันได้ (1971 กับ 2038 เป็น AIR LEAK DESTER LS-R700 ทั้งคู่) เลขทะเบียนจึงต้องติดไปด้วย */
const NAME_FROM_HEAD = [
  /Probe pin function KOITO\s*,\s*NAL/i,   // พื้นที่ KOITO — Checker Name เป็นชื่อเครื่องจริง
  /Check sheet PJ\.?\s*Makita/i,           // พื้นที่ MAKITA — Machine Name เป็นชื่อเครื่องจริง (16 ก.ย. 2026)
];
/* ช่องในหัวใบที่ยังเป็น "จุดไข่ปลาให้เขียนมือ" = ยังไม่มีใครกรอก ไม่ใช่ชื่อเครื่อง
 * ("CHECKER NAME : KOITO line : ………………" · "Machine Name : APOLLO no. : ……………") */
const blankHead = (t) => !t || /[…]|\.{3,}/.test(String(t));

const slugCode = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const COLORS = ["#3b82f6", "#22c55e", "#f97316", "#a855f7", "#ec4899", "#0ea5e9", "#eab308", "#14b8a6",
  "#ef4444", "#8b5cf6", "#10b981", "#f59e0b", "#6366f1", "#f43f5e", "#84cc16", "#06b6d4"];

/* ชื่อกลุ่มสำหรับใบที่ไม่มีช่อง Customer Name — เอาจากชื่อไฟล์ที่หน้างานตั้งไว้เอง
 * "51. Check sheet machine LadyBird AOI...xls" -> "LadyBird AOI" */
function fileGroup(src) {
  let s = String(src).split(/[\\/]/).pop();
  s = s.replace(/\.(xls|xlsx)$/i, "");
  s = s.replace(/^\d+\.\s*/, "");
  s = s.replace(/\([^)]*\)/g, " ");
  s = s.replace(/check\s*sheet|daily|function|machine|เครื่อง/gi, " ");
  s = s.replace(/\bok\b/gi, " ");
  s = s.replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();
  // ชื่อกลุ่มโผล่ในเมนู/ชื่อโฟลเดอร์ตอน export — ยาวเกิน 24 ตัวใช้งานไม่ไหว
  if (s.length > 24) s = s.slice(0, 24).trim();
  return s || "อื่นๆ";
}
// ลายเซ็นรายการเช็ค — ใช้ตัดสินว่าสองชีตเป็น "ใบเดียวกัน" จริงไหม
const sigOf = (items) => items.map((x) => x.no + "|" + x.item).join("~");
/* ชื่อชีตที่ส่อว่าเป็น "สำเนา" ที่คนทำงานก๊อปไว้ในไฟล์เดียวกัน
 * เช่น "779 (2)" · "1224xx" · "New" · "Temporary" · "x"
 * ⚠ ชื่อแบบนี้ **ไม่ได้แปลว่าทิ้งได้ทันที** — ใบ auto soldering ของ Makita ตั้งชื่อชีตจริงว่า "x"
 *   ทิ้งได้เฉพาะตอนที่มีชีตชื่อปกติในไฟล์เดียวกันที่รายการเช็ค "เหมือนกันเป๊ะ" อยู่แล้วเท่านั้น */
const isCopyName = (n) => {
  const s = String(n || "").trim();
  return /\(\d+\)\s*$/.test(s) || /^(x+|new|temporary|copy)\b/i.test(s) || /\dxx$/i.test(s);
};
// ชื่อชีตหลังตัดหางสำเนาออก — "779 (2)" กับ "779" ถือเป็นใบเดียวกัน
const baseName = (n) => String(n || "").trim().replace(/\s*\(\d+\)\s*$/, "").replace(/xx$/i, "").trim().toUpperCase();
// ชื่อเครื่องจากหัวใบที่หน้างานเว้นจุดไข่ปลาไว้ — "KOITO line : ……………" -> "KOITO"
const cleanName = (s) => String(s || "").replace(/[…\.\s:_]+$/g, "").replace(/\s*\b(line|no\.?)\s*$/i, "").trim();

(async () => {
  // PowerShell เขียนไฟล์นี้พร้อม BOM — JSON.parse ไม่กิน BOM ต้องตัดทิ้งก่อน
  const files = JSON.parse(fs.readFileSync(path.join(TPL_DIR, "_files.json"), "utf8").replace(/^﻿/, ""));
  const out = { source: "Check sheet/ALL_MACHINE/FCT", brands: [], machines: [], checklists: {}, tpls: {} };
  const skipped = [], warn = [], brandSeen = new Map(), codeSeen = new Map();
  let sheetsRead = 0, sheetsOk = 0;

  for (const f of files) {
    if (SKIP_DIRS.some((rx) => rx.test(f.src))) { skipped.push({ file: f.src, why: "ใบของพื้นที่ SIS (มีเครื่องอยู่แล้ว)" }); continue; }
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.readFile(path.join(TPL_DIR, f.file)); }
    catch (e) { skipped.push({ file: f.src, why: "อ่านไฟล์ไม่ได้: " + e.message }); continue; }

    const tplKey = "am_fct_" + f.file.replace(/\.xlsx$/, "");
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
      r.sig = sigOf(r.items);
      r.base = baseName(ws.name);
      tplSheets.push(r.map);
      read.push(r);
    });

    // ---- ทิ้งชีตที่เป็นสำเนาซ้ำในไฟล์เดียวกัน (ชื่อส่อว่าสำเนา + ข้อเหมือนเป๊ะ + ช่วงวันเดียวกัน) ----
    const sheetsUsed = read.filter((r, i) => {
      if (!isCopyName(r.sheetName)) return true;
      const twin = read.find((o, j) => j !== i && !isCopyName(o.sheetName) && o.dayStart === r.dayStart && o.sig === r.sig);
      if (twin) { skipped.push({ file: f.src, sheet: r.sheetName, why: `สำเนาซ้ำของชีต "${twin.sheetName}"` }); return false; }
      return true;
    });
    if (!sheetsUsed.length) continue;
    out.tpls[tplKey] = { file: TPL_REL + f.file, src: f.src, sheets: tplSheets };

    const groups = new Map();      // ตัวตน -> [ผลอ่านของชีต]
    sheetsUsed.forEach((r) => {
      /* ชีตที่ตั้งชื่อเป็นช่วงวัน ("1-15" / "16-31") ไม่ใช่ตัวตนของเครื่อง แต่เป็นครึ่งเดือน
       * -> ใช้ชื่อไฟล์เป็นตัวตนแทน สองชีตจะได้รวมเป็นเครื่องเดียว */
      const dayRange = /^\d{1,2}\s*-\s*\d{1,2}$/.test(r.sheetName.trim());
      const ident = (r.reg || r.mach || r.checker || (dayRange ? "FILE:" + f.file : r.sheetName)).trim().toUpperCase();
      if (!groups.has(ident)) groups.set(ident, []);
      groups.get(ident).push(r);
    });

    groups.forEach((list, ident) => {
      /* แยก "ใบคนละเครื่องที่ดันมีตัวตนซ้ำกัน" ออกจาก "ครึ่งเดือนแรก/หลังของเครื่องเดียวกัน"
       *   ช่วงวันต่างกัน (1-15 กับ 16-31) + ข้อเหมือนกัน หรือชื่อชีตฐานเดียวกัน = เครื่องเดียวกัน
       *   ช่วงวันเดียวกัน = คนละเครื่อง **ยกเว้น** กลุ่มที่ตัวตนมาจากเลขทะเบียนจริง
       *     (ทะเบียนเดียวกัน = เครื่องเดียวกันแน่นอน ชีตที่เกินมาคือสำเนาที่ตั้งชื่อไม่เหมือนกัน) */
      const byReg = /\d{3,}/.test(ident) && list.some((x) => x.reg);
      const units = [];
      list.forEach((r) => {
        // ครึ่งหลังของเดือน: ทะเบียนเดียวกันก็พอ ไม่ต้องให้ข้อเหมือนกัน (ชีต 1708-1/1708-2 ข้อไม่เท่ากันจริง)
        const half = units.find((u) => !u.some((x) => x.dayStart === r.dayStart)
          && (byReg || u[0].sig === r.sig || u[0].base === r.base));
        if (half) { half.push(r); return; }
        /* ทะเบียนเดียวกัน + ช่วงวันเดียวกัน = **สำเนาแน่นอน** เพราะเลขทะเบียนคือตัวตนของเครื่อง
         * (ชีต "1472" กับ "1" · "872" กับ "Temporary" คือใบเดียวกันที่ก๊อปไว้แล้วลืมแก้ชื่อ) */
        const dup = units.find((u) => u.some((x) => x.dayStart === r.dayStart)
          && (byReg || u[0].base === r.base));
        if (dup) { skipped.push({ file: f.src, sheet: r.sheetName, why: `สำเนาซ้ำของ ${ident}` }); return; }
        units.push([r]);
      });
      /* ชีตร่างที่ตั้งชื่อว่า x / xx / New ในกลุ่มที่มีชีตจริงอยู่แล้ว = ทิ้ง
       * (อยู่คนละกลุ่มไม่ทิ้ง เพราะบางไฟล์ชีตจริงชื่อ "x" ชีตเดียวโดด ๆ) */
      if (units.length > 1) {
        for (let i = units.length - 1; i >= 0 && units.length > 1; i--) {
          if (!isCopyName(units[i][0].sheetName)) continue;
          skipped.push({ file: f.src, sheet: units[i][0].sheetName, why: `ชีตร่างในกลุ่ม ${ident}` });
          units.splice(i, 1);
        }
      }
      if (units.length > 1) warn.push({ file: f.src, ident, why: `ตัวตนซ้ำกัน แยกเป็น ${units.length} เครื่อง`,
        sheets: units.map((u) => u.map((x) => x.sheetName).join("+")) });

      units.forEach((u) => {
        u.sort((a, b) => a.dayStart - b.dayStart);
        const head = u[0];
        /* ชีตที่ไม่มีชื่อเครื่องในหัวใบเลย และชื่อชีตก็เป็นแค่ "x" / "xx" / เลขโดด ๆ
         * = ชีตร่างที่คนทำงานทิ้งไว้ ไม่ใช่เครื่อง — ตั้งชื่อให้ไม่ได้ ก็ไม่ควรเดา
         * (ยกไปไว้ใน skipped ให้หน้างานเห็น ถ้าที่จริงเป็นเครื่องค่อยบอกชื่อมา) */
        if (!head.reg && !head.mach && !head.checker && /^(x+|new|temporary|copy|\d{1,2})$/i.test(head.sheetName.trim())) {
          skipped.push({ file: f.src, sheet: head.sheetName, why: "ชีตไม่มีชื่อเครื่องในหัวใบ (น่าจะเป็นชีตร่าง)" });
          return;
        }
        const byFile = (CUST_BY_FILE.find(([rx]) => rx.test(f.src)) || [])[1];
        const cust = (u.find((x) => x.cust) || {}).cust || byFile || fileGroup(f.src);
        const bCode = slugCode(cust).slice(0, 20) || "OTHER";
        if (!brandSeen.has(bCode)) brandSeen.set(bCode, { code: bCode, label: cust, color: COLORS[brandSeen.size % COLORS.length] });

        // เลขเครื่อง: เอาเลขท้ายของเลขทะเบียน ถ้าไม่มีทะเบียนก็ใช้ชื่อเครื่อง/ชื่อชีตแทน
        const src = head.reg || head.mach || head.checker || head.sheetName;
        const num = (String(src).match(/(\d{3,})\s*$/) || [])[1] || "";
        let code = "FCT" + (num || slugCode(cleanName(src)).slice(0, 12) || "X");
        const n = (codeSeen.get(code) || 0) + 1;
        codeSeen.set(code, n);
        if (n > 1) code += String.fromCharCode(64 + n);          // ทะเบียนซ้ำข้ามไฟล์ -> FCT1971B
        /* ชื่อที่แสดง (ดู NAME_FROM_HEAD ข้างบน)
         *   ใบที่หัวใบเขียนชื่อเครื่องจริง -> ชื่อนั้น + เลขทะเบียนในวงเล็บ
         *   ใบชุดเดียวกันแต่ช่องหัวใบยังว่าง  -> ชื่อชีต ซึ่งเป็นตัวตนเดียวที่ใบนั้นมี (KOITO-ROM-6)
         *   นอกนั้นเหมือนเดิม -> "<ลูกค้า> <เลขทะเบียน>" */
        const fromHead = NAME_FROM_HEAD.some((rx) => rx.test(f.src));
        const headName = blankHead(head.mach || head.checker) ? "" : cleanName(head.mach || head.checker);
        const label = fromHead && headName ? `${headName}${head.reg ? ` (${head.reg})` : ""}`.slice(0, 46)
          : fromHead ? (head.sheetName || cleanName(src)).slice(0, 46)
          : num ? `${cust} ${num}` : (cleanName(src) || head.sheetName).slice(0, 40);

        out.checklists[code] = head.items;
        out.machines.push({
          code, name: label, brand: bCode, no: num || code.replace(/^FCT/, ""), tpl: tplKey,
          sheets: u.map((x) => x.sheetName), cl: code,
          color: brandSeen.get(bCode).color, reg: head.reg || "", srcFile: f.src,
          days: u.map((x) => `${x.dayStart}-${x.dayEnd}`).join(","),
          itemRowsExcel: head.itemRowsExcel, headSheet: head.sheetName,
        });
      });
    });
  }

  /* ชื่อซ้ำกันสองตัวขึ้นไป = แยกไม่ออกบนหน้าจอ เติมชื่อชีตต่อท้ายให้
   * (เกิดกับใบที่หัวใบเขียนแค่ "KOITO line : ……" เหมือนกันหมดทุกชีต) */
  const nameCount = {};
  out.machines.forEach((m) => { nameCount[m.name] = (nameCount[m.name] || 0) + 1; });
  out.machines.forEach((m) => { if (nameCount[m.name] > 1) m.name = `${m.name} (${m.headSheet})`.slice(0, 46); });

  out.brands = [...brandSeen.values()].sort((a, b) => a.label.localeCompare(b.label));
  out.machines.sort((a, b) => a.brand.localeCompare(b.brand) || String(a.no).localeCompare(String(b.no)));
  out.skipped = skipped;
  out.warn = warn;

  fs.writeFileSync(path.join(__dirname, "fct.json"), JSON.stringify(out, null, 1), "utf8");
  console.log(`อ่าน ${files.length} ไฟล์ · ${sheetsRead} ชีต (ใช้ได้ ${sheetsOk})`);
  console.log(`เครื่อง ${out.machines.length} ตัว · กลุ่ม ${out.brands.length} · ฟอร์ม ${Object.keys(out.tpls).length} ไฟล์`);
  const byB = {};
  out.machines.forEach((m) => { byB[m.brand] = (byB[m.brand] || 0) + 1; });
  out.brands.forEach((b) => console.log(`  ${b.label.padEnd(24)} ${String(byB[b.code] || 0).padStart(3)} เครื่อง`));
  const half = out.machines.filter((m) => m.sheets.length > 1).length;
  console.log(`\nเครื่องที่ใบแยกครึ่งเดือน (2 ชีต) ${half} ตัว · เตือน ${warn.length} · ข้ามชีต ${skipped.length}`);
})().catch((e) => { console.error("ล้มเหลว:", e.message, e.stack); process.exit(1); });
