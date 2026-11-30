// ============ ใบขอ Setup (Setup Requisition) — Production ขอ ช่างทำ ENG อนุมัติ (22 ก.ย. 2026) ============
// หน้างานสั่ง: "ทำใบเช็คออนไลน์ให้ Production … Production กดแล้ว engineer ในพื้นที่นั้นรู้ และง่ายต่อ Production
//             model ถ้าใส่ก็ให้เก็บจำไว้ … สแกนในคอมก็ได้หรือโทรศัพท์ก็ได้ … อะไร Production ต้องกรอกก็เก็บไว้"
//
// ใบจริง: Production/Automation/Setup Requisition for IEE  NEW ใช้ตัวนี้.xls (F-EN-010 / F-EN-011)
// ข้อในใบถอดมาด้วย zones/AUTOMATION/extract_setup.py -> zones/AUTOMATION/setup_forms.json (ไม่มีข้อไหนพิมพ์มือ)
//
// ขั้นตอน = Flow ที่วาดไว้ข้างใบจริงเป๊ะ:
//   req      Production requisition           Production กรอกส่วน FOR PRODUCTION แล้วกด "ขอ Setup" -> ช่างพื้นที่นั้นเห็นทันที
//   setting  Technician prepare and setting   ช่างกด "รับงาน" (= Start time) แล้วกรอกส่วน FOR ENGINEER + ตรวจก่อนใช้งาน + Set up check
//   confirm  Production check and confirm     ช่างกด "Setup เสร็จ" (= Finish time) -> รอ Production ตรวจรับ
//            ⚠ 31 ต.ค. 2026: Setup เสร็จ = ตรวจรับ + เริ่มผลิตอัตโนมัติ ข้ามไป running เลย (autoStart) — ชื่อผู้ตรวจรับ = ผู้ขอ
//   running  Start … Finish                   Production ตรวจรับแล้ว = เริ่มผลิต · กด "จบการผลิต" หรือขอ Setup รุ่นถัดไปของเครื่องเดียวกัน
//   after    Technician check after used      ช่างตรวจหลังใช้งาน (คอลัมน์ After use)
//   approve  Engineer approved                หัวหน้า/ENG อนุมัติ -> done
//            ⚠ 30 ต.ค. 2026: เช็คหลังใช้งานเสร็จ = อนุมัติอัตโนมัติในชื่อคนเช็ค ข้ามไป done เลย (autoApprove) — ไม่มีใบใหม่มาค้างขั้นนี้
//   cancelled                                 ยกเลิกได้เฉพาะตอนที่ช่างยังไม่รับงาน
//
// ⚠ Production ไม่ต้องล็อกอิน (หน้างานบอก "เรื่องไอดีค่อยว่ากัน") — ขอ/ตรวจรับ/จบการผลิต ใช้ชื่อที่พิมพ์ (จำไว้ในเครื่อง)
//   งานของช่าง (รับงาน/กรอกผล) ต้องเป็นสมาชิกของพื้นที่นั้น · อนุมัติ = หัวหน้า/ผู้ดูแล — กันฝั่ง server ไม่ได้พึ่งปุ่มซ่อน
// ⚠ ข้อมูลเก็บตาราง setup_kv ของตัวเอง (โครงเดียวกับ shift_kv) ไม่ยุ่งกับ store/records ของ Daily
//
// เรียกใช้จาก server.js:  require("./setup_req.js")(app, deps)
const fs = require("fs");
const path = require("path");
const { rowStore } = require("./rowstore");   // ใบ Setup แถวละใบ (16 พ.ย. 2026)

const FORMS_FILE = path.join(__dirname, "zones", "AUTOMATION", "setup_forms.json");
/* เครื่องไหนใช้ใบแท็บไหน — ใบจริงแยกแท็บตามชนิดเครื่อง ไม่ได้บอกรหัสเครื่องของระบบนี้ จึงต้องจับคู่ตรงนี้
 * เพิ่มเครื่อง/พื้นที่ใหม่ = เพิ่มบรรทัดที่นี่ (ต้องมีแท็บนั้นใน setup_forms.json ด้วย) */
const SETUP_MACHINES = {
  // UNLOAD = ใบแยกไฟล์ Production/Automation/Unload.xls (20 ต.ค. 2026) — ตารางเดียว ไม่มี Set up check (Master OK/NG)
  // 30 ต.ค. 2026 ใบชุดใหม่ (Production/Automation/SETUP_NEW) · ลำดับตามที่หน้างานสั่ง: "ICT FCT MILLING UNLOAD AUTOMATION 2 EOL3 EOL4 COMMU"
  //   MILLING = ใบ Cutting machine (CM-PS-A016) · AUTO2 = ใบเดียวทั้งไลน์ AUTOMATION 2 (F-EN-109) · RUNIN ไม่อยู่ในรายการที่สั่ง เก็บไว้ท้ายสุด
  AUTOMATION: { ICT: "ICT", FCT: "FCT", MILLING: "MILLING", UNLOAD: "UNLOAD", AUTO2: "AUTO2", EOL3: "EOL", EOL4: "EOL", COMMU: "COMMU", RUNIN: "RUNIN" },
  // SIS (19 พ.ย. 2026 — หน้างานส่ง "01. Setup requisition for SIS 5G test.xls") ใบ F-EN-011 "For 5G TEST project : SIS" = เครื่อง 5G Test เครื่องเดียว
  //   เครื่องอื่นของ SIS ยังไม่มีใบ Setup — ได้ใบมาแล้วเพิ่มบรรทัดที่นี่ · บอร์ด buzzer = esp32/fixture_buzzer ร้องทั้ง FIXTURE และ SIS
  SIS: { SIS5G: "SIS5G" },
};
/* พื้นที่ที่เครื่องมาจากพื้นที่อื่นทั้งพื้นที่ (17 พ.ย. 2026 — หน้างานเลือก "ใบขอ Setup ของ FIXTURE" + "เครื่อง FCT ทั้ง 260 เครื่อง")
 * FIXTURE = ช่าง fixture รับงาน Setup ของเครื่อง FCT ทุกเครื่อง (Checker no. = เลขเครื่อง = เลข fixture ในทะเบียน FIXTURE เช่น 0888 = FCT0888)
 * ใช้ใบ FCT all project (F-EN-011 · Production/FCT_all_project/ → ฟอร์ม FCTALL) · เครื่องที่ซ่อนไม่ขึ้น · เครื่องใหม่ที่สร้างจากเว็บขึ้นเอง
 * r.zone = FIXTURE (สิทธิ์รับงาน/บอร์ด buzzer/เมลแยกจาก AUTOMATION) · r.machine = รหัสเครื่องของพื้นที่ FCT (QR หน้าเครื่องใช้ได้เลย)
 * ⚠ ไม่เติมค่า Probe pin ลงใบ Daily ของ FCT (probeSweep) — ใบ Daily ของ FCT เป็นของช่างอีกทีม ยังไม่ได้สั่ง */
const SETUP_FROM_ZONE = {
  FIXTURE: { zone: "FCT", form: "FCTALL" },
};
/* พื้นที่ที่รอใบ Setup จริง (18 พ.ย. 2026 — หน้างาน: "ทำ setup ของทุก ZONE รอไว้เดี๋ยวใบ setup เอามาให้ทีหลัง")
 * มีการ์ด Setup บนหน้าแรก + หน้า /setup บอกว่ารอใบอยู่ · ยังขอ Setup ไม่ได้ เพราะไม่มีข้อให้ช่างกรอก และใบที่สร้างก่อนมีฟอร์มจะ Export ไม่ได้
 * ใบจริงมาแล้ว = ถอดด้วย extract_setup.py แล้วเอาชื่อพื้นที่ออกจากลิสต์นี้ ดู docs/setup-requisition.md หัวข้อ "พื้นที่ที่รอใบ Setup" */
const SETUP_WAITING = ["AUTOMATION2", "BOSCH", "KOITO", "NAL", "MAKITA", "ROBOT_SOLDERING", "ICT", "CUTTING", "ROBOT_PNP"];
/* เครื่องของพื้นที่นี้ขอ Setup ที่พื้นที่อื่น — เครื่อง FCT ทุกเครื่องอยู่ในใบของ FIXTURE แล้ว (เปิดซ้ำที่ FCT = ใบเครื่องเดียวกันแตกสองพื้นที่) */
const SETUP_ELSEWHERE = { FCT: "FIXTURE" };
/* ใบเดียวทั้งไลน์ (30 ต.ค. 2026 — หน้างาน: "Setup ของ Automation 2 เช็ค 1 อันไปเครื่องต่อไปเลย ให้สแกนเครื่องไหนก็ได้ถือว่าเข้ารหัสการเช็คทั้งหมด")
 * AUTO2 ไม่ใช่เครื่องใน MACHINES — สแกน QR ของสถานีไหนก็ได้ = เปิดใบ AUTO2 แล้วเลื่อนไปหมวดของสถานีนั้น (stations: รหัสเครื่อง → เลขหมวดในใบ) */
const SETUP_LINES = {
  AUTO2: { name: "AUTOMATION 2", stations: { LOADCAR: "1", DUSTRM: "2", PRINTLBL: "3", PRESSFIT: "4", HEATSTAKE: "5",
    ASSYCOV: "6", DISPENSE: "7", UVCURE: "8", AOIUV: "8", LEAKAGE: "9", OKNGSEP: "10" } },
};
/* ขอครั้งเดียวได้ใบครบทุกเครื่องในกลุ่ม (3 พ.ย. 2026 — หน้างาน: "PRODUCTION มีปัญหาเรื่องการขอใบ ใน ICT FCT MILLING UNLOAD นั้นรวมให้เป็น AUTOMATION 1 แล้วเวลา ENGINEER setup ก็ทำเหมือนเดิม")
 * ต่างจาก SETUP_LINES: AUTO2 = ใบเดียวทั้งไลน์ · AUTO1 = ปุ่มเดียวตอนขอ แต่ได้ใบแยกเครื่องละใบ ช่างรับงาน/กรอก/สแกน/เช็คหลังใช้ทีละใบเหมือนเดิม
 * r.group = รหัสกลุ่ม · r.batch = เลขใบแรกของชุด (ใช้ยกเลิกทั้งชุด) · AUTO1 ไม่ใช่เครื่อง ห้ามไปอยู่ใน SETUP_MACHINES */
const SETUP_GROUPS = {
  AUTOMATION: { AUTO1: { name: "AUTOMATION 1", machines: ["ICT", "FCT", "MILLING", "UNLOAD"] } },
};
const STATUSES = ["req", "setting", "confirm", "running", "after", "approve", "done", "cancelled"];
const OPEN_ST = ["req", "setting", "confirm"];               // ยังไม่ได้เริ่มผลิตรุ่นใหม่
const SYM = ["O", "X", "⊗", "-"];                            // สัญลักษณ์ในการตัดสินใจ ของใบจริง
const NAME_MAX = 60, TEXT_MAX = 600;

/* ฟอร์มมีรุ่น (30 ต.ค. 2026) — ใบชุดใหม่เลขข้อเลื่อน (FCT ข้อ 3 เดิม Linear bush → MES) ใบขอที่บันทึกไปแล้วต้องเปิด/Export
 * ด้วยฟอร์มที่ตรงกับข้อมูลของมัน: ตัวถอดเก็บรุ่นก่อนไว้ที่ setup_forms_prev/ · ใบใหม่จด r.fv = extractedAt ของรุ่นที่ใช้
 * ใบที่ไม่มี fv (สร้างก่อนมีระบบรุ่น) = รุ่นเก่าสุดใน setup_forms_prev/ */
function loadFormFile(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    return { at: j.extractedAt || "", source: j.source || "", forms: j.forms || {} };
  } catch (e) { console.log("[setup] อ่าน", path.basename(file), "ไม่ได้:", e.message); return { at: "", source: "", forms: {} }; }
}
function loadPrevForms() {
  const dir = path.join(path.dirname(FORMS_FILE), "setup_forms_prev");
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => loadFormFile(path.join(dir, f)))
      .filter((v) => v.at).sort((a, b) => a.at.localeCompare(b.at));
  } catch { return []; }
}

module.exports = function registerSetup(app, deps) {
  const { db, USE_SQLITE, DB_DIR, reqUser, canEditZone, zoneDenyMsg, canApprove, isAdmin,
          broadcast, signName, mailTransporter, mailShell, mailFrom, baseUrl } = deps;
  // ชื่อเครื่อง — ใบทั้งไลน์ (AUTO2) ไม่มีใน MACHINES ใช้ชื่อของไลน์
  const machineName = (code) => (SETUP_LINES[code] ? SETUP_LINES[code].name : deps.machineName(code));
  const CUR = loadFormFile(FORMS_FILE);
  const FORMS = CUR.forms;
  const PREV = loadPrevForms();
  function verOf(r) {
    if (r.fv === CUR.at || !PREV.length) return CUR;
    return (r.fv && PREV.find((v) => v.at === r.fv)) || (r.fv ? CUR : PREV[0]);
  }
  const formOf = (r) => verOf(r).forms[r.form] || FORMS[r.form];
  // ข้อที่ลงค่าหลายช่อง (Commu Counter Slot0-3 · Cutting ระยะใช้งาน Router หัว 0/1/2 · Master Leakage OK/NG) เก็บคีย์ "<ข้อ>#<ลำดับช่อง>"
  const keysOf = (list) => list.flatMap((it) => (it.slots ? it.slots.map((_, i) => `${it.no}#${i}`) : [it.no]));
  const isNum = (v) => isFinite(parseFloat(String(v).replace(/,/g, ""))) && /^[-+]?[\d.,]+$/.test(String(v).trim());

  /* ---------- รูปของข้อ Probe pin (5 ต.ค. 2026) ----------
   * หน้างาน: "ค่าที่กรอกของ Engineer ใน Change model อ่ะ เฉพาะพวก Probe Pin ให้ถ่ายรูปด้วย"
   * ข้อที่โดน = "ตรวจสอบ Couter" (เลขนับของ fixture = จำนวนครั้งที่ Probe pin ถูกใช้ · ใบจริงสะกด Couter)
   *            + "ตรวจสอบ Probe pin" — ICT / FCT / COMMU / RUNIN · ไม่โดน "เคลียร์ Couter pass rate" / Pin support / Socket pin
   * ใส่ค่าแล้ว (ไม่ใช่ "-") = ต้องมีรูปอย่างน้อย 1 รูปของคอลัมน์นั้น (ก่อนใช้ / หลังใช้) ถึงจะส่งต่อได้ (problemsOf)
   * เก็บ r.eng.shots["before:1"] = [ชื่อไฟล์] ใน check_images/ ที่เดียวกับรูป Daily/PM (deps.saveShots / dropShots)
   * ⚠ ต้องตรงกับ SU_SHOT_RE ใน public/setup.js */
  /* 5 ต.ค. 2026 (รอบ 2) หน้างาน: "เอาแค่ตัวเลขพอที่ต้องใส่ Probe Pin" — ข้อ O/X "ตรวจสอบ Probe pin" ไม่ต้องมีรูปแล้ว
   * เหลือเฉพาะข้อที่ลงตัวเลข (it.num) = "ตรวจสอบ Couter" เลขนับ Probe pin ของ fixture (ICT / FCT / COMMU) */
  const SHOT_RE = /^ตรวจสอบ\s*cou?n?ter$/i;
  const needShot = (it) => !!it.num && SHOT_RE.test(String(it.name || "").trim());
  /* Counter "หลังใช้งาน" = ช่องถมดำในใบจริง ไม่ต้องตรวจ — ทุกใบ (5 ต.ค. 2026 หน้างาน: "หลังการใช้งาน Counter มันถมดำนะ")
   * ไฟล์ .xls ถมเทาไว้เฉพาะแท็บ ICT (ตัวถอดจับได้เป็น noAfter) · FCT / COMMU ในไฟล์ไม่ได้ถม แต่ใบที่ใช้จริงถม
   * → ตั้งที่นี่ตอนโหลด ไม่ได้แก้ setup_forms.json (ถอดใหม่จากไฟล์เมื่อไรก็ยังถูก) · หน้าเว็บได้ forms จาก /api/setup/config ตัวเดียวกัน */
  [CUR, ...PREV].forEach((v) => Object.values(v.forms).forEach((f) => (f.items || []).forEach((it) => { if (needShot(it)) it.noAfter = true; })));
  const SHOT_KEY_RE = /^(before|after):[\w.\-]{1,10}$/;
  const filesOf = (shots) => Object.values(shots || {}).flat().filter((x) => typeof x === "string");

  /* ---------- ที่เก็บ ----------
   * notify    = { <พื้นที่>: { eng, prod, teams, on } } ผู้รับแจ้งเตือนของใบขอ Setup (ตั้งจากหน้า /setup → 🔔 แจ้งเตือน)
   * notifyLog = ผลส่งล่าสุด 30 รายการ — ให้หน้าเว็บบอกได้ว่าส่งถึงไหม ไม่ใช่ส่งแล้วเงียบ */
  const FILE = path.join(DB_DIR, "setup.json");
  const KEYS = ["reqs", "seq", "models", "names", "notify", "notifyLog", "tech"];
  let S = { reqs: [], seq: 0, models: {}, names: [], notify: {}, notifyLog: [], tech: {} };
  let rows = null;                     // rowStore ของใบ Setup (SQLite เท่านั้น)
  const kvSaved = new Map();           // setup_kv ที่เขียนไว้ล่าสุด — ไม่เปลี่ยนไม่เขียนซ้ำ
  function load() {
    let kv = {};
    if (USE_SQLITE) {
      db.exec("CREATE TABLE IF NOT EXISTS setup_kv (k TEXT PRIMARY KEY, v TEXT);");
      db.prepare("SELECT k,v FROM setup_kv").all().forEach((r) => { try { kv[r.k] = JSON.parse(r.v); kvSaved.set(r.k, r.v); } catch {} });
      /* ใบ Setup แถวละใบในตาราง setup_rows (16 พ.ย. 2026 — มองอนาคต 10 ปี: ~1,400 ใบ/ปี = ก้อน ~26 MB ใน 10 ปี
       * เขียนใหม่ทั้งก้อนทุกขั้นของทุกใบ) · ก้อนเดิม setup_kv.reqs ไม่ลบ ไม่เขียนทับอีก = จุดย้อนกลับ · ดู rowstore.js */
      rows = rowStore(db, "setup_rows");
      kv.reqs = rows.load(kv.reqs || []);
    } else {
      try { kv = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch {}
    }
    S = { reqs: kv.reqs || [], seq: kv.seq || 0, models: kv.models || {}, names: kv.names || [],
          notify: kv.notify || {}, notifyLog: kv.notifyLog || [], tech: kv.tech || {} };
  }
  /* ids = id ใบที่เปลี่ยน (เร็ว — ทางหลักส่งมาเสมอ) · [] = ไม่มีใบเปลี่ยน (ตั้งค่า/สถานะช่าง) · ไม่ส่ง = เทียบทุกใบ (ถูกเสมอ ใช้กับงานรอบ ๆ) */
  function save(ids) {
    if (USE_SQLITE) {
      const ins = db.prepare("INSERT OR REPLACE INTO setup_kv(k,v) VALUES(?,?)");
      if (rows) rows.save(S.reqs, ids);
      KEYS.filter((k) => !(rows && k === "reqs")).forEach((k) => {
        const j = JSON.stringify(S[k]);
        if (kvSaved.get(k) !== j) { ins.run(k, j); kvSaved.set(k, j); }
      });
    } else fs.writeFileSync(FILE, JSON.stringify(S, null, 1), "utf8");
  }
  load();
  console.log(`  [setup] ใบขอ Setup ${S.reqs.length} ใบ · รุ่นที่จำไว้ ${Object.keys(S.models).length} รุ่น · ฟอร์ม ${Object.keys(FORMS).join("/") || "ไม่มี"}`);

  /* ---------- ของช่วย ---------- */
  const str = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n || NAME_MAX);
  const text = (v) => String(v == null ? "" : v).trim().slice(0, TEXT_MAX);
  const now = () => new Date().toISOString();
  const zoneOf = (req) => str((req.query && req.query.zone) || (req.body && req.body.zone) || "AUTOMATION", 30);
  // พื้นที่ที่มีใบขอ Setup — เครื่องของ SETUP_FROM_ZONE อ่านสดจากพื้นที่ต้นทาง (เพิ่ม/ซ่อนเครื่องจากเว็บแล้วตามเอง)
  const hasSetup = (zone) => !!(SETUP_MACHINES[zone] || SETUP_FROM_ZONE[zone]);
  const setupZones = () => [...Object.keys(SETUP_MACHINES), ...Object.keys(SETUP_FROM_ZONE)];
  const machinesOf = (zone) => {
    if (SETUP_MACHINES[zone]) return SETUP_MACHINES[zone];
    const F = SETUP_FROM_ZONE[zone];
    if (!F || !deps.zoneMachines || !FORMS[F.form]) return {};
    const out = {};
    deps.zoneMachines(F.zone).forEach((m) => { out[m.code] = F.form; });
    return out;
  };
  const groupsOf = (zone) => SETUP_GROUPS[zone] || {};
  const modelKey = (m) => str(m).toUpperCase();
  // บัญชีฝ่ายผลิตที่อนุมัติแล้ว (dept PROD — role ยังเป็น guest · 23 ต.ค. 2026) = ใช้ชื่อจริงจากบัญชี ไม่ใช่ชื่อที่พิมพ์
  const who = (u, typed) => (u && !u.guest && (u.role !== "guest" || (u.dept === "PROD" && u.approved)) ? signName(u) : str(typed));
  const logIt = (r, by, what) => { (r.log = r.log || []).push({ at: now(), by, what }); };
  const findReq = (id) => S.reqs.find((r) => r.id === +id);
  /* พื้นที่ที่ขั้นของ Production ไม่ต้องล็อกอิน (24 พ.ย. 2026 หน้างาน: "แจ้งช่างไม่ต้อง login setup ด้วยของ sis")
   * ขอ Setup = พิมพ์ชื่อแทน User + รหัส · ตรวจรับ / จบการผลิต / ยกเลิก (ก่อนช่างรับ) = พิมพ์ชื่อ (ด่านกลาง server.js ถาม noLoginReq)
   * งานของช่าง / ENG ยังต้องล็อกอินเหมือนเดิม */
  const NOLOGIN_ZONES = ["SIS"];
  /* อนุมัติอัตโนมัติ (30 ต.ค. 2026 — หน้างาน: "approve Auto ตามที่คนมาเช็คหลังใช้เครื่องเลย")
   * ช่างกด "เช็คหลังใช้งานเสร็จ" = ใบจบเลย ชื่อผู้อนุมัติ = คนที่เช็คหลังใช้งาน (ช่อง Engineer approved ในใบจริงลงชื่อนี้)
   * ใบที่ไม่มีเช็คหลังใช้งาน (AUTO2) = จบการผลิตแล้วจบใบเลย ผู้อนุมัติ = คนที่เช็คตอน Setup
   * หัวหน้ายัง "ตีกลับ" ใบที่จบแล้วได้ (กลับไปรอเช็คหลังใช้งาน) · สถานะ approve ยังอยู่ในระบบเผื่อของเก่า แต่ไม่มีใบใหม่ไปค้างแล้ว */
  const checkerOf = (r) => (r.people || {}).afterBy || (r.eng || {}).checkBy || (r.eng || {}).setupBy || (r.people || {}).finishBy || "";
  function autoApprove(r, by, at, why) {
    r.status = "done"; r.times.approveAt = at; r.people.approveBy = by; r.rejectNote = "";
    logIt(r, by, `อนุมัติอัตโนมัติ — ${why}`);
  }
  // ใบที่ค้าง "รอ ENG อนุมัติ" อยู่ก่อนเปลี่ยนกติกา = อนุมัติในชื่อคนที่เช็คหลังใช้งาน (ครั้งเดียวตอนเปิด server)
  {
    const stuck = S.reqs.filter((r) => r.status === "approve");
    stuck.forEach((r) => autoApprove(r, checkerOf(r) || "-", r.times.afterAt || r.times.endAt || now(), "เปลี่ยนกติกาเป็นอนุมัติตามคนเช็คหลังใช้งาน"));
    if (stuck.length) { save(); console.log(`  [setup] อนุมัติอัตโนมัติใบที่ค้างรออนุมัติ ${stuck.length} ใบ (#${stuck.map((r) => r.id).join(", #")})`); }
  }
  /* ตรวจรับ + เริ่มผลิตอัตโนมัติ (31 ต.ค. 2026 — หน้างาน: "PRODUCTION บอกว่าคนไม่พอ … เมื่อช่างเช็คเสร็จ ให้มันทำ Accept Start production ไปเลย
   * จะได้เวลาที่ชัดเจนกว่าเขาจะมากดนาน") — ช่างกด "✓ Setup เสร็จ" (สแกน QR แล้ว) = running ทันที
   * เวลาเริ่มผลิต (confirmAt) = เวลา Setup เสร็จ · ชื่อผู้ตรวจรับ (ช่อง Production check and confirm ในใบจริง) = ผู้ขอ Setup ของใบนั้น
   * ขั้น confirm ยังอยู่ในระบบเผื่อของเก่า แต่ไม่มีใบใหม่ไปค้างแล้ว */
  function autoStart(r, at, why) {
    const by = (r.prod || {}).requestBy || "-";
    r.status = "running"; r.times.confirmAt = at; r.people.confirmBy = by;
    logIt(r, by, `Production ตรวจรับอัตโนมัติ เริ่มผลิต — ${why}`);
    const m = S.models[modelKey(r.prod.toModel)]; if (m) m.count = (m.count || 0) + 1;   // = countUp (ประกาศทีหลัง)
  }
  {
    const stuck = S.reqs.filter((r) => r.status === "confirm");
    stuck.forEach((r) => autoStart(r, r.times.finishAt || now(), "เปลี่ยนกติกาเป็นเริ่มผลิตทันทีที่ Setup เสร็จ"));
    if (stuck.length) { save(); console.log(`  [setup] เริ่มผลิตอัตโนมัติใบที่ค้างรอตรวจรับ ${stuck.length} ใบ (#${stuck.map((r) => r.id).join(", #")})`); }
  }

  /* รุ่นที่เครื่องกำลังผลิตอยู่ = toModel ของใบล่าสุดที่ Production ตรวจรับแล้ว
   * ใบที่ยังไม่ตรวจรับ (req/setting/confirm) = เครื่องยังเดินรุ่นเดิม (fromModel) กำลังจะเปลี่ยนเป็น toModel */
  function currentOf(zone) {
    const out = {};
    // จัดกลุ่มใบตามเครื่องรอบเดียว — FIXTURE มี 260 เครื่อง กรองทั้งก้อนเครื่องละรอบ = ช้าเกินจำเป็น
    const by = {};
    S.reqs.forEach((r) => { if (r.status !== "cancelled") (by[r.machine] = by[r.machine] || []).push(r); });
    Object.keys(machinesOf(zone)).forEach((code) => {
      const list = (by[code] || []).sort((a, b) => b.id - a.id);
      const last = list[0];
      if (!last) { out[code] = null; return; }
      const started = list.find((r) => r.times && r.times.confirmAt);
      out[code] = {
        model: OPEN_ST.includes(last.status) ? (last.prod.fromModel || (started ? started.prod.toModel : "")) : last.prod.toModel,
        pcbName: started ? started.prod.pcbName : "", customer: started ? started.prod.customer : "",
        reqId: last.id, status: last.status, changingTo: OPEN_ST.includes(last.status) ? last.prod.toModel : "",
      };
    });
    return out;
  }
  function remember(r) {
    const k = modelKey(r.prod.toModel);
    if (!k) return;
    const m = S.models[k] || { model: r.prod.toModel, count: 0, eng: {} };
    m.model = r.prod.toModel;
    if (r.prod.pcbName) m.pcbName = r.prod.pcbName;
    if (r.prod.customer) m.customer = r.prod.customer;
    m.lastAt = now(); m.lastMachine = r.machine;
    S.models[k] = m;
    const nm = r.prod.requestBy;
    if (nm) S.names = [nm, ...S.names.filter((x) => x !== nm)].slice(0, 60);
  }
  // ค่าที่ช่างกรอกฝั่ง FOR ENGINEER จำแยกตาม "รุ่น + แท็บใบ" — รุ่นเดียวกันบน ICT กับ FCT ใช้ fixture/โปรแกรมคนละตัว
  function rememberEng(r) {
    const k = modelKey(r.prod.toModel);
    if (!k || !S.models[k]) return;
    const e = r.eng || {};
    const keep = {};
    ["fixtureName", "sn", "programName", "rev", "swVersion"].forEach((f) => { if (e[f]) keep[f] = e[f]; });
    /* เลขครั้งก่อน (Counter ของตารางก่อนใช้งาน · จำนวนแผ่นใน Set up check คีย์ "s<ข้อ>")
     * หน้าเว็บโชว์เป็นตัวอย่างจาง ๆ ในช่อง ไม่เติมเป็นค่า — เลขพวกนี้เปลี่ยนทุกครั้ง (22 ก.ย. 2026 รอบ 2) */
    const f = formOf(r) || { items: [], setup: [] };
    const nums = {};
    f.items.filter((it) => it.num && it.kind !== "master").forEach((it) => keysOf([it]).forEach((k) => {
      const v = (e.before || {})[k]; if (v && v !== "-") nums[k] = v;
    }));
    f.setup.forEach((s) => { const v = (e.setup || {})[s.no]; if (s.kind === "pieces" && v) nums["s" + s.no] = v; });
    if (Object.keys(nums).length) keep.nums = nums;
    if (!Object.keys(keep).length) return;
    S.models[k].eng = S.models[k].eng || {};
    S.models[k].eng[r.form] = { ...keep, at: now(), machine: r.machine };
  }
  function countUp(r) { const m = S.models[modelKey(r.prod.toModel)]; if (m) m.count = (m.count || 0) + 1; }
  /* รุ่นที่จำไว้ + ชื่อผู้ขอ แยกตามพื้นที่ (18 พ.ย. 2026 — หน้างาน: "ใบ setup ของแต่ละ ZONE ต้องไม่มีข้อมูลของ ZONE อื่นของ PRODUCTION ขึ้นมาสิ")
   * S.models เก็บรวมทั้งโรงงาน คีย์ = ชื่อรุ่น รุ่นเดียวกันอาจใช้หลายพื้นที่ — PCB / ลูกค้า / จำนวนครั้ง จึงประกอบจากใบของพื้นที่นั้นเท่านั้น
   * ค่าของช่าง (m.eng) แยกตามแท็บใบอยู่แล้ว ส่งทุกแท็บที่เครื่องของพื้นที่นี้ใช้ (ใบที่เคยกรอกอาจถูกลบไปแล้ว แต่ค่าที่จำไว้ยังต้องเติมให้ได้)
   * m.off[พื้นที่] = เลขใบล่าสุดตอนหัวหน้ากดลบรุ่นในพื้นที่นั้น — ไม่นับใบก่อนหน้านั้น พื้นที่อื่นที่ใช้รุ่นเดียวกันไม่โดนลบตาม */
  function modelsOf(zone) {
    const out = new Map(), forms = new Set(Object.values(machinesOf(zone)));
    S.reqs.filter((r) => r.zone === zone).sort((a, b) => a.id - b.id).forEach((r) => {
      const k = modelKey(r.prod.toModel), src = S.models[k];
      if (!k || !src || r.id <= ((src.off || {})[zone] || 0)) return;
      const m = out.get(k) || { model: r.prod.toModel, count: 0, eng: {} };
      m.model = r.prod.toModel;
      if (r.prod.pcbName) m.pcbName = r.prod.pcbName;
      if (r.prod.customer) m.customer = r.prod.customer;
      if (r.status !== "cancelled" && (r.times || {}).confirmAt) m.count++;
      m.lastAt = r.created_at || (r.times || {}).reqAt || ""; m.lastMachine = r.machine;
      Object.entries(src.eng || {}).forEach(([f, v]) => { if (forms.has(f)) m.eng[f] = v; });
      out.set(k, m);
    });
    return [...out.values()].sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
  }
  const namesOf = (zone) => [...new Set(S.reqs.filter((r) => r.zone === zone).sort((a, b) => b.id - a.id).map((r) => r.prod.requestBy).filter(Boolean))].slice(0, 60);
  // ใบที่ใช้ฟอร์มรุ่นก่อน ส่งฟอร์มของมันไปด้วย (หน้าเว็บได้ /api/setup/config แต่รุ่นปัจจุบัน)
  const groupName = (r) => (r.group && groupsOf(r.zone)[r.group] ? groupsOf(r.zone)[r.group].name : "");
  const pub = (r) => ({ ...r, machineName: machineName(r.machine), ...(r.group ? { groupName: groupName(r) } : {}), ...(verOf(r) !== CUR && formOf(r) ? { formDef: formOf(r) } : {}) });

  /* ---------- ตรวจความครบของผลที่ช่างกรอก ----------
   * phase "before" = ก่อนส่งให้ Production ตรวจรับ · "after" = ก่อนส่ง ENG อนุมัติ
   * คืน [] = ผ่าน · ข้อความในอาเรย์ = เหตุผลที่ยังส่งต่อไม่ได้ (โชว์ให้ช่างเห็นทุกข้อพร้อมกัน) */
  function problemsOf(r, phase) {
    const f = formOf(r);
    if (!f) return ["ไม่พบฟอร์มของเครื่องนี้"];
    // ใบที่ไม่มีคอลัมน์หลังใช้งาน (AUTO2) — ตีกลับแล้วส่งใหม่ = ตรวจเหมือนก่อนใช้งาน
    if (phase === "after" && f.noAfterPhase) phase = "before";
    const e = r.eng || {};
    const out = [];
    const col = phase === "after" ? (e.after || {}) : (e.before || {});
    const shotOk = (it) => ((e.shots || {})[`${phase === "after" ? "after" : "before"}:${it.no}`] || []).length > 0;
    let needFix = false;
    f.items.forEach((it) => {
      if (phase === "after" && it.noAfter) return;
      const lbl = `ข้อ ${it.disp || it.no} ${it.name}`;
      if (it.slots) {                                        // ลงหลายช่อง (Slot0-3 · หัว 0/1/2 · Master OK/NG)
        let any = false;
        it.slots.forEach((s, i) => {
          const v = str(col[`${it.no}#${i}`], 20), L = `${lbl} (${s})`;
          if (!v) { out.push(`${L} — ยังไม่ได้${it.kind === "master" ? "ยืนยันผล" : "ลงค่า"}`); return; }
          if (it.kind === "master") {
            // "ไม่มี Master" ส่งได้ (30 ต.ค. 2026 หน้างาน: "ทำให้สามารถกดบันทึกได้ถ้าไม่มี Master เพราะบางอันยังใหม่เลยไม่มี") — ลงใบจริงว่า "ไม่มี Master"
            if (v !== "NONE" && v !== it.expect[i]) out.push(`${L} — ผลไม่ตรงมาตรฐาน (ต้องได้ ${it.expect[i]}) ได้ ${v}`);
            return;
          }
          if (v !== "-") { any = true; if (!isNum(v)) out.push(`${L} — ต้องลงเป็นตัวเลข`); }
        });
        /* ข้อหลายช่อง = รูปเท่าจำนวนช่องที่ลงค่า (4 พ.ย. 2026 หน้างาน: "setup Commu ต้องถ่าย 4 รูปนะ") ช่องที่ใส่ "-" ไม่นับ */
        if (any && needShot(it)) {
          const need = it.slots.filter((_, i) => { const x = str(col[`${it.no}#${i}`], 20); return x && x !== "-"; }).length;
          const have = ((e.shots || {})[`${phase === "after" ? "after" : "before"}:${it.no}`] || []).length;
          if (have < need) out.push(`${lbl} — ต้องถ่ายรูปแนบ ${need} รูป ช่องละ 1 รูป (มีแล้ว ${have} รูป)`);
        }
        return;
      }
      const v = str(col[it.no], 20);
      if (!v) { out.push(`${lbl} — ยังไม่ได้${it.num ? "ลงค่า" : "ตรวจ"}`); return; }
      if (it.num) {
        if (v !== "-" && !isNum(v)) out.push(`${lbl} — ต้องลงเป็นตัวเลข`);
        // ค่ามีสเปกในใบ (AUTO2 Vacuum 0.4 - 0.6 Mpa · น้ำหนักกาว 1.06 - 1.16 g) — นอกสเปก = ใช้งานไม่ได้ เหมือน X
        else if (v !== "-" && it.min != null && phase !== "after") {
          const n = parseFloat(v.replace(/,/g, ""));
          if (n < it.min || n > it.max) out.push(`${lbl} — ${v} ${it.unit || ""} อยู่นอกสเปก ${it.min} - ${it.max} ${it.unit || ""}: ปรับให้อยู่ในสเปกก่อน`);
        }
        if (v !== "-" && needShot(it) && !shotOk(it)) out.push(`${lbl} — ต้องถ่ายรูปแนบ (ข้อ Probe pin)`);
        return;
      }
      if (v !== "-" && needShot(it) && !shotOk(it)) out.push(`${lbl} — ต้องถ่ายรูปแนบ (ข้อ Probe pin)`);
      if (!SYM.includes(v)) { out.push(`${lbl} — ค่าไม่ถูกต้อง (${v})`); return; }
      if (v === "X" && phase !== "after") out.push(`${lbl} — ผิดปกติ ใช้งานไม่ได้: แก้ก่อน แล้วเปลี่ยนเป็น ⊗`);
      if (v === "X" || v === "⊗") needFix = true;
    });
    if (needFix && !(str(e.problem, TEXT_MAX) && str(e.fix, TEXT_MAX)))
      out.push("มีข้อผิดปกติ — กรอก \"ปัญหาที่พบ\" และ \"วิธีแก้ไข\" ด้วย");
    if (phase === "after") return out;
    // ใบ AUTO2 ไม่มีช่อง Program / Fixture ในส่วน ENGINEER — บังคับเฉพาะใบที่มีช่องนั้น
    const fl = f.fieldLabels || {};
    if (f.engFields.includes("programName") && !str(e.programName)) out.push(`ยังไม่ได้กรอก ${fl.programName || "Program name"}`);
    if (f.engFields.includes("fixtureName") && !str(e.fixtureName)) out.push(`ยังไม่ได้กรอก ${fl.fixtureName || "Fixture name"}`);
    const su = e.setup || {};
    f.setup.forEach((s) => {
      const v = str(su[s.no], 20);
      const lbl = `ข้อ ${s.no} ${s.name}`;
      if (s.kind === "masterOk" || s.kind === "masterNg") {
        if (!v) out.push(`${lbl} — ยังไม่ได้ยืนยันผล`);
        else if (v === "NONE") { /* ไม่มี Master (รุ่นใหม่ยังไม่ได้ทำ) = ส่งได้ · 30 ต.ค. 2026 */ }
        else if (v !== (s.kind === "masterOk" ? "OK" : "NG")) out.push(`${lbl} — ผลไม่ตรงมาตรฐาน (${s.std}) ได้ ${v}`);
      } else if (s.kind === "pieces") {
        const n = parseFloat(v.replace(/,/g, ""));
        if (!isFinite(n)) out.push(`${lbl} — ลงจำนวนแผ่นเป็นตัวเลข`);
        else if (!(n > 3)) out.push(`${lbl} — ต้องมากกว่า 3 แผ่น (ได้ ${n})`);
      } else if (v !== "O") out.push(`${lbl} — ${v ? "ผิดปกติ" : "ยังไม่ได้ตรวจ"} (${s.std})`);
    });
    return out;
  }
  // รับเฉพาะช่องที่ฟอร์มนั้นมี — กันคนยิง API ใส่ขยะเข้ามา และกันค่าเก่าหายเมื่อหน้าเว็บส่งมาไม่ครบ (เติมทับ ไม่สร้างใหม่)
  function mergeEng(r, b) {
    const f = formOf(r) || { items: [], setup: [] };
    const e = { ...(r.eng || {}) };
    ["fixtureName", "sn", "programName", "rev", "swVersion", "setupBy", "checkBy"].forEach((k) => {
      if (b[k] !== undefined) e[k] = str(b[k]);
    });
    ["problem", "fix", "note"].forEach((k) => { if (b[k] !== undefined) e[k] = text(b[k]); });
    const pick = (src, keys, old) => {
      if (!src || typeof src !== "object") return old || {};
      const o = { ...(old || {}) };
      keys.forEach((k) => { if (src[k] !== undefined) o[k] = str(src[k], 20); });
      return o;
    };
    e.before = pick(b.before, keysOf(f.items), e.before);
    e.after = pick(b.after, keysOf(f.items), e.after);
    e.setup = pick(b.setup, keysOf(f.setup), e.setup);
    if (Array.isArray(b.ngSteps)) e.ngSteps = b.ngSteps.slice(0, 40).map((x) => str(x, 40));
    r.eng = e;
  }

  /* ---------- แจ้งเตือนเข้ามือถือ (22 ก.ย. 2026) ----------
   * หน้างาน: "จะทำยังไงให้ Engineer รู้ คือต้องนั่งหน้าคอมตลอดอ่ะสิ" — กระดิ่งในหน้าเว็บต้องมีคนเปิดจอค้าง
   * จึงส่งออกไปทางที่มือถือเด้งเอง 2 ทาง (ตั้งแยกรายพื้นที่):
   *   เมล  — ใช้ SMTP ตัวเดียวกับเมลอื่นของระบบ (ตั้งที่ /settings) หน้าตาเดียวกัน (mailShell)
   *   Teams — Workflows/Incoming webhook ของช่องทีม (ใส่ URL ช่องเดียว) ส่ง Adaptive Card
   * ใครได้อะไร:  req (Production ขอ) → ช่าง · after (จบการผลิต รอเช็คหลังใช้) → ช่าง ·
   *             confirm (Setup เสร็จ = เริ่มผลิตอัตโนมัติแล้ว · 31 ต.ค. 2026) → Production
   * ⚠ ส่งแบบไม่รอ (fire-and-forget) — เมลช้า/ล่ม ต้องไม่ทำให้ปุ่ม "ขอ Setup" ค้าง
   * ⚠ ลิงก์ในข้อความพาไปที่ใบนั้นเลย (?id=) — ต้องอยู่ในวง LAN เดียวกับ server ถึงจะเปิดได้ */
  const EV = {
    req:     { to: "eng",  icon: "🔔", title: (r) => `Production ขอ Setup ${r.machineLabel || machineName(r.machine)} → ${r.prod.toModel}`, color: "#b91c1c" },
    after:   { to: "eng",  icon: "🧰", title: (r) => `รอเช็คหลังใช้งาน ${r.machineLabel || machineName(r.machine)} · ${r.prod.toModel}`, color: "#7e22ce" },
    confirm: { to: "prod", icon: "✋", title: (r) => `Setup เสร็จแล้ว เริ่มผลิตได้ ${machineName(r.machine)} → ${r.prod.toModel}`, color: "#1d4ed8" },
  };
  const splitMails = (s) => String(s || "").split(/[,;\s]+/).map((x) => x.trim()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
  function notifyCfg(zone) {
    const c = S.notify[zone] || {};
    return { on: c.on !== false, eng: c.eng || "", prod: c.prod || "", teams: c.teams || "" };
  }
  function logNotify(entry) {
    S.notifyLog.unshift({ at: now(), ...entry });
    S.notifyLog = S.notifyLog.slice(0, 30);
    save([]);
  }
  function linkOf(r) { return `${(baseUrl && baseUrl()) || ""}/setup?zone=${encodeURIComponent(r.zone)}&id=${r.id}`; }
  function detailRows(r) {
    const p = r.prod || {};
    return [["เครื่อง", r.machineLabel || machineName(r.machine)], ["จากรุ่น", p.fromModel || "—"], ["เปลี่ยนเป็นรุ่น", p.toModel],
      ["PCB / ลูกค้า", [p.pcbName, p.customer].filter(Boolean).join(" · ") || "—"],
      ["ขอโดย", `${p.requestBy} · ${new Date(r.times.reqAt).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" })}`],
      ...(r.people.acceptBy ? [["ช่าง", r.people.acceptBy]] : [])];
  }
  async function sendMail(to, ev, r) {
    const tp = mailTransporter && mailTransporter();
    if (!tp) throw new Error("ยังไม่ได้ตั้งค่า SMTP (หน้าตั้งค่าระบบ)");
    const e = EV[ev];
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const body = `<table style="border-collapse:collapse;font-size:15px">${detailRows(r).map(([k, v]) =>
      `<tr><td style="padding:5px 16px 5px 0;color:#64748b;white-space:nowrap">${esc(k)}</td><td style="padding:5px 0;font-weight:600">${esc(v)}</td></tr>`).join("")}</table>`;
    await tp.sendMail({
      from: mailFrom(), to: to.join(", "),
      subject: `${e.icon} ${e.title(r)}`,
      html: mailShell({ icon: e.icon, title: e.title(r), sub: `ใบขอ Setup #${r.id} · ${r.zone}`, color: e.color,
        body, link: linkOf(r), linkText: "เปิดใบนี้",
        note: "แจ้งเตือนอัตโนมัติจากระบบใบขอ Setup — ตั้งผู้รับได้ที่หน้า Setup → 🔔 แจ้งเตือน" }),
    });
  }
  async function sendTeams(url, ev, r) {
    const e = EV[ev];
    const card = {
      type: "message",
      attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", content: {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json", type: "AdaptiveCard", version: "1.4",
        body: [
          { type: "TextBlock", text: `${e.icon} ${e.title(r)}`, weight: "Bolder", size: "Medium", wrap: true },
          { type: "FactSet", facts: detailRows(r).map(([title, value]) => ({ title, value: String(value) })) },
        ],
        actions: [{ type: "Action.OpenUrl", title: "เปิดใบนี้", url: linkOf(r) }],
      } }],
    };
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(card),
      signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Teams ตอบกลับ ${res.status}`);
  }
  // ส่งจริง — คืนผลรายช่องทาง (ใช้ทั้งตอนเกิดเหตุการณ์และปุ่ม "ทดสอบส่ง")
  async function deliver(ev, r, cfg) {
    const out = [];
    const to = splitMails(cfg[EV[ev].to]);
    if (to.length) {
      try { await sendMail(to, ev, r); out.push({ ch: "mail", ok: true, to: to.join(", ") }); }
      catch (e) { out.push({ ch: "mail", ok: false, to: to.join(", "), error: e.message }); }
    }
    // Teams ช่องเดียวต่อพื้นที่ — ทั้งช่างและ Production เห็นในช่องทีมเดียวกัน
    if (cfg.teams) {
      try { await sendTeams(cfg.teams, ev, r); out.push({ ch: "teams", ok: true }); }
      catch (e) { out.push({ ch: "teams", ok: false, error: e.message }); }
    }
    return out;
  }
  function notify(ev, r) {
    const cfg = notifyCfg(r.zone);
    if (!cfg.on || !EV[ev]) return;
    deliver(ev, r, cfg).then((out) => {
      if (!out.length) return;
      out.forEach((o) => console.log(`[setup-notify] #${r.id} ${ev} ${o.ch} ${o.ok ? "ส่งแล้ว" : "ไม่สำเร็จ: " + o.error}`));
      logNotify({ id: r.id, ev, zone: r.zone, results: out });
    }).catch((e) => console.log("[setup-notify] error:", e.message));
  }

  /* ---------- หน้าเว็บ ---------- */
  app.get("/setup", (req, res) => res.sendFile(path.join(__dirname, "public", "setup.html")));

  // ตั้งค่าผู้รับแจ้งเตือน — ดูได้หัวหน้า/ผู้ดูแล · แก้ได้เฉพาะผู้ดูแล (กติกาเดียวกับหน้าตั้งค่าเมลของระบบ)
  app.get("/api/setup/notify", (req, res) => {
    const u = reqUser(req);
    if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
    const zone = zoneOf(req);
    res.json({ zone, ...notifyCfg(zone), smtp: !!(mailTransporter && mailTransporter()), canEdit: !!isAdmin(u),
      log: S.notifyLog.filter((x) => x.zone === zone).slice(0, 10) });
  });
  app.post("/api/setup/notify", (req, res) => {
    const u = reqUser(req);
    if (!isAdmin(u)) return res.status(403).json({ error: "แก้ผู้รับแจ้งเตือนได้เฉพาะผู้ดูแลระบบ" });
    const b = req.body || {};
    const zone = zoneOf(req);
    const teams = str(b.teams, 1000);
    if (teams && !/^https:\/\//i.test(teams)) return res.status(400).json({ error: "ลิงก์ Teams ต้องขึ้นต้นด้วย https://" });
    const bad = [...String(b.eng || "").split(/[,;\s]+/), ...String(b.prod || "").split(/[,;\s]+/)]
      .map((x) => x.trim()).filter((x) => x && !splitMails(x).length);
    if (bad.length) return res.status(400).json({ error: `อีเมลไม่ถูกรูปแบบ: ${bad.join(", ")}` });
    S.notify[zone] = { on: b.on !== false, eng: splitMails(b.eng).join(", "), prod: splitMails(b.prod).join(", "), teams };
    save([]);
    console.log(`[setup-notify] ${u.username} ตั้งผู้รับของ ${zone}: ช่าง ${splitMails(b.eng).length} · Production ${splitMails(b.prod).length} · Teams ${teams ? "มี" : "ไม่มี"}`);
    res.json({ ok: true, ...notifyCfg(zone) });
  });
  // ปุ่ม "ทดสอบส่ง" — ส่งจริงไปผู้รับที่ตั้งไว้ ด้วยใบตัวอย่าง (ไม่ได้สร้างใบจริงในระบบ)
  app.post("/api/setup/notify/test", async (req, res) => {
    const u = reqUser(req);
    if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
    const zone = zoneOf(req);
    const cfg = notifyCfg(zone);
    const m = Object.keys(machinesOf(zone))[0] || "";
    const fake = { id: 0, zone, machine: m, prod: { fromModel: "TEST-OLD", toModel: "TEST-MODEL", pcbName: "", customer: "",
      requestBy: `${signName(u)} (ทดสอบ)` }, times: { reqAt: now() }, people: {} };
    const out = [];
    for (const ev of ["req", "confirm"]) (await deliver(ev, fake, cfg)).forEach((o) => out.push({ ev, ...o }));
    if (!out.length) return res.status(400).json({ error: "ยังไม่ได้ใส่อีเมลหรือลิงก์ Teams" });
    logNotify({ id: 0, ev: "test", zone, results: out });
    res.json({ ok: out.every((o) => o.ok), results: out });
  });

  app.get("/api/setup/config", (req, res) => {
    const zone = zoneOf(req);
    const mm = machinesOf(zone);
    const forms = {};
    Object.values(mm).forEach((f) => { if (FORMS[f]) forms[f] = FORMS[f]; });
    // alias = สถานีของใบทั้งไลน์ (สแกน QR LOADCAR → ใบ AUTO2 หมวด 1) — หน้า Daily ใช้ตัดสินว่าเครื่องนี้มีปุ่ม "ใบ Setup"
    const alias = {};
    Object.keys(mm).forEach((code) => {
      const L = SETUP_LINES[code];
      if (L) Object.entries(L.stations).forEach(([st, sec]) => { alias[st] = { to: code, sec, name: deps.machineName(st) }; });
    });
    res.json({
      zone, forms, symbols: SYM, statuses: STATUSES, alias,
      waiting: SETUP_WAITING.includes(zone), elsewhere: SETUP_ELSEWHERE[zone] || "", noLogin: NOLOGIN_ZONES.includes(zone),
      groups: Object.entries(groupsOf(zone)).map(([code, g]) => ({ code, name: g.name, machines: g.machines })),
      machines: Object.keys(mm).map((code) => ({ code, name: machineName(code), form: mm[code], line: !!SETUP_LINES[code] })),
      current: currentOf(zone), names: namesOf(zone),
    });
  });

  /* ช่วงที่รุ่นนั้นผลิตจริง = Production ตรวจรับ (confirmAt) → จบการผลิต (endAt) · ยังผลิตอยู่ = ถึงตอนนี้
   * ใบที่ไม่เคยถึงขั้นตรวจรับ (รอรับงาน/กำลัง Setup/ยกเลิก) = ไม่มีช่วงผลิต */
  const runOf = (r) => {
    const t = r.times || {};
    if (!t.confirmAt) return null;
    const end = t.endAt || (r.status === "running" ? now() : t.afterAt || t.approveAt || t.confirmAt);
    return { start: t.confirmAt, end };
  };
  // รายการ — ค่าตั้งต้น = ทุกใบที่ยังไม่จบ + ใบที่จบ/ยกเลิกใน 14 วันล่าสุด
  // runFrom / runTo (YYYY-MM-DD) = ใบที่ "ผลิตอยู่" คาบเกี่ยวช่วงวันนั้น — ปฏิทินรุ่น (30 ต.ค. 2026) · รุ่นที่เริ่มเดือนก่อนแล้วยังผลิตต่อก็ติดมาด้วย
  app.get("/api/setup/reqs", (req, res) => {
    const zone = zoneOf(req);
    const { from, to, machine, all, runFrom, runTo } = req.query;
    const cut = new Date(Date.now() - 14 * 864e5).toISOString();
    let list = S.reqs.filter((r) => r.zone === zone);
    if (machine) list = list.filter((r) => r.machine === machine);
    if (from) list = list.filter((r) => (r.prod.date || "") >= from);
    if (to) list = list.filter((r) => (r.prod.date || "") <= to);
    const dOk = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
    const byRun = dOk(runFrom) && dOk(runTo);
    if (byRun) {
      const a = new Date(runFrom + "T00:00:00").toISOString(), b = new Date(runTo + "T23:59:59.999").toISOString();
      list = list.filter((r) => { const x = runOf(r); return x && x.start <= b && x.end >= a; });
    } else if (!all && !from && !to)
      list = list.filter((r) => !["done", "cancelled"].includes(r.status) || (r.updated_at || "") >= cut);
    list.sort((a, b) => b.id - a.id);
    res.json(list.slice(0, byRun ? 5000 : 500).map(pub));          // ปฏิทิน/รายการรุ่นขอทั้งปี — 500 ใบไม่พอ
  });
  app.get("/api/setup/reqs/:id", (req, res) => {
    const r = findReq(req.params.id);
    if (!r || r.zone !== zoneOf(req)) return res.status(404).json({ error: "ไม่พบใบขอ Setup นี้" });   // เลขใบของพื้นที่อื่น = ไม่เปิดให้ดูจากหน้านี้
    res.json(pub(r));
  });

  /* ---------- Export ลงใบ Setup Requisition จริง (5 ต.ค. 2026) ----------
   * หน้างาน: "มีให้ Export เป็นกระดาษไหม ขอแบบ form เดิมเป๊ะๆ"
   * เติมค่าลงสำเนาของไฟล์ต้นฉบับ (setup_forms.json → source) ผ่าน Excel ตัวเดียวกับ Export ใบเช็ค (deps.fillXls = fillXlsJob)
   * เก็บไว้แท็บเดียวของเครื่องนั้น (keepSheet) — ใบหลายแท็บ (AUTO2 = 3 หน้า) เก็บทุกแท็บ · ตำแหน่งช่องมาจาก extract_setup.py (forms[].cells)
   * 30 ต.ค. 2026 หน้างาน: "ข้อมูลที่กรอกให้อยู่กลางๆ ไม่ต้องริม" — ค่าหัวใบ/ลงชื่อ = รวมช่องว่างหลังป้ายเป็นกล่องเดียว (span) จัดกลาง
   *   (เดิมต่อท้ายป้าย "Date : 05/10/2026" ชิดป้าย) · ฟอร์มรุ่นก่อนไม่มีข้อมูลช่องว่าง = แบบเดิม
   * ⚠ ช่อง Counter หลังใช้งาน (ถมดำ) ไม่เขียน · ใครก็ Export ได้ (ข้อมูลชุดเดียวกับที่หน้าเว็บให้ดูโดยไม่ล็อกอิน) */
  const pad2 = (n) => String(n).padStart(2, "0");
  const dmy = (iso) => { if (!iso) return ""; const d = new Date(iso); return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`; };
  const hm = (iso) => { if (!iso) return ""; const d = new Date(iso); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const durTxt = (a, b) => {
    if (!a || !b) return "";
    const m = Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000));
    return m < 60 ? `${m} นาที` : `${Math.floor(m / 60)} ชม. ${m % 60} นาที`;
  };
  function exportWrites(r, f) {
    const C = f.cells;
    const W = [];
    const S0 = f.sheetIndex || 0;
    const sh = (x) => (x && x.s != null ? x.s : S0);
    const put = (s, row, col, text, extra) => {
      if (row == null || col == null || text == null || String(text).trim() === "") return;
      W.push({ sheet: s, row, col, text: String(text), anchor: 1, ...(extra || {}) });
    };
    // ค่าที่กรอกเองลงช่องว่างหลังป้าย — ' นำหน้า = Excel เก็บเป็นข้อความ (ไม่งั้น "11:40" กลายเป็นเลขเวลา 0.486 · รุ่น 01-900… กลายเป็นวันที่)
    const field = (L, v) => {
      if (!L || !v) return;
      if (L.box != null) put(sh(L), L.r, L.box, "'" + v, { raw: 1, center: 1 });     // กล่องค่าที่ใบตีไว้ (FCT Software version · Cutting To Model)
      else if (L.g0 != null) put(sh(L), L.r, L.g0, "'" + v, { span: L.g1 });         // ช่องว่างหลังป้าย → กล่องเดียว จัดกลาง
      else if (L.end > L.c && L.s == null) put(sh(L), L.r, L.end + 1, "'" + v, { raw: 1 });   // ฟอร์มรุ่นก่อน (ไม่มีข้อมูลช่องว่าง) = แบบเดิม
      else put(sh(L), L.r, L.c, String(L.text).replace(/\s+$/, "") + " " + v, { raw: 1 });
    };
    const e = r.eng || {}, p = r.prod || {}, t = r.times || {}, pe = r.people || {};
    const vals = {
      date: p.date ? p.date.split("-").reverse().join("/") : dmy(t.reqAt), time: p.time || hm(t.reqAt),
      machine: machineName(r.machine), requestBy: p.requestBy, fromModel: p.fromModel, toModel: p.toModel, toModel2: p.toModel,
      pcbName: p.pcbName, fromPcbName: p.fromPcbName, customer: p.customer,
      fixtureName: e.fixtureName, sn: e.sn, programName: e.programName, rev: e.rev, swVersion: e.swVersion,
      startTime: hm(t.acceptAt), finishTime: hm(t.finishAt), totalTime: durTxt(t.acceptAt, t.finishAt),
    };
    Object.entries(C.labels || {}).forEach(([k, L]) => field(L, vals[k]));
    // ตำแหน่งข้อ: ตัวเลข = แถว (ใบแท็บเดียว คอลัมน์กลางหัว ก่อน/หลังใช้) · object = {s, r, c, slots} ของใบที่วางไม่เหมือนกัน
    const posOf = (x) => (x == null ? null : typeof x === "number" ? { s: S0, r: x } : { ...x, s: sh(x) });
    // bs / as = ช่วงกล่องของคอลัมน์ก่อน/หลังใช้ในแถวนั้น → รวมเป็นกล่องเดียวจัดกลาง (ใบชุดใหม่) · ไม่มี = ช่องกลางหัวคอลัมน์แบบเดิม
    const cell = (P, span, col, v) => (span ? put(P.s, P.r, span[0], v, { span: span[1] }) : put(P.s, P.r, col, v));
    f.items.forEach((it) => {
      const P = posOf((C.items || {})[it.no]);
      if (!P) return;
      if (it.slots) {
        (P.slots || []).forEach(([rr, cc], i) => {
          const v = (e.before || {})[`${it.no}#${i}`];
          put(P.s, rr, cc, v === "NONE" ? "ไม่มี Master" : v);
        });
      } else cell(P, P.bs, P.c != null ? P.c : C.bef, (e.before || {})[it.no]);
      if (!it.noAfter && C.aft != null) cell(P, P.as, C.aft, (e.after || {})[it.no]);
    });
    f.setup.forEach((s) => {
      const P = posOf((C.setupRows || {})[s.no]);
      const v = (e.setup || {})[s.no];
      if (P) cell(P, P.bs, P.c != null ? P.c : C.bef, v === "NONE" ? "ไม่มี Master" : v);
    });
    (e.ngSteps || []).forEach((v, i) => { const at = (C.ng || [])[i]; if (at) put(S0, at[0], at[1], v, { raw: 1 }); });
    // ปัญหา / วิธีแก้ — บรรทัดละแถว ล้นจำนวนแถวที่ใบมี = ต่อรวมไว้แถวสุดท้าย
    [["prob", e.problem], ["fix", e.fix]].forEach(([k, txt]) => {
      const S = C[k];
      if (!S || !txt) return;
      const lines = String(txt).split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      const n = S.rows.length;
      if (!n) return;
      const out = lines.length <= n ? lines : [...lines.slice(0, n - 1), lines.slice(n - 1).join("  ")];
      out.forEach((line, i) => put(sh(S), S.rows[i], S.c, line, { raw: 1 }));
    });
    // ลงชื่อ: กล่องใต้ป้าย (Cutting) = ชื่อกลางกล่อง · ป้าย ":" = ช่องว่างทางขวา · กล่องหลายแถว (ICT/FCT) = ป้าย + ขึ้นบรรทัด + ชื่อ จัดกลาง
    const sign = (S, name, date) => {
      if (!S || !name) return;
      const v = date ? `${name}  ${date}` : name;
      if (S.box != null || S.g0 != null) return field(S, v);
      if (S.stack || !String(S.text).trim().endsWith(":")) return put(sh(S), S.r, S.c, `${String(S.text).trim()}\n${v}`, { raw: 1, wrap: 1, center: S.stack ? 1 : 0 });
      put(sh(S), S.r, S.c, `${String(S.text).replace(/\s+$/, "")} ${v}`, { raw: 1 });
    };
    sign(C.setupBy, e.setupBy || pe.finishBy);
    sign(C.checkBy, e.checkBy || pe.afterBy);
    sign(C.confirm, pe.confirmBy, dmy(t.confirmAt));
    sign(C.approve, pe.approveBy, dmy(t.approveAt));
    return W;
  }
  app.get("/api/setup/:id/export", async (req, res) => {
    const r = findReq(req.params.id);
    if (!r) return res.status(404).json({ error: "ไม่พบใบขอ Setup นี้" });
    const f = formOf(r);
    if (!f || !f.cells || f.sheetIndex == null)
      return res.status(400).json({ error: "ใบนี้ยังไม่มีตำแหน่งช่องสำหรับ Export — รัน python zones/AUTOMATION/extract_setup.py แล้วรีสตาร์ท" });
    // ใบที่อยู่ไฟล์แยก (UNLOAD / MILLING / AUTO2) มี source ของตัวเอง · ใบอื่นใช้ไฟล์ Setup Requisition ตัวรวมของรุ่นฟอร์มนั้น
    const src = f.source || verOf(r).source;
    if (!deps.fillXls || !src) return res.status(500).json({ error: "Export ยังไม่พร้อมบนเครื่องนี้" });
    const tpl = path.join(path.dirname(FORMS_FILE), "..", "..", src);
    const keep = Array.isArray(f.sheets) ? {} : { keepSheet: f.sheetIndex };          // ใบหลายแท็บ = ไม่ลบแท็บไหน
    const out = await deps.fillXls({ template: tpl, writes: exportWrites(r, f), ...keep, fitOnePage: 1, tag: `setup_${r.id}` });
    if (!out) return res.status(500).json({ error: "Export ไม่สำเร็จ — เครื่องเซิร์ฟเวอร์ต้องเปิด Microsoft Excel ได้ (ตัวเดียวกับ Export ใบเช็ค) ลองใหม่อีกครั้ง" });
    const safe = (s) => String(s || "").replace(/[\\/:*?"<>|]/g, "").trim();
    const fname = `ChangeModel_${safe(machineName(r.machine))}_${safe(r.prod.toModel)}_#${r.id}${path.extname(tpl) || ".xls"}`;
    res.setHeader("Content-Type", "application/vnd.ms-excel");
    res.setHeader("Content-Disposition", `attachment; filename="setup_${r.id}.xls"; filename*=UTF-8''${encodeURIComponent(fname)}`);
    const st = fs.createReadStream(out);
    st.pipe(res);
    st.on("close", () => { try { fs.unlinkSync(out); } catch {} });
  });

  /* ---------- ปุ่มสถานะช่างหน้างาน (บอร์ด ESP32 + buzzer — esp32/README.md · 16 ต.ค. 2026) ----------
   * หน้างาน: "สวิตที่ 1 … ยังไม่ว่าง · อันที่ 2 สีเหลืองกำลังเปลี่ยน · อันที่ 3 พร้อมทำงาน"
   * บอร์ดส่งสถานะมาเฉพาะตอนเปลี่ยน (POST — เข้าหน้าประวัติการใช้งาน) · ถาม /api/setup/pending ทุก 3 วิ พร้อมกุญแจ
   * = สัญญาณว่ายังอยู่ (เก็บในหน่วยความจำ ไม่ลง DB) · กุญแจ = deps.deviceKey() จาก config.local.json ห้ามพิมพ์ลง log
   * S.tech[<พื้นที่>] = { state, at, conflict } · conflict = กดค้างมากกว่า 1 ปุ่ม (บอร์ดใช้ปุ่มที่กดล่าสุด) */
  const TECH_ST = { busy: "ไม่ว่าง", changing: "กำลังเปลี่ยน", ready: "พร้อมทำงาน", none: "ไม่ระบุ" };
  const devSeen = {};
  const devOk = (req) => {
    const k = String((deps.deviceKey && deps.deviceKey()) || ""), got = String(req.get("x-device-key") || "");
    return !!k && got.length === k.length && require("crypto").timingSafeEqual(Buffer.from(got), Buffer.from(k));
  };
  const techOf = (zone) => {
    const t = S.tech[zone];
    if (!t) return null;
    /* Setup เสร็จ = ป้ายเขียวเอง ไม่ว่าช่างจะกดปุ่มหรือไม่ (3 พ.ย. 2026 หน้างาน: "จะกดปุ่มหรือไม่กด ถ้า setup เสร็จให้เขียวเลย")
     * คำนวณตอนอ่าน ไม่เขียนทับ S.tech — สถานะที่เก็บต้องตรงกับที่บอร์ดจำไว้ · ยังมีใบที่กำลัง Setup = ยังไม่เขียว · กดปุ่มหลังเวลาเสร็จ = เชื่อปุ่ม */
    let state = t.state, at = t.at;
    if (state === "busy" || state === "changing") {
      const mine = S.reqs.filter((r) => r.zone === zone);
      if (!mine.some((r) => r.status === "setting")) {
        const done = mine.reduce((m, r) => { const f = (r.times && r.times.finishAt) || ""; return f > m ? f : m; }, "");
        if (done > (t.at || "")) { state = "ready"; at = done; }
      }
    }
    return { state, label: TECH_ST[state] || state, at, conflict: !!t.conflict,
      online: Date.now() - (devSeen[zone] || 0) < 30000 };
  };
  /* รุ่นบนเครื่องไม่ตรงใบ Setup (4 พ.ย. 2026 หน้างาน: "ดูว่าเครื่องตรงกับใบ setup ไหม MODEL ถ้าไม่ตรงให้ ALARM ถ้าตรงไม่ต้องขึ้นอะไร ดูแค่ ICT พอเพราะมันเริ่มที่นั้น")
   * เทียบเฉพาะเลข: ใบ 01-900481-01-00 = Serial_data 019004810100 · ไม่ดูตอนมีคำขอค้าง (กำลังเปลี่ยนรุ่น) และชิ้นก่อน Setup เสร็จ
   * เครื่องไม่มีชิ้นเกิน 1 ชม. = ไม่เตือน เครื่องไม่ได้รันอยู่ · คำนวณตอนอ่าน ไม่เก็บ หายเองเมื่อตรง */
  const MODEL_ALARM_WINDOW = 60 * 60e3;
  const digits = (s) => String(s || "").replace(/\D/g, "");
  const prettyModel = (s) => { const d = digits(s); return d.length === 12 ? `${d.slice(0, 2)}-${d.slice(2, 8)}-${d.slice(8, 10)}-${d.slice(10)}` : String(s || ""); };
  function modelAlarm(zone) {
    if (zone !== "AUTOMATION" || !deps.ictModel) return null;
    const mine = S.reqs.filter((r) => r.machine === "ICT" && r.status !== "cancelled");
    if (mine.some((r) => OPEN_ST.includes(r.status))) return null;
    const lastR = mine.filter((r) => r.times && r.times.finishAt).sort((a, b) => b.id - a.id)[0];
    let m = null;
    try { m = deps.ictModel(); } catch { return null; }
    if (!lastR || !m || !m.model || !m.last) return null;
    const at = new Date(String(m.last).replace(" ", "T")).getTime();
    if (!at || at <= Date.parse(lastR.times.finishAt) || Date.now() - at > MODEL_ALARM_WINDOW) return null;
    if (digits(m.model) === digits(lastR.prod.toModel)) return null;
    return { machine: "ICT", running: prettyModel(m.model), expect: lastR.prod.toModel, id: lastR.id, last: m.last };
  }
  app.get("/api/setup/tech", (req, res) => res.json({ zone: zoneOf(req), tech: techOf(zoneOf(req)), modelAlarm: modelAlarm(zoneOf(req)) }));
  app.post("/api/setup/device/status", (req, res) => {
    if (!devOk(req)) return res.status(401).json({ error: "กุญแจบอร์ดไม่ถูกต้อง" });
    const b = req.body || {};
    const zone = zoneOf(req);
    if (!hasSetup(zone)) return res.status(400).json({ error: "พื้นที่นี้ไม่มีใบขอ Setup" });
    if (!TECH_ST[b.state]) return res.status(400).json({ error: "สถานะไม่ถูกต้อง" });
    devSeen[zone] = Date.now();
    const prev = S.tech[zone] || {};
    // pressed = ช่างกดปุ่มจริง: ต้องประทับเวลาใหม่แม้ค่าที่เก็บเท่าเดิม ไม่งั้น techOf ยังถือว่า Setup เสร็จทีหลังกด แล้วกดแดงไม่ติด
    if (prev.state !== b.state || !!prev.conflict !== !!b.conflict || b.pressed === true) {
      S.tech[zone] = { state: b.state, at: now(), conflict: !!b.conflict };
      save([]); broadcast();
    }
    res.json({ ok: true, tech: techOf(zone) });
  });

  /* ตัวเลขกระดิ่งของช่าง — หน้า Daily (setupbell.js) ถามทุกครั้งที่ SSE บอกว่ามีของใหม่
   * req = รอช่างรับงาน · after = รอเช็คหลังใช้งาน · approve = รอ ENG อนุมัติ (นับให้เฉพาะหัวหน้า/ผู้ดูแล) */
  app.get("/api/setup/pending", (req, res) => {
    const zone = zoneOf(req);
    if (req.get("x-device-key") && devOk(req)) devSeen[zone] = Date.now();   // บอร์ด ESP32 ยังอยู่
    const u = reqUser(req);
    const lead = !!canApprove(u);
    const mine = S.reqs.filter((r) => r.zone === zone && (["req", "after"].includes(r.status) || (lead && r.status === "approve")));
    /* แจ้งเครื่องหยุดที่รอช่างรับงาน (24 พ.ย. 2026 · line_stop.js pendingAlerts) — ส่งให้ "บอร์ด" เท่านั้น เป็นรายการสถานะ req
     * id 900000000+ ไม่ชนเลขใบ Setup · บอร์ดร้องเมื่อเจอ id ใหม่และร้องซ้ำจนช่างรับงาน = ไม่ต้องลงโปรแกรมบอร์ดใหม่
     * หน้าเว็บ (กระดิ่ง/หน้า /setup) ไม่ได้รายการนี้ — ตัวนับใบ Setup ต้องไม่ปน */
    const isDev = !!(req.get("x-device-key") && devOk(req));
    const stops = isDev && deps.lineAlerts ? deps.lineAlerts(zone).map((a) => ({ id: 900000000 + a.id, machine: a.machine, machineName: a.name,
      groupName: "แจ้งเครื่องหยุด", status: "req", toModel: "", requestBy: a.by, at: a.at })) : [];
    res.json({
      // ⚠ modelAlarm ต้องอยู่ก่อน list บอร์ดอ่านเฉพาะส่วนก่อน list ชื่อคนขอจึงมาปนไม่ได้
      zone, n: mine.length, lead, tech: techOf(zone), modelAlarm: !!modelAlarm(zone),
      list: [...stops, ...mine.sort((a, b) => a.id - b.id).map((r) => ({
        id: r.id, machine: r.machine, machineName: machineName(r.machine), groupName: groupName(r), status: r.status,
        toModel: r.prod.toModel, requestBy: r.prod.requestBy, at: r.times.reqAt,
      }))].slice(0, 30),
    });
  });

  // ต้องบอกพื้นที่เสมอ — ไม่บอก = ไม่ส่งอะไร (ไม่ตกไปเป็นของ AUTOMATION ตามค่าตั้งต้นของ zoneOf)
  app.get("/api/setup/models", (req, res) => res.json(req.query.zone ? modelsOf(str(req.query.zone, 30)) : []));

  /* Fixture ที่กำลังใช้อยู่ (17 พ.ย. 2026 — หน้างาน: "อยากให้แสดงว่า FIXTURE ตัวไหนกำลังใช้อยู่ … เมื่อกดก็โชว์รายละเอียดใช้กับ ZONE อะไร
   * ข้อมูลน่าจะได้จากการทำใบ setup · ทำไว้ก่อนเพื่อรอเรียกใช้ในอนาคต") — อ่านอย่างเดียว ไม่เขียนอะไร
   * ที่มา = ช่อง Fixture name / Jig Cutting Name ของใบ Setup — เฉพาะฟอร์มที่มีช่องนี้ (ตอนนี้ ICT · UNLOAD · MILLING)
   * สถานะเครื่อง = ใบล่าสุดของเครื่อง (ไม่นับใบยกเลิก):
   *   running = กำลังใช้ · after = จบผลิตแล้ว รอเช็คหลังใช้งาน (ยังติดเครื่อง)
   *   req/setting/confirm = กำลังเปลี่ยน (ตัวเดิม = ใบก่อนหน้าที่เริ่มผลิตแล้ว · ตัวใหม่ = ที่ช่างกรอกในใบนี้ ถ้ากรอกแล้ว)
   *   done/approve = เช็คหลังใช้แล้ว = ถอดแล้ว เครื่องว่าง
   * ชื่อเทียบแบบตัวพิมพ์ใหญ่ + ตัดช่องว่าง · พิมพ์ผิด (FD-FJ-1247 กับ FJ-FD-1247) = คนละตัว ไม่เดา · "-" = ไม่มี
   * ประวัติ = ทุกใบที่ fixture ตัวนั้นเริ่มผลิตแล้ว (ใหม่ก่อน) · หน้าเว็บ /fixture-inuse (public/fxinuse.*) ยังไม่มีลิงก์ในเมนู */
  const fxKey = (v) => { const s = str(v).toUpperCase(); return /^[-–—.\s]*$/.test(s) ? "" : s; };
  /* พื้นที่ FIXTURE (SETUP_FROM_ZONE · 17 พ.ย. 2026) — ใบ FCT all project ไม่มีช่อง Fixture name เพราะ fixture = ตัวเครื่อง FCT เอง
   * (Checker no. 0888 = fixture 0888 ในทะเบียน) → ชื่อ fixture = ชื่อเครื่อง · โชว์เฉพาะเครื่องที่เคยมีใบ ไม่งั้นการ์ดว่าง 260 ใบ */
  const fxName = (r) => (r.eng || {}).fixtureName || (SETUP_FROM_ZONE[r.zone] ? machineName(r.machine) : "");
  app.get("/api/setup/fixtures", (req, res) => {
    const want = str((req.query || {}).zone, 30);
    const live = S.reqs.filter((r) => r.status !== "cancelled");
    const fx = (r) => fxKey(fxName(r));
    const history = {};
    live.filter((r) => fx(r) && (r.times || {}).confirmAt).sort((a, b) => b.id - a.id).forEach((r) => {
      (history[fx(r)] = history[fx(r)] || []).push({ id: r.id, zone: r.zone, machine: r.machine, name: r.machineLabel || machineName(r.machine),
        model: r.prod.toModel, start: r.times.confirmAt, end: r.times.endAt || "", by: (r.eng || {}).setupBy || (r.people || {}).finishBy || "" });
    });
    const one = (r) => r ? { fixture: fxName(r), key: fx(r), model: r.prod.toModel, reqId: r.id,
      sn: (r.eng || {}).sn || "", program: (r.eng || {}).programName || "", rev: (r.eng || {}).rev || "",
      setupBy: (r.eng || {}).setupBy || (r.people || {}).finishBy || "", start: (r.times || {}).confirmAt || "", end: (r.times || {}).endAt || "" } : null;
    const machines = [];
    setupZones().filter((z) => !want || z === want).forEach((zone) => {
      Object.entries(machinesOf(zone)).forEach(([code, form]) => {
        const f = FORMS[form], byMc = !!SETUP_FROM_ZONE[zone];
        if (!f || !(byMc || (f.engFields || []).includes("fixtureName"))) return;
        const list = live.filter((r) => r.zone === zone && r.machine === code).sort((a, b) => b.id - a.id);
        if (byMc && !list.length) return;
        const last = list[0];
        const prev = list.find((r) => r !== last && (r.times || {}).confirmAt && fx(r));
        let state = "none", cur = null, next = null, done = null;
        if (last && last.status === "running") { state = "use"; cur = one(last); }
        else if (last && last.status === "after") { state = "after"; cur = one(last); }
        else if (last && OPEN_ST.includes(last.status)) { state = "change"; cur = one(prev); next = { fixture: fxName(last), model: last.prod.toModel, reqId: last.id, status: last.status }; }
        else if (last) { state = "idle"; done = { ...one(last), off: (last.times || {}).afterAt || (last.times || {}).approveAt || (last.times || {}).endAt || "" }; }
        if (cur && !cur.key) cur = null;
        machines.push({ zone, code, name: machineName(code), form, label: (f.fieldLabels || {}).fixtureName || (byMc && (f.fieldLabels || {}).machine) || "Fixture name", state, cur, next, done });
      });
    });
    res.json({ at: now(), machines, history });
  });
  app.get("/fixture-inuse", (req, res) => res.sendFile(path.join(__dirname, "public", "fxinuse.html")));
  // ลบรุ่นที่พิมพ์ผิด/สแกนผิด ออกจากรายการที่จำไว้ของพื้นที่นี้ (ใบเก่าที่ใช้รุ่นนั้นไม่ถูกแตะ · พื้นที่อื่นที่ใช้รุ่นเดียวกันยังจำอยู่)
  app.delete("/api/setup/models/:key", (req, res) => {
    const u = reqUser(req);
    if (!canApprove(u)) return res.status(403).json({ error: "ลบรุ่นที่จำไว้ได้เฉพาะหัวหน้า/ผู้ดูแล" });
    const zone = str((req.query || {}).zone, 30);
    if (zone && !canEditZone(u, zone)) return res.status(403).json({ error: zoneDenyMsg(u, zone) });
    const k = modelKey(req.params.key), m = S.models[k];
    if (!zone || !m || !modelsOf(zone).some((x) => modelKey(x.model) === k)) return res.status(404).json({ error: "ไม่พบรุ่นนี้" });
    m.off = { ...(m.off || {}), [zone]: S.seq };
    Object.values(machinesOf(zone)).forEach((f) => { if (m.eng) delete m.eng[f]; });
    save([]); broadcast();
    res.json({ ok: true });
  });

  /* สร้างใบของเครื่องเดียว — เรียกจากขอรายเครื่องและขอทั้งกลุ่ม (extra = { group, batch }) */
  function newReq(zone, machine, b, by, at, extra) {
    const toModel = str(b.toModel);
    const cur = currentOf(zone)[machine];
    const curModel = (cur && cur.model) || "";
    /* รุ่นเดิมที่ยังผลิตอยู่ = จบการผลิตโดยอัตโนมัติ -> ไปรอช่างเช็คหลังใช้งาน
     * (ขอ Setup รุ่นใหม่ = รุ่นเก่าเลิกผลิตแล้วแน่ ๆ ไม่ต้องให้ Production ไปกดจบอีกรอบ) */
    S.reqs.filter((r) => r.machine === machine && r.status === "running").forEach((r) => {
      endProd(r, by, at, `จบการผลิต (อัตโนมัติ — ขอ Setup รุ่น ${toModel})`, true);
      r.updated_at = at;
    });
    const r = {
      id: ++S.seq, zone, machine, form: machinesOf(zone)[machine], fv: CUR.at, status: "req",       // fv = รุ่นฟอร์มที่ใบนี้ใช้
      ...(extra || {}),
      prod: {
        date: str(b.date, 10) || at.slice(0, 10), time: str(b.time, 5),
        requestBy: by, fromModel: (extra ? curModel || str(b.fromModel) : str(b.fromModel) || curModel),
        toModel, pcbName: str(b.pcbName), customer: str(b.customer),
        // PCB ของรุ่นที่ผลิตอยู่ — ใบที่มี "PCB Name" ทั้งแถว From/To (FCT all project) ลงแถว From ด้วยค่านี้
        ...(cur && cur.pcbName ? { fromPcbName: cur.pcbName } : {}),
      },
      eng: {}, times: { reqAt: at }, people: { reqBy: by }, log: [],
      created_at: at, updated_at: at, updated_by: by,
    };
    logIt(r, by, `ขอ Setup ${r.prod.fromModel || "-"} → ${toModel}`);
    S.reqs.push(r);
    remember(r);
    return r;
  }

  /* ---------- 1. Production ขอ Setup ---------- */
  app.post("/api/setup/request", async (req, res) => { try {
    const b = req.body || {};
    const zone = zoneOf(req);
    if (SETUP_WAITING.includes(zone)) return res.status(400).json({ error: "พื้นที่นี้ยังไม่มีใบ Setup — ขอได้เมื่อได้รับใบจริงแล้ว" });
    if (SETUP_ELSEWHERE[zone]) return res.status(400).json({ error: `เครื่องของพื้นที่นี้ขอ Setup ที่พื้นที่ ${SETUP_ELSEWHERE[zone]}` });
    const mm = machinesOf(zone);
    const machine = str(b.machine, 30);
    /* ส่งรหัสเครื่องในกลุ่มมาตรง ๆ = ขอทั้งกลุ่ม — หน้าเก่าที่เปิดค้างก่อนรวมปุ่มยังส่ง ICT มา แล้วได้ใบเดียว (#57 · 3 พ.ย. 2026) */
    const grpCode = groupsOf(zone)[machine] ? machine : Object.keys(groupsOf(zone)).find((k) => groupsOf(zone)[k].machines.includes(machine));
    const grp = grpCode ? groupsOf(zone)[grpCode] : null;
    if (!mm[machine] && !grp) return res.status(400).json({ error: "เลือกเครื่องก่อน" });
    // ⚠ Production ขอได้โดยไม่ต้องสแกน (31 ต.ค. 2026 หน้างาน: "SETUP PRODUCTION ไม่ต้องสแกน") — สแกนเป็นงานของช่างตอนกดบันทึก (scanOk ข้างล่าง)
    const toModel = str(b.toModel);
    if (!toModel) return res.status(400).json({ error: "ใส่รุ่น (To model) ที่จะเปลี่ยนไป" });
    /* กดขอต้องใส่ User + รหัสทุกครั้ง (4 พ.ย. 2026 หน้างาน: "Setup Requisition เวลากดขอให้ใส่ User และรหัสก่อน")
     * เครื่องหน้างานใช้ร่วมกัน จึงไม่เชื่อ session ที่ค้างอยู่ · ชื่อผู้ขอ = ชื่อจากบัญชี · ⚠ ชื่อช่อง authPass มีคำว่า pass ประวัติการใช้งานจึงไม่จดรหัส */
    let by;
    if (NOLOGIN_ZONES.includes(zone) && !b.authUser) {
      // พื้นที่ NOLOGIN_ZONES (SIS · 24 พ.ย. 2026 หน้างาน: "แจ้งช่างไม่ต้อง login setup ด้วยของ sis") = พิมพ์ชื่อผู้ขอแทน User + รหัส
      by = who(reqUser(req), b.by);
      if (!by) return res.status(400).json({ error: "ใส่ชื่อผู้ขอก่อน" });
    } else {
      const chk = await deps.verifyLogin(b.authUser, b.authPass, req.ip);
      if (chk.error) return res.status(chk.status).json({ error: chk.error, needLogin: 1, wait: chk.wait });
      const au = chk.user;
      if (au.guest || au.approved === false || (au.role === "guest" && !(au.dept === "PROD" && au.approved)))
        return res.status(403).json({ error: "บัญชีนี้ยังไม่ได้รับอนุมัติ ขอ Setup ไม่ได้ — ให้ SENIOR / LEADER ของ Production อนุมัติก่อน", needLogin: 1 });
      // ขอได้เฉพาะพื้นที่ของบัญชีตัวเอง (18 พ.ย. 2026 หน้างาน: "ได้แค่เฉพาะพื้นที่ตัวเอง") · ผู้ดูแลระบบ / บัญชีที่ติ๊กทุกพื้นที่ขอได้ทุกที่
      if (!deps.inZone(au, zone)) return res.status(403).json({ error: "บัญชีนี้ไม่ได้อยู่ในพื้นที่นี้ — ขอ Setup ได้เฉพาะพื้นที่ของตัวเอง", needLogin: 1 });
      by = signName(au);
    }
    if (grp) {
      /* ขอทั้งกลุ่ม: เครื่องที่มีคำขอรุ่นเดียวกันค้างอยู่แล้ว = ข้าม · ค้างเป็นรุ่นอื่น = ไม่สร้างสักใบ (รุ่นในกลุ่มต้องไม่แตกกันแบบเงียบ ๆ)
       * "จากรุ่น" = รุ่นที่แต่ละเครื่องผลิตอยู่จริง (ช่องที่พิมพ์ใช้กับเครื่องที่ยังไม่มีประวัติ) */
      const opens = grp.machines.map((c) => S.reqs.find((r) => r.machine === c && OPEN_ST.includes(r.status)));
      const clash = opens.filter((o) => o && modelKey(o.prod.toModel) !== modelKey(toModel));
      if (clash.length) return res.status(409).json({
        error: `ขอ ${grp.name} ไม่ได้ — ${clash.map((o) => `${machineName(o.machine)} มีคำขอค้างเป็นรุ่นอื่น (#${o.id} → ${o.prod.toModel})`).join(" · ")} ยกเลิกหรือรอให้เสร็จก่อน`, id: clash[0].id });
      // เครื่องที่ผลิตรุ่นนี้อยู่แล้ว = ข้าม ไม่งั้น newReq ตัดจบใบที่กำลังผลิต แล้วช่างต้อง Setup รุ่นเดิมซ้ำ
      const skips = grp.machines.map((c, i) => opens[i] || S.reqs.find((r) => r.machine === c && r.status === "running" && modelKey(r.prod.toModel) === modelKey(toModel)));
      const todo = grp.machines.filter((c, i) => !skips[i]);
      if (!todo.length) return res.status(409).json({ error: `${grp.name} ผลิตรุ่นนี้อยู่หรือมีคำขอค้างครบทุกเครื่องแล้ว (#${skips[0].id})`, id: skips[0].id });
      const at = now(), batch = S.seq + 1;
      const made = todo.map((c) => newReq(zone, c, b, by, at, { group: grpCode, batch }));
      save(made.map((x) => x.id)); broadcast();
      console.log(`[setup] #${made.map((r) => r.id).join(", #")} ${grp.name} ขอเปลี่ยนเป็น ${toModel} โดย ${by}`);
      notify("req", { ...made[0], machineLabel: `${grp.name} (${todo.map(machineName).join(" · ")})` });   // แจ้งครั้งเดียวต่อชุด ไม่ใช่เครื่องละฉบับ
      return res.json({ ok: true, req: pub(made[0]), reqs: made.map(pub), skipped: skips.filter(Boolean).map((o) => o.id) });
    }
    const open = S.reqs.find((r) => r.machine === machine && OPEN_ST.includes(r.status));
    if (open) return res.status(409).json({ error: `เครื่องนี้มีคำขอค้างอยู่แล้ว (#${open.id} → ${open.prod.toModel}) — ยกเลิกหรือรอให้เสร็จก่อน`, id: open.id });
    const r = newReq(zone, machine, b, by, now());
    save([r.id]); broadcast();
    console.log(`[setup] #${r.id} ${machine} ขอเปลี่ยนเป็น ${toModel} โดย ${by}`);
    notify("req", r);
    res.json({ ok: true, req: pub(r) });
  } catch (e) { console.error("[setup] ขอ Setup ไม่สำเร็จ", e); res.status(500).json({ error: "ส่งคำขอไม่สำเร็จ ลองใหม่อีกครั้ง" }); } });

  /* ---------- Setup มีแต่ลืมเช็ค Daily → เอาค่า Probe pin + รูปไปใส่ใบ Daily ของวันนั้น (4 พ.ย. 2026) ----------
   * ตัดสินหลังวันของกะจบแล้ว (07:00 วันถัดไป) ระหว่างวันช่างยังเช็คทันอยู่ · เฉพาะใบที่ Setup เสร็จตั้งแต่วันที่เปิดใช้ ไม่ย้อนหลัง
   * ทำครั้งเดียวต่อใบ (r.probeDaily) · วันเดียวมีหลายใบ = ใบล่าสุดก่อน ใบที่เหลือเจอว่ามีใบ Daily แล้วก็ข้าม */
  const PROBE_FILL_FROM = "2026-11-04";
  const shiftDay = (ms) => { const d = new Date(ms - 7 * 3600e3); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
  function probeSweep() {
    if (!deps.fillDailyFromSetup) return;
    const today = shiftDay(Date.now());
    let dirty = false;
    S.reqs.filter((r) => r.times && r.times.finishAt && r.status !== "cancelled" && !r.probeDaily && !SETUP_FROM_ZONE[r.zone])   // FIXTURE ไม่เติมใบ Daily ของ FCT
      .sort((a, b) => b.times.finishAt.localeCompare(a.times.finishAt))
      .forEach((r) => {
        const day = shiftDay(Date.parse(r.times.finishAt));
        if (day >= today || day < PROBE_FILL_FROM) return;
        const it = ((formOf(r) || {}).items || []).find(needShot);
        if (!it) { r.probeDaily = "noitem"; dirty = true; return; }
        const e = r.eng || {}, b4 = e.before || {};
        const values = it.slots ? it.slots.map((_, i) => str(b4[`${it.no}#${i}`], 20)) : [str(b4[it.no], 20)];
        r.probeDaily = deps.fillDailyFromSetup({ machine: r.machine, date: day, values, shots: (e.shots || {})[`before:${it.no}`] || [], reqId: r.id, by: e.setupBy || (r.people || {}).finishBy || "" });
        dirty = true;
      });
    if (dirty) save();
  }
  setTimeout(() => { try { probeSweep(); } catch (e) { console.log("[setup] เติมค่า Probe ไม่สำเร็จ:", e.message); } }, 60e3).unref();
  setInterval(() => { try { probeSweep(); } catch (e) { console.log("[setup] เติมค่า Probe ไม่สำเร็จ:", e.message); } }, 10 * 60e3).unref();

  /* ---------- สิทธิ์ของแต่ละขั้น ---------- */
  function guardTech(req, res, r) {
    const u = reqUser(req);
    if (!u || u.role === "guest" || u.guest) { res.status(401).json({ error: "งานส่วนของช่าง ต้องเข้าสู่ระบบก่อน" }); return null; }
    if (!canEditZone(u, r.zone)) { res.status(403).json({ error: zoneDenyMsg(u, r.zone) }); return null; }
    return u;
  }
  function stale(req, res, r) {
    const base = req.body && req.body.baseUpdatedAt;
    if (base && r.updated_at && base !== r.updated_at && !(req.body && req.body.allowOverwrite)) {
      res.status(409).json({ conflict: true, by: r.updated_by, at: r.updated_at,
        error: `ใบนี้ถูกแก้ไปแล้วโดย ${r.updated_by || "คนอื่น"} ระหว่างที่เปิดค้างไว้` });
      return true;
    }
    return false;
  }
  // จบการผลิต → รอช่างเช็คหลังใช้งาน · ใบที่ไม่มีคอลัมน์หลังใช้งาน (AUTO2 — ตรวจก่อนใช้งานอย่างเดียว) = จบใบเลย อนุมัติตามคนที่เช็คตอน Setup
  function endProd(r, by, at, what, quiet) {             // quiet = จบเองตอนขอรุ่นถัดไป (มีแจ้งเตือนขอ Setup ไปแล้ว ไม่แจ้งซ้ำ)
    r.times.endAt = at; r.people.endBy = by;
    if ((formOf(r) || {}).noAfterPhase) {
      logIt(r, by, what);
      autoApprove(r, checkerOf(r) || by, at, "ใบนี้ไม่มีเช็คหลังใช้งาน อนุมัติตามคนที่เช็คตอน Setup");
    } else { r.status = "after"; logIt(r, by, `${what} รอช่างเช็คหลังใช้งาน`); if (!quiet) notify("after", r); }
  }
  const done = (res, r, by) => { r.updated_at = now(); r.updated_by = by; save([r.id]); broadcast(); res.json({ ok: true, req: pub(r) }); };
  /* ผู้ดูแลแก้เวลาในใบได้ (4 พ.ย. 2026 หน้างาน: "SETUP ADMIN EDIT ได้หมดยกเว้นเวลา ทำให้ EDIT เวลาได้")
   * แก้ได้เฉพาะขั้นที่เกิดแล้ว (ไม่มีเวลา = ไม่สร้างให้ ขั้นของใบไม่เปลี่ยน) · เวลาที่ระบบลงพร้อมกัน (Setup เสร็จ = เริ่มผลิต · เช็คเสร็จ = อนุมัติ) เปลี่ยนตามกัน
   * ลำดับต้องไม่ย้อน เทียบระดับนาทีตามที่ช่องกรอกแสดง และตรวจเฉพาะคู่ที่มีช่องที่แก้ ใบเก่าที่เวลาเพี้ยนอยู่แล้วจะได้ไม่ติด */
  const TIME_FIELDS = [["reqAt", "เวลาขอ Setup"], ["acceptAt", "รับงาน (Start)"], ["finishAt", "Setup เสร็จ (Finish)"], ["confirmAt", "เริ่มผลิต"],
    ["endAt", "จบการผลิต"], ["afterAt", "เช็คหลังใช้เสร็จ"], ["approveAt", "อนุมัติ"]];
  function adminTimes(r, T) {
    const t = r.times || {}, next = { ...t }, changed = new Set();
    if (!T || typeof T !== "object") return { next, ch: [] };
    for (const [k, L] of TIME_FIELDS) {
      if (T[k] === undefined || !t[k]) continue;
      const ms = Date.parse(String(T[k]));
      if (!Number.isFinite(ms)) return { error: `${L}: รูปแบบเวลาไม่ถูกต้อง` };
      if (ms > Date.now() + 60000) return { error: `${L}: เวลาอยู่ในอนาคต` };
      const iso = new Date(ms).toISOString();
      if (iso !== t[k]) { next[k] = iso; changed.add(k); }
    }
    [...changed].forEach((k) => TIME_FIELDS.forEach(([o]) => { if (!changed.has(o) && t[o] && t[o] === t[k]) { next[o] = next[k]; changed.add(o); } }));
    const has = TIME_FIELDS.filter(([k]) => next[k]);
    for (let i = 1; i < has.length; i++) {
      const [a, la] = has[i - 1], [b, lb] = has[i];
      if ((changed.has(a) || changed.has(b)) && Math.floor(Date.parse(next[a]) / 60000) > Math.floor(Date.parse(next[b]) / 60000))
        return { error: `${la} (${hm(next[a])}) ต้องไม่ช้ากว่า ${lb} (${hm(next[b])})` };
    }
    return { next, ch: TIME_FIELDS.filter(([k]) => changed.has(k)).map(([k, L]) => `${L} ${dmy(t[k])} ${hm(t[k])} → ${dmy(next[k])} ${hm(next[k])}`), changed };
  }

  /* ---------- 2. ช่างรับงาน (= Start time) ---------- */
  app.post("/api/setup/:id/accept", (req, res) => {
    const r = findReq(req.params.id);
    if (!r) return res.status(404).json({ error: "ไม่พบใบขอ Setup นี้" });
    const u = guardTech(req, res, r); if (!u) return;
    if (r.status !== "req") return res.status(409).json({ error: "ใบนี้มีคนรับงานไปแล้ว หรือถูกยกเลิก" });
    // เช็คหลังใช้งานรุ่นเก่าของเครื่องนี้ก่อน แล้วค่อยรับงานรุ่นใหม่ (31 ต.ค. 2026 — "หลังทำ after use เสร็จก็ขึ้นให้ทำอันต่อไปเลย")
    const prev = S.reqs.find((x) => x.machine === r.machine && x.id < r.id && x.status === "after");
    if (prev) return res.status(409).json({ error: `เช็คหลังใช้งานรุ่นเก่าก่อน (#${prev.id} ${prev.prod.toModel}) — เสร็จแล้วค่อยรับงานใบนี้`, after: prev.id });
    const by = signName(u);
    r.status = "setting"; r.times.acceptAt = now(); r.people.acceptBy = by;
    r.eng = r.eng || {};
    r.eng.setupBy = r.eng.setupBy || by;
    logIt(r, by, "รับงาน เริ่ม Setup");
    done(res, r, by);
  });

  /* ---------- ช่างกดบันทึกต้องสแกน QR ที่เครื่อง (31 ต.ค. 2026) ----------
   * หน้างาน: "การกดบันทึกมันของ ENGINEER ว่า setup ยังเครื่องไหน เมื่อเช็คเสร็จให้ทำการกดบันทึกแล้วเด้งให้สแกนมา"
   * ใช้กับ "✓ Setup เสร็จ" (finish) และ "✓ เช็คเสร็จ" (afterDone) — "เก็บไว้ก่อน" ไม่ต้องสแกน · ผู้ดูแลระบบข้ามได้
   * qrToken = โทเคนใน QR ของเครื่องนั้น (หรือรหัสเครื่องที่พิมพ์เอง) · ใบทั้งไลน์ (AUTO2) = QR ของสถานีไหนในไลน์ก็ได้
   * ⚠ ชื่อฟิลด์ต้องมีคำว่า token — audit.js ตัดคีย์ที่เข้า SECRET_KEY ทิ้ง ไม่จดลงประวัติ */
  function scanOk(r, tok) {
    if (!deps.qrOK || !tok) return false;
    const L = SETUP_LINES[r.machine];
    return [r.machine, ...Object.keys((L && L.stations) || {})].some((c) => deps.qrOK(c, String(tok)));
  }
  app.post("/api/setup/:id/scanok", (req, res) => {
    const r = findReq(req.params.id);
    if (!r) return res.status(404).json({ error: "ไม่พบใบขอ Setup นี้" });
    const u = guardTech(req, res, r); if (!u) return;
    res.json({ ok: scanOk(r, (req.body || {}).qrToken) });
  });

  /* ---------- 3. ช่างบันทึกผล (ร่าง) / Setup เสร็จ / เช็คหลังใช้งานเสร็จ ---------- */
  app.post("/api/setup/:id/save", (req, res) => {
    const r = findReq(req.params.id);
    if (!r) return res.status(404).json({ error: "ไม่พบใบขอ Setup นี้" });
    const u = guardTech(req, res, r); if (!u) return;
    const b = req.body || {};
    /* ผู้ดูแลระบบแก้ข้อมูลใบได้ทุกขั้น (31 ต.ค. 2026 หน้างาน: "ทำให้ ADMIN แก้ไขข้อมูล SETUP ได้ด้วยได้ไหม")
     * b.admin = 1 → ไม่เปลี่ยนขั้น ไม่ตรวจความครบ (แก้คำผิด/ค่าที่กรอกพลาดในใบที่ส่งไปแล้ว) · แก้ส่วน Production ได้ด้วย · จดลงลำดับเหตุการณ์ว่าแก้อะไร */
    const adm = !!b.admin && isAdmin(u);
    if (b.admin && !adm) return res.status(403).json({ error: "แก้ข้อมูลใบที่ส่งแล้ว เฉพาะผู้ดูแลระบบ" });
    if (adm ? r.status === "cancelled" : !["setting", "confirm", "running", "after"].includes(r.status))
      return res.status(409).json({ error: adm ? "ใบที่ยกเลิกแล้วแก้ไม่ได้" : "ใบนี้ยังไม่ได้รับงาน หรือส่งอนุมัติไปแล้ว" });
    if (stale(req, res, r)) return;
    const newTimes = adm ? adminTimes(r, b.times) : null;   // ตรวจก่อนแตะใบ เวลาผิด = ไม่บันทึกอะไรเลย
    if (newTimes && newTimes.error) return res.status(400).json({ error: newTimes.error });
    const by = signName(u);
    const before = JSON.stringify(r.eng || {});
    const oldFiles = filesOf((r.eng || {}).shots);
    const oldEng = JSON.parse(before), oldProd = { ...(r.prod || {}) };
    mergeEng(r, b);
    if (b.shots && typeof b.shots === "object" && deps.saveShots) {
      const f = formOf(r) || { items: [] };
      const ok = {};
      Object.entries(b.shots).forEach(([k, list]) => {
        if (!SHOT_KEY_RE.test(k)) return;
        const it = f.items.find((x) => String(x.no) === k.split(":")[1]);
        if (!it || !needShot(it) || !Array.isArray(list)) return;
        // ชื่อไฟล์เดิมต้องเป็นของใบนี้จริง — กันส่งชื่อไฟล์ของใบอื่นมาผูก (แล้วลบทิ้งตอนลบใบนี้)
        const clean = list.filter((x) => typeof x === "string" && (x.startsWith("data:") || oldFiles.includes(x)));
        const saved = deps.saveShots(clean);
        if (saved.length) ok[k] = saved;
      });
      r.eng.shots = ok;
    }
    const newFiles = filesOf((r.eng || {}).shots);
    const rollback = () => { if (deps.dropShots) deps.dropShots(newFiles.filter((x) => !oldFiles.includes(x))); r.eng = JSON.parse(before); };
    const act = adm ? "" : str(b.action, 20);           // ผู้ดูแลแก้ข้อมูล = ไม่เปลี่ยนขั้น
    if (act === "finish") {                                  // Setup เสร็จ -> ส่งให้ Production ตรวจรับ
      if (r.status !== "setting") return res.status(409).json({ error: "ใบนี้ส่งตรวจรับไปแล้ว" });
      const p = problemsOf(r, "before");
      if (p.length) { rollback(); return res.status(400).json({ error: "ยังส่งตรวจรับไม่ได้", problems: p }); }
      if (!isAdmin(u) && !scanOk(r, b.qrToken)) { rollback(); return res.status(428).json({ error: `สแกน QR ที่เครื่อง ${machineName(r.machine)} ก่อนบันทึก`, needScan: 1 }); }
      const at = now();
      r.times.finishAt = at; r.people.finishBy = by;
      r.eng.setupBy = r.eng.setupBy || by;
      logIt(r, by, "Setup เสร็จ");
      autoStart(r, at, "ช่าง Setup เสร็จ (ไม่ต้องรอกดตรวจรับ)");   // 31 ต.ค. 2026 — เริ่มผลิตทันที
      rememberEng(r);
      // ช่วงเปลี่ยนรุ่นลง Line Stop เป็น Change Over ให้เอง (3 พ.ย. 2026) — ลงไม่ได้ต้องไม่ทำให้ช่างบันทึกใบไม่ผ่าน
      try {
        if (deps.changeOver) deps.changeOver({ machine: r.machine, start: r.times.reqAt, end: at, fromModel: r.prod.fromModel, toModel: r.prod.toModel, by: r.prod.requestBy, id: r.batch || r.id });
      } catch (e) { console.log("[setup] ลง Change Over ไม่สำเร็จ:", e.message); }
      notify("confirm", r);                                  // แจ้ง Production ว่าเครื่องพร้อมผลิตแล้ว
    } else if (act === "afterDone") {                        // เช็คหลังใช้งานเสร็จ -> จบใบ อนุมัติในชื่อคนเช็ค
      if (r.status !== "after") return res.status(409).json({ error: "ยังไม่ถึงขั้นเช็คหลังใช้งาน" });
      const p = problemsOf(r, "after");
      if (p.length) { rollback(); return res.status(400).json({ error: "ยังส่งไม่ได้", problems: p }); }
      if (!isAdmin(u) && !scanOk(r, b.qrToken)) { rollback(); return res.status(428).json({ error: `สแกน QR ที่เครื่อง ${machineName(r.machine)} ก่อนบันทึก`, needScan: 1 }); }
      const at = now();
      r.times.afterAt = at; r.people.afterBy = by;
      r.eng.checkBy = r.eng.checkBy || by;
      logIt(r, by, "เช็คหลังใช้งานเสร็จ");
      autoApprove(r, by, at, "ตามคนที่เช็คหลังใช้งาน");
    } else if (adm) {
      const P = b.prod && typeof b.prod === "object" ? b.prod : {};
      ["fromModel", "toModel", "pcbName", "customer"].forEach((k) => { if (P[k] !== undefined) r.prod[k] = str(P[k]); });
      if (!r.prod.toModel) r.prod.toModel = oldProd.toModel;      // รุ่นที่เปลี่ยนไปห้ามว่าง
      const L = { fixtureName: "Fixture name", sn: "S/N", programName: "Program name", rev: "Rev.", swVersion: "Software version",
        setupBy: "Setup by", checkBy: "Check by", problem: "ปัญหาที่พบ", fix: "วิธีแก้ไข", fromModel: "จากรุ่น", toModel: "เปลี่ยนเป็นรุ่น", pcbName: "PCB", customer: "Customer" };
      const ch = [];
      ["fixtureName", "sn", "programName", "rev", "swVersion", "setupBy", "checkBy", "problem", "fix"].forEach((k) => {
        if ((oldEng[k] || "") !== (r.eng[k] || "")) ch.push(`${L[k]} ${oldEng[k] || "-"} → ${r.eng[k] || "-"}`);
      });
      ["fromModel", "toModel", "pcbName", "customer"].forEach((k) => { if ((oldProd[k] || "") !== (r.prod[k] || "")) ch.push(`${L[k]} ${oldProd[k] || "-"} → ${r.prod[k] || "-"}`); });
      [["before", "ก่อนใช้งาน"], ["after", "หลังใช้งาน"], ["setup", "Set Up Check"]].forEach(([c, t]) => {
        const o = oldEng[c] || {}, n = r.eng[c] || {};
        const nk = [...new Set([...Object.keys(o), ...Object.keys(n)])].filter((k) => (o[k] || "") !== (n[k] || "")).length;
        if (nk) ch.push(`${t} ${nk} ช่อง`);
      });
      if (JSON.stringify(oldEng.shots || {}) !== JSON.stringify(r.eng.shots || {})) ch.push("รูป");
      if (newTimes.ch.length) {
        r.times = newTimes.next;
        ch.push(...newTimes.ch);
        // วันที่/เวลาแจ้งใน Export และตัวกรองวันที่อ่านจาก prod ไม่ใช่ times ต้องเปลี่ยนตาม
        if (newTimes.changed.has("reqAt")) {
          const d = new Date(r.times.reqAt);
          r.prod.date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
          r.prod.time = hm(r.times.reqAt);
        }
        // แถว Change Over ใน Line Stop (ขอ → Setup เสร็จ) ต้องตามเวลาใหม่ ไม่งั้น OEE ยังใช้เวลาเดิม · ลงไม่ได้ต้องไม่ทำให้แก้ใบไม่ผ่าน
        if ((newTimes.changed.has("reqAt") || newTimes.changed.has("finishAt")) && r.times.finishAt && deps.changeOverRedo) {
          try {
            deps.changeOverRedo(r.batch || r.id, S.reqs.filter((x) => x.times && x.times.finishAt && x.status !== "cancelled").map((x) => ({
              machine: x.machine, start: x.times.reqAt, end: x.times.finishAt, fromModel: x.prod.fromModel, toModel: x.prod.toModel, by: x.prod.requestBy, id: x.batch || x.id })), by);
          } catch (e) { console.log("[setup] ปรับ Change Over ไม่สำเร็จ:", e.message); }
        }
      }
      logIt(r, by, `ผู้ดูแลระบบแก้ข้อมูล: ${ch.join(" · ") || "ไม่มีอะไรเปลี่ยน"}`);
      if (oldProd.toModel !== r.prod.toModel) remember(r);
      // ใบล่าสุดของรุ่นนี้ที่ Setup เสร็จแล้ว = ค่าที่จำไว้ของรุ่นนั้นต้องตามที่แก้ (ครั้งหน้าเติมให้ถูก) · ใบเก่ากว่าไม่ไปทับของใหม่
      const k = modelKey(r.prod.toModel);
      const newer = S.reqs.some((x) => x.id > r.id && x.form === r.form && x.machine === r.machine && modelKey(x.prod.toModel) === k && x.times.finishAt);
      if (r.times.finishAt && !newer) {
        const prevAt = ((S.models[k] || {}).eng || {})[r.form] && S.models[k].eng[r.form].at;
        rememberEng(r);
        if (prevAt && ((S.models[k] || {}).eng || {})[r.form]) S.models[k].eng[r.form].at = prevAt;   // ไม่ให้ใบที่แก้กลายเป็น "ใบล่าสุดของเครื่อง"
      }
    } else logIt(r, by, "บันทึกผล");
    if (deps.dropShots) deps.dropShots(oldFiles.filter((x) => !newFiles.includes(x)));   // รูปที่ช่างกดลบออก
    done(res, r, by);
  });

  /* ---------- 4. Production ตรวจรับ (= เริ่มผลิต) / จบการผลิต ---------- */
  app.post("/api/setup/:id/confirm", (req, res) => {
    const r = findReq(req.params.id);
    if (!r) return res.status(404).json({ error: "ไม่พบใบขอ Setup นี้" });
    if (r.status !== "confirm") return res.status(409).json({ error: "ใบนี้ยังไม่พร้อมให้ตรวจรับ" });
    const by = who(reqUser(req), (req.body || {}).by);
    if (!by) return res.status(400).json({ error: "ใส่ชื่อผู้ตรวจรับ" });
    r.status = "running"; r.times.confirmAt = now(); r.people.confirmBy = by;
    logIt(r, by, "Production ตรวจรับ เริ่มผลิต");
    countUp(r);
    done(res, r, by);
  });
  app.post("/api/setup/:id/end", (req, res) => {
    const r = findReq(req.params.id);
    if (!r) return res.status(404).json({ error: "ไม่พบใบขอ Setup นี้" });
    if (r.status !== "running") return res.status(409).json({ error: "ใบนี้ไม่ได้อยู่ระหว่างผลิต" });
    const by = who(reqUser(req), (req.body || {}).by);
    if (!by) return res.status(400).json({ error: "ใส่ชื่อ" });
    // ขอมาทั้งกลุ่ม = จบการผลิตทุกใบของชุดที่กำลังผลิต (3 พ.ย. 2026) · แจ้งช่างครั้งเดียว · ใบเดี่ยวเหมือนเดิม
    const sibs = r.batch ? S.reqs.filter((x) => x.batch === r.batch && x.id !== r.id && x.status === "running") : [];
    const at = now();
    if (!sibs.length) endProd(r, by, at, "จบการผลิต");
    else {
      const all = [r, ...sibs].sort((a, b) => a.id - b.id);
      all.forEach((x) => { endProd(x, by, at, "จบการผลิต", true); x.updated_at = at; x.updated_by = by; });
      if (all.some((x) => x.status === "after")) notify("after", { ...r, machineLabel: `${groupName(r)} (${all.map((x) => machineName(x.machine)).join(" · ")})` });
    }
    done(res, r, by);
  });

  /* ---------- 5. ENG อนุมัติ / ตีกลับ ---------- */
  app.post("/api/setup/:id/approve", (req, res) => {
    const r = findReq(req.params.id);
    if (!r) return res.status(404).json({ error: "ไม่พบใบขอ Setup นี้" });
    const u = reqUser(req);
    if (!canApprove(u)) return res.status(403).json({ error: "อนุมัติได้เฉพาะหัวหน้า/ผู้ดูแลระบบ" });
    const by = signName(u);
    const reject = !!(req.body || {}).reject;
    if (reject) {
      if (!["approve", "done"].includes(r.status)) return res.status(409).json({ error: "ใบนี้ยังไม่ได้ส่งอนุมัติ" });
      r.status = "after"; r.rejectNote = text((req.body || {}).note); r.times.approveAt = ""; r.people.approveBy = "";
      logIt(r, by, "ตีกลับให้ช่างแก้" + (r.rejectNote ? `: ${r.rejectNote}` : ""));
    } else {
      if (r.status !== "approve") return res.status(409).json({ error: "ใบนี้ยังไม่ถึงขั้นอนุมัติ" });
      r.status = "done"; r.times.approveAt = now(); r.people.approveBy = by; r.rejectNote = "";
      logIt(r, by, "ENG อนุมัติ");
    }
    done(res, r, by);
  });

  /* ---------- ยกเลิก (ก่อนช่างรับงานเท่านั้น) / ลบ (ผู้ดูแล) ---------- */
  app.post("/api/setup/:id/cancel", (req, res) => {
    const r = findReq(req.params.id);
    if (!r) return res.status(404).json({ error: "ไม่พบใบขอ Setup นี้" });
    const u = reqUser(req);
    // ช่างรับงานไปแล้ว = ยกเลิกได้เฉพาะหัวหน้า (ช่างอาจถอด fixture ไปครึ่งเครื่องแล้ว ต้องมีคนรู้)
    if (r.status !== "req" && !(canApprove(u) && OPEN_ST.includes(r.status)))
      return res.status(409).json({ error: "ช่างรับงานไปแล้ว — ยกเลิกได้เฉพาะหัวหน้า" });
    const by = who(u, (req.body || {}).by);
    if (!by) return res.status(400).json({ error: "ใส่ชื่อผู้ยกเลิก" });
    // ขอมาทั้งกลุ่ม = ยกเลิกทุกใบของชุดที่ช่างยังไม่รับ (ขอผิดครั้งเดียวไม่ต้องกดยกเลิก 4 ครั้ง) · ใบที่ช่างรับไปแล้วไม่ถูกแตะ
    const sibs = r.status === "req" && r.batch ? S.reqs.filter((x) => x.batch === r.batch && x.id !== r.id && x.status === "req") : [];
    const at = now(), reason = text((req.body || {}).reason);
    [r, ...sibs].forEach((x) => {
      x.status = "cancelled"; x.times.cancelAt = at; x.people.cancelBy = by;
      x.cancelReason = reason; x.updated_at = at; x.updated_by = by;
      logIt(x, by, "ยกเลิก" + (reason ? `: ${reason}` : ""));
    });
    done(res, r, by);
  });
  app.delete("/api/setup/:id", (req, res) => {
    const u = reqUser(req);
    if (!isAdmin(u)) return res.status(403).json({ error: "ลบได้เฉพาะผู้ดูแลระบบ" });
    const i = S.reqs.findIndex((r) => r.id === +req.params.id);
    if (i < 0) return res.status(404).json({ error: "ไม่พบใบขอ Setup นี้" });
    if (deps.dropShots) deps.dropShots(filesOf((S.reqs[i].eng || {}).shots));
    const delId = S.reqs[i].id;
    S.reqs.splice(i, 1); save([delId]); broadcast();
    res.json({ ok: true });
  });

  /* หน้ารวมทุกพื้นที่ /hub (25 พ.ย. 2026 · hub_board.js) — อ่านอย่างเดียว
   * open = ใบที่ยังไม่จบทุกพื้นที่ (ยกเว้นกำลังผลิต) · today = ใบที่ขอตั้งแต่ 07:00 ของวันกะนี้ · tech = ป้ายสถานะช่างของแต่ละพื้นที่ */
  function hubSetups() {
    const d = new Date(Date.now() - 7 * 3600e3); d.setHours(7, 0, 0, 0);
    const from = d.toISOString();
    const one = (r) => ({ id: r.id, zone: r.zone, machine: r.machine, machineName: machineName(r.machine), group: groupName(r), status: r.status,
      toModel: (r.prod || {}).toModel || "", requestBy: (r.prod || {}).requestBy || "", at: (r.times || {}).reqAt || r.created_at || "",
      acceptBy: (r.people || {}).acceptBy || "", acceptAt: (r.times || {}).acceptAt || "", finishAt: (r.times || {}).finishAt || "", confirmAt: (r.times || {}).confirmAt || "" });
    const open = S.reqs.filter((r) => ["req", "setting", "confirm", "after", "approve"].includes(r.status)).map(one);
    const today = S.reqs.filter((r) => r.status !== "cancelled" && ((r.times || {}).reqAt || "") >= from).map(one);
    const tech = {}; setupZones().forEach((z) => { const t = techOf(z); if (t) tech[z] = t; });
    return { from, open, today, tech, zones: setupZones().filter((z) => !SETUP_WAITING.includes(z) && !SETUP_ELSEWHERE[z]) };
  }
  /* Dashboard รวมทุกพื้นที่ (27 พ.ย. 2026 · hub_board.js /api/hub/dash) — ใบขอ Setup ที่ไม่ได้ยกเลิก ตามวันกะของเวลาที่ขอ (ตัด 07:00)
   * รอช่าง = ขอ → ช่างรับ · Setup = ช่างรับ → Setup เสร็จ */
  function hubSetupRows(from, to) {
    const p2 = (n) => String(n).padStart(2, "0");
    const dayOf = (iso) => { const d = new Date(Date.parse(iso) - 7 * 3600e3); return isNaN(d) ? "" : `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
    const mn = (a, b) => (a && b ? Math.max(0, (Date.parse(b) - Date.parse(a)) / 60000) : null);
    return S.reqs.filter((r) => r.status !== "cancelled").map((r) => ({ r, t: r.times || {}, day: dayOf((r.times || {}).reqAt || r.created_at || "") }))
      .filter((x) => x.day && x.day >= from && x.day <= to)
      .map(({ r, t, day }) => ({ zone: r.zone, day, mc: machineName(r.machine), tech: (r.people || {}).acceptBy || "",
        wait: mn(t.reqAt, t.acceptAt), setup: mn(t.acceptAt, t.finishAt), open: !t.finishAt }));
  }
  return { hubSetups, hubSetupRows, noLoginReq: (id) => { const r = findReq(id); return !!(r && NOLOGIN_ZONES.includes(r.zone)); }, problemsOf, pendingCount: (zone) => S.reqs.filter((r) => r.zone === zone && ["req", "after"].includes(r.status)).length };
};
