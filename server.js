/**
 * Daily Check Machine - Checklist Edition
 * Backend: Node.js + Express + SQLite (node:sqlite, fallback JSON)
 * Realtime: Server-Sent Events (edits + presence appear instantly)
 *
 * Each "record" = one machine checked on one day, with per-item OK/NG results.
 */

// ซ่อน warning "SQLite is experimental" ให้หน้าจอสะอาด
const _emitWarning = process.emitWarning;
process.emitWarning = (w, ...a) => { if (String(w).includes("SQLite is an experimental")) return; return _emitWarning.call(process, w, ...a); };

const express = require("express");
const ExcelJS = require("exceljs");
const path = require("path");
const os = require("os");
const fs = require("fs");
const fsp = fs.promises;   // ใช้ในเส้นทาง Export — เขียนไฟล์ลงแชร์แบบไม่บล็อก event loop
const { execFile } = require("child_process");
const zlib = require("zlib");
const https = require("https");
let nodemailer = null;
try { nodemailer = require("nodemailer"); } catch {}
/* catch ที่ "ตั้งใจให้ผ่าน" แต่ไม่ควรเงียบ (30 ก.ย. 2026) — เดิมเป็น catch {} ว่าง 71 จุด
 * ส่วนใหญ่ถูกแล้วที่เงียบ (ลบไฟล์ชั่วคราว, SSE ส่งไม่ถึงแท็บที่ปิดไป) แต่บางจุดทำข้อมูลหายแบบไม่มีใครรู้
 * เช่น ค่าตั้งเมลใน kv อ่านไม่ออก = ได้ {} แล้ว save() รอบถัดไปเขียน {} ทับของจริง · รูปที่ช่างถ่ายเขียนลงดิสก์ไม่ได้ = รูปหายเงียบ
 * จุดพวกนั้นเรียกตัวนี้แทน — พิมพ์ลง server.out.log สูงสุดครั้งละ 1 บรรทัดต่อ tag ต่อ 10 นาที (กัน log ท่วม) */
const _swallowAt = new Map();
function logSwallow(tag, e) {
  const now = Date.now();
  if (now - (_swallowAt.get(tag) || 0) < 10 * 60 * 1000) return;
  _swallowAt.set(tag, now);
  console.error(`[ข้ามข้อผิดพลาด] ${tag}: ${(e && e.message) || e}`);
}

/* ---------- รหัสแอดมิน ----------
 * เก็บไว้ในไฟล์ config.local.json (ไฟล์นี้ไม่ต้องส่งให้ใคร ไม่ต้องแนบไปกับ zip)
 * ถ้ายังไม่มีไฟล์ ระบบจะสร้างให้เองด้วยรหัสเริ่มต้น admin1234
 * เปลี่ยนรหัสได้จากหน้าเว็บ: อื่นๆ -> เปลี่ยนรหัสแอดมิน  */
const CONFIG_FILE = path.join(__dirname, "config.local.json");
const DEFAULT_ADMIN_PW = "admin1234";
let appConfig = { adminPassword: DEFAULT_ADMIN_PW };
function loadConfig() {
  try {
    const j = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    if (j && typeof j.adminPassword === "string" && j.adminPassword) appConfig = { ...appConfig, ...j };
  } catch {
    try {
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(appConfig, null, 2), "utf8");
      console.log("[config] สร้าง config.local.json (รหัสแอดมินเริ่มต้น: " + DEFAULT_ADMIN_PW + ") — เปลี่ยนรหัสได้ที่หน้า อื่นๆ");
    } catch (e) { console.error("[config] เขียนไฟล์ไม่ได้:", e.message); }
  }
}
function saveConfig() { fs.writeFileSync(CONFIG_FILE, JSON.stringify(appConfig, null, 2), "utf8"); }
loadConfig();
/* กุญแจเข้ารหัสค่าลับใน DB (รหัสเครื่อง · โทเคน QR · รหัสเมล) — ดู secrets.js (30 ก.ย. 2026)
 * ⚠ ต้องเก็บกลับเข้า appConfig ด้วย ไม่งั้น saveConfig() ตอนเปลี่ยนรหัสแอดมินเขียนไฟล์ทับจนกุญแจหาย */
const secrets = require("./secrets");
appConfig.secretKey = secrets.initKey(CONFIG_FILE);
/* กุญแจของบอร์ด ESP32 ปุ่มสถานะช่าง (16 ต.ค. 2026 — esp32/README.md) — สร้างเองครั้งแรก เก็บคู่ secretKey
 * ⚠ ต้องตั้งหลัง secretKey ไม่งั้น saveConfig() เขียนไฟล์ทับจนกุญแจถอดรหัสหาย · ห้ามพิมพ์ค่านี้ลง log */
if (!appConfig.setupDeviceKey) {
  appConfig.setupDeviceKey = require("crypto").randomBytes(18).toString("hex");
  try { saveConfig(); } catch (e) { console.error("[config] บันทึกกุญแจบอร์ด ESP32 ไม่ได้:", e.message); }
}
// ใช้แทนการเทียบรหัสตรงๆ ทุกที่ในไฟล์นี้
const adminPwOK = (pw) => String(pw || "") === String(appConfig.adminPassword || DEFAULT_ADMIN_PW);
const UPLOAD_DIR = path.join(__dirname, "uploads");
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Original-form templates (.xlsx converted from the factory .xls forms)
const TEMPLATE_DIR = path.join(__dirname, "templates");
// Template ฟอร์ม PM ของโรงงาน — วางไฟล์ "01. PM machine automation line - Update <ปี>.xlsx"
// ไว้ในโฟลเดอร์ templates_low (โฟลเดอร์เดียวกับ template ของ Daily)
const PM_TEMPLATE_DIRS = [
  path.join(__dirname, "templates_low"),
  path.join(__dirname, "templates_xls"),
  path.join(__dirname, "templates"),
];
const { buildPmBook, verifyPmMap, PM_XLS_MAP, PM_BOOKS,
  derivePmMap, diffPmMap, loadPmMapFile, savePmMapFile, PM_MAP_FILE, findTemplate, keepOnlySheet, resolveSheetFiles } = require("./pm_book");
// ใบตรวจเช็ค PROBE PIN ประจำวัน (F-EN-004) ต่อท้ายใบ Daily — ข้อ P1…P6.4 + Export แยกไฟล์ (16 ต.ค. 2026)
const probeForm = require("./probe_form");
// อ่านโครงใบเช็ค Daily จากผลตรวจของ xls_detect_excel.ps1 (คู่กับ derivePmMap ฝั่ง PM)
const { deriveXlsSheets, diffXlsSheets, matchTpl, sheetOwners } = require("./xls_form");
/* เครื่อง/ใบเช็ค/ฟอร์มของกลุ่มพื้นที่ ALL MACHINE (ICT / FCT / CUTTING) — อ่านจาก zones/ALLMACHINE/*.json
 * ต้อง require ตรงนี้ ก่อน ZONES ด้านล่าง เพราะ zone.groups ของสามพื้นที่นี้มาจากไฟล์นั้น
 * ยังไม่มีไฟล์ของพื้นที่ไหน = พื้นที่นั้นว่าง (0 เครื่อง) ไม่ใช่เซิร์ฟเวอร์พัง */
const allMachine = require("./zones/ALLMACHINE");
/* แผนที่ฟอร์ม PM ที่อ่านมาจากไฟล์ (templates/pm_map.json) ทับของที่เขียนไว้ในโค้ด
 * ต้องโหลดตรงนี้ ก่อนที่ PM_MACHINES / PM_VAL_SLOTS / PM_YEARLY จะถูกสร้างจาก PM_XLS_MAP
 * ลบไฟล์ทิ้ง = กลับไปใช้แผนที่ในโค้ดเหมือนเดิม */
let pmMapSaved = loadPmMapFile();
if (pmMapSaved) console.log(`[pm-form] ใช้แผนที่จากไฟล์ ${path.basename(PM_MAP_FILE)} (${pmMapSaved.machines} เครื่อง · จาก ${pmMapSaved.template})`);
// OEE ของ Automation 1 (ICT/FCT) — อ่าน log ดิบจากโฟลเดอร์ backup แล้วแคชลง data.db
// ต้อง require ไว้ตรงนี้ (ไม่ใช่ท้ายไฟล์แบบ traceability) เพราะ load() ด้านล่างใช้ค่า DEFAULT_BASE
const auto1 = require("./auto1_logs.js");
const TEMPLATE_MAP = { ICT: "ict", FCT: "fct", LOADCAR: "loadcar", PRINTLBL: "printlbl", HEATSTAKE: "heatstake", DISPENSE: "dispense", DUSTRM: "dustrm", PRESSFIT: "pressfit", ASSYCOV: "assycov", UVCURE: "uvcure", AOIUV: "aoiuv", LEAKAGE: "leakage", OKNGSEP: "okngsep", FLIP: "flip", FLIPICT: "flipict", COMMU: "commu", EOL3: "eol", EOL4: "eol", EOL: "eol", MILLING: "milling", UNLOAD: "unload", RUNIN: "runin" };

const app = express();
// ปกติ 3000 — ตั้ง PORT ได้เผื่ออยากรันตัวทดสอบคู่ไปกับตัวจริง (Dockerfile ก็ตั้ง ENV PORT ไว้)
const PORT = +process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, "data.json");

/* ---------- HTTPS (เปิดให้เมื่อมีใบรับรองเท่านั้น) ----------
 * เว็บทำงานได้ครบทุกอย่างบน http อยู่แล้ว ยกเว้นเรื่องเดียว: **กล้องในแอป**
 * เบราว์เซอร์ยอมให้ getUserMedia เฉพาะ "secure context" = https หรือ localhost เท่านั้น
 * เปิดผ่าน http://10.x.x.x:3000 กล้องจะโดนบล็อกเสมอ ไม่ใช่บั๊กและไม่มีสวิตช์ไหนปลดได้
 * (มือถือยังกดปุ่ม "ถ่ายรูป" ที่เป็น <input capture> ได้ตามปกติ — อันนั้นไม่ต้อง https)
 *
 * มี certs/server.pfx เมื่อไร ตัวนี้จะเปิดพอร์ต 3443 คู่กับ 3000 ให้เอง
 * สร้างไฟล์ด้วย make_cert.bat (ดู docs/https-camera.md) · ไม่มีไฟล์ = ข้ามไป ไม่พัง
 * http เดิมยังอยู่ครบ ลิงก์/QR ที่พิมพ์แจกไปแล้วจึงไม่ต้องทำใหม่ */
const HTTPS_PORT = +process.env.HTTPS_PORT || +appConfig.httpsPort || 3443;
const CERT_PFX = path.join(__dirname, "certs", "server.pfx");
function httpsOptions() {
  try {
    if (!fs.existsSync(CERT_PFX)) return null;
    const pw = fs.readFileSync(CERT_PFX + ".pass", "utf8").trim();
    return { pfx: fs.readFileSync(CERT_PFX), passphrase: pw };
  } catch (e) { console.error("[https] อ่านใบรับรองไม่ได้:", e.message); return null; }
}

// ---------- ZONE (โซนของโรงงาน) ----------
// แต่ละโซนมีเครื่องของตัวเอง และมี Daily Check / PM เป็นของตัวเอง
// ตอนนี้มีแค่ AUTOMATION — โซนอื่น (Assembly, Molding, ...) จะทยอยเพิ่มทีหลัง
//
// วิธีเพิ่มโซนใหม่ (ดู zones/README.md ประกอบ):
//   1. เพิ่ม entry ในอาเรย์นี้ พร้อมชื่อ "กลุ่มไลน์" (groups) ของโซนนั้น
//   2. เพิ่มเครื่องใน MACHINES โดยใส่ group ให้ตรงกับ groups ของโซน
//      → zone ของเครื่องถูกคำนวณให้อัตโนมัติ ไม่ต้องใส่ zone รายเครื่อง
//   3. เพิ่ม checklist ของเครื่องใน CHECKLISTS / PM_CHECKLISTS
/* กลุ่มพื้นที่ "ALL MACHINE" (8 ก.ย. 2026) — หน้าแรกกดเข้าไปแล้วเจอพื้นที่ลูก 3 อัน
 * ไม่ได้เป็น "พื้นที่" ของตัวเอง จึงไม่มีใน ZONES และไม่มีใครสังกัดมันได้
 * (ถ้าทำเป็นพื้นที่จริง มันจะไปโผล่ในช่องติ๊กพื้นที่ของผู้ใช้/สเปร์/เมล ทั้งที่ไม่มีข้อมูลของตัวเอง)
 * ลูกทั้ง 3 เป็นพื้นที่เต็มตัวเหมือน BOSCH ทุกอย่าง — ใช้ระบบ fixture ชุดเดียวกัน */
/* flat (26 พ.ย. 2026 หน้างาน: "เอา ZONE ALL MACHINE ออก เปลี่ยนเป็น ZONE ICT FCT CUTTING มาไว้แทน")
 * = หน้าแรกไม่มีการ์ดกลุ่มแล้ว ICT/FCT/CUTTING เป็นการ์ดพื้นที่ระดับบนเอง (home.html · settings.js)
 * ⚠ ยังเก็บ parent ไว้ — ชื่อกลุ่มเป็นโฟลเดอร์ของ Auto-Export (<ปลายทาง>\ALL MACHINE\ICT\…) กับป้าย QR (ALL_QR/machine/ALL MACHINE/ICT)
 *   ถอด parent = ไฟล์ไปลงโฟลเดอร์ใหม่บนไดรฟ์กลาง คนหาไม่เจอ */
const ALL_MACHINE = { code: "ALLMACHINE", name: "ALL MACHINE", icon: "🏭", color: "#0ea5e9", flat: true };
/* กลุ่ม "AUTOMATION" (30 ก.ย. 2026) — หน้างาน: "ในอนาคตจะมีไลน์ใหม่ของ Automation มา
 * ตอนกดเข้าหน้าหลักให้เป็น AUTOMATION → AUTOMATION 1, AUTOMATION 2 ข้างในก็มีที่ให้เช็คตามปกติ"
 * ท่าเดียวกับ ALL MACHINE: การ์ดกลุ่มบนหน้าแรก กดแล้วเจอพื้นที่ลูก 2 อัน
 * ⚠ AUTOMATION 1 = รหัสพื้นที่ "AUTOMATION" ตัวเดิม (เปลี่ยนแค่ชื่อที่แสดง) — ใบเช็ค/อะไหล่/ผู้ใช้/เมล/Export
 *   ทุกอย่างอ้างรหัสนี้อยู่ เปลี่ยนรหัสเมื่อไรต้องย้ายข้อมูลทั้งระบบ ลิงก์เก่า /?zone=AUTOMATION จึงยังเข้าได้เหมือนเดิม
 * ⚠ ชื่อกลุ่มไลน์ข้างใน AUTOMATION 1 ยังชื่อ "AUTOMATION 1" / "AUTOMATION 2" (ชื่อส่วนของไลน์เดิม) ไม่ได้เปลี่ยน */
const AUTOMATION_LINES = { code: "AUTOLINES", name: "AUTOMATION", icon: "🤖", color: "#3b82f6" };

const ZONES = [
  {
    code: "AUTOMATION",
    name: "AUTOMATION LINE 1",   // 20 ต.ค. 2026 หน้างาน: "AUTOMATION 1 AUTOMATION 2 ---> AUTOMATION LINE 1 AUTOMATION LINE 2"
    nameTh: "AUTOMATION LINE 1",
    parent: AUTOMATION_LINES,
    color: "#3b82f6",
    icon: "🤖",
    flag: "🤖",          // อีโมจิประจำพื้นที่ เด้งอยู่ข้างภาพหน้าแรก (MOJI_MOVE ใน home.html) — ห้ามธงชาติ Windows วาดไม่ได้
    groups: ["AUTOMATION 1", "AUTOMATION 2"],
    // ระบบที่เปิดใช้ในโซนนี้ (หน้าแรกวาดการ์ดตามลิสต์นี้ — รหัสระบบดู SYSTEMS ใน public/home.html)
    // ไม่ใส่ = เปิดทุกระบบ
    // "setup" = ใบขอ Setup ของ Production (setup_req.js) — ฝ่าย PRODUCTION บนหน้าแรกเห็นเฉพาะระบบนี้
    // "linestop" = บันทึกหยุดไลน์ของ Production (line_stop.js · 25 ก.ย. 2026) — แทนชีต Google "Daily OEE Loss"
    systems: ["daily", "spare", "oee", "shift", "revision", "setup", "linestop", "monitor"],   // trace เอาออก 14 ต.ค. 2026 · monitor = ผังไลน์ /monitor (2 พ.ย. 2026)
  },
  /* AUTOMATION 2 — ไลน์ใหม่ที่ยังไม่มา (30 ก.ย. 2026) เตรียมพื้นที่ไว้ก่อน ยังไม่มีเครื่องสักตัว
   * ไลน์มาแล้ว: หัวหน้าสร้างเครื่องเองจากหน้าเว็บ (Daily → อื่นๆ → ➕ สร้างเครื่องใหม่) แล้ว
   * "เริ่มจากรายการของเครื่อง" เลือกเครื่องของ AUTOMATION 1 ได้เลย (`mirror`) — ไลน์นี้เหมือนไลน์ 1 ทุกอย่าง
   * รหัสเครื่องต้องไม่ซ้ำกับไลน์ 1 (ICT/FCT/… มีเจ้าของแล้ว) server ตั้งให้เองถ้าเว้นว่าง
   * systems: เปิดแค่ daily + spare ก่อน — OEE / Traceability / Line stop ผูกกับข้อมูล V7 ของไลน์ 1,
   *   Shift / Revision / Setup เป็นชุดข้อมูลของ AUTOMATION ตอนนี้ เปิดให้ไลน์ 2 จะเห็นของไลน์ 1 ปนมา
   *   ไลน์ 2 มีแหล่งข้อมูลของตัวเองเมื่อไร ค่อยเติมรหัสระบบในลิสต์นี้ */
  {
    code: "AUTOMATION2",
    name: "AUTOMATION LINE 2",
    nameTh: "AUTOMATION LINE 2",
    parent: AUTOMATION_LINES,
    mirror: "AUTOMATION",
    color: "#6366f1",
    icon: "🤖",
    flag: "🤖",
    groups: ["AUTOMATION 2-1", "AUTOMATION 2-2"],   // ส่วนหน้า/ส่วนหลังของไลน์ เหมือนไลน์ 1 (ชื่อห้ามซ้ำกับพื้นที่อื่น)
    systems: ["daily", "spare"],
  },
  {
    code: "SIS",
    name: "SIS",
    nameTh: "SIS",
    color: "#14b8a6",
    icon: "🧩",
    flag: "🧩",
    groups: ["SIS 1"],
    // OEE / Traceability / Shift Meeting / Revision Log ยังเป็นของ AUTOMATION อย่างเดียว
    // (ผูกกับโปรแกรม V7 / ข้อมูลชุดเดียว) โซนนี้เลยไม่เอามา กันสับสนข้อมูล
    // linestop (19 พ.ย. 2026 "line stop อ่ะเอามาเลยเหมือน robot soldering ก่อนเดี๋ยวทำ realtime ทีหลัง") = ใบแจ้งเครื่องหยุด Production + ช่าง ไลน์ "SIS" (SIS_LINES ใน line_stop.js) — สแกน QR เครื่อง SIS แล้วถาม "คุณคือใคร?" แบบ ROBOT SOLDERING
    systems: ["daily", "spare", "linestop"],
    // monitor: 19 พ.ย. 2026 เป็นการ์ด "กำลังออกแบบ" (soon) · 28 พ.ย. 2026 ทุกพื้นที่มี MONITOR แล้ว (ดูท้าย ZONES)
  },
  {
    code: "BOSCH",
    name: "Bosch",
    nameTh: "Bosch",
    color: "#dc2626",
    icon: "🔩",
    flag: "🔩",
    groups: ["BOSCH 1"],
    /* fixture — ใบ Bosch-1..3.xlsx ใน "Check sheet/BOSCH/fixture" ใช้ฟอร์มเดียวกับ FIXTURE เป๊ะ
     * (แถว 6-27 รายการ · คอลัมน์ I..T ม.ค.-ธ.ค. · แถว 28/29/31 วันที่/ผู้ปฏิบัติงาน/ผู้อนุมัติ)
     * จึงใช้โมดูลเดียวกัน แค่ส่ง ?zone=BOSCH — ดู zones/fixture_zones.js และ docs/fixture.md
     * daily ยังอยู่เผื่อวันหน้ามีเครื่องใน MACHINES (ตอนนี้ยังไม่มีสักตัว) */
    systems: ["daily", "spare", "fixture", "linestop"],
  },
  /* KOITO (16 ก.ย. 2026) — ใบชุดเดียวกับที่อยู่ใน ALL MACHINE/FCT เป๊ะ
   * หน้างานวางไฟล์ไว้ที่ `Check sheet/KOITO/` แล้วสั่งว่า *"ถ้าไฟล์เดียวกันให้เชื่อมกันด้วยนะ"*
   * จึงไม่ได้ extract ซ้ำเป็นไฟล์ใหม่ — `zones/ALLMACHINE/index.js` (ZONE_SPLIT) ย้ายเฉพาะ
   * 6 กลุ่มไลน์ที่มาจากโฟลเดอร์ "05. Check sheet , Probe pin function KOITO , NAL"
   * ออกจาก FCT มาเป็นพื้นที่นี้ (18 เครื่อง · FCT เหลือ 269)
   * ⚠ รหัสเครื่องยังเป็น FCTxxxx ตัวเดิม — รหัสเปลี่ยนไม่ได้ (record/QR/xls_map อ้างอยู่)
   *   และเครื่องอยู่ได้พื้นที่เดียว จึงเป็นการ **ย้าย** ไม่ใช่ก๊อปไปอยู่ทั้งสองที่ */
  {
    code: "KOITO",
    name: "KOITO",
    nameTh: "KOITO",
    color: "#f97316",
    icon: "💡",
    flag: "💡",
    groups: allMachine.ZONE_GROUPS.KOITO || [],
    /* fixture (18 ก.ย. 2026) — หน้างาน: "KOITO มี FIXTURE ให้แล้วนะ ทำเหมือนเดิมเลยเชื่อมกัน"
     * ใบ `Check sheet/KOITO/Main. fixture koito|nal` เป็นสมุดชุดเดียวกับที่ FIXTURE ถอดอยู่แล้ว
     * จึงยืม id จาก FIXTURE (parent ใน zones/fixture_zones.js) = ผลตรวจใช้ใบเดียวกัน แบบ BOSCH */
    systems: ["daily", "spare", "fixture", "linestop"],
  },
  /* NAL (27 พ.ย. 2026) — หน้างาน: "เพิ่ม ZONE ใหม่ต่อจาก ZONE KOITO คือ NAL แล้วเอา NAL ใน KOITO มาใส่"
   * เครื่อง NAL-20 / NAL-A / NAL-C ย้ายออกจาก KOITO (ZONE_SPLIT ใน zones/ALLMACHINE/index.js แยกด้วยชื่อเครื่อง)
   * ⚠ รหัสเครื่องยังเป็น FCTNAL / FCTNALB / FCTNALC — ใบเก่า/QR/ฟอร์มใช้ต่อได้ · ไม่มี fixture: โฟลเดอร์ "Main. fixture nal" ยังถอดได้ 0 ตัว
   * คนที่เขียน KOITO ได้ ได้ NAL ด้วยครั้งเดียวตอนเปิด server (ensureUserZones) · ผู้รับเมลของ KOITO ก๊อปให้ NAL ครั้งเดียว · ดู zones/NAL/README.md */
  {
    code: "NAL",
    name: "NAL",
    nameTh: "NAL",
    color: "#ca8a04",
    icon: "🔆",
    flag: "🔆",
    groups: allMachine.ZONE_GROUPS.NAL || [],
    systems: ["daily", "spare", "linestop"],
  },
  /* MAKITA — ท่าเดียวกับ KOITO เป๊ะ (16 ก.ย. 2026) หน้างานส่งใบมาให้อีกชุดแล้วบอกว่า
   * *"การเช็คบางใบ ซึ่งมันอาจจะเป็นไฟล์เดียวกับ ALL MACHINE คล้ายๆ KOITO"* — ตรวจแล้วไฟล์เดียวกันจริง
   * ทั้ง 12 ไฟล์ (10 ไฟล์ md5 ตรง · อีก 2 ไฟล์ต่างแค่ระดับไบต์ เทียบทุกช่องในทุกชีตแล้วตรงกันหมด)
   * จึงใช้ ZONE_SPLIT ย้ายกลุ่ม "Makita" ออกจาก FCT มาที่นี่ ไม่ได้ extract เป็นไฟล์ที่สอง
   * ⚠ รหัสเครื่องยังเป็น FCTxxxx ตัวเดิม — ย้าย ไม่ใช่ก๊อป (ดู zones/MAKITA/README.md) */
  {
    code: "MAKITA",
    name: "MAKITA",
    nameTh: "MAKITA",
    color: "#0891b2",
    icon: "🔧",
    flag: "🔧",
    groups: allMachine.ZONE_GROUPS.MAKITA || [],
    systems: ["daily", "spare", "linestop"],
  },
  /* ROBOT SOLDERING (18 ก.ย. 2026) — เครื่องหุ่นยนต์บัดกรี APOLLO 6 · JAPAN UNIX 4
   * ใบ `Check sheet/ROBOT_SOLDERING/25. …soldering robot machine.xlsx` · "เลขที่ชีทคือหมายเลขเครื่อง"
   * เครื่อง/ใบเช็คมาจาก zones/ALLMACHINE/robot.json (extract_robot.js) ไม่ได้พิมพ์มือ
   * ดู docs/robot-soldering.md */
  {
    code: "ROBOT_SOLDERING",
    name: "ROBOT SOLDERING",
    nameTh: "ROBOT SOLDERING",
    color: "#f43f5e",
    icon: "🦾",
    flag: "🦾",
    groups: allMachine.ZONE_GROUPS.ROBOT_SOLDERING || [],
    // linestop = ใบแจ้งเครื่องหยุด (Production บน / ช่างล่าง) แทนกระดาษ DOWNTIME RECORD (2 ต.ค. 2026 · line_stop.js)
    systems: ["daily", "spare", "linestop"],
  },
  /* ROBOT PICK & PLACE (26 พ.ย. 2026) — หน้างาน: "เพิ่ม ZONE ใหม่ ROBOT PICK& PLACE มี DALIY, SPARE PART, LINE STOP เหมือน SIS"
   * ยังไม่มีเครื่อง/ใบเช็ค — หัวหน้าสร้างเครื่องเองจากหน้าเว็บ (Daily → 🛠️ เครื่อง & รายการเช็ค · docs/checklist-editor.md)
   * Line Stop = ใบแจ้งเครื่องหยุดแบบ SIS ทุกอย่าง (PNP_LINES ใน line_stop.js: Pop up · ไม่ต้องล็อกอินแจ้ง · ปิดงานสแกน QR)
   * ยังไม่มีบอร์ด ESP32 ของพื้นที่นี้ — Pop up บนจอทำงานเลย บอร์ดค่อยเพิ่มใน ALERT_BOARD_ALSO / ลงบอร์ดใหม่ทีหลัง */
  {
    code: "ROBOT_PNP",
    name: "ROBOT PICK & PLACE",
    nameTh: "ROBOT PICK & PLACE",
    color: "#d946ef",
    icon: "🤏",
    flag: "🤏",
    groups: ["ROBOT PICK & PLACE"],
    systems: ["daily", "spare", "linestop"],
  },
  /* FIXTURE — คนละทรงกับพื้นที่อื่น: มี fixture 814 ตัว (ไม่ใช่เครื่องสิบกว่าตัว) และ
   * เช็คเดือนละครั้ง ไม่ใช่รายวัน จึงไม่มีเครื่องใน MACHINES และไม่มีระบบ daily
   * ใช้ระบบ "fixture" ของตัวเองแทน (ดู fixture.js + zones/FIXTURE/) */
  {
    code: "FIXTURE",
    name: "Fixture",
    nameTh: "Fixture",
    color: "#a855f7",
    icon: "🧰",
    flag: "🧰",
    groups: [],
    // "setup" = ใบขอ Setup ของเครื่อง FCT ทุกเครื่อง ใช้ใบ FCT all project (17 พ.ย. 2026 · SETUP_FROM_ZONE ใน setup_req.js)
    systems: ["fixture", "spare", "setup"],
    /* homeHidden (26 พ.ย. 2026 หน้างาน: "FIXTURE ในหน้า ALL AREA อ่ะเปลี่ยน ICT FCT CUTTING เพราะมันเชื่อมกันแทนได้ป่ะ")
     * = ไม่มีการ์ดในชั้นเลือกพื้นที่ — การ์ด 🧰 FIXTURE อยู่ข้างใน ICT/FCT/CUTTING แทน (homeLinks) · พื้นที่ยังอยู่ครบ
     *   (สิทธิ์ผู้ใช้ · ข้อมูล · Auto-Export · ลิงก์เดิม /?zone=FIXTURE / QR fixture ยังเข้าได้) · อะไหล่/ใบ Setup ของ FIXTURE บนเว็บจริง ณ วันนี้ = 0 */
    homeHidden: true,
  },
  /* ---- ALL MACHINE: 3 พื้นที่เช็คเครื่องรายวัน (8 ก.ย. 2026) ----
   * รอบแรกตั้งเป็นระบบ fixture (ลอกจาก BOSCH) แต่ของจริงที่หน้างานใช้คือ "ใบเช็คเครื่องรายวัน"
   * จึงเปลี่ยนเป็น daily + PM + spare เหมือน AUTOMATION/SIS และ **ปิดระบบ fixture ทิ้ง**
   * เครื่อง/ใบเช็คมาจาก zones/ALLMACHINE/<พื้นที่>.json (extract มาจากใบจริง) ไม่ได้เขียนมือ
   *   ICT     → FOCUS 3 · WILLTECH 19 · ALMAX 12 · OKANO 2 · TRI 3  (รวม 39 เครื่อง)
   *   FCT     → รอใบจริง
   *   CUTTING → รอใบจริง
   * "กลุ่มไลน์" ของพื้นที่พวกนี้คือ **ยี่ห้อเครื่อง** — Export จึงแตกโฟลเดอร์ตามยี่ห้อได้เลย
   * ⚠ รหัสพื้นที่ซ้ำกับ "รหัสเครื่อง" ของ AUTOMATION (ICT/FCT/CUTTING) โดยตั้งใจ
   *   เพราะหน้างานเรียกชื่อนี้ — ไม่ชนกันในโค้ด เพราะรหัสเครื่องกับรหัสพื้นที่อยู่คนละตาราง
   *   (zoneOfMachine() อ่านจาก MACHINES · zoneByCode() อ่านจาก ZONES ไม่เคยเรียกข้ามกัน)
   *   แต่เวลาอ่าน log/โฟลเดอร์ Export ต้องดูให้ดีว่า "ICT" ที่เห็นคือเครื่องหรือพื้นที่ */
  {
    code: "ICT", name: "ICT", nameTh: "ICT", parent: ALL_MACHINE,
    color: "#0ea5e9", icon: "🧮", flag: "🧮",
    groups: allMachine.ZONE_GROUPS.ICT || [], systems: ["daily", "spare", "linestop"],
    /* homeLinks (26 พ.ย. 2026) = การ์ดบนหน้าแรกของพื้นที่นี้ที่พาไประบบของพื้นที่อื่น { รหัสระบบ: พื้นที่ปลายทาง }
     * ⚠ ไม่ใส่ "fixture" ใน systems — โค้ดฝั่ง fixture ถือว่าพื้นที่ที่มี fixture ใน systems มีชุด fixture ของตัวเอง */
    homeLinks: { fixture: "FIXTURE" },
  },
  {
    code: "FCT", name: "FCT", nameTh: "FCT", parent: ALL_MACHINE,
    color: "#22c55e", icon: "🔬", flag: "🔬",
    groups: allMachine.ZONE_GROUPS.FCT || [], systems: ["daily", "spare", "linestop"],
    // setup → FIXTURE: ใบขอ Setup ของเครื่อง FCT อยู่ที่ FIXTURE อยู่แล้ว (SETUP_FROM_ZONE / SETUP_ELSEWHERE ใน setup_req.js)
    homeLinks: { fixture: "FIXTURE", setup: "FIXTURE" },
  },
  {
    code: "CUTTING", name: "CUTTING", nameTh: "CUTTING", parent: ALL_MACHINE,
    color: "#eab308", icon: "✂️", flag: "✂️",
    groups: allMachine.ZONE_GROUPS.CUTTING || [], systems: ["daily", "spare", "linestop"],
    homeLinks: { fixture: "FIXTURE" },
  },

];
// ทุกพื้นที่มีการ์ด Setup (18 พ.ย. 2026) — พื้นที่ที่ยังไม่มีใบจริงหน้า /setup บอกว่ารอใบอยู่ ดู SETUP_WAITING ใน setup_req.js
ZONES.forEach((z) => { if (Array.isArray(z.systems) && !z.systems.includes("setup")) z.systems.push("setup"); });
/* ทุกพื้นที่มีการ์ด MONITOR (28 พ.ย. 2026 หน้างาน: "เพิ่ม MONITOR กับทุก ZONE เรื่องเครื่องแสดงแบบ realtime ค่อยว่ากัน")
 * AUTOMATION = ผังไลน์เดิม (monitor.html) · พื้นที่อื่น /monitor?zone= = hub.html โหมดพื้นที่เดียว (Line Stop · Setup · Fixture ที่ใช้อยู่ · ใครทำอะไร)
 * ฝ่าย PRODUCTION ยังไม่เห็นการ์ดนี้ (PROD_SYSTEMS ใน home.html) */
ZONES.forEach((z) => { if (Array.isArray(z.systems) && !z.systems.includes("monitor")) z.systems.push("monitor"); });
// map: ชื่อกลุ่มไลน์ -> รหัสโซน (ใช้เติม m.zone ให้ MACHINES)
const ZONE_OF_GROUP = {};
ZONES.forEach((z) => (z.groups || []).forEach((g) => { ZONE_OF_GROUP[g] = z.code; }));
// โซนตั้งต้น — เครื่อง/ข้อมูลเก่าที่ยังไม่ระบุโซน ถือว่าอยู่โซนแรก (AUTOMATION)
const DEFAULT_ZONE = ZONES[0].code;
// ค่าพิเศษของ user.zone = ดูแล/แก้ได้ทุกพื้นที่ (หัวหน้า/ผู้ดูแลระบบ)
const ALL_ZONES = "ALL";
// บอร์ด buzzer ของพื้นที่ (ซ้าย) ร้องให้ใบแจ้งเครื่องหยุดของพื้นที่ (ขวา) ด้วย — ดู lineAlerts ใน deps ของ setup_req.js (26 พ.ย. 2026)
const ALERT_BOARD_ALSO = { SIS: ["ROBOT_SOLDERING"] };
const zoneOfGroup = (g) => ZONE_OF_GROUP[g] || DEFAULT_ZONE;
const zoneByCode = (code) => ZONES.find((z) => z.code === code) || null;

/* กลุ่ม/ไลน์ของอะไหล่ แยกตามพื้นที่ — คีย์มือเหมือน MAIL_EXPORT_BY_ZONE
 * AUTOMATION 1/2, EOL, COMMU เป็นชื่อไลน์ของ AUTOMATION ล้วนๆ พื้นที่อื่นไม่มีไลน์พวกนี้
 * พื้นที่ที่ลิสต์ว่าง = ไม่แบ่งไลน์ หน้า Spare จะไม่โชว์แท็บกลุ่ม/ปุ่มย้ายไลน์/ช่องเลือกกลุ่มเลย
 * (ดู spareGroupsOfZone ใน spare.js — ฝั่งหน้าเว็บดึงผ่าน GET /api/spare/config) */
const ZONE_SPARE_GROUPS = {
  AUTOMATION: ["AUTO1", "AUTO2", "EOL", "COMMU", "BOTH"],
  AUTOMATION2: [],   // ไลน์ใหม่ยังไม่มีเครื่อง — ไม่แบ่งไลน์ไปก่อน
  SIS: [],
  BOSCH: [],
  KOITO: [],
  NAL: [],
  MAKITA: [],
  ROBOT_SOLDERING: [],
  ROBOT_PNP: [],
  // ALL MACHINE — ไม่แบ่งไลน์ (ยังไม่ได้เปิดระบบอะไหล่ให้ด้วย ใส่ไว้กันคำเตือนตอนเปิดเครื่อง)
  ICT: [],
  FCT: [],
  CUTTING: [],
};

// ---------- Machines + colors ----------
const MACHINES = [
  // ===== AUTOMATION 1 =====
  { code: "ICT",       name: "ICT + Flashing", color: "#3b82f6", group: "AUTOMATION 1" },
  { code: "FCT",       name: "FCT", color: "#22c55e", group: "AUTOMATION 1" },
  /* 20 ต.ค. 2026 Flip ได้ใบ Daily แล้ว (เดิมเป็นเครื่องเฉพาะ PM ใน PM_ONLY_MACHINES) + เครื่อง OK/NG ICT,FCT ที่ต่อจาก Flip
   * 21 ต.ค. 2026 หน้างาน: "FLIP ICT FCT NG เปลี่ยนชื่อเป็น Conveyor OK/NG แก้ทั้งหมด" (เดิม "Flip ICT/FCT OK-NG") — รหัสยังเป็น FLIPICT
   * FLIPICT = รหัสที่เคยสร้างจากเว็บแล้วลบไป (ไม่มีใบค้าง) — ใช้ซ้ำเพราะลำดับเครื่องที่บันทึกไว้วางไว้ต่อจาก FCT อยู่แล้ว
   * 22 ต.ค. 2026 หน้างาน: "Conveyor OK/NG มาก่อน FLIP" — สลับลำดับ (ที่นี่ · store.machineOrder · รายชื่อ export · ชีต PM 3 / 3-1) */
  { code: "FLIPICT",   name: "Conveyor OK/NG", color: "#0e7490", group: "AUTOMATION 1" },
  { code: "FLIP",      name: "Flip", color: "#06b6d4", group: "AUTOMATION 1" },
  { code: "MILLING",   name: "Milling", color: "#84cc16", group: "AUTOMATION 1" },
  { code: "UNLOAD",    name: "Unload", color: "#14b8a6", group: "AUTOMATION 1" },
  // ===== AUTOMATION 2 =====
  { code: "LOADCAR",   name: "Load carrier", color: "#f97316", group: "AUTOMATION 2" },
  { code: "DUSTRM",    name: "Dust removal", color: "#ef4444", group: "AUTOMATION 2" },
  { code: "PRINTLBL",  name: "Print label", color: "#06b6d4", group: "AUTOMATION 2" },
  { code: "PRESSFIT",  name: "Press-fit", color: "#eab308", group: "AUTOMATION 2" },
  { code: "HEATSTAKE", name: "Heat staking", color: "#a855f7", group: "AUTOMATION 2" },
  { code: "ASSYCOV",   name: "Assy cover", color: "#ec4899", group: "AUTOMATION 2" },
  { code: "DISPENSE",  name: "Dispensing sealant", color: "#0ea5e9", group: "AUTOMATION 2" },
  { code: "UVCURE",    name: "UV curing", color: "#8b5cf6", group: "AUTOMATION 2" },
  { code: "AOIUV",     name: "AOI UV", color: "#10b981", group: "AUTOMATION 2" },
  { code: "LEAKAGE",   name: "Leakage test", color: "#f59e0b", group: "AUTOMATION 2" },
  { code: "OKNGSEP",   name: "OK-NG separation", color: "#6366f1", group: "AUTOMATION 2" },
  { code: "EOL3",      name: "EOL No.3", color: "#f43f5e", group: "AUTOMATION 2" },
  { code: "EOL4",      name: "EOL No.4", color: "#fb7185", group: "AUTOMATION 2" },
  { code: "RUNIN",     name: "Run-In", color: "#e11d48", group: "AUTOMATION 2" },
  { code: "COMMU",     name: "Communication", color: "#0284c7", group: "AUTOMATION 2" },
  /* ===== SIS 1 ===== (จากใบเช็คจริงในโฟลเดอร์ "Check sheet/SIS")
   * ใบ FUNCTION CHECKER (Format F-EN-005) กับเครื่องขันสกรู (F-EN-071) ปนกันอยู่ในกลุ่มนี้
   * ลำดับด้านล่าง = ลำดับที่ช่างเดินเช็คจริงหน้างาน (หัวหน้าพื้นที่ SIS กำหนดมา 1 ก.ย. 2026)
   * เรียงใหม่ได้ตามใจ ไม่มีอะไรผูกกับลำดับนี้ — ระบบอ้างเครื่องด้วย code ล้วน ๆ */
  { code: "SISMCU",    name: "FCT MCU Burning", color: "#f97316", group: "SIS 1" },
  { code: "SISTSU",    name: "Honda TSU FCT", color: "#22c55e", group: "SIS 1" },
  { code: "SISTHPAD",  name: "Check Thermal Pad", color: "#14b8a6", group: "SIS 1" },
  /* battery/bracket มีใบเช็ค 2 ใบที่ "เช็คคนละเรื่อง" ไม่ใช่ใบเดียวกันคนละเวอร์ชัน —
   * ใบ F-EN-005 ดู Monitor controler / screw feeder / ปลาย Bix / Pakayoke ทุกตำแหน่ง
   * ใบ F-EN-071 ดู JIG / Machine / Pakayoke เฉพาะตำแหน่ง (ชีต "battery x" / "bracket x")
   * หน้างานเช็คเฉพาะใบ F-EN-005 ตัวใบ 071 จึงถูกซ่อนไว้ (ดู hidden ด้านล่าง) */
  { code: "SISINSBAT",   name: "Insert screw Battery (F-EN-005)", color: "#a855f7", group: "SIS 1" },
  { code: "SISINSCOV", name: "Insert screw Cover", color: "#ec4899", group: "SIS 1" },
  { code: "SIS5G",     name: "5G Test", color: "#0ea5e9", group: "SIS 1" },
  { code: "SISEOL",    name: "Honda EOL", color: "#f43f5e", group: "SIS 1" },
  { code: "SISINSBRK",   name: "Insert screw Bracket (F-EN-005)", color: "#10b981", group: "SIS 1" },
  // 8 ต.ค. 2026 หน้างาน: "OQC เปลี่ยนชื่อเป็น OQC 3BWT" (รหัส SISOQC เดิม — ใบเก่า/QR/xls ผูกรหัสนี้)
  { code: "SISOQC",    name: "OQC 3BWT", color: "#eab308", group: "SIS 1" },
  // ชีตที่ 2 ของไฟล์ OQC ก็เป็นคนละเครื่องเหมือนกัน ("OQC 27M CRV", FJ-HD-2069)
  { code: "SISOQC2",   name: "OQC 27M CRV", color: "#facc15", group: "SIS 1" },
  /* 8 ต.ค. 2026 หน้างาน: "เพิ่ม OQC 3DPA วางต่อ OQC 27CRV ใบเช็คเดียวกันกับ OQC แค่เปลี่ยนชื่อ"
   * ใบ = SISOQC ทุกข้อ · ฟอร์ม Excel ไฟล์ของตัวเอง templates_xls/sisoqc3.xls (ก๊อปชีต 2031 แล้วเปลี่ยนหัว — ยังไม่มีเลข Register No.) */
  { code: "SISOQC3",   name: "OQC 3DPA", color: "#fde047", group: "SIS 1" },
  /* 8 ต.ค. 2026 หน้างาน: "OQC 27M CRV เพิ่มอีก 1 เครื่อง … วางต่อ OQC 3DPA" — เครื่องที่ 2 ของรุ่น 27M CRV
   * ใบ = SISOQC2 ทุกข้อ (6 ข้อ ไม่มี Power supply) · ฟอร์ม templates_xls/sisoqc4.xls (ก๊อปชีต 2069 — ยังไม่มีเลข Register No.) */
  { code: "SISOQC4",   name: "OQC 27M CRV NO.2", color: "#fef08a", group: "SIS 1" },
  /* Write F-Rom สองตัวนี้เคยซ่อนไว้ (2 ก.ย. 2026 หน้างานเลิกเช็ค) — 1 ต.ค. 2026 หน้างานขอกลับมาเช็คแล้ว จึงเลิกซ่อน
   * ชื่อที่แสดงถูกแอดมินเปลี่ยนเป็น NO.3 / NO.4 ไว้ (store.machineNames) ชื่อในโค้ดจึงไม่ตรงกับหน้าจอ
   * ระวัง: ในเล่ม PM มี "Write F-Rom no.2" อีกตัวที่เป็น FJ-HD-2059 — คนละเครื่องกับ SISFROM2 (2053) */
  { code: "SISFROM",   name: "Write F-Rom", color: "#8b5cf6", group: "SIS 1" },
  { code: "SISFROM2",  name: "Write F-Rom no.2 (2053)", color: "#a78bfa", group: "SIS 1" },
  /* --- ซ่อนจากหน้าจอ (hidden) --- ไม่ได้ลบทิ้ง
   * hidden = ไม่โผล่ในรายการให้เลือก/การ์ด/ปฏิทิน แต่ code ยังอยู่ ข้อมูลเก่ายังอ่านได้ตามปกติ
   * และใบเช็คในไฟล์ .xls ยังมีชีตของเครื่องพวกนี้เหมือนเดิม เอากลับมาแค่ลบ hidden ออก
   * (ตัวที่ไม่มีรูปคู่มือ Daily อยู่แล้ว = หน้างานไม่ได้เช็ค) */
  { code: "SISSCREW",  name: "Auto screw KOITO 581D", color: "#6366f1", group: "SIS 1", hidden: true },
  { code: "SISINSBAT71", name: "Insert screw Battery (F-EN-071)", color: "#c084fc", group: "SIS 1", hidden: true },
  { code: "SISINSBRK71", name: "Insert screw Bracket (F-EN-071)", color: "#34d399", group: "SIS 1", hidden: true },
];
/* เครื่องของกลุ่มพื้นที่ ALL MACHINE — ต่อท้ายลิสต์เดียวกัน ไม่แยกตาราง
 * เพราะทุกอย่าง (records, QR, passcode, DB views, PM) อ้างเครื่องจาก MACHINES ตัวนี้ตัวเดียว
 * ⚠ รหัสต้องไม่ซ้ำของเดิม — ซ้ำเมื่อไหร่ record ของสองเครื่องจะปนกันแบบเงียบ ๆ จึงเช็คทันทีที่นี่ */
{
  const dup = allMachine.checkDuplicates(MACHINES.map((m) => m.code));
  if (dup.length) throw new Error("[ALL MACHINE] รหัสเครื่องซ้ำกับพื้นที่อื่น: " + dup.join(", "));
  MACHINES.push(...allMachine.MACHINES);
}
// เติม m.zone ให้ทุกเครื่องจาก group — แหล่งความจริงเดียวคือ ZONES ด้านบน
MACHINES.forEach((m) => { m.zone = zoneOfGroup(m.group); });
/* เครื่องที่ซ่อนจากหน้าจอ — ยังอยู่ในระบบ ข้อมูลเก่ายังอ่านได้ ใบเช็คในไฟล์ .xls ยังมีชีตของมัน
 * แต่ไม่โผล่ในลิสต์ให้เลือกและไม่ถูกก๊อปข้ามวันไปให้ (ดู zMachines() ใน public/app.js)
 * ไม่ได้ห้าม "บันทึก" ตั้งใจ — เผลอซ่อนผิดตัวแล้วช่างที่กำลังกรอกอยู่จะได้ไม่ค้างกลางคัน */
const HIDDEN_MACHINES = new Set(MACHINES.filter((m) => m.hidden).map((m) => m.code));
// เครื่องที่มีเฉพาะใน PM (PM_ONLY_MACHINES) ถูกประกาศทีหลังในไฟล์นี้
// ตารางนี้ถูกเติมตอนนั้น เพื่อให้ zoneOfMachine หาโซนของเครื่องพวกนั้นเจอด้วย
const PM_ONLY_ZONE = {};
// รหัสเครื่อง -> รหัสโซน (record เก็บแค่ machine ไม่ต้องเก็บ zone ซ้ำ)
const zoneOfMachine = (code) => {
  const m = MACHINES.find((x) => x.code === code);
  return m ? m.zone : (PM_ONLY_ZONE[code] || DEFAULT_ZONE);
};
/* รหัสนี้เป็นเครื่องที่มีอยู่จริงไหม
 * ⚠ zoneOfMachine() ตอบ DEFAULT_ZONE ให้รหัสมั่ว ๆ ด้วย ด่านพื้นที่จึงกันใบผีไม่ได้
 *   (ทดสอบ 9 ก.ย. 2026: machine:"ไม่มีเครื่องนี้" บันทึกผ่าน 200 ได้ id มาด้วย
 *    แล้วใบนั้นไม่โผล่ในหน้าไหนเลยเพราะ zMachines() กรองทิ้ง = หายเงียบ)
 * นับเครื่องที่ hidden ด้วย — ซ่อนแล้วยังบันทึกได้ตามที่ออกแบบไว้ */
const machineKnown = (code) => MACHINES.some((x) => x.code === code) || !!PM_ONLY_ZONE[code];

// กลุ่มอะไหล่ Spare Part (SPARE_GROUPS/SPARE_GROUP_LABEL) ย้ายไป spare.js แล้ว —
// ตัวแปร spareApi ด้านล่าง (หลัง app ถูกสร้าง) เป็นจุดเข้าถึงแทน

// ---------- Revision Log (บันทึกการแก้ไขโปรแกรมรายวัน) ----------
// ใช้ MACHINES เดียวกับ Daily Check (19 เครื่อง ตรงกับไฟล์ Revision_Log_By_Machine.xlsx)
const REV_STATUS = ["รอตรวจสอบ", "แก้ไขแล้ว", "Verified ผ่านแล้ว"];

// ---------- Shift Change Meeting (ประชุมส่งกะ) ----------
// รายการ Process ตามไฟล์ Issue_Format.xlsx
const SHIFT_PROCESS = ["ICT", "FCT", "Cutting", "Unload", "Load Carrier", "Dust Removal", "Label",
  "Press Fit", "Heat Staking", "Ass'y Cover", "Dispensing Sealant", "UV", "AOI", "OK/NG Separation",
  "EOL No.3", "EOL No.4", "Run In", "Commu", "Label Commu", "Automation 1", "Automation 2"];
const SHIFTS = ["Shift A", "Shift C"];
const SHIFT_TIME = { "Shift A": "07:00 – 19:00", "Shift C": "19:00 – 07:00" };
const SEVERITY = ["Low", "Medium", "High", "Critical"];
const ISSUE_STATUS = ["Run", "Stop", "Pending", "Resolved"];
const HANDOVER_STATUS = ["Pending", "In Progress", "Done", "Not Done"];
// เจ้าของ process เริ่มต้น (จากชีท Process Owner Ref) — แก้ได้ในหน้าเว็บ
const DEFAULT_OWNERS = { "ICT": "Non", "FCT": "Boat", "Cutting": "Pump", "Unload": "Beam",
  "Load Carrier": "Nonny", "Dust Removal": "Moth", "Label": "Gab", "Press Fit": "P'Q", "Heat Staking": "All" };

// ใบ SIS ฉบับ 05-10-26: ข้อนับสะสม Left/Right (ดูหมายเหตุที่ SISEOL ข้างล่าง)
const SIS_PIN_SPEC = "ต้องไม่เกิน 100,000 · ถึง 95,000 ให้แจ้งหัวหน้างาน (เกณฑ์เปลี่ยน 95,000-100,000) ให้ลงบันทึกเป็นตัวเลข";
const SIS_CON_SPEC = "ต้องไม่เกิน 60,000 · ถึง 55,000 ให้แจ้งหัวหน้างาน (เกณฑ์เปลี่ยน 55,000-60,000) ให้ลงบันทึกเป็นตัวเลข";
const SIS_LR = (no) => [{ no: `${no}.1`, label: "Left" }, { no: `${no}.2`, label: "Right" }];
/* รูปเดียวพอสำหรับข้อนับทั้งใบ (6 ต.ค. 2026 — หน้างาน: "ใส่รูปเดียวได้ไหม … ถ่ายทีเดียวมันเห็นหมด เป็นแค่กรอกข้อย่อยแทน")
 * หน้าจอโปรแกรม FCT โชว์ Left/Right ของ Probe pin + Connector พร้อมกัน — ข้อที่มี shotGroup เดียวกัน
 * มีรูปที่ข้อไหนก็ได้อย่างน้อย 1 รูป = ผ่านทั้งกลุ่ม (valueShotMissing · หน้าเว็บ chkShotGroups ต้องตรงกัน) */
const SIS_SHOT = "fct-screen";

// ---------- Per-machine check items (from real forms) ----------
const CHECKLISTS = {
  "ICT": [
    { "no": 1, "item": "ตรวจสอบ System machine (Self test)", "spec": "Measure board / Relay board", "method": "ทดสอบ" },
    { "no": 2, "item": "ตรวจสอบ Fixture / program", "spec": "ถูกต้องตรงกับรุ่นที่ผลิต", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบ Scan barcode", "spec": "Barcode ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบ Printer", "spec": "ต้อง Print กระดาษได้เมื่อมีอาการ NG.", "method": "ทดสอบ" },
    {
      "no": 6, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "6.1", "label": "Sensor จุดที่ 1" },
        { "no": "6.2", "label": "Sensor จุดที่ 2" },
        { "no": "6.3", "label": "Sensor จุดที่ 3" },
        { "no": "6.4", "label": "Sensor จุดที่ 4" },
        { "no": "6.5", "label": "Sensor จุดที่ 5" },
        { "no": "6.6", "label": "Sensor จุดที่ 6" },
        { "no": "6.7", "label": "Sensor จุดที่ 7" },
        { "no": "6.8", "label": "Sensor จุดที่ 8" },
        { "no": "6.9", "label": "Sensor จุดที่ 9" },
        { "no": "6.10", "label": "Sensor จุดที่ 10" },
        { "no": "6.11", "label": "Sensor จุดที่ 11" },
      ]
    },
    { "no": 7, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา/สัมผัส" },
    { "no": 8, "item": "ตรวจสอบจำนวนครั้งการใช้ Probe pin", "spec": "ต้องอยู่ระหว่าง 5,500-6,000 Short", "method": "สายตา" },
  ],
  "FCT": [
    { "no": 1, "item": "ตรวจสอบ หน้าจอ Monitor", "spec": "ต้องอยู่ในโหมด Auto", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบและทำความสะอาด Fixture และตัวเครื่อง", "spec": "ต้องไม่มีฝุ่นและสิ่งแปลกปลอม", "method": "สายตา/สัมผัส" },
    {
      "no": 4, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "4.1", "label": "Sensor จุดที่ 1" },
        { "no": "4.2", "label": "Sensor จุดที่ 2" },
        { "no": "4.3", "label": "Sensor จุดที่ 3" },
        { "no": "4.4", "label": "Sensor จุดที่ 4" },
      ]
    },
    { "no": 5, "item": "ตรวจสอบจำนวนตรั้งการใช้ Probe pin", "spec": "ต้องอยู่ระหว่าง 5,500-6,000 Short", "method": "สายตา" },
  ],
  /* 20 ต.ค. 2026 หน้างาน: "ทำ CheckSheet Daily Flip และ Flip ICT FCT ที่เป็น PM และ DAILY ... Flip ICT FCT ต่อ FLIP"
   * ไม่มีใบจริงของโรงงาน — ทำจากรูปหน้างาน (Check sheet/Automation/) ลงฟอร์ม F-EN-107 เดิม: templates_xls/flip.xls · flipict.xls
   * จำนวนจุด Sensor = จุดที่ถ่ายรูปมา (Flip 3 · Conveyor OK/NG 5) — แก้ข้อในเว็บแล้วแถวในฟอร์มไม่ขยับตาม (ฟอร์มโรงงาน) */
  "FLIP": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ต้องอยู่ในสถานะ Auto start mode (Flip Mode)", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    {
      "no": 3, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "3.1", "label": "Sensor จุดที่ 1" },
        { "no": "3.2", "label": "Sensor จุดที่ 2" },
        { "no": "3.3", "label": "Sensor จุดที่ 3" },
      ]
    },
    { "no": 4, "item": "ตรวจสอบ Cylinder จับบอร์ด", "spec": "ทำงานปกติ ไม่มีลมรั่ว", "method": "สายตา / ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบชุดควบคุมความเร็ว Conveyor", "spec": "เปิด RUN ไฟสีเขียวติด", "method": "สายตา" },
    { "no": 6, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
  ],
  "FLIPICT": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ต้องอยู่ในสถานะ Auto (1# Auto ON)", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    {
      "no": 3, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "3.1", "label": "Sensor จุดที่ 1" },
        { "no": "3.2", "label": "Sensor จุดที่ 2" },
        { "no": "3.3", "label": "Sensor จุดที่ 3" },
        { "no": "3.4", "label": "Sensor จุดที่ 4" },
        { "no": "3.5", "label": "Sensor จุดที่ 5" },
      ]
    },
    { "no": 4, "item": "ตรวจสอบ Magazine", "spec": "วางถูกตำแหน่ง ล็อคแน่น ไม่ชำรุด", "method": "สายตา" },
    { "no": 5, "item": "ตรวจสอบชุดยก Magazine (Ball screw)", "spec": "เคลื่อนที่ปกติ ไม่มีเสียงผิดปกติ ไม่มีสิ่งแปลกปลอม", "method": "สายตา / ฟังเสียง" },
    { "no": 6, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
  ],
  "LOADCAR": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ต้องอยู่ในสถานะ Auto start mode", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบ Scan barcode", "spec": "Barcode OK ต้อง Scan ได้", "method": "ทดสอบ" },
    {
      "no": 4, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "4.1", "label": "Sensor จุดที่ 1" },
        { "no": "4.2", "label": "Sensor จุดที่ 2" },
      ]
    },
    { "no": 5, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
  ],
  "PRINTLBL": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ต้องอยู่ในสถานะ Auto start mode", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบ Scan barcode", "spec": "Barcode OK ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 4, "item": "ตรวจสอบ Printer", "spec": "ตัว QR code ต้องชัดเจน ไม่ขาด", "method": "ทดสอบ" },
    {
      "no": 5, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "5.1", "label": "Sensor จุดที่ 1" },
        { "no": "5.2", "label": "Sensor จุดที่ 2" },
        { "no": "5.3", "label": "Sensor จุดที่ 3" },
      ]
    },
    { "no": 6, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
  ],
  "HEATSTAKE": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ต้องอยู่ในสถานะ Auto start mode", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    {
      "no": 3, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "3.1", "label": "Sensor จุดที่ 1" },
        { "no": "3.2", "label": "Sensor จุดที่ 2" },
      ]
    },
    { "no": 4, "item": "ตรวจสอบ Parameterเครื่อง Resistance Welding", "spec": "ต้องเปิดเครื่องและอยู่ใน Spec ที่กำหนด", "method": "สายตา" },
    { "no": 5, "item": "ตรวจสอบ หัวเชื่อม", "spec": "ต้องไม่มีพลาสติก ติดอยู่", "method": "สายตา" },
    { "no": 6, "item": "ตรวจสอบกล้องตรวจสอบการละลายขาพลาสติก", "spec": "ต้องเปิดเครื่องและอยู่ในสถานะสีเขียว", "method": "สายตา" },
    { "no": 7, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
  ],
  "DISPENSE": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ต้องอยู่ในสถานะ Auto start mode", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    {
      "no": 3, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "3.1", "label": "Sensor จุดที่ 1" },
        { "no": "3.2", "label": "Sensor จุดที่ 2" },
        { "no": "3.3", "label": "Sensor จุดที่ 3" },
        { "no": "3.4", "label": "Sensor จุดที่ 4" },
        { "no": "3.5", "label": "Sensor จุดที่ 5" },
      ]
    },
    { "no": 4, "item": "ตรวจสอบกาว", "spec": "อยู่ในปริมาณที่พร้อมใช้งาน", "method": "สายตา" },
    {
      "no": 5, "item": "ตรวจสอบ Parameter เครื่อง Dispensing", "spec": "ต้องอยู่ใน Spec ที่กำหนด", "method": "สายตา",
      "subs": [
        { "no": "5.1", "label": "Mode: Steady" },
        { "no": "5.2", "label": "Program: No.5" },
        { "no": "5.3", "label": "Shot_time: 4.13" },
        { "no": "5.4", "label": "Shot_Speed: 100.0" },
        { "no": "5.5", "label": "Suck_Time: 0.3" },
        { "no": "5.6", "label": "Suck_Speed: 50.0" },
        { "no": "5.7", "label": "Compensation: 98.0" },
        { "no": "5.8", "label": "Pressure: 0.0" },
      ]
    },
    { "no": 6, "item": "ตรวจสอบ Scan barcode", "spec": "Barcode OK ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 7, "item": "ตรวจสอบ Sealant", "spec": "ทำความสะอาดหัวเข็มซิลิโคน โดยรอบต้องสะอาดและไม่อุดตัน", "method": "สายตา" },
    { "no": 8, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
  ],
  "DUSTRM": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ต้องอยู่ในสถานะ Auto start mode", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    {
      "no": 3, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "3.1", "label": "Sensor จุดที่ 1" },
        { "no": "3.2", "label": "Sensor จุดที่ 2" },
      ]
    },
    { "no": 4, "item": "ตรวจสอบ Scan barcode", "spec": "Barcode OK ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบ Alarm ionizer", "spec": "ไฟสถานะ Ionizer alarm จะต้องไม่โชว์", "method": "สายตา" },
    { "no": 6, "item": "ตรวจสอบ Filter vaccum", "spec": "ต้องไม่สกปรก ไม่มีฝุ่นดำ", "method": "ทดสอบ" },
    { "no": 7, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
  ],
  "PRESSFIT": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ต้องอยู่ในสถานะ Auto start mode", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ ลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบ Scan barcode", "spec": "Barcode OK ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
  ],
  "ASSYCOV": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ต้องอยู่ในสถานะ Auto start mode", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ ลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    {
      "no": 3, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "3.1", "label": "Sensor จุดที่ 1" },
        { "no": "3.2", "label": "Sensor จุดที่ 2" },
        { "no": "3.3", "label": "Sensor จุดที่ 3" },
      ]
    },
    { "no": 4, "item": "ตรวจสอบ Scan barcode", "spec": "Barcode OK ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
  ],
  "UVCURE": [
    { "no": 1, "item": "ตรวจสอบ ลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    {
      "no": 2, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "2.1", "label": "Sensor จุดที่ 1" },
        { "no": "2.2", "label": "Sensor จุดที่ 2" },
      ]
    },
    { "no": 3, "item": "ตรวจสอบหลอด UV", "spec": "สถานะ ต้องติดสว่าง", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
  ],
  "AOIUV": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ต้องอยู่ในสถานะ Auto start mode", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ ลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบ กล้อง AOI", "spec": "สามารถตรวจจับชิ้นงาน OK/NG หลังจากอบด้วย UV ได้", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบ หลอด LED", "spec": "สถานะ ต้องติดสว่าง", "method": "สายตา" },
    { "no": 5, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา" },
    { "no": 6, "item": "ตรวจสอบ Scan barcode", "spec": "Barcode OK ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 7, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
  ],
  "LEAKAGE": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ต้องอยู่ในสถานะ Auto start mode", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ ลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบหลอด Air leak tester", "spec": "เปิดพร้อมใช้งาน และ ไม่มีความผิดปกติ", "method": "สายตา" },
    { "no": 5, "item": "ตรวจสอบ Scan barcode", "spec": "Barcode OK ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 6, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
    { "no": 7, "item": "Test master OK", "spec": "ปกติ / PASS", "method": "ทดสอบ" },
    { "no": 8, "item": "Test master NG", "spec": "ปกติ / NG", "method": "ทดสอบ" },
  ],
  "OKNGSEP": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ต้องอยู่ในสถานะ Auto start mode", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ ลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    {
      "no": 3, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "3.1", "label": "Sensor จุดที่ 1" },
        { "no": "3.2", "label": "Sensor จุดที่ 2" },
      ]
    },
    { "no": 4, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
  ],
  "COMMU": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ถูกต้องตรงกับรุ่นที่ผลิต", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ ลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบ Printer", "spec": "ต้อง Print กระดาษได้เมื่อมีอาการ NG.", "method": "ทดสอบ" },
    {
      "no": 4, "item": "ตรวจสอบจำนวนครั้งการใช้ Probe pin", "spec": "ต้องอยู่ระหว่าง 5,500-6,000 Short", "method": "สายตา",
      "subs": [
        { "no": "4.1", "label": "จำนวนครั้งการใช้ Probe pin จุดที่ 1" },
        { "no": "4.2", "label": "จำนวนครั้งการใช้ Probe pin จุดที่ 2" },
        { "no": "4.3", "label": "จำนวนครั้งการใช้ Probe pin จุดที่ 3" },
        { "no": "4.4", "label": "จำนวนครั้งการใช้ Probe pin จุดที่ 4" },
      ]
    },
    { "no": 5, "item": "ตรวจสอบ Scaner", "spec": "สภาพสมบูรณ์ พร้อมใช้งาน", "method": "ทดสอบ" },
    { "no": 6, "item": "ตรวจสอบ Jig ใส่ชิ้นงาน", "spec": "สภาพสมบูรณ์ สะอาด พร้อมใช้งาน", "method": "สายตา / สัมผัส" },
    { "no": 7, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
  ],
  "EOL3": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ถูกต้องตรงกับรุ่นที่ผลิต", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ กล้อง Scan order", "spec": "OK ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 3, "item": "ตรวจสอบ กล้อง Scan user ID", "spec": "OK ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 4, "item": "ตรวจสอบ กล้อง Scan Serial number", "spec": "OK ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบเครื่อง Spectrum Analyzer", "spec": "ต้องเปิดการทำงานของเครื่อง", "method": "สายตา" },
    {
      "no": 6, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "6.1", "label": "Sensor จุดที่ 1" },
        { "no": "6.2", "label": "Sensor จุดที่ 2" },
        { "no": "6.3", "label": "Sensor จุดที่ 3" },
        { "no": "6.4", "label": "Sensor จุดที่ 4" },
      ]
    },
    { "no": 7, "item": "ตรวจสอบ Printer", "spec": "ต้อง Print กระดาษได้เมื่อเป็นงาน OK.", "method": "ทดสอบ" },
    { "no": 8, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
    { "no": 9, "item": "ตรวจสอบจำนวนครั้งการใช้ Probe pin", "spec": "ต้องอยู่ระหว่าง 5,500-6,000 Short", "method": "สายตา" },
  ],
  "EOL4": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ถูกต้องตรงกับรุ่นที่ผลิต", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ กล้อง Scan order", "spec": "OK ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 3, "item": "ตรวจสอบ กล้อง Scan user ID", "spec": "OK ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 4, "item": "ตรวจสอบ กล้อง Scan Serial number", "spec": "OK ต้อง Scan ได้", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบเครื่อง Spectrum Analyzer", "spec": "ต้องเปิดการทำงานของเครื่อง", "method": "สายตา" },
    {
      "no": 6, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "6.1", "label": "Sensor จุดที่ 1" },
        { "no": "6.2", "label": "Sensor จุดที่ 2" },
        { "no": "6.3", "label": "Sensor จุดที่ 3" },
        { "no": "6.4", "label": "Sensor จุดที่ 4" },
      ]
    },
    { "no": 7, "item": "ตรวจสอบ Printer", "spec": "ต้อง Print กระดาษได้เมื่อเป็นงาน OK.", "method": "ทดสอบ" },
    { "no": 8, "item": "ตรวจสอบความสะอาดของตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
    { "no": 9, "item": "ตรวจสอบจำนวนครั้งการใช้ Probe pin", "spec": "ต้องอยู่ระหว่าง 5,500-6,000 Short", "method": "สายตา" },
  ],
  "MILLING": [
    { "no": 1, "item": "ตรวจสอบ Jig / Program", "spec": "ถูกต้องตรงกับรุ่นที่ผลิต", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ ลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    {
      "no": 3, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "3.1", "label": "Sensor จุดที่ 1" },
        { "no": "3.2", "label": "Sensor จุดที่ 2" },
        { "no": "3.3", "label": "Sensor จุดที่ 3" },
        { "no": "3.4", "label": "Sensor จุดที่ 4" },
        { "no": "3.5", "label": "Sensor จุดที่ 5" },
      ]
    },
    { "no": 4, "item": "ตรวจสอบ ดอก Router bit", "spec": "Stopper router ต้องแนบสนิดกับ Spindle bit ไม่ slide", "method": "สายตา" },
    { "no": 5, "item": "ตรวจสอบ แรงลมดูด PCB", "spec": "เมื่อดูด PCB ตัวเลขต้องเป็นสีเขียว", "method": "สายตา" },
    { "no": 6, "item": "ตรวจสอบ กล้องแสดงผล", "spec": "สามารถเชื่อมต่อ และแสดงภาพได้ชัดเจน", "method": "ทดสอบ" },
    { "no": 7, "item": "ตรวจสอบความสะอาด Jig cutting และตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา/สัมผัส" },
    { "no": 8, "item": "ตรวจสอบ Part drop", "spec": "ต้องไม่มีสิ่งแปลกปลอม ตกหล่นอยู่ภายใน Jig", "method": "สายตา" },
    { "no": 9, "item": "ตรวจสอบ Vaccum", "spec": "สภาพสมบูรณ์ สามารถดูด PCB ได้", "method": "ทดสอบ" },
    { "no": 10, "item": "ตรวจสอบ Filter vaccum", "spec": "ต้องไม่สกปรก ไม่มีฝุ่นดำ", "method": "ทดสอบ" },
    // 31 ต.ค. 2026 หน้างานส่งรูปป้ายที่เครื่อง "เขย่าอย่างแรงอย่างน้อย 20 ครั้งก่อนเปิดเครื่องทุกวันเพื่อทำความสะอาดท่อ" — ฟอร์มแทรกแถว 26 (docs/xls-forms.md)
    { "no": 11, "item": "ทำความสะอาดท่อ (เขย่าก้าน)", "spec": "เขย่าอย่างแรงอย่างน้อย 20 ครั้ง ก่อนเปิดเครื่องทุกวัน", "method": "ปฏิบัติ" },
  ],
  "UNLOAD": [
    { "no": 1, "item": "ตรวจสอบลม", "spec": "0.4-0.6 Mpa.", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ Scan barcode", "spec": "Barcode OK ต้อง Scan ได้", "method": "ทดสอบ" },
    {
      "no": 3, "item": "ตรวจสอบ Sensor", "spec": "Sensor ทุกจุดต้องทำงานปกติ", "method": "สายตา",
      "subs": [
        { "no": "3.1", "label": "Sensor จุดที่ 1" },
        { "no": "3.2", "label": "Sensor จุดที่ 2" },
        { "no": "3.3", "label": "Sensor จุดที่ 3" },
      ]
    },
    { "no": 4, "item": "ตรวจสอบความสะอาด Jig cutting และตัวเครื่อง", "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม", "method": "สายตา / สัมผัส" },
    { "no": 5, "item": "ตรวจสอบ Part drop", "spec": "ต้องไม่มีสิ่งแปลกปลอม ตกหล่นอยู่ภายใน Jig", "method": "สายตา" },
    { "no": 6, "item": "ตรวจสอบ Vaccum", "spec": "สภาพสมบูรณ์ สามารถดูด PCB ได้", "method": "ทดสอบ" },
  ],
  "RUNIN": [
    {
      "no": 1,
      "item": "ตรวจสอบ Program",
      "spec": "ถูกต้องตรงกับรุ่นที่ผลิต",
      "method": "สายตา"
    },
    {
      "no": 2,
      "item": "ตรวจสอบ Probe Pin",
      "spec": "สะอาด ไม่ยุบตัว ส่วนปลายของ probe pin ต้องอยู่ในระนาบเดียวกัน",
      "method": "สายตา / สัมผัส"
    },
    {
      "no": 3,
      "item": "ตรวจสอบ Jig ใส่ชิ้นงาน",
      "spec": "สภาพสมบูรณ์ สะอาด พร้อมใช้งาน",
      "method": "สายตา / สัมผัส"
    },
    {
      "no": 4,
      "item": "ตรวจสอบความสะอาดของตัวเครื่อง",
      "spec": "ต้องสะอาดไม่มีฝุ่นไม่มีสิ่งแปลกปลอม",
      "method": "สายตา / สัมผัส"
    }
  ],

  /* ===== SIS ===== ถอดมาจากใบเช็คจริงในโฟลเดอร์ "Check sheet/SIS"
   * 7 ตัวแรก = ใบ FUNCTION CHECKER (Format no. F-EN-005 Rev.00)
   * SISSCREW/SISINS* = ใบ MACHINE AUTO SCREW / INSERT SCREW (F-EN-071 Rev.00)
   * ใบของ SIS ใช้สัญลักษณ์ชุดเดียวกับ AUTOMATION (O / X / - / ⊗) */
  "SIS5G": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ช่อง \"Products\" กับช่อง \"serial\" ต้องตรงกับรุ่นที่ผลิต", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ Probe pin", "spec": "ต้องไม่หัก ไม่งอ ไม่ยุบตัว อยู่ในระนาบเดียวกัน และ Connector ต้องไม่แตก", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบ ความสะอาด ของ FCT", "spec": "ต้องสะอาด ไม่มีฝุ่น และสิ่งแปลกปลอม", "method": "สายตา/สัมผัส" },
    { "no": 4, "item": "ตรวจสอบ Switch", "spec": "เครื่องต้องทำงานเมื่อใช้นิ้วสัมผัส Sensor", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบ Master OK", "spec": "ปกติ / OK", "method": "ทดสอบ" },
    { "no": 6, "item": "ตรวจสอบ Master NG", "spec": "ปกติ / NG", "method": "ทดสอบ" }
  ],
  "SISTHPAD": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "เปิดติด Software ทำงาน", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ Barcode", "spec": "สามารถ Scan serial ได้", "method": "ทดสอบ" },
    { "no": 3, "item": "ตรวจสอบ Camera", "spec": "ตำแหน่ง Mark ต้องตรงกัน", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบ Switch limit", "spec": "สามารถตรวจจับ PCB ได้", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบ Switch test", "spec": "กด Switch checker ทำงาน", "method": "ทดสอบ" }
  ],
  "SISFROM": [
    { "no": 1, "item": "ตรวจสอบ Power supply", "spec": "ต้องอยู่ระหว่าง 3.7-3.9 V.", "method": "วัดค่า" },
    { "no": 2, "item": "ตรวจสอบ สายไฟ ที่ Power supply", "spec": "สีแดง ต้องอยู่ที่ตำแหน่ง + / สีดำ ต้องอยู่ที่ตำแหน่ง -", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบ SW. 5 V.", "spec": "SW. 5 V. ต้องอยู่ตำแหน่ง OFF", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบ SW. 3.8 V.", "spec": "เมื่อเปิดใช้งาน SW. 3.8 V. ไฟ สีแดง ต้องติดสว่าง", "method": "สายตา" },
    { "no": 5, "item": "ตรวจสอบ SW. BOOT", "spec": "SW. BOOT ต้องอยู่ตำแหน่ง ON", "method": "สายตา" },
    { "no": 6, "item": "ตรวจสอบ ความสะอาดบริเวณ Jig", "spec": "ต้องสะอาด ไม่มีฝุ่น และสิ่งแปลกปลอม", "method": "สายตา/สัมผัส" },
    {
      // ในใบจริงหัวข้อนี้มี 4 บรรทัดย่อย ให้ลงจำนวนครั้งการใช้ Probe pin แต่ละจุด
      "no": 7, "item": "ตรวจสอบ Probe pin", "spec": "ต้องอยู่ระหว่าง 15,000-20,000", "method": "สายตา",
      "subs": [
        { "no": "7.1", "label": "Probe pin จุดที่ 1" },
        { "no": "7.2", "label": "Probe pin จุดที่ 2" },
        { "no": "7.3", "label": "Probe pin จุดที่ 3" },
        { "no": "7.4", "label": "Probe pin จุดที่ 4" }
      ]
    }
  ],
  // FJ-HD-2053 — ใบเดียวกับ SISFROM ทุกข้อ (อยู่ชีตที่ 2 ของไฟล์เดียวกัน)
  "SISFROM2": [
    { "no": 1, "item": "ตรวจสอบ Power supply", "spec": "ต้องอยู่ระหว่าง 3.7-3.9 V.", "method": "วัดค่า" },
    { "no": 2, "item": "ตรวจสอบ สายไฟ ที่ Power supply", "spec": "สีแดง ต้องอยู่ที่ตำแหน่ง + / สีดำ ต้องอยู่ที่ตำแหน่ง -", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบ SW. 5 V.", "spec": "SW. 5 V. ต้องอยู่ตำแหน่ง OFF", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบ SW. 3.8 V.", "spec": "เมื่อเปิดใช้งาน SW. 3.8 V. ไฟ สีแดง ต้องติดสว่าง", "method": "สายตา" },
    { "no": 5, "item": "ตรวจสอบ SW. BOOT", "spec": "SW. BOOT ต้องอยู่ตำแหน่ง ON", "method": "สายตา" },
    { "no": 6, "item": "ตรวจสอบ ความสะอาดบริเวณ Jig", "spec": "ต้องสะอาด ไม่มีฝุ่น และสิ่งแปลกปลอม", "method": "สายตา/สัมผัส" },
    {
      "no": 7, "item": "ตรวจสอบ Probe pin", "spec": "ต้องอยู่ระหว่าง 15,000-20,000", "method": "สายตา",
      "subs": [
        { "no": "7.1", "label": "Probe pin จุดที่ 1" },
        { "no": "7.2", "label": "Probe pin จุดที่ 2" },
        { "no": "7.3", "label": "Probe pin จุดที่ 3" },
        { "no": "7.4", "label": "Probe pin จุดที่ 4" }
      ]
    }
  ],
  /* ใบฉบับ 05-10-26 (6 ต.ค. 2026) — โรงงานเพิ่มข้อ "จำนวนการใช้งาน" แทรกกลางใบ แยก Left / Right
   * เกณฑ์ในใบเขียนว่า "ต้องไม่เกิน 100,000 และเมื่อถึง 95,000 ให้แจ้งหัวหน้างาน" ไม่มีขีด A-B
   * spec ที่นี่จึงเขียนช่วง 95,000-100,000 ไว้ให้ระบบอ่านเป็นข้อนับสะสม (ต่ำกว่า = ปกติ · ในช่วง = เหลือง · เกิน = แดง)
   * เลขข้อเดิมในใบเก่าย้ายตามแล้ว (Sensor 3->4 ฯลฯ) · Master OK/NG ที่ใบ MCU/TSU ตัดออก เก็บไว้เป็น "ลบ-6/7"
   * ดู docs/sis.md */
  "SISEOL": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ช่อง \"Products\" กับช่อง \"ConfigFile Path\" ต้องตรงกับรุ่นที่ผลิต", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ Probe pin", "spec": "ต้องไม่หัก ไม่งอ ไม่ยุบตัว อยู่ในระนาบเดียวกัน และ Connector ต้องไม่แตก", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบ Sensor", "spec": "ยื่นมือเข้าไปเครื่องต้องหยุดทำงาน", "method": "ทดสอบ" },
    { "no": 4, "item": "ตรวจสอบ Switch", "spec": "เครื่องต้องทำงานเมื่อใช้นิ้วสัมผัส Sensor", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบ ความสะอาด ของ FCT", "spec": "ต้องสะอาด ไม่มีฝุ่น และสิ่งแปลกปลอม", "method": "สายตา/สัมผัส" },
    { "no": 6, "item": "ตรวจสอบจำนวนการใช้งานของ Probe pin", "spec": SIS_PIN_SPEC, "method": "ลงตัวเลข", "subs": SIS_LR(6), "shotGroup": SIS_SHOT },
    { "no": 7, "item": "ตรวจสอบจำนวนการใช้งานของ Connector", "spec": SIS_CON_SPEC, "method": "ลงตัวเลข", "subs": SIS_LR(7), "shotGroup": SIS_SHOT },
    { "no": 8, "item": "ตรวจสอบ Master OK", "spec": "ปกติ / OK", "method": "ทดสอบ" },
    { "no": 9, "item": "ตรวจสอบ Master NG", "spec": "ปกติ / NG", "method": "ทดสอบ" }
  ],
  "SISMCU": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ช่อง \"Products\" กับช่อง \"ConfigFile Path\" ต้องตรงกับรุ่นที่ผลิต", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ Probe pin", "spec": "ต้องไม่หัก ไม่งอ ไม่ยุบตัว อยู่ในระนาบเดียวกัน และ Connector ต้องไม่แตก", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบจำนวนการใช้งานของ Probe pin", "spec": SIS_PIN_SPEC, "method": "ลงตัวเลข", "subs": SIS_LR(3), "shotGroup": SIS_SHOT },
    { "no": 4, "item": "ตรวจสอบ Sensor", "spec": "ยื่นมือเข้าไปเครื่องต้องหยุดทำงาน", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบ Switch", "spec": "เครื่องต้องทำงานเมื่อใช้นิ้วสัมผัส Sensor", "method": "ทดสอบ" },
    { "no": 6, "item": "ตรวจสอบ ความสะอาด ของ FCT", "spec": "ต้องสะอาด ไม่มีฝุ่น และสิ่งแปลกปลอม", "method": "สายตา/สัมผัส" }
  ],
  "SISTSU": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ช่อง \"Products\" กับช่อง \"ConfigFile Path\" ต้องตรงกับรุ่นที่ผลิต", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ Probe pin", "spec": "ต้องไม่หัก ไม่งอ ไม่ยุบตัว อยู่ในระนาบเดียวกัน และ Connector ต้องไม่แตก", "method": "สายตา" },
    { "no": 3, "item": "ตรวจสอบจำนวนการใช้งานของ Probe pin", "spec": SIS_PIN_SPEC, "method": "ลงตัวเลข", "subs": SIS_LR(3), "shotGroup": SIS_SHOT },
    { "no": 4, "item": "ตรวจสอบจำนวนการใช้งานของ Connector", "spec": SIS_CON_SPEC, "method": "ลงตัวเลข", "subs": SIS_LR(4), "shotGroup": SIS_SHOT },
    { "no": 5, "item": "ตรวจสอบ Sensor", "spec": "ยื่นมือเข้าไปเครื่องต้องหยุดทำงาน", "method": "ทดสอบ" },
    { "no": 6, "item": "ตรวจสอบ Switch", "spec": "เครื่องต้องทำงานเมื่อใช้นิ้วสัมผัส Sensor", "method": "ทดสอบ" },
    { "no": 7, "item": "ตรวจสอบ ความสะอาด ของ FCT", "spec": "ต้องสะอาด ไม่มีฝุ่น และสิ่งแปลกปลอม", "method": "สายตา/สัมผัส" }
  ],
  "SISOQC": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ช่อง \"LoadExcel\" ต้องตรงกับรุ่นที่ผลิต", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ Box control", "spec": "สามารถเชื่อมต่อ Comport กับ PC", "method": "ทดสอบ" },
    { "no": 3, "item": "ตรวจสอบ สายไฟ", "spec": "ไม่ขาด-ไม่ชำรุด", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบ Scan barcode", "spec": "สามารถสแกน Serial ได้", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบ Power supply", "spec": "12 ± 0.5 Volt", "method": "วัดค่า" },
    { "no": 6, "item": "ตรวจสอบ Master OK", "spec": "ปกติ / OK", "method": "ทดสอบ" },
    { "no": 7, "item": "ตรวจสอบ Master NG", "spec": "ปกติ / NG", "method": "ทดสอบ" }
  ],
  // OQC 3DPA — ใบเดียวกับ SISOQC (OQC 3BWT) ทุกข้อ (8 ต.ค. 2026)
  "SISOQC3": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ช่อง \"LoadExcel\" ต้องตรงกับรุ่นที่ผลิต", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ Box control", "spec": "สามารถเชื่อมต่อ Comport กับ PC", "method": "ทดสอบ" },
    { "no": 3, "item": "ตรวจสอบ สายไฟ", "spec": "ไม่ขาด-ไม่ชำรุด", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบ Scan barcode", "spec": "สามารถสแกน Serial ได้", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบ Power supply", "spec": "12 ± 0.5 Volt", "method": "วัดค่า" },
    { "no": 6, "item": "ตรวจสอบ Master OK", "spec": "ปกติ / OK", "method": "ทดสอบ" },
    { "no": 7, "item": "ตรวจสอบ Master NG", "spec": "ปกติ / NG", "method": "ทดสอบ" }
  ],
  // FJ-HD-2069 — ใบ OQC อีกใบ (ชีตที่ 2) ไม่มีข้อ Power supply และมีแค่ 6 ข้อ
  "SISOQC2": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ช่อง \"LoadExcel\" ต้องตรงกับรุ่นที่ผลิต", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ Box control", "spec": "สามารถเชื่อมต่อ Comport กับ PC", "method": "ทดสอบ" },
    { "no": 3, "item": "ตรวจสอบ สายไฟ", "spec": "ไม่ขาด-ไม่ชำรุด", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบ Scan barcode", "spec": "สามารถสแกน Serial ได้", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบ Master OK", "spec": "ปกติ / OK", "method": "ทดสอบ" },
    { "no": 6, "item": "ตรวจสอบ Master NG", "spec": "ปกติ / NG", "method": "ทดสอบ" }
  ],
  // OQC 27M CRV NO.2 — ใบเดียวกับ SISOQC2 ทุกข้อ (8 ต.ค. 2026)
  "SISOQC4": [
    { "no": 1, "item": "ตรวจสอบ Program", "spec": "ช่อง \"LoadExcel\" ต้องตรงกับรุ่นที่ผลิต", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ Box control", "spec": "สามารถเชื่อมต่อ Comport กับ PC", "method": "ทดสอบ" },
    { "no": 3, "item": "ตรวจสอบ สายไฟ", "spec": "ไม่ขาด-ไม่ชำรุด", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบ Scan barcode", "spec": "สามารถสแกน Serial ได้", "method": "ทดสอบ" },
    { "no": 5, "item": "ตรวจสอบ Master OK", "spec": "ปกติ / OK", "method": "ทดสอบ" },
    { "no": 6, "item": "ตรวจสอบ Master NG", "spec": "ปกติ / NG", "method": "ทดสอบ" }
  ],
  "SISSCREW": [
    { "no": 1, "item": "ตรวจสอบ JIG", "spec": "อยู่ในสภาพสมบูรณ์", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ SW. All", "spec": "ทำงานปกติ", "method": "ทดสอบ" },
    { "no": 3, "item": "ตรวจสอบ Machine", "spec": "ทำงานปกติ", "method": "ทดสอบ" },
    { "no": 4, "item": "ตรวจสอบใส้กรองเศษสกรู", "spec": "ต้องสะอาด", "method": "สายตา" },
    { "no": 5, "item": "ตรวจสอบแรงดันลม", "spec": "Limit 0.4 Mpa - 0.6 Mpa", "method": "วัดค่า" },
    // ในใบจริงกำกับไว้ว่าหัวข้อนี้ตรวจสัปดาห์ละ 1 ครั้ง (เริ่ม 17/07/2025) วันอื่นใส่ "-" ได้
    { "no": 6, "item": "ตรวจสอบ Pakayoke เครื่อง Auto screw", "spec": "ยิง Screw ไม่ครบ 3 ตำแหน่ง เครื่องต้อง Alarm (ตรวจสัปดาห์ละ 1 ครั้ง)", "method": "ทดสอบ" }
  ],
  // ใบ F-EN-071 ของ battery/bracket — 3 ข้อ ต่างจากใบ F-EN-005 ทั้งหมด
  "SISINSBAT71": [
    { "no": 1, "item": "ตรวจสอบ JIG", "spec": "อยู่ในสภาพสมบูรณ์", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ Machine", "spec": "ทำงานปกติ", "method": "ทดสอบ" },
    { "no": 3, "item": "ตรวจสอบ Pakayoke เครื่อง Auto screw", "spec": "ยิง Screw ไม่ครบ 1 ตำแหน่ง เครื่องต้อง Alarm", "method": "ทดสอบ" }
  ],
  "SISINSBRK71": [
    { "no": 1, "item": "ตรวจสอบ JIG", "spec": "อยู่ในสภาพสมบูรณ์", "method": "สายตา" },
    { "no": 2, "item": "ตรวจสอบ Machine", "spec": "ทำงานปกติ", "method": "ทดสอบ" },
    { "no": 3, "item": "ตรวจสอบ Pakayoke เครื่อง Auto screw", "spec": "ยิง Screw ไม่ครบ 3 ตำแหน่ง เครื่องต้อง Alarm", "method": "ทดสอบ" }
  ],
  "SISINSCOV": [
    {
      /* ข้อ 1 กินแถว Excel 7-8 ข้อ 2 กินแถว 9-11 — ในไฟล์ช่องเลขข้อถูก merge คร่อมแถวไว้
       * แต่ "ช่องติ๊กของแต่ละวัน" ไม่ได้ merge (L7/L8 แยกกัน) = ต้องติ๊กบรรทัดละครั้ง
       * ข้อ 2 มีเลข 1/2/3 กำกับในใบ ส่วนข้อ 1 ไม่มีเลขกำกับ แต่ก็ติ๊กแยก 2 บรรทัดเหมือนกัน */
      "no": 1, "item": "ตรวจสอบ Monitor controler", "spec": "ตรวจครบทั้ง 2 บรรทัดตามใบจริง", "method": "สายตา",
      "subs": [
        { "no": "1.1", "label": "สายไฟที่ Connector ต้องไม่หลุด ไม่หลวม" },
        { "no": "1.2", "label": "Program ถูกต้อง" }
      ]
    },
    {
      /* ในใบจริง (ชีต Cover/battery/bracket ของ sisscrew.xls) หัวข้อนี้แยกเป็น 3 บรรทัด
       * มีเลข 1/2/3 กำกับช่องตรวจของแต่ละบรรทัด = ต้องติ๊ก 3 จุด ไม่ใช่จุดเดียว
       * subRows ในแผนที่ฟอร์มจึงมี 2.1/2.2/2.3 ชี้แถวละบรรทัด (2.1 ใช้แถวเดียวกับหัวข้อหลัก) */
      "no": 2, "item": "ตรวจสอบ Machine screw feeder", "spec": "ตรวจครบทั้ง 3 บรรทัดตามใบจริง", "method": "สายตา",
      "subs": [
        { "no": "2.1", "label": "SW. Power ON ไฟต้องติด" },
        { "no": "2.2", "label": "Spring stopper ต้องไม่หย่อน ไม่ขาด" },
        { "no": "2.3", "label": "Connector ต้องไม่หลุด ไม่หลวม" }
      ]
    },
    { "no": 3, "item": "ตรวจสอบปลาย Bix", "spec": "ปลายรูปทรงแฉก ไม่เสียรูป", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบ Pakayoke เครื่อง Auto screw", "spec": "ยิง Screw ไม่ครบทุกตำแหน่ง เครื่องต้อง Alarm", "method": "ทดสอบ" }
  ],
  "SISINSBAT": [
    {   // 2 บรรทัดย่อยเหมือนใบ Cover — ดูคำอธิบายที่ SISINSCOV
      "no": 1, "item": "ตรวจสอบ Monitor controler", "spec": "ตรวจครบทั้ง 2 บรรทัดตามใบจริง", "method": "สายตา",
      "subs": [
        { "no": "1.1", "label": "สายไฟที่ Connector ต้องไม่หลุด ไม่หลวม" },
        { "no": "1.2", "label": "Program ถูกต้อง" }
      ]
    },
    {   // 3 บรรทัดย่อยเหมือนใบ Cover — ดูคำอธิบายที่ SISINSCOV
      "no": 2, "item": "ตรวจสอบ Machine screw feeder", "spec": "ตรวจครบทั้ง 3 บรรทัดตามใบจริง", "method": "สายตา",
      "subs": [
        { "no": "2.1", "label": "SW. Power ON ไฟต้องติด" },
        { "no": "2.2", "label": "Spring stopper ต้องไม่หย่อน ไม่ขาด" },
        { "no": "2.3", "label": "Connector ต้องไม่หลุด ไม่หลวม" }
      ]
    },
    { "no": 3, "item": "ตรวจสอบปลาย Bix", "spec": "ปลายรูปทรงแฉก ไม่เสียรูป", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบ Pakayoke เครื่อง Auto screw", "spec": "ยิง Screw ไม่ครบทุกตำแหน่ง เครื่องต้อง Alarm", "method": "ทดสอบ" }
  ],
  "SISINSBRK": [
    {   // 2 บรรทัดย่อยเหมือนใบ Cover — ดูคำอธิบายที่ SISINSCOV
      "no": 1, "item": "ตรวจสอบ Monitor controler", "spec": "ตรวจครบทั้ง 2 บรรทัดตามใบจริง", "method": "สายตา",
      "subs": [
        { "no": "1.1", "label": "สายไฟที่ Connector ต้องไม่หลุด ไม่หลวม" },
        { "no": "1.2", "label": "Program ถูกต้อง" }
      ]
    },
    {   // 3 บรรทัดย่อยเหมือนใบ Cover — ดูคำอธิบายที่ SISINSCOV
      "no": 2, "item": "ตรวจสอบ Machine screw feeder", "spec": "ตรวจครบทั้ง 3 บรรทัดตามใบจริง", "method": "สายตา",
      "subs": [
        { "no": "2.1", "label": "SW. Power ON ไฟต้องติด" },
        { "no": "2.2", "label": "Spring stopper ต้องไม่หย่อน ไม่ขาด" },
        { "no": "2.3", "label": "Connector ต้องไม่หลุด ไม่หลวม" }
      ]
    },
    { "no": 3, "item": "ตรวจสอบปลาย Bix", "spec": "ปลายรูปทรงแฉก ไม่เสียรูป", "method": "สายตา" },
    { "no": 4, "item": "ตรวจสอบ Pakayoke เครื่อง Auto screw", "spec": "ยิง Screw ไม่ครบทุกตำแหน่ง เครื่องต้อง Alarm", "method": "ทดสอบ" }
  ],
};
/* ใบเช็คของกลุ่มพื้นที่ ALL MACHINE — เครื่องทุกตัวของยี่ห้อเดียวกันใช้ชุดเดียวกัน
 * (อ่านมาจากใบจริงด้วย zones/ALLMACHINE/extract_ict.js แล้วเก็บเป็น .json — ไม่ได้พิมพ์มือ)
 * แก้ข้อในใบ = แก้ที่ใบ .xlsx แล้ว extract ใหม่ ไม่ใช่มาแก้ตรงนี้ */
Object.assign(CHECKLISTS, allMachine.CHECKLISTS);
// ---------- JSON file storage ----------
const crypto = require("crypto");
function hashPw(pw, salt) {
  salt = salt || crypto.randomBytes(8).toString("hex");
  const h = crypto.pbkdf2Sync(String(pw), salt, 10000, 32, "sha256").toString("hex");
  return `${salt}:${h}`;
}
function verifyPw(pw, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt] = stored.split(":");
  return hashPw(pw, salt) === stored;
}
/* ตรวจรหัสผ่านแบบไม่บล็อก event loop (4 ก.ย. 2026)
 * pbkdf2Sync 10,000 รอบ กิน ~65 ms และเป็น **sync** — 80 คนกดเข้าระบบพร้อมกันตอนต้นกะ
 * จึงต่อคิวกันหมด วัดได้ 5.4 วินาที และทั้งเซิร์ฟเวอร์หยุดรับงานอื่นระหว่างนั้นด้วย
 * ตัวนี้ใช้ pbkdf2 แบบ callback ซึ่งวิ่งบน threadpool ของ libuv = ขนานกันได้จริง
 * ⚠ ความแข็งของรหัสเท่าเดิมเป๊ะ (อัลกอริทึม/จำนวนรอบ/salt เหมือนกัน) แค่ไม่บล็อก
 * ใช้เฉพาะเส้น login ที่โดนพร้อมกันหลายคน — ที่อื่นยังใช้ verifyPw เดิม ไม่ต้องแก้ตาม */
function verifyPwAsync(pw, stored) {
  return new Promise((resolve) => {
    if (!stored || !stored.includes(":")) return resolve(false);
    const [salt, want] = stored.split(":");
    crypto.pbkdf2(String(pw), salt, 10000, 32, "sha256", (err, buf) => {
      resolve(!err && buf.toString("hex") === want);
    });
  });
}
function newToken() { return crypto.randomBytes(24).toString("hex"); }

/* ---------- ความยาวรหัสผ่านขั้นต่ำ ----------
 * ของเดิมรับ 3 ตัว - บัญชีเก่าที่ตั้งไว้แล้วยังใช้ได้ตามเดิม ไม่ไปยุ่ง
 * แต่รหัส "ที่ตั้งใหม่" ตั้งแต่นี้ไป ขอ 4 ตัวขึ้นไป (หน้างานพิมพ์บนจอสัมผัส ยาวกว่านี้จะทรมาน) */
const PW_MIN = 4;
function pwProblem(pw) {
  pw = String(pw || "");
  if (pw.length < PW_MIN) return `รหัสผ่านต้องยาวอย่างน้อย ${PW_MIN} ตัว`;
  if (pw.length > 72) return "รหัสผ่านยาวเกินไป";
  return null;
}
// รหัสชั่วคราวที่ผู้ดูแลกดรีเซ็ตให้ - อ่านออกเสียงบอกกันหน้างานได้ ไม่มีตัวที่สับสน (0/O/1/l/I)
function tempPassword() {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 8; i++) out += A[crypto.randomBytes(1)[0] % A.length];
  return out;
}
// เตะทุก session ของคนนี้ออก (ใช้ตอนเปลี่ยน/รีเซ็ตรหัส) - keepToken = เครื่องที่กำลังทำอยู่
function dropSessionsOf(username, keepToken) {
  let n = 0;
  for (const t of Object.keys(store.sessions)) {
    if (t === keepToken) continue;
    if (store.sessions[t] && store.sessions[t].username === username) { delete store.sessions[t]; n++; }
  }
  return n;
}

/* ---------- กันเดารหัสรัว ๆ ----------
 * ไม่ล็อกบัญชีถาวร (โรงงานเดินกะ ล็อกทีเดียวคนเข้างานไม่ได้ทั้งกะ) - แค่หน่วงให้ช้าลง
 * นับแยกตาม "ชื่อผู้ใช้ + IP" และรีเซ็ตทันทีที่ล็อกอินถูก */
const loginFails = new Map();               // key -> {n, until}
const LOGIN_FREE_TRIES = 5;                 // 5 ครั้งแรกไม่หน่วง (พิมพ์ผิดปกติธรรมดา)
const LOGIN_MAX_WAIT = 60 * 1000;           // หน่วงสูงสุด 1 นาที
function loginKey(username, ip) { return String(username || "").toLowerCase() + "|" + (ip || ""); }
function loginBlockedFor(key) {
  const f = loginFails.get(key);
  if (!f || !f.until) return 0;
  const left = f.until - Date.now();
  if (left <= 0) { f.until = 0; return 0; }
  return Math.ceil(left / 1000);
}
function loginFailed(key) {
  const f = loginFails.get(key) || { n: 0, until: 0 };
  f.n++;
  if (f.n > LOGIN_FREE_TRIES)
    f.until = Date.now() + Math.min(LOGIN_MAX_WAIT, 5000 * Math.pow(2, f.n - LOGIN_FREE_TRIES - 1));
  loginFails.set(key, f);
}
function loginOK(key) { loginFails.delete(key); }
// เก็บกวาดคีย์เก่า ไม่ให้ Map โตเรื่อย ๆ
const _loginSweep = setInterval(() => {
  const now = Date.now();
  for (const [k, f] of loginFails) if (!f.until || f.until + 10 * 60 * 1000 < now) loginFails.delete(k);
}, 10 * 60 * 1000);
if (_loginSweep.unref) _loginSweep.unref();

let store = { records: [], seq: 0, guides: {}, mail: {}, passcodes: {}, users: [], sessions: {} };

// ---------- SQLite storage (built-in node:sqlite, ไม่ต้อง compile) ----------
// ถ้า Node รองรับ node:sqlite (v22+) ใช้ SQLite; ไม่งั้น fallback เป็น JSON ไฟล์เดิม
const DB_DIR = path.join(__dirname, "db");
if (!fs.existsSync(DB_DIR)) { try { fs.mkdirSync(DB_DIR, { recursive: true }); } catch {} }
const DB_FILE = path.join(DB_DIR, "data.db");
let db = null, USE_SQLITE = false;
// ลองใช้ SQLite แบบ synchronous: node:sqlite (Node 22+) หรือ better-sqlite3 (Node เก่าได้ ถ้าลงไว้)
try {
  const { DatabaseSync } = require("node:sqlite");
  db = new DatabaseSync(DB_FILE);
  USE_SQLITE = true;
} catch (e1) {
  try {
    const Better = require("better-sqlite3");
    db = new Better(DB_FILE);
    USE_SQLITE = true;
  } catch (e2) {
    USE_SQLITE = false; // ไม่มี SQLite driver -> ใช้ JSON
    /* ⛔ มี db/data.db อยู่แล้วแต่เปิดไม่ได้ = ห้ามไปใช้ data.json ต่อเงียบ ๆ (30 ก.ย. 2026 — ตอนย้าย Node 20 → 22)
     * เดิมตกไปโหมด JSON ทันที: จอว่างเหมือนข้อมูลหายหมด และใบที่บันทึกใหม่ไปลง data.json ไม่ใช่ data.db
     * ตอนนี้หยุดเลยพร้อมบอกเหตุ — watchdog จะลองเปิดซ้ำและข้อความนี้อยู่ใน server.out.log
     * เคสที่เจอได้จริง: Node ที่ไม่มี node:sqlite (<22) + better-sqlite3 ที่ build ไว้กับ Node คนละรุ่น → แก้ด้วย npm rebuild better-sqlite3 */
    if (fs.existsSync(DB_FILE)) {
      console.error(`[db] ⛔ เปิด ${DB_FILE} ไม่ได้ — ไม่เปิดเซิร์ฟเวอร์ (กันข้อมูลไปลง data.json แทน)\n` +
        `     node:sqlite: ${e1 && e1.message}\n     better-sqlite3: ${e2 && String(e2.message).split("\n")[0]}\n` +
        `     แก้: ใช้ Node 22+ หรือสั่ง  npm rebuild better-sqlite3  แล้วเปิดใหม่`);
      process.exit(1);
    }
  }
}
if (USE_SQLITE) {
  /* WAL (30 ก.ย. 2026) — เดิมโหมด DELETE: ทุกครั้งที่เขียน ไฟล์ทั้งก้อนถูกล็อก คนอ่านต้องรอ
   * WAL = อ่านกับเขียนไม่บล็อกกัน (หน้า OEE/Line stop อ่านตาราง auto1/line_stop อยู่ตลอดขณะที่มีคนบันทึกใบ)
   * ⚠ ตั้งแต่นี้ข้อมูลล่าสุดอาจยังอยู่ใน db/data.db-wal — **ห้ามก๊อป data.db เปล่า ๆ ไปเป็นไฟล์สำรอง**
   *   ใช้ปุ่ม "สำรองตอนนี้" (VACUUM INTO ได้ไฟล์เดียวครบ) หรือหยุด server ก่อนแล้วค่อยก๊อป (ปิดสะอาด = รวม wal ให้เอง)
   *   กู้คืนด้วยไฟล์สำรอง: หยุด server → ลบ data.db-wal / data.db-shm ทิ้ง → ก๊อปทับ data.db → เปิดใหม่ */
  try { db.exec("PRAGMA journal_mode=WAL"); } catch (e) { console.error("[db] เปิด WAL ไม่ได้:", e.message); }
  db.exec(`
    CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, data TEXT);
    CREATE TABLE IF NOT EXISTS users (username TEXT PRIMARY KEY COLLATE NOCASE, data TEXT);
    CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS spare_kv (k TEXT PRIMARY KEY, v TEXT);
  `);
  createDbViews();
}

// สร้าง View สำหรับเปิดดูข้อมูลใน DB Browser ให้อ่านง่าย (แยกคอลัมน์ + ภาษาไทย)
// ไม่กระทบข้อมูลจริง — เป็นแค่ "มุมมอง" ลบทิ้งได้ตลอด
function createDbViews() {
  try {
    // ตาราง lookup: code -> ชื่อไทย + กลุ่ม + ลำดับ (รวม code เก่าที่เลิกใช้แล้ว)
    const ALIAS = { CUTTING: "MILLING" }; // code เก่า -> code ปัจจุบัน
    const rows = MACHINES.map((m, i) =>
      `SELECT '${m.code}' AS code,'${m.name.replace(/'/g, "''")}' AS mname,'${m.group || ""}' AS mgroup,${i} AS morder`
    );
    // เพิ่ม alias ของ code เก่า ให้ชี้ไปเครื่องปัจจุบัน
    Object.keys(ALIAS).forEach((old) => {
      const t = MACHINES.find((m) => m.code === ALIAS[old]);
      if (t) rows.push(`SELECT '${old}','${t.name.replace(/'/g, "''")}','${t.group || ""}',${MACHINES.indexOf(t)}`);
    });
    const LK = "(" + rows.join(" UNION ALL ") + ")";

    db.exec(`DROP VIEW IF EXISTS v_records; DROP VIEW IF EXISTS v_items;
             DROP VIEW IF EXISTS v_users; DROP VIEW IF EXISTS v_summary;`);

    // 1) บันทึกการตรวจเช็ค (1 แถว = 1 การบันทึก)
    db.exec(`CREATE VIEW v_records AS
      SELECT r.id AS "รหัส",
        m.mgroup AS "กลุ่ม",
        IFNULL(m.mname, json_extract(r.data,'$.machine')) AS "เครื่องจักร",
        json_extract(r.data,'$.date') AS "วันที่ตรวจ",
        json_extract(r.data,'$.operator') AS "ผู้ตรวจ",
        json_extract(r.data,'$.created_by') AS "ผู้บันทึก",
        (SELECT COUNT(*) FROM json_each(r.data,'$.items')
           WHERE IFNULL(json_extract(value,'$.result'),'')<>'' OR IFNULL(json_extract(value,'$.value'),'')<>'') AS "กรอกแล้ว",
        (SELECT COUNT(*) FROM json_each(r.data,'$.items')) AS "ข้อทั้งหมด",
        (SELECT COUNT(*) FROM json_each(r.data,'$.items') WHERE json_extract(value,'$.result')='X') AS "NG",
        CASE WHEN IFNULL(json_extract(r.data,'$.approved_by'),'')='' THEN 'รออนุมัติ' ELSE 'อนุมัติแล้ว' END AS "สถานะ",
        json_extract(r.data,'$.approved_by') AS "ผู้อนุมัติ",
        datetime(json_extract(r.data,'$.approved_at'),'localtime') AS "เวลาอนุมัติ",
        json_extract(r.data,'$.note') AS "หมายเหตุ",
        datetime(json_extract(r.data,'$.created_at'),'localtime') AS "เวลาบันทึก",
        datetime(json_extract(r.data,'$.updated_at'),'localtime') AS "เวลาแก้ไขล่าสุด",
        json_extract(r.data,'$.updated_by') AS "ผู้แก้ไขล่าสุด",
        json_extract(r.data,'$.created_by_ip') AS "IP"
      FROM records r LEFT JOIN ${LK} m ON m.code = json_extract(r.data,'$.machine')`);

    // 2) รายข้อตรวจ (1 แถว = 1 ข้อ)
    db.exec(`CREATE VIEW v_items AS
      SELECT r.id AS "รหัสบันทึก",
        m.mgroup AS "กลุ่ม",
        IFNULL(m.mname, json_extract(r.data,'$.machine')) AS "เครื่องจักร",
        json_extract(r.data,'$.date') AS "วันที่ตรวจ",
        json_extract(j.value,'$.no') AS "ข้อที่",
        json_extract(j.value,'$.item') AS "รายการตรวจ",
        json_extract(j.value,'$.result') AS "ผล",
        CASE json_extract(j.value,'$.result')
          WHEN 'O' THEN 'ปกติ' WHEN 'X' THEN 'ผิดปกติ (NG)'
          WHEN '-' THEN 'ไม่ได้ใช้งาน' WHEN '⊗' THEN 'แก้ไขแล้ว'
          ELSE 'ยังไม่กรอก' END AS "ความหมาย",
        json_extract(j.value,'$.value') AS "ค่าที่วัดได้",
        json_extract(r.data,'$.operator') AS "ผู้ตรวจ"
      FROM records r, json_each(r.data,'$.items') j
      LEFT JOIN ${LK} m ON m.code = json_extract(r.data,'$.machine')`);

    // 3) ผู้ใช้ (ไม่รวม guest)
    db.exec(`CREATE VIEW v_users AS
      SELECT username AS "ชื่อผู้ใช้",
        json_extract(data,'$.displayName') AS "ชื่อที่แสดง",
        json_extract(data,'$.emoji') AS "อีโมจิ",
        CASE json_extract(data,'$.role')
          WHEN 'admin' THEN 'ผู้ดูแลระบบ'
          WHEN 'leader' THEN (CASE WHEN json_extract(data,'$.supervisor')=1 THEN 'Supervisor' ELSE 'หัวหน้า' END)
          WHEN 'member' THEN 'สมาชิก' WHEN 'guest' THEN 'ผู้เยี่ยมชม'
          ELSE json_extract(data,'$.role') END AS "สิทธิ์",
        CASE WHEN json_extract(data,'$.approved')=1 THEN 'อนุมัติแล้ว' ELSE 'รออนุมัติ' END AS "สถานะบัญชี",
        json_extract(data,'$.status') AS "สถานะ",
        datetime(json_extract(data,'$.created_at'),'localtime') AS "สมัครเมื่อ"
      FROM users WHERE IFNULL(json_extract(data,'$.guest'),0)=0`);

    // 4) สรุปรายเดือน x เครื่อง
    db.exec(`CREATE VIEW v_summary AS
      SELECT substr(json_extract(r.data,'$.date'),1,7) AS "เดือน",
        m.mgroup AS "กลุ่ม",
        IFNULL(m.mname, json_extract(r.data,'$.machine')) AS "เครื่องจักร",
        COUNT(*) AS "จำนวนครั้งที่ตรวจ",
        SUM(CASE WHEN IFNULL(json_extract(r.data,'$.approved_by'),'')<>'' THEN 1 ELSE 0 END) AS "อนุมัติแล้ว",
        SUM(CASE WHEN IFNULL(json_extract(r.data,'$.approved_by'),'')='' THEN 1 ELSE 0 END) AS "รออนุมัติ",
        SUM((SELECT COUNT(*) FROM json_each(r.data,'$.items') WHERE json_extract(value,'$.result')='X')) AS "NG รวม"
      FROM records r LEFT JOIN ${LK} m ON m.code = json_extract(r.data,'$.machine')
      GROUP BY 1,2,3`);

    // ===== Spare Part =====
    db.exec(`DROP VIEW IF EXISTS v_spare_parts; DROP VIEW IF EXISTS v_spare_orders;
             DROP VIEW IF EXISTS v_spare_history;`);

    // 5) อะไหล่คงคลัง
    db.exec(`CREATE VIEW v_spare_parts AS
      SELECT json_extract(j.value,'$.id')   AS "รหัส",
             CASE IFNULL(json_extract(j.value,'$.group'),'BOTH')
               WHEN 'AUTO1' THEN 'AUTOMATION 1'
               WHEN 'AUTO2' THEN 'AUTOMATION 2'
               WHEN 'EOL'   THEN 'EOL'
               WHEN 'COMMU' THEN 'COMMU'
               ELSE 'ใช้ได้ทั้ง 2 ไลน์' END AS "กลุ่ม",
             json_extract(j.value,'$.item') AS "รหัสอะไหล่",
             json_extract(j.value,'$.name') AS "ชื่ออะไหล่",
             json_extract(j.value,'$.qty')  AS "คงเหลือ",
             IFNULL(json_extract(j.value,'$.min'),0)  AS "ขั้นต่ำที่ควรมี",
             IFNULL(json_extract(j.value,'$.lead'),0) AS "Lead time (วัน)",
             CASE WHEN IFNULL(json_extract(j.value,'$.retired'),0) IN (1,'true') THEN 'เลิกใช้แล้ว'
                  ELSE 'ใช้อยู่' END        AS "การใช้งาน",
             CASE WHEN IFNULL(json_extract(j.value,'$.retired'),0) IN (1,'true') THEN '-'
                  WHEN IFNULL(json_extract(j.value,'$.qty'),0)=0 THEN 'หมด'
                  WHEN json_extract(j.value,'$.qty') <=
                       CASE WHEN IFNULL(json_extract(j.value,'$.min'),0)>0
                            THEN json_extract(j.value,'$.min') ELSE 3 END THEN 'ใกล้หมด'
                  ELSE 'ปกติ' END           AS "สถานะสต็อก",
             json_extract(j.value,'$.img')  AS "ไฟล์รูป"
      FROM spare_kv k, json_each(k.v) j WHERE k.k='parts'`);

    // 6) รายการสั่งซื้อ — แถวละใบในตาราง spare_order_rows ตั้งแต่ 16 พ.ย. 2026 (rowstore.js) เดิมอ่านก้อน spare_kv.orders
    db.exec("CREATE TABLE IF NOT EXISTS spare_order_rows (id INTEGER PRIMARY KEY, data TEXT)");
    db.exec("CREATE TABLE IF NOT EXISTS spare_hist_rows (id INTEGER PRIMARY KEY, data TEXT)");
    db.exec(`CREATE VIEW v_spare_orders AS
      SELECT json_extract(j.data,'$.id')       AS "รหัส",
             json_extract(j.data,'$.item')     AS "รหัสอะไหล่",
             json_extract(j.data,'$.name')     AS "ชื่ออะไหล่",
             json_extract(j.data,'$.qty')      AS "จำนวน",
             json_extract(j.data,'$.priority') AS "ความเร่งด่วน",
             json_extract(j.data,'$.line')     AS "ไลน์",
             json_extract(j.data,'$.status')   AS "สถานะ",
             json_extract(j.data,'$.by')       AS "ผู้สั่ง",
             datetime(json_extract(j.data,'$.at'),'localtime')      AS "วันที่สั่ง",
             datetime(json_extract(j.data,'$.updated'),'localtime') AS "อัปเดตล่าสุด"
      FROM spare_order_rows j ORDER BY j.id DESC`);

    // 7) ประวัติการเบิก — แถวละรายการใน spare_hist_rows ตั้งแต่ 16 พ.ย. 2026
    db.exec(`CREATE VIEW v_spare_history AS
      SELECT json_extract(j.data,'$.id')   AS "รหัส",
             json_extract(j.data,'$.item') AS "รหัสอะไหล่",
             json_extract(j.data,'$.name') AS "ชื่ออะไหล่",
             json_extract(j.data,'$.qty')  AS "จำนวนที่เบิก",
             json_extract(j.data,'$.by')   AS "ผู้เบิก",
             datetime(json_extract(j.data,'$.at'),'localtime') AS "วันที่เบิก"
      FROM spare_hist_rows j ORDER BY j.id DESC`);
  } catch (e) {
    console.log("[db-views] สร้าง view ไม่ได้ (ไม่กระทบการใช้งาน):", e.message);
  }
}

function migrateJsonToSqlite() {
  // ถ้ามี data.json เดิม และ SQLite ยังว่าง -> ย้ายข้อมูลเข้า (ครั้งเดียว)
  if (!USE_SQLITE) return;
  const count = db.prepare("SELECT COUNT(*) c FROM records").get().c
    + db.prepare("SELECT COUNT(*) c FROM users").get().c
    + db.prepare("SELECT COUNT(*) c FROM kv").get().c;
  if (count > 0) return; // มีข้อมูลใน SQLite แล้ว ไม่ย้ายซ้ำ
  if (!fs.existsSync(DATA_FILE)) return;
  try {
    const old = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    const insR = db.prepare("INSERT OR REPLACE INTO records(id,data) VALUES(?,?)");
    (old.records || []).forEach((r) => insR.run(r.id, JSON.stringify(r)));
    const insU = db.prepare("INSERT OR REPLACE INTO users(username,data) VALUES(?,?)");
    (old.users || []).forEach((u) => insU.run(u.username, JSON.stringify(u)));
    const insK = db.prepare("INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)");
    ["seq", "guides", "mail", "passcodes", "sessions", "netExportPath", "netExportEnabled", "netExportLast", "netExportKey"].forEach((k) => {
      if (old[k] !== undefined) insK.run(k, JSON.stringify(old[k]));
    });
    // backup ไฟล์เดิมกันพลาด
    try { fs.renameSync(DATA_FILE, DATA_FILE + ".migrated"); } catch {}
    console.log("[db] ย้ายข้อมูลจาก data.json เข้า SQLite แล้ว");
  } catch (e) { console.error("[db] migrate error:", e.message); }
}

function load() {
  if (USE_SQLITE) {
    migrateJsonToSqlite();
    /* ใบ Daily: แรมเก็บแค่ HOT_MONTHS เดือนล่าสุด (16 พ.ย. 2026 — มองอนาคต 10 ปี) · ใบเก่ากว่านั้นอยู่ใน DB อ่านเมื่อขอ
     * ดูหัวข้อ "ใบ Daily ช่วงร้อน" ใต้ save() · ⚠ _savedRecords ข้างล่างต้องเป็นชุดเดียวกับ store.records เสมอ
     *   (save() ลบแถวที่อยู่ใน _savedRecords แต่ไม่อยู่ใน store.records — ถ้าแคชมีใบเก่า ใบเก่าจะถูกลบทิ้ง) */
    ensureRecordIndexes();
    HOT_FROM = hotFromDate();
    store.records = db.prepare(`SELECT data FROM records WHERE ${REC_DATE} >= ? OR ${REC_DATE} IS NULL ORDER BY id`).all(HOT_FROM)
      .map((r) => JSON.parse(r.data));
    {
      const cold = db.prepare(`SELECT COUNT(*) n FROM records WHERE ${REC_DATE} < ?`).get(HOT_FROM).n;
      if (cold) console.log(`[records] ในแรม ${store.records.length} ใบ (ตั้งแต่ ${HOT_FROM}) · ใบเก่ากว่านั้น ${cold} ใบอยู่ใน DB อ่านเมื่อขอ`);
    }
    store.users = db.prepare("SELECT data FROM users").all().map((r) => JSON.parse(r.data));
    // ตั้งค่าเริ่มต้นของแคชให้ตรงกับสิ่งที่เพิ่งอ่านจาก DB มา ป้องกันไม่ให้ save() ครั้งแรก
    // หลัง load() เขียนทับทุกแถวโดยไม่จำเป็น (ดูคอมเมนต์ที่ save())
    _savedRecords = new Map(store.records.map((r) => [r.id, JSON.stringify(r)]));
    _savedUsers = new Map(store.users.map((u) => [u.username, JSON.stringify(u)]));
    const kv = {};
    db.prepare("SELECT k,v FROM kv").all().forEach((row) => { try { kv[row.k] = JSON.parse(row.v); _savedKv.set(row.k, row.v); } catch (e) { logSwallow("kv." + row.k + " อ่านไม่ออก", e); } });
    store.seq = kv.seq || 0;
    store.guides = kv.guides || {};
    // ค่าลับถูกเข้ารหัสตอนเขียน (secrets.js) — เปิดออกตอนอ่าน ใน memory เป็นตัวอักษรปกติเสมอ
    store.mail = secrets.openMail(kv.mail || {});
    store.passcodes = secrets.openMap(kv.passcodes || {});
    store.qrTokens = secrets.openMap(kv.qrTokens || {});        // รหัสลับใน QR ของแต่ละเครื่อง (ดู qrTokenOf)
    if (secrets.failCount()) console.error(`[secrets] ⚠ ถอดรหัสไม่ได้ ${secrets.failCount()} ค่า — config.local.json (secretKey) ไม่ตรงกับ DB นี้? รหัสเครื่อง/โทเคน QR จะใช้ไม่ได้`);
    store.machineNames = kv.machineNames || {};// ชื่อเครื่องที่แก้จากหน้าเว็บ ทับ name ใน MACHINES (ดู applyMachineNames)
    store.sessions = kv.sessions || {};
    ["netExportPath", "netExportEnabled", "netExportLast", "netExportKey", "spareQrPath", "dbBackupLast", "dbBackupNet", "checklistEdit", "auto1Path", "checklistMeta", "supSign", "machineOrder", "userSeed", "probeEdit"].forEach((k) => { if (kv[k] !== undefined) store[k] = kv[k]; });
  } else {
    try { store = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); }
    catch { store = { records: [], seq: 0, guides: {}, mail: {}, passcodes: {}, users: [], sessions: {} }; }
    store.guides = store.guides || {}; store.mail = store.mail || {};
    store.passcodes = store.passcodes || {}; store.users = store.users || []; store.sessions = store.sessions || {};
    store.qrTokens = store.qrTokens || {};
    store.machineNames = store.machineNames || {};
  }
  // ที่อยู่โฟลเดอร์ log ดิบของ Automation 1 (ICT/FCT) — ถ้ายังไม่เคยตั้ง ใช้ค่าเริ่มต้นของโมดูล
  if (store.auto1Path === undefined) store.auto1Path = auto1.DEFAULT_BASE;
  // ที่อยู่เริ่มต้นสำหรับเก็บรูป QR (ถ้ายังไม่เคยตั้ง)
  if (store.spareQrPath === undefined)
    store.spareQrPath = "\\\\200.100.100.18\\Engineer\\TEST-ENGINEER\\Automation ENG\\NONNYA\\QR_MAINATINCE\\QR_SPARE_PART";
  ensureAdmin();
  ensureUserZones();
  ensureProdAccounts();
  ensureMachinePasscodes();
  ensureMachineQrTokens();
  seedSisGuides();
  seedAllMachineGuides();
  // ทะเบียนชื่อพนักงาน — อ่านแบบไม่รอ (ถ้าอ่านช้าก็แค่ชื่อขึ้นทีหลังไม่กี่วินาที ไม่บล็อกการเปิดเครื่อง)
  loadEmpNames().catch((e) => console.log("[name-list] " + e.message));
}
/* รูปคู่มือของ SIS — ดึงมาจากคอลัมน์ "รูปภาพประกอบ" ในใบเช็คจริง (templates_xls/sis*.xls)
 * ด้วย xls_to_xlsx.ps1 + xls_images.js แล้วย่อขนาดด้วย jimp ไฟล์อยู่ใน uploads/
 * เติมให้เฉพาะเครื่องที่ยังไม่มีรูปเลย (ผู้ดูแลเพิ่ม/ลบเองทีหลังได้ ระบบจะไม่ทับ)
 * SISSCREW ไม่มีในนี้เพราะใบ Auto screw ไม่มีรูปประกอบ */
const SIS_GUIDES_SEED = {"SIS5G":{"1":["guide_SIS5G_4.png"],"2":["guide_SIS5G_1.png"],"3":["guide_SIS5G_2.png"],"4":["guide_SIS5G_5.png"],"6":["guide_SIS5G_3.png"]},"SISTHPAD":{"1":["guide_SISTHPAD_1.png","guide_SISTHPAD_2.png"],"2":["guide_SISTHPAD_3.png"],"3":["guide_SISTHPAD_6.png"],"4":["guide_SISTHPAD_5.png"],"5":["guide_SISTHPAD_4.png"]},"SISFROM":{"1":["guide_SISFROM_2.png"],"3":["guide_SISFROM_3.png"],"6":["guide_SISFROM_4.png"],"7":["guide_SISFROM_5.png","guide_SISFROM_1.png"]},"SISFROM2":{"1":["guide_SISFROM2_2.png"],"3":["guide_SISFROM2_3.png"],"6":["guide_SISFROM2_4.png"],"7":["guide_SISFROM2_5.png","guide_SISFROM2_1.png"]},"SISEOL":{"1":["guide_SISEOL_4.png","guide_SISEOL_5.png","guide_SISEOL_6.png"],"2":["guide_SISEOL_3.png"],"3":["guide_SISEOL_7.png"],"4":["guide_SISEOL_1.png"],"5":["guide_SISEOL_2.png"]},"SISMCU":{"1":["guide_SISMCU_1.png"],"2":["guide_SISMCU_2.png"],"3":["guide_SISMCU_4.png"],"4":["guide_SISMCU_3.png"],"5":["guide_SISMCU_5.png"]},"SISTSU":{"1":["guide_SISTSU_1.png"],"2":["guide_SISTSU_2.png"],"3":["guide_SISTSU_4.png"],"4":["guide_SISTSU_3.png"],"5":["guide_SISTSU_5.png"]},"SISOQC":{"1":["guide_SISOQC_2.png"],"7":["guide_SISOQC_1.png"]},"SISOQC4":{"1":["guide_SISOQC2_1544.png"],"2":["guide_SISOQC2_1545.png"],"3":["guide_SISOQC2_1546.png"],"4":["guide_SISOQC2_1547.png"]},"SISOQC3":{"1":["guide_SISOQC_1539.png"],"2":["guide_SISOQC_1540.png"],"3":["guide_SISOQC_1541.png"],"4":["guide_SISOQC_1542.png"],"5":["guide_SISOQC_1543.png"]},"SISOQC2":{"1":["guide_SISOQC2_2.png","guide_SISOQC2_3.png","guide_SISOQC2_4.png"],"6":["guide_SISOQC2_1.png"]},"SISSCREW":{},"SISINSCOV":{"1":["guide_SISINSCOV_2.png","guide_SISINSCOV_4.png","guide_SISINSCOV_5.png"],"2":["guide_SISINSCOV_1.png","guide_SISINSCOV_3.png"],"3":["guide_SISINSCOV_6.png"],"4":["guide_SISINSCOV_7.png"]},"SISINSBAT":{"1":["guide_SISINSBAT_4.png","guide_SISINSBAT_5.png"],"2":["guide_SISINSBAT_1.png","guide_SISINSBAT_3.png"],"3":["guide_SISINSBAT_2.png"],"4":["guide_SISINSBAT_6.png"]},"SISINSBRK":{"1":["guide_SISINSBRK_4.png","guide_SISINSBRK_5.png"],"2":["guide_SISINSBRK_1.png","guide_SISINSBRK_3.png"],"3":["guide_SISINSBRK_2.png"],"4":["guide_SISINSBRK_6.png"]}};
function seedSisGuides() {
  let n = 0;
  let maxId = 0;
  Object.values(store.guides || {}).forEach((l) => (l || []).forEach((g) => { if (+g.id > maxId) maxId = +g.id; }));
  Object.entries(SIS_GUIDES_SEED).forEach(([mc, byNo]) => {
    if ((store.guides[mc] || []).length) return;            // มีรูปอยู่แล้ว ไม่ยุ่ง
    const list = [];
    Object.keys(byNo).sort((a, b) => (+a) - (+b)).forEach((no) => {
      (byNo[no] || []).forEach((f) => {
        if (!fs.existsSync(path.join(UPLOAD_DIR, f))) return;  // ไฟล์หาย ก็ข้าม
        list.push({ id: ++maxId, file: f, caption: "", itemNo: String(no) });
        n++;
      });
    });
    if (list.length) store.guides[mc] = list;
  });
  if (n) { save(); console.log(`[guides] เติมรูปคู่มือ SIS ${n} รูป`); }
}
/* รูปคู่มือของ ICT / FCT / CUTTING — ดึงจากคอลัมน์ "รูปภาพประกอบ" ในใบเช็คจริง
 * ด้วย zones/ALLMACHINE/extract_images.js (ย่อด้วย jimp แล้วเก็บใน uploads/)
 * แผนที่อยู่ใน zones/ALLMACHINE/guides.json — โครงเดียวกับ SIS_GUIDES_SEED เป๊ะ
 * เติมให้เฉพาะเครื่องที่ยังไม่มีรูปเลย ผู้ดูแลเพิ่ม/ลบเองทีหลังได้ ระบบจะไม่ทับ
 * ⚠ หน้างานขอ 9 ก.ย. 2026 "เอารูปใส่ในการเช็คด้วยได้ไหม" — รูปมากับใบอยู่แล้ว ไม่ต้องถ่ายใหม่ */
function seedAllMachineGuides() {
  const seed = allMachine.GUIDES || {};
  const codes = Object.keys(seed);
  if (!codes.length) return;
  let n = 0, mc2 = 0, maxId = 0;
  Object.values(store.guides || {}).forEach((l) => (l || []).forEach((g) => { if (+g.id > maxId) maxId = +g.id; }));
  codes.forEach((mc) => {
    if ((store.guides[mc] || []).length) return;              // มีรูปอยู่แล้ว ไม่ยุ่ง
    const byNo = seed[mc] || {};
    const list = [];
    Object.keys(byNo).sort((a, b) => parseFloat(a) - parseFloat(b)).forEach((no) => {
      (byNo[no] || []).forEach((f) => {
        if (!fs.existsSync(path.join(UPLOAD_DIR, f))) return;  // ไฟล์หาย ก็ข้าม
        list.push({ id: ++maxId, file: f, caption: "", itemNo: String(no) });
        n++;
      });
    });
    if (list.length) { store.guides[mc] = list; mc2++; }
  });
  if (n) { save(); console.log(`[guides] เติมรูปคู่มือ ALL MACHINE ${n} รูป · ${mc2} เครื่อง`); }
}
// ผู้ดูแลระบบเริ่มต้น: NONNYA รหัส 1234 (role=admin, ไม่ auto logout)
function ensureAdmin() {
  if (!store.users.find((u) => u.username.toLowerCase() === "nonnya")) {
    store.users.push({ username: "NONNYA", pass: hashPw("1234"), role: "admin", approved: true,
                       zone: ALL_ZONES, created_at: new Date().toISOString() });
    save();
  }
  /* บัญชีตั้งต้นที่ยังใช้รหัส 1234 = ใครในวง LAN ก็เข้าเป็นผู้ดูแลได้ (review 30 ก.ย. 2026 — ใช้ได้จริงบนเครื่องจริง)
   * ระบบตั้งรหัสแทนไม่ได้ (ต้องเป็นรหัสที่เจ้าของรู้) → ติดธง mustChangePw = "default"
   * หน้า Daily เด้งกล่องตั้งรหัสใหม่ทันทีที่เปิด (ปิดไม่ได้) · หน้าตั้งค่าระบบไม่ให้เข้าจนกว่าจะเปลี่ยน */
  const nn = store.users.find((u) => u.username.toLowerCase() === "nonnya");
  if (nn && !nn.mustChangePw && verifyPw("1234", nn.pass)) {
    nn.mustChangePw = "default";
    save();
    console.warn("[auth] ⚠ บัญชี NONNYA ยังใช้รหัสตั้งต้น 1234 — บังคับตั้งรหัสใหม่ครั้งถัดไปที่เปิดระบบ");
  }
}
/* บัญชี Production ที่หน้างานสั่งเพิ่มให้ (26 พ.ย. 2026 หน้างาน: "เพิ่มอันนี้ลงไปใน automation รหัสตาม เลขuser")
 *   = Production MEMBER ของ AUTOMATION อนุมัติแล้ว · ชื่อผู้ใช้ = เลขพนักงาน · รหัสผ่านตั้งต้น = เลขพนักงาน (หน้างานสั่ง · หน้า Line Stop/Setup ยังไม่มีที่เปลี่ยนรหัส — ผู้ดูแลรีเซ็ตให้ได้)
 *   ทำครั้งเดียวต่อชุด (store.userSeed[ชุด]) — ลบบัญชีทิ้งทีหลัง ระบบจะไม่สร้างคืน · มีชื่อผู้ใช้นี้อยู่แล้ว = ไม่ยุ่ง (ไม่ทับรหัส/ยศเดิม)
 * ⚠ ชุดใหม่ = เพิ่ม key ใหม่ใน PROD_ACCOUNTS (อย่าแก้ชุดเดิม — ชุดที่ทำไปแล้วจะไม่ถูกอ่านอีก) */
const PROD_ACCOUNTS = {
  "automation_20261126": { zone: "AUTOMATION", people: [
    ["11518", "จรรณพร"], ["18520", "อรพรรณ"], ["25943", "สุกานดา"], ["551771", "พลอย"], ["55179", "กัญญารัตน์"], ["15072", "ลำไพ"],
    ["23717", "พัชรี"], ["26323", "รจนา"], ["551707", "กัญญารัตน์"], ["551725", "นภัสสร"], ["771629", "ศรวณีย์"],
  ] },
};
function ensureProdAccounts() {
  store.userSeed = store.userSeed || {};
  let changed = false;
  Object.entries(PROD_ACCOUNTS).forEach(([set, { zone, people }]) => {
    if (store.userSeed[set]) return;
    const made = [], had = [];
    people.forEach(([no, name]) => {
      if (store.users.find((u) => u.username.toLowerCase() === no.toLowerCase())) { had.push(no); return; }
      store.users.push({ username: no, pass: hashPw(no), role: "guest", approved: true, zone, dept: "PROD", prodRole: "member",
        displayName: name, created_at: new Date().toISOString(), seed: set });
      made.push(no);
    });
    store.userSeed[set] = { at: new Date().toISOString(), made, had };
    changed = true;
    console.log(`[users] ชุด ${set}: สร้างบัญชี Production ${zone} ${made.length} คน${had.length ? ` · มีอยู่แล้ว (ไม่แตะ) ${had.join(", ")}` : ""}`);
  });
  if (changed) save();
}
/* ผู้ใช้ที่สมัครไว้ก่อนมีหลายพื้นที่ — ถือว่าเป็นของพื้นที่ตั้งต้น
 * หัวหน้า/ผู้ดูแลระบบตั้งเป็น ALL เพราะดูแลทุกพื้นที่อยู่แล้ว — ทำครั้งเดียวจบ */
// พื้นที่ที่เคยใช้ชื่อเก่า -> ชื่อใหม่ (ISIS ถูกเปลี่ยนเป็น SIS ตามชื่อที่ลูกค้าใช้จริง)
// ข้อมูลเก่าที่ยังเก็บรหัสเดิมไว้ถูกไล่เปลี่ยนให้ตอนเปิดเซิร์ฟเวอร์ ทำซ้ำได้ไม่พัง
const ZONE_RENAMED = { ISIS: "SIS" };
const zoneFix = (z) => (z && ZONE_RENAMED[z]) || z;

/* รหัสเครื่องของเครื่องที่เพิ่งเข้าระบบ — ตั้งให้เองตอนเปิดเครื่อง
 * **เครื่องที่ไม่มีรหัส = ไม่ต้องใช้รหัสเลย** (`passcodeOK()` คืน true ทันทีถ้าไม่มีรหัสตั้งไว้)
 * ใครนั่งที่ไหนก็บันทึกใบเช็คแทนได้ ไม่ต้องเดินไปหน้าเครื่อง — ซึ่งเป็นสิ่งที่ด่านนี้ตั้งใจกัน
 * ตอนเพิ่มพื้นที่ ICT/FCT/CUTTING เข้ามา เครื่องใหม่ 333 ตัวจึงเปิดโล่งอยู่ทั้งหมดโดยไม่มีใครรู้
 * (พื้นที่ AUTOMATION 19 + SIS 15 ตั้งไว้ตั้งแต่แรกแล้ว)
 *
 * ⚠ **ตั้งให้เฉพาะเครื่องที่ยังไม่มีรหัส ห้ามแตะของเดิมเด็ดขาด** — คนหน้างานท่องรหัสเดิมไว้แล้ว
 *   ถ้าอยากเปลี่ยนรหัสทั้งพื้นที่ ใช้ปุ่ม "สุ่มรหัสใหม่ทั้งพื้นที่" ซึ่งคืนรายการรหัสมาให้จดด้วย
 * ตัวอักษรชุดเดียวกับปุ่มนั้น — ไม่มี 0/O/1/I/l ปนกัน บอกกันปากเปล่าหน้างานได้
 *
 * ⚠ **ไม่พิมพ์รหัสลง log** เพราะ log ไปกองอยู่ใน server_watchdog.log ซึ่งเปิดอ่านได้ทั้งเครื่อง
 *   อยากรู้รหัสของเครื่องไหน: อื่นๆ → รหัสเครื่อง → "แสดง QR" (ขอรหัสแอดมิน) ทีละเครื่อง
 *   หรือกด "สุ่มรหัสใหม่ทั้งพื้นที่" เพื่อออกชุดใหม่พร้อมรายการที่พิมพ์เก็บได้
 * ⚠ QR ที่แปะหน้าเครื่องยังใช้ได้เหมือนเดิม — QR ถือโทเคน ไม่ได้ถือรหัสที่คนพิมพ์
 *   (ดู docs/qr-passcode.md) เครื่องที่ยังไม่ได้พิมพ์ป้าย QR ต้องพิมพ์ก่อน ไม่งั้นต้องพิมพ์รหัสเอา */
function ensureMachinePasscodes() {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let n = 0;
  MACHINES.forEach((m) => {
    if (store.passcodes[m.code]) return;
    let c = "";
    for (let i = 0; i < 6; i++) c += A[crypto.randomBytes(1)[0] % A.length];
    store.passcodes[m.code] = c;
    n++;
  });
  if (n) { save(); console.log(`[passcode] ตั้งรหัสให้เครื่องที่ยังไม่มีรหัส ${n} เครื่อง`); }
}
/* โทเคน QR ของเครื่องที่ยังไม่มี — ตั้งให้ตอนเปิดเครื่อง คู่กับ ensureMachinePasscodes() (25 ก.ย. 2026)
 * เดิมโทเคนเกิดตอนมีคนเปิด /api/qr-links (หน้า /qr-print) เท่านั้น เครื่องของพื้นที่ใหม่ (ROBOT SOLDERING 10 เครื่อง)
 * จึงไม่มีโทเคนเลย แล้ว make_qr_html.js ซึ่งอ่านจาก DB ตรง ๆ ทำป้ายให้ไม่ได้ ("ยังไม่มีโทเคน QR")
 * ⚠ ตั้งเฉพาะเครื่องที่ยังไม่มี ห้ามสุ่มทับ — ป้ายที่แปะหน้าเครื่องไปแล้วจะใช้ไม่ได้ทันที
 * ⚠ save() ครั้งเดียวตอนจบ (qrTokenOf() เซฟทุกครั้งที่สร้าง) · log แค่จำนวน ไม่พิมพ์โทเคน */
function ensureMachineQrTokens() {
  const A = "abcdefghijkmnpqrstuvwxyz23456789";
  store.qrTokens = store.qrTokens || {};
  let n = 0;
  MACHINES.forEach((m) => {
    if (m.hidden || store.qrTokens[m.code]) return;
    let t = "";
    for (let i = 0; i < 14; i++) t += A[crypto.randomBytes(1)[0] % A.length];
    store.qrTokens[m.code] = t;
    n++;
  });
  if (n) { save(); console.log(`[qr] ตั้งโทเคน QR ให้เครื่องที่ยังไม่มี ${n} เครื่อง`); }
}
function ensureUserZones() {
  let n = 0, renamed = 0, nal = 0;
  const nalOnce = !(store.mail || {})._nal;
  store.users.forEach((u) => {
    const nz = zoneFix(u.zone);
    if (nz !== u.zone) { u.zone = nz; renamed++; }
    // บัญชีที่ดูแลหลายพื้นที่ — ไล่เปลี่ยนรหัสเดิมในลิสต์ด้วย แล้วทิ้งลิสต์ที่เหลือพื้นที่เดียว/ว่าง
    if (Array.isArray(u.zones)) {
      const fixed = [...new Set(u.zones.map(zoneFix).filter(Boolean))];
      if (fixed.join("|") !== u.zones.join("|")) { u.zones = fixed; renamed++; }
      if (!u.zones.length) delete u.zones;
    }
    /* NAL แยกจาก KOITO (27 พ.ย. 2026) — คนที่เขียน KOITO ได้ ให้ NAL ด้วย "ครั้งเดียว" ตอนเปิด server รอบแรกหลังอัปเดต
     * ไม่งั้นช่าง KOITO เขียนเครื่อง NAL-20/A/C ไม่ได้ทันทีที่ย้าย · แอดมินถอด NAL ทีหลังได้ ไม่โดนเติมกลับ · คนสมัครใหม่ทีหลังไม่โดน */
    if (nalOnce && u.zone) {
      const zs = userZones(u);
      if (zs.includes("KOITO") && !zs.includes("NAL")) { u.zones = [...zs, "NAL"]; nal++; renamed++; }
    }
    if (u.zone) return;
    u.zone = (u.role === "admin" || u.role === "leader") ? ALL_ZONES : DEFAULT_ZONE;
    n++;
  });
  // ผู้รับเมลของ KOITO → NAL ครั้งเดียว (ไม่ก๊อป = เมลของ NAL ไปที่ที่อยู่กลางแทน)
  // ธง store.mail._nal = ทำไปแล้ว (store.mail อยู่ใน kvpairs ของ save() อยู่แล้ว ไม่ต้องเพิ่ม field ใหม่ระดับบน)
  if (nalOnce) {
    store.mail = store.mail || {};
    const mz = store.mail.zoneTo;
    if (mz && mz.KOITO && !mz.NAL) mz.NAL = { ...mz.KOITO };
    store.mail._nal = 1; renamed++;
  }
  if (nal) console.log(`[users] พื้นที่ใหม่ NAL — เพิ่มให้บัญชีที่ดูแล KOITO ${nal} บัญชี`);
  if (n || renamed) save();
  if (n) console.log(`[users] ตั้งพื้นที่ให้ผู้ใช้เก่า ${n} บัญชี`);
  if (renamed) console.log(`[users] เปลี่ยนรหัสพื้นที่เดิมให้ ${renamed} บัญชี (ISIS → SIS)`);
}
// แคชในหน่วยความจำ: JSON ล่าสุดที่เขียนลง SQLite ไปแล้ว ต่อ record/user หนึ่งตัว
// ใช้ให้ save() เทียบว่าตัวไหนเปลี่ยนจริงบ้าง จะได้ INSERT/UPDATE เฉพาะแถวที่เปลี่ยน
// แทนการ DELETE+INSERT ทั้งตาราง records/users ทุกครั้งที่มีการบันทึก (เดิมเป็น O(n)
// ต่อการ save() หนึ่งครั้ง ยิ่งข้อมูลสะสมมากยิ่งช้า) — load() เป็นคนตั้งค่าเริ่มต้นให้
let _savedRecords = new Map(); // id -> JSON string

/* ===================== ใบ Daily ช่วงร้อน (16 พ.ย. 2026 — มองอนาคต 10 ปี) =====================
 * หน้างาน: "แล้วถ้า 10 ปี มันไม่ 300 กว่า ๆ MB เลยหรอ" · "ต่อไปนี้ให้มองอนาคต 10 ปี" · "1 เริ่มเลย สำรองไว้เผื่อพลาดด้วย"
 * ใช้ครบ 380 เครื่อง 10 ปี ~1.2 ล้านใบ ~4.4 GB ถ้าโหลดทุกใบขึ้นแรม → แรมเก็บแค่ HOT_MONTHS เดือนล่าสุด (นับจากต้นเดือน)
 *
 *   อ่านช่วงเก่า (ดู/Export/รายงาน/Dashboard)  → recsBetween(from, to)  ดึงจาก DB มาใช้ครั้งเดียว ไม่ค้างในแรม
 *   แก้/ลบ/อนุมัติใบเก่า                      → warmRange / warmId / warmMachine ก่อน = ดึงเข้า store.records + _savedRecords
 *                                                 แล้วโค้ดเดิมทำงานต่อได้เหมือนเดิมทุกอย่าง (save() เขียนกลับตามปกติ)
 *   "เคยมีใบไหม" / "ใบแรกของเครื่อง"            → machineEverUsed(code) · firstDateOf(code, hotFirst)
 *
 * ⚠ ใบเก่าที่ไม่ได้ warm ไม่อยู่ใน _savedRecords → save() ไม่มีทางลบมัน (ลบได้เฉพาะแถวที่อยู่ในแคช)
 * ⚠ HOT_FROM คิดตอนบูต — เปิดเครื่องค้างนานกว่าเดือนก็แค่ช่วงร้อนยาวขึ้นนิดหน่อย ไม่ผิด
 * ⚠ ข้อมูลจริงเริ่ม ก.ค. 2026 → ช่วงร้อน 18 เดือนยังครอบทุกใบจนถึง ม.ค. 2028 (ก่อนหน้านั้นทุกทางยังเป็นแบบเดิม) */
const HOT_MONTHS = 18;
const REC_DATE = "json_extract(data,'$.date')", REC_MC = "json_extract(data,'$.machine')";
let HOT_FROM = "";                       // YYYY-MM-DD วันแรกของช่วงร้อน · "" = โหลดทุกใบ (โหมด JSON)
const _warmIds = new Set();              // id ใบเก่าที่ดึงเข้าแรมแล้ว — ไม่ดึงซ้ำ ไม่นับซ้ำ
function hotFromDate(d) {
  const n = d || new Date(), x = new Date(n.getFullYear(), n.getMonth() - HOT_MONTHS, 1);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-01`;
}
function ensureRecordIndexes() {
  try {
    db.exec(`CREATE INDEX IF NOT EXISTS idx_records_date ON records(${REC_DATE})`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_records_machine ON records(${REC_MC})`);
  } catch (e) { console.log("[records] สร้าง index ไม่ได้ (ช้าลงแต่ไม่พัง): " + e.message); }
}
/* ใบเก่า (ก่อน HOT_FROM) ตามเงื่อนไข — ไม่รวมใบที่ warm แล้ว (ตัวในแรมคือตัวจริงล่าสุด) · คืน [{r, raw}] */
function coldRows(where, params) {
  if (!USE_SQLITE || !HOT_FROM) return [];
  const out = [];
  for (const row of db.prepare(`SELECT id,data FROM records WHERE ${REC_DATE} < ? AND (${where}) ORDER BY id`).all(HOT_FROM, ...(params || []))) {
    if (_warmIds.has(Number(row.id))) continue;
    try { out.push({ r: JSON.parse(row.data), raw: row.data }); } catch (e) { logSwallow("ใบเก่า id " + row.id + " อ่านไม่ออก", e); }
  }
  return out;
}
/** ใบในช่วง from..to (YYYY-MM-DD, เว้นได้) สำหรับ "อ่าน" — ช่วงร้อนล้วน = store.records กรองเหมือนเดิม */
function recsBetween(from, to) {
  const hot = store.records.filter((r) => (!from || r.date >= from) && (!to || r.date <= to));
  if (!HOT_FROM || (from && from >= HOT_FROM)) return hot;
  const cold = coldRows(`${REC_DATE} >= ? AND ${REC_DATE} <= ?`, [from || "0000-00-00", to || "9999-99-99"]).map((x) => x.r);
  return cold.length ? cold.concat(hot).sort((a, b) => a.id - b.id) : hot;
}
/** ช่วงของเดือน (month0 = 0-11) — ใช้กับ Export/รายงานรายเดือน */
function monthRange(year, month0) {
  const last = new Date(year, month0 + 1, 0).getDate(), mm = String(month0 + 1).padStart(2, "0");
  return [`${year}-${mm}-01`, `${year}-${mm}-${String(last).padStart(2, "0")}`];
}
const recsOfMonth = (year, month0) => recsBetween(...monthRange(year, month0));
function warmRows(rows) {
  rows.forEach(({ r, raw }) => {
    if (_warmIds.has(r.id) || store.records.some((x) => x.id === r.id)) return;
    _warmIds.add(r.id); store.records.push(r); _savedRecords.set(r.id, raw);
  });
  if (rows.length) console.log(`[records] ดึงใบเก่า ${rows.length} ใบเข้าแรม (มีคนแก้/อนุมัติ)`);
  return rows.length;
}
/** ก่อนแก้/ลบ/อนุมัติใบในช่วงที่อาจเก่ากว่า HOT_FROM */
function warmRange(from, to) {
  if (!HOT_FROM || (from && from >= HOT_FROM)) return 0;
  return warmRows(coldRows(`${REC_DATE} >= ? AND ${REC_DATE} <= ?`, [from || "0000-00-00", to || "9999-99-99"]));
}
function warmId(id) {
  if (!HOT_FROM || store.records.some((r) => r.id === +id)) return 0;
  return warmRows(coldRows("id = ?", [+id]));
}
function warmMachine(code) { return HOT_FROM ? warmRows(coldRows(`${REC_MC} = ?`, [String(code)])) : 0; }
/** เครื่องนี้เคยมีใบ Daily ไหม (รวมใบเก่าใน DB) */
function machineEverUsed(code) {
  if (store.records.some((r) => r.machine === code)) return true;
  if (!USE_SQLITE || !HOT_FROM) return false;
  try { return !!db.prepare(`SELECT 1 FROM records WHERE ${REC_MC} = ? LIMIT 1`).get(String(code)); } catch { return false; }
}
/* ใบแรกของแต่ละเครื่องในส่วนเก่า — ส่วนเก่าไม่มีใบใหม่เพิ่ม จึงคิดครั้งเดียวแล้วจำ (ลบใบเก่า = ล้างแคช) */
let _coldFirst = null;
function coldFirstMap() {
  if (_coldFirst) return _coldFirst;
  _coldFirst = {};
  if (USE_SQLITE && HOT_FROM) {
    try {
      db.prepare(`SELECT ${REC_MC} m, MIN(${REC_DATE}) f FROM records WHERE ${REC_DATE} < ? GROUP BY ${REC_MC}`).all(HOT_FROM)
        .forEach((x) => { if (x.m) _coldFirst[x.m] = x.f; });
    } catch (e) { logSwallow("หาใบแรกของเครื่องในส่วนเก่าไม่ได้", e); }
  }
  return _coldFirst;
}
/** ใบแรกสุดของเครื่อง: ส่วนเก่า (DB) ก่อนเสมอ ถ้ามี ไม่งั้นใช้ค่าจากในแรม (hotFirst) */
function firstDateOf(code, hotFirst) {
  const c = coldFirstMap()[code];
  return c && (!hotFirst || c < hotFirst) ? c : hotFirst;
}
let _savedUsers = new Map();   // username -> JSON string
/* kv ที่เขียนไปแล้ว (k -> JSON) — save() เขียนเฉพาะแถวที่เปลี่ยน (30 ก.ย. 2026)
 * เดิมเขียน kv ครบทุกแถวทุกครั้ง (guides 80 KB + qrTokens 44 KB + passcodes 31 KB …) แม้คนแค่บันทึกใบเดียว */
let _savedKv = new Map();
/* save(changedIds) — ส่ง id ของใบที่เพิ่งแก้เข้ามาได้ (เลขเดียวหรือ array)
 * ไม่ส่ง = โหมดเดิม ไล่ JSON.stringify ทุกแถวเพื่อหาว่าแถวไหนเปลี่ยน ซึ่งตอนข้อมูลโต
 * ถึงหลักหมื่นจะกินเวลาครึ่งวินาทีต่อการบันทึกหนึ่งครั้ง และเธรดเดียวของ Node หยุดรอทั้งหมด
 * ส่ง id มา = แปลงเฉพาะแถวนั้น ส่วนแถวที่ถูกลบยังตรวจครบเหมือนเดิม (ไล่ id เฉย ๆ ไม่ได้ stringify)
 * ส่ง [] มา = ไม่มีแถวไหนเปลี่ยน แต่ให้ไปเก็บกวาดแถวที่ถูกลบ (ใช้ตอนลบใบเช็ค) */
/* ---------- เขียนเฉพาะแถว sessions (4 ก.ย. 2026) ----------
 * เส้น login/logout ไม่ได้แตะ records หรือ users เลย แต่ของเดิมเรียก save() เต็มรูปแบบ
 * ซึ่งไล่ JSON.stringify **ทุก record ทุก user** ใหม่หมดทุกครั้ง — วัดได้ 75 ms ต่อครั้ง
 * ที่ 1,281 record และเป็น sync ล้วน 80 คนกดเข้าระบบพร้อมกันตอนต้นกะจึงต่อคิวกันหมด
 * (วัดได้ 5-6 วินาที · ทั้งเซิร์ฟเวอร์หยุดรับงานอื่นระหว่างนั้นด้วย)
 * ⚠ ใช้ได้เฉพาะที่ที่ **แน่ใจว่าเปลี่ยนแค่ store.sessions** เท่านั้น
 *   ถ้าไปแตะ records/users/kv อื่นด้วย ต้องเรียก save() เต็มเหมือนเดิม
 * ไม่ใช้ SQLite (ตกไป data.json) ก็เรียก save() เต็มไปตามเดิม ไม่มีทางลัด */
function saveSessions() {
  if (!USE_SQLITE) return save();
  try {
    const json = JSON.stringify(store.sessions);
    db.prepare("INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)").run("sessions", json);
    _savedKv.set("sessions", json);   // ให้แคชของ save() ตรงกับของใน DB
  } catch (e) {
    console.error("[db] saveSessions error:", e.message);
    save();                       // เขียนทางลัดพลาด ถอยไปเขียนเต็ม ดีกว่าเสีย session
  }
}
function save(changedIds) {
  const only = changedIds == null ? null : new Set([].concat(changedIds).map(Number));
  if (USE_SQLITE) {
    try {
      const tx = db.prepare("BEGIN"); tx.run();
      const insR = db.prepare("INSERT INTO records(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data");
      const delR = db.prepare("DELETE FROM records WHERE id=?");
      let nextR = null;
      if (only) {
        store.records.forEach((r) => {
          if (!only.has(r.id)) return;
          const json = JSON.stringify(r);
          if (_savedRecords.get(r.id) !== json) { insR.run(r.id, json); _savedRecords.set(r.id, json); }
        });
        const live = new Set(store.records.map((r) => r.id));   // ไม่ได้ stringify แค่ไล่ id เร็วมาก
        for (const id of [..._savedRecords.keys()]) if (!live.has(id)) { delR.run(id); _savedRecords.delete(id); }
      } else {
      nextR = new Map();
      store.records.forEach((r) => {
        const json = JSON.stringify(r);
        nextR.set(r.id, json);
        if (_savedRecords.get(r.id) !== json) insR.run(r.id, json);
      });
      for (const id of _savedRecords.keys()) if (!nextR.has(id)) delR.run(id);
      }

      const insU = db.prepare("INSERT INTO users(username,data) VALUES(?,?) ON CONFLICT(username) DO UPDATE SET data=excluded.data");
      const delU = db.prepare("DELETE FROM users WHERE username=?");
      const nextU = new Map();
      store.users.forEach((u) => {
        const json = JSON.stringify(u);
        nextU.set(u.username, json);
        if (_savedUsers.get(u.username) !== json) insU.run(u.username, json);
      });
      for (const un of _savedUsers.keys()) if (!nextU.has(un)) delU.run(un);

      const insK = db.prepare("INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)");
      const kvpairs = { seq: store.seq, guides: store.guides, mail: secrets.sealMail(store.mail), passcodes: secrets.sealMap(store.passcodes), qrTokens: secrets.sealMap(store.qrTokens), machineNames: store.machineNames, sessions: store.sessions,
        netExportPath: store.netExportPath, netExportEnabled: store.netExportEnabled, netExportLast: store.netExportLast, netExportKey: store.netExportKey,
        spareQrPath: store.spareQrPath, dbBackupLast: store.dbBackupLast, checklistEdit: store.checklistEdit, checklistMeta: store.checklistMeta || {}, supSign: store.supSign || {}, machineOrder: store.machineOrder || {},
        auto1Path: store.auto1Path, probeEdit: store.probeEdit || {}, userSeed: store.userSeed || {} };   // userSeed = ชุดบัญชีที่ระบบสร้างให้แล้ว (ensureProdAccounts)   // probeEdit = แก้ใบ Probe PIN รายเครื่อง (24 พ.ย. 2026)
      const nextKv = new Map(_savedKv);
      Object.keys(kvpairs).forEach((k) => {
        if (kvpairs[k] === undefined) return;
        const json = JSON.stringify(kvpairs[k]);
        if (_savedKv.get(k) !== json) insK.run(k, json);
        nextKv.set(k, json);
      });
      db.prepare("COMMIT").run();
      _savedKv = nextKv;
      // commit ผ่านแล้วค่อย sync แคช กัน rollback แล้วแคชเพี้ยนไม่ตรงกับ DB จริง
      // (โหมดส่ง id มา แคชถูกอัปเดตไปแล้วตอนเขียน ถ้า rollback catch ข้างล่างจะล้างแคชทิ้งให้เอง)
      if (nextR) _savedRecords = nextR;
      _savedUsers = nextU;
    } catch (e) {
      try { db.prepare("ROLLBACK").run(); } catch {}
      console.error("[db] save error:", e.message);
      // เขียนพลาดกลางทาง เคลียร์แคชทิ้ง ให้ save() รอบหน้าเขียนทับทุกแถวใหม่ (self-heal)
      _savedRecords.clear(); _savedUsers.clear(); _savedKv.clear();
    }
  } else {
    fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), "utf8");
  }
}
load();
/* ย้ายครั้งเดียว (30 ก.ย. 2026): ใบที่มี approved_sup (Supervisor กด Approve ตามแบบเดิม) → store.supSign ของเครื่อง+เดือนนั้น
 * ใบยังอนุมัติอยู่ (approved_by เดิม) เปลี่ยนแค่ว่าชื่อคนนั้นไปลงแถว Supervisor ในฐานะ "รับรองรายเดือน" แล้วเอาธงออก */
{
  store.supSign = store.supSign || {};
  const moved = new Set(); let n = 0;
  store.records.forEach((r) => {
    if (!r.approved_sup) return;
    const d = new Date(r.date + "T00:00:00");
    const k = `${r.machine}|${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const cur = store.supSign[k];
    if (!cur || (cur.migrated && String(r.approved_at || "") > String(cur.at || ""))) store.supSign[k] = { by: r.approved_by, at: r.approved_at || "", migrated: 1 };
    delete r.approved_sup; moved.add(k); n++;
  });
  if (n) { save(); console.log(`[sup-sign] ย้ายการ approve ของ Supervisor ${n} ใบ → รับรองรายเดือน ${moved.size} เครื่อง-เดือน`); }
}
/* ค่าลับที่ยังเป็นตัวอักษรตรง ๆ ใน DB (ก่อน 30 ก.ย. 2026) — เข้ารหัสทันทีตอนเปิดเครื่อง ไม่ต้องรอให้มีคนบันทึกอะไรก่อน
 * save() เขียนเฉพาะ kv ที่เปลี่ยน (แคช _savedKv) — แถวที่ยังเป็นตัวอักษรตรง ๆ ต่างจากฉบับเข้ารหัส จึงถูกเขียนใหม่เอง */
if (USE_SQLITE) {
  const plain = (o) => Object.values(o || {}).some((v) => typeof v === "string" && v && !v.startsWith(secrets.PFX));
  const raw = (k) => { try { return JSON.parse((db.prepare("SELECT v FROM kv WHERE k=?").get(k) || {}).v || "{}"); } catch { return {}; } };
  if (plain(raw("passcodes")) || plain(raw("qrTokens")) || plain({ p: raw("mail").pass })) {
    save();
    console.log("[secrets] เข้ารหัสรหัสเครื่อง / โทเคน QR / รหัสเมล ที่ยังเก็บเป็นตัวอักษรตรง ๆ ใน DB แล้ว");
  }
}

// ---------- Auth helpers ----------
const ROLE_RANK = { guest: 0, member: 1, leader: 2, admin: 3 };
function userByToken(token) {
  if (!token) return null;
  const s = store.sessions[token];
  if (!s) return null;
  // หมดอายุ (auto logout 30 นาที) ยกเว้น admin
  const u = store.users.find((x) => x.username === s.username);
  if (!u) return null;
  if (u.role !== "admin") {
    const age = Date.now() - (s.lastSeen || s.created || 0);
    if (age > 30 * 60 * 1000) {
      delete store.sessions[token];
      // ผู้เยี่ยมชม (guest) = บัญชีชั่วคราว หมดอายุแล้วลบทิ้ง ไม่ให้ค้างใน db
      if (u.guest) store.users = store.users.filter((x) => x.username !== u.username);
      save(); return null;
    }
  }
  s.lastSeen = Date.now();
  return u;
}
/* ---------- ทะเบียนชื่อพนักงาน (Name_List/*.xlsx) — 8 ก.ย. 2026 ----------
 * หน้างานสั่ง: "ถ้าเลขตรงกันให้เอาชื่อในหน้าแสดงผลเป็นชื่อนั้น"
 * คนหน้างานสมัครบัญชีด้วย **เลขพนักงาน** (เช่น 010917) หน้าจอเลยขึ้นเป็นเลขล้วน
 * ไฟล์ในโฟลเดอร์ Name_List มีคอลัมน์ Emp.No + ชื่อ + นามสกุล — เอามาจับคู่กับ username
 * ⚠ อ่านครั้งเดียวตอนเปิดเครื่อง · แก้ไฟล์แล้วต้องรีสตาร์ท (ไฟล์นี้ไม่ได้เปลี่ยนบ่อย)
 * ⚠ ข้าม "~$xxx.xlsx" ซึ่งเป็นไฟล์ล็อกที่ Excel สร้างตอนเปิดค้างไว้ ไม่ใช่ข้อมูล
 * ⚠ เทียบทั้งแบบตรงตัวและแบบตัดศูนย์นำหน้า ("3645" กับ "003645" คือคนเดียวกัน) */
const EMP_NAMES = {};
async function loadEmpNames() {
  const dir = path.join(__dirname, "Name_List");
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /\.xlsx?$/i.test(f) && !f.startsWith("~$")); } catch { return; }
  const ExcelJS = require("exceljs");
  const txt = (v) => {
    if (v == null) return "";
    if (typeof v === "object") return v.richText ? v.richText.map((t) => t.text).join("") : String(v.text || "");
    return String(v);
  };
  let n = 0;
  for (const f of files) {
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(path.join(dir, f));
      wb.eachSheet((ws) => {
        for (let r = 1; r <= ws.rowCount; r++) {
          const no = txt(ws.getRow(r).getCell(2).value).trim();
          /* ⚠ เอา **ชื่อต้นอย่างเดียว** ไม่เอานามสกุล (หน้างานสั่ง 8 ก.ย. 2026)
           * เพราะชื่อนี้ถูกเขียนลงช่อง "ผู้ตรวจ" ของใบเช็คจริง ซึ่งเป็นช่องแคบ
           * ใส่ชื่อ+นามสกุลแล้วล้นกรอบ · คอลัมน์ 4 (นามสกุล) จึงอ่านทิ้งไว้เฉย ๆ */
          const name = txt(ws.getRow(r).getCell(3).value).trim();
          if (!/^\d{3,}$/.test(no) || !name) continue;        // ข้ามหัวตาราง/แถวว่าง
          EMP_NAMES[no] = name;
          EMP_NAMES[String(+no)] = name;                       // เผื่อสมัครโดยไม่ใส่ศูนย์นำหน้า
          n++;
        }
      });
    } catch (e) { console.log("[name-list] อ่าน " + f + " ไม่ได้: " + e.message); }
  }
  if (n) console.log(`[name-list] ทะเบียนชื่อพนักงาน ${n} คน (จาก ${files.length} ไฟล์)`);
}
// ชื่อที่จะเอาไปโชว์: ชื่อที่ตั้งเอง > ชื่อจริงจากทะเบียน > username
const empName = (username) => EMP_NAMES[String(username || "").trim()] || "";

/* ชื่อที่ลงช่อง "ผู้อนุมัติ" ของใบ — ชื่อจริงก่อนเสมอ (ใบเช็คต้องย้อนหาตัวคนได้)
 * ⚠ ห้ามใช้ u.username ตรง ๆ: หัวหน้าที่สมัครด้วยเลขพนักงานจะขึ้นเป็นเลขล้วนในใบ + ช่อง Leader ของ Excel
 *   (Daily เคยเป็นแบบนั้นจนถึง 15 ก.ย. 2026 ขณะที่ PM ใช้ displayName มาตลอด) */
function signName(u) {
  return (u && (u.displayName || empName(u.username) || u.username)) || "-";
}

/* Supervisor (28 ก.ย. 2026) — หน้างาน: "ย้าย Leader ไปยังยศใหม่ชื่อ Supervisor ที่เหนือกว่า Leader
 *   แต่การทำงานเหมือนเดิม แค่รับเมลเป็นรายเดือน ส่วน Leader เป็นรายอาทิตย์"
 * เก็บเป็น role "leader" + ธง u.supervisor — **ไม่ใช่ role ใหม่** เพราะสิทธิ์เท่าหัวหน้าทุกอย่าง และ
 * มีจุดเช็ค role === "leader" กระจายอยู่ ~40 ที่ในทุกหน้า (approve, แก้รายการ, fixture, setup …)
 * ถ้าแยกเป็น role ใหม่ แล้วหลุดไปที่เดียว Supervisor จะกด Approve ไม่ได้แบบเงียบ ๆ
 * ⚠ ต่างกันแค่ "ยศที่แสดง" กับ "รอบเมล": หัวหน้า = เมลรายอาทิตย์ (mailToLeaders) · Supervisor = เมลสรุปรายเดือน (sendSupervisorMonthly)
 * ⚠ จะให้ Supervisor ทำอะไรได้มากกว่าหัวหน้าในอนาคต ให้เช็ค isSupervisor(u) เพิ่ม ไม่ใช่เปลี่ยน role */
const isSupervisor = (u) => !!u && u.role === "leader" && !!u.supervisor;
/* ===== บัญชีฝ่ายผลิต (Production) — 23 ต.ค. 2026 =====
 * หน้างาน: "ทำให้มีสำหรับ PRODUCTION เริ่มจาก 015560 ทำได้แค่ใน PRODUCTION สามารถถามข้อมูลได้ · PRODUCTION จะมี LEADER SENIOR
 *   015560 เป็น SENIOR สามารถให้ยศได้ตาม ZONE คล้ายๆ ENGINEER" · "PRODUCTION LEADER จะใหญ่กว่า SENIOR … SENIOR ให้ได้แค่ MEMBER
 *   LEADER ให้ยศอะไรก็ได้ของ PRODUCTION" · "ห้ามเปิดหน้า Daily/PM/อะไหล่เลย" · "เฉพาะพื้นที่ที่ตัวเองดูแล"
 * เก็บเป็น u.dept = "PROD" + u.prodRole (member < senior < leader) — **role ยังเป็น "guest" เสมอ**
 *   ตั้งใจ: ทุกด่านของงานช่าง (canEdit / canApprove / role === "guest" ใน setup_req.js / link-login) ปฏิเสธบัญชีนี้เองโดยไม่ต้องแก้สักจุด
 *   สิทธิ์ที่เพิ่มให้มีแค่: ถามข้อมูล (canAsk) · ชื่อในใบขอ Setup/Line Stop มาจากบัญชี · SENIOR/LEADER จัดการคน Production ของพื้นที่ตัวเอง
 * ⚠ ผู้ดูแลตั้ง role เป็น member/leader ในหน้าตั้งค่า = ย้ายไปเป็นฝั่งช่าง (dept ถูกล้าง) — ดู POST /api/users/:u/role */
const PROD_RANK = { member: 1, senior: 2, leader: 3 };
const PROD_SEED = { "015560": "senior" };          // เลขพนักงานที่ได้ยศ Production ทันทีตอนสมัคร (ไม่ต้องรออนุมัติ)
const isProd = (u) => !!u && u.dept === "PROD";
const prodOK = (u) => isProd(u) && !!u.approved && !!PROD_RANK[u.prodRole];
const canAsk = (u) => canEdit(u) || prodOK(u);       // วงกลมถามข้อมูล (ask_v7.js)
/* ประทับผู้ approve ใบ Daily (28 ก.ย. 2026) — หน้างาน: "มีคนเช็ครายเดือน ปรับให้เข้ากับ excel ยัง ในช่องชื่อ supervisor"
 * ใบ Daily เกือบทุกแบบมีแถวลายเซ็น 3 แถว: Check by (รายวัน) · Leader ( Weekly ) · Supervisor ( Monthy ) / Approve By ( Monthly )
 * ~~approved_sup~~ (28-30 ก.ย. 2026 เคยติดธงในใบเมื่อ Supervisor กด Approve) — เลิกใช้แล้ว เพราะทับชื่อหัวหน้า
 *   ตอนนี้: approved_by = อนุมัติรายวัน (แถว Leader) · Supervisor = store.supSign รายเดือน (ดู supByDayOf ข้างล่าง)
 * ⚠ ทุกเส้นทางที่ตั้ง approved_by ของใบ Daily ต้องผ่านสองตัวนี้ (ปุ่มเดี่ยว · อนุมัติทั้งหมด · ใส่ "-" · แก้หลายรายการ) */
function stampApprove(rec, u, now) {
  rec.approved_by = signName(u); rec.approved_at = now || new Date().toISOString();
  /* 30 ก.ย. 2026 — ไม่ติด approved_sup แล้ว: ช่องอนุมัติรายวันมีช่องเดียว Supervisor กดทีไรชื่อหัวหน้าของวันนั้นหายทุกที
   * (เจอจริง: CUBE อนุมัติ 583 ใบใน ก.ย. แถว Leader ของวันพวกนั้นว่างทั้งหมด) · Supervisor รับรองแยกเป็นรายเดือนที่ store.supSign
   * ปุ่ม Approve รายวันของทุกยศ = ระดับหัวหน้า ลงแถว Leader ( Weekly ) */
  delete rec.approved_sup;
}
/* ===== Supervisor รับรองรายเดือน (30 ก.ย. 2026 — หน้างานเลือก "แยก 2 ชั้น") =====
 * store.supSign["<เครื่อง>|YYYY-MM"] = { by, at } — ต่อเครื่องต่อเดือน ไม่แตะ approved_by ของใบรายวัน
 * Export: ชื่อลงแถว "Supervisor ( Monthy )" ที่คอลัมน์ของวันสุดท้ายที่มีใบในเดือนนั้น (supByDayOf)
 * ใครกดได้: Supervisor (isSupervisor) กับผู้ดูแลระบบ · หัวหน้าธรรมดาเห็นสถานะแต่กดไม่ได้ */
const supSignKey = (machine, year, month) => `${machine}|${year}-${String(month).padStart(2, "0")}`;
const canSupSign = (u) => isSupervisor(u) || isAdmin(u);
// ชื่อ Supervisor ของเดือน → { วันสุดท้ายที่มีใบ: ชื่อ } (ว่าง = ยังไม่รับรอง) · recs = ใบของเครื่องนั้นในเดือนนั้น
function supByDayOf(machine, year, month0, recs) {
  const sg = (store.supSign || {})[supSignKey(machine, year, month0 + 1)];
  if (!sg || !recs.length) return {};
  const last = Math.max(...recs.map((r) => new Date(r.date + "T00:00:00").getDate()));
  return { [last]: sg.by };
}
function clearApprove(rec) { rec.approved_by = ""; rec.approved_at = ""; delete rec.approved_sup; }
function pubUser(u) {
  return u ? { username: u.username, role: u.role, approved: !!u.approved, supervisor: isSupervisor(u),
               dept: u.dept || "", prodRole: isProd(u) ? (u.prodRole || "member") : "",   // บัญชี Production (23 ต.ค. 2026)
               displayName: u.displayName || empName(u.username), status: u.status || "", emoji: u.emoji || "",
               zone: u.zone || DEFAULT_ZONE,          // พื้นที่หลัก (ที่สมัครไว้)
               zones: userZones(u),                   // ทุกพื้นที่ที่แก้ไขได้ (คนเดียวดูแลหลายที่ได้)
               allZones: seesAllZones(u),             // ผู้ดูแล หรือคนที่ติ๊ก "ทุกพื้นที่" (หัวหน้าไม่ได้อัตโนมัติแล้ว 28 ก.ย. 2026)
               mustChangePw: !!u.mustChangePw,          // ผู้ดูแลเพิ่งรีเซ็ตรหัสให้ -> บังคับตั้งใหม่
               pwDefault: u.mustChangePw === "default" } : null;  // ยังใช้รหัสตั้งต้น 1234 (ข้อความในกล่องต่างกัน)
}

// เก็บกวาดผู้เยี่ยมชม (guest) ที่ไม่ได้ใช้แล้ว — กันข้อมูลบวมใน db
// guest = บัญชีชั่วคราว ไม่มี session ที่ยังใช้อยู่ + สร้างมานานกว่า 30 นาที -> ลบทิ้ง
function cleanupGuests() {
  try {
    const activeNames = new Set();
    const now = Date.now();
    // ⚠ session ของผู้ดูแลระบบไม่หมดอายุ (กติกาเดียวกับ userByToken — เครื่องแอดมินหน้างานล็อกอินค้างไว้)
    //   เดิมตัวนี้ลบทุก session ที่นิ่งเกิน 30 นาทีรวมของแอดมินด้วย แอดมินจึงหลุดทุกครั้งที่ตัวเก็บกวาดรัน (พบ 25 ก.ย. 2026)
    const adminNames = new Set(store.users.filter((u) => u.role === "admin").map((u) => u.username));
    Object.keys(store.sessions).forEach((t) => {
      const s = store.sessions[t];
      const age = now - (s.lastSeen || s.created || 0);
      if (age <= 30 * 60 * 1000 || adminNames.has(s.username)) activeNames.add(s.username);
      else delete store.sessions[t]; // session หมดอายุ -> เก็บกวาดไปด้วย
    });
    const before = store.users.length;
    store.users = store.users.filter((u) => {
      if (!u.guest) return true;                       // ผู้ใช้จริง เก็บไว้
      if (activeNames.has(u.username)) return true;    // guest ที่ยังใช้งานอยู่ เก็บไว้
      const age = now - new Date(u.created_at || 0).getTime();
      return age < 30 * 60 * 1000;                     // เพิ่งสร้าง (<30 นาที) เก็บไว้ก่อน
    });
    const removed = before - store.users.length;
    if (removed > 0) { save(); console.log(`[cleanup] ลบผู้เยี่ยมชมค้าง ${removed} บัญชี`); }
    return removed;
  } catch (e) { console.log("[cleanup] error:", e.message); return 0; }
}
setInterval(cleanupGuests, 10 * 60 * 1000); // กวาดทุก 10 นาที
setTimeout(cleanupGuests, 15 * 1000);       // กวาดรอบแรกหลังเปิดเซิร์ฟเวอร์
function reqUser(req) {
  const token = (req.headers["x-auth-token"] || (req.body && req.body._token) || "").toString();
  return userByToken(token);
}
function canEdit(u) { return u && (u.role === "member" || u.role === "leader" || u.role === "admin"); }
/* บันทึกเพิ่มเติม / หมายเหตุ ยาวสุด 1,000 ตัวอักษร (17 พ.ย. 2026 · todo ข้อ 43)
 * เดิมรับ 200,000 ตัวเก็บครบไม่เตือน · ของจริงยาวสุด 40 ตัว (Daily) PM ยังไม่มีใครเขียน
 * ตอบ 400 แทนตัดเงียบ ๆ (ตัดแล้วข้อความหายโดยไม่มีใครรู้) · ช่องในหน้าเว็บมี maxlength เท่ากัน */
const NOTE_MAX = 1000;
const noteTooLong = (n) => n != null && String(n).length > NOTE_MAX;
const NOTE_ERR = "บันทึกเพิ่มเติมยาวเกิน 1,000 ตัวอักษร — ย่อให้สั้นลงก่อนบันทึก";
/* ใบนี้เป็นของบัญชีนี้ไหม (17 พ.ย. 2026 · todo ข้อ 41 "member ลบใบของคนอื่นได้")
 * created_user = username ที่ server ใส่เอง (ใบที่บันทึกตั้งแต่ 17 พ.ย. 2026)
 * ใบเก่ามีแต่ created_by = ชื่อที่หน้าเว็บส่งมา (เชื่อไม่ได้เต็มร้อย) จึงเทียบกับชื่อทุกแบบของบัญชีนี้แทน */
function ownsRecord(u, r) {
  if (!u || !r) return false;
  const lc = (x) => String(x || "").trim().toLowerCase();
  if (r.created_user) return lc(r.created_user) === lc(u.username);
  const names = new Set([u.username, u.name, u.displayName, signName(u), (pubUser(u) || {}).displayName].map(lc).filter(Boolean));
  return names.has(lc(r.created_by));
}

/* ---------- สิทธิ์ตามพื้นที่ ----------
 * สมัครที่พื้นที่ไหน = เป็นสมาชิกของพื้นที่นั้น (u.zone)
 *   member / guest : แก้ไขได้เฉพาะพื้นที่ตัวเอง — พื้นที่อื่น "เข้าดูได้ แต่แก้ไม่ได้"
 *   leader / admin : ทุกพื้นที่
 * เลือกให้ "ดูได้ทุกที่ แต่แก้ได้ที่เดียว" แทนการบล็อกไม่ให้ล็อกอินข้ามพื้นที่
 * เพราะบล็อกตอน login จะแยกไม่ออกจากรหัสผิด และคนที่ย้ายพื้นที่จริง ๆ จะเข้าไม่ได้เลย
 * ของเก่าที่ยังไม่มี zone ถือว่าอยู่พื้นที่ตั้งต้น (ดู migrate ตอน load)
 */
function userZone(u) { return (u && u.zone) || DEFAULT_ZONE; }
/* พื้นที่ทั้งหมดที่บัญชีนี้แก้ไขได้ — บางคนดูแลหลายพื้นที่ (เช่น ช่างที่วิ่งทั้ง AUTOMATION กับ SIS)
 * u.zone  = พื้นที่หลัก (ที่สมัครไว้) ยังอยู่เหมือนเดิม โค้ดเก่า/ข้อความแจ้งเตือนยังอ่านตัวนี้ได้
 * u.zones = รายการพื้นที่ที่แอดมินติ๊กเพิ่มให้ ถ้ามี ถือว่าอันนี้คือคำตอบจริง (u.zone เป็นตัวแรกเสมอ)
 * ไม่มี u.zones = บัญชีเก่า -> ได้พื้นที่เดียวเหมือนเดิม ไม่ต้อง migrate อะไร */
function userZones(u) {
  const zs = (u && Array.isArray(u.zones) ? u.zones : []).filter(Boolean);
  return zs.length ? zs : [userZone(u)];
}
/* ทุกพื้นที่ = ผู้ดูแลระบบ หรือบัญชีที่ติ๊ก "ทุกพื้นที่" (ALL) ไว้เท่านั้น
 * ⚠ 28 ก.ย. 2026 หน้างาน: "หัวหน้าให้มีจำกัดเลือกพื้นที่ด้วย เพราะเช็คได้แค่ Zone นั้นๆ" — เดิมหัวหน้า/Supervisor
 *   ได้ทุกพื้นที่อัตโนมัติ (แก้/อนุมัติใบของพื้นที่อื่นได้หมด) ตอนนี้ใช้พื้นที่ที่ติ๊กให้ในหน้าจัดการผู้ใช้เหมือนสมาชิก
 *   ยังดูได้ทุกพื้นที่ (กติกา "อ่านได้ทุกที่ เขียนได้เฉพาะพื้นที่ตัวเอง") · อนุมัติใช้ canApproveZone() */
function seesAllZones(u) { return !!u && (u.role === "admin" || u.zone === ALL_ZONES || userZones(u).includes(ALL_ZONES)); }
// แก้ข้อมูลของพื้นที่นี้ได้ไหม
function canEditZone(u, zone) {
  if (!canEdit(u)) return false;
  if (seesAllZones(u)) return true;
  return !zone || zone === ALL_ZONES || userZones(u).includes(zone);
}
// ข้อความบอกเหตุผลเวลาถูกปฏิเสธ — จะได้ไม่งงว่าทำไมบันทึกไม่ได้
function zoneDenyMsg(u, zone) {
  // ชื่อที่แสดงแทนรหัส — รหัส AUTOMATION คือ "AUTOMATION 1" และ AUTOMATION2 คือ "AUTOMATION 2" (30 ก.ย. 2026)
  const nm = (c) => c === ALL_ZONES ? "ทุกพื้นที่" : String((zoneByCode(c) || {}).name || c).toUpperCase();
  return `บัญชีนี้ดูแลพื้นที่ ${userZones(u).map(nm).join(" / ")} — ดูพื้นที่ ${nm(zone)} ได้ แต่บันทึก/แก้ไข/อนุมัติไม่ได้` +
         ` (ให้ผู้ดูแลระบบหรือ Supervisor ติ๊กพื้นที่เพิ่มให้ที่ ตั้งค่าระบบ → ผู้ใช้)`;
}
function canApprove(u) { return u && (u.role === "leader" || u.role === "admin"); }
// อนุมัติ/แก้รายการของพื้นที่หนึ่ง — หัวหน้าต้องมีพื้นที่นั้นด้วย (ดู seesAllZones)
function canApproveZone(u, zone) { return !!canApprove(u) && canEditZone(u, zone); }
const approveDeny = (res, u, zone) => res.status(403).json({ error: zoneDenyMsg(u, zone), wrongZone: true });
function isAdmin(u) { return u && u.role === "admin"; }

function inRange(r, year, month) {
  if (year && r.date.slice(0, 4) !== String(year)) return false;
  if (month && r.date.slice(5, 7) !== String(month).padStart(2, "0")) return false;
  return true;
}
function hasNG(r) { return (r.items || []).some((i) => i.result === "X"); }

/* วันที่ของ "วันนี้" ตามเวลาเครื่องเซิร์ฟเวอร์ (ใบเช็คเก็บวันที่เป็น YYYY-MM-DD เวลาท้องถิ่น) */
function todayYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/* ใบเช็คของวันที่ยังไม่ถึงกรอกไม่ได้ — ยกเว้นผู้ดูแลระบบ
 * เหตุผล: ใบที่ลงวันล่วงหน้าแปลว่ามีคนเซ็นว่าตรวจเครื่องในวันที่ยังไม่เกิดขึ้น และมันยังไปกวน
 *   - การเตือน "วันที่ยังไม่ได้เช็ค" (นับย้อนจากวันที่บนใบ)
 *   - การเติม "-" ตอน Export ซึ่งตั้งใจเว้นว่างไว้ให้วันในอนาคต
 * ปล่อยให้ admin ทำได้ เผื่อต้องแก้/ย้ายข้อมูลจริง ๆ */
function futureDateProblem(u, date) {
  if (isAdmin(u)) return null;
  const t = todayYmd();
  if (String(date || "") <= t) return null;
  return `เลือกวันที่ล่วงหน้าไม่ได้ (วันนี้คือ ${t}) — ถ้าจำเป็นต้องให้ผู้ดูแลระบบเป็นคนกรอก`;
}

// ---------- Middleware ----------
app.use(express.json({ limit: "20mb" }));

/* ---------- บีบอัด JSON ที่ตอบกลับ (gzip) ----------
 * ทำเฉพาะ res.json() เท่านั้น — ไม่แตะ SSE (/api/events), ไฟล์แนบ หรือไฟล์ static
 * เพราะ SSE ต้องส่งทีละบรรทัดทันที ถ้าเอาไปบีบด้วยจะค้างอยู่ในบัฟเฟอร์ไม่ถึงเบราว์เซอร์
 * ใช้ zlib.gzip แบบ async (ไม่ใช่ gzipSync) เพราะมันไปทำใน threadpool ของ libuv
 * = ใช้คอร์อื่นของเครื่องได้จริง ไม่ไปแย่งเธรดหลักที่คนอื่นรอคิวอยู่
 * ก้อนเล็กกว่า 1 KB ไม่บีบ ไม่คุ้มค่า CPU */
app.use((req, res, next) => {
  const sendJson = res.json.bind(res);
  res.json = (body) => {
    let buf;
    try { buf = Buffer.from(JSON.stringify(body), "utf8"); } catch { return sendJson(body); }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    if (buf.length < 1024 || !/\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
      res.setHeader("Content-Length", buf.length);
      return res.end(buf);
    }
    zlib.gzip(buf, { level: 6 }, (err, gz) => {
      if (err) { res.setHeader("Content-Length", buf.length); return res.end(buf); }
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Vary", "Accept-Encoding");
      res.setHeader("Content-Length", gz.length);
      res.end(gz);
    });
    return res;
  };
  next();
});
/* ---------- ประวัติการใช้งาน "ใครทำอะไร" (15 ต.ค. 2026) — audit.js · เก็บ db/audit.db ----------
 * ต้องอยู่หลังตัวบีบ gzip (มันห่อ res.json ซ้อนอีกชั้นเพื่อจดข้อความ error) และก่อน route ทุกเส้น
 * ดูได้ที่ /settings#log — ผู้ดูแลระบบ + Supervisor (GET /api/audit) */
const audit = require("./audit.js");
audit.start({
  dbFile: path.join(DB_DIR, "audit.db"),
  reqUser, signName, isSupervisor: (u) => isSupervisor(u),
  machineInfo: (code) => { const m = MACHINES.find((x) => x.code === code) || PM_MACHINES.find((x) => x.code === code); return m ? { name: m.name, zone: m.zone } : null; },
  recordById: (id) => store.records.find((r) => r.id === id) || (coldRows("id = ?", [+id])[0] || {}).r,   // ใบเก่าใน DB ด้วย
  userSnap: (un) => {
    const u = store.users.find((x) => x.username.toLowerCase() === String(un).toLowerCase());
    if (!u) return null;
    return { "ยศ": isSupervisor(u) ? "Supervisor" : ({ guest: "ผู้เยี่ยมชม", member: "สมาชิก", leader: "หัวหน้า", admin: "ผู้ดูแลระบบ" }[u.role] || u.role),
      "พื้นที่": userZones(u).join(", "), "อีเมล": u.email || "", "ชื่อ": signName(u) };
  },
  userLabel: (un) => { const u = store.users.find((x) => x.username.toLowerCase() === String(un).toLowerCase()); const n = u ? signName(u) : ""; return n && n !== un ? `${un} (${n})` : un; },
});
app.use(audit.middleware());
/* ===== ผู้เยี่ยมชม / ไม่ได้ล็อกอิน = ดูได้อย่างเดียว ทุกหน้า ทุกเส้น (24 พ.ย. 2026) =====
 * หน้างาน: "SIS ทำไมผมกดแล้วสามารถลบหรือบันทึกได้ทั้งๆที่เป็น GUEST ผมว่ามีหลายอันเลยนะ แก้ให้หมดอย่าให้คนมาเจอ"
 * เดิมแต่ละ route กันเอง — Line Stop / ใบขอ Setup ตั้งใจเปิดให้ไม่ต้องล็อกอิน (Production) และบางเส้นลืมกัน
 * ตอนนี้ด่านเดียวหน้าทุก route: POST/PUT/PATCH/DELETE ใต้ /api/ ต้องเป็นบัญชีจริง
 *   = ไม่ใช่ผู้เยี่ยมชม (guest ชั่วคราว) · Production ต้องอนุมัติแล้ว (role "guest" + dept PROD + approved — กติกาเดียวกับ who() ใน setup_req.js)
 * ยกเว้นเฉพาะ WRITE_OPEN: ล็อกอิน/สมัคร · บอร์ด ESP32 (route เช็คกุญแจบอร์ดเอง) · ตรวจรหัสเครื่อง (อ่านอย่างเดียว) · ถาม Jarvis ·
 *   ช่างรับงาน/ซ่อมเสร็จจาก Pop up แจ้งเครื่องหยุด (line_stop.js เช็คเลขพนักงานว่าเป็นบัญชีช่างจริงเอง) · หน้า Daily บอกว่ากำลังเปิดใบเครื่องไหน (เช็ค canEdit เอง)
 * ⚠ เพิ่ม route ใหม่ที่ต้องให้คนไม่ล็อกอินเขียนได้ = ใส่ใน WRITE_OPEN พร้อมเหตุผล — ห้ามข้ามด่านด้วย header (x-device-key ใครก็ส่งได้) */
const realWriter = (u) => !!u && !u.guest && (u.role !== "guest" || (u.dept === "PROD" && !!u.approved));
const WRITE_OPEN = [
  /^\/api\/auth\/(login|register|guest|logout|link-login)$/,
  /^\/api\/setup\/device\/status$/, /^\/api\/iot\/report$/, /^\/api\/locker\/sync$/, /^\/api\/robot\/dev\/sync$/,
  /^\/api\/passcodes\/verify$/, /^\/api\/fixture\/passcode\/verify$/,
  /^\/api\/ask$/,
  /^\/api\/linestop\/entry\/\d+\/(accept|finish)$/,
  /^\/api\/monitor\/working$/,
  // ขอ Setup: ใบนี้ให้ Production พิมพ์บัญชี+รหัสผ่านในใบทุกครั้ง (setup_req.js verifyLogin — เครื่องหน้างานใช้ร่วมกัน ไม่เชื่อ session) = กันเองแล้ว
  /^\/api\/setup\/request$/,
];
/* SIS ไม่ต้องล็อกอิน เฉพาะขั้นของ Production (24 พ.ย. 2026 หน้างาน: "แจ้งช่างไม่ต้อง login setup ด้วยของ sis")
 *   แจ้งเครื่องหยุดใบใหม่ของไลน์ noLogin (line_stop.js กันแก้ใบ/ส่วนช่างเอง) ·
 *   ตรวจรับ / จบการผลิต / ยกเลิก ใบ Setup ของพื้นที่ NOLOGIN_ZONES (setup_req.js — ยกเลิกหลังช่างรับ = หัวหน้าเท่านั้น route กันเอง)
 *   ขอ Setup อยู่ใน WRITE_OPEN แล้ว (route เช็คเองว่าพื้นที่นี้ใช้ชื่อหรือต้องใส่ User + รหัส) */
let setupApi = null;                    // setup_req.js ลงทะเบียนทีหลัง — ด่านถามตอนมีคำขอเข้ามา
const openNoLogin = (req) => {
  const b = req.body || {};
  // Line Stop: SIS = ใบใหม่เท่านั้น · AUTOMATION = ใบใหม่ + แก้ใบ (26 พ.ย. 2026) — line_stop.js noLoginLine ตัดสิน
  if (req.path === "/api/linestop/entry") return !!lineStopApi && lineStopApi.noLoginLine(b.line, !!b.id);
  const m = req.path.match(/^\/api\/setup\/(\d+)\/(confirm|end|cancel)$/);
  return !!(m && setupApi && setupApi.noLoginReq(+m[1]));
};
app.use((req, res, next) => {
  if (!/^(POST|PUT|PATCH|DELETE)$/.test(req.method) || !req.path.startsWith("/api/")) return next();
  if (WRITE_OPEN.some((re) => re.test(req.path)) || openNoLogin(req)) return next();
  const u = reqUser(req);
  if (realWriter(u)) return next();
  const error = !u ? "ต้องเข้าสู่ระบบก่อนบันทึก"
    : u.dept === "PROD" && !u.guest ? "บัญชี Production นี้ยังรออนุมัติ — ให้หัวหน้า/SENIOR ของพื้นที่อนุมัติก่อน จึงจะบันทึกได้"
    : "ผู้เยี่ยมชมดูได้อย่างเดียว — เข้าสู่ระบบด้วยบัญชีพนักงานก่อนบันทึก";
  res.status(401).json({ ok: false, needLogin: 1, error });
});
app.get("/log", (req, res) => res.redirect("/settings#log"));

// landing page at "/", maintenance app at "/automation", spare at "/spare"
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "public", "home.html")));
app.get("/automation", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.get("/spare", (req, res) => res.sendFile(path.join(__dirname, "public", "spare.html")));
/* ใบรับรอง CA ให้มือถือ/คอมเครื่องอื่นโหลดไปติดตั้ง — เสิร์ฟผ่าน http ได้ (ตั้งใจ)
 * ถ้าให้โหลดผ่าน https อย่างเดียวจะติดไก่กับไข่: ต้องเชื่อ CA ก่อนถึงจะเปิด https ได้
 * ไฟล์นี้เป็น **ส่วนสาธารณะ** ของ CA ไม่มี private key จึงแจกได้ ไม่ใช่ความลับ
 * (private key อยู่ใน certs/maint-ca.pfx บนเครื่องเซิร์ฟเวอร์เท่านั้น อันนั้นห้ามแจก)
 * Content-Type ต้องเป็น x-x509-ca-cert ไม่งั้น Android/iOS ไม่เสนอให้ติดตั้ง */
app.get("/maint-ca.crt", (req, res) => {
  const f = path.join(__dirname, "certs", "maint-ca.crt");
  if (!fs.existsSync(f))
    return res.status(404).send("ยังไม่ได้สร้างใบรับรอง — รัน make_cert.bat บนเครื่องเซิร์ฟเวอร์ก่อน");
  res.setHeader("Content-Type", "application/x-x509-ca-cert");
  res.setHeader("Content-Disposition", 'attachment; filename="maint-ca.crt"');
  res.end(fs.readFileSync(f));
});

// พื้นที่ FIXTURE — หน้าของตัวเอง (ค้นเลข fixture แล้วกรอกรายเดือน) ดู fixture.js
app.get("/fixture", (req, res) => res.sendFile(path.join(__dirname, "public", "fixture.html")));
// หน้าดูตัวอย่างเมล (เปิดจากปุ่ม "ดู" ในหน้าตั้งค่าเมล) — ตัวเนื้อเมลมาจาก /api/mail-preview
app.get("/mail-preview", (req, res) => res.sendFile(path.join(__dirname, "public", "mailpreview.html")));
// หน้าตั้งค่าระบบ (เฉพาะแอดมิน) — ค่าที่ใช้ร่วมกันทุกพื้นที่ อยู่ที่เดียวที่นี่
app.get("/settings", (req, res) => res.sendFile(path.join(__dirname, "public", "settings.html")));
// หน้าพิมพ์ป้าย QR หน้าเครื่อง (ข้อมูลในหน้าดึงจาก /api/qr-links ที่กันเฉพาะผู้ดูแลระบบ)
app.get("/qr-print", (req, res) => res.sendFile(path.join(__dirname, "public", "qrprint.html")));
/* Traceability เอาออกจากเว็บแล้ว (14 ต.ค. 2026) — หน้างาน: "อ่านแบบเดียวกับ A1 แล้วเอา Traceability ออก จะได้ไม่ต้องไปยุ่งกับ V7
 * … V7 มันโปรแกรมไว้สำหรับแยกประเภทของ NG" · ดู NG/serial/Export รายงาน ใช้โปรแกรม V7 · ลิงก์เก่าพามาหน้า OEE แทน
 * ⚠ เว็บไม่เปิด traceability.db ของ V7 อีกแล้ว — log เครื่อง A2/EOL/COMMU ดูดเองใน machine_logs.js (เก็บ db/machine_logs.db) */
app.get("/traceability", (req, res) => res.redirect("/oee-board"));
const mlogs = require("./machine_logs.js");
mlogs.start({ dbFile: path.join(DB_DIR, "machine_logs.db"), onChange: () => broadcast() });
app.get("/api/machine-logs/status", (req, res) => res.json({ ok: true, ...mlogs.status() }));
/* เอกสารสำหรับนักพัฒนา (public/CLAUDE.md) ต้องอยู่ใน public/ เพราะ Claude Code โหลดตามโฟลเดอร์
 * แต่ไม่ใช่ของที่ควรเปิดผ่านเว็บได้ (30 ก.ย. 2026 — เดิม /CLAUDE.md เปิดได้ 120 KB) → .md ทุกไฟล์ใน public ตอบ 404 */
app.use((req, res, next) => (/\.md$/i.test(req.path) ? res.status(404).end() : next()));
app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads", express.static(UPLOAD_DIR));
// เดิม /spare_images + state/route ของ Spare Part module อยู่ตรงนี้ทั้งหมด
// ย้ายไปอยู่ spare.js แล้ว (ลงทะเบียนผ่าน spareApi ด้านล่าง หลัง app ถูกสร้าง)

app.use("/shift_images", express.static(path.join(__dirname, "shift_images")));
const SHIFT_IMG_DIR = path.join(__dirname, "shift_images");
if (!fs.existsSync(SHIFT_IMG_DIR)) fs.mkdirSync(SHIFT_IMG_DIR, { recursive: true });

app.use("/rev_images", express.static(path.join(__dirname, "rev_images")));
const REV_IMG_DIR = path.join(__dirname, "rev_images");
if (!fs.existsSync(REV_IMG_DIR)) fs.mkdirSync(REV_IMG_DIR, { recursive: true });

/* รูปที่ช่างถ่ายตอนตรวจเช็ค (Daily + PM) — คนละเรื่องกับ "รูปคู่มือ" ใน uploads/
 * รูปคู่มือ = ตัวอย่างวิธีตรวจ ผู้ดูแลตั้งไว้ครั้งเดียว
 * รูปในนี้ = หลักฐานของแต่ละใบ ผูกกับ record.items[].images (เก็บแค่ชื่อไฟล์) */
app.use("/check_images", express.static(path.join(__dirname, "check_images")));
const CHECK_IMG_DIR = path.join(__dirname, "check_images");
if (!fs.existsSync(CHECK_IMG_DIR)) fs.mkdirSync(CHECK_IMG_DIR, { recursive: true });

// รับ base64 หลายรูป -> เขียนไฟล์ในโฟลเดอร์ที่ระบุ คืน array ชื่อไฟล์
function saveImagesTo(dir, prefix, arr) {
  const out = [];
  if (!Array.isArray(arr)) return out;
  arr.slice(0, 6).forEach((dataUrl) => {
    if (typeof dataUrl !== "string") return;
    if (!dataUrl.startsWith("data:")) { out.push(dataUrl); return; }
    const m = dataUrl.match(/^data:image\/(\w+);base64,(.+)$/);
    if (!m) return;
    const buf = Buffer.from(m[2], "base64");
    if (buf.length > 5 * 1024 * 1024) return;
    const ext = m[1] === "jpeg" ? "jpg" : m[1];
    const fn = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    try { fs.writeFileSync(path.join(dir, fn), buf); out.push(fn); } catch (e) { logSwallow("เขียนรูปไม่ได้ " + dir, e); }
  });
  return out;
}
// รับ base64 หลายรูป -> เขียนไฟล์ คืน array ชื่อไฟล์ (จำกัด 6 รูป, 5MB/รูป)
function saveShiftImages(arr) {
  const out = [];
  if (!Array.isArray(arr)) return out;
  arr.slice(0, 6).forEach((dataUrl) => {
    if (typeof dataUrl !== "string") return;
    // ถ้าเป็นชื่อไฟล์เดิม (ไม่ใช่ data:) เก็บไว้ตามเดิม
    if (!dataUrl.startsWith("data:")) { out.push(dataUrl); return; }
    const m = dataUrl.match(/^data:image\/(\w+);base64,(.+)$/);
    if (!m) return;
    const buf = Buffer.from(m[2], "base64");
    if (buf.length > 5 * 1024 * 1024) return;
    const ext = m[1] === "jpeg" ? "jpg" : m[1];
    const fn = `shift_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    try { fs.writeFileSync(path.join(SHIFT_IMG_DIR, fn), buf); out.push(fn); } catch (e) { logSwallow("เขียนรูป Shift ไม่ได้", e); }
  });
  return out;
}
// ลบไฟล์รูปที่ไม่ได้ใช้แล้ว (ตอนแก้ใบเช็คแล้วเอารูปออก / ตอนลบใบเช็ค)
// เงียบเสมอ — ไฟล์หายไปก่อนแล้วก็ไม่ใช่เรื่องผิดปกติ
function dropImages(dir, names) {
  (names || []).forEach((fn) => {
    if (typeof fn !== "string" || !fn || fn.startsWith("data:")) return;
    if (fn.includes("/") || fn.includes("\\") || fn.includes("..")) return;   // กันชื่อไฟล์แปลกๆ พาไปลบที่อื่น
    try { fs.unlinkSync(path.join(dir, fn)); } catch {}
  });
}
/* รวมชื่อไฟล์รูปของทุกข้อในใบเช็ค — ไว้เทียบหาไฟล์ที่ถูกเอาออก
 * ⚠ ต้องรวม imagesAfter ("รูปหลังแก้ไข" 7 ก.ย. 2026) ด้วย ไม่งั้นลบใบแล้วไฟล์รูปหลังแก้
 *   ค้างใน check_images/ ตลอดไป — บั๊กแบบเดียวกับที่ฝั่ง fixture เคยเป็นกับรูปหมายเหตุ */
function imagesOfItems(items) {
  const out = [];
  (Array.isArray(items) ? items : []).forEach((it) => {
    (Array.isArray(it && it.images) ? it.images : []).forEach((f) => { if (typeof f === "string") out.push(f); });
    (Array.isArray(it && it.imagesAfter) ? it.imagesAfter : []).forEach((f) => { if (typeof f === "string") out.push(f); });
  });
  return out;
}
/* ก๊อป items ไปอีกวัน — ตั้งใจ "ไม่ก๊อปรูป" 2 เหตุผล
 * 1) รูปคือหลักฐานของวันนั้นจริงๆ เอาไปแปะอีกวันคือข้อมูลผิด
 * 2) ถ้าก๊อปชื่อไฟล์ไปด้วย จะมี 2 record ชี้ไฟล์เดียวกัน พอลบใบหนึ่งอีกใบรูปหายทันที */
function copyItems(items) {
  return (Array.isArray(items) ? items : []).map((it) => {
    const { images, ...rest } = it || {};
    return JSON.parse(JSON.stringify(rest));
  });
}
/* ล้างข้อมูลใบตรวจเช็ครายวันก่อนเก็บ
 * เดิม POST/PUT /api/records เก็บ items ดิบทั้งก้อนตามที่หน้าเว็บส่งมา ซึ่งพอมีรูปแล้วปล่อยดิบไม่ได้
 * — base64 ทั้งรูปจะลงไปนอนอยู่ใน data.db ทุกครั้งที่ save() เขียนทั้งตารางใหม่ */
const CHK_MAX_IMG = 6;   // รูปต่อ 1 ข้อ (เท่ากับที่ saveImagesTo ตัดให้อยู่แล้ว)
/* ---------- ข้อที่กรอกค่า ต้องมีรูป (Daily) ----------
 * กติกาเดียวกับฝั่ง fixture: ตัวเลขที่พิมพ์เองย้อนตรวจไม่ได้ ต้องมีรูปคู่เสมอ
 * ⚠ **ไม่มีข้อยกเว้นแล้ว** — ข้อ "ลม" (แรงดันลม) เคยได้รับยกเว้นตั้งแต่ 3 ก.ย. 2026
 *   (ตอนนั้นหน้างานบอกว่าถ่ายเกจยาก จะใส่หรือไม่ก็ได้) แต่ 11 ก.ย. 2026 สั่งกลับมาบังคับ
 *   "ตรวจสอบลม ให้บังคับลงรูปด้วย" -> ตอนนี้ข้อกรอกค่าทุกข้อต้องมีรูป ไม่มีข้อยกเว้น
 *   ถ้าจะเอายกเว้นกลับมา ต้องใส่คืน **3 ที่** (ดู public/CLAUDE.md) ไม่ใช่แค่ตรงนี้
 * "ข้อกรอกค่า" ดูจาก spec ที่เป็นช่วงตัวเลข เช่น "0.4-0.6 Mpa" (กติกาเดียวกับ isValueEntry
 * ในหน้าเว็บ ต้องแก้คู่กันเสมอ) · ผู้ดูแลระบบข้ามได้ */
const isValueEntrySpec = (spec) => /\d[\d,.]*\s*[-–]\s*\d/.test(String(spec || ""));
/* เกณฑ์แบบ "±" (24 ก.ย. 2026) — หน้างานสั่ง *"ROBOT SOLDERING มันจะมีพวกอุณหภูมิที่ต้องกรอกค่ากับถ่ายรูป"*
 * ใบจริงเขียนเกณฑ์เป็น "90 ± 10°C" / "ใกล้เคียงกับเครื่องมือวัด ±10 °C" / "12 ± 0.5 Volt" ไม่มีขีด A-B
 * ระบบเลยนึกว่าเป็นข้อ O/X ทั้งที่ใบให้เขียนตัวเลข
 * ⚠ **เปิดเฉพาะ SIS + ROBOT_SOLDERING** (หน้างาน: "แก้สอง ZONE นี้ก่อน") — FCT มีข้อ ± อีก 15 ข้อ
 *   (Power supply 13.5 ± 0.1 V ฯลฯ) ถ้าจะเปิดให้เติมรหัสพื้นที่ใน TOL_ZONES ทั้งที่นี่และ app.js
 * ⚠ ต้องแก้คู่กับ isValueEntry() ใน public/app.js เสมอ ไม่งั้นป้ายบอกว่าต้องมีรูปแต่บันทึกผ่าน (หรือกลับกัน) */
const TOL_ZONES = new Set(["SIS", "ROBOT_SOLDERING", "FCT", "MAKITA"]);   // FCT + MAKITA (ใช้ใบชุด FCT) เปิด 25 ก.ย. 2026
const isValueEntryFor = (machine, spec) =>
  isValueEntrySpec(spec) || (TOL_ZONES.has(zoneOfMachine(machine)) && /±\s*\d/.test(String(spec || "")));
function valueShotMissing(machine, items) {
  const need = [];
  const grp = {};          // shotGroup -> { first, filled, img } — ทั้งกลุ่มใช้รูปร่วมกัน (ดู SIS_SHOT)
  (CHECKLISTS[machine] || []).forEach((it) => {
    if (!isValueEntryFor(machine, it.spec) && !it.valSpec) return;
    const subs = Array.isArray(it.subs) ? it.subs : [];
    const nos = subs.length ? subs.map((s) => String(s.no)) : [String(it.no)];
    nos.forEach((no) => {
      const rec = (items || []).find((x) => String(x.no) === no);
      // ข้อ O/X + ค่า (valSpec): รูปคือหลักฐานของ "ตัวเลข" — ใบเก่าที่มีแต่ O จึงไม่โดน (ด่าน dualMissing คุมเรื่องต้องมีเลขแทน)
      const has = it.valSpec ? String(rec && rec.value || "").trim() : (rec && (rec.result || rec.value));
      if (it.shotGroup) {
        const g = (grp[it.shotGroup] = grp[it.shotGroup] || { first: no, filled: false, img: false });
        if (rec && has) g.filled = true;
        if (rec && (rec.images || []).length) g.img = true;
        return;
      }
      if (rec && has && !((rec.images || []).length)) need.push(no);
    });
  });
  Object.values(grp).forEach((g) => { if (g.filled && !g.img) need.push(g.first); });
  return need;
}
/* ---------- ข้อที่หัวหน้าติ๊ก "📷 บังคับรูป" ในหน้าแก้รายการ (16 ต.ค. 2026) ----------
 * หน้างาน: "การเปลี่ยนหรือแก้ไขใบเช็คชีทสามารถทำให้ข้อนี้บังคับถ่ายรูปได้ไหม" → it.shot = 1 (cleanDailyItems / cleanPmItems)
 * Daily: ติ๊กผลแล้ว (O / X / ⊗ หรือพิมพ์ค่า) ต้องมีรูป · "-" = ไม่ได้ใช้ ไม่ต้องถ่าย · ข้อกรอกค่าโดนกฎเดิมอยู่แล้ว ไม่นับซ้ำ
 * ⚠ ใบเดิมที่ข้อนั้นมีผลแต่ไม่มีรูปอยู่แล้ว (บันทึกก่อนติ๊ก) ไม่บล็อก — กติกาเดียวกับทุกครั้งที่เริ่มบังคับรูป
 * ⚠ ต้องตรงกับ forcedShotNos() + ด่านใน saveRecord() ของ public/app.js · PM อยู่ใน pmCheckMissing() */
function forcedShotMissing(machine, items, prevItems) {
  const need = [];
  const by = (list, no) => (list || []).find((x) => String(x.no) === no);
  const done = (r) => !!r && ((r.result && r.result !== "-") || (!r.result && !!String(r.value || "").trim()));
  (CHECKLISTS[machine] || []).forEach((it) => {
    if (!it.shot || isValueEntryFor(machine, it.spec) || it.valSpec) return;
    const nos = Array.isArray(it.subs) && it.subs.length ? it.subs.map((s) => String(s.no)) : [String(it.no)];
    nos.forEach((no) => {
      const rec = by(items, no), p = by(prevItems, no);
      if (!done(rec) || (rec.images || []).length) return;
      if (done(p) && !(p.images || []).length) return;
      need.push(no);
    });
  });
  return need;
}

/* ---------- PM: ข้อกรอกค่า ต้องมีทั้ง "ค่า" และ "รูป" เมื่อทำแล้ว ----------
 * 23 ก.ย. 2026 หน้างานสั่ง "PM Check Guide Lock Jig บังคับถ่ายรูปด้วย" (ตอนนั้นจับจากชื่อข้อ)
 * 24 ก.ย. 2026 หน้างานสั่งต่อ "Probe PIN SIS 50000 ... ปรับเลยว่าต้องกรอกค่าและถ่ายรูป ... ต้องการเช็คค่า Probe"
 *   -> ขยายเป็น **ทุกข้อที่ฟอร์มมีช่องกรอกค่า** (`PM_VAL_SLOTS`) — ไล่ดูแล้วทุกข้อที่มีช่องเป็นค่าที่วัดจริงทั้งหมด:
 *   Guide Lock Jig 10 เครื่อง · UVCURE ข้อ 3 (UV mJ) · SIS: ลม 4 เครื่อง · จำนวนครั้ง Probe pin (SISTSU/SISMCU ข้อ 7)
 *   · Guide lock PCB (SISTSU/SISMCU ข้อ 8)
 * "ทำแล้ว" = ติ๊กทำ / ติ๊กสัปดาห์ไหนก็ได้ / กรอกค่าไว้บ้าง · ใส่ "-" = เดือนนี้ไม่ได้ทำ ไม่ต้องมีค่า/รูป
 * ทำแล้วต้อง (1) กรอกค่า **ครบทุกช่อง** (ช่องที่ไม่มีของจริงให้ใส่ "-") (2) มีรูปอย่างน้อย 1 รูป
 * ⚠ ใบเดิมที่ทำข้อนี้ไว้แล้วแต่ขาดค่า/รูป (บันทึกก่อนมีกฎ) ไม่บล็อก — ไม่งั้นเปิดมาติ๊กข้ออื่นแล้วบันทึกไม่ได้
 * ⚠ ต้องแก้คู่กับ savePmRecord() ใน public/app.js เสมอ · ผู้ดูแลระบบข้ามได้ (กติกาเดียวกับ Daily)
 *
 * 5 ต.ค. 2026 หน้างาน: *"ตรวจสอบ Guide Lock Jig มันมี 2 ค่าให้ใส่ 2 รูป"* — ข้อ Guide Lock Jig วัด 2 ตัว (ตัวที่ 1/2)
 *   รูปเดียวพิสูจน์ได้ค่าเดียว -> **ต้องมีรูปเท่าจำนวนค่าที่วัดจริง** (ช่องที่ใส่ "-" ไม่นับ · อย่างน้อย 1 รูป)
 *   ข้ออื่นยังเป็น 1 รูปเหมือนเดิม (SIS ลม 4 ช่อง ไม่ได้สั่ง) — ตัวนับคือ pmShotNeed() ฝั่งหน้าเว็บมีคู่กัน */
const PM_SHOT_PER_VAL_RE = /guide\s*lock\s*jig/i;
function pmShotNeed(def, values, n) {
  if (!def || !PM_SHOT_PER_VAL_RE.test(def.name || "")) return 1;
  const real = (values || []).slice(0, n).filter((v) => v && v !== "-").length;
  return Math.max(1, real);
}
/* 20 ต.ค. 2026 หน้างาน: "PM อันไหนมีให้กรอกค่าให้บังคับทำ"
 *   เดิมบังคับค่าเฉพาะตอนติ๊กทำแล้ว — ปล่อยข้อว่างไว้แล้วกด "บันทึกเท่าที่มี" ก็ผ่าน
 *   -> due = ใบเดือนนี้หรือเดือนถัดไป: ข้อกรอกค่าที่ยังไม่ทำและไม่ได้กด "–" = บล็อก (เข้า out.value)
 *   ใบเดือนก่อน ๆ ไม่บล็อก (วัดย้อนหลังไม่ได้ — กติกาเดียวกับ "ใบเดิมไม่บล็อก") · ⚠ คู่กับ savePmRecord() */
function pmCheckMissing(machine, rawItems, prevByNo, due, month) {
  const slots = PM_VAL_SLOTS[machine] || {};
  const defs = PM_CHECKLISTS[machine] || [];
  const out = { value: [], shot: [] };
  const vals = (it) => (Array.isArray(it.values) ? it.values : []).map((v) => String(v == null ? "" : v).trim());
  const filled = (it) => !!it && !it.skip && (!!it.done
    || (Array.isArray(it.weeks) && it.weeks.some(Boolean)) || vals(it).some(Boolean));
  if (due) Object.keys(slots).forEach((no) => {
    const dn = defs.find((d) => String(d.no) === no);
    if (!(slots[no] || []).length || !dn) return;
    if (!pmMainDue(dn, month)) return;   // ไม่ถึงรอบเดือนนี้ = ไม่ต้องทำ ไม่ต้องกด "–" (2 พ.ย. 2026) · ⚠ คู่กับ savePmRecord()
    const it = (Array.isArray(rawItems) ? rawItems : []).find((x) => x && String(x.no) === no);
    if (!(it && it.skip) && !filled(it)) out.value.push(no);
  });
  (Array.isArray(rawItems) ? rawItems : []).forEach((it) => {
    const n = (slots[String(it && it.no)] || []).length;
    if (!filled(it)) return;
    const p = (prevByNo || {})[String(it.no)];
    const def = defs.find((d) => String(d.no) === String(it.no));
    if (!n) {
      // 📷 บังคับรูป (หัวหน้าติ๊กในหน้าแก้รายการ — 16 ต.ค. 2026) · ทำแล้วต้องมีรูป 1 รูป · ใบเดิมที่ไม่มีรูปอยู่แล้วไม่บล็อก
      if (def && def.shot && !(it.images || []).length && !(p && filled(p) && !(p.images || []).length)) out.shot.push(String(it.no));
      return;
    }
    const need = pmShotNeed(def, vals(it), n);
    const noVal = vals(it).slice(0, n).filter(Boolean).length < n;
    const noShot = (it.images || []).length < need;
    if (noVal && !(p && filled(p) && vals(p).slice(0, n).filter(Boolean).length < n)) out.value.push(String(it.no));
    // ใบเดิมที่บันทึกไว้ก่อนมีกฎ (รูปน้อยกว่าที่ต้องมีอยู่แล้ว) ไม่บล็อก — กติกาเดียวกับตอนเริ่มบังคับรูป
    if (noShot && !(p && filled(p) && (p.images || []).length < pmShotNeed(def, vals(p), n))) out.shot.push(String(it.no));
  });
  return out;
}

/* ---------- ข้อ "ติ๊ก O/X + กรอกค่า" (dual) — 25 ก.ย. 2026 ----------
 * หน้างานถาม: *"ตรวจสอบ Probe pin นั้นแหละเป็นทั้ง กลมๆ และใส่ค่าได้ไหม"* (ใบ Daily ของ SIS)
 * ใบจริงข้อนี้เช็คสภาพ (ไม่หัก ไม่งอ = O/X) ไม่มีเลข แต่หน้างานอยากเก็บ **จำนวนครั้งที่ใช้** ทุกวันด้วย
 * -> ข้อที่เข้า DUAL_RULES ได้ `valSpec` (เกณฑ์ของตัวเลข) ติดไปกับรายการ: หน้าเว็บวาดทั้งปุ่ม O/X และช่องเลข
 *    ต้องมี **ทั้งผล O/X และตัวเลข** + รูป (กติกาข้อกรอกค่า) · เกณฑ์เดียวกับใบ PM ข้อ 7 (45,000-50,000)
 * ⚠ ติดเฉพาะข้อที่ spec ไม่มีช่วงตัวเลขเอง (ไม่งั้นเป็นข้อกรอกค่าล้วนอยู่แล้ว) และไม่มีข้อย่อย
 * ⚠ ติดใหม่ทุกครั้งใน applyChecklistOverrides() — แก้รายการจากหน้าเว็บแล้วยังอยู่ (ไม่ได้เก็บลงข้อมูล)
 * ⚠ Export: ผล O = เขียนตัวเลขลงช่องวันนั้น (ดูเลข Probe ย้อนหลังได้) · X/⊗/- = เขียนสัญลักษณ์ (NG ต้องไม่หายจากใบ) */
const DUAL_RULES = [
  { zone: "SIS", re: /probe\s*pin/i, spec: "จำนวนครั้งที่ใช้ ต้องอยู่ระหว่าง 45,000-50,000 (ไม่เกิน 50,000)" },
];
function applyDualItems() {
  Object.keys(CHECKLISTS).forEach((code) => {
    const z = zoneOfMachine(code);
    /* 6 ต.ค. 2026: ใบฉบับใหม่ของ SISMCU/SISTSU/SISEOL มีข้อ "จำนวนการใช้งานของ Probe pin" แยกมาแล้ว
     * (ช่องกรอกเลข Left/Right) -> เครื่องที่มีข้อนับของตัวเองแล้วไม่ต้องยัดเลขเข้าข้อ O/X อีก ไม่งั้นกรอกซ้ำสองที่ */
    const own = (d) => CHECKLISTS[code].some((it) => d.re.test(it.item || "") && isValueEntrySpec(it.spec));
    const rules = DUAL_RULES.filter((d) => d.zone === z && !own(d));
    if (!rules.length) {
      CHECKLISTS[code] = CHECKLISTS[code].map((it) => { if (!it.valSpec) return it; const o = { ...it }; delete o.valSpec; return o; });
      return;
    }
    CHECKLISTS[code] = CHECKLISTS[code].map((it) => {
      const o = { ...it }; delete o.valSpec;
      if (isValueEntrySpec(o.spec) || (Array.isArray(o.subs) && o.subs.length)) return o;
      const r = rules.find((d) => d.re.test(o.item || ""));
      if (r) o.valSpec = r.spec;
      return o;
    });
  });
}
function dualMissing(machine, items, prevItems) {
  const need = [];
  // ใบเดิมที่บันทึกก่อนมีกฎ (มีแต่ O ไม่มีเลข) — เปิดแก้เรื่องอื่นแล้วต้องบันทึกได้ ไม่ไล่เก็บของเก่า
  const prev = {}; (Array.isArray(prevItems) ? prevItems : []).forEach((i) => { if (i) prev[String(i.no)] = i; });
  (CHECKLISTS[machine] || []).forEach((it) => {
    if (!it.valSpec) return;
    const rec = (items || []).find((x) => String(x.no) === String(it.no));
    if (!rec || !(rec.result || rec.value)) return;               // ยังไม่ได้แตะข้อนี้ = ไปเตือน "ยังกรอกไม่ครบ" ตามปกติ
    if (rec.result === "-") return;                                // "-" = ไม่ได้ใช้งานวันนั้น ไม่ต้องมีเลข
    if (rec.result && String(rec.value || "").trim()) return;
    const p = prev[String(it.no)];
    if (p && (p.result || p.value) && !(p.result && String(p.value || "").trim())) return;
    need.push(String(it.no));
  });
  return need;
}
const dualNos = (machine) => new Set((CHECKLISTS[machine] || []).filter((it) => it.valSpec).map((it) => String(it.no)));
// ค่าที่เขียนลงฟอร์ม Excel ของ 1 ข้อ — dual: ผล O ใช้ตัวเลข · ผลอื่นใช้สัญลักษณ์
const cellTextOf = (it, dual) => (dual && it.result && it.result !== "O") ? it.result : (it.value ? it.value : (it.result || ""));

/* ---------- ข้อ "ระบุตัวตนของ Jig / Fixture" — บังคับกรอก (16 ก.ย. 2026) ----------
 * หน้างานสั่ง: *"Item 1 หมายเลข Jig / Fixture · 2 Fixture / Jig name · 3 Model name
 * ถ้าเจอแบบนี้ในเช็คชีทให้บังคับกรอกด้วยนะ ... หรือ - ถ้าไม่มีการใช้งาน"*
 * ข้อพวกนี้ไม่ได้ถามว่าปกติไหม แต่ถามว่าวันนั้น **ใช้ Jig ตัวไหน รุ่นอะไร** — ติ๊ก O ทิ้งไว้
 * แล้วย้อนกลับไปหาตัว Jig ไม่ได้เลย · "-" ถือว่ากรอกแล้ว = วันนั้นไม่ได้ใช้ (หน้างานกำหนดเอง)
 * ⚠ จับจาก **ชื่อข้อทั้งข้อ** ไม่ใช่ "มีคำว่า Jig/Fixture" — มีข้อที่ชื่อมีคำนั้นอยู่ร้อยกว่าข้อ
 *   ("ตรวจสอบความสะอาด Jig function checker") พวกนั้นเป็นข้อเช็คปกติ ห้ามโดนด้วย
 * ⚠ ต้องแก้คู่กับ isTextEntry() / textEntryNos() ในหน้าเว็บเสมอ — ข้ามข้อที่มีข้อย่อยเหมือนกัน
 *   (ไม่มีใบไหนเขียนแบบนั้น ถ้าฝั่งหนึ่งนับแล้วอีกฝั่งไม่นับ = บล็อกไว้แต่หน้าเว็บไม่มีที่ให้กรอก)
 * ⚠ **ไม่ยกเว้นให้ admin** ต่างจากด่านรูป — พิมพ์ "-" ก็ผ่านแล้ว ไม่ได้ต้องไปหากล้อง */
const TEXT_ENTRY_RE = /^(หมายเลข )?(jig|fixture)( \/ (jig|fixture))?( no| name)?$|^model( no| name)?$/;
/* ชนิดของข้อระบุตัวตน — ใช้จับคู่ "ค่าที่เคยกรอก" ข้ามเครื่องในพื้นที่เดียวกัน (28 ก.ย. 2026)
 *   model = Model name/no · name = Fixture / Jig name · no = หมายเลข Jig / Fixture, Jig no. */
const textEntryKind = (item) => {
  const t = String(item || "").toLowerCase();
  return /model/.test(t) ? "model" : /name/.test(t) ? "name" : "no";
};
const isTextEntryItem = (item) =>
  TEXT_ENTRY_RE.test(String(item || "").toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "").trim());
function textEntryMissing(machine, items) {
  const need = [];
  (CHECKLISTS[machine] || []).forEach((it) => {
    if (!isTextEntryItem(it.item)) return;
    if (Array.isArray(it.subs) && it.subs.length) return;
    const no = String(it.no);
    const rec = (items || []).find((x) => String(x.no) === no);
    if (!rec || !String(rec.value || "").trim()) need.push(no);
  });
  return need;
}

/* ---------- บันทึกเพิ่มเติมของใบ Daily -> แจ้งหัวหน้า (14 ก.ย. 2026) ----------
 * หน้างานสั่ง: "ถ้ากรอกไปก็ให้มีแจ้งเตือน ให้หัวหน้าเช็คว่ากรอกอะไรมา"
 * rec.noteAlert = { at, by }            มีบันทึกใหม่ รอหัวหน้าอ่าน
 *               + { seenAt, seenBy }    หัวหน้ากดรับทราบแล้ว
 * ⚠ ติดธงเฉพาะตอน "ข้อความเปลี่ยน" — แก้ใบเรื่องอื่นโดยไม่แตะบันทึก ไม่ต้องเตือนซ้ำ
 * ⚠ ใบเก่าก่อนวันนี้ไม่มีธง = ไม่เด้งย้อนหลังเป็นร้อยใบใส่หัวหน้า
 * ⚠ ลบข้อความทิ้งจนว่าง = ถอนธง (ไม่มีอะไรให้อ่านแล้ว)
 * ⚠ ใบที่ก๊อปทั้งวัน (copy-day) ไม่ติดธง — ข้อความเดิมหัวหน้าเคยเห็นแล้วที่ใบต้นทาง */
function stampNoteAlert(rec, oldNote, who) {
  const cur = String(rec.note || "").trim();
  if (!cur) { delete rec.noteAlert; return; }
  if (cur === String(oldNote || "").trim()) return;
  rec.noteAlert = { at: new Date().toISOString(), by: String(who || "") };
}

/* ---------- ข้อที่ติ๊ก "แก้เสร็จแล้ว" ต้องมีรูปหลังแก้ไข (7 ก.ย. 2026) ----------
 * กติกาเดียวกับ needAfterShot ของใบ fixture: บอกว่าแก้แล้วต้องมีรูปผลงานเป็นหลักฐาน
 * ไม่งั้น "แก้แล้ว" เป็นแค่คำพูด ย้อนตรวจไม่ได้ · ผู้ดูแลระบบข้ามได้ (ไว้แก้/ทดสอบ)
 * ⚠ ตรวจจาก items ที่ผ่าน cleanRecordItems แล้วเท่านั้น เพราะรูปเพิ่งถูกเขียนเป็นไฟล์ตรงนั้น
 * ⚠ ใบเก่าไม่มีฟิลด์ done เลย จึงไม่มีทางโดนกฎนี้ย้อนหลัง */
function afterShotMissing(items, prevItems) {
  const prev = {};
  (Array.isArray(prevItems) ? prevItems : []).forEach((i) => { if (i) prev[String(i.no)] = i; });
  return (Array.isArray(items) ? items : []).filter((i) => {
    if (!i || !i.done || (i.imagesAfter || []).length) return false;
    /* ⚠ ข้อที่ "ใบเดิมก็ติ๊กแก้เสร็จไว้อยู่แล้วและไม่มีรูป" ห้ามบล็อก — ไม่งั้นใบที่ผู้ดูแลระบบ
     * (ซึ่งข้ามกฎนี้ได้) กรอกไว้ จะกลายเป็นใบที่คนหน้างานเปิดมาแล้ว **บันทึกไม่ได้ตลอดกาล**
     * กฎนี้มีไว้กันคนติ๊กว่าแก้เสร็จ "ในการแก้ครั้งนี้" โดยไม่มีหลักฐาน ไม่ใช่ไล่เก็บของเก่า */
    const p = prev[String(i.no)];
    if (p && p.done && !((p.imagesAfter || []).length)) return false;
    return true;
  }).map((i) => String(i.no));
}

/* ข้อ "ตรวจสอบ Counter" ของใบ Probe (P4) = ค่าและรูปเดียวกับข้อจำนวนครั้งที่ใช้ Probe pin ไม่ต้องกรอกซ้ำ (4 พ.ย. 2026)
 * ⚠ รูปชี้ไฟล์เดียวกันในใบเดียวกัน ลบใบ/ลบรูปได้ปกติ (dropImages เงียบเมื่อไฟล์หายแล้ว) · ใบเก่าที่ P4 เป็น O/X และยังไม่มีค่านับ = คงของเดิม */
function linkProbeCounter(machine, items, prevItems) {
  const list = CHECKLISTS[machine] || [];
  const def = list.find((x) => String(x.no) === "P4");
  if (!def || !def.linkTo) return items;
  const own = probeForm.countItemOf(list);
  const nos = own ? own.nos : ["P5"];
  const src = nos.map((no) => items.find((x) => String(x.no) === no)).filter(Boolean);
  const vals = src.map((x) => String(x.value || "").trim() || (x.result === "-" ? "-" : "")).filter(Boolean);
  const rest = items.filter((x) => String(x.no) !== "P4");
  if (!vals.length) { const old = (prevItems || []).find((x) => String(x.no) === "P4"); return old ? rest.concat(old) : rest; }
  const dash = vals.every((v) => v === "-");
  const imgs = [...new Set(src.flatMap((x) => x.images || []))];
  return rest.concat({ no: "P4", item: def.item, result: dash ? "-" : "", value: dash ? "" : vals.join("/"), ...(imgs.length ? { images: imgs } : {}) });
}
/* Setup มีในวันนั้นแต่ลืมเช็ค Daily (4 พ.ย. 2026 หน้างาน: "ให้เอาค่า PROBE PIN จาก SETUP ไปใส่ในค่าพวกที่ต้องใช้ใน PROBE หรือ counter เอาไปใส่พร้อมรูปแค่นั้น")
 * สร้างใบที่มีเฉพาะข้อนับ (+ P4) ติดธง setupFill · Dashboard ยังนับวันนั้นว่าไม่ได้เช็ค · ช่างมากรอกใบจริงทีหลังได้ ใบนี้ถูกแทนที่
 * ก๊อปไฟล์รูปแยกจากของใบ Setup ลบใบหนึ่งอีกใบรูปต้องไม่หาย · ชื่อไฟล์คงเวลาเดิม ป้ายรูปจะได้บอกเวลาที่ถ่ายจริง */
function fillDailyFromSetup({ machine, date, values, shots, reqId, by }) {
  if (!machineKnown(machine)) return "unknown";
  warmRange(date, date);   // ใบเก่ากว่าช่วงร้อน (ดู "ใบ Daily ช่วงร้อน")
  if (store.records.some((r) => r.machine === machine && r.date === date)) return "exists";
  const list = CHECKLISTS[machine] || [];
  const own = probeForm.countItemOf(list);
  const nos = own ? own.nos : list.some((x) => String(x.no) === "P5") ? ["P5"] : null;
  if (!nos) return "noitem";
  const nameOf = (no) => { for (const it of list) { if (String(it.no) === no) return it.item; const s = (it.subs || []).find((x) => String(x.no) === no); if (s) return s.label; } return ""; };
  const copyShot = (fn) => {
    if (typeof fn !== "string" || fn.includes("/") || fn.includes("\\") || fn.includes("..")) return null;
    const ms = (fn.match(/_(\d{13})_/) || [])[1] || Date.now();
    const nf = `chk_${ms}_${Math.random().toString(36).slice(2, 8)}${path.extname(fn)}`;
    try { fs.copyFileSync(path.join(CHECK_IMG_DIR, fn), path.join(CHECK_IMG_DIR, nf)); return nf; } catch (e) { logSwallow("ก๊อปรูป Setup ไม่ได้", e); return null; }
  };
  const perSlot = nos.length > 1 && values.length === nos.length;
  const vals = perSlot ? values : [values.filter((v) => v && v !== "-").join("/")];
  const items = [];
  nos.forEach((no, i) => {
    const v = String(vals[i] || "").trim();
    if (!v || v === "-") return;
    const pics = (perSlot ? (shots[i] ? [shots[i]] : []) : i === 0 ? shots : []).map(copyShot).filter(Boolean);
    items.push({ no: /^\d+$/.test(no) ? +no : no, item: nameOf(no), result: "", value: v, ...(pics.length ? { images: pics } : {}) });
  });
  if (!items.length) return "novalue";
  const now = new Date().toISOString();
  const rec = { id: ++store.seq, machine, date, items: linkProbeCounter(machine, items), note: "", operator: "", created_by: "", created_by_ip: "-",
    created_at: now, updated_by: "", updated_by_ip: "-", updated_at: now, approved_by: "", approved_at: "", setupFill: { id: reqId, by: by || "" } };
  store.records.push(rec);
  save(rec.id); broadcast();
  console.log(`[setup] ${machine} ${date} ไม่มีใบ Daily — เติมค่า Probe pin จากใบ Setup #${reqId}`);
  return "filled";
}

function cleanRecordItems(list) {
  return (Array.isArray(list) ? list : []).map((it) => {
    const o = it || {};
    const out = {
      no: typeof o.no === "number" ? o.no : String(o.no === undefined ? "" : o.no).slice(0, 20),
      item: String(o.item || "").slice(0, 200),
      result: String(o.result || "").slice(0, 4),
      value: String(o.value || "").slice(0, 200),
    };
    // รูปที่ส่งมาเป็น data: = ของใหม่ (เขียนไฟล์) ถ้าเป็นชื่อไฟล์ = ของเดิม (คงไว้)
    const imgs = saveImagesTo(CHECK_IMG_DIR, "chk", Array.isArray(o.images) ? o.images.slice(0, CHK_MAX_IMG) : []);
    if (imgs.length) out.images = imgs;
    /* ข้อที่ผิดปกติ: ปัญหาที่พบ / การแก้ใข / แก้เสร็จแล้ว / รูปหลังแก้ไข (7 ก.ย. 2026)
     * กติกาและชื่อฟิลด์ชุดเดียวกับใบ fixture — ใบเก่าไม่มีฟิลด์พวกนี้ ก็ไม่ต้อง migrate อะไร */
    if (o.problem) out.problem = String(o.problem).slice(0, 200);
    if (o.fix) out.fix = String(o.fix).slice(0, 200);
    if (o.done) out.done = true;
    // ติ๊ก "เปลี่ยน PROBE PIN แล้ว" — ตัวสั่งให้เลขนับสะสมของข้อนั้นเริ่มหนึ่งใหม่ (ดู /api/records/carry)
    if (o.replaced) out.replaced = true;
    const aft = saveImagesTo(CHECK_IMG_DIR, "chkafter", Array.isArray(o.imagesAfter) ? o.imagesAfter.slice(0, CHK_MAX_IMG) : []);
    if (aft.length) out.imagesAfter = aft;
    return out;
  });
}

// spare state + load/saveSpare() ย้ายไป spare.js แล้ว

// ===== Revision Log (บันทึกการแก้ไขโปรแกรม) =====
const REV_FILE = path.join(DB_DIR, "revision.json");
let revision = { logs: [], seq: 0 };
function loadRevision() {
  if (USE_SQLITE) {
    db.exec("CREATE TABLE IF NOT EXISTS rev_kv (k TEXT PRIMARY KEY, v TEXT);");
    const kv = {};
    db.prepare("SELECT k,v FROM rev_kv").all().forEach((r) => { try { kv[r.k] = JSON.parse(r.v); } catch (e) { logSwallow("rev_kv." + r.k + " อ่านไม่ออก", e); } });
    revision = { logs: kv.logs || [], seq: kv.seq || 0 };
  } else {
    try { revision = JSON.parse(fs.readFileSync(REV_FILE, "utf8")); }
    catch { revision = { logs: [], seq: 0 }; }
    revision.logs = revision.logs || []; revision.seq = revision.seq || 0;
  }
}
function saveRevision() {
  if (USE_SQLITE) {
    const ins = db.prepare("INSERT OR REPLACE INTO rev_kv(k,v) VALUES(?,?)");
    ["logs", "seq"].forEach((k) => ins.run(k, JSON.stringify(revision[k])));
  } else {
    fs.writeFileSync(REV_FILE, JSON.stringify(revision, null, 1), "utf8");
  }
}

// ===== Shift Change Meeting (ประชุมส่งกะ) =====
const SHIFT_FILE = path.join(DB_DIR, "shift.json");
let shift = { issues: [], handovers: [], owners: {}, seq: 0 };
function loadShift() {
  if (USE_SQLITE) {
    db.exec("CREATE TABLE IF NOT EXISTS shift_kv (k TEXT PRIMARY KEY, v TEXT);");
    const kv = {};
    db.prepare("SELECT k,v FROM shift_kv").all().forEach((r) => { try { kv[r.k] = JSON.parse(r.v); } catch (e) { logSwallow("shift_kv." + r.k + " อ่านไม่ออก", e); } });
    shift = { issues: kv.issues || [], handovers: kv.handovers || [], owners: kv.owners || {}, seq: kv.seq || 0 };
  } else {
    try { shift = JSON.parse(fs.readFileSync(SHIFT_FILE, "utf8")); }
    catch { shift = { issues: [], handovers: [], owners: {}, seq: 0 }; }
    shift.issues = shift.issues || []; shift.handovers = shift.handovers || [];
    shift.owners = shift.owners || {}; shift.seq = shift.seq || 0;
  }
  // ครั้งแรก: ใส่เจ้าของ process เริ่มต้นจากไฟล์ต้นฉบับ
  if (!Object.keys(shift.owners).length) { shift.owners = { ...DEFAULT_OWNERS }; saveShift(); }
}
function saveShift() {
  if (USE_SQLITE) {
    const ins = db.prepare("INSERT OR REPLACE INTO shift_kv(k,v) VALUES(?,?)");
    ["issues", "handovers", "owners", "seq"].forEach((k) => ins.run(k, JSON.stringify(shift[k])));
  } else {
    fs.writeFileSync(SHIFT_FILE, JSON.stringify(shift, null, 1), "utf8");
  }
}
loadShift();
loadRevision();

/* ============================================================
   OEE Monitor — ระบบวัดประสิทธิภาพเครื่องจักร (ที่ 6)
   OEE = Availability × Performance × Quality
   ============================================================ */
// เหตุผลที่เครื่องหยุด (ปรับได้โดย admin) — ตรงกับ downtime ในภาพ
const OEE_DEFAULT_REASONS = [
  { code: "CHANGEOVER", name: "Change Over (เปลี่ยนรุ่น)", color: "#eab308", planned: true },
  { code: "MAINT",      name: "Maintenance (ซ่อมบำรุง)",   color: "#14b8a6", planned: true },
  { code: "BREAKDOWN",  name: "Break Down (เครื่องเสีย)",   color: "#ef4444", planned: false },
  { code: "WAITMAT",    name: "Wait Material (รอวัตถุดิบ)", color: "#3b82f6", planned: false },
  { code: "QUALITY",    name: "Quality Issue (ปัญหาคุณภาพ)", color: "#a855f7", planned: false },
  { code: "PLANSTOP",   name: "Plan Stop (หยุดตามแผน)",     color: "#f43f5e", planned: true },
  { code: "NEWMODEL",   name: "New Model (รุ่นใหม่)",        color: "#ec4899", planned: true },
  { code: "UNKNOWN",    name: "Unknown (ไม่ระบุ)",          color: "#94a3b8", planned: false },
  // cycle:true = ติ๊กสาเหตุนี้แล้วถือเป็น "หมุดจบรอบวัสดุ" -> เอาไปนับชิ้นต่อ 1 ถัง/1 ชุดได้
  // (ดู /api/station/rounds) เพิ่มเหตุผลแบบนี้ได้อีก เช่น เปลี่ยนหัวเข็ม เปลี่ยนใบมีด
  { code: "CHANGEGLUE", name: "เปลี่ยนกาว (Change Glue)",    color: "#f59e0b", planned: true, cycle: true },
];
const OEE_FILE = path.join(DB_DIR, "oee.json");
let oee = { sessions: [], reasons: [], seq: 0 };
function loadOee() {
  if (USE_SQLITE) {
    db.exec("CREATE TABLE IF NOT EXISTS oee_kv (k TEXT PRIMARY KEY, v TEXT);");
    const kv = {};
    db.prepare("SELECT k,v FROM oee_kv").all().forEach((r) => { try { kv[r.k] = JSON.parse(r.v); } catch (e) { logSwallow("oee_kv." + r.k + " อ่านไม่ออก", e); } });
    oee = { sessions: kv.sessions || [], reasons: kv.reasons || [], seq: kv.seq || 0 };
  } else {
    try { oee = JSON.parse(fs.readFileSync(OEE_FILE, "utf8")); }
    catch { oee = { sessions: [], reasons: [], seq: 0 }; }
    oee.sessions = oee.sessions || []; oee.reasons = oee.reasons || []; oee.seq = oee.seq || 0;
  }
  if (!oee.reasons.length) { oee.reasons = OEE_DEFAULT_REASONS.map((r) => ({ ...r })); saveOee(); }
  else {
    // เครื่องที่ตั้งค่าไว้แล้วจะไม่เข้าเงื่อนไขด้านบน — เติมเฉพาะเหตุผลใหม่ที่ยังไม่มี
    // (ไม่แตะของเดิม ผู้ดูแลแก้ชื่อ/สีไว้ยังอยู่ครบ)
    const have = new Set(oee.reasons.map((r) => r.code));
    const add = OEE_DEFAULT_REASONS.filter((r) => !have.has(r.code));
    if (add.length) { oee.reasons.push(...add.map((r) => ({ ...r }))); saveOee(); }
  }
}
function saveOee() {
  if (USE_SQLITE) {
    const ins = db.prepare("INSERT OR REPLACE INTO oee_kv(k,v) VALUES(?,?)");
    ["sessions", "reasons", "seq"].forEach((k) => ins.run(k, JSON.stringify(oee[k])));
  } else {
    fs.writeFileSync(OEE_FILE, JSON.stringify(oee, null, 1), "utf8");
  }
}
// คำนวณ OEE จากข้อมูลรอบผลิต (หัวใจของระบบ — คิดให้อัตโนมัติ)
function computeOee(s) {
  const plannedMin = Math.max(0, +s.plannedMinutes || 0);      // เวลาที่วางแผนเดินเครื่อง (นาที)
  const downRows = Array.isArray(s.downtimes) ? s.downtimes : [];
  const downMin = downRows.reduce((a, d) => a + (Math.max(0, +d.minutes || 0)), 0); // เวลาหยุดรวม
  const runMin = Math.max(0, plannedMin - downMin);            // เวลาเดินจริง
  const cycleSec = Math.max(0, +s.cycleTime || 0);             // cycle time ต่อชิ้น (วินาที)
  const pcsPerCycle = Math.max(1, +s.pcsPerCycle || 1);        // ชิ้นต่อ 1 รอบ
  const totalPcs = Math.max(0, +s.totalPcs || 0);              // ผลิตจริงทั้งหมด (ชิ้น)
  const defectPcs = Math.max(0, +s.defectPcs || 0);            // ของเสีย (ชิ้น)
  const goodPcs = Math.max(0, totalPcs - defectPcs);

  // Availability = เวลาเดินจริง / เวลาวางแผน
  const availability = plannedMin > 0 ? runMin / plannedMin : 0;
  // Performance = (ผลิตจริง × cycle time ในอุดมคติ) / เวลาเดินจริง
  const idealPerPcsMin = cycleSec > 0 ? (cycleSec / pcsPerCycle) / 60 : 0;
  const performance = runMin > 0 && idealPerPcsMin > 0 ? Math.min(1, (totalPcs * idealPerPcsMin) / runMin) : 0;
  // Quality = ของดี / ผลิตทั้งหมด
  const quality = totalPcs > 0 ? goodPcs / totalPcs : 0;
  const oeeVal = availability * performance * quality;
  // TEEP = OEE × (เวลาวางแผน / เวลาทั้งหมด 24 ชม.) — วัดรวมเวลาที่ไม่ได้วางแผนเดินด้วย
  const calendarMin = Math.max(plannedMin, +s.calendarMinutes || (24 * 60));
  const teep = oeeVal * (plannedMin / calendarMin);
  // target ต่อชั่วโมง (ชิ้น) = 60 / (cycle time นาที ต่อชิ้น)
  const targetPerHr = idealPerPcsMin > 0 ? Math.round(60 / idealPerPcsMin) : 0;

  const pct = (v) => Math.round(v * 10000) / 100; // เป็น % ทศนิยม 2

  // ผลผลิตรายชั่วโมง: กรอกเอง หรือกระจายอัตโนมัติ
  let hourly = Array.isArray(s.hourly) && s.hourly.length ? s.hourly.slice() : [];
  if (!hourly.length && plannedMin > 0 && totalPcs > 0) {
    const hrs = Math.max(1, Math.round(plannedMin / 60));
    const startHr = s.startHour != null ? +s.startHour : 8;
    const per = Math.round(totalPcs / hrs);
    hourly = Array.from({ length: hrs }, (_, i) => ({
      hour: String((startHr + i) % 24).padStart(2, "0"),
      pcs: i === hrs - 1 ? totalPcs - per * (hrs - 1) : per, auto: true,
    }));
  }
  hourly = hourly.map((h) => ({ ...h, oeePct: targetPerHr > 0 ? Math.min(100, Math.round((h.pcs / targetPerHr) * 100)) : 0, target: targetPerHr }));
  const outputProgress = targetPerHr > 0 && plannedMin > 0 ? Math.min(999, Math.round((totalPcs / (targetPerHr * (plannedMin / 60))) * 100)) : 0;

  return {
    availability: pct(availability), performance: pct(performance), quality: pct(quality),
    oee: pct(oeeVal), teep: pct(teep),
    runMinutes: runMin, downMinutes: downMin, goodPcs, targetPerHr, hourly, outputProgress,
    // สรุปเวลาหยุดแยกตามเหตุผล (สำหรับกราฟ downtime)
    downByReason: downRows.reduce((m, d) => { m[d.reason] = (m[d.reason] || 0) + (+d.minutes || 0); return m; }, {}),
  };
}

loadOee();

const PM_CHECKLISTS = {"ICT":[{"no":1,"name":"ตรวจสอบพัดลมระบายความร้อน","method":"ทำความสะอาด","freq":"weekly"},{"no":2,"name":"ตรวจสอบแกน Bush","method":"ใส่จาระบีที่จุด  หล่อลื่น ทั้ง 9 จุด","freq":"monthly"},{"no":3,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่น้ำมันหล่อลื่น ทั้ง 12 จุด","freq":"monthly"},{"no":4,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":5,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":6,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"FCT":[{"no":1,"name":"ตรวจสอบแกน Bush","method":"ใส่จาระบีที่จุด  หล่อลื่น ทั้ง 4 จุด","freq":"monthly"},{"no":2,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่น้ำมันหล่อลื่น ทั้ง 22 จุด","freq":"monthly"},{"no":3,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":4,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":5,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"FLIP":[{"no":1,"name":"ตรวจสอบแกน Bush และ Ball Screw","method":"ใส่จาระบีที่จุดหล่อลื่น ทั้ง 5 จุด","freq":"monthly"},{"no":2,"name":"ตรวจสอบลูกปืนแกนหมุน","method":"ใส่จาระบีที่จุดหล่อลื่น ทั้ง 2 จุด","freq":"monthly"},{"no":3,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่จุดหล่อลื่น ทั้ง 22 จุด","freq":"monthly"},{"no":4,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":5,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"}],"FLIPICT":[{"no":1,"name":"ตรวจสอบแกน Bush และ Ball Screw","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":2,"name":"ตรวจสอบลูกปืนแกนหมุน","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":3,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":4,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":5,"name":"ตรวจสอบ Cylinder","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":6,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"}],"MILLING":[{"no":1,"name":"กำหนดให้ตรวจสอบ Dimension หลังตัดแผ่นBareboard","method":"ตรวจสอบด้วยสายตา (±3nm)","freq":"weekly"},{"no":2,"name":"ตรวจสอบ Vacuum pad และ ไส้กรอง Vacuum pad","method":"ทำความสะอาดหัว Vacuum Pad","freq":"monthly"},{"no":3,"name":"ตรวจสอบลางลูกปืน แกน B,C,X,Z","method":"ใส่จาระบีที่    จุดหล่อลื่น","freq":"monthly"},{"no":4,"name":"ตรวจสอบแกน Ball screw conveyer","method":"ใส่จาระบีที่    จุดหล่อลื่น","freq":"monthly"},{"no":5,"name":"ตรวจสอบ Cylinder","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":6,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่จุดหล่อลื่น ทั้ง 8 จุด","freq":"monthly"},{"no":7,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":8,"name":"ตรวจสอบเครี่องดักจับฝุ่น","method":"ทำความสะอาดเครื่องดักจับฝุ่น","freq":"monthly"},{"no":9,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"}],"UNLOAD":[{"no":1,"name":"ตรวจสอบรางลูกปืน X,Y,Z","method":"ใส่จาระบีที่    จุดหล่อลื่น","freq":"monthly"},{"no":2,"name":"ตรวจสอบแกน Ball screw in put / out put trey","method":"ใส่จาระบีที่    จุดหล่อลื่น","freq":"monthly"},{"no":3,"name":"ตรวจสอบ Cylinder","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":4,"name":"ตรวจสอบ Vacuum Pad","method":"ทำความสะอาด","freq":"monthly"},{"no":5,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่    จุดหล่อลื่น","freq":"monthly"},{"no":6,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":7,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":8,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"LOADCAR":[{"no":1,"name":"ตรวจสอบ Vacuum pad","method":"ทำความสะอาด","freq":"monthly"},{"no":2,"name":"ตรวจสอบโซ่ลำเรียงรถเข็นงาน","method":"ใส่จาระบีที่      จุดหล่อลื่น","freq":"monthly"},{"no":3,"name":"ตรวจสอบลูกปืน Cylinder","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":4,"name":"ตรวจสอบ Guide Lock Jig","method":"ต้องอยู่ระหว่าง 9.50-10.00 mm.","freq":"monthly"},{"no":5,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่      จุดหล่อลื่น","freq":"monthly"},{"no":6,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":7,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":8,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"DUSTRM":[{"no":1,"name":"ตรวจสอบเข็ม Ionizer","method":"ทำความสะอาด","freq":"weekly"},{"no":2,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส้น้ำยาหล่อลื่น","freq":"monthly"},{"no":3,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":4,"name":"ตรวจสอบเครื่อง  ดักเศษฝุ่น","method":"ทำความสะอาดแผ่นกรองภายใน","freq":"monthly"},{"no":5,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":6,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"PRINTLBL":[{"no":1,"name":"ตรวจสอบแกน Y,Z","method":"ใส่จาระบีที่      จุดหล่อลื่น","freq":"monthly"},{"no":2,"name":"ตรวจสอบยางรอง Label","method":"ทำความสะอาด","freq":"monthly"},{"no":3,"name":"ตรวจสอบ Vacuum pad","method":"ทำความสะอาด","freq":"monthly"},{"no":4,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่      จุดหล่อลื่น","freq":"monthly"},{"no":5,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":6,"name":"ตรวจสอบลูกปืน Cylinder","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":7,"name":"ตรวจสอบ Guide Lock Jig","method":"ต้องอยู่ระหว่าง 9.50-10.00 mm.","freq":"monthly"},{"no":8,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":9,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"PRESSFIT":[{"no":1,"name":"ตรวจสอบแกน X,Y,Z","method":"ใส่จาระบีที่      จุดหล่อลื่น","freq":"monthly"},{"no":2,"name":"ตรวจสอบ Spring","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":3,"name":"ตรวจสอบ Vacuum Pad","method":"ทำความสะอาด","freq":"monthly"},{"no":4,"name":"ตรวจสอบลูกปืน Cylinder","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":5,"name":"ตรวจสอบ Guide Lock Jig","method":"ต้องอยู่ระหว่าง 9.50-10.00 mm.","freq":"monthly"},{"no":6,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่      จุดหล่อลื่น","freq":"monthly"},{"no":7,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":8,"name":"Calibrate Loadcell","method":"กำหนดให้ถอดนำ Loadcell ไปให้ตัวแทนภายนอกทดสอบ","freq":"monthly"},{"no":9,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":10,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"HEATSTAKE":[{"no":1,"name":"ตรวจสอบแกน X,Y,Z","method":"ใส่จาระบีที่      จุดหล่อลื่น","freq":"monthly"},{"no":2,"name":"ตรวจสอบ Spring","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":3,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่      จุดหล่อลื่น","freq":"monthly"},{"no":4,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":5,"name":"ตรวจสอบลูกปืน Cylinder","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":6,"name":"ตรวจสอบ Guide Lock Jig","method":"ต้องอยู่ระหว่าง 9.50-10.00 mm.","freq":"monthly"},{"no":7,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":8,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"ASSYCOV":[{"no":1,"name":"ตรวจสอบแกน X,Y,Z","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":2,"name":"ตรวจสอบ Vacuum Pad","method":"ทำความสะอาด","freq":"monthly"},{"no":3,"name":"ตรวจสอบสายพาน U-Turn","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":4,"name":"ตรวจสอบลูกปืน U-Turn","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":5,"name":"ตรวจสอบลูกปืน Cylinder","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":6,"name":"ตรวจสอบ Guide Lock Jig","method":"ต้องอยู่ระหว่าง 9.50-10.00 mm.","freq":"monthly"},{"no":7,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่     จุดหล่อลื่น","freq":"monthly"},{"no":8,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":9,"name":"Calibrate Loadcell","method":"กำหนดให้ถอดนำ Loadcell ไปให้ตัวแทนภายนอกทดสอบ","freq":"monthly"},{"no":10,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":11,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"DISPENSE":[{"no":1,"name":"ตรวจสอบแกน X,Y,Z","method":"ใส่จาระบีที่    จุดหล่อลื่น","freq":"monthly"},{"no":2,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่     จุดหล่อลื่น","freq":"monthly"},{"no":3,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":4,"name":"ตรวจสอบลูกปืน Cylinder","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":5,"name":"ตรวจสอบ Guide Lock Jig","method":"ต้องอยู่ระหว่าง 9.50-10.00 mm.","freq":"monthly"},{"no":6,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":7,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"},{"no":8,"name":"ตรวจสอบ Flow Sensor (ปริมาณกาว)","method":"ค่า Shot ที่หน้าจอ Flow Sensor ต้องอยู่ระหว่าง L - H (1.06 - 1.16 mL)","freq":"monthly"},{"no":9,"name":"ตรวจสอบตาชั่งกาว","method":"ชั่งกาว 1 Shot ค่าต้องตรงกับค่า Shot ข้อ 8 สติ๊กเกอร์ Calibrate ต้องไม่หมดอายุ","freq":"monthly"}],"UVCURE":[{"no":1,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":2,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":3,"name":"ตรวจสอบความเข้มของหลอดแสง UV","method":"ตรวจสอบด้วยเครื่อง LS128 UV Energy Meter ผลลัพท์ ต้องอยู่ระหว่าง 3015-3685 mJ","freq":"monthly"},{"no":4,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":5,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"AOIUV":[{"no":1,"name":"ตรวจสอบลูกปืน Cylinder","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":2,"name":"ตรวจสอบ Guide Lock Jig","method":"ต้องอยู่ระหว่าง 9.50-10.00 mm.","freq":"monthly"},{"no":3,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่     จุดหล่อลื่น","freq":"monthly"},{"no":4,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":5,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":8,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"LEAKAGE":[{"no":1,"name":"ตรวจสอบซิลิโคน","method":"ทำความสะอาด","freq":"weekly"},{"no":2,"name":"ตรวจสอบ  Linear Guide","method":"ใส่จาระบีที่     จุดหล่อลื่น","freq":"monthly"},{"no":3,"name":"ตรวจสอบ Cylinder","method":"ใส่จาระบีที่     จุดหล่อลื่น","freq":"monthly"},{"no":4,"name":"ตรวจสอบ Cylinder","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":5,"name":"ตรวจสอบ Guide Lock Jig","method":"ต้องอยู่ระหว่าง 9.50-10.00 mm.","freq":"monthly"},{"no":6,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่     จุดหล่อลื่น","freq":"monthly"},{"no":7,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":8,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":9,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"OKNGSEP":[{"no":1,"name":"ตรวจสอบโซ่ลำเรียงรถเข็นงาน","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":2,"name":"ตรวจสอบ Vacuum pad","method":"ทำความสะอาด","freq":"monthly"},{"no":3,"name":"ตรวจสอบ Cylinder","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":4,"name":"ตรวจสอบ Guide Lock Jig","method":"ต้องอยู่ระหว่าง 9.50-10.00 mm.","freq":"monthly"},{"no":5,"name":"ตรวจสอบลูกปืน Conveyer","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":6,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":7,"name":"ตรวจสอบสายพาน U-Turn","method":"ตรวจสอบความตึงของสายพาน","freq":"monthly"},{"no":8,"name":"ตรวจสอบลูกปืน U-Turn","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":9,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":10,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"EOL3":[{"no":1,"name":"ตรวจสอบแกนพัดลม","method":"ทำความสะอาด","freq":"monthly"},{"no":2,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงและการชำรุดของสายพาน","freq":"monthly"},{"no":3,"name":"ตรวจสอบ Vacuum pad","method":"ทำความสะอาด","freq":"monthly"},{"no":4,"name":"ตรวจสอบ Linear guide label OK","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":5,"name":"ตรวจสอบรางลิ้นชักแบบลูกปืน","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":6,"name":"ตรวจสอบ Robot pick and place","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":7,"name":"ตรวจสอบ Linear Guide robot pick and place","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":8,"name":"ตรวจสอบ Linear guide","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":9,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":10,"name":"การ Calibrate เครื่อง EOL","method":"กำหนดให้ทำการทดสอบตาม WI Calibrate - EOL","freq":"monthly"},{"no":11,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"EOL4":[{"no":1,"name":"ตรวจสอบแกนพัดลม","method":"ทำความสะอาด","freq":"monthly"},{"no":2,"name":"ตรวจสอบสายพาน","method":"ตรวจสอบความตึงและการชำรุดของสายพาน","freq":"monthly"},{"no":3,"name":"ตรวจสอบ Vacuum pad","method":"ทำความสะอาด","freq":"monthly"},{"no":4,"name":"ตรวจสอบ Linear guide label OK","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":5,"name":"ตรวจสอบรางลิ้นชักแบบลูกปืน","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":6,"name":"ตรวจสอบ Robot pick and place","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":7,"name":"ตรวจสอบ Linear Guide robot pick and place","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":8,"name":"ตรวจสอบ Linear guide","method":"ใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":9,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":10,"name":"การ Calibrate เครื่อง EOL","method":"กำหนดให้ทำการทดสอบตาม WI Calibrate - EOL","freq":"monthly"},{"no":11,"name":"ตรวจสอบ MES","method":"ต้องเปิดใช้งาน","freq":"monthly"}],"RUNIN":[{"no":1,"name":"ตรวจสอบเกจวัดน้ำยาหล่อเย็น","method":"ตรวจสอบด้วยสายตา","freq":"monthly"},{"no":2,"name":"ตรวจสอบใบพัดลมระบายอากาศ","method":"ตรวจสอบทำความสะอาดใบพัดและบริเวณโดยรอบ","freq":"monthly"},{"no":3,"name":"ตรวจสอบสลักล็อคบานประตู","method":"ใส่จาระบีที่จุดหมุน","freq":"monthly"},{"no":4,"name":"ตรวจสอบรางลิ้นชักแบบลูกปืน","method":"ทำความสะอาดและใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":5,"name":"ตรวจสอบจุดล็อคชิ้นงาน","method":"ทำความสะอาดและใส่จาระบีที่จุดหล่อลื่น","freq":"monthly"},{"no":6,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":7,"name":"ตรวจสอบ MES","method":"ต้องเปิดเป็น สถานะ False","freq":"monthly"}],"COMMU":[{"no":1,"name":"ตรวจสอบ Spring","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":2,"name":"ตรวจสอบพัดลมระบายความร้อน","method":"ทำความสะอาด","freq":"monthly"},{"no":4,"name":"ตรวจสอบ Bush","method":"ใส่น้ำยาหล่อลื่น","freq":"monthly"},{"no":5,"name":"ตรวจสอบ Guide linear bush","method":"ต้องอยู่ระหว่าง 9.50-10.00 mm.","freq":"monthly"},{"no":6,"name":"ตรวจสอบ Linear Guide","method":"ใส่จาระบีที่    จุดหล่อลื่น","freq":"monthly"},{"no":7,"name":"ตรวจสอบ Guide lock jig","method":"ต้องอยู่ระหว่าง 3.50-4.00 mm.","freq":"monthly"},{"no":8,"name":"ตรวจสอบและดูดกำจัดฝุ่น","method":"ทำการดูดฝุ่นทำความสะอาดภายในเครื่องและบริเวณโดยรอบ","freq":"monthly"},{"no":9,"name":"ตรวจสอบ MES","method":"ต้องเปิดเป็น สถานะ False","freq":"monthly"},{"no":10,"name":"ตรวจสอบเครื่องปริ้น","method":"ทำความสะอาดหัวพิมพ์และลูกยาง ตรวจ Ribbon / Label ต้องพิมพ์ชัดเจน","freq":"monthly"}]};
/* PM ของกลุ่มพื้นที่ ALL MACHINE — ⚠ ยังเป็นชุดกลาง ไม่ใช่ใบ PM จริงของโรงงาน
 * (ที่ส่งมามีแต่ใบเช็ครายวัน) พอได้ใบ PM จริงให้แทนที่ PM_BASE ใน zones/ALLMACHINE/index.js
 * และทำ PM_XLS_MAP ให้ด้วย — ตอนนี้ยัง export "เล่ม PM" ของพื้นที่พวกนี้ไม่ได้ (ไม่มีฟอร์ม) */
Object.assign(PM_CHECKLISTS, allMachine.PM_CHECKLISTS);
const PM_GUIDES_SEED = {"ICT": {"3": ["pmguide_ICT_3_0.jpg"], "1": ["pmguide_ICT_1_1.jpg"], "4": ["pmguide_ICT_4_2.jpg", "pmguide_ICT_4_3.jpg"], "5": ["pmguide_ICT_5_4.jpg"]}, "FCT": {"3": ["pmguide_FCT_3_5.jpg", "pmguide_FCT_3_7.jpg"], "2": ["pmguide_FCT_2_6.jpg"], "4": ["pmguide_FCT_4_8.jpg"]}, "MILLING": {"1": ["pmguide_MILLING_1_9.jpg", "pmguide_MILLING_1_17.jpg"], "2": ["pmguide_MILLING_2_10.jpg"], "4": ["pmguide_MILLING_4_11.jpg"], "7": ["pmguide_MILLING_7_12.jpg", "pmguide_MILLING_7_13.jpg"], "6": ["pmguide_MILLING_6_14.jpg"], "5": ["pmguide_MILLING_5_15.jpg"], "3": ["pmguide_MILLING_3_16.jpg"], "8": ["pmguide_MILLING_8_18.jpg", "pmguide_MILLING_8_19.jpg"], "9": ["pmguide_MILLING_9_20.jpg"]}, "UNLOAD": {"7": ["pmguide_UNLOAD_7_21.jpg", "pmguide_UNLOAD_7_22.jpg", "pmguide_UNLOAD_7_23.jpg", "pmguide_UNLOAD_7_26.jpg", "pmguide_UNLOAD_7_31.jpg"], "4": ["pmguide_UNLOAD_4_24.jpg", "pmguide_UNLOAD_4_25.jpg"], "6": ["pmguide_UNLOAD_6_27.jpg", "pmguide_UNLOAD_6_29.jpg"], "3": ["pmguide_UNLOAD_3_28.jpg"], "2": ["pmguide_UNLOAD_2_30.jpg"]}, "LOADCAR": {"7": ["pmguide_LOADCAR_7_32.jpg", "pmguide_LOADCAR_7_38.jpg"], "6": ["pmguide_LOADCAR_6_33.jpg", "pmguide_LOADCAR_6_34.jpg"], "3": ["pmguide_LOADCAR_3_35.jpg"], "4": ["pmguide_LOADCAR_4_36.jpg", "pmguide_LOADCAR_4_37.jpg"], "1": ["pmguide_LOADCAR_1_39.jpg"]}, "DUSTRM": {"3": ["pmguide_DUSTRM_3_40.jpg", "pmguide_DUSTRM_3_41.jpg"], "1": ["pmguide_DUSTRM_1_42.jpg", "pmguide_DUSTRM_1_44.jpg"], "4": ["pmguide_DUSTRM_4_43.jpg"], "5": ["pmguide_DUSTRM_5_45.jpg"]}, "PRINTLBL": {"2": ["pmguide_PRINTLBL_2_46.jpg", "pmguide_PRINTLBL_2_47.jpg"], "7": ["pmguide_PRINTLBL_7_48.jpg", "pmguide_PRINTLBL_7_51.jpg"], "5": ["pmguide_PRINTLBL_5_49.jpg", "pmguide_PRINTLBL_5_50.jpg"], "8": ["pmguide_PRINTLBL_8_52.jpg"], "3": ["pmguide_PRINTLBL_3_53.jpg"]}, "PRESSFIT": {"3": ["pmguide_PRESSFIT_3_54.jpg", "pmguide_PRESSFIT_3_62.jpg"], "7": ["pmguide_PRESSFIT_7_55.jpg", "pmguide_PRESSFIT_7_56.jpg"], "2": ["pmguide_PRESSFIT_2_57.jpg"], "9": ["pmguide_PRESSFIT_9_58.jpg", "pmguide_PRESSFIT_9_61.jpg"], "5": ["pmguide_PRESSFIT_5_59.jpg", "pmguide_PRESSFIT_5_60.jpg"]}, "HEATSTAKE": {"3": ["pmguide_HEATSTAKE_3_63.jpg"], "2": ["pmguide_HEATSTAKE_2_64.jpg"], "6": ["pmguide_HEATSTAKE_6_65.jpg", "pmguide_HEATSTAKE_6_67.jpg"], "4": ["pmguide_HEATSTAKE_4_66.jpg", "pmguide_HEATSTAKE_4_69.jpg"], "7": ["pmguide_HEATSTAKE_7_68.jpg"]}, "ASSYCOV": {"2": ["pmguide_ASSYCOV_2_70.jpg", "pmguide_ASSYCOV_2_78.jpg"], "8": ["pmguide_ASSYCOV_8_71.jpg", "pmguide_ASSYCOV_8_74.jpg"], "6": ["pmguide_ASSYCOV_6_72.jpg", "pmguide_ASSYCOV_6_75.jpg"], "3": ["pmguide_ASSYCOV_3_73.jpg"], "10": ["pmguide_ASSYCOV_10_76.jpg", "pmguide_ASSYCOV_10_77.jpg"]}, "DISPENSE": {"2": ["pmguide_DISPENSE_2_79.jpg"], "3": ["pmguide_DISPENSE_3_80.jpg", "pmguide_DISPENSE_3_82.jpg"], "5": ["pmguide_DISPENSE_5_81.jpg", "pmguide_DISPENSE_5_83.jpg"], "6": ["pmguide_DISPENSE_6_84.jpg"]}, "UVCURE": {"2": ["pmguide_UVCURE_2_85.jpg", "pmguide_UVCURE_2_86.jpg"], "3": ["pmguide_UVCURE_3_87.jpg"], "4": ["pmguide_UVCURE_4_88.jpg"]}, "AOIUV": {"4": ["pmguide_AOIUV_4_89.jpg", "pmguide_AOIUV_4_91.jpg"], "2": ["pmguide_AOIUV_2_90.jpg", "pmguide_AOIUV_2_92.jpg"], "5": ["pmguide_AOIUV_5_93.jpg"]}, "LEAKAGE": {"7": ["pmguide_LEAKAGE_7_94.jpg", "pmguide_LEAKAGE_7_97.jpg"], "5": ["pmguide_LEAKAGE_5_95.jpg", "pmguide_LEAKAGE_5_96.jpg"], "1": ["pmguide_LEAKAGE_1_98.jpg"], "8": ["pmguide_LEAKAGE_8_99.jpg"], "3": ["pmguide_LEAKAGE_3_100.jpg"]}, "OKNGSEP": {"6": ["pmguide_OKNGSEP_6_101.jpg", "pmguide_OKNGSEP_6_103.jpg"], "2": ["pmguide_OKNGSEP_2_102.jpg", "pmguide_OKNGSEP_2_108.jpg"], "4": ["pmguide_OKNGSEP_4_104.jpg", "pmguide_OKNGSEP_4_106.jpg"], "9": ["pmguide_OKNGSEP_9_105.jpg"], "7": ["pmguide_OKNGSEP_7_107.jpg"]}, "EOL3": {"9": ["pmguide_EOL3_9_109.jpg", "pmguide_EOL3_9_115.jpg"], "6": ["pmguide_EOL3_6_110.jpg"], "3": ["pmguide_EOL3_3_111.jpg", "pmguide_EOL3_3_112.jpg"], "2": ["pmguide_EOL3_2_113.jpg", "pmguide_EOL3_2_114.jpg"], "8": ["pmguide_EOL3_8_116.jpg"], "7": ["pmguide_EOL3_7_117.jpg"], "5": ["pmguide_EOL3_5_118.jpg"]}, "EOL4": {"9": ["pmguide_EOL4_9_119.jpg", "pmguide_EOL4_9_125.jpg"], "6": ["pmguide_EOL4_6_120.jpg"], "3": ["pmguide_EOL4_3_121.jpg", "pmguide_EOL4_3_122.jpg"], "2": ["pmguide_EOL4_2_123.jpg", "pmguide_EOL4_2_124.jpg"], "8": ["pmguide_EOL4_8_126.jpg"], "7": ["pmguide_EOL4_7_127.jpg"], "5": ["pmguide_EOL4_5_128.jpg"]}, "RUNIN": {"6": ["pmguide_RUNIN_6_129.jpg", "pmguide_RUNIN_6_134.jpg"], "5": ["pmguide_RUNIN_5_130.jpg"], "4": ["pmguide_RUNIN_4_131.jpg"], "3": ["pmguide_RUNIN_3_132.jpg"], "2": ["pmguide_RUNIN_2_133.jpg"]}, "COMMU": {"8": ["pmguide_COMMU_8_135.jpg"], "5": ["pmguide_COMMU_5_136.jpg", "pmguide_COMMU_5_138.jpg"], "6": ["pmguide_COMMU_6_137.jpg"], "2": ["pmguide_COMMU_2_139.jpg"], "4": ["pmguide_COMMU_4_140.jpg"], "7": ["pmguide_COMMU_7_141.jpg"]}};

/* ===== PM ของ SIS ===== ถอดมาจาก "Check sheet/SIS/W.4-8 Maintenance  Function - SIS..xlsx"
 * ชีตในเล่มนั้นตั้งชื่อตามเลขทะเบียนเครื่อง: 2017=Honda TSU FCT, 2060=FCT MCU Burning,
 * 2018=Honda EOL, 2019=5G Test, "2020 "=Write F-Rom, 2059=Write F-Rom no.2
 * (ชีตที่เหลือในเล่มเป็นของลูกค้า Avio ปี 2019 คนละชุดกับ SIS จึงไม่เอามา)
 * ฟอร์มกำกับไว้ว่า "ให้ทำการ Maintenance เดือนละ 1 ครั้ง ระหว่างวันที่ 22-30" -> freq monthly ทุกข้อ
 * โครง item ของ PM มีแค่ name/method (ไม่มี spec เหมือน Daily) จึงรวบมาตรฐานการตรวจ
 * ไว้ในช่อง method ให้ช่างอ่านได้ครบในบรรทัดเดียว
 * ยังไม่มี PM ของ: Check Thermal Pad, OQC, OQC 27M CRV, Auto screw และ Insert screw ทั้งสามตัว
 * (เล่มนี้ไม่มีชีตของเครื่องพวกนั้น) */
const SIS_PM_FCT_BASE = [
  { no: 1, name: "ตรวจสอบ SW.Emergency", method: "กด SW. เครื่องต้องหยุด (Test)", freq: "monthly" },
  { no: 2, name: "ตรวจสอบ ลม", method: "0.4-0.6 Mpa. (Visual)", freq: "monthly" },
  { no: 3, name: "ตรวจสอบ น๊อตล๊อค ตามจุดต่างๆ", method: "ต้องไม่หลุด ไม่หลวม ไม่คลายตัว (Visual / Touch)", freq: "monthly" },
  { no: 4, name: "ตรวจสอบ สายไฟ ภายใน", method: "ต้องไม่หลุด ไม่หลวม ไม่ขาด (Visual / Touch)", freq: "monthly" },
  { no: 5, name: "ตรวจสอบ ความสะอาดภายใน Box control", method: "สะอาด ไม่มีฝุ่น และสิ่งแปลกปลอม (Cleaning)", freq: "monthly" },
];
// ใบของ Write F-Rom (2020 / 2059) เป็นคนละแบบ — ช่อง "วิธีการบำรุงรักษา" คือสิ่งที่ต้องลงมือทำ
const SIS_PM_FROM = [
  { no: 1, name: "ตรวจสอบ Linear bush", method: "ตรวจสอบสภาพทั่วไป , ใส่จาระบี — ลูกปืนไม่แตก , เลื่อน ขึ้น-ลง ไม่สะดุด , ไม่เป็นสนิม", freq: "monthly" },
  { no: 2, name: "ตรวจสอบแกนคันโยก", method: "ตรวจสอบสภาพทั่วไป , ใส่จาระบี — เลื่อน ขึ้น-ลง ไม่สะดุด , ไม่เป็นสนิม", freq: "monthly" },
  { no: 3, name: "ตรวจสอบและทำความสะอาด Probe pin", method: "ตรวจสอบสภาพทั่วไป — จะต้องไม่หัก ไม่งอ / ไม่ยุบตัว / ไม่สกปรก / ส่วนปลายอยู่ในระนาบเดียวกัน", freq: "monthly" },
  { no: 4, name: "ตรวจสอบตำแหน่งน๊อตล็อคตามจุดต่างๆ", method: "น๊อตล็อคไม่คลายตัว — ต้องตรงตำแหน่งจุด Mark", freq: "monthly" },
  { no: 5, name: "ตรวจสอบและทำความสะอาดส่วนประกอบต่างๆ ของเครื่อง ทั้งภายในและภายนอก", method: "ดูดฝุ่น และใช้ผ้าเช็ดทำความสะอาด — ต้องไม่มีฝุ่น , ไม่มีคราบสกปรก , ไม่มีสิ่งแปลกปลอม", freq: "monthly" },
];
/* ข้อนับ Probe pin / Connector (Left/Right) ในใบ PM — 8 ต.ค. 2026 หน้างาน:
 *   "PM SIS เพิ่มพวก PROBE Count ให้เหมือน Daily หรือเพิ่มแทรกเข้ามา ใบ PM ยังเหมือนเดิมแค่เพิ่มเข้ามา"
 * ต่อท้ายใบ (ไม่แทรกกลาง — เลขข้อเดิมผูกแถวในฟอร์ม PM) · ฟอร์ม Excel ไม่มีแถว = ป้าย "ไม่มีช่องในฟอร์ม" เก็บในระบบอย่างเดียว
 * 8 ต.ค. 2026 (รอบ 2) หน้างาน: "เอามาแทนข้อ 7" — TSU/MCU ข้อ 7 (Probe pin ช่องเดียวของฟอร์ม) กลายเป็น Left/Right แทน
 *   ไม่มีข้อ Probe ต่อท้ายแล้ว · TSU Connector = ข้อ 9 · Excel ข้อ 7 ลง "Left/Right" ในช่องเดือนนั้น (valCell — pm_book.js)
 * ช่องกรอกมาจาก PM_EXTRA_VALS (ไม่มีใน PM_VAL_SLOTS = ค่าที่กรอกถูกทิ้งตอนบันทึก) · เกณฑ์ = ใบ Daily ฉบับ 05-10-26 */
const SIS_PM_PIN = (no) => ({ no, name: "ตรวจสอบจำนวนการใช้งานของ Probe pin", method: SIS_PIN_SPEC + " · Left / Right (เหมือนใบ Daily)", freq: "monthly" });
const SIS_PM_CON = (no) => ({ no, name: "ตรวจสอบจำนวนการใช้งานของ Connector", method: SIS_CON_SPEC + " · Left / Right (เหมือนใบ Daily)", freq: "monthly" });
const PM_EXTRA_VALS = { SISMCU: { 7: ["Left", "Right"] }, SISTSU: { 7: ["Left", "Right"], 9: ["Left", "Right"] },
                        SISEOL: { 7: ["Left", "Right"], 8: ["Left", "Right"] } };
Object.assign(PM_CHECKLISTS, {
  // 2017 / 2060 — ใบเดียวกันทุกข้อ (8 ข้อ)
  SISTSU: [...SIS_PM_FCT_BASE.map((x) => ({ ...x })),
    { no: 6, name: "ตรวจสอบ Speed control", method: "จุด Mark ต้องตรงกัน (Visual)", freq: "monthly" },
    SIS_PM_PIN(7),   // 8 ต.ค. 2026 "เอามาแทนข้อ 7" — เดิมช่องเดียว 45,000-50,000 · ใบเก่า: เลขเดิม = Left
    { no: 8, name: "ตรวจสอบ Guide lock PCB", method: "วัดขนาด FCT 1 ตัวที่ 1-2 และ FCT 2 ตัวที่ 1-2 (ให้ใส่ค่าที่วัดได้)", freq: "monthly" },
    SIS_PM_CON(9),
  ],
  SISMCU: [...SIS_PM_FCT_BASE.map((x) => ({ ...x })),
    { no: 6, name: "ตรวจสอบ Speed control", method: "จุด Mark ต้องตรงกัน (Visual)", freq: "monthly" },
    SIS_PM_PIN(7),   // 8 ต.ค. 2026 "เอามาแทนข้อ 7" — เดิมช่องเดียว 45,000-50,000 · ใบเก่า: เลขเดิม = Left
    { no: 8, name: "ตรวจสอบ Guide lock PCB", method: "วัดขนาด FCT 1 ตัวที่ 1-2 และ FCT 2 ตัวที่ 1-2 (ให้ใส่ค่าที่วัดได้)", freq: "monthly" },
  ],
  // 2018 — 6 ข้อ (ข้อ 6 เป็น "จุด Mark" ไม่ใช่ Speed control)
  SISEOL: [...SIS_PM_FCT_BASE.map((x) => ({ ...x })),
    { no: 6, name: "ตรวจสอบ จุด Mark", method: "จุด Mark ต้องตรงกัน (Visual)", freq: "monthly" },
    SIS_PM_PIN(7), SIS_PM_CON(8),
  ],
  // 2019 — ใบสั้น 4 ข้อ
  SIS5G: [
    { no: 1, name: "ตรวจสอบ จุด Mark ตัว Scaner", method: "จุด Mark ต้องตรงกัน (Visual)", freq: "monthly" },
    { no: 2, name: "ตรวจสอบ จุด Mark ตัว Stopper", method: "จุด Mark ต้องตรงกัน (Visual)", freq: "monthly" },
    { no: 3, name: "ตรวจสอบ ลม", method: "0.4-0.6 Mpa. (Visual)", freq: "monthly" },
    { no: 4, name: "ตรวจสอบ น๊อตล๊อค ตามจุดต่างๆ", method: "ต้องไม่หลุด ไม่หลวม ไม่คลายตัว (Visual / Touch)", freq: "monthly" },
  ],
  SISFROM:  SIS_PM_FROM.map((x) => ({ ...x })),
  // 2059 ไม่ใช่ใบ PM ของ SISFROM2 (FJ-HD-2053) — คนละเครื่อง คนละรหัส คนละใบตรวจ
  // ตัวนี้มีแต่ใบ PM ไม่มีใบเช็ครายวัน จึงลงทะเบียนเป็นเครื่องเฉพาะ PM (ดู PM_ONLY_MACHINES)
  SISFROM59: SIS_PM_FROM.map((x) => ({ ...x })),
});

// ===== PM (Preventive Maintenance) รายเดือน — แท็บใน Daily Check =====
const PM_FILE = path.join(DB_DIR, "pm.json");
let pmStore = { records: [], seq: 0, guides: null, guideSeq: 0 };
const { rowStore } = require("./rowstore");
let _pmRows = null;
const _pmKvSaved = new Map();   // pm_kv ที่เขียนไว้ล่าสุด — ค่าไหนไม่เปลี่ยนไม่ต้องเขียนซ้ำ (guides ฯลฯ)
function loadPm() {
  if (USE_SQLITE) {
    db.exec("CREATE TABLE IF NOT EXISTS pm_kv (k TEXT PRIMARY KEY, v TEXT);");
    const kv = {};
    db.prepare("SELECT k,v FROM pm_kv").all().forEach((r) => { try { kv[r.k] = JSON.parse(r.v); _pmKvSaved.set(r.k, r.v); } catch (e) { logSwallow("pm_kv." + r.k + " อ่านไม่ออก", e); } });
    /* ใบ PM แถวละใบในตาราง pm_rows (16 พ.ย. 2026 — มองอนาคต 10 ปี: ครบ 380 เครื่อง ~45,000 ใบ = ก้อน 50 MB ต่อการบันทึก 1 ครั้ง)
     * ก้อนเดิม pm_kv.records ไม่ลบ ไม่เขียนทับอีก = จุดย้อนกลับ ณ วันย้าย · ดู rowstore.js */
    _pmRows = rowStore(db, "pm_rows");
    pmStore = { records: _pmRows.load(kv.records || []), seq: kv.seq || 0, guides: kv.guides || null, guideSeq: kv.guideSeq || 0, checklistEdit: kv.checklistEdit || {} };
  } else {
    try { pmStore = JSON.parse(fs.readFileSync(PM_FILE, "utf8")); }
    catch { pmStore = { records: [], seq: 0, guides: null, guideSeq: 0 }; }
    pmStore.records = pmStore.records || []; pmStore.seq = pmStore.seq || 0;
    pmStore.guideSeq = pmStore.guideSeq || 0;
  }
  // ครั้งแรก: ย้ายรูปคู่มือ PM จาก Excel (ค่าตั้งต้น) เข้าฐานข้อมูล เพื่อให้แก้ไข/ลบ/เพิ่มได้
  if (!pmStore.guides) {
    pmStore.guides = {};
    let seq = 0;
    Object.keys(PM_GUIDES_SEED).forEach((mc) => {
      const byNo = PM_GUIDES_SEED[mc] || {};
      const list = [];
      Object.keys(byNo).sort((a, b) => (+a) - (+b)).forEach((no) => {
        (byNo[no] || []).forEach((f) => list.push({ id: ++seq, file: f, itemNo: String(no), caption: "", v: 0 }));
      });
      pmStore.guides[mc] = list;
    });
    pmStore.guideSeq = seq;
    savePm();
  }
}
/* changedIds = id ใบ PM ที่เพิ่ง เพิ่ม/แก้/ลบ (เร็ว) · [] = ไม่มีใบเปลี่ยน (แก้รูปคู่มือ/รายการตรวจ) · ไม่ส่ง = เทียบทุกใบ (ถูกเสมอ) */
function savePm(changedIds) {
  if (USE_SQLITE) {
    if (_pmRows) _pmRows.save(pmStore.records, changedIds);
    const ins = db.prepare("INSERT OR REPLACE INTO pm_kv(k,v) VALUES(?,?)");
    ["seq", "guides", "guideSeq", "checklistEdit"].forEach((k) => {
      if (pmStore[k] === undefined) return;
      const j = JSON.stringify(pmStore[k]);
      if (_pmKvSaved.get(k) !== j) { ins.run(k, j); _pmKvSaved.set(k, j); }
    });
  } else {
    fs.writeFileSync(PM_FILE, JSON.stringify(pmStore, null, 1), "utf8");
  }
}
loadPm();

// เครื่องที่มีเฉพาะใน PM (ไม่มีในระบบตรวจเช็ค Daily) — ใส่ไว้ต่อจากเครื่องที่ระบุ
const PM_ONLY_MACHINES = [
  // FLIP เคยอยู่ตรงนี้ — 20 ต.ค. 2026 ย้ายไป MACHINES (มีใบ Daily แล้ว)
  // มีเฉพาะในเล่ม PM (ชีต 2059) ไม่มีใบเช็ครายวัน — 6 ต.ค. 2026 หน้างานขอให้ขึ้นเป็น NO.4 (ชุดเดียวกับ SISFROM=NO.3 ในหน้า PM)
  { code: "SISFROM59", name: "Write F-Rom NO.4", color: "#c4b5fd", group: "SIS 1", after: "SISFROM2" },
];
// เติม zone ให้เครื่องเฉพาะ PM เหมือนกัน + ลงทะเบียนใน PM_ONLY_ZONE ให้ zoneOfMachine เห็น
PM_ONLY_MACHINES.forEach((m) => { m.zone = zoneOfGroup(m.group); PM_ONLY_ZONE[m.code] = m.zone; });
// รายชื่อเครื่องของ PM = เครื่อง Daily ที่มี checklist PM + เครื่องเฉพาะ PM
const PM_MACHINES = (() => {
  const out = [];
  MACHINES.forEach((m) => {
    // พก hidden ไปด้วย — เครื่องที่เลิกใช้แล้วก็ไม่ต้องทวง PM แต่ยังหาชื่อจากลิสต์นี้ได้อยู่
    if (PM_CHECKLISTS[m.code]) out.push({ code: m.code, name: m.name, color: m.color, group: m.group, zone: m.zone, hidden: !!m.hidden });
    PM_ONLY_MACHINES.filter((x) => x.after === m.code && PM_CHECKLISTS[x.code])
      .forEach((x) => out.push({ code: x.code, name: x.name, color: x.color, group: x.group, zone: x.zone, pmOnly: true }));
  });
  // เผื่อเครื่องเฉพาะ PM ที่อ้าง after ไม่เจอ
  PM_ONLY_MACHINES.forEach((x) => {
    if (PM_CHECKLISTS[x.code] && !out.some((o) => o.code === x.code))
      out.push({ code: x.code, name: x.name, color: x.color, group: x.group, zone: x.zone, pmOnly: true });
  });
  return out;
})();
/* ---------- ชื่อเครื่องที่แก้จากหน้าเว็บ ----------
 * ⚠ ชื่อใน MACHINES ข้างบนเป็นแค่ "ค่าเริ่มต้น" — ถ้ามีชื่อใน store.machineNames จะทับทันที
 *   (กฎเดียวกับ templates/pm_map.json ที่ทับ PM_XLS_MAP) แก้ชื่อในโค้ดแล้วหน้าจอไม่เปลี่ยน
 *   ให้ดูตรงนี้ก่อน — ลบชื่อออกจาก store (ตั้งชื่อกลับเป็นค่าว่าง) แล้วจะกลับไปใช้ของในโค้ด
 * ทำได้เฉพาะ "ชื่อที่แสดง" เท่านั้น — code เปลี่ยนไม่ได้ เพราะ records เก็บแต่ code ไว้
 * และ QR/รหัสเครื่อง/ไฟล์ .xls ก็อ้าง code ทั้งหมด (ดู docs/qr-passcode.md) */
const MACHINE_NAME0 = {};   // ชื่อตั้งต้นที่เขียนไว้ในโค้ด — เก็บก่อนโดนทับ ไว้ใช้ตอนกดคืนค่าเดิม
[MACHINES, PM_ONLY_MACHINES].forEach((l) => l.forEach((m) => { MACHINE_NAME0[m.code] = m.name; }));
function applyMachineNames() {
  const nm = store.machineNames || {};
  [MACHINES, PM_ONLY_MACHINES, PM_MACHINES].forEach((list) => {
    list.forEach((m) => { if (nm[m.code]) m.name = nm[m.code]; });
  });
}
applyMachineNames();
// view ในไฟล์ DB ถูกสร้างไปก่อน load() แล้ว (ตอนนั้นยังไม่รู้จักชื่อที่แก้ไว้) สร้างซ้ำเฉพาะตอนมีชื่อทับจริง
if (USE_SQLITE && Object.keys(store.machineNames || {}).length) createDbViews();

app.get("/api/pm/machines", (req, res) => res.json(PM_MACHINES));

/* เปลี่ยน "ชื่อที่แสดง" ของเครื่อง (admin + รหัสแอดมิน)
 * ไม่กระทบข้อมูลเก่าเลย เพราะทุกอย่างอ้างด้วย code — ใบเช็คที่บันทึกไว้แล้วจะขึ้นชื่อใหม่ทั้งหมด
 * ส่งชื่อว่างมา = กลับไปใช้ชื่อเดิมที่เขียนไว้ในโค้ด */
app.post("/api/machines/:code/name", (req, res) => {
  const u = reqUser(req);
  if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const b = req.body || {};
  if (!adminPwOK(b.password)) return res.status(403).json({ error: "รหัสแอดมินไม่ถูกต้อง" });
  const code = String(req.params.code || "");
  const m = MACHINES.find((x) => x.code === code) || PM_ONLY_MACHINES.find((x) => x.code === code);
  if (!m) return res.status(404).json({ error: "ไม่พบเครื่อง" });
  const name = String(b.name || "").replace(/\s+/g, " ").trim();
  if (name.length > 60) return res.status(400).json({ error: "ชื่อยาวเกิน 60 ตัวอักษร" });
  const before = m.name;
  if (name) store.machineNames[code] = name; else delete store.machineNames[code];
  applyMachineNames();
  // ตั้งชื่อว่าง = ล้างของที่ทับไว้ ต้องหาชื่อเดิมจากค่าตั้งต้นกลับมาเอง (applyMachineNames ไม่ย้อนให้)
  if (!name) { m.name = MACHINE_NAME0[code] || m.name; [PM_MACHINES, PM_ONLY_MACHINES].forEach((l) => l.forEach((x) => { if (x.code === code) x.name = m.name; })); }
  save();
  if (USE_SQLITE) createDbViews();   // ให้ v_records ในไฟล์ DB ขึ้นชื่อใหม่ด้วย
  broadcast();
  console.log(`[machine] ${u.username} เปลี่ยนชื่อ ${code}: "${before}" -> "${m.name}"`);
  res.json({ ok: true, code, name: m.name });
});

/* โครงที่อ่านมาจากฟอร์ม PM (ช่องกรอกค่า / ข้อย่อย / งานรายปี)
 * แยกเป็นฟังก์ชันเพราะเปลี่ยนฟอร์มใหม่จากหน้าเว็บได้แล้ว (POST /api/pmform/save)
 * ถ้าไม่สร้างใหม่หลังเปลี่ยนแผนที่ ช่องกรอกค่า/งานรายปีจะยังเป็นของฟอร์มเก่า */
const PM_VAL_SLOTS = {}, PM_SUBS = {}, PM_YEARLY = {}, PM_ONLY_MONTHS = {};
/* ข้อนี้มีช่องในฟอร์มจริงไหม — ฟอร์มมี 2 ทรง ต้องดูให้ถูกทรง
 *   AUTOMATION → m.items[no]   (ข้อละหลายบล็อก Date/Check by)
 *   SIS (grid) → m.itemRow[no] (ข้อ = แถว · เดือน = คอลัมน์)
 * เดิมดูแต่ m.items ทำให้ **ทุกข้อของ PM SIS ขึ้นป้าย "ไม่มีช่องในฟอร์ม"** ทั้งที่มีครบ */
const pmHasFormRow = (code, no) => {
  const m = PM_XLS_MAP[code];
  if (!m) return false;
  return m.layout === "grid"
    ? !!(m.itemRow || {})[String(no)]
    : !!(m.items || {})[String(no)];
};
function buildPmFormDerived() {
  [PM_VAL_SLOTS, PM_SUBS, PM_YEARLY, PM_ONLY_MONTHS].forEach((o) => Object.keys(o).forEach((k) => delete o[k]));
  /* ช่องกรอกค่าของแต่ละข้อ — ดูจากฟอร์มจริงว่ามีแถวให้กรอกค่าไหม
   * ⚠ ฟอร์มมี 2 ทรง อย่าลืมทรงที่สอง (เจอ 8 ก.ย. 2026: PM ของ SIS กรอกค่าไม่ได้เลย):
   *   AUTOMATION → m.vals   = [{l,r}] แถว "ตัวที่ 1 / ตัวที่ 2 / Record" ของข้อนั้น
   *   SIS (grid) → m.valRow = [เลขแถว] + m.valLbl = [ป้าย]  ← เดิมไม่ได้อ่าน ช่องเลยไม่โผล่
   *              → m.valCell = { เลขข้อ: ป้าย } ข้อที่ฟอร์มสั่ง "ให้ลงบันทึกเป็นตัวเลข"
   *                ซึ่งเขียนลงช่องหัวข้อเองเลย ไม่มีแถวย่อย (เช่น จำนวนครั้งที่ใช้ Probe pin)
   * ⚠ ถ้าข้อไหนไม่มีใน PM_VAL_SLOTS ค่าที่กรอกจะ **ถูกทิ้งตอนบันทึก** (ดู POST /api/pm/records)
   *   ไม่ใช่แค่ไม่โชว์ช่อง — สองอย่างนี้ผูกกับตารางเดียวกัน */
  Object.entries(PM_XLS_MAP).forEach(([code, m]) => {
    const byNo = {};
    Object.entries(m.vals || {}).forEach(([no, list]) => { byNo[no] = (list || []).map((v) => v.l); });
    Object.entries(m.valRow || {}).forEach(([no, rows]) => {
      const lbl = (m.valLbl || {})[no] || [];
      byNo[no] = (rows || []).map((_, i) => lbl[i] || `ตัวที่ ${i + 1}`);
    });
    Object.entries(m.valCell || {}).forEach(([no, lbl]) => { byNo[no] = [lbl || "ค่าที่วัดได้"]; });
    if (Object.keys(byNo).length) PM_VAL_SLOTS[code] = byNo;
  });
  // ช่องที่ระบบกำหนดเอง (ข้อนับ SIS Left/Right) — ทับช่องของฟอร์มด้วย (ข้อ 7 ของ TSU/MCU: ฟอร์มมีช่องเดียว)
  Object.entries(PM_EXTRA_VALS).forEach(([code, byNo]) => {
    Object.entries(byNo).forEach(([no, lbl]) => { (PM_VAL_SLOTS[code] = PM_VAL_SLOTS[code] || {})[no] = lbl.slice(); });
  });
  // ข้อย่อยของแต่ละข้อ (เช่น ข้อ 2 ตรวจสอบ Vacuum pad -> ข้อย่อย "เปลี่ยนไส้กรอง Vacuum")
  // ในฟอร์มมีแถว Date/Check by ของตัวเองแยกจากงานหลัก
  Object.entries(PM_XLS_MAP).forEach(([code, m]) => {
    Object.entries(m.items || {}).forEach(([no, blocks]) => {
      const subs = (blocks || []).filter((b) => b.sub).map((b) => b.l || "งานเพิ่มเติม");
      if (subs.length) (PM_SUBS[code] = PM_SUBS[code] || {})[no] = subs;
    });
  });
  // งานรายปี (เช่น เปลี่ยนสายพาน) — ฟอร์มระบายสีทึบไว้ กรอกได้เดือนเดียวเท่านั้น
  // PM_YEARLY[machine][no] = { label, month, only:true ถ้าข้อนั้นมีแต่ช่องรายปี }
  Object.entries(PM_XLS_MAP).forEach(([code, m]) => {
    Object.entries(m.items || {}).forEach(([no, blocks]) => {
      const y = (blocks || []).find((b) => b.kind === "year");
      if (!y) return;
      (PM_YEARLY[code] = PM_YEARLY[code] || {})[no] = {
        label: y.l || "งานรายปี", month: +y.mo || 7,
        only: !blocks.some((b) => b.kind !== "year"),   // ข้อที่ในฟอร์มมีแต่ช่องรายปี
      };
    });
  });
  /* ข้อรายเดือนที่ฟอร์ม "ถมสีทึบ" บางเดือนไว้ = เดือนนั้นไม่ต้องเช็ค
   * ในใบเขียนความถี่ว่า Monthly เหมือนกันหมด ความจริงอยู่ที่การถมช่องเท่านั้น
   * (เล่ม 2026: AOI UV ข้อ 6 ถมไว้เหลือ มิ.ย./ธ.ค. = ทุก 6 เดือน, ข้อ 7 เหลือทุกไตรมาส)
   * PM_ONLY_MONTHS[machine][no] = [เดือนที่เช็คได้] — ไม่มี = เช็คได้ทุกเดือนตามปกติ */
  Object.entries(PM_XLS_MAP).forEach(([code, m]) => {
    Object.entries(m.items || {}).forEach(([no, blocks]) => {
      const b = (blocks || []).find((x) => x.kind !== "year" && Array.isArray(x.months) && x.months.length);
      if (b) (PM_ONLY_MONTHS[code] = PM_ONLY_MONTHS[code] || {})[no] = b.months.map(Number);
    });
  });
}
buildPmFormDerived();
/* checklist PM ต่อเครื่อง (แนบช่องกรอกค่า / งานรายปี / เดือนที่ฟอร์มเปิดให้ / ข้อย่อย)
 * ⚠ สร้างที่เดียวเท่านั้น คือ rebuildPmPublic() ท้ายไฟล์ (function declaration จึง hoist ขึ้นมาใช้ตรงนี้ได้)
 *   เคยมีโค้ดสร้างซ้ำอีกชุดตรงนี้ แล้วตัวท้ายเขียนทับ ของใหม่ที่ใส่ไว้ชุดเดียวเลยหายเงียบ ๆ */
const PM_CHECKLISTS_PUB = {};
rebuildPmPublic();
app.get("/api/pm/checklists", (req, res) => res.json(PM_CHECKLISTS_PUB));

// ---------- รูปคู่มือ PM (เพิ่ม/แก้ไข/ลบ ได้เหมือน Daily) ----------
// pmStore.guides = { ICT: [ {id, file, itemNo, caption, v} ], ... }
app.get("/api/pm/guides", (req, res) => res.json(pmStore.guides || {}));
app.get("/api/pm/guides/:machine", (req, res) => res.json((pmStore.guides || {})[req.params.machine] || []));

/* ---------- รูปคู่มือ PM: ใช้กับเครื่องที่ใบ PM เหมือนกัน (14 ก.ย. 2026) ----------
 * กติกาเดียวกับ Daily (sameFormMachines) — เหมือนกัน = เลขข้อ + ชื่อข้อ ตรงกันทุกข้อ ในพื้นที่เดียวกัน
 * ⚠ ไม่เอา method/freq มาเทียบ: รอบเช็คต่างกันยังเป็นจุดตรวจเดียวกัน ใช้รูปเดียวกันได้
 * ⚠ ใบ PM ของ ALL MACHINE ใช้ "ใบเดียวทั้งพื้นที่" (ICT 39 เครื่อง / FCT 287 เครื่อง ใบเดียวกันหมด)
 *   ต่างจาก Daily ที่แตกเป็นหลายใบ — รายชื่อจึงยาวมาก หน้าเว็บต้องเลื่อนได้และมีปุ่มเลือกทั้งหมด
 * ⚠ ไฟล์ที่ใช้ร่วม: guideFileInUse() เช็คทั้ง store.guides และ pmStore.guides อยู่แล้ว */
const pmFormSig = (code) => JSON.stringify((PM_CHECKLISTS[code] || []).map((i) => [String(i.no), String(i.name || i.item || "")]));
function samePmFormMachines(code) {
  const me = PM_MACHINES.find((m) => m.code === code);
  if (!me || !(PM_CHECKLISTS[code] || []).length) return [];
  const sig = pmFormSig(code);
  return PM_MACHINES.filter((m) => m.code !== code && m.zone === me.zone && !m.hidden && pmFormSig(m.code) === sig);
}
function pmAlsoTargets(code, also, u) {
  if (!Array.isArray(also) || !also.length) return [];
  const ok = new Set(samePmFormMachines(code).map((m) => m.code));
  return [...new Set(also.map(String))].filter((c) => ok.has(c) && (!u || canEditZone(u, zoneOfMachine(c))));
}
app.get("/api/pm/guides-same-form/:machine", (req, res) => {
  const code = req.params.machine;
  const G = pmStore.guides || {};
  const g = (G[code] || []).find((x) => x.id === +req.query.id);
  res.json(samePmFormMachines(code).map((m) => {
    const list = G[m.code] || [];
    return { code: m.code, name: m.name, n: list.length,
      sameFile: !!(g && list.some((x) => x.file === g.file)),
      sameItem: !!(g && g.itemNo && list.some((x) => String(x.itemNo) === String(g.itemNo))) };
  }));
});

app.post("/api/pm/guides/:machine", (req, res) => {
  const { password, dataUrl, caption, itemNo } = req.body || {};
  if (guideDeny(req, res, req.params.machine, true)) return;   // หัวหน้า/Supervisor ของพื้นที่ — ไม่ใช้รหัสแอดมินแล้ว
  const m = req.params.machine;
  if (!PM_CHECKLISTS[m]) return res.status(400).json({ error: "ไม่พบเครื่องนี้ใน PM" });
  const match = String(dataUrl || "").match(/^data:image\/(\w+);base64,(.+)$/);
  if (!match) return res.status(400).json({ error: "ไฟล์รูปไม่ถูกต้อง" });
  const ext = match[1] === "jpeg" ? "jpg" : match[1];
  const buf = Buffer.from(match[2], "base64");
  if (buf.length > 8 * 1024 * 1024) return res.status(400).json({ error: "รูปใหญ่เกิน 8MB" });
  const id = ++pmStore.guideSeq;
  const file = `pmguide_${m}_u${id}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
  pmStore.guides[m] = pmStore.guides[m] || [];
  pmStore.guides[m].push({ id, file, caption: (caption || "").toString().slice(0, 200), itemNo: (itemNo || "").toString(), v: 0 });
  const also = pmAlsoTargets(m, (req.body || {}).also, reqUser(req));   // ใช้ไฟล์เดียวกัน ไม่ก๊อปรูปซ้ำ
  also.forEach((c) => {
    pmStore.guides[c] = pmStore.guides[c] || [];
    pmStore.guides[c].push({ id: ++pmStore.guideSeq, file, caption: (caption || "").toString().slice(0, 200), itemNo: (itemNo || "").toString(), v: 0 });
  });
  savePm([]); broadcast();   // รูปคู่มือ — ไม่มีใบ PM เปลี่ยน
  res.json({ ok: true, id, file, also: also.length });
});
/* ก๊อปรูปคู่มือ PM ทั้งเครื่อง — กติกาเดียวกับ Daily (copyGuideList ใกล้ /api/guides) · 20 พ.ย. 2026 */
app.post("/api/pm/guides/:machine/copy-to", (req, res) => {
  if (guideDeny(req, res, req.params.machine, true)) return;
  const m = req.params.machine;
  if (!((pmStore.guides || {})[m] || []).length) return res.status(400).json({ error: "เครื่องต้นทางยังไม่มีรูปคู่มือ PM ให้ก๊อป" });
  const to = pmAlsoTargets(m, (req.body || {}).to, reqUser(req));
  if (!to.length) return res.status(400).json({ error: "ยังไม่ได้เลือกเครื่อง หรือเครื่องที่เลือกใบ PM ไม่เหมือนกัน" });
  const r = copyGuideList(pmStore.guides, m, to, () => ++pmStore.guideSeq);
  savePm([]); broadcast();
  res.json({ ok: true, machines: to.length, ...r });
});

app.put("/api/pm/guides/:machine/:id", (req, res) => {
  const { password, caption, itemNo, dataUrl } = req.body || {};
  if (guideDeny(req, res, req.params.machine, true)) return;   // หัวหน้า/Supervisor ของพื้นที่ — ไม่ใช้รหัสแอดมินแล้ว
  const m = req.params.machine, id = +req.params.id;
  const g = ((pmStore.guides || {})[m] || []).find((x) => x.id === id);
  if (!g) return res.status(404).json({ error: "ไม่พบรูป" });
  const oldFile = g.file, oldItem = String(g.itemNo || "");
  if (dataUrl) {
    const match = String(dataUrl).match(/^data:image\/(\w+);base64,(.+)$/);
    if (!match) return res.status(400).json({ error: "รูปแบบรูปไม่ถูกต้อง" });
    const buf = Buffer.from(match[2], "base64");
    if (buf.length > 8 * 1024 * 1024) return res.status(400).json({ error: "รูปใหญ่เกิน 8MB" });
    const ext = match[1] === "jpeg" ? "jpg" : match[1];
    /* ⚠ ชื่อไฟล์ใหม่เสมอ + ไม่ unlink ของเดิมตรงนี้ — ไฟล์เดิมอาจใช้ร่วมกับเครื่องอื่นอยู่ */
    const file = `pmguide_${m}_u${id}_${Date.now()}.${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
    g.file = file;
    g.v = (g.v || 0) + 1; // เวอร์ชัน กันแคชเบราว์เซอร์
  }
  if (caption !== undefined) g.caption = (caption || "").toString().slice(0, 200);
  if (itemNo !== undefined) g.itemNo = (itemNo || "").toString();
  /* เครื่องที่เลือก — ลำดับเดียวกับ Daily: ไฟล์เดียวกัน > ข้อเดิมรูปเดียว > ไม่มีรูปข้อนั้น(+รูปใหม่)=เพิ่ม
   * ข้อเดิมมีหลายรูปคนละไฟล์ = ข้าม ไม่เดา */
  let alsoDone = 0, alsoSkip = 0;
  pmAlsoTargets(m, (req.body || {}).also, reqUser(req)).forEach((c) => {
    const cl = pmStore.guides[c] = pmStore.guides[c] || [];
    let hits = cl.filter((x) => x.file === oldFile);
    if (!hits.length && oldItem) {
      const sameItem = cl.filter((x) => String(x.itemNo || "") === oldItem);
      if (sameItem.length === 1) hits = sameItem;
      else if (sameItem.length > 1) { alsoSkip++; return; }
    }
    if (!hits.length) {   // ไม่มีรูปข้อนั้นเลย = เพิ่มให้ (เดิมต้องมีรูปใหม่ด้วย — แก้ 20 พ.ย. 2026 เหมือน Daily)
      cl.push({ id: ++pmStore.guideSeq, file: g.file, caption: g.caption || "", itemNo: g.itemNo || "", v: g.v || 0 });
      alsoDone++; return;
    }
    hits.forEach((x) => {
      const prev = x.file;
      if (dataUrl) { x.file = g.file; x.v = (x.v || 0) + 1; }
      if (caption !== undefined) x.caption = g.caption;
      if (itemNo !== undefined) x.itemNo = g.itemNo;
      if (prev !== x.file) dropGuideFileIfUnused(prev);
    });
    alsoDone++;
  });
  if (dataUrl) dropGuideFileIfUnused(oldFile);
  savePm([]); broadcast();
  res.json({ ok: true, file: g.file, v: g.v || 0, also: alsoDone, skipped: alsoSkip });
});

app.delete("/api/pm/guides/:machine/:id", (req, res) => {
  const { password } = req.body || {};
  if (guideDeny(req, res, req.params.machine, true)) return;   // หัวหน้า/Supervisor ของพื้นที่ — ไม่ใช้รหัสแอดมินแล้ว
  const m = req.params.machine, id = +req.params.id;
  const list = (pmStore.guides || {})[m] || [];
  const g = list.find((x) => x.id === id);
  pmStore.guides[m] = list.filter((x) => x.id !== id);
  let alsoN = 0;
  if (g) pmAlsoTargets(m, (req.body || {}).also, reqUser(req)).forEach((c) => {   // ลบเฉพาะไฟล์เดียวกัน ห้ามเดา
    const before = (pmStore.guides[c] || []).length;
    pmStore.guides[c] = (pmStore.guides[c] || []).filter((x) => x.file !== g.file);
    if (pmStore.guides[c].length < before) alsoN++;
  });
  if (g) dropGuideFileIfUnused(g.file);
  savePm([]); broadcast();
  res.json({ ok: true, also: alsoN });
});

// ดึงผล PM (กรองเครื่อง/ปี)
// ชื่อเดือนย่อ ไว้ทำป้าย "ค้างมาจากเดือนไหน"
const MONTHS_TH_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
/* เลขนับสะสมที่ค้างมาจากใบ PM เดือนก่อน (Probe pin ของ SIS) — กติกาเดียวกับ Daily/fixture
 * เดินย้อนหลังทีละเดือน หยุดที่ใบที่ติ๊ก replaced · เช็ค replaced ก่อน values เสมอ
 * คืน { "<เลขข้อ>": { v, when, repl:{when} } } */
app.get("/api/pm/records/carry", (req, res) => {
  const machine = String(req.query.machine || "");
  const year = +req.query.year || new Date().getFullYear();
  const month = +req.query.month || new Date().getMonth() + 1;
  if (!machine) return res.status(400).json({ error: "ระบุเครื่อง" });
  const upto = year * 12 + month;
  const hits = pmStore.records
    .filter((r) => r.machine === machine && (+r.year * 12 + +r.month) < upto)
    .sort((a, b) => (+b.year * 12 + +b.month) - (+a.year * 12 + +a.month));
  const out = {}, stop = {};
  hits.forEach((r) => {
    const when = `${MONTHS_TH_SHORT[+r.month - 1]} ${+r.year + 543}`;
    (r.items || []).forEach((it) => {
      const no = String(it.no);
      /* 7 ต.ค. 2026 หน้างาน: "ตัวที่กรอกค่าบางอันไม่เห็นค่าเก่า เช่น Guide Pin" — ค่าครั้งก่อน "รายช่อง"
       * (ตัวที่ 1/2/3 วัดคนละตัว) ช่องไหนเดือนล่าสุดว่าง ถอยไปหาเดือนก่อนหน้าของช่องนั้น · ไม่หยุดที่ "เปลี่ยนแล้ว" (นั่นของข้อนับสะสม) */
      (stop[no] || it.replaced ? [] : Array.isArray(it.values) ? it.values : []).forEach((x, i) => {
        if (!String(x || "").trim()) return;
        const o = (out[no] = out[no] || {}); o.vals = o.vals || [];
        if (!o.vals[i]) o.vals[i] = { v: String(x), when };
      });
      if (stop[no]) return;
      if (it.replaced) { (out[no] = out[no] || {}).repl = { when }; stop[no] = 1; return; }
      const v = (Array.isArray(it.values) ? it.values : []).find((x) => String(x || "").trim());
      if (!v || (out[no] && out[no].v)) return;
      out[no] = out[no] || {};
      out[no].v = String(v); out[no].when = when;
    });
  });
  Object.keys(out).forEach((k) => {
    if (out[k].vals) out[k].vals = Array.from(out[k].vals, (x) => x || null);   // ช่องที่ไม่เคยกรอก = null (ไม่ใช่ช่องโหว่ของ array)
    if (!out[k].v && !out[k].repl && !out[k].vals) delete out[k];
  });
  res.json(out);
});

app.get("/api/pm/records", (req, res) => {
  const { machine, year } = req.query;
  let list = pmStore.records.slice();
  if (machine && machine !== "ALL") list = list.filter((r) => r.machine === machine);
  if (year) list = list.filter((r) => r.year === +year);
  res.json(list);
});

// บันทึกผล PM (1 record = เครื่อง+ปี+เดือน)
app.post("/api/pm/records", (req, res) => {
  const u = reqUser(req);
  if (!canEdit(u)) return res.status(403).json({ error: "ผู้เยี่ยมชมดูได้อย่างเดียว" });
  const b = req.body || {};
  if (noteTooLong(b.note)) return res.status(400).json({ error: NOTE_ERR });
  const machine = (b.machine || "").toString();
  {
    const mz = zoneOfMachine(machine);
    if (!canEditZone(u, mz)) return res.status(403).json({ error: zoneDenyMsg(u, mz), wrongZone: true });
  }
  const year = +b.year || new Date().getFullYear();
  const month = +b.month || 0;  // 1-12
  if (!machine || !month) return res.status(400).json({ error: "ระบุเครื่องและเดือน" });
  /* 2 พ.ย. 2026 หน้างาน: "ทำไม PM ถึงเช็คแล้วไม่ต้องสแกน" — กติกาเดียวกับ Daily: บันทึกต้องสแกน QR ที่เครื่อง (ผู้ดูแลระบบข้ามได้)
   * ⚠ ต้องอยู่ก่อน saveImagesTo ข้างล่าง · แท็บเก่าที่ยังไม่รีเฟรชไม่ส่ง passcode มา = บอกให้รีเฟรช */
  if (!isAdmin(u) && !passcodeOK(machine, b.passcode)) {
    return res.status(403).json({ needPasscode: true,
      error: b.passcode ? "รหัสเครื่องไม่ถูกต้อง" : "ต้องสแกน QR ที่เครื่องก่อนบันทึก PM — รีเฟรชหน้าแล้วกดบันทึกอีกครั้ง" });
  }
  const who = (pubUser(u) && pubUser(u).displayName) || u.username || "-";
  const now = new Date().toISOString();
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const idx = pmStore.records.findIndex((r) => r.machine === machine && r.year === year && r.month === month);
  /* ---- กันบันทึกทับกัน (15 ก.ย. 2026 · todo ข้อ 40) — ท่าเดียวกับใบ fixture / Daily PUT ----
   * ใบ PM = 1 เครื่อง/1 เดือน = 1 ใบ และตัวบันทึก **แทนที่ items ทั้งชุด** ด้วยของที่หน้าเว็บส่งมา
   * A เปิดใบค้างไว้ · B ติ๊กข้อ 3 แล้วบันทึก · A ติ๊กข้อ 5 แล้วบันทึก -> ข้อ 3 ของ B หาย
   * baseUpdatedAt = "" แปลว่าตอนเปิดยังไม่มีใบ -> ถ้าตอนนี้มีแล้วก็นับว่าคั่นกลาง
   * ⚠ ไม่ส่งมาเลย (JS เก่า) = ผ่าน · ⚠ ต้องอยู่ก่อน saveImagesTo ข้างล่าง ไม่งั้นรูปถูกเขียนลงดิสก์ค้างไว้เปล่า ๆ */
  if (idx >= 0 && b.baseUpdatedAt !== undefined && !b.allowOverwrite
      && String(b.baseUpdatedAt) !== String(pmStore.records[idx].updated_at || "")) {
    const cur = pmStore.records[idx];
    const by = cur.updated_by || cur.created_by || "คนอื่น";
    return res.status(409).json({ conflict: true, by, at: cur.updated_at || "",
      error: by + " เพิ่งบันทึกใบ PM นี้ไป — ถ้าบันทึกทับ สิ่งที่เขาเพิ่งกรอกจะหายทั้งหมด" });
  }
  // ของเดิม — ใช้คงวันที่/ชื่อคนที่เคยติ๊กไว้ (ติ๊กใหม่เท่านั้นที่ได้วันที่วันนี้ + ชื่อคนที่กดบันทึก)
  const prev = {};
  if (idx >= 0) (pmStore.records[idx].items || []).forEach((it) => { prev[String(it.no)] = it; });

  // วันที่ที่ผู้ใช้เลือกเองได้ (ใส่ย้อนหลังได้) แต่ต้องอยู่ในเดือนของ record นั้น
  // กันข้อมูลไปโผล่ผิดเดือนในปฏิทิน/ฟอร์ม
  const monthPre = `${year}-${String(month).padStart(2, "0")}-`;
  const pickDate = (v, fallback) => {
    const s = (v || "").toString();
    return /^\d{4}-\d{2}-\d{2}$/.test(s) && s.startsWith(monthPre) ? s : fallback;
  };
  /* ข้อกรอกค่าทำแล้วต้องมีค่าครบ + รูป (pmCheckMissing — 23/24 ก.ย. 2026)
   * ⚠ เช็คจาก b.items ดิบ **ก่อน** saveImagesTo ข้างล่าง — ไม่งั้นรูปของข้ออื่นถูกเขียนลงดิสก์ค้างไว้เปล่า ๆ */
  if (!isAdmin(u)) {
    const due = year * 12 + month >= d.getFullYear() * 12 + d.getMonth() + 1;
    const miss = pmCheckMissing(machine, b.items, prev, due, month);
    if (miss.value.length) return res.status(400).json({
      needValue: miss.value,
      error: "ข้อที่มีช่องกรอกค่า ต้องทำและกรอกค่าให้ครบทุกช่องก่อนบันทึก (เดือนนี้ไม่ได้ทำ ให้กด – ที่ข้อนั้น · ช่องที่ไม่มีของจริงให้ใส่ -): ข้อ " + miss.value.join(", "),
    });
    if (miss.shot.length) return res.status(400).json({
      needShot: miss.shot,
      error: "ข้อที่กรอกค่า / ข้อที่ตั้งให้บังคับรูป ต้องถ่ายรูปแนบไว้ด้วย (Guide Lock Jig ค่าละ 1 รูป) — รูปยังไม่ครบ: ข้อ " + miss.shot.join(", "),
    });
  }
  // items: [{no, done, note, date, by, values[], images, freq, weeks[], wdates[], wby[]}]
  const items = Array.isArray(b.items) ? b.items.map((it) => {
    const p = prev[String(it.no)] || {};
    const freq = it.freq === "weekly" ? "weekly" : "monthly";
    const done = !!it.done;
    const out = {
      no: it.no, done, note: (it.note || "").toString(), freq,
      skip: !!it.skip,   // "-" = เดือนนี้ไม่ได้เช็ค / ไม่ต้องเช็ค
      // รูปที่ช่างถ่ายตอนทำ PM — เก็บที่ check_images/ ที่เดียวกับ Daily (ไม่ปนกับรูปคู่มือใน uploads/)
      images: saveImagesTo(CHECK_IMG_DIR, "pm", Array.isArray(it.images) ? it.images.slice(0, CHK_MAX_IMG) : []),
    };
    // ค่าที่วัดได้ — เฉพาะข้อที่ฟอร์มจริงมีช่องให้กรอก (เช่น "ตัวที่ 1", "ตัวที่ 2", "Record")
    const slots = (PM_VAL_SLOTS[machine] || {})[String(it.no)];
    if (slots && slots.length) {
      const arr = Array.isArray(it.values) ? it.values : [];
      out.values = slots.map((_, i) => (arr[i] == null ? "" : String(arr[i]).trim().slice(0, 30)));
    }
    // ติ๊ก "เปลี่ยน PROBE PIN แล้ว" — ตัวสั่งให้เลขนับสะสมของข้อนั้นเริ่มหนึ่งใหม่
    if (it.replaced) out.replaced = true;
    // สิ่งผิดปกติที่เจอตอนทำ PM (ติดธงไว้ตามงานต่อได้)
    if (it.ng) {
      out.ng = true;
      out.ngNote = (it.ngNote || "").toString().slice(0, 500);
      out.ngBy = p.ng ? (p.ngBy || who) : who;
      out.ngAt = p.ng ? (p.ngAt || now) : now;
      out.ngFixed = !!(it.ngFixed !== undefined ? it.ngFixed : p.ngFixed);
      if (out.ngFixed) { out.ngFixedBy = p.ngFixedBy || who; out.ngFixedAt = p.ngFixedAt || now; }
      /* "การแก้ใข" + รูปหลังแก้ไข (7 ก.ย. 2026) — กล่องเดียวกับใบ fixture
       * ngNote = ปัญหาที่พบ (ช่องเดิม) · ngFix = ทำอะไรไป · imagesAfter = รูปผลงาน */
      out.ngFix = (it.ngFix || "").toString().slice(0, 500);
      const aft = saveImagesTo(CHECK_IMG_DIR, "pmafter", Array.isArray(it.imagesAfter) ? it.imagesAfter.slice(0, CHK_MAX_IMG) : []);
      if (aft.length) out.imagesAfter = aft;
    }
    // ข้อย่อย (เช่น "เปลี่ยนไส้กรอง") — แต่ละข้อย่อยมีติ๊ก/วันที่/คนทำ ของตัวเอง
    const subDefs = (PM_SUBS[machine] || {})[String(it.no)];
    if (subDefs && subDefs.length) {
      const sIn = Array.isArray(it.subs) ? it.subs : [];
      const sPrev = Array.isArray(p.subs) ? p.subs : [];
      out.subs = subDefs.map((_, i) => {
        const cur = sIn[i] || {}, old = sPrev[i] || {};
        const sdone = !!cur.done;
        return {
          done: sdone, skip: !!cur.skip,
          date: sdone ? pickDate(cur.date, old.date || today) : "",
          by: sdone ? (old.by || who) : "",
        };
      });
    }
    // งานรายปี (เปลี่ยนสายพาน ฯลฯ) — รับเฉพาะเดือนที่ฟอร์มเปิดให้กรอก
    const yr = (PM_YEARLY[machine] || {})[String(it.no)];
    if (yr && yr.month === month) {
      out.ydone = !!it.ydone;
      out.ydate = out.ydone ? pickDate(it.ydate, p.ydate || today) : "";
      out.yby = out.ydone ? (p.yby || who) : "";
    } else if (yr && p.ydone) {
      // เดือนอื่นไม่ให้แก้ แต่ของเดิมที่เคยบันทึกไว้ต้องไม่หาย
      out.ydone = p.ydone; out.ydate = p.ydate || ""; out.yby = p.yby || "";
    }
    if (freq === "weekly") {
      const weeks = Array.isArray(it.weeks) ? it.weeks.slice(0, 4).map((w) => !!w) : [];
      const pd = Array.isArray(p.wdates) ? p.wdates : [];
      const pb = Array.isArray(p.wby) ? p.wby : [];
      const wd = Array.isArray(it.wdates) ? it.wdates : [];
      out.weeks = weeks;
      // แต่ละสัปดาห์เก็บวันที่ + คนทำของตัวเอง (สำหรับกรอกลงฟอร์ม PM ของโรงงาน)
      // ใช้วันที่ที่ผู้ใช้เลือก · ไม่ได้เลือก = ของเดิม/วันนี้ · เอาติ๊กออก = ล้างทิ้ง
      out.wdates = weeks.map((w, i) => (w ? pickDate(wd[i], pd[i] || today) : ""));
      out.wby = weeks.map((w, i) => (w ? (pb[i] || who) : ""));
      const firstIdx = weeks.findIndex(Boolean);
      out.date = firstIdx >= 0 ? out.wdates[firstIdx] : "";
      out.by = firstIdx >= 0 ? out.wby[firstIdx] : "";
    } else {
      out.date = done ? pickDate(it.date, p.date || today) : "";
      out.by = done ? (p.by || who) : "";
    }
    return out;
  }) : [];
  /* ติ๊ก "แก้เสร็จแล้ว" ที่ข้อผิดปกติ แล้วต้องมีรูปหลังแก้ไข — กติกาเดียวกับ Daily/fixture
   * ⚠ ใบเก่าที่เคยมี ngFixed แต่ไม่มีรูป จะโดนกฎนี้ตอนกดบันทึกครั้งหน้า จึงเช็คเฉพาะ
   *   ข้อที่ "หน้าเว็บส่ง ngFix/imagesAfter มา" = ใบที่กรอกด้วยหน้าเว็บรุ่นใหม่เท่านั้น */
  if (!isAdmin(u)) {
    const naPm = items.filter((i) => {
      if (!(i.ng && i.ngFixed && i.ngFix) || (i.imagesAfter || []).length) return false;
      const p = prev[String(i.no)];        // ของเดิมก็ไม่มีรูปอยู่แล้ว = ไม่ใช่ของที่เพิ่งติ๊กรอบนี้
      if (p && p.ngFixed && !((p.imagesAfter || []).length)) return false;
      return true;
    }).map((i) => String(i.no));
    if (naPm.length) return res.status(400).json({
      needAfterShot: naPm,
      error: "ข้อที่ติ๊ก \"แก้เสร็จแล้ว\" ต้องแนบรูปหลังแก้ไขด้วย — ยังไม่มีรูป: ข้อ " + naPm.join(", "),
    });
  }
  let pmSavedId;
  if (idx >= 0) {
    const old = pmStore.records[idx];
    // รูปที่ถูกเอาออกตอนแก้ = ลบไฟล์ทิ้ง (เหมือนฝั่ง Daily)
    const keep = new Set(imagesOfItems(items));
    dropImages(CHECK_IMG_DIR, imagesOfItems(old.items).filter((f) => !keep.has(f)));
    pmStore.records[idx] = { ...old, items, note: (b.note || "").toString(),
      updated_by: who, updated_at: now };
    pmSavedId = old.id;
  } else {
    pmStore.records.push({
      id: ++pmStore.seq, machine, year, month, items, note: (b.note || "").toString(),
      created_by: who, created_at: now, updated_by: who, updated_at: now,
      approved_by: "", approved_at: "",
    });
    pmSavedId = pmStore.seq;
  }
  /* 2 พ.ย. 2026 หน้างาน: "ตารางใน Dashboard ยังไม่ real time ต้อง refresh ของ PM" — route นี้เดิมไม่ยิง SSE เลย จอคนอื่นจึงไม่รู้ */
  savePm([pmSavedId]); broadcast();
  res.json({ ok: true });
});

// Export PM รายปี (เครื่องเดียว) — ใช้ฟอร์มจริงของโรงงาน เฉพาะชีตของเครื่องนั้น
/* ===== เล่ม PM ที่ระบบสร้าง ให้หน้าตาเหมือนเล่ม PM ของโรงงาน — 16 ต.ค. 2026 =====
 * คู่กับ genDailyPlan ของใบ Daily: เอาชีตของเครื่องต้นแบบจากเล่ม PM จริง (keepOnlySheet) -> Excel สร้างแถวรายการใหม่
 * (xls_fill_excel.ps1 rebuild: ข้อรายเดือน = ก๊อป 2 แถว Date/Check by · รายสัปดาห์ = ก๊อป 8 แถว Week 1-4 ของต้นแบบ)
 * -> เติมผลด้วย buildPmBook ตัวเดิม (tplFile + แผนที่แถวใหม่) · ไม่มีต้นแบบ / ไม่มี Excel = buildGenPmBook เดิม
 * ต้นแบบ: ตัวเอง > กลุ่มเดียวกัน > พื้นที่เดียวกัน > เครื่องไหนก็ได้ในเล่ม AUTOMATION (ROBOT SOLDERING ไม่มีเล่ม PM ของตัวเอง)
 * ⚠ ใบทรงตาราง (layout "grid" ของ SIS) ไม่ใช้เป็นต้นแบบ — แถว Date/Check by ใช้ร่วมทั้งใบ ไม่ได้แยกรายข้อ */
function genPmProtos(map) {
  if (!map || map.layout === "grid" || !map.items || !map.monthCol || !map.apprRow) return null;
  const ents = Object.entries(map.items).map(([no, bl]) => {
    const b = [...bl].sort((x, y) => x.d - y.d);
    return { no, bl: b, d: b[0].d };
  }).sort((a, b) => a.d - b.d);
  if (!ents.length) return null;
  const hasVals = (no) => ((map.vals || {})[no] || []).length > 0;
  let mo = null, wk = null;
  ents.forEach((x, i) => {
    const span = (i + 1 < ents.length ? ents[i + 1].d : map.apprRow) - x.d;
    if (hasVals(x.no)) return;
    if (!mo && x.bl.length === 1 && x.bl[0].kind === "monthly" && !x.bl[0].sub && x.bl[0].b === x.d + 1 && span === 2) mo = { start: x.d, size: 2 };
    if (!wk && x.bl.length === 4 && span === 8 && x.bl.every((b, j) => b.kind === "week" + (j + 1) && b.d === x.d + 2 * j && b.b === b.d + 1)) wk = { start: x.d, size: 8 };
  });
  return mo ? { mo, wk, first: ents[0].d } : null;
}
function genPmPlan(machine) {
  const items = PM_CHECKLISTS[machine] || [];
  if (!items.length || process.platform !== "win32") return null;
  const grp = (c) => (MACHINES.find((x) => x.code === c) || PM_MACHINES.find((x) => x.code === c) || {}).group;
  const pool = Object.keys(PM_XLS_MAP);
  const order = [machine,
    ...pool.filter((c) => c !== machine && grp(c) && grp(c) === grp(machine)),
    ...pool.filter((c) => c !== machine && zoneOfMachine(c) === zoneOfMachine(machine)),
    ...pool.filter((c) => (PM_XLS_MAP[c].book || "AUTOMATION") === "AUTOMATION")];
  let ref = null, P = null;
  for (const c of order) { P = genPmProtos(PM_XLS_MAP[c]); if (P) { ref = c; break; } }
  if (!ref) return null;
  const map = PM_XLS_MAP[ref];
  const first = P.first, last = map.apprRow - 1;
  let r = first;
  const mitems = {}, out = [];
  items.forEach((it) => {
    const weekly = it.freq === "weekly" && !!P.wk;
    const src = weekly ? P.wk : P.mo;
    mitems[String(it.no)] = weekly
      ? [1, 2, 3, 4].map((w) => ({ kind: "week" + w, d: r + 2 * (w - 1), b: r + 2 * (w - 1) + 1 }))
      : [{ kind: "monthly", d: r, b: r + 1 }];
    // ช่องคร่อมแถวของเล่ม PM: ลำดับ | รายการ | วิธีการ · lastTall = ช่องความถี่ (รายสัปดาห์ไม่ส่ง = คง Week 1-4 ของฟอร์ม)
    out.push({ no: String(it.no), k: src.size, src: { start: src.start - 1, size: src.size },
      tall: [String(it.no), String(it.name || ""), String(it.method || "")], lastTall: weekly ? null : (it.freq === "weekly" ? "Weekly" : "Monthly"), imgs: guideFilesOf("pm", machine, it.no) });
    r += src.size;
  });
  const delta = (r - first) - (last - first + 1);
  return {
    ref, book: map.book || "AUTOMATION", sheet: map.sheet,
    map: { ...map, name: exportName(machine), items: mitems, vals: {}, apprRow: map.apprRow + delta },
    // แถว/คอลัมน์ของ ps1 เป็นแบบเริ่ม 0 · แผนที่ PM เริ่ม 1
    rebuild: { sheet: 0, first: first - 1, last: last - 1, proto: P.mo.start - 1, day1col: map.monthCol - 1, items: out,
      machineName: exportName(machine), keepText: 1, maxCol: map.monthCol + 11 - 1,
      // ยืมเล่มของพื้นที่อื่น = หัวใบ "PM CHECK LIST MACHINE AUTOMATION LINE" เปลี่ยนเป็นชื่อพื้นที่ของเครื่องนี้
      retitle: zoneOfMachine(ref) !== zoneOfMachine(machine)
        ? { from: zoneOfMachine(ref), to: String((zoneByCode(zoneOfMachine(machine)) || {}).name || zoneOfMachine(machine)).toUpperCase() }   // หัวใบพิมพ์รหัสพื้นที่ (AUTOMATION) ไม่ใช่ชื่อ (AUTOMATION 1)
        : null },
  };
}
async function buildGenPmFromForm(machine, year) {
  const plan = genPmPlan(machine);
  if (!plan || !fs.existsSync(PS_SCRIPT)) return null;
  const tpl = findTemplate(PM_TEMPLATE_DIRS, PM_BOOKS[plan.book]);
  if (!tpl) return null;
  const tag = `${machine}_${Date.now()}`;
  const t1 = path.join(os.tmpdir(), `pmgen_src_${tag}.xlsx`), t2 = path.join(os.tmpdir(), `pmgen_${tag}.xlsx`);
  const jobFile = path.join(os.tmpdir(), `pmgen_job_${tag}.json`);
  try {
    const zip = await JSZip.loadAsync(await fsp.readFile(tpl));
    await keepOnlySheet(zip, plan.sheet, await resolveSheetFiles(zip));
    await fsp.writeFile(t1, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 1 } }));
    await fsp.writeFile(jobFile, JSON.stringify({ template: t1, output: t2, writes: [], rebuild: [plan.rebuild] }));
    const ok = (await runExcelJob(jobFile, t2, "pm-gen " + machine)).ok;   // คิว Excel + ลองซ้ำ (21 ต.ค. 2026)
    if (!ok) return null;
    const book = await buildPmBook({ year: +year, machine, records: pmStore.records, checklists: { [machine]: PM_CHECKLISTS[machine] },
      tplFile: t2, maps: { [machine]: plan.map } });
    return { buffer: book.buffer, fname: `PM ${String(exportName(machine)).replace(/[\/:*?"<>|]/g, "")} ${+year + 543}.xlsx`, ref: plan.ref };
  } catch (e) {
    console.error("[pm-gen] สร้างเล่ม PM จากชีตต้นแบบไม่สำเร็จ:", machine, e.message);
    return null;
  } finally {
    [t1, t2, jobFile, t2 + ".pid"].forEach((f) => { try { fs.unlinkSync(f); } catch {} });
  }
}

app.get("/api/pm/export", async (req, res) => {
  try {
    const machine = req.query.machine;
    const year = +req.query.year || new Date().getFullYear();
    if (!machine || !PM_CHECKLISTS[machine]) return res.status(400).send("missing machine");
    if (genForm("pm", machine)) {
      // หน้าตาเล่ม PM โรงงาน (ชีตต้นแบบ · 16 ต.ค. 2026) — ไม่สำเร็จ = เล่ม ExcelJS เดิมข้างล่าง
      const fromForm = await buildGenPmFromForm(machine, year);
      if (fromForm) {
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="PM_${machine}_${year}.xlsx"; filename*=UTF-8''${encodeURIComponent(fromForm.fname)}`);
        return res.end(fromForm.buffer);
      }
    }
    if (genForm("pm", machine)) {   // รายการสร้าง/แก้จากหน้าเว็บ -> เล่มที่ระบบสร้าง (ฟอร์มโรงงานไม่มีแถวตรงกัน)
      const { wb, fname } = await buildGenPmBook(machine, year);
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="PM_${machine}_${year}.xlsx"; filename*=UTF-8''${encodeURIComponent(fname)}`);
      await wb.xlsx.write(res); return res.end();
    }
    const book = await makePmBook(year, machine);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="PM_${machine}_${year}.xlsx"; filename*=UTF-8''${encodeURIComponent(book.filename)}`);
    res.end(book.buffer);
  } catch (e) {
    res.status(500).send("export error: " + (e.message || e));
  }
});

/* ===== เล่ม PM รายปีที่ "ระบบสร้างเอง" จากรายการ PM (ExcelJS) — แยกจาก /api/pm/export-simple 25 ก.ย. 2026 =====
 * ใช้กับเครื่องที่ genForm("pm") (สร้าง/แก้จากหน้าเว็บ) ทั้งปุ่ม Export และ Auto-Export สิ้นเดือน
 * ช่องเดือน: ✓ ทำแล้ว · - ไม่ได้ทำ/ยกเว้น · n/4 รายสัปดาห์ทำบางสัปดาห์ · แถวล่าง = ผู้อนุมัติ */
async function buildGenPmBook(machine, year) {
    const mname = (MACHINES.find((m) => m.code === machine) || {}).name || machine;
    const items = PM_CHECKLISTS[machine] || [];
    const MO = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    const recOf = (mo) => pmStore.records.find((r) => r.machine === machine && r.year === year && r.month === mo);

    const ExcelJS = require("exceljs");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("PM " + year);
    ws.mergeCells(1, 1, 1, 16);
    ws.getCell(1, 1).value = "PM CHECK LIST (Preventive Maintenance)";
    ws.getCell(1, 1).font = { bold: true, size: 14 };
    ws.getCell(1, 1).alignment = { horizontal: "center" };
    ws.getCell(2, 1).value = "MACHINE:"; ws.getCell(2, 2).value = mname;
    ws.getCell(2, 1).font = { bold: true };
    ws.getCell(2, 9).value = "YEAR:"; ws.getCell(2, 10).value = year;
    ws.getCell(2, 9).font = { bold: true };
    const hr = 4;
    ws.getCell(hr, 1).value = "No.";
    ws.getCell(hr, 2).value = "รายการตรวจสอบและบำรุงรักษา";
    ws.getCell(hr, 3).value = "วิธีการ";
    ws.getCell(hr, 4).value = "ความถี่";
    MO.forEach((m, i) => { ws.getCell(hr, 5 + i).value = m; });
    for (let c = 1; c <= 16; c++) {
      const cell = ws.getCell(hr, c);
      cell.font = { bold: true }; cell.alignment = { horizontal: "center", wrapText: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
      cell.border = { top: {style:"thin"}, left: {style:"thin"}, bottom: {style:"thin"}, right: {style:"thin"} };
    }
    items.forEach((it, ri) => {
      const r = hr + 1 + ri;
      ws.getCell(r, 1).value = it.no;
      ws.getCell(r, 2).value = it.name;
      ws.getCell(r, 3).value = it.method || "";
      ws.getCell(r, 4).value = it.freq === "weekly" ? "รายสัปดาห์" : "รายเดือน";
      for (let mo = 1; mo <= 12; mo++) {
        const rec = recOf(mo);
        let mark = "";
        if (rec) {
          const found = (rec.items || []).find((x) => String(x.no) === String(it.no));
          if (found && found.skip) mark = "-";
          else if (found && found.done) mark = "✓";
          else if (found && Array.isArray(found.weeks) && found.weeks.some(Boolean))
            mark = found.weeks.every(Boolean) ? "✓" : `${found.weeks.filter(Boolean).length}/${found.weeks.length}`;
        }
        const cell = ws.getCell(r, 4 + mo);
        cell.value = mark; cell.alignment = { horizontal: "center" };
        if (mark) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCFCE7" } };
      }
      for (let c = 1; c <= 16; c++) {
        ws.getCell(r, c).border = { top: {style:"thin"}, left: {style:"thin"}, bottom: {style:"thin"}, right: {style:"thin"} };
        if (c >= 2 && c <= 3) ws.getCell(r, c).alignment = { wrapText: true, vertical: "top" };
      }
    });
    const ar = hr + 1 + items.length;
    ws.getCell(ar, 4).value = "อนุมัติโดย"; ws.getCell(ar, 4).font = { bold: true };
    for (let mo = 1; mo <= 12; mo++) {
      const rec = recOf(mo);
      ws.getCell(ar, 4 + mo).value = rec && rec.approved_by ? rec.approved_by : "";
      ws.getCell(ar, 4 + mo).alignment = { horizontal: "center" }; ws.getCell(ar, 4 + mo).font = { size: 9 };
    }
    ws.getColumn(1).width = 5; ws.getColumn(2).width = 32; ws.getColumn(3).width = 28; ws.getColumn(4).width = 12;
    for (let c = 5; c <= 16; c++) ws.getColumn(c).width = 6;
    const fname = `PM ${String(exportName(machine)).replace(/[\/:*?"<>|]/g, "")} ${year + 543}.xlsx`;
    return { wb, fname };
}

// Export PM รายปี (เครื่องเดียว) แบบตารางสรุปเรียบๆ — สำรองไว้ ถ้าไม่มีไฟล์ฟอร์ม
app.get("/api/pm/export-simple", async (req, res) => {
  try {
    const machine = req.query.machine;
    const year = +req.query.year || new Date().getFullYear();
    if (!machine || !PM_CHECKLISTS[machine]) return res.status(400).send("missing machine");
    const { wb } = await buildGenPmBook(machine, year);

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="PM_${machine}_${year}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (e) {
    res.status(500).send("export error: " + (e.message || e));
  }
});

/* ---------- ตรวจว่าแผนที่ฟอร์ม PM ยังตรงกับไฟล์จริงไหม ----------
 * ทำตอนเปิดเครื่อง 1 ครั้ง — ถ้าเปลี่ยนไฟล์ฟอร์มใหม่แล้วแถวเลื่อน จะได้รู้ทันที
 * ไม่ใช่ไปเจอตอนที่ Export ออกมาผิดช่องแล้ว */
let pmMapCheck = { state: "pending" };
async function runPmMapCheck() {
  try {
    // ตรวจทุกเล่มที่มี (AUTOMATION / SIS) — เล่มที่ยังไม่ได้วางไฟล์ไว้ก็แค่ข้าม
    for (const b of Object.keys(PM_BOOKS)) {
      if (b === "AUTOMATION") continue;                       // เล่มหลักตรวจต่อข้างล่าง
      const rb = await verifyPmMap(PM_TEMPLATE_DIRS, b);
      if (rb.ok) console.log(`[pm-form] ตรวจฟอร์ม PM ${b} ผ่าน (${rb.checked} จุด · ${rb.machines} เครื่อง · ${rb.template})`);
      else if (rb.error) console.warn(`[pm-form] ${b}: ${rb.error}`);
      else console.error(`[pm-form] ⚠ ฟอร์ม PM ${b} ไม่ตรง ${rb.problems.length} จุด`);
    }
    const r = await verifyPmMap(PM_TEMPLATE_DIRS);
    pmMapCheck = { state: r.ok ? "ok" : (r.error ? "no-template" : "mismatch"), at: new Date().toISOString(), ...r };
    if (r.ok) console.log(`[pm-form] ตรวจฟอร์ม PM ผ่าน (${r.checked} จุด · ${r.machines} เครื่อง · ${r.template})`);
    else if (r.error) console.warn(`[pm-form] ${r.error}`);
    else {
      console.error(`[pm-form] ⚠ ฟอร์ม PM ไม่ตรงกับที่ระบบรู้จัก ${r.problems.length} จุด — Export อาจลงผิดช่อง!`);
      r.problems.slice(0, 10).forEach((p) => console.error("   - " + p));
      if (r.problems.length > 10) console.error(`   …และอีก ${r.problems.length - 10} จุด`);
    }
  } catch (e) {
    pmMapCheck = { state: "error", error: e.message };
    console.error("[pm-form] ตรวจไม่สำเร็จ:", e.message);
  }
}
setTimeout(runPmMapCheck, 8 * 1000);

/* ===== ตรวจความพร้อมของแต่ละพื้นที่ (zone readiness) =====
 * เพิ่มพื้นที่ใหม่แล้วมักลืมต่อสายบางเส้น กว่าจะรู้ก็ตอนผู้ใช้เปิดเจอหน้าว่าง
 * ตัวนี้ไล่เช็คทุกเส้นตอนเปิดเซิร์ฟเวอร์ แล้วบอกตรง ๆ ว่าพื้นที่ไหนขาดอะไร
 * ดูซ้ำได้ที่ GET /api/zones/check  (รายการใน checklist เดียวกับ zones/README.md) */
let zoneCheck = { state: "pending" };
function runZoneCheck() {
  const out = [];
  for (const z of ZONES) {
    // เครื่องที่ซ่อนไว้ (hidden) ไม่นับ ไม่งั้นจะเตือน "ไม่มีรูปคู่มือ/ไม่มีฟอร์ม" ของเครื่องที่ตั้งใจไม่เช็คแล้วทุกครั้งที่บูต
    const mcs = MACHINES.filter((m) => m.zone === z.code && !m.hidden);
    const hid = MACHINES.filter((m) => m.zone === z.code && m.hidden).length;
    // เครื่องที่ซ่อนไว้ก็ไม่นับใน PM เหมือนกัน ตัวเลขจะได้ตรงกับ /api/zones ที่หน้าเว็บเห็น
    const pmCodes = Object.keys(PM_CHECKLISTS).filter((c) => zoneOfMachine(c) === z.code && !HIDDEN_MACHINES.has(c));
    const miss = [];

    /* พื้นที่ที่ใช้ระบบ fixture — ข้อมูลอยู่ที่ zones/<CODE>/fixtures.json ไม่ได้อยู่ใน MACHINES
     * (require ตรง ๆ ไม่ผ่าน fixtureApi เพราะโมดูลนั้นถูก require ทีหลังฟังก์ชันนี้) */
    const wantFx = (z.systems || []).includes("fixture");
    const fxN = !wantFx ? 0 : (() => {
      try { return require(`./zones/${z.code}/fixtures.json`).length; } catch { return 0; }
    })();
    if (wantFx && !fxN) miss.push(`ยังไม่มีข้อมูล fixture (รัน node zones/FIXTURE/extract.js ${z.code})`);

    // FIXTURE ไม่มีเครื่องใน MACHINES เลย จึงข้ามการตรวจชุดเครื่อง/ใบเช็ค/ฟอร์ม .xls ทั้งหมด
    // (พื้นที่อื่นที่มีทั้ง fixture และเครื่อง เช่น BOSCH ยังตรวจส่วนเครื่องตามปกติ)
    if (z.code === "FIXTURE") {
      out.push({ zone: z.code, machines: fxN, hidden: 0, pm: 0, problems: miss, fixture: true });
      continue;
    }
    if (!mcs.length) miss.push("ยังไม่มีเครื่องใน MACHINES");
    /* พื้นที่ที่มีเครื่องเยอะ (ICT มี 39 ตัว) ถ้าพ่นรหัสครบทุกตัวจะยาวจนอ่านไม่ไหว
     * และกลบคำเตือนข้ออื่นที่สำคัญกว่า — เกิน 6 ตัวให้ตัดเหลือ 6 แล้วบอกว่าเหลืออีกกี่ตัว */
    const some = (list) => list.length <= 6 ? list.join(",") : list.slice(0, 6).join(",") + ` …และอีก ${list.length - 6} ตัว`;
    const noCl = mcs.filter((m) => !(CHECKLISTS[m.code] || []).length).map((m) => m.code);
    if (noCl.length) miss.push("ไม่มีใบเช็ค Daily: " + some(noCl));

    const routing = (XLS_CFG && XLS_CFG._routing) || {};
    const noForm = mcs.filter((m) => !routing[m.code]).map((m) => m.code);
    if (noForm.length) miss.push("ไม่มีฟอร์ม .xls สำหรับ Export: " + some(noForm));

    const noImg = mcs.filter((m) => !((store.guides || {})[m.code] || []).length).map((m) => m.code);
    if (noImg.length) miss.push("ไม่มีรูปคู่มือ Daily: " + some(noImg));

    if (pmCodes.length) {
      const noPmImg = pmCodes.filter((c) => !((pmStore.guides || {})[c] || []).length);
      if (noPmImg.length) miss.push("ไม่มีรูปคู่มือ PM: " + some(noPmImg));
      const noPmMap = pmCodes.filter((c) => !PM_XLS_MAP[c]);
      if (noPmMap.length) miss.push("PM ไม่มีช่องในฟอร์ม (PM_XLS_MAP): " + some(noPmMap));
      const books = [...new Set(pmCodes.map((c) => (PM_XLS_MAP[c] || {}).book || "AUTOMATION"))];
      books.forEach((b) => { if (!PM_BOOKS[b]) miss.push(`PM อ้างเล่ม "${b}" ที่ไม่มีใน PM_BOOKS`); });
    } else if (mcs.length) miss.push("ยังไม่มี PM สักเครื่อง");

    /* พื้นที่ที่แยกกลุ่มไลน์ออกมาจากไฟล์ของพื้นที่อื่น (KOITO แยกจาก FCT — ดู ZONE_SPLIT)
     * ถ้า extract ใหม่แล้วกลุ่มไหนคาบสองพื้นที่ มันจะค้างอยู่ที่เจ้าของไฟล์เงียบ ๆ ต้องฟ้อง */
    if (allMachine.ZONE_SPLIT[z.code]) allMachine.SPLIT_WARN.forEach((w) => miss.push(w));

    if (!ZONE_SPARE_GROUPS[z.code]) miss.push("ไม่มีใน ZONE_SPARE_GROUPS (อะไหล่จะไม่รู้ว่าแบ่งไลน์ไหม)");
    if (!MAIL_EXPORT_BY_ZONE[z.code]) miss.push("ไม่มีใน MAIL_EXPORT_BY_ZONE (เมลจะไม่แนบไฟล์ของพื้นที่นี้)");
    if (!NET_EXPORT_BY_ZONE[z.code]) miss.push("ไม่มีใน NET_EXPORT_BY_ZONE (Auto-Export จะข้ามพื้นที่นี้)");
    if (!(z.systems || []).length) miss.push("ไม่มี systems (หน้าแรกของพื้นที่จะว่าง)");

    out.push({ zone: z.code, machines: mcs.length, hidden: hid, pm: pmCodes.length, problems: miss });
  }
  zoneCheck = { state: out.every((x) => !x.problems.length) ? "ok" : "warn", at: new Date().toISOString(), zones: out };
  out.forEach((x) => {
    const head = `[zone] ${x.zone} — ${x.machines} เครื่อง${x.hidden ? ` (ซ่อน ${x.hidden})` : ""} · PM ${x.pm} เครื่อง`;
    if (!x.problems.length) console.log(head + " · พร้อมใช้งาน");
    else { console.warn(head + ` · ยังขาด ${x.problems.length} อย่าง`); x.problems.forEach((p) => console.warn("   - " + p)); }
  });
}
setTimeout(runZoneCheck, 9 * 1000);
app.get("/api/zones/check", (req, res) => res.json(zoneCheck));
/* ===== ความพร้อมรายพื้นที่ สำหรับคน (17 พ.ย. 2026) — หน้าตั้งค่าระบบ → ความพร้อมพื้นที่ =====
 * หน้างาน: "จะเตรียมข้อมูลของแต่ละโซนเอาไว้" — zoneCheck ข้างบนตอบแค่ "ต่อสายในโค้ดครบไหม" (ดูได้แค่ใน log)
 * ตัวนี้เพิ่มฝั่งคนและการใช้จริง: มีหัวหน้าอนุมัติไหม · มีผู้รับเมลไหม · ตั้งรหัสเครื่อง/วาดป้าย QR ครบไหม ·
 * 30 วันล่าสุดใช้กี่ใบ เครื่องไหนไม่มีใครเช็ค รออนุมัติกี่ใบ · PM ยังเป็นรายการกลาง (PM_BASE) ไหม
 * ⚠ ส่งแค่จำนวน/ใช่-ไม่ใช่ — ไม่ส่งอีเมล รหัสเครื่อง หรือลิงก์ QR (ลิงก์ = กุญแจ) · ป้ายแปะจริงหรือยัง ระบบไม่รู้
 * อ่านอย่างเดียว ไม่เขียนอะไร · ผู้ดูแลระบบเท่านั้น */
app.get("/api/zones/ready", (req, res) => {
  const me = reqUser(req);
  if (!isAdmin(me)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const DAYS = 30;
  const loc = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const to = loc(new Date()), from = loc(new Date(Date.now() - (DAYS - 1) * 86400000));
  const zoneOf = new Map(MACHINES.map((m) => [m.code, m.zone]));
  const recs = recsBetween(from, to);
  const pmBase = JSON.stringify(allMachine.PM_BASE);
  const qrOk = new Set(qrFilesFor(me, "ALL").list.filter((m) => m.png).map((m) => m.code));
  const tech = new Map(((zoneCheck && zoneCheck.zones) || []).map((x) => [x.zone, x]));
  const people = store.users.filter((u) => !u.guest && u.approved && u.role !== "admin");
  const zones = ZONES.map((z) => {
    const t = tech.get(z.code) || { problems: [] };
    const mcs = MACHINES.filter((m) => m.zone === z.code && !m.hidden);
    const inZ = people.filter((u) => userZones(u).includes(z.code) || userZones(u).includes(ALL_ZONES));
    const lead = inZ.filter((u) => u.role === "leader");
    const zr = recs.filter((r) => zoneOf.get(r.machine) === z.code);
    const used = new Set(zr.map((r) => r.machine));
    const pmCodes = mcs.map((m) => m.code).filter((c) => (PM_CHECKLISTS[c] || []).length);
    return {
      code: z.code, name: z.name, icon: z.icon || "", systems: z.systems || [],
      fixture: !!t.fixture, fixtures: t.fixture ? t.machines : 0,
      machines: mcs.length, hidden: t.hidden || 0,
      members: inZ.filter((u) => u.role === "member").length,
      leaders: lead.filter((u) => !isSupervisor(u)).map((u) => signName(u)),
      sups: lead.filter((u) => isSupervisor(u)).map((u) => signName(u)),
      mail: !!mailToLeaders(z.code).to,
      passcode: mcs.filter((m) => store.passcodes[m.code]).length,
      qr: mcs.filter((m) => qrOk.has(m.code)).length,
      daily: zr.length, days: new Set(zr.map((r) => r.date)).size,
      usedMachines: used.size, unused: mcs.filter((m) => !used.has(m.code)).map((m) => m.code),
      pending: zr.filter((r) => !r.approved_by).length,
      last: zr.reduce((a, r) => (r.date > a ? r.date : a), ""),
      pm: pmCodes.length, pmGeneric: pmCodes.filter((c) => JSON.stringify(PM_CHECKLISTS[c]) === pmBase).length,
      problems: t.problems || [],
    };
  });
  res.json({ ok: true, from, to, days: DAYS, checkedAt: zoneCheck.at || null, zones });
});
/* สุขภาพเซิร์ฟเวอร์แบบย่อ — ไว้ตอบคำถาม "ทำไมไอคอนเป็นสีเหลือง"
 * worstLagMs = ช่วงที่ node ถูกบล็อกนานที่สุดตั้งแต่เปิดเครื่อง (ดู [slow] ใน server.out.log)
 * ไม่มีข้อมูลลับ จึงไม่กันสิทธิ์ · ตัวแปรอยู่ท้ายไฟล์ ตอน request เข้ามามันประกาศไปแล้ว */
/* รุ่นของโค้ด (git commit) — ให้เครื่องที่กด "ส่งอัปเดต" เช็คได้ว่าเครื่องจริงรับไปหรือยัง (14 ต.ค. 2026 · docs/git-update.md)
 * rev = ไฟล์บนดิสก์ตอนนี้ · bootRev = ตอนเปิดเซิร์ฟเวอร์ → ไม่เท่ากัน = ดึงโค้ดแล้วแต่ยังไม่ได้รีสตาร์ท
 * อ่านไฟล์ใน .git ตรงๆ ไม่เรียกโปรแกรม git · ไม่มี .git หรืออ่านไม่ได้ = "" */
function gitRev() {
  try {
    const g = path.join(__dirname, ".git");
    const h = fs.readFileSync(path.join(g, "HEAD"), "utf8").trim();
    if (!h.startsWith("ref:")) return h.slice(0, 40);
    const ref = h.slice(4).trim();
    try { return fs.readFileSync(path.join(g, ref), "utf8").trim().slice(0, 40); } catch {}
    const line = fs.readFileSync(path.join(g, "packed-refs"), "utf8").split(/\r?\n/).find((l) => l.endsWith(" " + ref));
    return line ? line.slice(0, 40) : "";
  } catch { return ""; }
}
const BOOT_REV = gitRev();
app.get("/api/health", (req, res) => res.json({
  ok: true, upSec: Math.round(process.uptime()),
  worstLagMs: _loopWorst, rssMB: Math.round(process.memoryUsage().rss / 1048576),
  rev: gitRev(), bootRev: BOOT_REV,
}));


app.get("/api/pm/form-check", (req, res) => res.json(pmMapCheck));
app.post("/api/pm/form-check", async (req, res) => { await runPmMapCheck(); res.json(pmMapCheck); });

// ---------- Export PM ทั้งเล่ม ลงฟอร์มจริงของโรงงาน (19 เครื่อง อยู่ในไฟล์เดียว) ----------
let pmBookBusy = false;   // template ใหญ่ (~75MB) — ทำทีละงาน กันกินแรมพร้อมกัน
/* codes = จำกัดเฉพาะเครื่องในลิสต์, book = เล่มฟอร์มของพื้นที่ไหน
 * (ตอนนี้มี 2 เล่ม: AUTOMATION กับ SIS — ดู PM_BOOKS ใน pm_book.js)
 * ไม่ส่งมาทั้งคู่ = เล่ม AUTOMATION ทุกเครื่อง เหมือนพฤติกรรมเดิม */
async function makePmBook(year, machine, codes, book) {
  if (pmBookBusy) throw new Error("กำลังสร้างไฟล์ PM อยู่ กรุณารอสักครู่แล้วลองใหม่");
  pmBookBusy = true;
  try {
    return await buildPmBook({
      year: +year, machine: machine || null, codes: codes || null, book: book || null,
      records: pmStore.records, checklists: PM_CHECKLISTS, templateDir: PM_TEMPLATE_DIRS,
    });
  } finally { pmBookBusy = false; }
}
// เครื่อง PM ของพื้นที่หนึ่ง ที่มีชีตอยู่ในฟอร์ม PM จริง
const pmCodesOfZone = (zone) =>
  Object.keys(PM_XLS_MAP).filter((c) => zoneOfMachine(c) === zone && !genForm("pm", c));   // genForm = ไปเล่มที่ระบบสร้างแทน
// พื้นที่นี้ใช้เล่มฟอร์มไหน (ดูจากเครื่องตัวแรกที่เจอ)
const pmBookOfZone = (zone) => {
  const c = pmCodesOfZone(zone)[0];
  return c ? (PM_XLS_MAP[c].book || "AUTOMATION") : null;
};
app.get("/api/pm/export-book", async (req, res) => {
  try {
    const year = +req.query.year || new Date().getFullYear();
    // ?zone= -> ได้เล่มของพื้นที่นั้น เฉพาะเครื่องของพื้นที่นั้น (ไม่ส่งมา = เล่ม AUTOMATION เหมือนเดิม)
    const z = String(req.query.zone || "").trim().toUpperCase();
    const zoneOk = z && z !== "ALL" && ZONES.some((x) => x.code === z);
    /* ⚠ พื้นที่ที่ยังไม่มีเครื่องอยู่ในฟอร์ม PM จริง (ICT/FCT/CUTTING — ยังไม่ได้ใบ PM จากโรงงาน)
     * ต้องตอบว่า "ยังไม่มี" ไม่ใช่ปล่อยให้ตกไปที่ makePmBook(year) แล้วได้ **เล่มของ AUTOMATION**
     * มาแทน (เจอ 9 ก.ย. 2026 ตอนวัดขนาดไฟล์: กดปุ่มในพื้นที่ ICT ได้เล่ม AUTOMATION 76 MB)
     * ฝั่ง Auto-Export กันไว้อยู่แล้วด้วย pmCodes.length ที่ runNetExport */
    if (zoneOk && !pmCodesOfZone(z).length)
      return res.status(400).send("พื้นที่นี้ยังไม่มีใบ PM ในฟอร์มจริง จึงยังทำเล่ม PM ให้ไม่ได้");
    const book = zoneOk
      ? await makePmBook(year, null, pmCodesOfZone(z), pmBookOfZone(z))
      : await makePmBook(year);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="PM_${year}.xlsx"; filename*=UTF-8''${encodeURIComponent(book.filename)}`);
    res.end(book.buffer);
  } catch (e) {
    res.status(500).send("export error: " + (e.message || e));
  }
});

/* ---------- สิ่งผิดปกติที่เจอตอนทำ PM ---------- */
// รายการที่ติดธงไว้ (ค่าเริ่มต้น = เฉพาะที่ยังไม่ได้แก้)
app.get("/api/pm/issues", (req, res) => {
  const year = +req.query.year || 0;
  const all = req.query.all === "1";
  const mName = (c) => (PM_MACHINES.find((m) => m.code === c) || {}).name || c;
  const out = [];
  pmStore.records.forEach((r) => {
    if (year && +r.year !== year) return;
    (r.items || []).forEach((it) => {
      if (!it.ng || (!all && it.ngFixed)) return;
      const def = (PM_CHECKLISTS[r.machine] || []).find((d) => String(d.no) === String(it.no)) || {};
      out.push({
        machine: r.machine, name: mName(r.machine), year: r.year, month: r.month,
        no: it.no, item: def.name || ("ข้อ " + it.no), note: it.ngNote || "",
        by: it.ngBy || "", at: it.ngAt || "", fixed: !!it.ngFixed,
        fixedBy: it.ngFixedBy || "", fixedAt: it.ngFixedAt || "",
      });
    });
  });
  out.sort((a, b) => (b.year - a.year) || (b.month - a.month) || a.name.localeCompare(b.name));
  res.json(out);
});
// ทำเครื่องหมายว่าแก้แล้ว / ยกเลิก
app.post("/api/pm/issue-fixed", (req, res) => {
  const u = reqUser(req);
  if (!canEdit(u)) return res.status(403).json({ error: "ผู้เยี่ยมชมดูได้อย่างเดียว" });
  const b = req.body || {};
  const rec = pmStore.records.find((r) => r.machine === b.machine && +r.year === +b.year && +r.month === +b.month);
  const it = rec && (rec.items || []).find((x) => String(x.no) === String(b.no));
  if (!it || !it.ng) return res.status(404).json({ error: "ไม่พบรายการนี้" });
  const who = (pubUser(u) && pubUser(u).displayName) || u.username || "-";
  it.ngFixed = b.fixed === false ? false : true;
  if (it.ngFixed) { it.ngFixedBy = who; it.ngFixedAt = new Date().toISOString(); }
  else { it.ngFixedBy = ""; it.ngFixedAt = ""; }
  savePm([rec.id]); broadcast();
  res.json({ ok: true, fixed: it.ngFixed });
});

// อนุมัติ PM ทีเดียวหลายรายการ (ตามปี/เดือน/เครื่องที่กรองอยู่) — หัวหน้าหรือแอดมิน
/* ---------- PM เดือนที่ไม่ได้ทำ: หัวหน้ากด Approve = ใส่ "-" ทุกข้อ (25 ก.ย. 2026) ----------
 * หัวหน้าขอ: *"ทำ PM ด้วย กด approve แล้วใส่ - ให้เดือนที่ไม่ได้ทำ"* — ท่าเดียวกับ Daily (makeDashRecord)
 * "ไม่ได้ทำ" = ไม่มีใบ PM ของเดือนนั้น หรือมีใบแต่ยังไม่ได้ติ๊กอะไรเลย
 * ⚠ ใส่ "-" เฉพาะข้อที่ **ต้องทำในเดือนนั้น** (งานรายปี/ข้อที่ฟอร์มถมสีไว้ข้ามไป) ไม่งั้น Excel ลง "-" ในช่องที่ฟอร์มปิดไว้
 * ⚠ เดือนนี้ไม่ใส่ให้ (ยังทำทัน) · เครื่องที่ยังไม่เคยมีใบ PM จริงเลย / ช่วงก่อนใบแรก ไม่ใส่ · เครื่องที่ซ่อนไม่ใส่ */
// งานหลักของข้อต้องทำเดือนนี้ไหม (รอบเดือนจากฟอร์มถมสี/หน้าแก้รายการ + งานรายปีล้วน)
const pmMainDue = (d, month) => !(Array.isArray(d.months) && d.months.length && !d.months.includes(+month))
  && !(d.yearly && d.yearly.only && +d.yearly.month !== +month);
// ข้อย่อยลำดับ i ต้องทำเดือนนี้ไหม — ตั้งรอบของตัวเองไว้ (subMonths) ใช้ของตัวเอง ไม่งั้นตามข้อหลัก (16 ต.ค. 2026)
function pmSubDue(d, i, month) {
  const m = d.subMonths && d.subMonths[i];
  return Array.isArray(m) && m.length ? m.includes(+month) : pmMainDue(d, month);
}
function pmCountedDefs(code, month) {
  return (PM_CHECKLISTS_PUB[code] || []).filter((d) =>
    pmMainDue(d, month) || (d.subs || []).some((_, i) => pmSubDue(d, i, month)));
}
// "-" เฉพาะส่วนที่ถึงรอบเดือนนี้ — ส่วนที่ไม่ถึงรอบเว้นว่าง (Excel ไม่ลง "-" ในช่องเดือนที่ไม่ต้องทำ)
function pmDashItem(code, d, month) {
  const main = pmMainDue(d, month);
  const o = { no: d.no, done: false, note: "", freq: d.freq === "weekly" ? "weekly" : "monthly", skip: main, images: [], date: "", by: "" };
  if (o.freq === "weekly") { o.weeks = [false, false, false, false]; o.wdates = ["", "", "", ""]; o.wby = ["", "", "", ""]; }
  const subs = (PM_SUBS[code] || {})[String(d.no)];
  if (subs && subs.length) o.subs = subs.map((_, i) => ({ done: false, skip: pmSubDue(d, i, month), date: "", by: "" }));
  return o;
}
const pmNothingDone = (r) => !(r.items || []).some((i) =>
  i.done || i.skip || i.ydone || (Array.isArray(i.weeks) && i.weeks.some(Boolean))
  || (Array.isArray(i.subs) && i.subs.some((x) => x && (x.done || x.skip))));
const pmMonthIdx = (y, m) => +y * 12 + (+m - 1);
function pmFillTargets(year, months, zone, machine) {
  const d = new Date(), curIdx = pmMonthIdx(d.getFullYear(), d.getMonth() + 1);
  const first = {};
  pmStore.records.forEach((r) => {
    if (pmNothingDone(r)) return;
    const i = pmMonthIdx(r.year, r.month);
    if (first[r.machine] === undefined || i < first[r.machine]) first[r.machine] = i;
  });
  const out = [];
  PM_MACHINES.filter((m) => !m.hidden && first[m.code] !== undefined
      && (zone === "ALL" || zoneOfMachine(m.code) === zone) && (machine === "ALL" || m.code === machine))
    .forEach((m) => months.forEach((mo) => {
      const i = pmMonthIdx(year, mo);
      if (i >= curIdx || i < first[m.code] || !pmCountedDefs(m.code, mo).length) return;
      const rec = pmStore.records.find((r) => r.machine === m.code && +r.year === year && +r.month === mo) || null;
      if (rec && !pmNothingDone(rec)) return;
      out.push({ code: m.code, month: mo, rec });
    }));
  return out;
}
function applyPmDash(code, year, month, rec, who, now) {
  const items = pmCountedDefs(code, month).map((d) => {
    const old = rec && (rec.items || []).find((x) => String(x.no) === String(d.no));
    const dash = pmDashItem(code, d, month);
    return old ? { ...old, skip: dash.skip, ...(dash.subs ? { subs: dash.subs } : {}) } : dash;
  });
  if (rec) {
    // ข้อที่ไม่ต้องทำเดือนนี้ในใบเดิม (ถ้ามี) เก็บไว้เหมือนเดิม
    (rec.items || []).forEach((x) => { if (!items.some((y) => String(y.no) === String(x.no))) items.push(x); });
    Object.assign(rec, { items, updated_by: who, updated_at: now, approved_by: who, approved_at: now, dashFill: { by: who, at: now } });
    return rec;
  }
  const nr = { id: ++pmStore.seq, machine: code, year, month, items, note: "",
    created_by: who, created_at: now, updated_by: who, updated_at: now,
    approved_by: who, approved_at: now, dashFill: { by: who, at: now } };
  pmStore.records.push(nr);
  return nr;
}
// ปุ่ม Approve − ที่คอลัมน์เดือนของตาราง PM รายเครื่อง
app.post("/api/pm/fill-dash", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
  const b = req.body || {};
  const code = String(b.machine || ""), year = +b.year, month = +b.month;
  if (!canApproveZone(u, zoneOfMachine(code))) return approveDeny(res, u, zoneOfMachine(code));
  if (!PM_CHECKLISTS[code] || !year || !(month >= 1 && month <= 12)) return res.status(400).json({ error: "ระบุเครื่อง/เดือนไม่ถูกต้อง" });
  const d = new Date();
  if (pmMonthIdx(year, month) > pmMonthIdx(d.getFullYear(), d.getMonth() + 1)) return res.status(400).json({ error: "เดือนนี้ยังมาไม่ถึง" });
  if (!pmCountedDefs(code, month).length) return res.status(400).json({ error: "เดือนนี้ไม่มีรายการ PM ที่ต้องทำ" });
  const rec = pmStore.records.find((r) => r.machine === code && +r.year === year && +r.month === month) || null;
  if (rec && !pmNothingDone(rec)) return res.status(409).json({ error: "เดือนนี้มีการทำ PM ไปแล้ว — กด Approve ปกติแทน" });
  const who = (pubUser(u) && pubUser(u).displayName) || u.username || "-";
  const r = applyPmDash(code, year, month, rec, who, new Date().toISOString());
  savePm([r.id]); broadcast();
  res.json({ ok: true, id: r.id });
});

app.post("/api/pm/approve-all", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
  const b = req.body || {};
  const year = +b.year || new Date().getFullYear();
  const month = b.month ? +b.month : 0;          // 0 = ทั้งปี
  const machine = (b.machine || "ALL").toString();
  // จำกัดเฉพาะโซนที่ผู้ใช้กำลังดูอยู่ — ไม่ส่งมา/ส่ง ALL = ทุกโซน (พฤติกรรมเดิม)
  const zone = (b.zone || "ALL").toString();
  const undo = !!b.undo;
  const who = (pubUser(u) && pubUser(u).displayName) || u.username || "-";
  const now = new Date().toISOString();
  const hits = pmStore.records.filter((r) =>
    +r.year === year && (!month || +r.month === month) && (machine === "ALL" || r.machine === machine)
    && (zone === "ALL" || zoneOfMachine(r.machine) === zone) && canEditZone(u, zoneOfMachine(r.machine))
    && (undo ? !!r.approved_by : !r.approved_by)
    && (undo || (r.items || []).some((i) => i.done || i.skip)));   // ยังไม่ได้ทำอะไรเลย ไม่ต้องอนุมัติ
  // เดือนที่ไม่ได้ทำ -> ใส่ "-" (preview = แค่นับให้หน้าเว็บโชว์ในกล่องยืนยัน)
  const fill = undo ? [] : pmFillTargets(year, month ? [month] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], zone, machine)
    .filter((t) => canEditZone(u, zoneOfMachine(t.code)));
  if (b.preview) return res.json({ ok: true, preview: true, changed: hits.length, fillCount: fill.length,
    fill: fill.map((t) => ({ machine: t.code, month: t.month })) });
  hits.forEach((r) => {
    r.approved_by = undo ? "" : who;
    r.approved_at = undo ? "" : now;
  });
  let filled = 0;
  if (b.fillMissing) fill.forEach((t) => { applyPmDash(t.code, year, t.month, t.rec, who, now); filled++; });
  if (filled) console.log(`[pm-approve-all] ใส่ "-" ให้เดือนที่ไม่ได้ทำ ${filled} ใบ (${zone} ${year}${month ? "-" + month : ""}) โดย ${who}`);
  if (hits.length || filled) { savePm(); broadcast(); }
  res.json({ ok: true, changed: hits.length, filled });
});

// Approve PM (leader/admin)
app.post("/api/pm/approve/:id", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
  const rec = pmStore.records.find((r) => r.id === +req.params.id);
  if (!rec) return res.status(404).json({ error: "ไม่พบข้อมูล" });
  if (!canApproveZone(u, zoneOfMachine(rec.machine))) return approveDeny(res, u, zoneOfMachine(rec.machine));
  const undo = !!req.body.undo;
  const who = (pubUser(u) && pubUser(u).displayName) || u.username || "-";
  rec.approved_by = undo ? "" : who;
  rec.approved_at = undo ? "" : new Date().toISOString();
  savePm([rec.id]); broadcast();
  res.json({ ok: true });
});



// ===================== Revision Log API =====================
app.get("/api/rev/config", (req, res) => res.json({
  machines: MACHINES.map((m) => ({ code: m.code, name: m.name, color: m.color, group: m.group, zone: m.zone, hidden: !!m.hidden })),
  zones: ZONES.map((z) => ({ code: z.code, name: z.name, color: z.color, icon: z.icon })),
  status: REV_STATUS,
}));

app.get("/api/rev/logs", (req, res) => {
  const { machine, from, to, status, q } = req.query;
  let list = revision.logs.slice();
  if (machine && machine !== "ALL") list = list.filter((x) => x.machine === machine);
  if (from) list = list.filter((x) => x.date >= from);
  if (to) list = list.filter((x) => x.date <= to);
  if (status && status !== "ALL") list = list.filter((x) => x.status === status);
  if (q) {
    const s = q.toString().toLowerCase();
    list = list.filter((x) => [x.revNo, x.program, x.module, x.issue, x.before, x.after,
      x.oldFile, x.newFile, x.fixedBy, x.testResult, x.remark]
      .some((v) => (v || "").toString().toLowerCase().includes(s)));
  }
  list.sort((a, b) => (a.date === b.date ? b.id - a.id : (a.date < b.date ? 1 : -1)));
  res.json(list);
});

app.post("/api/rev/logs", (req, res) => {
  const u = reqUser(req);
  if (!canEdit(u)) return res.status(403).json({ error: "ผู้เยี่ยมชมดูได้อย่างเดียว — เข้าสู่ระบบเป็นสมาชิกก่อน" });
  const b0 = req.body || {};
  /* เติมทับตอนแก้ใบเดิม — กติกาเดียวกับหน้า Shift (ดู keepOld) · รูป 3 ชุดไม่ส่งมา = ของเดิมอยู่ครบ */
  const oldR = b0.id ? revision.logs.find((x) => x.id === +b0.id) : null;
  const b = { ...b0 };
  ["date", "machine", "revNo", "program", "module", "issue", "before", "after", "oldFile", "oldLoc",
   "newFile", "newLoc", "fixedBy", "testResult", "status", "remark"].forEach((k) => { b[k] = keepOld(b0, oldR, k); });
  ["images", "imagesBefore", "imagesAfter"].forEach((k) => { if (b0[k] === undefined && oldR) b[k] = (oldR[k] || []).slice(); });
  if (!b.date) return res.status(400).json({ error: "ระบุวันที่ก่อน" });
  if (!MACHINES.some((m) => m.code === b.machine)) return res.status(400).json({ error: "เลือกเครื่องก่อน" });
  const now = new Date().toISOString();
  const rec = {
    id: b.id ? +b.id : ++revision.seq,
    date: (b.date || "").toString(),
    machine: (b.machine || "").toString(),
    revNo: (b.revNo || "").toString(),
    program: (b.program || "").toString(),
    module: (b.module || "").toString(),
    issue: (b.issue || "").toString(),
    before: (b.before || "").toString(),
    after: (b.after || "").toString(),
    oldFile: (b.oldFile || "").toString(),
    oldLoc: (b.oldLoc || "").toString(),
    newFile: (b.newFile || "").toString(),
    newLoc: (b.newLoc || "").toString(),
    fixedBy: (b.fixedBy || "").toString(),
    testResult: (b.testResult || "").toString(),
    status: REV_STATUS.includes(b.status) ? b.status : REV_STATUS[0],
    remark: (b.remark || "").toString(),
    images: saveImagesTo(REV_IMG_DIR, "rev", b.images),
    imagesBefore: saveImagesTo(REV_IMG_DIR, "revb", b.imagesBefore),
    imagesAfter: saveImagesTo(REV_IMG_DIR, "reva", b.imagesAfter),
  };
  if (b.id) {
    const i = revision.logs.findIndex((x) => x.id === +b.id);
    if (i < 0) return res.status(404).json({ error: "ไม่พบรายการ" });
    // ลบไฟล์รูปเก่าที่ถูกเอาออก (ทั้ง 3 ชุด)
    const keep = [...rec.images, ...rec.imagesBefore, ...rec.imagesAfter];
    const oldAll = [...(revision.logs[i].images || []), ...(revision.logs[i].imagesBefore || []), ...(revision.logs[i].imagesAfter || [])];
    oldAll.forEach((fn) => { if (!keep.includes(fn)) { try { fs.unlinkSync(path.join(REV_IMG_DIR, fn)); } catch {} } });
    rec.created_by = revision.logs[i].created_by; rec.created_at = revision.logs[i].created_at;
    rec.updated_by = u.username; rec.updated_at = now;
    revision.logs[i] = rec;
  } else {
    rec.created_by = u.username; rec.created_at = now;
    rec.updated_by = u.username; rec.updated_at = now;
    revision.logs.push(rec);
  }
  saveRevision();
  res.json({ ok: true, log: rec });
});

// เปลี่ยนสถานะเป็น Verified เร็วๆ (ไม่ต้องเปิดฟอร์ม)
app.post("/api/rev/verify/:id", (req, res) => {
  const u = reqUser(req);
  if (!canEdit(u)) return res.status(403).json({ error: "ผู้เยี่ยมชมทำไม่ได้" });
  const it = revision.logs.find((x) => x.id === +req.params.id);
  if (!it) return res.status(404).json({ error: "ไม่พบรายการ" });
  it.status = "Verified ผ่านแล้ว";
  it.updated_by = u.username; it.updated_at = new Date().toISOString();
  saveRevision();
  res.json({ ok: true, log: it });
});

app.delete("/api/rev/logs/:id", (req, res) => {
  const u = reqUser(req);
  if (!canEdit(u)) return res.status(403).json({ error: "ไม่มีสิทธิ์ลบ" });
  const target = revision.logs.find((x) => x.id === +req.params.id);
  if (target) {
    [...(target.images || []), ...(target.imagesBefore || []), ...(target.imagesAfter || [])]
      .forEach((fn) => { try { fs.unlinkSync(path.join(REV_IMG_DIR, fn)); } catch {} });
  }
  revision.logs = revision.logs.filter((x) => x.id !== +req.params.id);
  saveRevision(); res.json({ ok: true });
});

// เลข Rev. ถัดไปของเครื่องนั้น (นับเฉพาะเครื่องเดียวกัน)
app.get("/api/rev/next-no", (req, res) => {
  const machine = (req.query.machine || "").toString();
  const n = revision.logs.filter((x) => x.machine === machine).length + 1;
  res.json({ ok: true, revNo: "REV-" + String(n).padStart(3, "0") });
});

// สรุปภาพรวม
app.get("/api/rev/summary", (req, res) => {
  const { from, to } = req.query;
  let list = revision.logs.slice();
  if (from) list = list.filter((x) => x.date >= from);
  if (to) list = list.filter((x) => x.date <= to);
  const byStatus = {}; REV_STATUS.forEach((s) => byStatus[s] = 0);
  const byMachine = {};
  list.forEach((x) => {
    if (byStatus[x.status] !== undefined) byStatus[x.status]++;
    byMachine[x.machine] = (byMachine[x.machine] || 0) + 1;
  });
  const top = Object.entries(byMachine).sort((a, b) => b[1] - a[1]).slice(0, 10)
    .map(([code, count]) => ({ code, name: (MACHINES.find((m) => m.code === code) || {}).name || code, count }));
  res.json({ total: list.length, byStatus, topMachine: top,
    pending: list.filter((x) => x.status !== "Verified ผ่านแล้ว").length });
});

app.get("/revision", (req, res) => res.sendFile(path.join(__dirname, "public", "revision.html")));

// ---- Export Excel: 1 เครื่อง = 1 ชีท (เหมือนไฟล์ต้นฉบับ Revision_Log_By_Machine.xlsx) ----
const REV_HEADERS = ["No.", "วันที่ (Date)", "เลขที่ Rev.\n(Rev. No.)", "โปรแกรม/ระบบ\n(Program/System)",
  "ไฟล์/Module\nที่แก้ไข", "สาเหตุ/ปัญหาที่พบ\n(Issue / Reason)", "ก่อนแก้ไข\n(Before Fix)",
  "หลังแก้ไข\n(After Fix)", "Backup ไฟล์เดิม\nชื่อไฟล์ (Old Backup File Name)",
  "Backup ไฟล์เดิม\nเก็บไว้ที่ (Old Backup Location)", "ไฟล์ใหม่\nชื่อไฟล์ (New File Name)",
  "ไฟล์ใหม่\nเก็บไว้ที่ (New File Location)", "ผู้แก้ไข\n(Fixed by)", "ผลทดสอบ\n(Test Result)",
  "สถานะ\n(Status)", "หมายเหตุ\n(Remarks)"];
const REV_WIDTHS = [5, 12, 11, 18, 26, 26, 26, 26, 18, 30, 18, 30, 11, 18, 14, 16];

app.get("/api/rev/export", async (req, res) => {
  try {
    const { from, to } = req.query;
    let all = revision.logs.slice();
    if (from) all = all.filter((x) => x.date >= from);
    if (to) all = all.filter((x) => x.date <= to);
    const wb = new ExcelJS.Workbook();
    wb.creator = "Maintenance Tracker";

    MACHINES.forEach((mc) => {
      const ws = wb.addWorksheet(mc.name.replace(/[\\/*?:[\]]/g, "-").slice(0, 31));
      // หัวเรื่อง 2 บรรทัด (เหมือนต้นฉบับ)
      ws.mergeCells(1, 1, 1, 16);
      ws.getCell("A1").value = `แบบฟอร์มบันทึก Revision รายวัน — เครื่อง ${mc.name}`;
      ws.getCell("A1").font = { bold: true, size: 14 };
      ws.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
      ws.mergeCells(2, 1, 2, 16);
      ws.getCell("A2").value = "Daily Program Revision Log — Before / After Fix (for Recheck)";
      ws.getCell("A2").font = { size: 11, color: { argb: "FF666666" } };
      ws.getCell("A2").alignment = { horizontal: "center" };
      ws.getRow(1).height = 24; ws.getRow(2).height = 18;
      // หัวตาราง (แถว 4)
      const hr = ws.getRow(4);
      REV_HEADERS.forEach((h, i) => {
        const c = hr.getCell(i + 1);
        c.value = h;
        c.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2F5597" } };
        c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        c.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
      });
      hr.height = 42;
      REV_WIDTHS.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
      // ข้อมูลของเครื่องนี้
      const rows = all.filter((x) => x.machine === mc.code)
        .sort((a, b) => (a.date === b.date ? a.id - b.id : (a.date < b.date ? -1 : 1)));
      rows.forEach((r, i) => {
        const row = ws.getRow(5 + i);
        [i + 1, r.date, r.revNo, r.program, r.module, r.issue, r.before, r.after,
         r.oldFile, r.oldLoc, r.newFile, r.newLoc, r.fixedBy, r.testResult, r.status, r.remark]
          .forEach((v, j) => {
            const c = row.getCell(j + 1);
            c.value = v || "";
            c.alignment = { vertical: "top", wrapText: true };
            c.font = { size: 10 };
            c.border = { top: { style: "hair" }, left: { style: "hair" }, bottom: { style: "hair" }, right: { style: "hair" } };
          });
        // สีตามสถานะ
        const bg = r.status === "Verified ผ่านแล้ว" ? "FFE2EFDA"
                 : r.status === "แก้ไขแล้ว" ? "FFFFF2CC" : "FFFCE4E4";
        row.getCell(15).fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
      });
      ws.views = [{ state: "frozen", ySplit: 4 }];
      // dropdown สถานะ (เหมือนต้นฉบับ) เผื่อกรอกเพิ่มใน Excel
      for (let r = 5; r <= Math.max(29, 4 + rows.length + 10); r++) {
        ws.getCell(r, 15).dataValidation = {
          type: "list", allowBlank: true, formulae: [`"${REV_STATUS.join(",")}"`],
        };
      }
    });

    const buf = await wb.xlsx.writeBuffer();
    const fn = `Revision_Log_${from || "all"}_${to || "all"}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(fn)}"`);
    res.send(Buffer.from(buf));
  } catch (e) {
    console.error("[rev export]", e);
    res.status(500).json({ error: "สร้างไฟล์ไม่สำเร็จ: " + e.message });
  }
});

// ===================== Shift Change Meeting API =====================
// ค่าคงที่สำหรับ dropdown ในหน้าเว็บ
app.get("/api/shift/config", (req, res) => res.json({
  processes: SHIFT_PROCESS, shifts: SHIFTS, shiftTime: SHIFT_TIME,
  severity: SEVERITY, issueStatus: ISSUE_STATUS, handoverStatus: HANDOVER_STATUS,
  owners: shift.owners,
}));

// ---- Daily Issue Log ----
app.get("/api/shift/issues", (req, res) => {
  const { date, from, to, shift: sh, process: pr, status } = req.query;
  let list = shift.issues.slice();
  if (date) list = list.filter((x) => x.date === date);
  if (from) list = list.filter((x) => x.date >= from);
  if (to) list = list.filter((x) => x.date <= to);
  if (sh && sh !== "ALL") list = list.filter((x) => x.shift === sh);
  if (pr && pr !== "ALL") list = list.filter((x) => x.process === pr);
  // status=OPEN = ทุกอย่างที่ยังไม่ Resolved (หน้า "กะนี้" ใช้ดึงปัญหาที่ค้างมาจากกะก่อน ๆ)
  if (status === "OPEN") list = list.filter((x) => x.status !== "Resolved");
  else if (status && status !== "ALL") list = list.filter((x) => x.status === status);
  list.sort((a, b) => (a.date === b.date ? b.id - a.id : (a.date < b.date ? 1 : -1)));
  res.json(list);
});
/* ---- ประวัติอาการของเครื่อง/Process หนึ่ง (18 ก.ย. 2026) ----
 * หน้างานขอ: "มีการแสดงให้เลือกอาการย้อนหลังของเครื่องนั้นๆ" — ตอนแจ้งปัญหาใหม่ เลือกเครื่องแล้ว
 * ขึ้นอาการที่เคยเกิดกับเครื่องนั้นให้แตะใช้ได้เลย ไม่ต้องพิมพ์ซ้ำ + ดูได้ว่าครั้งก่อนแก้ยังไง
 * symptoms = อาการไม่ซ้ำ (เทียบแบบตัดช่องว่าง/ตัวพิมพ์) เรียงตามครั้งล่าสุด พร้อมจำนวนครั้ง
 * recent   = ใบล่าสุดของเครื่องนั้น 10 ใบ ไว้โชว์เป็นไทม์ไลน์ */
app.get("/api/shift/history", (req, res) => {
  const pr = String(req.query.process || "");
  const skip = +req.query.exclude || 0;
  const list = shift.issues.filter((x) => x.process === pr && x.id !== skip)
    .sort((a, b) => (a.date === b.date ? b.id - a.id : (a.date < b.date ? 1 : -1)));
  const key = (t) => String(t || "").replace(/\s+/g, " ").trim().toLowerCase();
  const seen = new Map();
  list.forEach((x) => {
    const k = key(x.detail);
    if (!k) return;
    const cur = seen.get(k);
    if (cur) { cur.count++; return; }
    seen.set(k, { text: String(x.detail).trim(), count: 1, last: x.date, lastStatus: x.status,
      fix: String(x.remark || "").trim(), severity: x.severity });
  });
  const hos = shift.handovers.filter((h) => h.topic === pr)
    .sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5)
    .map((h) => ({ id: h.id, date: h.date, shift: h.shift, action: h.action, status: h.status, owner: h.owner }));
  res.json({ process: pr, total: list.length, symptoms: [...seen.values()].slice(0, 12),
    recent: list.slice(0, 10).map((x) => ({ id: x.id, date: x.date, shift: x.shift, status: x.status,
      severity: x.severity, detail: x.detail, remark: x.remark, owner: x.owner, images: (x.images || []).length })),
    handovers: hos });
});
/* ⚠ แก้ใบเดิม = "เติมทับ" ไม่ใช่ "สร้างใหม่ทั้งใบ" (18 ก.ย. 2026 ตอนทำหน้า Shift ใหม่)
 * เดิมทุกช่องที่ body ไม่ได้ส่งมาจะกลายเป็น "" เงียบ ๆ — หน้าเว็บรุ่นไหนลืมส่งช่องไหน ข้อมูลช่องนั้นหาย
 * ตอนนี้ช่องที่ไม่มีใน body (undefined) ใช้ค่าเดิมของใบนั้น · ส่ง "" มา = ตั้งใจล้างจริง
 * images ก็เหมือนกัน: ไม่ส่งมา = รูปเดิมอยู่ครบ ไม่ถูกลบไฟล์ */
const keepOld = (b, old, k) => (b[k] === undefined && old ? old[k] : b[k]);
app.post("/api/shift/issues", (req, res) => {
  const u = reqUser(req);
  if (!canEdit(u)) return res.status(403).json({ error: "ผู้เยี่ยมชมดูได้อย่างเดียว — เข้าสู่ระบบเป็นสมาชิกก่อน" });
  const b0 = req.body || {};
  const old = b0.id ? shift.issues.find((x) => x.id === +b0.id) : null;
  const b = { ...b0 };
  ["date", "shift", "process", "detail", "owner", "severity", "status", "startTime", "resolvedTime",
   "startDay", "resolvedDay", "remark", "leader"].forEach((k) => { b[k] = keepOld(b0, old, k); });
  if (b0.images === undefined && old) b.images = (old.images || []).slice();
  if (!b.date || !b.shift) return res.status(400).json({ error: "ระบุวันที่และกะก่อน" });
  const now = new Date().toISOString();
  const rec = {
    id: b.id ? +b.id : ++shift.seq,
    date: (b.date || "").toString(),
    shift: SHIFTS.includes(b.shift) ? b.shift : SHIFTS[0],
    process: (b.process || "").toString(),
    detail: (b.detail || "").toString(),
    owner: (b.owner || "").toString(),
    severity: SEVERITY.includes(b.severity) ? b.severity : "Low",
    status: ISSUE_STATUS.includes(b.status) ? b.status : "Pending",
    startTime: (b.startTime || "").toString(),
    resolvedTime: (b.resolvedTime || "").toString(),
    startDay: (b.startDay || "").toString(),
    resolvedDay: (b.resolvedDay || "").toString(),
    remark: (b.remark || "").toString(),
    leader: (b.leader || "").toString(),
    images: saveShiftImages(b.images),
  };
  if (b.id) {
    const i = shift.issues.findIndex((x) => x.id === +b.id);
    if (i < 0) return res.status(404).json({ error: "ไม่พบรายการ" });
    // ลบไฟล์รูปเก่าที่ไม่ได้อยู่ในชุดใหม่แล้ว
    const oldImgs = shift.issues[i].images || [];
    oldImgs.forEach((fn) => {
      if (!rec.images.includes(fn)) { try { fs.unlinkSync(path.join(SHIFT_IMG_DIR, fn)); } catch {} }
    });
    rec.created_by = shift.issues[i].created_by; rec.created_at = shift.issues[i].created_at;
    rec.updated_by = u.username; rec.updated_at = now;
    shift.issues[i] = rec;
  } else {
    rec.created_by = u.username; rec.created_at = now;
    rec.updated_by = u.username; rec.updated_at = now;
    shift.issues.push(rec);
  }
  saveShift();
  res.json({ ok: true, issue: rec });
});
app.delete("/api/shift/issues/:id", (req, res) => {
  const u = reqUser(req);
  if (!canEdit(u)) return res.status(403).json({ error: "ไม่มีสิทธิ์ลบ" });
  const target = shift.issues.find((x) => x.id === +req.params.id);
  if (target && Array.isArray(target.images)) {
    target.images.forEach((fn) => { try { fs.unlinkSync(path.join(SHIFT_IMG_DIR, fn)); } catch {} });
  }
  shift.issues = shift.issues.filter((x) => x.id !== +req.params.id);
  saveShift(); res.json({ ok: true });
});

// ---- Shift Handover Note ----
app.get("/api/shift/handover", (req, res) => {
  const date = (req.query.date || "").toString();
  const list = date ? shift.handovers.filter((x) => x.date === date) : shift.handovers.slice();
  list.sort((a, b) => (a.date === b.date ? b.id - a.id : (a.date < b.date ? 1 : -1)));
  res.json(list);
});
app.post("/api/shift/handover", (req, res) => {
  const u = reqUser(req);
  if (!canEdit(u)) return res.status(403).json({ error: "ผู้เยี่ยมชมดูได้อย่างเดียว — เข้าสู่ระบบเป็นสมาชิกก่อน" });
  const b0 = req.body || {};
  const oldH = b0.id ? shift.handovers.find((x) => x.id === +b0.id) : null;
  const b = { ...b0 };
  // เติมทับ — กติกาเดียวกับ /api/shift/issues ข้างบน (ช่องลงชื่อ/หัวหน้ากะไม่หายตอนแก้หัวข้อ)
  ["date", "shift", "topic", "action", "photo", "status", "owner", "remark", "priority",
   "leaderA", "leaderC", "signLeaderA", "signTechA", "signLeaderC", "signTechC"].forEach((k) => { b[k] = keepOld(b0, oldH, k); });
  if (!b.date) return res.status(400).json({ error: "ระบุวันที่ก่อน" });
  const now = new Date().toISOString();
  const rec = {
    id: b.id ? +b.id : ++shift.seq,
    date: (b.date || "").toString(),
    shift: SHIFTS.includes(b.shift) ? b.shift : SHIFTS[0],
    topic: (b.topic || "").toString(),
    action: (b.action || "").toString(),
    photo: (b.photo || "").toString(),
    status: HANDOVER_STATUS.includes(b.status) ? b.status : "Pending",
    owner: (b.owner || "").toString(),
    remark: (b.remark || "").toString(),
    priority: SEVERITY.includes(b.priority) ? b.priority : "Low",
    leaderA: (b.leaderA || "").toString(),
    leaderC: (b.leaderC || "").toString(),
    signLeaderA: (b.signLeaderA || "").toString(),
    signTechA: (b.signTechA || "").toString(),
    signLeaderC: (b.signLeaderC || "").toString(),
    signTechC: (b.signTechC || "").toString(),
  };
  if (b.id) {
    const i = shift.handovers.findIndex((x) => x.id === +b.id);
    if (i < 0) return res.status(404).json({ error: "ไม่พบรายการ" });
    rec.created_by = shift.handovers[i].created_by; rec.created_at = shift.handovers[i].created_at;
    rec.updated_by = u.username; rec.updated_at = now;
    shift.handovers[i] = rec;
  } else {
    rec.created_by = u.username; rec.created_at = now;
    rec.updated_by = u.username; rec.updated_at = now;
    shift.handovers.push(rec);
  }
  saveShift();
  res.json({ ok: true, note: rec });
});
app.delete("/api/shift/handover/:id", (req, res) => {
  const u = reqUser(req);
  if (!canEdit(u)) return res.status(403).json({ error: "ไม่มีสิทธิ์ลบ" });
  shift.handovers = shift.handovers.filter((x) => x.id !== +req.params.id);
  saveShift(); res.json({ ok: true });
});

// ---- Process Owner Reference (admin แก้ได้) ----
app.post("/api/shift/owners", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const b = req.body || {};
  if (b.owners && typeof b.owners === "object") {
    const clean = {};
    Object.keys(b.owners).forEach((k) => { if (SHIFT_PROCESS.includes(k)) clean[k] = String(b.owners[k] || "").slice(0, 60); });
    shift.owners = clean; saveShift();
  }
  res.json({ ok: true, owners: shift.owners });
});

// ---- สรุปภาพรวม (dashboard) ----
app.get("/api/shift/summary", (req, res) => {
  const { from, to } = req.query;
  let list = shift.issues.slice();
  if (from) list = list.filter((x) => x.date >= from);
  if (to) list = list.filter((x) => x.date <= to);
  const byStatus = {}; ISSUE_STATUS.forEach((s) => byStatus[s] = 0);
  const bySeverity = {}; SEVERITY.forEach((s) => bySeverity[s] = 0);
  const byProcess = {};
  list.forEach((x) => {
    if (byStatus[x.status] !== undefined) byStatus[x.status]++;
    if (bySeverity[x.severity] !== undefined) bySeverity[x.severity]++;
    byProcess[x.process] = (byProcess[x.process] || 0) + 1;
  });
  const top = Object.entries(byProcess).sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([name, count]) => ({ name, count }));
  res.json({ total: list.length, byStatus, bySeverity, topProcess: top,
    open: list.filter((x) => x.status !== "Resolved").length });
});

app.get("/shift", (req, res) => res.sendFile(path.join(__dirname, "public", "shift.html")));

/* ---------- OEE Monitor API ---------- */
app.get("/oee", (req, res) => res.sendFile(path.join(__dirname, "public", "oee.html")));

// ── Machine OEE — จาก log เครื่อง (station_* ใน db/machine_logs.db ที่เว็บดูดเอง — machine_logs.js) ──────
app.get("/station", (req, res) => res.sendFile(path.join(__dirname, "public", "station.html")));
function stFilter(q) {
  return { date_from: q.from || "", date_to: q.to || "",
           station: q.station || "", group: q.group || "PROCESS",
           stopSec: +q.stop || 60 };
}
// Automation 1 (ICT/FCT) ไม่ได้อยู่ใน traceability.db — อ่าน log ดิบผ่าน auto1_logs.js แทน
// (V7 ดูดเฉพาะ Automation2/EOL/COMMU และ ict_records ไม่มีเวลาต่อชิ้น คำนวณ cycle ไม่ได้)
const isAuto1 = (q) => String(q.group || "").toUpperCase() === "AUTO1";
function auto1Path() { return (store.auto1Path || auto1.DEFAULT_BASE).toString().trim(); }
// เกณฑ์ "ถือว่าหยุด" ของ AUTO1 ต่างจากสายอื่นมาก (ICT เดินทีละถาด ~6 นาที)
// ถ้าหน้าเว็บไม่ได้ส่งค่ามาเจาะจง ปล่อยให้โมดูลเลือกจากจังหวะจริงของสถานีนั้น
/* ⚠ AUTO1 อ่านแคชอย่างเดียว (noScan) แล้วสั่งสแกน log ดิบ "เบื้องหลัง" ใน worker (25 ก.ย. 2026)
 * เดิมสแกนตรงนี้ใน thread หลัก ~15 วิ/สถานี/วัน (ICT list ไฟล์ข้ามเครือข่าย) = ทั้ง server ค้างทุกคนทุกหน้า
 * หน้าเว็บได้ oee.scanning=true -> ขึ้น "กำลังอ่าน log" แล้วถามใหม่เองจนสแกนครบ (station.html a1Poll)
 * route AUTO1 ทุกเส้นเรียก a1Filter — สั่งซ้ำไม่เป็นไร คิวใน auto1_logs.js กันสแกนวันเดียวกันซ้อน */
function a1Filter(q) {
  const f = stFilter(q);
  if (!q.stop) f.stopSec = 0;
  f.noScan = true;
  if (f.date_from && f.date_to) {
    auto1.refreshRangeAsync(db, auto1Path(), f.date_from, f.date_to)
      .then((did) => { if (did) broadcast(); }).catch(() => {});
  }
  return f;
}
app.get("/api/station/list", (req, res) => {
  try {
    if (isAuto1(req.query)) return res.json(auto1.list(db, auto1Path()));
    res.json(mlogs.stationList());
  } catch (e) { res.json({ ok: false, error: String(e.message || e) }); }
});
app.get("/api/station/oee", (req, res) => {
  try {
    if (isAuto1(req.query)) {
      const o = auto1.oee(db, auto1Path(), a1Filter(req.query));
      if (o && o.ok) o.scanning = auto1.pendingScan(db, req.query.from, req.query.to);   // ตัวเลขยังไม่ครบ รอสแกน
      return res.json(o);
    }
    res.json(mlogs.stationOee(null, stFilter(req.query)));
  } catch (e) { res.json({ ok: false, error: String(e.message || e) }); }
});
// ── สาเหตุการหยุด — เก็บใน data.db ของ maint เอง ─────────────────
// (traceability.db เป็นของ V7 เราอ่านอย่างเดียว เผื่อวันหลังเป็นสำเนา read-only)
if (USE_SQLITE && db) db.exec(`CREATE TABLE IF NOT EXISTS station_stop_reason (
  station   TEXT NOT NULL,
  machine   TEXT NOT NULL DEFAULT '',
  gap_start TEXT NOT NULL,
  reason    TEXT NOT NULL,
  note      TEXT DEFAULT '',
  by_user   TEXT DEFAULT '',
  at        TEXT DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (station, machine, gap_start))`);

// เดาสาเหตุให้ก่อน จากรูปแบบที่พอบอกได้ — คนแค่ยืนยัน/แก้
//   หยุดสั้นมาก      -> ติดขัดเล็กน้อย (ไม่ใช่เครื่องเสีย)
//   หยุดยาวผิดปกติ   -> น่าจะเครื่องเสีย
//   เวลาเดิมทุกวัน   -> น่าจะพักเบรก/หยุดตามแผน  (เช็คจากชั่วโมงที่ซ้ำ)
function guessReason(row, freqHours) {
  const min = row.seconds / 60;
  const hh = String(row.gap_start).slice(11, 13);
  // หยุดเวลาเดิมซ้ำหลายวัน (>=5 วันจาก 30 วันย้อนหลัง) -> น่าจะพักเบรก/หยุดตามแผน
  if (freqHours[hh] >= 5 && min >= 5) {
    return { code: "PLANSTOP", why: "หยุดช่วง " + hh + ":xx ซ้ำ " + freqHours[hh] + " วัน" };
  }
  // หยุดยาวผิดปกติ -> น่าจะเครื่องเสีย
  if (min >= 30) return { code: "BREAKDOWN", why: "หยุดยาว " + Math.round(min) + " นาที" };
  // นอกนั้นไม่เดา — เดาไปก็ไม่มีข้อมูลรองรับ ให้คนเลือกเองดีกว่า
  return { code: "", why: "" };
}

// นับว่าชั่วโมงไหนมีการหยุด "ซ้ำ ๆ หลายวัน" — ดูย้อนหลัง 30 วันเสมอ
// (ถ้าดูแค่ช่วงที่ผู้ใช้เลือก เลือกวันเดียวจะนับได้ 1 ตลอด ใช้เดาไม่ได้)
function stopHourFrequency(query) {
  try {
    const to = query.to || new Date().toISOString().slice(0, 10);
    const from = new Date(new Date(to + "T00:00:00Z").getTime() - 29 * 86400000)
      .toISOString().slice(0, 10);
    const wide = { date_from: from, date_to: to, station: "",
                   group: query.group || "PROCESS", stopSec: 300 };
    // AUTO1 อยู่คนละแหล่งข้อมูล ต้องถามโมดูลของมันเอง ไม่งั้นจะเดาสาเหตุจากสายผลิตผิดตัว
    // ใช้ noScan เพราะย้อนหลัง 30 วัน = สแกน log ดิบ 30 วัน (~30 วิ) ไม่คุ้มกับแค่ "เดาสาเหตุ"
    // เอาเท่าที่แคชไว้แล้วก็พอ ยิ่งใช้งานไปวันแคชยิ่งครบ การเดาก็ยิ่งแม่น
    const rows = (isAuto1(query)
      ? auto1.downtime(db, auto1Path(), { ...wide, stopSec: 0, noScan: true })
      : mlogs.stationDowntime(null, wide)) || [];
    const f = {};
    rows.forEach((r) => {
      const hh = String(r.gap_start).slice(11, 13);
      (f[hh] = f[hh] || new Set()).add(r.day);
    });
    const out = {};
    Object.keys(f).forEach((h) => { out[h] = f[h].size; });
    return out;
  } catch { return {}; }
}

app.get("/api/station/downtime", (req, res) => {
  try {
    const rows = (isAuto1(req.query)
      ? auto1.downtime(db, auto1Path(), a1Filter(req.query))
      : mlogs.stationDowntime(null, stFilter(req.query))) || [];
    // สาเหตุที่เคยระบุไว้
    const saved = {};
    try {
      db.prepare("SELECT station,machine,gap_start,reason,note,by_user FROM station_stop_reason")
        .all().forEach((r) => { saved[r.station + "|" + r.machine + "|" + r.gap_start] = r; });
    } catch (e) { logSwallow("อ่าน station_stop_reason ไม่ได้", e); }
    // ดูย้อนหลัง 30 วันว่าชั่วโมงไหนหยุดซ้ำ ๆ (ไม่ใช่แค่ช่วงที่เลือก)
    const freqHours = stopHourFrequency(req.query);

    const out = rows.map((r) => {
      const k = r.station + "|" + (r.machine || "") + "|" + r.gap_start;
      const sv = saved[k];
      const g = sv ? null : guessReason(r, freqHours);
      return { ...r,
        reason: sv ? sv.reason : "",
        note: sv ? sv.note : "",
        by_user: sv ? sv.by_user : "",
        guess: g && g.code ? g.code : "",
        guessWhy: g ? g.why : "" };
    });
    res.json({ ok: true, rows: out, reasons: oee.reasons });
  } catch (e) { res.json({ ok: false, error: String(e.message || e) }); }
});

// บันทึกสาเหตุ (ทีละรายการ หรือหลายรายการพร้อมกัน)
app.post("/api/station/reason", (req, res) => {
  const u = reqUser(req);
  if (!canEdit(u)) return res.status(403).json({ error: "ผู้เยี่ยมชมทำไม่ได้" });
  const items = Array.isArray(req.body && req.body.items) ? req.body.items
              : (req.body ? [req.body] : []);
  if (!items.length) return res.json({ ok: false, error: "ไม่มีข้อมูล" });
  const ins = db.prepare(`INSERT INTO station_stop_reason
      (station,machine,gap_start,reason,note,by_user,at)
      VALUES (?,?,?,?,?,?,datetime('now','localtime'))
      ON CONFLICT(station,machine,gap_start) DO UPDATE SET
        reason=excluded.reason, note=excluded.note,
        by_user=excluded.by_user, at=excluded.at`);
  const del = db.prepare("DELETE FROM station_stop_reason WHERE station=? AND machine=? AND gap_start=?");
  let n = 0;
  try {
    // ไม่ใช้ db.transaction() เพราะ node:sqlite ไม่มี API นี้ (มีแต่ better-sqlite3)
    db.exec("BEGIN");
    items.forEach((it) => {
      if (!it || !it.station || !it.gap_start) return;
      const mc = it.machine || "";
      if (!it.reason) { del.run(it.station, mc, it.gap_start); n++; return; }
      ins.run(it.station, mc, it.gap_start, it.reason, it.note || "",
              (u && (u.name || u.username)) || "");
      n++;
    });
    db.exec("COMMIT");
    res.json({ ok: true, saved: n });
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch {}
    res.json({ ok: false, error: String(e.message || e) });
  }
});

// สรุปเวลาหยุดตามสาเหตุ (สำหรับกราฟ Pareto)
app.get("/api/station/reason-summary", (req, res) => {
  try {
    // AUTO1 อ่านช่วงหยุดจาก log ดิบ ไม่ใช่ traceability.db — ถ้าลืมแยกตรงนี้
    // กราฟ Pareto ของ Automation 1 จะไปแสดงสาเหตุของ Automation2 แทน
    const rows = (isAuto1(req.query)
      ? auto1.downtime(db, auto1Path(), a1Filter(req.query))
      : mlogs.stationDowntime(null, stFilter(req.query))) || [];
    const saved = {};
    db.prepare("SELECT station,machine,gap_start,reason FROM station_stop_reason").all()
      .forEach((r) => { saved[r.station + "|" + r.machine + "|" + r.gap_start] = r.reason; });
    const agg = {};
    rows.forEach((r) => {
      const code = saved[r.station + "|" + (r.machine || "") + "|" + r.gap_start] || "__NONE__";
      const a = (agg[code] = agg[code] || { code, seconds: 0, count: 0 });
      a.seconds += r.seconds; a.count++;
    });
    const byCode = {};
    (oee.reasons || []).forEach((x) => { byCode[x.code] = x; });
    const out = Object.values(agg).map((a) => ({
      ...a,
      name: a.code === "__NONE__" ? "ยังไม่ระบุสาเหตุ" : ((byCode[a.code] || {}).name || a.code),
      color: a.code === "__NONE__" ? "#6E7681" : ((byCode[a.code] || {}).color || "#94a3b8"),
      planned: a.code === "__NONE__" ? false : !!(byCode[a.code] || {}).planned,
    })).sort((x, y) => y.seconds - x.seconds);
    res.json({ ok: true, rows: out });
  } catch (e) { res.json({ ok: false, error: String(e.message || e) }); }
});
/* ชิ้นงานต่อ 1 รอบวัสดุ — เช่น "กาว 1 ถังผลิตได้กี่ชิ้น"
 * หมุดคือช่วงหยุดที่ถูกติ๊กสาเหตุตาม ?reason= (เหตุผลที่ตั้งธง cycle ไว้)
 * 1 รอบ = ตั้งแต่ติ๊กครั้งหนึ่ง ไปจนถึงติ๊กครั้งถัดไป
 * รอบล่าสุดยังไม่จบ (ยังไม่มีหมุดปิด) -> ส่ง open:true ให้หน้าเว็บบอกว่า "กำลังใช้อยู่"
 * เครื่องไม่ได้บอกเองว่าเปลี่ยนกาวตอนไหน ตัวเลขจึงแม่นเท่าที่หน้างานติ๊กเท่านั้น */
app.get("/api/station/rounds", (req, res) => {
  try {
    const station = (req.query.station || "").toString().trim().toUpperCase();
    const machine = (req.query.machine || "").toString().trim();
    const reason = (req.query.reason || "").toString().trim().toUpperCase();
    if (!station || !reason) return res.json({ ok: false, error: "ต้องระบุสถานีและสาเหตุ" });
    const marks = db.prepare(`SELECT gap_start, note, by_user FROM station_stop_reason
        WHERE station = ? AND machine = ? AND reason = ? ORDER BY gap_start`)
      .all(station, machine, reason);
    if (marks.length < 1) return res.json({ ok: true, station, reason, rows: [], marks: 0 });

    const dbInfo = null;
    const rows = [];
    for (let i = 0; i < marks.length; i++) {
      const from = marks[i].gap_start;
      const open = i === marks.length - 1;
      // รอบที่ยังไม่จบ นับถึง "เดี๋ยวนี้"
      const to = open ? new Date().toISOString().slice(0, 19).replace("T", " ")
                      : marks[i + 1].gap_start;
      const pcs = mlogs.pcsBetween(dbInfo, station, machine, from, to);
      const hours = Math.max(0, (new Date(to.replace(" ", "T")) - new Date(from.replace(" ", "T"))) / 3600000);
      rows.push({ from, to, open, pcs, hours: +hours.toFixed(1),
                  pcsPerHour: hours ? +(pcs / hours).toFixed(1) : null,
                  note: marks[i].note || "", by: marks[i].by_user || "" });
    }
    // ค่าเฉลี่ยคิดเฉพาะรอบที่ "จบแล้ว" — รอบที่ยังใช้อยู่เอามาเฉลี่ยจะดึงค่าลง
    const done = rows.filter((r) => !r.open);
    const avg = done.length ? Math.round(done.reduce((a, r) => a + r.pcs, 0) / done.length) : null;
    res.json({ ok: true, station, machine, reason, rows: rows.reverse(),
               closed: done.length, avgPcs: avg });
  } catch (e) { res.json({ ok: false, error: String(e.message || e) }); }
});

app.get("/api/station/trend", (req, res) => {
  try {
    if (isAuto1(req.query)) return res.json({ ok: true, rows: auto1.trend(db, auto1Path(), a1Filter(req.query)) });
    res.json({ ok: true, rows: mlogs.stationTrend(null, stFilter(req.query)) });
  } catch (e) { res.json({ ok: false, error: String(e.message || e) }); }
});

// config: รายชื่อเครื่อง + เหตุผลหยุด
app.get("/api/oee/config", (req, res) => res.json({
  machines: MACHINES,
  reasons: oee.reasons,
}));

// จัดการเหตุผลหยุด (admin)
app.post("/api/oee/reasons", (req, res) => {
  const u = reqUser(req);
  if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const arr = Array.isArray(req.body.reasons) ? req.body.reasons : [];
  oee.reasons = arr.filter((r) => r && r.code && r.name).map((r) => ({
    code: String(r.code).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20),
    name: String(r.name).slice(0, 60),
    color: /^#[0-9a-fA-F]{6}$/.test(r.color) ? r.color : "#94a3b8",
    planned: !!r.planned,
    cycle: !!r.cycle,          // หมุดจบรอบวัสดุ — ถ้าไม่ส่งต่อ ธงจะหายตอนผู้ดูแลกดบันทึก
  }));
  saveOee();
  res.json({ ok: true, reasons: oee.reasons });
});

// ดึงรายการรอบผลิต (กรองตามเครื่อง/วันที่)
app.get("/api/oee/sessions", (req, res) => {
  const { machine, from, to } = req.query;
  let list = oee.sessions.slice();
  if (machine && machine !== "ALL") list = list.filter((s) => s.machine === machine);
  if (from) list = list.filter((s) => s.date >= from);
  if (to) list = list.filter((s) => s.date <= to);
  list.sort((a, b) => (a.date === b.date ? b.id - a.id : (a.date < b.date ? 1 : -1)));
  // แนบผลคำนวณ OEE ไปด้วย
  res.json(list.map((s) => ({ ...s, calc: computeOee(s) })));
});

// รอบผลิตเดียว + ผลคำนวณ
app.get("/api/oee/session/:id", (req, res) => {
  const s = oee.sessions.find((x) => x.id === +req.params.id);
  if (!s) return res.status(404).json({ error: "ไม่พบข้อมูล" });
  res.json({ ...s, calc: computeOee(s) });
});

// บันทึก/แก้ไขรอบผลิต
app.post("/api/oee/sessions", (req, res) => {
  const u = reqUser(req);
  if (!canEdit(u)) return res.status(403).json({ error: "ผู้เยี่ยมชมดูได้อย่างเดียว — เข้าสู่ระบบเป็นสมาชิกก่อน" });
  const b = req.body || {};
  const rec = {
    date: (b.date || "").toString(),
    machine: (b.machine || "").toString(),
    shift: (b.shift || "").toString(),
    customer: (b.customer || "").toString(),
    model: (b.model || "").toString(),
    materialCd: (b.materialCd || "").toString(),
    workOrder: (b.workOrder || "").toString(),
    plannedMinutes: +b.plannedMinutes || 0,
    calendarMinutes: +b.calendarMinutes || (24 * 60),
    cycleTime: +b.cycleTime || 0,
    pcsPerCycle: +b.pcsPerCycle || 1,
    totalPcs: +b.totalPcs || 0,
    defectPcs: +b.defectPcs || 0,
    downtimes: Array.isArray(b.downtimes) ? b.downtimes.map((d) => ({
      reason: (d.reason || "UNKNOWN").toString(),
      minutes: +d.minutes || 0,
      note: (d.note || "").toString(),
    })) : [],
    // ผลผลิตรายชั่วโมง [{hour:"08", pcs:70}] — ถ้าไม่กรอก ระบบกระจายเอง
    hourly: Array.isArray(b.hourly) ? b.hourly.map((h) => ({
      hour: (h.hour || "").toString(), pcs: +h.pcs || 0, model: (h.model || "").toString(),
    })) : [],
    // สถานะเครื่องปัจจุบัน (สำหรับปุ่มควบคุม): RUNNING/STOP/DOWN/WAITMAT/QUALITY/MAINT/NEWMODEL/NOLOAD
    status: (b.status || "RUNNING").toString(),
    // ข้อมูลเสริมด้านขวา
    solderId: (b.solderId || "").toString(),
    solderRemain: +b.solderRemain || 0,
    solderLifeHrs: +b.solderLifeHrs || 0,
    solderStart: (b.solderStart || "").toString(),
    topDefects: Array.isArray(b.topDefects) ? b.topDefects.map((d) => ({ name: (d.name||"").toString(), count: +d.count||0 })) : [],
    ngCount: +b.ngCount || 0,
    remark: (b.remark || "").toString(),
  };
  if (!rec.date || !rec.machine) return res.status(400).json({ error: "กรุณาระบุวันที่และเครื่องจักร" });
  if (b.id) {
    const i = oee.sessions.findIndex((x) => x.id === +b.id);
    if (i < 0) return res.status(404).json({ error: "ไม่พบข้อมูล" });
    rec.id = oee.sessions[i].id; rec.created_by = oee.sessions[i].created_by; rec.created_at = oee.sessions[i].created_at;
    rec.updated_by = u.username; rec.updated_at = new Date().toISOString();
    oee.sessions[i] = rec;
  } else {
    rec.id = ++oee.seq; rec.created_by = u.username; rec.created_at = new Date().toISOString();
    oee.sessions.push(rec);
  }
  saveOee();
  res.json({ ok: true, session: { ...rec, calc: computeOee(rec) } });
});

app.delete("/api/oee/sessions/:id", (req, res) => {
  const u = reqUser(req);
  if (!canEdit(u)) return res.status(403).json({ error: "ไม่มีสิทธิ์ลบ" });
  oee.sessions = oee.sessions.filter((x) => x.id !== +req.params.id);
  saveOee();
  res.json({ ok: true });
});

// ดึงข้อมูลผลิตจาก Traceability มาเติมในฟอร์ม OEE — ปิดแล้ว 14 ต.ค. 2026 (เว็บไม่อ่านฐานข้อมูล V7) · กรอกเองในฟอร์ม
const TRACE_OFF = "ปิดแล้ว — เว็บไม่อ่านฐานข้อมูลของ V7 (14 ต.ค. 2026) · กรอกตัวเลขในฟอร์มเอง";
// ตรวจจับ cycle time + ช่วงเครื่องหยุดอัตโนมัติ จากเวลาเทสใน Traceability
app.get("/api/oee/auto-detect", (req, res) => {
  res.json({ ok: false, machines: [], error: TRACE_OFF });
});
// รายชื่อเครื่องที่แยกได้ในวันนั้น
app.get("/api/oee/trace-machines", (req, res) => {
  res.json({ ok: false, machines: [], error: TRACE_OFF });
});
app.get("/api/oee/from-trace", (req, res) => {
  res.json({ ok: false, machines: [], error: TRACE_OFF });
});

// เปลี่ยนสถานะเครื่องเร็ว (ปุ่มควบคุม START/STOP/DOWN...)
app.post("/api/oee/status/:id", (req, res) => {
  const u = reqUser(req);
  if (!canEdit(u)) return res.status(403).json({ error: "ผู้เยี่ยมชมทำไม่ได้" });
  const s = oee.sessions.find((x) => x.id === +req.params.id);
  if (!s) return res.status(404).json({ error: "ไม่พบข้อมูล" });
  s.status = (req.body.status || "RUNNING").toString();
  s.updated_by = u.username; s.updated_at = new Date().toISOString();
  saveOee();
  res.json({ ok: true, status: s.status });
});

// สรุปภาพรวมของเครื่อง (เฉลี่ย OEE ในช่วง + รวม downtime)
app.get("/api/oee/summary", (req, res) => {
  const { machine, from, to } = req.query;
  let list = oee.sessions.slice();
  if (machine && machine !== "ALL") list = list.filter((s) => s.machine === machine);
  if (from) list = list.filter((s) => s.date >= from);
  if (to) list = list.filter((s) => s.date <= to);
  if (!list.length) return res.json({ count: 0, avg: null, downByReason: {}, totalPcs: 0, goodPcs: 0, defectPcs: 0 });
  const calcs = list.map(computeOee);
  const avgOf = (k) => Math.round((calcs.reduce((a, c) => a + c[k], 0) / calcs.length) * 100) / 100;
  const downByReason = {};
  calcs.forEach((c) => { Object.entries(c.downByReason).forEach(([r, m]) => { downByReason[r] = (downByReason[r] || 0) + m; }); });
  const totalPcs = list.reduce((a, s) => a + (+s.totalPcs || 0), 0);
  const defectPcs = list.reduce((a, s) => a + (+s.defectPcs || 0), 0);
  res.json({
    count: list.length,
    avg: { oee: avgOf("oee"), availability: avgOf("availability"), performance: avgOf("performance"), quality: avgOf("quality"), teep: avgOf("teep") },
    downByReason, totalPcs, goodPcs: totalPcs - defectPcs, defectPcs,
  });
});

// ===== Spare Part module (ย้ายไป spare.js แล้ว) =====
// การเรียก require("./spare.js") จริงอยู่ถัดลงไป (หลัง xlSheet/xlDate ถูกประกาศ
// เพราะ spare.js ต้องใช้สองตัวนี้ตอนลงทะเบียน route — ดู spareApi ด้านล่าง)


// ---------- Realtime: SSE + presence ----------
let clients = [];
let clientSeq = 0;
function presenceList() {
  const seen = new Map();
  for (const c of clients) {
    const key = c.name + "|" + c.ip;
    const prev = seen.get(key);
    if (!prev || c.lastSeen > prev.lastSeen) seen.set(key, { name: c.name, ip: c.ip, lastSeen: c.lastSeen });
  }
  // เติมข้อมูลโปรไฟล์ (emoji/ชื่อเล่น/status/role) จาก users
  return [...seen.values()].map((p) => {
    const u = store.users.find((x) => x.username.toLowerCase() === p.name.toLowerCase());
    return u ? { ...p, emoji: u.emoji || "", displayName: u.displayName || "", status: u.status || "", role: u.role } : p;
  }).sort((a, b) => b.lastSeen - a.lastSeen);
}
/* ป้ายเวอร์ชันของไฟล์หน้าเว็บ — คิดจากเวลาแก้ไข+ขนาดของไฟล์ใน public/
 * คิดครั้งเดียวตอนเปิดเซิร์ฟเวอร์ก็พอ เพราะไฟล์หน้าเว็บเปลี่ยนได้ต่อเมื่อรีสตาร์ตอยู่แล้ว
 * ส่งไปกับ SSE ตอนต่อติด ฝั่งหน้าเว็บเทียบเอง ถ้าไม่ตรง = ไฟล์ที่ค้างอยู่ในจอเป็นของเก่า */
const APP_VER = (() => {
  try {
    const dir = path.join(__dirname, "public");
    let n = 0;
    for (const f of fs.readdirSync(dir)) {
      if (!/\.(js|css|html)$/i.test(f) || /\.bak_/.test(f)) continue;
      const st = fs.statSync(path.join(dir, f));
      n = (n * 31 + st.mtimeMs + st.size) % 2147483647;
    }
    return String(n);
  } catch { return String(Date.now()); }
})();

/* รวบ event ฝั่ง server (4 ก.ย. 2026) — ตอนกะเปลี่ยน 80 คนกดบันทึกรัว ๆ ของเดิมยิงทีละครั้ง
 * = ~80 event ถึงทุกจอที่เปิดค้าง · หน้าเว็บมี debounce 1.2 วิ กันไว้ชั้นเดียว ซึ่งเป็นด่านเดียว
 * ตอนนี้รวบที่ต้นทางอีกชั้น: ยิงครั้งแรกทันที (คนกดคนแรกเห็นไว) แล้วยุบที่เหลือใน 500 ms
 * ⚠ ยุบได้เพราะ payload ไม่มีข้อมูล — เป็นแค่สัญญาณ "มีของใหม่ ไปโหลดเอง"
 *   ถ้าวันหน้าจะส่งข้อมูลจริงมากับ event ต้องเลิกยุบ
 * type ที่ไม่ใช่ "update" (presence ฯลฯ) ไม่ผ่านทางนี้ ยิงตรงเหมือนเดิม */
const BROADCAST_COALESCE_MS = 500;
let bcTimer = null, bcPending = false;
function broadcast(type) {
  const t = type || "update";
  if (t !== "update") return broadcastNow(t);
  if (bcTimer) { bcPending = true; return; }
  broadcastNow(t);
  bcTimer = setTimeout(() => {
    bcTimer = null;
    if (bcPending) { bcPending = false; broadcast(t); }
  }, BROADCAST_COALESCE_MS);
}
function broadcastNow(type) {
  const payload = `data: ${JSON.stringify({ type: type || "update", at: Date.now() })}\n\n`;
  clients.forEach((c) => { try { c.res.write(payload); } catch {} });
}
function broadcastPresence() {
  const payload = `data: ${JSON.stringify({ type: "presence", users: presenceList() })}\n\n`;
  clients.forEach((c) => { try { c.res.write(payload); } catch {} });
}
app.get("/api/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  const name = (req.query.name || "ไม่ระบุชื่อ").toString().slice(0, 40);
  const ip = (req.query.ip || "-").toString().slice(0, 40);
  const client = { id: ++clientSeq, res, name, ip, lastSeen: Date.now() };
  clients.push(client);
  res.write(`data: ${JSON.stringify({ type: "connected", ver: APP_VER })}\n\n`);
  broadcastPresence();
  const hb = setInterval(() => { client.lastSeen = Date.now(); try { res.write(`: ping\n\n`); } catch {} }, 25000);
  req.on("close", () => { clearInterval(hb); clients = clients.filter((c) => c.id !== client.id); broadcastPresence(); });
});
app.get("/api/presence", (req, res) => res.json(presenceList()));

// ---------- API ----------
app.get("/api/machines", (req, res) => res.json(MACHINES));

// รายชื่อโซน + จำนวนเครื่องในแต่ละโซน (ใช้ทั้งหน้าแรกและชั้นการ์ด ZONE ในหน้ารายการ)
app.get("/api/zones", (req, res) => res.json(ZONES.map((z) => {
  const daily = MACHINES.filter((m) => m.zone === z.code && !m.hidden);   // การ์ดหน้าแรกนับเฉพาะเครื่องที่ยังเช็คอยู่
  const pm = PM_MACHINES.filter((m) => m.zone === z.code && !m.hidden);
  return {
    code: z.code, name: z.name, nameTh: z.nameTh, color: z.color, icon: z.icon,
    flag: z.flag || z.icon,
    groups: z.groups, machineCount: daily.length, pmMachineCount: pm.length,
    systems: Array.isArray(z.systems) ? z.systems : null,   // null = ทุกระบบ
    soon: z.soon || [],   // ระบบที่กำลังออกแบบ — การ์ดหน้าแรกกดไม่ได้ (home.html soonCard)
    // อยู่ใต้กลุ่มไหนบนหน้าแรก (เช่น ALL MACHINE) — ไม่มี = เป็นพื้นที่ระดับบนสุดตามเดิม
    parent: z.parent || null,
    mirror: z.mirror || null,   // พื้นที่ที่ไลน์นี้ลอกแบบมา (AUTOMATION 2 ← AUTOMATION) — ช่องก๊อปรายการตอนสร้างเครื่องใช้
    homeHidden: !!z.homeHidden,           // ไม่มีการ์ดในชั้นเลือกพื้นที่ (FIXTURE · 26 พ.ย. 2026)
    homeLinks: z.homeLinks || null,       // การ์ดที่พาไประบบของพื้นที่อื่น (ICT/FCT/CUTTING → FIXTURE)
  };
})));

// ---------- Auth API ----------
// สมัครสมาชิก -> เริ่มเป็น guest (role=guest, approved=false) รออนุมัติ
app.post("/api/auth/register", (req, res) => {
  const b = req.body || {};
  const username = (b.username || "").toString().trim();
  const password = (b.password || "").toString();
  if (username.length < 2) return res.status(400).json({ error: "ชื่อผู้ใช้สั้นเกินไป (อย่างน้อย 2 ตัว)" });
  const pwBad = pwProblem(password);
  if (pwBad) return res.status(400).json({ error: pwBad });
  if (store.users.find((u) => u.username.toLowerCase() === username.toLowerCase()))
    return res.status(409).json({ error: "มีชื่อผู้ใช้นี้แล้ว" });
  /* ⚠ ชื่อจริง — บังคับตั้งแต่ตอนสมัคร (หน้างานทัก 11 ก.ย. 2026)
   * เดิมสมัครได้โดยไม่ต้องบอกชื่อเลย -> ใบเช็คขึ้นเป็นเลขพนักงาน ย้อนกลับไม่ถึงตัวคน
   * ถ้า username เป็นเลขพนักงานที่มีในทะเบียน (Name_List) ไม่ต้องกรอกก็ได้ ระบบรู้ชื่ออยู่แล้ว
   * นอกนั้น **ต้องกรอก** — จะได้ไม่มีทางเกิดบัญชีที่ไม่มีชื่ออีก
   * ⚠ กันที่นี่ ไม่ใช่แค่ที่หน้าเว็บ ไม่งั้นยิง API ตรง ๆ ก็สมัครแบบไม่มีชื่อได้อยู่ดี */
  const realName = (b.name || "").toString().trim().slice(0, 30);
  if (!realName && !empName(username))
    return res.status(400).json({ error: "กรุณาใส่ชื่อจริงด้วย — ชื่อนี้จะไปอยู่ในช่อง \"ผู้ตรวจ\" ของใบเช็ค" });
  // สมัครจากหน้าไหน = เป็นสมาชิกของพื้นที่นั้น (หน้าเว็บส่ง zone มาจาก ?zone= ใน URL)
  const zq = (b.zone || "").toString().trim().toUpperCase();
  const zone = zoneByCode(zq) ? zq : DEFAULT_ZONE;
  const u = { username, pass: hashPw(password), role: "guest", approved: false, zone,
              created_at: new Date().toISOString() };
  // ไม่ได้กรอก = เป็นเลขพนักงานที่มีในทะเบียนอยู่แล้ว ปล่อยให้ empName() ตอบไปตามเดิม
  if (realName) u.displayName = realName;
  /* สมัครฝ่ายผลิต (หน้า Setup ฝั่ง Production ส่ง dept:"PROD") — role คงเป็น guest · รอ SENIOR/LEADER ของพื้นที่อนุมัติ
   * เลขใน PROD_SEED (015560) ได้ยศทันที ไม่ต้องรอใคร — หน้างานสั่งให้เป็น SENIOR คนแรกของ Production */
  const seed = PROD_SEED[username];
  if (seed || String(b.dept || "").toUpperCase() === "PROD") {
    u.dept = "PROD"; u.prodRole = seed || "member";
    if (seed) { u.approved = true; console.log(`[users] ${username} สมัครเป็น Production ${seed.toUpperCase()} (PROD_SEED)`); }
  }
  store.users.push(u); save();
  res.json({ ok: true, zone, prod: isProd(u), approved: !!u.approved,
    message: isProd(u) ? (u.approved ? `สมัครแล้ว — เป็น Production ${u.prodRole.toUpperCase()} ของพื้นที่ ${zone} เข้าสู่ระบบได้เลย`
      : `สมัครแล้ว รอ SENIOR / LEADER ของ Production พื้นที่ ${zone} อนุมัติ`)
      : `สมัครแล้ว รอผู้ดูแลอนุมัติเป็นสมาชิกของพื้นที่ ${zone}` });
});

// เข้าสู่ระบบ
/* ตรวจ User + รหัสโดยไม่สร้าง session — ใบขอ Setup ถามทุกครั้งที่กดขอ (4 พ.ย. 2026) · ใช้ตัวหน่วงเดารหัสตัวเดียวกับหน้าเข้าสู่ระบบ */
async function verifyLogin(username, password, ip) {
  const name = String(username || "").trim();
  if (!name) return { status: 401, error: "ใส่ User และรหัสก่อน" };
  const key = loginKey(name, ip);
  const wait = loginBlockedFor(key);
  if (wait) return { status: 429, wait, error: `ใส่รหัสผิดมาหลายครั้ง ระบบพักไว้ก่อน — รออีก ${wait} วินาทีแล้วลองใหม่ได้เลย (บัญชีไม่ได้ถูกล็อก)` };
  const u = store.users.find((x) => x.username.toLowerCase() === name.toLowerCase());
  if (!u || !(await verifyPwAsync(String(password || ""), u.pass))) { loginFailed(key); return { status: 401, error: "User หรือรหัสไม่ถูกต้อง" }; }
  loginOK(key);
  return { user: u };
}
app.post("/api/auth/login", async (req, res) => {
  const b = req.body || {};
  const username = (b.username || "").toString().trim();
  // เดารหัสรัว ๆ -> หน่วงไว้ก่อน (ไม่ล็อกบัญชี ดูหมายเหตุที่ loginFails)
  const key = loginKey(username, req.ip);
  const wait = loginBlockedFor(key);
  /* ⚠ ข้อความต้องบอกด้วยว่า "ไม่ได้ล็อกบัญชี" — หน้างานเจอแล้วโทรมาว่า "รหัสถูกแล้ว
   * แต่เข้าไม่ได้" เพราะด่านนี้กันก่อนตรวจรหัส คนเลยนึกว่าบัญชีโดนล็อก (พบตอนจำลอง 4 ก.ย. 2026) */
  if (wait) return res.status(429).json({
    error: `ใส่รหัสผิดมาหลายครั้ง ระบบพักไว้ก่อน — รออีก ${wait} วินาทีแล้วลองใหม่ได้เลย `
      + `(บัญชีไม่ได้ถูกล็อก แม้จะใส่รหัสถูกก็ต้องรอให้ครบเวลาก่อน)`, wait });
  const u = store.users.find((x) => x.username.toLowerCase() === username.toLowerCase());
  /* ตรวจรหัสแบบ async — 80 คนกดเข้าพร้อมกันตอนต้นกะจะได้ไม่ต่อคิวกันทั้งเซิร์ฟเวอร์
   * ดู verifyPwAsync() · ความแข็งของรหัสเท่าเดิม */
  if (!u || !(await verifyPwAsync((b.password || "").toString(), u.pass))) {
    loginFailed(key);
    return res.status(401).json({ error: "ชื่อหรือรหัสไม่ถูกต้อง" });
  }
  loginOK(key);
  const token = newToken();
  store.sessions[token] = { username: u.username, created: Date.now(), lastSeen: Date.now() };
  saveSessions();                 // เข้าระบบเปลี่ยนแค่ sessions — ไม่ต้องเขียนทั้งฐาน
  res.json({ ok: true, token, user: pubUser(u) });
});

// เข้าแบบ Guest (ไม่ต้องสมัคร) -> role=guest ชั่วคราว
app.post("/api/auth/guest", (req, res) => {
  const token = newToken();
  const name = "Guest-" + Math.floor(Math.random() * 9000 + 1000);
  store.sessions[token] = { username: name, created: Date.now(), lastSeen: Date.now(), guest: true };
  // guest ไม่เก็บใน users (ชั่วคราว) -> สร้าง user เสมือน
  if (!store.users.find((u) => u.username === name))
    store.users.push({ username: name, pass: "", role: "guest", approved: false, guest: true, created_at: new Date().toISOString() });
  /* [] = ไม่มีใบเช็คเปลี่ยน (17 พ.ย. 2026 · todo ข้อ 44) — เดิม save() เต็มไล่ JSON.stringify ใบในแรมทุกใบ ทุกครั้งที่มีคนกด "เข้าแบบผู้เยี่ยมชม"
   * แตะ users + sessions จึงยังต้อง save() ไม่ใช่ saveSessions() (ตัวนั้นเขียนแค่ sessions) */
  save([]);
  res.json({ ok: true, token, user: { username: name, role: "guest", approved: false } });
});

// ดูข้อมูลตัวเอง (เช็ค token ยัง valid ไหม)
app.get("/api/auth/me", (req, res) => {
  const u = reqUser(req);
  if (!u) return res.status(401).json({ error: "หมดเวลา / ยังไม่ได้เข้าสู่ระบบ" });
  res.json({ user: pubUser(u) });
});

/* เปลี่ยนรหัสผ่านของตัวเอง - ต้องใส่รหัสเดิมด้วย (กันคนอื่นมานั่งที่เครื่องที่เปิดค้างไว้แล้วยึดบัญชี)
 * เปลี่ยนเสร็จ เตะเครื่องอื่นที่ค้าง login ด้วยบัญชีนี้ออกทั้งหมด เหลือเฉพาะเครื่องที่กำลังทำอยู่ */
app.post("/api/auth/change-password", (req, res) => {
  const token = (req.headers["x-auth-token"] || (req.body || {})._token || "").toString();
  const u = reqUser(req);
  if (!u) return res.status(401).json({ error: "ยังไม่ได้เข้าสู่ระบบ" });
  if (u.guest) return res.status(400).json({ error: "บัญชีผู้เยี่ยมชมไม่มีรหัสผ่าน" });
  const b = req.body || {};
  const cur = (b.current || "").toString();
  const next = (b.next || "").toString();
  // บัญชีที่ผู้ดูแลเพิ่งรีเซ็ตให้ ยังต้องใส่รหัสชั่วคราวที่ได้รับมาอยู่ดี
  if (!verifyPw(cur, u.pass)) return res.status(403).json({ error: "รหัสผ่านเดิมไม่ถูกต้อง" });
  const bad = pwProblem(next);
  if (bad) return res.status(400).json({ error: bad });
  if (cur === next) return res.status(400).json({ error: "รหัสใหม่ซ้ำกับรหัสเดิม" });
  u.pass = hashPw(next);
  u.mustChangePw = false;
  u.pwChangedAt = new Date().toISOString();
  const kicked = dropSessionsOf(u.username, token);
  save();
  console.log(`[auth] ${u.username} เปลี่ยนรหัสผ่านเอง (เตะเครื่องอื่นออก ${kicked})`);
  res.json({ ok: true, kicked });
});

/* ลืมรหัส: ระบบนี้ไม่ได้เก็บอีเมลรายคน จึงส่งลิงก์รีเซ็ตอัตโนมัติไม่ได้
 * ทางที่ใช้จริงคือให้ผู้ดูแลกดรีเซ็ตให้ แล้วบอกรหัสชั่วคราวกันหน้างาน
 * -> route นี้ไว้ให้หน้า login บอกว่า "ต้องไปหาใคร" (ไม่บอกอะไรที่เป็นความลับ) */
app.get("/api/auth/who-to-ask", (req, res) => {
  const admins = store.users.filter((u) => !u.guest && (u.role === "admin" || u.role === "leader"))
    .map((u) => ({ username: u.username, displayName: u.displayName || "", role: u.role, supervisor: isSupervisor(u) }));
  res.json({ admins });
});

app.post("/api/auth/logout", (req, res) => {
  const token = (req.headers["x-auth-token"] || "").toString();
  if (token) {
    const s = store.sessions[token];
    delete store.sessions[token];
    // ผู้เยี่ยมชม (guest) = บัญชีชั่วคราว ออกแล้วลบทิ้งเลย ไม่ให้ค้างใน db
    if (s && s.guest) store.users = store.users.filter((x) => !(x.username === s.username && x.guest));
    save();
  }
  res.json({ ok: true });
});

// ---------- จัดการผู้ใช้ (เฉพาะ Admin) ----------
// ล้างบัญชีผู้เยี่ยมชม (guest) ที่ไม่ได้ใช้งานแล้ว — เฉพาะผู้ดูแลระบบ
app.post("/api/users/clean-guests", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const removed = cleanupGuests();
  const left = store.users.filter((u) => u.guest).length;
  res.json({ ok: true, removed, left });
});

// ===== แก้ข้อมูลหลายรายการพร้อมกัน (เฉพาะผู้ดูแลระบบ) =====
// preview=true -> แค่ดูว่าจะโดนกี่รายการ ไม่แก้จริง
// ไม่รับ SQL จากผู้ใช้ — เลือกได้เฉพาะ action/scope ที่กำหนดไว้เท่านั้น (ปลอดภัย)
app.post("/api/records/bulk-edit", (req, res) => {
  const u = reqUser(req);
  if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const b = req.body || {};
  const preview = !!b.preview;
  const ACTIONS = ["operator", "note", "unapprove", "approve"];
  if (!ACTIONS.includes(b.action)) return res.status(400).json({ error: "คำสั่งไม่ถูกต้อง" });

  // ---- สร้างเงื่อนไขคัดเลือก (filter) ----
  let match = () => false;
  const scope = b.scope;
  if (scope === "month") {
    const y = +b.year, m = +b.month;
    if (!y || !m) return res.status(400).json({ error: "เลือกเดือน/ปีก่อน" });
    const pre = `${y}-${String(m).padStart(2, "0")}`;
    match = (r) => (r.date || "").startsWith(pre);
  } else if (scope === "range") {
    const f = (b.from || "").toString(), t = (b.to || "").toString();
    if (!f || !t) return res.status(400).json({ error: "เลือกช่วงวันที่ก่อน" });
    match = (r) => r.date >= f && r.date <= t;
  } else if (scope === "day") {
    const d = (b.day || "").toString();
    if (!d) return res.status(400).json({ error: "เลือกวันที่ก่อน" });
    match = (r) => r.date === d;
  } else if (scope === "operator") {
    const o = (b.oldOp || "").toString().trim();
    if (!o) return res.status(400).json({ error: "ใส่ชื่อผู้ตรวจเดิมก่อน" });
    match = (r) => (r.operator || "") === o;
  } else return res.status(400).json({ error: "ช่วงข้อมูลไม่ถูกต้อง" });

  // ใบเก่ากว่าช่วงร้อน (ดู "ใบ Daily ช่วงร้อน") — ดึงเข้าแรมก่อน ไม่งั้นโค้ดข้างล่างมองไม่เห็นใบเก่า
  if (scope === "month") warmRange(...monthRange(+b.year, +b.month - 1));
  else if (scope === "range") warmRange(String(b.from), String(b.to));
  else if (scope === "day") warmRange(String(b.day), String(b.day));
  else if (scope === "operator") warmRows(coldRows("json_extract(data,'$.operator') = ?", [String(b.oldOp || "").trim()]));

  // กรองเครื่อง (ถ้าเลือก)
  const mc = (b.machine || "ALL").toString();
  /* จำกัดพื้นที่ (30 ก.ย. 2026) — เดิม "ทุกเครื่อง" = ทุกเครื่องของทุกพื้นที่ กดอนุมัติ/เปลี่ยนชื่อจากหน้า SIS แล้วไปโดนใบของ FCT ด้วย
   * หน้าเว็บส่ง zone ของหน้าที่เปิดอยู่มาเสมอ · ไม่ส่ง/ALL = ทุกพื้นที่เหมือนเดิม (admin เท่านั้นอยู่แล้ว) */
  const bz = String(b.zone || "ALL");
  const matchAll = (r) => match(r) && (mc === "ALL" || r.machine === mc) && (bz === "ALL" || zoneOfMachine(r.machine) === bz);

  // ค่าใหม่ (เฉพาะ action ที่ต้องใช้)
  const val = (b.value == null ? "" : String(b.value)).slice(0, 200);
  if ((b.action === "operator" || b.action === "note") && !val.trim() && b.action === "operator")
    return res.status(400).json({ error: "ใส่ชื่อผู้ตรวจใหม่ก่อน" });

  const hits = store.records.filter(matchAll);
  const mName = (c) => (MACHINES.find((m) => m.code === c) || {}).name || c;

  // ---- ตัวอย่าง (แสดงสูงสุด 30 รายการ) ----
  const sample = hits.slice(0, 30).map((r) => {
    const before = b.action === "operator" ? (r.operator || "-")
      : b.action === "note" ? (r.note || "-")
      : (r.approved_by ? `อนุมัติโดย ${r.approved_by}` : "รออนุมัติ");
    const after = b.action === "operator" ? val
      : b.action === "note" ? val
      : b.action === "approve" ? `อนุมัติโดย ${signName(u)}` : "รออนุมัติ";
    return { date: r.date, machine: r.machine, name: mName(r.machine), before, after };
  });

  if (preview) return res.json({ ok: true, preview: true, count: hits.length, sample });

  // ---- แก้จริง ----
  const now = new Date().toISOString();
  hits.forEach((r) => {
    if (b.action === "operator") r.operator = val;
    else if (b.action === "note") r.note = val;
    else if (b.action === "unapprove") clearApprove(r);
    else if (b.action === "approve") stampApprove(r, u, now);
    r.updated_by = u.username; r.updated_at = now;
  });
  save(); broadcast();
  console.log(`[bulk-edit] ${u.username} แก้ ${hits.length} รายการ (${b.action})`);
  res.json({ ok: true, changed: hits.length });
});

// ---------- แก้ข้อมูล PM หลายรายการพร้อมกัน (แอดมิน) ----------
// 1 รายการ = 1 เครื่อง × 1 เดือน  ·  scope: month (เดือนเดียว) / year (ทั้งปี) / operator (ตามชื่อคนทำ)
app.post("/api/pm/bulk-edit", (req, res) => {
  const u = reqUser(req);
  if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const b = req.body || {};
  const preview = !!b.preview;
  const ACTIONS = ["operator", "note", "unapprove", "approve"];
  if (!ACTIONS.includes(b.action)) return res.status(400).json({ error: "คำสั่งไม่ถูกต้อง" });

  // ชื่อคนที่ทำ PM ทั้งหมดใน 1 record (ใช้ทั้งตอนค้นหาและตอนแสดงตัวอย่าง)
  const whoList = (r) => {
    const s = new Set();
    [r.created_by, r.updated_by].forEach((x) => { if (x) s.add(x); });
    (r.items || []).forEach((it) => {
      if (it.by) s.add(it.by);
      (Array.isArray(it.wby) ? it.wby : []).forEach((x) => { if (x) s.add(x); });
    });
    return [...s];
  };

  let match = () => false;
  const scope = b.scope;
  if (scope === "month") {
    const y = +b.year, m = +b.month;
    if (!y || !m) return res.status(400).json({ error: "เลือกเดือน/ปีก่อน" });
    match = (r) => +r.year === y && +r.month === m;
  } else if (scope === "year") {
    const y = +b.year;
    if (!y) return res.status(400).json({ error: "เลือกปีก่อน" });
    match = (r) => +r.year === y;
  } else if (scope === "operator") {
    const o = (b.oldOp || "").toString().trim();
    if (!o) return res.status(400).json({ error: "ใส่ชื่อคนทำเดิมก่อน" });
    match = (r) => whoList(r).includes(o);
  } else return res.status(400).json({ error: "ช่วงข้อมูลไม่ถูกต้อง" });

  const mc = (b.machine || "ALL").toString();
  /* จำกัดพื้นที่ (30 ก.ย. 2026) — เดิม "ทุกเครื่อง" = ทุกเครื่องของทุกพื้นที่ กดอนุมัติ/เปลี่ยนชื่อจากหน้า SIS แล้วไปโดนใบของ FCT ด้วย
   * หน้าเว็บส่ง zone ของหน้าที่เปิดอยู่มาเสมอ · ไม่ส่ง/ALL = ทุกพื้นที่เหมือนเดิม (admin เท่านั้นอยู่แล้ว) */
  const bz = String(b.zone || "ALL");
  const matchAll = (r) => match(r) && (mc === "ALL" || r.machine === mc) && (bz === "ALL" || zoneOfMachine(r.machine) === bz);

  const val = (b.value == null ? "" : String(b.value)).slice(0, 200);
  if (b.action === "operator" && !val.trim()) return res.status(400).json({ error: "ใส่ชื่อคนทำใหม่ก่อน" });

  const hits = pmStore.records.filter(matchAll);
  const mName = (c) => (MACHINES.find((m) => m.code === c) || {}).name || c;
  const TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

  const sample = hits.slice(0, 30).map((r) => {
    const before = b.action === "operator" ? (whoList(r).join(", ") || "-")
      : b.action === "note" ? (r.note || "-")
      : (r.approved_by ? `อนุมัติโดย ${r.approved_by}` : "รออนุมัติ");
    const after = b.action === "operator" || b.action === "note" ? val
      : b.action === "approve" ? `อนุมัติโดย ${signName(u)}` : "รออนุมัติ";
    return { label: `${TH[(+r.month || 1) - 1]} ${(+r.year || 0) + 543}`, machine: r.machine, name: mName(r.machine), before, after };
  });

  if (preview) return res.json({ ok: true, preview: true, count: hits.length, sample });

  const now = new Date().toISOString();
  hits.forEach((r) => {
    if (b.action === "operator") {
      // เปลี่ยนชื่อ "คนทำ PM" ทุกจุดที่จะไปโผล่ในฟอร์ม (ช่อง Check by)
      r.created_by = val; r.updated_by = val;
      (r.items || []).forEach((it) => {
        if (it.by) it.by = val;
        if (Array.isArray(it.wby)) it.wby = it.wby.map((x) => (x ? val : x));
      });
    } else if (b.action === "note") r.note = val;
    else if (b.action === "unapprove") { r.approved_by = ""; r.approved_at = ""; }
    else if (b.action === "approve") { r.approved_by = signName(u); r.approved_at = now; }
    r.edited_by = u.username; r.edited_at = now;   // ร่องรอยว่าแอดมินคนไหนแก้
  });
  savePm();
  console.log(`[pm bulk-edit] ${u.username} แก้ ${hits.length} รายการ (${b.action})`);
  res.json({ ok: true, changed: hits.length });
});

/* ===================== สำรองฐานข้อมูลอัตโนมัติ =====================
 * ก๊อป db/data.db วันละครั้ง -> db/backup/data_YYYY-MM-DD.db (รายวัน 14 ชุด + สิ้นเดือน 24 เดือน — 16 พ.ย. 2026 เดิม 30 วัน)
 * ถ้าตั้ง Network path ของ Auto-Export ไว้ ก็ก๊อปตามไปอีกชุด (เก็บ 7 ชุดล่าสุด)
 * ใช้ VACUUM INTO ของ SQLite = ได้ไฟล์ที่สมบูรณ์แม้มีคนใช้งานอยู่ */
const BACKUP_DIR = path.join(DB_DIR, "backup");
/* เก็บกี่ชุด — 16 พ.ย. 2026 เปลี่ยนจาก "รายวัน 30 ชุด" เป็น "รายวัน 14 ชุด + ชุดสุดท้ายของแต่ละเดือน 24 เดือน"
 * หน้างาน: "มองอนาคต 10 ปี" + "ข้อ 3 ถ้าดีทำ" — ใช้ครบทุกเครื่อง 10 ปี DB ~1.5 GB × 30 ชุด = 45 GB บนไดรฟ์ D
 * แบบใหม่ ≤ 38 ชุด แต่ย้อนได้ 2 ปี (เดิมย้อนได้แค่ 30 วัน) · Network ยังเก็บ 7 ชุดล่าสุดเท่าเดิม
 * ⚠ ลบเฉพาะชื่อ data_YYYY-MM-DD.db ทีละชื่อ — ไฟล์สำรองมือ (manual_* / pre_* / data_..._prexxx.db) ไม่แตะ */
const BACKUP_KEEP = 14, BACKUP_KEEP_MONTHS = 24, BACKUP_KEEP_NET = 7;
const BACKUP_RE = /^data_\d{4}-\d{2}-\d{2}\.db$/;
function backupKeepSet(files, keepDaily, keepMonths) {
  const newest = files.slice().sort().reverse();
  const keep = new Set(newest.slice(0, keepDaily));
  const months = new Set();
  for (const f of newest) {
    const ym = f.slice(5, 12);                   // data_YYYY-MM
    if (months.has(ym)) continue;
    if (months.size >= keepMonths) break;
    months.add(ym); keep.add(f);                 // ไฟล์ใหม่สุดของเดือนนั้น = ชุดสิ้นเดือน
  }
  return keep;
}
function cleanOldBackups(dir, keep, keepMonths) {
  try {
    const files = fs.readdirSync(dir).filter((f) => BACKUP_RE.test(f));
    const k = backupKeepSet(files, keep, keepMonths || 0);
    files.filter((f) => !k.has(f)).forEach((f) => { try { fs.unlinkSync(path.join(dir, f)); } catch {} });
  } catch {}
}
/* VACUUM INTO ใน worker thread (16 พ.ย. 2026) — เดิมทำบนเธรดหลัก เวลาที่ใช้โตตามขนาด DB
 * DB 1.5 GB (10 ปีใช้ครบ) = เว็บค้างทุกครั้งที่สำรอง · worker เปิดการเชื่อมต่อของตัวเอง (WAL อ่านพร้อมกันได้)
 * ไม่มี node:sqlite (ใช้ better-sqlite3 สำรอง) = ทำบนเธรดหลักแบบเดิม */
const { Worker: BackupWorker } = require("worker_threads");
function vacuumInto(dest) {
  const sqlDest = dest.replace(/\\/g, "/").replace(/'/g, "''");
  return new Promise((resolve, reject) => {
    const code = `const { workerData, parentPort } = require("worker_threads");
      let d; try { const { DatabaseSync } = require("node:sqlite"); d = new DatabaseSync(workerData.src);
        d.exec("PRAGMA busy_timeout=30000"); d.exec("VACUUM INTO '" + workerData.dest + "'"); parentPort.postMessage({ ok: true });
      } catch (e) { parentPort.postMessage({ ok: false, error: e.message, noDriver: /node:sqlite/.test(e.message) }); }
      finally { try { d && d.close(); } catch {} }`;
    let w;
    try { w = new BackupWorker(code, { eval: true, workerData: { src: DB_FILE, dest: sqlDest } }); }
    catch (e) { return reject(e); }
    w.once("message", (m) => {
      w.terminate();
      if (m.ok) return resolve();
      if (m.noDriver) { try { db.exec(`VACUUM INTO '${sqlDest}'`); return resolve(); } catch (e) { return reject(e); } }
      reject(new Error(m.error));
    });
    w.once("error", reject);
  });
}
let _backupRun = null;
function backupDb(manual) {
  if (_backupRun) return _backupRun;            // กำลังสำรองอยู่ = รอผลรอบเดียวกัน ไม่ซ้อน
  _backupRun = backupDbRun(manual).finally(() => { _backupRun = null; });
  return _backupRun;
}
async function backupDbRun(manual) {
  if (!USE_SQLITE) return { ok: false, error: "โหมดนี้ไม่ได้ใช้ SQLite" };
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const name = `data_${stamp}.db`;
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const dest = path.join(BACKUP_DIR, name);
    if (!manual && fs.existsSync(dest)) return { ok: true, skipped: true, file: name };  // วันนี้สำรองแล้ว
    // เขียนเป็น .part ก่อนแล้วค่อยเปลี่ยนชื่อ — สำรองค้างครึ่งทาง (ไฟดับ) จะไม่มีไฟล์ครึ่ง ๆ ชื่อเหมือนของดี
    const part = dest + ".part";
    try { fs.unlinkSync(part); } catch {}
    await vacuumInto(part);
    fs.renameSync(part, dest);
    cleanOldBackups(BACKUP_DIR, BACKUP_KEEP, BACKUP_KEEP_MONTHS);
    const size = fs.statSync(dest).size;
    // ก๊อปตามไป Network ด้วย (ถ้าตั้ง path ไว้) — ตัวก๊อปแยกเป็น syncNetBackups() ลองใหม่ได้เองทุกชั่วโมง
    const ns = await syncNetBackups();
    const net = ns.skipped ? "" : ns.ok ? (ns.copied.length ? path.join(ns.dir, name) : "") : "ไม่สำเร็จ: " + ns.error;
    // เขียนเฉพาะค่านี้ ไม่ต้อง save ทั้งฐาน (ฐานมีเป็นพันรายการ)
    store.dbBackupLast = new Date().toISOString();
    try { const j = JSON.stringify(store.dbBackupLast); db.prepare("INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)").run("dbBackupLast", j); _savedKv.set("dbBackupLast", j); } catch (e) { logSwallow("เขียน dbBackupLast ไม่ได้", e); }
    console.log(`[backup] ${name} (${(size / 1048576).toFixed(1)} MB)${net ? " -> " + net : ""}`);
    return { ok: true, file: name, size, net };
  } catch (e) {
    console.error("[backup] ล้มเหลว:", e.message);
    return { ok: false, error: e.message };
  }
}
/* ===== สำรองไป Network — ลองใหม่ + เติมวันที่ขาด + แจ้งเตือน (30 ก.ย. 2026) =====
 * เดิมก๊อปครั้งเดียวตอนสร้างไฟล์ของวันนั้น พลาด (share หลุด / mkdir UNKNOWN error) = วันนั้นไม่มีสำรองนอกเครื่องเลย
 * และไม่มีใครรู้ (เจอจริง: 27 + 28 ก.ย. 2026 ไม่ได้ขึ้น \\200.100.100.18)
 * ตอนนี้: ทุกชั่วโมงเทียบไฟล์ 7 วันล่าสุดใน db\backup กับบน share ตัวไหนไม่มี/ขนาดไม่ตรง = ก๊อปให้
 * พลาดติดกันเกิน 24 ชม. = เมลแจ้งผู้รับที่ตั้งไว้ (store.mail.to) วันละครั้ง + หน้า ตั้งค่า → สำรองข้อมูล ขึ้นแถบแดง */
/* ⚠ async ตั้งแต่ 16 พ.ย. 2026 — เดิม copyFileSync ขึ้น share บนเธรดหลัก DB 1.5 GB ผ่าน network = เว็บค้างเป็นนาที
 * ก๊อปเป็น .part แล้วค่อยเปลี่ยนชื่อ (ก๊อปค้างครึ่งทาง = ไม่มีไฟล์ครึ่ง ๆ ชื่อเหมือนของดีบน share) · กันรันซ้อนด้วย _netRun */
let _netRun = null;
function syncNetBackups() {
  if (_netRun) return _netRun;
  _netRun = syncNetBackupsRun().finally(() => { _netRun = null; });
  return _netRun;
}
async function syncNetBackupsRun() {
  const base = (store.netExportPath || "").toString().trim();
  if (!base) return { ok: true, skipped: true };
  if (process.env.CLOUD || process.platform !== "win32") {
    if (/^[\\\/]{2}/.test(base)) return { ok: true, skipped: true };
  }
  const nd = path.join(base, "_backup_db");
  const st = (store.dbBackupNet = store.dbBackupNet || {});
  const copied = [];
  try {
    await fs.promises.mkdir(nd, { recursive: true });
    const local = fs.readdirSync(BACKUP_DIR).filter((f) => BACKUP_RE.test(f)).sort().reverse().slice(0, BACKUP_KEEP_NET);
    for (const f of local) {
      const src = path.join(BACKUP_DIR, f), dst = path.join(nd, f);
      let same = false;
      try { same = (await fs.promises.stat(dst)).size === fs.statSync(src).size; } catch {}
      if (same) continue;
      await fs.promises.copyFile(src, dst + ".part");
      await fs.promises.rename(dst + ".part", dst);
      copied.push(f);
    }
    cleanOldBackups(nd, BACKUP_KEEP_NET);
    if (copied.length) console.log(`[backup] ก๊อปขึ้น network ${copied.length} ไฟล์: ${copied.join(", ")}`);
    if (st.failSince) console.log(`[backup] network กลับมาแล้ว (ล้มตั้งแต่ ${st.failSince})`);
    Object.assign(st, { okAt: new Date().toISOString(), failSince: "", error: "", fails: 0 });
    saveBackupNetState();
    return { ok: true, dir: nd, copied };
  } catch (e) {
    const now = new Date();
    if (!st.failSince) st.failSince = now.toISOString();
    st.error = e.message; st.fails = (st.fails || 0) + 1; st.failAt = now.toISOString();
    console.error(`[backup] ก๊อปขึ้น network ไม่สำเร็จ (ครั้งที่ ${st.fails}): ${e.message}`);
    // ล้มติดกันเกิน 24 ชม. → เมลแจ้งวันละครั้ง
    const day = now.toISOString().slice(0, 10);
    if (now - new Date(st.failSince) > 24 * 3600 * 1000 && st.mailedDay !== day) {
      st.mailedDay = day;
      notifyBackupFail(nd, st).catch((x) => console.error("[backup] ส่งเมลแจ้งไม่ได้:", x.message));
    }
    saveBackupNetState();
    return { ok: false, dir: nd, error: e.message, copied };
  }
}
function saveBackupNetState() {
  try { db.prepare("INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)").run("dbBackupNet", JSON.stringify(store.dbBackupNet || {})); } catch (e) { logSwallow("เขียน dbBackupNet ไม่ได้", e); }
}
async function notifyBackupFail(nd, st) {
  const cfg = store.mail || {};
  const t = mailTransporter();
  if (!t || !cfg.enabled || !cfg.to) return;
  const since = new Date(st.failSince).toLocaleString("th-TH");
  await t.sendMail({
    from: cfg.from || cfg.user, to: cfg.to,
    subject: "[แจ้งเตือน] สำรองฐานข้อมูลขึ้น Network ไม่สำเร็จ",
    html: mailShell({ icon: "⚠️", title: "สำรองฐานข้อมูลขึ้น Network ไม่สำเร็จ", color: "#dc2626",
      sub: `ล้มเหลวต่อเนื่องตั้งแต่ ${escHtml(since)} (${st.fails} ครั้ง)`,
      body: `<p>ปลายทาง: <b>${escHtml(nd)}</b><br>ข้อความ: ${escHtml(st.error || "")}</p>
             <p>ไฟล์สำรองยังอยู่ในเครื่อง server (db\\backup) ครบ — ระบบลองก๊อปใหม่ทุกชั่วโมงและเติมวันที่ขาดให้เองเมื่อ share กลับมา<br>
             ถ้าเกิน 2-3 วัน ให้ตรวจว่าเครื่อง server ยังเข้า share นี้ได้ (สิทธิ์ / รหัส / network)</p>` }),
  });
  console.log("[backup] ส่งเมลแจ้ง network backup ล้มเหลวแล้ว");
}
setTimeout(() => backupDb(false).catch(() => {}), 60 * 1000);              // หลังเปิดเครื่อง 1 นาที
setInterval(() => {                                                          // ทุกชั่วโมง: วันละไฟล์ + ลองก๊อปขึ้น network ซ้ำ
  backupDb(false).then((r) => { if (r && r.skipped) return syncNetBackups(); }).catch(() => {});
}, 60 * 60 * 1000);

/* ===== เฝ้าพื้นที่ดิสก์ (16 พ.ย. 2026 — มองอนาคต 10 ปี) =====
 * รูปใบเช็คเพิ่ม ~120 MB/เดือน (3 พื้นที่) · ใช้ครบ 380 เครื่อง 10 ปี รูป ~70 GB + ไฟล์สำรอง DB — ไดรฟ์ D เหลือ 108 GB (16 พ.ย. 2026)
 * ดิสก์เต็มเงียบ ๆ = บันทึกใบ/รูป/สำรองไม่ได้ทั้งโรงงาน → เช็คทุกชั่วโมง ว่างต่ำกว่า DISK_WARN_GB = log + เมลผู้รับกลางวันละครั้ง
 * + หน้า ตั้งค่า → สำรองข้อมูล โชว์พื้นที่ว่าง (แดงเมื่อต่ำ) · fs.statfsSync (Node 18.15+) ไม่บล็อกนาน */
const DISK_WARN_GB = 20;
const diskState = { freeGB: null, totalGB: null, at: "", low: false, mailedDay: "" };
function checkDisk() {
  try {
    const s = fs.statfsSync(__dirname);
    diskState.freeGB = +(s.bavail * s.bsize / 1073741824).toFixed(1);
    diskState.totalGB = +(s.blocks * s.bsize / 1073741824).toFixed(1);
    diskState.at = new Date().toISOString();
  } catch (e) { return; }
  diskState.low = diskState.freeGB < DISK_WARN_GB;
  if (!diskState.low) return;
  console.log(`[disk] ⚠ ดิสก์ที่เก็บเว็บเหลือว่าง ${diskState.freeGB} GB (เตือนเมื่อต่ำกว่า ${DISK_WARN_GB} GB)`);
  const day = diskState.at.slice(0, 10);
  if (diskState.mailedDay === day) return;
  diskState.mailedDay = day;
  const cfg = store.mail || {}, t = mailTransporter();
  if (!t || !cfg.enabled || !cfg.to) return;
  t.sendMail({
    from: cfg.from || cfg.user, to: cfg.to,
    subject: `[แจ้งเตือน] ดิสก์เครื่อง server เหลือว่าง ${diskState.freeGB} GB`,
    html: mailShell({ icon: "💾", title: "ดิสก์เครื่อง server ใกล้เต็ม", color: "#dc2626",
      sub: `เหลือว่าง ${diskState.freeGB} GB จาก ${diskState.totalGB} GB`,
      body: `<p>ถ้าดิสก์เต็ม จะบันทึกใบเช็ค/รูป และสำรองฐานข้อมูลไม่ได้</p>
             <p>ที่กินพื้นที่มากสุดคือรูปในใบเช็ค (check_images) และไฟล์สำรอง (db\\backup) — ย้ายรูปปีเก่าไปเก็บที่อื่น หรือเพิ่มดิสก์</p>` }),
  }).then(() => console.log("[disk] ส่งเมลแจ้งดิสก์ใกล้เต็มแล้ว")).catch((e) => console.log("[disk] ส่งเมลแจ้งไม่ได้: " + e.message));
}
setTimeout(checkDisk, 90 * 1000);
setInterval(checkDisk, 60 * 60 * 1000);

/* ===== watchdog ฆ่า node ที่ค้างแล้วเปิดใหม่ → log + เมลผู้รับกลาง (17 พ.ย. 2026 · todo ข้อ 5) =====
 * watchdog.ps1 เขียน hang_restart.txt (ASCII บรรทัดเดียว: เวลา · เงียบกี่นาที · CPU/RAM ของ node · RAM ว่าง) ก่อนสั่งฆ่า
 * server ตัวใหม่เจอไฟล์ = เพิ่งลุกขึ้นมาหลังค้าง → แจ้ง แล้วเปลี่ยนชื่อเป็น hang_restart.txt.sent (ไม่ส่งซ้ำ · เก็บครั้งล่าสุดไว้ดู)
 * ตอนค้างอยู่ส่งอะไรไม่ได้ (process เดียวกัน) — เมลนี้บอก "เกิดขึ้นแล้ว เว็บกลับมาแล้ว" ให้คนที่ไม่ได้อยู่หน้าเครื่องรู้ */
const HANG_FLAG = path.join(__dirname, "hang_restart.txt");
function reportHangRestart() {
  let info = "";
  try { info = fs.readFileSync(HANG_FLAG, "utf8").replace(/[^\x20-\x7e]/g, " ").trim().slice(0, 400); } catch { return; }
  try { fs.renameSync(HANG_FLAG, HANG_FLAG + ".sent"); } catch (e) { logSwallow("เปลี่ยนชื่อ hang_restart.txt ไม่ได้", e); return; }
  console.warn("[watchdog] ⚠ เว็บเพิ่งถูกรีสตาร์ทเพราะค้างไม่ตอบ — " + info);
  const cfg = store.mail || {}, t = mailTransporter();
  if (!t || !cfg.enabled || !cfg.to) return;
  t.sendMail({
    from: cfg.from || cfg.user, to: cfg.to,
    subject: "[แจ้งเตือน] เว็บ Daily Check ค้างไม่ตอบ — ระบบรีสตาร์ทให้เองแล้ว",
    html: mailShell({ icon: "🔄", title: "เว็บค้าง แล้วรีสตาร์ทเอง", color: "#d97706",
      sub: "เว็บกลับมาใช้งานได้แล้ว",
      body: `<p>เว็บไม่ตอบเกิน 30 นาที watchdog จึงปิดแล้วเปิดใหม่ให้เอง — ใบที่บันทึกไปแล้วไม่หาย</p>
             <p>รายละเอียด: <code>${xmlEsc(info)}</code></p>
             <p>ต้นเหตุที่เจอบ่อยคือเครื่อง server แรมไม่พอ — ดู server_watchdog.log และ docs/auto-restart.md</p>` }),
  }).then(() => console.log("[watchdog] ส่งเมลแจ้งรีสตาร์ทแล้ว")).catch((e) => console.log("[watchdog] ส่งเมลแจ้งไม่ได้: " + e.message));
}
setTimeout(reportHangRestart, 2 * 60 * 1000);

app.get("/api/backup/status", (req, res) => {
  let list = [];
  try {
    list = fs.readdirSync(BACKUP_DIR).filter((f) => /^data_.*\.db$/.test(f)).sort().reverse()
      .slice(0, 5).map((f) => ({ file: f, size: fs.statSync(path.join(BACKUP_DIR, f)).size }));
  } catch {}
  const u = reqUser(req);
  // เดิมเปิดให้ทุกคน (บอกที่อยู่โฟลเดอร์ในเครื่อง server) — เหลือเฉพาะผู้ดูแล (30 ก.ย. 2026)
  if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  if (!diskState.at) checkDisk();
  res.json({ last: store.dbBackupLast || "", dir: BACKUP_DIR, keep: BACKUP_KEEP, keepMonths: BACKUP_KEEP_MONTHS, list,
    disk: { freeGB: diskState.freeGB, totalGB: diskState.totalGB, low: diskState.low, warnGB: DISK_WARN_GB },
    net: (store.netExportPath || "").trim() ? { ...(store.dbBackupNet || {}), dir: path.join(store.netExportPath.trim(), "_backup_db") } : null });
});
app.post("/api/backup/now", async (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  try { res.json(await backupDb(true)); } catch (e) { res.json({ ok: false, error: e.message }); }
});

/* ===================== แก้รายการตรวจเช็คจากหน้าเว็บ =====================
 * รายการตั้งต้นอยู่ในโค้ด (CHECKLISTS / PM_CHECKLISTS) — ถ้าแอดมินแก้จากหน้าเว็บ
 * จะเก็บ "เฉพาะเครื่องที่แก้" ไว้ในฐานข้อมูล แล้วทับค่าตั้งต้นตอนเปิดเครื่อง
 * กด "คืนค่าเดิม" เมื่อไหร่ก็กลับไปใช้ของในโค้ด */
const BUILTIN_CHECKLISTS = JSON.parse(JSON.stringify(CHECKLISTS));
const BUILTIN_PM_CHECKLISTS = JSON.parse(JSON.stringify(PM_CHECKLISTS));
/* ใบตรวจเช็ค PROBE PIN ประจำวัน (F-EN-004) ต่อท้ายรายการ Daily ของเครื่องที่ใช้ Probe pin (probe_form.js · 16 ต.ค. 2026)
 * ตัดข้อ P เดิมทิ้งก่อนเสมอ แล้วติดใหม่ — รายการที่แก้จากหน้าเว็บ/คืนค่าเดิมจะไม่มีข้อ P ซ้อนสองชุด */
/* สร้างเครื่องจากเว็บโดยก๊อปรายการของเครื่องที่มีข้อ P เคยก๊อปข้อ P ติดมาเป็นข้อธรรมดา (ข้อ 10-15) แล้วระบบต่อข้อ P ให้ซ้ำอีกชุด
 * ใบ Daily ของเครื่องพวกนั้นเลยยาวเกิน สร้างแถวไม่ทัน 2 นาที ได้แต่ใบ Probe (4 พ.ย. 2026 WILLTECH 20-22) · ตัดออกเฉพาะเครื่องที่ยังไม่มีใบสักใบ */
const PROBE_COPY_RE = /^(หมายเลข Jig \/ Fixture|Fixture \/ Jig name|Model name|ตรวจสอบ Counter|ตรวจสอบจำนวนครั้งที่ใช้ Probe pin|ตรวจสอบ Probe pin)$/;
function stripCopiedProbe() {
  const fixed = [];
  ((store.checklistMeta || {}).custom || []).forEach((cm) => {
    const l = (store.checklistEdit || {})[cm.code];
    if (!Array.isArray(l) || !probeForm.formOf(cm) || machineEverUsed(cm.code)) return;
    const keep = l.filter((it) => !PROBE_COPY_RE.test(String(it.item || "").trim()));
    if (keep.length && keep.length !== l.length) { store.checklistEdit[cm.code] = keep; fixed.push(`${cm.code} ${l.length}→${keep.length}`); }
  });
  if (fixed.length) { save([]); console.log("[checklist] ตัดข้อ Probe ที่ก๊อปซ้ำของเครื่องใหม่: " + fixed.join(" · ")); }
}
function applyProbeItems() {
  Object.keys(CHECKLISTS).forEach((code) => {
    const base = (CHECKLISTS[code] || []).filter((it) => !probeForm.isProbeNo(it.no));
    const add = probeForm.items(MACHINES.find((x) => x.code === code), base, (store.probeEdit || {})[code]);   // ที่แก้จากเว็บ (24 พ.ย. 2026)
    CHECKLISTS[code] = add.length ? base.concat(add) : base;
  });
}
function applyChecklistOverrides() {
  const dv = store.checklistEdit || {};
  Object.keys(BUILTIN_CHECKLISTS).forEach((c) => { CHECKLISTS[c] = JSON.parse(JSON.stringify(BUILTIN_CHECKLISTS[c])); });
  Object.entries(dv).forEach(([c, list]) => { if (Array.isArray(list) && list.length) CHECKLISTS[c] = list; });
  applyDualItems();   // ข้อ O/X + กรอกค่า (SIS Probe pin) — ต้องติดใหม่หลังทุกครั้งที่รายการเปลี่ยน
  stripCopiedProbe();
  applyProbeItems();  // ใบ Probe pin F-EN-004 ต่อท้าย (probe_form.js) — ติดใหม่ทุกครั้ง ไม่เก็บลงข้อมูล
  const pv = (pmStore.checklistEdit) || {};
  Object.keys(BUILTIN_PM_CHECKLISTS).forEach((c) => { PM_CHECKLISTS[c] = JSON.parse(JSON.stringify(BUILTIN_PM_CHECKLISTS[c])); });
  Object.entries(pv).forEach(([c, list]) => { if (Array.isArray(list) && list.length) PM_CHECKLISTS[c] = list; });
  rebuildPmPublic();
}
// สร้าง PM_CHECKLISTS_PUB ใหม่ (แนบช่องกรอกค่า/งานรายปี/ข้อย่อย ตามฟอร์ม)
function rebuildPmPublic() {
  Object.keys(PM_CHECKLISTS_PUB).forEach((k) => delete PM_CHECKLISTS_PUB[k]);
  Object.entries(PM_CHECKLISTS).forEach(([code, list]) => {
    PM_CHECKLISTS_PUB[code] = list.map((it) => {
      const slots = (PM_VAL_SLOTS[code] || {})[String(it.no)];
      const yr = (PM_YEARLY[code] || {})[String(it.no)];
      const subs = (PM_SUBS[code] || {})[String(it.no)];
      const out = { ...it };
      if (slots && slots.length) out.vals = slots;
      if (yr) out.yearly = yr;
      if (subs && subs.length) out.subs = subs;
      // ฟอร์มถมสีทึบเดือนอื่นไว้ = ข้อนี้เช็คเฉพาะเดือนพวกนี้ (เช่น AOI UV ข้อ 6 = มิ.ย./ธ.ค.)
      // รอบที่หัวหน้าตั้งเองในหน้าแก้รายการ (it.months) ชนะฟอร์ม · ครบ 12 เดือน = ทุกเดือน
      const mons = (PM_ONLY_MONTHS[code] || {})[String(it.no)];
      if (Array.isArray(it.months) && it.months.length) {
        if (it.months.length >= 12) delete out.months; else out.monthsEdit = true;
      } else if (mons && mons.length) out.months = mons;
      // ข้อที่เพิ่มเองและฟอร์มไม่มีแถวรองรับ -> บอกให้รู้ว่าจะไม่ถูกกรอกลงฟอร์ม
      if (!pmHasFormRow(code, it.no)) out.noForm = true;
      return out;
    });
  });
}
applyChecklistOverrides();

// ล้างค่าว่าง + จัดรูปข้อมูลก่อนเก็บ
function cleanDailyItems(list) {
  return (Array.isArray(list) ? list : []).map((it, i) => {
    const out = {
      no: (it.no === undefined || it.no === "") ? (i + 1) : (isNaN(+it.no) ? String(it.no) : +it.no),
      item: String(it.item || "").trim().slice(0, 200),
      spec: String(it.spec || "").trim().slice(0, 200),
      method: String(it.method || "").trim().slice(0, 200),
    };
    const subs = (Array.isArray(it.subs) ? it.subs : []).map((s, j) => ({
      no: String((s && s.no) || `${out.no}.${j + 1}`).slice(0, 20),
      label: String((s && s.label) || "").trim().slice(0, 200),
      ...(s && s._new ? { _new: 1 } : {}),     // ข้อย่อยที่เพิ่งเพิ่ม — renumberChecklist ต้องไม่เอาไปจับคู่กับค่าเก่า
    })).filter((s) => s.label);   // จุดย่อยที่ไม่มีชื่อ = ตัดทิ้ง
    if (subs.length) out.subs = subs;
    if (it._new) out._new = 1;
    if (it.shot) out.shot = 1;     // 📷 บังคับรูป — หัวหน้าติ๊กในหน้าแก้รายการ (forcedShotMissing · 16 ต.ค. 2026)
    return out;
  }).filter((it) => it.item);
}
function cleanPmItems(list) {
  return (Array.isArray(list) ? list : []).map((it, i) => ({
    no: (it.no === undefined || it.no === "") ? (i + 1) : (+it.no || (i + 1)),
    name: String(it.name || "").trim().slice(0, 200),
    method: String(it.method || "").trim().slice(0, 300),
    freq: it.freq === "weekly" ? "weekly" : "monthly",
    ...(it.shot ? { shot: 1 } : {}),   // 📷 บังคับรูป (pmCheckMissing · 16 ต.ค. 2026)
    ...pmEditMonths(it),
  })).filter((it) => it.name);
}
/* รอบเดือนที่หัวหน้าตั้งเองในหน้าแก้รายการ (16 ต.ค. 2026) — หน้างาน: "Filter ใน MILLING มัน 1 เดือน อยากปรับเป็นทุก 3 เดือน
 * ... ทำให้ผมสามารถไปตั้งเองได้ไหม" · months = [เดือนที่ต้องทำ 1-12] ใช้กลไกเดียวกับเดือนที่ฟอร์มถมสีไว้ (PM_ONLY_MONTHS)
 * - รายสัปดาห์ไม่มีรอบเดือน · ไม่ส่ง months = ตามฟอร์ม (ถ้าฟอร์มถมไว้) / ทุกเดือน
 * - 12 เดือนครบ = "ทุกเดือน" ที่ตั้งทับเดือนที่ฟอร์มถมไว้ (rebuildPmPublic ไม่ติด months ให้) */
const pmCleanMonths = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 12))].sort((a, b) => a - b);
function pmEditMonths(it) {
  const out = {};
  if (it.freq !== "weekly") { const m = pmCleanMonths(it.months); if (m.length) out.months = m; }
  /* ข้อย่อย (เช่น MILLING ข้อ 2 "เปลี่ยนไส้กรอง Vacuum") ตั้งรอบแยกจากงานหลักได้ — subMonths = { ลำดับข้อย่อย: [เดือน] }
   * ไม่มีลำดับไหน = ตามรอบของข้อหลัก · ข้อย่อยของ PM มาจากฟอร์ม (PM_SUBS) ไม่มีเลข จึงจับด้วยลำดับ */
  if (it.subMonths && typeof it.subMonths === "object") {
    const sm = {};
    Object.entries(it.subMonths).forEach(([k, v]) => {
      const i = +k, m = pmCleanMonths(v);
      if (Number.isInteger(i) && i >= 0 && i < 50 && m.length) sm[i] = m;
    });
    if (Object.keys(sm).length) out.subMonths = sm;
  }
  return out;
}
/* ===================== สร้างเครื่อง + สร้าง/แก้รายการตรวจเช็คจากหน้าเว็บ (หัวหน้าขึ้นไป) — 25 ก.ย. 2026 =====================
 * หน้างานสั่ง: "ในที่เห็นเฉพาะ Leader ขึ้นไป อยากให้มีสร้าง PM DAILY เพิ่มเข้าไปแล้วแก้ไข พอแก้ไขให้ปรับไฟล์ออกมาตามที่แก้ไขเลย
 *   เช่น ข้อ 1.แรงลม 2.ปลูกผัก พอลบปลูกผักออก ใน excel ก็ขยับตามขึ้นมาจากข้อ 3 เป็น 2" · ตอบคำถามแล้ว: สร้างได้ทั้งเครื่องใหม่
 *   และรายการของเครื่องเดิม · Excel = ใบที่ระบบสร้างจากรายการ · หัวหน้าแก้ได้เลยไม่ต้องใส่รหัสแอดมิน
 * - ที่เก็บ: store.checklistMeta = { custom:[เครื่องที่สร้างจากเว็บ], genForm:{daily:{code:true},pm:{}}, hist:{daily:{code:[...]},pm:{}} }
 *   (รายการข้อเองยังอยู่ store.checklistEdit / pmStore.checklistEdit เหมือนเดิม)
 * - genForm(type, code) = Excel ใช้ใบที่ระบบสร้าง (buildGenDailyBook / buildGenPmBook) ไม่ใช่ฟอร์มโรงงาน
 *   เครื่องที่สร้างจากเว็บ = true เสมอ · เครื่องที่มีฟอร์มโรงงาน = ติ๊กเลือกเอง (ค่าเริ่ม = ฟอร์มโรงงานเหมือนเดิม)
 * - genForm + บันทึก = เรียงเลขข้อใหม่ 1..n แล้ว "ย้ายเลขข้อ" ในใบที่บันทึกไว้แล้ว + รูปคู่มือ ให้ตรงกับเลขใหม่ (renumberChecklist)
 *   ข้อที่ลบ: ค่าในใบเก่าไม่ทิ้ง เปลี่ยนเลขเป็น "ลบ-<เลขเดิม>" (ไม่ขึ้นในตาราง/Excel แต่ยังอยู่ในฐานข้อมูล)
 *   ⚠ เครื่องที่ใช้ฟอร์มโรงงานห้ามเรียงเลขใหม่ — xls_map / PM_XLS_MAP ผูกแถวของฟอร์มไว้กับเลขข้อ
 *   ⚠ ข้อที่เพิ่มใหม่ หน้าเว็บส่ง _new:1 มาด้วย — เลขชั่วคราวของมันอาจชนเลขของข้อที่เพิ่งลบ แล้วไปรับค่าเก่ามาผิด ๆ */
const clMeta = () => {
  const m = (store.checklistMeta = store.checklistMeta || {});
  m.custom = m.custom || []; m.genForm = m.genForm || { daily: {}, pm: {} }; m.hist = m.hist || { daily: {}, pm: {} };
  m.genForm.daily = m.genForm.daily || {}; m.genForm.pm = m.genForm.pm || {};
  m.hist.daily = m.hist.daily || {}; m.hist.pm = m.hist.pm || {};
  return m;
};
const isCustomMachine = (code) => clMeta().custom.some((c) => c.code === code);
function genForm(type, code) {
  if (isCustomMachine(code)) return true;
  return !!clMeta().genForm[type === "pm" ? "pm" : "daily"][code];
}
// ลงทะเบียนเครื่องที่สร้างจากเว็บเข้า MACHINES / PM_MACHINES / กลุ่มไลน์ของพื้นที่ (เรียกตอนเปิดเครื่อง + ตอนสร้าง)
function registerCustomMachine(cm) {
  const z = zoneByCode(cm.zone);
  if (!z) return false;
  z.groups = z.groups || [];
  if (!z.groups.includes(cm.group)) z.groups.push(cm.group);
  ZONE_OF_GROUP[cm.group] = z.code;
  let m = MACHINES.find((x) => x.code === cm.code);
  if (!m) { m = { code: cm.code, name: cm.name, group: cm.group, color: z.color || "#64748b", custom: true }; MACHINES.push(m); }
  m.zone = zoneOfGroup(m.group);
  if (cm.hidden) m.hidden = true; else delete m.hidden;
  MACHINE_NAME0[cm.code] = cm.name;
  if (!(cm.code in BUILTIN_CHECKLISTS)) BUILTIN_CHECKLISTS[cm.code] = [];
  if (cm.pm) {
    if (!(cm.code in BUILTIN_PM_CHECKLISTS)) BUILTIN_PM_CHECKLISTS[cm.code] = [];
    let p = PM_MACHINES.find((x) => x.code === cm.code);
    if (!p) { p = { code: cm.code, name: m.name, color: m.color, group: m.group, zone: m.zone }; PM_MACHINES.push(p); }
    p.hidden = !!cm.hidden;
  }
  return true;
}
clMeta().custom.forEach(registerCustomMachine);
if (clMeta().custom.length) { applyMachineNames(); ensureMachinePasscodes(); ensureMachineQrTokens(); applyChecklistOverrides(); }
/* ซ่อน (เลิกใช้) เครื่องในโค้ดจากหน้าเว็บ (8 ต.ค. 2026) — หน้างาน: "machine มันมีแต่เพิ่ม ไม่มีลบ"
 * เดิมปุ่มลบมีเฉพาะเครื่องที่สร้างจากเว็บ · เครื่องในโค้ดลบจริงไม่ได้ (เปิดเครื่องใหม่ก็กลับมา + ผูกฟอร์ม/QR/ใบเก่า)
 * จึง = ซ่อน แบบเดียวกับ hidden:true ในโค้ด · clMeta().hidden = { รหัส: {by, at} } · เลิกซ่อนได้
 * เครื่องที่ hidden:true อยู่ในโค้ดเอง ไม่แตะ (HIDDEN_IN_CODE) */
const HIDDEN_IN_CODE = new Set([...MACHINES, ...PM_MACHINES].filter((m) => m.hidden && !m.custom).map((m) => m.code));
function applyWebHidden() {
  const h = clMeta().hidden || {};
  [MACHINES, PM_MACHINES].forEach((l) => l.forEach((m) => {
    if (isCustomMachine(m.code) || HIDDEN_IN_CODE.has(m.code)) return;
    if (h[m.code]) { m.hidden = true; m.webHidden = true; }
    else { delete m.webHidden; if (m.hidden) m.hidden = false; }
  }));
}
applyWebHidden();

/* ===== ลำดับเครื่องต่อพื้นที่ แก้จากหน้าเว็บ (30 ก.ย. 2026) =====
 * หน้างาน: "ถ้าสร้างเครื่องใหม่ทำให้ย้ายตำแหน่งการจัดเรียงด้วยได้ไหม ไม่งั้นมันก็จะไปท้ายสุดตลอด"
 * ลำดับของ MACHINES / PM_MACHINES = ลำดับที่ทุกหน้าแสดง (การ์ด · dropdown · ตาราง) — เดิมแก้ได้แค่ในโค้ด
 * และเครื่องที่สร้างจากเว็บถูก push ต่อท้ายเสมอ
 * store.machineOrder = { <zone>: [รหัสเครื่อง…] } · applyMachineOrder() สลับเฉพาะช่องที่เป็นของพื้นที่นั้น
 * (พื้นที่อื่นอยู่ที่เดิม) และ **เรียงของเดิมในอาร์เรย์เดิม** — ห้ามสร้างอาร์เรย์ใหม่ const หลายตัวอ้างตัวนี้อยู่
 * เครื่องที่ไม่อยู่ในรายการ: เครื่องเฉพาะ PM (SISFROM59) ตาม after · เครื่องใหม่ในโค้ด = ท้ายกลุ่มของมัน · ไม่รู้จักกลุ่ม = ท้ายพื้นที่ */
function reorderZone(list, zc, order) {
  const rank = new Map(order.map((c, i) => [c, i]));
  const idx = [], items = [];
  list.forEach((m, i) => { if (m.zone === zc) { idx.push(i); items.push(m); } });
  if (items.length < 2) return;
  const grpMax = {};
  items.forEach((m) => { if (rank.has(m.code)) grpMax[m.group] = Math.max(grpMax[m.group] ?? -1, rank.get(m.code)); });
  const key = (m, i) => {
    if (rank.has(m.code)) return rank.get(m.code);
    const a = (PM_ONLY_MACHINES.find((x) => x.code === m.code) || {}).after;
    if (a && rank.has(a)) return rank.get(a) + 0.5;
    if (m.group in grpMax) return grpMax[m.group] + 0.6;
    return 1e6 + i;
  };
  const sorted = items.map((m, i) => ({ m, k: key(m, i), i })).sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.m);
  idx.forEach((p, j) => { list[p] = sorted[j]; });
}
function applyMachineOrder() {
  const mo = store.machineOrder || {};
  Object.keys(mo).forEach((zc) => { if (Array.isArray(mo[zc])) [MACHINES, PM_MACHINES].forEach((l) => reorderZone(l, zc, mo[zc])); });
}
const zoneMachineCodes = (zc) => MACHINES.filter((m) => m.zone === zc).map((m) => m.code);
/* วางเครื่อง code ในพื้นที่ zc: after = รหัสเครื่องที่จะต่อท้าย · "^" = บนสุดของไลน์ · ว่าง = ท้ายไลน์ของมัน */
function placeMachine(code, zc, group, after) {
  const grp = (c) => (MACHINES.find((m) => m.code === c) || {}).group;
  const cur = zoneMachineCodes(zc).filter((c) => c !== code);
  let at = -1;
  if (after === "^") at = cur.findIndex((c) => grp(c) === group);
  else if (after && cur.includes(after)) at = cur.indexOf(after) + 1;
  if (at < 0) { let last = -1; cur.forEach((c, i) => { if (grp(c) === group) last = i; }); at = last >= 0 ? last + 1 : cur.length; }
  cur.splice(at, 0, code);
  store.machineOrder = store.machineOrder || {};
  store.machineOrder[zc] = cur;
  applyMachineOrder();
}
applyMachineOrder();

/* เรียงเลขข้อใหม่ 1..n + ย้ายเลขในใบเก่า/รูปคู่มือตาม · คืนรายการที่เรียงแล้ว
 * prev = รายการเดิมก่อนแก้ (ใช้จับคู่เลขข้อย่อย "3.1" -> "2.1") */
function renumberChecklist(type, code, items, prev) {
  const map = {};                         // เลขเดิม (ข้อหลัก + ข้อย่อย) -> เลขใหม่
  const out = items.map((it, i) => {
    const nn = i + 1;
    const o = { ...it, no: nn };
    delete o._new;
    if (!it._new) {
      map[String(it.no)] = nn;
      // ข้อย่อย: หน้าเว็บส่งเลขเดิมของแต่ละตัวมาด้วย (ตัวใหม่ติด _new) — จับคู่ด้วยเลขเดิม ไม่ใช่ลำดับ
      //   ลบ 2.2 ออกแล้ว 2.3 เลื่อนเป็น 2.2 ค่าเก่าของ 2.3 ต้องตามไป ส่วนค่าของ 2.2 เดิมกลายเป็น "ลบ-2.2"
      (it.subs || []).forEach((s, j) => { if (!s._new && s.no) map[String(s.no)] = `${nn}.${j + 1}`; });
    }
    if (Array.isArray(o.subs)) o.subs = o.subs.map((s, j) => { const x = { ...s, no: `${nn}.${j + 1}` }; delete x._new; return x; });
    return o;
  });
  const fix = (k) => {
    k = String(k);
    if (map[k] !== undefined) return map[k];
    return k.startsWith("ลบ-") ? k : "ลบ-" + k;   // ข้อที่ถูกลบ — เก็บค่าไว้ ไม่ขึ้นที่ไหน
  };
  let moved = 0;
  if (type !== "pm") warmMachine(code);   // ใบเก่าใน DB ต้องเลื่อนเลขข้อตามด้วย — ดึงเข้าแรมก่อน (ดู "ใบ Daily ช่วงร้อน")
  const recs = type === "pm" ? pmStore.records : store.records;
  const ids = [];
  recs.forEach((r) => {
    if (r.machine !== code) return;
    let ch = false;
    (r.items || []).forEach((it) => { const nk = fix(it.no); if (String(nk) !== String(it.no)) { it.no = nk; ch = true; } });
    if (ch) { moved++; if (r.id) ids.push(r.id); }
  });
  const guides = type === "pm" ? pmStore.guides : store.guides;
  ((guides || {})[code] || []).forEach((g) => { if (g.itemNo !== undefined && g.itemNo !== "") g.itemNo = String(fix(g.itemNo)); });
  return { items: out, moved, ids };
}

// อ่านรายการปัจจุบัน + บอกว่าเครื่องไหนถูกแก้ไว้บ้าง
app.get("/api/checklist-edit/:type/:machine", (req, res) => {
  const { type, machine } = req.params;
  const meta = clMeta();
  const hist = (meta.hist[type === "pm" ? "pm" : "daily"][machine] || []).slice(-1)[0];
  const extra = { genForm: genForm(type, machine), custom: isCustomMachine(machine),
    lastBy: hist ? hist.by : "", lastAt: hist ? hist.at : "" };
  if (type === "pm") {
    if (!BUILTIN_PM_CHECKLISTS[machine]) return res.status(404).json({ error: "ไม่พบเครื่องนี้" });
    const _pmM = PM_XLS_MAP[machine] || {};
    const formNos = Object.keys(_pmM.layout === "grid" ? (_pmM.itemRow || {}) : (_pmM.items || {}));
    return res.json({ items: PM_CHECKLISTS[machine] || [], edited: !!(pmStore.checklistEdit || {})[machine], formNos,
      formMonths: PM_ONLY_MONTHS[machine] || {},   // เดือนที่ฟอร์มเปิดช่องให้ (ข้อที่ถมสีเดือนอื่น) — ค่าตั้งต้นของรอบเดือน
      formSubs: PM_SUBS[machine] || {},            // ข้อย่อยจากฟอร์ม (ชื่อ) — ตั้งรอบเดือนแยกได้ (subMonths)
      hasForm: !!PM_XLS_MAP[machine], ...extra });
  }
  if (!BUILTIN_CHECKLISTS[machine]) return res.status(404).json({ error: "ไม่พบเครื่องนี้" });
  // ข้อ P (ใบ Probe pin) ระบบติดให้เอง ไม่ให้แก้ในหน้านี้
  res.json({ items: (CHECKLISTS[machine] || []).filter((it) => !probeForm.isProbeNo(it.no)), edited: !!(store.checklistEdit || {})[machine],
    hasForm: !!(XLS_CFG._routing && XLS_CFG._routing[machine]) || !!TEMPLATE_MAP[machine], ...extra });
});
/* บันทึกรายการที่แก้ — หัวหน้า/ผู้ดูแล ไม่ต้องใส่รหัสแอดมินแล้ว (25 ก.ย. 2026)
 * body: { items, genForm? } · genForm ส่งมาเฉพาะเครื่องที่มีฟอร์มโรงงาน (เครื่องที่สร้างจากเว็บเป็น true เสมอ) */
/* ===== แก้ใบ Probe PIN (F-EN-004) จากหน้าเว็บ (24 พ.ย. 2026) =====
 * หน้างาน: "ทำให้แก้ฟอร์ม Probe PIN ได้ด้วยได้ไหม" → เลือกครบ 4 อย่าง: แก้ข้อ/เกณฑ์ · เปิด/ปิดรายเครื่อง · เปลี่ยนไฟล์ฟอร์ม Excel · แก้ค่าที่บันทึกแล้ว
 * - store.probeEdit[code] = { off, key, items: { "P5": { spec }, "P6.3": { off: true } … }, by, at } → probe_form.js items()/formOf() ใช้ตอน applyProbeItems
 * - แก้ได้: ข้อความ/เกณฑ์/วิธีตรวจ + ปิดข้อ · เพิ่มข้อไม่ได้ (ใบจริงแถวตายตัว) · เลือกฟอร์มยี่ห้อ = เปิดใบให้เครื่องที่ระบบไม่ได้ใส่ให้เองได้
 * - สิทธิ์ = เหมือนแก้รายการตรวจเช็ค (หัวหน้า/Supervisor/ผู้ดูแล ของพื้นที่) · เปลี่ยนไฟล์ฟอร์ม = ผู้ดูแลระบบ (เหมือนเปลี่ยนฟอร์มใบ Daily)
 * - "แก้ค่าที่บันทึกแล้ว" = กดแก้ใบ Daily เดิม (ข้อ P อยู่ในใบเดียวกัน) — ไม่มี route แยก */
const PROBE_NO_RE = /^P\d+(\.\d+)?$/;
const probeFile = (key) => path.join(XLS_DIR, "am_probe", key + ".xlsx");
function probeInfo(code, u) {
  const m = MACHINES.find((x) => x.code === code);
  if (!m) return null;
  const ed = (store.probeEdit || {})[code] || null;
  const base = (CHECKLISTS[code] || []).filter((it) => !probeForm.isProbeNo(it.no));
  const df = probeForm.defaultForm(m), f = probeForm.formOf(m, ed);
  const key = f ? f.key : (ed && ed.key) || (df && df.key) || "tri";
  const same = MACHINES.filter((x) => x.zone === m.zone && !x.hidden && x.code !== code && (probeForm.formOf(x, (store.probeEdit || {})[x.code]) || {}).key === key)
    .map((x) => ({ code: x.code, name: x.name }));
  return { ok: true, machine: code, name: m.name, zone: m.zone, on: !!f, key, defaultKey: df ? df.key : "", edited: !!ed,
    items: probeForm.defaults(m, base, { key }), ov: (ed && ed.items) || {}, by: ed ? ed.by || "" : "", at: ed ? ed.at || "" : "",
    keys: Object.entries(probeForm.KEYS).map(([k, v]) => ({ key: k, brand: v.brand || "AUTOMATION", range: v.range, file: fs.existsSync(probeFile(k)) })),
    same, every: u ? probeEveryOf(u, code).length - 1 : 0, canEdit: !!canApproveZone(u, m.zone), admin: !!isAdmin(u) };
}
/* ทุกเครื่องที่มีใบ Probe PIN (เปิดอยู่) ในพื้นที่ที่คนนี้แก้ได้ — ใช้กับ scope "every" · เครื่องที่ส่งมาอยู่หัวแถวเสมอ */
function probeEveryOf(u, code) {
  const list = MACHINES.filter((x) => !x.hidden && x.code !== code && canApproveZone(u, x.zone) && probeForm.formOf(x, (store.probeEdit || {})[x.code]));
  return [code, ...list.map((x) => x.code)];
}
app.get("/api/probe-edit/:machine", (req, res) => {
  const r = probeInfo(String(req.params.machine), reqUser(req));
  if (!r) return res.status(404).json({ error: "ไม่พบเครื่องนี้" });
  res.json(r);
});
app.post("/api/probe-edit/:machine", (req, res) => {
  const code = String(req.params.machine), u = reqUser(req), b = req.body || {};
  const m = MACHINES.find((x) => x.code === code);
  if (!m) return res.status(404).json({ error: "ไม่พบเครื่องนี้" });
  if (!canApprove(u)) return res.status(403).json({ error: "แก้ใบ Probe PIN ได้เฉพาะหัวหน้า / ผู้ดูแลระบบ" });
  if (!canApproveZone(u, m.zone)) return approveDeny(res, u, m.zone);
  // เครื่องอื่นที่ใช้ฟอร์มเดียวกันในพื้นที่เดียวกัน (ติ๊ก "ใช้กับทุกเครื่องที่ใช้ใบเดียวกัน")
  // scope "every" (25 พ.ย. 2026 หน้างาน: "PROB PIN ถ้าแก้ แก้ใบทั้งหมดได้ไหม") = ทุกเครื่องที่มีใบ Probe PIN ทุกพื้นที่ที่คนนี้แก้ได้
  //   ใช้แค่ข้อ/เกณฑ์/ถ่ายรูป-ติ๊ก · ฟอร์มยี่ห้อ + เปิด/ปิดใบ ของแต่ละเครื่องคงเดิม (ยี่ห้อไม่เหมือนกัน)
  const every = b.scope === "every" && !b.reset;
  const targets = every ? probeEveryOf(u, code) : [code, ...(b.all || b.scope === "zone" ? (probeInfo(code, u).same || []).map((x) => x.code) : [])];
  store.probeEdit = store.probeEdit || {};
  if (b.reset) targets.forEach((c) => { delete store.probeEdit[c]; });
  else {
    const items = {};
    Object.entries(b.items && typeof b.items === "object" ? b.items : {}).forEach(([no, o]) => {
      if (!PROBE_NO_RE.test(no) || !o || typeof o !== "object") return;
      const x = {};
      ["item", "spec", "method", "label"].forEach((k) => { if (typeof o[k] === "string") x[k] = o[k].trim().slice(0, 200); });
      if (o.off) x.off = true;
      if (o.shot && !/\./.test(no)) x.shot = true;      // ถ่ายรูป (ข้อหลักเท่านั้น)
      if (Object.keys(x).length) items[no] = x;
    });
    const key = probeForm.KEYS[b.key] ? String(b.key) : "";
    // ไม่มีไฟล์ฟอร์ม = กันเฉพาะตอนเปลี่ยนไปใช้ฟอร์มอื่นจากของตั้งต้น (แก้ข้อความของฟอร์มเดิมไม่ต้องเช็ค)
    if (key && !b.off && !fs.existsSync(probeFile(key)) && targets.some((c) => (probeForm.defaultForm(MACHINES.find((x) => x.code === c)) || {}).key !== key))
      return res.status(400).json({ error: "ยังไม่มีไฟล์ฟอร์มของ " + key });
    targets.forEach((c) => {
      const df = probeForm.defaultForm(MACHINES.find((x) => x.code === c));
      const ed = { items, by: signName(u), at: new Date().toISOString() };
      if (every && c !== code) {                                // ทุกใบ: คงฟอร์ม/เปิด-ปิดของเครื่องนั้นไว้
        const old = (store.probeEdit || {})[c] || {};
        if (old.off) ed.off = true;
        if (old.key) ed.key = old.key;
        store.probeEdit[c] = ed;
        return;
      }
      if (b.off) ed.off = true;
      if (key && (!df || df.key !== key)) ed.key = key;          // ฟอร์มตั้งต้นของเครื่องอยู่แล้ว = ไม่ต้องจำ
      if (!df && !ed.key && !ed.off) ed.key = "tri";            // เปิดใบให้เครื่องที่ระบบไม่ได้ใส่ให้ = ต้องมีฟอร์ม
      store.probeEdit[c] = ed;
    });
  }
  applyChecklistOverrides();
  save([]); broadcast();
  res.json({ ok: true, n: targets.length, ...probeInfo(code, u) });
});
/* เปลี่ยนไฟล์ฟอร์ม F-EN-004 ของยี่ห้อ (ผู้ดูแลระบบ) — ส่งเป็น base64 · ตรวจว่าเปิดได้ + เป็นใบ PROBE PIN แถวพอ · เก็บไฟล์เดิมไว้ใน am_probe/_prev/ */
app.post("/api/probe-form/:key", async (req, res) => {
  const u = reqUser(req), key = String(req.params.key);
  if (!isAdmin(u)) return res.status(403).json({ error: "เปลี่ยนไฟล์ฟอร์มได้เฉพาะผู้ดูแลระบบ" });
  if (!probeForm.KEYS[key]) return res.status(400).json({ error: "ไม่รู้จักฟอร์ม " + key });
  let buf;
  try { buf = Buffer.from(String((req.body || {}).data || ""), "base64"); } catch { buf = null; }
  if (!buf || buf.length < 2000) return res.status(400).json({ error: "ไฟล์ว่างหรือเสีย — เลือกไฟล์ .xlsx ของใบ F-EN-004" });
  try {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.worksheets[0];
    const sh = probeForm.sheetMap();
    let title = "";
    for (let r = 1; r <= 6; r++) ws.getRow(r).eachCell((c) => { title += " " + String(c.text || ""); });
    if (!/probe/i.test(title)) return res.status(400).json({ error: "ไม่ใช่ใบตรวจเช็ค PROBE PIN (ไม่เจอคำว่า PROBE ในหัวใบ 6 แถวแรก)" });
    if (ws.rowCount < sh.supRow + 1) return res.status(400).json({ error: `ใบสั้นเกินไป (${ws.rowCount} แถว) — ใบ F-EN-004 ต้องมีอย่างน้อย ${sh.supRow + 1} แถว` });
  } catch (e) { return res.status(400).json({ error: "เปิดไฟล์ไม่ได้ — ต้องเป็น .xlsx (ถ้าเป็น .xls ให้ Save As เป็น .xlsx ก่อน)" }); }
  const prevDir = path.join(XLS_DIR, "am_probe", "_prev");
  fs.mkdirSync(prevDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  if (fs.existsSync(probeFile(key))) fs.copyFileSync(probeFile(key), path.join(prevDir, `${key}_${stamp}.xlsx`));
  fs.writeFileSync(probeFile(key), buf);
  console.log(`[probe] เปลี่ยนไฟล์ฟอร์ม ${key} โดย ${signName(u)} (เก็บไฟล์เดิมไว้ _prev/${key}_${stamp}.xlsx)`);
  res.json({ ok: true, key, prev: `${key}_${stamp}.xlsx` });
});

app.post("/api/checklist-edit/:type/:machine", (req, res) => {
  const { type, machine } = req.params;
  const b = req.body || {};
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "แก้รายการตรวจเช็คได้เฉพาะหัวหน้า / ผู้ดูแลระบบ" });
  if (!canApproveZone(u, zoneOfMachine(machine))) return approveDeny(res, u, zoneOfMachine(machine));
  const T = type === "pm" ? "pm" : "daily";
  const meta = clMeta();
  if (T === "pm" ? !BUILTIN_PM_CHECKLISTS[machine] : !BUILTIN_CHECKLISTS[machine]) return res.status(404).json({ error: "ไม่พบเครื่องนี้" });
  const raw = (Array.isArray(b.items) ? b.items : []).filter((x) => !(T !== "pm" && x && probeForm.isProbeNo(x.no)));   // ข้อ P ระบบติดเอง
  // เก็บธง _new ไว้ก่อน cleanXxxItems (มันสร้าง object ใหม่ ธงหาย)
  let items = (T === "pm" ? cleanPmItems(raw) : cleanDailyItems(raw));
  if (!items.length) return res.status(400).json({ error: "ต้องมีอย่างน้อย 1 ข้อ" });
  if (T === "pm") {   // cleanPmItems ไม่เก็บ _new — เติมคืนจากแถวต้นทาง (เรียงตามแถวที่มีชื่อ)
    const kept = raw.filter((x) => String((x && x.name) || "").trim());
    items = items.map((it, i) => (kept[i] && kept[i]._new ? { ...it, _new: 1 } : it));
  }
  if (!isCustomMachine(machine) && b.genForm !== undefined) {
    if (b.genForm) meta.genForm[T][machine] = true; else delete meta.genForm[T][machine];
  }
  const prev = T === "pm" ? (PM_CHECKLISTS[machine] || []) : (CHECKLISTS[machine] || []).filter((it) => !probeForm.isProbeNo(it.no));
  let moved = 0;
  if (genForm(T, machine)) {
    const r = renumberChecklist(T, machine, items, prev);
    items = r.items; moved = r.moved;
  } else items = items.map((it) => {
    const o = { ...it }; delete o._new;
    if (Array.isArray(o.subs)) o.subs = o.subs.map((x) => { const y = { ...x }; delete y._new; return y; });
    return o;
  });
  const h = (meta.hist[T][machine] = meta.hist[T][machine] || []);
  h.push({ at: new Date().toISOString(), by: signName(u), before: prev.length, after: items.length, items: prev });
  if (h.length > 20) h.splice(0, h.length - 20);
  if (T === "pm") { pmStore.checklistEdit = pmStore.checklistEdit || {}; pmStore.checklistEdit[machine] = items; savePm(); }
  else { store.checklistEdit = store.checklistEdit || {}; store.checklistEdit[machine] = items; }
  save(); applyChecklistOverrides(); broadcast();
  console.log(`[checklist] ${u.username} แก้ ${T} ${machine} เป็น ${items.length} ข้อ${genForm(T, machine) ? " (ใบระบบสร้าง)" : ""}${moved ? ` · ย้ายเลขข้อในใบเก่า ${moved} ใบ` : ""}`);
  res.json({ ok: true, items: T === "pm" ? PM_CHECKLISTS_PUB[machine] : CHECKLISTS[machine], moved, genForm: genForm(T, machine) });
});
/* คืนค่าเดิมจากในโค้ด — ⚠ ใช้ไม่ได้กับเครื่องที่ใช้ใบระบบสร้าง (เลขข้อในใบเก่าถูกย้ายไปแล้ว คืนค่าแล้วเลขจะเหลื่อม)
 * และเครื่องที่สร้างจากเว็บ (ไม่มีค่าเดิม) */
app.post("/api/checklist-edit/:type/:machine/reset", (req, res) => {
  const { type, machine } = req.params;
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้า / ผู้ดูแลระบบ" });
  if (!canApproveZone(u, zoneOfMachine(machine))) return approveDeny(res, u, zoneOfMachine(machine));
  if (genForm(type, machine)) return res.status(400).json({ error: "เครื่องที่ใช้ใบที่ระบบสร้างคืนค่าเดิมไม่ได้ — เลขข้อในใบที่บันทึกไว้ถูกเรียงใหม่แล้ว" });
  if (type === "pm") { if (pmStore.checklistEdit) delete pmStore.checklistEdit[machine]; savePm(); }
  else { if (store.checklistEdit) delete store.checklistEdit[machine]; save(); broadcast(); }
  applyChecklistOverrides();
  console.log(`[checklist] ${u.username} คืนค่าเดิม ${type} ${machine}`);
  res.json({ ok: true, items: type === "pm" ? PM_CHECKLISTS_PUB[machine] : CHECKLISTS[machine] });
});

/* สร้างเครื่องใหม่จากหน้าเว็บ — หัวหน้า/ผู้ดูแล
 * body: { zone, group, name, code?, pm, copyFrom? } · Daily มีเสมอ (PM เลือกได้) · รหัสเครื่องแก้ไม่ได้หลังสร้าง
 * ⚠ ชื่อกลุ่มไลน์ต้องไม่ซ้ำกับของพื้นที่อื่น — zoneOfGroup() หาพื้นที่จากชื่อกลุ่ม ชื่อซ้ำ = เครื่องไปโผล่ผิดพื้นที่ */
app.post("/api/machines/create", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "สร้างเครื่องได้เฉพาะหัวหน้า / ผู้ดูแลระบบ" });
  const b = req.body || {};
  const z = zoneByCode(String(b.zone || "").toUpperCase());
  if (!z) return res.status(400).json({ error: "เลือกพื้นที่ก่อน" });
  if (!canApproveZone(u, z.code)) return approveDeny(res, u, z.code);
  if (Array.isArray(z.systems) && !z.systems.includes("daily")) return res.status(400).json({ error: `พื้นที่ ${z.name} ไม่ได้ใช้ระบบ Daily` });
  const name = String(b.name || "").replace(/\s+/g, " ").trim();
  const group = String(b.group || "").replace(/\s+/g, " ").trim();
  if (!name || name.length > 60) return res.status(400).json({ error: "ใส่ชื่อเครื่อง (ไม่เกิน 60 ตัวอักษร)" });
  if (!group || group.length > 40) return res.status(400).json({ error: "ใส่ชื่อไลน์/กลุ่ม (ไม่เกิน 40 ตัวอักษร)" });
  const owner = ZONE_OF_GROUP[group];
  if (owner && owner !== z.code) return res.status(400).json({ error: `ชื่อไลน์ "${group}" เป็นของพื้นที่ ${owner} อยู่แล้ว — ตั้งชื่ออื่น` });
  const taken = (c) => MACHINES.some((m) => m.code === c) || PM_ONLY_MACHINES.some((m) => m.code === c) || machineKnown(c);
  /* รหัสเครื่อง = ระบบสุ่มให้เสมอ ไม่มีช่องให้ตั้งเอง (2 ต.ค. 2026 หน้างาน: "สร้างรหัสอัตโนมัติ รหัสไม่ต้องสร้างเอง บังคับสุ่มในเครื่องใหม่")
   * หน้าตา: ต้นรหัสพื้นที่ 4 ตัว + สุ่ม 4 ตัว (เช่น AUTO7K3Q) — ตัวอักษรชุดเดียวกับรหัสที่ช่างพิมพ์ ไม่มี 0/O/1/I ปน
   * ⚠ เครื่องที่สร้างไปแล้วรหัสเดิมไม่เปลี่ยน (record / QR / passcode ผูกกับรหัส) · b.code จากหน้าเว็บเก่าไม่สนแล้ว */
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const pre = z.code.replace(/[^A-Z0-9]/g, "").slice(0, 4) || "MC";
  let code = "";
  do { code = pre; for (let i = 0; i < 4; i++) code += A[crypto.randomBytes(1)[0] % A.length]; } while (taken(code));
  const cm = { code, name, zone: z.code, group, pm: !!b.pm, by: signName(u), at: new Date().toISOString() };
  const meta = clMeta();
  meta.custom.push(cm);
  registerCustomMachine(cm);
  placeMachine(code, z.code, group, String(b.after || ""));   // เดิมไปต่อท้ายสุดเสมอ — ดู applyMachineOrder()
  // เริ่มจากรายการของเครื่องอื่น (ไม่บังคับ) — ก๊อปมาแล้วเรียงเลขใหม่ 1..n เลย (ใบระบบสร้าง)
  const src = String(b.copyFrom || "");
  const strip = (l) => l.map((it, i) => { const o = JSON.parse(JSON.stringify(it)); o.no = i + 1; delete o.valSpec;
    if (Array.isArray(o.subs)) o.subs = o.subs.map((s, j) => ({ no: `${i + 1}.${j + 1}`, label: s.label })); return o; });
  // ข้อ P ระบบติดเองทุกเครื่อง ห้ามก๊อปมาเป็นข้อธรรมดา (ดู stripCopiedProbe)
  if (src && (CHECKLISTS[src] || []).length) { store.checklistEdit = store.checklistEdit || {}; store.checklistEdit[code] = strip(cleanDailyItems(CHECKLISTS[src].filter((it) => !probeForm.isProbeNo(it.no)))); }
  if (cm.pm && src && (PM_CHECKLISTS[src] || []).length) { pmStore.checklistEdit = pmStore.checklistEdit || {}; pmStore.checklistEdit[code] = strip(cleanPmItems(PM_CHECKLISTS[src])); savePm(); }
  ensureMachinePasscodes(); ensureMachineQrTokens();   // เครื่องใหม่ได้รหัสสุ่ม + โทเคน QR ทันที (ไม่มีช่องให้ตั้งรหัสเอง)
  save(); applyChecklistOverrides(); broadcast();
  qrSyncSoon();   // ป้าย QR ของเครื่องใหม่ลงโฟลเดอร์พื้นที่เอง (2 ต.ค. 2026)
  console.log(`[machine] ${u.username} สร้างเครื่อง ${code} "${name}" (${z.code} / ${group})${src ? " ก๊อปรายการจาก " + src : ""}`);
  res.json({ ok: true, code, machine: MACHINES.find((m) => m.code === code) });
});
/* บันทึกลำดับเครื่องของพื้นที่ (หน้า เครื่อง & รายการเช็ค → 🔀 เรียงลำดับเครื่อง)
 * body: { zone, order:[รหัส…] } · รหัสที่ไม่ได้ส่งมา (เครื่องที่ซ่อน) ต่อท้าย · ใช้ได้ทั้งเครื่องในโค้ดและเครื่องจากเว็บ */
app.post("/api/machines/order", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้า / ผู้ดูแลระบบ" });
  const b = req.body || {};
  const z = zoneByCode(String(b.zone || "").toUpperCase());
  if (!z) return res.status(400).json({ error: "เลือกพื้นที่ก่อน" });
  if (!canApproveZone(u, z.code)) return approveDeny(res, u, z.code);
  const have = zoneMachineCodes(z.code);
  const want = [...new Set((Array.isArray(b.order) ? b.order : []).map(String))].filter((c) => have.includes(c));
  if (!want.length) return res.status(400).json({ error: "ไม่มีรายชื่อเครื่องให้เรียง" });
  store.machineOrder = store.machineOrder || {};
  store.machineOrder[z.code] = [...want, ...have.filter((c) => !want.includes(c))];
  applyMachineOrder();
  save([]); broadcast();
  console.log(`[machine] ${u.username} เรียงลำดับเครื่อง ${z.code} (${want.length} เครื่อง)`);
  res.json({ ok: true, order: store.machineOrder[z.code] });
});
/* เปิดใบ PM ให้เครื่องที่สร้างจากเว็บทีหลัง (30 ก.ย. 2026 — หน้างาน "ทำทั้ง PM DAILY")
 * เดิมสร้างเครื่องโดยไม่ติ๊ก "มีใบ PM ด้วย" แล้วเปิด PM ทีหลังไม่ได้เลย (checklist-edit ตอบ 404 เพราะไม่มีใน BUILTIN_PM_CHECKLISTS)
 * body: { copyFrom? } · เฉพาะเครื่องจากเว็บ — เครื่องในโค้ดผูกกับเล่ม PM ของโรงงาน (PM_XLS_MAP) */
app.post("/api/machines/:code/pm-enable", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้า / ผู้ดูแลระบบ" });
  const code = String(req.params.code || "");
  const cm = clMeta().custom.find((c) => c.code === code);
  if (!cm) return res.status(400).json({ error: "เปิดใบ PM ได้เฉพาะเครื่องที่สร้างจากหน้าเว็บ" });
  if (!canApproveZone(u, zoneOfMachine(code))) return approveDeny(res, u, zoneOfMachine(code));
  if (cm.pm) return res.json({ ok: true, already: true });
  cm.pm = true;
  registerCustomMachine(cm);
  const src = String((req.body || {}).copyFrom || "");
  if (src && (PM_CHECKLISTS[src] || []).length) {
    pmStore.checklistEdit = pmStore.checklistEdit || {};
    pmStore.checklistEdit[code] = cleanPmItems(PM_CHECKLISTS[src]).map((it, i) => ({ ...JSON.parse(JSON.stringify(it)), no: i + 1 }));
  }
  savePm(); save(); applyChecklistOverrides(); broadcast();
  console.log(`[machine] ${u.username} เปิดใบ PM ให้ ${code}${src ? " ก๊อปรายการจาก " + src : ""}`);
  res.json({ ok: true });
});
/* ลบ/ซ่อนเครื่องที่สร้างจากเว็บ — ยังไม่เคยมีใบ = ลบทิ้งเลย · มีใบแล้ว = ซ่อน (hidden) ข้อมูลเก่าอยู่ครบ (กติกาเดียวกับเครื่องในโค้ด) */
app.post("/api/machines/:code/remove", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้า / ผู้ดูแลระบบ" });
  const code = String(req.params.code || "");
  const meta = clMeta();
  const cm = meta.custom.find((c) => c.code === code);
  if (!canApproveZone(u, zoneOfMachine(code))) return approveDeny(res, u, zoneOfMachine(code));
  if (!cm) {   // เครื่องในโค้ด = ซ่อน/เลิกซ่อนเท่านั้น (applyWebHidden)
    if (!machineKnown(code)) return res.status(404).json({ error: "ไม่รู้จักรหัสเครื่องนี้" });
    if (HIDDEN_IN_CODE.has(code)) return res.status(400).json({ error: "เครื่องนี้ถูกซ่อนไว้ในโค้ด — เลิกซ่อนจากหน้าเว็บไม่ได้" });
    const unhide = !!(req.body || {}).unhide;
    meta.hidden = meta.hidden || {};
    if (unhide) delete meta.hidden[code]; else meta.hidden[code] = { by: signName(u), at: new Date().toISOString() };
    applyWebHidden(); applyMachineOrder();
    save(); broadcast();
    console.log(`[machine] ${u.username} ${unhide ? "เลิกซ่อน" : "ซ่อน"}เครื่อง ${code} (เครื่องในโค้ด)`);
    return res.json({ ok: true, removed: false, hidden: !unhide });
  }
  const used = machineEverUsed(code) || pmStore.records.some((r) => r.machine === code);   // รวมใบเก่าใน DB
  const keep = used || !!(req.body || {}).hide || !!(req.body || {}).unhide;   // เลิกซ่อน = ห้ามตกไปทางลบทิ้ง
  if (keep) {
    cm.hidden = !(req.body || {}).unhide;
    registerCustomMachine(cm);
  } else {
    meta.custom = meta.custom.filter((c) => c.code !== code);
    [MACHINES, PM_MACHINES].forEach((l) => { const i = l.findIndex((m) => m.code === code); if (i >= 0) l.splice(i, 1); });
    delete BUILTIN_CHECKLISTS[code]; delete BUILTIN_PM_CHECKLISTS[code]; delete CHECKLISTS[code]; delete PM_CHECKLISTS[code];
    if (store.checklistEdit) delete store.checklistEdit[code];
    if (pmStore.checklistEdit) { delete pmStore.checklistEdit[code]; savePm(); }
  }
  save(); applyChecklistOverrides(); broadcast();
  console.log(`[machine] ${u.username} ${keep ? (cm.hidden ? "ซ่อน" : "เลิกซ่อน") : "ลบ"}เครื่อง ${code}`);
  res.json({ ok: true, removed: !keep, hidden: !!cm.hidden });
});
/* เครื่องที่ซ่อนไว้ของพื้นที่ (ที่เลิกซ่อนจากหน้าเว็บได้) — กล่อง "👁️ เครื่องที่ซ่อนไว้" ในหน้า 🛠️ เครื่อง & รายการเช็ค */
app.get("/api/machines/hidden", (req, res) => {
  const zc = String(req.query.zone || "");
  const h = clMeta().hidden || {}, seen = new Set(), out = [];
  [...MACHINES, ...PM_MACHINES].forEach((m) => {
    if (!m.hidden || seen.has(m.code) || HIDDEN_IN_CODE.has(m.code) || (zc && zc !== "ALL" && m.zone !== zc)) return;
    seen.add(m.code);
    const w = h[m.code] || {};
    out.push({ code: m.code, name: m.name, group: m.group, zone: m.zone, custom: isCustomMachine(m.code), by: w.by || "", at: w.at || "" });
  });
  res.json(out);
});

// ---------- เปลี่ยนรหัสแอดมิน (ต้องรู้รหัสเดิม) ----------
app.get("/api/admin-pw/status", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });   // เดิมบอกคนนอกได้ว่ายังเป็นรหัสตั้งต้น (30 ก.ย. 2026)
  res.json({ isDefault: adminPwOK(DEFAULT_ADMIN_PW), file: path.basename(CONFIG_FILE) });
});
app.post("/api/admin-pw", (req, res) => {
  const b = req.body || {};
  if (!adminPwOK(b.current)) return res.status(403).json({ error: "รหัสเดิมไม่ถูกต้อง" });
  const next = String(b.next || "");
  if (next.length < 6) return res.status(400).json({ error: "รหัสใหม่ต้องยาวอย่างน้อย 6 ตัว" });
  if (next === DEFAULT_ADMIN_PW) return res.status(400).json({ error: "อย่าใช้รหัสเริ่มต้น กรุณาตั้งรหัสใหม่" });
  appConfig.adminPassword = next;
  try { saveConfig(); } catch (e) { return res.status(500).json({ error: "บันทึกไฟล์ไม่สำเร็จ: " + e.message }); }
  console.log("[config] เปลี่ยนรหัสแอดมินแล้ว");
  res.json({ ok: true });
});

/* ===== Supervisor มอบสิทธิ์ได้ (14 ต.ค. 2026) — หน้างาน: "ทำให้ Supervisor มอบสิทธิ์ได้ไหม" =====
 * เหตุ: ช่าง ROBOT SOLDERING ไม่มีพื้นที่ในบัญชี กรอกใบไม่ได้ ต้องรอผู้ดูแลระบบคนเดียวมาติ๊กให้
 * Supervisor ทำได้แค่: ดูรายชื่อ · ตั้งยศ ผู้เยี่ยมชม/สมาชิก/หัวหน้า · ติ๊กพื้นที่ (หน้า /settings หัวข้อ "ผู้ใช้" อย่างเดียว)
 * ยังเป็นของผู้ดูแลระบบเท่านั้น: ตั้ง/ถอด Supervisor · รีเซ็ตรหัส · ลบ · ชื่อ · อีเมล · ลิงก์ส่วนตัว · ล้างผู้เยี่ยมชม
 * ⚠ แตะบัญชีตัวเอง / ผู้ดูแลระบบ / Supervisor ด้วยกันไม่ได้ — ไม่งั้นยกสิทธิ์ตัวเองหรือถอดกันเองได้
 * ⚠ พื้นที่ที่ให้/เอาออกได้ = เฉพาะพื้นที่ที่ตัวเองดูแล · "ทุกพื้นที่" (ALL) ให้ได้เฉพาะคนที่มีทุกพื้นที่ */
const canGrant = (u) => isAdmin(u) || isSupervisor(u);
function grantDeny(me, target) {
  if (isAdmin(me)) return "";
  if (!isSupervisor(me)) return "เฉพาะผู้ดูแลระบบหรือ Supervisor";
  if (target.username.toLowerCase() === me.username.toLowerCase()) return "แก้สิทธิ์ของตัวเองไม่ได้ — ให้ผู้ดูแลระบบแก้ให้";
  if (target.role === "admin" || isSupervisor(target)) return "แก้สิทธิ์ของผู้ดูแลระบบหรือ Supervisor ไม่ได้ — ให้ผู้ดูแลระบบแก้ให้";
  return "";
}
// ประวัติการใช้งาน — ผู้ดูแลระบบ + Supervisor (ดู audit.js) · ?from&to=YYYY-MM-DD &user &cat &zone &q &fail=1 &before=id &limit
app.get("/api/audit", (req, res) => {
  if (!canGrant(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบหรือ Supervisor" });
  try { res.json({ ok: true, ...audit.query(req.query || {}) }); }
  catch (e) { res.status(500).json({ error: "อ่านประวัติไม่สำเร็จ: " + e.message }); }
});
app.get("/api/users", (req, res) => {
  const me = reqUser(req);
  if (!canGrant(me)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบหรือ Supervisor" });
  const adm = isAdmin(me);
  res.json(store.users.filter((u) => !u.guest).map((u) => ({
    ...(adm ? {} : { locked: !!grantDeny(me, u) }),   // Supervisor: การ์ดที่แก้ไม่ได้ (ตัวเอง/ผู้ดูแล/Supervisor)
    username: u.username, role: u.role, approved: !!u.approved, created_at: u.created_at,
    dept: u.dept || "",                    // "PROD" = บัญชี Production — ปุ่ม "อนุมัติทั้งหมด" ข้าม (17 พ.ย. 2026)
    supervisor: isSupervisor(u),           // หัวหน้าที่เป็น Supervisor (สิทธิ์เท่ากัน ต่างแค่รอบเมล)
    // ชื่อที่แสดง — ชื่อที่ตั้งเอง > ชื่อจริงจากทะเบียนพนักงาน (Name_List) จะได้รู้ว่าเลขนี้คือใคร
    displayName: u.displayName || empName(u.username),
    /* ชื่อนี้มาจากไหน — ให้หน้าจอชี้ได้ว่าใคร "ยังไม่มีชื่อ" (เพิ่ม 11 ก.ย. 2026)
     * "self" ผู้ดูแลตั้งให้ · "register" มาจากทะเบียน Name_List · "" = ไม่มีเลย
     * ค่าว่างแปลว่าหน้าจอจะโชว์ username ล้วน ซึ่งไม่บอกว่าเป็นใคร -> ต้องตั้งชื่อให้ */
    nameFrom: u.displayName ? "self" : (empName(u.username) ? "register" : ""),
    zone: u.zone || DEFAULT_ZONE,          // พื้นที่หลัก (ที่สมัคร/ที่แอดมินย้ายให้)
    zones: userZones(u),                   // ทุกพื้นที่ที่ติ๊กให้ดูแล
    allZones: seesAllZones(u),             // ผู้ดูแล หรือคนที่ติ๊ก "ทุกพื้นที่"
    mustChangePw: !!u.mustChangePw,        // โดนรีเซ็ตรหัสไว้ ยังไม่ได้ตั้งใหม่
    /* อีเมลรายคน (เตรียมไว้ 9 ก.ย. 2026 — ยังไม่ได้เปิดส่งเมลรายคน)
     * มีไว้เพื่อ "เมลฉบับนี้ส่งถึงใคร แล้วลิงก์ในเมลต้องเข้าเป็นคนนั้น" ไม่ใช่ leader คนกลางคนเดียว */
    email: adm || u.role !== "admin" ? (u.email || "") : "",   // Supervisor ใส่อีเมลได้ทุกคนยกเว้นผู้ดูแลระบบ (15 ต.ค. 2026)
    hasLinkKey: adm && !!u.linkKey,        // เคยออกลิงก์ส่วนตัวไปแล้วหรือยัง
  })));
});
/* ---------- อีเมลรายคน + ลิงก์ส่วนตัว (เตรียมไว้ 9 ก.ย. 2026) ----------
 * หน้างานสั่ง: "เดี๋ยวอนาคตจะส่งเมลไปให้ แล้วเมลนี้ถ้าส่งไป USER เข้ารหัสต้องเป็นคนนี้"
 *
 * ของเดิมเป็นแบบ "กุญแจกลางดอกเดียว": เมลเตือนส่งไปที่ตู้เมลรวม (cfg.to / zoneTo)
 * แล้วลิงก์ในเมลแนบ `leaderkey` ของ **หัวหน้าคนเดียว** (store.linkLeader หรือหัวหน้าคนแรกที่เจอ)
 * ใครเปิดลิงก์นั้นก็ตาม = เข้าเป็นหัวหน้าคนนั้น แล้ว approve ในชื่อเขาได้เลย
 * -> เตรียมของ 2 ชิ้นไว้ให้พร้อม ยังไม่เปิดใช้ ยังไม่มีการส่งเมลรายคน:
 *   1. u.email      อีเมลของคนนั้น (ผู้ดูแลกรอกให้)
 *   2. u.linkKey    กุญแจส่วนตัวของคนนั้น -> /api/auth/link-login เข้าเป็น "คนนั้น" ไม่ใช่หัวหน้ากลาง
 * ⚠ กุญแจนี้ = เข้าระบบได้เลยโดยไม่ต้องใส่รหัส ใครได้เมลต่อก็เข้าเป็นเจ้าของกุญแจได้
 *   จึงต้องมีปุ่มออกกุญแจใหม่ (reset-link) ไว้ตัดของเก่าทิ้งเมื่อเมลหลุด */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/* Supervisor ใส่อีเมลได้ด้วย (15 ต.ค. 2026 — หน้างาน: "ทำให้ Supervisor เพิ่มเมลล์ได้ด้วยได้ไหม")
 * ได้ทุกบัญชียกเว้นผู้ดูแลระบบ รวมของตัวเองและ Supervisor คนอื่น — อีเมลเป็นแค่ "ส่งเมลหัวหน้า/สรุปรายเดือนไปที่ไหน"
 * ⚠ ปลอดภัยเพราะลิงก์ในเมลใช้กุญแจหัวหน้ากลางดอกเดียว (store.linkLeader) ไม่ใช่ u.linkKey ของผู้รับ
 *   ถ้าวันหน้าเปิดส่งลิงก์ส่วนตัวรายคน (u.linkKey) ต้องกลับมาปิดให้ Supervisor แก้อีเมลคนอื่น — ไม่งั้นเปลี่ยนเมลแล้วรับกุญแจเขาได้ */
app.post("/api/users/:username/email", (req, res) => {
  const me = reqUser(req);
  if (!canGrant(me)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบหรือ Supervisor" });
  const u = store.users.find((x) => x.username === req.params.username);
  if (!u) return res.status(404).json({ error: "ไม่พบผู้ใช้" });
  if (!isAdmin(me) && u.role === "admin") return res.status(403).json({ error: "อีเมลของผู้ดูแลระบบ ให้ผู้ดูแลระบบแก้เอง" });
  const email = String((req.body || {}).email || "").trim().toLowerCase();
  if (email && !EMAIL_RE.test(email)) return res.status(400).json({ error: "รูปแบบอีเมลไม่ถูกต้อง" });
  // อีเมลซ้ำกันไม่ได้ — ไม่งั้นเมลฉบับเดียวจะชี้ไปได้สองบัญชี แล้วไม่รู้ว่าลิงก์ควรเป็นของใคร
  if (email && store.users.some((x) => x !== u && (x.email || "").toLowerCase() === email))
    return res.status(400).json({ error: "อีเมลนี้ถูกใช้กับบัญชีอื่นแล้ว" });
  const was = u.email || "";
  if (email) u.email = email; else delete u.email;
  save();
  if (!isAdmin(me)) console.log(`[users] Supervisor ${me.username} ตั้งอีเมล ${u.username}: ${was || "-"} -> ${email || "-"}`);
  res.json({ ok: true, email: u.email || "" });
});
/* ตั้ง "ชื่อที่แสดง" ให้คนอื่น — ผู้ดูแลเท่านั้น (เพิ่ม 11 ก.ย. 2026)
 * เดิมมีแต่ POST /api/auth/profile ซึ่งตั้งได้ **เฉพาะชื่อตัวเอง** และต้องเป็นหัวหน้าขึ้นไป
 * แปลว่าสมาชิกที่ไม่มีในทะเบียน Name_List จะไม่มีใครตั้งชื่อให้ได้เลย ทางเดียวคือ
 * ไปแก้ไฟล์ .xlsx แล้วรีสตาร์ททั้งเซิร์ฟเวอร์ ซึ่งหน้างานทำเองไม่ได้ (หน้างานทัก 11 ก.ย. 2026)
 * ⚠ กฎเดิมยังอยู่: เจ้าตัวที่ต่ำกว่าหัวหน้ายังตั้งชื่อ**ตัวเอง**ไม่ได้ ต้องให้ผู้ดูแลตั้งให้
 *   เพื่อให้ชื่อในใบเช็คย้อนกลับไปหาตัวคนได้จริง ไม่ใช่ชื่อเล่นที่ใครอยากตั้งอะไรก็ได้
 * ⚠ ไม่แตะใบที่บันทึกไปแล้ว — ใบเก็บชื่อไว้ตั้งแต่ตอนเซ็น (ดู operator/created_by) */
app.post("/api/users/:username/name", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const u = store.users.find((x) => x.username === req.params.username);
  if (!u) return res.status(404).json({ error: "ไม่พบผู้ใช้" });
  const name = String((req.body || {}).displayName || "").trim().slice(0, 30);
  /* ลบชื่อที่ตั้งเองออก = กลับไปใช้ชื่อจากทะเบียน — แต่ถ้าไม่มีในทะเบียนจะกลายเป็นไม่มีชื่อ
   * ซึ่งคือปัญหาที่กำลังแก้อยู่พอดี จึงไม่ยอมให้ลบจนไม่เหลือชื่อ */
  if (!name && !empName(u.username))
    return res.status(400).json({ error: "คนนี้ไม่มีชื่อในทะเบียนพนักงาน ลบชื่อออกแล้วจะไม่เหลือชื่อเลย" });
  if (name) u.displayName = name; else delete u.displayName;
  save();
  try { broadcastPresence(); } catch {}
  res.json({ ok: true, displayName: u.displayName || empName(u.username) || "" });
});
app.post("/api/users/:username/reset-link", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const u = store.users.find((x) => x.username === req.params.username);
  if (!u) return res.status(404).json({ error: "ไม่พบผู้ใช้" });
  u.linkKey = newToken();     // ของเก่าใช้ไม่ได้ทันที — เมลเก่าที่หลุดออกไปจึงตายไปด้วย
  save();
  res.json({ ok: true });
});
// เปลี่ยน role / อนุมัติ (guest -> member/leader)
app.post("/api/users/:username/role", (req, res) => {
  const me = reqUser(req);
  if (!canGrant(me)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบหรือ Supervisor" });
  const u = store.users.find((x) => x.username.toLowerCase() === req.params.username.toLowerCase());
  if (!u) return res.status(404).json({ error: "ไม่พบผู้ใช้" });
  if (u.role === "admin") return res.status(400).json({ error: "เปลี่ยน role ของ admin ไม่ได้" });
  const deny = grantDeny(me, u);
  if (deny) return res.status(403).json({ error: deny });
  const role = (req.body && req.body.role || "").toString();
  // "supervisor" = หัวหน้า + ธง supervisor (ดู isSupervisor) — ตั้งยศอื่นเมื่อไหร่ ธงหายเอง
  if (!["guest", "member", "leader", "supervisor"].includes(role)) return res.status(400).json({ error: "role ไม่ถูกต้อง" });
  if (role === "supervisor" && !isAdmin(me)) return res.status(403).json({ error: "ตั้ง Supervisor ได้เฉพาะผู้ดูแลระบบ" });
  const was = isSupervisor(u) ? "supervisor" : u.role;
  u.role = role === "supervisor" ? "leader" : role; u.approved = (role !== "guest");
  // ตั้งยศฝั่งช่าง = ย้ายออกจากฝ่ายผลิต (ไม่งั้นบัญชีเดียวมีสองฝ่าย) · ตั้ง guest = คงฝ่ายเดิมไว้ แค่ยังไม่อนุมัติ
  if (role !== "guest" && isProd(u)) { delete u.dept; delete u.prodRole; }
  if (role === "supervisor") u.supervisor = true; else delete u.supervisor;
  save();
  if (!isAdmin(me)) console.log(`[users] Supervisor ${me.username} เปลี่ยนยศ ${u.username}: ${was} -> ${role}`);
  res.json({ ok: true, user: pubUser(u) });
});
/* ย้าย/เพิ่มพื้นที่ของผู้ใช้ (คนย้ายไลน์ สมัครผิดพื้นที่ หรือคนที่ต้องเช็คหลายพื้นที่)
 * รับได้ 2 แบบ: { zone: "SIS" } แบบเดิม หรือ { zones: ["AUTOMATION","SIS"] } หลายพื้นที่
 * เก็บลง u.zones เสมอ และตั้ง u.zone = ตัวแรก ไว้ให้โค้ด/ข้อความเก่าที่อ่านพื้นที่เดียวยังทำงานได้
 * ส่งมาว่างไม่ได้ — บัญชีต้องมีอย่างน้อยหนึ่งพื้นที่ ไม่งั้นจะกลายเป็นบัญชีที่บันทึกอะไรไม่ได้เลย */
app.post("/api/users/:username/zone", (req, res) => {
  const me = reqUser(req);
  if (!canGrant(me)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบหรือ Supervisor" });
  const u = store.users.find((x) => x.username.toLowerCase() === req.params.username.toLowerCase());
  if (!u) return res.status(404).json({ error: "ไม่พบผู้ใช้" });
  const deny = grantDeny(me, u);
  if (deny) return res.status(403).json({ error: deny });
  const b = req.body || {};
  const raw = Array.isArray(b.zones) ? b.zones : [b.zone];
  const zs = [...new Set(raw.map((z) => (z || "").toString().trim().toUpperCase()).filter(Boolean))];
  if (!zs.length) return res.status(400).json({ error: "ต้องเลือกอย่างน้อย 1 พื้นที่" });
  const bad = zs.find((z) => z !== ALL_ZONES && !zoneByCode(z));
  if (bad) return res.status(400).json({ error: `พื้นที่ไม่ถูกต้อง: ${bad}` });
  const old = userZones(u);
  if (!isAdmin(me)) {
    // Supervisor เพิ่ม/เอาออกได้เฉพาะพื้นที่ที่ตัวเองดูแล — พื้นที่อื่นที่เขามีอยู่แล้วคงไว้เหมือนเดิม
    const changed = [...zs.filter((z) => !old.includes(z)), ...old.filter((z) => !zs.includes(z))];
    const no = changed.find((z) => z === ALL_ZONES ? !seesAllZones(me) : !canEditZone(me, z));
    if (no) return res.status(403).json({ error: `พื้นที่ ${no === ALL_ZONES ? "ทุกพื้นที่" : no} ไม่ได้อยู่ในความดูแลของคุณ — ให้ผู้ดูแลระบบติ๊กให้` });
  }
  u.zone = zs[0]; u.zones = zs; save();
  if (!isAdmin(me)) console.log(`[users] Supervisor ${me.username} ตั้งพื้นที่ ${u.username}: ${old.join(",")} -> ${zs.join(",")}`);
  res.json({ ok: true, user: pubUser(u) });
});
/* ===== จัดการคนฝ่ายผลิต — SENIOR / LEADER ของ Production (หน้า /setup → 👥 คน Production) · 23 ต.ค. 2026 =====
 * SENIOR: อนุมัติคนใหม่เป็น MEMBER ได้อย่างเดียว · LEADER: ตั้ง MEMBER / SENIOR / LEADER ได้ · ผู้ดูแลระบบ: ทำได้หมด
 * ⚠ เฉพาะคนที่อยู่พื้นที่เดียวกับตัวเอง (userZones ทับกัน) · แตะบัญชีตัวเองไม่ได้ · SENIOR แตะคนยศ SENIOR/LEADER ไม่ได้
 * ⚠ ลบบัญชี / รีเซ็ตรหัส ยังเป็นของผู้ดูแลระบบเท่านั้น (หน้า /settings) */
const canProdManage = (u) => isAdmin(u) || (prodOK(u) && PROD_RANK[u.prodRole] >= PROD_RANK.senior);
const sameZone = (a, b) => seesAllZones(a) || userZones(b).some((z) => userZones(a).includes(z));
function prodDeny(me, target, want) {
  if (!target || !isProd(target)) return "ไม่ใช่บัญชีฝ่ายผลิต";
  if (isAdmin(me)) return "";
  if (target.username.toLowerCase() === me.username.toLowerCase()) return "แก้ยศของตัวเองไม่ได้";
  if (!sameZone(me, target)) return "คนนี้ไม่ได้อยู่ในพื้นที่ที่คุณดูแล";
  if (me.prodRole === "senior") {
    if (target.approved && PROD_RANK[target.prodRole] >= PROD_RANK.senior) return "SENIOR แก้ยศของ SENIOR / LEADER ไม่ได้ — ให้ LEADER แก้";
    if (want && want !== "member") return "SENIOR ให้ยศได้แค่ MEMBER — ยศ SENIOR / LEADER ให้ LEADER ตั้ง";
  }
  return "";
}
app.get("/api/prod/users", (req, res) => {
  const me = reqUser(req);
  if (!canProdManage(me)) return res.status(403).json({ error: "เฉพาะ SENIOR / LEADER ของ Production หรือผู้ดูแลระบบ" });
  const list = store.users.filter((u) => isProd(u) && !u.guest && (isAdmin(me) || sameZone(me, u)) && (!req.query.zone || seesAllZones(u) || userZones(u).includes(String(req.query.zone))));   // ?zone= = เฉพาะคนของพื้นที่ที่เปิดหน้า Setup อยู่ (18 พ.ย. 2026)
  res.json({ ok: true, me: { username: me.username, prodRole: isAdmin(me) ? "admin" : me.prodRole },
    users: list.map((u) => ({ username: u.username, displayName: u.displayName || empName(u.username), prodRole: u.prodRole || "member",
      approved: !!u.approved, zones: userZones(u), created_at: u.created_at, locked: !!prodDeny(me, u) })) });
});
app.post("/api/prod/users/:username", (req, res) => {
  const me = reqUser(req);
  if (!canProdManage(me)) return res.status(403).json({ error: "เฉพาะ SENIOR / LEADER ของ Production หรือผู้ดูแลระบบ" });
  const u = store.users.find((x) => x.username.toLowerCase() === String(req.params.username || "").toLowerCase());
  const b = req.body || {};
  const op = String(b.op || "");
  const want = op === "rank" || op === "approve" ? String(b.prodRole || "member") : "";
  if (want && !PROD_RANK[want]) return res.status(400).json({ error: "ยศไม่ถูกต้อง" });
  const deny = prodDeny(me, u, want);
  if (deny) return res.status(403).json({ error: deny });
  const was = (u.approved ? u.prodRole : "รออนุมัติ");
  if (op === "approve" || op === "rank") { u.approved = true; u.prodRole = want; }
  else if (op === "suspend") u.approved = false;          // ระงับ/ไม่อนุมัติ — กลับไปรอ (ไม่ลบบัญชี)
  else return res.status(400).json({ error: "ไม่รู้จักคำสั่ง" });
  save();
  console.log(`[users] Production ${me.username} ตั้ง ${u.username}: ${was} -> ${u.approved ? u.prodRole : "ระงับ"}`);
  res.json({ ok: true });
});
/* ผู้ดูแลรีเซ็ตรหัสให้ (กรณี "ลืมรหัส") - ตั้งรหัสชั่วคราวให้ แล้วบังคับให้เจ้าตัวตั้งใหม่ตอน login
 * ไม่ส่งรหัสไปทางไหนทั้งนั้น ผู้ดูแลอ่านจากหน้าจอแล้วบอกเจ้าตัวเอง */
app.post("/api/users/:username/reset-password", (req, res) => {
  const me = reqUser(req);
  if (!isAdmin(me)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const u = store.users.find((x) => x.username.toLowerCase() === req.params.username.toLowerCase());
  if (!u) return res.status(404).json({ error: "ไม่พบผู้ใช้" });
  if (u.guest) return res.status(400).json({ error: "บัญชีผู้เยี่ยมชมไม่มีรหัสผ่าน" });
  // ตั้งเองก็ได้ ไม่ตั้งก็สุ่มให้
  const want = ((req.body || {}).password || "").toString().trim();
  if (want) { const bad = pwProblem(want); if (bad) return res.status(400).json({ error: bad }); }
  const pw = want || tempPassword();
  u.pass = hashPw(pw);
  u.mustChangePw = true;                 // เข้ามาแล้วต้องตั้งรหัสใหม่ก่อนใช้งาน
  u.pwResetAt = new Date().toISOString();
  u.pwResetBy = me.username;
  const kicked = dropSessionsOf(u.username, null);   // เตะออกหมด รวมเครื่องที่ค้างอยู่
  loginFails.delete(loginKey(u.username, req.ip));   // เคยพิมพ์ผิดจนโดนหน่วง -> ล้างให้ด้วย
  save();
  console.log(`[auth] ${me.username} รีเซ็ตรหัสให้ ${u.username} (เตะออก ${kicked})`);
  res.json({ ok: true, username: u.username, password: pw, kicked });
});

app.delete("/api/users/:username", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const uname = req.params.username;
  if (uname.toLowerCase() === "nonnya") return res.status(400).json({ error: "ลบผู้ดูแลระบบหลักไม่ได้" });
  store.users = store.users.filter((u) => u.username.toLowerCase() !== uname.toLowerCase());
  save(); res.json({ ok: true });
});

// ---------- Server info (LAN URLs for QR) ----------
function lanURLs() {
  const nets = os.networkInterfaces();
  const urls = [];
  for (const name of Object.keys(nets))
    for (const net of nets[name])
      if (net.family === "IPv4" && !net.internal) urls.push(`http://${net.address}:${PORT}`);
  return urls;
}
/* หน้าเว็บใช้ https urls ตรงจุดเดียว: ตอนกล้องเปิดไม่ได้ จะได้บอกได้ว่า
 * "เปลี่ยนไปเปิดลิงก์นี้แล้วกล้องจะใช้ได้" แทนที่จะบอกแค่ว่าใช้ไม่ได้ (ดู shots.js) */
app.get("/api/server-info", (req, res) => res.json({
  urls: lanURLs(), port: PORT,
  https: !!httpsOptions(), httpsPort: HTTPS_PORT,
  httpsUrls: httpsOptions() ? lanURLs().map((u) => u.replace(/^http:/, "https:").replace(/:\d+$/, ":" + HTTPS_PORT)) : [],
}));

// ---------- Guide images per machine ----------
// store.guides = { ICT: [ {id, file, caption} ], ... }
app.get("/api/guides", (req, res) => res.json(store.guides || {}));
app.get("/api/guides/:machine", (req, res) => res.json((store.guides || {})[req.params.machine] || []));

/* ---------- รูปคู่มือ: ใช้กับ "เครื่องที่ใบเหมือนกัน" พร้อมกันได้ (14 ก.ย. 2026) ----------
 * หน้างานสั่ง: ALL MACHINE มีเครื่องเหมือนกันหลายเครื่อง เปลี่ยนรูปอันนึงอยากให้อันที่เลือกเปลี่ยนตาม
 * ⚠ เหมือนกัน = **ข้อในใบเหมือนกันทุกข้อ** (เลขข้อ + ชื่อข้อ + ข้อย่อย) ไม่ใช่กลุ่ม/ยี่ห้อเดียวกัน
 *   25 จาก 38 กลุ่มของ ALL MACHINE มีหลายใบในกลุ่มเดียว (FCT Alpha 35 เครื่อง ใบ 19 แบบ)
 *   รูปผูกกับเลขข้อ ถ้าจับด้วยกลุ่ม รูปจะไปติดผิดข้อของอีกเครื่อง
 * ⚠ ไม่เอา spec มาเทียบ — ใบเดียวกันที่ตั้งค่าแรงดันลมต่างกันยังเป็นจุดตรวจเดียวกัน ใช้รูปเดียวกันได้
 * ⚠ เทียบเฉพาะในพื้นที่เดียวกัน และข้ามเครื่องที่ซ่อนไว้ */
const formSig = (code) => JSON.stringify((CHECKLISTS[code] || []).map((i) => [String(i.no), String(i.item || ""),
  (i.subs || []).map((x) => [String(x.no), String(x.label || x.item || "")])]));
function sameFormMachines(code) {
  const me = MACHINES.find((m) => m.code === code);
  if (!me || !(CHECKLISTS[code] || []).length) return [];
  const sig = formSig(code);
  return MACHINES.filter((m) => m.code !== code && m.zone === me.zone && !m.hidden && formSig(m.code) === sig);
}
/* รับรายชื่อ "also" จากหน้าเว็บ — กรองให้เหลือเฉพาะเครื่องที่ใบเหมือนกันจริง
 * หน้าเว็บส่งอะไรมาก็ตาม จะไม่มีทางไปแตะรูปของเครื่องที่ใบคนละแบบ */
function alsoTargets(code, also, u) {
  if (!Array.isArray(also) || !also.length) return [];
  const ok = new Set(sameFormMachines(code).map((m) => m.code));
  return [...new Set(also.map(String))].filter((c) => ok.has(c) && (!u || canEditZone(u, zoneOfMachine(c))));
}
/* รูปคู่มือ (Daily + PM) เพิ่ม/แก้/ลบ — หัวหน้า (Leader / Supervisor) ของพื้นที่นั้น + ผู้ดูแลระบบ ไม่ต้องใส่รหัสแอดมิน (16 ต.ค. 2026)
 * หน้างาน: "ลืมรหัส Admin ตรงรูปคู่มือที่ใส่รูปได้ เอารหัส admin ออกไปเลย เพราะ supervisor and leader จะได้ลงได้"
 * ⚠ เช็ครหัสเครื่องว่ามีจริงด้วย — รหัสเครื่องไปอยู่ในชื่อไฟล์รูป (เดิมรหัสแอดมินกันไว้ชั้นหนึ่ง)
 * ⚠ "ใช้กับเครื่องที่ใบเหมือนกัน" (also) กรองเฉพาะเครื่องในพื้นที่ที่คนนี้แก้ได้ (alsoTargets / pmAlsoTargets รับ u) */
function guideDeny(req, res, machine, pm) {
  const u = reqUser(req);
  if (!canApprove(u)) { res.status(403).json({ error: "เพิ่ม/แก้รูปคู่มือได้เฉพาะหัวหน้า / Supervisor / ผู้ดูแลระบบ" }); return true; }
  const code = String(machine || "");
  if (!/^[A-Za-z0-9_-]+$/.test(code) || (pm ? !PM_CHECKLISTS[code] : !machineKnown(code))) { res.status(400).json({ error: "ไม่พบเครื่องนี้" }); return true; }
  if (!canApproveZone(u, zoneOfMachine(code))) { approveDeny(res, u, zoneOfMachine(code)); return true; }
  return false;
}
/* ไฟล์รูปยังมีคนใช้อยู่ไหม — รูปที่ดึงมาจากฟอร์มใช้ไฟล์เดียวกันหลายเครื่อง
 * ⚠ เดิมลบ/เปลี่ยนรูปแล้ว unlink ทันที = รูปของเครื่องพี่น้องแตกหมด (บั๊กเจอ 14 ก.ย. 2026) */
function guideFileInUse(file) {
  return Object.values(store.guides || {}).some((l) => (l || []).some((g) => g.file === file))
    || Object.values((pmStore && pmStore.guides) || {}).some((l) => (l || []).some((g) => g.file === file));
}
function dropGuideFileIfUnused(file) {
  if (file && !guideFileInUse(file)) { try { fs.unlinkSync(path.join(UPLOAD_DIR, file)); } catch {} }
}
/* ---------- ก๊อปรูปคู่มือ "ทั้งเครื่อง" ไปเครื่องที่ใบเหมือนกัน (20 พ.ย. 2026) ----------
 * หน้างาน: "อยากให้ copy รูปทั้งหมดได้มาใส่ใบเช็ค เช่น Aurotek AUO4000 No.39 ไปใส่ 40 แล้วมันต้องใส่ทีละรูปมันช้า"
 * (No.38/40/41/42 สร้างจากเว็บด้วย copyFrom CUT39 → ใบเหมือนกันทุกข้อ แต่รูปคู่มือไม่ได้ติดมา = 0 รูป)
 * ⚠ ปลายทางต้องผ่าน alsoTargets / pmAlsoTargets (ใบเหมือนกันทุกข้อ + พื้นที่ที่คนนี้แก้ได้) — รูปผูกเลขข้อ
 *   ใบคนละแบบ ข้อ 3 ไม่ใช่จุดเดียวกัน รูปจะติดผิดข้อ
 * ⚠ ใช้ไฟล์เดียวกัน ไม่ก๊อปไฟล์ซ้ำ (เหมือนรูปที่ดึงจากฟอร์ม) · เพิ่มอย่างเดียว ไม่ลบ/ไม่ทับรูปเดิมของปลายทาง
 * ⚠ รูปที่ปลายทางมีอยู่แล้ว (ไฟล์เดียวกัน + ข้อเดียวกัน) ข้าม — กดซ้ำได้ ไม่ซ้อน */
function copyGuideList(G, src, targets, nextId) {
  /* ต้นทางมีรูปซ้ำในตัวเองได้ (CUT39 ข้อ 3 ไฟล์เดียวกัน 2 แถว) — ใส่ครั้งเดียว นับแยกเป็น dup ไม่ปนกับ had */
  const seen = new Set(), from = [];
  (G[src] || []).forEach((g) => { const k = g.file + "|" + String(g.itemNo || ""); if (!seen.has(k)) { seen.add(k); from.push(g); } });
  const dup = (G[src] || []).length - from.length;
  let added = 0, had = 0;
  targets.forEach((c) => {
    const cl = G[c] = G[c] || [];
    from.forEach((g) => {
      if (cl.some((x) => x.file === g.file && String(x.itemNo || "") === String(g.itemNo || ""))) { had++; return; }
      cl.push({ id: nextId(), file: g.file, caption: g.caption || "", itemNo: g.itemNo || "", v: g.v || 0 });
      added++;
    });
  });
  return { added, had, dup };
}
app.post("/api/guides/:machine/copy-to", (req, res) => {
  if (guideDeny(req, res, req.params.machine, false)) return;   // ต้นทาง = เครื่องนี้ · หัวหน้า/Supervisor ของพื้นที่
  const m = req.params.machine;
  if (!(store.guides[m] || []).length) return res.status(400).json({ error: "เครื่องต้นทางยังไม่มีรูปคู่มือให้ก๊อป" });
  const to = alsoTargets(m, (req.body || {}).to, reqUser(req));
  if (!to.length) return res.status(400).json({ error: "ยังไม่ได้เลือกเครื่อง หรือเครื่องที่เลือกใบเช็คไม่เหมือนกัน" });
  const r = copyGuideList(store.guides, m, to, () => ++store.seq);
  save(); broadcast();
  res.json({ ok: true, machines: to.length, ...r });
});
/* รายชื่อเครื่องที่ใบเหมือนกัน · ?id= = บอกด้วยว่าเครื่องไหน "มีรูปนี้อยู่" (ไฟล์เดียวกัน)
 * หรือ "มีรูปผูกกับข้อเดียวกัน" — ให้หน้าเว็บบอกผู้ใช้ก่อนกดว่าจะเกิดอะไรกับเครื่องไหน */
app.get("/api/guides-same-form/:machine", (req, res) => {
  const code = req.params.machine;
  const g = (store.guides[code] || []).find((x) => x.id === +req.query.id);
  res.json(sameFormMachines(code).map((m) => {
    const list = store.guides[m.code] || [];
    return { code: m.code, name: m.name, n: list.length,   // n = มีรูปคู่มือกี่รูป (ปุ่มก๊อปรูปทั้งหมด)
      sameFile: !!(g && list.some((x) => x.file === g.file)),
      sameItem: !!(g && g.itemNo && list.some((x) => String(x.itemNo) === String(g.itemNo))) };
  }));
});

app.post("/api/guides/:machine", (req, res) => {
  const { password, dataUrl, caption, itemNo } = req.body || {};
  if (guideDeny(req, res, req.params.machine, false)) return;   // หัวหน้า/Supervisor ของพื้นที่ — ไม่ใช้รหัสแอดมินแล้ว
  const m = req.params.machine;
  if (!dataUrl || !/^data:image\//.test(dataUrl)) return res.status(400).json({ error: "ไฟล์รูปไม่ถูกต้อง" });
  const match = dataUrl.match(/^data:image\/(\w+);base64,(.+)$/);
  if (!match) return res.status(400).json({ error: "รูปแบบรูปไม่ถูกต้อง" });
  const ext = match[1] === "jpeg" ? "jpg" : match[1];
  const buf = Buffer.from(match[2], "base64");
  if (buf.length > 8 * 1024 * 1024) return res.status(400).json({ error: "รูปใหญ่เกิน 8MB" });
  const id = ++store.seq;
  const file = `guide_${m}_${id}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
  store.guides[m] = store.guides[m] || [];
  store.guides[m].push({ id, file, caption: (caption || "").toString().slice(0, 200), itemNo: (itemNo || "").toString() });
  /* เครื่องที่ใบเหมือนกันที่ผู้ใช้ติ๊กมา — ใช้ไฟล์เดียวกัน ไม่ก๊อปรูปซ้ำ (เหมือนรูปที่ดึงจากฟอร์ม) */
  const also = alsoTargets(m, (req.body || {}).also, reqUser(req));
  also.forEach((c) => {
    store.guides[c] = store.guides[c] || [];
    store.guides[c].push({ id: ++store.seq, file, caption: (caption || "").toString().slice(0, 200), itemNo: (itemNo || "").toString() });
  });
  save(); broadcast();
  res.json({ ok: true, id, file, also: also.length });
});

app.delete("/api/guides/:machine/:id", (req, res) => {
  const { password } = req.body || {};
  if (guideDeny(req, res, req.params.machine, false)) return;   // หัวหน้า/Supervisor ของพื้นที่ — ไม่ใช้รหัสแอดมินแล้ว
  const m = req.params.machine, id = +req.params.id;
  const list = store.guides[m] || [];
  const g = list.find((x) => x.id === id);
  store.guides[m] = list.filter((x) => x.id !== id);
  /* เครื่องที่เลือก: ลบเฉพาะรูปที่เป็น **ไฟล์เดียวกัน** เท่านั้น
   * ⚠ ไม่ลบรูปอื่นที่ผูกข้อเดียวกันแต่เป็นคนละรูป — ลบแล้วเอาคืนไม่ได้ ห้ามเดา */
  let alsoN = 0;
  if (g) alsoTargets(m, (req.body || {}).also, reqUser(req)).forEach((c) => {
    const before = (store.guides[c] || []).length;
    store.guides[c] = (store.guides[c] || []).filter((x) => x.file !== g.file);
    if (store.guides[c].length < before) alsoN++;
  });
  if (g) dropGuideFileIfUnused(g.file);   // ⚠ ไฟล์เดียวกันอาจยังใช้อยู่ที่เครื่องอื่น
  save(); broadcast();
  res.json({ ok: true, also: alsoN });
});
app.put("/api/guides/:machine/:id", (req, res) => {
  const { password, caption, itemNo, dataUrl } = req.body || {};
  if (guideDeny(req, res, req.params.machine, false)) return;   // หัวหน้า/Supervisor ของพื้นที่ — ไม่ใช้รหัสแอดมินแล้ว
  const m = req.params.machine, id = +req.params.id;
  const list = store.guides[m] || [];
  const g = list.find((x) => x.id === id);
  if (!g) return res.status(404).json({ error: "ไม่พบรูป" });
  const oldFile = g.file, oldItem = String(g.itemNo || "");   // ไว้หารูปตัวเดียวกันในเครื่องที่เลือก
  // ถ้ามีรูปใหม่ส่งมา -> เขียนทับไฟล์เดิม
  if (dataUrl) {
    const match = String(dataUrl).match(/^data:image\/(\w+);base64,(.+)$/);
    if (!match) return res.status(400).json({ error: "รูปแบบรูปไม่ถูกต้อง" });
    const buf = Buffer.from(match[2], "base64");
    if (buf.length > 8 * 1024 * 1024) return res.status(400).json({ error: "รูปใหญ่เกิน 8MB" });
    const ext = match[1] === "jpeg" ? "jpg" : match[1];
    /* ⚠ ชื่อไฟล์ใหม่ต้องไม่ซ้ำของเดิมเสมอ — ไฟล์เดิมอาจเป็นไฟล์ที่เครื่องอื่นใช้ร่วมอยู่
     * เขียนทับชื่อเดิมเท่ากับเปลี่ยนรูปของเครื่องที่ไม่ได้เลือกไปด้วย */
    const file = `guide_${m}_${id}_${Date.now()}.${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
    g.file = file;
    g.v = (g.v || 0) + 1; // เวอร์ชัน กันแคชเบราว์เซอร์
  }
  if (caption !== undefined) g.caption = (caption || "").toString().slice(0, 200);
  if (itemNo !== undefined) g.itemNo = (itemNo || "").toString();
  /* เครื่องที่เลือก: หารูปตัวเดียวกัน แล้วเปลี่ยนให้เหมือนกัน
   *   1. ไฟล์เดียวกัน (รูปที่ดึงจากฟอร์ม/ที่เคยใส่พร้อมกัน) -> เปลี่ยนทุกตัวที่ตรง
   *   2. ไม่มีไฟล์เดียวกัน แต่มีรูปผูกข้อเดิม "รูปเดียว" -> เปลี่ยนตัวนั้น (ใส่แยกกันไว้คนละไฟล์)
   *   3. ไม่มีรูปของข้อนั้นเลย -> เพิ่มให้ (ผู้ใช้เลือกเครื่องนั้นมาเอง = อยากให้มีรูปนี้)
   *      ⚠ 20 พ.ย. 2026 เดิมต้องมีรูปใหม่ด้วยถึงจะเพิ่ม — กดแก้แค่ข้อ/คำอธิบายแล้วติ๊ก No.40 = "ข้าม" พร้อมข้อความ
   *        ว่า "มีหลายรูป" ซึ่งไม่จริง (No.40 ไม่มีรูปเลย) หน้างาน: "ทำไมมันห้ามใส่ก็ไม่รู้งง"
   *   ⚠ ข้อเดิมมีหลายรูปคนละไฟล์ -> ข้าม ไม่เดาว่าจะทับตัวไหน (นับกลับไปบอกผู้ใช้) */
  let alsoDone = 0, alsoSkip = 0;
  alsoTargets(m, (req.body || {}).also, reqUser(req)).forEach((c) => {
    const cl = store.guides[c] = store.guides[c] || [];
    let hits = cl.filter((x) => x.file === oldFile);
    if (!hits.length && oldItem) {
      const sameItem = cl.filter((x) => String(x.itemNo || "") === oldItem);
      if (sameItem.length === 1) hits = sameItem;
      else if (sameItem.length > 1) { alsoSkip++; return; }
    }
    if (!hits.length) {
      cl.push({ id: ++store.seq, file: g.file, caption: g.caption || "", itemNo: g.itemNo || "", v: g.v || 0 });
      alsoDone++; return;
    }
    hits.forEach((x) => {
      const prev = x.file;
      if (dataUrl) { x.file = g.file; x.v = (x.v || 0) + 1; }
      if (caption !== undefined) x.caption = g.caption;
      if (itemNo !== undefined) x.itemNo = g.itemNo;
      if (prev !== x.file) dropGuideFileIfUnused(prev);
    });
    alsoDone++;
  });
  if (dataUrl) dropGuideFileIfUnused(oldFile);   // ⚠ ลบเฉพาะถ้าไม่มีเครื่องไหนใช้ไฟล์เดิมแล้ว
  save(); broadcast();
  res.json({ ok: true, file: g.file, v: g.v || 0, also: alsoDone, skipped: alsoSkip });
});
app.get("/api/checklists", (req, res) => res.json(CHECKLISTS));

/* ---------- รหัสลับใน QR ของเครื่อง ----------
 * QR ของเครื่องเคยฝัง "รหัสเครื่องตัวจริง" ไว้ในลิงก์ (…?m=ICT&k=ICT1234) พอส่องด้วยกล้องมือถือ
 * ลิงก์จะเด้งขึ้นมาให้เห็นเต็ม ๆ ใครเดินผ่านก็อ่านรหัสเครื่องได้หมด
 * ตอนนี้ QR ฝัง "โทเคน" สุ่มแทน — เปิดใบเช็คได้เหมือนเดิม แต่ไม่บอกว่ารหัสเครื่องคืออะไร
 * โทเคนเป็นของใครของมันต่อเครื่อง เปลี่ยนใหม่ได้โดยไม่ต้องแก้รหัสที่คนพิมพ์ (แล้วต้องพิมพ์ QR ใหม่) */
function qrTokenOf(machine, regen) {
  store.qrTokens = store.qrTokens || {};
  if (regen || !store.qrTokens[machine]) {
    const A = "abcdefghijkmnpqrstuvwxyz23456789";
    let t = "";
    for (let i = 0; i < 14; i++) t += A[crypto.randomBytes(1)[0] % A.length];
    store.qrTokens[machine] = t;
    save();
  }
  return store.qrTokens[machine];
}
// รหัสที่ส่งมาใช้ได้ไหม — รับได้ทั้งรหัสที่คนพิมพ์ กับโทเคนที่มากับ QR
function passcodeOK(machine, given) {
  const need = store.passcodes[machine];
  if (!need) return true;
  const g = (given || "").toString();
  return g === need || (!!store.qrTokens[machine] && g === store.qrTokens[machine]);
}

// ---------- Machine passcodes (require code to save a record) ----------
// store.passcodes = { ICT: "1234", ... }  (empty/absent = no passcode required)
// GET: return which machines have a passcode set (never expose the codes)
app.get("/api/passcodes", (req, res) => {
  const out = {};
  MACHINES.forEach((m) => { out[m.code] = !!(store.passcodes[m.code]); });
  res.json(out);
});
// set/clear a machine passcode (admin only)
app.post("/api/passcodes", (req, res) => {
  const { password, machine, code } = req.body || {};
  if (!adminPwOK(password)) return res.status(403).json({ error: "รหัสแอดมินไม่ถูกต้อง" });
  if (!MACHINES.find((m) => m.code === machine)) return res.status(400).json({ error: "ไม่พบเครื่อง" });
  const c = (code || "").toString().trim();
  /* 2 ต.ค. 2026 หน้างาน: "บังคับต่อไปนี้ต้องมี QR และรหัสเครื่อง" — เดิมเว้นว่างแล้วบันทึก = ยกเลิกรหัส
   * (เครื่องเปิดโล่ง ใครนั่งที่ไหนก็กรอกใบแทนได้) · ตอนนี้ยกเลิกไม่ได้แล้ว อยากเปลี่ยนก็ตั้งใหม่หรือกดสุ่ม */
  if (!c) return res.status(400).json({ error: "ทุกเครื่องต้องมีรหัส — ยกเลิกรหัสไม่ได้แล้ว (พิมพ์รหัสใหม่ หรือกด 🎲 สุ่มรหัสใหม่)" });
  store.passcodes[machine] = c;
  save();
  res.json({ ok: true, hasCode: true });
});
// verify a machine passcode (used by QR auto-fill & manual entry)
app.post("/api/passcodes/verify", (req, res) => {
  const { machine, code } = req.body || {};
  if (!store.passcodes[machine]) return res.json({ ok: true, required: false });
  res.json({ ok: passcodeOK(machine, code), required: true });
});
/* สุ่มรหัสเครื่องใหม่ทีเดียวหลายเครื่อง (admin + รหัสแอดมิน)
 * รหัสชุดเดิมตั้งตามชื่อเครื่อง (AOI1234 / HEAT1234) เดาข้ามเครื่องได้หมดถ้ารู้อันเดียว
 * ตัวสุ่มใช้ตัวอักษรที่อ่านออกเสียงบอกกันหน้างานได้ ไม่มี 0/O/1/I/l ปนกัน
 * คืนรหัสใหม่กลับไปครั้งเดียวตอนนี้เท่านั้น (ระบบไม่โชว์รหัสซ้ำอีก ต้องกด "แสดง" ทีละเครื่อง) */
app.post("/api/passcodes/randomize", (req, res) => {
  const u = reqUser(req);
  if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const b = req.body || {};
  if (!adminPwOK(b.password)) return res.status(403).json({ error: "รหัสแอดมินไม่ถูกต้อง" });
  const zone = String(b.zone || "ALL").toUpperCase();
  const pick = Array.isArray(b.machines) && b.machines.length
    ? MACHINES.filter((m) => b.machines.includes(m.code))
    : MACHINES.filter((m) => zone === "ALL" || m.zone === zone);
  if (!pick.length) return res.status(400).json({ error: "ไม่มีเครื่องให้สุ่มรหัส" });
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const out = pick.map((m) => {
    let c = "";
    for (let i = 0; i < 6; i++) c += A[crypto.randomBytes(1)[0] % A.length];
    store.passcodes[m.code] = c;
    return { code: m.code, name: m.name, zone: m.zone, passcode: c };
  });
  save();
  broadcast();
  console.log(`[passcode] ${u.username} สุ่มรหัสเครื่องใหม่ ${out.length} เครื่อง (${zone})`);
  res.json({ ok: true, machines: out });
});
// reveal a machine's passcode to rebuild its QR (admin only)
app.post("/api/passcodes/reveal", (req, res) => {
  const { password, machine } = req.body || {};
  if (!adminPwOK(password)) return res.status(403).json({ error: "รหัสแอดมินไม่ถูกต้อง" });
  const code = store.passcodes[machine] || "";
  res.json({ ok: true, code });
});
/* ลิงก์ QR ของทุกเครื่อง (ไว้พิมพ์แปะหน้าเครื่อง) — เฉพาะผู้ดูแลระบบ เพราะลิงก์คือกุญแจ
 * เส้นนี้อ่านอย่างเดียว ไม่มีทางทำให้ QR เก่าใช้ไม่ได้ (ออกโทเคนใหม่ต้องไป POST /api/qr-links/regen) */
app.get("/api/qr-links", (req, res) => {
  const u = reqUser(req);
  if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const zone = String(req.query.zone || "ALL").toUpperCase();
  const only = String(req.query.machine || "");            // ขอทีละเครื่อง (แผงรหัสเครื่องใช้)
  const base = String(req.query.base || "").replace(/\/+$/, "") || (lanURLs()[0] || "");
  // เครื่องที่ซ่อนไว้ไม่ต้องพิมพ์ป้าย (ขอทีละเครื่องด้วย ?machine= ยังได้อยู่ เผื่อต้องใช้)
  const list = MACHINES.filter((m) => (only ? m.code === only : (!m.hidden && (zone === "ALL" || m.zone === zone)))).map((m) => ({
    code: m.code, name: m.name, zone: m.zone, group: m.group,
    hasPass: !!store.passcodes[m.code],
    url: `${base}/automation?m=${encodeURIComponent(m.code)}&k=${encodeURIComponent(qrTokenOf(m.code))}`,
  }));
  /* พื้นที่ที่ใช้ระบบ fixture ไม่มีเครื่องใน MACHINES — ป้าย QR ของมันคือราย fixture
   * ลิงก์ชี้ไป /fixture?zone=..&f=<เลข>&k=<โทเคน> (โครงเดียวกับของเครื่องที่เป็น ?m=&k=)
   * โทเคนคีย์ด้วย "FX:<id>" จึงไม่ชนกับโทเคนของเครื่อง และ regen ของเครื่องไม่กระทบ fixture */
  fixtureApi.zones
    .filter((z) => !only && (zone === "ALL" || z === zone))
    .forEach((z) => {
      fixtureApi.DATA[z].FIXTURES.forEach((f) => {
        list.push({
          // ไม่ส่ง group แล้ว — หน้างานสั่งเอา "รอบ" ออกจากทุกที่ที่แสดง รวมป้าย QR
          code: f.id, name: f.name || "", zone: z, group: "",
          fixture: true,
          hasPass: !!store.passcodes["FX:" + f.id] || !!store.passcodes["FX:" + z],
          url: `${base}/fixture?zone=${encodeURIComponent(z)}&f=${encodeURIComponent(f.id)}&k=${encodeURIComponent(qrTokenOf("FX:" + f.id))}`,
        });
      });
    });
  res.json({ zone, base, urls: lanURLs(), machines: list });
});

/* เก็บรูป QR ลงโฟลเดอร์ "ALL_QR/machine/png/" — หน้าเว็บวาด QR แล้วส่ง PNG (data URL) มาให้เขียนลงไฟล์
 * (ตัววาด QR เป็น lib ฝั่งเบราว์เซอร์ ฝั่ง server ไม่มีตัวสร้าง QR จึงให้หน้าเว็บวาดมาแล้วส่งมา)
 * ชื่อไฟล์ระบบตั้งเองจากรหัส/ชื่อเครื่อง ไม่ได้เอาจากที่ส่งมา — เขียนได้เฉพาะในโฟลเดอร์นี้
 * 16 ก.ย. 2026 ย้ายจาก "QR Machine/" มาอยู่ใต้ ALL_QR/ — ป้าย QR ทุกชนิดรวมไว้ที่เดียว
 * (ดู ALL_QR/README.md · ตัวสร้างไฟล์ HTML คือ make_qr_html.js) */
const QR_ROOT_DIR = path.join(__dirname, "ALL_QR", "machine");
/* โฟลเดอร์ป้ายของเครื่องหนึ่ง (2 ต.ค. 2026 — แยกตามพื้นที่ ALL MACHINE/ICT · AUTOMATION/AUTOMATION 1 · SIS …)
 * เดิมทุกพื้นที่กองอยู่ใน machine/png/ กับ machine/html/ ที่เดียว หน้างานหาของ ALL MACHINE ไม่เจอ */
function qrDirOf(m) {
  const z = zoneByCode(m.zone) || { code: m.zone, name: m.zone };
  const title = String(z.name || z.code);
  return { dir: z.parent && z.parent.name ? `${z.parent.name}/${title}` : title, title };
}
const QR_IMG_DIR = QR_ROOT_DIR;   // คงชื่อเดิมไว้ให้ log/คำตอบของ /api/qr-images
/* ===== ป้าย QR ครบทุกเครื่องทุกพื้นที่ — ระบบทำเอง (2 ต.ค. 2026) =====
 * หน้างาน: "QR ยังทำไม่ครบทุก ZONE ALL MACHINE ก็ไม่มี … ทั้งปกติและ 20*20 mm บังคับต่อไปนี้ต้องมี QR และรหัสเครื่อง
 *          แล้วเก็บ QR ใส่ใน FOLDER เองถ้ามีเครื่องใหม่ · ถ้ามีเครื่องใหม่ให้สร้าง QR อัตโนมัติและสร้างรหัสอัตโนมัติ"
 * ทุก 2 นาที (และ 20 วิหลังเปิดเครื่อง) เทียบลายเซ็นของ (เครื่องที่ไม่ซ่อน · ชื่อ · พื้นที่ · ลิงก์ QR) กับรอบก่อน
 * ต่างเมื่อไหร่ = ส่งรายการให้ `make_qr_html.js --sync` วาดใน process แยก (ไม่บล็อก server)
 *   -> ALL_QR/machine/<พื้นที่>/ : <พื้นที่>.html · <พื้นที่> 20x20mm.html · png/<รหัส> - <ชื่อ>.png
 * เครื่องใหม่จากหน้าเว็บ / ชื่อเปลี่ยน / ออกโทเคนใหม่ / IP เปลี่ยน = ไฟล์ตามมาเองภายใน ~2 นาที
 * ⚠ ไม่มี IP ของ LAN (สายหลุดตอนบูต) = ข้ามรอบนั้น — ไม่งั้นป้ายทั้งโรงงานถูกวาดใหม่เป็นลิงก์ localhost
 * ⚠ log แค่จำนวน ไม่พิมพ์ลิงก์ (ลิงก์ = กุญแจ) */
let _qrSyncSig = "", _qrSyncBusy = false, _qrSyncT = 0;
function qrSyncInput() {
  const base = lanURLs()[0];
  if (!base) return null;
  ensureMachinePasscodes(); ensureMachineQrTokens();   // ทุกเครื่องต้องมีทั้งรหัสและโทเคนก่อนทำป้าย
  const machines = MACHINES.filter((m) => !m.hidden && zoneByCode(m.zone)).map((m) => ({
    code: m.code, name: m.name, group: m.group, ...qrDirOf(m),
    url: `${base}/automation?m=${encodeURIComponent(m.code)}&k=${encodeURIComponent(qrTokenOf(m.code))}`,
  }));
  return { base, machines };
}
function qrSync(force) {
  if (_qrSyncBusy) return;
  const input = qrSyncInput();
  if (!input) return;
  const json = JSON.stringify(input);
  const s = crypto.createHash("sha1").update(json).digest("hex");
  if (!force && s === _qrSyncSig) return;
  _qrSyncBusy = true;
  const cp = require("child_process").spawn(process.execPath, [path.join(__dirname, "make_qr_html.js"), "--sync"],
    { cwd: __dirname, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  let out = "", err = "";
  cp.stdout.on("data", (d) => { out += d; });
  cp.stderr.on("data", (d) => { err += d; });
  cp.on("error", (e) => { _qrSyncBusy = false; console.log("[qr] ทำป้าย QR อัตโนมัติไม่ได้: " + e.message); });
  cp.on("close", (code) => {
    _qrSyncBusy = false;
    if (code !== 0) { console.log("[qr] ทำป้าย QR อัตโนมัติล้ม: " + String(err).split("\n")[0].slice(0, 200)); return; }
    _qrSyncSig = s;
    try {
      const r = JSON.parse(String(out).trim().split("\n").pop());
      if (r.png || r.zones) console.log(`[qr] ป้าย QR อัตโนมัติ: วาดรูปใหม่ ${r.png} เครื่อง · แผ่นพิมพ์ ${r.zones} พื้นที่ (ทั้งหมด ${r.machines} เครื่อง) -> ALL_QR/machine/`);
    } catch {}
  });
  cp.stdin.end(json);
}
const qrSyncSoon = () => { clearTimeout(_qrSyncT); _qrSyncT = setTimeout(() => qrSync(), 3000); };
setTimeout(() => qrSync(true), 20000);
setInterval(() => qrSync(), 2 * 60e3);

/* ปุ่ม "💾 บันทึกรูปลงโฟลเดอร์" ของหน้า /qr-print — ตั้งแต่ 2 ต.ค. 2026 server วาดเองครบทุกพื้นที่แล้ว (qrSync)
 * ปุ่มนี้จึงแค่สั่งให้ทำรอบใหม่ทันที (รูปที่หน้าเว็บส่งมาไม่ได้ใช้แล้ว — สองที่เขียนไฟล์เดียวกันจะทับกันไปมา) */
app.post("/api/qr-images", (req, res) => {
  const u = reqUser(req);
  if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const imgs = Array.isArray((req.body || {}).images) ? req.body.images : [];
  qrSync(true);
  console.log(`[qr] ${u.username} สั่งทำป้าย QR ลงโฟลเดอร์ใหม่ทันที`);
  res.json({ ok: true, saved: imgs.length || MACHINES.filter((m) => !m.hidden).length, skipped: [], dir: QR_IMG_DIR });
});

/* ออกโทเคนใน QR ใหม่ — ป้ายที่พิมพ์แปะไว้แล้วจะใช้ไม่ได้ทันที ต้องพิมพ์ใหม่ทั้งพื้นที่
 * จึงต้องใส่รหัสแอดมินด้วย ไม่ใช่แค่เป็น admin (กันเผลอกดบนเครื่องที่ล็อกอินค้างไว้)
 * คนละเรื่องกับ /api/passcodes/randomize ที่เปลี่ยนเฉพาะรหัสที่คนพิมพ์ (QR ไม่กระทบ) */
app.post("/api/qr-links/regen", (req, res) => {
  const u = reqUser(req);
  if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const b = req.body || {};
  if (!adminPwOK(b.password)) return res.status(403).json({ error: "รหัสแอดมินไม่ถูกต้อง" });
  const zone = String(b.zone || "ALL").toUpperCase();
  const pick = MACHINES.filter((m) => zone === "ALL" || m.zone === zone);
  if (!pick.length) return res.status(400).json({ error: "ไม่มีเครื่องในพื้นที่นี้" });
  pick.forEach((m) => qrTokenOf(m.code, true));
  qrSyncSoon();   // ป้ายในโฟลเดอร์ต้องเป็นโทเคนใหม่ (ของเก่าใช้ไม่ได้แล้ว)
  console.log(`[qr] ${u.username} ออกโทเคน QR ใหม่ ${pick.length} เครื่อง (${zone}) — ป้ายเก่าใช้ไม่ได้แล้ว`);
  res.json({ ok: true, count: pick.length });
});

/* ===== โหลดป้าย QR หน้าเครื่อง — หัวหน้าขึ้นไป (16 พ.ย. 2026) =====
 * หน้างาน: "เพิ่มปุ่มให้คนไปโหลด QR CODE ได้แต่ให้แค่โหลดนะ สุ่มรหัสหรือตั้งรหัสไม่ต้อง ให้แค่โหลดเอาไปแปะ เอา LEADER ขึ้นไป"
 * ส่งไฟล์ที่ qrSync() วาดไว้แล้วใน ALL_QR/machine/ อย่างเดียว — ไม่ออกโทเคน ไม่แตะรหัสเครื่อง ไม่สั่งวาดใหม่
 * ⚠ ป้าย = กุญแจเข้าใบเช็คของเครื่องนั้น จึงผูกพื้นที่: หัวหน้าได้เฉพาะเครื่องในพื้นที่ที่ตัวเองดูแล (canApproveZone)
 *   ผู้ดูแลระบบได้ทุกพื้นที่ · ทางหาไฟล์มาจากสมุด _auto.json ที่ make_qr_html.js จดไว้ (ไม่รับชื่อไฟล์จาก client)
 * GET /api/qr-files?zone=<รหัสพื้นที่|ALL>          -> รายชื่อเครื่องที่โหลดได้ (มีรูปแล้วหรือยัง)
 * GET /api/qr-files/png?code=<รหัสเครื่อง>           -> รูป PNG ของเครื่องเดียว
 * GET /api/qr-files/zip?zone=<รหัสพื้นที่|ALL>      -> .zip = รูปทุกเครื่อง + แผ่นพิมพ์ปกติ/20×20 มม. ของพื้นที่นั้น */
function qrFilesFor(u, zone) {
  let book = {};
  try { book = JSON.parse(fs.readFileSync(path.join(QR_ROOT_DIR, "_auto.json"), "utf8")); } catch {}
  const inRoot = (rel) => {   // กันทางหลุดออกนอก ALL_QR/machine (สมุดเป็นไฟล์บนดิสก์ — เช็คไว้ไม่เสียหาย)
    const f = path.resolve(QR_ROOT_DIR, String(rel || ""));
    return f.startsWith(path.resolve(QR_ROOT_DIR) + path.sep) && fs.existsSync(f) ? f : null;
  };
  const z = String(zone || "ALL").toUpperCase();
  const list = MACHINES.filter((m) => !m.hidden && zoneByCode(m.zone) && (z === "ALL" || m.zone === z) && canApproveZone(u, m.zone))
    .map((m) => ({ code: m.code, name: m.name, zone: m.zone, dir: qrDirOf(m).dir,
      png: inRoot(((book.png || {})[m.code] || {}).file) }));
  const sheets = [...new Set(list.map((m) => m.dir))]
    .flatMap((d) => (((book.zones || {})[d] || {}).files || []).map(inRoot)).filter(Boolean);
  return { list, sheets };
}
app.get("/api/qr-files", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าขึ้นไป" });
  const { list, sheets } = qrFilesFor(u, req.query.zone);
  res.json({ machines: list.map((m) => ({ code: m.code, name: m.name, zone: m.zone, ready: !!m.png })), sheets: sheets.length });
});
app.get("/api/qr-files/png", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าขึ้นไป" });
  const m = qrFilesFor(u, "ALL").list.find((x) => x.code === String(req.query.code || ""));
  if (!m) return res.status(403).json({ error: "ไม่พบเครื่องนี้ หรือไม่ใช่เครื่องในพื้นที่ที่บัญชีนี้ดูแล" });
  if (!m.png) return res.status(404).json({ error: "ยังไม่มีรูป QR ของเครื่องนี้ — ระบบวาดให้เองภายใน 2 นาที ลองใหม่อีกครั้ง" });
  console.log(`[qr] ${u.username} โหลดป้าย QR ${m.code}`);
  res.download(m.png, path.basename(m.png));
});
app.get("/api/qr-files/zip", async (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าขึ้นไป" });
  const zone = String(req.query.zone || "ALL").toUpperCase();
  const { list, sheets } = qrFilesFor(u, zone);
  const pngs = list.filter((m) => m.png);
  if (!pngs.length && !sheets.length) return res.status(404).json({ error: "ไม่มีป้าย QR ที่บัญชีนี้โหลดได้ในพื้นที่นี้" });
  try {
    const zip = new JSZip();
    const rel = (f) => path.relative(QR_ROOT_DIR, f).split(path.sep).join("/");
    for (const f of sheets) zip.file(rel(f), fs.readFileSync(f));
    for (const m of pngs) zip.file(rel(m.png), fs.readFileSync(m.png));
    const buf = await zip.generateAsync({ type: "nodebuffer", compression: "STORE" });   // PNG บีบแล้ว — ไม่ต้องบีบซ้ำ
    const name = `QR ${zone === "ALL" ? "ทุกพื้นที่" : String((zoneByCode(zone) || {}).name || zone)} ${todayYmd()}.zip`;
    console.log(`[qr] ${u.username} โหลดป้าย QR ทั้งพื้นที่ ${zone} (${pngs.length} รูป · ${sheets.length} แผ่นพิมพ์)`);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="QR.zip"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.end(buf);
  } catch (e) { res.status(500).json({ error: "รวมไฟล์ไม่สำเร็จ: " + e.message }); }
});

// ---------- Export Excel (form layout + embedded guide images) ----------
const TH_MONTHS = ["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน",
  "กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];

// ---- Load template structure config + jszip (memory-safe cell fill) ----
const JSZip = require("jszip");
let TEMPLATE_CFG = {};
try { TEMPLATE_CFG = JSON.parse(fs.readFileSync(path.join(TEMPLATE_DIR, "map.json"), "utf8")); } catch (e) { if (e.code !== "ENOENT") logSwallow("templates/map.json อ่านไม่ออก", e); }

function colLetter(n) { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
function xmlEsc(v) { return String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function colIdx(l) { let n = 0; for (const ch of l) n = n * 26 + (ch.charCodeAt(0) - 64); return n; }

// Inject a "filled result" cell style (thin all-borders + Trebuchet MS size 5, centered)
// into styles.xml; returns { styles, xfId }.
function injectFillStyle(styles) {
  const fontCount = parseInt((styles.match(/<fonts count="(\d+)"/) || [])[1] || "1", 10);
  const borderCount = parseInt((styles.match(/<borders count="(\d+)"/) || [])[1] || "1", 10);
  const xfMatch = styles.match(/<cellXfs count="(\d+)">/);
  const xfCount = parseInt((xfMatch || [])[1] || "1", 10);

  const fontId = fontCount, borderId = borderCount, xfId = xfCount;
  const fontXml = '<font><sz val="5"/><name val="Trebuchet MS"/></font>';
  const borderXml = '<border><left style="thin"><color rgb="FF000000"/></left><right style="thin"><color rgb="FF000000"/></right><top style="thin"><color rgb="FF000000"/></top><bottom style="thin"><color rgb="FF000000"/></bottom><diagonal/></border>';
  const xfXml = `<xf numFmtId="0" fontId="${fontId}" fillId="0" borderId="${borderId}" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>`;

  styles = styles.replace(/<fonts count="\d+"/, `<fonts count="${fontCount + 1}"`).replace("</fonts>", fontXml + "</fonts>");
  styles = styles.replace(/<borders count="\d+"/, `<borders count="${borderCount + 1}"`).replace("</borders>", borderXml + "</borders>");
  styles = styles.replace(/<cellXfs count="\d+">/, `<cellXfs count="${xfCount + 1}">`).replace("</cellXfs>", xfXml + "</cellXfs>");
  return { styles, xfId };
}

// set a cell value (inline string) in a worksheet xml, inserting in column order if absent.
// styleId (optional) sets the cell's s="" so it gets borders+font.
function setCellXml(xml, cellRef, value, styleId) {
  const rowNum = cellRef.match(/\d+/)[0];
  const colN = cellRef.replace(/\d+/, "");
  const sAttr = (styleId != null) ? ` s="${styleId}"` : "";
  const newCell = `<c r="${cellRef}"${sAttr} t="inlineStr"><is><t>${xmlEsc(value)}</t></is></c>`;
  const cellRe = new RegExp(`<c r="${cellRef}"[^>]*?(?:\\/>|>[\\s\\S]*?<\\/c>)`);
  if (cellRe.test(xml)) {
    // keep existing style if the cell already had one and no override requested
    if (styleId == null) {
      const existing = xml.match(cellRe)[0];
      const sm = existing.match(/\ss="(\d+)"/);
      const keep = sm ? ` s="${sm[1]}"` : "";
      return xml.replace(cellRe, `<c r="${cellRef}"${keep} t="inlineStr"><is><t>${xmlEsc(value)}</t></is></c>`);
    }
    return xml.replace(cellRe, newCell);
  }
  const rowRe = new RegExp(`(<row r="${rowNum}"[^>]*>)([\\s\\S]*?)(<\\/row>)`);
  const m = xml.match(rowRe);
  if (!m) return xml; // row not present; skip
  const target = colIdx(colN);
  const parts = [...m[2].matchAll(/<c r="([A-Z]+)\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)];
  let inserted = false, out = "";
  if (parts.length === 0) { out = newCell; inserted = true; }
  else {
    for (const p of parts) {
      const pc = colIdx(p[1]);
      if (!inserted && pc > target) { out += newCell; inserted = true; }
      out += p[0];
    }
    if (!inserted) out += newCell;
  }
  return xml.replace(rowRe, `$1${out}$3`);
}

// ---- Excel-based export: fills the ORIGINAL .xls form via Microsoft Excel (perfect images) ----
let XLS_CFG = {};
try { XLS_CFG = JSON.parse(fs.readFileSync(path.join(TEMPLATE_DIR, "xls_map.json"), "utf8")); } catch (e) { if (e.code !== "ENOENT") logSwallow("templates/xls_map.json อ่านไม่ออก", e); }
/* ฟอร์มของกลุ่มพื้นที่ ALL MACHINE — ต่อเข้าแผนที่เดียวกัน ไม่ได้เขียนลง templates/xls_map.json
 * เพราะแผนที่นั้นถูก "เขียนทับ" ได้จากหน้าเว็บ (อื่นๆ -> เปลี่ยนฟอร์มใบเช็ค) ของเราจะหายไปด้วย
 * แหล่งความจริงของพวกนี้คือ zones/ALLMACHINE/*.json ที่ extract มาจากใบจริง
 * ⚠ ต้องเรียกซ้ำ "ทุกครั้งที่ XLS_CFG ถูกโหลดใหม่" — สองเส้นทางบันทึกฟอร์มจากหน้าเว็บ
 *   เขียน XLS_CFG = map ทับทั้งก้อน ลืมเรียกแล้วฟอร์มของ ALL MACHINE จะหายไปจนกว่าจะรีสตาร์ท */
function mergeAllMachineXls(cfg) {
  cfg._routing = cfg._routing || {};
  Object.assign(cfg, allMachine.XLS_TPL);
  Object.assign(cfg._routing, allMachine.XLS_ROUTING);
  return cfg;
}
mergeAllMachineXls(XLS_CFG);
const XLS_DIR = path.join(__dirname, "templates_xls");
const LOW_DIR = path.join(__dirname, "templates_low"); // ไฟล์ .xls บีบเล็ก สำหรับส่งเมล
const PS_SCRIPT = path.join(__dirname, "xls_fill_excel.ps1");
const LO_WORKER = path.join(__dirname, "xls_fill_worker.py"); // LibreOffice UNO worker (เติม .xls ต้นฉบับ รูปเป๊ะ)

// หา LibreOffice (soffice) + python ที่มากับ LibreOffice (มี uno ในตัว)
function findSoffice() {
  const cands = process.platform === "win32"
    ? ["C:\\Program Files\\LibreOffice\\program\\soffice.exe", "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe"]
    : ["/usr/bin/soffice", "/usr/bin/libreoffice"];
  for (const c of cands) { try { if (fs.existsSync(c)) return c; } catch {} }
  return null;
}
function findLoPython() {
  const cands = process.platform === "win32"
    ? ["C:\\Program Files\\LibreOffice\\program\\python.exe", "C:\\Program Files (x86)\\LibreOffice\\program\\python.exe"]
    : ["/usr/bin/python3"];
  for (const c of cands) { try { if (fs.existsSync(c)) return c; } catch {} }
  return null;
}

// สำรอง 2: ใช้ LibreOffice เติมข้อมูลลง .xls ต้นฉบับ (รูปเป๊ะ) — สำหรับเครื่องที่ไม่มี Excel แต่มี LibreOffice
function exportViaLibreOffice({ res, machine, mname, year, month0 }) {
  return new Promise((resolve) => {
    if (process.platform === "win32" && !EXCEL_MISSING) return resolve(false);   // มี Excel = ไม่ใช้ LibreOffice (ดู runExcelJob)
    const soffice = findSoffice();
    const loPy = findLoPython();
    if (!soffice || !loPy || !fs.existsSync(LO_WORKER)) return resolve(false);
    const built = buildXlsWrites(machine, year, month0);
    if (!built || built.rebuild) return resolve(false);   // สร้างแถวใหม่ (ใบที่ระบบสร้าง) ได้แค่ Excel
    const tplFile = path.join(XLS_DIR, built.file);
    if (!fs.existsSync(tplFile)) return resolve(false);
    const outFile = path.join(os.tmpdir(), `lo_${machine}_${Date.now()}.xls`);
    const jobFile = path.join(os.tmpdir(), `lojob_${machine}_${Date.now()}.json`);
    try { fs.writeFileSync(jobFile, JSON.stringify({ template: tplFile, output: outFile, writes: built.writes, soffice })); }
    catch { return resolve(false); }
    execFile(loPy, [LO_WORKER, jobFile], { timeout: 180000, windowsHide: true }, (err) => {
      try { fs.unlinkSync(jobFile); } catch {}
      if (err || !fs.existsSync(outFile)) return resolve(false);
      const safe = mname.replace(/[\\/:*?"<>|]/g, "");
      const fname = `${safe}_${TH_MONTHS[month0]}_${year + 543}.xls`;
      res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(fname)}`);
      res.setHeader("Content-Type", "application/vnd.ms-excel");
      const stream = fs.createReadStream(outFile);
      stream.pipe(res);
      stream.on("close", () => { try { fs.unlinkSync(outFile); } catch {} });
      resolve(true);
    });
  });
}

/* ===== ใบที่ระบบสร้าง (genForm) ให้หน้าตาเหมือนฟอร์มโรงงาน — 16 ต.ค. 2026 =====
 * หน้างาน: "ฟอร์มที่สร้างใหม่ทำให้คล้ายอันเดิม" — เดิม buildGenDailyBook วาดใบเองด้วย ExcelJS หน้าตาคนละใบกับฟอร์มจริง
 * ตอนนี้: ฟอร์มจริงของเครื่องต้นแบบเป็นแม่แบบ (หัวใบ / สัญลักษณ์ / ช่องลงชื่อ / Format no. เหมือนเดิมทุกอย่าง)
 *   แล้ว xls_fill_excel.ps1 (rebuild) สร้างแถวรายการใหม่ตาม CHECKLISTS ของเครื่องนี้ ก่อนเติมผลด้วยกติกาเดียวกับฟอร์มโรงงาน
 * ต้นแบบ: ฟอร์มของตัวเอง (เครื่องที่มีฟอร์มแต่ติ๊ก "ใบที่ระบบสร้าง") > เครื่องกลุ่มเดียวกัน > พื้นที่เดียวกัน
 *   ไม่มีเลย / ไม่มี Excel = ใบ ExcelJS เดิม (buildGenDailyBook) เหมือนก่อน
 * ⚠ แถวใหม่ต้องคิดแบบเดียวกับ ps1 เป๊ะ: ข้อธรรมดา 1 แถว · ข้อย่อย ≥ 2 = แถวละข้อย่อย · ข้อย่อยตัวเดียว = แถวเดียว (ชื่อต่อท้าย)
 * ⚠ อ่านว่าแถวไหนเป็นข้อแม่จาก subRows ของแผนที่ ("4.1") ไม่ใช่จาก CHECKLISTS ของต้นแบบ — ต้นแบบที่เป็นตัวเอง รายการถูกแก้ไปแล้ว */
/* รูปคู่มือของข้อนั้นลงใบที่ระบบสร้าง (5 พ.ย. 2026 หน้างาน: "ที่เปลี่ยนไปใช้ Form เวลาเปลี่ยนค่าใหม่ใส่รูปให้ด้วย ของทุก ZONE ที่ทำได้")
 * ข้อที่มีข้อย่อยรวมรูปของข้อย่อยด้วย · ไม่เกิน 3 รูปต่อข้อ ช่องในฟอร์มไม่พอ · ไฟล์หาย = ข้าม */
function guideFilesOf(T, machine, no) {
  const n = String(no);
  return (((T === "pm" ? pmStore.guides : store.guides) || {})[machine] || [])
    .filter((g) => g && g.file && (String(g.itemNo) === n || String(g.itemNo).startsWith(n + ".")))
    .map((g) => path.join(UPLOAD_DIR, g.file)).filter((f) => fs.existsSync(f)).slice(0, 3);
}
function genDailyRef(machine) {
  const R = XLS_CFG._routing || {};
  const me = MACHINES.find((x) => x.code === machine) || {};
  const ok = (code) => {
    const r = R[code];
    const t = r && XLS_CFG[r.tpl];
    if (!t || !Array.isArray(t.sheets) || !t.file || r.sheetMachine) return null;
    const sheets = t.sheets.filter((sh) => (!r.sheets || r.sheets.includes(sh.name)) && sh.itemRow && Object.keys(sh.itemRow).length);
    return sheets.length ? { code, routing: r, file: t.file, sheets } : null;
  };
  const order = [machine,
    ...MACHINES.filter((x) => x.code !== machine && !x.hidden && x.group && x.group === me.group).map((x) => x.code),
    ...MACHINES.filter((x) => x.code !== machine && !x.hidden && x.zone === me.zone && x.group !== me.group).map((x) => x.code)];
  for (const c of order) { const r = ok(c); if (r) return r; }
  return null;
}
function genDailyPlan(machine) {
  const items = (CHECKLISTS[machine] || []).filter((it) => !probeForm.isProbeNo(it.no));   // ข้อ P อยู่ใบ F-EN-004 แยก
  if (!items.length || process.platform !== "win32") return null;
  const ref = genDailyRef(machine);
  if (!ref) return null;
  /* รายการตรงกับเครื่องต้นแบบทุกข้อ = ใบเดิมของยี่ห้อนั้นได้เลย ไม่ต้องสร้างแถวใหม่ (4 พ.ย. 2026 หน้างาน: "ใบเก่าให้มาครบ")
   * ไฟล์ละราว 10 วิ แทน 1-4 นาที · เฉพาะฟอร์มที่ระบบเขียนเลขเครื่องลงหัวใบได้ (machineNo) ฟอร์มที่พิมพ์ชื่อเครื่องตายตัวยังต้องสร้างใหม่ */
  if (ref.code !== machine && ref.routing.machineNo != null) {
    const sig = (l) => JSON.stringify(l.map((it) => [String(it.no), String(it.item || "").trim(), (it.subs || []).map((s) => String(s.no))]));
    if (sig(items) === sig((CHECKLISTS[ref.code] || []).filter((it) => !probeForm.isProbeNo(it.no)))) {
      const me = MACHINES.find((x) => x.code === machine) || {};
      const no = (String(me.name || "").match(/(\d+)\s*$/) || [])[1] || "";
      return { ref: ref.code, file: ref.file, sheets: ref.sheets, rebuild: [], keepSheets: ref.sheets.map((x) => x.sheetIndex),
        routing: { ...ref.routing, machineNo: no, gen: 1 } };
    }
  }
  const rebuild = [], sheets = [];
  for (const sh of ref.sheets) {
    const subMap = sh.subRows && !Array.isArray(sh.subRows) ? sh.subRows : {};
    const all = [...Object.values(sh.itemRow), ...Object.values(subMap), ...(Array.isArray(sh.subRows) ? sh.subRows : [])].filter((r) => r != null);
    const first = Math.min(...all), maxRow = Math.max(...all);
    const last = sh.cbRow != null && sh.cbRow > maxRow ? sh.cbRow - 1 : maxRow;
    const parents = new Set(Object.keys(subMap).map((k) => k.split(".")[0]));
    const rows = Object.entries(sh.itemRow).map(([no, r]) => ({ no, r })).sort((a, b) => a.r - b.r);
    const nextOf = (i) => (i + 1 < rows.length ? rows[i + 1].r : last + 1);
    let proto = null, sub = null;
    rows.forEach((x, i) => {
      const span = nextOf(i) - x.r;
      if (proto == null && span === 1 && !parents.has(x.no)) proto = x.r;
      if (!parents.has(x.no)) return;
      const sr = Object.entries(subMap).filter(([k]) => k.split(".")[0] === x.no).map(([, r]) => r).sort((a, b) => a - b);
      // กลุ่มต้นแบบต้องเป็นแถวติดกัน แถวละข้อย่อย เริ่มที่แถวข้อแม่ (ใบ Dust Removal ข้อย่อยละ 2 แถว = ไม่เอา)
      const tight = sr.length >= 2 && sr[0] === x.r && sr.every((r, j) => r === x.r + j) && span === sr.length;
      if (tight && (!sub || sr.length < sub.size)) sub = { start: x.r, size: sr.length };
    });
    if (proto == null) return null;
    let r = first;
    const itemRow = {}, subRows = {};
    const out = items.map((it) => {
      const subs = Array.isArray(it.subs) ? it.subs : [];
      const k = subs.length >= 2 ? subs.length : 1;
      itemRow[String(it.no)] = r;
      subs.forEach((x, i) => { subRows[String(x.no)] = r + (k > 1 ? i : 0); });
      r += k;
      return { no: String(it.no), item: String(it.item || "") + (subs.length === 1 ? " › " + subs[0].label : ""),
        spec: String(it.spec || ""), method: String(it.method || ""), k, subs: k > 1 ? subs.map((x) => String(x.label || "")) : [], imgs: guideFilesOf("daily", machine, it.no) };
    });
    const delta = (r - first) - (last - first + 1);
    const mv = (v) => (v == null ? v : v > last ? v + delta : v);
    const mvCell = (c) => (c && c.row != null ? { ...c, row: mv(c.row) } : c);
    sheets.push({ ...sh, itemRow, subRows, cbRow: mv(sh.cbRow), leaderRow: mv(sh.leaderRow), supRow: mv(sh.supRow),
      noCell: mvCell(sh.noCell), yearCell: mvCell(sh.yearCell), brandCell: mvCell(sh.brandCell), headCell: null });
    // ความสูงแถวข้อย่อยของฟอร์มต้นแบบ — วิธีสำรองของ ps1 (ก๊อปแถวข้อธรรมดาที่สูงกว่ามาก) ใช้ความสูงนี้แทน
    const subH = Object.keys(subMap).length ? Math.min(...Object.values(subMap)) + 1 : null;
    rebuild.push({ sheet: sh.sheetIndex, first, last, proto, day1col: sh.day1col, sub, subH, items: out, machineName: exportName(machine) });
  }
  return { ref: ref.code, file: ref.file, sheets, rebuild, keepSheets: ref.sheets.map((x) => x.sheetIndex),
    routing: { tpl: ref.routing.tpl, gen: 1 } };
}

// Build the list of cell-writes (0-based sheet/row/col) for a machine's records this month
// over = { file, sheets, routing, extra(year, month0) } — ฟอร์มอื่นของเครื่องเดียวกัน (ใบ Probe pin F-EN-004 · buildProbeWrites)
function buildXlsWrites(machine, year, month0, over) {
  const genPlan = !over && genForm("daily", machine) ? genDailyPlan(machine) : null;
  const routing = over ? over.routing : genPlan ? genPlan.routing : (XLS_CFG._routing && XLS_CFG._routing[machine]);
  if (!routing) return null;
  const tcfg = over ? { file: over.file, sheets: over.sheets } : genPlan ? { file: genPlan.file, sheets: genPlan.sheets } : XLS_CFG[routing.tpl];
  if (!tcfg || !tcfg.sheets) return null;
  let sheets = tcfg.sheets;
  if (!over && !genPlan && routing.sheets) sheets = sheets.filter((s) => routing.sheets.includes(s.name));

  // gather records for a given source machine
  function gatherFor(srcMachine) {
    // over.recs = ใบจากที่อื่นที่หน้าตาเหมือนใบ Daily {machine,date,items,operator,approved_by,note} (ใบ Probe PIN กะดึก · 25 พ.ย. 2026)
    const recs = (over && over.recs ? over.recs() : recsOfMonth(year, month0)).filter((rr) => {   // รวมใบเก่าใน DB (ดู "ใบ Daily ช่วงร้อน")
      if (rr.machine !== srcMachine) return false;
      const d = new Date(rr.date + "T00:00:00");
      return d.getFullYear() === year && d.getMonth() === month0;
    });
    const checkerByDay = {};
    const leaderByDay = {};
    const supByDay = {};                 // ชื่อ Supervisor ที่ approve → แถวรายเดือน (ดู stampApprove)
    const results = [];
    const notes = [];                    // บันทึกเพิ่มเติม (ทั้งใบ) รายวัน — ลงกล่อง "บันทึกเพิ่มเติม" ของฟอร์ม
    recs.forEach((rr) => {
      const day = new Date(rr.date + "T00:00:00").getDate();
      const nt = String(rr.note || "").replace(/\s*\r?\n\s*/g, " / ").trim();
      if (nt) notes.push({ day, text: nt });
      const who = rr.operator || rr.created_by || "";
      if (who) checkerByDay[day] = who;
      if (rr.approved_by) leaderByDay[day] = rr.approved_by;   // อนุมัติรายวัน = แถว Leader ( Weekly ) · Supervisor มาจาก supSign ข้างล่าง
      const dn = dualNos(srcMachine);
      (rr.items || []).forEach((it) => {
        const txt = cellTextOf(it, dn.has(String(it.no)));
        if (txt) results.push({ no: String(it.no), day, text: txt, ng: it.result === "X" });
      });
    });
    const defItems = CHECKLISTS[srcMachine] || [];
    // รองรับหลาย subParent: เก็บ index ย่อยแบบต่อเนื่องทุกกลุ่ม (สำหรับ subRows แบบ array เดิม)
    const subIndexByNo = {};
    let si = 0;
    defItems.forEach((it) => { if (it.subs && it.subs.length) it.subs.forEach((s) => { subIndexByNo[String(s.no)] = si++; }); });
    Object.assign(supByDay, supByDayOf(srcMachine, year, month0, recs));   // Supervisor รับรองรายเดือน (store.supSign)
    return { results, checkerByDay, leaderByDay, supByDay, subIndexByNo, notes };
  }

  const writes = [];
  /* บันทึกเพิ่มเติมต่อชีต — ⚠ เฉพาะชีตที่มีข้อความจริง (หน้างานสั่ง "เฉพาะอันที่มี")
   * ส่งเป็นบรรทัดข้อความ ไม่ส่งพิกัด: ฟอร์มแต่ละใบวางกล่องนี้คนละแถว (B20-B40)
   * xls_fill_excel.ps1 จะไล่หาป้าย "บันทึกเพิ่มเติม" ในชีตเอง เหมือนที่หาช่อง "Year :" */
  const notes = [];
  sheets.forEach((sh) => {
    /* ---- หัวใบ: เลขเครื่อง + ปี ----
     * ใบของกลุ่ม ALL MACHINE เป็น "ใบเดียวต่อยี่ห้อ" หน้างานปริ๊นหลายแผ่นแล้วเขียนเลขเครื่อง
     * ลงช่อง No. เอง — ตอน export จึงต้องเขียนให้ ไม่งั้นใบของ FOCUS 1/2/3 หน้าตาเหมือนกันหมด
     * ส่วนปีในหัวใบพิมพ์ไว้ตายตัว ("Year : 2026") พอขึ้นปีใหม่ใบที่ export จะยังเป็นปีเก่า
     * -> เขียนทับด้วยปีของข้อมูลที่ export เสมอ (ขอมา 8 ก.ย. 2026)
     * ฟอร์มไหนไม่ได้บอกตำแหน่งช่องพวกนี้ก็ข้ามไป — ของ AUTOMATION/SIS ไม่มี ไม่กระทบ */
    if (sh.noCell && routing.machineNo != null)
      writes.push({ sheet: sh.sheetIndex, row: sh.noCell.row, col: sh.noCell.col, text: String(routing.machineNo), ng: false });
    if (sh.yearCell)
      writes.push({ sheet: sh.sheetIndex, row: sh.yearCell.row, col: sh.yearCell.col, text: "Year : " + year, ng: false });
    if (sh.brandCell && routing.brand)
      writes.push({ sheet: sh.sheetIndex, row: sh.brandCell.row, col: sh.brandCell.col, text: routing.brand, ng: false });
    /* ใบ ROBOT SOLDERING เลขเครื่องอยู่ช่องเดียวกับชื่อยี่ห้อ ("Machine name : APOLLO no. : ……")
     * เขียนทั้งช่องใหม่ — ใบของ APOLLO No.2 กับ No.3 จะได้ไม่หน้าตาเหมือนกันเป๊ะ */
    // headRaw = ช่องหัวใบเป็นช่องแคบที่ข้อความไหลข้ามไปทางขวา (ใบ Probe pin A3) — ย่อให้พอดีช่อง = ตัวเล็กจนอ่านไม่ออก
    if (sh.headCell && routing.headText)
      writes.push({ sheet: sh.sheetIndex, row: sh.headCell.row, col: sh.headCell.col, text: routing.headText, ng: false,
        ...(routing.headRaw ? { anchor: 1, raw: 1 } : {}) });
    // ถ้าเป็น export รวม (EOL) แต่ละชีตดึงจากเครื่องต้นทางของตัวเอง
    const srcMachine = (routing.sheetMachine && routing.sheetMachine[sh.name]) || machine;
    const { results, checkerByDay, leaderByDay, supByDay, subIndexByNo, notes: dayNotes } = gatherFor(srcMachine);
    const inSheet = dayNotes.filter((x) => x.day >= sh.dayStart && x.day <= sh.dayEnd)
      .sort((a, b) => a.day - b.day)
      .map((x) => `(${x.day}) ${x.text}`);        // รูปแบบเดียวกับใบสำรองที่ระบบวาดเอง
    if (inSheet.length) notes.push({ sheet: sh.sheetIndex, lines: inSheet });
    const subNoToRow = {};
    const _sr = sh.subRows || [];
    const _srIsMap = _sr && !Array.isArray(_sr);
    Object.keys(subIndexByNo).forEach((no) => {
      if (_srIsMap) { if (_sr[no] != null) subNoToRow[no] = _sr[no]; }
      else { const idx = subIndexByNo[no]; if (_sr[idx] != null) subNoToRow[no] = _sr[idx]; }
    });
    results.forEach((w) => {
      if (w.day < sh.dayStart || w.day > sh.dayEnd) return;
      const row = w.no.includes(".") ? subNoToRow[w.no] : (sh.itemRow[w.no] != null ? sh.itemRow[w.no] : sh.itemRow[parseInt(w.no, 10)]);
      if (row == null) return;
      const col = sh.day1col + (w.day - sh.dayStart);
      writes.push({ sheet: sh.sheetIndex, row, col, text: w.text, ng: w.ng });
    });
    if (sh.cbRow != null) {
      Object.keys(checkerByDay).forEach((dayStr) => {
        const day = +dayStr;
        if (day < sh.dayStart || day > sh.dayEnd) return;
        const col = sh.day1col + (day - sh.dayStart);
        writes.push({ sheet: sh.sheetIndex, row: sh.cbRow, col, text: checkerByDay[day], ng: false });
      });
    }
    /* ชื่อ Leader ที่ approve -> แถว leaderRow
     * ในฟอร์มจริงแถวนี้เขียนว่า "Leader ( Weekly )" — หัวหน้าเซ็นสัปดาห์ละครั้ง ไม่ใช่ทุกวัน
     * (ของเดิมเขียนลงทุกคอลัมน์ที่มีการ approve เลยดูเหมือนเซ็นทุกวัน)
     * จึงจับวันที่ approve เข้ากลุ่มตามสัปดาห์ปฏิทิน (อาทิตย์-เสาร์ เหมือนปฏิทินในเว็บ)
     * แล้วเขียนชื่อครั้งเดียวที่คอลัมน์กลางของสัปดาห์นั้น เฉพาะช่วงวันที่อยู่ในชีตนี้
     * (ชีตแบ่งครึ่งเดือน 1-15 / 16-31 สัปดาห์ที่คร่อมรอยต่อจึงถูกตัดตามชีต) */
    if (sh.leaderRow != null) {
      const daysInMonth = new Date(year, month0 + 1, 0).getDate();
      const dayIn = (d) => d >= sh.dayStart && d <= sh.dayEnd && d >= 1 && d <= daysInMonth;

      if (Array.isArray(sh.leaderCols) && sh.leaderCols.length) {
        /* ฟอร์มที่ตีกล่องสัปดาห์มาให้เองแล้ว (ใบของ SIS — "Engineer checker ( Weekly )")
         * leaderCols = คอลัมน์ซ้ายสุดของแต่ละกล่อง (เป็นช่อง merge ในไฟล์)
         * กล่องหนึ่งครอบวันตั้งแต่คอลัมน์ตัวเองไปจนก่อนกล่องถัดไป — ไม่ต้องเดาสัปดาห์เอง */
        sh.leaderCols.forEach((col, i) => {
          const from = sh.dayStart + (col - sh.day1col);
          const nextCol = sh.leaderCols[i + 1];
          const to = nextCol != null ? sh.dayStart + (nextCol - sh.day1col) - 1 : sh.dayEnd;
          let last = null;
          for (let d = from; d <= to; d++) if (dayIn(d) && leaderByDay[d] != null) last = d;
          if (last != null) writes.push({ sheet: sh.sheetIndex, row: sh.leaderRow, col, text: leaderByDay[last], ng: false });
        });
      } else {
        // ฟอร์มที่ไม่ได้ตีกล่อง (ใบของ AUTOMATION) — จับกลุ่มตามสัปดาห์ปฏิทินแล้วลงกลางสัปดาห์
        const weeks = new Map();   // วันอาทิตย์ต้นสัปดาห์ -> วันที่ approve ล่าสุดในสัปดาห์นั้น
        Object.keys(leaderByDay).forEach((dayStr) => {
          const day = +dayStr;
          if (day < sh.dayStart || day > sh.dayEnd) return;
          const sunday = day - new Date(year, month0, day).getDay();   // ติดลบได้ = สัปดาห์คร่อมเดือนก่อน
          const prev = weeks.get(sunday);
          if (prev == null || day > prev) weeks.set(sunday, day);
        });
        weeks.forEach((lastDay, sunday) => {
          // คอลัมน์กลางของสัปดาห์ นับเฉพาะวันที่มีอยู่จริงในเดือนและอยู่ในชีตนี้
          const span = [];
          for (let i = 0; i < 7; i++) { const d = sunday + i; if (dayIn(d)) span.push(d); }
          if (!span.length) return;
          const mid = span[Math.floor((span.length - 1) / 2)];
          const col = sh.day1col + (mid - sh.dayStart);
          writes.push({ sheet: sh.sheetIndex, row: sh.leaderRow, col, text: leaderByDay[lastDay], ng: false });
        });
      }
    }
    /* แถวรายเดือน "Supervisor ( Monthy )" / "Approve By ( Monthly )" — ลงชื่อครั้งเดียวต่อเดือน
     * ที่คอลัมน์ของ "วันล่าสุดที่ Supervisor approve" เฉพาะชีตที่มีวันนั้น (ใบแบ่งครึ่งเดือน = ลงชีตเดียว)
     * anchor:1 = ถ้าช่องนั้นอยู่ในกล่อง merge ให้เขียนที่มุมซ้ายบนของกล่อง (xls_fill_excel.ps1 / xls_fill_worker.py)
     *   ฟอร์มบางแบบตีกล่องเดียวยาวทั้งแถว เขียนลงช่องกลางกล่องตรง ๆ Excel ไม่โชว์
     * supRow มาจาก templates/xls_map.json (.xls) และ zones/ALLMACHINE/*.json — ฟอร์มที่ไม่มีแถวนี้ข้ามเงียบ ๆ */
    if (sh.supRow != null) {
      const days = Object.keys(supByDay).map(Number).filter((d) => d >= sh.dayStart && d <= sh.dayEnd);
      const allDays = Object.keys(supByDay).map(Number);
      const last = allDays.length ? Math.max(...allDays) : null;
      if (last != null && days.includes(last))
        writes.push({ sheet: sh.sheetIndex, row: sh.supRow, col: sh.day1col + (last - sh.dayStart), text: supByDay[last], ng: false, anchor: 1 });
    }
  });

  /* ---- เติม "-" ให้ช่องที่ยังไม่ได้กรอกของวันที่ผ่านมาแล้ว ----
   * ใบที่ส่งให้หัวหน้า/ลูกค้าต้องไม่มีช่องว่างลอย ๆ ช่องว่าง = อ่านไม่ออกว่า "ยังไม่เช็ค" หรือ
   * "ลืมพิมพ์" — เติมขีดให้ทุกช่องที่ไม่มีข้อมูล ทั้งช่องผล O/X และช่องกรอกค่า/ถ่ายรูปเก็บค่า
   * เฉพาะวันที่ถึงแล้วเท่านั้น (วันในอนาคตปล่อยว่างไว้ตามเดิม) และไม่แตะข้อมูลใน DB
   * แถวคนเซ็น (cbRow / leaderRow) ไม่เติม — เว้นว่างไว้ให้เซ็นเองตามเดิม */
  /* ⚠ เคยลองตัดขีดออกตอน export เดือนที่ไม่มีใบเช็คเลย (คิดว่าจะได้ใบเปล่าไว้ปรินต์กรอกมือ)
   * หน้างานสั่งเอากลับเมื่อ 10 ก.ย. 2026 — **ช่องว่างเปล่าไม่ใช่คำตอบ**
   * ใบที่ส่งขึ้นไปต้องอ่านออกว่า "เดือนนั้นไม่มีใครเช็ค" ไม่ใช่ปล่อยว่างให้เดาว่าใบหายหรือลืมพิมพ์
   * เดือนที่ผ่านมาแล้วทั้งเดือนจึงขึ้นขีดเต็มใบ = ถูกแล้ว อย่าไปตัดออกอีก */
  if (over && over.extra) over.extra(year, month0).forEach((w) => writes.push(w));   // ก่อนเติม "-" — ช่องที่มีค่าแล้วไม่โดนขีดทับ
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const daysInMonth = new Date(year, month0 + 1, 0).getDate();
  const taken = new Set(writes.map((w) => w.sheet + ":" + w.row + ":" + w.col));
  sheets.forEach((sh) => {
    const rows = [...new Set([
      ...Object.values(sh.itemRow || {}),
      ...Object.values(sh.subRows && !Array.isArray(sh.subRows) ? sh.subRows : {}),
      ...(Array.isArray(sh.subRows) ? sh.subRows : []),
    ].filter((r) => r != null))];
    if (!rows.length) return;
    const last = Math.min(sh.dayEnd, daysInMonth);
    for (let day = sh.dayStart; day <= last; day++) {
      if (new Date(year, month0, day) > today) break;      // ยังไม่ถึงวันนั้น
      const col = sh.day1col + (day - sh.dayStart);
      rows.forEach((row) => {
        const key = sh.sheetIndex + ":" + row + ":" + col;
        if (taken.has(key)) return;
        taken.add(key);
        writes.push({ sheet: sh.sheetIndex, row, col, text: "-", ng: false });
      });
    }
  });
  return { writes, notes, file: tcfg.file,
    ...(genPlan ? { rebuild: genPlan.rebuild, keepSheets: genPlan.keepSheets, genRef: genPlan.ref } : {}) };
}


/* ===== เปลี่ยนเล่มฟอร์ม PM (เฉพาะผู้ดูแลระบบ) =====
 * โรงงานส่งเล่ม PM ใหม่มาเป็นระยะ (เพิ่มข้อกลางใบ / ย้ายแถว) เดิมต้องมานั่งไล่แก้
 * PM_XLS_MAP ใน pm_book.js ทีละตัวเลข ตอนนี้ derivePmMap อ่านโครงจากไฟล์ให้เอง
 * แล้วเก็บลง templates/pm_map.json (ทับแผนที่ในโค้ด) — ไม่ต้องแก้โค้ด ไม่ต้องรีสตาร์ท
 *
 * ขั้นตอน:  POST /api/pmform/analyze  (ส่งไฟล์ .xlsx ดิบมาเลย) -> คืนสิ่งที่อ่านได้ + รหัสงาน
 *          POST /api/pmform/save     (ยืนยัน + รหัสแอดมิน)   -> ก๊อปเข้า templates_low + เขียนแผนที่
 * ทำแบบเดียวกับฟอร์มใบเช็ค Daily (/api/xlsform/*) แต่ฝั่ง PM ไม่ต้องพึ่ง Excel COM
 * เพราะเล่ม PM เป็น .xlsx อยู่แล้ว อ่าน xml ตรง ๆ ได้ */
const PMFORM_TMP = path.join(os.tmpdir(), "pmform");
const pmformJobs = new Map();   // id -> { file, orig, book, at }

setInterval(() => {            // ลบงานค้างที่เกิน 1 ชั่วโมง
  const cut = Date.now() - 60 * 60 * 1000;
  for (const [id, j] of pmformJobs) {
    if (j.at < cut) { try { fs.unlinkSync(j.file); } catch {} pmformJobs.delete(id); }
  }
}, 15 * 60 * 1000);

// สถานะปัจจุบัน: เล่มไหนใช้ไฟล์อะไรอยู่ + แผนที่มาจากไหน
app.get("/api/pmform", (req, res) => {
  const u = reqUser(req);
  if (!u || !canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้า/ผู้ดูแลระบบ" });
  const books = Object.keys(PM_BOOKS).map((b) => {
    const tpl = findTemplate(PM_TEMPLATE_DIRS, PM_BOOKS[b]);
    const codes = Object.keys(PM_XLS_MAP).filter((c) => (PM_XLS_MAP[c].book || "AUTOMATION") === b);
    return {
      book: b, file: tpl ? path.basename(tpl) : null,
      sizeMB: tpl ? +(fs.statSync(tpl).size / 1048576).toFixed(1) : 0,
      at: tpl ? fs.statSync(tpl).mtime.toISOString() : null,
      machines: codes.length,
      zones: [...new Set(codes.map((c) => zoneOfMachine(c)))],   // หน้า ตั้งค่าพื้นที่ โชว์เฉพาะเล่มของพื้นที่ที่เปิดอยู่
      grid: codes.every((c) => PM_XLS_MAP[c].layout === "grid"),   // ใบทรงตาราง ยังอ่านโครงอัตโนมัติไม่ได้
    };
  });
  res.json({ books, saved: pmMapSaved, check: pmMapCheck, isAdmin: isAdmin(u) });
});

/* อัปโหลดไฟล์ดิบ (application/octet-stream) แล้วอ่านโครง — ยังไม่บันทึกอะไร
 * ไม่ผ่าน express.json เพราะเล่ม PM ใหญ่ถึง 80 MB */
app.post("/api/pmform/analyze", (req, res) => {
  const u = reqUser(req);
  if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const book = String(req.headers["x-book"] || "AUTOMATION").toUpperCase();
  if (!PM_BOOKS[book]) return res.status(400).json({ error: "ไม่รู้จักเล่ม " + book });

  fs.mkdirSync(PMFORM_TMP, { recursive: true });
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  // หน้าเว็บส่งชื่อไฟล์มาแบบ encodeURIComponent (ชื่อเล่มมีเว้นวรรค header ตรง ๆ ไม่ได้)
  let orig = (req.headers["x-file-name"] || "pm.xlsx").toString();
  try { orig = decodeURIComponent(orig); } catch {}
  orig = orig.replace(/[\\/:*?"<>|]/g, "");
  if (!/\.xlsx$/i.test(orig)) return res.status(400).json({ error: "ต้องเป็นไฟล์ .xlsx (เล่ม PM ของโรงงาน)" });
  if (!PM_BOOKS[book].test(orig))
    return res.status(400).json({ error: `ชื่อไฟล์ไม่เข้าคู่กับเล่ม ${book} — ระบบหาไฟล์เล่มนี้ด้วยรูปแบบ ${PM_BOOKS[book]}` });

  const tmp = path.join(PMFORM_TMP, id + ".xlsx");
  const out = fs.createWriteStream(tmp);
  let bytes = 0;
  req.on("data", (c) => { bytes += c.length; });
  req.pipe(out);
  out.on("error", () => res.status(500).json({ error: "บันทึกไฟล์ไม่สำเร็จ" }));
  out.on("finish", async () => {
    if (!bytes) { try { fs.unlinkSync(tmp); } catch {} return res.status(400).json({ error: "ไม่มีไฟล์ส่งมา" }); }
    try {
      const next = await derivePmMap(tmp, { book, checklists: PM_CHECKLISTS });
      if (!Object.keys(next.sheets).length) {
        try { fs.unlinkSync(tmp); } catch {}
        return res.status(400).json({ error: "อ่านโครงใบ PM ในไฟล์นี้ไม่ได้เลย — ไฟล์อาจไม่ใช่เล่มเดียวกัน" });
      }
      pmformJobs.set(id, { file: tmp, orig, book, at: Date.now(), next });
      res.json({
        ok: true, job: id, orig, book, sizeMB: +(bytes / 1048576).toFixed(1),
        machines: Object.keys(next.sheets).length,
        missing: next.missing, extraSheets: next.extraSheets, problems: next.problems,
        rows: diffPmMap(next, PM_CHECKLISTS),
      });
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch {}
      res.status(400).json({ error: "อ่านไฟล์ไม่ได้: " + e.message });
    }
  });
});

/* ยืนยัน: ก๊อปไฟล์เข้า templates_low/ (ของเดิมเปลี่ยนชื่อเก็บไว้) + เขียน pm_map.json
 * + สร้างของที่แปลงจากแผนที่ใหม่ (ช่องกรอกค่า/งานรายปี/ข้อย่อย) + ตรวจซ้ำอีกรอบ
 * addItems = เพิ่มข้อใหม่ที่ฟอร์มมีแต่รายการตรวจเช็ค PM ยังไม่มี ให้เลย */
app.post("/api/pmform/save", async (req, res) => {
  const u = reqUser(req);
  if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const b = req.body || {};
  if (!adminPwOK(b.password)) return res.status(403).json({ error: "รหัสแอดมินไม่ถูกต้อง" });
  const job = pmformJobs.get(String(b.job || ""));
  if (!job || !fs.existsSync(job.file)) return res.status(400).json({ error: "ไฟล์หมดอายุแล้ว กรุณาอัปโหลดใหม่" });

  const destDir = PM_TEMPLATE_DIRS[0];               // templates_low
  const dest = path.join(destDir, job.orig);
  try {
    fs.mkdirSync(destDir, { recursive: true });
    // เล่มเดิมชื่ออะไรก็ตามที่เข้าคู่กับ regex ของเล่มนี้ ให้พ้นทางไปก่อน
    // (ตั้งชื่อลงท้าย .bak_* จึงไม่เข้าคู่ .xlsx$ อีก — findTemplate จะไม่หยิบมาใช้)
    for (const f of fs.readdirSync(destDir)) {
      if (PM_BOOKS[job.book].test(f) && !f.startsWith("~$"))
        fs.renameSync(path.join(destDir, f), path.join(destDir, f + ".bak_" + Date.now().toString(36)));
    }
    fs.copyFileSync(job.file, dest);
  } catch (e) { return res.status(500).json({ error: "ก๊อปไฟล์เข้า templates_low ไม่ได้: " + e.message }); }

  try { pmMapSaved = savePmMapFile({ ...job.next, template: job.orig }); }
  catch (e) { return res.status(500).json({ error: "เขียน pm_map.json ไม่ได้: " + e.message }); }

  buildPmFormDerived();          // ช่องกรอกค่า / ข้อย่อย / งานรายปี ตามฟอร์มใหม่
  applyChecklistOverrides();     // สร้าง PM_CHECKLISTS_PUB ใหม่ให้หน้าเว็บเห็นทันที

  // เพิ่มข้อใหม่ลงรายการตรวจเช็ค PM (ถ้าสั่งมา) — ใช้ชื่อ/วิธีการที่อ่านได้จากใบ
  const added = [];
  if (b.addItems) {
    for (const row of diffPmMap(job.next, PM_CHECKLISTS)) {
      if (!row.newItems.length) continue;
      const list = (PM_CHECKLISTS[row.code] || []).map((it) => ({ ...it }));
      row.newItems.forEach((it) => {
        if (!it.name) return;
        list.push({ no: +it.no, name: it.name, method: it.method || "", freq: "monthly" });
        added.push(`${row.code} ข้อ ${it.no}`);
      });
      list.sort((x, y) => x.no - y.no);
      pmStore.checklistEdit = pmStore.checklistEdit || {};
      pmStore.checklistEdit[row.code] = list;
    }
    if (added.length) { savePm(); applyChecklistOverrides(); }
  }

  try { fs.unlinkSync(job.file); } catch {}
  pmformJobs.delete(String(b.job));
  await runPmMapCheck();         // ตรวจซ้ำกับไฟล์ที่เพิ่งวาง ให้เห็นผลทันทีในหน้าเว็บ
  broadcast();
  console.log(`[pm-form] ${u.username} เปลี่ยนเล่ม ${job.book} เป็น "${job.orig}" (${Object.keys(job.next.sheets).length} เครื่อง)` +
    (added.length ? ` · เพิ่มข้อใหม่ ${added.length} ข้อ` : ""));
  res.json({ ok: true, book: job.book, file: job.orig, machines: Object.keys(job.next.sheets).length, added, check: pmMapCheck });
});

/* ===== เปลี่ยน/เพิ่มฟอร์ม Excel ใบเช็คเครื่อง (เฉพาะผู้ดูแลระบบ) =====
 * เดิมการเพิ่มฟอร์มใหม่ต้องแก้ templates/xls_map.json ด้วยมือ ต้องรู้ว่าแถว/คอลัมน์ไหนคืออะไร
 * ตอนนี้อัปโหลดไฟล์ .xls เข้ามา แล้วให้ระบบตรวจโครงให้ (xls_detect_excel.ps1) —
 * หาแถววันที่ / คอลัมน์วันที่ 1 / แถวหัวข้อ / แถวลายเซ็น / กล่องสัปดาห์ ให้อัตโนมัติ
 * ผู้ดูแลตรวจทานตัวเลขได้ก่อนกดบันทึก แล้วค่อยเขียนลง xls_map.json + ก๊อปไฟล์เข้า templates_xls/
 *
 * ขั้นตอน:  POST /api/xlsform/analyze  (ส่งไฟล์ดิบมาเลย)  -> คืนโครงที่ตรวจได้ + รหัสงาน
 *          POST /api/xlsform/save     (ยืนยัน)            -> ก๊อปไฟล์ + เขียน map + โหลดใหม่
 * ตรวจโครงต้องใช้ Excel (Windows) เหมือนตอน export — บนเครื่องที่ไม่มี Excel จะขึ้นข้อความบอก */
const XLSFORM_TMP = path.join(os.tmpdir(), "xlsform");
const DETECT_SCRIPT = path.join(__dirname, "xls_detect_excel.ps1");
const xlsformJobs = new Map();   // id -> { file, orig, at }  (เก็บไว้ระหว่างรอผู้ดูแลกดยืนยัน)

// ข้อความอธิบายรหัสที่ตัวตรวจส่งกลับมา (สคริปต์ PowerShell ส่งเป็นรหัส ASCII มา)
const XLSFORM_NOTE = {
  NO_DAY_ROW: "หาแถววันที่ไม่เจอ — ต้องกรอกเอง",
  NO_ITEMS: "หาแถวหัวข้อไม่เจอ — ต้องกรอกเอง",
  NO_CB_ROW: "หาแถวผู้ตรวจรายวันไม่เจอ",
  NO_LEADER_ROW: "หาแถวหัวหน้า (รายสัปดาห์) ไม่เจอ",
};

function xlsformCleanup() {   // ลบงานค้างที่เกิน 1 ชั่วโมง
  const cut = Date.now() - 60 * 60 * 1000;
  for (const [id, j] of xlsformJobs) {
    if (j.at < cut) { try { fs.unlinkSync(j.file); } catch {} xlsformJobs.delete(id); }
  }
}
setInterval(xlsformCleanup, 15 * 60 * 1000);

// รายการฟอร์มที่ใช้อยู่ + เครื่องที่ยังไม่มีฟอร์ม
app.get("/api/xlsform", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  /* ตัดฟอร์มของ ALL MACHINE ออกจากรายการ — แผนที่ของมันมาจาก zones/ALLMACHINE/*.json
   * ถ้าปล่อยให้เปลี่ยนจากหน้าเว็บ ของที่บันทึกจะถูก mergeAllMachineXls() ทับทิ้งตอนรีสตาร์ท
   * เปลี่ยนใบของพื้นที่พวกนี้: วางไฟล์ใหม่ทับใน Check sheet/ALL_MACHINE/ แล้วรัน extract ใหม่ */
  const tpls = Object.keys(XLS_CFG).filter((k) => k !== "_routing" && !k.startsWith("am_")).map((k) => ({
    tpl: k, file: XLS_CFG[k].file,
    exists: fs.existsSync(path.join(XLS_DIR, XLS_CFG[k].file || "")),
    sheets: (XLS_CFG[k].sheets || []).map((s) => ({ name: s.name, sheetIndex: s.sheetIndex, dayStart: s.dayStart, dayEnd: s.dayEnd })),
    machines: Object.keys(XLS_CFG._routing || {}).filter((m) => XLS_CFG._routing[m].tpl === k),
  }));
  const routed = new Set(Object.keys(XLS_CFG._routing || {}));
  res.json({
    templates: tpls,
    machines: MACHINES.map((m) => ({ code: m.code, name: m.name, zone: m.zone, hasForm: routed.has(m.code) })),
    canDetect: process.platform === "win32" && fs.existsSync(DETECT_SCRIPT),
  });
});

/* อัปโหลดไฟล์ดิบ (Content-Type: application/octet-stream) แล้วให้ Excel ตรวจโครง
 * ส่งเป็น body ตรงๆ ไม่ผ่าน express.json เพราะไฟล์ฟอร์มใหญ่ได้ถึง 80 MB */
app.post("/api/xlsform/analyze", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  if (process.platform !== "win32" || !fs.existsSync(DETECT_SCRIPT))
    return res.status(400).json({ error: "ต้องรันบนเครื่อง Windows ที่มี Excel (ใช้ตัวเดียวกับตอน Export)" });

  fs.mkdirSync(XLSFORM_TMP, { recursive: true });
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const orig = (req.headers["x-file-name"] || "form.xls").toString().replace(/[\\/:*?"<>|]/g, "");
  const tmp = path.join(XLSFORM_TMP, id + ".xls");
  const out = fs.createWriteStream(tmp);
  let bytes = 0;
  req.on("data", (c) => { bytes += c.length; });
  req.pipe(out);
  out.on("error", () => res.status(500).json({ error: "บันทึกไฟล์ไม่สำเร็จ" }));
  out.on("finish", () => {
    if (!bytes) { try { fs.unlinkSync(tmp); } catch {} return res.status(400).json({ error: "ไม่มีไฟล์ส่งมา" }); }
    const jsonOut = path.join(XLSFORM_TMP, id + ".json");
    execFile("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", DETECT_SCRIPT, "-Path", tmp, "-Out", jsonOut],
      { windowsHide: true, timeout: 10 * 60 * 1000 }, () => {
        let data = null;
        try { data = JSON.parse(fs.readFileSync(jsonOut, "utf8").replace(/^﻿/, "")); } catch (e) { logSwallow("ผลอ่านฟอร์ม (Excel) อ่านไม่ออก", e); }
        try { fs.unlinkSync(jsonOut); } catch {}
        if (!data || !data.ok) {
          try { fs.unlinkSync(tmp); } catch {}
          return res.status(400).json({ error: "อ่านไฟล์ไม่ได้: " + ((data && data.error) || "ไม่ทราบสาเหตุ") });
        }
        xlsformJobs.set(id, { file: tmp, orig, at: Date.now() });
        // แปลรหัสหมายเหตุเป็นภาษาไทยให้หน้าเว็บ
        (data.sheets || []).forEach((s) => { s.notes = (s.notes || []).map((n) => XLSFORM_NOTE[n] || n); });
        res.json({ ok: true, job: id, orig, sizeMB: +(bytes / 1048576).toFixed(1), sheets: data.sheets || [] });
      });
  });
});

/* ยืนยัน: ก๊อปไฟล์เข้า templates_xls/ + เขียนลง xls_map.json + โหลด XLS_CFG ใหม่
 * ตัวเลขที่หน้าเว็บส่งมาเป็นเลขแบบ Excel (เริ่ม 1) — ตรงนี้แปลงเป็น 0-based ให้ตรงกับของเดิม */
app.post("/api/xlsform/save", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const b = req.body || {};
  const job = xlsformJobs.get(String(b.job || ""));
  if (!job || !fs.existsSync(job.file)) return res.status(400).json({ error: "ไฟล์หมดอายุแล้ว กรุณาอัปโหลดใหม่" });

  const tpl = String(b.tpl || "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (!tpl) return res.status(400).json({ error: "ตั้งรหัสฟอร์มก่อน (ตัวอักษรอังกฤษ/ตัวเลข)" });
  const sheets = Array.isArray(b.sheets) ? b.sheets : [];
  if (!sheets.length) return res.status(400).json({ error: "ต้องเลือกชีตอย่างน้อย 1 ชีต" });
  const machines = Array.isArray(b.machines) ? b.machines.filter((m) => MACHINES.some((x) => x.code === m)) : [];
  if (!machines.length) return res.status(400).json({ error: "ต้องเลือกเครื่องอย่างน้อย 1 เครื่อง" });

  const z = (n) => Math.max(0, (parseInt(n, 10) || 0) - 1);   // Excel -> 0-based
  const outSheets = [];
  for (const s of sheets) {
    const itemRow = {};
    Object.entries(s.itemRow || {}).forEach(([no, r]) => { if (+r > 0) itemRow[String(no)] = z(r); });
    if (!Object.keys(itemRow).length) return res.status(400).json({ error: `ชีต "${s.name}" ยังไม่มีแถวหัวข้อ` });
    const one = {
      sheetIndex: parseInt(s.sheetIndex, 10) || 0,
      name: String(s.name || ""),
      day1col: z(s.day1col), dayStart: parseInt(s.dayStart, 10) || 1, dayEnd: parseInt(s.dayEnd, 10) || 31,
      itemRow,
    };
    if (+s.cbRow > 0) one.cbRow = z(s.cbRow);
    if (+s.leaderRow > 0) one.leaderRow = z(s.leaderRow);
    // แถวลายเซ็นรายเดือน — ชื่อ Supervisor ที่ approve ลงแถวนี้ (28 ก.ย. 2026)
    if (+s.monthlyRow > 0 && +s.monthlyRow !== +s.cbRow && +s.monthlyRow !== +s.leaderRow) one.supRow = z(s.monthlyRow);
    // กล่องสัปดาห์: เอาเฉพาะตอนที่ฟอร์มตีกล่องจริง (น้อยกว่าจำนวนวัน) ไม่งั้นถือว่าเป็นช่องรายวัน
    const cols = Array.isArray(s.leaderCols) ? s.leaderCols.map((c) => parseInt(c, 10)).filter((c) => c > 0) : [];
    const nDays = one.dayEnd - one.dayStart + 1;
    if (cols.length > 1 && cols.length < nDays) one.leaderCols = cols.map(z);
    const subRows = {};
    Object.entries(s.subRows || {}).forEach(([no, r]) => { if (+r > 0) subRows[String(no)] = z(r); });
    if (Object.keys(subRows).length) one.subRows = subRows;
    outSheets.push(one);
  }

  const file = tpl + ".xls";
  try {
    fs.mkdirSync(XLS_DIR, { recursive: true });
    const dest = path.join(XLS_DIR, file);
    if (fs.existsSync(dest)) fs.copyFileSync(dest, dest + ".bak_" + Date.now().toString(36));  // สำรองของเดิมไว้
    fs.copyFileSync(job.file, dest);
  } catch (e) { return res.status(500).json({ error: "ก๊อปไฟล์เข้า templates_xls ไม่ได้: " + e.message }); }

  const mapPath = path.join(TEMPLATE_DIR, "xls_map.json");
  let map = {};
  try { map = JSON.parse(fs.readFileSync(mapPath, "utf8")); } catch (e) { if (e.code !== "ENOENT") logSwallow("อ่าน " + mapPath + " ไม่ออก", e); }
  map._routing = map._routing || {};
  map[tpl] = { file, sheets: outSheets };
  const names = outSheets.map((s) => s.name);
  machines.forEach((code) => {
    const pick = (b.sheetOf && b.sheetOf[code]) ? [].concat(b.sheetOf[code]).filter((n) => names.includes(n)) : null;
    map._routing[code] = { tpl, sheets: pick && pick.length ? pick : null };
  });
  try {
    fs.copyFileSync(mapPath, mapPath + ".bak_" + Date.now().toString(36));
    fs.writeFileSync(mapPath, JSON.stringify(map, null, 1), "utf8");
  } catch (e) { return res.status(500).json({ error: "เขียน xls_map.json ไม่ได้: " + e.message }); }

  XLS_CFG = mergeAllMachineXls(map);              // ใช้ได้ทันที ไม่ต้องรีสตาร์ท
  try { fs.unlinkSync(job.file); } catch {}
  xlsformJobs.delete(String(b.job));
  res.json({ ok: true, tpl, file, machines, sheets: names });
});

/* ===== เปลี่ยน "ฟอร์มเดิม" ของใบเช็ค Daily เป็นเล่มใหม่ (อื่นๆ → Template ใหม่) =====
 * ฝาแฝดของ /api/pmform/* แต่เป็นใบเช็ครายวัน และทำงานแยกตามพื้นที่ (zone)
 *
 * ต่างจาก /api/xlsform/* ที่มีอยู่เดิมตรงที่:
 *   - อันนั้นคือ "เพิ่มฟอร์มใหม่" ต้องตั้งรหัสฟอร์ม เลือกชีต เลือกเครื่อง กรอกเลขแถวเองได้ทุกช่อง
 *   - อันนี้คือ "โรงงานส่งใบเดิมฉบับแก้ใหม่มา" — จับคู่กับฟอร์มที่ใช้อยู่ให้เอง
 *     แล้วบอกว่าเทียบของเดิมแล้วอะไรเลื่อนบ้าง ก่อนกดยืนยัน (routing เครื่องคงเดิมทั้งหมด)
 * ฟอร์มที่ยังไม่เคยมีในระบบให้ไปทางเดิมที่ ตั้งค่า → ฟอร์มใบเช็ค เหมือนเดิม
 *
 * ขั้นตอน:  POST /api/dailyform/analyze  (ไฟล์ดิบ) -> โครงที่อ่านได้ + ส่วนต่าง + รหัสงาน
 *          POST /api/dailyform/save     (ยืนยัน)  -> ก๊อปทับไฟล์ฟอร์ม + เขียน xls_map.json */
const DAILYFORM_TMP = path.join(os.tmpdir(), "dailyform");
const dailyformJobs = new Map();   // id -> { file, orig, tpl, next, det, at }

setInterval(() => {                // ลบงานค้างที่เกิน 1 ชั่วโมง
  const cut = Date.now() - 60 * 60 * 1000;
  for (const [id, j] of dailyformJobs) {
    if (j.at < cut) { try { fs.unlinkSync(j.file); } catch {} dailyformJobs.delete(id); }
  }
}, 15 * 60 * 1000);

// ฟอร์มที่พื้นที่นี้ใช้อยู่ (รหัสรวมเล่มอย่าง EOL/SISSCREWALL ไม่ใช่เครื่องจริง จึงไม่ต้องนับ)
function dailyFormsOfZone(zone) {
  const routing = XLS_CFG._routing || {};
  const byTpl = {};
  MACHINES.forEach((m) => {
    if (zone && zone !== "ALL" && m.zone !== zone) return;
    const r = routing[m.code];
    if (!r || !XLS_CFG[r.tpl]) return;
    (byTpl[r.tpl] = byTpl[r.tpl] || []).push(m);
  });
  return byTpl;
}

/* เลขข้อที่ใบใหม่มีช่องให้ ของเครื่องหนึ่ง (เครื่องเดียวอาจกินหลายชีต = ครึ่งเดือนละใบ)
 * รวมทุกชีตของเครื่องนั้นเข้าด้วยกัน จะได้ไม่หาว่า "ข้อหาย" เพราะดูแค่ชีตเดียว */
function dailyItemNosByCode(next, ownerOf) {
  const out = {};
  for (const s of next.sheets) {
    const code = ownerOf(s.name);
    if (!code) continue;
    out[code] = out[code] || new Set();
    Object.keys(s.itemRow || {}).forEach((no) => out[code].add(String(no)));
  }
  return out;
}

/* ข้อที่ "รายการตรวจเช็คมี แต่ใบใหม่ไม่มีช่องให้แล้ว" + มีข้อมูลเก่ากี่ใบ
 * เลขที่นับคือจำนวนใบเช็คเก่าที่จะไม่แสดงข้อนั้นอีกถ้าลบข้อทิ้ง (ข้อมูลใน DB ไม่ได้หายไปไหน) */
function dailyLostItems(code, nosInForm) {
  const list = CHECKLISTS[code] || [];
  const used = {};
  // รวมใบเก่าใน DB ของเครื่องนี้ (อ่านอย่างเดียว ไม่ดึงเข้าแรม — ดู "ใบ Daily ช่วงร้อน")
  for (const r of store.records.concat(coldRows(`${REC_MC} = ?`, [code]).map((x) => x.r))) {
    if (r.machine !== code) continue;
    const seen = new Set();
    for (const it of r.items || []) {
      const base = String(it.no).split(".")[0];
      if (!seen.has(base) && (it.result || it.value)) { seen.add(base); used[base] = (used[base] || 0) + 1; }
    }
  }
  return list.filter((it) => !nosInForm.has(String(it.no)) && !probeForm.isProbeNo(it.no))   // ข้อ P ไม่ได้อยู่ในใบ Daily อยู่แล้ว
    .map((it) => ({ no: String(it.no), item: it.item || it.name || "", records: used[String(it.no)] || 0 }));
}

function dailyFormInfo(tpl, machines) {
  const c = XLS_CFG[tpl] || {};
  const f = path.join(XLS_DIR, c.file || "");
  const ex = !!c.file && fs.existsSync(f);
  return {
    tpl, file: c.file || null, exists: ex,
    sizeMB: ex ? +(fs.statSync(f).size / 1048576).toFixed(1) : 0,
    at: ex ? fs.statSync(f).mtime.toISOString() : null,
    sheets: (c.sheets || []).map((s) => s.name),
    machines: (machines || []).map((m) => ({ code: m.code, name: m.name })),
  };
}

// สถานะปัจจุบัน: พื้นที่นี้มีฟอร์มอะไรอยู่บ้าง เครื่องไหนยังไม่มีฟอร์ม
app.get("/api/dailyform", (req, res) => {
  const u = reqUser(req);
  if (!u || !canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้า/ผู้ดูแลระบบ" });
  const zone = String(req.query.zone || "ALL").toUpperCase();
  const byTpl = dailyFormsOfZone(zone);
  const routing = XLS_CFG._routing || {};
  res.json({
    zone,
    zones: ZONES.map((z) => ({ code: z.code, name: z.name })),
    forms: Object.keys(byTpl).sort().map((t) => dailyFormInfo(t, byTpl[t])),
    noForm: MACHINES.filter((m) => (zone === "ALL" || m.zone === zone) && !routing[m.code])
      .map((m) => ({ code: m.code, name: m.name })),
    canDetect: process.platform === "win32" && fs.existsSync(DETECT_SCRIPT),
    isAdmin: isAdmin(u),
  });
});

/* อ่านไฟล์ที่อัปโหลด (application/octet-stream) แล้วเทียบกับฟอร์มที่ใช้อยู่ — ยังไม่บันทึกอะไร
 * ต้องมี Excel เพราะใบเช็คเป็น .xls (BIFF) เปิด xml ตรง ๆ ไม่ได้เหมือนเล่ม PM */
app.post("/api/dailyform/analyze", (req, res) => {
  const u = reqUser(req);
  if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  if (process.platform !== "win32" || !fs.existsSync(DETECT_SCRIPT))
    return res.status(400).json({ error: "ต้องรันบนเครื่อง Windows ที่มี Excel (ใช้ตัวเดียวกับตอน Export)" });

  const zone = String(req.headers["x-zone"] || "ALL").toUpperCase();
  const wantTpl = String(req.headers["x-tpl"] || "").trim();
  let orig = (req.headers["x-file-name"] || "form.xls").toString();
  try { orig = decodeURIComponent(orig); } catch {}
  orig = orig.replace(/[\\/:*?"<>|]/g, "");
  const ext = (orig.match(/\.(xlsx?|xlsm)$/i) || [])[0];
  if (!ext) return res.status(400).json({ error: "ต้องเป็นไฟล์ .xls หรือ .xlsx (ใบเช็คของโรงงาน)" });

  const zoneTpls = Object.keys(dailyFormsOfZone(zone));
  if (wantTpl && !zoneTpls.includes(wantTpl)) return res.status(400).json({ error: "ไม่รู้จักฟอร์ม " + wantTpl + " ในพื้นที่นี้" });

  fs.mkdirSync(DAILYFORM_TMP, { recursive: true });
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const tmp = path.join(DAILYFORM_TMP, id + ext.toLowerCase());
  const out = fs.createWriteStream(tmp);
  let bytes = 0;
  req.on("data", (c) => { bytes += c.length; });
  req.pipe(out);
  out.on("error", () => res.status(500).json({ error: "บันทึกไฟล์ไม่สำเร็จ" }));
  out.on("finish", () => {
    if (!bytes) { try { fs.unlinkSync(tmp); } catch {} return res.status(400).json({ error: "ไม่มีไฟล์ส่งมา" }); }
    const jsonOut = path.join(DAILYFORM_TMP, id + ".json");
    const drop = (msg, code) => { try { fs.unlinkSync(tmp); } catch {} res.status(code || 400).json({ error: msg }); };
    execFile("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", DETECT_SCRIPT, "-Path", tmp, "-Out", jsonOut],
      { windowsHide: true, timeout: 15 * 60 * 1000 }, () => {
        let data = null;
        try { data = JSON.parse(fs.readFileSync(jsonOut, "utf8").replace(/^﻿/, "")); } catch (e) { logSwallow("ผลอ่านฟอร์ม (Excel) อ่านไม่ออก", e); }
        try { fs.unlinkSync(jsonOut); } catch {}
        if (!data || !data.ok) return drop("อ่านไฟล์ไม่ได้: " + ((data && data.error) || "ไม่ทราบสาเหตุ"));
        const det = data.sheets || [];

        // ไฟล์นี้คือฟอร์มไหนที่ใช้อยู่
        const hit = wantTpl ? { tpl: wantTpl, score: 1 }
          : matchTpl(det, XLS_CFG, { fileName: orig, only: zoneTpls, checklists: CHECKLISTS });
        if (!hit) return drop("ไฟล์นี้ไม่เข้ากับฟอร์มไหนในพื้นที่นี้เลย (ดูจากชื่อชีตกับชื่อรายการในใบ) — ถ้าเป็นฟอร์มของเครื่องใหม่ ให้เพิ่มที่ ตั้งค่า → ฟอร์มใบเช็ค");
        if (hit.ambiguous)
          return drop(`ไฟล์นี้เข้าได้หลายฟอร์ม (${hit.candidates.join(", ")}) — เลือกฟอร์มที่จะเปลี่ยนจากรายการก่อน แล้วตรวจใหม่อีกครั้ง`);
        const cfg = XLS_CFG[hit.tpl];
        const curExt = (String(cfg.file || "").match(/\.[^.]+$/) || [".xls"])[0].toLowerCase();
        if (curExt !== ext.toLowerCase())
          return drop(`ฟอร์ม ${hit.tpl} ที่ใช้อยู่เป็นไฟล์ ${curExt} — ไฟล์ใหม่ต้องเป็นสกุลเดียวกัน (ส่งมา ${ext.toLowerCase()})`);

        const owners = sheetOwners(XLS_CFG, hit.tpl);
        const labelBySheet = {};
        det.forEach((s) => { labelBySheet[String(s.name)] = Object.fromEntries((s.items || []).map((it) => [String(it.no), it.label || ""])); });
        const next = deriveXlsSheets(det, {
          prevSheets: cfg.sheets || [], ownerOf: (n) => owners[n], checklists: CHECKLISTS,
        });
        if (!next.sheets.length) return drop("อ่านโครงในไฟล์นี้ไม่ได้เลย — ไฟล์อาจไม่ใช่ใบเดียวกัน");

        const rows = diffXlsSheets(next, cfg.sheets || [], {
          checklists: CHECKLISTS, ownerOf: (n) => owners[n],
          labelOf: (sheet, no) => (labelBySheet[sheet] || {})[String(no)] || "",
        });
        // ข้อที่ใบใหม่ไม่มีแล้ว — รายงานเครื่องละครั้ง (ไม่ใช่ชีตละครั้ง) พร้อมจำนวนใบเช็คเก่าที่ใช้ข้อนั้น
        const nosByCode = dailyItemNosByCode(next, (n) => owners[n]);
        const lost = Object.keys(nosByCode)
          .filter((code) => BUILTIN_CHECKLISTS[code])
          .map((code) => ({ code, items: dailyLostItems(code, nosByCode[code]) }))
          .filter((x) => x.items.length);

        dailyformJobs.set(id, { file: tmp, orig, tpl: hit.tpl, next, owners, labelBySheet, at: Date.now() });
        res.json({
          ok: true, job: id, orig, tpl: hit.tpl, file: cfg.file, zone,
          sizeMB: +(bytes / 1048576).toFixed(1),
          sheets: next.sheets.length, missing: next.missing, extraSheets: next.extraSheets,
          notes: next.notes, rows, lost,
          machines: Object.entries(owners).map(([sheet, code]) => ({ sheet, code })),
        });
      });
  });
});

/* ยืนยัน: ก๊อปทับไฟล์ฟอร์มเดิม (ของเดิมเปลี่ยนชื่อเก็บไว้) + เขียน xls_map.json ใหม่
 * routing เครื่อง/ชีต ไม่แตะเลย — เปลี่ยนเฉพาะเลขแถว/คอลัมน์ของฟอร์มนั้น
 * addItems = เพิ่มข้อที่ใบมีช่องให้ แต่รายการตรวจเช็คของเครื่องยังไม่มี */
app.post("/api/dailyform/save", (req, res) => {
  const u = reqUser(req);
  if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const b = req.body || {};
  if (!adminPwOK(b.password)) return res.status(403).json({ error: "รหัสแอดมินไม่ถูกต้อง" });
  const job = dailyformJobs.get(String(b.job || ""));
  if (!job || !fs.existsSync(job.file)) return res.status(400).json({ error: "ไฟล์หมดอายุแล้ว กรุณาอัปโหลดใหม่" });

  const cfg = XLS_CFG[job.tpl];
  if (!cfg || !cfg.file) return res.status(400).json({ error: "ไม่พบฟอร์ม " + job.tpl + " แล้ว" });
  /* ชีตที่แผนที่เดิมใช้อยู่แต่ไม่มีในไฟล์ใหม่ = ห้ามบันทึก
   * เพราะเวลาเขียนลงไฟล์อ้างด้วย "ลำดับชีต" ถ้าชีตหายไปจะไปเขียนทับชีตอื่น */
  if ((job.next.missing || []).length)
    return res.status(400).json({
      error: `ไฟล์ใหม่ไม่มีชีต ${job.next.missing.join(", ")} ที่ฟอร์มนี้ใช้อยู่ — ถ้าโรงงานเปลี่ยนชื่อชีตจริง ต้องไปตั้งค่าใหม่ที่ ตั้งค่า → ฟอร์มใบเช็ค`,
    });

  const dest = path.join(XLS_DIR, cfg.file);
  try {
    fs.mkdirSync(XLS_DIR, { recursive: true });
    if (fs.existsSync(dest)) fs.renameSync(dest, dest + ".bak_" + Date.now().toString(36));
    fs.copyFileSync(job.file, dest);
  } catch (e) { return res.status(500).json({ error: "ก๊อปไฟล์เข้า templates_xls ไม่ได้: " + e.message }); }
  /* สำเนาบีบเล็กของฟอร์มเดิมใน templates_low/ (ชื่อเดียวกัน) = เมลจะเติมข้อมูลลงฟอร์มเก่า แถวเลื่อนแล้วลงผิดแถวเงียบ ๆ
   * (17 พ.ย. 2026 · todo ข้อ 2) ระบบบีบไฟล์เองไม่ได้ จึงย้ายตัวเก่าออก (เปลี่ยนชื่อ ไม่ลบ) → เมลใช้ฟอร์มเต็มใน templates_xls แทน
   * ไฟล์แนบจะใหญ่ขึ้นจนกว่าจะมีคนวางสำเนาบีบเล็กของใบใหม่ไว้ที่ templates_low/ (ดู docs/xls-forms.md) */
  let lowMoved = false;
  try {
    const low = path.join(LOW_DIR, cfg.file);
    if (fs.existsSync(low)) { fs.renameSync(low, low + ".bak_" + Date.now().toString(36)); lowMoved = true; }
  } catch (e) { logSwallow("ย้ายสำเนาบีบเล็กของฟอร์มเก่าไม่ได้", e); }
  if (lowMoved) console.log(`[daily-form] ย้าย templates_low/${cfg.file} เดิมออกแล้ว — เมลจะใช้ฟอร์มเต็มจนกว่าจะวางสำเนาบีบเล็กของใบใหม่`);

  const mapPath = path.join(TEMPLATE_DIR, "xls_map.json");
  let map = {};
  try { map = JSON.parse(fs.readFileSync(mapPath, "utf8")); } catch (e) { if (e.code !== "ENOENT") logSwallow("อ่าน " + mapPath + " ไม่ออก", e); }
  map[job.tpl] = { file: cfg.file, sheets: job.next.sheets };
  try {
    if (fs.existsSync(mapPath)) fs.copyFileSync(mapPath, mapPath + ".bak_" + Date.now().toString(36));
    fs.writeFileSync(mapPath, JSON.stringify(map, null, 1), "utf8");
  } catch (e) { return res.status(500).json({ error: "เขียน xls_map.json ไม่ได้: " + e.message }); }
  XLS_CFG = mergeAllMachineXls(map);   // ใช้ได้ทันที ไม่ต้องรีสตาร์ท

  /* ปรับรายการตรวจเช็คของเครื่องตามใบใหม่
   *   addItems  = เติมข้อที่ใบมีช่องให้ แต่รายการยังไม่มี (ชื่อข้อเอาจากในใบ)
   *   syncItems = ลบข้อที่ใบใหม่ไม่มีช่องให้แล้วออกด้วย -> รายการตรงกับใบเป๊ะ
   * ข้อมูลใบเช็คเก่าไม่ได้ถูกลบ แค่ไม่มีแถวให้แสดงอีก (renderChecklist วาดจากรายการนี้)
   * เครื่องเดียวอาจกินหลายชีต จึงรวมเลขข้อของทุกชีตก่อน ไม่งั้นชีตหลังจะลบข้อของชีตแรกทิ้ง */
  const added = [], removed = [];
  if (b.addItems || b.syncItems) {
    const nosByCode = dailyItemNosByCode(job.next, (n) => job.owners[n]);
    for (const [code, nos] of Object.entries(nosByCode)) {
      if (!BUILTIN_CHECKLISTS[code] || !nos.size) continue;   // ไม่ใช่เครื่องที่มีใบเช็คในระบบ / อ่านข้อไม่ได้เลย
      const cur = (CHECKLISTS[code] || []).map((it) => ({ ...it }));
      const addHere = [], dropHere = [];
      let list = cur;
      if (b.syncItems) {
        list = cur.filter((it) => nos.has(String(it.no)));
        cur.filter((it) => !nos.has(String(it.no))).forEach((it) => dropHere.push(`${code} ข้อ ${it.no}`));
      }
      const have = new Set(list.map((it) => String(it.no)));
      [...nos].filter((no) => !have.has(no)).sort((x, y) => (+x) - (+y)).forEach((no) => {
        const label = Object.values(job.labelBySheet).map((m) => m[no]).find((v) => v);
        if (!label) return;                                   // ไม่มีชื่อข้อ = เดาไม่ได้ ปล่อยไว้ให้คนเติมเอง
        list.push({ no: +no, item: label, spec: "", method: "" });
        addHere.push(`${code} ข้อ ${no}`);
      });
      if (!addHere.length && !dropHere.length) continue;
      added.push(...addHere); removed.push(...dropHere);
      list.sort((x, y) => (+x.no) - (+y.no));
      store.checklistEdit = store.checklistEdit || {};
      store.checklistEdit[code] = list;
    }
    if (added.length || removed.length) { save(); applyChecklistOverrides(); }
  }

  try { fs.unlinkSync(job.file); } catch {}
  dailyformJobs.delete(String(b.job));
  broadcast();
  console.log(`[daily-form] ${u.username} เปลี่ยนฟอร์ม ${job.tpl} เป็น "${job.orig}" (${job.next.sheets.length} ชีต)` +
    (added.length ? ` · เพิ่มข้อใหม่ ${added.length} ข้อ` : "") +
    (removed.length ? ` · ลบข้อที่ใบใหม่ไม่มี ${removed.length} ข้อ (${removed.join(", ")})` : ""));
  res.json({ ok: true, tpl: job.tpl, file: cfg.file, orig: job.orig, sheets: job.next.sheets.length, added, removed });
});

// Returns true if handled (filled .xls sent); false to fall back to .xlsx.
// สร้างไฟล์ของเครื่องหนึ่ง คืน {path, filename} ไว้แนบเมล
// ลอง Excel COM ก่อน (รูปเป๊ะ) ถ้าไม่มี Excel ใช้ .xlsx สำรอง (ได้ไฟล์เหมือนตอน Export เอง)
async function exportToFile(machine, year, month0, preferXlsx) {
  const mname = exportName(machine);
  // ส่งเมล: ใช้ .xls บีบเล็กจาก templates_low ก่อน (รูปไม่ยืด + ไฟล์เล็ก)
  const viaExcel = await exportToFileExcelCOM(machine, year, month0, mname, true);
  if (viaExcel) return viaExcel;
  return await tryXlsxFile(machine, year, month0, mname);
}

async function tryXlsxFile(machine, year, month0, mname) {
  const tplCode = TEMPLATE_MAP[machine];
  const tplPath = tplCode ? path.join(TEMPLATE_DIR, tplCode + ".xlsx") : null;
  if (tplPath && fs.existsSync(tplPath)) {
    try {
      const daysInMonth = new Date(year, month0 + 1, 0).getDate();
      const buf = await exportTemplateToBuffer({ tplCode, tplPath, machine, mname, year, month0, daysInMonth });
      if (buf) {
        const safe = mname.replace(/[\\/:*?"<>|]/g, "");
        const outFile = path.join(os.tmpdir(), `mailx_${machine}_${Date.now()}.xlsx`);
        fs.writeFileSync(outFile, buf);
        return { path: outFile, filename: `${safe}_${TH_MONTHS[month0]}_${year + 543}.xlsx` };
      }
    } catch (e) { console.error("xlsx attach failed:", machine, e.message); }
  }
  return null;
}

// Excel COM -> ไฟล์ .xls (Windows + Excel เท่านั้น)
// lowRes=true -> ใช้ templates_low (บีบเล็ก สำหรับเมล) ถ้าไม่มีค่อยใช้ templates_xls
function exportToFileExcelCOM(machine, year, month0, mname, lowRes, pre, prefix) {
  return new Promise((resolve) => {
    const built = pre || buildXlsWrites(machine, year, month0);   // pre = ฟอร์มอื่นของเครื่อง (ใบ Probe pin)
    if (!built) return resolve(null);
    // เลือกโฟลเดอร์: เมล -> templates_low ก่อน, ไม่มีค่อย templates_xls
    let tplFile = path.join(XLS_DIR, built.file);
    if (lowRes) {
      const lowFile = path.join(LOW_DIR, built.file);
      if (fs.existsSync(lowFile)) tplFile = lowFile;
    }
    if (!fs.existsSync(tplFile)) return resolve(null);
    /* นามสกุลตามไฟล์ฟอร์ม ไม่ใช่ .xls ตายตัว — ตัวเติม (xls_fill_excel.ps1) ก๊อปฟอร์มก่อน
     * แล้วค่อย Save ทับ ฟอร์มเป็น .xlsx ก็ได้ไฟล์ .xlsx ถ้าตั้งชื่อเป็น .xls Excel จะเปิดแล้ว
     * เตือน "รูปแบบไฟล์ไม่ตรงกับนามสกุล" ทุกครั้ง (ใบของ ALL MACHINE เป็น .xlsx) */
    const ext = path.extname(built.file) || ".xls";
    const safe = mname.replace(/[\\/:*?"<>|]/g, "");
    const filename = `${prefix || ""}${safe}_${TH_MONTHS[month0]}_${year + 543}${ext}`;

    // ทางเลือก 1: Excel COM (Windows + มี Excel) — รูปเป๊ะที่สุด
    const tryExcel = () => new Promise((res2) => {
      if (process.platform !== "win32" || !fs.existsSync(PS_SCRIPT)) return res2(null);
      const outFile = path.join(os.tmpdir(), `mail_${machine}_${Date.now()}${ext}`);
      const jobFile = path.join(os.tmpdir(), `mailjob_${machine}_${Date.now()}.json`);
      try { fs.writeFileSync(jobFile, JSON.stringify({ template: tplFile, output: outFile, writes: built.writes, notes: built.notes, year,
        rebuild: built.rebuild, keepSheets: built.keepSheets, fitOnePage: built.fitOnePage })); }
      catch { return res2(null); }
      runExcelJob(jobFile, outFile, "mail " + machine).then((r) => {
        try { fs.unlinkSync(jobFile); } catch {}
        res2(r.ok ? { path: outFile, filename } : null);
      });
    });
    // ทางเลือก 2: LibreOffice (เติม .xls ต้นฉบับ รูปเป๊ะ) — สำหรับเครื่องที่ไม่มี Excel
    const tryLo = () => new Promise((res2) => {
      if (built.rebuild) return res2(null);   // สร้างแถวใหม่ (ใบที่ระบบสร้าง) ได้แค่ Excel
      if (process.platform === "win32" && !EXCEL_MISSING) return res2(null);   // มี Excel = ไม่ใช้ LibreOffice (ดู runExcelJob)
      const soffice = findSoffice(); const loPy = findLoPython();
      if (!soffice || !loPy || !fs.existsSync(LO_WORKER)) return res2(null);
      const outFile = path.join(os.tmpdir(), `mail_lo_${machine}_${Date.now()}${ext}`);
      const jobFile = path.join(os.tmpdir(), `mailjob_lo_${machine}_${Date.now()}.json`);
      try { fs.writeFileSync(jobFile, JSON.stringify({ template: tplFile, output: outFile, writes: built.writes, soffice })); }
      catch { return res2(null); }
      execFile(loPy, [LO_WORKER, jobFile], { timeout: 180000, windowsHide: true }, (err) => {
        try { fs.unlinkSync(jobFile); } catch {}
        if (err || !fs.existsSync(outFile)) return res2(null);
        res2({ path: outFile, filename });
      });
    });

    tryExcel().then((r) => r || tryLo()).then((r) => resolve(r)).catch(() => resolve(null));
  });
}

/* ---------- งาน Excel ทุกตัวผ่าน runExcelJob() (21 ต.ค. 2026) ----------
 * หน้างาน: Export LOADCAR แล้วเด้ง "ได้ไฟล์ .xlsx สำรอง" ซ้ำ ๆ — กดอีกทีก็ได้ฟอร์มจริงใน 7 วินาที
 * ต้นเหตุ: เครื่องเซิร์ฟเวอร์แรมตึง (log มี "node ค้าง" ทีละ 1–2 นาที) Excel ตัวที่โชคร้ายเกิน 2 นาทีแล้วโดนฆ่า
 *   แล้วไปต่อ LibreOffice ซึ่งบนเครื่องนี้เปิดไม่ขึ้นเลย (soffice 26.8 ค้าง/แครชตอนเปิด) รอฟรีอีก 3 นาทีก่อนได้ใบสำรอง
 * ตอนนี้: เปิด Excel พร้อมกันไม่เกิน XL_MAX ตัว (Export ทั้งพื้นที่ยิงทีละ 800 ms เคยเปิดเป็นสิบตัวพร้อมกัน) ·
 *   ค้าง/แครช = ลองใหม่อีก 1 รอบด้วย Excel ตัวใหม่ · LibreOffice ใช้เฉพาะเครื่องที่ไม่มี Excel จริง (EXCEL_MISSING)
 * ⚠ นับเวลา 2 นาทีตั้งแต่ได้คิว ไม่ใช่ตั้งแต่ขอ — ไม่งั้นงานท้ายคิวหมดเวลาทั้งที่ยังไม่ได้เริ่ม */
const XL_MAX = 3;
let xlRunning = 0, EXCEL_MISSING = false;
const xlWaiting = [];
function xlSlot() {
  return new Promise((ok) => {
    const go = () => { xlRunning++; ok(() => { xlRunning--; const nx = xlWaiting.shift(); if (nx) nx(); }); };
    if (xlRunning < XL_MAX) go(); else xlWaiting.push(go);
  });
}
// คืน { ok, err, stderr } · ไม่ลบ jobFile (คนเรียกลบเอง) · ไฟล์ .pid ข้าง outFile ลบให้
async function runExcelJob(jobFile, outFile, tag, limitMs) {
  const LIMIT = limitMs || 120000;
  const done = await xlSlot();
  try {
    for (let round = 1; ; round++) {
      const r = await new Promise((ok) => execFile("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", PS_SCRIPT, "-Job", jobFile],
        { timeout: LIMIT, windowsHide: true }, (err, so, se) => ok({ err, se })));
      if (r.err) killJobExcel(outFile + ".pid");
      try { fs.unlinkSync(outFile + ".pid"); } catch {}
      if (!r.err && fs.existsSync(outFile)) return { ok: true };
      const code = r.err && r.err.code;
      if (code === 3) EXCEL_MISSING = true;                       // เครื่องนี้ไม่มี Excel — ลองซ้ำก็ไม่มี
      const why = !r.err ? "ไม่มีไฟล์ออกมา" : r.err.killed ? `เกิน ${Math.round(LIMIT / 60000)} นาที` : "รหัส " + code;
      if (round >= 2 || code === 2 || code === 3 || code === 5) {  // 2 = อ่านงานไม่ได้ · 5 = ก๊อปฟอร์มไม่ได้ — ซ้ำก็เหมือนเดิม
        console.log(`[excel] ${tag} ไม่สำเร็จ (${why})`);
        return { ok: false, err: r.err || new Error(why), stderr: r.se };
      }
      console.log(`[excel] ${tag} รอบแรกไม่สำเร็จ (${why}) — ลองใหม่ด้วย Excel ตัวใหม่`);
    }
  } finally { done(); }
}

/* ฆ่า Excel ตัวที่ค้างจากงานที่หมดเวลา — ใช้เลข PID ที่ xls_fill_excel.ps1 จดไว้เท่านั้น
 * ⚠ ห้ามเปลี่ยนไปเป็นการไล่หา EXCEL.EXE ตัวที่เพิ่งเกิดแล้วฆ่ารวด ๆ
 *   หน้าเว็บยิง export ทีละ 800 ms ตอนออกทั้งพื้นที่มี Excel หลายตัวทำงานพร้อมกัน
 *   ฆ่ามั่วจะไปโดนตัวที่กำลังเติมฟอร์มของเครื่องอื่นอยู่ */
function killJobExcel(pidFile) {
  let pid = 0;
  try { pid = parseInt(String(fs.readFileSync(pidFile, "utf8")).trim(), 10); } catch { return; }
  if (!pid || pid < 2) return;
  try { process.kill(pid); console.error("export: ฆ่า Excel ที่ค้าง pid " + pid); } catch {}
}

/* เติมฟอร์ม .xls ใด ๆ ผ่าน Excel COM แล้วคืนที่อยู่ไฟล์ผลลัพธ์ (null = ไม่สำเร็จ) — 5 ต.ค. 2026
 * ใช้กับ Export ใบขอ Setup (setup_req.js) ซึ่งไม่ได้อยู่ใน xls_map.json ของใบเช็ค · คนเรียกลบไฟล์ผลลัพธ์เองหลังส่ง
 * opts.keepSheet = เก็บแท็บเดียว (0-based) ลบแท็บอื่นในไฟล์ที่ส่งออก */
function fillXlsJob({ template, writes, keepSheet, keepSheets, fitOnePage, tag }) {   // keepSheets = ใบหลายแท็บ (ใบ Setup Automation 2 · 30 ต.ค. 2026)
  return new Promise((resolve) => {
    if (process.platform !== "win32" || !fs.existsSync(PS_SCRIPT) || !fs.existsSync(template)) return resolve(null);
    const ext = path.extname(template) || ".xls";
    const stamp = `${tag || "fill"}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const outFile = path.join(os.tmpdir(), `${stamp}${ext}`);
    const jobFile = path.join(os.tmpdir(), `${stamp}.json`);
    try { fs.writeFileSync(jobFile, JSON.stringify({ template, output: outFile, writes, keepSheet, keepSheets, fitOnePage })); } catch { return resolve(null); }
    runExcelJob(jobFile, outFile, "fillXlsJob " + (tag || "")).then((r) => {
      try { fs.unlinkSync(jobFile); } catch {}
      if (!r.ok) console.error("[fillXlsJob]", tag, String(r.stderr || (r.err && r.err.message) || "").slice(0, 300));
      resolve(r.ok ? outFile : null);
    });
  });
}

function exportViaExcel({ res, machine, mname, year, month0, built: pre, prefix }) {
  return new Promise((resolve) => {
    if (process.platform !== "win32") return resolve(false); // Excel COM = Windows only
    const built = pre || buildXlsWrites(machine, year, month0);   // pre = ฟอร์มอื่นของเครื่อง (ใบ Probe pin)
    if (!built) return resolve(false);
    const tplFile = path.join(XLS_DIR, built.file);
    if (!fs.existsSync(tplFile) || !fs.existsSync(PS_SCRIPT)) return resolve(false);

    const ext = path.extname(built.file) || ".xls";
    const outFile = path.join(os.tmpdir(), `export_${machine}_${Date.now()}${ext}`);
    const jobFile = path.join(os.tmpdir(), `job_${machine}_${Date.now()}.json`);
    /* ส่ง year ไปด้วย — ฟอร์มพิมพ์ "Year : 2026" ไว้ตายตัวในไฟล์
     * ตัวเติม (xls_fill_excel.ps1) จะไล่หาช่องนั้นแล้วเขียนทับด้วยปีที่ export
     * ทำในฝั่ง Excel เพราะแต่ละฟอร์มวางช่องนี้คนละที่ (AUTOMATION R5, ICT R4)
     * ไล่หาเอาจากข้อความจึงครอบคลุมฟอร์มที่อัปโหลดเข้ามาใหม่ด้วย ไม่ต้องมาลงแผนที่ทีละใบ */
    const job = { template: tplFile, output: outFile, writes: built.writes, notes: built.notes, year,
      rebuild: built.rebuild, keepSheets: built.keepSheets, fitOnePage: built.fitOnePage };   // ใบที่ระบบสร้างจากฟอร์มแม่แบบ (genDailyPlan) — ฟอร์มโรงงานไม่มีสองช่องนี้
    try { fs.writeFileSync(jobFile, JSON.stringify(job)); } catch { return resolve(false); }

    // หมดเวลา/พัง = runExcelJob ฆ่า Excel ตัวนั้นให้ (ไม่งั้นค้างกวนคนหน้าเครื่อง) แล้วลองใหม่อีกรอบ
    // ใบที่ต้องสร้างแถวใหม่ แถวละราว 2 วิ ต่อชีต ใช้เวลาเกิน 2 นาทีตอนเครื่องหนัก
    runExcelJob(jobFile, outFile, "export " + machine, (built.rebuild || []).length ? 240000 : 0).then((r) => {
        try { fs.unlinkSync(jobFile); } catch {}
        if (!r.ok) return resolve(false);
        const safe = mname.replace(/[\\/:*?"<>|]/g, "");
        const fname = `${prefix || ""}${safe}_${TH_MONTHS[month0]}_${year + 543}${ext}`;
        res.setHeader("Content-Type", ext === ".xlsx"
          ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          : "application/vnd.ms-excel");
        res.setHeader("Content-Disposition", `attachment; filename="export${ext}"; filename*=UTF-8''${encodeURIComponent(fname)}`);
        const stream = fs.createReadStream(outFile);
        stream.pipe(res);
        stream.on("close", () => { try { fs.unlinkSync(outFile); } catch {} });
        resolve(true);
      });
  });
}

// Fill the original-form template for one 15-day window using jszip (low memory, keeps images)
async function exportFromTemplate({ res, tplCode, tplPath, machine, mname, year, month0, daysInMonth }) {
  const tplCfg = TEMPLATE_CFG[tplCode];
  const routing = (TEMPLATE_CFG._routing && TEMPLATE_CFG._routing[machine]) || { sheets: null };
  if (!tplCfg || !tplCfg.sheets) throw new Error("no template config for " + tplCode);

  // pick which sheets this machine uses (e.g. EOL3 -> 3-1,3-2)
  let sheets = tplCfg.sheets;
  if (routing.sheets) sheets = sheets.filter((s) => routing.sheets.includes(s.name));

  // records for this machine/month — helper (supports combined EOL via sheetMachine)
  function gatherFor(srcMachine) {
    const recs = recsOfMonth(year, month0).filter((rr) => {   // รวมใบเก่าใน DB (ดู "ใบ Daily ช่วงร้อน")
      if (rr.machine !== srcMachine) return false;
      const d = new Date(rr.date + "T00:00:00");
      return d.getFullYear() === year && d.getMonth() === month0;
    });
    const checkerByDay = {};
    const writesByItemNo = [];
    recs.forEach((rr) => {
      const day = new Date(rr.date + "T00:00:00").getDate();
      const who = rr.operator || rr.created_by || "";
      if (who) checkerByDay[day] = who;
      const dn = dualNos(srcMachine);
      (rr.items || []).forEach((it) => {
        const txt = cellTextOf(it, dn.has(String(it.no)));
        if (txt) writesByItemNo.push({ no: String(it.no), day, text: txt });
      });
    });
    const defItems = CHECKLISTS[srcMachine] || [];
    const subIndexByNo = {};
    let si = 0;
    defItems.forEach((it) => { if (it.subs && it.subs.length) it.subs.forEach((s) => { subIndexByNo[String(s.no)] = si++; }); });
    return { writesByItemNo, checkerByDay, subIndexByNo };
  }

  // open template zip once
  const zip = await JSZip.loadAsync(fs.readFileSync(tplPath));

  // inject a "filled result" style (thin borders + Trebuchet MS 5) into styles.xml
  let fillXfId = null;
  const stylesFile = zip.file("xl/styles.xml");
  if (stylesFile) {
    let styles = await stylesFile.async("string");
    const r = injectFillStyle(styles);
    zip.file("xl/styles.xml", r.styles);
    fillXfId = r.xfId;
  }

  for (const sh of sheets) {
    // แต่ละชีตดึงจากเครื่องต้นทางของตัวเอง (EOL รวม) หรือ machine ปกติ
    const srcMachine = (routing.sheetMachine && routing.sheetMachine[sh.name]) || machine;
    const { writesByItemNo, checkerByDay, subIndexByNo } = gatherFor(srcMachine);
    let xml = await zip.file(sh.xml).async("string");
    const day1col = sh.day1col, itemRow = sh.itemRow, subRows = sh.subRows || [], cbRow = sh.cbRow;
    const dStart = sh.dayStart, dEnd = sh.dayEnd;

    // resolve sub-no -> row for this sheet (รองรับ subRows ทั้งแบบ array เดิม และ object map ใหม่)
    const subNoToRow = {};
    const _srIsMap = subRows && !Array.isArray(subRows);
    Object.keys(subIndexByNo).forEach((no) => {
      if (_srIsMap) { if (subRows[no] != null) subNoToRow[no] = subRows[no]; }
      else { const idx = subIndexByNo[no]; if (subRows[idx]) subNoToRow[no] = subRows[idx]; }
    });

    writesByItemNo.forEach((w) => {
      if (w.day < dStart || w.day > dEnd) return;
      const row = w.no.includes(".") ? subNoToRow[w.no] : itemRow[parseInt(w.no, 10)];
      if (!row) return;
      const col = day1col + (w.day - dStart);
      xml = setCellXml(xml, colLetter(col) + row, w.text, fillXfId);
    });
    // Check by names per day
    if (cbRow) {
      Object.keys(checkerByDay).forEach((dayStr) => {
        const day = +dayStr;
        if (day < dStart || day > dEnd) return;
        const col = day1col + (day - dStart);
        xml = setCellXml(xml, colLetter(col) + cbRow, checkerByDay[day], fillXfId);
      });
    }
    zip.file(sh.xml, xml);
  }

  const out = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  const safe = mname.replace(/[\\/:*?"<>|]/g, "");
  const fname = `${safe}_${TH_MONTHS[month0]}_${year + 543}.xlsx`;
  if (!res) return out; // โหมดคืน buffer (ไว้แนบเมล)
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(fname)}`);
  res.end(out);
}

// เรียก exportFromTemplate แบบคืน buffer (ไว้แนบเมล)
async function exportTemplateToBuffer(opts) {
  return await exportFromTemplate({ ...opts, res: null });
}

/* ---------- ผล Export รายไฟล์ (15 ก.ย. 2026 · todo ข้อ 46) ----------
 * หน้าเว็บยิงดาวน์โหลดทีละไฟล์ด้วย <a download> ซึ่งไม่มีทางรู้ว่าไฟล์ไหนพัง/ไม่มา
 * ทุกไฟล์ในรอบเดียวกันจึงติด ?job=<เลขรอบ> มา แล้ว server จดผลรายเครื่องไว้ที่นี่
 * หน้าเว็บถาม GET /api/export-status?job= แล้วสรุปท้ายงาน
 * state: running -> ok | fail · fallback:true = ส่งไฟล์ได้ แต่เป็น .xlsx สำรอง ไม่ใช่ฟอร์มจริง
 *   (Excel ค้าง/หมดเวลา — อาการเดียวกับ todo ข้อ 47 ที่เคยเงียบ)
 * ⚠ เก็บในหน่วยความจำ 30 นาทีพอ ไม่ต้องลง DB — รีสตาร์ทแล้วหาย หน้าเว็บจะรายงานว่า "ไม่มา" ซึ่งถูกต้อง */
const EXPORT_JOBS = new Map();
function trackExport(req, res, machine) {
  const job = String(req.query.job || "").replace(/[^\w-]/g, "").slice(0, 40);
  if (!job) return () => {};
  const now = Date.now();
  for (const [k, v] of EXPORT_JOBS) if (now - v.at > 30 * 60000) EXPORT_JOBS.delete(k);
  if (!EXPORT_JOBS.has(job)) {
    if (EXPORT_JOBS.size > 300) return () => {};        // กันใครยิงเลขรอบมั่ว ๆ จนหน่วยความจำบวม
    EXPORT_JOBS.set(job, { at: now, rows: {} });
  }
  const rows = EXPORT_JOBS.get(job).rows;
  if (Object.keys(rows).length > 400) return () => {};
  const row = rows[machine] = { state: "running" };
  let done = false;
  const end = (state, error) => { if (done) return; done = true; row.state = state; if (error) row.error = error; };
  /* finish = ส่งครบทุกไบต์ · close ที่มาก่อน finish = สายขาด/เบราว์เซอร์ยกเลิกกลางทาง
   * (close มาหลัง finish ทุกครั้งอยู่แล้ว ตัว done กันไม่ให้ทับผล) */
  res.on("finish", () => end(res.statusCode < 400 ? "ok" : "fail",
    res.statusCode < 400 ? "" : "เซิร์ฟเวอร์สร้างไฟล์ไม่สำเร็จ (" + res.statusCode + ")"));
  res.on("close", () => end("fail", "ส่งไฟล์ขาดกลางทาง"));
  return (flag) => { if (flag) row[flag] = true; };
}
app.get("/api/export-status", (req, res) => {
  const j = EXPORT_JOBS.get(String(req.query.job || ""));
  res.json({ rows: j ? j.rows : {} });
});

/* ===== ใบ Daily ที่ "ระบบสร้างเอง" จากรายการตรวจเช็ค (ExcelJS) =====
 * เดิมเป็นทางสำรองท้ายสุดของ /api/export (เครื่องที่ไม่มีฟอร์มจริง) — แยกออกมาเป็นฟังก์ชัน 25 ก.ย. 2026
 * ให้ Export ปกติ + Auto-Export สิ้นเดือนใช้ตัวเดียวกัน
 * เครื่องที่ genForm("daily") = ใช้ตัวนี้เสมอ (ข้าม .xls ของโรงงาน) — สร้างจาก CHECKLISTS ปัจจุบัน
 * แก้/ลบ/เพิ่มข้อจากหน้าเว็บแล้ว ใบที่ export ขยับตามทันที (หน้างานขอ "ลบปลูกผักออก ข้อ 3 ขยับมาเป็น 2") */
async function buildGenDailyBook(machine, year, month0) {
  const daysInMonth = new Date(year, month0 + 1, 0).getDate();
  const items = (CHECKLISTS[machine] || []).filter((it) => !probeForm.isProbeNo(it.no));   // ข้อ P อยู่ใบ F-EN-004 แยก
  const mname = exportName(machine);
    // records for this machine/month
    const recs = recsOfMonth(year, month0).filter((r) => {   // รวมใบเก่าใน DB
      if (r.machine !== machine) return false;
      const d = new Date(r.date + "T00:00:00");
      return d.getFullYear() === year && d.getMonth() === month0;
    });
    // byDay: day -> { no -> text }
    const byDay = {};
    const checkerByDay = {}; // day -> name of checker
    const checkerSet = [];   // distinct checker names (in order)
    // ชื่อคน approve แยกตามยศ (28 ก.ย. 2026) — หัวหน้าลงแถว Leader ( Weekly ) · Supervisor ลงแถวรายเดือน (ดู stampApprove)
    const leaderByDay = {}, supByDay = supByDayOf(machine, year, month0, recs);   // Supervisor = รับรองรายเดือน (store.supSign)
    recs.forEach((r) => {
      const day = new Date(r.date + "T00:00:00").getDate();
      if (r.approved_by) leaderByDay[day] = r.approved_by;
      byDay[day] = byDay[day] || {};
      (r.items || []).forEach((it) => {
        const txt = it.value ? it.value : (it.result || "");
        if (txt) byDay[day][String(it.no)] = txt;
      });
      const who = r.operator || r.created_by || "";
      if (who) {
        checkerByDay[day] = who;
        if (!checkerSet.includes(who)) checkerSet.push(who);
      }
    });

    // guide images per item-no for this machine
    const guidesByItem = {};
    (store.guides[machine] || []).forEach((g) => {
      if (g.itemNo) (guidesByItem[String(g.itemNo)] = guidesByItem[String(g.itemNo)] || []).push(g);
    });

    // flatten rows: items with sub-points stay as ONE row carrying its subs
    const flat = [];
    items.forEach((it) => {
      if (it.subs && it.subs.length) {
        flat.push({ no: it.no, item: it.item, spec: it.spec, method: it.method, subs: it.subs });
      } else {
        flat.push({ no: it.no, item: it.item, spec: it.spec, method: it.method });
      }
    });

    const wb = new ExcelJS.Workbook();
    const thin = { style: "thin" };
    const border = { top: thin, left: thin, right: thin, bottom: thin };

    function buildSheet(dStart, dEnd) {
      const ws = wb.addWorksheet(`วันที่ ${dStart}-${dEnd}`, {
        pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0,
          horizontalCentered: true,
          margins: { left: 0.2, right: 0.2, top: 0.3, bottom: 0.3, header: 0.15, footer: 0.15 } },
      });
      const ndays = dEnd - dStart + 1;
      // columns: 1 No, 2 item, 3 spec, 4 method, 5 operation(image), 6 จุด(point#), 7.. days
      const DAYCOL0 = 7; // first day column
      ws.getColumn(1).width = 3.5;
      ws.getColumn(2).width = 16;
      ws.getColumn(3).width = 13;
      ws.getColumn(4).width = 7;
      ws.getColumn(5).width = 14;   // operation/image column
      ws.getColumn(6).width = 3;    // point number column
      for (let i = 0; i < ndays; i++) ws.getColumn(DAYCOL0 + i).width = 2.5;
      const lastCol = (DAYCOL0 - 1) + ndays;

      // ===== Header matching the original paper form =====
      const legL0 = Math.max(14, lastCol - 7); // legend left column
      // Title (row 1) — spans up to just before the legend box
      ws.mergeCells(1, 1, 1, legL0 - 1);
      const t = ws.getCell(1, 1);
      t.value = `ใบตรวจสอบ MACHINE ${String((zoneByCode(zoneOfMachine(machine)) || {}).name || "AUTOMATION").toUpperCase()} LINE ประจำวันก่อนการใช้งาน`;
      t.font = { bold: true, size: 15 };
      t.alignment = { horizontal: "center", vertical: "middle" };
      ws.getRow(1).height = 26;

      // MACHINE NAME box (rows 2-3, cols 1-3)
      ws.mergeCells(2, 1, 2, 3);
      ws.getCell(2, 1).value = "MACHINE NAME";
      ws.getCell(2, 1).font = { bold: true };
      ws.getCell(2, 1).alignment = { horizontal: "center", vertical: "middle" };
      ws.mergeCells(3, 1, 3, 3);
      ws.getCell(3, 1).value = mname;
      ws.getCell(3, 1).font = { bold: true, size: 12 };
      ws.getCell(3, 1).alignment = { horizontal: "center", vertical: "middle" };
      for (let rr = 2; rr <= 3; rr++) for (let c = 1; c <= 3; c++) ws.getCell(rr, c).border = border;

      // Month grid (rows 2-3, cols 4-9): "Month :" + Jan..Jun / Jul..Dec, circle current
      ws.mergeCells(2, 4, 3, 4);
      ws.getCell(2, 4).value = "Month :";
      ws.getCell(2, 4).font = { bold: true };
      ws.getCell(2, 4).alignment = { horizontal: "center", vertical: "middle" };
      ws.getCell(2, 4).border = border;
      ws.getCell(3, 4).border = border;
      const monthsTop = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "Jun."];
      const monthsBot = ["Jul.", "Aug.", "Sep.", "Oct.", "Nov.", "Dec."];
      for (let i = 0; i < 6; i++) {
        const colA = 5 + i;
        const top = ws.getCell(2, colA), bot = ws.getCell(3, colA);
        top.value = monthsTop[i]; bot.value = monthsBot[i];
        top.alignment = bot.alignment = { horizontal: "center", vertical: "middle" };
        top.border = bot.border = border;
        // highlight the selected month
        if (month0 === i) { top.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF176" } }; top.font = { bold: true }; }
        if (month0 === i + 6) { bot.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF176" } }; bot.font = { bold: true }; }
      }
      // Year box (rows 2-3, cols 11-12)
      ws.mergeCells(2, 11, 3, 12);
      ws.getCell(2, 11).value = `Year : ${year}`;
      ws.getCell(2, 11).font = { bold: true };
      ws.getCell(2, 11).alignment = { horizontal: "center", vertical: "middle" };
      ws.getCell(2, 11).border = border;

      // Symbol legend box on the right (rows 1-5, last 8 columns)
      const legL = legL0;
      ws.mergeCells(1, legL, 1, lastCol);
      ws.getCell(1, legL).value = "สัญลักษณ์";
      ws.getCell(1, legL).font = { bold: true };
      ws.getCell(1, legL).alignment = { horizontal: "center", vertical: "middle" };
      ws.getCell(1, legL).border = border;
      const legendRows = [
        ["O", "สามารถใช้งานได้"],
        ["X", "ผิดปกติไม่สามารถใช้งานได้"],
        ["-", "ไม่ได้ใช้งาน"],
        ["⊗", "พบสิ่งผิดปกติและได้ทำการแก้ไขแล้ว"],
      ];
      // place legend rows 2..5 (may overlap month grid area, but legend is far right)
      legendRows.forEach((lr, i) => {
        const rr = 2 + i;
        const symCell = ws.getCell(rr, legL);
        symCell.value = lr[0];
        symCell.font = { bold: true };
        symCell.alignment = { horizontal: "center", vertical: "middle" };
        symCell.border = border;
        ws.mergeCells(rr, legL + 1, rr, lastCol);
        const tx = ws.getCell(rr, legL + 1);
        tx.value = lr[1];
        tx.font = { size: 9 };
        tx.alignment = { horizontal: "left", vertical: "middle" };
        tx.border = border;
      });

      // ===== Table header row =====
      const HR = 6;
      const heads = ["No.", "Check item", "Specification", "Method", "Operation method and position check", "จุด"];
      for (let d = dStart; d <= dEnd; d++) heads.push(d);
      heads.forEach((h, i) => {
        const c = ws.getCell(HR, i + 1);
        c.value = h; c.font = { bold: true, size: 10 };
        c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        c.border = border;
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9E1F2" } };
      });
      ws.getRow(HR).height = 30;

      let r = HR + 1;
      // ---- uniform sizing: frame matches image so images fill nicely ----
      const SUBH = 18;        // height per sub-point row
      const IMG_W = 104;      // image width (fits col 5 in A4 portrait)
      const IMG_H = 58;       // image height
      const IMG_PAD = 18;     // vertical padding per image (px) for the frame
      const IMG_STEP = (IMG_H + 8) / 15; // vertical step in row-units between stacked images
      flat.forEach((fr) => {
        const imgs = guidesByItem[String(fr.no)] || [];
        const hasSubs = fr.subs && fr.subs.length;
        const nImg = Math.min(imgs.length, 4);
        // normal row height grows so the frame fits the image(s): ~ (IMG_H+pad) per image, in points
        const ROWH = nImg >= 1 ? nImg * (IMG_H + IMG_PAD) * 0.75 : 22;

        if (hasSubs) {
          const n = fr.subs.length;
          const startR = r;
          const endR = r + n - 1;
          // merge the descriptive columns (1-5) across all sub rows
          for (let c = 1; c <= 5; c++) ws.mergeCells(startR, c, endR, c);
          ws.getCell(startR, 1).value = fr.no;
          ws.getCell(startR, 2).value = fr.item;
          ws.getCell(startR, 3).value = fr.spec || "";
          ws.getCell(startR, 4).value = fr.method || "";
          ws.getCell(startR, 1).alignment = { horizontal: "center", vertical: "middle", wrapText: true };
          ws.getCell(startR, 2).alignment = { vertical: "middle", wrapText: true };
          ws.getCell(startR, 3).alignment = { vertical: "middle", wrapText: true };
          ws.getCell(startR, 4).alignment = { horizontal: "center", vertical: "middle" };

          // each sub-point on its own row -> real horizontal divider lines
          fr.subs.forEach((sub, i) => {
            const rr = startR + i;
            ws.getRow(rr).height = SUBH;
            // point number column (6)
            const pc = ws.getCell(rr, 6);
            pc.value = i + 1;
            pc.alignment = { horizontal: "center", vertical: "middle" };
            pc.font = { size: 9, bold: true };
            pc.border = border;
            // day cells
            for (let d = dStart; d <= dEnd; d++) {
              const c = ws.getCell(rr, DAYCOL0 + (d - dStart));
              c.border = border;
              c.alignment = { horizontal: "center", vertical: "middle" };
              c.font = { size: 9 };
              const v = byDay[d] && byDay[d][String(sub.no)];
              if (v) {
                c.value = v;
                if (v === "X") c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFC7CE" } };
              }
            }
          });
          // borders for merged descriptive cells: OUTER edges only
          const tS = { style: "thin" };
          for (let c = 1; c <= 5; c++) {
            for (let rr = startR; rr <= endR; rr++) {
              const cell = ws.getCell(rr, c);
              cell.border = {
                left: tS,
                right: tS,
                top: rr === startR ? tS : undefined,
                bottom: rr === endR ? tS : undefined,
              };
            }
          }
          // embed image(s) into col 5, stacked vertically (uniform size, no overlap)
          const subImgs = imgs.slice(0, 4);
          subImgs.forEach((g, idx) => {
            try {
              const fp = path.join(UPLOAD_DIR, g.file);
              if (fs.existsSync(fp)) {
                const ext = (g.file.split(".").pop() || "png").toLowerCase();
                const imgId = wb.addImage({ buffer: fs.readFileSync(fp), extension: ext === "jpg" ? "jpeg" : ext });
                const stepRows = (IMG_H + 6) / SUBH;
                ws.addImage(imgId, {
                  tl: { col: 4 + 0.08, row: startR - 1 + 0.15 + idx * stepRows },
                  ext: { width: IMG_W, height: IMG_H },
                });
              }
            } catch (e) { logSwallow("ใส่รูปลงใบ Excel ไม่ได้", e); }
          });
          r = endR + 1;
        } else {
          const row = ws.getRow(r);
          row.height = ROWH; // uniform height for every normal row
          ws.getCell(r, 1).value = fr.no;
          ws.getCell(r, 2).value = fr.item;
          ws.getCell(r, 3).value = fr.spec || "";
          ws.getCell(r, 4).value = fr.method || "";
          ws.getCell(r, 1).alignment = { horizontal: "center", vertical: "middle", wrapText: true };
          ws.getCell(r, 2).alignment = { vertical: "middle", wrapText: true };
          ws.getCell(r, 3).alignment = { vertical: "middle", wrapText: true };
          ws.getCell(r, 4).alignment = { horizontal: "center", vertical: "middle" };
          for (let c = 1; c <= 6; c++) ws.getCell(r, c).border = border;
          const rowImgs = imgs.slice(0, 4);
          rowImgs.forEach((g, idx) => {
            try {
              const fp = path.join(UPLOAD_DIR, g.file);
              if (fs.existsSync(fp)) {
                const ext = (g.file.split(".").pop() || "png").toLowerCase();
                const imgId = wb.addImage({ buffer: fs.readFileSync(fp), extension: ext === "jpg" ? "jpeg" : ext });
                ws.addImage(imgId, {
                  tl: { col: 4 + 0.08, row: r - 1 + 0.08 + idx * IMG_STEP },
                  ext: { width: IMG_W, height: IMG_H },
                });
              }
            } catch (e) { logSwallow("ใส่รูปลงใบ Excel ไม่ได้", e); }
          });
          for (let d = dStart; d <= dEnd; d++) {
            const c = ws.getCell(r, DAYCOL0 + (d - dStart));
            c.border = border;
            c.alignment = { horizontal: "center", vertical: "middle" };
            const v = byDay[d] && byDay[d][String(fr.no)];
            if (v) {
              c.value = v;
              if (v === "X") c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFC7CE" } };
            }
          }
          r++;
        }
      });
      // ===== Signature rows directly under the last item (like the form) =====
      /* กติกาเดียวกับใบฟอร์มจริง (buildXlsWrites): หัวหน้า = สัปดาห์ละครั้ง ลงกลางสัปดาห์ (อาทิตย์-เสาร์ ตัดตามชีต)
       * Supervisor = เดือนละครั้ง ที่วันล่าสุดที่ approve เฉพาะชีตที่มีวันนั้น */
      const inSheet = (d) => d >= dStart && d <= dEnd && d <= daysInMonth;
      const weekly = {};
      const weeks = new Map();
      Object.keys(leaderByDay).map(Number).filter(inSheet).forEach((d) => {
        const sun = d - new Date(year, month0, d).getDay();
        if (!weeks.has(sun) || d > weeks.get(sun)) weeks.set(sun, d);
      });
      weeks.forEach((lastDay, sun) => {
        const span = [];
        for (let i = 0; i < 7; i++) if (inSheet(sun + i)) span.push(sun + i);
        if (span.length) weekly[span[Math.floor((span.length - 1) / 2)]] = leaderByDay[lastDay];
      });
      const monthly = {};
      const supDays = Object.keys(supByDay).map(Number);
      const supLast = supDays.length ? Math.max(...supDays) : null;
      if (supLast != null && inSheet(supLast)) monthly[supLast] = supByDay[supLast];
      const sigRows = [
        { label: "Check by", byDay: checkerByDay },
        { label: "Leader ( Weekly )", byDay: weekly },
        { label: "Supervisor ( Monthy )", byDay: monthly },
      ];
      sigRows.forEach((sig) => {
        ws.getRow(r).height = 22;
        // label spans the left block (cols 1-6), under No.11
        ws.mergeCells(r, 1, r, 6);
        const lc = ws.getCell(r, 1);
        lc.value = sig.label;
        lc.font = { bold: true, size: 10 };
        lc.alignment = { horizontal: "center", vertical: "middle" };
        lc.border = border;
        // a day cell for each day (sign per day)
        for (let d = dStart; d <= dEnd; d++) {
          const c = ws.getCell(r, DAYCOL0 + (d - dStart));
          c.border = border;
          c.alignment = { horizontal: "center", vertical: "middle", textRotation: 90 };
          c.font = { size: 7 };
          if (sig.byDay && sig.byDay[d]) c.value = sig.byDay[d];
        }
        r++;
      });

      // ===== บันทึกเพิ่มเติม (notes box) =====
      r++; // small gap
      ws.mergeCells(r, 1, r, lastCol);
      const noteHdr = ws.getCell(r, 1);
      noteHdr.value = "บันทึกเพิ่มเติม";
      noteHdr.font = { bold: true, size: 10 };
      noteHdr.alignment = { horizontal: "left", vertical: "middle" };
      noteHdr.border = border;
      r++;
      // collect any record notes for this month
      const monthNotes = recs.filter((x) => x.note).map((x) => {
        const dd = new Date(x.date + "T00:00:00").getDate();
        return `(${dd}) ${x.note}`;
      });
      const noteBlockRows = 4;
      ws.mergeCells(r, 1, r + noteBlockRows - 1, lastCol);
      const noteBox = ws.getCell(r, 1);
      noteBox.value = monthNotes.join("    ");
      noteBox.alignment = { horizontal: "left", vertical: "top", wrapText: true };
      noteBox.font = { size: 9 };
      // border the whole note block
      for (let rr = r; rr < r + noteBlockRows; rr++) {
        for (let c = 1; c <= lastCol; c++) {
          const cell = ws.getCell(rr, c);
          cell.border = {
            left: c === 1 ? thin : undefined,
            right: c === lastCol ? thin : undefined,
            top: rr === r ? thin : undefined,
            bottom: rr === r + noteBlockRows - 1 ? thin : undefined,
          };
        }
      }
      r += noteBlockRows;

      ws.views = [{ state: "frozen", xSplit: 6, ySplit: HR }];
    }

    buildSheet(1, 15);
    if (daysInMonth > 15) buildSheet(16, daysInMonth);
    const safe = mname.replace(/[\\/:*?"<>|]/g, "");
    const fname = `${safe}_${TH_MONTHS[month0]}_${year + 543}.xlsx`;
    return { wb, fname };
}

/* ===== Export ใบตรวจเช็ค PROBE PIN ประจำวัน (F-EN-004) — 16 ต.ค. 2026 · probe_form.js =====
 * ฟอร์มเปล่าต่อยี่ห้อ templates_xls/am_probe/<key>.xlsx (zones/ALLMACHINE/split_probe.js) เติมด้วย Excel ตัวเดียวกับใบ Daily
 * ข้อนับ Probe pin ของเครื่องที่มีในใบ Daily อยู่แล้ว (AUTOMATION) = เอาค่าจากข้อนั้นลงแถว "จำนวนครั้งที่ใช้" (หลายช่อง = "a/b/c/d") */
/* night = ใบกะดึก (25 พ.ย. 2026 หน้างาน: "ทำให้ลง Excel ชีตกะ C ด้วย")
 *   ชีต <ยี่ห้อ>-C ของใบจริงหน้าตาเหมือน -A ทุกช่อง (เทียบแล้วทั้ง 6 ยี่ห้อ) ต่างแค่หัวคอลัมน์วันที่ "Shift : C ( 19:00 น. )"
 *   จึงใช้ฟอร์มเปล่ากะ A ตัวเดิม (am_probe/<key>.xlsx — รวมไฟล์ที่ผู้ดูแลอัปโหลดใหม่) แล้วเขียนหัวช่องนั้นทับ · ข้อมูลจาก probe_night แทนใบ Daily */
const PROBE_SHIFT_CELL = { row: 4, col: 8 };   // I5 "วันที่ / Shift : A ( 07:00 น. )"
function nightRecsOf(machine, year, month0) {
  if (!USE_SQLITE || !db) return [];
  const p = (n) => String(n).padStart(2, "0");
  return db.prepare("SELECT * FROM probe_night WHERE machine=? AND day BETWEEN ? AND ?").all(machine, `${year}-${p(month0 + 1)}-01`, `${year}-${p(month0 + 1)}-31`)
    .map(nightRow).map((r) => ({ machine: r.machine, date: r.day, items: r.items, note: r.note, operator: r.operator, created_by: r.operator, approved_by: r.approved_by }));
}
function buildProbeWrites(machine, year, month0, night) {
  if (night && !nightProbeOK(machine)) return null;
  const m = MACHINES.find((x) => x.code === machine);
  const ped = (store.probeEdit || {})[machine];   // ปิดใบ / เลือกฟอร์มยี่ห้ออื่น จากหน้าเว็บ (24 พ.ย. 2026)
  const f = probeForm.formOf(m, ped);
  if (!f || !(CHECKLISTS[machine] || []).some((it) => probeForm.isProbeNo(it.no))) return null;
  const file = `am_probe/${f.key}.xlsx`;
  if (!fs.existsSync(path.join(XLS_DIR, file))) return null;
  const sh = probeForm.sheetMap();
  const own = probeForm.countItemOf(CHECKLISTS[machine] || []);
  const srcRecs = () => (night ? nightRecsOf(machine, year, month0) : recsOfMonth(year, month0));
  const extra = own || night ? () => {
    const out = [];
    if (night) out.push({ sheet: 0, row: PROBE_SHIFT_CELL.row, col: PROBE_SHIFT_CELL.col, text: "วันที่   /   Shift : C   ( 19:00 น. )", ng: false });
    if (own) srcRecs().forEach((r) => {   // รวมใบเก่าใน DB
      if (r.machine !== machine) return;
      const d = new Date(r.date + "T00:00:00");
      if (d.getFullYear() !== year || d.getMonth() !== month0) return;
      const vals = own.nos.map((no) => {
        const it = (r.items || []).find((x) => String(x.no) === no);
        return it ? String(it.value || (it.result === "-" ? "-" : "")).trim() : "";
      }).filter(Boolean);
      if (vals.length) out.push({ sheet: 0, row: probeForm.COUNT_ROW, col: sh.day1col + (d.getDate() - sh.dayStart), text: vals.join("/"), ng: false });
    });
    return out;
  } : null;
  const built = buildXlsWrites(machine, year, month0, { file, sheets: [sh], routing: { headText: probeForm.headText(m, ped), headRaw: 1 }, extra, ...(night ? { recs: srcRecs } : {}) });
  if (built) built.fitOnePage = 1;   // ฟอร์มตั้งพื้นที่พิมพ์เลยแถวหมายเหตุ/Format no. ไปหน้า 2
  return built;
}
app.get("/api/export-probe", async (req, res) => {
  const year = +req.query.year, month0 = +req.query.month - 1, machine = String(req.query.machine || "");
  const night = req.query.shift === "C";   // ใบกะดึก → ชีตกะ C (25 พ.ย. 2026)
  if (!year || isNaN(month0) || !machine) return res.status(400).send("missing params");
  const built = buildProbeWrites(machine, year, month0, night);
  if (!built) return res.status(404).send(night ? "เครื่องนี้ไม่มีใบ Probe pin กะดึก" : "เครื่องนี้ไม่มีใบตรวจเช็ค Probe pin");
  trackExport(req, res, (night ? "PROBEC:" : "PROBE:") + machine);   // ผลรายไฟล์ให้หน้าเว็บสรุป (เหมือน /api/export)
  try {
    if (await exportViaExcel({ res, machine, mname: exportName(machine), year, month0, built, prefix: night ? "Probe pin กะC_" : "Probe pin_" })) return;
  } catch (e) { /* ข้างล่าง */ }
  if (!res.headersSent) res.status(500).send("export failed — ต้องใช้ Microsoft Excel บนเครื่องเซิร์ฟเวอร์");
});

app.get("/api/export", async (req, res) => {
  try {
    const year = +req.query.year;
    const month0 = +req.query.month - 1; // 0-based
    const machine = req.query.machine; // single machine code
    if (!year || isNaN(month0) || !machine) return res.status(400).send("missing params");
    const markExport = trackExport(req, res, String(machine));

    const daysInMonth = new Date(year, month0 + 1, 0).getDate();
    const items = CHECKLISTS[machine] || [];
    const mname = exportName(machine);

    // เครื่องที่ใช้ใบที่ระบบสร้างเอง (สร้าง/แก้รายการจากหน้าเว็บ) -> ข้ามฟอร์มโรงงานทั้งหมด ไปที่ buildGenDailyBook
    const gen = genForm("daily", machine);
    /* ใบที่ระบบสร้าง + มีฟอร์มแม่แบบ (16 ต.ค. 2026) = ฟอร์มโรงงานของเครื่องต้นแบบ สร้างแถวรายการใหม่ (genDailyPlan)
     * Excel ไม่สำเร็จ = ตกไปใบ ExcelJS เดิมข้างล่าง */
    if (gen && process.env.USE_XLS !== "0" && genDailyPlan(machine)) {
      try {
        if (await exportViaExcel({ res, machine, mname, year, month0 })) return;
      } catch (e) { /* ตกไปใบ ExcelJS */ }
      console.log("[export] " + machine + " ใบที่ระบบสร้างจากฟอร์มแม่แบบไม่สำเร็จ — ใช้ใบ ExcelJS แทน");
    }
    // ===== ใช้ Excel เติมข้อมูลลงไฟล์ .xls ต้นฉบับ (รูปเป๊ะ ไม่แปลง) =====
    if (!gen && process.env.USE_XLS !== "0") {
      try {
        const handled = await exportViaExcel({ res, machine, mname, year, month0 });
        if (handled) return;
      } catch (e) { /* ถ้าไม่มี Excel ลอง LibreOffice ต่อ */ }
      // ===== สำรอง 2: LibreOffice เติม .xls ต้นฉบับ (รูปเป๊ะ) สำหรับเครื่องที่ไม่มี Excel =====
      try {
        const handledLo = await exportViaLibreOffice({ res, machine, mname, year, month0 });
        if (handledLo) return;
      } catch (e) { /* ตกไป .xlsx สำรอง */ }
      /* เครื่องนี้มีฟอร์มจริง (.xls) แต่ทั้ง Excel และ LibreOffice ไม่สำเร็จ = ได้ใบสำรองหน้าตาไม่เหมือนฟอร์ม
       * ต้องบอกคนกด — เครื่องที่ไม่มีฟอร์มจริงตั้งแต่แรก (ไม่มีใน _routing) ใช้ใบสำรองเป็นปกติ ไม่นับ */
      if (XLS_CFG._routing && XLS_CFG._routing[machine]) {
        markExport("fallback");
        console.log("[export] " + machine + " ตกไปใบสำรอง .xlsx (Excel/LibreOffice ไม่สำเร็จ)");
      }
    }

    // ===== สำรอง: template .xlsx มาตรฐาน =====
    const tplCode = TEMPLATE_MAP[machine];
    const tplPath = tplCode ? path.join(TEMPLATE_DIR, tplCode + ".xlsx") : null;
    if (!gen && tplPath && fs.existsSync(tplPath)) {
      await exportFromTemplate({ res, tplCode, tplPath, machine, mname, year, month0, daysInMonth });
      return;
    }
    // ===== otherwise: fall back to generated form below =====

    const { wb, fname } = await buildGenDailyBook(machine, year, month0);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(fname)}`);
    await wb.xlsx.write(res);
    res.end();
  } catch (e) {
    console.error("export error", e);
    res.status(500).send("export failed");
  }
});


/* รายการใบเช็ค — เลือกช่วงได้ 3 แบบ
 *   ?from=YYYY-MM-DD&to=YYYY-MM-DD   ช่วงวันที่ (หน้าเว็บใช้แบบนี้เป็นหลัก)
 *   ?year=&month=                    ทั้งปี/ทั้งเดือน (ของเดิม ยังใช้ได้)
 *   ?all=1                           ทั้งหมดจริง ๆ ตั้งแต่วันแรก
 * ⚠ ไม่ส่งอะไรมาเลย = **เดือนปัจจุบัน** ไม่ใช่ทั้งหมดเหมือนเมื่อก่อน
 *   ของเดิมคืนทุกใบตั้งแต่วันแรก พอข้อมูลโตถึง 33,529 ใบ = 31 MB ต่อการเรียกหนึ่งครั้ง
 *   และหน้าเว็บเรียกทุกครั้งที่มีคนกดบันทึก (ผ่าน SSE) = 100 เครื่อง × 31 MB ต่อการบันทึก 1 ครั้ง
 *   เดือนเดียวเหลือ ~298 KB · ดู docs/scale.md
 * วันที่เก็บเป็นข้อความ YYYY-MM-DD อยู่แล้ว เทียบด้วย < > ตรง ๆ ได้ ไม่ต้องแปลงเป็น Date */
/* ---------- เลขนับสะสมที่ค้างมาจากใบก่อนหน้า (Probe Pin) — 7 ก.ย. 2026 ----------
 * กติกาเดียวกับ carryOf() ของ fixture.js เป๊ะ ๆ แต่ของ Daily เดินด้วย "วันที่" ไม่ใช่เดือน
 * "จำนวนครั้งการใช้ Probe pin" เป็นเลขสะสม ไม่ใช่ค่าที่วัดใหม่ทุกวัน — เปิดใบใหม่มาช่องว่างเปล่า
 * คนกรอกจึงไม่รู้ว่ารอบก่อนนับไว้เท่าไร ต้องไปเปิดใบเมื่อวานดูเอง
 * ⚠ เดินย้อนหลังแล้ว **หยุดที่ใบที่ติ๊ก replaced** — เลขก่อนหน้านั้นเป็นของ Pin ตัวเก่า ไม่เกี่ยวแล้ว
 * ⚠ เช็ค replaced ก่อน value เสมอ — ใบที่ติ๊กเปลี่ยนมักกรอกเลขตอนถอดออกไว้ด้วย
 *   ถ้าหยิบมาโชว์จะกลายเป็น "Pin ตัวใหม่ใช้ไปแล้วหลายพันครั้ง"
 * คืน { "<เลขข้อ>": { v, when, repl:{when} } } — หน้าเว็บเอาไปทำป้าย ⏳ ใต้ช่องกรอก */
app.get("/api/records/carry", (req, res) => {
  const machine = String(req.query.machine || "");
  const date = String(req.query.date || "").slice(0, 10);
  if (!machine) return res.status(400).json({ error: "ระบุเครื่อง" });
  const hits = store.records
    .filter((r) => r.machine === machine && (!date || r.date < date))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));   // ใหม่สุดก่อน
  const out = {};
  const stop = {};                       // ข้อไหนเจอ "เปลี่ยนแล้ว" ไปแล้ว = หยุดเดินของข้อนั้น
  hits.forEach((r) => {
    (r.items || []).forEach((it) => {
      const no = String(it.no);
      if (stop[no]) return;
      if (it.replaced) {
        out[no] = out[no] || {};
        out[no].repl = { when: fmtDateTH(r.date) };
        stop[no] = 1;
        return;
      }
      if (!it.value || (out[no] && out[no].v)) return;
      out[no] = out[no] || {};
      out[no].v = String(it.value);
      out[no].when = fmtDateTH(r.date);
    });
  });
  // ข้อที่ไม่มีทั้งเลขและไม่เคยเปลี่ยน ไม่ต้องส่งไป
  Object.keys(out).forEach((k) => { if (!out[k].v && !out[k].repl) delete out[k]; });
  /* ข้อระบุตัวตน Jig / Fixture — แถม "ค่าที่เคยกรอก" ไปให้เลือกจากลิสต์ ไม่ต้องพิมพ์เอง
   * (16 ก.ย. 2026 หน้างานขอให้กรอกสะดวกขึ้น หลังจากบังคับกรอกข้อพวกนี้)
   * กันพิมพ์ผิดเป็นหลัก — "FJ-HD-1971" กับ "FJ-HD-197I" ตาดูเหมือนกันแต่ค้นไม่เจอ
   * ⚠ ส่งเฉพาะข้อพวกนี้ (ใบหนึ่งมีไม่เกิน 3 ข้อ) ไม่งั้น payload บวมเพราะใบหนึ่งมีเป็นสิบข้อ
   * ⚠ ไม่เอา "-" เข้าลิสต์ — มีปุ่มของมันเองอยู่แล้ว ใส่ซ้ำรกเปล่า ๆ */
  /* 28 ก.ย. 2026 หน้างาน: "จำใน daily check ได้ไหม หมายเลข jig / FIXTURE / Model name ของ KOITO
   *   กรอกครั้งต่อไปให้มี dropdown ให้เลือก เหมือนจำค่าที่เคยกรอก" — datalist เดิมมองไม่เห็น (โผล่ตอนพิมพ์เท่านั้น
   *   บนมือถือแทบไม่ขึ้น) หน้าเว็บจึงเปลี่ยนเป็น <select> ที่เห็นชัด แล้วที่นี่ส่งมาเพิ่ม:
   *   hist  = ค่าของเครื่องนี้ ใหม่สุดก่อน (20 ค่า — เดิม 8)
   *   zhist = ค่าจากเครื่องอื่นในพื้นที่เดียวกัน ของข้อ "ชนิดเดียวกัน" (เลข Jig / ชื่อ Jig / Model) — Jig ย้ายเครื่องได้
   *   ⚠ จับคู่ด้วยชนิดของข้อ (textEntryKind) ไม่ใช่เลขข้อ — ใบคนละแบบวางลำดับข้อไม่เหมือนกัน */
  const zone = zoneOfMachine(machine);
  const zoneCodes = new Set(MACHINES.filter((m) => m.zone === zone && m.code !== machine).map((m) => m.code));
  let zrecs = null;                     // ใบของเครื่องอื่นในพื้นที่ — หาเมื่อจำเป็นเท่านั้น (ใบนี้มีข้อระบุตัวตน)
  (CHECKLISTS[machine] || []).forEach((it) => {
    if (!isTextEntryItem(it.item)) return;
    if (Array.isArray(it.subs) && it.subs.length) return;
    const no = String(it.no), seen = [];
    for (const r of hits) {
      const x = (r.items || []).find((y) => String(y.no) === no);
      const v = x && String(x.value || "").trim();
      if (v && v !== "-" && !seen.includes(v)) seen.push(v);
      if (seen.length >= 20) break;
    }
    if (!zrecs) zrecs = store.records.filter((r) => zoneCodes.has(r.machine))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const kind = textEntryKind(it.item), zseen = [];
    for (const r of zrecs) {
      (r.items || []).forEach((y) => {
        if (zseen.length >= 30 || !isTextEntryItem(y.item) || textEntryKind(y.item) !== kind) return;
        const v = String(y.value || "").trim();
        if (v && v !== "-" && !seen.includes(v) && !zseen.includes(v)) zseen.push(v);
      });
      if (zseen.length >= 30) break;
    }
    if (seen.length || zseen.length) { out[no] = out[no] || {}; out[no].hist = seen; out[no].zhist = zseen; }
  });
  res.json(out);
});
// วันที่แบบสั้นไว้โชว์บนป้าย ("5 ก.ย. 69")
function fmtDateTH(ymd) {
  const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(ymd || "");
  const MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  return `${+m[3]} ${MON[+m[2] - 1]} ${String(+m[1] + 543).slice(2)}`;
}

app.get("/api/records", (req, res) => {
  const { year, month, machine, all } = req.query;
  let from = (req.query.from || "").toString().slice(0, 10);
  let to = (req.query.to || "").toString().slice(0, 10);
  if (all !== "1" && !from && !to && !year && !month) {
    const now = new Date();
    from = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
    to = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-31`;
  }
  // ช่วงจาก year/month ด้วย — ใช้ตัดสินว่าต้องอ่านใบเก่าใน DB ไหม (ดู "ใบ Daily ช่วงร้อน")
  let qf = from, qt = to;
  if (year) {
    const y = String(year), m = month ? String(month).padStart(2, "0") : "";
    if (!qf || qf < `${y}-${m || "01"}-01`) qf = `${y}-${m || "01"}-01`;
    if (!qt || qt > `${y}-${m || "12"}-31`) qt = `${y}-${m || "12"}-31`;
  }
  let rows = recsBetween(qf || null, qt || null);
  if (from) rows = rows.filter((r) => r.date >= from);
  if (to) rows = rows.filter((r) => r.date <= to);
  rows = rows.filter((r) => inRange(r, year, month));
  if (machine && machine !== "ALL") rows = rows.filter((r) => r.machine === machine);
  rows = rows.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
  res.json(rows);
});

app.get("/api/summary", (req, res) => {
  const { year, month } = req.query;
  const counts = {}, ngs = {};
  /* ระบุปี = อ่านใบเก่าใน DB ของปีนั้นด้วย · ไม่ระบุ (ตลอดกาล) = นับส่วนเก่าด้วย SQL ไม่ดึงทุกใบขึ้นแรม (ดู "ใบ Daily ช่วงร้อน") */
  const src = year ? recsBetween(`${year}-${month ? String(month).padStart(2, "0") : "01"}-01`, `${year}-${month ? String(month).padStart(2, "0") : "12"}-31`) : store.records;
  src.filter((r) => inRange(r, year, month)).forEach((r) => {
    counts[r.machine] = (counts[r.machine] || 0) + 1;
    if (hasNG(r)) ngs[r.machine] = (ngs[r.machine] || 0) + 1;
  });
  if (!year && !month && USE_SQLITE && HOT_FROM) {
    try {
      db.prepare(`SELECT ${REC_MC} m, COUNT(*) n, SUM(CASE WHEN EXISTS (SELECT 1 FROM json_each(data,'$.items') WHERE json_extract(value,'$.result')='X') THEN 1 ELSE 0 END) g
        FROM records WHERE ${REC_DATE} < ? GROUP BY ${REC_MC}`).all(HOT_FROM).forEach((x) => {
        if (!x.m) return;
        counts[x.m] = (counts[x.m] || 0) + x.n; if (x.g) ngs[x.m] = (ngs[x.m] || 0) + x.g;
      });
    } catch (e) { logSwallow("นับใบเก่าไม่ได้", e); }
  }
  res.json(MACHINES.map((m) => ({ ...m, count: counts[m.code] || 0, ng: ngs[m.code] || 0 })));
});

/* ---------- Dashboard ของ Daily: การ์ดรายเครื่อง + ตารางวันที่ขาดเช็ค (18 ก.ย. 2026) ----------
 * หน้างานขอ: "การ์ดใน DAILY ทำให้แจ้งเตือน PM ด้วยและจำนวน PROBE เหมือนการ์ด BOSCH"
 *            "หลอดกราฟใน DASHBOARD ให้เปลี่ยนเป็นแสดงบอกว่าไม่ได้เช็ควันไหน … บาง ZONE มีเยอะ ยาว"
 * ส่งของที่หน้าเว็บคำนวณเองไม่ได้ในคำขอเดียว — ไม่ใช่ทีละเครื่อง (FCT มี 263 เครื่อง)
 *   days[code][ymd] = [จำนวนใบ, มี NG 1/0, อนุมัติครบ 1/0]   เฉพาะวันที่มีใบ (ว่าง = ไม่ได้เช็ค)
 *   last[code]      = ใบล่าสุด "ตลอดกาล" ไม่ใช่แค่ในช่วง (การ์ดบอก "เช็คล่าสุด" ต้องเห็นของเดือนก่อนด้วย)
 *   first[code]     = วันที่ของใบแรกสุด — หน้าเว็บเริ่มนับ "ขาดเช็ค" ตั้งแต่วันนี้ ไม่ใช่ตั้งแต่ต้นเดือน
 *                     (เครื่องที่เพิ่งเพิ่มเข้าระบบ เช่น ROBOT SOLDERING 18 ก.ย. เคยขึ้น "ขาดเช็ค 17 วัน" ทั้งที่เพิ่งมีวันแรก)
 *   pin[code]       = เลข Probe Pin ที่ค้างอยู่ (ท่าเดียวกับ /api/records/carry: ใหม่สุดก่อน หยุดที่ "เปลี่ยนแล้ว")
 * ⚠ ข้อมูลใน days ไม่มีรายการข้อ — เบาพอจะขอทั้งปีได้ (ปีหนึ่ง ~ใบละ 20 ไบต์) */
const PIN_ITEM_RE = /probe\s*pin/i;
function pinBandOf(spec) {
  const s = String(spec || "");
  const at = s.indexOf("ระหว่าง");
  const m = (at >= 0 ? s.slice(at) : s).match(/(\d[\d,]*(?:\.\d+)?)\s*[-–]\s*(\d[\d,]*(?:\.\d+)?)/);
  if (!m) return null;
  const a = +m[1].replace(/,/g, ""), b = +m[2].replace(/,/g, "");
  return isFinite(a) && isFinite(b) ? { min: Math.min(a, b), max: Math.max(a, b) } : null;
}
function pinItemOf(code) {
  // valSpec = ข้อ O/X + เลขนับของ SIS (25 ก.ย. 2026) — มีเลขในใบ Daily แล้วการ์ดใช้เลขรายวันก่อนใบ PM
  const it = (CHECKLISTS[code] || []).find((x) => PIN_ITEM_RE.test(x.item || "") && (pinBandOf(x.spec) || pinBandOf(x.valSpec)));
  if (!it) return null;
  const keys = (Array.isArray(it.subs) && it.subs.length) ? it.subs.map((s) => String(s.no)) : [String(it.no)];
  return { no: String(it.no), keys, band: pinBandOf(it.spec) || pinBandOf(it.valSpec) };
}
/* ข้อนับหลายตัวในใบเดียว (6 ต.ค. 2026 — SIS ใบ 05-10-26: Probe pin + Connector แยก Left/Right)
 * หน้างาน: "ใน dashboard ก็เพิ่มแสดงตัวพวกนี้ให้ด้วย" — การ์ดเดิมโชว์เลขเดียว (สูงสุดของข้อ Probe pin ข้อแรก)
 * ใช้กับข้อที่มี shotGroup (ข้อนับของหน้าจอโปรแกรม) เท่านั้น เครื่องอื่นยังเป็นบรรทัด PROBE PIN แบบเดิม
 * คืน [{ part, band, sides:[{ no, lbl }] }] · เลขแต่ละข้าง = ใบใหม่สุดที่มีเลข หยุดที่ "เปลี่ยนแล้ว" (กติกาเดียวกับ pin) */
function cntItemsOf(code) {
  return (CHECKLISTS[code] || []).filter((it) => it.shotGroup && isValueEntrySpec(it.spec)).map((it) => ({
    part: /connector/i.test(it.item || "") && !PIN_ITEM_RE.test(it.item || "") ? "CONNECTOR" : "PROBE PIN",
    band: pinBandOf(it.spec),
    sides: (Array.isArray(it.subs) && it.subs.length ? it.subs : [{ no: it.no, label: "" }]).map((x) => ({ no: String(x.no), lbl: String(x.label || "") })),
  }));
}
/* SIS เก็บ "จำนวนครั้งที่ใช้ Probe pin" ไว้ใน **ใบ PM รายเดือน** ไม่ใช่ใบ Daily
 * (ใบ Daily ของ SIS เช็คแค่สภาพ "ไม่หัก ไม่งอ ไม่ยุบตัว" ไม่มีช่องลงเลข — ใบจริงเป็นแบบนั้น
 *  ห้ามเติมข้อเข้าไปในใบ Daily เอง เพราะ xls_map ไม่มีแถวให้เขียนตอน Export)
 * การ์ด Dashboard จึงถอยไปอ่านจาก PM_CHECKLISTS + pmStore เมื่อใบ Daily ไม่มีข้อที่เป็นตัวเลข
 * → ตอนนี้ SISTSU / SISMCU ขึ้นเพดาน 50,000 บนการ์ดแล้ว (เกณฑ์ 45,000-50,000 จากใบ PM จริง)
 * ⚠ อ่าน PM_CHECKLISTS สด ๆ ทุกครั้ง — แก้ข้อความเกณฑ์จากหน้าเว็บแล้วมีผลทันที ไม่ต้องรีสตาร์ท */
function pmPinItemOf(code) {
  const it = (PM_CHECKLISTS[code] || []).find((x) => PIN_ITEM_RE.test(x.name || "") && pinBandOf(x.method));
  return it ? { no: String(it.no), band: pinBandOf(it.method) } : null;
}
function pmPinOf(code) {
  const pi = pmPinItemOf(code);
  if (!pi) return null;
  const hits = pmStore.records.filter((r) => r.machine === code)
    .sort((a, b) => (+b.year * 12 + +b.month) - (+a.year * 12 + +a.month));
  for (const r of hits) {
    const it = (r.items || []).find((x) => String(x.no) === pi.no);
    if (!it) continue;
    const when = `${MONTHS_TH_SHORT[+r.month - 1]} ${+r.year + 543}`;
    if (it.replaced) return { repl: when, band: pi.band, pm: 1 };   // เปลี่ยนแล้ว = หยุดนับ (กติกาเดียวกับ Daily)
    const vals = (Array.isArray(it.values) ? it.values : [])
      .map((v) => parseFloat(String(v || "").replace(/,/g, ""))).filter((v) => isFinite(v));
    if (vals.length) return { v: Math.max(...vals), when, date: `${r.year}-${String(r.month).padStart(2, "0")}-01`, band: pi.band, pm: 1 };
  }
  return { band: pi.band, pm: 1 };     // มีข้อแล้วแต่ยังไม่เคยกรอก — การ์ดขึ้น "ยังไม่มีเลข · เพดาน 50,000"
}
app.get("/api/dashboard/board", (req, res) => {
  const zone = String(req.query.zone || "ALL").toUpperCase();
  const from = String(req.query.from || "").slice(0, 10), to = String(req.query.to || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to))
    return res.status(400).json({ error: "ระบุช่วงวันที่ from/to (YYYY-MM-DD)" });
  const codes = new Set(MACHINES.filter((m) => !m.hidden && (zone === "ALL" || m.zone === zone)).map((m) => m.code));
  const days = {}, last = {}, pin = {}, first = {}, cnt = {};
  const byMc = {};
  // ช่วงที่ดูเก่ากว่าช่วงร้อน = เติมใบเก่าในช่วงนั้นจาก DB (อ่านอย่างเดียว) · ใบแรกของเครื่องเอาจาก firstDateOf ข้างล่าง
  const srcRecs = HOT_FROM && from < HOT_FROM ? store.records.concat(coldRows(`${REC_DATE} >= ? AND ${REC_DATE} <= ?`, [from, to]).map((x) => x.r)) : store.records;
  srcRecs.forEach((r) => {
    if (!codes.has(r.machine)) return;
    (byMc[r.machine] = byMc[r.machine] || []).push(r);
    if (r.date < from || r.date > to || r.setupFill) return;   // ใบที่เติมค่า Probe จาก Setup ไม่ใช่การเช็ค Daily
    const d = (days[r.machine] = days[r.machine] || {});
    const c = d[r.date] || [0, 0, 1];
    c[0]++;
    if (hasNG(r)) c[1] = 1;
    if (!r.approved_by) c[2] = 0;
    d[r.date] = c;
  });
  Object.entries(byMc).forEach(([code, list]) => {
    list.sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.id || 0) - (a.id || 0));
    const L = list.find((x) => !x.setupFill) || list[0];
    last[code] = { date: L.date, by: L.operator || L.created_by || "", appr: L.approved_by || "" };
    first[code] = firstDateOf(code, list[list.length - 1].date);   // ใบแรกจริงอาจอยู่ในส่วนเก่าใน DB
    const ci = cntItemsOf(code);
    if (ci.length) cnt[code] = ci.map((c) => ({ part: c.part, band: c.band, sides: c.sides.map((sd) => {
      for (const r of list) {
        const it = (r.items || []).find((x) => String(x.no) === sd.no);
        if (!it) continue;
        if (it.replaced) return { lbl: sd.lbl, repl: fmtDateTH(r.date) };
        const v = parseFloat(String(it.value || "").replace(/,/g, ""));
        if (isFinite(v)) return { lbl: sd.lbl, v, when: fmtDateTH(r.date), date: r.date };
      }
      return { lbl: sd.lbl };
    }) }));
    const pi = pinItemOf(code);
    if (!pi) return;
    for (const r of list) {
      const hit = (r.items || []).filter((it) => pi.keys.includes(String(it.no)));
      if (hit.some((it) => it.replaced)) { pin[code] = { repl: fmtDateTH(r.date), band: pi.band }; break; }
      const vals = hit.map((it) => parseFloat(String(it.value || "").replace(/,/g, ""))).filter((v) => isFinite(v));
      if (vals.length) { pin[code] = { v: Math.max(...vals), when: fmtDateTH(r.date), date: r.date, band: pi.band }; break; }
    }
  });
  /* ยังไม่เจอเลขจากใบ Daily — ลองใบ PM ต่อ (SIS) แล้วค่อยถอยไปส่งแค่เกณฑ์
   * เพื่อให้การ์ดบอกได้ว่า "ยังไม่มีเลข · เพดาน …" แทนที่จะไม่ขึ้นอะไรเลย */
  codes.forEach((code) => {
    if (!cnt[code]) { const ci = cntItemsOf(code); if (ci.length) cnt[code] = ci.map((c) => ({ part: c.part, band: c.band, sides: c.sides.map((sd) => ({ lbl: sd.lbl })) })); }
    if (pin[code]) return;
    const p = pmPinOf(code);
    if (p) { pin[code] = p; return; }
    const pi = pinItemOf(code);
    if (pi) pin[code] = { band: pi.band };
  });
  res.json({ from, to, days, last, first, pin, cnt });
});

// ---------- Email notification on save ----------
function buildMailHtml(rec) {
  const mname = (MACHINES.find((m) => m.code === rec.machine) || {}).name || rec.machine;
  const items = rec.items || [];
  const ng = items.filter((it) => it.result === "X");
  const rows = items.map((it) => {
    const val = it.value ? it.value : (it.result || "-");
    const color = it.result === "X" ? "#dc2626" : (it.result === "O" ? "#16a34a" : "#64748b");
    return `<tr><td style="padding:4px 8px;border:1px solid #e2e8f0">ข้อ ${it.no}</td><td style="padding:4px 8px;border:1px solid #e2e8f0;color:${color};font-weight:600">${val}</td></tr>`;
  }).join("");
  return `
  <div style="font-family:sans-serif;font-size:14px;color:#0f172a">
    <h2 style="margin:0 0 8px">บันทึกการตรวจเช็คเครื่อง ${mname}</h2>
    <p style="margin:2px 0">วันที่ตรวจ: <b>${rec.date}</b></p>
    <p style="margin:2px 0">ผู้ตรวจ: <b>${rec.operator || "-"}</b></p>
    <p style="margin:2px 0">บันทึกเมื่อ: ${new Date(rec.created_at || Date.now()).toLocaleString("th-TH")}</p>
    <p style="margin:8px 0;color:${ng.length ? "#dc2626" : "#16a34a"};font-weight:700">
      ${ng.length ? `⚠ พบ NG ${ng.length} ข้อ (ข้อ ${ng.map((x) => x.no).join(", ")})` : "✓ ปกติทุกข้อ"}
    </p>
    <table style="border-collapse:collapse;margin-top:6px">${rows}</table>
    ${rec.note ? `<p style="margin-top:8px">หมายเหตุ: ${rec.note}</p>` : ""}
  </div>`;
}

// ---------- ส่งเมลอัตโนมัติ วันที่ 1,8,15,22 และสิ้นเดือน (แนบไฟล์ทุกเครื่อง) ----------
/* ---------- ผู้รับเมลแยกตามโซน ----------
 * store.mail.to      = ที่อยู่กลาง ใช้กับทุกโซนที่ไม่ได้ตั้งของตัวเอง (ของเดิม)
 * store.mail.zoneTo  = { ISIS: {to, cc}, ... } ตั้งเฉพาะโซนที่อยากแยกผู้รับ
 *
 * ยังไม่ตั้ง zoneTo = พฤติกรรมเหมือนเดิมทุกอย่าง (เมลทุกโซนไปที่ที่อยู่กลาง)
 * เมลทุกฉบับส่ง "ทีละโซน" อยู่แล้ว แต่โซนที่ยังไม่มีข้อมูลจะถูกข้าม
 * ตอนนี้จึงมีแต่ AUTOMATION ที่ได้เมล = เหมือนก่อนแยกโซนเป๊ะ ๆ */
function mailTo(zone) {
  const m = store.mail || {};
  const z = ((m.zoneTo || {})[zone]) || {};
  return {
    to: ((z.to || "").trim() || (m.to || "").trim()),
    cc: ((z.cc || "").trim() || undefined),
  };
}
/* อีเมลรายคนของหัวหน้า / Supervisor ที่ดูแลพื้นที่นี้ (28 ก.ย. 2026)
 * u.email กรอกที่ ตั้งค่าระบบ → จัดการผู้ใช้ · ดูแลทุกพื้นที่ (ALL) = ได้ของทุกพื้นที่
 * supervisor=false → หัวหน้า (ต่อท้ายผู้รับของเมลรายอาทิตย์) · true → Supervisor (เมลสรุปรายเดือน) */
function staffEmails(zone, supervisor) {
  return store.users.filter((u) => !u.guest && u.approved && u.email && u.role === "leader" && isSupervisor(u) === !!supervisor
    && (userZones(u).includes(zone) || userZones(u).includes(ALL_ZONES))).map((u) => u.email);
}
// รวมรายชื่ออีเมล ตัดซ้ำ (ไม่สนตัวพิมพ์) — ผู้รับเดิมของพื้นที่อาจเป็นคนเดียวกับหัวหน้าที่ใส่อีเมลไว้
function joinMails(...lists) {
  const seen = new Set();
  return [].concat(...lists.map((x) => [].concat(x || []).join(",").split(/[,;]/))).map((x) => x.trim())
    .filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase())).join(", ");
}
// ผู้รับของเมลฝั่ง "หัวหน้า" (Approve วันที่ 1/8/15/22/สิ้นเดือน · สรุปวันจันทร์ · เตือน PM วันที่ 25) = ผู้รับของพื้นที่ + หัวหน้าที่มีอีเมล
function mailToLeaders(zone) {
  const m = mailTo(zone);
  return { to: joinMails(m.to, staffEmails(zone, false)), cc: m.cc };
}
/* ผู้รับของเมลสรุปรายเดือน (Supervisor) — 28 ก.ย. 2026
 * หน้างานทัก: "ตั้งเมลที่ส่งได้ทุกที่ แต่กดส่ง supervisor ไปหาไม่ได้ ถ้ามันไม่อิงกับเมลที่ตั้งไว้จะมีทำไม"
 * เดิมส่งเฉพาะอีเมลรายคนของ Supervisor — ยังไม่มีใครใส่ = ไม่ส่งเลย ทั้งที่ตั้งผู้รับไว้แล้ว
 * ลำดับ: ช่อง Supervisor ของพื้นที่ > ช่อง Supervisor ของ "ทุกพื้นที่" > ผู้รับของพื้นที่เดียวกับเมลหัวหน้า (mailTo)
 *        แล้วต่อท้ายด้วยอีเมลรายคนของ Supervisor ที่ดูแลพื้นที่นั้น */
function mailToSup(zone) {
  const m = store.mail || {};
  const z = ((m.zoneTo || {})[zone]) || {};
  const base = (z.sup || "").trim() || (m.supTo || "").trim() || mailTo(zone).to;
  return { to: joinMails(base, staffEmails(zone, true)), cc: undefined };
}
/* จัดกลุ่มโซนตาม "ผู้รับ" — ผู้รับคนเดียวกันได้เมลฉบับเดียวที่รวมทุกโซนของเขาไว้
 * ไม่งั้นคนที่ดูแลทั้ง 3 พื้นที่จะได้เมลพร้อมกัน 3 ฉบับ เนื้อหาแยกกันคนละใบ
 * resolve = ฟังก์ชันหาผู้รับของโซนหนึ่ง (ปกติคือ mailTo แต่เมลสรุปสัปดาห์ใช้ลำดับต่างออกไป) */
// onlyZone มีค่า = ส่งเฉพาะพื้นที่นั้น (ปุ่มส่งเองรายพื้นที่) / ไม่มี = ทุกพื้นที่ตามปกติ
function pickZones(zones, onlyZone) {
  if (!onlyZone || onlyZone === "ALL") return zones;
  return zones.filter((z) => z === onlyZone);
}
function groupZonesByRecipient(zones, resolve) {
  resolve = resolve || mailTo;
  const map = new Map();
  zones.forEach((z) => {
    const { to, cc } = resolve(z);
    const key = (to || "") + "|" + (cc || "");
    if (!map.has(key)) map.set(key, { to, cc, zones: [] });
    map.get(key).zones.push(z);
  });
  return Array.from(map.values());
}
// ใส่ชื่อโซนหน้าหัวข้อเมลเฉพาะตอนแยกส่งหลายฉบับ — ฉบับเดียวหัวข้อเหมือนเดิม
function mailTag(zones, groupCount) {
  return groupCount > 1 ? `[${[].concat(zones).join(" \u00b7 ")}] ` : "";
}
// รวมผลส่งหลายฉบับให้เหลือคำตอบเดียว (หน้าเว็บเดิมอ่าน .ok/.error เหมือนเดิม)
function mailResults(list) {
  const sent = list.filter((r) => r.ok && !r.skipped);
  const failed = list.filter((r) => !r.ok);
  if (!list.length) return { ok: true, skipped: true, reason: "ไม่มีโซนที่ต้องส่ง" };
  if (!sent.length && !failed.length) return { ok: true, skipped: true, reason: list[0].reason || "ไม่มีอะไรค้าง" };
  if (failed.length && !sent.length) return { ok: false, error: failed.map((f) => f.zone + ": " + f.error).join(" · ") };
  return { ok: true, sent: sent.length, zones: sent.map((r) => r.zone), detail: list,
           error: failed.length ? failed.map((f) => f.zone + ": " + f.error).join(" · ") : undefined };
}

function mailTransporter() {
  const cfg = store.mail || {};
  if (!nodemailer || !cfg.host || !cfg.user) return null;
  const t = nodemailer.createTransport({
    host: cfg.host, port: cfg.port || 587, secure: !!cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass || "" },
    // เพิ่มเวลา + ทนต่อการส่งไฟล์ใหญ่ (กัน ECONNRESET)
    connectionTimeout: 60000,   // รอเชื่อมต่อ 60 วิ
    greetingTimeout: 30000,
    socketTimeout: 120000,      // รอส่งไฟล์ 2 นาที
    pool: false,
  });
  /* ลองส่งซ้ำเมื่อเน็ตสะดุด (30 ก.ย. 2026) — เจอจริง: เมลเตือน PM ล้มทั้งฉบับด้วย "read ECONNRESET" ครั้งเดียว
   * ซ้ำเฉพาะ error ฝั่งเครือข่าย (เชื่อมต่อหลุด/หมดเวลา) สูงสุด 3 ครั้ง รอ 20 → 40 วิ
   * error อื่น (รหัสผิด / ผู้รับผิด) โยนออกทันที — ส่งซ้ำไปก็ผิดเหมือนเดิม */
  const raw = t.sendMail.bind(t);
  const TRANSIENT = /ECONNRESET|ETIMEDOUT|ESOCKET|ECONNECTION|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|socket hang up|Greeting never received|Connection closed/i;
  t.sendMail = async (opts) => {
    for (let i = 1; ; i++) {
      try { return await raw(opts); }
      catch (e) {
        const why = `${e.code || ""} ${e.message || ""}`;
        if (i >= 3 || !TRANSIENT.test(why)) throw e;
        console.log(`[mail] ส่งไม่ผ่าน (${why.trim().slice(0, 80)}) — ลองใหม่ครั้งที่ ${i + 1} ใน ${i * 20} วิ`);
        await new Promise((r) => setTimeout(r, i * 20000));
      }
    }
  };
  return t;
}

// ลดขนาดรูปในไฟล์ xlsx (บีบรูปใน xl/media/) เพื่อให้ไฟล์เล็กพอส่งเมล
let _jimp = null, _jimpTried = false;
function getJimp() {
  if (_jimpTried) return _jimp;
  _jimpTried = true;
  try { _jimp = require("jimp"); } catch { _jimp = null; }
  return _jimp;
}
let _lastImgDiag = "";
async function compressXlsxImages(buffer, maxW, quality) {
  const Jimp = getJimp();
  if (!Jimp) { _lastImgDiag = "ไม่มีตัวบีบรูป (jimp)"; return buffer; }
  try {
    const zip = await JSZip.loadAsync(buffer);
    const allMedia = Object.keys(zip.files).filter((n) => /xl\/media\//i.test(n));
    const imgNames = allMedia.filter((n) => /\.(png|jpe?g|bmp)$/i.test(n));
    let before = 0, after = 0; const skipped = [];
    for (const name of allMedia) {
      const b = await zip.file(name).async("nodebuffer"); before += b.length;
      if (!/\.(png|jpe?g|bmp)$/i.test(name)) skipped.push(name.split(".").pop());
    }
    for (const name of imgNames) {
      try {
        const buf = await zip.file(name).async("nodebuffer");
        const img = await Jimp.read(buf);
        if (img.bitmap.width > maxW) img.resize(maxW, Jimp.AUTO);
        img.quality(quality);
        const outBuf = await img.getBufferAsync(Jimp.MIME_JPEG);
        if (outBuf.length < buf.length) zip.file(name, outBuf);
        after += Math.min(outBuf.length, buf.length);
      } catch { const b = await zip.file(name).async("nodebuffer"); after += b.length; }
    }
    _lastImgDiag = `${allMedia.length} รูป (บีบได้ ${imgNames.length}${skipped.length ? ", เวกเตอร์บีบไม่ได้ " + skipped.length : ""})`;
    console.log(`[mail] ${_lastImgDiag} ${(before/1024/1024).toFixed(1)}MB -> ~${(after/1024/1024).toFixed(1)}MB`);
    return await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
  } catch (e) { console.error("[mail] compress error:", e.message); _lastImgDiag = "บีบรูปผิดพลาด: " + e.message; return buffer; }
}

// ข้อความเมลอัตโนมัติ (แบบทางการ-เป็นกันเอง)
function scheduledMailBody(periodLabel) {
  return `<div style="font-family:Tahoma,sans-serif;font-size:15px;color:#1e293b;line-height:1.7">
    <p>สวัสดีครับพี่คิว</p>
    <p>ขอนำส่งไฟล์การ Maintenance ของเครื่องจักรแต่ละเครื่อง สำหรับ${periodLabel}ครับ โดยระบบจะจัดส่งไฟล์นี้ให้อัตโนมัติ (วันที่ 1, 8, 15, 22 และสิ้นเดือน)</p>
    <p>หากมีข้อสงสัยเพิ่มเติม สามารถแจ้งกลับได้เลยครับ</p>
    <p>ขอบคุณครับ</p>
  </div>`;
}

// เนื้อหาเมลแบบส่งลิงก์ (ให้ Leader คลิกเข้ามา approve ในเว็บ)
/* ===================== โครงเมล (ใช้ร่วมกันทุกฉบับ) =====================
 * เมลทุกใบหน้าตาเหมือนกัน: หัวสีน้ำเงิน (ชื่อเรื่อง + ช่วงเวลา + ป้ายพื้นที่)
 * เนื้อในกรอบขาว แล้วปิดท้ายด้วยปุ่มลิงก์กับหมายเหตุตัวเล็ก
 * ใช้ inline style ล้วน — โปรแกรมอ่านเมลตัด <style> ทิ้ง
 * ไม่พึ่งมุมโค้ง/พื้นหลังในการสื่อความหมาย เผื่อ Outlook ที่ตัดทิ้ง */
const MAIL_FONT = "font-family:'Segoe UI',Tahoma,sans-serif";
const MAIL_NAVY = "#1e3a8a";   // สีกลาง ใช้กับเมลที่รวมหลายพื้นที่
const mailBtnStyle = (c) => `display:inline-block;background:${c || "#2563eb"};color:#ffffff;` +
  `text-decoration:none;padding:11px 22px;border-radius:8px;font-weight:700;font-size:14px;` +
  `margin:0 8px 8px 0`;
/* สีหัวเมล = สีของพื้นที่นั้น (ดู color ใน ZONES) — จะได้แยกออกตั้งแต่ยังไม่ทันอ่าน
 * เมลที่รวมหลายพื้นที่ใช้สีกลาง เพราะเลือกสีใดสีหนึ่งจะทำให้เข้าใจผิดว่าเป็นของพื้นที่นั้น */
function mailZoneColor(zones) {
  const list = [].concat(zones || []).filter(Boolean);
  if (list.length !== 1) return MAIL_NAVY;
  const z = zoneByCode(list[0]);
  return (z && z.color) || MAIL_NAVY;
}
// ป้ายบอกว่าเมลฉบับนี้เป็นของพื้นที่ไหน — โชว์เสมอ ผู้รับจะได้ไม่ต้องเดา
function mailZoneBadge(zones) {
  const list = [].concat(zones || []).filter(Boolean);
  if (!list.length) return "";
  return list.map((z) => `<span style="display:inline-block;background:rgba(255,255,255,.18);` +
    `border:1px solid rgba(255,255,255,.35);border-radius:20px;padding:2px 11px;` +
    `font-size:12px;font-weight:700;letter-spacing:.4px;margin:8px 6px 0 0">${escHtml(z)}</span>`).join("");
}
function mailShell(o) {
  const head = o.color || mailZoneColor(o.zones);
  // links = [{label, href, color}] — เมลที่รวมหลายพื้นที่จะมีปุ่มแยกของแต่ละพื้นที่
  // (ไม่งั้นกดปุ่มเดียวแล้วไม่รู้ว่าจะพาไปพื้นที่ไหน) ส่ง link/linkText มาอย่างเดียวก็ได้ = ปุ่มเดียว
  const links = (o.links && o.links.length) ? o.links
              : (o.link ? [{ label: o.linkText || "เปิดระบบ", href: o.link }] : []);
  return `<div style="${MAIL_FONT};max-width:${o.width || 700}px;margin:0 auto;color:#1e293b;font-size:14px;line-height:1.65">
    <div style="background:${head};color:#ffffff;padding:18px 22px;border-radius:12px 12px 0 0">
      <div style="font-size:18px;font-weight:700">${o.icon || ""} ${escHtml(o.title || "")}</div>
      ${o.sub ? `<div style="font-size:13px;color:rgba(255,255,255,.82);margin-top:5px">${escHtml(o.sub)}</div>` : ""}
      ${mailZoneBadge(o.zones)}
    </div>
    <div style="background:#ffffff;border:1px solid #e2e8f0;border-top:0;border-radius:0 0 12px 12px;padding:20px 22px">
      ${o.body || ""}
      ${links.length ? `<p style="margin:22px 0 0">${links.map((L) =>
          `<a href="${L.href}" style="${mailBtnStyle(L.color || head)}">${escHtml(L.label)}</a>`).join("")}</p>
      <p style="margin:8px 0 0;font-size:12px;color:#94a3b8;line-height:1.7">เปิดไม่ได้? คัดลอกลิงก์ไปวางในเบราว์เซอร์<br>
        ${links.map((L) => `<a href="${L.href}" style="color:#64748b">${escHtml(L.href)}</a>`).join("<br>")}
        <br>(ต้องอยู่ในวง network เดียวกับเครื่อง server)</p>` : ""}
      ${o.note ? `<p style="margin:18px 0 0;padding-top:14px;border-top:1px solid #e2e8f0;color:#94a3b8;font-size:12px;line-height:1.6">${o.note}</p>` : ""}
    </div>
  </div>`;
}
// หัวตาราง/ช่องตาราง แบบเดียวกันทุกเมล
const mailTh = (t, align) => `<th style="padding:9px 11px;text-align:${align || "left"};background:#f1f5f9;` +
  `border-bottom:2px solid #cbd5e1;font-size:12.5px;color:#475569;font-weight:700;white-space:nowrap">${t}</th>`;
const mailTd = (t, extra) => `<td style="padding:8px 11px;border-bottom:1px solid #eef2f7;font-size:13.5px;${extra || ""}">${t}</td>`;
const mailTable = (head, rows) => `<table style="border-collapse:collapse;width:100%;margin-top:6px">
  <thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
// หัวข้อย่อยในเนื้อเมล
const mailH3 = (t, c) => `<div style="margin:20px 0 2px;font-size:15px;font-weight:700;color:${c || MAIL_NAVY}">${t}</div>`;

// links: ปุ่มของแต่ละพื้นที่ (ดู zoneLinks ในตัวส่ง) — พื้นที่เดียวก็เหลือปุ่มเดียวเหมือนเดิม
function linkMailBody(periodLabel, links, zones, reportN) {
  const many = [].concat(zones || []).length > 1;
  return mailShell({
    icon: "🔗", title: "ขอความกรุณาตรวจสอบและ Approve",
    sub: periodLabel, zones, links,
    body: `<p style="margin:0">สวัสดีครับ</p>
      <p style="margin:12px 0 0">รบกวนเข้าไปตรวจสอบและกด Approve รายการ <b>Daily Check Machine</b>
        ของ${escHtml(periodLabel)} ครับ</p>
      <p style="margin:12px 0 0;color:#64748b">${many
        ? "อีเมลฉบับนี้รวมหลายพื้นที่ไว้ด้วยกัน — กดปุ่มของพื้นที่ที่ต้องการ ระบบจะพาไปที่รายการของพื้นที่นั้นเลย"
        : "กดปุ่มด้านล่างแล้วระบบจะพาไปที่หน้ารายการให้เลย ไม่ต้องเข้าสู่ระบบใหม่"}</p>
      ${reportN ? `<p style="margin:12px 0 0">📎 แนบ <b>รายงานสรุป Daily Check &amp; PM</b> (PDF) ${reportN > 1 ? reportN + " ไฟล์ แยกตามพื้นที่" : "มาด้วย"}
        — % การเช็ค · วันที่ขาด · ข้อ NG · ใบรออนุมัติ · PM ของปีนี้</p>` : ""}
      <p style="margin:14px 0 0">ขอบคุณครับ</p>`,
    note: "อีเมลนี้ส่งอัตโนมัติจากระบบ Daily Check Machine — วันที่ 1, 8, 15, 22 และวันสุดท้ายของเดือน เวลา 8:00 น.",
  });
}
/* ปุ่มลิงก์รายพื้นที่ — พาเข้าพื้นที่ของตัวเองเสมอ แม้จะเป็นเมลที่รวมหลายพื้นที่
 * pathWithQuery ต้องมี ? หรือ & มาแล้ว (เดี๋ยวต่อ zone= ท้ายให้) */
function zoneLinks(zoneList, pathWithQuery, oneLabel) {
  const list = [].concat(zoneList || []);
  const sep = pathWithQuery.indexOf("?") >= 0 ? "&" : "?";
  return list.map((z) => ({
    label: list.length > 1 ? `เปิด ${z}` : (oneLabel || "เปิดระบบ"),
    href: pathWithQuery + sep + "zone=" + encodeURIComponent(z),
    color: (zoneByCode(z) || {}).color,
  }));
}

async function sendLinkMail(manual, onlyZone) {
  const cfg = store.mail || {};
  // ⚠ ไม่เช็ค cfg.to แล้ว (28 ก.ย. 2026) — ผู้รับอาจมีแค่อีเมลรายคนของหัวหน้า · กลุ่มที่ไม่มีผู้รับเลยตอบ error ของกลุ่มเอง
  if (!nodemailer || !cfg.enabled || !cfg.host || !cfg.user) {
    return { ok: false, error: "ยังไม่ได้ตั้งค่าอีเมล หรือปิดการใช้งานอยู่" };
  }
  const transporter = mailTransporter();
  if (!transporter) return { ok: false, error: "สร้างตัวส่งเมลไม่ได้" };
  const urls = lanURLs();
  // หา Leader สำหรับ auto-login ผ่านลิงก์ (ที่ admin กำหนด หรือ Leader คนแรก)
  let leader = store.users.find((u) => u.username === store.linkLeader && u.role === "leader");
  if (!leader) leader = store.users.find((u) => u.role === "leader");
  let keyParam = "";
  if (leader) {
    if (!leader.linkKey) { leader.linkKey = newToken(); save(); }
    keyParam = "&leaderkey=" + leader.linkKey;
  }
  const base = (urls[0] || `http://localhost:${PORT}`) + "/automation?view=records" + keyParam;
  const now = new Date();
  const day = now.getDate(), firstHalf = day <= 15;
  const periodLabel = firstHalf ? `รอบ 15 วันแรก (1-15 ${TH_MONTHS[now.getMonth()]} ${now.getFullYear() + 543})`
                                : `รอบครึ่งเดือนหลัง (16-สิ้นเดือน ${TH_MONTHS[now.getMonth()]} ${now.getFullYear() + 543})`;
  // โซนที่ยังไม่มีเครื่องข้ามไป (ไม่มีอะไรให้ approve) แล้วรวมโซนที่ผู้รับคนเดียวกันเป็นฉบับเดียว
  const zones = pickZones(ZONES.map((z) => z.code).filter((zc) => MACHINES.some((m) => m.zone === zc)), onlyZone);
  if (!zones.length) return { ok: true, skipped: true, reason: "พื้นที่นี้ยังไม่มีเครื่อง" };
  const groups = groupZonesByRecipient(zones, mailToLeaders);
  const out = [];
  for (const g of groups) {
    const zone = g.zones.join(" · ");
    if (!g.to) { out.push({ zone, ok: false, error: "ยังไม่ได้ตั้งอีเมลผู้รับ" }); continue; }
    // ปุ่มแยกรายพื้นที่เสมอ — กดของ ISIS ก็เข้า ISIS ไม่ใช่หน้ารวม
    const links = zoneLinks(g.zones, base, "เปิดระบบเพื่อตรวจสอบ / Approve");
    // แนบรายงานสรุป Daily + PM (PDF) ของทุกพื้นที่ในกลุ่มนี้ — สร้างไม่ได้ก็ยังส่งเมลตามเดิม
    const attachments = [];
    if (cfg.reportAttach) {
      for (const zc of g.zones.filter((z) => reportActiveZones().includes(z))) {
        try { const r = await reportPdfOf(zc); attachments.push({ filename: r.filename, content: r.pdf || r.html }); }
        catch (e) { console.log(`[report] สร้างรายงาน ${zc} ไม่สำเร็จ: ${e.message}`); }
      }
    }
    try {
      await transporter.sendMail({
        from: cfg.from || cfg.user, to: g.to, cc: g.cc,
        subject: `${mailTag(g.zones, groups.length)}แจ้งตรวจสอบ/Approve Daily Check Machine (${periodLabel})`,
        html: linkMailBody(periodLabel, links, g.zones, attachments.length),
        attachments,
      });
      out.push({ zone, ok: true, link: (links[0] || {}).href, files: attachments.length });
    } catch (e) { out.push({ zone, ok: false, error: e.message }); }
  }
  const r = mailResults(out);
  if (r.ok && !r.skipped) { store.mail.lastSent = new Date().toISOString(); save(); }
  return Object.assign(r, { link: (out.find((x) => x.ok) || {}).link,
                            leader: leader ? leader.username : null });
}

/* ===================== รายงานสรุป Daily + PM (PDF) — 25 ก.ย. 2026 =====================
 * หน้างาน: "Auto Export Summary ของ DAILY PM ส่งเมลทุกอาทิตย์ ส่งไปพร้อมกับเมล APPROVE เลยก็ได้
 *          EXPORT ลงที่ export excel · มีเปิดปิด Auto ในหน้า Admin · แบบรายงานออกมาเป็น .pdf"
 * - แนบไปกับเมล Approve (วันที่ 1, 8, 15, 22, สิ้นเดือน) เมื่อติ๊ก store.mail.reportAttach
 * - เก็บลง <ที่อยู่ Auto-Export>\<พื้นที่>\<ปี พ.ศ.>\Summary\ เมื่อติ๊ก store.mail.reportSave (ต้องเปิด Auto-Export ด้วย)
 * - ดู/ดาวน์โหลดเองได้ที่ GET /api/report/summary?zone=&month=YYYY-MM&format=html|pdf
 * กติกานับ = ตัวเดียวกับ Dashboard: เริ่มนับขาดเช็คจากใบแรกของเครื่อง · ไม่นับวันนี้ · เครื่องที่ซ่อนไม่นับ
 * ตัววาด HTML/PDF อยู่ report.js */
const report = require("./report.js");
// ช่วงของรายงาน: วันที่ 1 = เดือนก่อนทั้งเดือน · วันอื่น = ต้นเดือนถึงเมื่อวาน · ระบุเดือนเอง = ทั้งเดือน (ตัดที่เมื่อวาน)
function reportPeriod(monthStr) {
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const now = new Date(), yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  let y, m;
  if (/^\d{4}-\d{2}$/.test(String(monthStr || ""))) { [y, m] = monthStr.split("-").map(Number); }
  else if (now.getDate() === 1) { y = yest.getFullYear(); m = yest.getMonth() + 1; }
  else { y = now.getFullYear(); m = now.getMonth() + 1; }
  const from = `${y}-${String(m).padStart(2, "0")}-01`;
  const endOfMonth = ymd(new Date(y, m, 0));
  const to = endOfMonth < ymd(yest) ? endOfMonth : ymd(yest);
  return { year: y, month: m, from, to: to < from ? from : to, empty: to < from };
}
function reportDataOf(zone, monthStr) {
  const P = reportPeriod(monthStr);
  const Z = zoneByCode(zone) || { code: zone, name: zone };
  const mcs = MACHINES.filter((m) => !m.hidden && m.zone === zone);
  const codes = new Set(mcs.map((m) => m.code));
  const first = {}, last = {}, inP = {};
  // รายงานเดือนเก่ากว่าช่วงร้อน = เติมใบเก่าของช่วงนั้นจาก DB (อ่านอย่างเดียว — ดู "ใบ Daily ช่วงร้อน")
  const srcRecs = HOT_FROM && P.from < HOT_FROM ? store.records.concat(coldRows(`${REC_DATE} >= ? AND ${REC_DATE} <= ?`, [P.from, P.to]).map((x) => x.r)) : store.records;
  srcRecs.forEach((r) => {
    if (!codes.has(r.machine) || !r.date) return;
    if (!first[r.machine] || r.date < first[r.machine]) first[r.machine] = r.date;
    if (!last[r.machine] || r.date > last[r.machine]) last[r.machine] = r.date;
    if (r.date >= P.from && r.date <= P.to) (inP[r.machine] = inP[r.machine] || []).push(r);
  });
  const days = [];
  if (!P.empty) for (let d = new Date(P.from + "T00:00:00"); ; d.setDate(d.getDate() + 1)) {
    const s = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (s > P.to) break;
    days.push(s);
  }
  // PM: สถานะรายเดือนของปีนี้ (ถึงเดือนของรายงาน) · เดือนก่อนใบ PM ใบแรกของเครื่อง = ยังไม่เริ่มใช้
  const pmMonths = Array.from({ length: P.month }, (_, i) => i + 1);
  const pmFirst = {};
  pmStore.records.forEach((r) => { const k = (+r.year) * 12 + (+r.month); if (!pmFirst[r.machine] || k < pmFirst[r.machine]) pmFirst[r.machine] = k; });
  const pmStat = {};
  pmMonths.forEach((mo) => pmMonthStatus(P.year, mo).forEach((x) => {
    if (zoneOfMachine(x.code) !== zone) return;
    const pre = !pmFirst[x.code] || P.year * 12 + mo < pmFirst[x.code];
    (pmStat[x.code] = pmStat[x.code] || { name: x.name, months: [] }).months.push(pre ? "pre" : x.state);
  }));
  const ng = [];
  let pending = 0, ngRecords = 0;
  const rows = mcs.map((m) => {
    const recs = inP[m.code] || [];
    const start = first[m.code] && first[m.code] > P.from ? first[m.code] : P.from;
    const expected = first[m.code] ? days.filter((d) => d >= start).length : 0;
    const dates = new Set(recs.map((r) => r.date));
    const ngN = recs.filter((r) => hasNG(r)).length;
    const pend = recs.filter((r) => !r.approved_by).length;
    pending += pend; ngRecords += ngN;
    recs.forEach((r) => (r.items || []).forEach((it) => {
      if (it.result !== "X") return;
      ng.push({ date: r.date, machine: m.name, no: it.no, item: it.item || "", problem: it.problem || "", fix: it.fix || "", done: !!it.done });
    }));
    const pmS = pmStat[m.code];
    return { code: m.code, name: m.name, expected, checked: [...dates].filter((d) => d >= start).length,
             ng: ngN, pending: pend, last: last[m.code] || "", pm: pmS ? pmS.months[pmS.months.length - 1] : null };
  }).sort((a, b) => (b.expected - b.checked) - (a.expected - a.checked) || b.ng - a.ng || a.name.localeCompare(b.name));
  const series = days.map((d) => {
    const exp = mcs.filter((m) => first[m.code] && first[m.code] <= d).length;
    const got = mcs.filter((m) => (inP[m.code] || []).some((r) => r.date === d)).length;
    return { day: d, exp, p: pct0(got, exp) };
  });
  const expected = rows.reduce((a, r) => a + r.expected, 0), checked = rows.reduce((a, r) => a + r.checked, 0);
  const pmNow = Object.values(pmStat).map((x) => x.months[x.months.length - 1]).filter((s) => s !== "pre");
  ng.sort((a, b) => a.date.localeCompare(b.date));
  return {
    zone, zoneName: Z.name || zone, color: Z.color, year: P.year, month: P.month,
    periodLabel: P.empty ? `${TH_MONTHS[P.month - 1]} ${P.year + 543} (ยังไม่มีวันที่ผ่านไป)`
      : `${fmtDateTH(P.from)} – ${fmtDateTH(P.to)}`,
    from: P.from, to: P.to,
    generatedAt: new Date().toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }),
    kpi: { completion: pct0(checked, expected), checked, expected, missing: expected - checked, ngRecords, ngOpen: ng.filter((x) => !x.done).length,
           pending, pmDone: pmNow.filter((s) => s === "done" || s === "approved").length, pmTotal: pmNow.length },
    series, machines: rows, ng, pmYear: P.year, pmMonths,
    // เดือนสุดท้ายของตาราง PM ยังไม่จบ (รายงานกลางเดือน) — "ยังไม่ได้ทำ" ของเดือนนี้ไม่ใช่ "ขาด"
    pmOpen: P.to < `${P.year}-${String(P.month).padStart(2, "0")}-${String(new Date(P.year, P.month, 0).getDate()).padStart(2, "0")}`,
    pm: Object.values(pmStat).sort((a, b) => a.name.localeCompare(b.name)),
  };
}
function pct0(a, b) { return b ? Math.round((a / b) * 100) : 0; }
// พื้นที่ที่มีเครื่อง Daily (BOSCH/FIXTURE ไม่มี — ข้าม)
const reportZones = () => ZONES.map((z) => z.code).filter((zc) => MACHINES.some((m) => m.zone === zc && !m.hidden));
// ตัวส่ง/เก็บอัตโนมัติ: เฉพาะพื้นที่ที่มีใบ Daily แล้วอย่างน้อยหนึ่งใบ — FCT ยังไม่มีเครื่องไหนเริ่มใช้ ไม่ต้องส่งไฟล์ศูนย์ล้วนไปให้ใคร
function reportActiveZones() {
  const byCode = new Map(MACHINES.map((m) => [m.code, m]));
  const used = new Set();
  store.records.forEach((r) => { const m = byCode.get(r.machine); if (m && !m.hidden) used.add(m.zone); });
  // เครื่องที่มีแต่ใบเก่าใน DB (ดู "ใบ Daily ช่วงร้อน")
  if (USE_SQLITE && HOT_FROM) {
    try { db.prepare(`SELECT DISTINCT ${REC_MC} m FROM records WHERE ${REC_DATE} < ?`).all(HOT_FROM).forEach((x) => { const m = byCode.get(x.m); if (m && !m.hidden) used.add(m.zone); }); }
    catch (e) { logSwallow("หาพื้นที่จากใบเก่าไม่ได้", e); }
  }
  return reportZones().filter((zc) => used.has(zc));
}
// แคช 30 นาที — วันส่งเมล Approve อาจทั้งแนบเมลและเก็บลง Network ไม่ต้องเปิด Edge ทำ PDF ซ้ำ
const _reportCache = new Map();
async function reportPdfOf(zone, monthStr) {
  const P0 = reportPeriod(monthStr);
  const k = zone + "|" + P0.from + "|" + P0.to;   // ช่วงเดียวกัน = ไฟล์เดียวกัน ไม่ว่าจะขอแบบระบุเดือนหรือไม่
  const hit = _reportCache.get(k);
  if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.r;
  const D = reportDataOf(zone, monthStr);
  const html = report.reportHtml(D);
  const pdf = await report.htmlToPdf(html);
  const stamp = D.to.replace(/-/g, "");
  const r = { D, html, pdf, filename: `Summary ${zone} ${stamp}.${pdf ? "pdf" : "html"}` };
  _reportCache.set(k, { at: Date.now(), r });
  if (_reportCache.size > 40) _reportCache.delete(_reportCache.keys().next().value);
  return r;
}
// เก็บลง Network ข้างไฟล์ Auto-Export: <base>\<ZONE>\<ปี พ.ศ.>\Summary\
async function saveReportToNet(r) {
  const base = netExportBasePath();
  if (!base || !store.netExportEnabled) return { ok: false, error: "ยังไม่ได้เปิด Auto-Export / ยังไม่ตั้งที่อยู่ปลายทาง" };
  const dir = path.join(base, r.D.zone, String(r.D.year + 543), "Summary");
  try {
    await fsp.access(base);
    await fsp.mkdir(dir, { recursive: true });
    const file = path.join(dir, r.filename);
    await fsp.writeFile(file, r.pdf || r.html);
    return { ok: true, file };
  } catch (e) { return { ok: false, error: e.message }; }
}
/* ===================== เมลสรุปรายเดือนของ Supervisor (28 ก.ย. 2026) =====================
 * หน้างาน: "Supervisor … รับเมลเป็นรายเดือน ส่วน Leader เป็นรายอาทิตย์ · เดี๋ยวเมลไป add เข้าทีหลัง"
 * ส่งวันที่ 1 ของเดือน 8:00 = สรุปเดือนก่อนทั้งเดือน · ผู้รับ = mailToSup(zone) (ช่อง Supervisor > ผู้รับของพื้นที่ + อีเมลรายคน)
 * เนื้อเมล = ตัวเลขชุดเดียวกับรายงาน PDF (reportDataOf) + แนบ PDF ไฟล์ละพื้นที่เสมอ (ไม่ขึ้นกับ reportAttach)
 * ⚠ ลิงก์ในเมลนี้ **ไม่มี leaderkey** — ส่งถึงรายคน เปิดแล้วต้องเข้าสู่ระบบเอง (กุญแจกลางไม่ควรไปอยู่ในเมลรายคน ดู docs/mail.md) */
function prevMonthStr(d) {
  const n = d || new Date(), p = new Date(n.getFullYear(), n.getMonth() - 1, 1);
  return `${p.getFullYear()}-${String(p.getMonth() + 1).padStart(2, "0")}`;
}
function supMonthlyBody(list, links, zones, reportN) {
  const D0 = list[0] || {};
  const mLabel = `${TH_MONTHS[(D0.month || 1) - 1]} ${(D0.year || 0) + 543}`;
  const tone = (p) => p >= 95 ? "#059669" : p >= 80 ? "#d97706" : "#dc2626";
  const num = (v, bad) => mailTd(String(v), "text-align:right" + (bad && v ? ";color:#dc2626;font-weight:700" : ""));
  const rows = list.map((D) => "<tr>" +
    mailTd(`<b>${escHtml(D.zoneName || D.zone)}</b>`) +
    mailTd(`<b style="color:${tone(D.kpi.completion)}">${D.kpi.completion}%</b>`, "text-align:right") +
    num(D.kpi.missing, 1) + num(D.kpi.ngRecords) + num(D.kpi.ngOpen, 1) + num(D.kpi.pending) +
    mailTd(D.kpi.pmTotal ? `${D.kpi.pmDone}/${D.kpi.pmTotal}` : "–", "text-align:right") + "</tr>").join("");
  return mailShell({
    icon: "📊", title: "สรุปประจำเดือน Daily Check & PM", sub: mLabel, zones, links, width: 760,
    body: `<p style="margin:0">สวัสดีครับ</p>
      <p style="margin:12px 0 0">สรุปผลการตรวจเช็คเครื่องจักรประจำเดือน <b>${mLabel}</b> ครับ</p>
      ${mailH3("ภาพรวมรายพื้นที่")}
      ${mailTable(mailTh("พื้นที่") + mailTh("เช็คแล้ว", "right") + mailTh("ไม่ได้เช็ค (ครั้ง)", "right") + mailTh("ใบเจอ NG", "right")
        + mailTh("NG ยังไม่แก้", "right") + mailTh("รอ Approve", "right") + mailTh("PM ทำแล้ว", "right"), rows)}
      <p style="margin:8px 0 0;color:#64748b;font-size:12px">เช็คแล้ว = % ที่เช็คจริงเทียบกับที่ต้องเช็ค · ไม่ได้เช็ค 1 ครั้ง = 1 เครื่อง ไม่ได้เช็ค 1 วัน ·
        รอ Approve = ช่างบันทึกแล้ว รอหัวหน้ากด · PM ทำแล้ว = เครื่องที่ทำ PM ครบ / เครื่องที่ต้องทำเดือนนั้น
        · นับเฉพาะเครื่องที่เริ่มใช้แล้ว (เคยมีใบ Daily) · พื้นที่ที่ยังไม่มีใบ Daily เลยไม่อยู่ในตารางนี้</p>
      ${reportN ? `<p style="margin:16px 0 0">📎 แนบ <b>รายงานสรุป Daily Check &amp; PM</b> (PDF) ${reportN > 1 ? reportN + " ไฟล์ แยกตามพื้นที่" : "มาด้วย"}
        — กราฟรายวัน · รายเครื่อง · ข้อ NG พร้อมวิธีแก้ · PM ทั้งปี</p>` : ""}
      <p style="margin:14px 0 0">ขอบคุณครับ</p>`,
    note: "อีเมลนี้ส่งอัตโนมัติถึง Supervisor ทุกวันที่ 1 ของเดือน เวลา 8:00 น. — หัวหน้า (Leader) ได้เมลรายอาทิตย์แยกต่างหาก<br>"
      + "ลิงก์ในเมลนี้ต้องเข้าสู่ระบบด้วยบัญชีของตัวเอง",
  });
}
async function sendSupervisorMonthly(manual, onlyZone, monthStr, tryTo) {
  const cfg = store.mail || {};
  if (!nodemailer || !cfg.enabled || !cfg.host || !cfg.user) return { ok: false, error: "ยังไม่ได้ตั้งค่าอีเมล หรือปิดการใช้งานอยู่" };
  const transporter = mailTransporter();
  if (!transporter) return { ok: false, error: "สร้างตัวส่งเมลไม่ได้" };
  const month = /^\d{4}-\d{2}$/.test(String(monthStr || "")) ? monthStr : prevMonthStr();
  const zones = pickZones(reportActiveZones(), onlyZone);
  if (!zones.length) return { ok: true, skipped: true, reason: "พื้นที่นี้ยังไม่มีใบ Daily" };
  /* tryTo = "ส่งตัวอย่างไปดูก่อน" (28 ก.ย. 2026) — ทุกพื้นที่รวมเป็นฉบับเดียวไปที่อยู่นี้ที่เดียว ไม่แตะผู้รับจริง
   * หน้างานขอ: "ส่งเมลให้ ... ที่เป็นสรุป อยากเห็น" — ปุ่ม ส่ง ปกติจะไปถึงผู้รับของพื้นที่ทั้งหมด (หัวหน้าใหญ่ด้วย) */
  const groups = tryTo ? [{ to: tryTo, cc: undefined, zones }] : groupZonesByRecipient(zones, mailToSup);
  const base = (lanURLs()[0] || `http://localhost:${PORT}`) + "/automation?view=dashboard";
  const out = [];
  for (const g of groups) {
    const zone = g.zones.join(" · ");
    if (!g.to) { out.push({ zone, ok: false, error: "ยังไม่ได้ตั้งผู้รับ" }); continue; }
    const list = g.zones.map((z) => reportDataOf(z, month));
    const attachments = [];
    for (const zc of g.zones) {
      try { const r = await reportPdfOf(zc, month); attachments.push({ filename: r.filename, content: r.pdf || r.html }); }
      catch (e) { console.log(`[sup-mail] สร้างรายงาน ${zc} ไม่สำเร็จ: ${e.message}`); }
    }
    try {
      await transporter.sendMail({
        from: cfg.from || cfg.user, to: g.to,
        subject: `${tryTo ? "[ตัวอย่าง] " : ""}${mailTag(g.zones, groups.length)}[สรุปประจำเดือน] Daily Check & PM — ${TH_MONTHS[list[0].month - 1]} ${list[0].year + 543}`,
        html: supMonthlyBody(list, zoneLinks(g.zones, base, "เปิด Dashboard"), g.zones, attachments.length),
        attachments,
      });
      out.push({ zone, ok: true, to: g.to });
    } catch (e) { out.push({ zone, ok: false, error: e.message }); }
  }
  return mailResults(out);
}
function checkSupervisorMonthly() {
  const cfg = store.mail || {};
  if (!cfg.enabled || cfg.supMonthly === false) return;
  const now = new Date();
  if (now.getDate() !== 1 || now.getHours() < 8) return;
  const key = `sup-${now.getFullYear()}-${now.getMonth()}`;
  if (store.mail.lastSupKey === key) return;
  store.mail.lastSupKey = key; save();
  sendSupervisorMonthly(false).then((r) => {
    if (r.ok && r.skipped) console.log("[sup-mail] ไม่ได้ส่ง (" + (r.reason || "") + ")");
    else if (r.ok) console.log(`[sup-mail] ส่งสรุปรายเดือนถึง Supervisor แล้ว (${(r.zones || []).join(", ")})`);
    else { console.log("[sup-mail] ล้มเหลว: " + r.error); store.mail.lastSupKey = ""; save(); }
  });
}
setInterval(checkSupervisorMonthly, 5 * 60 * 1000);
app.post("/api/mail-send-sup", async (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const b = req.body || {};
  // to = ส่งตัวอย่างไปที่อยู่นี้ที่เดียว (ช่อง "ส่งตัวอย่างไปดูก่อน" ในหน้าตั้งค่า) — ต้องเป็นอีเมลที่ถูกรูปแบบทุกตัว
  let tryTo = "";
  if (b.to) {
    const list = String(b.to).split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    if (!list.length || list.length > 5 || list.some((x) => !EMAIL_RE.test(x))) return res.status(400).json({ ok: false, error: "รูปแบบอีเมลไม่ถูกต้อง" });
    tryTo = list.join(", ");
  }
  res.json(await sendSupervisorMonthly(true, b.zone, b.month, tryTo));
});
app.get("/api/report/summary", async (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "ดูรายงานได้เฉพาะหัวหน้า / ผู้ดูแลระบบ" });
  const zone = String(req.query.zone || "").toUpperCase();
  if (!reportZones().includes(zone)) return res.status(400).json({ error: "พื้นที่นี้ยังไม่มีเครื่อง" });
  const month = String(req.query.month || "");
  try {
    if (req.query.format !== "pdf") return res.type("html").send(report.reportHtml(reportDataOf(zone, month)));
    const r = await reportPdfOf(zone, month);
    if (!r.pdf) return res.status(500).json({ error: "สร้าง PDF ไม่ได้ (ไม่พบ Edge/Chrome บนเครื่อง server)" });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(r.filename)}"`);
    res.send(r.pdf);
  } catch (e) { res.status(500).json({ error: "สร้างรายงานไม่สำเร็จ: " + e.message }); }
});
// สร้าง + เก็บลง Network ทุกพื้นที่เดี๋ยวนี้ (ปุ่มในหน้าตั้งค่า) — admin
app.post("/api/report/save-now", async (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const out = [];
  for (const zc of reportActiveZones()) {
    const r = await reportPdfOf(zc);
    const s = await saveReportToNet(r);
    out.push({ zone: zc, ok: s.ok, file: s.file, error: s.error, pdf: !!r.pdf });
  }
  res.json({ ok: out.every((x) => x.ok), results: out });
});

/* ===================== แจ้งเตือนถึงเวลา PM บนหน้า Daily (26 พ.ย. 2026) =====================
 * หน้างาน: "ให้มี NOTIFY แจ้งเตือนเมื่อถึงเวลา PM แล้ว" — PM ทำเดือนละใบ (ข้อรายเดือน/3/6 เดือน/รายปีตามรอบ — pmCountedDefs)
 * = เครื่องที่ใบ PM เดือนนี้ยังไม่ครบ (pmMonthStatus ตัวเดียวกับเมลเตือนวันที่ 25) ของพื้นที่นั้น → public/pmbell.js (เมนู 🔧 + แถบด้านบนวันละครั้ง)
 * ⚠ เฉพาะเครื่องที่เคยทำ PM ในระบบแล้ว (กติกาเดียวกับ pmFillTargets) — ICT/FCT/CUTTING ยังไม่มีใบ PM สักใบ ไม่งั้นเตือน 300 เครื่องทุกวัน
 * ⚠ เดือนนี้ไม่มีข้อที่ต้องทำ (total 0) = ไม่เตือน · ไม่ต้องล็อกอินก็ถามได้ (ข้อมูลเดียวกับหน้า PM ที่เปิดดูได้อยู่แล้ว) */
app.get("/api/pm/due", (req, res) => {
  const zone = String(req.query.zone || "");
  if (!zone || zone === ALL_ZONES || !zoneByCode(zone)) return res.json({ ok: true, list: [] });
  const now = new Date(), year = now.getFullYear(), month = now.getMonth() + 1;
  const started = new Set();
  pmStore.records.forEach((r) => { if (!pmNothingDone(r)) started.add(r.machine); });
  const list = pmMonthStatus(year, month)
    .filter((x) => x.total > 0 && started.has(x.code) && zoneOfMachine(x.code) === zone && (x.state === "none" || x.state === "partial"))
    .map((x) => ({ code: x.code, name: x.name, done: x.done, total: x.total, state: x.state }));
  res.json({ ok: true, year, month, list });
});

/* ===================== เมลเตือน PM ก่อนสิ้นเดือน =====================
 * วันที่ 25 ของทุกเดือน (8 โมงเป็นต้นไป) ส่งรายชื่อเครื่องที่ยังทำ PM ไม่ครบ
 * ใช้การตั้งค่าอีเมลชุดเดียวกับ Daily */
// เครื่องไหนยังไม่ครบในเดือนนั้น -> [{code,name,done,total,state}]
function pmMonthStatus(year, month) {
  return PM_MACHINES.filter((m) => !m.hidden).map((m) => {   // เครื่องที่ซ่อนไว้ = เลิกใช้แล้ว ไม่ต้องทวง
    /* ข้อที่ต้องทำในเดือนนี้เท่านั้น — งานรายปีล้วน + ข้อที่ทำเฉพาะบางเดือน (ทุก 3/6 เดือน)
     * 1 ต.ค. 2026: เดิมกรองแค่งานรายปี AOI ที่มี Calibration ทุก 3/6 เดือน เลยขึ้น "ทำบางข้อ" เกือบทุกเดือนใน Summary PDF
     * และเมลเตือน PM ทั้งที่ทำครบ — ใช้ pmCountedDefs() ตัวเดียวกับ Approve เดือนที่ไม่ได้ทำ */
    const defs = pmCountedDefs(m.code, month);
    const rec = pmStore.records.find((r) => r.machine === m.code && +r.year === year && +r.month === month);
    const byNo = {}; ((rec && rec.items) || []).forEach((i) => { byNo[String(i.no)] = i; });
    let done = 0;
    defs.forEach((d) => {
      const s = byNo[String(d.no)];
      if (!s) return;
      // งานหลัก/ข้อย่อยที่ไม่ถึงรอบเดือนนี้ = ไม่ต้องทำ (pmMainDue / pmSubDue)
      const mainOK = !pmMainDue(d, month) || s.skip || (d.freq === "weekly"
        ? (Array.isArray(s.weeks) && s.weeks.length && s.weeks.every(Boolean)) : !!s.done);
      if (!mainOK) return;
      const subs = ((PM_SUBS[m.code] || {})[String(d.no)] || []);
      const ss = Array.isArray(s.subs) ? s.subs : [];
      if (subs.every((_, i) => { const x = ss[i] || {}; return !pmSubDue(d, i, month) || !!(x.done || x.skip); })) done++;
    });
    const total = defs.length;
    return { code: m.code, name: m.name, done, total,
      state: done >= total && total ? (rec && rec.approved_by ? "approved" : "done") : (done > 0 ? "partial" : "none") };
  });
}
function pmMailBody(year, month, list, links, zones) {
  const late = list.filter((x) => x.state !== "done" && x.state !== "approved");
  // เมลที่รวมหลายพื้นที่ ต้องบอกด้วยว่าเครื่องไหนอยู่พื้นที่ไหน ไม่งั้นดูไม่ออก
  const multi = [].concat(zones || []).length > 1;
  const row = (x) => `<tr>
    ${multi ? mailTd(escHtml(zoneOfMachine(x.code)), "color:#64748b;font-size:12px;white-space:nowrap") : ""}
    ${mailTd(escHtml(x.name), "font-weight:600")}
    ${mailTd(`${x.done}/${x.total}`, `text-align:center;font-weight:700;color:${x.state === "none" ? "#dc2626" : "#d97706"}`)}
    ${mailTd(x.state === "none" ? "ยังไม่ได้เริ่ม" : "ยังไม่ครบ", "color:#64748b")}</tr>`;
  const head = (multi ? mailTh("พื้นที่") : "") + mailTh("เครื่อง") + mailTh("ทำแล้ว", "center") + mailTh("สถานะ");
  return mailShell({
    icon: "🔧", title: `เตือน PM ที่ยังทำไม่ครบ`,
    sub: `ประจำเดือน ${TH_MONTHS[month - 1]} ${year + 543}`, zones,
    body: late.length
      ? `<p style="margin:0">เหลืออีกไม่กี่วันจะสิ้นเดือน — ยังทำ PM ไม่ครบ
           <b style="color:#dc2626">${late.length}</b> เครื่อง จากทั้งหมด ${list.length} เครื่อง</p>
         ${mailTable(head, late.map(row).join(""))}`
      : `<p style="margin:0;color:#16a34a;font-weight:700;font-size:15px">✓ ทำ PM ครบทุกเครื่องแล้ว (${list.length} เครื่อง)</p>`,
    links,
    note: "อีเมลนี้ส่งอัตโนมัติจากระบบ Daily Check Machine — ทุกวันที่ 25 เวลา 8:00 น.",
  });
}
async function sendPmReminder(manual, onlyZone) {
  const cfg = store.mail || {};
  if (!nodemailer || !cfg.enabled || !cfg.host || !cfg.user) {   // ไม่บังคับที่อยู่กลาง — มีแค่อีเมลของหัวหน้าก็ส่งได้ (28 ก.ย. 2026)
    return { ok: false, error: "ยังไม่ได้ตั้งค่าอีเมล หรือปิดการใช้งานอยู่" };
  }
  const transporter = mailTransporter();
  if (!transporter) return { ok: false, error: "สร้างตัวส่งเมลไม่ได้" };
  const now = new Date();
  const year = now.getFullYear(), month = now.getMonth() + 1;
  const all = pmMonthStatus(year, month);
  // โซนที่ยังไม่มีใบ PM ข้ามไป แล้วรวมโซนที่ผู้รับคนเดียวกันไว้ในตารางเดียว
  const zones = pickZones(ZONES.map((z) => z.code).filter((zc) => all.some((x) => zoneOfMachine(x.code) === zc)), onlyZone);
  if (!zones.length) return { ok: true, skipped: true, reason: "พื้นที่นี้ยังไม่มีใบ PM" };
  const groups = groupZonesByRecipient(zones, mailToLeaders);   // + หัวหน้าที่ใส่อีเมล
  const base = lanURLs()[0] || `http://localhost:${PORT}`;
  const out = [];
  for (const g of groups) {
    const zone = g.zones.join(" · ");
    const list = all.filter((x) => g.zones.includes(zoneOfMachine(x.code)));
    const late = list.filter((x) => x.state !== "done" && x.state !== "approved");
    if (!manual && !late.length) { out.push({ zone, ok: true, skipped: true, reason: "ทำครบทุกเครื่องแล้ว" }); continue; }
    if (!g.to) { out.push({ zone, ok: false, error: "ยังไม่ได้ตั้งอีเมลผู้รับ" }); continue; }
    const links = zoneLinks(g.zones, base + "/automation?view=pm", "เปิดหน้า PM");
    try {
      await transporter.sendMail({
        from: cfg.from || cfg.user, to: g.to, cc: g.cc,
        subject: `${mailTag(g.zones, groups.length)}[เตือน PM] ${TH_MONTHS[month - 1]} ${year + 543} — ยังไม่ครบ ${late.length} เครื่อง`,
        html: pmMailBody(year, month, list, links, g.zones),
      });
      out.push({ zone, ok: true, late: late.length, total: list.length });
    } catch (e) { out.push({ zone, ok: false, error: e.message }); }
  }
  const r = mailResults(out);
  const okOnes = out.filter((x) => x.ok && !x.skipped);
  return Object.assign(r, { late: okOnes.reduce((a, b) => a + (b.late || 0), 0),
                            total: okOnes.reduce((a, b) => a + (b.total || 0), 0) });
}
function checkPmReminder() {
  const cfg = store.mail || {};
  if (!cfg.enabled || !cfg.autoSend || cfg.pmRemind === false) return;
  const now = new Date();
  if (now.getDate() !== 25 || now.getHours() < 8) return;
  const key = `pm-${now.getFullYear()}-${now.getMonth()}`;
  if (store.mail.lastPmRemindKey === key) return;
  store.mail.lastPmRemindKey = key; save();
  sendPmReminder(false).then((r) => {
    if (r.ok && r.skipped) console.log("[pm-mail] ไม่ต้องเตือน (" + r.reason + ")");
    else if (r.ok) console.log(`[pm-mail] ส่งเตือน PM แล้ว (ยังไม่ครบ ${r.late}/${r.total} เครื่อง)`);
    else { console.log("[pm-mail] ล้มเหลว: " + r.error); store.mail.lastPmRemindKey = ""; save(); }
  });
}
setInterval(checkPmReminder, 5 * 60 * 1000);
setTimeout(checkPmReminder, 40 * 1000);
// ดูสถานะ PM เดือนนี้ (ใช้ทั้งเมลและการ์ดสรุปหน้าเว็บ)
app.get("/api/pm/month-status", (req, res) => {
  const now = new Date();
  const year = +req.query.year || now.getFullYear();
  const month = +req.query.month || (now.getMonth() + 1);
  res.json({ year, month, list: pmMonthStatus(year, month) });
});
app.post("/api/pm/remind-now", async (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  res.json(await sendPmReminder(true, (req.body || {}).zone));
});

// LOW_STOCK_AT/partMin/partLead/partState ย้ายไป spare.js แล้ว — เข้าถึงผ่าน spareApi.*

/* ===================== Export Excel: อะไหล่ + ปัญหาในกะ ===================== */
// ใส่หัวตาราง + จัดความกว้าง ให้ทุกชีตหน้าตาเหมือนกัน
function xlSheet(wb, title, cols, rows) {
  const ws = wb.addWorksheet(title.replace(/[\\/*?:[\]]/g, "-").slice(0, 31));
  ws.mergeCells(1, 1, 1, cols.length);
  ws.getCell("A1").value = title;
  ws.getCell("A1").font = { bold: true, size: 14 };
  ws.getCell("A1").alignment = { horizontal: "center" };
  ws.getRow(1).height = 24;
  const hr = 3;
  cols.forEach((c, i) => {
    const cell = ws.getCell(hr, i + 1);
    cell.value = c.h;
    cell.font = { bold: true };
    cell.alignment = { horizontal: "center", wrapText: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    cell.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
    ws.getColumn(i + 1).width = c.w || 16;
  });
  rows.forEach((r, ri) => {
    cols.forEach((c, i) => {
      const cell = ws.getCell(hr + 1 + ri, i + 1);
      cell.value = r[c.k] === undefined || r[c.k] === null ? "" : r[c.k];
      cell.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
      cell.alignment = { wrapText: true, vertical: "top", horizontal: c.center ? "center" : "left" };
      if (c.k === "สถานะสต็อก") {
        const v = String(cell.value);
        if (v === "หมด") cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
        else if (v === "ใกล้หมด") cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } };
      }
    });
  });
  ws.autoFilter = { from: { row: hr, column: 1 }, to: { row: hr, column: cols.length } };
  ws.views = [{ state: "frozen", ySplit: hr }];
  return ws;
}
const xlDate = (iso) => { if (!iso) return ""; const d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }); };

// spareApi = { getSpare, partState, partMin, partLead, LOW_STOCK_AT, SPARE_GROUP_LABEL, spareMailTransporter, escHtml }
// เรียกตรงนี้ (ไม่ใช่ต้นไฟล์) เพราะ spare.js ต้องใช้ xlSheet/xlDate ที่เพิ่งประกาศด้านบน
// (route /api/spare/export ย้ายเข้าไปอยู่ใน spare.js ด้วยแล้ว)
// ตู้อะไหล่ล็อกไฟฟ้า (29 ต.ค. 2026 · ปิดไว้จนผู้ดูแลเปิด) — บอร์ด ESP32 คุมกลอน 33 ตู้ · เบิก/เติมแล้วตู้ของอะไหล่นั้นเปิด · docs/spare-locker.md
// กุญแจบอร์ด = ตัวเดียวกับบอร์ดปุ่มช่าง (setupDeviceKey) · ต้องลงทะเบียนก่อน spare.js (spare.js เรียกเปิดตู้)
const lockerApi = require("./locker.js")(app, { db, USE_SQLITE, reqUser, isAdmin, canEditZone, broadcastNow,
                                                deviceKey: () => appConfig.setupDeviceKey || "" });
const spareApi = require("./spare.js")(app, { db, USE_SQLITE, store, save, reqUser, isAdmin, canEdit, xlSheet, xlDate,
                                              locker: lockerApi,
                                              ZONE_CODES: ZONES.map((z) => z.code), DEFAULT_ZONE,
                                              ZONE_RENAMED, ZONE_SPARE_GROUPS,
                                              canEditZone, zoneDenyMsg,
                                              broadcast,   // 5 ต.ค. 2026: เบิก/รับเข้า/เพิ่มอะไหล่ แจ้งทุกจอ (livesync)
                                              // เมลของ Spare ใช้โครงเดียวกับเมลอื่น (ดู mailShell ด้านบน)
                                              mailUI: { shell: mailShell, th: mailTh, td: mailTd, table: mailTable, h3: mailH3 } });

/* พื้นที่ FIXTURE — เก็บ route/ที่เก็บข้อมูลไว้ในไฟล์ของตัวเอง แบบเดียวกับ spare.js
 * (server.js ยาวพอแล้ว และของพื้นที่นี้ไม่ได้ใช้ MACHINES/CHECKLISTS ร่วมกับใครเลย) */
const fixtureApi = require("./fixture.js")(app, {
  db, USE_SQLITE, reqUser, isAdmin, canEdit, canApprove, canEditZone, zoneDenyMsg, broadcast, signName,
  saveImagesTo, CHECK_IMG_DIR, dropImages, imagesOfItems,   // รูปที่ช่างถ่าย เก็บที่เดียวกับ Daily/PM
  /* รหัสเข้าใช้ใบ fixture ใช้ store.passcodes ก้อนเดียวกับรหัสเครื่องของ Daily
   * (คีย์ขึ้นต้น "FX:" กันชนกับรหัสเครื่อง) จะได้มีที่เก็บ/สำรอง/กู้คืนที่เดียว */
  adminPwOK, passcodeStore: () => store.passcodes, savePasscodes: () => save(),
  qrTokenOf,                 // โทเคนใน QR — ใช้คีย์ "FX:<id>" กันชนกับของเครื่อง
  UPLOAD_DIR,                // รูปคู่มือของ fixture เก็บรวมกับของ Daily/PM ใน uploads/
  /* แผง "อื่นๆ" ของหน้า Fixture ใช้ตั้งค่า Auto-Export/เมล จึงต้องเข้าถึงของกลางพวกนี้
   * (ผู้รับเมลใช้ store.mail.zoneTo ก้อนเดียวกับพื้นที่อื่น ไม่ได้แยกที่เก็บใหม่) */
  mailTransporter, mailShell, mailTo,
  mailStore: () => (store.mail = store.mail || {}),
  saveMain: () => save(),
  netExportPath: netExportBasePath,          // ประกาศเป็น function จึง hoist ขึ้นมาก่อนถึงตรงนี้แล้ว
  netExportOn: () => !!store.netExportEnabled,
  /* ลิงก์เข้าหน้า /fixture ของพื้นที่นั้น สำหรับใส่ในเมล — พ่วง leaderkey แบบเดียวกับ
   * sendLinkMail() หัวหน้าจะได้กดจากมือถือแล้วเข้าได้เลยไม่ต้องล็อกอินใหม่
   * (ที่อยู่เป็น LAN ของโรงงาน กดจากนอกโรงงานไม่ติดอยู่แล้ว จึงไม่ได้เสี่ยงเพิ่ม) */
  fixtureLink: (zone) => {
    const base = lanURLs()[0] || `http://localhost:${PORT}`;
    let leader = store.users.find((u) => u.username === store.linkLeader && u.role === "leader")
      || store.users.find((u) => u.role === "leader");
    let key = "";
    if (leader) {
      if (!leader.linkKey) { leader.linkKey = newToken(); save(); }
      key = "&leaderkey=" + leader.linkKey;
    }
    return `${base}/fixture?zone=${encodeURIComponent(zone)}${key}`;
  },
});

/* ใบขอ Setup (Setup Requisition) ของ Production — route/ที่เก็บอยู่ใน setup_req.js (22 ก.ย. 2026)
 * Production ขอ Setup โดยไม่ต้องล็อกอิน -> ช่างของพื้นที่เห็นกระดิ่งในหน้า Daily -> ช่างรับงาน/กรอกผล
 * -> Production ตรวจรับ -> ช่างเช็คหลังใช้งาน -> ENG อนุมัติ · ดู docs/setup-requisition.md */
let lineStopApi = null;                 // ประกาศก่อน — setup_req.js เรียกตอนช่าง Setup เสร็จ (line_stop.js ลงทะเบียนถัดไป)
setupApi = require("./setup_req.js")(app, {
  db, USE_SQLITE, DB_DIR, reqUser, canEditZone, zoneDenyMsg, canApprove, isAdmin, broadcast, signName,
  verifyLogin, fillDailyFromSetup, inZone: (u, zone) => seesAllZones(u) || userZones(u).includes(zone),
  // รุ่นที่ ICT รันอยู่จริง (Serial_data) เทียบกับใบ Setup · อ่านอย่างเดียว
  ictModel: () => { const s = require("./serial_data.js").get().ICT; return s && s.model ? { model: s.model, last: s.last } : null; },
  changeOver: (x) => { if (lineStopApi) lineStopApi.changeOver(x); },
  changeOverRedo: (id, sheets, by) => { if (lineStopApi) lineStopApi.changeOverRedo(id, sheets, by); },
  // แจ้งเครื่องหยุดที่รอช่างรับงาน → บอร์ด ESP32 ของพื้นที่ร้อง (24 พ.ย. 2026 · line_stop.js)
  /* ALERT_BOARD_ALSO (26 พ.ย. 2026 หน้างาน: "เพิ่ม LINE STOP ROBOT SOLDERING ให้เหมือน SIS ด้วย แล้วให้ร้องเครื่อง SIS")
   * = บอร์ดของพื้นที่ซ้ายร้องให้ใบแจ้งของพื้นที่ขวาด้วย — บอร์ด esp32/fixture_buzzer ถาม zone=SIS อยู่แล้ว ไม่ต้องลงบอร์ดใหม่ */
  lineAlerts: (zone) => (lineStopApi && lineStopApi.pendingAlerts
    ? [zone, ...(ALERT_BOARD_ALSO[zone] || [])].flatMap((z) => lineStopApi.pendingAlerts(z)) : []),
  // บอร์ด ESP32 ปุ่มสถานะช่าง + buzzer (16 ต.ค. 2026) — กุญแจอยู่ config.local.json (esp32/README.md)
  deviceKey: () => appConfig.setupDeviceKey || "",
  // รูปข้อ Probe pin ของช่าง (5 ต.ค. 2026) — เก็บใน check_images/ ชุดเดียวกับรูป Daily/PM
  saveShots: (list) => saveImagesTo(CHECK_IMG_DIR, "setup", list), dropShots: (names) => dropImages(CHECK_IMG_DIR, names),
  // Export ลงใบ Setup Requisition จริง (5 ต.ค. 2026) — เติมผ่าน Excel ตัวเดียวกับ Export ใบเช็ค
  fillXls: fillXlsJob,
  machineName: (code) => { const m = MACHINES.find((x) => x.code === code); return m ? m.name : code; },
  // ใบขอ Setup ของ FIXTURE ใช้เครื่องทั้งพื้นที่ FCT (17 พ.ย. 2026) — ไม่เอาเครื่องที่ซ่อน
  zoneMachines: (zone) => MACHINES.filter((m) => m.zone === zone && !m.hidden),
  // ใบขอเปลี่ยนรุ่นต้องสแกน QR หน้าเครื่อง (31 ต.ค. 2026) — โทเคนใน QR ของเครื่องที่สแกน (หรือรหัสเครื่องที่พิมพ์) · ห้าม log ค่า
  qrOK: (code, k) => {
    const g = String(k || "");
    return !!g && ((!!store.qrTokens[code] && g === store.qrTokens[code]) || (!!store.passcodes[code] && g === store.passcodes[code]));
  },
  // แจ้งเตือนเข้ามือถือ — ใช้ SMTP + หน้าตาเมลชุดเดียวกับเมลอื่นของระบบ
  mailTransporter, mailShell,
  mailFrom: () => ((store.mail || {}).from || (store.mail || {}).user || ""),
  baseUrl: () => lanURLs()[0] || `http://localhost:${PORT}`,
});

/* บันทึกหยุดไลน์ (Line Stop) ของ Production — แทนชีต Google "Daily OEE Loss" (25 ก.ย. 2026)
 * เวลาหยุดมาจากเครื่อง (V7 / log Automation 1) Production แค่ใส่สาเหตุ · เฉพาะเครื่องแรกที่หยุดของไลน์
 * route/ที่เก็บอยู่ใน line_stop.js · ดู docs/line-stop.md */
lineStopApi = require("./line_stop.js")(app, {
  db, USE_SQLITE, reqUser, signName, isAdmin, broadcast, mlogs, auto1, auto1Path, realWriter,
  // ลบใบ Line Stop (24 พ.ย. 2026): หัวหน้า/ENG/ผู้ดูแล ของพื้นที่ · ไลน์ prodDel (SIS) = Production SENIOR ขึ้นไปของพื้นที่นั้นด้วย
  canDelStop: (u, zones, prodSenior) => !!u && !u.guest && (isAdmin(u) || zones.some((z) => canApproveZone(u, z)) ||
    (prodSenior && prodOK(u) && PROD_RANK[u.prodRole] >= PROD_RANK.senior && zones.some((z) => seesAllZones(u) || userZones(u).includes(z)))),
  // Pop up รับงานจากจอที่ไม่ได้ล็อกอิน — เลขต้องเป็นบัญชีช่าง (member/leader/admin) จริง (24 พ.ย. 2026)
  isTechNo: (no) => { const u = store.users.find((x) => x.username === String(no || "").trim()); return !!u && !u.guest && ["member", "leader", "admin"].includes(u.role); },
  // เพิ่มเครื่องจากแถบข้างของ Line Stop (25 พ.ย. 2026): หัวหน้า/ENG/ผู้ดูแล ของพื้นที่ · รหัสใหม่ต้องไม่ชนเครื่องจริง
  canAddMc: (u, zones) => !!u && !u.guest && (isAdmin(u) || zones.some((z) => canApproveZone(u, z))),
  codeTaken: (c) => MACHINES.some((m) => m.code === c) || PM_MACHINES.some((m) => m.code === c),
  /* SIS ปิดงานต้องสแกน QR ที่เครื่อง (26 พ.ย. 2026) — เครื่องใน MACHINES มีป้าย QR · กุญแจเทียบกับ store.qrTokens (ไม่สร้างใหม่ · ไม่ log)
   * scanBypass = หัวหน้า/ENG/ผู้ดูแลของพื้นที่ที่เข้าสู่ระบบ ปิดแทนได้ (ใบที่ช่างลืมปิด) */
  hasQr: (c) => MACHINES.some((m) => m.code === c),
  qrOK: (c, k) => !!k && !!(store.qrTokens || {})[c] && String(k) === store.qrTokens[c],
  scanBypass: (u, zone) => !!u && !u.guest && (isAdmin(u) || canApproveZone(u, zone)),
  // ใบ Robot Soldering (2 ต.ค. 2026): รายชื่อเครื่องของพื้นที่ + เลขพนักงานช่าง -> ชื่อ (บัญชีในระบบก่อน แล้วค่อย Name_List)
  zoneMachines: (zone) => MACHINES.filter((m) => m.zone === zone && !m.hidden),
  empLookup: (no) => {
    const k = String(no || "").trim();
    const u = store.users.find((x) => x.username === k);
    return (u && (u.displayName || empName(u.username))) || empName(k) || "";
  },
});
// OEE Dashboard ของ AUTOMATION (14 ต.ค. 2026) — สูตรชีต IEE Daily Report · ชิ้นจาก log เครื่อง + สาเหตุจาก line_stop
require("./oee_board.js")(app, { db, USE_SQLITE, mlogs, auto1, auto1Path, broadcast, reqUser, isAdmin, adminPwOK });
// IoT (27 ต.ค. 2026) — บอร์ด ESP32 อ่านไฟทาวเวอร์ของเครื่อง → หน้า /iot · เก็บ db/iot.db · docs/iot.md
// กุญแจบอร์ด = ตัวเดียวกับบอร์ดปุ่มช่าง (setupDeviceKey) · SSE ส่ง type "iot" ไม่ให้ทุกหน้าโหลดใหม่ตอนไฟเปลี่ยน
const iotApi = require("./iot.js")(app, {
  DB_DIR, broadcastNow, deviceKey: () => appConfig.setupDeviceKey || "",
  machineInfo: (code) => {
    let i = MACHINES.findIndex((x) => x.code === code), m = MACHINES[i];
    if (!m) { i = PM_MACHINES.findIndex((x) => x.code === code); m = PM_MACHINES[i]; if (m) i += 1e4; }
    return m ? { name: m.name, zone: m.zone || zoneOfMachine(code), hidden: !!m.hidden, order: i } : null;
  },
  zoneName: (code) => { const z = zoneByCode(code); return z ? z.name : code; },
});
// รถหุ่นยนต์ส่งของวิ่งตามเส้น (20 พ.ย. 2026) — หน้า /robot · เก็บ db/robot.json · บอร์ด esp32/robot_car · docs/robot.md
// กุญแจบอร์ด = ตัวเดียวกับบอร์ดปุ่มช่าง (setupDeviceKey) · SSE ส่ง type "robot"
require("./robot.js")(app, { DB_DIR, broadcastNow, deviceKey: () => appConfig.setupDeviceKey || "", reqUser, canEdit, isAdmin, signName, realWriter });
// Monitor ผังไลน์ AUTOMATION LINE 1 (2 พ.ย. 2026) — ดู docs/monitor.md
const monitorApi = require("./monitor.js")(app, {
  db, mlogs, auto1, auto1Path, broadcast, broadcastNow, reqUser, signName, canEdit, iot: iotApi,
  machines: () => MACHINES, records: () => store.records, pmRecords: () => pmStore.records,
  pmCountedDefs, pmNothingDone, hasNG,
});
/* หน้ารวมทุกพื้นที่ /hub (25 พ.ย. 2026) — Line Stop + Setup ทุกพื้นที่ · ติดดาวพื้นที่ที่ดูแล · ใครกำลังทำอะไรอยู่ — อ่านอย่างเดียว · docs/hub.md */
require("./hub_board.js")(app, {
  zones: () => ZONES.map((z) => ({ code: z.code, name: z.name, color: z.color || "", icon: z.icon || "", parent: z.parent ? z.parent.code : "" })),
  stops: () => (lineStopApi && lineStopApi.hubStops ? lineStopApi.hubStops() : { open: [], today: [] }),
  setups: () => (setupApi && setupApi.hubSetups ? setupApi.hubSetups() : { open: [], today: [], tech: {}, zones: [] }),
  // Dashboard รวมทุกพื้นที่ (27 พ.ย. 2026) — แถวดิบของช่วงวัน hub_board.js รวมเอง
  stopRows: (from, to) => (lineStopApi && lineStopApi.hubDashRows ? lineStopApi.hubDashRows(from, to) : []),
  setupRows: (from, to) => (setupApi && setupApi.hubSetupRows ? setupApi.hubSetupRows(from, to) : []),
  working: () => (monitorApi && monitorApi.workAll ? monitorApi.workAll() : []),
  machine: (code) => { const m = MACHINES.find((x) => x.code === code); return m ? { name: m.name, zone: m.zone } : null; },
  // คนที่เปิดเว็บอยู่ (ช่าง/หัวหน้า) — ยังไม่มีงานให้เห็น = "ออนไลน์" · ไม่ส่ง IP
  online: () => presenceList().filter((p) => p.role && p.role !== "guest").map((p) => {
    const u = store.users.find((x) => x.username.toLowerCase() === String(p.name).toLowerCase());
    return u ? signName(u) : "";
  }).filter(Boolean),
});
// ถามข้อมูล V7 (23 ต.ค. 2026) — วงกลมมุมขวาล่างทุกหน้าที่ล็อกอิน (public/askbot.js) · อ่าน traceability.db ของ V7 อย่างเดียว ใน worker · docs/ask-v7.md
require("./ask_v7.js")(app, { db, USE_SQLITE, reqUser, canEdit, canAsk, isAdmin, signName,
  // ถามเรื่อง Daily Check / PM แยกตามพื้นที่ (ask_daily.js · 23 ต.ค. 2026) — ข้อมูลของเว็บเอง อ่านอย่างเดียว
  daily: {
    machines: (zone) => MACHINES.filter((m) => !m.hidden && m.zone === zone).map((m) => ({ code: m.code, name: m.name })),
    records: () => store.records,
    pmMachines: (zone) => PM_MACHINES.filter((m) => !m.hidden && m.zone === zone).map((m) => ({ code: m.code, name: m.name })),
    pmRecords: () => pmStore.records,
    zones: () => ZONES.filter((z) => !Array.isArray(z.systems) || z.systems.includes("daily")).map((z) => ({ code: z.code, name: z.name })),
    zoneName: (code, strict) => { const z = zoneByCode(String(code || "")); return z ? z.name : (strict ? "" : code); },
    // วิธีใช้งานรายพื้นที่ (ask_howto.js) — ระบบที่พื้นที่นั้นเปิด (null = ทุกระบบ) + รายชื่อพื้นที่ทั้งหมด
    zoneSystems: (code) => { const z = zoneByCode(String(code || "")); return z && Array.isArray(z.systems) ? z.systems : null; },
    zoneList: () => ZONES.map((z) => ({ code: z.code, name: z.name })),
    hasNG,
  } });

// ปัญหาในกะ + การส่งต่อกะ (2 ชีต)
app.get("/api/shift/export", async (req, res) => {
  try {
    const { from, to } = req.query;
    let list = (shift.issues || []).slice();
    if (from) list = list.filter((x) => (x.startDay || x.date || "") >= from);
    if (to) list = list.filter((x) => (x.startDay || x.date || "") <= to);
    const wb = new ExcelJS.Workbook();
    wb.creator = "Shift Meeting";
    const today = new Date();
    const rows = list.sort((a, b) => String(b.startDay || b.date).localeCompare(String(a.startDay || a.date))).map((x) => {
      const open = !["resolved", "closed", "ปิด"].includes(String(x.status || "").toLowerCase());
      const d = new Date((x.startDay || x.date || "") + "T00:00:00");
      return {
        "วันที่เริ่ม": x.startDay || x.date || "", "เวลา": x.startTime || "", "กะ": x.shift || "",
        "จุด/เครื่อง": x.process || "", "รายละเอียดปัญหา": x.detail || "",
        "ความรุนแรง": x.severity || "", "ผู้รับผิดชอบ": x.owner || "", "สถานะ": x.status || "",
        "วันที่ปิด": x.resolvedDay || "", "เวลาที่ปิด": x.resolvedTime || "",
        "ค้างกี่วัน": open && !isNaN(d) ? Math.max(0, Math.round((today - d) / 86400000)) : "",
        "หมายเหตุ": x.remark || "", "ผู้บันทึก": x.created_by || "",
      };
    });
    xlSheet(wb, "ปัญหาในกะ", [
      { h: "วันที่เริ่ม", k: "วันที่เริ่ม", w: 12, center: true }, { h: "เวลา", k: "เวลา", w: 8, center: true },
      { h: "กะ", k: "กะ", w: 10, center: true }, { h: "จุด/เครื่อง", k: "จุด/เครื่อง", w: 18 },
      { h: "รายละเอียดปัญหา", k: "รายละเอียดปัญหา", w: 40 }, { h: "ความรุนแรง", k: "ความรุนแรง", w: 11, center: true },
      { h: "ผู้รับผิดชอบ", k: "ผู้รับผิดชอบ", w: 14 }, { h: "สถานะ", k: "สถานะ", w: 11, center: true },
      { h: "วันที่ปิด", k: "วันที่ปิด", w: 12, center: true }, { h: "เวลาที่ปิด", k: "เวลาที่ปิด", w: 9, center: true },
      { h: "ค้างกี่วัน", k: "ค้างกี่วัน", w: 10, center: true }, { h: "หมายเหตุ", k: "หมายเหตุ", w: 26 },
      { h: "ผู้บันทึก", k: "ผู้บันทึก", w: 14 },
    ], rows);
    const hos = (shift.handovers || []).slice().reverse().map((h) => ({
      "วันที่": h.date || "", "กะ": h.shift || "", "เรื่อง": h.topic || "",
      "สิ่งที่ทำ/ต้องทำต่อ": h.action || "", "ผู้รับผิดชอบ": h.owner || "",
      "ความสำคัญ": h.priority || "", "สถานะ": h.status || "", "หมายเหตุ": h.remark || "",
      "ผู้บันทึก": h.created_by || "", "บันทึกเมื่อ": xlDate(h.created_at || h.at),
    }));
    xlSheet(wb, "ส่งต่อกะ", [
      { h: "วันที่", k: "วันที่", w: 12, center: true }, { h: "กะ", k: "กะ", w: 10, center: true },
      { h: "เรื่อง", k: "เรื่อง", w: 20 }, { h: "สิ่งที่ทำ/ต้องทำต่อ", k: "สิ่งที่ทำ/ต้องทำต่อ", w: 40 },
      { h: "ผู้รับผิดชอบ", k: "ผู้รับผิดชอบ", w: 14 }, { h: "ความสำคัญ", k: "ความสำคัญ", w: 11, center: true },
      { h: "สถานะ", k: "สถานะ", w: 11, center: true }, { h: "หมายเหตุ", k: "หมายเหตุ", w: 26 },
      { h: "ผู้บันทึก", k: "ผู้บันทึก", w: 14 }, { h: "บันทึกเมื่อ", k: "บันทึกเมื่อ", w: 18 },
    ], hos);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="ShiftMeeting_${new Date().toISOString().slice(0, 10)}.xlsx"`);
    await wb.xlsx.write(res); res.end();
  } catch (e) { res.status(500).send("export error: " + (e.message || e)); }
});

/* ===================== เมลเตือนประจำสัปดาห์ (อะไหล่ใกล้หมด + งานค้างกะ) =====================
 * ส่งทุกวันจันทร์ 8 โมง — ใช้ค่า SMTP ชุดเดียวกับ Daily
 * เตือน 2 เรื่อง: อะไหล่ที่หมด/ใกล้หมด กับ ปัญหาในกะที่ยังไม่ปิด */
const ISSUE_OLD_DAYS = 3;         // ค้างเกินกี่วันถึงเน้นสีแดง
// อ่านข้อมูล/ฟังก์ชันของ Spare Part ผ่าน spareApi (โมดูลย้ายไป spare.js แล้ว)
// ฟังก์ชันนี้รวมข้อมูล Spare + Shift เข้าด้วยกัน จึงยังอยู่ที่ server.js ไม่ได้ย้ายตาม
const { partMin, partLead, partState, LOW_STOCK_AT, SPARE_GROUP_LABEL, escHtml, spareMailTransporter } = spareApi;
// zone = "ALL" / ไม่ส่ง -> รวมทุกโซน (พฤติกรรมเดิม ใช้กับหน้า preview)
// ส่งเป็นอาเรย์ได้ ใช้ตอนรวมหลายโซนไว้ในเมลฉบับเดียว
// งานค้างของกะ (shift) ยังไม่ได้แยกโซน จึงใส่มาเฉพาะเมลที่มีโซนตั้งต้นอยู่ด้วย
function weeklyAlertData(zone) {
  const zs = (zone == null || zone === "ALL") ? null : [].concat(zone);
  const inZ = (p) => !zs || zs.includes(p.zone || DEFAULT_ZONE);
  const parts = (spareApi.getSpare().parts || []).filter(inZ);
  // เรียงความเร่งด่วน: ของที่ Lead time นานต้องสั่งก่อน (รอของนาน = ขาดนาน)
  const urgency = (p) => partLead(p) * 10 + (partMin(p) - p.qty);
  const out0 = parts.filter((p) => partState(p) === "out").sort((a, b) => urgency(b) - urgency(a));
  const low = parts.filter((p) => partState(p) === "low").sort((a, b) => urgency(b) - urgency(a));
  // ปัญหาในกะที่ยังไม่ปิด (สถานะที่ไม่ใช่ Resolved/Closed)
  const issues = (!zs || zs.includes(DEFAULT_ZONE))
    ? ((shift && shift.issues) || []).filter((x) => {
        const s = String(x.status || "").toLowerCase();
        return s !== "resolved" && s !== "closed" && s !== "ปิด";
      })
    : [];      // Shift Meeting ยังเป็นข้อมูลชุดเดียว ไม่ได้แยกโซน
  const today = new Date();
  issues.forEach((x) => {
    const d = new Date((x.startDay || x.date || "") + "T00:00:00");
    x._days = isNaN(d) ? 0 : Math.max(0, Math.round((today - d) / 86400000));
  });
  issues.sort((a, b) => b._days - a._days);
  const longLead = [...out0, ...low].filter((p) => partLead(p) >= 14);
  // ส่งซ่อม / Calibration (28 พ.ย. 2026 · spare.js repairAlerts) — เกินนัดรับคืน + ใกล้ถึงรอบ Calibration (≤ 30 วัน)
  const rep = spareApi.repairAlerts ? spareApi.repairAlerts(zs) : { late: [], calDue: [] };
  return { out0, low, issues, longLead, repLate: rep.late, calDue: rep.calDue };
}
function weeklyAlertBody(d, links, zones) {
  // เมลที่รวมหลายพื้นที่ ต้องมีคอลัมน์บอกพื้นที่ ไม่งั้นแยกไม่ออกว่าอะไหล่ชิ้นไหนของใคร
  const multi = [].concat(zones || []).length > 1;
  const th = (t, align) => mailTh(t, align);
  const td = (t, extra = "") => mailTd(escHtml(t), extra);
  // ตารางอะไหล่: บอกขั้นต่ำ + Lead time + ต้องสั่งเพิ่มเท่าไหร่ + จะได้ของประมาณวันไหน
  const eta = (days) => {
    if (!days) return "";
    const d = new Date(); d.setDate(d.getDate() + days);
    return d.toLocaleDateString("th-TH", { day: "numeric", month: "short" });
  };
  const partTable = (list, color) => mailTable(
    (multi ? th("พื้นที่") : "") + th("รหัส") + th("ชื่ออะไหล่") + th("คงเหลือ", "center") +
    th("ขั้นต่ำ", "center") + th("สั่งเพิ่ม", "center") + th("Lead", "center") +
    th("ได้ของราว", "center") + th("ไลน์"),
    list.map((p) => {
      const need = Math.max(1, partMin(p) - p.qty);
      const lead = partLead(p);
      const longLead = lead >= 14;
      return `<tr>
      ${multi ? td(p.zone || DEFAULT_ZONE, "color:#64748b;font-size:12px;white-space:nowrap") : ""}
      ${td(p.item, "font-family:Consolas,monospace;font-size:12.5px")}${td(p.name, "font-weight:600")}
      ${td(String(p.qty), `text-align:center;font-weight:700;color:${color}`)}
      ${td(String(partMin(p)) + (+p.min > 0 ? "" : "*"), "text-align:center;color:#64748b")}
      ${td(String(need), "text-align:center;font-weight:700")}
      ${td(lead ? lead + " วัน" : "-", `text-align:center;white-space:nowrap;${longLead ? "color:#b91c1c;font-weight:700" : "color:#64748b"}`)}
      ${td(eta(lead) || "-", "text-align:center;white-space:nowrap;color:#64748b")}
      ${td(spareApi.groupLabelOf(p) || "-", "color:#64748b;font-size:12.5px")}</tr>`;
    }).join(""));
  const issueTable = (list) => mailTable(
    th("วันที่") + th("กะ") + th("จุด/เครื่อง") + th("ปัญหา") + th("ผู้รับผิดชอบ") + th("ค้าง", "center"),
    list.map((x) => `<tr>${td(x.startDay || x.date || "-", "white-space:nowrap;color:#64748b")}
      ${td(x.shift || "-", "color:#64748b")}${td(x.process || "-", "font-weight:600")}
      ${td(x.detail || "-")}${td(x.owner || "-")}
      ${td(x._days + " วัน", `text-align:center;font-weight:700;white-space:nowrap;color:${x._days > ISSUE_OLD_DAYS ? "#dc2626" : "#d97706"}`)}</tr>`).join(""));
  // แถบตัวเลขสรุปด้านบน — เห็นภาพรวมก่อนอ่านตาราง
  const stat = (n, label, color) => `<td style="padding:10px 6px;text-align:center;border:1px solid #e2e8f0;background:#f8fafc">
    <div style="font-size:22px;font-weight:800;color:${color};line-height:1.2">${n}</div>
    <div style="font-size:11.5px;color:#64748b;margin-top:2px">${label}</div></td>`;
  // ส่งซ่อม / Calibration (28 พ.ย. 2026)
  const thD = (v) => { const x = new Date(String(v).length === 10 ? v + "T00:00:00" : v); return isNaN(x) ? "-" : x.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" }); };
  const repTable = (list, cal) => mailTable(
    (multi ? th("พื้นที่") : "") + th("ประเภท") + th("รหัส") + th("ชื่อ") + th("จำนวน", "center") + th(cal ? "Calibration ล่าสุดที่" : "ส่งไปที่") +
    th(cal ? "ผ่านเมื่อ" : "ส่งเมื่อ", "center") + th(cal ? "รอบถัดไป" : "นัดรับคืน", "center") + th(cal ? "อีก" : "เกินนัด", "center"),
    list.map((r) => `<tr>${multi ? td(r.zone || DEFAULT_ZONE, "color:#64748b;font-size:12px;white-space:nowrap") : ""}
      ${td(r.kind === "cal" ? "Calibration" : "ส่งซ่อม", "white-space:nowrap")}${td(r.item || "-", "font-family:Consolas,monospace;font-size:12.5px")}
      ${td(r.name || "-", "font-weight:600")}${td(String(r.qty), "text-align:center")}${td(r.vendor || "-")}
      ${td(thD(cal ? r.backAt : r.sentAt), "text-align:center;white-space:nowrap;color:#64748b")}
      ${td(thD(cal ? r.calNext : r.due), "text-align:center;white-space:nowrap;font-weight:700")}
      ${td(cal ? (r._in < 0 ? "เลยรอบ " + -r._in + " วัน" : r._in === 0 ? "วันนี้" : r._in + " วัน") : r._late + " วัน",
        `text-align:center;white-space:nowrap;font-weight:700;color:${!cal || r._in < 0 ? "#dc2626" : "#7c3aed"}`)}</tr>`).join(""));
  const repLate = d.repLate || [], calDue = d.calDue || [];
  const empty = !d.out0.length && !d.low.length && !d.issues.length && !repLate.length && !calDue.length;
  return mailShell({
    width: 880,          // ตารางอะไหล่มี 8-9 คอลัมน์ กรอบ 700 แคบไป
    icon: "📋", title: "สรุปประจำสัปดาห์ — อะไหล่และงานค้าง",
    sub: new Date().toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric" }),
    zones,
    body: (empty ? `<p style="margin:0;color:#16a34a;font-weight:700;font-size:15px">✓ ไม่มีอะไรค้าง ทุกอย่างเรียบร้อย</p>`
      : `<table style="border-collapse:collapse;width:100%;table-layout:fixed"><tr>
          ${stat(d.out0.length, "อะไหล่หมด", "#dc2626")}
          ${stat(d.low.length, "ถึงจุดสั่งซื้อ", "#d97706")}
          ${stat(d.issues.length, "งานค้างในกะ", "#2563eb")}
        </tr></table>` +
      (d.longLead.length ? `<p style="margin:14px 0 0;padding:10px 13px;background:#fef2f2;border-left:4px solid #dc2626;color:#b91c1c;font-size:13px;line-height:1.6">
        <b>⏳ ต้องรีบสั่ง ${d.longLead.length} รายการ</b> — Lead time ตั้งแต่ 14 วันขึ้นไป ถ้าสั่งช้าจะขาดยาว<br>
        ${d.longLead.slice(0, 6).map((p) => escHtml(p.item) + " (" + partLead(p) + " วัน)").join(" · ")}${d.longLead.length > 6 ? " …" : ""}</p>` : "") +
      (d.out0.length ? mailH3("❌ อะไหล่ที่หมดแล้ว") + partTable(d.out0, "#dc2626") : "") +
      (d.low.length ? mailH3("⚠️ อะไหล่ถึงจุดสั่งซื้อแล้ว") + partTable(d.low, "#d97706") : "") +
      (d.issues.length ? mailH3("🔄 ปัญหาในกะที่ยังไม่ปิด") + issueTable(d.issues) : "") +
      (repLate.length ? mailH3("🔧 ส่งซ่อม / Calibration เกินนัดรับคืน", "#dc2626") + repTable(repLate, false) : "") +
      (calDue.length ? mailH3("📅 ใกล้ถึงรอบ Calibration (ภายใน 30 วัน)", "#7c3aed") + repTable(calDue, true) : "")),
    links,
    note: `* = ยังไม่ได้ตั้งขั้นต่ำของชิ้นนี้ ระบบใช้ค่ากลาง ${LOW_STOCK_AT} ไปก่อน (ตั้งได้ที่หน้า Spare Part → ตั้งขั้นต่ำ/Lead time)<br>` +
          `อีเมลนี้ส่งอัตโนมัติจากระบบ Spare Part — ทุกวันจันทร์ เวลา 8:00 น.`,
  });
}
async function sendWeeklyAlert(manual, onlyZone) {
  const cfg = store.mail || {};
  if (!nodemailer || !cfg.enabled || !cfg.host || !cfg.user) return { ok: false, error: "ยังไม่ได้ตั้งค่าอีเมล" };
  const transporter = spareMailTransporter();
  if (!transporter) return { ok: false, error: "สร้างตัวส่งเมลไม่ได้" };
  const spareCfg = spareApi.getSpare().mailCfg || {};
  const allParts = spareApi.getSpare().parts || [];
  // ผู้รับของเมลสรุป: ของโซนนี้ > ของ Spare Part > ที่อยู่กลาง
  const weeklyTo = (zone) => {
    const zt = mailTo(zone);
    const zc = ((store.mail || {}).zoneTo || {})[zone] || {};
    return { to: joinMails((zc.to || "").trim() || (spareCfg.to || "").trim() || zt.to, staffEmails(zone, false)),
             cc: ((zc.cc || "").trim() || (spareCfg.cc || "").trim() || undefined) };
  };
  // โซนที่ยังไม่มีอะไหล่ข้ามไป (โซนตั้งต้นส่งเสมอ เพราะมีงานค้างกะรวมอยู่)
  const zones = pickZones(ZONES.map((z) => z.code)
    .filter((zc) => zc === DEFAULT_ZONE || allParts.some((p) => (p.zone || DEFAULT_ZONE) === zc)
      || (spareApi.getSpare().repairs || []).some((r) => r.zone === zc)), onlyZone);   // พื้นที่ที่มีแต่ใบส่งซ่อม (พิมพ์ชื่อเอง) ก็ต้องได้เมลเตือน
  if (!zones.length) return { ok: true, skipped: true, reason: "พื้นที่นี้ยังไม่มีอะไหล่" };
  const groups = groupZonesByRecipient(zones, weeklyTo);
  const base = lanURLs()[0] || `http://localhost:${PORT}`;
  const out = [];
  for (const g of groups) {
    const zone = g.zones.join(" · ");
    const d = weeklyAlertData(g.zones);
    if (!manual && !d.out0.length && !d.low.length && !d.issues.length && !d.repLate.length && !d.calDue.length) {
      out.push({ zone, ok: true, skipped: true, reason: "ไม่มีอะไรค้าง" }); continue;
    }
    if (!g.to) { out.push({ zone, ok: false, error: "ยังไม่ได้ตั้งอีเมลผู้รับ" }); continue; }
    try {
      await transporter.sendMail({
        from: cfg.from || cfg.user, to: g.to, cc: g.cc,
        subject: `${mailTag(g.zones, groups.length)}[สรุปสัปดาห์] อะไหล่หมด ${d.out0.length} · ใกล้หมด ${d.low.length} · งานค้าง ${d.issues.length}` +
          (d.repLate.length ? ` · ส่งซ่อมเกินนัด ${d.repLate.length}` : "") + (d.calDue.length ? ` · ใกล้ถึงรอบ Calibration ${d.calDue.length}` : ""),
        html: weeklyAlertBody(d, zoneLinks(g.zones, base + "/spare", "เปิดระบบ Spare Part"), g.zones),
      });
      out.push({ zone, ok: true, out: d.out0.length, low: d.low.length, issues: d.issues.length });
    } catch (e) { out.push({ zone, ok: false, error: e.message }); }
  }
  const r = mailResults(out);
  const okOnes = out.filter((x) => x.ok && !x.skipped);
  return Object.assign(r, { out: okOnes.reduce((a, b) => a + (b.out || 0), 0),
                            low: okOnes.reduce((a, b) => a + (b.low || 0), 0),
                            issues: okOnes.reduce((a, b) => a + (b.issues || 0), 0) });
}
function checkWeeklyAlert() {
  const cfg = store.mail || {};
  if (!cfg.enabled || !cfg.autoSend || cfg.weeklyAlert === false) return;
  const now = new Date();
  if (now.getDay() !== 1 || now.getHours() < 8) return;      // จันทร์ 8 โมงขึ้นไป
  const key = `wk-${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  if (store.mail.lastWeeklyKey === key) return;
  store.mail.lastWeeklyKey = key; save();
  sendWeeklyAlert(false).then((r) => {
    if (r.ok && r.skipped) console.log("[weekly-mail] ไม่ต้องเตือน (" + r.reason + ")");
    else if (r.ok) console.log(`[weekly-mail] ส่งแล้ว — หมด ${r.out} · ใกล้หมด ${r.low} · งานค้าง ${r.issues}`);
    else { console.log("[weekly-mail] ล้มเหลว: " + r.error); store.mail.lastWeeklyKey = ""; save(); }
  });
}
setInterval(checkWeeklyAlert, 5 * 60 * 1000);
setTimeout(checkWeeklyAlert, 50 * 1000);
app.get("/api/weekly-alert/preview", (req, res) => {
  const d = weeklyAlertData(req.query.zone || null);   // ?zone= = ดูเฉพาะพื้นที่นั้น
  res.json({ out: d.out0.length, low: d.low.length, issues: d.issues.length, longLead: d.longLead.length,
    outList: d.out0.slice(0, 20).map((p) => ({ item: p.item, name: p.name })),
    lowList: d.low.slice(0, 20).map((p) => ({ item: p.item, name: p.name, qty: p.qty, min: partMin(p), lead: partLead(p) })),
    issueList: d.issues.slice(0, 20).map((x) => ({ date: x.startDay || x.date, process: x.process, detail: x.detail, owner: x.owner, days: x._days })) });
});
app.post("/api/weekly-alert/send", async (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  res.json(await sendWeeklyAlert(true, (req.body || {}).zone));
});

// แก้ไขชื่อที่แสดง / สถานะ ของตัวเอง (บัญชี/สิทธิ์ยังล็อค)
app.post("/api/auth/profile", (req, res) => {
  const u = reqUser(req);
  if (!u) return res.status(401).json({ error: "ยังไม่ได้เข้าสู่ระบบ" });
  const b = req.body || {};
  /* ⚠ ต่ำกว่าหัวหน้า **ตั้งชื่อที่แสดง/สถานะเองไม่ได้** (หน้างานสั่ง 8 ก.ย. 2026)
   * เหตุผล: ชื่อที่โชว์ต้องเป็นชื่อจริงจากทะเบียนพนักงาน (Name_List) เพื่อให้ใบเช็ค
   * ย้อนกลับไปหาตัวคนได้ ไม่ใช่ชื่อเล่นที่แต่ละคนตั้งเอง · หน้าเว็บซ่อนช่องให้แล้ว
   * แต่ต้องกันที่นี่ด้วย ไม่งั้นยิง API ตรง ๆ ก็เปลี่ยนได้อยู่ดี */
  const canName = (ROLE_RANK[u.role] || 0) >= ROLE_RANK.leader;
  if (canName) {
    if (b.displayName !== undefined) u.displayName = (b.displayName || "").toString().slice(0, 30);
    if (b.status !== undefined) u.status = (b.status || "").toString().slice(0, 40);
    if (b.emoji !== undefined) u.emoji = (b.emoji || "").toString().slice(0, 8);
  }
  save();
  try { broadcastPresence(); } catch {}
  res.json({ ok: true, displayName: u.displayName || "", status: u.status || "", emoji: u.emoji || "" });
});
app.post("/api/auth/link-login", (req, res) => {
  const key = (req.body && req.body.key || "").toString();
  if (!key) return res.status(400).json({ error: "no key" });
  /* ⚠ 9 ก.ย. 2026 ขยายจาก "เฉพาะหัวหน้า" เป็น "เจ้าของกุญแจคนนั้น"
   * เตรียมไว้ให้เมลรายคนใช้: เมลส่งถึงใคร ลิงก์ในเมลก็เข้าเป็นคนนั้น ไม่ใช่เข้าเป็นหัวหน้ากลาง
   * (วันนี้มีแต่หัวหน้าที่มี linkKey อยู่แล้ว พฤติกรรมเดิมจึงไม่เปลี่ยน จนกว่าจะออกกุญแจให้คนอื่น)
   * ⚠ ผู้เยี่ยมชม/บัญชีที่ยังไม่อนุมัติ ห้ามเข้าทางนี้ — ลิงก์ต้องไม่กลายเป็นทางลัดข้ามการอนุมัติ */
  const u = store.users.find((x) => x.linkKey && x.linkKey === key);
  if (!u || !u.approved || u.role === "guest" || u.guest)
    return res.status(401).json({ error: "ลิงก์ไม่ถูกต้องหรือหมดอายุ" });
  const token = newToken();
  store.sessions[token] = { username: u.username, created: Date.now(), lastSeen: Date.now() };
  saveSessions();
  res.json({ ok: true, token, user: pubUser(u) });
});

/* เครื่องที่จะ export แนบไปกับเมล (EOL รวมเป็นไฟล์เดียว) — แยกตามโซน
 * ไม่ได้ดึงจาก MACHINES ตรง ๆ เพราะ export ต้องมีไฟล์ฟอร์มใน templates_xls/ ด้วย
 * โซนใหม่: เพิ่มรายชื่อที่นี่ "หลังจาก" มีไฟล์ฟอร์มของโซนนั้นแล้ว (ดู zones/README.md) */
/* ===== รหัส "รวมเล่ม" สำหรับไฟล์ Excel ที่มีหลายเครื่องอยู่ในเล่มเดียว =====
 * ไฟล์ใบเช็คบางเล่มมีหลายชีต = หลายเครื่อง (sisscrew 4 เครื่อง, sisfrom/sisoqc อย่างละ 2)
 * ถ้าส่งออกทีละเครื่องจะได้ไฟล์เล่มเดิมซ้ำหลายรอบ เติมมาชีตเดียว ที่เหลือว่าง —
 * เมล/Auto-Export จึงใช้ "รหัสรวม" แทน ได้ไฟล์เดียวที่เติมครบทุกชีตในเล่ม
 * (กลไกเดียวกับ EOL ที่มีอยู่เดิม — ดู _routing.EOL ใน templates/xls_map.json)
 * ชื่อไฟล์ที่ส่งออกใช้ตารางนี้ เพราะรหัสรวมไม่ใช่เครื่องจริงใน MACHINES */
const COMBINED_EXPORT_NAME = {
  EOL: "EOL No.3-4",
  SISSCREWALL: "Auto screw + Insert screw (SIS)",
  SISFROMALL: "Write F-Rom (SIS)",
  SISOQCALL: "OQC (SIS)",
};
const exportName = (code) =>
  COMBINED_EXPORT_NAME[code] || ((MACHINES.find((m) => m.code === code) || {}).name || code);

const MAIL_EXPORT_BY_ZONE = {
  AUTOMATION: ["ICT", "FCT", "FLIPICT", "FLIP", "LOADCAR", "PRINTLBL", "HEATSTAKE", "DISPENSE", "DUSTRM", "PRESSFIT", "ASSYCOV", "UVCURE", "AOIUV", "LEAKAGE", "OKNGSEP", "COMMU", "RUNIN", "EOL", "MILLING", "UNLOAD"],
  SIS: ["SIS5G", "SISTHPAD", "SISFROMALL", "SISEOL", "SISMCU", "SISTSU", "SISOQCALL", "SISOQC3", "SISOQC4", "SISSCREWALL"],   // SISOQC3/4 = ไฟล์ของตัวเอง (8 ต.ค. 2026)
  AUTOMATION2: [],   // ไลน์ใหม่ยังไม่มีเครื่อง
};

// ส่ง 1 ฉบับต่อ 1 กลุ่มผู้รับ — zoneArg เป็นโซนเดียวหรืออาเรย์ก็ได้
// groupCount ใช้แค่ตัดสินว่าจะใส่ชื่อโซนหน้าหัวข้อเมลไหม
async function sendScheduledMail(manual, zoneArg, groupCount) {
  const zoneList = [].concat(zoneArg || DEFAULT_ZONE);
  const zone = zoneList.join(" · ");
  // รวมรายชื่อเครื่องของทุกโซนในกลุ่ม (ไม่ซ้ำ) แล้วแนบไปในซิปเดียว
  const codes = Array.from(new Set(zoneList.flatMap((z) => MAIL_EXPORT_BY_ZONE[z] || [])));
  if (!codes.length) return { ok: true, skipped: true, zone, reason: "โซนนี้ยังไม่มีรายชื่อเครื่องสำหรับ export" };
  const cfg = store.mail || {};
  if (!nodemailer || !cfg.enabled || !cfg.host || !cfg.user || !cfg.to) {
    return { ok: false, error: "ยังไม่ได้ตั้งค่าอีเมล หรือปิดการใช้งานอยู่" };
  }
  const { to: zoneToAddr, cc: zoneCc } = mailTo(zoneList[0]);
  if (!zoneToAddr) return { ok: false, zone, error: "ยังไม่ได้ตั้งอีเมลผู้รับ" };
  const transporter = mailTransporter();
  if (!transporter) return { ok: false, error: "สร้างตัวส่งเมลไม่ได้" };

  // ช่วงวันที่: รอบ 15 วัน (1-15 หรือ 16-สิ้นเดือน) จากวันที่ปัจจุบัน
  const now = new Date();
  const year = now.getFullYear(), month0 = now.getMonth(), day = now.getDate();
  const firstHalf = day <= 15;
  const periodLabel = firstHalf ? `รอบ 15 วันแรก (1-15 ${TH_MONTHS[month0]} ${year + 543})`
                                : `รอบครึ่งเดือนหลัง (16-สิ้นเดือน ${TH_MONTHS[month0]} ${year + 543})`;

  // สร้างไฟล์แนบทุกเครื่อง — พร้อมกัน (parallel) เพื่อความเร็ว
  const cleanup = [];
  const failReasons = [];
  let hasAnyRecord = false;
  const results = await Promise.all(codes.map(async (code) => {
    try {
      const built = buildXlsWrites(code, year, month0);
      if (built && built.writes && built.writes.length) hasAnyRecord = true;
      const f = await exportToFile(code, year, month0, true); // preferXlsx = เร็ว
      if (f && f.path) return { ok: true, att: { filename: f.filename, path: f.path } };
      failReasons.push(code); return { ok: false };
    } catch (e) { console.error("export for mail failed:", code, e.message); failReasons.push(code + ":" + e.message); return { ok: false }; }
  }));
  const attachments = [];
  results.forEach((r) => { if (r.ok && r.att) { attachments.push(r.att); cleanup.push(r.att.path); } });
  if (!attachments.length) {
    let reason;
    if (process.platform !== "win32") reason = "ต้องรันบนเครื่อง Windows ที่ติดตั้ง Microsoft Excel (ระบบใช้ Excel สร้างไฟล์ .xls)";
    else if (!hasAnyRecord) reason = "ยังไม่มีข้อมูลการตรวจเช็คในเดือนนี้ (ยังไม่มีอะไรให้ส่ง)";
    else reason = "สร้างไฟล์ Excel ไม่ได้ — ตรวจสอบว่าติดตั้ง Excel และเปิดใช้ PowerShell ได้ (เครื่อง: " + failReasons.join(", ") + ")";
    return { ok: false, error: reason };
  }
  // รวมไฟล์เป็น .zip + ลดขนาดรูปให้พอดี (ลดซ้ำจนต่ำกว่า limit อัตโนมัติ)
  let mailAttachments;
  const SIZE_LIMIT = 23 * 1024 * 1024; // เป้า < 23MB (เผื่อ overhead จาก 25MB ของ Gmail)
  const jimpOK = !!getJimp();
  try {
    // ไฟล์ .xls บีบรูปมาแล้วใน Excel -> แค่ zip / ไฟล์ .xlsx (fallback) ค่อยลดรูปด้วย jimp
    const hasXlsx = attachments.some((a) => /\.xlsx$/i.test(a.filename));
    if (!hasXlsx) {
      // มีแต่ .xls (บีบแล้ว) -> zip รวมเลย
      const zip = new JSZip();
      for (const a of attachments) zip.file(a.filename, fs.readFileSync(a.path));
      const zipBuf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
      const zipName = `Maintenance_${TH_MONTHS[month0]}_${year + 543}${firstHalf ? "_1-15" : "_16-31"}.zip`;
      const mb = (zipBuf.length / 1024 / 1024).toFixed(1);
      console.log(`[mail] zip (.xls) ขนาด ${mb} MB`);
      if (zipBuf.length > SIZE_LIMIT) {
        return { ok: false, error: `ไฟล์ยังใหญ่ (${mb} MB) — ลองบีบรูปในไฟล์ .xls ด้วย Excel (Compress Pictures → E-mail 96ppi) ที่โฟลเดอร์ templates_xls` };
      }
      mailAttachments = [{ filename: zipName, content: zipBuf }];
    } else {
      // มี .xlsx (fallback ไม่มี Excel) -> ลดรูปด้วย jimp จนพอดี
      const levels = [[500, 55], [400, 45], [320, 40], [260, 35], [200, 30], [150, 25]];
      let zipBuf = null; const sizeLog = [];
      for (const [maxW, q] of levels) {
        const zip = new JSZip();
        for (const a of attachments) {
          let buf = fs.readFileSync(a.path);
          if (/\.xlsx$/i.test(a.filename)) { try { buf = await compressXlsxImages(buf, maxW, q); } catch (e) { logSwallow("ย่อรูปใน xlsx ก่อนแนบเมลไม่ได้", e); } }
          zip.file(a.filename, buf);
        }
        zipBuf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
        const mb = (zipBuf.length / 1024 / 1024).toFixed(1); sizeLog.push(`${maxW}px=${mb}MB`);
        if (zipBuf.length <= SIZE_LIMIT) break;
      }
      if (zipBuf && zipBuf.length > SIZE_LIMIT) {
        return { ok: false, error: `ไฟล์ใหญ่เกินไป (${(zipBuf.length / 1024 / 1024).toFixed(1)} MB) [${sizeLog.join(", ")}]` };
      }
      const zipName = `Maintenance_${TH_MONTHS[month0]}_${year + 543}${firstHalf ? "_1-15" : "_16-31"}.zip`;
      mailAttachments = [{ filename: zipName, content: zipBuf }];
    }
  } catch (e) {
    mailAttachments = attachments.map((a) => ({ filename: a.filename, path: a.path }));
  }
  try {
    await transporter.sendMail({
      from: cfg.from || cfg.user,
      to: zoneToAddr, cc: zoneCc,
      subject: `${mailTag(zoneList, groupCount || 1)}นำส่งไฟล์รายงานการ Maintenance เครื่องจักร (${periodLabel})`,
      html: scheduledMailBody(periodLabel),
      attachments: mailAttachments,
    });
    store.mail.lastSent = new Date().toISOString();
    save();
    cleanup.forEach((p) => { try { fs.unlinkSync(p); } catch {} });
    const mb = mailAttachments[0] && mailAttachments[0].content ? (mailAttachments[0].content.length / 1024 / 1024).toFixed(1) : "?";
    return { ok: true, zone, count: attachments.length, sizeMB: mb };
  } catch (e) {
    cleanup.forEach((p) => { try { fs.unlinkSync(p); } catch {} });
    return { ok: false, error: e.message };
  }
}

// วนส่งทุกโซนที่มีรายชื่อเครื่องสำหรับ export — ผู้รับคนเดียวกันได้ซิปเดียวรวมทุกโซนของเขา
// (ตอนนี้มีแค่ AUTOMATION = ส่งฉบับเดียวเหมือนเดิม)
async function sendScheduledMailAll(manual) {
  const zones = ZONES.map((z) => z.code).filter((zc) => (MAIL_EXPORT_BY_ZONE[zc] || []).length);
  const groups = groupZonesByRecipient(zones);
  const out = [];
  for (const g of groups) out.push(await sendScheduledMail(manual, g.zones, groups.length));
  const r = mailResults(out);
  const okOnes = out.filter((x) => x.ok && !x.skipped);
  return Object.assign(r, { count: okOnes.reduce((a, b) => a + (b.count || 0), 0),
                            sizeMB: (okOnes[0] || {}).sizeMB });
}

// ตัวจับเวลา: เช็คทุกชั่วโมง ถ้าถึงรอบ (วันที่ 1 หรือ 16 ตอน 8 โมงเช้า) และยังไม่ส่งวันนี้ -> ส่ง
function checkScheduledMail() {
  const cfg = store.mail || {};
  if (!cfg.enabled || !cfg.autoSend) return;
  const now = new Date();
  // ส่งตั้งแต่ 8 โมงเป็นต้นไป (ถ้าเปิดเครื่องสาย/ไฟดับ ก็ยังส่งย้อนหลังให้ในวันนั้น)
  if (now.getHours() < 8) return;
  // ส่งวันที่ 1, 8, 15, 22 และวันสุดท้ายของเดือน
  const day = now.getDate();
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const isSendDay = (day === 1 || day === 8 || day === 15 || day === 22 || day === lastDay);
  if (!isSendDay) return;
  // กันส่งซ้ำในวันเดียวกัน (ส่งได้วันละครั้งเท่านั้น)
  const todayKey = `${now.getFullYear()}-${now.getMonth()}-${day}`;
  if (store.mail.lastAutoKey === todayKey) return;
  store.mail.lastAutoKey = todayKey;
  store.mail.lastAutoAt = now.toISOString();
  save();
  const late = now.getHours() > 8 ? " (ส่งย้อนหลัง เพราะเลยเวลา 8:00)" : "";
  sendLinkMail(false).then((r) => {
    if (r.ok) {
      /* บอกว่าส่งฉบับไหนไปพื้นที่อะไร แนบสรุปกี่ไฟล์ + กลุ่มที่ส่งไม่ออก (16 พ.ย. 2026)
       * เดิมขึ้นแค่ "สำเร็จ" ทั้งที่บางกลุ่มส่งไม่ออก — หน้างานถาม "summary ส่งมาไม่ครบ" แล้วไล่จาก log ไม่ได้
       * ⚠ ไม่พิมพ์อีเมลผู้รับ (ข้อความ error จาก SMTP อาจมีอีเมล — ปิดทับก่อนพิมพ์) */
      const sent = (r.detail || []).filter((x) => x.ok && !x.skipped).map((x) => `${x.zone} [แนบสรุป ${x.files || 0}]`).join(" | ");
      console.log("[auto-mail] ส่งลิงก์สำเร็จ" + late + ` (leader: ${r.leader || "-"})` + (sent ? " — " + sent : ""));
      if (r.error) console.log("[auto-mail] บางกลุ่มส่งไม่ออก: " + String(r.error).replace(/[^\s<>"',;:]+@[^\s<>"',;:]+/g, "<อีเมล>"));
    }
    else {
      console.log("[auto-mail] ล้มเหลว: " + r.error);
      // ส่งไม่สำเร็จ -> ล้าง key เพื่อให้ลองใหม่รอบหน้า (อีก 5 นาที)
      store.mail.lastAutoKey = ""; save();
    }
  });
}
setInterval(checkScheduledMail, 5 * 60 * 1000); // เช็คทุก 5 นาที (กันพลาดตอนเปิดเครื่องสาย)
setTimeout(checkScheduledMail, 20 * 1000);      // เช็ครอบแรกหลังเปิดเซิร์ฟเวอร์ 20 วินาที

/* เก็บรายงานสรุป (PDF) ลง Network — วันเดียวกับเมล Approve (1, 8, 15, 22, สิ้นเดือน) 8:00 เป็นต้นไป
 * แยกจากตัวส่งเมล: ปิดเมลไว้ก็ยังเก็บไฟล์ได้ · สวิตช์ store.mail.reportSave + ต้องเปิด Auto-Export */
function checkReportSave() {
  const cfg = store.mail || {};
  if (!cfg.reportSave || !store.netExportEnabled) return;
  const now = new Date();
  if (now.getHours() < 8) return;
  const day = now.getDate(), lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  if (![1, 8, 15, 22, lastDay].includes(day)) return;
  const key = `${now.getFullYear()}-${now.getMonth()}-${day}`;
  if (cfg.lastReportKey === key) return;
  store.mail.lastReportKey = key; save();
  (async () => {
    // แชร์หลุด = ไม่ต้องสร้าง PDF ให้เปลือง (ลองใหม่รอบหน้าเอง)
    try { await fsp.access(netExportBasePath()); } catch { store.mail.lastReportKey = ""; save(); return; }
    let bad = 0;
    for (const zc of reportActiveZones()) {
      const s = await saveReportToNet(await reportPdfOf(zc));
      if (s.ok) console.log(`[report] เก็บรายงาน ${zc} -> ${s.file}`);
      else { bad++; console.log(`[report] เก็บรายงาน ${zc} ไม่สำเร็จ: ${s.error}`); }
    }
    if (bad) { store.mail.lastReportKey = ""; save(); }   // พลาด = ลองใหม่รอบหน้า (5 นาที)
  })().catch((e) => { console.log("[report] " + e.message); store.mail.lastReportKey = ""; save(); });
}
setInterval(checkReportSave, 5 * 60 * 1000);
setTimeout(checkReportSave, 60 * 1000);

// ---------- Auto-Export ไป network path สิ้นเดือน ----------
// โครงสร้าง: <netPath>\<ปีพ.ศ.>\<เดือนไทย>\<ชื่อเครื่อง>\<ไฟล์>.xls
/* เครื่องที่ export ขึ้น network — แยกตามพื้นที่ (แบบเดียวกับ MAIL_EXPORT_BY_ZONE)
 * โซนใหม่: เพิ่มรายชื่อที่นี่ "หลังจาก" มีไฟล์ฟอร์มใน templates_xls/ แล้ว
 * โครงโฟลเดอร์ปลายทาง:  <ที่อยู่ปลายทาง>\<ZONE>\<ปีพ.ศ.>\<เดือนไทย>\<ชื่อเครื่อง>\<ไฟล์>.xls
 *                       <ที่อยู่ปลายทาง>\<ZONE>\<ปีพ.ศ.>\PM\<ไฟล์ PM ทั้งปี>.xlsx  */
const NET_EXPORT_BY_ZONE = {
  AUTOMATION: ["ICT", "FCT", "FLIPICT", "FLIP", "LOADCAR", "PRINTLBL", "HEATSTAKE", "DISPENSE", "DUSTRM", "PRESSFIT", "ASSYCOV", "UVCURE", "AOIUV", "LEAKAGE", "OKNGSEP", "COMMU", "RUNIN", "EOL", "MILLING", "UNLOAD"],
  SIS: ["SIS5G", "SISTHPAD", "SISFROMALL", "SISEOL", "SISMCU", "SISTSU", "SISOQCALL", "SISOQC3", "SISOQC4", "SISSCREWALL"],   // SISOQC3/4 = ไฟล์ของตัวเอง (8 ต.ค. 2026)
  /* FIXTURE/BOSCH ไม่มีเครื่องใน MACHINES ที่ต้อง export (ของมันคือใบ fixture) จึงไม่ใช่
   * รายชื่อเครื่อง แต่ใช้ธง "*FIXTURE*" บอกให้ไปเรียก fixtureApi.exportToDir(<ZONE>, ...)
   * ธงนี้ปนกับรหัสเครื่องในลิสต์เดียวกันได้ ถ้าวันหน้าพื้นที่ไหนมีทั้งสองอย่าง */
  FIXTURE: ["*FIXTURE*"],
  BOSCH: ["*FIXTURE*"],
  /* ALL MACHINE — รายชื่อเครื่องมาจากไฟล์ ไม่ได้พิมพ์มือ (ICT มี 39 ตัว)
   * พื้นที่ที่ยังไม่มีใบจริง จะได้ลิสต์ว่าง = Auto-Export ข้ามไปเอง ไม่ต้องมาแก้ตรงนี้ทีหลัง */
  ICT: [], FCT: [], CUTTING: [], KOITO: [], NAL: [], MAKITA: [], ROBOT_SOLDERING: [],
  AUTOMATION2: [],   // ไลน์ใหม่ยังไม่มีเครื่อง
  ROBOT_PNP: [],     // 26 พ.ย. 2026 ยังไม่มีเครื่อง
};
allMachine.ZONE_CODES.forEach((zc) => {
  NET_EXPORT_BY_ZONE[zc] = allMachine.MACHINES.filter((m) => m.zone === zc && !m.hidden).map((m) => m.code);
});
/* KOITO มีทั้งเครื่องรายวันและ fixture — ธง *FIXTURE* ต่อท้ายลิสต์เครื่องได้ (ดูคอมเมนต์ด้านบน)
 * ต้องเติมหลังลูปด้านบน ไม่งั้นลูปเขียนทับทิ้ง */
NET_EXPORT_BY_ZONE.KOITO.push("*FIXTURE*");
function netExportBasePath() {
  return (store.netExportPath || "").toString().trim();
}
/* ---------- ตัวกันรันซ้อน ----------
 * Export รอบหนึ่งเขียนราว 130 ไฟล์ลงแชร์ และเปิด Excel ทีละตัวจนครบ ถ้ากดปุ่ม
 * "Export ทันที" รัว ๆ หรือรอบสิ้นเดือนมาชนกับที่กดเอง จะได้ Excel หลายชุด
 * พร้อมกันแย่ง RAM กัน — เป็นทางเดียวที่เคยเสี่ยงทำให้ node ตายจริง (ของเดิม
 * ไม่มีตัวกันเลย)  เก็บเป็น Promise ของรอบที่กำลังรัน ไม่ใช่แค่ true/false
 * คนที่กดซ้ำจึงได้ "ผลของรอบเดียวกัน" กลับไป (joined:true) แทน error เปล่า ๆ */
let netExportBusy = null;
function autoExportToNetwork(year, month0, manual) {
  if (netExportBusy) return netExportBusy.then((r) => ({ ...r, joined: true }));
  const p = runNetExport(year, month0, manual)
    .catch((e) => ({ ok: false, error: "Export ล้มเหลว: " + e.message }));
  netExportBusy = p;
  p.then(() => { netExportBusy = null; });   // p ถูก catch ไปแล้ว จึงไม่มีทาง reject
  return p;
}
async function runNetExport(year, month0, manual) {
  const base = netExportBasePath();
  if (!base) return { ok: false, error: "ยังไม่ได้ตั้งค่าที่อยู่ปลายทาง (network path)" };
  if (process.platform !== "win32") return { ok: false, error: "ต้องรันบนเครื่อง Windows (Export ใช้ Excel)" };
  /* เช็คว่าเข้าแชร์ปลายทางได้จริงก่อนเริ่ม — ไม่งั้นจะไปค้างตอนเขียนไฟล์ที่ 80
   * แชร์ SMB ที่หลุดครึ่ง ๆ กลาง ๆ ทำให้การเขียนแต่ละไฟล์รอ 20-45 วินาที
   * โฮสต์ตอบ ping และเปิดพอร์ต 445 อยู่ "ไม่ได้แปลว่า" path เข้าได้ (เจอมาแล้ว) */
  try { await fsp.access(base); }
  catch { return { ok: false, error: "เข้าที่อยู่ปลายทางไม่ได้: " + base + " (แชร์หลุด / ยังไม่ได้ล็อกอิน / ถูกย้ายที่)" }; }
  const yearBE = year + 543;
  const monthTH = TH_MONTHS[month0];
  const safeName = (t) => String(t).replace(/[\\/:*?"<>|]/g, "");
  const results = [];
  const pms = [];
  // วนทีละพื้นที่ — แต่ละพื้นที่ได้โฟลเดอร์ของตัวเองใต้ที่อยู่ปลายทาง
  // + เครื่องที่สร้างจากหน้าเว็บ (ไม่อยู่ใน NET_EXPORT_BY_ZONE ที่คีย์มือ) — ใบของมันเป็นใบที่ระบบสร้าง ไม่ต้องมีฟอร์ม
  const codesOf = (zc) => [...new Set([...(NET_EXPORT_BY_ZONE[zc] || []),
    ...clMeta().custom.filter((c) => c.zone === zc && !c.hidden).map((c) => c.code)])];
  const zones = ZONES.map((z) => z.code).filter((zc) => codesOf(zc).length);
  let total = 0;
  for (const zone of zones) {
    const codes = codesOf(zone);
    total += codes.length;
    /* โฟลเดอร์ของพื้นที่ — พื้นที่ที่อยู่ใต้กลุ่ม (ICT/FCT/CUTTING อยู่ใต้ ALL MACHINE)
     * ให้ซ้อนอีกชั้นตามชื่อกลุ่ม จะได้ไม่ปนกับพื้นที่ระดับบนในโฟลเดอร์เดียวกัน
     *   <ปลายทาง>\ALL MACHINE\ICT\<ปีพ.ศ.>\<เดือนไทย>\<ยี่ห้อ>\<ยี่ห้อ n>\<ไฟล์> */
    const zObj = zoneByCode(zone) || {};
    const zoneDir = zObj.parent
      ? path.join(base, safeName(zObj.parent.name), safeName(zone))
      : path.join(base, safeName(zone));
    /* ใบ fixture เขียนเองทั้งชุดด้วย ExcelJS (ไม่ได้ไล่ทีละเครื่องเหมือนพื้นที่อื่น และไม่มี
     * เล่ม PM) ปลายทาง: <ปลายทาง>\<ZONE>\<ปีพ.ศ.>\<โครงโฟลเดอร์เดิมของใบ>
     * ทำก่อน แล้วค่อยไล่รหัสเครื่องที่เหลือ — พื้นที่ที่มีทั้งสองอย่างจึงได้ครบทั้งคู่ */
    if (codes.includes("*FIXTURE*")) {
      /* ปิดสวิตช์ Auto-Export ของพื้นที่นี้ไว้จากแผง "อื่นๆ" -> ข้ามไป
       * (FIXTURE เขียน 105 ไฟล์ต่อรอบ บางเดือนอาจไม่อยากให้ทับของเดิม) */
      if (fixtureApi.autoExportOn && !fixtureApi.autoExportOn(zone)) {
        results.push({ zone, code: "FIXTURE", ok: false, skipped: true, error: "ปิด Auto-Export ของพื้นที่นี้ไว้" });
      } else try {
        const dir = path.join(zoneDir, String(yearBE));
        const r = await fixtureApi.exportToDir(zone, dir, year, month0 + 1);
        results.push({ zone, code: "FIXTURE", ok: r.ok > 0, dest: dir, count: r.ok, total: r.total, errors: r.errors });
      } catch (e) {
        console.error("fixture export failed:", e.message);
        results.push({ zone, code: "FIXTURE", ok: false, error: e.message });
      }
    }
    for (const code of codes.filter((c) => c !== "*FIXTURE*")) {
      try {
        const mname = exportName(code);
        // ใบที่ระบบสร้าง (รายการสร้าง/แก้จากหน้าเว็บ) — ExcelJS ล้วน ไม่ต้องเปิด Excel
        // ใบที่ระบบสร้างที่มีฟอร์มแม่แบบ (genDailyPlan · 16 ต.ค. 2026) ไปทาง Excel เหมือนฟอร์มโรงงาน · ไม่สำเร็จ = ใบ ExcelJS
        let f = genForm("daily", code) && !genDailyPlan(code) ? null : await exportToFileExcelCOM(code, year, month0, mname, false); // ใช้ตัวคมชัด (templates_xls)
        const g = genForm("daily", code) && (!f || !f.path) ? await buildGenDailyBook(code, year, month0) : null;
        if (g) f = null;
        if (!g && (!f || !f.path)) { results.push({ zone, code, ok: false }); continue; }
        /* เครื่องของ ALL MACHINE แทรกชั้น "ยี่ห้อ" ไว้ก่อนชื่อเครื่อง (ขอมา 8 ก.ย. 2026):
         *   ...\<เดือนไทย>\FOCUS\FOCUS 1\  ·  ...\<เดือนไทย>\FOCUS\FOCUS 2\
         * เพราะยี่ห้อหนึ่งมีได้ถึง 19 เครื่อง ถ้าเรียงแบนในเดือนเดียวจะหาไม่เจอ */
        const brand = allMachine.BRAND_OF[code];
        const dir = brand
          ? path.join(zoneDir, String(yearBE), monthTH, safeName(brand), safeName(mname))
          : path.join(zoneDir, String(yearBE), monthTH, safeName(mname));
        await fsp.mkdir(dir, { recursive: true });
        const dest = path.join(dir, g ? g.fname : f.filename);
        if (g) await fsp.writeFile(dest, Buffer.from(await g.wb.xlsx.writeBuffer()));
        else { await fsp.copyFile(f.path, dest); try { await fsp.unlink(f.path); } catch {} }
        results.push({ zone, code, ok: true, dest });
        // ใบ Probe pin F-EN-004 (16 ต.ค. 2026) — ไว้โฟลเดอร์เดียวกับใบ Daily ของเครื่องนั้น
        for (const pc of code === "EOL" ? ["EOL3", "EOL4"] : [code]) {
          const pb = buildProbeWrites(pc, year, month0);
          if (!pb) continue;
          const pf = await exportToFileExcelCOM(pc, year, month0, exportName(pc), false, pb, "Probe pin_");
          if (!pf || !pf.path) { results.push({ zone, code: "PROBE:" + pc, ok: false }); continue; }
          const pdest = path.join(dir, pf.filename);
          await fsp.copyFile(pf.path, pdest); try { await fsp.unlink(pf.path); } catch {}
          results.push({ zone, code: "PROBE:" + pc, ok: true, dest: pdest });
          // ใบกะดึก (ชีตกะ C · 25 พ.ย. 2026) — เฉพาะเดือนที่มีใบกะดึกจริง ไม่ทำฟอร์มเปล่า
          if (!nightRecsOf(pc, year, month0).length) continue;
          const pbc = buildProbeWrites(pc, year, month0, true);
          if (!pbc) continue;
          const pfc = await exportToFileExcelCOM(pc, year, month0, exportName(pc), false, pbc, "Probe pin กะC_");
          if (!pfc || !pfc.path) { results.push({ zone, code: "PROBEC:" + pc, ok: false }); continue; }
          const pdc = path.join(dir, pfc.filename);
          await fsp.copyFile(pfc.path, pdc); try { await fsp.unlink(pfc.path); } catch {}
          results.push({ zone, code: "PROBEC:" + pc, ok: true, dest: pdc });
        }
      } catch (e) { console.error("net export failed:", zone, code, e.message); results.push({ zone, code, ok: false, error: e.message }); }
    }
    /* ---- PM: ไฟล์เดียวรวมทุกเครื่องทั้งปี ไว้ที่ <ปลายทาง>\<ZONE>\<ปีพ.ศ.>\PM\ (ทับไฟล์เดิมทุกครั้ง) ----
     * เล่มต้องมีเฉพาะเครื่องของพื้นที่นั้น — ของเดิมสร้างเล่มเดียวแล้วก๊อปลงทุกพื้นที่
     * ทำให้โฟลเดอร์ PM ของ SIS ได้เล่มที่มีแต่ข้อมูล AUTOMATION
     * พื้นที่ที่ยังไม่มีเครื่องอยู่ในฟอร์ม PM จะไม่มีไฟล์ PM เลย (ดีกว่าได้ไฟล์ของพื้นที่อื่น) */
    const pmCodes = pmCodesOfZone(zone);
    // เล่ม PM ที่ระบบสร้าง (เครื่อง genForm) — ไฟล์ละเครื่อง ไว้โฟลเดอร์ PM เดียวกัน
    const genPm = PM_MACHINES.filter((m) => m.zone === zone && !m.hidden && genForm("pm", m.code) && (PM_CHECKLISTS[m.code] || []).length);
    for (const m of genPm) {
      try {
        // หน้าตาเล่ม PM โรงงาน (ชีตต้นแบบ · 16 ต.ค. 2026) ก่อน · ไม่สำเร็จ = เล่ม ExcelJS เดิม
        const f = await buildGenPmFromForm(m.code, year);
        const g = f ? { fname: f.fname } : await buildGenPmBook(m.code, year);
        const pmDir = path.join(zoneDir, String(yearBE), "PM");
        await fsp.mkdir(pmDir, { recursive: true });
        await fsp.writeFile(path.join(pmDir, g.fname), f ? f.buffer : Buffer.from(await g.wb.xlsx.writeBuffer()));
        pms.push({ zone, code: m.code, ok: true, dest: path.join(pmDir, g.fname), gen: true });
      } catch (e) { pms.push({ zone, code: m.code, ok: false, error: e.message }); }
    }
    if (!pmCodes.length) { if (!genPm.length) pms.push({ zone, ok: false, skipped: true, error: "พื้นที่นี้ยังไม่มีใบ PM ในฟอร์ม" }); continue; }
    try {
      const book = await makePmBook(year, null, pmCodes, pmBookOfZone(zone));
      const pmDir = path.join(zoneDir, String(yearBE), "PM");
      await fsp.mkdir(pmDir, { recursive: true });
      await fsp.writeFile(path.join(pmDir, book.filename), book.buffer);
      pms.push({ zone, ok: true, dest: path.join(pmDir, book.filename), filled: book.filled });
    } catch (e) {
      console.error("pm book export failed:", zone, e.message);
      pms.push({ zone, ok: false, error: e.message });
    }
  }
  const okCount = results.filter((r) => r.ok).length;
  const pm = pms[0] || { ok: false, error: "ไม่มีพื้นที่ที่ตั้งรายชื่อเครื่องไว้" };   // หน้าเว็บเดิมอ่าน pm ตัวเดียว
  if (okCount || pms.some((x) => x.ok)) { store.netExportLast = new Date().toISOString(); save(); }
  return { ok: okCount > 0 || pms.some((x) => x.ok), count: okCount, total, results, pm, pms, zones };
}

// สิ้นเดือน: รันวันสุดท้ายของเดือน เวลา 22:00 (export เดือนปัจจุบัน)
function checkMonthEndExport() {
  if (!store.netExportEnabled) return;
  const now = new Date();
  const isLastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() === now.getDate();
  // ทำตั้งแต่ 4 ทุ่มเป็นต้นไปของวันสุดท้ายเดือน (ถ้าเปิดเครื่องสายก็ยังทำย้อนหลังให้)
  if (isLastDay && now.getHours() >= 22) {
    const key = `${now.getFullYear()}-${now.getMonth()}`;
    if (store.netExportKey === key) return;
    store.netExportKey = key; save();
    autoExportToNetwork(now.getFullYear(), now.getMonth(), false)
      .then((r) => {
        if (r.ok) console.log("[net-export]", `สำเร็จ ${r.count}/${r.total} เครื่อง` + (r.pm && r.pm.ok ? ` · PM ทั้งเล่ม ${r.pm.filled} ช่อง` : " · PM ไม่สำเร็จ"));
        else {
          console.log("[net-export] ล้มเหลว: " + r.error);
          store.netExportKey = ""; save(); // ล้มเหลว -> ลองใหม่รอบหน้า
        }
      });
  }
}
setInterval(checkMonthEndExport, 5 * 60 * 1000); // เช็คทุก 5 นาที
setTimeout(checkMonthEndExport, 30 * 1000);      // เช็ครอบแรกหลังเปิดเซิร์ฟเวอร์

// API: ตั้งค่า + สั่ง export ไป network ทันที
app.get("/api/net-export", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  res.json({ enabled: !!store.netExportEnabled, path: store.netExportPath || "", last: store.netExportLast || "" });
});
app.post("/api/net-export", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const b = req.body || {};
  if (b.path !== undefined) store.netExportPath = (b.path || "").toString();
  if (b.enabled !== undefined) store.netExportEnabled = !!b.enabled;
  save();
  res.json({ ok: true, enabled: !!store.netExportEnabled, path: store.netExportPath || "" });
});
app.post("/api/net-export-now", async (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const now = new Date();
  const y = (req.body && +req.body.year) || now.getFullYear();
  const m = (req.body && req.body.month0 != null) ? +req.body.month0 : now.getMonth();
  const r = await autoExportToNetwork(y, m, true);
  res.json(r);
});

// API: ส่งเมลรอบนี้ทันที (ปุ่มทดสอบ/ส่งเอง)
app.post("/api/mail-send-now", async (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const r = await sendScheduledMailAll(true);
  res.json(r);});

// API: ส่งลิงก์ให้ Leader เข้ามา approve (ไม่แนบไฟล์)
app.post("/api/mail-send-link", async (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const r = await sendLinkMail(true, (req.body || {}).zone);
  res.json(r);});

async function sendRecordMail(rec) {
  const cfg = store.mail || {};
  if (!nodemailer || !cfg.enabled || !cfg.host || !cfg.user || !cfg.to) return;
  try {
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port || 587,
      secure: !!cfg.secure,
      auth: { user: cfg.user, pass: cfg.pass || "" },
    });
    const mname = (MACHINES.find((m) => m.code === rec.machine) || {}).name || rec.machine;
    const ng = (rec.items || []).filter((it) => it.result === "X").length;
    const subject = `[ตรวจเช็คเครื่อง] ${mname} ${rec.date}${ng ? ` - พบ NG ${ng} ข้อ` : " - ปกติ"}`;
    await transporter.sendMail({
      from: cfg.from || cfg.user,
      to: cfg.to,
      subject,
      html: buildMailHtml(rec),
    });
  } catch (e) {
    console.error("sendRecordMail failed:", e.message);
  }
}

// ---------- Mail settings API ----------
/* ⚠ ทั้ง GET/POST ต้องเป็นผู้ดูแลระบบ (25 ก.ย. 2026) — เดิมไม่มีด่านเลย ใครในวง LAN ก็อ่านผู้รับ/บัญชีผู้ส่ง
 *   และ POST ทับบัญชี SMTP + ผู้รับได้ทั้งก้อน · หน้าที่เรียกคือ /settings ซึ่งเป็นของผู้ดูแลอยู่แล้ว */
app.get("/api/mail-settings", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const m = store.mail || {};
  res.json({ enabled: !!m.enabled, host: m.host || "", port: m.port || 587, secure: !!m.secure,
             user: m.user || "", from: m.from || "", to: m.to || "", hasPass: !!m.pass,
             autoSend: !!m.autoSend, pmRemind: m.pmRemind !== false, weeklyAlert: m.weeklyAlert !== false, lastSent: m.lastSent || "",
             reportAttach: !!m.reportAttach, reportSave: !!m.reportSave,   // รายงานสรุป PDF (แนบเมล Approve / เก็บลง Network)
             supMonthly: m.supMonthly !== false,                           // เมลสรุปรายเดือนถึง Supervisor (วันที่ 1)
             // หัวหน้า/Supervisor ที่ใส่อีเมลแล้ว — หน้าตั้งค่าโชว์ว่าเมลรายอาทิตย์/รายเดือนไปถึงใครบ้าง
             staff: store.users.filter((u) => !u.guest && u.role === "leader" && u.email)
               .map((u) => ({ username: u.username, name: u.displayName || empName(u.username) || u.username,
                              email: u.email, supervisor: isSupervisor(u), zones: userZones(u) })),
             reportZones: reportZones(), reportBrowser: !!report.browserPath(),
             // ผู้รับแยกตามโซน — ส่งรายชื่อโซนไปด้วย หน้าเว็บจะได้วาดช่องกรอกครบทุกโซน
             zones: ZONES.map((z) => ({ code: z.code, name: z.name })),
             zoneTo: m.zoneTo || {}, supTo: m.supTo || "",
             // ผู้รับจริงหลังรวมค่าเริ่ม + อีเมลรายคนแล้ว — ตารางส่งเองโชว์ว่า "กดส่งแล้วไปถึงใคร"
             resolved: Object.fromEntries(ZONES.map((z) => [z.code, {
               leader: mailToLeaders(z.code).to || "", cc: mailToLeaders(z.code).cc || "", sup: mailToSup(z.code).to || "" }])) });
});
app.post("/api/mail-settings", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  const b = req.body || {};
  const m = store.mail || {};
  store.mail = {
    enabled: !!b.enabled,
    host: (b.host || "").toString(),
    port: parseInt(b.port, 10) || 587,
    secure: !!b.secure,
    user: (b.user || "").toString(),
    from: (b.from || "").toString(),
    to: (b.to || "").toString(),
    supTo: b.supTo === undefined ? (m.supTo || "") : String(b.supTo || "").trim(),   // ผู้รับเมลสรุปรายเดือน (ทุกพื้นที่)
    pass: (b.pass !== undefined && b.pass !== "") ? b.pass.toString() : (m.pass || ""),
    autoSend: !!b.autoSend,
    pmRemind: b.pmRemind === undefined ? (m.pmRemind !== false) : !!b.pmRemind,   // เตือน PM วันที่ 25
    weeklyAlert: b.weeklyAlert === undefined ? (m.weeklyAlert !== false) : !!b.weeklyAlert,   // สรุปวันจันทร์
    lastSent: m.lastSent || "",
    lastAutoKey: m.lastAutoKey || "",
    lastPmRemindKey: m.lastPmRemindKey || "",
    lastWeeklyKey: m.lastWeeklyKey || "",
    // รายงานสรุป Daily + PM (PDF) — ไม่ส่งมา = คงค่าเดิม (หน้าเก่าที่ยังไม่มีช่องนี้ต้องไม่ปิดสวิตช์ทิ้ง)
    reportAttach: b.reportAttach === undefined ? !!m.reportAttach : !!b.reportAttach,
    reportSave: b.reportSave === undefined ? !!m.reportSave : !!b.reportSave,
    lastReportKey: m.lastReportKey || "",
    supMonthly: b.supMonthly === undefined ? (m.supMonthly !== false) : !!b.supMonthly,
    lastSupKey: m.lastSupKey || "",
    // ผู้รับแยกตามโซน — เก็บเฉพาะโซนที่กรอกจริง โซนที่เว้นว่างใช้ที่อยู่กลาง
    zoneTo: (() => {
      const src = (b.zoneTo && typeof b.zoneTo === "object") ? b.zoneTo : (m.zoneTo || {});
      const out = {};
      ZONES.forEach((z) => {
        const v = src[z.code] || {};
        const to = (v.to || "").toString().trim(), cc = (v.cc || "").toString().trim(), sup = (v.sup || "").toString().trim();
        if (to || cc || sup) out[z.code] = { to, cc, ...(sup ? { sup } : {}) };   // sup = ผู้รับเมลสรุปรายเดือนของพื้นที่
      });
      return out;
    })(),
  };
  save();
  res.json({ ok: true });
});
/* ===================== ดูตัวอย่างเมล (ไม่ส่งจริง) =====================
 * GET /api/mail-preview?type=link|pm|weekly|spare|test&zone=CODE
 * วาดด้วยข้อมูลจริงของตอนนี้ แล้วคืน HTML ให้เปิดดูในแท็บใหม่ ไม่มีเมลออกไปหาใคร
 * ปุ่มรูปตาในตาราง "ส่งเองตอนนี้" (หน้าตั้งค่าเมล) เป็นตัวเปิดหน้านี้ */
app.get("/api/mail-preview", async (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).send("เฉพาะผู้ดูแลระบบ");
  const type = String(req.query.type || "link");
  const zq = String(req.query.zone || "").trim();
  const zone = zq && zq !== "ALL" && zoneByCode(zq) ? zq : null;
  const zones = zone ? [zone] : ZONES.map((z) => z.code);
  const base = lanURLs()[0] || `http://localhost:${PORT}`;
  const wrap = (html, note) => `<!doctype html><html lang="th"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <base href="${base}/">
    <title>ตัวอย่างเมล — ${escHtml(type)}</title></head>
    <body style="margin:0;padding:24px;background:#eef2f7">
      <div style="max-width:900px;margin:0 auto 14px;font:13px/1.7 'Segoe UI',Tahoma,sans-serif;color:#475569;
                  background:#fff;border:1px solid #cbd5e1;border-left:4px solid #2563eb;border-radius:8px;padding:12px 16px">
        <b style="color:#1e3a8a">ตัวอย่างเมล — ยังไม่ได้ส่งออกไปหาใคร</b><br>${note}
      </div>${html}</body></html>`;
  const who = (z) => {
    const zz = z || DEFAULT_ZONE;
    const m = type === "sup" ? mailToSup(zz) : ["link", "pm", "weekly"].includes(type) ? mailToLeaders(zz) : mailTo(zz);
    return `ถ้าส่งจริงจะไปที่ <b>${escHtml(m.to || "— ยังไม่ได้ตั้งผู้รับ —")}</b>${m.cc ? " · cc " + escHtml(m.cc) : ""}`;
  };
  try {
    if (type === "link") {
      const now = new Date(), firstHalf = now.getDate() <= 15;
      const periodLabel = firstHalf ? `รอบ 15 วันแรก (1-15 ${TH_MONTHS[now.getMonth()]} ${now.getFullYear() + 543})`
                                    : `รอบครึ่งเดือนหลัง (16-สิ้นเดือน ${TH_MONTHS[now.getMonth()]} ${now.getFullYear() + 543})`;
      return res.send(wrap(linkMailBody(periodLabel, zoneLinks(zones, base + "/automation?view=records", "เปิดระบบเพื่อตรวจสอบ / Approve"), zones), who(zone)));
    }
    if (type === "sup") {
      const zs = zones.filter((z) => reportZones().includes(z));
      if (!zs.length) return res.send(wrap(`<p style="font:15px 'Segoe UI',Tahoma">พื้นที่นี้ไม่มีเครื่อง Daily จึงไม่มีเมลให้ดู</p>`, who(zone)));
      const list = zs.map((z) => reportDataOf(z, prevMonthStr()));
      return res.send(wrap(supMonthlyBody(list, zoneLinks(zs, base + "/automation?view=dashboard", "เปิด Dashboard"), zs, zs.length), who(zone)));
    }
    if (type === "pm") {
      const now = new Date(), year = now.getFullYear(), month = now.getMonth() + 1;
      const all = pmMonthStatus(year, month);
      const list = zone ? all.filter((x) => zoneOfMachine(x.code) === zone) : all;
      if (!list.length) return res.send(wrap(`<p style="font:15px 'Segoe UI',Tahoma">พื้นที่นี้ยังไม่มีใบ PM จึงไม่มีเมลให้ดู</p>`, who(zone)));
      return res.send(wrap(pmMailBody(year, month, list, zoneLinks(zones, base + "/automation?view=pm", "เปิดหน้า PM"), zones), who(zone)));
    }
    if (type === "weekly") {
      const d = weeklyAlertData(zone || null);
      return res.send(wrap(weeklyAlertBody(d, zoneLinks(zones, base + "/spare", "เปิดระบบ Spare Part"), zones), who(zone)));
    }
    if (type === "spare") {
      // ใช้อะไหล่ที่เหลือน้อยสุด 3 ชิ้นของพื้นที่นั้นเป็นตัวอย่าง
      const z = zone || DEFAULT_ZONE;
      const sample = (spareApi.getSpare().parts || [])
        .filter((x) => (x.zone || DEFAULT_ZONE) === z)
        .sort((a, b) => (a.qty || 0) - (b.qty || 0)).slice(0, 3)
        .map((x) => ({ zone: z, item: x.item, name: x.name, qty: Math.max(1, partMin(x) - x.qty), priority: "ปกติ", line: "Automation1" }));
      if (!sample.length) return res.send(wrap(`<p style="font:15px 'Segoe UI',Tahoma">พื้นที่นี้ยังไม่มีอะไหล่ จึงไม่มีเมลให้ดู</p>`, who(zone)));
      const built = spareApi.buildSpareOrderMail(sample, true);
      const m = spareApi.spareMailTo(z);
      return res.send(wrap(built.html, `ถ้าส่งจริงจะไปที่ <b>${escHtml(m.to || "— ยังไม่ได้ตั้งผู้รับ —")}</b>${m.cc ? " · cc " + escHtml(m.cc) : ""}`));
    }
    // test
    const m = mailTo(zone || DEFAULT_ZONE);
    return res.send(wrap(mailShell({
      icon: "✅", title: "ทดสอบส่งอีเมล — สำเร็จ",
      sub: new Date().toLocaleString("th-TH", { dateStyle: "long", timeStyle: "short" }),
      zones: zone ? [zone] : [],
      body: `<p style="margin:0;font-size:15px">ระบบส่งอีเมลได้ปกติ ✓</p>
        <p style="margin:12px 0 0;color:#475569">ถ้าเห็นฉบับนี้ แปลว่าการตั้งค่าผู้ส่งกับผู้รับถูกต้องแล้ว
          เมลแจ้งเตือนจริงจะส่งมาที่กล่องเดียวกันนี้</p>`,
      note: "อีเมลฉบับนี้ส่งจากปุ่มทดสอบในหน้าตั้งค่า ไม่ใช่เมลแจ้งเตือนตามรอบ",
    }), who(zone)));
  } catch (e) {
    res.status(500).send("preview error: " + (e.message || e));
  }
});

app.post("/api/mail-test", async (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
  if (!nodemailer) return res.json({ ok: false, error: "ไม่มี nodemailer" });
  const cfg = store.mail || {};
  if (!cfg.host || !cfg.user) return res.json({ ok: false, error: "ยังตั้งค่าไม่ครบ" });
  // กดทดสอบจากแถวพื้นที่ไหน ก็ส่งไปผู้รับของพื้นที่นั้น — จะได้รู้ว่าตั้งที่อยู่ถูกตัวจริงไหม
  const zone = ((req.body || {}).zone || "").trim();
  const who = zone && zone !== "ALL" ? mailTo(zone) : { to: (cfg.to || "").trim(), cc: undefined };
  if (!who.to) return res.json({ ok: false, error: "ยังไม่ได้ตั้งอีเมลผู้รับ" });
  const label = zone && zone !== "ALL" ? zone : "ทุกพื้นที่";
  try {
    const t = nodemailer.createTransport({ host: cfg.host, port: cfg.port || 587, secure: !!cfg.secure, auth: { user: cfg.user, pass: cfg.pass || "" } });
    await t.sendMail({ from: cfg.from || cfg.user, to: who.to, cc: who.cc,
      subject: `[ทดสอบ] อีเมลแจ้งเตือน — ${label}`,
      html: mailShell({
        icon: "✅", title: "ทดสอบส่งอีเมล — สำเร็จ",
        sub: new Date().toLocaleString("th-TH", { dateStyle: "long", timeStyle: "short" }),
        zones: zone && zone !== "ALL" ? [zone] : [],
        body: `<p style="margin:0;font-size:15px">ระบบส่งอีเมลได้ปกติ ✓</p>
          <p style="margin:12px 0 0;color:#475569">ถ้าเห็นฉบับนี้ แปลว่าการตั้งค่าผู้ส่งกับผู้รับถูกต้องแล้ว
            เมลแจ้งเตือนจริงจะส่งมาที่กล่องเดียวกันนี้</p>
          ${mailTable(mailTh("รายการ") + mailTh("ค่า"),
            mailTd("ผู้รับของ") + mailTd(`<b>${escHtml(label)}</b>`) + "</tr><tr>" +
            mailTd("ส่งหา") + mailTd(escHtml(who.to)) +
            (who.cc ? "</tr><tr>" + mailTd("cc") + mailTd(escHtml(who.cc)) : ""))}`,
        note: "อีเมลฉบับนี้ส่งจากปุ่มทดสอบในหน้าตั้งค่า ไม่ใช่เมลแจ้งเตือนตามรอบ",
      }) });
    res.json({ ok: true, to: who.to, cc: who.cc || "", zone: label });
  } catch (e) { res.json({ ok: false, error: e.message }); }
});

app.post("/api/records", (req, res) => {
  const _u = reqUser(req);
  if (!canEdit(_u)) return res.status(403).json({ error: "ไม่มีสิทธิ์บันทึกข้อมูล — ต้องเข้าสู่ระบบเป็นสมาชิกก่อน" });
  const { machine, date, items, note, user_name, user_ip, passcode } = req.body || {};
  if (noteTooLong(note)) return res.status(400).json({ error: NOTE_ERR });
  if (!machine || !date) return res.status(400).json({ error: "machine and date required" });
  // รหัสเครื่องต้องมีอยู่จริง ไม่งั้นได้ "ใบผี" ที่บันทึกผ่านแต่ไม่โผล่ในหน้าไหนเลย
  if (!machineKnown(machine)) return res.status(400).json({ error: 'ไม่มีเครื่องรหัส "' + machine + '" ในระบบ' });
  /* ใบเปล่า (items: []) เคยบันทึกผ่าน แล้วแดชบอร์ดขึ้นเขียวว่า "วันนี้ตรวจแล้ว" ทั้งที่ในใบไม่มีอะไรเลย
   * เช็คเฉพาะเครื่องที่มีใบเช็คในระบบแล้ว — เครื่องที่ยังไม่ได้ใส่ CHECKLISTS ยังบันทึกได้เหมือนเดิม */
  if ((!Array.isArray(items) || !items.length) && (CHECKLISTS[machine] || []).length)
    return res.status(400).json({ error: "ใบเช็คยังไม่มีข้อมูลสักข้อ — กรอกอย่างน้อย 1 ข้อก่อนบันทึก" });
  // สมาชิกบันทึกได้เฉพาะพื้นที่ของตัวเอง (หัวหน้า/ผู้ดูแลทำได้ทุกพื้นที่)
  const _mz = zoneOfMachine(machine);
  if (!canEditZone(_u, _mz)) return res.status(403).json({ error: zoneDenyMsg(_u, _mz), wrongZone: true });
  // บอกเรื่องวันที่ก่อนถามรหัสเครื่อง จะได้ไม่ต้องกรอกรหัสเสียเที่ยว
  const _futErr = futureDateProblem(_u, date);
  if (_futErr) return res.status(400).json({ error: _futErr, futureDate: true });
  // ตรวจรหัสเครื่อง (ถ้าเครื่องนี้ตั้งรหัสไว้) — ผู้ดูแลระบบ (admin) ไม่ต้องกรอกรหัส
  if (!isAdmin(reqUser(req)) && !passcodeOK(machine, passcode)) {
    return res.status(403).json({ error: "รหัสเครื่องไม่ถูกต้อง", needPasscode: true });
  }
  /* กันใบซ้ำ — เครื่องเดียวกัน วันเดียวกัน มีใบอยู่แล้ว
   * หน้าเว็บมีการเตือนอยู่แล้ว แต่มันดูจากข้อมูลที่โหลดไว้ตอนเปิดหน้า ถ้า 2 คนเปิดใบเดียวกัน
   * พร้อมกันตอนที่ยังไม่มีใครบันทึก ต่างคนต่างไม่เห็นของอีกคน แล้วก็ได้ใบซ้ำ 2 ใบของวันเดียว
   * (ตอน Export ลงช่อง .xls ช่องเดียวกันจะแย่งกัน) — ตัวจริงต้องกันที่นี่
   * ⚠ 9 ก.ย. 2026 หน้าเว็บ **ไม่ส่ง allowDup มาแล้ว** — เจอใบซ้ำเมื่อไรจะถามผู้ใช้แล้ว
   *   เปลี่ยนไปยิง PUT ทับใบเดิมแทน (หน้างานสั่ง: "ไม่ต้องไปนั่งลบของเก่าทิ้ง")
   *   ธง allowDup ยังเก็บไว้เป็นทางออกฉุกเฉินถ้าวันหลังต้องยอมให้มีใบซ้ำจริง ๆ */
  if (String((req.body || {}).allowDup || "") !== "1") {
    warmRange(date, date);   // ใบเก่ากว่าช่วงร้อน — ต้องเห็นก่อนตัดสินว่าซ้ำ (ดู "ใบ Daily ช่วงร้อน")
    const dupe = store.records.find((r) => r.machine === machine && r.date === date && !r.setupFill);   // ใบที่เติมจาก Setup ไม่นับว่าซ้ำ ช่างกรอกใบจริงทับได้
    if (dupe) return res.status(409).json({
      duplicate: true, id: dupe.id,
      error: `มีใบของเครื่องนี้วันที่ ${date} อยู่แล้ว` + (dupe.operator ? ` (บันทึกโดย ${dupe.operator})` : "") +
             " — โหลดหน้าใหม่แล้วกดแก้ใบเดิมแทน",
    });
  }
  /* ข้อที่กรอกค่าต้องมีรูป (ยกเว้นข้อลม) — ผู้ดูแลระบบข้ามได้
   * ต้องเช็คจาก items ที่ผ่าน cleanRecordItems แล้ว เพราะรูปเพิ่งถูกเขียนเป็นไฟล์ตรงนั้น */
  const _cleanItems = linkProbeCounter(machine, cleanRecordItems(items));
  /* ข้อระบุตัวตน Jig/Fixture ต้องกรอก — ใบใหม่
   * ไม่ยกเว้น admin (พิมพ์ "-" ก็ผ่าน) กติกาเดียวกับหน้าเว็บ ดู textEntryMissing() */
  {
    const _nt = textEntryMissing(machine, _cleanItems);
    if (_nt.length) return res.status(400).json({
      needText: _nt,
      error: "ข้อที่บอกว่าใช้ Jig / Fixture ตัวไหน ต้องกรอกทุกครั้ง (ไม่ได้ใช้ให้ใส่ \"-\") — ยังว่าง: ข้อ "
        + _nt.join(", "),
    });
  }
  /* ข้อ O/X + กรอกค่า (SIS Probe pin) ต้องมีทั้งสองอย่าง — 25 ก.ย. 2026 · ผู้ดูแลระบบข้ามได้ (กติกาเดียวกับด่านรูป) */
  if (!isAdmin(_u)) {
    const _nd = dualMissing(machine, _cleanItems);
    if (_nd.length) return res.status(400).json({
      needBoth: _nd,
      error: "ข้อ Probe pin ต้องติ๊ก O/X และกรอกจำนวนครั้งที่ใช้ด้วย — ยังไม่ครบ: ข้อ " + _nd.join(", "),
    });
  }
  if (!isAdmin(_u)) {
    const _need = [...new Set([...valueShotMissing(machine, _cleanItems), ...forcedShotMissing(machine, _cleanItems)])];
    if (_need.length) return res.status(400).json({
      needShot: _need,
      error: "ข้อที่กรอกค่า / ข้อที่ตั้งให้บังคับรูป ต้องแนบรูปด้วย — ยังไม่มีรูป: ข้อ " + _need.join(", ")
        + " (ถ้าหน้าจอไม่มีปุ่มถ่ายรูป ให้กดแถบ \"โหลดหน้าใหม่\" ก่อน)",
    });
  }
  /* ติ๊ก "แก้เสร็จแล้ว" แล้วต้องมีรูปหลังแก้ไข — กติกาเดียวกับใบ fixture (7 ก.ย. 2026) */
  if (!isAdmin(_u)) {
    const _na = afterShotMissing(_cleanItems);
    if (_na.length) return res.status(400).json({
      needAfterShot: _na,
      error: "ข้อที่ติ๊ก \"แก้เสร็จแล้ว\" ต้องแนบรูปหลังแก้ไขด้วย — ยังไม่มีรูป: ข้อ " + _na.join(", "),
    });
  }
  const who = (user_name || "").toString().slice(0, 40) || "ไม่ระบุชื่อ";
  const now = new Date().toISOString();
  const rec = {
    id: ++store.seq, machine, date,
    items: _cleanItems,                  // เขียนรูปลง check_images/ ไปแล้วตอนเช็คด่านรูปข้างบน
                                         // ⚠ ห้ามเรียก cleanRecordItems ซ้ำ — มันเขียนไฟล์จริง เรียก 2 ครั้ง = รูปซ้ำ 2 ชุด
    note: (note || "").toString(),
    operator: who, created_by: who, created_by_ip: (user_ip || "-").toString().slice(0, 40),
    created_at: now, updated_by: who, updated_by_ip: (user_ip || "-").toString().slice(0, 40), updated_at: now,
    created_user: _u.username,          // บัญชีจริงที่บันทึก (server ใส่เอง) — ใช้เช็คสิทธิ์ลบ ดู ownsRecord()
    approved_by: "", approved_at: "",   // หัวหน้า (Leader) กด Approve ทีหลัง
  };
  stampNoteAlert(rec, "", who);          // มีบันทึกเพิ่มเติม -> ขึ้นแจ้งเตือนหัวหน้า
  // ใบจริงมาแล้ว ใบที่เติมจาก Setup ของวันเดียวกันหมดหน้าที่ (รูปของมันเป็นไฟล์สำเนา ลบได้)
  store.records.filter((r) => r.machine === machine && r.date === date && r.setupFill).forEach((r) => dropImages(CHECK_IMG_DIR, imagesOfItems(r.items)));
  const _hadFill = store.records.some((r) => r.machine === machine && r.date === date && r.setupFill);
  if (_hadFill) store.records = store.records.filter((r) => !(r.machine === machine && r.date === date && r.setupFill));
  store.records.push(rec);
  if (_hadFill) save(); else save(rec.id);
  broadcast();      // บอก id ไปด้วย จะได้ไม่ต้องไล่แปลงทั้งตาราง
  // หมายเหตุ: ไม่ส่งเมลทุกครั้งที่บันทึกแล้ว — ใช้ส่งรวมตามรอบแทน (sendScheduledMail)
  res.json({ id: rec.id });
});

// ก๊อปข้อมูลตรวจเช็คทั้งวัน (ทุกเครื่อง) จากวันต้นทาง -> วันปลายทาง — เฉพาะ admin
app.post("/api/records/copy-day", (req, res) => {
  if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบเท่านั้น" });
  const { fromDate, toDate, overwrite } = req.body || {};
  if (!fromDate || !toDate) return res.status(400).json({ error: "ระบุวันต้นทางและวันปลายทาง" });
  if (fromDate === toDate) return res.status(400).json({ error: "วันต้นทางและปลายทางต้องต่างกัน" });
  /* ก๊อปเฉพาะพื้นที่ที่หน้าเว็บกำลังดูอยู่ — ไม่งั้นกดจากพื้นที่หนึ่งแล้วลากข้อมูล
   * ของพื้นที่อื่นไปด้วยทั้งวัน (หน้าเว็บส่ง zone มาให้ ถ้าไม่ส่ง = ทุกพื้นที่เหมือนเดิม) */
  const zoneArg = String((req.body && req.body.zone) || "ALL").trim().toUpperCase();
  const inCopyZone = (mc) => zoneArg === "ALL" || zoneOfMachine(mc) === zoneArg;
  warmRange(String(fromDate), String(fromDate)); warmRange(String(toDate), String(toDate));   // ใบเก่ากว่าช่วงร้อน
  const src = store.records.filter((r) => r.date === fromDate && inCopyZone(r.machine) && !HIDDEN_MACHINES.has(r.machine));
  if (!src.length) return res.status(400).json({ error: `ไม่พบข้อมูลของวันที่ ${fromDate}` });
  const u = reqUser(req);
  const who = (pubUser(u) && pubUser(u).displayName) || u.username || "admin";
  const now = new Date().toISOString();
  let copied = 0, skipped = 0, replaced = 0;
  src.forEach((s) => {
    const existIdx = store.records.findIndex((r) => r.date === toDate && r.machine === s.machine);
    if (existIdx >= 0) {
      if (!overwrite) { skipped++; return; }
      const old = store.records[existIdx];
      dropImages(CHECK_IMG_DIR, imagesOfItems(old.items));   // ของเดิมถูกทับ รูปของมันก็ไม่มีใครใช้
      store.records[existIdx] = {
        ...old,
        items: copyItems(s.items),
        note: s.note || "",
        updated_by: who + " (ก๊อปจาก " + fromDate + ")", updated_at: now,
        approved_by: "", approved_at: "",
      };
      replaced++;
    } else {
      store.records.push({
        id: ++store.seq, machine: s.machine, date: toDate,
        items: copyItems(s.items),
        note: s.note || "",
        operator: who, created_by: who + " (ก๊อปจาก " + fromDate + ")", created_by_ip: "-",
        created_at: now, updated_by: who, updated_by_ip: "-", updated_at: now,
        approved_by: "", approved_at: "",
      });
      copied++;
    }
  });
  save(); broadcast();
  res.json({ ok: true, copied, replaced, skipped, total: src.length });
});

// หัวหน้า (Leader) กด Approve รายการตรวจเช็ค — ชื่อผู้ approve = ชื่อที่ Login
// เตรียมเผื่อระบบ Login อนาคต: ถ้ามี store.leaders (รายชื่อ ID ที่เป็น Leader) จะเช็คสิทธิ์
app.post("/api/records/:id/approve", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะ Leader หรือผู้ดูแลระบบเท่านั้นที่ Approve ได้" });
  const id = +req.params.id;
  warmId(id);   // ใบเก่ากว่าช่วงร้อน — ดึงเข้าแรมก่อน
  const rec = store.records.find((r) => r.id === id);
  if (!rec) return res.status(404).json({ error: "ไม่พบรายการ" });
  if (!canApproveZone(u, zoneOfMachine(rec.machine))) return approveDeny(res, u, zoneOfMachine(rec.machine));
  if (req.body && req.body.unapprove) clearApprove(rec);
  else stampApprove(rec, u);
  save(); broadcast();
  res.json({ ok: true, approved_by: rec.approved_by, approved_at: rec.approved_at });
});

/* ---------- บันทึกเพิ่มเติมที่รอหัวหน้าอ่าน (14 ก.ย. 2026) ----------
 * ⚠ ถามจาก store ตรง ๆ ไม่ใช่ให้หน้าเว็บกรองจาก allRecords — หน้าเว็บโหลดไว้แค่บางช่วงวัน
 *   (ดู rangesNeeded) ใบเก่ากว่านั้นที่ยังไม่มีคนอ่านจะหลุดไปเงียบ ๆ
 * ⚠ กรองพื้นที่ + เครื่องที่ซ่อน เหมือนทุกรายการ ไม่งั้นหัวหน้าเห็นของพื้นที่อื่นปนมา */
app.get("/api/records/note-alerts", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
  const zone = String(req.query.zone || "ALL").toUpperCase();
  const rows = store.records
    .filter((r) => r.noteAlert && !r.noteAlert.seenAt && String(r.note || "").trim())
    .filter((r) => !HIDDEN_MACHINES.has(r.machine) && (zone === "ALL" || zoneOfMachine(r.machine) === zone))
    .sort((a, b) => String(b.noteAlert.at).localeCompare(String(a.noteAlert.at)))
    .slice(0, 200)
    .map((r) => ({ id: r.id, machine: r.machine, date: r.date, note: r.note,
                   by: r.noteAlert.by || r.updated_by || r.operator || "", at: r.noteAlert.at }));
  res.json(rows);
});
/* หัวหน้ากดรับทราบ — ส่ง id เดียว หรือ ids:[...] (ปุ่มรับทราบทั้งหมด) */
app.post("/api/records/note-seen", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
  const b = req.body || {};
  const ids = (Array.isArray(b.ids) ? b.ids : [b.id]).map((x) => +x).filter(Boolean);
  const who = String(b.leader_name || (pubUser(u) && pubUser(u).displayName) || u.username || "").slice(0, 40);
  const now = new Date().toISOString();
  const done = [];
  store.records.forEach((r) => {
    if (!ids.includes(r.id) || !r.noteAlert || r.noteAlert.seenAt) return;
    r.noteAlert.seenAt = now; r.noteAlert.seenBy = who; done.push(r.id);
  });
  if (done.length) { save(done); broadcast(); }
  res.json({ ok: true, seen: done.length });
});

/* ---------- วันที่ไม่ได้เช็ค: หัวหน้ากด Approve = ใบ "-" ทุกข้อ + อนุมัติ (25 ก.ย. 2026) ----------
 * หัวหน้าขอ: *"วันที่ไม่ได้เช็ค ... ถ้ากด approve ก็ให้ - ทุกช่องของวันนั้นไปเลย ของทุกอันที่ให้หัวหน้าเช็ค"*
 * "-" ในใบจริง = ไม่ได้ใช้งาน · ใบนี้ช่องผู้ตรวจเป็น "-" (ไม่มีใครตรวจจริง) ช่องอนุมัติเป็นชื่อหัวหน้า
 * `dashFill` = ใบที่ระบบสร้างให้ ไม่ใช่ช่างกรอก — ช่างมากรอกใบจริงวันนั้นทีหลังได้ (หน้าเว็บถามแล้วเขียนทับใบเดิม)
 * ⚠ ไม่ต้องผ่านด่านรูป/ด่านข้อกรอกค่า — ไม่มีข้อไหนถูกเช็ค ทุกข้อเป็น "-" */
function dashItemsOf(machine) {
  const out = [];
  (CHECKLISTS[machine] || []).forEach((it) => {
    const subs = Array.isArray(it.subs) ? it.subs : [];
    if (subs.length) subs.forEach((sb) => out.push({ no: sb.no, item: String(sb.label || sb.item || "").slice(0, 200), result: "-", value: "" }));
    else out.push({ no: it.no, item: String(it.item || "").slice(0, 200), result: "-", value: "" });
  });
  return out;
}
function makeDashRecord(machine, date, who, now, sup) {
  return {
    id: ++store.seq, machine, date, items: dashItemsOf(machine), note: "",
    operator: "-", created_by: who, created_by_ip: "-", created_at: now,
    updated_by: who, updated_by_ip: "-", updated_at: now,
    approved_by: who, approved_at: now, dashFill: { by: who, at: now },
  };
}
// ปุ่ม Approve ที่คอลัมน์ "ไม่ได้เช็ค" ของตารางรายเครื่อง — วันเดียว เครื่องเดียว
app.post("/api/records/fill-dash", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะ Leader หรือผู้ดูแลระบบเท่านั้นที่ Approve ได้" });
  const machine = String((req.body || {}).machine || "");
  const date = String((req.body || {}).date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: "วันที่ไม่ถูกต้อง" });
  if (!machineKnown(machine) || !(CHECKLISTS[machine] || []).length) return res.status(400).json({ error: "ไม่พบเครื่องนี้" });
  if (!canApproveZone(u, zoneOfMachine(machine))) return approveDeny(res, u, zoneOfMachine(machine));
  const d = new Date();
  const todayYmd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (date > todayYmd) return res.status(400).json({ error: "วันที่ยังมาไม่ถึง" });
  warmRange(date, date);   // ใบเก่ากว่าช่วงร้อน — ต้องเห็นก่อนตัดสินว่ามีใบแล้ว
  if (store.records.some((r) => r.machine === machine && r.date === date))
    return res.status(409).json({ error: "วันนั้นมีใบของเครื่องนี้อยู่แล้ว — โหลดหน้าใหม่" });
  const rec = makeDashRecord(machine, date, signName(u), new Date().toISOString(), isSupervisor(u));
  store.records.push(rec);
  save(rec.id); broadcast();
  res.json({ ok: true, id: rec.id });
});

// อนุมัติทั้งหมดในเดือน/ปีที่เลือก (เฉพาะ Leader/Admin)
// preview=true -> แค่ตรวจสอบ ไม่อนุมัติจริง (ให้ผู้ใช้ดูก่อนตัดสินใจ)
/* ---- Supervisor รับรองรายเดือน ----
 * GET  ?zone=&year=&month=  → { signs: { เครื่อง: {by, at} } } ของเครื่องในพื้นที่นั้น (ทุกคนที่ล็อกอินดูได้)
 * POST { zone, year, month, machine? (ไม่ส่ง/ALL = ทุกเครื่องในพื้นที่ที่มีใบเดือนนั้น), undo?, preview? } */
app.get("/api/records/sup-sign", (req, res) => {
  const zone = String(req.query.zone || "ALL"), year = +req.query.year, month = +req.query.month;
  if (!year || !month) return res.json({ signs: {} });
  const signs = {};
  MACHINES.forEach((m) => {
    if (zone !== "ALL" && m.zone !== zone) return;
    const sg = (store.supSign || {})[supSignKey(m.code, year, month)];
    if (sg) signs[m.code] = { by: sg.by, at: sg.at };
  });
  res.json({ signs });
});
app.post("/api/records/sup-sign", (req, res) => {
  const u = reqUser(req);
  if (!canSupSign(u)) return res.status(403).json({ error: "รับรองรายเดือนได้เฉพาะ Supervisor / ผู้ดูแลระบบ" });
  const b = req.body || {};
  const year = +b.year, month = +b.month, zone = String(b.zone || "ALL"), mc = String(b.machine || "ALL"), undo = !!b.undo;
  if (!year || !(month >= 1 && month <= 12)) return res.status(400).json({ error: "เลือกเดือนก่อน" });
  const now = new Date();
  if (year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth() + 1))
    return res.status(400).json({ error: "ยังไม่ถึงเดือนนั้น" });
  const pre = `${year}-${String(month).padStart(2, "0")}`;
  const byMc = {};
  recsOfMonth(year, month - 1).forEach((r) => { if (String(r.date || "").startsWith(pre)) (byMc[r.machine] = byMc[r.machine] || []).push(r); });   // รวมใบเก่าใน DB
  const targets = MACHINES.filter((m) => !m.hidden && (mc === "ALL" ? (zone === "ALL" || m.zone === zone) : m.code === mc)
    && (byMc[m.code] || []).length && canApproveZone(u, m.zone));
  if (mc !== "ALL" && !targets.length) {
    const m = MACHINES.find((x) => x.code === mc);
    if (m && !canApproveZone(u, m.zone)) return approveDeny(res, u, m.zone);
    return res.status(400).json({ error: "เครื่องนี้ยังไม่มีใบในเดือนนั้น" });
  }
  const list = targets.map((m) => {
    const rs = byMc[m.code];
    const days = new Set(rs.map((r) => r.date));
    const waitLeader = [...days].filter((d) => !rs.some((r) => r.date === d && r.approved_by)).length;
    const sg = (store.supSign || {})[supSignKey(m.code, year, month)];
    return { machine: m.code, name: m.name, days: days.size, waitLeader, signedBy: sg ? sg.by : "" };
  });
  if (b.preview) return res.json({ ok: true, preview: true, list });
  store.supSign = store.supSign || {};
  const who = signName(u), at = now.toISOString();
  let n = 0;
  targets.forEach((m) => {
    const k = supSignKey(m.code, year, month);
    if (undo) { if (store.supSign[k]) { delete store.supSign[k]; n++; } }
    else if (!store.supSign[k] || store.supSign[k].by !== who) { store.supSign[k] = { by: who, at }; n++; }
  });
  if (n) { save([]); broadcast(); }
  console.log(`[sup-sign] ${u.username} ${undo ? "ยกเลิกรับรอง" : "รับรอง"} ${pre} ${n} เครื่อง (${mc === "ALL" ? zone : mc})`);
  res.json({ ok: true, changed: n });
});
/* ===== ใบตรวจเช็ค PROBE PIN กะดึก (25 พ.ย. 2026) =====
 * หน้างาน: "กะดึก check daily อ่ะ อยากให้มีเช็คด้วยแต่เป็นแค่ PROBE PIN จากการสแกนไปที่เครื่อง เอาทุก ZONE ยกเว้น AUTOMATION
 *   และอันที่ไม่มีเช็ค PROBE PIN แล้วก็เอาไปใส่ใน APPROVE หัวหน้าจะได้ดูกะเช้าดึกแล้วเช็ค"
 * - ใบกะดึก = ข้อ P (F-EN-004) ของเครื่องนั้นอย่างเดียว · ใบละเครื่องต่อวันกะ (วันกะตัด 07:00 — สแกนตี 2 = ใบของวันก่อน)
 * - เก็บแยกตาราง probe_night ใน data.db — ไม่ปนใบ Daily (ไม่นับใบซ้ำ · Dashboard / Export ใบ Daily ไม่เห็น)
 * - เครื่องที่ใช้ได้ = มีข้อ P ในรายการ Daily (ใบ Probe PIN เปิดอยู่) และไม่ใช่พื้นที่ AUTOMATION (nightProbeOK)
 * - ด่านเดียวกับใบ Daily: รหัสเครื่อง (QR) · สิทธิ์พื้นที่ · ข้อ Jig ต้องกรอก · ข้อกรอกค่า/ข้อบังคับรูป ต้องมีรูป · วันล่วงหน้าไม่ได้
 * - หัวหน้า Approve ในตารางรายเครื่อง (ตาราง "กะดึก" ใต้ตารางกะเช้า) + Approve ทั้งเดือน/Approve All รวมใบกะดึกด้วย
 * - ยังไม่ Export ลงชีต "-C" ของใบ F-EN-004 (ฟอร์มเปล่าของกะ C ยังไม่ได้แยก) · docs/all-machine.md */
const NIGHT_ZONES_OFF = ["AUTOMATION"];
function nightProbeOK(code) {
  const m = MACHINES.find((x) => x.code === code);
  return !!m && !m.hidden && !NIGHT_ZONES_OFF.includes(m.zone) && (CHECKLISTS[code] || []).some((it) => probeForm.isProbeNo(it.no));
}
if (USE_SQLITE && db) {
  db.exec(`CREATE TABLE IF NOT EXISTS probe_night (
    id INTEGER PRIMARY KEY AUTOINCREMENT, machine TEXT NOT NULL, day TEXT NOT NULL, items TEXT DEFAULT '[]', note TEXT DEFAULT '',
    operator TEXT DEFAULT '', created_user TEXT DEFAULT '', created_at TEXT DEFAULT '', updated_by TEXT DEFAULT '', updated_at TEXT DEFAULT '',
    approved_by TEXT DEFAULT '', approved_at TEXT DEFAULT '')`);
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_probe_night_mc_day ON probe_night(machine, day)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_probe_night_day ON probe_night(day)");
}
const nightRow = (r) => (r ? { ...r, items: (() => { try { return JSON.parse(r.items || "[]"); } catch { return []; } })() } : null);
const nightOne = (id) => nightRow(db.prepare("SELECT * FROM probe_night WHERE id=?").get(+id));
// ใบกะดึกของเครื่อง/พื้นที่ในช่วงวัน — ?machine= หรือ ?zone= · from/to = YYYY-MM-DD (ไม่ส่ง = เดือนนี้)
app.get("/api/probe-night", (req, res) => {
  if (!USE_SQLITE || !db) return res.json([]);
  const isD = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
  const t = todayYmd();
  const from = isD(req.query.from) ? req.query.from : t.slice(0, 8) + "01", to = isD(req.query.to) ? req.query.to : t;
  const mc = String(req.query.machine || ""), zone = String(req.query.zone || "");
  let rows = db.prepare("SELECT * FROM probe_night WHERE day BETWEEN ? AND ? ORDER BY day").all(from, to);
  if (mc) rows = rows.filter((r) => r.machine === mc);
  else if (zone && zone !== "ALL") rows = rows.filter((r) => zoneOfMachine(r.machine) === zone);
  res.json(rows.map(nightRow));
});
// บันทึก (ใบใหม่ หรือแก้ใบเดิมของเครื่อง+วันกะเดียวกัน) — body เหมือนใบ Daily: { machine, day, items, note, user_name, passcode, baseUpdatedAt }
app.post("/api/probe-night", (req, res) => {
  if (!USE_SQLITE || !db) return res.status(500).json({ error: "ต้องใช้ SQLite" });
  const u = reqUser(req), b = req.body || {};
  if (!canEdit(u)) return res.status(403).json({ error: "ไม่มีสิทธิ์บันทึกข้อมูล — ต้องเข้าสู่ระบบเป็นสมาชิกก่อน" });
  const machine = String(b.machine || ""), day = String(b.day || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return res.status(400).json({ error: "วันที่ไม่ถูกต้อง" });
  if (!nightProbeOK(machine)) return res.status(400).json({ error: "เครื่องนี้ไม่มีใบ Probe PIN กะดึก (ไม่มีใบ Probe PIN หรืออยู่พื้นที่ AUTOMATION)" });
  const mz = zoneOfMachine(machine);
  if (!canEditZone(u, mz)) return res.status(403).json({ error: zoneDenyMsg(u, mz), wrongZone: true });
  const fut = futureDateProblem(u, day);
  if (fut) return res.status(400).json({ error: fut, futureDate: true });
  if (!isAdmin(u) && !passcodeOK(machine, b.passcode)) return res.status(403).json({ error: "รหัสเครื่องไม่ถูกต้อง", needPasscode: true });
  if (noteTooLong(b.note)) return res.status(400).json({ error: NOTE_ERR });
  const raw = (Array.isArray(b.items) ? b.items : []).filter((it) => it && probeForm.isProbeNo(it.no));
  if (!raw.length) return res.status(400).json({ error: "ใบกะดึกยังไม่มีข้อมูลสักข้อ — กรอกอย่างน้อย 1 ข้อก่อนบันทึก" });
  const old = nightRow(db.prepare("SELECT * FROM probe_night WHERE machine=? AND day=?").get(machine, day));
  if (old && b.baseUpdatedAt !== undefined && b.baseUpdatedAt !== old.updated_at)
    return res.status(409).json({ conflict: true, by: old.updated_by, error: `มีคนบันทึกใบกะดึกนี้ไปก่อนแล้ว (โดย ${old.updated_by || old.operator || "-"}) — ปิดแล้วเปิดใหม่` });
  const prev = old ? old.items : [];
  const items = linkProbeCounter(machine, cleanRecordItems(raw), prev);   // ⚠ เขียนไฟล์รูปแล้ว — ห้ามเรียกซ้ำ
  const onlyP = (list) => list.filter((no) => probeForm.isProbeNo(no));
  const fail = (code, msg, extra) => { dropImages(CHECK_IMG_DIR, imagesOfItems(items).filter((f) => !imagesOfItems(prev).includes(f))); return res.status(code).json({ error: msg, ...(extra || {}) }); };
  const nt = onlyP(textEntryMissing(machine, items));
  if (nt.length) return fail(400, "ข้อที่บอกว่าใช้ Jig / Fixture ตัวไหน ต้องกรอกทุกครั้ง (ไม่ได้ใช้ให้ใส่ \"-\") — ยังว่าง: ข้อ " + nt.join(", "), { needText: nt });
  if (!isAdmin(u)) {
    const nd = onlyP(dualMissing(machine, items, prev));
    if (nd.length) return fail(400, "ข้อ Probe pin ต้องติ๊ก O/X และกรอกจำนวนครั้งที่ใช้ด้วย — ยังไม่ครบ: ข้อ " + nd.join(", "), { needBoth: nd });
    const ns = onlyP([...new Set([...valueShotMissing(machine, items), ...forcedShotMissing(machine, items, prev)])]);
    if (ns.length) return fail(400, "ข้อที่กรอกค่า / ข้อที่ตั้งให้บังคับรูป ต้องแนบรูปด้วย — ยังไม่มีรูป: ข้อ " + ns.join(", "), { needShot: ns });
    const na = onlyP(afterShotMissing(items, prev));
    if (na.length) return fail(400, "ข้อที่ติ๊ก \"แก้เสร็จแล้ว\" ต้องแนบรูปหลังแก้ไขด้วย — ยังไม่มีรูป: ข้อ " + na.join(", "), { needAfterShot: na });
  }
  const who = String(b.user_name || "").slice(0, 40) || signName(u);
  const now = new Date().toISOString(), note = String(b.note || "");
  if (old) {
    // แก้ใบเดิม = ปลดอนุมัติ (หัวหน้าต้องดูใหม่) · รูปที่ถูกเอาออกลบไฟล์ทิ้ง
    db.prepare("UPDATE probe_night SET items=?, note=?, updated_by=?, updated_at=?, approved_by='', approved_at='' WHERE id=?")
      .run(JSON.stringify(items), note, who, now, old.id);
    const keep = new Set(imagesOfItems(items));
    dropImages(CHECK_IMG_DIR, imagesOfItems(prev).filter((f) => !keep.has(f)));
  } else {
    db.prepare(`INSERT INTO probe_night (machine, day, items, note, operator, created_user, created_at, updated_by, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(machine, day, JSON.stringify(items), note, who, u.username, now, who, now);
  }
  console.log(`[probe-night] ${machine} ${day} ${old ? "แก้" : "บันทึก"}โดย ${who}`);
  broadcast();
  res.json({ ok: true, rec: nightRow(db.prepare("SELECT * FROM probe_night WHERE machine=? AND day=?").get(machine, day)) });
});
// Approve / REJECT รายใบ — หัวหน้า/Supervisor/ผู้ดูแล ของพื้นที่นั้น
app.post("/api/probe-night/:id/approve", (req, res) => {
  if (!USE_SQLITE || !db) return res.status(500).json({ error: "ต้องใช้ SQLite" });
  const u = reqUser(req), r = nightOne(req.params.id);
  if (!r) return res.status(404).json({ error: "ไม่พบใบกะดึกนี้" });
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะ Leader หรือผู้ดูแลระบบเท่านั้นที่ Approve ได้" });
  if (!canApproveZone(u, zoneOfMachine(r.machine))) return approveDeny(res, u, zoneOfMachine(r.machine));
  const undo = !!(req.body || {}).undo;
  db.prepare("UPDATE probe_night SET approved_by=?, approved_at=? WHERE id=?").run(undo ? "" : signName(u), undo ? "" : new Date().toISOString(), r.id);
  broadcast();
  res.json({ ok: true, rec: nightOne(r.id) });
});
// ลบใบกะดึก — หัวหน้าของพื้นที่ หรือคนที่บันทึกเอง (ใบที่ยังไม่อนุมัติ)
app.post("/api/probe-night/:id/delete", (req, res) => {
  if (!USE_SQLITE || !db) return res.status(500).json({ error: "ต้องใช้ SQLite" });
  const u = reqUser(req), r = nightOne(req.params.id);
  if (!r) return res.status(404).json({ error: "ไม่พบใบกะดึกนี้" });
  const mine = u && !u.guest && r.created_user === u.username && !r.approved_by;
  if (!mine && !canApproveZone(u, zoneOfMachine(r.machine))) return res.status(403).json({ error: "ลบใบกะดึกได้เฉพาะคนบันทึก (ก่อนอนุมัติ) หรือหัวหน้าของพื้นที่นี้" });
  db.prepare("DELETE FROM probe_night WHERE id=?").run(r.id);
  dropImages(CHECK_IMG_DIR, imagesOfItems(r.items));
  broadcast();
  res.json({ ok: true });
});
// Approve ทั้งเดือนของใบกะดึก (ใช้ร่วมกับ /api/records/approve-all) — คืนจำนวนใบที่อนุมัติ (preview = นับอย่างเดียว)
function approveNightScope(u, year, month0, inZone, preview) {
  if (!USE_SQLITE || !db) return 0;
  const p = (n) => String(n).padStart(2, "0");
  const from = `${year}-${p(month0 + 1)}-01`, to = `${year}-${p(month0 + 1)}-31`;
  const rows = db.prepare("SELECT id, machine FROM probe_night WHERE day BETWEEN ? AND ? AND approved_by=''").all(from, to).filter((r) => inZone(r.machine));
  if (!preview && rows.length) {
    const st = db.prepare("UPDATE probe_night SET approved_by=?, approved_at=? WHERE id=?"), who = signName(u), now = new Date().toISOString();
    rows.forEach((r) => st.run(who, now, r.id));
  }
  return rows.length;
}

app.post("/api/records/approve-all", (req, res) => {
  const u = reqUser(req);
  if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะ Leader หรือผู้ดูแลระบบเท่านั้นที่ Approve ได้" });
  const year = +(req.body && req.body.year);
  const month0 = +(req.body && req.body.month) - 1; // 1-based -> 0-based
  const preview = !!(req.body && req.body.preview);
  // จำกัดเฉพาะโซนที่ผู้ใช้กำลังดูอยู่ — ไม่ส่งมา/ส่ง ALL = ทุกโซน (พฤติกรรมเดิม)
  const zone = (req.body && req.body.zone) || "ALL";
  // เครื่องเดียว (ปุ่ม "Approve ทั้งเดือน" ในตารางรายเครื่อง — 30 ก.ย. 2026) · ไม่ส่ง/ALL = ทุกเครื่องในพื้นที่
  const onlyMc = String((req.body && req.body.machine) || "ALL");
  const inZone = (code) => (onlyMc === "ALL" || code === onlyMc) && (zone === "ALL" || zoneOfMachine(code) === zone) && canEditZone(u, zoneOfMachine(code));
  if (!year || isNaN(month0)) return res.status(400).json({ error: "ระบุเดือน/ปีไม่ถูกต้อง" });
  warmRange(...monthRange(year, month0));   // เดือนเก่ากว่าช่วงร้อน — ดึงเข้าแรมก่อนอนุมัติ
  const who = signName(u);
  const now = new Date().toISOString();

  // นับจำนวนข้อ checklist ของแต่ละเครื่อง (รวมข้อย่อย) เพื่อเช็คว่ากรอกครบไหม
  function requiredCount(machine) {
    const items = CHECKLISTS[machine] || [];
    let n = 0;
    items.forEach((it) => { if (it.subs && it.subs.length) n += it.subs.length; else n += 1; });
    return n;
  }
  function filledCount(rec) {
    return (rec.items || []).filter((it) => it.result || it.value).length;
  }

  const recs = store.records.filter((r) => {
    const d = new Date(r.date + "T00:00:00");
    return d.getFullYear() === year && d.getMonth() === month0 && inZone(r.machine);
  });

  let approvedCount = 0;
  const incomplete = []; // { machine, date, filled, need }
  recs.forEach((rec) => {
    const need = requiredCount(rec.machine);
    const got = filledCount(rec);
    if (got < need) {
      const mname = (MACHINES.find((m) => m.code === rec.machine) || {}).name || rec.machine;
      incomplete.push({ machine: rec.machine, name: mname, date: rec.date, filled: got, need });
    }
    /* ใบที่อนุมัติแล้วไม่แตะ (30 ก.ย. 2026) — เดิมประทับชื่อคนกดทับทุกใบของเดือน ชื่อหัวหน้าที่ Approve รายวันไว้
     * หายหมด (แถว Leader ในใบจริง) และ Supervisor กดปุ่มนี้ = กลับไปเป็นบั๊กเดิมที่แยก 2 ชั้นมาแก้ */
    if (rec.approved_by) return;
    if (!preview) stampApprove(rec, u, now);
    approvedCount++;
  });

  // ใบ Probe PIN กะดึกของเดือนเดียวกัน ขอบเขตเดียวกัน (25 พ.ย. 2026)
  const nightApproved = approveNightScope(u, year, month0, inZone, preview);
  // หา "วันที่ยังไม่ได้ตรวจเช็คเลย" (ไม่มีบันทึกในวันนั้น) — นับทุกวันในเดือน
  // ถ้าเป็นเดือนปัจจุบัน นับถึงวันนี้เท่านั้น (อนาคตไม่นับ)
  const today = new Date();
  const daysInMonth = new Date(year, month0 + 1, 0).getDate();
  const isCurrentMonth = today.getFullYear() === year && today.getMonth() === month0;
  const lastDayToCheck = isCurrentMonth ? today.getDate() : daysInMonth;
  const isFutureMonth = (year > today.getFullYear()) || (year === today.getFullYear() && month0 > today.getMonth());

  /* วันที่ไม่มีใบ — นับเฉพาะเครื่องที่ **เริ่มใช้ในระบบแล้ว** (ตั้งแต่ใบแรกของเครื่องนั้น) ไม่นับเครื่องที่ซ่อน
   * (25 ก.ย. 2026 — เดิมนับทุกเครื่องทุกวัน FCT 260 เครื่องที่ยังไม่เคยกรอกเลยขึ้นว่า "ไม่เช็ค 30 วัน" ทั้งแผง
   *  กติกาเดียวกับ board.first ของ Dashboard) · fill = วันที่จะใส่ "-" ให้ (ไม่รวมวันนี้ — วันนี้ยังเช็คทันอยู่) */
  const missing = []; // { machine, name, days: [1,5,9], count, fill: ["2026-09-01",...] }
  let fillCount = 0;
  const todayYmd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  if (!isFutureMonth) {
    const pad = (n) => String(n).padStart(2, "0");
    const firstOf = {}, hasDay = new Set();
    store.records.forEach((r) => {
      if (!firstOf[r.machine] || r.date < firstOf[r.machine]) firstOf[r.machine] = r.date;
      hasDay.add(r.machine + "|" + r.date);
    });
    // ใบแรกของเครื่องที่อยู่ในส่วนเก่า (DB) — ดู "ใบ Daily ช่วงร้อน"
    Object.keys(coldFirstMap()).forEach((c) => { firstOf[c] = firstDateOf(c, firstOf[c]); });
    MACHINES.filter((m) => inZone(m.code) && !m.hidden && (CHECKLISTS[m.code] || []).length && firstOf[m.code]).forEach((m) => {
      const days = [], fill = [];
      for (let d = 1; d <= lastDayToCheck; d++) {
        const ymd = `${year}-${pad(month0 + 1)}-${pad(d)}`;
        if (ymd < firstOf[m.code] || hasDay.has(m.code + "|" + ymd)) continue;
        days.push(d);
        if (ymd < todayYmd) fill.push(ymd);
      }
      if (days.length) missing.push({ machine: m.code, name: m.name, days, count: days.length, fill });
      fillCount += fill.length;
    });
  }
  /* หัวหน้าสั่ง (25 ก.ย. 2026): "วันที่ไม่ได้เช็ค ถ้ากด approve ก็ให้ - ทุกช่องของวันนั้นไปเลย"
   * -> สร้างใบ "-" ทุกข้อ + อนุมัติในตัว ให้ทุกวันใน fill (หน้าเว็บส่ง fillMissing มาเมื่อหัวหน้าไม่ได้เอาติ๊กออก) */
  let dashFilled = 0;
  if (!preview && req.body.fillMissing) {
    const ids = [];
    missing.forEach((mm) => mm.fill.forEach((ymd) => {
      const rec = makeDashRecord(mm.machine, ymd, who, now, isSupervisor(u));
      store.records.push(rec); ids.push(rec.id); dashFilled++;
    }));
    if (dashFilled) console.log(`[approve-all] ใส่ "-" ให้วันที่ไม่ได้เช็ค ${dashFilled} ใบ (${zone} ${year}-${month0 + 1}) โดย ${who}`);
  }

  // สถิติแบบนับ "วัน" จริงๆ (ไม่ใช่รายเครื่อง-วัน)
  // เช็คแล้ว = วันที่มีบันทึกอย่างน้อย 1 เครื่อง / ยังไม่เช็ค = วันที่ไม่มีบันทึกเลย
  // กรอกไม่ครบ = วันที่มีอย่างน้อย 1 เครื่องกรอกไม่ครบ
  let daysChecked = 0, daysNotChecked = 0;
  const partialDaySet = new Set(incomplete.map((x) => x.date));
  if (!isFutureMonth) {
    const pad = (n) => String(n).padStart(2, "0");
    for (let d = 1; d <= lastDayToCheck; d++) {
      const ymd = `${year}-${pad(month0 + 1)}-${pad(d)}`;
      const has = recs.some((r) => r.date === ymd);
      if (has) daysChecked++; else daysNotChecked++;
    }
  }
  const daysPartial = partialDaySet.size;

  if (!preview) { save(); broadcast(); }
  res.json({
    ok: true, preview,
    approved: preview ? 0 : approvedCount,
    fillCount, filled: dashFilled,
    willApprove: approvedCount,   // ใบที่ยังไม่อนุมัติ (preview นับแต่ไม่ประทับ) — ใบที่อนุมัติแล้วไม่นับ ไม่แตะ
    nightApprove: nightApproved,  // ใบ Probe PIN กะดึกที่อนุมัติ/จะอนุมัติ (25 พ.ย. 2026)
    // สถิติรายวัน (ที่แสดงบน popup)
    daysChecked, daysNotChecked, daysPartial, daysTotal: lastDayToCheck,
    incomplete, missing, checkedUpTo: lastDayToCheck, daysInMonth,
  });
});

app.put("/api/records/:id", (req, res) => {
  const _u = reqUser(req);
  if (!canEdit(_u)) return res.status(403).json({ error: "ไม่มีสิทธิ์แก้ไขข้อมูล" });
  if (noteTooLong((req.body || {}).note)) return res.status(400).json({ error: NOTE_ERR });
  warmId(req.params.id);   // ใบเก่ากว่าช่วงร้อน — ดึงเข้าแรมก่อนแก้
  const r = store.records.find((x) => x.id === +req.params.id);
  if (!r) return res.status(404).json({ error: "not found" });
  const _mz = zoneOfMachine(r.machine);
  if (!canEditZone(_u, _mz)) return res.status(403).json({ error: zoneDenyMsg(_u, _mz), wrongZone: true });
  const { machine, date, items, note, user_name, user_ip, passcode } = req.body || {};
  /* เปลี่ยนรหัสเครื่องของใบเดิมได้ แต่เครื่องปลายทางต้องมีจริง และต้องเป็นพื้นที่ที่ตัวเองเขียนได้
   * เดิมเช็คแต่พื้นที่ของ "ใบเดิม" อย่างเดียว = ยกใบข้ามไปพื้นที่อื่นได้ */
  if (machine !== undefined && machine !== r.machine) {
    if (!machineKnown(machine)) return res.status(400).json({ error: 'ไม่มีเครื่องรหัส "' + machine + '" ในระบบ' });
    const _nz = zoneOfMachine(machine);
    if (!canEditZone(_u, _nz)) return res.status(403).json({ error: zoneDenyMsg(_u, _nz), wrongZone: true });
  }
  // บอกเรื่องวันที่ก่อนถามรหัสเครื่อง จะได้ไม่ต้องกรอกรหัสเสียเที่ยว
  const _futErr = futureDateProblem(_u, date || r.date);
  if (_futErr) return res.status(400).json({ error: _futErr, futureDate: true });
  /* ---- กันแก้ใบทับกัน (15 ก.ย. 2026 · todo ข้อ 40) — ท่าเดียวกับใบ fixture ----
   * A เปิดใบค้างไว้ · B แก้ใบเดียวกันแล้วบันทึก · A กดบันทึกตามมา -> ของ B หายเงียบ ๆ (200 ทั้งคู่)
   * หน้าเว็บส่ง baseUpdatedAt = updated_at ของใบตอนที่เปิดมา ไม่ตรงของจริง = มีคนแก้คั่นกลาง -> 409
   * ยืนยันแล้วส่ง allowOverwrite:1 มาถึงจะทับ
   * ⚠ ไม่ส่ง baseUpdatedAt มาเลย = ผ่าน — แท็บที่เปิดค้างยังใช้ JS เก่า บล็อกไว้จะบันทึกไม่ได้ทั้งกะ
   * ⚠ replacing=1 (เขียนทับใบซ้ำของวันเดียวกัน) ผู้ใช้ยืนยันทับทั้งใบมาแล้ว ไม่ต้องถามซ้ำ
   * ⚠ วางก่อนด่านรหัสเครื่อง — ไม่ให้คนพิมพ์รหัสเสร็จแล้วค่อยมาบอกว่ามีคนแก้ไปแล้ว */
  {
    const _b = req.body || {};
    if (_b.baseUpdatedAt !== undefined && !_b.allowOverwrite && String(_b.replacing || "") !== "1"
        && String(_b.baseUpdatedAt) !== String(r.updated_at || "")) {
      const _by = r.updated_by || r.operator || "คนอื่น";
      return res.status(409).json({ conflict: true, by: _by, at: r.updated_at || "",
        error: _by + " เพิ่งแก้ใบนี้ไป — ถ้าบันทึกทับ สิ่งที่เขาเพิ่งแก้จะหายทั้งหมด" });
    }
  }
  // ตรวจรหัสเครื่อง — ผู้ดูแลระบบ (admin) ไม่ต้องกรอกรหัส
  if (!isAdmin(reqUser(req)) && !passcodeOK(machine || r.machine, passcode)) {
    return res.status(403).json({ error: "รหัสเครื่องไม่ถูกต้อง", needPasscode: true });
  }
  const who = (user_name || "").toString().slice(0, 40) || "ไม่ระบุชื่อ";
  const oldImgs = imagesOfItems(r.items);
  const newItems = Array.isArray(items) ? linkProbeCounter(machine || r.machine, cleanRecordItems(items), r.items) : r.items;
  delete r.setupFill;                    // คนมากรอกใบนี้แล้ว = ใบจริง
  // แก้ใบจนไม่เหลือสักข้อ = ใบเปล่าที่ยังนับว่า "ตรวจแล้ว" — กติกาเดียวกับตอนสร้างใบ
  if (!(newItems || []).length && (CHECKLISTS[machine || r.machine] || []).length)
    return res.status(400).json({ error: "ใบเช็คยังไม่มีข้อมูลสักข้อ — กรอกอย่างน้อย 1 ข้อก่อนบันทึก" });
  /* ข้อที่กรอกค่าต้องมีรูป (ยกเว้นข้อลม) — แก้ใบเดิมก็ต้องครบเหมือนตอนสร้าง
   * ไม่งั้นบันทึกครั้งแรกพร้อมรูป แล้วมาแก้ทีหลังลบรูปออกก็รอด */
  /* ข้อระบุตัวตน Jig/Fixture ต้องกรอก — แก้ใบเดิมก็ต้องครบเหมือนตอนสร้าง
   * ไม่ยกเว้น admin (พิมพ์ "-" ก็ผ่าน) กติกาเดียวกับหน้าเว็บ ดู textEntryMissing() */
  {
    const _nt = textEntryMissing(machine === undefined ? r.machine : machine, newItems);
    if (_nt.length) return res.status(400).json({
      needText: _nt,
      error: "ข้อที่บอกว่าใช้ Jig / Fixture ตัวไหน ต้องกรอกทุกครั้ง (ไม่ได้ใช้ให้ใส่ \"-\") — ยังว่าง: ข้อ "
        + _nt.join(", "),
    });
  }
  if (!isAdmin(reqUser(req))) {
    const _nd = dualMissing(r.machine, newItems, r.items);
    if (_nd.length) return res.status(400).json({
      needBoth: _nd,
      error: "ข้อ Probe pin ต้องติ๊ก O/X และกรอกจำนวนครั้งที่ใช้ด้วย — ยังไม่ครบ: ข้อ " + _nd.join(", "),
    });
  }
  if (!isAdmin(reqUser(req))) {
    const _need = [...new Set([...valueShotMissing(r.machine, newItems), ...forcedShotMissing(r.machine, newItems, r.items)])];
    if (_need.length) return res.status(400).json({
      needShot: _need,
      error: "ข้อที่กรอกค่า / ข้อที่ตั้งให้บังคับรูป ต้องแนบรูปด้วย — ยังไม่มีรูป: ข้อ " + _need.join(", ")
        + " (ถ้าหน้าจอไม่มีปุ่มถ่ายรูป ให้กดแถบ \"โหลดหน้าใหม่\" ก่อน)",
    });
  }
  /* ติ๊ก "แก้เสร็จแล้ว" แล้วต้องมีรูปหลังแก้ไข — กติกาเดียวกับใบ fixture (7 ก.ย. 2026) */
  if (!isAdmin(_u)) {
    const _na = afterShotMissing(newItems, r.items);
    if (_na.length) return res.status(400).json({
      needAfterShot: _na,
      error: "ข้อที่ติ๊ก \"แก้เสร็จแล้ว\" ต้องแนบรูปหลังแก้ไขด้วย — ยังไม่มีรูป: ข้อ " + _na.join(", "),
    });
  }
  const _oldNote = r.note || "";         // ไว้เทียบว่าบันทึกเพิ่มเติมเปลี่ยนไหม (stampNoteAlert)
  Object.assign(r, {
    /* ⚠ ห้ามเขียนสั้นเป็น `machine, date,` — ใบไหนยิง PUT มาโดยไม่ส่งสองช่องนี้
     * (เช่นโค้ดใหม่ที่ตั้งใจแก้แค่ note) ใบนั้นจะกลายเป็น machine/date = undefined
     * หายจากทุกหน้าจอ ทุกช่วงวันที่ ทุก Export และกู้คืนไม่ได้
     * เจอตอนทดสอบ 9 ก.ย. 2026: PUT {note:"..."} ตอบ 200 แล้วใบนั้นหายไปเลย */
    machine: machine === undefined ? r.machine : machine,
    date: date === undefined ? r.date : date,
    items: newItems,
    note: (note !== undefined ? note : r.note) || "",
    updated_by: who, updated_by_ip: (user_ip || "-").toString().slice(0, 40), updated_at: new Date().toISOString(),
  });
  /* replacing = "เขียนทับใบเดิมของวันเดียวกัน" ไม่ใช่การแก้ใบตัวเอง (หน้าเว็บถามยืนยันมาแล้ว)
   * เนื้อในใบถูกแทนที่ทั้งใบ ลายเซ็นอนุมัติเดิมจึงไม่ตรงกับสิ่งที่อยู่ในใบอีกต่อไป -> ปลดอนุมัติ
   * ⚠ ตั้งใจไม่ทำกับการ "แก้ใบ" ปกติ ไม่งั้นช่างแก้คำผิดตัวเดียวก็ต้องตามหัวหน้ามาอนุมัติใหม่ทั้งใบ
   * (หน้างานเลือกไว้ 9 ก.ย. 2026: ทับได้ แต่ปลดอนุมัติให้หัวหน้าดูใหม่) */
  if (String((req.body || {}).replacing || "") === "1" && r.approved_by) clearApprove(r);
  stampNoteAlert(r, _oldNote, who);
  // รูปที่ถูกเอาออกตอนแก้ = ลบไฟล์ทิ้ง ไม่งั้นค้างสะสมในโฟลเดอร์ไปเรื่อยๆ
  const keep = new Set(imagesOfItems(newItems));
  dropImages(CHECK_IMG_DIR, oldImgs.filter((f) => !keep.has(f)));
  save(r.id); broadcast();
  res.json({ ok: true });
});

app.delete("/api/records/:id", (req, res) => {
  // เดิม route นี้ไม่ได้เช็คสิทธิ์เลย — ใครยิงมาก็ลบได้
  // เติมให้ตอนทำสิทธิ์รายพื้นที่ ไม่งั้นสมาชิกพื้นที่หนึ่งจะลบของอีกพื้นที่ได้
  const _u = reqUser(req);
  if (!canEdit(_u)) return res.status(403).json({ error: "ไม่มีสิทธิ์ลบข้อมูล" });
  if (warmId(req.params.id)) _coldFirst = null;   // ใบเก่ากว่าช่วงร้อน — ดึงเข้าแรมก่อน (ลบแล้ว "ใบแรกของเครื่อง" อาจเปลี่ยน)
  const _r = store.records.find((x) => x.id === +req.params.id);
  if (_r) {
    const _mz = zoneOfMachine(_r.machine);
    if (!canEditZone(_u, _mz)) return res.status(403).json({ error: zoneDenyMsg(_u, _mz), wrongZone: true });
    /* สมาชิกลบได้เฉพาะใบที่ตัวเองบันทึก และยังไม่ถูกอนุมัติ (17 พ.ย. 2026 · todo ข้อ 41)
     * เดิมสมาชิกในพื้นที่ลบใบของใครก็ได้ · หัวหน้า / ผู้ดูแล ลบได้ทุกใบในพื้นที่เหมือนเดิม */
    if (_u.role === "member") {
      if (_r.approved_by) return res.status(403).json({ error: "ใบนี้อนุมัติแล้ว — ให้หัวหน้าเป็นคนลบ" });
      if (!ownsRecord(_u, _r)) return res.status(403).json({ error: "ลบได้เฉพาะใบที่ตัวเองบันทึก — ใบของคนอื่นให้หัวหน้าเป็นคนลบ" });
    }
  }
  if (_r) dropImages(CHECK_IMG_DIR, imagesOfItems(_r.items));   // ลบใบเช็คแล้วรูปของมันก็ไม่มีใครใช้
  store.records = store.records.filter((x) => x.id !== +req.params.id);
  save([]); broadcast();      // [] = ไม่มีแถวไหนเปลี่ยน แค่ให้ไปเก็บกวาดแถวที่ถูกลบ
  res.json({ ok: true });
});

/* ---------- ตัวรับ error ตัวสุดท้าย (ต้องอยู่หลัง route ทุกตัว) ----------
 * เดิมถ้า express.json() เจอก้อนเกิน 20mb มันตอบกลับเป็น "หน้า HTML + stack trace"
 * ฝั่งหน้าเว็บเรียก r.json() กับหน้า HTML แล้ว throw ทันที = จอนิ่ง ไม่มีอะไรขึ้นเลย
 * ช่างกดบันทึกแล้วคิดว่ามือถือค้าง กดซ้ำ ใบไม่เข้าระบบ (ทดสอบ 9 ก.ย. 2026)
 * จากนี้ทุก error ตอบเป็น JSON ที่มีช่อง error เสมอ หน้าเว็บจึงอ่านออกทุกกรณี
 * ⚠ ต้องมีพารามิเตอร์ครบ 4 ตัว (err, req, res, next) ไม่งั้น Express ไม่นับเป็น error handler */
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const tooBig = !!err && (err.type === "entity.too.large" || err.status === 413);
  const badJson = !!err && (err.type === "entity.parse.failed" || err instanceof SyntaxError);
  const code = tooBig ? 413 : badJson ? 400 : (err && err.status) || 500;
  const msg = tooBig
    ? "ข้อมูลที่ส่งมาใหญ่เกินไป (เกิน 20 MB) — ลดจำนวนรูปในใบนี้ลง แล้วบันทึกใหม่"
    : badJson ? "ข้อมูลที่ส่งมาอ่านไม่ออก (JSON ไม่ถูกต้อง)"
    : "เซิร์ฟเวอร์ทำงานผิดพลาด: " + ((err && err.message) || "ไม่ทราบสาเหตุ");
  if (tooBig || badJson) console.warn("[" + code + "]", req.method, req.originalUrl, (err && err.message) || "");
  else console.error("[error]", req.method, req.originalUrl, (err && err.stack) || err);
  res.status(code).json({ error: msg });
});

// ---------- Start ----------
/* backlog 1024 (ค่าเริ่มต้นของ Node คือ 511 และบน Windows มักได้น้อยกว่านั้น)
 * ตอนเข้ากะ 100 เครื่องเปิดหน้าพร้อมกัน คิวรับ connection ล้น คนที่ล้นจะโดน ECONNREFUSED
 * = เห็นหน้าขาวหรือป้าย "ขาดการเชื่อมต่อ" ทั้งที่ server ยังทำงานปกติ (วัดได้ 7-8 จาก 100) */
const httpServer = app.listen(PORT, "0.0.0.0", 1024, () => {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets))
    for (const net of nets[name])
      if (net.family === "IPv4" && !net.internal) ips.push(net.address);
  console.log("=================================================");
  console.log("  Machine Maintenance Tracker is running");
  console.log("=================================================");
  console.log("  This computer :  http://localhost:" + PORT);
  ips.forEach((ip) => console.log("  Via LAN       :  http://" + ip + ":" + PORT));
  console.log("=================================================");
  console.log("  Share the LAN link above with your coworkers.");
  console.log("  To stop: press Ctrl+C or close this window.");
  console.log("=================================================");
});
/* ---------- อายุของ connection ที่เบราว์เซอร์ใช้ซ้ำ (keep-alive) ----------
 * ค่าเริ่มต้นของ Node คือ 5 วินาที ซึ่งสั้นกว่าคิวตอนคนเยอะ
 * วัดจริง 9 ก.ย. 2026: บันทึกพร้อมกัน 300 ใบ คิวยาว p50 6.1 วิ > 5 วิ
 * server จึงปิด socket ทิ้งกลางทางที่เบราว์เซอร์กำลังจะใช้ต่อ -> ECONNRESET 26 จาก 300 ใบ
 * (ปิด keep-alive แล้วยิงใหม่ ผ่าน 300/300 = ยืนยันว่าเป็นเรื่องนี้ล้วน ๆ)
 * ตั้ง 65 วิ (มาตรฐานเดียวกับ nginx) และ headersTimeout ต้องมากกว่าเสมอ
 * ไม่งั้น Node ปิดสายตอนที่ยังรอ header ของ request ถัดไปอยู่ */
httpServer.keepAliveTimeout = 65000;
httpServer.headersTimeout = 70000;

/* ---------- จับช่วงที่ node "ค้าง" (16 ก.ย. 2026) ----------
 * หน้างานถามว่า *"ทำไม server มันสีเหลืองบ่อยจัง"* — ไอคอนมุมขวาล่างเป็นสีเหลืองเมื่อ
 * process ยังอยู่แต่ยิง GET /api/zones แล้วไม่ตอบใน 2.5 วิ (tray.ps1) ซึ่ง **ไม่ได้แปลว่าล่ม**
 * node เป็น thread เดียว งานหนักที่ทำแบบ sync จะกินคิวจนไม่มีใครได้คำตอบชั่วคราว
 * ตัวที่หนักจริงในระบบนี้คือฟอร์ม Excel ก้อนใหญ่ — templates/milling.xlsx 160 MB ·
 * commu 24 MB · dustrm 22 MB · เล่ม PM 76 MB (อ่านตอนเปิดเครื่องและตอน export)
 *
 * ตัวนี้เต้นทุก 1 วิ แล้วดูว่าสายไปเท่าไร = คิวถูกบล็อกไปนานแค่นั้น
 * เขียนลง server.out.log ให้ย้อนดูได้ว่า "เหลืองตอน 14:05 เพราะอะไร" ไม่ต้องเดา
 * ต้นทุนแทบเป็นศูนย์ และมันวัด "อาการที่คนเห็น" ตรง ๆ ไม่ใช่เดาจากปลายทาง */
let _loopTick = Date.now();
let _loopWorst = 0;
setInterval(() => {
  const now = Date.now();
  const lag = now - _loopTick - 1000;
  _loopTick = now;
  // 1.5 วิ = ต่ำกว่า timeout 2.5 วิ ของ tray อยู่หน่อย จะได้เห็นตัวที่เกือบทำให้เหลืองด้วย
  if (lag < 1500) return;
  if (lag > _loopWorst) _loopWorst = lag;
  console.log(`[slow] node ค้าง ${(lag / 1000).toFixed(1)} วินาที — ช่วงนี้เว็บไม่ตอบ`
    + (lag > 2500 ? " (ไอคอนมุมขวาล่างจะเป็นสีเหลือง)" : ""));
}, 1000);

/* พอร์ต https — เปิดเพิ่มเมื่อมีใบรับรอง (ไม่มีก็เงียบ ๆ ข้ามไป ไม่ใช่ error)
 * ใช้ app ตัวเดียวกันทั้งสองพอร์ต ทุก route/SSE/ไฟล์ static จึงเหมือนกันเป๊ะ
 * ไม่ทำ redirect http -> https ให้อัตโนมัติ เพราะ QR ที่ติดหน้าเครื่องเป็น http
 * ถ้าบังคับเด้ง ทุกคนที่สแกนจะเจอหน้าเตือนใบรับรองก่อนถึงใบเช็ค */
const _tls = httpsOptions();
if (_tls) {
  const _httpsServer = https.createServer(_tls, app);
  _httpsServer.keepAliveTimeout = 65000;      // เหตุผลเดียวกับพอร์ต http ข้างบน
  _httpsServer.headersTimeout = 70000;
  _httpsServer.listen(HTTPS_PORT, "0.0.0.0", 1024, () => {
    const nets = os.networkInterfaces();
    const ips = [];
    for (const name of Object.keys(nets))
      for (const net of nets[name])
        if (net.family === "IPv4" && !net.internal) ips.push(net.address);
    console.log("  [https] กล้องในแอปใช้ได้ที่ลิงก์พวกนี้ (ครั้งแรกจะมีหน้าเตือนใบรับรอง — กด Advanced/ขั้นสูง แล้วไปต่อ)");
    console.log("  [https] This computer :  https://localhost:" + HTTPS_PORT);
    ips.forEach((ip) => console.log("  [https] Via LAN       :  https://" + ip + ":" + HTTPS_PORT));
    console.log("=================================================");
  }).on("error", (e) => console.error("[https] เปิดพอร์ต " + HTTPS_PORT + " ไม่ได้:", e.message));
} else {
  console.log("  [https] ยังไม่มี certs/server.pfx — กล้องในแอปจะใช้ได้เฉพาะบนเครื่องนี้ (localhost)");
  console.log("          สร้างใบรับรองด้วย make_cert.bat แล้วรีสตาร์ท (ดู docs/https-camera.md)");
  console.log("=================================================");
}
