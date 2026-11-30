/* ===== ใบตรวจเช็ค PROBE PIN ประจำวัน (F-EN-004) ต่อท้ายใบ Daily — 16 ต.ค. 2026 =====
 * หน้างาน: "อันนี้ใส่ในเครื่องต่างๆให้หน่อย เอาแค่ลงท้าย A · ส่วน AUTO เอา TRI A มา แต่เปลี่ยนค่า ProbePin
 *          และปรับใช้กับตัวที่ใช้ ProbePin เช่น ICT FCT EOL COMMU · ใส่หลังจากเช็คพวกนี้เสร็จก็ให้ทำอันนี้ต่อเลย แล้วเพิ่มอันนี้เข้าไปด้วย"
 *
 * - ใบจริง: Check sheet/02. Check probe pin all machine all machine  ( F-EN-004 ).xlsx — ชีต <ยี่ห้อ>-A (กะ A 07:00) · -C (กะ C) ไม่ใช้
 * - ข้อของใบนี้ "ต่อท้าย" รายการ Daily ของเครื่อง (server.js applyProbeItems) เลขข้อขึ้นต้น P (P1…P6.4) — ช่างเช็ค Daily จบแล้วทำต่อในใบเดียวกัน
 *   ⚠ เลข P ห้ามชนเลขของใบ Daily (เป็นตัวเลขล้วนทั้งหมด) · ไม่เก็บลง checklistEdit — ติดใหม่ทุกครั้งที่รายการเปลี่ยน
 *   24 พ.ย. 2026: แก้ข้อ/เกณฑ์ · ปิดข้อ · เปิด/ปิดใบ · เลือกฟอร์มยี่ห้อ ได้จากหน้า 🛠️ (ปุ่ม 🔩 Probe PIN) — เก็บแยกที่ store.probeEdit (ed) · docs/checklist-editor.md
 * - Export = ใบ F-EN-004 แยกไฟล์ (/api/export-probe) จากฟอร์มเปล่า templates_xls/am_probe/<key>.xlsx (zones/ALLMACHINE/split_probe.js)
 *   ใบ Daily ของโรงงานไม่มีแถวของข้อ P = ไม่ถูกเขียนลงใบนั้น (buildXlsWrites ข้ามข้อที่ไม่มีแถวเอง)
 * - เครื่องที่มีข้อนับ Probe pin ในใบ Daily อยู่แล้ว (AUTOMATION ICT/FCT/EOL/COMMU) = ไม่ถามซ้ำ ใบ F-EN-004 ดึงค่าจากข้อนั้น (countItemOf)
 */
const SECTION = "🔩 ตรวจเช็ค PROBE PIN ประจำวัน (F-EN-004) — ทำต่อหลังเช็คข้างบนเสร็จ";
const isProbeNo = (no) => /^P\d/.test(String(no == null ? "" : no));

// พื้นที่ ICT (ALL MACHINE) = ยี่ห้อ = กลุ่มไลน์ · เกณฑ์ตามชีตของยี่ห้อนั้น
const ICT_BRANDS = {
  TRI: { key: "tri", range: "65,000-75,000" },
  WILLTECH: { key: "willtech", range: "95,000-100,000" },
  FOCUS: { key: "focus", range: "95,000-100,000" },        // ใบมี FOCUS3000 / FOCUS250 เกณฑ์เดียวกัน — ใช้ชีต FOCUS3000
  OKANO: { key: "okano", range: "95,000-100,000" },
  ALMAX: { key: "almax", range: "95,000-100,000" },
};
// AUTOMATION: เครื่องที่ใช้ Probe pin (มีข้อนับในใบ Daily) — หน้าตาใบ TRI เกณฑ์ 5,500-6,000 ตามใบ Daily
const AUTO_CODES = ["ICT", "FCT", "EOL3", "EOL4", "COMMU"];

/* ฟอร์ม (ไฟล์ templates_xls/am_probe/<key>.xlsx) ที่เลือกให้เครื่องได้จากหน้าเว็บ (24 พ.ย. 2026) */
const KEYS = { tri: { brand: "TRI", range: "65,000-75,000" }, willtech: { brand: "WILLTECH", range: "95,000-100,000" },
  focus: { brand: "FOCUS", range: "95,000-100,000" }, okano: { brand: "OKANO", range: "95,000-100,000" },
  almax: { brand: "ALMAX", range: "95,000-100,000" }, auto: { brand: "", range: "5,500-6,000" } };
function defaultForm(m) {
  if (!m) return null;
  if (m.zone === "ICT") {
    const b = ICT_BRANDS[String(m.group || "").toUpperCase()];
    return b ? { key: b.key, range: b.range, brand: String(m.group).toUpperCase() } : null;
  }
  if (m.zone === "AUTOMATION" && AUTO_CODES.includes(m.code)) return { key: "auto", range: "5,500-6,000", brand: "" };
  return null;
}
/* ed = store.probeEdit[code] (แก้จากหน้า 🛠️ เครื่อง & รายการเช็ค · 24 พ.ย. 2026 หน้างาน: "ทำให้แก้ฟอร์ม Probe PIN ได้ด้วยได้ไหม")
 *   off: true = ปิดใบนี้ของเครื่อง · key = ใช้ฟอร์มยี่ห้อไหน (เปิดให้เครื่องที่ระบบไม่ได้ใส่ให้เองก็ได้) · items = แก้ข้อ (ดู items()) */
function formOf(m, ed) {
  if (!m || (ed && ed.off)) return null;
  if (ed && ed.key && KEYS[ed.key]) return { key: ed.key, range: KEYS[ed.key].range, brand: KEYS[ed.key].brand };
  return defaultForm(m);
}
// ข้อนับ Probe pin ที่ใบ Daily มีอยู่แล้ว -> { no, nos } (nos = เลขที่มีค่าจริง: ข้อย่อยทุกตัว หรือตัวข้อเอง)
function countItemOf(list) {
  const it = (list || []).find((x) => !isProbeNo(x.no) && /จำนวน.*probe\s*pin/i.test(String(x.item || "")) && /\d[\d,.]*\s*[-–]\s*\d/.test(String(x.spec || "")));
  if (!it) return null;
  const subs = Array.isArray(it.subs) ? it.subs : [];
  return { no: String(it.no), nos: subs.length ? subs.map((s) => String(s.no)) : [String(it.no)] };
}
/* ข้อของใบ = ข้อตั้งต้น (defaults) แล้วทับด้วยที่แก้จากเว็บ ed.items = { "<เลขข้อ>": { item, spec, method, off, shot } } (ข้อย่อย P6.x ใช้ label แทน item)
 * shot (25 พ.ย. 2026 หน้างาน: "ทำให้หัวข้อสามารถเลือกว่าจะให้ถ่ายรูป หรือติ๊ก") = ข้อนี้ต้องแนบรูป (it.shot ตัวเดียวกับ "📷 บังคับรูป" ของใบ Daily
 *   → forcedShotMissing ใน server.js / forcedShotNos ใน app.js บังคับให้เอง) · ไม่มี = ติ๊ก/กรอกอย่างเดียว · ใส่ได้เฉพาะข้อหลัก (P6 = ทั้ง 4 ข้อย่อย)
 * ⚠ แก้ได้แค่ข้อความ/เกณฑ์ และปิดข้อ — เพิ่มข้อใหม่ไม่ได้ เพราะใบ F-EN-004 จริงมีแถวตายตัว (sheetMap) ข้อใหม่ลง Excel ไม่ได้
 * ⚠ เลขข้อ (P1…P6.4) ห้ามเปลี่ยน — Export หาแถวด้วยเลข */
function items(m, list, ed) {
  const out = defaults(m, list, ed);
  const ov = (ed && ed.items) || {};
  if (!out.length || !Object.keys(ov).length) return out;
  const fix = (x, label) => {
    const o = ov[String(x.no)];
    if (!o) return x;
    const y = { ...x };
    if (label) { if (typeof o.label === "string" && o.label.trim()) y.label = o.label.trim(); }
    else {
      ["item", "spec", "method"].forEach((k) => { if (typeof o[k] === "string" && (k !== "item" || o[k].trim())) y[k] = o[k].trim(); });
      if (o.shot && !x.linkTo) y.shot = true;
    }
    return y;
  };
  const off = (x) => !!(ov[String(x.no)] || {}).off;
  const res = [];
  out.forEach((x) => {
    if (off(x)) return;
    const y = fix(x);
    delete y.section;
    if (Array.isArray(x.subs)) { y.subs = x.subs.filter((s) => !off(s)).map((s) => fix(s, true)); if (!y.subs.length) return; }
    res.push(y);
  });
  if (res.length) res[0].section = SECTION;
  return res;
}
function defaults(m, list, ed) {
  const f = formOf(m, ed);
  if (!f) return [];
  const out = [
    { no: "P1", item: "หมายเลข Jig / Fixture", spec: "", method: "Visual", section: SECTION },
    { no: "P2", item: "Fixture / Jig name", spec: "", method: "Visual" },
    { no: "P3", item: "Model name", spec: "", method: "Visual" },
    /* linkTo (4 พ.ย. 2026 หน้างาน: "Check Counter ให้เอาค่าจาก Check the probe pin usage count มาใส่พร้อมรูป รูปเดียวกันค่าเดียวกัน กรอกรอบเดียว")
     * หน้าเว็บไม่ให้กรอกข้อนี้ server ลอกค่า+รูปจากข้อจำนวนครั้งตอนบันทึก (linkProbeCounter ใน server.js) */
    { no: "P4", item: "ตรวจสอบ Counter", spec: "ต้องนับจำนวนตามการ Test PCB", method: "Visual", linkTo: (countItemOf(list) || { no: "P5" }).no },
  ];
  if (!countItemOf(list))
    out.push({ no: "P5", item: "ตรวจสอบจำนวนครั้งที่ใช้ Probe pin", spec: `ต้องอยู่ระหว่าง ${f.range}`, method: "Check counter" });
  out.push({ no: "P6", item: "ตรวจสอบ Probe pin", spec: "", method: "", subs: [
    { no: "P6.1", label: "ความโค้งงอ — probe pin ต้องไม่โค้ง ไม่งอ (Visual)" },
    { no: "P6.2", label: "ความยุบตัว — probe pin ต้องไม่ยุบตัว (ใช้แท่งพลาสติกกด)" },
    { no: "P6.3", label: "ความสะอาด — probe pin ต้องสะอาด ไม่มีคราบสกปรก (Visual / Clean)" },
    { no: "P6.4", label: "ความสูง — Plate ต้องแนบพอดีกับฐาน Fixture และปลาย Probe pin (ใช้ Plate)" },
  ] });
  return out;
}
/* แผนที่ช่องของฟอร์ม (เริ่ม 0 แบบ xls_map.json) — ทุกชีต -A หน้าตาเดียวกัน (เทียบแล้วทั้ง 6 ยี่ห้อ)
 * แถว 7-11 = ข้อ 1-5 (ใบพิมพ์ข้อ Counter / จำนวนครั้ง เป็น "4" ทั้งคู่) · แถว 12 = หัวข้อ 5 · 13-16 = ข้อย่อย 4 จุด
 * I = วันที่ 1 · แถว 17 Daily check · 18 Check by ( weekly ) · 19 Appeoved by ( monthly ) · A3 = Machine name */
function sheetMap() {
  return {
    name: "probe", sheetIndex: 0, hr: 5, day1col: 8, dayStart: 1, dayEnd: 31,
    itemRow: { P1: 6, P2: 7, P3: 8, P4: 9, P5: 10 },
    subRows: { "P6.1": 12, "P6.2": 13, "P6.3": 14, "P6.4": 15 },
    cbRow: 16, leaderRow: 17, supRow: 18, headCell: { row: 2, col: 0 },
  };
}
const COUNT_ROW = 10;
function headText(m, ed) {
  const f = formOf(m, ed);
  if (!f) return "";
  if (!f.brand) return `Machine name : ${m.name}`;
  // เครื่องที่สร้างจากเว็บรหัสเป็นตัวสุ่ม (ICTP77M) เลขเครื่องอยู่ท้ายชื่อ
  const n = (String(m.name || "").match(/(\d+)\s*$/) || String(m.code).match(/(\d+)$/) || [])[1] || "";
  return `Machine name : ${f.brand}   no. : ${n}`;
}

module.exports = { SECTION, isProbeNo, formOf, defaultForm, defaults, countItemOf, items, sheetMap, headText, COUNT_ROW, KEYS };
