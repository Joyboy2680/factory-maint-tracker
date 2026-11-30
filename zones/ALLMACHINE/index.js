/* ===== พื้นที่กลุ่ม "ALL MACHINE" — ICT / FCT / CUTTING =====
 * 8 ก.ย. 2026: ของเดิมสามพื้นที่นี้ถูกตั้งเป็นระบบ fixture (เช่นเดียวกับ BOSCH) แต่หน้างาน
 * ใช้เป็น "ใบเช็คเครื่องรายวัน" จริง ๆ จึงย้ายมาเป็น daily + PM + spare เหมือน AUTOMATION/SIS
 *
 * ทำไมแยกไฟล์ ไม่ยัดใน server.js: สามพื้นที่นี้มีเครื่องรวมกันเกือบ 300 ตัว และ checklist
 * ของแต่ละตัวมาจากใบจริง — อ่านออกมาด้วย extract_*.js แล้วเก็บเป็น .json
 * (กติกาเดียวกับ templates/pm_map.json ที่ทับ PM_XLS_MAP: ไฟล์ข้อมูลเป็นแหล่งความจริง)
 *
 * รูปแบบไฟล์ <พื้นที่>.json — เหมือนกันทุกพื้นที่:
 *   brands[]     กลุ่มไลน์ของพื้นที่ (ICT = ยี่ห้อเครื่อง · FCT = ลูกค้า · CUTTING = รุ่นเครื่อง)
 *   machines[]   { code, name, brand, no, tpl, sheets, cl }  ← cl = คีย์ใน checklists
 *   checklists{} ใบเช็ค (หลายเครื่องใช้ใบเดียวกันได้ ชี้ด้วย cl)
 *   tpls{}       ฟอร์มเปล่า + แผนที่ช่อง (เลข 0-based เหมือน templates/xls_map.json)
 *
 * ⚠ รหัสเครื่องต้องไม่ซ้ำกับพื้นที่อื่นทั้งระบบ (records เก็บแค่ machine แล้วสืบโซนจากมัน)
 *   ตรวจให้แล้วใน checkDuplicates() — เปิดเซิร์ฟเวอร์แล้วจะโยน error ทันทีถ้าชน
 */
const fs = require("fs");
const path = require("path");

const read = (f) => {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, f), "utf8")); }
  catch { return null; }
};

/* พื้นที่ลูกของ ALL MACHINE — ไฟล์ข้อมูลของใครของมัน (ยังไม่มีไฟล์ = พื้นที่ว่าง ไม่ใช่พัง) */
const ZONE_FILES = { ICT: "ict.json", FCT: "fct.json", CUTTING: "cutting.json",
  /* ROBOT SOLDERING (18 ก.ย. 2026) — พื้นที่ระดับบน (ไม่อยู่ใต้กลุ่ม ALL MACHINE) แต่ใช้โครงเดียวกัน
   * ทุกอย่าง: ใบจริง -> extract_robot.js -> robot.json · ดู docs/robot-soldering.md */
  ROBOT_SOLDERING: "robot.json" };

/* ===== พื้นที่ที่ "แยกออกมาจากไฟล์ของพื้นที่อื่น" — ใช้ไฟล์ชุดเดียวกัน ไม่ได้ก๊อปใหม่ =====
 * 16 ก.ย. 2026 หน้างานขอพื้นที่ KOITO แล้วเอาใบชุดเดียวกับที่อยู่ใน ALL MACHINE/FCT มาให้
 * (`Check sheet/KOITO/` = ไฟล์เดียวกันเป๊ะกับโฟลเดอร์ `05. Check sheet , …KOITO , NAL`)
 * *"ถ้าไฟล์เดียวกันให้เชื่อมกันด้วยนะ"* — จึง **ไม่** extract ซ้ำเป็น koito.json
 *
 * ⚠ รหัสเครื่องซ้ำข้ามพื้นที่ไม่ได้ (record เก็บแค่ machine แล้วสืบพื้นที่จากมัน) เครื่องชุดนี้
 *   จึงอยู่ได้ทีละพื้นที่เดียว = **ย้าย** ออกจาก FCT มา KOITO ไม่ใช่ก๊อปไปอยู่สองที่
 *   รหัสเครื่องยังเป็น FCTxxxx ตัวเดิม (รหัสเปลี่ยนไม่ได้ — record/QR/xls_map อ้างอยู่)
 *   record เก่า · ฟอร์ม `templates_xls/am_fct/` · รูปคู่มือ ใช้ของเดิมต่อทั้งหมด
 *
 * `srcDir` = โฟลเดอร์ต้นทางใน `srcFile` ของแต่ละเครื่อง (fct.json เก็บไว้ให้อยู่แล้ว)
 * — อ่านจากไฟล์ ไม่ได้ไล่พิมพ์รหัสเครื่องมือ extract ใหม่แล้วก็ยังตามถูกตัว */
const ZONE_SPLIT = {
  /* NAL (27 พ.ย. 2026) หน้างาน: "เพิ่ม ZONE ใหม่ต่อจาก ZONE KOITO คือ NAL แล้วเอา NAL ใน KOITO มาใส่"
   * โฟลเดอร์เดียวกับ KOITO — แยกด้วยชื่อเครื่อง (`name` = ชื่อชีตในใบ: NAL-20 · NAL-A · NAL-C) ⚠ ต้องอยู่ "ก่อน" KOITO (เช็คตามลำดับ)
   * NAL-20 (FCTNAL) อยู่กลุ่ม "FCT-KOITO , NAL Sep 24" ร่วมกับ KOITO-ROM-6 / KOITO-26 → แตกเป็นกลุ่มของตัวเอง (`regroup`)
   *   เพราะพื้นที่กำหนดที่กลุ่ม — กลุ่มเดียวอยู่สองพื้นที่ไม่ได้ · ชื่อกลุ่ม = ชื่อโฟลเดอร์ตอน Auto-Export ด้วย */
  NAL:    { from: "FCT", srcDir: "05. Check sheet , Probe pin function KOITO , NAL", name: /^NAL\b/i,
            regroup: (label) => String(label).replace(/KOITO\s*,\s*/i, "") },
  KOITO:  { from: "FCT", srcDir: "05. Check sheet , Probe pin function KOITO , NAL" },
  MAKITA: { from: "FCT", srcDir: "07. Check sheet PJ. Makita" },   // 16 ก.ย. 2026 ท่าเดียวกับ KOITO
};
const SPLIT_WARN = [];   // กลุ่มไลน์ที่คาบสองพื้นที่ (ดู ZONE_SPLIT) — runZoneCheck เอาไปฟ้อง

/* PM ของพื้นที่กลุ่มนี้ — ⚠ ยังไม่มี "ใบ PM จริง" จากโรงงาน (ที่ส่งมาเป็นใบเช็ครายวันล้วน)
 * ชุดนี้จึงเป็นรายการกลางแบบไม่ระบุจำนวนจุด เพื่อให้หน้า PM ใช้งานได้ทันที
 * พอได้ใบ PM จริงมาให้แทนที่ทั้งชุด แล้วทำ PM_XLS_MAP ให้ด้วย (ตอนนี้ export เล่ม PM ไม่ได้)
 * อย่าเดา "จำนวนจุดหล่อลื่น" เองเด็ดขาด — ของ AUTOMATION เขียน 9 จุด/12 จุด เพราะนับจากใบจริง */
const PM_BASE = [
  { no: 1, name: "ตรวจสอบและทำความสะอาดพัดลมระบายความร้อน", method: "ทำความสะอาด", freq: "monthly" },
  { no: 2, name: "ตรวจสอบและทำความสะอาดภายในตู้ควบคุม", method: "ทำความสะอาด / ตรวจสภาพ", freq: "monthly" },
  { no: 3, name: "ตรวจสอบชุดลม (Filter / Regulator)", method: "ตรวจสอบและระบายน้ำในชุดกรองลม", freq: "monthly" },
  { no: 4, name: "ตรวจสอบสายไฟและสายสัญญาณ", method: "ตรวจสอบการชำรุด / จุดต่อหลวม", freq: "monthly" },
  { no: 5, name: "ตรวจสอบและดูดกำจัดฝุ่น", method: "ดูดฝุ่นภายในเครื่องและบริเวณโดยรอบ", freq: "monthly" },
];

const MACHINES = [];
const CHECKLISTS = {};
const PM_CHECKLISTS = {};
const ZONE_GROUPS = {};     // รหัสพื้นที่ -> ชื่อกลุ่มไลน์
const BRAND_OF = {};        // รหัสเครื่อง -> ชื่อกลุ่ม (ใช้ตอน Export แตกโฟลเดอร์)
const XLS_TPL = {};         // คีย์ template -> { file, sheets }
const XLS_ROUTING = {};     // รหัสเครื่อง -> { tpl, sheets, machineNo, brand }
const ZONE_INFO = {};       // รหัสพื้นที่ -> { brands, machines, source }
/* รูปคู่มือรายข้อที่ดึงมาจาก "รูปภาพประกอบ" ในใบจริง (extract_images.js เป็นคนสร้าง)
 * { รหัสเครื่อง: { เลขข้อ: [ชื่อไฟล์ใน uploads/] } } — ไม่มีไฟล์ = ยังไม่ได้ดึง ไม่ใช่พัง */
const GUIDES = read("guides.json") || {};

// เครื่องตัวนี้ถูกแยกไปพื้นที่อื่นไหม (ดู ZONE_SPLIT) — ไม่เข้าเงื่อนไข = อยู่กับเจ้าของไฟล์ตามเดิม
function splitZoneOf(owner, m) {
  const src = String(m.srcFile || "").replace(/\\/g, "/");
  for (const [zc, s] of Object.entries(ZONE_SPLIT)) {
    if (s.from === owner && src.startsWith(s.srcDir.replace(/\\/g, "/")) && (!s.name || s.name.test(String(m.name || "")))) return zc;
  }
  return owner;
}

/* ===== ใบที่ "ย้ายไปเป็นพื้นที่ของตัวเอง" แล้ว — เครื่องชุดเดิมในไฟล์ต้นทางถูกซ่อน =====
 * 18 ก.ย. 2026 หน้างานขอพื้นที่ ROBOT SOLDERING แล้วส่งใบ `25. Check sheet clean auto soldering
 * robot machine.xlsx` มา — **ไฟล์เดียวกับที่อยู่ใน FCT/Check sheet FCT all/ (md5 ตรง)**
 * แต่ต่างจาก KOITO ตรงที่ **ใช้ ZONE_SPLIT ไม่ได้** เพราะ FCT อ่านใบนี้ผิด:
 *   - FCTAPOLLO เป็นเครื่องเดียว ทั้งที่ชีต "Apollo-2,3,7,8,9,10" คือ 6 เครื่อง
 *     (หน้างาน: "เลขที่ชีทคือหมายเลขเครื่อง")
 *   - FCTJAPANUNIX / FCTJAPANUNIXB อ่านจากชีตแท็บ **สีแดง** (ฟอร์มรุ่นเก่า) ไม่ใช่ (2)/(3) ที่เป็นสีเขียว
 * จึงถอดใหม่เป็น robot.json (เครื่องละเลข) แล้ว **ซ่อน** 3 ตัวเดิมใน FCT (hidden ไม่ใช่ลบ —
 * ตรวจแล้วไม่มีใบเช็คสักใบ แต่รหัส/โทเคน QR ยังอยู่ ป้ายที่เผลอปริ้นไปแล้วจะยังเปิดได้)
 * คีย์ = ปลายชื่อ srcFile (ไม่สนโฟลเดอร์) · ค่า = พื้นที่ที่รับไปแล้ว */
const MOVED_OUT = {
  "25. Check sheet clean auto soldering robot machine.xlsx": "ROBOT_SOLDERING",
};
const movedTo = (m) => MOVED_OUT[String(m.srcFile || "").split(/[\\/]/).pop()] || "";

/* แตกกลุ่มให้เครื่องที่แยกพื้นที่ "รายเครื่อง" (ZONE_SPLIT ที่มี name + regroup) แต่ยังใช้กลุ่มร่วมกับเครื่องที่ไม่แยก
 * (NAL-20 ในกลุ่ม "FCT-KOITO , NAL Sep 24") — ไม่แตะไฟล์ .json แค่ทำสำเนาในหน่วยความจำ · รหัสเครื่อง/ใบเช็ค/ฟอร์มเหมือนเดิม */
function regroupSplit(owner, data) {
  const machines = data.machines.map((m) => ({ ...m })), brands = (data.brands || []).map((b) => ({ ...b }));
  const zoneOf = {};
  machines.forEach((m) => { (zoneOf[m.brand] = zoneOf[m.brand] || new Set()).add(splitZoneOf(owner, m)); });
  machines.forEach((m) => {
    const zc = splitZoneOf(owner, m), s = ZONE_SPLIT[zc];
    if (!s || !s.regroup || zoneOf[m.brand].size < 2) return;
    const b = brands.find((x) => x.code === m.brand);
    const code = m.brand + "__" + zc;
    if (!brands.some((x) => x.code === code)) brands.push({ ...(b || {}), code, label: s.regroup((b && b.label) || m.brand) });
    m.brand = code;
  });
  return { ...data, machines, brands };
}

Object.entries(ZONE_FILES).forEach(([zone, file]) => {
  let data = read(file);
  if (!data || !Array.isArray(data.machines)) return;   // ยังไม่ได้ extract ใบของพื้นที่นี้
  data = regroupSplit(zone, data);
  // รูปคู่มือที่ติดมากับไฟล์ของพื้นที่เอง (robot.json) — guides.json มาก่อนเสมอ
  Object.entries(data.guides || {}).forEach(([k, v]) => { if (!GUIDES[k]) GUIDES[k] = v; });

  Object.entries(data.tpls || {}).forEach(([k, t]) => { XLS_TPL[k] = { file: t.file, sheets: t.sheets }; });

  const label = {};
  (data.brands || []).forEach((b) => { label[b.code] = b.label || b.code; });

  /* พื้นที่ถูกกำหนดที่ "กลุ่มไลน์" ไม่ใช่รายเครื่อง (ZONE_OF_GROUP ใน server.js) — กลุ่มหนึ่ง
   * จึงอยู่ได้พื้นที่เดียว ถ้าใบที่แยกออกไปดันใช้กลุ่มร่วมกับใบที่เหลือ ให้ทั้งกลุ่มอยู่กับ
   * เจ้าของไฟล์ไว้ก่อน แล้วฟ้องออกมา — ดีกว่าลากเครื่องของคนอื่นย้ายพื้นที่ไปเงียบ ๆ */
  const zoneOfBrand = {};
  data.machines.forEach((m) => {
    const zc = splitZoneOf(zone, m);
    if (zoneOfBrand[m.brand] === undefined) zoneOfBrand[m.brand] = zc;
    else if (zoneOfBrand[m.brand] !== zc) {
      zoneOfBrand[m.brand] = zone;
      SPLIT_WARN.push(`กลุ่ม "${label[m.brand] || m.brand}" มีทั้งใบของ ${zone} และใบที่แยกไปพื้นที่อื่น — คงไว้ที่ ${zone}`);
    }
  });

  (data.brands || []).forEach((b) => {
    const zc = zoneOfBrand[b.code] || zone;
    (ZONE_GROUPS[zc] = ZONE_GROUPS[zc] || []).push(b.label || b.code);
  });
  Object.keys(ZONE_SPLIT).forEach((zc) => { if (ZONE_SPLIT[zc].from === zone) ZONE_GROUPS[zc] = ZONE_GROUPS[zc] || []; });

  data.machines.forEach((m) => {
    const grp = label[m.brand] || m.brand;
    const zc = zoneOfBrand[m.brand] || zone;
    const gone = movedTo(m) && movedTo(m) !== zone;
    MACHINES.push({ code: m.code, name: m.name, color: m.color || (data.brands || []).find((b) => b.code === m.brand)?.color || "#64748b",
      group: grp, no: m.no, brand: m.brand, ...(gone ? { hidden: true, movedTo: movedTo(m) } : {}) });
    BRAND_OF[m.code] = grp;
    // หลายเครื่องชี้ checklist ใบเดียวกันได้ — clone กันเผลอแก้ข้ามเครื่อง
    CHECKLISTS[m.code] = JSON.parse(JSON.stringify(data.checklists[m.cl] || []));
    PM_CHECKLISTS[m.code] = JSON.parse(JSON.stringify(PM_BASE));
    XLS_ROUTING[m.code] = { tpl: m.tpl, sheets: m.sheets || null, machineNo: m.no, brand: grp, zone: zc };
    // ใบที่เลขเครื่องอยู่ในช่องเดียวกับชื่อยี่ห้อ (ROBOT SOLDERING: "Machine name : APOLLO no. : 2")
    if (m.headText) XLS_ROUTING[m.code].headText = m.headText;
  });

  const info = (zc) => {
    const brands = (data.brands || []).filter((b) => (zoneOfBrand[b.code] || zone) === zc);
    ZONE_INFO[zc] = { brands, machines: data.machines.filter((m) => (zoneOfBrand[m.brand] || zone) === zc).length,
      source: data.source };
  };
  info(zone);
  Object.keys(ZONE_SPLIT).forEach((zc) => { if (ZONE_SPLIT[zc].from === zone) info(zc); });
});

/* รหัสพื้นที่ทั้งหมดที่โมดูลนี้ป้อนเครื่องให้ — server.js วนตัวนี้ตอนทำ NET_EXPORT_BY_ZONE
 * (ใช้ ZONE_FILES อย่างเดียวไม่พอแล้ว พื้นที่ที่แยกออกมาไม่มีไฟล์ของตัวเอง) */
const ZONE_CODES = [...Object.keys(ZONE_FILES), ...Object.keys(ZONE_SPLIT)];

/* กันรหัสเครื่องชนกับพื้นที่อื่น — ชนแล้ว record ของสองเครื่องจะปนกันแบบเงียบ ๆ */
function checkDuplicates(existingCodes) {
  const seen = new Set(existingCodes);
  const dup = [];
  MACHINES.forEach((m) => { if (seen.has(m.code)) dup.push(m.code); else seen.add(m.code); });
  return [...new Set(dup)];
}

module.exports = { MACHINES, CHECKLISTS, PM_CHECKLISTS, ZONE_GROUPS, BRAND_OF, GUIDES,
  XLS_TPL, XLS_ROUTING, ZONE_INFO, ZONE_FILES, ZONE_SPLIT, ZONE_CODES, SPLIT_WARN,
  PM_BASE, checkDuplicates };
