/* ============================================================
   auto1_logs.js — OEE ของ Automation 1 (ICT + FCT) จาก log ดิบ

   ทำไมต้องมีไฟล์นี้แยกจาก traceability.js:
     หน้า Machine OEE เดิมอ่านจากตาราง station_hourly / station_gap ใน
     traceability.db ซึ่งโปรแกรม V7 เป็นคนดูดมาให้ แต่ V7 ดูดเฉพาะ
     Automation2 / EOL / COMMU — ไม่มี ICT กับ FCT
     และ ict_records ใน traceability.db เก็บแค่ "วันที่" ไม่มีเวลาต่อชิ้น
     จึงคำนวณ cycle / ช่วงหยุด จากตารางนั้นไม่ได้
   ทางออก: อ่าน log ดิบจากโฟลเดอร์ backup บนเครื่อง 200.100.100.18 ตรง ๆ
     ICT — เวลาอยู่ในชื่อไฟล์: 20260824065726_<serial>__<model>_<n>_PASS.csv
     FCT — "Daily Report csv" มีคอลัมน์ SN,TestResult,TestDate,TestTime,CycleTime

   เรื่องความเร็ว: สแกน 1 วันเคยใช้ ~1 วินาที — วัดใหม่ 25 ก.ย. 2026 ได้ ~15 วิ/สถานี (ICT list ไฟล์ข้ามเครือข่าย)
     ⚠ ห้ามสแกนใน thread หลัก — server.js ใช้ refreshRangeAsync() (worker) + noScan ทุกเส้นแล้ว ดู docs/line-stop.md
     ถ้าเปิดดู 30 วันแล้วสแกนสดทุกครั้งจะรอนานเกินใช้งาน
     จึงสรุปผลรายชั่วโมงเก็บไว้ใน data.db ของ maint เอง (auto1_hourly / auto1_gap)
     วันที่ผ่านไปแล้ว log ไม่เปลี่ยน — สแกนครั้งเดียวพอ
     ส่วน "วันนี้" ยัง log เพิ่มเรื่อย ๆ จึงสแกนซ้ำเมื่อแคชเก่ากว่า TODAY_TTL
   ============================================================ */
const fs = require("fs");
const path = require("path");

// ที่อยู่เริ่มต้นของโฟลเดอร์ backup (เปลี่ยนได้ผ่าน store.auto1Path)
const DEFAULT_BASE =
  "//200.100.100.18/Engineer/TEST-ENGINEER/Automation ENG/Backup_Automation/Automation1";

const STATIONS = ["ICT", "FCT"];
const TODAY_TTL_MS = 10 * 60 * 1000;   // วันนี้: สแกนซ้ำได้ทุก 10 นาที
const MAX_SCAN_DAYS = 45;              // กันเผลอขอช่วงยาวจนสแกนค้าง

const ls = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }); } catch { return []; } };
const dirsIn = (p) => ls(p).filter((d) => d.isDirectory());
const filesIn = (p) => ls(p).filter((d) => d.isFile());
const ymd = (d) => d.replace(/-/g, "");                 // 2026-08-24 -> 20260824
const dash = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const todayYmd = () => ymd(new Date().toISOString().slice(0, 10));
const addDays = (d, n) =>
  ymd(new Date(new Date(dash(d) + "T00:00:00Z").getTime() + n * 86400000).toISOString().slice(0, 10));

/* ── รอบวันของโรงงาน: ตัดที่ 07:00 ไม่ใช่เที่ยงคืน ─────────────────────
   กะจบตอน 07:00 ของเช้าวันถัดไป -> "วันที่ 27" = 27 07:00 ถึง 28 06:59
   ต้องตรงกับสูตรใน machine_logs.js (เดิม traceability.js) ไม่งั้นสาย Automation 1 กับ Process
   จะนับคนละรอบวัน แล้วเอามาเทียบกันในหน้าเดียวไม่ได้
   ตารางที่นี่เก็บวันเป็น YYYYMMDD (ไม่มีขีด) date() ของ SQLite กินไม่ได้
   -> ใส่ขีดก่อนคำนวณ แล้วถอดขีดกลับ                                        */
const SHIFT_START_HOUR = 7;
const A1_DASH = (c) => `substr(${c},1,4)||'-'||substr(${c},5,2)||'-'||substr(${c},7,2)`;
const SD_HOURLY = `CASE WHEN hour < ${SHIFT_START_HOUR}
  THEN replace(date(${A1_DASH("day")},'-1 day'),'-','') ELSE day END`;
const SD_GAP = `CASE WHEN CAST(substr(gap_start,9,2) AS INTEGER) < ${SHIFT_START_HOUR}
  THEN replace(date(${A1_DASH("gap_start")},'-1 day'),'-','') ELSE substr(gap_start,1,8) END`;
// ช่วง "วันของกะ" — คุมช่วง day ดิบไว้ +-1 วันด้วย ไม่งั้น SQLite scan ทั้งตาราง
const rangeSql = (sd) => `day BETWEEN ? AND ? AND ${sd} BETWEEN ? AND ?`;
const rangeP = (from, to) => [addDays(from, -1), addDays(to, 1), from, to];

/* ---------- สแกน log ดิบ ---------- */

// ICT: <base>/ICT/<วันที่แบ็กอัพ>/<รุ่น>/<วันทดสอบ>/{PASS,FAIL,SKIP}/<เวลา>_<serial>__...csv
//   โฟลเดอร์จัดตาม "วันที่แบ็กอัพ" ไม่ใช่วันทดสอบ วันเดียวกันจึงโผล่ได้หลายที่
//   -> ใส่ Map คีย์ เวลา|serial เพื่อกันนับซ้ำ
function scanIct(base, day) {
  const out = new Map();
  for (const bk of dirsIn(path.join(base, "ICT"))) {
    for (const model of dirsIn(path.join(base, "ICT", bk.name))) {
      const dd = path.join(base, "ICT", bk.name, model.name, day);
      for (const res of dirsIn(dd)) {
        for (const f of filesIn(path.join(dd, res.name))) {
          const m = f.name.match(/^(\d{14})_([^_]+)__.*_(PASS|FAIL|SKIP)\.csv$/i);
          if (!m || m[1].slice(0, 8) !== day) continue;
          out.set(m[1] + "|" + m[2], { ts: m[1], result: m[3].toUpperCase(), cycle: 0 });
        }
      }
    }
  }
  return [...out.values()];
}

// FCT: <base>/FCT/<วันที่แบ็กอัพ>/Daily Report csv/*_<วันทดสอบ>.csv
//   ไฟล์เดียวจบทั้งวัน มี TestTime กับ CycleTime มาให้เลย ไม่ต้องไล่ไฟล์รายชิ้น
function scanFct(base, day) {
  const out = new Map();
  for (const bk of dirsIn(path.join(base, "FCT"))) {
    const dir = path.join(base, "FCT", bk.name, "Daily Report csv");
    for (const f of filesIn(dir)) {
      if (!/\.csv$/i.test(f.name) || !f.name.includes(day)) continue;
      let txt;
      try { txt = fs.readFileSync(path.join(dir, f.name), "utf8"); } catch { continue; }
      const lines = txt.split(/\r?\n/);
      const hi = lines.findIndex((l) => l.startsWith("SN,"));
      if (hi < 0) continue;
      const c0 = lines[hi].split(",");
      const iSN = c0.indexOf("SN"), iR = c0.indexOf("TestResult"), iD = c0.indexOf("TestDate"),
            iT = c0.indexOf("TestTime"), iC = c0.indexOf("CycleTime");
      if (iSN < 0 || iD < 0 || iT < 0) continue;
      for (let i = hi + 1; i < lines.length; i++) {
        const c = lines[i].split(",");
        if (c.length < 5) continue;
        const d = String(c[iD] || "").trim(), t = String(c[iT] || "").trim();
        if (d !== day || !/^\d{2}:\d{2}:\d{2}$/.test(t)) continue;
        out.set(c[iSN] + "|" + t, {
          ts: d + t.replace(/:/g, ""),
          result: String(c[iR] || "").trim().toUpperCase(),
          cycle: parseFloat(c[iC]) || 0,
        });
      }
    }
  }
  return [...out.values()];
}

/* ---------- สรุปเป็นรายชั่วโมง + ช่วงที่หยุด ----------
   ให้หน้าตาเหมือน station_hourly / station_gap เพื่อใช้สูตร OEE ชุดเดียวกัน
   pcs  = ทุกชิ้นที่ผ่านสถานี (PASS+FAIL+SKIP) ตรงกับนิยาม "จำนวนที่สถานีนั้นทำ" ที่หน้าเว็บใช้
   ng   = เฉพาะ FAIL (SKIP ไม่ใช่ของเสีย — แค่ไม่ได้ทดสอบ จึงนับแยก)

   จุดที่ต้องระวัง — สองสถานีนี้ "ไม่ได้ทำทีละชิ้น":
     ICT ทดสอบทีละถาด 18 ชิ้น เวลาในชื่อไฟล์จึงซ้ำกัน 18 ไฟล์ต่อ 1 รอบเครื่อง
         ถ้าเอาผลต่างเวลาระหว่างไฟล์มาคิด cycle จะได้ 0 เกือบหมด
         -> ยุบไฟล์ที่เวลาเดียวกันเป็น "1 รอบเครื่อง" ก่อน แล้วค่อยคิดจังหวะ
     FCT มีหลาย slot เดินขนานกัน แต่ log บอก CycleTime ของแต่ละชิ้นมาให้ตรง ๆ
         -> ใช้ค่าจาก log ไม่ต้องเดาจากผลต่างเวลา                                  */
function summarize(events) {
  const evs = events.slice().sort((a, b) => a.ts.localeCompare(b.ts));
  const tsSec = (t) => (+t.slice(8, 10)) * 3600 + (+t.slice(10, 12)) * 60 + (+t.slice(12, 14));
  const hourly = new Map();
  for (const e of evs) {
    const h = +e.ts.slice(8, 10);
    let b = hourly.get(h);
    if (!b) { b = { pcs: 0, ng: 0, skip: 0, cycles: new Set(), logCycles: [], first: e.ts, last: e.ts }; hourly.set(h, b); }
    b.pcs++;
    if (e.result === "FAIL") b.ng++;
    else if (e.result === "SKIP") b.skip++;
    b.cycles.add(e.ts);                       // เวลาไม่ซ้ำ = 1 รอบเครื่อง
    if (e.cycle > 0) b.logCycles.push(e.cycle);
    if (e.ts < b.first) b.first = e.ts;
    if (e.ts > b.last) b.last = e.ts;
  }
  // จังหวะเครื่อง + ช่วงหยุด คิดจาก "รอบเครื่อง" (เวลาไม่ซ้ำ) ไม่ใช่รายชิ้น
  const beats = [...new Set(evs.map((e) => e.ts))].sort();
  const gaps = [];
  const beatDelta = new Map();                // hour -> [ช่วงห่างระหว่างรอบ]
  for (let i = 1; i < beats.length; i++) {
    const a = beats[i - 1], b = beats[i];
    const sec = tsSec(b) - tsSec(a);
    if (sec <= 0) continue;
    if (sec > 60) gaps.push({ gap_start: a, gap_end: b, seconds: sec });
    const h = +b.slice(8, 10);
    if (!beatDelta.has(h)) beatDelta.set(h, []);
    beatDelta.get(h).push(sec);
  }
  const median = (arr) => { if (!arr.length) return 0;
    const s = arr.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const rows = [];
  for (const [h, b] of hourly) {
    const nCycles = b.cycles.size;
    const perCycle = nCycles ? b.pcs / nCycles : 1;      // ICT ~18, FCT ~1.4
    // cycle ต่อชิ้น: FCT ใช้ค่าจาก log ตรง ๆ / ICT หารจังหวะถาดด้วยจำนวนชิ้นต่อถาด
    const cyc = b.logCycles.length ? median(b.logCycles)
                                   : (perCycle > 0 ? median(beatDelta.get(h) || []) / perCycle : 0);
    const hhmmss = (t) => t.slice(8, 10) + ":" + t.slice(10, 12) + ":" + t.slice(12, 14);
    rows.push({ hour: h, pcs: b.pcs, ng: b.ng, skip: b.skip, cycles: nCycles,
      cycle_sec: +(cyc || 0).toFixed(2),
      first_ts: hhmmss(b.first), last_ts: hhmmss(b.last) });
  }
  // จังหวะปกติของเครื่องทั้งวัน — ใช้ตั้งเกณฑ์ "ถือว่าหยุด" ให้เหมาะกับสถานีนี้
  const allBeats = [];
  for (const v of beatDelta.values()) allBeats.push(...v);
  return { hourly: rows, gaps, beatMedian: median(allBeats) };
}

/* ---------- แคชลง data.db ของ maint (เราเป็นเจ้าของ เขียนได้) ---------- */
function ensureTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS auto1_hourly (
      day TEXT NOT NULL, hour INTEGER NOT NULL, station TEXT NOT NULL,
      pcs INTEGER DEFAULT 0, ng INTEGER DEFAULT 0, skip INTEGER DEFAULT 0,
      cycles INTEGER DEFAULT 0,          -- จำนวน "รอบเครื่อง" (ICT 1 รอบ = 1 ถาด 18 ชิ้น)
      cycle_sec REAL DEFAULT 0,          -- cycle ต่อชิ้น (วินาที)
      first_ts TEXT, last_ts TEXT,
      PRIMARY KEY (day, hour, station));
    CREATE TABLE IF NOT EXISTS auto1_gap (
      day TEXT NOT NULL, station TEXT NOT NULL,
      gap_start TEXT NOT NULL, gap_end TEXT, seconds INTEGER,
      PRIMARY KEY (day, station, gap_start));
    CREATE TABLE IF NOT EXISTS auto1_scan (
      day TEXT NOT NULL, station TEXT NOT NULL, pcs INTEGER,
      beat_sec REAL DEFAULT 0,           -- จังหวะปกติระหว่างรอบเครื่อง ใช้ตั้งเกณฑ์ "ถือว่าหยุด"
      at TEXT,
      PRIMARY KEY (day, station));`);
}

// สแกนวันนั้นแล้วเขียนทับแคช (ทั้งวัน ไม่ทำ incremental — log ของวันเดียวไม่ใหญ่)
function refreshDay(db, base, day, station) {
  return writeDay(db, day, station, station === "ICT" ? scanIct(base, day) : scanFct(base, day));
}
// เขียนผลสแกนของวันหนึ่งลงแคช — แยกออกมาให้ตัวสแกนใน worker (scanDayAsync) ส่งผลกลับมาเขียนที่ thread หลัก
function writeDay(db, day, station, evs) {
  const { hourly, gaps, beatMedian } = summarize(evs);
  const tx = db.prepare("BEGIN"); tx.run();
  try {
    db.prepare("DELETE FROM auto1_hourly WHERE day=? AND station=?").run(day, station);
    db.prepare("DELETE FROM auto1_gap WHERE day=? AND station=?").run(day, station);
    const ih = db.prepare(`INSERT OR REPLACE INTO auto1_hourly
      (day,hour,station,pcs,ng,skip,cycles,cycle_sec,first_ts,last_ts) VALUES (?,?,?,?,?,?,?,?,?,?)`);
    hourly.forEach((r) => ih.run(day, r.hour, station, r.pcs, r.ng, r.skip, r.cycles, r.cycle_sec, r.first_ts, r.last_ts));
    const ig = db.prepare(`INSERT OR REPLACE INTO auto1_gap
      (day,station,gap_start,gap_end,seconds) VALUES (?,?,?,?,?)`);
    gaps.forEach((g) => ig.run(day, station, g.gap_start, g.gap_end, g.seconds));
    db.prepare(`INSERT OR REPLACE INTO auto1_scan (day,station,pcs,beat_sec,at)
      VALUES (?,?,?,?,datetime('now','localtime'))`).run(day, station, evs.length, beatMedian || 0);
    db.prepare("COMMIT").run();
  } catch (e) {
    try { db.prepare("ROLLBACK").run(); } catch {}
    throw e;
  }
  return evs.length;
}

// เตรียมแคชให้ครบช่วงที่ขอ — สแกนเฉพาะวันที่ยังไม่มี (หรือวันนี้ที่แคชเก่าแล้ว)
function ensureRange(db, base, fromYmd, toYmd) {
  ensureTables(db);
  // ผู้เรียกเผื่อ +1 วันไว้ให้กะที่คร่อมเที่ยงคืน แต่ log ของวันพรุ่งนี้ยังไม่มี
  // ถ้าไม่ตัดทิ้ง จะวนสแกนโฟลเดอร์ที่ไม่มีอยู่ใหม่ทุก 10 นาที
  const cap = todayYmd();
  if (toYmd > cap) toYmd = cap;
  if (fromYmd > toYmd) return [];
  const days = [];
  for (let d = new Date(dash(fromYmd) + "T00:00:00Z");
       d <= new Date(dash(toYmd) + "T00:00:00Z");
       d = new Date(d.getTime() + 86400000)) {
    days.push(ymd(d.toISOString().slice(0, 10)));
    if (days.length >= MAX_SCAN_DAYS) break;
  }
  const today = todayYmd();
  const scanned = [];
  for (const day of days) {
    for (const st of STATIONS) {
      const row = db.prepare("SELECT at FROM auto1_scan WHERE day=? AND station=?").get(day, st);
      let need = !row;
      if (row && day >= today) {
        need = Date.now() - new Date(String(row.at).replace(" ", "T")).getTime() > TODAY_TTL_MS;
      }
      if (need) { try { refreshDay(db, base, day, st); scanned.push(day + "/" + st); } catch { /* ข้ามวันที่อ่านไม่ได้ */ } }
    }
  }
  return scanned;
}

/* ---------- เกณฑ์ "ถือว่าหยุด" ----------
   ต้องอิงจังหวะของสถานีนั้นเอง ห้ามใช้ค่าเดียวกับ Automation2
   ICT เดินปกติ ~6 นาที/ถาด ถ้าใช้เกณฑ์ 1-3 นาที การเดินปกติจะถูกนับเป็นหยุดทั้งหมด
   (เคยทำให้ Availability เหลือ 2% และ downtime รวมเกิน 24 ชม./วัน)
   ค่าที่เหมาะ = นานกว่าจังหวะปกติชัดเจน -> 3 เท่าของ median ระหว่างรอบเครื่อง        */
function suggestStop(db, station, from, to) {
  const r = db.prepare(`SELECT AVG(NULLIF(beat_sec,0)) b FROM auto1_scan
    WHERE station=? AND day BETWEEN ? AND ?`).get(station, from, to);
  return Math.max(180, Math.round((r && r.b ? r.b : 60) * 3));
}
// เกณฑ์ที่จะใช้จริง: ถ้าผู้ใช้ระบุมาใช้ตามนั้น ไม่ระบุก็เลือกให้จากจังหวะเครื่อง
function resolveStop(db, f, from, to, stations) {
  const list = stations && stations.length ? stations : STATIONS;
  const suggest = {};
  list.forEach((s) => { suggest[s] = suggestStop(db, s, from, to); });
  // เกณฑ์อัตโนมัติ = ค่าสูงสุดในกลุ่มที่ขอ ไม่งั้นสถานีจังหวะช้า (ICT) จะถูกนับว่าหยุดตลอด
  const auto = Math.max(180, ...list.map((s) => suggest[s]));
  return { stopSec: +(f && f.stopSec) > 0 ? Math.max(60, +f.stopSec) : auto, suggest };
}
// สถานีที่อยู่ในขอบเขตของคำขอ (ถ้าระบุ station มา = เฉพาะตัวนั้น)
function scopeStations(f) {
  const only = String((f && f.station) || "").toUpperCase();
  return only && STATIONS.includes(only) ? [only] : STATIONS;
}

/* ---------- คำนวณ OEE (สูตรเดียวกับ stationOee ใน traceability.js) ---------- */
function oee(db, base, f) {
  const from = ymd(String((f && f.date_from) || "").trim());
  const to = ymd(String((f && f.date_to) || "").trim());
  if (!/^\d{8}$/.test(from) || !/^\d{8}$/.test(to)) return { ok: false, error: "ช่วงวันที่ไม่ถูกต้อง" };
  if (!fs.existsSync(base)) return { ok: false, error: "เข้าโฟลเดอร์ log ไม่ได้: " + base };
  // noScan = อ่านแคชอย่างเดียว (server.js สั่งสแกนเบื้องหลังด้วย refreshRangeAsync แทน — สแกนตรงนี้ทั้ง server ค้าง)
  if (f && f.noScan) ensureTables(db); else ensureRange(db, base, from, addDays(to, 1));   // +1 วัน = ครึ่งหลังของกะวันสุดท้าย

  const only = String((f && f.station) || "").toUpperCase();
  const list = only && STATIONS.includes(only) ? [only] : STATIONS;
  const rows = [];
  // เกณฑ์ "ถือว่าหยุด" ใช้ตัวกลางร่วมกับ downtime()/trend() จะได้ตรงกันทุกหน้าจอ
  const { stopSec, suggest } = resolveStop(db, f, from, to, list);
  for (const st of list) {
    const b = db.prepare(`SELECT COUNT(DISTINCT ${SD_HOURLY}) days, SUM(pcs) pcs, SUM(ng) ng, SUM(skip) skip,
        SUM(cycles) cycles,
        ROUND(AVG(NULLIF(cycle_sec,0)),1) cycle_sec, MIN(NULLIF(cycle_sec,0)) cycle_best
      FROM auto1_hourly WHERE station=? AND ${rangeSql(SD_HOURLY)}`).get(st, ...rangeP(from, to));
    if (!b || !b.pcs) continue;
    // เวลาที่ "มีการผลิต" ต่อวัน = ชิ้นแรกถึงชิ้นสุดท้ายของวันนั้น
    // first_ts/last_ts เก็บแค่เวลา ไม่มีวันที่ -> คร่อมเที่ยงคืนไม่ได้ ต้องแยกก่อน/หลัง 07:00
    const spans = db.prepare(`SELECT day, hour < ${SHIFT_START_HOUR} seg,
        MIN(first_ts) f, MAX(last_ts) l FROM auto1_hourly
      WHERE station=? AND ${rangeSql(SD_HOURLY)}
      GROUP BY day, hour < ${SHIFT_START_HOUR}`).all(st, ...rangeP(from, to));
    const toSec = (t) => { const p = String(t || "0:0:0").split(":");
      return (+p[0] || 0) * 3600 + (+p[1] || 0) * 60 + (+p[2] || 0); };
    const spanSec = spans.reduce((a, r) => a + Math.max(0, toSec(r.l) - toSec(r.f)), 0);
    const d = db.prepare(`SELECT IFNULL(SUM(seconds),0) sec, COUNT(*) n FROM auto1_gap
      WHERE station=? AND ${rangeSql(SD_GAP)} AND seconds >= ?`).get(st, ...rangeP(from, to), stopSec);
    const runSec = Math.max(0, spanSec - (d.sec || 0));
    const ideal = b.cycle_best > 0 ? b.cycle_best : b.cycle_sec;
    const avail = spanSec ? (runSec / spanSec) * 100 : 0;
    const perf = runSec ? Math.min(100, (ideal * b.pcs / runSec) * 100) : 0;
    const qual = b.pcs ? ((b.pcs - b.ng) / b.pcs) * 100 : null;
    const o = qual === null ? null : (avail / 100) * (perf / 100) * (qual / 100) * 100;
    rows.push({
      station: st, machine: "", group: "AUTO1",
      days: b.days, pcs: b.pcs, ng: b.ng, skip: b.skip || 0,
      cycles: b.cycles || 0,
      perCycle: b.cycles ? +(b.pcs / b.cycles).toFixed(1) : 1,   // ICT ~18 ชิ้น/ถาด, FCT ~1
      suggestSec: suggest[st] || 180,
      cycleSec: b.cycle_sec, idealSec: ideal,
      spanSeconds: Math.round(spanSec), runSeconds: Math.round(runSec), downSeconds: Math.round(d.sec || 0),
      spanMinutes: Math.round(spanSec / 60), runMinutes: Math.round(runSec / 60),
      downMinutes: Math.round((d.sec || 0) / 60),
      stops: d.n || 0,
      availability: +avail.toFixed(1),
      performance: +perf.toFixed(1),
      quality: qual === null ? null : +qual.toFixed(2),
      oee: o === null ? null : +o.toFixed(1),
    });
  }
  return { ok: true, stopSec, suggest, rows };
}

/* ช่วงหยุดทุกช่วงของวันกะเดียว เรียงตามเวลา ไม่มี LIMIT — ใช้โดย line_stop.js (25 ก.ย. 2026)
 * downtime() ข้างล่างตัด 300 แถวที่ยาวสุด ใช้หาเครื่องแรกที่หยุดไม่ได้
 * เกณฑ์หยุดแยกตามสถานี (resolveStop) เหมือนหน้า Machine OEE
 * ⚠ อ่านแคชอย่างเดียว ไม่สแกน — สแกนจริงวัดได้ ~15 วิ/สถานี/วัน (ICT list ไฟล์ข้ามเครือข่าย) ถ้าทำใน thread หลัก
 *   ทั้ง server ค้างทุกคน · ให้เรียก refreshAsync() สแกนใน worker แล้วค่อยอ่านใหม่ */
function gapsDay(db, dayDash) {
  const d = ymd(String(dayDash || ""));
  if (!/^\d{8}$/.test(d)) return [];
  ensureTables(db);
  const { suggest } = resolveStop(db, {}, d, d, STATIONS);   // เกณฑ์ต่อสถานี = 3 เท่าของจังหวะเครื่อง
  const fmt = (x) => `${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6, 8)} ${x.slice(8, 10)}:${x.slice(10, 12)}:${x.slice(12, 14)}`;
  return db.prepare(`SELECT station, '' machine, gap_start, gap_end, seconds FROM auto1_gap
     WHERE ${rangeSql(SD_GAP)} ORDER BY gap_start`).all(...rangeP(d, d))
    .filter((r) => r.seconds >= ((suggest && suggest[r.station]) || 180))
    .map((r) => ({ ...r, gap_start: fmt(r.gap_start), gap_end: r.gap_end ? fmt(r.gap_end) : "" }));
}
// เวลาล่าสุดที่สแกน log ของ Automation 1 ได้ (ไว้บอกว่าข้อมูลเครื่องถึงกี่โมง)
function lastTs(db) {
  try {
    ensureTables(db);
    const r = db.prepare("SELECT day, MAX(last_ts) t FROM auto1_hourly WHERE day=(SELECT MAX(day) FROM auto1_hourly)").get();
    return r && r.day ? dash(r.day) + " " + String(r.t || "").slice(0, 8) : "";
  } catch { return ""; }
}

// f.noScan = true -> ใช้เฉพาะวันที่แคชไว้แล้ว ไม่ออกไปสแกน log ดิบ
//   ใช้ตอนดูสถิติย้อนหลังยาว ๆ (เช่น 30 วัน เพื่อเดาสาเหตุหยุด) ที่ไม่คุ้มจะรอสแกน
function downtime(db, base, f) {
  const from = ymd(String((f && f.date_from) || "")), to = ymd(String((f && f.date_to) || ""));
  if (!/^\d{8}$/.test(from) || !/^\d{8}$/.test(to)) return [];
  if (f && f.noScan) ensureTables(db); else ensureRange(db, base, from, addDays(to, 1));
  const { stopSec } = resolveStop(db, f, from, to, scopeStations(f));
  const only = String((f && f.station) || "").toUpperCase();
  // day ที่คืนออกไปเป็น "วันของกะ" — หยุดตอนตี 2 ของวันที่ 28 ถือเป็นงานของวันที่ 27
  const sql = `SELECT station, '' machine, gap_start, gap_end, seconds, ${SD_GAP} day FROM auto1_gap
     WHERE ${rangeSql(SD_GAP)} AND seconds >= ?${only && STATIONS.includes(only) ? " AND station=?" : ""}
     ORDER BY seconds DESC LIMIT 300`;
  const p = [...rangeP(from, to), stopSec];
  if (only && STATIONS.includes(only)) p.push(only);
  // gap_start เก็บเป็น YYYYMMDDHHMMSS — แปลงให้อ่านง่ายเหมือนของเดิม (YYYY-MM-DD HH:MM:SS)
  const fmt = (t) => `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)} ${t.slice(8, 10)}:${t.slice(10, 12)}:${t.slice(12, 14)}`;
  return db.prepare(sql).all(...p).map((r) => ({
    ...r, day: dash(r.day), gap_start: fmt(r.gap_start), gap_end: r.gap_end ? fmt(r.gap_end) : "",
  }));
}

function trend(db, base, f) {
  const from = ymd(String((f && f.date_from) || "")), to = ymd(String((f && f.date_to) || ""));
  if (!/^\d{8}$/.test(from) || !/^\d{8}$/.test(to)) return [];
  if (f && f.noScan) ensureTables(db); else ensureRange(db, base, from, addDays(to, 1));
  const { stopSec } = resolveStop(db, f, from, to, scopeStations(f));
  const only = String((f && f.station) || "").toUpperCase();
  const w = only && STATIONS.includes(only) ? " AND station=?" : "";
  const p = only && STATIONS.includes(only) ? [only] : [];
  // GROUP BY 1 (ตำแหน่ง) ไม่ใช่ GROUP BY day — day ตอนนี้เป็น alias ของสูตร ไม่ใช่คอลัมน์
  const prod = db.prepare(`SELECT ${SD_HOURLY} day, SUM(pcs) pcs, SUM(ng) ng FROM auto1_hourly
    WHERE ${rangeSql(SD_HOURLY)}${w} GROUP BY 1 ORDER BY 1`).all(...rangeP(from, to), ...p);
  const dn = db.prepare(`SELECT ${SD_GAP} day, SUM(seconds) sec, COUNT(*) n FROM auto1_gap
    WHERE ${rangeSql(SD_GAP)} AND seconds >= ?${w} GROUP BY 1`).all(...rangeP(from, to), stopSec, ...p);
  const m = {}; dn.forEach((r) => { m[r.day] = r; });
  return prod.map((r) => ({
    day: dash(r.day), pcs: r.pcs, ng: r.ng,
    downSeconds: Math.round((m[r.day] || {}).sec || 0),
    downMinutes: Math.round(((m[r.day] || {}).sec || 0) / 60),
    stops: (m[r.day] || {}).n || 0,
  }));
}

// รายการสถานี + ช่วงวันที่เคยสแกนไว้ (ไม่สแกนใหม่ — ใช้ตอนเปิดหน้าเว็บ)
function list(db, base) {
  ensureTables(db);
  const st = db.prepare(`SELECT station, '' machine, COUNT(DISTINCT ${SD_HOURLY}) days,
      MIN(${SD_HOURLY}) f, MAX(${SD_HOURLY}) l
    FROM auto1_hourly GROUP BY station ORDER BY station`).all()
    .map((r) => ({ ...r, f: dash(r.f), l: dash(r.l), group: "AUTO1" }));
  // maxDay = วันของกะล่าสุด ไม่ใช่วันปฏิทินล่าสุด
  const all = db.prepare(`SELECT MIN(${SD_HOURLY}) a, MAX(${SD_HOURLY}) b FROM auto1_hourly`).get() || {};
  return { ok: true, reachable: fs.existsSync(base), stations: st,
           minDay: all.a ? dash(all.a) : "", maxDay: all.b ? dash(all.b) : "" };
}

/* ---------- สแกนใน worker (ไม่บล็อก server) — 25 ก.ย. 2026 ----------
 * ตัวสแกน (scanIct/scanFct) เป็นงาน fs ล้วน ย้ายไป worker ได้ทั้งก้อน · ผลกลับมาเขียน DB ที่ thread หลัก (เร็ว)
 * _inflight กันสั่งสแกนวันเดียวกันซ้อน · วันนี้สแกนซ้ำได้ทุก TODAY_TTL_MS
 * ⚠ วันที่ผ่านมาแล้วแต่แคชเป็น 0 ชิ้น และสแกนไว้ภายใน 2 วันหลังวันนั้น = สแกนก่อนแบ็กอัพ log มาถึง -> สแกนใหม่ได้ทุก 1 ชม.
 *   (เจอจริง: 1-3 ก.ย. ถูกสแกนตอน 3 ก.ย. ได้ 0 ชิ้นค้างถาวร) */
const _inflight = new Map();
/* worker ตัวเดียวใช้ซ้ำ (ไม่สร้าง V8 ใหม่ทุกวัน×สถานี) แล้วปิดทิ้งเมื่อว่าง 1 นาที
 * เครื่อง server RAM เหลือไม่ถึง 0.5 GB (ดู docs/todo.md ข้อ 000) — ทุก MB ที่เพิ่มทำให้ Windows สลับหน้าลงดิสก์ = เว็บสะดุด */
let _w = null, _wIdle = 0, _wSeq = 0;
const _wJobs = new Map();
function scanWorker() {
  clearTimeout(_wIdle);
  if (_w) return _w;
  const { Worker } = require("worker_threads");
  const w = new Worker(path.join(__dirname, "auto1_scan_worker.js"));
  const failAll = (e) => { _wJobs.forEach((j) => j.reject(e)); _wJobs.clear(); if (_w === w) _w = null; };
  w.on("message", (m) => {
    const j = _wJobs.get(m && m.id);
    if (!j) return;
    _wJobs.delete(m.id);
    if (m.ok) j.resolve(m.evs); else j.reject(new Error(m.error || "สแกนไม่สำเร็จ"));
    if (!_wJobs.size) _wIdle = setTimeout(() => { if (_w === w && !_wJobs.size) { _w = null; w.terminate(); } }, 60 * 1000);
  });
  w.on("error", failAll);
  w.on("exit", () => failAll(new Error("worker ปิดตัว")));
  return (_w = w);
}
function scanDayAsync(base, day, station) {
  return new Promise((resolve, reject) => {
    const id = ++_wSeq;
    _wJobs.set(id, { resolve, reject });
    scanWorker().postMessage({ id, base, day, station });
  });
}
function needScan(db, day, station) {
  const row = db.prepare("SELECT pcs, at FROM auto1_scan WHERE day=? AND station=?").get(day, station);
  if (!row) return true;
  const age = Date.now() - new Date(String(row.at).replace(" ", "T")).getTime();
  if (day >= todayYmd()) return age > TODAY_TTL_MS;
  // วันที่ผ่านไปแล้วแต่สแกนไว้ "ก่อนแบ็กอัพของวันนั้นครบ" (แบ็กอัพ log วัน X มาถึงราว 00:10-01:40 ของวัน X+1)
  //   = ได้แค่ครึ่งวันค้างถาวร (เจอจริง: 4 ก.ย. สแกนตอน 17:43 วันเดียวกัน ได้ 9/36 ชิ้น ไม่เคยถูกสแกนซ้ำ)
  //   -> สแกนใหม่หนึ่งรอบ (รอบใหม่ at จะเลยเส้นนี้แล้ว ไม่วนซ้ำ)
  if (String(row.at) < dash(addDays(day, 1)) + " 03:00:00") return true;
  const early = String(row.at).replace(/-/g, "").slice(0, 8) <= addDays(day, 2);
  return !row.pcs && early && age > 60 * 60 * 1000;
}
/* วันที่ต้องมีในแคชสำหรับช่วงวันกะ from..to = ถึง to+1 (ครึ่งหลังของกะดึก) · ไม่เกินวันนี้ · ไม่เกิน MAX_SCAN_DAYS */
function scanDays(fromYmd, toYmd) {
  const cap = todayYmd(), out = [];
  const end = addDays(toYmd, 1) > cap ? cap : addDays(toYmd, 1);
  for (let d = fromYmd; d <= end && out.length < MAX_SCAN_DAYS; d = addDays(d, 1)) out.push(d);
  return out;
}
/* สแกนทีละงาน (คิวเดียวทั้ง server) — ไม่ยิง worker ซ้อนหลายตัว: เครือข่าย + RAM เครื่อง server มีน้อย
 * สแกนพัง = จำไว้ 10 นาที ไม่งั้นหน้าเว็บที่ถามซ้ำทุกไม่กี่วินาทีจะสั่งสแกนวนไม่จบ */
let _chain = Promise.resolve();
const _failed = new Map();
const FAIL_RETRY_MS = 10 * 60 * 1000;
const wanted = (db, day, st) => {
  const k = day + "/" + st;
  if (_inflight.has(k)) return true;
  if (Date.now() - (_failed.get(k) || 0) < FAIL_RETRY_MS) return false;
  return needScan(db, day, st);
};
function queueScan(db, base, day, st) {
  const k = day + "/" + st;
  if (_inflight.has(k)) return _inflight.get(k);
  const p = _chain.then(() => scanDayAsync(base, day, st))
    .then((evs) => { writeDay(db, day, st, evs); _failed.delete(k); return true; })
    .catch((e) => { _failed.set(k, Date.now()); console.log(`[auto1] สแกน ${k} ไม่สำเร็จ: ${e.message}`); return false; })
    .finally(() => _inflight.delete(k));
  _inflight.set(k, p);
  _chain = p;
  return p;
}
// สั่งสแกนช่วงวันกะ (YYYY-MM-DD หรือ YYYYMMDD) เบื้องหลัง — คืน true ถ้ามีวันที่สแกนใหม่จริง (ผู้เรียกจะได้ broadcast)
async function refreshRangeAsync(db, base, fromDay, toDay) {
  const from = ymd(String(fromDay || "")), to = ymd(String(toDay || fromDay || ""));
  if (!/^\d{8}$/.test(from) || !/^\d{8}$/.test(to) || from > to) return false;
  // เข้าโฟลเดอร์ log ไม่ได้ (เน็ตหลุด) = ไม่สแกน — ไม่งั้นได้ "0 ชิ้น" ลงแคชแล้ววันที่ผ่านมาแล้วจะไม่ถูกสแกนใหม่อีกเลย
  if (!fs.existsSync(base)) return false;
  ensureTables(db);
  const ps = [];
  for (const day of scanDays(from, to)) {
    for (const st of STATIONS) if (wanted(db, day, st)) ps.push(queueScan(db, base, day, st));
  }
  return (await Promise.all(ps)).some(Boolean);
}
const refreshAsync = (db, base, dayDash) => refreshRangeAsync(db, base, dayDash, dayDash);
// ช่วงนี้ยังมีวันที่รอสแกน/กำลังสแกนอยู่ไหม — ให้หน้าเว็บรู้ว่าตัวเลขยังไม่ครบ แล้วถามใหม่ทีหลัง
function pendingScan(db, fromDay, toDay) {
  const from = ymd(String(fromDay || "")), to = ymd(String(toDay || fromDay || ""));
  if (!/^\d{8}$/.test(from) || !/^\d{8}$/.test(to) || from > to) return false;
  if (scanning()) return true;   // มีงานในคิว — ถูกถามบ่อย (ทุก 10 วิ ต่อหน้า) ไม่ต้องไล่ query
  ensureTables(db);
  return scanDays(from, to).some((day) => STATIONS.some((st) => wanted(db, day, st)));
}
const scanning = () => _inflight.size > 0;

module.exports = {
  DEFAULT_BASE, STATIONS, SHIFT_START_HOUR,
  oee, downtime, trend, list, gapsDay, lastTs,
  refreshDay, ensureRange, ensureTables, refreshAsync, refreshRangeAsync, pendingScan, scanning, scanIct, scanFct,
  _scanIct: scanIct, _scanFct: scanFct, _summarize: summarize,
};
