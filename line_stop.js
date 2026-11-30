// ============ บันทึกหยุดไลน์ (Line Stop) — Production กรอกสาเหตุ · เวลามาจากเครื่อง (25 ก.ย. 2026) ============
// หน้างานสั่ง: "Production จะได้กรอกแล้วเรามีเวลาจากเครื่องจักร ในProduction ขึ้นแค่เครื่องที่หยุดพอ
//             ... มันหยุดเครื่องเดียวเครื่องอื่นขึ้นหมด เอาเครื่องที่หยุดเครื่องแรกเครื่องเดียวพอ ไม่งั้นกรอกตาเหลือก
//             OEE DATA เครื่องจะมาทุก 30 นาที ถ้า Production สร้างขึ้นมาก่อนแล้ว ถ้ามันตรงก็เอาไปใส่เลย
//             OEE เอาแค่ AUTOMATION อย่างเดียวพอ"
//
// แทนชีต Google "Daily OEE Loss IEE - Loss" (Production/OEE/*.csv) ที่ Production พิมพ์มือทุกบรรทัด
//   - ไลน์ที่มีข้อมูลเครื่อง (A2 / A1 / EOL3 / EOL4): ช่วงหยุดมาจาก log เครื่อง Production แค่ใส่ "สาเหตุ"
//   - Communication and Final: ยังไม่มี log หยุดจากเครื่อง — Production ใส่เวลาเองเหมือนชีตเดิม
//
// "เครื่องแรกที่หยุด" (ไลน์สายพาน A2 / A1): เครื่องหนึ่งหยุด เครื่องหน้า-หลังหยุดตามทั้งไลน์ (รองาน/งานล้น)
//   ช่วงหยุดของทุกสถานีจึงซ้อนกัน -> จับกลุ่ม: ช่วงที่ "เริ่มหยุดระหว่างที่เครื่องแรกยังหยุดอยู่" = หยุดตาม
//   เครื่องแรก = ช่วงที่เริ่มก่อนสุดในกลุ่ม (เวลาเท่ากันเอาตัวที่อยู่ต้นไลน์) · แสดงแถวเดียว "+N เครื่องหยุดตาม"
//   ทดสอบกับวันจริง 24 ก.ย. 2026: A2 มี 300 ช่วงหยุด เหลือ 36 แถวให้กรอก
//
// จับคู่อัตโนมัติ: Production กดบันทึกก่อน (ข้อมูลเครื่องยังไม่มา — V7 ดูดทุก ~30 นาที)
//   พอข้อมูลเครื่องมา ใบที่เวลาเริ่มตรงกับช่วงหยุด (±MATCH_BEFORE/AFTER) ผูกเข้ากับช่วงนั้นเอง
//   ผูกแล้วเก็บ gap_key + เวลาจากเครื่อง (m_start/m_end) ลงแถว — export ใช้เวลาเครื่องแทนเวลาที่พิมพ์
//   และเขียนสาเหตุลง station_stop_reason ของหน้า Machine OEE ด้วย (ไม่ทับของที่ช่าง/ENG ใส่ไว้เอง)
//
// ⚠ Production ไม่ต้องล็อกอิน (แบบเดียวกับใบขอ Setup) — พิมพ์ชื่อ จำไว้ในเครื่อง
// ⚠ ข้อมูลเครื่อง A2/EOL มาจาก machine_logs.js (เว็บดูด log เอง ตั้งแต่ 14 ต.ค. 2026 — ไม่อ่าน V7 แล้ว) — เก็บตาราง line_stop ใน data.db ของ maint เอง
// ⚠ ประวัติ Jan–Sep 2026 นำเข้าจาก Production/OEE/Daily OEE Loss IEE - Loss.csv ครั้งเดียวตอนเปิดเครื่อง (src='import')
//
// เรียกใช้จาก server.js:  require("./line_stop.js")(app, deps)   ดู docs/line-stop.md
const fs = require("fs");
const path = require("path");
const serial = require("./serial_data.js");

/* ไลน์ของพื้นที่ AUTOMATION — sheet = ชื่อที่ใช้ในชีตเดิม (export ต้องตรงเป๊ะ ไม่งั้นชีตสรุปไม่นับ) */
// ลำดับ = ลำดับแท็บบนหน้าเว็บ — Automation 1 มาก่อน 2 (20 ต.ค. 2026 หน้างาน: "LINE STOP เรียงให้ Automation1 มาก่อน 2")
/* noLogin (26 พ.ย. 2026 หน้างาน: "แต่ก่อน automation ก็ไม่ต้องกรอกนะ") — Production พิมพ์ชื่อแล้วบันทึก/แก้ใบได้โดยไม่ต้องล็อกอิน เหมือนก่อน 24 พ.ย.
 *   ไลน์ AUTOMATION ไม่มีส่วนช่าง จึงเปิดทั้งใบใหม่และแก้ใบ (SIS เปิดแค่ใบใหม่) · ลบ / เพิ่มเครื่อง ยังต้องล็อกอิน (ด่านกลาง server.js) */
const LINES = [
  { code: "A1", name: "Automation 1", sheet: "Automation 1", src: "AUTO1", cascade: true, noLogin: true },
  { code: "A2", name: "Automation 2", sheet: "Automation 2", src: "PROCESS", cascade: true, noLogin: true },
  { code: "EOL3", name: "EOL 3", sheet: "EOL 3", src: "EOL", machine: "EOL03", noLogin: true },
  { code: "EOL4", name: "EOL 4", sheet: "EOL 4", src: "EOL", machine: "EOL04", noLogin: true },
  { code: "COMMU", name: "Communication and Final", sheet: "Communication and Final", src: "", noLogin: true },
];
/* ประเภทความสูญเสีย = คอลัมน์ Loss Type ของชีตเดิม (sheet ต้องสะกดตามชีต — "Unknow" ไม่มี n จริง ๆ)
 * code ตรงกับรหัสสาเหตุของหน้า Machine OEE (OEE_DEFAULT_REASONS ใน server.js) เพื่อเขียนต่อไปได้เลย
 * NOLOAD ไม่มีในหน้า Machine OEE -> ไม่เขียนต่อ */
const LOSS = [
  { code: "BREAKDOWN", sheet: "Break Down", th: "เครื่องเสีย", ic: "🛠️" },
  { code: "UNKNOWN", sheet: "Unknow", th: "ติดขัด / ไม่ทราบ", ic: "❓" },
  { code: "WAITMAT", sheet: "Wait Material", th: "รอวัตถุดิบ", ic: "📦" },
  { code: "CHANGEOVER", sheet: "Change Over", th: "เปลี่ยนรุ่น", ic: "🔁" },
  { code: "PLANSTOP", sheet: "Plan Stop", th: "หยุดตามแผน", ic: "🗓️" },
  { code: "QUALITY", sheet: "Quality", th: "ของเสีย (ชิ้น)", ic: "🧪" },
  { code: "NOLOAD", sheet: "No load", th: "ไม่มีงานเข้า", ic: "💤" },
  /* Plan Start (17 ต.ค. 2026) — หน้างาน: "ถ้าวันก่อนใส่ Plan STOP ก็ไม่ต้องขึ้น OEE ของวันถัดมาเพราะไม่มีแผน
   *   เพิ่มประเภทด้วย ชื่อ Plan Start จะได้รู้ไงว่าเริ่มรันงานแล้ว"
   * ไม่ใช่การหยุด — เป็นเวลาที่ไลน์เริ่มเดินตามแผน (มีแค่เวลาเริ่ม · ทั้งไลน์ · ไม่ผูกช่วงหยุดของเครื่อง · ไม่ออกใน Export ชีต Loss)
   * Plan Stop ที่ไม่ใส่เวลาจบ = หยุดข้ามวันจนถึง Plan Start (oee_board.js planWindows) */
  { code: "PLANSTART", sheet: "Plan Start", th: "เริ่มเดินตามแผน", ic: "▶️", mark: true },
];
const CARRY_DAYS = 14;                   // Plan Stop ไม่ใส่เวลาจบ ลากข้ามวันได้ไม่เกินนี้ (ลืมกด Plan Start) — ต้องตรงกับ oee_board.js
const OEE_CODES = new Set(["BREAKDOWN", "UNKNOWN", "WAITMAT", "CHANGEOVER", "PLANSTOP", "QUALITY"]);
const SHIFT_H = 7;                       // วันของกะตัดที่ 07:00 — ต้องตรงกับ SHIFT_START_HOUR ใน machine_logs.js (เดิม traceability.js
// ขั้นต่ำ (นาที) ที่หน้าเว็บนับว่า "ยังไม่ใส่" — ต้องตรงกับ MIN_DEFAULT ใน public/linestop.js (Export แบบรวมที่ยังไม่ใส่ใช้)
const MIN_DEFAULT_LINE = { A2: 2, A1: 0, EOL3: 5, EOL4: 5, COMMU: 5 };
/* เวลาหยุดจาก Serial_data (3 พ.ย. 2026 หน้างาน: "LINE STOP ปรับให้ด้วย ดูฐานอันใหม่แล้วจะได้เป็น REALTIME") — log เดิมตามหลังเป็นชั่วโมง
 * ใช้ตั้งแต่วันกะนี้ — วันก่อนหน้ายังเป็น log เดิม ใบที่ผูกไว้แล้ว/ยอดที่รายงานไปแล้วไม่เปลี่ยน
 * A1 เริ่ม 4 พ.ย. (ICT/FCT เพิ่งมาบ่าย 3 พ.ย. วันนั้นมีใบผูกกับช่วงหยุดของ log เดิมอยู่แล้ว เปลี่ยนกลางวันใบจะหลุด)
 * COMMU เพิ่งมีเวลาจากเครื่องก็ตอนนี้ (log เดิมเดินเป็นชุด ใช้ไม่ได้) · log ใหม่กว่า Serial_data เกิน SERIAL_STALE = ไฟล์หยุดอัปเดต ถอยไป log */
const SERIAL_OF = { A1: ["ICT", "FCT"], A2: "MACHINE", EOL3: "EOL03", EOL4: "EOL04", COMMU: "COMMU" };
const SERIAL_SINCE = "2026-11-03";
const SERIAL_SINCE_OF = { A1: "2026-11-04" };
const SERIAL_STALE = 10 * 60e3;
/* กำลังหยุดอยู่ (26 พ.ย. 2026 หน้างาน: "line stop automation ปรับเป็น real time เลย")
 * ไม่มีชิ้นใหม่ทั้งไลน์นานเกินนี้ (วินาที — เกณฑ์เดียวกับช่วงหยุดของ Serial_data) = ขึ้นแถบแดง "ไลน์หยุดอยู่ตอนนี้" ก่อนเครื่องกลับมาเดิน
 * นับเฉพาะตอนถามไดรฟ์สำเร็จภายใน LIVE_FRESH (ไดรฟ์หลุด = ไม่ขึ้น ไม่งั้นทุกไลน์จะดูเหมือนหยุดหมด) · ชิ้นล่าสุดต้องอยู่ในวันกะนี้ */
const LIVE_GAP = { A1: 180, A2: 60, EOL3: 60, EOL4: 60, COMMU: 180 };
const LIVE_FRESH = 90e3;
/* ใบ Setup ของเครื่องไหน ลง Change Over ของไลน์ไหน (MILLING/UNLOAD อยู่ไลน์ Automation 1 · RUNIN ตาม MC_LINE) */
const SETUP_LINE = { ICT: "A1", FCT: "A1", MILLING: "A1", UNLOAD: "A1", AUTO2: "A2", EOL3: "EOL3", EOL4: "EOL4", COMMU: "COMMU", RUNIN: "COMMU" };
const FOLLOW_SEC = 30;                   // เริ่มหยุดหลังกลุ่มกลับมาเดินไม่เกินนี้ ยังถือว่าหยุดตาม
const CHAIN_MAX = 10 * 60e3;             // หยุดตามต้องเริ่มภายใน 10 นาทีหลังเครื่องแรกหยุด (คลื่นหยุดวิ่งทั้งไลน์ไม่เกินนี้)
const MATCH_BEFORE = 3 * 60e3;           // ใบของ Production เริ่มก่อนเครื่องหยุดได้ไม่เกิน 3 นาที (นาฬิกาคนไม่ตรงวินาที)
const MATCH_AFTER = 2 * 60e3;            // ...และหลังเครื่องกลับมาเดินไม่เกิน 2 นาที
const TEXT_MAX = 300, NAME_MAX = 60;
const IMPORT_CSV = path.join(__dirname, "Production", "OEE", "Daily OEE Loss IEE - Loss.csv");

const pad = (n) => String(n).padStart(2, "0");
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const isHm = (s) => /^\d{1,2}:\d{2}$/.test(String(s || ""));
const tsMs = (s) => new Date(String(s).replace(" ", "T")).getTime();
const addDay = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
/* "HH:MM" ของวันกะ -> เวลาปฏิทินจริง: ก่อน 07:00 = เช้าวันถัดไป (กะดึก) */
const shiftTs = (day, hm) => {
  const [h, m] = String(hm).split(":").map(Number);
  return (h < SHIFT_H ? addDay(day, 1) : day) + ` ${pad(h)}:${pad(m)}:00`;
};
/* ROBOT SOLDERING (2 ต.ค. 2026) — หน้างาน: "เพิ่ม Line Stop ใน Robot Soldering … มีของ Production และเทคนิคในหน้าเดียว
 *   เทคนิคต้องใส่ user name (เลข) แล้วระบบขึ้นเป็นชื่อให้ · ข้างบนของ Production ข้างล่างของเทคนิค · เพิ่มอาการได้เหมือนของ Auto"
 * แทนกระดาษ "AUTO SOLDERING ROBOT MACHINE DOWNTIME RECORD" (ชีต 3/4 ในสมุด 25. Check sheet …) — ไลน์เดียว "RS" เลือกเครื่องในฟอร์ม
 * ไม่มีข้อมูลเวลาหยุดจากเครื่อง (ไม่มี log) · ไม่มี Loss Type ในใบจริง -> เก็บ BREAKDOWN ไว้ในคอลัมน์ loss (NOT NULL) เฉย ๆ
 * อาการตั้งต้นอ่านจาก Production/Robot_soldering/*.xlsx (คอลัมน์ Operator / Technician) + ที่เคยพิมพ์ = ปุ่มให้แตะ */
/* ใบแจ้งแบบ Production + ช่าง (robot:true) ใช้ได้หลายพื้นที่ — zone = เครื่องของพื้นที่ไหน · iron = มีช่อง "จำนวนที่ใช้งาน (Iron short)" (หัวแร้งของ Robot เท่านั้น)
 * SIS (19 พ.ย. 2026 หน้างาน: "line stop อ่ะเอามาเลยเหมือน robot soldering ก่อนเดี๋ยวทำ realtime ทีหลัง") — ใบเดียวกันทุกอย่าง ไม่มีข้อมูลเวลาหยุดจากเครื่อง (ยัง) */
/* 26 พ.ย. 2026 หน้างาน: "เพิ่ม LINE STOP ROBOT SOLDERING ให้เหมือน SIS ด้วย แล้วให้ร้องเครื่อง SIS" — ธงชุดเดียวกับ SIS_LINES ข้างล่าง
 * (Pop up รอช่างรับงาน · Production แจ้งไม่ต้องล็อกอิน · Production ลบใบที่แจ้งผิดได้ · ปิดงานสแกน QR ที่เครื่อง)
 * บอร์ด buzzer ของ SIS ร้องให้ด้วย = ALERT_BOARD_ALSO ใน server.js · ช่อง Iron short ยังอยู่ (iron) */
const ROBOT_LINES = [{ code: "RS", name: "ROBOT SOLDERING", sheet: "ROBOT SOLDERING", src: "", robot: true, zone: "ROBOT_SOLDERING", iron: true, icon: "🦾",
  alert: true, setupPopup: true, noLogin: true, prodDel: true, scanClose: true }];
/* alert (24 พ.ย. 2026) = แจ้งแล้วเด้ง Pop up ทุกจอที่เปิดพื้นที่นี้ + บอร์ด ESP32 ร้อง จนช่างกดรับงาน (public/lsalert.js · /api/linestop/alerts)
 * หน้างาน: "เวลาแจ้งให้หน้าจอของคนที่อยู่หรือเปิด ZONE นี้ เด้ง POP UP แจ้งเตือนค้างไว้จนกว่าช่างจะกดรับ แล้วให้ ESP32 ของ SIS ร้อง" */
/* setupPopup (24 พ.ย. 2026 หน้างาน: ใบ setup SIS "จะ pop up แจ้งเตือนไหม" → "เอาแค่ SIS ก่อน") = กล่องเดียวกันโชว์ใบขอ Setup ที่รอช่างรับงานด้วย
 * (lsalert.js ถาม /api/setup/pending เอง · รับงานที่หน้า /setup ตามขั้นตอนเดิม) */
/* scanClose (26 พ.ย. 2026 หน้างาน: "SIS ตอนปิดงานจะให้สแกนที่เครื่องนั้นๆ") — ปิดงานซ่อม (ซ่อมเสร็จ) ต้องส่งกุญแจจาก QR หน้าเครื่องนั้นมาด้วย
 *   = ช่างต้องยืนอยู่ที่เครื่องจริง · ดู scanOK() · หัวหน้า/ENG/ผู้ดูแลของพื้นที่ที่เข้าสู่ระบบ ปิดแทนได้ (ใบที่ลืมปิด) */
const SIS_LINES = [{ code: "SIS", name: "SIS", sheet: "SIS", src: "", robot: true, zone: "SIS", iron: false, icon: "🧩", alert: true, setupPopup: true, noLogin: true, prodDel: true, scanClose: true }];
/* ROBOT PICK & PLACE (26 พ.ย. 2026 หน้างาน: "เพิ่ม ZONE ใหม่ ROBOT PICK& PLACE มี DALIY, SPARE PART, LINE STOP เหมือน SIS") — ใบเดียวกับ SIS ทุกอย่าง */
const PNP_LINES = [{ code: "PNP", name: "ROBOT PICK & PLACE", sheet: "ROBOT PICK & PLACE", src: "", robot: true, zone: "ROBOT_PNP", iron: false, icon: "🤏",
  alert: true, setupPopup: true, noLogin: true, prodDel: true, scanClose: true }];
/* ทุกพื้นที่ที่เหลือ (27 พ.ย. 2026 หน้างาน: "ง่ายๆเพิ่ม LINE STOP ทุกอันเลยให้เหมือน SIS · AUTOMATION ไม่ต้องปรับ")
 * ใบเดียวกับ SIS ทุกอย่าง (ธงชุดเดียวกัน) ไลน์ละพื้นที่ · ยังไม่มีบอร์ด ESP32 ของพื้นที่พวกนี้ = Pop up บนจออย่างเดียว
 * รหัสไลน์ห้ามซ้ำรหัสเครื่อง/รหัสไลน์เดิม (ICT/FCT เป็นรหัสเครื่องของ AUTOMATION ด้วย) จึงต่อท้าย Z
 * AUTOMATION LINE 2 ไม่ใส่ — ไลน์ A2 อยู่ในหน้า Line Stop ของ AUTOMATION แล้ว · FIXTURE ไม่มีเครื่อง (เข้าทาง ICT/FCT/CUTTING) */
const sisLike = (code, name, zone, icon) => [{ code, name, sheet: name, src: "", robot: true, zone, iron: false, icon,
  alert: true, setupPopup: true, noLogin: true, prodDel: true, scanClose: true }];
const MORE_LINES = {
  BOSCH: sisLike("BOSCHZ", "BOSCH", "BOSCH", "🔩"),
  KOITO: sisLike("KOITOZ", "KOITO", "KOITO", "💡"),
  NAL: sisLike("NALZ", "NAL", "NAL", "🔆"),   // 27 พ.ย. 2026 แยกจาก KOITO — ใบเก่าของเครื่อง NAL ที่แจ้งไว้ใต้ KOITO ยังอยู่ในไลน์ KOITOZ
  MAKITA: sisLike("MAKITAZ", "MAKITA", "MAKITA", "🔧"),
  ICT: sisLike("ICTZ", "ICT", "ICT", "🧮"),
  FCT: sisLike("FCTZ", "FCT", "FCT", "🔬"),
  CUTTING: sisLike("CUTZ", "CUTTING", "CUTTING", "✂️"),
};
const ZONE_LINES = { AUTOMATION: LINES, ROBOT_SOLDERING: ROBOT_LINES, SIS: SIS_LINES, ROBOT_PNP: PNP_LINES, ...MORE_LINES };
const ALL_LINES = [...LINES, ...ROBOT_LINES, ...SIS_LINES, ...PNP_LINES, ...Object.values(MORE_LINES).flat()];
/* เครื่อง (รหัส Daily) ของแต่ละไลน์ AUTOMATION — ใช้เลือกเครื่องตอน "เพิ่มเอง" + สแกน QR หน้าเครื่องแล้วพามาไลน์ที่ถูก (6 ต.ค. 2026)
 * หน้างาน: "ใน PRODUCTION LINE STOP เวลาเพิ่มเองไม่มีให้เลือกเครื่อง"
 * EOL3/EOL4/COMMU/RUNIN ระบุรหัสตรง ๆ · ที่เหลือดูจากกลุ่มของเครื่อง (AUTOMATION 1 = A1 · AUTOMATION 2 = A2) */
const MC_LINE = { EOL3: "EOL3", EOL4: "EOL4", COMMU: "COMMU", RUNIN: "COMMU" };
const GROUP_LINE = { "AUTOMATION 1": "A1", "AUTOMATION 2": "A2" };
const lineOfMachine = (m) => MC_LINE[m.code] || GROUP_LINE[String(m.group || "").trim().toUpperCase()] || "";
const ROBOT_DIR = path.join(__dirname, "Production", "Robot_soldering");
const linesOfZone = (z) => ZONE_LINES[String(z || "").toUpperCase()] || LINES;
const lineOf = (code) => ALL_LINES.find((l) => l.code === code);
/* พื้นที่ที่เป็นเจ้าของไลน์ — ไลน์ AUTOMATION (LINES) ไม่มี zone = AUTOMATION 1 / AUTOMATION 2 · ใช้ตรวจสิทธิ์ลบ (24 พ.ย. 2026) */
const zonesOfLine = (L) => (L && L.zone ? [L.zone] : ["AUTOMATION", "AUTOMATION2"]);
const lossOf = (code) => LOSS.find((l) => l.code === code);

/* จับกลุ่มหยุดตาม — rows เรียงตาม gap_start แล้ว, order = ลำดับสถานีบนไลน์ (ต้นไลน์ก่อน) */
function firstStops(rows, order, cascade) {
  const idx = (s) => { const i = order.indexOf(s); return i < 0 ? 99 : i; };
  const list = rows.map((r) => ({ ...r, s: tsMs(r.gap_start), e: tsMs(r.gap_end || r.gap_start) }))
    .filter((r) => r.s && r.e)
    .sort((a, b) => a.s - b.s || idx(a.station) - idx(b.station));
  const out = [];
  const sk = (r) => r.station + "|" + (r.machine || "");
  for (const r of list) {
    const c = out[out.length - 1];
    // หยุดตาม = เริ่มหยุดระหว่างที่กลุ่มนี้ยังหยุดอยู่ (ช่องว่างของงานไหลไปถึงสถานีท้าย ๆ หลังเครื่องแรกกลับมาเดินแล้วก็ได้)
    //   แต่ต้องไม่เกิน CHAIN_MAX นับจากเครื่องแรกหยุด — ไม่งั้นพักกลางคืนยาว ๆ กลืนการหยุดใหม่หลังจากนั้นทั้งหมด
    // 14 ต.ค. 2026 หน้างาน: "automation 2 หยุดเครื่องประมาณ 8.00 แต่ใน web ขึ้น 9:00"
    //   ⚠ เครื่องเดิมหยุดซ้ำ = หยุดครั้งใหม่ ไม่ใช่หยุดตาม — เดิม AOI หยุดสั้น 07:44 (3 นาที) กลืน AOI 07:50→12:21 กับ
    //     LEAKAGE 07:53→09:10 เป็น "หยุดตาม" แถวเลยโชว์แค่ 3 นาที แถวยาวแถวแรกที่ Production เห็นคือ 09:12
    //   ⚠ เริ่มหยุดตอนเครื่องแรกยังหยุดอยู่ = หยุดเดียวกัน แม้เกิน CHAIN_MAX (ท้ายไลน์ทำงานค้างในสายจนหมดแล้วหยุดตาม)
    const rootDown = c && sk(r) !== sk(c.root) && r.s <= c.root.e + FOLLOW_SEC * 1000;
    const chained = c && r.s <= c.e + FOLLOW_SEC * 1000 && r.s <= c.root.s + CHAIN_MAX && !c.all.some((x) => sk(x) === sk(r));
    if (cascade && c && (rootDown || chained)) {
      c.follow.push(r.station + (r.machine ? "/" + r.machine : ""));
      c.all.push(r);
      if (r.e > c.e) { c.e = r.e; c.until = r.gap_end; }
      continue;
    }
    out.push({ root: r, follow: [], all: [r], e: r.e, until: r.gap_end });
  }
  const gk = (r) => `${r.station}|${r.machine || ""}|${r.gap_start}`;
  return out.map(({ root, follow, all, until }) => {
    // ทุกเครื่องในกลุ่ม (ช่วงแรกของแต่ละเครื่อง) — ให้ Production เลือกได้ว่าเครื่องไหนหยุดก่อนจริง (1 ต.ค. 2026)
    //   ไลน์ A2 เดินเป็นจังหวะเดียวกันทั้งไลน์: ทุกเครื่องหยุดภายในไม่กี่วินาที และ LOAD_CARRIER เขียน log ก่อนทุกรอบ
    //   "เริ่มก่อนสุด" จึงได้ Load Carrier เกือบทุกครั้ง ทั้งที่ต้นเหตุจริงเป็นเครื่องอื่น (หน้างาน: Press Fit UPLOAD DATA FAIL)
    //   log เครื่องไม่บอกต้นเหตุ — alarm บนจอเครื่องเท่านั้นที่บอก
    const seen = new Set(), members = [];
    all.forEach((r) => {
      const id = r.station + "|" + (r.machine || "");
      if (seen.has(id)) return;
      seen.add(id);
      members.push({ key: gk(r), station: r.station, machine: r.machine || "", start: r.gap_start, end: r.gap_end, sec: r.seconds });
    });
    return {
      key: gk(root),
      station: root.station, machine: root.machine || "",
      start: root.gap_start, end: root.gap_end, sec: root.seconds,
      follow: [...new Set(follow)],
      members,
      until: until || root.gap_end,     // เครื่องสุดท้ายในกลุ่มกลับมาเดิน — ใช้จับคู่ ไม่ใช่เวลาหยุดของไลน์
    };
  });
}

/* ISO week — คอลัมน์แรกของชีตเดิมเป็นเลขสัปดาห์แบบนี้ (1/20/2026 = 4, 9/23/2026 = 39 ตรงกับชีต) */
function isoWeek(day) {
  const d = new Date(day + "T00:00:00Z");
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 4 - (d.getUTCDay() || 7)));
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
}
const sheetDate = (day) => { const [y, m, d] = day.split("-").map(Number); return `${m}/${d}/${y}`; };
const sheetTime = (ts) => {
  if (!ts) return "";
  const [h, m] = ts.slice(11, 16).split(":").map(Number);
  return `${(h % 12) || 12}:${pad(m)}:00 ${h < 12 ? "AM" : "PM"}`;
};
const csvCell = (v) => { const s = v == null ? "" : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/* CSV ของชีตเดิม — มีช่องที่ขึ้นบรรทัดใหม่อยู่ในเครื่องหมายคำพูด แยกบรรทัดตรง ๆ ไม่ได้ */
function parseCsv(t) {
  const rows = []; let r = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { r.push(f); f = ""; }
    else if (c === "\n") { r.push(f.replace(/\r$/, "")); rows.push(r); r = []; f = ""; }
    else f += c;
  }
  if (f || r.length) { r.push(f); rows.push(r); }
  return rows;
}
/* "7:05:00 PM" -> "19:05" */
function hm12(s) {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)$/i.exec(String(s || "").trim());
  if (!m) return "";
  let h = +m[1] % 12; if (/pm/i.test(m[3])) h += 12;
  return `${pad(h)}:${m[2]}`;
}

module.exports = function registerLineStop(app, deps) {
  const { db, USE_SQLITE, reqUser, signName, isAdmin, broadcast, mlogs, auto1, auto1Path } = deps;
  const zoneMachines = deps.zoneMachines || (() => []);   // [{code,name,group}] ของพื้นที่ (ไม่รวมเครื่องที่ซ่อน)
  const empLookup = deps.empLookup || (() => "");         // เลขพนักงาน -> ชื่อ (บัญชีในระบบ / Name_List)
  // บัญชีที่ล็อกอิน — ชื่อผู้บันทึก/ผู้ลบใช้ชื่อบัญชี · ผู้เยี่ยมชม (guest ชั่วคราว) ไม่นับ ไม่งั้นชื่อที่พิมพ์โดนทับด้วยชื่อ guest (26 ต.ค. 2026)
  const acctOf = (req) => { const u = reqUser(req); return u && !u.guest ? u : null; };
  /* ลบใบ (24 พ.ย. 2026 หน้างาน: "ปุ่มลบให้เห็น เฉพาะ LEADER ขึ้นไป และสำหรับ PRODUCTION ให้ SENIOR ของ SIS")
   * หัวหน้า / ENG / ผู้ดูแล ของพื้นที่นั้น · ไลน์ prodDel (SIS) = Production SENIOR ขึ้นไปของพื้นที่นั้นด้วย — กติกาอยู่ที่ canDelStop ใน server.js */
  const canDel = (u, L) => (deps.canDelStop ? deps.canDelStop(u, zonesOfLine(L), !!(L && L.prodDel)) : !!isAdmin(u));
  if (!USE_SQLITE || !db) { console.log("[linestop] ต้องใช้ SQLite — ปิดระบบบันทึกหยุดไลน์"); return; }

  db.exec(`CREATE TABLE IF NOT EXISTS line_stop (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    line     TEXT NOT NULL,            -- A2 / A1 / EOL3 / EOL4 / COMMU (LINES)
    day      TEXT NOT NULL,            -- วันของกะ (ตัด 07:00)
    t_start  TEXT NOT NULL,            -- เวลาที่ Production ใส่ (YYYY-MM-DD HH:MM:SS ปฏิทินจริง)
    t_end    TEXT DEFAULT '',
    loss     TEXT NOT NULL,            -- LOSS[].code
    issue    TEXT DEFAULT '',
    qty      INTEGER DEFAULT 0,        -- ของเสีย (ชิ้น) — แถว Quality ของชีตเดิม
    gap_key  TEXT DEFAULT '',          -- ผูกกับช่วงหยุดของเครื่องแรก (station|machine|gap_start)
    m_start  TEXT DEFAULT '', m_end TEXT DEFAULT '', m_station TEXT DEFAULT '',
    src      TEXT DEFAULT 'web',       -- web / import
    by_name  TEXT DEFAULT '',
    at       TEXT DEFAULT (datetime('now','localtime')),
    upd      TEXT DEFAULT (datetime('now','localtime')))`);
  db.exec("CREATE INDEX IF NOT EXISTS idx_line_stop_day ON line_stop(line, day)");
  /* cause_key (1 ต.ค. 2026) — เครื่องที่ Production บอกว่าหยุดก่อนจริง ถ้าไม่ใช่เครื่องแรกตาม log
   * = ช่วงหยุดของเครื่องนั้นในกลุ่มเดียวกัน (station|machine|gap_start) · '' = ใช้เครื่องแรกตาม log (gap_key)
   * สาเหตุที่เขียนต่อให้หน้า Machine OEE ลงที่ cause_key นี้ ไม่ใช่ Load Carrier */
  try { db.exec("ALTER TABLE line_stop ADD COLUMN cause_key TEXT DEFAULT ''"); } catch { /* มีแล้ว */ }
  /* คอลัมน์ของใบ Robot Soldering (2 ต.ค. 2026) — ฝั่ง Production: machine/model · ฝั่งช่าง: tech_no / tech_name / fix_start / fix_end / fix / iron
   *   t_start = เวลาแจ้ง · t_end = ซ่อมเสร็จ (เวลาหยุดรวม = แจ้ง -> เสร็จ) · issue = ปัญหาที่พบ · by_name = ผู้แจ้ง */
  ["machine", "model", "tech_no", "tech_name", "fix_start", "fix_end", "fix", "tech_at"].forEach((c) => {
    try { db.exec(`ALTER TABLE line_stop ADD COLUMN ${c} TEXT DEFAULT ''`); } catch { /* มีแล้ว */ }
  });
  try { db.exec("ALTER TABLE line_stop ADD COLUMN iron INTEGER DEFAULT 0"); } catch { /* มีแล้ว */ }
  /* 30 ก.ย. 2026 — EXPLAIN แล้ว 2 คำถามนี้ SCAN ทั้งตาราง (6,550 แถวและโตทุกวัน):
   * Export/สรุปช่วงวันที่ไม่ระบุไลน์ (day BETWEEN) · เช็คช่วงหยุดซ้ำทุกครั้งที่บันทึก (gap_key=?) */
  db.exec("CREATE INDEX IF NOT EXISTS idx_line_stop_dayonly ON line_stop(day)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_line_stop_gap ON line_stop(gap_key)");   // ไม่ทำเป็น partial index — "gap_key=?" แบบผูกค่า SQLite พิสูจน์ไม่ได้ว่า != '' เลยไม่ใช้
  /* ประวัติการลบ (30 ก.ย. 2026) — หน้านี้ไม่ต้องล็อกอิน ใครก็ลบได้ เดิมลบแล้วไม่เหลือร่องรอยเลยว่าใครลบ
   * เก็บทั้งแถวเดิม (row = JSON) ไว้กู้คืนได้ + ชื่อคนลบ + IP */
  db.exec(`CREATE TABLE IF NOT EXISTS line_stop_del (
    id INTEGER PRIMARY KEY AUTOINCREMENT, stop_id INTEGER, by_name TEXT DEFAULT '', ip TEXT DEFAULT '',
    at TEXT DEFAULT (datetime('now','localtime')), row TEXT)`);

  const q = (sql, ...p) => db.prepare(sql).all(...p);
  /* ===== เครื่องที่เพิ่มจากแถบข้างของหน้า Line Stop (25 พ.ย. 2026) =====
   * หน้างาน: "ด้านข้างของ LINE STOP ทุก ZONE ทำให้สามารถเพิ่มเครื่องได้ไหม เห็น LEADER ขึ้นไป"
   * เครื่องเฉพาะ Line Stop — ไม่อยู่ใน MACHINES (ไม่โผล่ในใบ Daily/PM/QR) · ผูกกับไลน์ (line) · รหัสสุ่มขึ้นต้น LSM
   * ลบ = off=1 (ใบเก่าที่แจ้งเครื่องนั้นไว้ยังขึ้นชื่อเครื่อง — config ส่ง mcNames) · สิทธิ์ = หัวหน้า/ENG/ผู้ดูแล ของพื้นที่ของไลน์ (deps.canAddMc) */
  db.exec(`CREATE TABLE IF NOT EXISTS line_stop_mc (
    code TEXT PRIMARY KEY, line TEXT NOT NULL, name TEXT NOT NULL, grp TEXT DEFAULT '', by_name TEXT DEFAULT '',
    at TEXT DEFAULT (datetime('now','localtime')), off INTEGER DEFAULT 0)`);
  const extraMcs = (code, withOff) => q(`SELECT code, name, grp, off FROM line_stop_mc WHERE line=? ${withOff ? "" : "AND off=0"} ORDER BY at, code`, code)
    .map((r) => ({ code: r.code, name: r.name, group: r.grp || "เพิ่มจาก Line Stop", extra: 1, ...(r.off ? { off: 1 } : {}) }));
  /* เครื่องของไลน์ = เครื่องจากใบ Daily ของพื้นที่ + เครื่องที่เพิ่มจากหน้านี้ · ไลน์ AUTOMATION ดูกลุ่มของเครื่อง (lineOfMachine) */
  const lineMachines = (L, zone) => (L.robot
    ? zoneMachines(L.zone).map(({ code, name, group }) => ({ code, name, group }))
    : zoneMachines(zone || "AUTOMATION").filter((m) => lineOfMachine(m) === L.code).map((m) => ({ code: m.code, name: m.name }))).concat(extraMcs(L.code));
  const canAddMc = (u, L) => !!u && !u.guest && (deps.canAddMc ? deps.canAddMc(u, zonesOfLine(L)) : !!isAdmin(u));
  const setReason = (e) => {
    // เขียนต่อให้หน้า Machine OEE — ไม่ทับสาเหตุที่คนอื่น (ช่าง/ENG) ใส่ไว้ในหน้านั้นเอง
    const rk = e.cause_key || e.gap_key;      // Production เลือกเครื่องที่หยุดก่อนจริง -> ลงที่เครื่องนั้น
    if (!rk || !OEE_CODES.has(e.loss)) return;
    const [station, machine, gap_start] = rk.split("|");
    if (!gap_start) return;                    // "ST||" = Process ก่อนหน้า/ถัดไปที่ไม่ได้หยุดใน log — ไม่มีช่วงหยุดให้ลง
    try {
      const old = db.prepare("SELECT by_user FROM station_stop_reason WHERE station=? AND machine=? AND gap_start=?").get(station, machine, gap_start);
      if (old && !String(old.by_user || "").startsWith("Production")) return;
      db.prepare(`INSERT OR REPLACE INTO station_stop_reason (station,machine,gap_start,reason,note,by_user,at)
        VALUES (?,?,?,?,?,?,datetime('now','localtime'))`)
        .run(station, machine, gap_start, e.loss, String(e.issue || "").slice(0, TEXT_MAX), "Production: " + (e.by_name || ""));
    } catch { /* ตารางของหน้า Machine OEE ยังไม่มี — ข้าม */ }
  };
  const dropReason = (gapKey) => {
    if (!gapKey) return;
    const [station, machine, gap_start] = gapKey.split("|");
    if (!gap_start) return;
    try { db.prepare("DELETE FROM station_stop_reason WHERE station=? AND machine=? AND gap_start=? AND by_user LIKE 'Production%'").run(station, machine, gap_start); } catch {}
  };

  /* ลำดับ Process บนไลน์ (ต้นไลน์ก่อน) — ตัวเลือก "Process ก่อนหน้า / ถัดไป" ของขั้น "เครื่องที่หยุดก่อนจริง" (26 ต.ค. 2026)
   * หน้างาน: "อยากให้มีตัวเลือก เครื่องมันเอง Process ก่อนหน้า Process หลัง ถ้าอยู่ท้ายก็ไปยัง Process แรก
   *   เพราะตอนนี้มันเลือกเครื่องเดียวมันอาจจะยังผิดได้" — ไลน์เป็นวง carrier: ก่อนหน้าของตัวแรก = ตัวท้าย · ถัดไปของตัวท้าย = ตัวแรก
   * EOL3/EOL4 = เครื่องเดี่ยว ไม่มีก่อน/หลัง */
  const lineOrder = (L) => (L.src === "AUTO1" ? ["ICT", "FCT"] : L.cascade ? (mlogs && mlogs.ST_PROCESS) || [] : []);
  const nbOf = (L, station) => {
    const o = lineOrder(L), i = o.indexOf(station);
    return i < 0 || o.length < 2 ? [] : [o[(i - 1 + o.length) % o.length], o[(i + 1) % o.length]];
  };

  /* ช่วงหยุดจากเครื่อง (เฉพาะเครื่องแรก) ของไลน์+วันกะ */
  function machineStops(L, day, opts) {
    const sf = SERIAL_OF[L.code], serialFrom = SERIAL_SINCE_OF[L.code] || SERIAL_SINCE, isA1 = L.src === "AUTO1";
    if (sf && day >= serialFrom) {
      const files = [].concat(sf), parts = files.map((f) => serial.gapsDay(f, day));
      const rows = parts.every(Boolean) ? [].concat(...parts) : null;
      const last = files.map((f) => serial.lastTs(f)).filter(Boolean).sort().pop() || "";
      let logLast = "";
      try { logLast = isA1 ? auto1.lastTs(db) : L.src ? mlogs.stationLastTs(null, L.src) : ""; } catch { /* อ่าน log ไม่ได้ = ใช้ Serial_data ต่อ */ }
      if (rows && last && !(logLast && tsMs(logLast) > tsMs(last) + SERIAL_STALE)) {
        const now = Date.now(), idle = Math.round((now - tsMs(last)) / 1000);
        const fresh = files.every((f) => now - (serial.aliveAt ? serial.aliveAt(f) : 0) < LIVE_FRESH);
        const ongoing = fresh && tsMs(last) >= tsMs(`${day} 07:00:00`) && idle >= (LIVE_GAP[L.code] || 60) ? { since: last, sec: idle } : null;
        return { stops: firstStops(rows.filter((r) => !L.machine || r.machine === L.machine), isA1 ? ["ICT", "FCT"] : mlogs.ST_PROCESS || [], isA1 || !!L.cascade), lastTs: last, live: true, ongoing };
      }
    }
    if (!L.src) return { stops: [], lastTs: "", note: sf && day >= serialFrom ? "กำลังอ่านข้อมูลจาก Serial_data — รอสักครู่" : "ไลน์นี้ยังไม่มีข้อมูลเวลาหยุดจากเครื่อง — ใส่เวลาเองแบบชีตเดิม" };
    try {
      if (L.src === "AUTO1") {
        // อ่านแคชทันที แล้วสั่งสแกน log เบื้องหลัง (worker ~30 วิ/วัน) — เสร็จแล้ว broadcast ให้หน้าเว็บโหลดใหม่เอง
        //   ห้ามสแกนใน thread หลัก: ทั้ง server ค้างทุกคนระหว่างอ่าน log ข้ามเครือข่าย
        if (!fs.existsSync(auto1Path())) return { stops: [], lastTs: auto1.lastTs(db), note: "เข้าโฟลเดอร์ log ของ Automation 1 ไม่ได้ — ใส่เวลาเองไปก่อน พอเข้าได้ระบบจะจับคู่ให้เอง" };
        // Export หลายวัน (opts.refresh=false) = อ่านแคชอย่างเดียว ไม่สั่งสแกนทีละวันเป็นสิบรอบ
        if (!opts || opts.refresh !== false) auto1.refreshAsync(db, auto1Path(), day).then((did) => { if (did) broadcast(); }).catch(() => {});
        const rows = auto1.gapsDay(db, day);
        return { stops: firstStops(rows, ["ICT", "FCT"], true), lastTs: auto1.lastTs(db),
                 note: auto1.scanning() ? "⏳ กำลังอ่าน log ของ Automation 1 จากเครื่องแบ็กอัพ — เสร็จแล้วรายการขึ้นเอง (ประมาณ 1 นาที)" : "" };
      }
      let rows = mlogs.stationGapsDay(null, L.src, day, 60);
      if (!Array.isArray(rows)) return { stops: [], lastTs: "", note: (rows && rows.error) || "อ่านข้อมูลเครื่องไม่ได้" };
      if (L.machine) rows = rows.filter((r) => r.machine === L.machine);
      return { stops: firstStops(rows, mlogs.ST_PROCESS || [], !!L.cascade), lastTs: mlogs.stationLastTs(null, L.src) };
    } catch (e) { return { stops: [], lastTs: "", note: "อ่านข้อมูลเครื่องไม่ได้: " + (e.message || e) }; }
  }

  /* ใบที่ผูกกับช่วงหยุดที่ตอนนี้กลายเป็น "หยุดตาม" ในกลุ่มอื่น -> ย้ายไปผูกกับเครื่องแรกของกลุ่มนั้น (14 ต.ค. 2026)
   * เกิดเมื่อกติกาจับกลุ่ม (firstStops) เปลี่ยน หรือข้อมูลเครื่องมาเพิ่มทีหลัง (เช่น AOI จาก FTP/) — ไม่ย้าย = แถวขึ้น
   * "ไม่พบในข้อมูลเครื่อง" ทั้งที่ช่วงหยุดยังอยู่ · กลุ่มที่มีใบผูกอยู่แล้วไม่ย้ายทับ (ช่วงหยุดเดียวผูกได้ใบเดียว) */
  function rekey(entries, stops) {
    const roots = new Set(stops.map((s) => s.key));
    const used = new Set(entries.filter((e) => e.gap_key && roots.has(e.gap_key)).map((e) => e.gap_key));
    const upd = db.prepare("UPDATE line_stop SET gap_key=?, m_start=?, m_end=? WHERE id=? AND gap_key=?");
    let n = 0;
    entries.filter((e) => e.gap_key && !roots.has(e.gap_key)).forEach((e) => {
      // สลับแหล่งข้อมูล (Serial_data <-> log) คีย์ไม่ตรงกันแต่เป็นการหยุดครั้งเดียวกัน = ดูจากเวลาที่ซ้อนกัน — เฉพาะวันที่ใช้ Serial_data ได้ ใบวันเก่าไม่แตะ
      const a = tsMs(e.m_start || e.t_start), b = tsMs(e.m_end || e.t_end) || a;
      const g = stops.find((s) => (s.members || []).some((m) => m.key === e.gap_key))
        || (SERIAL_OF[e.line] && e.day >= SERIAL_SINCE && stops.find((s) => !used.has(s.key) && a < tsMs(s.until || s.end) && b > tsMs(s.start)));
      if (!g || used.has(g.key)) return;
      const oldRk = e.cause_key || e.gap_key;
      upd.run(g.key, g.start, g.end, e.id, e.gap_key);
      Object.assign(e, { gap_key: g.key, m_start: g.start, m_end: g.end });
      if (!e.cause_key) { dropReason(oldRk); setReason(e); }   // สาเหตุของหน้า Machine OEE ย้ายตามเครื่องแรกใหม่
      used.add(g.key); n++;
    });
    return n;
  }

  /* ผูกใบของ Production ที่ยังไม่ผูก เข้ากับช่วงหยุดของเครื่องที่เวลาตรงกัน — เก็บลง DB เลย (ครั้งหน้าไม่ต้องเดาใหม่) */
  function autoMatch(entries, stops) {
    const used = new Set(entries.filter((e) => e.gap_key).map((e) => e.gap_key));
    // m_station ที่ Production เลือกไว้ตอนเพิ่มเอง (6 ต.ค. 2026) ไม่ทับ — ว่างอยู่เท่านั้นถึงเติมเครื่องแรกตาม log
    const upd = db.prepare("UPDATE line_stop SET gap_key=?, m_start=?, m_end=?, m_station=CASE WHEN m_station='' THEN ? ELSE m_station END WHERE id=? AND gap_key=''");
    let n = 0;
    // Plan Start ไม่ใช่การหยุด · Change Over จากใบ Setup ใช้เวลาของใบ ไม่ผูกกับช่วงหยุด
    entries.filter((e) => !e.gap_key && e.loss !== "QUALITY" && e.loss !== "PLANSTART" && e.src !== "setup").forEach((e) => {
      const t = tsMs(e.t_start);
      let best = null, bestD = Infinity;
      stops.forEach((s) => {
        if (used.has(s.key)) return;
        const a = tsMs(s.start), b = Math.max(tsMs(s.end), tsMs(s.until || s.end));
        if (t < a - MATCH_BEFORE || t > b + MATCH_AFTER) return;
        const d = Math.abs(t - a);
        if (d < bestD) { best = s; bestD = d; }
      });
      if (!best) return;
      upd.run(best.key, best.start, best.end, best.station, e.id);
      Object.assign(e, { gap_key: best.key, m_start: best.start, m_end: best.end, m_station: e.m_station || best.station });
      used.add(best.key); setReason(e); n++;
    });
    return n;
  }

  /* ---------- Change Over อัตโนมัติจากใบ Setup (3 พ.ย. 2026) ----------
   * หน้างาน: "เวลามีโมเดลใหม่มาจะได้ใส่ CHANGE OVER ไปเลย การเปลี่ยนโมเดลเวลาช่วงนั้นจะได้กรอกเองแบบ auto"
   * ช่าง Setup เสร็จ -> แถว Change Over ของไลน์นั้น ช่วง Production ขอ -> Setup เสร็จ (src='setup') OEE นับเข้า Change Over ให้เอง
   * ใบของไลน์เดียวกันที่ช่วงซ้อนกัน (AUTOMATION 1 ทั้ง 4 ใบ) = แถวเดียว ขยายเวลาตามใบล่าสุด · ข้ามเวลา 07:00 = แยกแถวตามวันกะ (OEE/ชีตคิดรายวัน)
   * มี Change Over ที่คนกรอกเองซ้อนอยู่ = ไม่ลงซ้ำ (OEE บวกตรง ๆ จะนับเวลาเดียวกันสองรอบ) */
  function changeOver({ machine, start, end, fromModel, toModel, by, id }) {
    const code = SETUP_LINE[machine];
    // ปัดเป็นวินาทีเต็ม — แถวเก็บละเอียดแค่วินาที ไม่งั้นใบในชุดเดียวกันที่จบในวินาทีเดียวกันดูเหมือนไม่ซ้อนกัน
    const t0 = Math.floor(Date.parse(start) / 1000) * 1000, t1 = Math.ceil(Date.parse(end) / 1000) * 1000;
    if (!code || !(t1 > t0)) return;
    const stamp = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
    const issue = `เปลี่ยนรุ่น ${fromModel || "-"} → ${toModel} (ใบ Setup #${id})`.slice(0, TEXT_MAX);
    for (let a = t0; a < t1;) {
      const day = stamp(a - SHIFT_H * 3600e3).slice(0, 10);
      const b = Math.min(t1, tsMs(shiftTs(addDay(day, 1), "07:00")));
      const rows = q("SELECT * FROM line_stop WHERE line=? AND day=? AND loss='CHANGEOVER'", code, day);
      const hit = (r) => { const x = tsMs(r.m_start || r.t_start), y = tsMs(r.m_end || r.t_end) || x; return x <= b && y >= a; };
      const auto = rows.find((r) => r.src === "setup" && hit(r));
      if (auto) {
        db.prepare("UPDATE line_stop SET t_start=?, t_end=?, upd=datetime('now','localtime') WHERE id=?")
          .run(stamp(Math.min(tsMs(auto.t_start), a)), stamp(Math.max(tsMs(auto.t_end), b)), auto.id);
      } else if (!rows.some(hit)) {
        db.prepare(`INSERT INTO line_stop (line,day,t_start,t_end,loss,issue,m_station,src,by_name) VALUES (?,?,?,?,'CHANGEOVER',?,'ทั้งไลน์','setup',?)`)
          .run(code, day, stamp(a), stamp(b), issue, String(by || "").slice(0, NAME_MAX));
      }
      a = b;
    }
    broadcast();
  }
  /* ผู้ดูแลแก้เวลาใบ Setup (4 พ.ย. 2026) = สร้างแถว Change Over ของใบ/ชุดนั้นใหม่จากเวลาล่าสุด เพราะ changeOver() ขยายช่วงได้อย่างเดียว หดไม่ได้
   * ไม่มีแถวเดิม (ใบก่อนเปิดใช้ หรือคนลบออกจากหน้า Line Stop แล้ว) = ไม่สร้างให้ · ใบอื่นที่ลงรวมแถวเดียวกันอยู่ก็ลงกลับเข้าไปด้วย · แถวเดิมเก็บลง line_stop_del กู้คืนได้ */
  function changeOverRedo(id, sheets, by) {
    const rows = q("SELECT * FROM line_stop WHERE src='setup' AND loss='CHANGEOVER' AND issue LIKE ?", `%(ใบ Setup #${id})`);
    if (!rows.length) return;
    const again = sheets.filter((s) => s.id === id || rows.some((r) => SETUP_LINE[s.machine] === r.line
      && Date.parse(s.start) <= tsMs(r.t_end) && Date.parse(s.end) >= tsMs(r.t_start))).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    db.prepare("BEGIN").run();
    try {
      rows.forEach((r) => {
        db.prepare("INSERT INTO line_stop_del (stop_id, by_name, ip, row) VALUES (?,?,?,?)").run(r.id, String(by || "").slice(0, NAME_MAX), "แก้เวลาใบ Setup", JSON.stringify(r));
        db.prepare("DELETE FROM line_stop WHERE id=?").run(r.id);
      });
      again.forEach(changeOver);
      db.prepare("COMMIT").run();
    } catch (e) { db.prepare("ROLLBACK").run(); throw e; }
  }
  /* ช่วงหยุดที่เริ่มระหว่าง Change Over อัตโนมัติ = หยุดเพื่อเปลี่ยนรุ่น ไม่ต้องถาม Production อีก (ไม่นับเป็น "ยังไม่ใส่" ทั้งหน้าเว็บและ Export)
   * ⚠ ไม่ซ่อนช่วงที่มีคนใส่สาเหตุไว้แล้ว · หยุดที่เริ่มก่อนขอ Setup ยังขึ้นให้ใส่สาเหตุเหมือนเดิม */
  function freeStops(stops, entries) {
    const co = entries.filter((e) => e.src === "setup" && e.t_end).map((e) => [tsMs(e.t_start), tsMs(e.t_end)]);
    if (!co.length) return stops;
    const bound = new Set(entries.map((e) => e.gap_key).filter(Boolean));
    return stops.filter((s) => bound.has(s.key) || !co.some(([a, b]) => { const t = tsMs(s.start); return t >= a && t <= b; }));
  }

  /* ---------- นำเข้าประวัติจากชีตเดิม ครั้งเดียว ---------- */
  function importCsv(file) {
    if (!fs.existsSync(file)) return 0;
    const bySheet = {}; LINES.forEach((l) => { bySheet[l.sheet.toLowerCase()] = l.code; });
    bySheet["communication"] = "COMMU";
    const lossBy = {}; LOSS.forEach((l) => { lossBy[l.sheet.toLowerCase()] = l.code; });
    const ins = db.prepare(`INSERT INTO line_stop (line,day,t_start,t_end,loss,issue,qty,src,by_name,at,upd)
      VALUES (?,?,?,?,?,?,?,'import','ชีต Google',?,?)`);
    let n = 0;
    db.prepare("BEGIN").run();
    try {
      parseCsv(fs.readFileSync(file, "utf8")).slice(2).forEach((r) => {
        const line = bySheet[String(r[2] || "").trim().toLowerCase()];
        const dm = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(r[1] || "").trim());
        if (!line || !dm) return;
        const day = `${dm[3]}-${pad(dm[1])}-${pad(dm[2])}`;
        const hs = hm12(r[3]), he = hm12(r[4]), qty = Math.round(+r[6] || 0);
        if (!hs && !qty) return;
        const t0 = shiftTs(day, hs || "07:00");
        let t1 = he ? shiftTs(day, he) : "";
        if (t1 && tsMs(t1) < tsMs(t0)) t1 = addDay(t1.slice(0, 10), 1) + t1.slice(10);
        const loss = lossBy[String(r[7] || "").trim().toLowerCase()] || "UNKNOWN";
        ins.run(line, day, t0, t1, loss, String(r[8] || "").trim().slice(0, TEXT_MAX), qty, t0, t0);
        n++;
      });
      db.prepare("COMMIT").run();
    } catch (e) { try { db.prepare("ROLLBACK").run(); } catch {} throw e; }
    return n;
  }
  try {
    const had = db.prepare("SELECT COUNT(*) n FROM line_stop WHERE src='import'").get().n;
    if (!had) { const n = importCsv(IMPORT_CSV); if (n) console.log(`[linestop] นำเข้าประวัติหยุดไลน์จากชีตเดิม ${n} แถว`); }
  } catch (e) { console.log("[linestop] นำเข้าชีตเดิมไม่ได้:", e.message); }

  /* ---------- อาการตั้งต้นของ Robot Soldering จากไฟล์ของ Production ----------
   * Production/Robot_soldering/*.xlsx ชีตแรก: คอลัมน์ A = อาการที่ Operator แจ้ง · B = สิ่งที่ช่างทำ (แถวแรกเป็นหัว)
   * อ่านใหม่เองเมื่อไฟล์เปลี่ยน (เทียบ mtime ตอนเปิดหน้า) — หน้างานเพิ่มอาการในไฟล์แล้วไม่ต้องรีสตาร์ท */
  let robotBase = { prob: [], fix: [], sig: "" };
  async function loadRobotBase() {
    let files = [];
    try { files = fs.readdirSync(ROBOT_DIR).filter((f) => /\.xlsx$/i.test(f) && !f.startsWith("~$")).sort(); } catch { return; }
    const sig = files.map((f) => { try { return f + fs.statSync(path.join(ROBOT_DIR, f)).mtimeMs; } catch { return f; } }).join("|");
    if (sig === robotBase.sig) return;
    const ExcelJS = require("exceljs");
    const txt = (v) => v == null ? "" : typeof v === "object" ? (v.richText ? v.richText.map((t) => t.text).join("") : String(v.text || v.result || "")) : String(v);
    const prob = [], fix = [];
    for (const f of files) {
      try {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.readFile(path.join(ROBOT_DIR, f));
        const ws = wb.worksheets[0];
        for (let r = 2; r <= ws.rowCount; r++) {
          const a = txt(ws.getRow(r).getCell(1).value).replace(/\s+/g, " ").trim();
          const b = txt(ws.getRow(r).getCell(2).value).replace(/\s+/g, " ").trim();
          if (a && !prob.includes(a)) prob.push(a);
          if (b && !fix.includes(b)) fix.push(b);
        }
      } catch (e) { console.log(`[linestop] อ่าน ${f} ไม่ได้: ${e.message}`); }
    }
    robotBase = { prob, fix, sig };
  }
  loadRobotBase().catch(() => {});

  /* ---------- routes ---------- */
  app.get("/linestop", (req, res) => res.sendFile(path.join(__dirname, "public", "linestop.html")));

  app.get("/api/linestop/config", async (req, res) => {
    const zone = String(req.query.zone || "AUTOMATION").toUpperCase();
    const lines = linesOfZone(zone);
    const codes = lines.map((l) => l.code);
    const inLines = `line IN (${codes.map(() => "?").join(",")})`;
    // สาเหตุที่เคยพิมพ์ของแต่ละไลน์ (บ่อยสุดก่อน) — ให้แตะเลือกแทนพิมพ์ใหม่ทุกครั้ง
    /* 6 ต.ค. 2026 หน้างาน: "มีการกรอกค่ามาแล้วพอไปดูก็ไม่เห็นมีอาการใหม่มาเลย"
     * เดิมส่งแค่ 25 อันดับใช้บ่อยสุด — ประวัติที่นำเข้าจากชีตเดิม (src=import) นับเป็นสิบเป็นร้อย อาการที่เพิ่งพิมพ์ใหม่ (1 ครั้ง) จึงไม่เคยติดอันดับ
     * ตอนนี้: ที่พิมพ์จากหน้าเว็บล่าสุด 10 อัน (recent:1 · ใหม่สุดก่อน) + ใช้บ่อย 60 อันดับ — หน้าเว็บค้นจากชุดนี้ตอนพิมพ์ด้วย */
    const issues = {};
    const byLine = {};
    q(`SELECT line, issue, loss, COUNT(*) n, MAX(CASE WHEN src='web' THEN at END) last FROM line_stop
       WHERE issue != '' AND src != 'setup' AND day >= date('now','-120 day') AND ${inLines}
       GROUP BY line, issue ORDER BY n DESC`, ...codes).forEach((r) => { (byLine[r.line] = byLine[r.line] || []).push(r); });
    Object.entries(byLine).forEach(([ln, rows]) => {
      const recent = rows.filter((r) => r.last).sort((a, b) => (a.last < b.last ? 1 : -1)).slice(0, 10);
      const seen = new Set(recent.map((r) => r.issue));
      issues[ln] = [...recent.map((r) => ({ issue: r.issue, loss: r.loss, n: r.n, recent: 1 })),
        ...rows.filter((r) => !seen.has(r.issue)).slice(0, 60).map((r) => ({ issue: r.issue, loss: r.loss, n: r.n }))];
    });
    const names = q(`SELECT by_name, MAX(at) t FROM line_stop WHERE src='web' AND by_name != '' AND ${inLines} GROUP BY by_name ORDER BY t DESC LIMIT 40`, ...codes).map((r) => r.by_name);
    let robot = null;
    const RL = lines.find((l) => l.robot);
    if (RL) {
      if (RL.code === "RS") await loadRobotBase().catch(() => {});   // ปุ่มอาการตั้งต้นจากไฟล์ มีเฉพาะ Robot Soldering
      /* ปุ่มอาการ = ในไฟล์ของ Production ก่อน (ลำดับตามไฟล์) แล้วต่อด้วยที่เคยพิมพ์เอง (บ่อยสุดก่อน)
       * ⚠ อาการที่เลือกหลายอย่างเก็บเป็น "ตะกั่ว ช็อต; Flux dirty" — แตกเป็นทีละอย่างก่อนนับ ไม่งั้นได้ปุ่มยาวเหยียด
       * ⚠ คั่นด้วย ";" ไม่ใช่ "," — ในไฟล์มี "ปรับแกน X,Y,Z" (ต้องตรงกับ rsSplit ใน public/linestop.js) */
      const split = (t) => String(t || "").split(/\s*[;\n]\s*/).map((x) => x.trim()).filter(Boolean);
      const merge = (base, rows) => {
        const n = {};
        rows.forEach((r) => split(r.v).forEach((x) => { n[x] = (n[x] || 0) + r.n; }));
        const lower = new Set(base.map((x) => x.toLowerCase()));
        return [...base.map((x) => ({ text: x, n: n[x] || 0, base: 1 })),
          ...Object.entries(n).filter(([x]) => !lower.has(x.toLowerCase())).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([x, k]) => ({ text: x, n: k }))];
      };
      const base = RL.code === "RS" ? robotBase : { prob: [], fix: [] };
      robot = {
        machines: lineMachines(RL),
        prob: merge(base.prob, q("SELECT issue v, COUNT(*) n FROM line_stop WHERE line=? AND issue != '' GROUP BY issue", RL.code)),
        fix: merge(base.fix, q("SELECT fix v, COUNT(*) n FROM line_stop WHERE line=? AND fix != '' GROUP BY fix", RL.code)),
        models: q("SELECT model, MAX(upd) t FROM line_stop WHERE line=? AND model != '' GROUP BY model ORDER BY t DESC LIMIT 40", RL.code).map((r) => r.model),
      };
    }
    const zm = RL ? [] : zoneMachines(zone);
    const ua = acctOf(req);
    const mcNames = {};   // เครื่องที่เพิ่มจากหน้านี้ทั้งหมด รวมที่ลบแล้ว — ใบเก่ายังขึ้นชื่อเครื่อง
    lines.forEach((L) => extraMcs(L.code, true).forEach((m) => { mcNames[m.code] = m.name; }));
    res.json({ ok: true, zone, lines: lines.map((L) => ({ code: L.code, name: L.name, machine: !!L.src || !!SERIAL_OF[L.code], robot: !!L.robot, iron: !!L.iron, icon: L.icon || "", alert: !!L.alert, noLogin: !!L.noLogin, prodDel: !!L.prodDel, zones: zonesOfLine(L), order: lineOrder(L),
        mcs: zm.filter((m) => lineOfMachine(m) === L.code).map((m) => ({ code: m.code, name: m.name })).concat(extraMcs(L.code)),
        canAddMc: canAddMc(ua, L) })),
      loss: LOSS, issues, names, robot, mcNames, shiftHour: SHIFT_H });
  });

  /* เพิ่ม/ลบเครื่องของไลน์ (25 พ.ย. 2026) — body { line, name, group } · ชื่อซ้ำในไลน์เดียวกัน = ไม่รับ */
  app.post("/api/linestop/machine", (req, res) => {
    const b = req.body || {}, L = lineOf(String(b.line || "")), u = acctOf(req);
    if (!L) return res.status(400).json({ ok: false, error: "ไม่พบไลน์นี้" });
    if (!canAddMc(u, L)) return res.status(403).json({ ok: false, error: "เพิ่มเครื่องได้เฉพาะหัวหน้า / ENG ขึ้นไป ของพื้นที่นี้" });
    const name = String(b.name || "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
    const grp = L.robot ? String(b.group || "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX) : "";
    if (!name) return res.status(400).json({ ok: false, error: "ใส่ชื่อเครื่อง" });
    const same = lineMachines(L, String(b.zone || "")).find((m) => m.name.toLowerCase() === name.toLowerCase());
    if (same) return res.status(409).json({ ok: false, error: `มีเครื่องชื่อ "${same.name}" ในไลน์นี้แล้ว` });
    let code = "";
    for (let i = 0; i < 20 && !code; i++) {
      const c = "LSM" + Math.random().toString(36).slice(2, 7).toUpperCase();
      if (!db.prepare("SELECT 1 FROM line_stop_mc WHERE code=?").get(c) && !(deps.codeTaken && deps.codeTaken(c))) code = c;
    }
    if (!code) return res.status(500).json({ ok: false, error: "สร้างรหัสเครื่องไม่สำเร็จ ลองใหม่" });
    db.prepare("INSERT INTO line_stop_mc (code, line, name, grp, by_name) VALUES (?,?,?,?,?)").run(code, L.code, name, grp, signName(u));
    console.log(`[linestop] เพิ่มเครื่อง ${code} "${name}" ไลน์ ${L.code} โดย ${signName(u)}`);
    broadcast();
    res.json({ ok: true, code, name });
  });
  app.post("/api/linestop/machine/:code/delete", (req, res) => {
    const r = db.prepare("SELECT * FROM line_stop_mc WHERE code=? AND off=0").get(String(req.params.code || ""));
    if (!r) return res.status(404).json({ ok: false, error: "ไม่พบเครื่องนี้ (เครื่องจากใบ Daily ลบที่หน้านี้ไม่ได้)" });
    const L = lineOf(r.line), u = acctOf(req);
    if (!L || !canAddMc(u, L)) return res.status(403).json({ ok: false, error: "ลบเครื่องได้เฉพาะหัวหน้า / ENG ขึ้นไป ของพื้นที่นี้" });
    db.prepare("UPDATE line_stop_mc SET off=1 WHERE code=?").run(r.code);
    console.log(`[linestop] ลบเครื่อง ${r.code} "${r.name}" ไลน์ ${r.line} โดย ${signName(u)}`);
    broadcast();
    res.json({ ok: true });
  });

  /* เลขพนักงานของช่าง -> ชื่อ (ฝั่งเทคนิคของใบ Robot Soldering) — ชื่อต้นอย่างเดียว เหมือนช่อง "ผู้ตรวจ" ของใบเช็ค */
  app.get("/api/linestop/emp", (req, res) => {
    const no = String(req.query.no || "").trim();
    if (!/^\d{3,10}$/.test(no)) return res.json({ ok: true, name: "" });
    res.json({ ok: true, name: empLookup(no) || "" });
  });

  /* ปิดงานต้องสแกน QR ที่เครื่อง (ไลน์ scanClose · 26 พ.ย. 2026)
   * scanNeed = เครื่องนี้มีป้าย QR (เครื่องใน MACHINES — เครื่องที่เพิ่มจากแถบข้าง LSM… ไม่มีป้าย = ไม่บังคับ)
   * scanOK = กุญแจ QR ของเครื่องนั้นตรง (deps.qrOK) หรือคนที่เข้าสู่ระบบเป็นหัวหน้า/ENG/ผู้ดูแลของพื้นที่ (deps.scanBypass)
   * ⚠ ชื่อช่องในคำขอ = qrToken (audit.js ตัดคีย์ที่มีคำว่า token ทิ้ง — กุญแจ QR ห้ามลงประวัติ) */
  const scanNeed = (L, mc) => !!(L && L.scanClose && deps.hasQr && deps.hasQr(mc));
  const scanOK = (req, L, mc, tok) => !scanNeed(L, mc) || !!(deps.scanBypass && deps.scanBypass(reqUser(req), L.zone)) || !!(deps.qrOK && deps.qrOK(mc, tok));
  const scanMsg = (name) => `ปิดงานต้องสแกน QR ที่เครื่อง ${name || ""} — ใช้กล้องมือถือส่อง QR หน้าเครื่อง แล้วเลือก "✅ ปิดงานซ่อม"`;
  /* บันทึก/แก้ใบ Robot Soldering — คนละทรงกับไลน์ AUTOMATION (ไม่มี Loss Type ไม่มีเวลาจากเครื่อง มีฝั่งช่าง) */
  const isHm2 = (v) => v === "" || isHm(v);
  function saveRobot(L, b, req, res) {
    const day = String(b.day || "");
    if (!isDay(day)) return res.status(400).json({ ok: false, error: "วันที่ไม่ถูกต้อง" });
    const mc = lineMachines(L).find((m) => m.code === String(b.machine || ""));
    // ผู้แจ้ง (Production) — ไม่ใช้ชื่อบัญชีที่ล็อกอิน: ช่างที่ล็อกอินอยู่มาเติมฝั่งตัวเองแล้ว ชื่อผู้แจ้งต้องไม่กลายเป็นชื่อช่าง
    const name = String(b.name || "").trim().slice(0, NAME_MAX);
    const issue = String(b.issue || "").trim().slice(0, TEXT_MAX);
    const model = String(b.model || "").trim().slice(0, NAME_MAX);
    if (!mc) return res.status(400).json({ ok: false, error: "เลือกเครื่องก่อน" });
    if (!isHm(b.start)) return res.status(400).json({ ok: false, error: "ใส่เวลาแจ้ง" });
    if (!issue) return res.status(400).json({ ok: false, error: "ใส่ปัญหาที่พบ (แตะเลือกหรือพิมพ์อาการใหม่ได้)" });
    if (!name) return res.status(400).json({ ok: false, error: "ใส่ชื่อผู้แจ้ง" });
    const t0 = shiftTs(day, b.start);
    // ---- ฝั่งช่าง: ไม่บังคับตอน Production แจ้ง · กรอกช่องไหนก็ตาม = ต้องมีเลขพนักงานที่ระบบรู้จักชื่อ ----
    const techNo = String(b.techNo || "").trim();
    const fix = String(b.fix || "").trim().slice(0, TEXT_MAX);
    const fs0 = String(b.fixStart || ""), fe0 = String(b.fixEnd || "");
    const iron = L.iron ? Math.max(0, Math.round(+b.iron || 0)) : 0;   // ไลน์ที่ไม่มีช่อง Iron short (SIS) = 0 เสมอ
    if (!isHm2(fs0) || !isHm2(fe0)) return res.status(400).json({ ok: false, error: "เวลาซ่อมไม่ถูกต้อง" });
    const anyTech = !!(techNo || fix || fs0 || fe0 || iron);
    /* ไลน์ noLogin (SIS · 24 พ.ย. 2026 หน้างาน: "แจ้งช่างไม่ต้อง login") — ไม่ล็อกอินแจ้งใบใหม่ได้อย่างเดียว
     * แก้ใบเดิม / กรอกส่วนช่างทางนี้ยังต้องล็อกอิน (ช่างรับงาน/ซ่อมเสร็จใช้ Pop up ที่เช็คเลขพนักงานเอง) · ด่านกลาง server.js ปล่อยเฉพาะใบใหม่ของไลน์นี้ */
    if (deps.realWriter && !deps.realWriter(reqUser(req)) && (b.id || anyTech))
      return res.status(401).json({ ok: false, needLogin: 1, error: "แจ้งเครื่องหยุดได้โดยไม่ต้องเข้าสู่ระบบ — แต่แก้ใบ / กรอกส่วนช่าง ต้องเข้าสู่ระบบก่อน" });
    let techName = "";
    if (anyTech) {
      if (!/^\d{3,10}$/.test(techNo)) return res.status(400).json({ ok: false, error: "ช่างใส่เลขพนักงาน (username) ก่อน" });
      techName = empLookup(techNo);
      if (!techName) return res.status(400).json({ ok: false, error: `ไม่พบเลขพนักงาน ${techNo} ในระบบ — เช็คเลขอีกครั้ง หรือแจ้งแอดมินเพิ่มชื่อ` });
      if (fe0 && !fix) return res.status(400).json({ ok: false, error: "ใส่การแก้ปัญหาก่อนปิดงาน" });
    }
    /* เวลาซ่อมใช้กติกาวันกะเดียวกับเวลาแจ้ง (ก่อน 07:00 = เช้าวันถัดไป) */
    const fixStart = fs0 ? shiftTs(day, fs0) : "", fixEnd = fe0 ? shiftTs(day, fe0) : "";
    if (fixStart && tsMs(fixStart) < tsMs(t0)) return res.status(400).json({ ok: false, error: "เวลาเริ่มซ่อมอยู่ก่อนเวลาแจ้ง" });
    if (fixEnd && tsMs(fixEnd) < tsMs(fixStart || t0)) return res.status(400).json({ ok: false, error: "เวลาซ่อมเสร็จอยู่ก่อนเวลาเริ่มซ่อม" });
    const loss = "BREAKDOWN";
    let newId = 0;
    // ไลน์ scanClose: ใส่เวลาซ่อมเสร็จครั้งแรก (ปิดงาน) ต้องสแกน QR ที่เครื่อง — กติกาเดียวกับปุ่ม "ซ่อมเสร็จ" ใน Pop up
    const closing = !!fixEnd && (!b.id || !((db.prepare("SELECT fix_end FROM line_stop WHERE id=?").get(+b.id) || {}).fix_end));
    if (closing && !scanOK(req, L, mc.code, b.qrToken)) return res.status(403).json({ ok: false, needScan: 1, error: scanMsg(mc.name) });
    if (b.id) {
      const old = db.prepare("SELECT * FROM line_stop WHERE id=?").get(+b.id);
      if (!old || old.line !== L.code) return res.status(404).json({ ok: false, error: "ไม่พบรายการนี้" });
      if (b.baseUpd && old.upd !== b.baseUpd) return res.status(409).json({ ok: false, conflict: 1, error: `${old.tech_name || old.by_name || "มีคน"} แก้รายการนี้ไปก่อนแล้ว — โหลดหน้าใหม่` });
      const techChanged = anyTech && (techNo !== old.tech_no || fix !== old.fix || fixStart !== old.fix_start || fixEnd !== old.fix_end || iron !== (+old.iron || 0));
      db.prepare(`UPDATE line_stop SET t_start=?, t_end=?, loss=?, issue=?, machine=?, model=?, by_name=?,
        tech_no=?, tech_name=?, fix_start=?, fix_end=?, fix=?, iron=?, tech_at=?, upd=datetime('now','localtime') WHERE id=?`)
        .run(t0, fixEnd, loss, issue, mc.code, model, name, anyTech ? techNo : "", techName, fixStart, fixEnd, fix, iron,
          techChanged ? new Date().toISOString() : (anyTech ? old.tech_at || "" : ""), old.id);
    } else {
      newId = Number(db.prepare(`INSERT INTO line_stop (line,day,t_start,t_end,loss,issue,qty,machine,model,by_name,src,
        tech_no,tech_name,fix_start,fix_end,fix,iron,tech_at) VALUES (?,?,?,?,?,?,0,?,?,?,'web',?,?,?,?,?,?,?)`)
        .run(L.code, day, t0, fixEnd, loss, issue, mc.code, model, name, anyTech ? techNo : "", techName, fixStart, fixEnd, fix, iron,
          anyTech ? new Date().toISOString() : "").lastInsertRowid) || 0;
    }
    console.log(`[linestop] ${L.code} ${day} ${mc.code} ${b.id ? "แก้" : "แจ้ง"}โดย ${name}${anyTech ? ` · ช่าง ${techNo}` : ""}`);
    broadcast();
    // id ของใบใหม่ = จอที่แจ้งจำไว้ ไม่เด้ง Pop up ใส่ตัวเอง (25 พ.ย. 2026 · lsalert.js lsAlertMine)
    res.json({ ok: true, techName, id: newId || +b.id || 0 });
  }

  /* ===== แจ้งเตือนช่าง (24 พ.ย. 2026 · ไลน์ที่ alert: true — ตอนนี้ SIS) =====
   * Production แจ้ง (ใบมีแค่ส่วน Production) → ทุกจอที่เปิดพื้นที่นี้เด้ง Pop up ค้าง (public/lsalert.js ถามทุก 8 วิ) + บอร์ด ESP32 ของพื้นที่ร้อง
   *   (setup_req.js /api/setup/pending ใส่รายการรอช่างให้บอร์ดเป็น id 900000000+ · บอร์ดไม่ต้องลงโปรแกรมใหม่)
   * → ช่างกด "รับงาน" ใส่เลขพนักงาน เห็นชื่อ กดตกลง = fix_start (เริ่มนับเวลาซ่อม) → กด "เสร็จ" ใส่วิธีแก้ = fix_end + t_end (หยุดนับ)
   * มาพร้อมกันหลายใบ = Pop up เรียงทุกใบในกล่องเดียว (เก่าสุดก่อน) รับทีละใบ · บอร์ดร้องทุกครั้งที่มีใบใหม่ และร้องซ้ำจนรับครบ
   * รับซ้ำ/ช่างสองคนกดพร้อมกัน = คนหลังได้ 409 "รับไปแล้วโดย …" · ใบที่แจ้งเกิน ALERT_DAYS วันไม่เด้ง (กันใบค้างเก่าร้องตลอด) */
  const ALERT_DAYS = 3;
  const nowLocal = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
  const alertLinesOf = (zone) => linesOfZone(zone).filter((l) => l.alert && l.zone === String(zone || "").toUpperCase());
  function alertsOf(zone, u) {
    const Ls = alertLinesOf(zone);
    if (!Ls.length) return null;
    const names = {}; zoneMachines(Ls[0].zone).forEach((m) => { names[m.code] = m.name; });
    Ls.forEach((L) => extraMcs(L.code, true).forEach((m) => { names[m.code] = m.name; }));
    const rows = q(`SELECT id, line, day, machine, model, issue, by_name, t_start, tech_no, tech_name, fix_start, fix, upd FROM line_stop
      WHERE line IN (${Ls.map(() => "?").join(",")}) AND src='web' AND fix_end='' AND day >= date('now','localtime','-${ALERT_DAYS} day') ORDER BY t_start`, ...Ls.map((l) => l.code));
    const one = (r) => ({ id: r.id, line: r.line, day: r.day, machine: r.machine, name: names[r.machine] || r.machine, model: r.model, issue: r.issue,
      by: r.by_name, at: r.t_start, tech: r.tech_name, fixStart: r.fix_start, upd: r.upd, fix: r.fix || "",   // fix = วิธีแก้ที่ช่างกรอกไว้แล้ว (เติมให้ในกล่องซ่อมเสร็จ · 28 พ.ย. 2026)
      scan: scanNeed(lineOf(r.line), r.machine) && !(deps.scanBypass && deps.scanBypass(u, lineOf(r.line).zone)) });   // หัวหน้า/ENG/ผู้ดูแลของพื้นที่ปิดแทนได้ไม่ต้องสแกน (กติกาเดียวกับ scanOK)   // scan = ปิดงานต้องสแกน QR ที่เครื่อง   // ไม่ส่งเลขช่าง — ใช้ยืนยันตอนปิดงานจากจอที่ไม่ได้ล็อกอิน
    return { wait: rows.filter((r) => !r.tech_no).map(one), fixing: rows.filter((r) => r.tech_no).map(one) };
  }
  app.get("/api/linestop/alerts", (req, res) => {
    const zone = String(req.query.zone || "").toUpperCase();
    const a = alertsOf(zone, reqUser(req));
    if (!a) return res.json({ ok: true, zone, enabled: false });
    const fix = q("SELECT fix v, COUNT(*) n FROM line_stop WHERE line IN (" + alertLinesOf(zone).map(() => "?").join(",") + ") AND fix != '' GROUP BY fix ORDER BY n DESC LIMIT 60",
      ...alertLinesOf(zone).map((l) => l.code));
    const fixList = {}; fix.forEach((r) => String(r.v).split(/\s*[;\n]\s*/).filter(Boolean).forEach((x) => { fixList[x] = (fixList[x] || 0) + r.n; }));
    res.json({ ok: true, zone, enabled: true, now: nowLocal(), setup: alertLinesOf(zone).some((l) => l.setupPopup), ...a, fixes: Object.entries(fixList).sort((x, y) => y[1] - x[1]).slice(0, 12).map(([x]) => x) });
  });
  // รับงานจากจอที่ไม่ได้ล็อกอิน: เลขพนักงานต้องเป็นบัญชีช่างจริง · ล็อกอินด้วยบัญชีจริงอยู่แล้ว = ผ่าน
  const techAcct = (req, no) => {
    if (deps.realWriter && deps.realWriter(reqUser(req))) return true;
    return !!(deps.isTechNo && deps.isTechNo(no));
  };
  const alertRow = (id) => {
    const r = db.prepare("SELECT * FROM line_stop WHERE id=?").get(+id);
    const L = r && lineOf(r.line);
    return r && L && L.alert ? r : null;
  };
  app.post("/api/linestop/entry/:id/accept", (req, res) => {
    const r = alertRow(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: "ไม่พบรายการนี้" });
    if (r.fix_end) return res.status(409).json({ ok: false, error: "รายการนี้ปิดงานไปแล้ว" });
    if (r.tech_no) return res.status(409).json({ ok: false, error: `รับงานไปแล้วโดย ${r.tech_name || r.tech_no}` });
    const no = String((req.body || {}).no || "").trim();
    if (!/^\d{3,10}$/.test(no)) return res.status(400).json({ ok: false, error: "ใส่เลขพนักงาน (username) เป็นตัวเลข" });
    const name = empLookup(no);
    if (!name) return res.status(400).json({ ok: false, error: `ไม่พบเลขพนักงาน ${no} ในระบบ — เช็คเลขอีกครั้ง หรือแจ้งแอดมินเพิ่มชื่อ` });
    /* จอที่ไม่ได้ล็อกอิน (จอรวมของ Production) รับงานได้ด้วยเลขพนักงาน — แต่เลขนั้นต้องเป็น "บัญชีช่าง" จริงในระบบ
     * (member/leader/admin) ไม่ใช่แค่มีชื่อใน Name_List · server.js เปิดเส้นนี้ไว้ใน WRITE_OPEN (24 พ.ย. 2026 ด่านผู้เยี่ยมชม) */
    if (!techAcct(req, no)) return res.status(403).json({ ok: false, error: `เลข ${no} ไม่ใช่บัญชีช่างในระบบ — ช่างที่ยังไม่มีบัญชี ให้เข้าสู่ระบบด้วยบัญชีของตัวเองก่อน` });
    const t = nowLocal();
    // เงื่อนไข tech_no='' ใน UPDATE = กันสองคนกดพร้อมกัน (คนหลังแก้ 0 แถว)
    const ch = db.prepare(`UPDATE line_stop SET tech_no=?, tech_name=?, fix_start=?, tech_at=?, upd=datetime('now','localtime') WHERE id=? AND tech_no=''`)
      .run(no, name, t, new Date().toISOString(), r.id).changes;
    if (!ch) return res.status(409).json({ ok: false, error: "มีช่างรับงานนี้ไปแล้ว" });
    console.log(`[linestop] ${r.line} #${r.id} ${r.machine} รับงานโดย ${no}`);
    broadcast();
    res.json({ ok: true, name, fixStart: t });
  });
  app.post("/api/linestop/entry/:id/finish", (req, res) => {
    const r = alertRow(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: "ไม่พบรายการนี้" });
    if (!r.tech_no) return res.status(400).json({ ok: false, error: "ยังไม่มีช่างรับงาน — กดรับงานก่อน" });
    if (r.fix_end) return res.status(409).json({ ok: false, error: "รายการนี้ปิดงานไปแล้ว" });
    const fix = String((req.body || {}).fix || "").trim().slice(0, TEXT_MAX);
    if (!fix) return res.status(400).json({ ok: false, error: "ใส่การแก้ปัญหาก่อนปิดงาน" });
    // ไม่ได้ล็อกอินด้วยบัญชีจริง = ต้องใส่เลขพนักงานของช่างที่รับงานใบนี้ (คนอื่นมาปิดงานแทนไม่ได้)
    if (!deps.realWriter || !deps.realWriter(reqUser(req))) {
      const no = String((req.body || {}).no || "").trim();
      if (no !== r.tech_no) return res.status(403).json({ ok: false, error: "ใส่เลขพนักงานของช่างที่รับงานใบนี้ (หรือเข้าสู่ระบบก่อน)" });
    }
    if (!scanOK(req, lineOf(r.line), r.machine, (req.body || {}).qrToken)) {
      const nm = (zoneMachines(lineOf(r.line).zone).find((m) => m.code === r.machine) || {}).name || r.machine;
      return res.status(403).json({ ok: false, needScan: 1, error: scanMsg(nm) });
    }
    const t = nowLocal();
    db.prepare(`UPDATE line_stop SET fix=?, fix_end=?, t_end=?, tech_at=?, upd=datetime('now','localtime') WHERE id=? AND fix_end=''`)
      .run(fix, t, t, new Date().toISOString(), r.id);
    console.log(`[linestop] ${r.line} #${r.id} ${r.machine} ซ่อมเสร็จ (${r.tech_no})`);
    broadcast();
    res.json({ ok: true, fixEnd: t });
  });

  /* ===== Dashboard ของใบแจ้งเครื่องหยุด (24 พ.ย. 2026 · ไลน์ robot: SIS / ROBOT SOLDERING) =====
   * หน้างาน: "ทำ DASHBOARD มาด้วยว่าเครื่องไหนเสียบ่อย ใครรับงานบ่อย นานแค่ไหนตั้งแต่เริ่ม"
   * รอช่าง = แจ้ง → รับงาน (fix_start) · ซ่อม = รับงาน → เสร็จ (fix_end) · หยุดรวม = แจ้ง → เสร็จ · ค่ากลาง (median) ไม่ใช่ค่าเฉลี่ย — ใบที่ลืมปิดข้ามวันจะไม่ลากตัวเลขทั้งก้อน */
  app.get("/api/linestop/dash", (req, res) => {
    const zone = String(req.query.zone || "").toUpperCase();
    const L = linesOfZone(zone).find((l) => l.robot && l.zone === zone);
    const from = String(req.query.from || ""), to = String(req.query.to || "");
    if (!L || !isDay(from) || !isDay(to) || from > to) return res.status(400).json({ ok: false, error: "พื้นที่หรือช่วงวันที่ไม่ถูกต้อง" });
    if ((new Date(to) - new Date(from)) / 864e5 > 400) return res.status(400).json({ ok: false, error: "ช่วงวันที่ยาวเกินไป (ไม่เกิน 1 ปี)" });
    const names = {}; zoneMachines(L.zone).forEach((m) => { names[m.code] = m.name; });
    const rows = q("SELECT id, day, machine, model, issue, by_name, t_start, tech_no, tech_name, fix_start, fix_end, fix FROM line_stop WHERE line=? AND day BETWEEN ? AND ? ORDER BY t_start", L.code, from, to);
    const min = (a, b) => (a && b ? Math.max(0, (tsMs(b) - tsMs(a)) / 60000) : null);
    const med = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
    const sum = (xs) => xs.reduce((a, x) => a + (x || 0), 0);
    const R = rows.map((r) => ({ ...r, name: names[r.machine] || r.machine, wait: min(r.t_start, r.fix_start), rep: min(r.fix_start, r.fix_end), down: min(r.t_start, r.fix_end) }));
    const groupBy = (key) => { const g = {}; R.forEach((r) => { const k = key(r); if (k) (g[k] = g[k] || []).push(r); }); return g; };
    const stat = (list) => ({ n: list.length, done: list.filter((r) => r.fix_end).length, down: Math.round(sum(list.map((r) => r.down))),
      medWait: med(list.map((r) => r.wait)), medRep: med(list.map((r) => r.rep)) });
    const machines = Object.entries(groupBy((r) => r.machine)).map(([code, l]) => ({ code, name: l[0].name, ...stat(l) }))
      .sort((a, b) => b.n - a.n || b.down - a.down);
    const techs = Object.entries(groupBy((r) => r.tech_no)).map(([no, l]) => ({ no, name: l[l.length - 1].tech_name || no, ...stat(l), rep: Math.round(sum(l.map((r) => r.rep))) }))
      .sort((a, b) => b.n - a.n || (a.medWait ?? 1e9) - (b.medWait ?? 1e9));
    const iss = {}; R.forEach((r) => String(r.issue || "").split(/\s*[;\n]\s*/).filter(Boolean).forEach((x) => { iss[x] = (iss[x] || 0) + 1; }));
    const byDay = groupBy((r) => r.day), days = [];
    for (let d = from; d <= to; d = (() => { const t = new Date(d + "T00:00:00"); t.setDate(t.getDate() + 1); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; })()) {
      const l = byDay[d] || []; days.push({ day: d, n: l.length, down: Math.round(sum(l.map((r) => r.down))) });
    }
    res.json({ ok: true, zone, line: L.code, from, to, total: { ...stat(R), machines: machines.length, techs: techs.length, open: R.filter((r) => !r.fix_end).length },
      machines, techs, issues: Object.entries(iss).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([text, n]) => ({ text, n })), days,
      list: R.slice(-300).reverse().map((r) => ({ id: r.id, day: r.day, at: r.t_start, machine: r.machine, name: r.name, issue: r.issue, by: r.by_name,
        tech: r.tech_name, fix: r.fix, wait: r.wait, rep: r.rep, open: !r.fix_end })) });
  });

  app.get("/api/linestop/day", (req, res) => {
    const L = lineOf(String(req.query.line || "")), day = String(req.query.day || "");
    if (!L || !isDay(day)) return res.status(400).json({ ok: false, error: "ไลน์หรือวันที่ไม่ถูกต้อง" });
    const entries = q("SELECT * FROM line_stop WHERE line=? AND day=? ORDER BY t_start", L.code, day);
    const ms = machineStops(L, day);
    const matched = rekey(entries, ms.stops) + autoMatch(entries, ms.stops);
    if (matched) broadcast();
    // scan = ปิดงานใบนี้ต้องสแกน QR ที่เครื่อง (27 พ.ย. 2026 — ปุ่ม ✅ ซ่อมเสร็จ ในหน้าต่างของหน้า Line Stop เปิดกล้องเองก่อนบันทึก)
    // หัวหน้า/ENG/ผู้ดูแลของพื้นที่ปิดแทนได้ไม่ต้องสแกน (scanOK) — บอกหน้าเว็บด้วย ไม่งั้นกด ซ่อมเสร็จ แล้วกล้องเด้งทั้งที่ไม่ต้องสแกน (28 พ.ย. 2026)
    const byp = !!(deps.scanBypass && deps.scanBypass(reqUser(req), L.zone));
    if (L.robot) entries.forEach((e) => { e.scan = scanNeed(L, e.machine) && !byp; });
    res.json({ ok: true, line: L.code, day, stops: freeStops(ms.stops, entries), entries, lastTs: ms.lastTs || "", note: ms.note || "", live: !!ms.live, matched,
      ongoing: ms.ongoing || null, now: nowLocal(),   // กำลังหยุดอยู่ (real time · 26 พ.ย. 2026) — now ให้หน้าเว็บเดินนาฬิกาตามเวลา server
      noMachine: !L.src && !(SERIAL_OF[L.code] && day >= SERIAL_SINCE), planOpen: planOpenAt(L.code, day) });
  });
  /* Plan Stop ที่ยังไม่ใส่เวลาจบ และยังไม่มี Plan Start ตามมา ณ ท้ายวันกะนั้น = ไลน์หยุดตามแผนอยู่ — หน้าเว็บขึ้นแถบ + ปุ่ม Plan Start
   * ย้อนดูไม่เกิน CARRY_DAYS · จบเมื่อไรใช้กติกาเดียวกับ OEE (oee_board.js planEnd):
   * ไลน์กลับมาผลิตจริงโดยไม่กด Plan Start = OEE ตัดเองแล้ว -> แถบบอก "กลับมาผลิตแล้ว" (resumed) เฉพาะถึงวันที่กลับมา ไม่เตือนค้างทุกวัน */
  function planOpenAt(line, day) {
    const end = shiftTs(addDay(day, 1), "07:00");
    const st = db.prepare(`SELECT id, day, t_start, m_start, issue, by_name FROM line_stop WHERE line=? AND loss='PLANSTOP' AND t_end='' AND src!='import'
      AND day BETWEEN ? AND ? AND t_start < ? ORDER BY t_start DESC LIMIT 1`).get(line, addDay(day, -CARRY_DAYS), day, end);
    if (!st) return null;
    const go = db.prepare("SELECT id FROM line_stop WHERE line=? AND loss='PLANSTART' AND t_start > ? AND t_start < ? LIMIT 1").get(line, st.t_start, end);
    if (go) return null;
    const p = { id: st.id, day: st.day, start: st.m_start || st.t_start, issue: st.issue, by: st.by_name };
    let pe = null;
    try { const ob = require("./oee_board.js"); pe = ob.planEnd ? ob.planEnd(line, p.start) : null; } catch { /* อ่านข้อมูลเครื่องไม่ได้ = เตือนแบบเดิม */ }
    if (pe && pe.why === "cap") return null;                               // เลยกำหนดลากแล้ว OEE เลิกนับเป็นหยุดตามแผน
    if (pe && pe.why === "run") return pe.endDay < day ? null : { ...p, resumed: pe.endTs };
    return p;
  }

  app.post("/api/linestop/entry", (req, res) => {
    const b = req.body || {};
    const L = lineOf(String(b.line || ""));
    if (L && L.robot) return saveRobot(L, b, req, res);
    const day = String(b.day || "");
    const loss = lossOf(String(b.loss || ""));
    const u = acctOf(req);
    const name = String((u && signName(u)) || b.name || "").trim().slice(0, NAME_MAX);
    if (!L || !isDay(day)) return res.status(400).json({ ok: false, error: "ไลน์หรือวันที่ไม่ถูกต้อง" });
    if (!loss) return res.status(400).json({ ok: false, error: "เลือกประเภทการหยุดก่อน" });
    if (!name) return res.status(400).json({ ok: false, error: "ใส่ชื่อผู้บันทึกก่อน" });
    const gapKey = String(b.gapKey || "");
    const issue = String(b.issue || "").trim().slice(0, TEXT_MAX);
    const qty = Math.max(0, Math.round(+b.qty || 0));
    const mark = !!loss.mark;                              // Plan Start — มีแค่เวลาเริ่ม ทั้งไลน์ สาเหตุไม่บังคับ
    if (loss.code === "QUALITY" && !qty) return res.status(400).json({ ok: false, error: "ของเสียต้องใส่จำนวนชิ้น" });
    if (loss.code !== "QUALITY" && !mark && !issue) return res.status(400).json({ ok: false, error: "ใส่สาเหตุด้วย (แตะเลือกจากที่เคยใส่ได้)" });
    if (mark && (gapKey || (b.id && (db.prepare("SELECT gap_key FROM line_stop WHERE id=?").get(+b.id) || {}).gap_key)))
      return res.status(400).json({ ok: false, error: "Plan Start ไม่ใช่การหยุด — ใช้กับรายการที่ผูกกับเครื่องหยุดไม่ได้ กด ＋ บันทึกเองแล้วเลือก Plan Start" });
    let t0 = "", t1 = "", ms = "", me = "", mst = "", ck = "";
    // เครื่องที่หยุดก่อนจริง (Production เลือก) — เครื่องในกลุ่มหยุดเดียวกัน หรือ Process ก่อนหน้า/ถัดไปของเครื่องแรกตาม log
    //   เลือกเครื่องแรกตาม log = '' · ก่อนหน้า/ถัดไปที่ไม่ได้หยุดในกลุ่ม (ไม่มีช่วงหยุดใน log) = "STATION||"
    const pickCause = (st) => {
      const want = String(b.causeKey || "");
      if (!want || !st || want === st.key) return null;
      const m = (st.members || []).find((x) => x.key === want);
      if (m) return m;
      const [ws, , wg] = want.split("|");
      return wg === "" && nbOf(L, st.station).includes(ws) ? { key: `${ws}||`, station: ws } : null;
    };
    if (gapKey) {
      // ผูกกับช่วงหยุดของเครื่อง — เวลาเอาจากเครื่อง ตรวจว่าช่วงนั้นมีจริงในวันนั้น
      const st = machineStops(L, day).stops.find((s) => s.key === gapKey);
      if (!st) return res.status(409).json({ ok: false, error: "ไม่พบช่วงหยุดนี้ในข้อมูลเครื่องแล้ว — โหลดหน้าใหม่" });
      const cm = pickCause(st);
      t0 = st.start; t1 = st.end; ms = st.start; me = st.end; mst = cm ? cm.station : st.station; ck = cm ? cm.key : "";
      const dup = db.prepare("SELECT id FROM line_stop WHERE gap_key=? AND id!=?").get(gapKey, +b.id || 0);
      if (dup) return res.status(409).json({ ok: false, error: "ช่วงหยุดนี้มีคนใส่สาเหตุไปแล้ว — โหลดหน้าใหม่" });
    } else if (!(b.id && (db.prepare("SELECT gap_key FROM line_stop WHERE id=?").get(+b.id) || {}).gap_key)) {
      // ใบที่ผูกกับเครื่องแล้ว แก้โดยไม่ส่ง gapKey = คงเวลาเดิมจากเครื่อง ไม่ต้องส่งเวลามา (เดิมโดนตีกลับ "ใส่เวลาเริ่มหยุด")
      if (!isHm(b.start)) return res.status(400).json({ ok: false, error: "ใส่เวลาเริ่มหยุด" });
      t0 = shiftTs(day, b.start);
      // เครื่องที่ Production เลือก (ใบเพิ่มเอง) — ต้องเป็นเครื่องของไลน์นี้ หรือ "*" = ทั้งไลน์
      const mcs = lineMachines(L);   // + เครื่องที่เพิ่มจากหน้านี้ (25 พ.ย. 2026)
      // ไม่ส่ง machine มาเลย = หน้าเว็บรุ่นเก่าที่เปิดค้างอยู่ (ยังไม่มีช่องเลือก) — ปล่อยผ่านแบบไม่มีเครื่อง ไม่งั้นบันทึกไม่ได้จนกว่าจะโหลดหน้าใหม่
      if (mark) mst = "ทั้งไลน์";
      else if (mcs.length && b.machine !== undefined) {
        const want = String(b.machine || "");
        const pm = mcs.find((m) => m.code === want);
        if (!pm && want !== "*") return res.status(400).json({ ok: false, error: "เลือกเครื่องที่หยุดก่อน" });
        mst = pm ? pm.name : "ทั้งไลน์";
      }
      if (b.end && !mark) {
        if (!isHm(b.end)) return res.status(400).json({ ok: false, error: "เวลาจบไม่ถูกต้อง" });
        t1 = shiftTs(day, b.end);
        if (tsMs(t1) < tsMs(t0)) return res.status(400).json({ ok: false, error: "เวลาจบอยู่ก่อนเวลาเริ่ม" });
      }
    }
    if (b.id) {
      const old = db.prepare("SELECT * FROM line_stop WHERE id=?").get(+b.id);
      if (!old) return res.status(404).json({ ok: false, error: "ไม่พบรายการนี้" });
      if (b.baseUpd && old.upd !== b.baseUpd) return res.status(409).json({ ok: false, conflict: 1, error: `${old.by_name || "มีคน"} แก้รายการนี้ไปก่อนแล้ว — โหลดหน้าใหม่` });
      // แก้ใบที่ผูกไว้แล้วแต่ไม่ได้ส่ง gapKey มา = คงการผูกเดิม (แก้แค่สาเหตุ)
      const keep = !gapKey && old.gap_key;
      const row = keep ? { gap_key: old.gap_key, t_start: old.t_start, t_end: old.t_end, m_start: old.m_start, m_end: old.m_end, m_station: old.m_station, cause_key: old.cause_key || "" }
                       : { gap_key: gapKey, t_start: t0, t_end: t1, m_start: ms, m_end: me, m_station: mst, cause_key: ck };
      if (keep && b.causeKey !== undefined) {
        // แก้แค่ "เครื่องที่หยุดก่อน" ของใบที่ผูกไว้แล้ว — ข้อมูลเครื่องหายไปแล้ว (หาไม่เจอ) = คงของเดิม
        const st = machineStops(L, day).stops.find((s) => s.key === old.gap_key);
        if (st) { const cm = pickCause(st); row.cause_key = cm ? cm.key : ""; row.m_station = cm ? cm.station : st.station; }
      }
      const oldRk = old.cause_key || old.gap_key;
      if (oldRk && oldRk !== (row.cause_key || row.gap_key)) dropReason(oldRk);
      db.prepare(`UPDATE line_stop SET t_start=?, t_end=?, loss=?, issue=?, qty=?, gap_key=?, m_start=?, m_end=?, m_station=?, cause_key=?,
        by_name=?, upd=datetime('now','localtime') WHERE id=?`)
        .run(row.t_start, row.t_end, loss.code, issue, qty, row.gap_key, row.m_start, row.m_end, row.m_station, row.cause_key, name, old.id);
      setReason({ gap_key: row.gap_key, cause_key: row.cause_key, loss: loss.code, issue, by_name: name });
    } else {
      db.prepare(`INSERT INTO line_stop (line,day,t_start,t_end,loss,issue,qty,gap_key,m_start,m_end,m_station,cause_key,src,by_name)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'web',?)`).run(L.code, day, t0, t1, loss.code, issue, qty, gapKey, ms, me, mst, ck, name);
      setReason({ gap_key: gapKey, cause_key: ck, loss: loss.code, issue, by_name: name });
    }
    broadcast();
    res.json({ ok: true });
  });

  app.post("/api/linestop/entry/:id/delete", (req, res) => {
    const old = db.prepare("SELECT * FROM line_stop WHERE id=?").get(+req.params.id);
    if (!old) return res.status(404).json({ ok: false, error: "ไม่พบรายการนี้" });
    // ประวัติที่นำเข้าจากชีตเดิม ลบได้เฉพาะผู้ดูแล — กันกดพลาดแล้วประวัติหาย
    if (old.src === "import" && !isAdmin(reqUser(req))) return res.status(403).json({ ok: false, error: "ประวัติที่นำเข้าจากชีตเดิม ลบได้เฉพาะผู้ดูแลระบบ" });
    const DL = lineOf(old.line);
    if (!canDel(acctOf(req), DL)) return res.status(403).json({ ok: false, error: DL && DL.prodDel
      ? "ลบได้เฉพาะหัวหน้า / ENG ขึ้นไป หรือ Production SENIOR ขึ้นไป ของพื้นที่นี้" : "ลบได้เฉพาะหัวหน้า / ENG ขึ้นไป ของพื้นที่นี้" });
    // คนลบต้องบอกชื่อ (ล็อกอินอยู่ = ชื่อบัญชี) — จดลง line_stop_del พร้อมแถวเดิม
    const du = acctOf(req);
    const who =String((du && signName(du)) || (req.body || {}).name || "").trim().slice(0, NAME_MAX);
    if (!who) return res.status(400).json({ ok: false, error: "ใส่ชื่อผู้ลบก่อน (ช่องชื่อผู้บันทึก)" });
    const ip = String(req.headers["x-forwarded-for"] || (req.socket && req.socket.remoteAddress) || "").replace(/^::ffff:/, "").slice(0, 60);
    db.prepare("INSERT INTO line_stop_del (stop_id, by_name, ip, row) VALUES (?,?,?,?)").run(old.id, who, ip, JSON.stringify(old));
    console.log(`[linestop] ${who} (${ip}) ลบรายการ #${old.id} ${old.day} ${old.line} ${old.loss}`);
    dropReason(old.cause_key || old.gap_key);
    db.prepare("DELETE FROM line_stop WHERE id=?").run(old.id);
    broadcast();
    res.json({ ok: true });
  });

  /* Export เป็น CSV หน้าตาเดียวกับชีต "Daily OEE Loss IEE - Loss" — วางต่อท้ายชีตเดิม ชีตสรุป (Summary) คำนวณต่อได้
   * คอลัมน์: สัปดาห์(ISO) · Date · Line · Start · End · Total(hr) · Q'ty · Loss Type · Issue · ลำดับในวัน+ประเภท · เดือน
   * เวลา: ถ้าผูกกับเครื่องแล้ว ใช้เวลาจากเครื่อง (แม่นกว่าที่พิมพ์) */
  app.get("/api/linestop/export", async (req, res) => {
    const from = String(req.query.from || ""), to = String(req.query.to || "");
    if (!isDay(from) || !isDay(to)) return res.status(400).json({ ok: false, error: "เลือกช่วงวันที่ก่อน" });
    const lineCode = String(req.query.line || "");
    const zone = String(req.query.zone || "AUTOMATION").toUpperCase();
    // ใบ Robot Soldering ออกเป็นหน้าตาใบ DOWNTIME RECORD ของมันเอง (ไม่ใช่ชีต OEE Loss)
    const RL = linesOfZone(zone).find((l) => l.robot);
    if (RL) return exportRobot(RL, req, res, from, to);
    /* "ทุกไลน์" = ทุกไลน์ของพื้นที่นี้เท่านั้น — ตั้งแต่มีใบ Robot Soldering ในตารางเดียวกัน (2 ต.ค. 2026)
     * ไม่กรองแล้วแถวของ ROBOT SOLDERING จะหลุดเข้าชีต OEE Loss ของ AUTOMATION */
    const codes = lineOf(lineCode) ? [lineCode] : linesOfZone(zone).map((l) => l.code);
    // Plan Start ไม่ใช่ Loss — ชีตเดิมไม่มีประเภทนี้ ไม่เอาออก
    let rows = q(`SELECT * FROM line_stop WHERE day BETWEEN ? AND ? AND line IN (${codes.map(() => "?").join(",")}) AND loss != 'PLANSTART' ORDER BY day, t_start`,
      from, to, ...codes);
    /* ใส่แล้ว / ยังไม่ใส่ (8 ต.ค. 2026 — หน้างาน: "เวลา Export เอาตัวที่ใส่ข้อมูลและไม่ใส่ได้ไหม")
     * rows = filled (เดิม: เฉพาะที่บันทึกแล้ว) · all (รวมช่วงหยุดจากเครื่องที่ยังไม่มีใครใส่สาเหตุ) · empty (เฉพาะที่ยังไม่ใส่)
     * "ยังไม่ใส่" = กติกาเดียวกับหน้าเว็บ (buildRows/stateOf): ช่วงหยุดของเครื่องแรกที่ไม่มีใบผูก gap_key และยาว ≥ ขั้นต่ำของไลน์
     * ขั้นต่ำส่งมาจากหน้าเว็บ (mins=A2:2,EOL3:5 — ค่าที่ผู้ใช้ตั้งไว้ในหน้านั้น) ไม่ส่ง = ค่าเริ่มต้นของไลน์ */
    const mode = ["all", "empty"].includes(req.query.rows) ? req.query.rows : "filled";
    const todo = [];
    if (mode !== "filled") {
      const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
      if (days > 93) return res.status(400).json({ ok: false, error: "แบบรวมที่ยังไม่ใส่ เลือกได้ไม่เกิน 3 เดือนต่อครั้ง (ต้องอ่านข้อมูลเครื่องทีละวัน)" });
      const mins = {};
      String(req.query.mins || "").split(",").forEach((p) => { const [k, v] = p.split(":"); if (k && isFinite(+v)) mins[k] = +v; });
      try { for (const code of codes) {
        const L = lineOf(code);
        if (!L || (!L.src && !SERIAL_OF[code])) continue;
        const minSec = (mins[code] ?? MIN_DEFAULT_LINE[code] ?? 0) * 60;
        for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) {
          const day = new Date(t).toISOString().slice(0, 10);
          const st = machineStops(L, day, { refresh: false }).stops;
          // อ่าน DB เครื่องเป็นแบบ sync (~100–200 ms ต่อไลน์-วัน · ทั้งเดือนทุกไลน์ ~20 วิ) — คืนคิวให้คำขออื่นทุกรอบ
          //   ไม่งั้นทั้ง server ค้างทุกคนระหว่าง Export (วัดจริงใน sandbox 8 ต.ค. 2026)
          await new Promise((r) => setImmediate(r));
          if (!st.length) continue;
          const ents = rows.filter((r) => r.line === code && r.day === day);
          rekey(ents, st);                                     // ใบที่ผูกกับช่วงที่กลายเป็นหยุดตาม -> ย้ายไปเครื่องแรกของกลุ่ม
          autoMatch(ents, st);                                 // ใบที่ยังไม่ผูก (ยังไม่มีใครเปิดวันนั้น) ผูกก่อน ไม่งั้นนับซ้ำ
          const used = new Set(ents.map((e) => e.gap_key).filter(Boolean));
          freeStops(st, ents).filter((x) => !used.has(x.key) && (+x.sec || 0) >= minSec)
            .forEach((x) => todo.push({ todo: 1, line: code, day, m_start: x.start, m_end: x.end, t_start: x.start, loss: "", issue: "", qty: "", m_station: x.station }));
        }
      } } catch (e) { return res.status(500).json({ ok: false, error: "อ่านข้อมูลเครื่องไม่ได้: " + (e.message || e) }); }   // async route — ไม่จับเอง = promise ลอย คำขอค้าง
    }
    if (mode === "empty") rows = todo;
    else if (mode === "all") rows = rows.concat(todo).sort((a, b) => (a.day + (a.m_start || a.t_start)).localeCompare(b.day + (b.m_start || b.t_start)));
    const nth = {};
    const ext = mode !== "filled";                             // คอลัมน์ท้าย "สถานะ" + "เครื่องที่หยุด" — ต่อท้ายชีต ไม่แทรกกลาง (วางชีตเดิมได้เหมือนเดิม)
    const out = [",Date,Line,Start Time,End Time,Total Time,Q'ty,Loss Type,Issue,,"+(ext?",สถานะ,เครื่องที่หยุด (จาก log)":""), ",,,hr,hr,hr,pcs,,,,"+(ext?",,":"")];
    rows.forEach((r) => {
      /* ยังไม่ใส่สาเหตุ = Loss Type "Unknow" (8 ต.ค. 2026 หน้างาน: "export ออกมาทั้งหมด ถ้าไม่มีกรอกอะไรให้ข้อมูลตัวนั้น Unknow
       * ที่มันขึ้นว่ายังไม่ใส่สาเหตุ") · นับเวลาเข้า Unknow ในชีตสรุปได้เลย · คอลัมน์ "สถานะ" ท้ายแถวยังบอกว่ายังไม่ใส่ */
      const L = lineOf(r.line) || { sheet: r.line }, lo = r.todo ? lossOf("UNKNOWN") : (lossOf(r.loss) || { sheet: r.loss });
      const a = r.m_start || r.t_start, b = r.m_end || r.t_end;
      const hrs = a && b && r.loss !== "QUALITY" ? ((tsMs(b) - tsMs(a)) / 3600e3).toFixed(2) : "";
      const k = r.day + "|" + lo.sheet; nth[k] = (nth[k] || 0) + 1;
      const cells = [isoWeek(r.day), sheetDate(r.day), L.sheet, sheetTime(a), r.loss === "QUALITY" ? "" : sheetTime(b), hrs,
        r.qty || "", lo.sheet, r.issue, nth[k], +r.day.slice(5, 7)];
      if (ext) cells.push(r.todo ? "ยังไม่ใส่สาเหตุ" : "ใส่แล้ว", r.m_station || "");
      out.push(cells.map(csvCell).join(","));
    });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    const tag = mode === "all" ? " (รวมที่ยังไม่ใส่)" : mode === "empty" ? " (ยังไม่ใส่สาเหตุ)" : "";
    res.setHeader("Content-Disposition", `attachment; filename="Line Stop ${from} - ${to}.csv"; filename*=UTF-8''${encodeURIComponent(`Line Stop ${from} - ${to}${tag}.csv`)}`);
    res.send("﻿" + out.join("\r\n") + "\r\n");   // BOM — Excel/Google Sheets อ่านภาษาไทยถูก
  });

  /* Export ใบ Robot Soldering — คอลัมน์ตามกระดาษ "AUTO SOLDERING ROBOT MACHINE DOWNTIME RECORD"
   * For operator: วันที่ · ผู้แจ้ง · Model · เวลาแจ้ง · ปัญหาที่พบ | For technician: Start repair · การแก้ปัญหา · End repair ·
   * จำนวนที่ใช้งาน (Iron short) · Technician  + เครื่อง และเวลาหยุดรวม (นาที) ไว้หน้า/ท้าย */
  function exportRobot(L, req, res, from, to) {   // L = ไลน์แบบใบแจ้ง (RS / SIS) · SIS ไม่มีคอลัมน์ Iron short
    const mc = String(req.query.line || "");
    const names = {};
    zoneMachines(L.zone).forEach((m) => { names[m.code] = m.name; });
    const rows = q(`SELECT * FROM line_stop WHERE line=? AND day BETWEEN ? AND ?${mc ? " AND machine=?" : ""} ORDER BY machine, day, t_start`,
      ...(mc ? [L.code, from, to, mc] : [L.code, from, to]));
    const hm = (ts) => (ts ? String(ts).slice(11, 16) : "");
    const out = ["Machine,Date,ผู้แจ้ง (Operator),Model,เวลาแจ้ง,ปัญหาที่พบ (Problems encountered),Start repair,การแก้ปัญหา (Problem-solving),End repair," + (L.iron ? "จำนวนที่ใช้งาน (Iron short)," : "") + "Technician,เลขพนักงานช่าง,หยุดรวม (นาที)"];
    rows.forEach((r) => {
      const min = r.fix_end ? Math.round((tsMs(r.fix_end) - tsMs(r.t_start)) / 60000) : "";
      out.push([names[r.machine] || r.machine, sheetDate(r.day), r.by_name, r.model, hm(r.t_start), r.issue, hm(r.fix_start), r.fix,
        hm(r.fix_end), ...(L.iron ? [r.iron || ""] : []), r.tech_name, r.tech_no, min].map(csvCell).join(","));
    });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    const fname = `${L.code === "RS" ? "Robot Soldering" : L.name} Downtime ${from} - ${to}.csv`;   // RS ชื่อไฟล์เดิม
    res.setHeader("Content-Disposition", `attachment; filename="${fname}"`);
    res.send("﻿" + out.join("\r\n") + "\r\n");
  }
  // pendingAlerts = รายการรอช่างรับงานของพื้นที่ — setup_req.js ส่งต่อให้บอร์ด ESP32 ร้อง (24 พ.ย. 2026)
  const pendingAlerts = (zone) => { try { const a = alertsOf(zone); return a ? a.wait : []; } catch { return []; } };
  // noLoginLine = ไลน์ที่ไม่ล็อกอินบันทึกได้ — ด่านกลางใน server.js ถาม (24 พ.ย. 2026)
  //   edit = แก้ใบเดิม: ไลน์ Production+ช่าง (robot · SIS) ไม่ได้ (saveRobot กันอีกชั้น) · ไลน์ AUTOMATION ได้ (26 พ.ย. 2026)
  const noLoginLine = (code, edit) => { const L = lineOf(String(code || "")); return !!(L && L.noLogin && (!edit || !L.robot)); };
  /* หน้ารวมทุกพื้นที่ /hub (25 พ.ย. 2026 · hub_board.js) — อ่านอย่างเดียว
   * open = ใบแจ้งเครื่องหยุดของไลน์แบบ Production+ช่าง (SIS · ROBOT SOLDERING) ที่ช่างยังไม่ปิดงาน (ไม่เกิน ALERT_DAYS วัน)
   * today = ทุกใบของวันกะนี้ทุกไลน์ (ใบที่คนกรอก + Change Over จากใบ Setup) — นับต่อพื้นที่ / รายการล่าสุด */
  function hubStops() {
    const now = new Date(Date.now() - SHIFT_H * 3600e3);
    const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const zoneOfL = (code) => { const L = lineOf(code); return L && L.zone ? L.zone : "AUTOMATION"; };
    const names = {};
    ALL_LINES.filter((L) => L.robot).forEach((L) => { zoneMachines(L.zone).forEach((m) => { names[m.code] = m.name; }); extraMcs(L.code, true).forEach((m) => { names[m.code] = m.name; }); });
    const rl = ALL_LINES.filter((L) => L.robot).map((L) => L.code);
    const open = q(`SELECT id, line, day, machine, issue, by_name, t_start, tech_no, tech_name, fix_start FROM line_stop
      WHERE src='web' AND fix_end='' AND line IN (${rl.map(() => "?").join(",")}) AND day >= date('now','localtime','-${ALERT_DAYS} day') ORDER BY t_start`, ...rl)
      .map((r) => ({ id: r.id, day: r.day, zone: zoneOfL(r.line), line: r.line, lineName: (lineOf(r.line) || {}).name || r.line, machine: r.machine,
        name: names[r.machine] || r.machine, issue: r.issue, by: r.by_name, at: r.t_start, tech: r.tech_name, fixStart: r.fix_start,
        state: r.tech_no ? "fix" : "wait", alert: !!(lineOf(r.line) || {}).alert }));
    const today = q(`SELECT id, line, machine, m_station, loss, issue, by_name, src, t_start, t_end, m_start, m_end, tech_name, tech_no, fix_end
      FROM line_stop WHERE day=? AND src IN ('web','setup') AND loss != 'PLANSTART' ORDER BY t_start DESC LIMIT 400`, day)
      .map((r) => {
        const L = lineOf(r.line) || {}, s = r.m_start || r.t_start, e = r.m_end || r.t_end;
        const lo = lossOf(r.loss) || {};
        return { id: r.id, zone: zoneOfL(r.line), line: r.line, lineName: L.name || r.line, robot: !!L.robot,
          name: L.robot ? names[r.machine] || r.machine : r.m_station || "", loss: r.loss, lossTh: lo.th || r.loss, lossIc: lo.ic || "",
          issue: r.issue, by: r.by_name, src: r.src, start: s, end: e || "", min: s && e ? Math.max(0, Math.round((tsMs(e) - tsMs(s)) / 60000)) : null,
          tech: r.tech_name, state: L.robot ? (!r.tech_no ? "wait" : !r.fix_end ? "fix" : "done") : e ? "done" : "open" };
      });
    return { day, open, today, zones: Object.keys(ZONE_LINES) };
  }
  /* Dashboard รวมทุกพื้นที่ (27 พ.ย. 2026 · hub_board.js /api/hub/dash) — ใบหยุดที่คนกรอก (src web) ทุกไลน์ในช่วงวันกะ · อ่านอย่างเดียว
   * ไลน์ robot (แจ้ง → ช่างรับ → ซ่อมเสร็จ): หยุด = แจ้ง → ซ่อมเสร็จ · รอช่าง = แจ้ง → รับงาน · ซ่อม = รับงาน → เสร็จ
   * ไลน์ AUTOMATION (ใส่สาเหตุให้ช่วงหยุดของเครื่อง): หยุด = ช่วงหยุดของเครื่อง (m_start → m_end) ถ้ามี ไม่งั้นเวลาที่กรอก · ไม่มีรอช่าง/ซ่อม */
  function hubDashRows(from, to) {
    const names = {};
    ALL_LINES.filter((L) => L.robot).forEach((L) => { zoneMachines(L.zone).forEach((m) => { names[m.code] = m.name; }); extraMcs(L.code, true).forEach((m) => { names[m.code] = m.name; }); });
    const mn = (a, b) => (a && b ? Math.max(0, (tsMs(b) - tsMs(a)) / 60000) : null);
    return q(`SELECT line, day, machine, m_station, issue, t_start, t_end, m_start, m_end, tech_name, fix_start, fix_end FROM line_stop
      WHERE day BETWEEN ? AND ? AND src='web' AND loss != 'PLANSTART'`, from, to).map((r) => {
      const L = lineOf(r.line) || {}, s = r.m_start || r.t_start, e = L.robot ? r.fix_end : (r.m_end || r.t_end);
      return { zone: L.zone || "AUTOMATION", day: r.day, mc: L.robot ? names[r.machine] || r.machine : r.m_station || L.name || r.line,
        issue: r.issue || "", tech: r.tech_name || "", down: mn(s, e), wait: L.robot ? mn(r.t_start, r.fix_start) : null,
        rep: L.robot ? mn(r.fix_start, r.fix_end) : null, open: !e };
    });
  }
  return { changeOver, changeOverRedo, pendingAlerts, noLoginLine, hubStops, hubDashRows };   // server.js ส่งต่อให้ setup_req.js เรียกตอนช่าง Setup เสร็จ / ผู้ดูแลแก้เวลา
};
module.exports.firstStops = firstStops;   // ให้สคริปต์ทดสอบเรียกได้
module.exports.LINES = LINES;             // หน้า OEE Dashboard (oee_board.js) ใช้ไลน์ชุดเดียวกัน
module.exports.LOSS = LOSS;
