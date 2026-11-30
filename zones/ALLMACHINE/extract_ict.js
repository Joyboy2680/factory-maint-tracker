#!/usr/bin/env node
/* อ่านใบเช็ค ICT (F-EN-001) ออกมาเป็น checklist + แผนที่ช่องในฟอร์ม
 *   node zones/ALLMACHINE/extract_ict.js
 * เขียนผลลง zones/ALLMACHINE/ict.json — server.js อ่านไฟล์นั้น ไม่ได้อ่าน .xlsx ตอนรัน
 * รันใหม่เมื่อโรงงานส่งฟอร์มรุ่นใหม่มา แล้วเทียบ diff ก่อน commit */
const path = require("path");
const fs = require("fs");
const ExcelJS = require("exceljs");

const ROOT = path.join(__dirname, "..", "..");
const SRC = path.join(ROOT, "Check sheet", "ALL_MACHINE", "ICT",
  "01. Check sheet machine ICT ( F-EN-001 ) Rev.01 ( ใช้งาน ).xlsx");

/* ยี่ห้อ -> ชีตครึ่งเดือนแรก/หลัง + จำนวนเครื่องหน้างาน (หัวหน้าพื้นที่แจ้ง 8 ก.ย. 2026)
 * ชื่อชีตในไฟล์มีเว้นวรรคหน้า/หลังปนอยู่ ("  Willtech1", "Almax1 ") — ต้อง trim ก่อนเทียบ */
/* ฟอร์มเปล่า — แยกไฟล์ "ต่อยี่ห้อ" ไม่ใช่ไฟล์เดียว 10 ชีต
 * ใบต้นฉบับหนัก 10 MB เพราะฝังรูปไว้ทุกชีต ถ้า export ทั้งเล่มต่อเครื่อง 39 เครื่อง
 * = 400 MB ต่อรอบ และคนเปิดใบของ FOCUS 1 จะเจอชีตของ Willtech/Almax ติดมาด้วย
 * แยกเป็น 5 ไฟล์แล้วแต่ละใบมีแค่ 2 ชีตของยี่ห้อตัวเอง (ครึ่งเดือนแรก/หลัง) */
const TPL_PRE = "am_ict_";

const BRANDS = [
  { code: "FOCUS",    label: "FOCUS",    sheets: ["Focus1", "Focus2"],       count: 3,  color: "#0ea5e9" },
  { code: "WILLTECH", label: "WILLTECH", sheets: ["Willtech1", "Willtech2"], count: 19, color: "#22c55e" },
  { code: "ALMAX",    label: "ALMAX",    sheets: ["Almax1", "Almax2"],       count: 12, color: "#f97316" },
  { code: "OKANO",    label: "OKANO",    sheets: ["OKano1", "OKano2"],       count: 2,  color: "#a855f7" },
  { code: "TRI",      label: "TRI",      sheets: ["TRI1", "TRI2"],           count: 3,  color: "#ec4899" },
];

const txt = (v) => {
  if (v == null) return "";
  if (typeof v === "object") v = v.richText ? v.richText.map((t) => t.text).join("") : (v.text || v.result || "");
  return String(v).replace(/\s+/g, " ").trim();
};
const cell = (ws, r, c) => txt(ws.getRow(r).getCell(c).value);

// แถวหัวตาราง: แถวที่คอลัมน์ B เขียนว่า "No." — ฟอร์มแต่ละยี่ห้อไม่ได้อยู่แถวเดียวกันเสมอ
function headerRow(ws) {
  for (let r = 1; r <= 30; r++) if (/^no\.?$/i.test(cell(ws, r, 2))) return r;
  throw new Error("หาแถวหัวตาราง (No.) ไม่เจอในชีต " + ws.name);
}
// คอลัมน์ของวันที่ 1 = ช่องแรกทางขวาของ "Operation method..." ที่มีเลขวัน
function day1col(ws, hr) {
  for (let c = 9; c <= 40; c++) if (cell(ws, hr, c) === "1" || cell(ws, hr, c) === "16") return c;
  throw new Error("หาคอลัมน์วันที่ 1 ไม่เจอในชีต " + ws.name);
}
// แถวลายเซ็น
function signRows(ws, from) {
  const out = {};
  for (let r = from; r <= from + 40; r++) {
    const t = cell(ws, r, 2);
    if (/^check\s*by/i.test(t)) out.cb = r;
    else if (/^leader/i.test(t)) out.leader = r;
    else if (/^supervisor/i.test(t)) out.sup = r;
    else if (/บันทึกเพิ่มเติม/.test(t)) { out.note = r; break; }
  }
  return out;
}

function readSheet(wb, name) {
  const ws = wb.worksheets.find((w) => w.name.trim() === name.trim());
  if (!ws) throw new Error("ไม่พบชีต " + name + " (มี: " + wb.worksheets.map((w) => w.name).join("|") + ")");
  const hr = headerRow(ws);
  const d1 = day1col(ws, hr);
  const first = cell(ws, hr, d1) === "16" ? 16 : 1;
  const sg = signRows(ws, hr + 1);
  const lastItemRow = (sg.cb || hr + 20) - 1;

  /* รายการเช็ค — คอลัมน์ B เลขข้อ · C ชื่อ · E สเปก · G วิธี · N ป้ายข้อย่อย
   * ข้อเดียวกันกินหลายแถว = ข้อย่อย (Measure/Relay board, OK/NG, Sensor 1..n)
   * บางแถวเว้นเลขข้อไว้เพราะ merge กับแถวบน — สืบทอดเลขข้อล่าสุดลงมา */
  const rows = [];
  let lastNo = "";
  for (let r = hr + 1; r <= lastItemRow; r++) {
    const noRaw = cell(ws, r, 2);
    const no = noRaw || lastNo;
    if (!no || !/^\d+$/.test(no)) continue;
    lastNo = no;
    rows.push({ row: r, no: +no, item: cell(ws, r, 3), spec: cell(ws, r, 5), method: cell(ws, r, 7), sub: cell(ws, r, 14) || cell(ws, r, 13) });
  }
  // แถวที่ชื่อ/สเปกว่างเพราะ merge ขึ้นไป -> ยืมของแถวแรกของข้อนั้น
  const byNo = new Map();
  rows.forEach((x) => { if (!byNo.has(x.no)) byNo.set(x.no, []); byNo.get(x.no).push(x); });
  byNo.forEach((list) => {
    const src = list.find((x) => x.item) || list[0];
    list.forEach((x) => { x.item = x.item || src.item; x.method = x.method || src.method; });
    /* ป้ายข้อย่อย — ฟอร์มบอกไว้ 2 ทาง แล้วแต่ยี่ห้อ อย่าอ่านทางเดียว
     *   ก) คอลัมน์ N/M เขียนป้ายไว้ตรงๆ (Almax/TRI: "OK","NG","1".."10","Have")
     *   ข) ไม่มีป้าย แต่ "สเปกของแต่ละแถวต่างกัน" (Focus/Okano/Willtech ข้อ Self test:
     *      แถวบน "Measure board" แถวล่าง "Relay board") -> เอาสเปกมาเป็นป้าย
     * ถ้าอ่านแต่ทาง ก) ข้อ Self test จะได้ป้าย "ตัวที่ 1 / ตัวที่ 2" ซึ่งไม่บอกอะไรเลย */
    const specs = list.map((x) => x.spec);
    const specsDiffer = list.length > 1 && new Set(specs.filter(Boolean)).size === list.length;
    list.forEach((x, i) => {
      if (!x.sub && specsDiffer) x.sub = specs[i];
      // ป้ายที่เป็นตัวเลขล้วน ("1","2","3") อ่านไม่รู้เรื่องบนหน้าจอ -> เติมคำว่า "จุดที่"
      if (/^\d+$/.test(x.sub)) x.sub = "จุดที่ " + x.sub;
      x.spec = x.spec || src.spec;
    });
    // สเปกของข้อแม่ = รวมสเปกของทุกแถวย่อยที่ต่างกัน (ไม่งั้นได้แค่ของแถวแรก)
    if (specsDiffer) list.forEach((x) => { x.parentSpec = specs.join(" / "); });
  });

  return { ws, name: ws.name, hr, d1, first, sg, byNo, sheetIndex: wb.worksheets.indexOf(ws) };
}

function build() {
  return new ExcelJS.Workbook().xlsx.readFile(SRC).then((wb) => {
    const out = { source: path.relative(ROOT, SRC), brands: [], machines: [], checklists: {}, tpls: {} };
    BRANDS.forEach((b) => {
      const s1 = readSheet(wb, b.sheets[0]);
      const s2 = readSheet(wb, b.sheets[1]);

      // ---- checklist (อ่านจากชีตครึ่งเดือนแรก ชีตหลังต้องเหมือนกันเป๊ะ) ----
      const items = [];
      const itemRow = {}, subRows = {};
      s1.byNo.forEach((list, no) => {
        const first = list[0];
        const it = { no, item: first.item, spec: first.parentSpec || first.spec, method: first.method };
        if (list.length > 1) {
          it.subs = list.map((x, i) => ({ no: `${no}.${i + 1}`, label: x.sub || `ตัวที่ ${i + 1}` }));
          list.forEach((x, i) => { subRows[`${no}.${i + 1}`] = x.row - 1; });
          itemRow[String(no)] = list[0].row - 1;
        } else {
          itemRow[String(no)] = first.row - 1;
        }
        items.push(it);
      });
      items.sort((a, b2) => a.no - b2.no);
      out.checklists[b.code] = items;

      // ---- แผนที่ช่องในฟอร์ม (เลข 0-based เหมือน templates/xls_map.json) ----
      const tplSheets = [];
      [s1, s2].forEach((s, si) => {
        const rowsOf = (sheet) => {
          const ir = {}, sr = {};
          sheet.byNo.forEach((list, no) => {
            if (list.length > 1) { list.forEach((x, i) => { sr[`${no}.${i + 1}`] = x.row - 1; }); ir[String(no)] = list[0].row - 1; }
            else ir[String(no)] = list[0].row - 1;
          });
          return { ir, sr };
        };
        const { ir, sr } = rowsOf(s);
        tplSheets.push({
          name: s.name, sheetIndex: si, hr: s.hr - 1, day1col: s.d1 - 1,
          dayStart: s.first, dayEnd: s.first === 1 ? 15 : 31,
          itemRow: ir, subRows: sr,
          cbRow: s.sg.cb != null ? s.sg.cb - 1 : null,
          leaderRow: s.sg.leader != null ? s.sg.leader - 1 : null,
          supRow: s.sg.sup != null ? s.sg.sup - 1 : null,
          /* หัวใบที่ต้องเขียนทับตอน export — "No." ของเครื่อง กับปีในหัวใบ
           * ฟอร์มพิมพ์ "Year : 2026" ไว้ตายตัว พอขึ้นปีใหม่ใบที่ export จะยังเป็นปีเก่า */
          noCell: { row: 5, col: 5 },      // F6 (0-based) ช่องเลขเครื่องใต้ป้าย No.
          yearCell: { row: 4, col: 17 },   // R5 (0-based) ช่อง merge R5:T6 "Year : ปี"
          brandCell: { row: 5, col: 1 },   // B6 ชื่อยี่ห้อ (มีอยู่แล้ว เขียนทับให้ตรงกันไว้)
        });
      });

      const tplKey = TPL_PRE + b.code.toLowerCase();
      out.tpls[tplKey] = { file: tplKey + ".xlsx", src: [s1.name, s2.name], sheets: tplSheets };
      out.brands.push({ code: b.code, label: b.label, color: b.color });
      /* หนึ่งยี่ห้อ = หนึ่งใบเช็ค · เครื่องทุกตัวของยี่ห้อใช้ใบเดียวกัน (cl ชี้ไปที่ checklists)
       * ในกระดาษคือปริ๊นใบเดียวกันหลายแผ่นแล้วเขียนเลขเครื่องลงช่อง "No." เอง
       * ตอน export จึงเขียนเลขให้ผ่าน noCell (ดู buildXlsWrites ใน server.js) */
      for (let n = 1; n <= b.count; n++) {
        out.machines.push({ code: b.code + n, name: `${b.label} ${n}`, brand: b.code,
          no: n, tpl: tplKey, sheets: null, cl: b.code, color: b.color });
      }
      out._sum = out._sum || [];
      out._sum.push({ label: b.label, count: b.count, items: items.length, sheets: [s1.name, s2.name], file: tplKey + ".xlsx" });
    });
    return out;
  });
}

build().then((out) => {
  const dest = path.join(__dirname, "ict.json");
  delete out._sumKeep;
  fs.writeFileSync(dest, JSON.stringify(out, null, 2), "utf8");
  console.log("เขียน " + path.relative(ROOT, dest));
  (out._sum || []).forEach((b) => console.log(`  ${b.label.padEnd(9)} ${String(b.count).padStart(2)} เครื่อง · ${b.items} ข้อ · ชีต ${b.sheets.join(" + ")} -> ${b.file}`));
  console.log("");
  console.log("ขั้นต่อไป: แยกฟอร์มเปล่าต่อยี่ห้อด้วย  powershell -File zones/ALLMACHINE/split_tpl.ps1");
}).catch((e) => { console.error("ล้มเหลว:", e.message); process.exit(1); });
