/* ถอดใบ Fixture (.xlsx) ทั้งหมดเป็นข้อมูลที่ระบบใช้ได้ — รันซ้ำได้ทุกครั้งที่ฟอร์มเปลี่ยน
 *   node zones/FIXTURE/extract.js            พื้นที่ FIXTURE (ค่าตั้งต้น)
 *   node zones/FIXTURE/extract.js BOSCH      พื้นที่ BOSCH (ใบ Bosch-1..3.xlsx ฟอร์มเดียวกันเป๊ะ)
 * รายชื่อพื้นที่/โฟลเดอร์ต้นทางอยู่ที่ zones/fixture_zones.js ที่เดียว (fixture.js อ่านตารางเดียวกัน)
 * ผลลัพธ์ (เขียนทับของเดิม **เฉพาะพื้นที่ที่สั่ง**):
 *   fixtures.json    รายชื่อ fixture ทุกตัว + ค่าพิกัด + เดือนที่ถูกถม + ตำแหน่งแถว/คอลัมน์ของใบตัวนั้น
 *   checklists.json  ใบเช็คแต่ละแบบ พร้อมข้อย่อย (เป็นข้อมูล "ของใบ" ใช้ร่วมกันหลาย fixture)
 *   _extract_problems.json  ชีตที่อ่านไม่ได้/ไม่ใช่ใบ maintenance
 *
 * ⚠ กฎที่พลาดง่าย 5 ข้อ (เคยพลาดมาแล้วทั้งห้า):
 *
 * 1. ช่องถมสีทึบ = เดือนนั้นไม่ต้องเช็ค
 *    **ห้ามอ่านสีผ่าน exceljs** — ใบชุดนี้ถมด้วย "ขาว tint -0.15" (เทา D9D9D9) ซึ่งเป็นสีแบบ
 *    theme ไม่มี argb ให้อ่าน ถ้าเช็ค fill.fgColor.argb จะได้ 0 ช่องทั้งที่จริงมี 49,527 ช่อง
 *    ต้องแกะ xl/styles.xml เอง แล้วคำนวณ tint ทับสีฐานจาก xl/theme/theme1.xml (ดู isShadedList)
 *    ถมครบ 12 เดือน = ข้อนั้น fixture ตัวนี้ไม่ต้องเช็คเลย · ถมบางเดือน = เช็คเฉพาะเดือนที่เหลือ
 *
 * 2. ข้อย่อย ดูจาก merge ไม่ใช่เลขที่พิมพ์
 *    เลขข้อคอลัมน์ A ถ้า merge คร่อมหลายแถว = แถวพวกนั้นเป็นจุดย่อยของเลขเดียวกัน
 *    บรรทัดแรกคีย์ "N" บรรทัดถัดไป "N.1", "N.2" ... (กติกาเดียวกับ SIS ดู docs/xls-forms.md)
 *
 * 3. คอลัมน์ "มาตรฐานการตรวจสอบ" ถูกใช้ปนกัน 2 อย่าง
 *    - ค่าพิกัดจริง เช่น "3.60 - 3.90 mm." = ของ "เฉพาะ fixture ตัวนั้น" (fixture ที่ใช้ใบเดียวกัน
 *      ยังมีจุดวัดไม่เท่ากัน) จึงเก็บไว้ที่ fixture ไม่ใช่ที่ใบ
 *    - บล็อกอ้างอิงเอกสาร (FW-ZZ-220 ฯลฯ) ที่วางพาดหลายแถว = ทิ้ง
 *    ถ้าเอา spec ไปรวมในลายเซ็นใบ จะได้ 641 แบบแทนที่จะเป็นไม่กี่สิบแบบ
 *
 * 4. **ห้ามล็อกแถวสุดท้ายของตารางเป็นเลขตายตัว** (พลาดมาแล้ว 3 ก.ย. 2026)
 *    เดิมเขียน ROW_TO = 27 ตายตัว เพราะใบส่วนใหญ่จบที่ 27 จริง — แต่ **154 จาก 843 ชีต
 *    ตารางยาวกว่านั้น** (ยาวสุดถึงแถว 45) ผลคือข้อท้าย ๆ หายไปเงียบ ๆ ทั้งใบ เช่น
 *    "วัดขนาด Guide Pin ตัวที่ 6-11", "ตรวจสอบ Probe Pin" ทุกข้อย่อย และ "Spring force ตัวที่ 1-10"
 *    หน้างานเป็นคนจับได้ว่ากรอกไม่ครบ
 *    ตอนนี้หาแถวจบเองจากคำว่า "สัญลักษณ์ในการตัดสินใจ" ในคอลัมน์ A (ตรวจแล้วมีครบทั้ง 843 ชีต)
 *
 * 5. คอลัมน์เดือนก็ไม่ได้อยู่ที่ I..T เสมอ
 *    ชีต 1179 หัวเดือนอยู่ K..V (คอลัมน์ spec กว้างกว่าเพื่อน) จึงต้องหาคอลัมน์ "Jan." ในแถว 5 เอง
 *    ตำแหน่งที่หาได้เก็บลง fixtures.json (monCol/rows) ให้ตัว Export ใช้ต่อ ไม่ต้องเดาอีก
 */
const fs = require("fs");
const path = require("path");
const ExcelJS = require("exceljs");
const JSZip = require("jszip");

/* พื้นที่ที่จะถอด — รับจาก argv ตัวแรก ไม่ใส่ = FIXTURE เหมือนเดิม */
const FX_ZONES = require("../fixture_zones.js");
const ZONE = (process.argv[2] || "FIXTURE").toUpperCase();
if (!FX_ZONES[ZONE]) {
  console.error("ไม่รู้จักพื้นที่ " + ZONE + " — ที่มีคือ: " + Object.keys(FX_ZONES).join(", "));
  process.exit(1);
}
const ROOT = path.join(__dirname, "..", "..");
const SRC = path.join(ROOT, ...FX_ZONES[ZONE].src);
const OUT = path.join(ROOT, "zones", ZONE);
fs.mkdirSync(OUT, { recursive: true });
console.log(`[${ZONE}] อ่านจาก ${path.relative(ROOT, SRC)} -> เขียนลง zones/${ZONE}/`);

const ROW_FROM = 6;                       // แถวแรกของรายการตรวจเช็ค (หัวตารางอยู่แถว 4-5)
const COL_NO = 1, COL_NAME = 2, COL_SPEC = 6;   // A / B / F
const HDR_ROW = 5;                        // แถวที่มีชื่อเดือน Jan..Dec
const FOOT_RE = /สัญลักษณ์ในการตัดสินใจ/;    // ข้อความที่บอกว่าตารางจบแล้ว

/* `dirs` = อ่านเฉพาะโฟลเดอร์ย่อยพวกนี้ใต้ src (ไม่ใส่ = อ่านทั้งโฟลเดอร์)
 * KOITO ต้องใช้ — `Check sheet/KOITO/` มีใบเช็คเครื่องรายวัน (.xls/.xlsx ของ FCT) ปนอยู่ด้วย
 * ถ้าอ่านทั้งโฟลเดอร์ ใบ "Check probe pin function" (.xlsx) จะถูกลากมาเป็น fixture */
const DIRS = FX_ZONES[ZONE].dirs || null;
const walk = (d, out = [], top = true) => {
  for (const f of fs.readdirSync(d)) {
    if (top && DIRS && !DIRS.includes(f)) continue;
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) walk(p, out, false);
    else if (/\.xlsx$/i.test(f) && !/^~\$/.test(f)) out.push(p);
  }
  return out;
};
const colNum = (s) => { let n = 0; for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64); return n; };
const txt = (c) => {
  let v = c.value;
  if (v && typeof v === "object") v = v.richText ? v.richText.map((t) => t.text).join("") : (v.text || v.result || "");
  return String(v == null ? "" : v).replace(/\s+/g, " ").trim();
};
/* ตัดหัวป้ายออกจากข้อความในช่อง — ใบเขียนไม่เหมือนกัน ("Fixture no. : 0090", "Fixture No.:0090",
 * "Fixture no : 0090" · บางใบมีชื่อรุ่นต่อท้ายในช่องเดียวกัน) จึงตัดด้วย regex ไม่สนตัวพิมพ์ใหญ่เล็ก
 *
 * ⚠ ต้องข้าม **จุด** ที่ตามหลังป้ายด้วย ("Fixture no**.** : 1202")
 *   เดิมข้ามได้แค่ช่องว่างกับ ":" พอเจอจุดก่อนก็ตัดไม่ผ่าน คืนค่าเป็น ". : 1202" แล้ว
 *   firstToken() อ่านไม่ออก เลยตกไปใช้ "ชื่อชีต" แทน
 *   ส่วนใหญ่ไม่มีใครเห็น เพราะชีตมักตั้งชื่อเป็นเลข fixture อยู่แล้ว — แต่ 12 ชีตที่ตั้งชื่อว่า
 *   "1".."6" กลายเป็น fixture เลข 1..6 ทั้งที่ของจริงคือ 1202-1206, 1176, 1185 */
const after = (s, label) => {
  const m = s.match(new RegExp(label + "\\s*\\.?\\s*[:：]?\\s*", "i"));
  return (m ? s.slice(m.index + m[0].length) : s).trim();
};
/* เลข fixture: เอาก้อนแรกที่เป็นตัวเลข/ตัวอักษรล้วน ถ้าอ่านจากช่องไม่ได้ค่อยใช้ชื่อชีต
 * (บางชีตชื่อว่า "1096 รอวัด Guide" — เอาเฉพาะเลขหน้า ไม่เอาหมายเหตุต่อท้าย) */
const firstToken = (t) => { const m = String(t || "").trim().match(/^[A-Za-z0-9_-]+/); return m ? m[0] : ""; };
const fixNoOf = (cellText, sheetName) => firstToken(after(cellText, "Fixture no")) || firstToken(sheetName) || String(sheetName).trim();

/* เลขที่ "ชื่อไฟล์" บอกว่าอยู่ในใบนี้ — รับทั้งลิสต์และช่วง
 *   "20. 1134,1135,1136,1137,1079,1083.xlsx" -> 1134 1135 1136 1137 1079 1083
 *   "03. No. 0332- 0341  ( Week -1 )...ok..xlsx" -> 0332..0341
 * (ตัด "Week -1" ทิ้งก่อน ไม่งั้นเลข 1-4 ของรอบจะปนเข้ามา) */
function nosInFileName(base) {
  const t = String(base).replace(/\.xlsx$/i, "").replace(/week\s*-?\s*\d/gi, "").replace(/^\s*\d{1,2}\s*\./, "");
  const out = new Set();
  for (const m of t.matchAll(/(\d{3,4})\s*-\s*(\d{3,4})/g)) {          // ช่วง เช่น 0332- 0341
    const a = +m[1], b = +m[2];
    if (b > a && b - a <= 60) for (let i = a; i <= b; i++) out.add(String(i).padStart(4, "0"));
  }
  for (const m of t.matchAll(/\d{3,4}/g)) out.add(m[0].padStart(4, "0"));
  return out;
}
const norm4 = (x) => { const m = String(x || "").match(/\d{3,4}/); return m ? m[0].padStart(4, "0") : ""; };

/* ⚠ ชื่อชีตกับช่อง "Fixture no." ในใบ **ไม่ตรงกัน 8 ชีต** เพราะคนทำใบก๊อปชีตเดิมมาแล้วลืมแก้เลข
 * เดิมเชื่อช่องในใบเสมอ -> fixture 0608 0635 1134 1135 1136 1137 หายไปจากระบบทั้งตัว
 * (กลายเป็น 0599 กับ 1079 ซ้ำกันหลายใบ ซึ่งคือ "ตัวซ้ำ" ที่หน้างานเห็น 3 ก.ย. 2026)
 * ตัวตัดสินคือ **ชื่อไฟล์** ซึ่งไล่เลขที่อยู่ในใบไว้อยู่แล้ว: ฝั่งไหนตรงกับชื่อไฟล์ เชื่อฝั่งนั้น
 * เสมอกัน/ไม่มีข้อมูล = เชื่อช่องในใบเหมือนเดิม
 *   03. No. 0332- 0341   ชีต "330" vs ช่อง 0340 -> ช่องถูก (ชื่อชีตพิมพ์ตก)
 *   No. 0559,0608,0635   ชีต "0608" vs ช่อง 0599 -> ชื่อชีตถูก (ช่องลืมแก้)
 *   20. 1134,…,1083      ชีต "1134" vs ช่อง 1079 -> ชื่อชีตถูก (ช่องลืมแก้) */
function pickNo(cellText, sheetName, fileBase, owned, warn) {
  const cell = fixNoOf(cellText, sheetName);
  const sheet = firstToken(sheetName) || String(sheetName).trim();
  if (norm4(cell) === norm4(sheet) || !norm4(sheet) || !norm4(cell)) return cell;
  /* เลขในช่องถูกจองโดยชีตอื่นที่ชื่อกับช่องตรงกันอยู่แล้ว -> ชีตนี้คือของก๊อปที่ลืมแก้ */
  if (owned && owned.has(norm4(cell))) {
    warn({ sheet: sheetName, cell, used: sheet, why: "เลขในช่องเป็นของชีตอื่นในไฟล์เดียวกัน — ก๊อปมาแล้วลืมแก้" });
    return sheet;
  }
  const inFile = nosInFileName(fileBase);
  const cOk = inFile.has(norm4(cell)), sOk = inFile.has(norm4(sheet));
  if (sOk && !cOk) { warn({ sheet: sheetName, cell, used: sheet, why: "ช่องในใบลืมแก้เลข — ชื่อไฟล์ยืนยันชื่อชีต" }); return sheet; }
  if (cOk && !sOk) { warn({ sheet: sheetName, cell, used: cell, why: "ชื่อชีตพิมพ์ตก — ชื่อไฟล์ยืนยันช่องในใบ" }); return cell; }
  warn({ sheet: sheetName, cell, used: cell, why: "ชื่อไฟล์ตัดสินไม่ได้ ใช้ช่องในใบตามเดิม" });
  return cell;
}

/* สีของ theme — Excel สลับ index 0<->1 และ 2<->3 เทียบกับลำดับใน theme1.xml */
async function themeColors(zip) {
  const t = zip.file("xl/theme/theme1.xml"); if (!t) return [];
  const scheme = ((await t.async("string")).match(/<a:clrScheme[^>]*>([^]*?)<\/a:clrScheme>/) || [])[1] || "";
  const map = {};
  for (const m of scheme.matchAll(/<a:(\w+)>\s*<a:(?:srgbClr val|sysClr[^>]*lastClr)="([0-9A-Fa-f]{6})"/g)) map[m[1]] = m[2].toUpperCase();
  const arr = ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6"].map((k) => map[k] || "FFFFFF");
  return [arr[1], arr[0], arr[3], arr[2], ...arr.slice(4)];
}
const applyTint = (v, t) => (t < 0 ? v * (1 + t) : v + (255 - v) * t);
function isDark(hex, tint) {
  const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
  return 0.299 * applyTint(r, tint) + 0.587 * applyTint(g, tint) + 0.114 * applyTint(b, tint) < 250;
}
/* คืน array: fillId -> ถือว่า "ถม" ไหม */
async function isShadedList(zip) {
  const st = await zip.file("xl/styles.xml").async("string");
  const theme = await themeColors(zip);
  const block = (st.match(/<fills[^>]*>([^]*?)<\/fills>/) || [])[1] || "";
  return [...block.matchAll(/<fill>([^]*?)<\/fill>/g)].map((m) => {
    const x = m[1];
    const p = (x.match(/patternType="([^"]+)"/) || [])[1] || "none";
    if (p === "none" || p === "gray125") return false;
    const fg = (x.match(/<fgColor\b([^>]*)\/?>/) || [])[1] || "";
    const rgb = fg.match(/rgb="([0-9A-Fa-f]{6,8})"/);
    const th = fg.match(/theme="(\d+)"/);
    const tint = +((fg.match(/tint="([-0-9.]+)"/) || [])[1] || 0);
    return isDark(rgb ? rgb[1].slice(-6).toUpperCase() : th ? (theme[+th[1]] || "FFFFFF") : "FFFFFF", tint);
  });
}
/* styleId -> fillId
 * ⚠ ต้องจับ <xf> ทีละก้อนเต็ม ๆ แยกเคส "ปิดในตัว" กับ "มีลูกข้างใน" ให้ขาดจากกัน
 *   เขียนรวบเป็น /<xf\b([^>]*)(?:\/>|>[^]*?<\/xf>)/ ไม่ได้ — มันกลืน <xf/> ตัวถัดไป
 *   ทำให้ **นับตก 1 ตัว แล้วเลข style เลื่อนทั้งแถบ** ผลคือช่องถม/ไม่ถมสลับกันหมด
 *   (เคยพลาดมาแล้ว: อ่าน 0090 ได้ว่าข้อ 4-10 ถมทั้งปี ทั้งที่ของจริงคือข้อ 2.1-2.5 ต่างหาก) */
async function fillIdOfXf(zip) {
  const st = await zip.file("xl/styles.xml").async("string");
  const block = (st.match(/<cellXfs[^>]*>([^]*?)<\/cellXfs>/) || [])[1] || "";
  const one = block.match(/<xf\b[^>]*\/>|<xf\b[^>]*>[^]*?<\/xf>/g) || [];
  return one.map((x) => +(x.match(/fillId="(\d+)"/) || [])[1] || 0);
}

(async () => {
  const files = walk(SRC);
  let fixtures = [];
  const problems = [];
  /* ใบเก่าที่ถูกตัดออกเพราะมีใบปีใหม่กว่าของเลขเดียวกัน (ดูหัวข้อ "เลขซ้ำ" ด้านล่าง) */
  const dropped = [];
  const noWarn = [];        // ชีตที่ชื่อชีตกับช่องในใบไม่ตรงกัน (pickNo ตัดสินให้แล้ว)
  const tplById = new Map();
  let done = 0, cutFixed = 0;

  for (const f of files) {
    const buf = fs.readFileSync(f);
    const zip = await JSZip.loadAsync(buf);
    const shadedFill = await isShadedList(zip);
    const xfFill = await fillIdOfXf(zip);
    const sheetFiles = Object.keys(zip.files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
      .sort((a, b) => +a.match(/(\d+)/)[1] - +b.match(/(\d+)/)[1]);
    /* ต่อชีต: Set ของ "row,col" ที่ถูกถม — เก็บทุกช่องไปก่อน ค่อยไปกรองตอนรู้ขอบเขตของชีตนั้น
     * (เดิมกรองตั้งแต่ตรงนี้ด้วยเลขตายตัว พอขอบเขตจริงไม่เท่ากันก็อ่านผิด) */
    const shadedOf = [];
    for (const sfile of sheetFiles) {
      const xml = await zip.file(sfile).async("string");
      const set = new Set();
      for (const m of xml.matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>[^]*?<\/c>)/g)) {
        if (shadedFill[xfFill[+(m[3].match(/\bs="(\d+)"/) || [])[1] || 0] || 0]) set.add(+m[2] + "," + colNum(m[1]));
      }
      shadedOf.push(set);
    }

    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf); } catch (e) { problems.push({ file: f, error: e.message }); continue; }
    const rel = path.relative(SRC, f).replace(/\\/g, "/");
    /* รอบเดินเช็ค — อยู่ได้ 2 ที่ ต้องดูทั้งคู่:
     *   ชื่อโฟลเดอร์  "Main. fixture all ( week -1 )...ok"
     *   ชื่อไฟล์      "Main. fixture koito/Week 3 - 631,632,...xlsx"
     * เดิมดูแค่ชื่อโฟลเดอร์ ทำให้ทั้งแฟ้ม koito (111 ตัว) กับ nal (2 ตัว) กลายเป็น "นอกรอบ"
     * ทั้งที่ชื่อไฟล์บอกรอบไว้ครบทุกใบ — ตรวจแล้วได้รอบครบ 113/113 ตัว ไม่มี "นอกรอบ" เหลือ */
    const week = (path.basename(path.dirname(f)).match(/week\s*-?\s*(\d)/i)
      || path.basename(f).match(/week\s*-?\s*(\d)/i) || [])[1] || "";

    /* เลขที่ "มีเจ้าของชัดเจน" ในไฟล์นี้ = ชีตที่ชื่อชีตกับช่องในใบตรงกันเอง
     * ใช้ตัดสินชีตที่ก๊อปมาแล้วลืมแก้เลข: ถ้าเลขในช่องถูกจองโดยชีตอื่นที่ตรงกันอยู่แล้ว
     * ชีตนี้ต้องไม่ใช่เจ้าของเลขนั้น -> เชื่อชื่อชีตแทน
     * (ไฟล์ "20. 1134,1135,1136,1137,1079,1083" มีชีต 1079 ที่ตรงกันอยู่จริง
     *  อีก 4 ชีตที่ช่องเขียน 1079 เหมือนกันจึงเป็นของก๊อปมา) */
    const owned = new Set();
    wb.worksheets.forEach((ws) => {
      const c = norm4(fixNoOf(txt(ws.getCell(3, COL_SPEC)), ws.name));
      const n = norm4(firstToken(ws.name) || ws.name);
      if (c && c === n) owned.add(c);
    });

    wb.worksheets.forEach((ws, si) => {
      const title = txt(ws.getCell(1, 1));
      if (!/FIXTURE MAINTENANCE RECORD/i.test(title)) {
        problems.push({ file: rel, sheet: ws.name, note: "ไม่ใช่ใบ maintenance: " + title.slice(0, 60) });
        return;
      }

      /* ---- หาโครงของ "ชีตนี้" เอง ไม่ใช้เลขตายตัว (กฎข้อ 4 และ 5) ---- */
      let footRow = 0;
      for (let r = ROW_FROM; r <= Math.min(ws.rowCount, 200); r++) {
        if (FOOT_RE.test(txt(ws.getCell(r, COL_NO)))) { footRow = r; break; }
      }
      if (!footRow) { problems.push({ file: rel, sheet: ws.name, note: "หาแถวจบตารางไม่เจอ" }); return; }
      const rowTo = footRow - 1;
      if (rowTo > 27) cutFixed++;                 // ใบที่ของเดิมเคยตัดทิ้ง

      let monFrom = 0;
      for (let c = 5; c <= 30; c++) if (/^Jan/i.test(txt(ws.getCell(HDR_ROW, c)))) { monFrom = c; break; }
      if (!monFrom) { problems.push({ file: rel, sheet: ws.name, note: "หาคอลัมน์เดือนไม่เจอ" }); return; }

      const shadedAll = shadedOf[si] || new Set();
      const span = {};
      (ws.model.merges || []).forEach((m) => {
        const g = m.match(/^A(\d+):A(\d+)$/);
        if (g && +g[1] >= ROW_FROM) for (let r = +g[1]; r <= +g[2]; r++) span[r] = +g[1];
      });

      const lines = [], specs = {}, months = {};
      const seenGroup = {};
      let lastNo = "";
      for (let r = ROW_FROM; r <= rowTo; r++) {
        const name = txt(ws.getCell(r, COL_NAME));
        if (!name) continue;
        const head = span[r];
        let no = txt(ws.getCell(head || r, COL_NO));
        /* ⚠ ช่องลำดับว่าง **ไม่ได้แปลว่าไม่ใช่รายการ** — คนกรอกใบเพิ่มแถวต่อท้ายกลุ่มเดิม
         * (เช่น "วัดขนาด Guide Pin Lock PCB ตัวที่ 6") โดยไม่ได้ขยาย merge ของคอลัมน์ A ลงมาด้วย
         * เดิม `if (!no) continue;` ทิ้งแถวพวกนี้เงียบ ๆ = หายไป 50 ข้อใน 38 ชีต (FIXTURE)
         * + 2 ข้อ (BOSCH) ทั้งหมดเป็นข้อวัดขนาด Guide Pin — หน้างานจับได้เอง 3 ก.ย. 2026
         * ตอนนี้ให้สืบทอดเลขข้อจากแถวก่อนหน้า ผลเหมือน merge ทุกอย่าง (ได้ key 2.6, 2.7, …) */
        if (!no) no = lastNo;
        if (!no) continue;                 // ยังไม่เคยเจอเลขข้อเลย = ไม่ใช่แถวรายการ
        lastNo = no;
        const k = (seenGroup[no] = (seenGroup[no] || 0) + 1);
        const key = k === 1 ? String(no) : `${no}.${k - 1}`;

        const raw = txt(ws.getCell(r, COL_SPEC));
        if (/[0-9]/.test(raw) && /(mm|ohm|Ω|kg|sec|gf|วินาที|มม)/i.test(raw)) specs[key] = raw;

        const open = [];
        for (let mo = 1; mo <= 12; mo++) if (!shadedAll.has(r + "," + (monFrom + mo - 1))) open.push(mo);
        if (open.length < 12) months[key] = open;      // ถูกถมบางเดือน (ว่าง = ไม่ต้องเช็คเลย)

        /* ข้อวัดขนาด = กรอก "ค่าที่วัดได้" ไม่ใช่ติ๊ก O/X — เป็นสมบัติของ "ใบ" (แถวนั้นเขียนว่าวัดขนาด)
         * ⚠ ห้ามตัดสินจาก "มีค่าพิกัดไหม" เพราะหลายร้อย fixture ยังไม่ได้กรอกพิกัดลงใบ
         *   ถ้าดูจากพิกัด ข้อพวกนั้นจะกลายเป็นปุ่ม O/X ทั้งที่ต้องกรอกตัวเลข */
        const line = { key, no: String(no), name, row: r - 1 };
        /* ข้อที่ "กรอกค่า" ไม่ใช่ติ๊ก O/X — ดูจากชื่อข้อ
         *   วัดขนาด...          = ค่าที่วัดได้ (มม.)
         *   ตัวที่ N            = ข้อย่อยของ Spring force (gf.)
         *   จำนวนครั้งที่ใช้...   = เลขนับครั้งของ Probe Pin — หน้างานขอให้กรอกเลข ไม่ใช่ติ๊ก
         *                         (ข้อ "ตรวจสอบ Probe Pin" กับข้อย่อย 1-4 ยังติ๊ก O/X ตามเดิม) */
        if (/^วัดขนาด|^ตัวที่ \d|^จำนวนครั้งที่ใช้/.test(name)) line.measure = true;
        lines.push(line);
      }
      if (!lines.length) { problems.push({ file: rel, sheet: ws.name, note: "อ่านรายการไม่ได้" }); return; }

      /* ลายเซ็นใบต้องรวม "แถว" ด้วย — สองชีตที่หัวข้อเหมือนกันแต่วางคนละแถว ใช้ใบเดียวกันไม่ได้
       * (ตัว Export เขียนกลับตาม line.row ถ้าใช้ร่วมกันจะเขียนผิดแถว) */
      const sig = lines.map((l) => l.key + "|" + l.name + "@" + l.row).join("¶");
      let tpl = tplById.get(sig);
      if (!tpl) { tpl = { id: "T" + String(tplById.size + 1).padStart(2, "0"), lines, used: 0 }; tplById.set(sig, tpl); }
      tpl.used++;

      const fx = {
        no: pickNo(txt(ws.getCell(3, COL_SPEC)), ws.name, path.basename(rel), owned,
          (w) => noWarn.push({ file: rel, ...w })),
        sheetName: ws.name,
        name: after(txt(ws.getCell(3, 10)), "Fixture name"),
        week, file: rel, sheetIndex: si, tpl: tpl.id,
        /* ปีที่พิมพ์ไว้ในใบ (ช่อง B3 = "Year : 2026") — ใช้ตัดสินตอนเจอเลขซ้ำ
         * ว่าใบไหนเป็นของล่าสุด · อ่านไม่ได้ = 0 แล้วจะไม่เอาไปตัดสินอะไร */
        year: +((txt(ws.getCell(3, COL_NAME)).match(/(\d{4})/) || [])[1] || 0),
        /* ตำแหน่งจริงของชีตนี้ ให้ตัว Export ใช้ (1-based ตาม Excel)
         * monCol = คอลัมน์ของ ม.ค. · date/sign/appr = แถววันที่/ผู้ปฏิบัติงาน/ผู้อนุมัติ
         * ตรวจครบ 843 ชีตแล้วว่า ผู้ปฏิบัติงาน = footer+1 และ ผู้อนุมัติ = footer+3 เสมอ */
        monCol: monFrom,
        rows: { date: footRow, sign: footRow + 1, appr: footRow + 3 },
      };
      if (Object.keys(specs).length) fx.specs = specs;      // ค่าพิกัดของข้อวัดขนาด
      if (Object.keys(months).length) fx.months = months;   // เดือนที่ยังต้องเช็ค (ที่เหลือถูกถม)
      fixtures.push(fx);
    });
    if (++done % 20 === 0) process.stdout.write(" " + done);
  }

  /* ---------- fixture ที่หน้างานบอกว่าเลิกใช้แล้ว (10 ก.ย. 2026) ----------
   * zones/<ZONE>/retired.json = ["1116", ...] · ไม่มีไฟล์ = ไม่มีตัวไหนเลิกใช้
   * ⚠ **ตั้งใจไม่ลบชีตออกจากใบจริง** — ใบเป็นเอกสารของโรงงาน ลบแล้วเอากลับยาก
   *   เอากลับมาใช้ = ลบเลขนั้นออกจาก retired.json แล้วถอดใหม่ จบ
   *   (แนวเดียวกับ hidden:true ของเครื่องใน MACHINES — ซ่อน ไม่ใช่ลบ)
   * ⚠ ตัดที่ตอนถอด ไม่ใช่ตอนแสดงผล เพราะทุกหน้าดึงจาก fixtures.json ตัวเดียวกันหมด
   *   (การ์ด / ตารางทั้งปี / รายการทั้งหมด / Export / เมล / ป้าย QR) ตัดที่เดียวได้ครบ
   * ⚠ **บันทึกเก่าไม่ได้ถูกลบ** ยังอยู่ใน DB ครบ เอา fixture กลับมาก็เห็นเหมือนเดิม */
  {
    let retired = [];
    try { retired = require(path.join(OUT, "retired.json")); } catch {}
    const rset = new Set(retired.map((x) => String(x)));
    if (rset.size) {
      const before = fixtures.length;
      const gone = fixtures.filter((f) => rset.has(String(f.no)));
      fixtures = fixtures.filter((f) => !rset.has(String(f.no)));
      console.log(`\n  ตัด fixture ที่เลิกใช้แล้วออก ${before - fixtures.length} ใบ:`);
      gone.forEach((f) => console.log(`     No.${f.no} (ชีต "${f.sheetName}") · ${f.file}`));
      const missing = [...rset].filter((no) => !gone.some((f) => String(f.no) === no));
      if (missing.length) console.log("     (ในรายการเลิกใช้มีเลขที่ไม่มีในใบอยู่แล้ว: " + missing.join(", ") + ")");
    }
  }

  /* ---------- เลขซ้ำ: เอาเฉพาะใบปีล่าสุด (10 ก.ย. 2026) ----------
   * หน้างานถาม: "ทำไมไม่เอาล่าสุดมาอันเดียวอ่ะ" — ตอนนั้น 1202-1206 ขึ้นการ์ดตัวละ 3 ใบ
   * เพราะสมุด "1208 (koito)" มีชีตเก่าปี 2024 ของ 1202-1206 ค้างอยู่ แล้วสมุดนั้นมี 2 ที่
   *
   * กติกา: เลขเดียวกันหลายใบ **ถ้าปีในใบต่างกัน เอาเฉพาะปีมากสุด**
   * ⚠ **ปีเท่ากัน = ไม่ตัดอะไรเลย** — นั่นคือกรณี "ใบเช็คคนละแบบ" ที่ตัดสินเองไม่ได้
   *   (เช่น 0599 มี 3 ใบชื่อรุ่นคนละอันเลย) ต้องให้หน้างานชี้ว่าตัวไหนเลิกใช้
   *   วัดแล้ว 10 ก.ย. 2026: ซ้ำ 23 เลข -> ตัดด้วยปีได้ 9 เลข (14 ใบ) เหลือ 14 เลขที่ปีเท่ากัน
   * ⚠ อ่านปีไม่ได้ (year=0) ก็ไม่ตัด — ไม่เดาจากอย่างอื่น
   * ⚠ ต้องทำ **ก่อน** แจก id ไม่งั้นตัวที่รอดจะได้ id ท้าย #2 ติดมา
   *   (ตรวจแล้วตอนเปิดใช้: ไม่มีใบเช็คไหนผูกกับ id ที่มี # อยู่เลย จึงตัดได้ไม่กระทบของเดิม)
   * ⚠ ตัดแล้วต้องนับ tpl.used ใหม่ ไม่งั้นตัวเลข "ใช้กี่ตัว" ค้างเป็นของก่อนตัด */
  {
    const byNo = {};
    fixtures.forEach((f) => { (byNo[f.no] = byNo[f.no] || []).push(f); });
    const drop = new Set();
    Object.keys(byNo).forEach((no) => {
      const g = byNo[no];
      if (g.length < 2) return;
      if (g.some((f) => !f.year)) return;                 // มีใบที่อ่านปีไม่ได้ -> ไม่ตัด
      const max = Math.max(...g.map((f) => f.year));
      if (g.every((f) => f.year === max)) return;          // ปีเท่ากันหมด -> ตัดสินไม่ได้
      g.forEach((f) => { if (f.year < max) { drop.add(f); dropped.push({ no, year: f.year, keep: max, sheet: f.sheetName, file: f.file }); } });
    });
    if (drop.size) fixtures = fixtures.filter((f) => !drop.has(f));
    tplById.forEach((t) => { t.used = 0; });
    const tplOf = {};
    [...tplById.values()].forEach((t) => { tplOf[t.id] = t; });
    fixtures.forEach((f) => { if (tplOf[f.tpl]) tplOf[f.tpl].used++; });
  }

  /* id ที่ระบบใช้อ้างอิง (บันทึกผลผูกกับ id นี้) — ปกติเท่ากับเลข fixture
   * แต่มีเลขที่ซ้ำกัน (โผล่ทั้งในแฟ้ม week และแฟ้ม koito) ตัวที่ซ้ำจะได้ท้ายเป็น #2, #3
   * เพื่อไม่ให้บันทึกของคนละตัวไปทับกัน — หน้าเว็บยังค้นด้วยเลขเดิม (no) ได้ตามปกติ */
  const seenNo = {};
  fixtures.forEach((f) => {
    const n = (seenNo[f.no] = (seenNo[f.no] || 0) + 1);
    f.id = n === 1 ? f.no : `${f.no}#${n}`;
  });

  /* ---------- พื้นที่ที่ fixture เป็น "สำเนาของใบในพื้นที่แม่" (KOITO -> FIXTURE, 18 ก.ย. 2026) ----------
   * ผลตรวจเชื่อมกันด้วย id (recOf ไม่สนพื้นที่) — id ของที่นี่จึงต้อง **เท่ากับ id ในพื้นที่แม่เป๊ะ**
   * แจก id เองไม่ได้: ในพื้นที่แม่ fixture จากแฟ้ม koito 13 ตัวได้ id ท้าย #2/#3
   * (เพราะเลขเดียวกันมีในแฟ้ม week ด้วย) ถ้าที่นี่แจกเป็น "0944" เฉย ๆ
   * ผลตรวจจะไปผูกกับ 0944 ของแฟ้ม week ซึ่งเป็น **คนละใบ คนละรายการข้อ**
   * จับคู่ด้วย "ไฟล์ + ชื่อชีต" (โฟลเดอร์ย่อยชื่อเดียวกันทั้งสองฝั่ง) แล้วยืม id มา
   * ตัวที่พื้นที่แม่ไม่มี (ถูกตัดเพราะใบเก่ากว่า / เลิกใช้) ตัดทิ้งที่นี่ด้วย — สองพื้นที่ต้องเห็นชุดเดียวกัน */
  const PARENT = FX_ZONES[ZONE].parent;
  if (PARENT) {
    let par = [];
    try { par = JSON.parse(fs.readFileSync(path.join(ROOT, "zones", PARENT, "fixtures.json"), "utf8")); } catch {}
    if (!par.length) { console.error(`
⚠ ยังไม่มี zones/${PARENT}/fixtures.json — ถอด ${PARENT} ก่อน`); process.exit(1); }
    const key = (f) => f.file + "|" + f.sheetName;
    const idOf = new Map(par.map((f) => [key(f), f]));
    const lost = [];
    fixtures = fixtures.filter((f) => {
      const p = idOf.get(key(f));
      if (!p) { lost.push(f); return false; }
      f.id = p.id;
      if (!f.week && p.week) f.week = p.week;
      return true;
    });
    console.log(`
  ยืม id จาก ${PARENT}: ${fixtures.length} ตัว (ท้าย # ${fixtures.filter((f) => f.id.includes("#")).length} ตัว)`);
    if (lost.length) {
      console.log(`  ⚠ ${PARENT} ไม่มี ${lost.length} ใบ -> ไม่เอาเข้า ${ZONE} ด้วย:`);
      lost.forEach((f) => console.log(`     No.${f.no} (ชีต "${f.sheetName}") · ${f.file}`));
    }
    tplById.forEach((t) => { t.used = 0; });
    const tplOf = {};
    [...tplById.values()].forEach((t) => { tplOf[t.id] = t; });
    fixtures.forEach((f) => { if (tplOf[f.tpl]) tplOf[f.tpl].used++; });
  }

  /* ใบที่ไม่มี fixture ไหนใช้แล้ว (โดนตัดไปหมด) ไม่ต้องเขียนลงไฟล์ — id เดิมของใบอื่นไม่ขยับ
   * เพราะเลข T** ถูกแจกตอนสแกน ไม่ได้แจกใหม่ตรงนี้ */
  const tpls = [...tplById.values()].filter((t) => t.used > 0)
    .sort((a, b) => b.used - a.used).map((t) => ({ id: t.id, used: t.used, lines: t.lines }));
  fs.writeFileSync(path.join(OUT, "fixtures.json"), JSON.stringify(fixtures, null, 1));
  fs.writeFileSync(path.join(OUT, "checklists.json"), JSON.stringify(tpls, null, 1));
  fs.writeFileSync(path.join(OUT, "_extract_problems.json"), JSON.stringify(problems, null, 1));

  const withMonths = fixtures.filter((f) => f.months);
  let never = 0, some = 0;
  withMonths.forEach((f) => Object.values(f.months).forEach((ms) => (ms.length ? some++ : never++)));
  const maxRow = Math.max(...tpls.flatMap((t) => t.lines.map((l) => l.row))) + 1;
  console.log("\n=== ถอดเสร็จ ===");
  console.log("  fixture", fixtures.length, "· ใบเช็ค", tpls.length, "แบบ · ชีตที่ข้าม", problems.length);
  console.log("  แถวรายการสุดท้ายที่เจอ:", maxRow, "· ชีตที่ตารางยาวเกินแถว 27 (ของเดิมตัดทิ้ง):", cutFixed);
  console.log("  ข้อต่อใบ: น้อยสุด", Math.min(...tpls.map((t) => t.lines.length)), "· มากสุด", Math.max(...tpls.map((t) => t.lines.length)));
  console.log("  มีค่าพิกัดวัดขนาด", fixtures.filter((f) => f.specs).length, "ตัว");
  if (dropped.length) {
    console.log("\n  ตัดใบเก่าออก " + dropped.length + " ใบ (เลขซ้ำแต่มีใบปีใหม่กว่า):");
    dropped.sort((a, b) => a.no.localeCompare(b.no)).forEach((d) =>
      console.log(`     No.${d.no} ปี ${d.year} (ชีต "${d.sheet}") -> ใช้ใบปี ${d.keep} แทน · ${d.file}`));
    console.log("     ควรให้หน้างานลบชีตพวกนี้ออกจากใบจริงด้วย จะได้ไม่ต้องมาตัดทุกรอบ");
  }
  console.log("  มีช่องถม", withMonths.length, "ตัว -> ข้อที่ไม่ต้องเช็คเลย", never, "จุด · เช็คเฉพาะบางเดือน", some, "จุด");
  /* ต้องดังพอให้เห็น — เลขที่ไม่ตรงกันแปลว่าใบจริงมีที่ผิด ควรบอกหน้างานให้ไปแก้ใบ */
  if (noWarn.length) {
    console.log("");
    console.log("  ⚠ ชีตที่ \"ชื่อชีต\" กับช่อง \"Fixture no.\" ในใบไม่ตรงกัน " + noWarn.length + " ชีต (ตัดสินด้วยชื่อไฟล์ให้แล้ว):");
    noWarn.forEach((w) => console.log(`     ${w.file} · ชีต "${w.sheet}" · ช่องในใบ ${w.cell} -> ใช้ ${w.used}  (${w.why})`));
    console.log("     ควรแจ้งหน้างานให้แก้เลขในใบจริงด้วย ไม่งั้นรอบหน้าก็เพี้ยนเหมือนเดิม");
  }
  fs.writeFileSync(path.join(OUT, "_extract_no_warnings.json"), JSON.stringify(noWarn, null, 1));
})();
