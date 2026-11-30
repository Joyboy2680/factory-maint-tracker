/* ============================================================
   machine_logs.js — log เครื่องของ Automation 2 / EOL 3-4 / COMMU ที่เว็บอ่านเอง (14 ต.ค. 2026)

   เดิมเว็บอ่านตาราง station_* ใน traceability.db ของโปรแกรม V7 (V7 ดูด log มาให้ทุก 30 นาที)
   หน้างาน: "อ่านแบบเดียวกับ A1 แล้วเอา Traceability ออก จะได้ไม่ต้องไปยุ่งกับ V7 เพราะมันทำงานซ้ำซ้อน
             … V7 มันโปรแกรมไว้สำหรับแยกประเภทของ NG ว่ามีอาการอะไร"
   ตอนนี้: เว็บอ่าน log เองจาก share (machine_logs_worker.js ใน worker — ไม่บล็อก server) แล้วเก็บใน
           db/machine_logs.db (ไฟล์แยกจาก data.db — ไม่ให้สำเนาสำรองรายวันบวม) · **เว็บไม่เปิดไฟล์ของ V7 อีก**
   ชื่อตาราง/คอลัมน์เหมือนของ V7 ทุกตัว -> ฟังก์ชันอ่าน (stationOee ฯลฯ) ยกมาจาก traceability.js ทั้งก้อนไม่ต้องแก้
   ประวัติ = เท่าที่ share ยังเก็บ (ตอนเปิดใช้ ย้อนถึง 10 ส.ค. 2026 + ก้อนประวัติในโฟลเดอร์แรก ๆ) — ก่อนนั้นอยู่ใน V7 อย่างเดียว

   ดูดทุก SCAN_EVERY นาที (+ ครั้งแรกหลังเปิด server 1 นาที) · ทีละแหล่ง A2 -> EOL -> COMMU · โฟลเดอร์ที่ดูดแล้วและเก่ากว่า 3 วัน ข้าม
   เขียน DB ที่ thread หลักทีละ CHUNK แถว คั่นด้วย setImmediate (ก้อนประวัติ EOL มี 2 แสนชิ้น — เขียนรวดเดียว = เว็บค้าง)
   ============================================================ */
const fs = require("fs");
const path = require("path");

function q(db, kind, sql, params = []) {
  try { return db.prepare(sql).all(...params); } catch (e) { return []; }
}

/* ============================================================
   Machine OEE — อ่านจากตาราง station_* (เว็บดูดจาก log ของเครื่องเอง — ข้างล่าง)
     station_hourly : สรุปรายชั่วโมง (ชิ้น/เสีย/cycle)
     station_gap    : ทุกช่วงห่าง > 60 วินาที (เก็บดิบ)
     station_defect : เฉพาะชิ้นที่ผลไม่ผ่าน

   เกณฑ์ "ถือว่าเครื่องหยุด" ส่งมาเป็น stopSec ตอน query ได้
   (ไม่ได้ฝังไว้ตอนดูดข้อมูล -> ปรับย้อนหลังได้ตลอด)
   ============================================================ */
// จัดกลุ่มสถานีตามแหล่งข้อมูล — คนละแหล่งเดินคนละจังหวะ เอามารวมกันแล้วอ่านค่าเพี้ยน
//   PROCESS : 9 สถานีจาก Automation2 = สายพานเดียวกัน ไหลต่อกัน cycle ~24 วินาที
//   EOL     : EOL03/EOL04 = เครื่องแยกอิสระ cycle ~35 วินาที
//   COMMU   : ไม่เอาในหน้านี้ — เดินเป็นชุด ๆ ไม่ต่อเนื่อง เกณฑ์ "ห่างเกิน X = หยุด" ใช้ไม่ตรง
// เรียงตามลำดับสถานีบนสายผลิตจริง (ไม่ใช่เรียงตามตัวอักษร)
//   ชิ้นงานไหลจากบนลงล่างตามลำดับนี้
const ST_PROCESS = ["LOAD_CARRIER", "DUST_REMOVAL", "PRESS_FIT", "HEAT_STAKING",
                    "CLOSE_HOUSING", "DISPENSING", "UV", "AOI", "LEAKAGE_TEST", "SEPARATE"];
const ST_GROUPS = { PROCESS: ST_PROCESS, EOL: ["EOL"] };

/* ── รอบวันของโรงงาน: ตัดที่ 07:00 ไม่ใช่เที่ยงคืน ─────────────────────
   กะจบตอน 07:00 ของเช้าวันถัดไป -> "วันที่ 27" = 27 07:00 ถึง 28 06:59
   ถ้าตัดตามปฏิทิน งานกะดึกจะถูกหั่นครึ่ง ไปโผล่เป็นผลผลิตของวันถัดไป
   ทำให้ ชิ้น/วัน และ จำนวนวันที่เดินสาย เพี้ยนทั้งตาราง (โหมดเทียบยิ่งเพี้ยน)

   สองตารางเก็บเวลาคนละแบบ จึงต้องมีสูตรแปลงคนละตัว แต่ให้ผลเป็นวันเดียวกัน
     station_hourly : (day, hour)  -> ชั่วโมง 0-6 เป็นของกะเมื่อวาน
     station_gap    : gap_start เต็ม -> ถอย 7 ชั่วโมงแล้วเอาเฉพาะวันที่
   ตัวเลขก่อนเปลี่ยนกับหลังเปลี่ยนจะไม่เท่ากันเป็นเรื่องปกติ — ของเดิมนับคนละรอบวัน */
const SHIFT_START_HOUR = 7;
const SD_HOURLY = `CASE WHEN hour < ${SHIFT_START_HOUR} THEN date(day,'-1 day') ELSE day END`;
const SD_GAP = `date(gap_start,'-${SHIFT_START_HOUR} hours')`;

function _stGroupSql(f) {
  // คืน (clause, params) สำหรับกรองกลุ่ม — ตัด COMMU ออกเสมอ
  const g = String((f && f.group) || "PROCESS").toUpperCase();
  const list = ST_GROUPS[g] || ST_PROCESS;
  return { sql: `station IN (${list.map(() => "?").join(",")})`, params: list.slice() };
}

function _stWhere(f, tbl) {
  const sd = tbl === "gap" ? SD_GAP : SD_HOURLY;
  const w = [], p = [];
  // กรองด้วย "วันของกะ" แต่คุมช่วง day ดิบไว้ +-1 วันด้วย เพื่อให้ยังใช้ index idx_*_day ได้
  // (ถ้าเหลือแต่เงื่อนไขที่เป็นสูตร SQLite จะ scan ทั้งตาราง)
  if (f && f.date_from) { w.push("day >= date(?,'-1 day')", `${sd} >= ?`); p.push(f.date_from, f.date_from); }
  if (f && f.date_to) { w.push("day <= date(?,'+1 day')", `${sd} <= ?`); p.push(f.date_to, f.date_to); }
  if (f && f.station) { w.push("station = ?"); p.push(f.station); }
  else { const g = _stGroupSql(f); w.push(g.sql); p.push(...g.params); }
  return { clause: w.length ? "WHERE " + w.join(" AND ") : "", params: p };
}

/* ช่วงหยุด "ทุกช่วง" ของวันกะเดียว — ไม่มี LIMIT (25 ก.ย. 2026 สำหรับหน้าบันทึกหยุดไลน์ของ Production, line_stop.js)
 * stationDowntime() ข้างล่างตัดไว้ 300 แถวที่ยาวสุด (พอสำหรับตารางดู) — วันที่ยุ่ง A2 มี 300+ ช่วง
 * ช่วง 1-2 นาทีซึ่งเป็นสิ่งที่ Production จดจริงจะโดนตัดทิ้งเงียบ ๆ ต้องใช้ตัวนี้แทน
 * เรียงตามเวลาเริ่ม ไม่ใช่ตามความยาว (line_stop.js ต้องไล่หา "เครื่องแรกที่หยุด") */
function stationGapsDay(dbInfo, group, day, stopSec) {
  const { db, kind } = dbInfo;
  const { clause, params } = _stWhere({ date_from: day, date_to: day, group }, "gap");
  return q(db, kind, `
    SELECT station, machine, gap_start, gap_end, seconds FROM station_gap ${clause} AND seconds >= ?
    ORDER BY gap_start`, params.concat([Math.max(30, +stopSec || 60)]));
}
// เวลาล่าสุดที่มีข้อมูลเครื่อง — ให้หน้าเว็บบอกได้ว่า "ข้อมูลเครื่องถึงกี่โมง" (V7 ดูดทุก ~30 นาที)
function stationLastTs(dbInfo, group) {
  const { db, kind } = dbInfo;
  const g = _stGroupSql({ group });
  const r = q(db, kind, `SELECT day, hour, last_ts FROM station_hourly WHERE day >= date('now','-3 day') AND ${g.sql}
    ORDER BY day DESC, hour DESC LIMIT 1`, g.params)[0];
  return r ? r.day + " " + String(r.last_ts || (String(r.hour).padStart(2, "0") + ":00")).slice(0, 8) : "";
}

// เวลาชิ้นล่าสุดของทุกสถานี (ย้อนไม่เกิน 2 วัน) — หน้า /monitor ใช้ตัดสินว่าเครื่องเดินอยู่ไหม
function stationLastAll(dbInfo) {
  const { db, kind } = dbInfo;
  const seen = new Set();
  return q(db, kind, `SELECT day, hour, station, machine, last_ts FROM station_hourly WHERE day >= date('now','-2 day') AND pcs > 0
    ORDER BY day DESC, hour DESC`).filter((r) => {
    const k = r.station + "|" + (r.machine || "");
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).map((r) => ({ station: r.station, machine: r.machine || "", ts: r.day + " " + String(r.last_ts || (String(r.hour).padStart(2, "0") + ":00:00")).slice(0, 8) }));
}

function hasStationData(db, kind) {
  try {
    return !!q(db, kind, "SELECT 1 FROM station_hourly LIMIT 1").length;
  } catch { return false; }
}

// OEE ต่อสถานี — Availability/Performance มาจาก log เครื่อง (แม่น)
//   Quality: บาง log ไม่บันทึกของเสีย (เช่น DISPENSING/AOI) -> คืน null ให้ UI แสดง "-"
function stationOee(dbInfo, f) {
  const { db, kind } = dbInfo;
  if (!hasStationData(db, kind)) {
    return { ok: false, error: "ยังไม่มีข้อมูล log เครื่อง — รัน machine_log_processor ก่อน" };
  }
  const stopSec = Math.max(60, +(f && f.stopSec) || 180);
  const { clause, params } = _stWhere(f, "hourly");

  // ชิ้นงาน + cycle + ช่วงเวลาที่เดินในแต่ละวัน  ("วัน" = รอบกะ 07:00-06:59)
  const base = q(db, kind, `
    SELECT station, machine, COUNT(DISTINCT ${SD_HOURLY}) days,
           SUM(pcs) pcs, SUM(ng) ng,
           ROUND(AVG(NULLIF(cycle_sec,0)),1) cycle_sec,
           MIN(cycle_sec) cycle_best
    FROM station_hourly ${clause}
    GROUP BY station, machine ORDER BY station, machine`, params);

  // เวลาที่ "มีการผลิต" ต่อวัน = ชิ้นแรกถึงชิ้นสุดท้าย
  // first_ts/last_ts เก็บแค่เวลา (HH:MM:SS) ไม่มีวันที่ -> MIN/MAX คร่อมเที่ยงคืนไม่ได้
  // จึงแยกเป็นสองท่อนต่อวันปฏิทิน (ก่อน 07:00 / ตั้งแต่ 07:00) แล้วค่อยบวกรวม
  const spanRows = q(db, kind, `
    SELECT station, machine, day, hour < ${SHIFT_START_HOUR} seg,
           MIN(first_ts) f, MAX(last_ts) l
    FROM station_hourly ${clause}
    GROUP BY station, machine, day, hour < ${SHIFT_START_HOUR}`, params);
  const span = {};
  spanRows.forEach((r) => {
    const k = r.station + "|" + (r.machine || "");
    const toSec = (t) => { const p = String(t || "0:0:0").split(":");
      return (+p[0] || 0) * 3600 + (+p[1] || 0) * 60 + (+p[2] || 0); };
    span[k] = (span[k] || 0) + Math.max(0, toSec(r.l) - toSec(r.f));
  });

  // downtime = ผลรวมช่วงห่างที่เกินเกณฑ์
  const gw = _stWhere(f, "gap");
  const downRows = q(db, kind, `
    SELECT station, machine, SUM(seconds) sec, COUNT(*) n
    FROM station_gap ${gw.clause}${gw.clause ? " AND" : "WHERE"} seconds >= ?
    GROUP BY station, machine`, gw.params.concat([stopSec]));
  const down = {};
  downRows.forEach((r) => { down[r.station + "|" + (r.machine || "")] = r; });

  // เรียงตามลำดับสายผลิต — สถานีนอกลิสต์ (เช่น EOL) ต่อท้าย
  base.sort((a, b) => {
    const ia = ST_PROCESS.indexOf(a.station), ib = ST_PROCESS.indexOf(b.station);
    if (ia !== ib) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    return String(a.machine || "").localeCompare(String(b.machine || ""));
  });
  const rows = base.map((b) => {
    const k = b.station + "|" + (b.machine || "");
    const spanSec = span[k] || 0;
    const d = down[k] || { sec: 0, n: 0 };
    const runSec = Math.max(0, spanSec - (d.sec || 0));
    const ideal = b.cycle_best > 0 ? b.cycle_best : b.cycle_sec;
    const avail = spanSec ? (runSec / spanSec) * 100 : 0;
    // Performance = เวลาที่ควรใช้ (cycle ดีที่สุด x ชิ้น) / เวลาเดินจริง
    const perf = runSec ? Math.min(100, (ideal * b.pcs / runSec) * 100) : 0;
    // Quality: ถ้า log ไม่เคยบันทึกของเสียเลย ถือว่า "ไม่มีข้อมูล"
    const qual = b.ng > 0 ? ((b.pcs - b.ng) / b.pcs) * 100 : null;
    const oee = qual === null ? null : (avail / 100) * (perf / 100) * (qual / 100) * 100;
    return {
      station: b.station, machine: b.machine || "",
      group: ST_PROCESS.indexOf(b.station) >= 0 ? "PROCESS" : "EOL",
      days: b.days, pcs: b.pcs, ng: b.ng,
      cycleSec: b.cycle_sec, idealSec: ideal,
      // ส่งทั้งวินาทีดิบ (ไว้แสดง HH:MM:SS) และนาที (ไว้คำนวณ/เทียบ)
      spanSeconds: Math.round(spanSec),
      runSeconds: Math.round(runSec),
      downSeconds: Math.round(d.sec || 0),
      spanMinutes: Math.round(spanSec / 60),
      runMinutes: Math.round(runSec / 60),
      downMinutes: Math.round((d.sec || 0) / 60),
      stops: d.n || 0,
      availability: +avail.toFixed(1),
      performance: +perf.toFixed(1),
      quality: qual === null ? null : +qual.toFixed(2),
      oee: oee === null ? null : +oee.toFixed(1),
    };
  });
  return { ok: true, stopSec, rows };
}

/* นับชิ้นงานระหว่างสองเวลา (ใช้กับ "1 ถังกาวได้กี่ชิ้น")
   station_hourly เก็บเป็นราย "ชั่วโมง" ไม่ใช่รายชิ้น -> ชั่วโมงหัวท้ายที่ถูกตัดกลางคัน
   ต้องเฉลี่ยตามสัดส่วนนาที ตัวเลขจึงเป็นค่าประมาณ (คลาดได้ไม่เกิน ~1 ชั่วโมงของงาน)
   จะให้แม่นกว่านี้ต้องเก็บ timestamp รายชิ้น ซึ่ง V7 ตั้งใจไม่เก็บเพราะ DB จะบวม */
function pcsBetween(dbInfo, station, machine, fromTs, toTs) {
  const { db, kind } = dbInfo;
  const dFrom = String(fromTs).slice(0, 10), dTo = String(toTs).slice(0, 10);
  const hFrom = +String(fromTs).slice(11, 13), hTo = +String(toTs).slice(11, 13);
  const mFrom = +String(fromTs).slice(14, 16), mTo = +String(toTs).slice(14, 16);
  const w = ["station = ?", "day >= ?", "day <= ?"], pr = [station, dFrom, dTo];
  if (machine) { w.push("machine = ?"); pr.push(machine); }
  const rows = q(db, kind, `SELECT day, hour, pcs FROM station_hourly
      WHERE ${w.join(" AND ")}`, pr);
  let pcs = 0;
  for (const r of rows) {
    const startOfHour = r.day === dFrom && r.hour === hFrom;
    const endOfHour = r.day === dTo && r.hour === hTo;
    // อยู่นอกช่วง (ชั่วโมงก่อนเริ่ม / หลังจบ) — ตัดทิ้ง
    if (r.day === dFrom && r.hour < hFrom) continue;
    if (r.day === dTo && r.hour > hTo) continue;
    if (startOfHour && endOfHour) pcs += r.pcs * Math.max(0, (mTo - mFrom) / 60);
    else if (startOfHour) pcs += r.pcs * ((60 - mFrom) / 60);
    else if (endOfHour) pcs += r.pcs * (mTo / 60);
    else pcs += r.pcs;
  }
  return Math.round(pcs);
}

// รายการช่วงที่เครื่องหยุด (เวลาจริงต่อเนื่อง)
function stationDowntime(dbInfo, f) {
  const { db, kind } = dbInfo;
  const stopSec = Math.max(60, +(f && f.stopSec) || 180);
  const { clause, params } = _stWhere(f, "gap");
  // คืน day เป็น "วันของกะ" — ที่หยุดตอนตี 2 ของวันที่ 28 ถือเป็นงานของวันที่ 27
  return q(db, kind, `
    SELECT station, machine, gap_start, gap_end, seconds, ${SD_GAP} day
    FROM station_gap ${clause}${clause ? " AND" : "WHERE"} seconds >= ?
    ORDER BY seconds DESC LIMIT 300`, params.concat([stopSec]));
}

/* ===== หน้า OEE Dashboard ของ AUTOMATION (oee_board.js · 14 ต.ค. 2026) =====
 * ชิ้นรายชั่วโมงของทุกสถานีที่ใช้นับ "ชิ้นออกจากไลน์" ต่อวันกะ — คืนแถวดิบ ให้ oee_board.js รวมเอง
 *   PROCESS (Automation 2) ทั้ง 10 สถานี — เลือกสถานีที่ชิ้นมากสุดต่อวัน (ห้ามบวก: ชิ้นเดียวผ่านทุกสถานี)
 *   EOL แยกเครื่อง EOL03/EOL04 · COMMU 4 slot เดินคู่ขนาน = บวกกัน
 * เดือนหนึ่ง ~8 พันแถว (เฉพาะชั่วโมงที่มีชิ้น) */
function lineHourly(dbInfo, from, to) {
  const { db, kind } = dbInfo;
  if (!hasStationData(db, kind)) return [];
  const st = ST_PROCESS.concat(["EOL", "COMMU"]);
  return q(db, kind, `
    SELECT ${SD_HOURLY} sd, hour, station, machine, pcs, ng, first_ts, last_ts FROM station_hourly
    WHERE day >= date(?,'-1 day') AND day <= date(?,'+1 day') AND ${SD_HOURLY} BETWEEN ? AND ?
      AND station IN (${st.map(() => "?").join(",")}) AND pcs > 0`, [from, to, from, to, ...st]);
}

// แนวโน้มรายวัน (ทุกสถานีรวม หรือเลือกสถานี)
function stationTrend(dbInfo, f) {
  const { db, kind } = dbInfo;
  const stopSec = Math.max(60, +(f && f.stopSec) || 180);
  const { clause, params } = _stWhere(f, "hourly");
  // GROUP BY 1 (ตำแหน่ง) ไม่ใช่ GROUP BY day — ชื่อ day ตอนนี้เป็น alias ของสูตร ไม่ใช่คอลัมน์
  const prod = q(db, kind, `
    SELECT ${SD_HOURLY} day, SUM(pcs) pcs, SUM(ng) ng FROM station_hourly ${clause}
    GROUP BY 1 ORDER BY 1`, params);
  const gw = _stWhere(f, "gap");
  const dn = q(db, kind, `
    SELECT ${SD_GAP} day, SUM(seconds) sec, COUNT(*) n FROM station_gap ${gw.clause}${gw.clause ? " AND" : "WHERE"} seconds >= ?
    GROUP BY 1`, gw.params.concat([stopSec]));
  const dmap = {};
  dn.forEach((r) => { dmap[r.day] = r; });
  return prod.map((r) => ({
    day: r.day, pcs: r.pcs, ng: r.ng,
    downSeconds: Math.round(((dmap[r.day] || {}).sec || 0)),
    downMinutes: Math.round(((dmap[r.day] || {}).sec || 0) / 60),
    stops: (dmap[r.day] || {}).n || 0,
  }));
}

// รายชื่อสถานี + ช่วงวันที่มีข้อมูล
function stationList(dbInfo) {
  const { db, kind } = dbInfo;
  if (!hasStationData(db, kind)) return { ok: false, stations: [], minDay: "", maxDay: "" };
  const st = q(db, kind, `SELECT station, machine, COUNT(DISTINCT ${SD_HOURLY}) days,
      MIN(${SD_HOURLY}) f, MAX(${SD_HOURLY}) l FROM station_hourly
      WHERE station != 'COMMU'
      GROUP BY station, machine ORDER BY station, machine`)
    .map((r) => ({ ...r, group: ST_PROCESS.indexOf(r.station) >= 0 ? "PROCESS" : "EOL" }));
  // maxDay = วันของกะล่าสุด ไม่ใช่วันปฏิทินล่าสุด — ตี 3 ของวันนี้ยังนับเป็นกะเมื่อวาน
  const r = q(db, kind, `SELECT MIN(${SD_HOURLY}) f, MAX(${SD_HOURLY}) l FROM station_hourly`)[0] || {};
  return { ok: true, stations: st, minDay: r.f || "", maxDay: r.l || "" };
}


/* ===================== DB + ตัวดูด ===================== */
const BASE_DEFAULT = "//200.100.100.18/Engineer/TEST-ENGINEER/Automation ENG/Backup_Automation";
const SOURCES = [["A2", "Automation2"], ["EOL", "EOL"], ["COMMU", "Commu"]];
const SCAN_EVERY = 10 * 60e3;
const CHUNK = 1000;
let _db = null, _base = BASE_DEFAULT, _onChange = () => {}, _ver = 0, _timer = 0;
const _state = { running: false, src: "", lastOk: "", lastErr: "", folders: 0, rows: 0 };

function open(dbFile) {
  if (_db) return _db;
  const { DatabaseSync } = require("node:sqlite");
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS station_hourly (
      day TEXT NOT NULL, hour INTEGER NOT NULL, station TEXT NOT NULL, machine TEXT NOT NULL DEFAULT '',
      pcs INTEGER DEFAULT 0, ng INTEGER DEFAULT 0, cycle_sec REAL DEFAULT 0, first_ts TEXT, last_ts TEXT,
      PRIMARY KEY (day, hour, station, machine));
    CREATE TABLE IF NOT EXISTS station_gap (
      station TEXT NOT NULL, machine TEXT NOT NULL DEFAULT '', gap_start TEXT NOT NULL, gap_end TEXT NOT NULL,
      seconds INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY (station, machine, gap_start));
    CREATE TABLE IF NOT EXISTS station_defect (
      station TEXT NOT NULL, machine TEXT NOT NULL DEFAULT '', ts TEXT NOT NULL, serial_no TEXT NOT NULL DEFAULT '',
      tool_id TEXT DEFAULT '', detail TEXT DEFAULT '', day TEXT NOT NULL, PRIMARY KEY (station, machine, ts, serial_no));
    CREATE TABLE IF NOT EXISTS station_ingest (
      source TEXT NOT NULL, folder TEXT NOT NULL, signature TEXT, rows_in INTEGER DEFAULT 0, done_at TEXT,
      PRIMARY KEY (source, folder));
    CREATE INDEX IF NOT EXISTS idx_sh_day ON station_hourly(day, station);
    CREATE INDEX IF NOT EXISTS idx_sg_day ON station_gap(day, station);
    CREATE INDEX IF NOT EXISTS idx_sd_day ON station_defect(day, station);`);
  return (_db = db);
}
const info = () => ({ db: _db, kind: "node" });

/* worker เปิดเฉพาะตอนดูด แล้วปิดทิ้ง (เครื่อง server แรมน้อย) */
function runSource(src, dir) {
  return new Promise((resolve) => {
    const { Worker } = require("worker_threads");
    const known = {};
    _db.prepare("SELECT folder, signature FROM station_ingest WHERE source=?").all(src).forEach((r) => { known[r.folder] = { sig: r.signature }; });
    const w = new Worker(path.join(__dirname, "machine_logs_worker.js"));
    let chain = Promise.resolve(), n = 0, err = "", ended = false;
    const finish = () => { if (ended) return; ended = true; chain.then(() => { w.terminate(); resolve({ n, err }); }); };
    w.on("message", (m) => {
      if (m.warn) { console.log("[mlogs]", m.warn); return; }
      if (m.done) { err = m.error || ""; finish(); return; }
      // ก้อนแถว (part) เขียนทันที · ข้อความปิดโฟลเดอร์ (folder/sig/n) = จดว่าดูดแล้ว — ลำดับตาม chain เดียว
      if (m.part) { const p = m.part; chain = chain.then(() => writeRows(p.k, p.rows)).catch((e) => { err = e.message; }); return; }
      chain = chain.then(() => doneFolder(src, m.folder, m.sig, m.n)).then((k) => { n += k; _state.folders++; })
        .catch((e) => { err = e.message; });
    });
    w.on("error", (e) => { err = e.message; finish(); });
    w.on("exit", () => finish());
    w.postMessage({ id: 1, src, base: dir, known });
  });
}
/* เขียนแถวของโฟลเดอร์ — INSERT OR REPLACE แบบเดียวกับ V7 (ชั่วโมงเดียวกันจากโฟลเดอร์ทีหลังเขียนทับ) */
const SQL = {
  hourly: "INSERT OR REPLACE INTO station_hourly (day,hour,station,machine,pcs,ng,cycle_sec,first_ts,last_ts) VALUES (?,?,?,?,?,?,?,?,?)",
  gap: "INSERT OR REPLACE INTO station_gap (station,machine,gap_start,gap_end,seconds,day) VALUES (?,?,?,?,?,?)",
  defect: "INSERT OR REPLACE INTO station_defect (station,machine,ts,serial_no,tool_id,detail,day) VALUES (?,?,?,?,?,?,?)",
};
async function writeRows(k, list) {
  const st = _db.prepare(SQL[k]);
  for (let i = 0; i < list.length; i += CHUNK) {
    _db.exec("BEGIN");
    try { list.slice(i, i + CHUNK).forEach((r) => st.run(...r)); _db.exec("COMMIT"); }
    catch (e) { try { _db.exec("ROLLBACK"); } catch {} throw e; }
    await new Promise((r) => setImmediate(r));
  }
}
/* จดว่าโฟลเดอร์นี้ดูดครบแล้ว (หลังแถวทุกก้อนเขียนเสร็จ) — โฟลเดอร์ที่ไม่ถึงตรงนี้ (worker ล้มกลางทาง) จะถูกดูดใหม่รอบหน้า */
function doneFolder(src, folder, sig, n) {
  _db.prepare("INSERT OR REPLACE INTO station_ingest (source,folder,signature,rows_in,done_at) VALUES (?,?,?,?,datetime('now','localtime'))")
    .run(src, folder, sig, n || 0);
  _ver++;
  _state.rows += n || 0;
  if ((n || 0) > 0) console.log(`[mlogs] ${src} ${folder}: ${n.toLocaleString("en-US")} ชิ้น`);
  return n || 0;
}
async function scanAll() {
  if (_state.running || !_db) return;
  _state.running = true; _state.folders = 0; _state.rows = 0;
  const errs = [];
  try {
    for (const [src, sub] of SOURCES) {
      _state.src = src;
      const r = await runSource(src, path.join(_base, sub));
      if (r.err) errs.push(`${src}: ${r.err}`);
    }
  } catch (e) { errs.push(e.message); }
  _state.running = false; _state.src = "";
  _state.lastErr = errs.join(" · ");
  if (!errs.length) _state.lastOk = new Date().toLocaleString("sv-SE").slice(0, 16);
  if (errs.length) console.log("[mlogs] ดูดไม่ครบ:", _state.lastErr);
  if (_state.folders) _onChange();
}
/* opts: { dbFile, base, onChange, firstDelay } — onChange = broadcast() ให้หน้าเว็บถามใหม่เมื่อมีข้อมูลเครื่องเข้า */
function start(opts) {
  open(opts.dbFile);
  if (opts.base) _base = String(opts.base);
  if (opts.onChange) _onChange = opts.onChange;
  clearInterval(_timer);
  const run = () => scanAll().catch((e) => { _state.running = false; console.log("[mlogs]", e.message); });
  setTimeout(run, opts.firstDelay != null ? opts.firstDelay : 60e3);
  _timer = setInterval(run, SCAN_EVERY);
}

/* แคชผลอ่าน — ล้างเองเมื่อมีการเขียน (_ver) · อายุไม่เกิน 60 วิ (วันนี้ยังโตอยู่) */
const _cache = new Map();
function cached(key, fn) {
  const k = _ver + "|" + key, hit = _cache.get(k);
  if (hit && Date.now() - hit.at < 60e3) return hit.v;
  if (_cache.size > 200) _cache.clear();
  const v = fn();
  _cache.set(k, { at: Date.now(), v });
  return v;
}
const need = () => (_db ? null : { ok: false, error: "ยังไม่ได้เปิดฐานข้อมูล log เครื่อง" });

/* หน้าตาเดียวกับ traceability.js เดิม (อาร์กิวเมนต์แรก cp ไม่ใช้แล้ว) — server.js / line_stop.js / oee_board.js เรียกต่อได้ไม่ต้องแก้ */
module.exports = {
  SHIFT_START_HOUR, ST_PROCESS, start, scanAll, open, status: () => ({ ..._state, base: _base }),
  stationOee: (cp, f) => need() || cached("oee|" + JSON.stringify(f || {}), () => stationOee(info(), f || {})),
  stationDowntime: (cp, f) => need() || cached("down|" + JSON.stringify(f || {}), () => stationDowntime(info(), f || {})),
  stationTrend: (cp, f) => need() || cached("trend|" + JSON.stringify(f || {}), () => stationTrend(info(), f || {})),
  stationGapsDay: (cp, group, day, stopSec) => need() || cached(["gapday", group, day, stopSec].join("|"), () => stationGapsDay(info(), group, day, stopSec)),
  stationLastTs: (cp, group) => (_db ? cached("last|" + group, () => stationLastTs(info(), group)) : ""),
  stationLastAll: () => (_db ? cached("lastall", () => stationLastAll(info())) : []),
  stationList: () => need() || cached("list", () => stationList(info())),
  lineHourly: (cp, from, to) => need() || cached(["lnhr", from, to].join("|"), () => lineHourly(info(), from, to)),
  pcsBetween: (cp, station, machine, from, to) => (_db ? pcsBetween(info(), station, machine, from, to) : 0),
};
