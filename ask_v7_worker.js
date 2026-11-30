/* ask_v7_worker.js — ตัวค้นข้อมูลของ "ถามข้อมูล" (ask_v7.js) · รันใน worker_threads ไม่ใช่ใน server หลัก
 *
 * เปิดฐานข้อมูลของโปรแกรมทดสอบแบบ **อ่านอย่างเดียว** (readOnly + query_only) — ห้ามเขียนเด็ดขาด
 *   v7  = traceability.db ของ V7 (AUTOMATION)
 *   sis = sis_traceability.db ของ SIS_Traceability (พื้นที่ SIS · 23 ต.ค. 2026 "ให้แบ่งเป็น ZONE ZONE ไป")
 * ทุกคำสั่งในไฟล์นี้ต้องวิ่งตาม index ที่ V7 สร้างไว้ (serial_no / test_date) — วัดจริง 23 ต.ค. 2026:
 *   ค้น serial ทุกตาราง 1–7 ms · daily_summary 1–3 ms · ไล่ serial ที่ NG อาการเดียวทั้งวัน ~0.4 s
 *   ⚠ อย่าค้น eol_records ด้วย serial_assy — ไม่มี index สแกนทั้งตาราง 7 วินาที (24 หลักไปค้น commu_records แทน)
 *   ⚠ อย่าใส่ UPPER()/LIKE '%..' ครอบคอลัมน์ที่มี index (กฎเดียวกับ v7/CLAUDE.md "Performance constraints")
 * กติกานับ (latest-wins · ICT ข้าม SKIP · ตัด test master) ตรงกับ v7/core/summary_rollup.py */
const { parentPort, workerData } = require("worker_threads");
const { DatabaseSync } = require("node:sqlite");

const dbs = {};
function open(name = "v7") {
  if (dbs[name]) return dbs[name];
  const p = (workerData.paths || {})[name];
  if (!p) throw new Error(name === "sis" ? "ไม่พบฐานข้อมูลของ SIS (sis_traceability.db)" : "ไม่พบฐานข้อมูลของ V7 (traceability.db)");
  const db = new DatabaseSync(p, { readOnly: true });
  // query_only กันพลาดซ้ำอีกชั้น · cache เล็ก (เครื่อง server แรม 7.6 GB) · busy_timeout เผื่อโปรแกรมเจ้าของกำลัง checkpoint
  db.exec("PRAGMA query_only=1; PRAGMA cache_size=-16000; PRAGMA busy_timeout=3000; PRAGMA temp_store=MEMORY");
  return (dbs[name] = db);
}
const all = (sql, ...p) => open("v7").prepare(sql).all(...p);
const get = (sql, ...p) => open("v7").prepare(sql).get(...p);
const sAll = (sql, ...p) => open("sis").prepare(sql).all(...p);
const sGet = (sql, ...p) => open("sis").prepare(sql).get(...p);

// ชื่ออาการของ ICT / EOL — นิพจน์เดียวกับ summary_rollup.py (ชื่อใน top_failures ต้องหาเจอด้วยนิพจน์นี้)
const ICT_NAME = "step_type||' | '||CASE WHEN instr(step_test,'#')>0 THEN substr(step_test,1,instr(step_test,'#')-1) ELSE step_test END";
const EOL_NAME = "trim(CASE WHEN instr(error_code,'[')>0 AND (instr(error_code,'(')=0 OR instr(error_code,'[')<instr(error_code,'(')) " +
  "THEN substr(error_code,1,instr(error_code,'[')-1) WHEN instr(error_code,'(')>0 THEN substr(error_code,1,instr(error_code,'(')-1) ELSE error_code END)";
const NOT_TM = "serial_no NOT IN (SELECT serial_no FROM test_master_serials)";
const LIM = 50;   // ไฟล์ล่าสุดกี่ไฟล์ต่อสถานีต่อ serial

/* ---------- สรุปรายวันที่ V7 คำนวณไว้แล้ว (daily_summary) ---------- */
function summary(date) {
  const rows = all(`SELECT source_type, total_count, pass_count, fail_count, not_process, not_check, yield_pct,
      top_failures, payload, updated_at FROM daily_summary WHERE summary_date = ?`, date);
  const latest = (get("SELECT MAX(summary_date) d FROM daily_summary") || {}).d || null;
  return { rows, latest };
}

/* ---------- ประวัติของ serial ทุกสถานี ---------- */
function serial(sn) {
  const out = { sn, ict: [], fct: [], eol: [], commu: [], proc: [], tm: false, cands: [] };
  if (/^0\d{23}$/.test(sn)) {
    // 24 หลัก = Serial Assembly (ECU + EOLSN) ที่ COMMU ใช้ — ICT/FCT/EOL ใช้ SSN 18 หลัก
    out.assy = true;
    out.commu = all(`SELECT serial_no, test_time, test_date, result, sw_version FROM commu_records
      WHERE serial_no = ? ORDER BY test_time DESC LIMIT ${LIM}`, sn);
  } else {
    out.ict = all(`SELECT test_datetime t, MAX(result) r,
        SUM(CASE WHEN step_result IN ('F','FAIL') THEN 1 ELSE 0 END) nf,
        GROUP_CONCAT(CASE WHEN step_result IN ('F','FAIL') THEN ${ICT_NAME} END, ' · ') f
      FROM ict_records WHERE serial_no = ? GROUP BY test_datetime ORDER BY test_datetime DESC LIMIT ${LIM}`, sn);
    out.fct = all(`SELECT test_datetime t, MAX(file_result) r,
        SUM(CASE WHEN step_result = 'FAIL' THEN 1 ELSE 0 END) nf,
        GROUP_CONCAT(CASE WHEN step_result = 'FAIL' THEN step_name END, ' · ') f
      FROM fct_records WHERE serial_no = ? GROUP BY test_datetime ORDER BY test_datetime DESC LIMIT ${LIM}`, sn);
    // EOL เก็บ 1 แถวต่ออาการ — ไฟล์เดียว NOK 4 อาการ = 4 แถว เวลาเดียวกัน · รวมเป็น 1 รอบต่อไฟล์ (test_datetime) แบบ ICT/FCT
    // หน้างาน 19 พ.ย. 2026: "110763005300918603 ขึ้นว่า retest 10 รอบทั้งที่มันแค่ 4 รอบ … รอบเดียวกันแสดงอาการของรอบนั้นแล้วนับแค่ retest 1"
    // char(31) คั่นอาการ (ชื่ออาการมีจุลภาคได้) → ตัดซ้ำใน JS (ไฟล์ที่ V7 นำเข้าซ้ำ = แถวซ้ำ)
    out.eol = all(`SELECT test_datetime t, CASE WHEN SUM(test_result = 'NOK') > 0 THEN 'NOK' ELSE MAX(test_result) END r,
        GROUP_CONCAT(NULLIF(error_code, ''), char(31)) f, MAX(machine_no) m, MAX(serial_assy) a
      FROM eol_records WHERE serial_no = ? GROUP BY test_datetime ORDER BY test_datetime DESC LIMIT ${LIM}`, sn)
      .map((r) => ({ ...r, f: r.f ? [...new Set(r.f.split("\x1f"))].join(" · ") : "" }));
    // COMMU เก็บ Serial Assembly — ต่อผ่าน eol_records.serial_assy (retest ที่ EOL ได้ EOLSN ใหม่ = หลายค่า)
    const assy = [...new Set(out.eol.map((r) => r.a).filter((a) => a && a !== "-"))];
    if (assy.length) out.commu = all(`SELECT serial_no, test_time, test_date, result, sw_version FROM commu_records
      WHERE serial_no IN (${assy.map(() => "?").join(",")}) ORDER BY test_time DESC LIMIT ${LIM}`, ...assy);
    out.proc = all(`SELECT process_name p, result_status r, model, tracking, update_at u, test_date d
      FROM process_records WHERE serial_no = ? ORDER BY test_date DESC, id DESC LIMIT ${LIM}`, sn);
  }
  out.tm = !!get("SELECT 1 x FROM test_master_serials WHERE serial_no = ?", sn);
  const found = out.ict.length + out.fct.length + out.eol.length + out.commu.length + out.proc.length;
  if (!found && sn.length >= 8) {
    // ไม่เจอตรงตัว — ลองหาแบบ "ขึ้นต้นด้วย" (ช่วงค่าบน index · LIKE 'x%' ใช้ index ไม่ได้)
    const hi = sn.slice(0, -1) + String.fromCharCode(sn.charCodeAt(sn.length - 1) + 1);
    const set = new Set();
    for (const tb of ["eol_records", "fct_records", "ict_records", "commu_records"]) {
      for (const r of all(`SELECT DISTINCT serial_no FROM ${tb} WHERE serial_no >= ? AND serial_no < ? LIMIT 8`, sn, hi)) set.add(r.serial_no);
      if (set.size >= 8) break;
    }
    out.cands = [...set].slice(0, 8);
  }
  return out;
}

/* ---------- ช่วงวัน (ถามเป็นสัปดาห์ — 27 ต.ค. 2026 หน้างาน "ถ้าถามเป็นอาทิตย์นี่ได้ไหม") ----------
 * นับแบบรายงานรายสัปดาห์ของ V7 (get_*_summary(date_from, date_to)): ชิ้น = serial ไม่ซ้ำ "ทั้งช่วง" ไม่ใช่บวกยอดรายวัน
 * ⚠ ใช้ test_date IN (วัน1, วัน2, …) ไม่ใช่ BETWEEN — index (test_date, step_result) กระโดดหาแถว FAIL ได้ทีละวัน
 *   ถ้าเป็นช่วง ค่า step_result ใช้ index ไม่ได้ = ไล่ทุกแถวของ 7 วัน · วันเดียว = IN (?) เท่ากับ test_date = ? เดิม */
function daysOf(from, to = from) {
  const out = [], d = new Date(from + "T00:00:00"), end = new Date((to || from) + "T00:00:00");
  for (let i = 0; d <= end && i < 31; i++, d.setDate(d.getDate() + 1))
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  return out.length ? out : [from];
}
const dayIn = (ds, col = "test_date") => `${col} IN (${ds.map(() => "?").join(",")})`;

/* ---------- serial ที่ NG อาการนี้ในวันนั้น (กดจากรายการอาการ) ---------- */
const NG_SRC = {
  // n = จำนวนไฟล์ทดสอบของ serial นั้นในวันนั้น (= รอบ Retest · หน้างาน "AUTOMATION เอารอบ Retest มาด้วย") — นับบน index (serial, date, datetime)
  ICT: { tb: "ict_records", n: "SELECT COUNT(DISTINCT test_datetime) n FROM ict_records WHERE serial_no = ? AND ", w: `step_result IN ('F','FAIL') AND (${ICT_NAME}) = ?`,
    // ไฟล์ล่าสุดของ serial: เดินตาม index (serial_no, test_date, test_datetime) ถอยหลัง ไม่ต้องเรียงเอง
    last: "SELECT result r FROM ict_records WHERE serial_no = ? AND result NOT IN ('S','SKIP') ORDER BY test_date DESC, test_datetime DESC LIMIT 1",
    ok: (r) => /^(P|PASS)$/i.test(r) },
  FCT: { tb: "fct_records", w: "step_result = 'FAIL' AND step_name = ?",
    n: "SELECT COUNT(DISTINCT test_datetime) n FROM fct_records WHERE serial_no = ? AND ",
    last: "SELECT file_result r FROM fct_records WHERE serial_no = ? ORDER BY test_date DESC, test_datetime DESC LIMIT 1",
    ok: (r) => /^PASS$/i.test(r) },
  EOL: { tb: "eol_records", w: `test_result = 'NOK' AND (${EOL_NAME}) = ?`,
    // รอบ = ไฟล์ (test_datetime) ไม่ใช่แถว — EOL เก็บแถวละอาการ (19 พ.ย. 2026)
    n: "SELECT COUNT(DISTINCT test_datetime) n FROM eol_records WHERE serial_no = ? AND ",
    last: "SELECT test_result r FROM eol_records WHERE serial_no = ? ORDER BY test_date DESC, test_datetime DESC LIMIT 1",
    ok: (r) => /^OK$/i.test(r) },
  PROCESS: { tb: "process_records", w: "UPPER(result_status) = 'FAIL' AND process_name = ?", dt: "update_at" },
};
// to = วันสุดท้ายของช่วง (ถามเป็นสัปดาห์ — 27 ต.ค. 2026) · ไม่ส่ง = วันเดียว
function ngSerials(station, date, name, to = date) {
  const s = NG_SRC[station];
  if (!s) return { rows: [], total: 0 };
  const dt = s.dt || "test_datetime", ds = daysOf(date, to), inD = dayIn(ds);
  const where = `${inD} AND ${s.w} AND ${NOT_TM}`;
  // อ่านรอบเดียวแล้วนับ/ตัดในนี้ (เดิม COUNT แยกอีกรอบ = สแกนแถว FAIL ของวันนั้นสองเที่ยว)
  const every = all(`SELECT serial_no sn, MAX(${dt}) t FROM ${s.tb} WHERE ${where} GROUP BY serial_no`, ...ds, name)
    .sort((a, b) => String(b.t).localeCompare(String(a.t)));
  const total = every.length, rows = every.slice(0, 30);
  if (s.last) for (const r of rows) {
    const l = get(s.last, r.sn);
    r.latest = l ? l.r : null; r.ok = l ? s.ok(l.r) : false;
    if (s.n) r.tests = (get(s.n + inD, r.sn, ...ds) || {}).n || 0;
  }
  return { rows, total };
}

/* ---------- Yield / NG / Retest ของสถานีหนึ่งในวันหนึ่ง — นับสดจากไฟล์ทดสอบ (23 ต.ค. 2026) ----------
 * เดิมอ่าน daily_summary ของ V7 แต่ V7 สรุปตอนตี 1 ขณะที่กะของ "เมื่อวาน" ยังวิ่งถึง 07:00 — เช้า 23 ต.ค. FCT ของ 22 ต.ค.
 *   ในสรุปมี 937 ชิ้น ไฟล์จริง 2,309 ชิ้น · และสรุปไม่เก็บอาการของตัวที่ Retest ผ่านแล้ว (หน้างาน "retest บอกหน้าอาการได้ไหม")
 * กติกาเดียวกับ v7/core/summary_rollup.py: ชิ้น = serial ไม่ซ้ำของวัน · เคย NG = มี step FAIL (EOL = NOK) ในวันนั้น ·
 *   NG = เคย NG แล้ว "ไฟล์ล่าสุดของ serial นั้น (ทุกวัน)" ยังไม่ผ่าน (latest-wins) · ICT ข้าม SKIP + ตัดแผงที่ fail > 18 step ·
 *   EOL "NG ≥3 ครั้ง" = ยัง NG และ NOK ในวันนั้นตั้งแต่ 3 ไฟล์ · ตัด test master
 * Retest ผ่าน = เคย NG แล้วไฟล์ล่าสุดผ่าน — อาการ = step ที่เคย FAIL ของตัวพวกนั้น
 * เดินตาม index ล้วน: (test_date, step_result) หาแถวที่ FAIL · (serial_no, test_datetime) หาไฟล์ล่าสุดทีละ serial */
const DAY_SRC = {
  ICT: { tb: "ict_records", name: ICT_NAME, w: "step_result IN ('F','FAIL')",
    last: "SELECT result r FROM ict_records WHERE serial_no = ? AND result NOT IN ('S','SKIP') ORDER BY test_datetime DESC LIMIT 1",
    ok: (r) => /^(P|PASS)$/i.test(r) },
  FCT: { tb: "fct_records", name: "step_name", w: "step_result = 'FAIL'",
    last: "SELECT file_result r FROM fct_records WHERE serial_no = ? ORDER BY test_datetime DESC LIMIT 1",
    ok: (r) => /^PASS$/i.test(r) },
  EOL: { tb: "eol_records", name: EOL_NAME, w: "test_result = 'NOK' AND error_code IS NOT NULL AND error_code <> ''", fail: "test_result = 'NOK'",
    last: "SELECT test_result r FROM eol_records WHERE serial_no = ? ORDER BY test_datetime DESC LIMIT 1",
    ok: (r) => /^OK$/i.test(r) },
  COMMU: { tb: "commu_records", fail: "UPPER(result) IN ('FAIL','F')",
    last: "SELECT result r FROM commu_records WHERE serial_no = ? AND test_time IS NOT NULL AND test_time <> '' ORDER BY test_time DESC LIMIT 1",
    ok: (r) => /^(PASS|P|OK)$/i.test(r) },
};
// to = วันสุดท้ายของช่วง (ถามเป็นสัปดาห์) · ชิ้น / เคย NG / NG / Retest = serial ไม่ซ้ำทั้งช่วง แบบรายงานสัปดาห์ของ V7
//   ICT แผงเสีย (> 18 step) ดูทีละวันแบบ V7 (_o18 ใน get_ict_summary) · EOL "NG ≥3 ครั้ง" นับไฟล์ NOK ทั้งช่วง (_make_ng3_table)
function stDay(station, date, to = date) {
  const ds = daysOf(date, to), inD = dayIn(ds);
  if (station === "PROCESS") {
    // PROCESS ไม่มี latest-wins (summary_rollup._calc_process) — Yield หารด้วยตัวที่เข้า process จริง (Pass+Fail)
    const r = get(`SELECT COUNT(DISTINCT serial_no) total,
        COUNT(DISTINCT CASE WHEN UPPER(result_status) = 'PASS' THEN serial_no END) pass,
        COUNT(DISTINCT CASE WHEN UPPER(result_status) = 'FAIL' THEN serial_no END) ng,
        COUNT(DISTINCT CASE WHEN UPPER(result_status) LIKE 'NOT PROCESS%' THEN serial_no END) np,
        COUNT(DISTINCT CASE WHEN UPPER(result_status) IN ('PASS','FAIL') THEN serial_no END) run
      FROM process_records WHERE ${inD} AND ${NOT_TM}`, ...ds) || {};
    const top = r.ng ? all(`SELECT process_name name, COUNT(DISTINCT serial_no) count FROM process_records
      WHERE ${inD} AND UPPER(result_status) = 'FAIL' AND ${NOT_TM} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`, ...ds) : [];
    return { station, total: r.total || 0, pass: r.pass || 0, ng: r.ng || 0, np: r.np || 0, run: r.run || 0, top, rt: [] };
  }
  const s = DAY_SRC[station];
  if (!s) return null;
  const total = (get(`SELECT COUNT(DISTINCT serial_no) n FROM ${s.tb} WHERE ${inD} AND ${NOT_TM}`, ...ds) || {}).n || 0;
  if (!total) return { station, total: 0 };
  // serial ที่เคย NG ในช่วง + อาการ (COMMU ไม่มีอาการเก็บไว้) · แยกวัน = ดูแผงเสียของ ICT ทีละวัน
  // ⚠ GROUP BY +serial_no — ถ้าเขียน GROUP BY 1, 2 SQLite เลือก index (test_date, serial_no) เพื่อเลี่ยงการเรียง แล้วไล่ทุกแถวของช่วง
  //   วัด 27 ต.ค. 2026 (FCT 1 สัปดาห์ 4 แสนแถว): 9.5 วิ → 3 ms · EOL 2.3 วิ → 2 ms — "+" บังคับให้ใช้ (test_date, step_result) หาแถว FAIL
  const perDay = all(`SELECT serial_no sn, test_date d, COUNT(*) n FROM ${s.tb} WHERE ${inD} AND ${s.fail || s.w} AND ${NOT_TM} GROUP BY +serial_no, test_date`, ...ds);
  const small = {}, failSn = [];   // small[sn] = มีวันที่ fail ไม่เกิน 18 step
  for (const f of perDay) {
    if (!(f.sn in small)) { small[f.sn] = false; failSn.push(f.sn); }
    if (f.n <= 18) small[f.sn] = true;
  }
  const pairs = s.name ? all(`SELECT serial_no sn, (${s.name}) name FROM ${s.tb} WHERE ${inD} AND ${s.w} AND ${NOT_TM} GROUP BY 1, 2`, ...ds) : [];
  const ok = {};
  for (const sn of failSn) { const l = get(s.last, sn); ok[sn] = !!l && s.ok(l.r); }
  // ICT: ยัง NG และ fail > 18 step (ทุกวันที่ fail) = เสียทั้งแผง — ไม่นับทั้งในจำนวนชิ้นและ NG (V7 ทำแบบนี้)
  const panel = station === "ICT" ? new Set(failSn.filter((sn) => !ok[sn] && !small[sn])) : new Set();
  let err = 0;
  if (station === "EOL") for (const sn of failSn) if (!ok[sn] && (get(`SELECT COUNT(DISTINCT test_datetime) n FROM eol_records WHERE serial_no = ? AND ${inD} AND test_result = 'NOK'`, sn, ...ds) || {}).n >= 3) err++;
  const ngBy = {}, rtBy = {};
  for (const p of pairs) {
    if (panel.has(p.sn)) continue;
    if (ok[p.sn]) (rtBy[p.name] = rtBy[p.name] || { name: p.name, count: 0 }).count++;
    else (ngBy[p.name] = ngBy[p.name] || { name: p.name, count: 0 }).count++;
  }
  const failAll = failSn.length - panel.size, retestOk = failSn.filter((sn) => ok[sn]).length;
  const top = (o) => Object.values(o).sort((a, b) => b.count - a.count).slice(0, 10);
  return { station, total: total - panel.size, ng: failAll - retestOk, failAll, retestOk, panel: panel.size, err,
    top: top(ngBy), rt: top(rtBy) };
}

/* ================= SIS (sis_traceability.db) =================
 * นิยามเดียวกับ SIS_Traceability/core/repo.py: ชิ้น = serial ไม่ซ้ำต่อสถานี · NG = ผลครั้งล่าสุด (ณ ตัดรอบ วันถัดไป 07:00) เป็น FAIL ·
 * PASS = ทดสอบ − NG · FPY = เทสครั้งแรกแล้วผ่าน · Retest = serial ที่เทสมากกว่า 1 ครั้งในวันนั้น · ตัด excluded_serials
 * ⚠ ไม่ใช้ CTE "NG ทั้งตาราง" แบบ repo.station_summary (วัดได้ 1–1.7 วิ ต่อสถานี) — ถาม "ผลล่าสุดก่อนตัดรอบ" ทีละ serial
 *   ผ่าน index (station_id, serial_no, test_datetime) แทน · ⚠ ห้าม WHERE serial_no=? OR unit_sn=? (สแกนทั้งตาราง 0.9 วิ) */
let sisSt = null;
function sisStations() {
  if (!sisSt) sisSt = sAll("SELECT id, code, name FROM stations ORDER BY sort_order");
  return sisSt;
}
const sisCut = (date) => { const d = new Date(date + "T00:00:00"); d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} 07:00:00`; };
const SIS_EXCL = "r.serial_no NOT IN (SELECT serial_no FROM excluded_serials) AND (r.unit_sn IS NULL OR r.unit_sn NOT IN (SELECT serial_no FROM excluded_serials))";
const SIS_LAST = "(SELECT x.result FROM test_runs x WHERE x.station_id = r.station_id AND x.serial_no = r.serial_no AND x.test_datetime < ? ORDER BY x.test_datetime DESC, x.id DESC LIMIT 1)";
// to = วันสุดท้ายของช่วง (ถามเป็นสัปดาห์) — แบบ repo.station_summary(Filter(date_from, date_to)): serial ไม่ซ้ำทั้งช่วง ·
//   NG = ผลล่าสุดก่อนตัดรอบของวันสุดท้าย · Retest = เทสมากกว่า 1 ครั้งในช่วง
function sisSummary(date, to = date) {
  // วันล่าสุด: เดินตาม index เวลาเทสแบบ repo._cut() (1 ms) — MAX(prod_date) ไม่มี index สแกนทั้งตาราง ~0.5 วิ
  const ds = daysOf(date, to), inD = dayIn(ds, "r.prod_date");
  const cut = sisCut(to), latest = (sGet("SELECT prod_date d FROM test_runs ORDER BY test_datetime DESC LIMIT 1") || {}).d || null;
  const rows = sisStations().map((st) => {
    // MATERIALIZED: R ถูกใช้ 2 ที่ (นับ + Retest) — ไม่งั้นคำนวณ "ผลล่าสุด" ซ้ำทุกแถวสองรอบ
    const r = sGet(`WITH R AS MATERIALIZED (SELECT r.serial_no, r.result, r.is_first, ${SIS_LAST} AS last FROM test_runs r
        WHERE r.station_id = ? AND ${inD} AND ${SIS_EXCL})
      SELECT COUNT(DISTINCT serial_no) total, COUNT(DISTINCT CASE WHEN result = 'FAIL' THEN serial_no END) fail_all,
        COUNT(DISTINCT CASE WHEN last = 'FAIL' THEN serial_no END) ng, COUNT(*) runs,
        COALESCE(SUM(is_first), 0) first_n, COALESCE(SUM(is_first AND result = 'PASS'), 0) first_pass,
        (SELECT COUNT(*) FROM (SELECT serial_no FROM R GROUP BY serial_no HAVING COUNT(*) > 1)) retest FROM R`, cut, st.id, ...ds) || {};
    // อาการ = step แรกที่ fail (first_fail_item) · ng = ยังไม่ผ่าน ณ ตัดรอบ · rt = Retest ผ่านแล้ว · all = ทุกครั้งที่ fail
    const top = (mode) => sAll(`SELECT COALESCE(i.name, '(unknown step)') name, COUNT(DISTINCT r.serial_no) count
        FROM test_runs r LEFT JOIN test_items i ON i.id = r.first_fail_item
        WHERE r.station_id = ? AND ${inD} AND r.result = 'FAIL' AND ${SIS_EXCL}${mode === "all" ? "" : ` AND ${SIS_LAST} = '${mode === "ng" ? "FAIL" : "PASS"}'`}
        GROUP BY 1 ORDER BY count DESC LIMIT 10`, ...(mode === "all" ? [st.id, ...ds] : [st.id, ...ds, cut]));
    return { code: st.code, name: st.name, ...r, topNg: r.ng ? top("ng") : [],
      // rt = เคย Fail แล้วผลล่าสุดก่อนตัดรอบผ่าน (Retest ผ่าน) — หน้างาน "retest บอกหน้าอาการได้ไหม"
      topRt: r.fail_all > r.ng ? top("rt") : [] };
  });
  return { rows, latest };
}
function sisSerial(text) {
  const q = String(text || "").trim();
  const sts = sisStations(), ids = sts.map((x) => x.id), ph = ids.map(() => "?").join(",");
  // IMEI → Board SN (5G เก็บ IMEI เป็น serial_no) · Board SN → IMEI
  const ident = sGet("SELECT serial_no, imei, part_no, hw_version, sw_version FROM unit_identity WHERE serial_no = ?", q)
    || sGet("SELECT serial_no, imei, part_no, hw_version, sw_version FROM unit_identity WHERE imei = ?", q) || null;
  const keys = [...new Set([q, ident && ident.serial_no, ident && ident.imei].filter(Boolean))];
  const seen = new Set(), runs = [];
  const SEL = `SELECT r.id, s.code st, r.serial_no, r.unit_sn, r.test_datetime t, r.prod_date d, r.attempt_no, r.attempt_total,
      r.result, r.station_no, i.name fail_item, r.first_fail_value fail_value
    FROM test_runs r JOIN stations s ON s.id = r.station_id LEFT JOIN test_items i ON i.id = r.first_fail_item`;
  for (const k of keys) {
    for (const r of sAll(`${SEL} WHERE r.station_id IN (${ph}) AND r.serial_no = ? LIMIT 200`, ...ids, k)) if (!seen.has(r.id)) { seen.add(r.id); runs.push(r); }
    for (const r of sAll(`${SEL} WHERE r.unit_sn = ? LIMIT 200`, k)) if (!seen.has(r.id)) { seen.add(r.id); runs.push(r); }
  }
  runs.sort((a, b) => String(b.t).localeCompare(String(a.t)));
  let cands = [];
  if (!runs.length && q.length >= 6) {
    // ไม่เจอตรงตัว — เสนอตัวที่ขึ้นต้นแบบนั้น (ช่วงค่าบน index ไม่ใช่ LIKE)
    const hi = q.slice(0, -1) + String.fromCharCode(q.charCodeAt(q.length - 1) + 1);
    cands = sAll("SELECT serial_no FROM unit_identity WHERE serial_no >= ? AND serial_no < ? LIMIT 8", q, hi).map((r) => r.serial_no);
  }
  const ex = !!sGet("SELECT 1 x FROM excluded_serials WHERE serial_no IN (" + keys.map(() => "?").join(",") + ")", ...keys);
  return { q, ident, runs: runs.slice(0, 120), cands, excluded: ex, order: sts.map((x) => x.code) };
}
function sisNgSerials(station, date, name, to = date) {
  const st = sisStations().find((x) => x.code === station);
  if (!st) return { rows: [], total: 0 };
  const cut = sisCut(to), ds = daysOf(date, to);
  const every = sAll(`SELECT r.serial_no sn, MAX(r.test_datetime) t, MAX(r.attempt_total) tests, ${SIS_LAST} last
      FROM test_runs r LEFT JOIN test_items i ON i.id = r.first_fail_item
      WHERE r.station_id = ? AND ${dayIn(ds, "r.prod_date")} AND r.result = 'FAIL' AND COALESCE(i.name, '(unknown step)') = ? AND ${SIS_EXCL}
      GROUP BY r.serial_no`, cut, st.id, ...ds, name).sort((a, b) => String(b.t).localeCompare(String(a.t)));
  return { rows: every.slice(0, 30).map((r) => ({ ...r, ok: r.last === "PASS" })), total: every.length };
}

const Q = { summary, serial, ngSerials, stDay, sisSummary, sisSerial, sisNgSerials };
parentPort.on("message", (m) => {
  if (m && m.close) { for (const k of Object.keys(dbs)) { try { dbs[k].close(); } catch {} delete dbs[k]; } return; }
  const { id, fn, args } = m || {};
  try {
    if (!Q[fn]) throw new Error("ไม่รู้จักคำสั่ง " + fn);
    parentPort.postMessage({ id, ok: true, r: Q[fn](...(args || [])) });
  } catch (e) {
    parentPort.postMessage({ id, ok: false, error: e.message });
  }
});
