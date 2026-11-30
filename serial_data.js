// ============ นับชิ้นสดจาก Serial_data (2 พ.ย. 2026) — หน้า /monitor และ OEE Dashboard ใช้ชุดเดียวกัน ============
// หน้างาน: "Serial_data EOL COMMU ที่จะนับ REAL TIME" + "มี AUTOMATION 2 มาให้ในนี้จะได้ UPDATE REAL TIME" + "ปรับ OEE ด้วยนะ"
// ไฟล์ SQLite ของโปรแกรม Production_Work บนไดรฟ์กลาง:
//   EOL03.db · EOL04.db · Commu/Commu.db = ตาราง tests(serial, time YYYYmmddHHMMSS, ok 1/0, ...)
//   Machine/Machine.db = ตาราง events(process, station, serial, ok, at YYYYmmddHHMMSS) AUTOMATION 2 รายสถานี
//   ICT/ICT.db · FCT/FCT.db = ตาราง events แบบเดียวกัน (3 พ.ย. 2026) process = เลขรุ่น · ICT เทสทีละ 18 ชิ้น รอบละ ~7 นาที · FCT ทีละ 3 ชิ้น รอบละ ~65 วิ
//     ⚠ ok=2 ไม่ใช่ทั้งดีทั้งเสีย ห้ามนับ: ICT = SKIP (รอบเทสซ้ำ ตัวอื่นในแผงไม่ได้เทส) · Machine.db = NO DATA
//   Print/Print.db = ผล EOL PRINT จาก MES (โปรแกรม PrintCheck เขียน) · LOG_EOL/test_master.txt = รายชื่อตัวเทส
//   EOL/COMMU ตั้งแต่ NEW_SINCE นับตามผลล่าสุดเหมือนการ์ด Count_EOL (3 พ.ย. 2026 หน้างาน: "อิงล่าสุดเป็นหลัก อย่าง COMMU ไม่มี NG เลย" "ตามโปรแกรมที่ทำไว้") ดูหัวข้อ "ผลล่าสุด EOL/COMMU" ด้านล่าง
//   กติกาการนับของ ICT/FCT/Machine ตรงกับการ์ดของโปรแกรม Count_EOL (machine.py · ict.py · fct.py): 1 serial นับครั้งเดียว ตามผลล่าสุด รีเทสผ่าน = ไม่เป็น NG
// ⚠ อ่านอย่างเดียว และไม่เปิดไฟล์บนไดรฟ์ตรง ๆ: ก๊อปลงเครื่องก่อนแล้วค่อยเปิด ไม่ไปล็อกไฟล์ของโปรแกรมที่กำลังเขียน
// ⚠ งานไดรฟ์ทั้งหมดเป็น async ห้ามใช้ *Sync กับ path นี้ — ไดรฟ์ช้าเมื่อไร server จะค้างทุกคน
// ไฟล์เปลี่ยนเมื่อไร (ดู mtime) ถึงจะก๊อปใหม่ · ถามไดรฟ์เฉพาะตอนมีคนเปิดหน้า Monitor / OEE อยู่
const fs = require("fs");
const os = require("os");
const path = require("path");

const BASE = process.env.SERIAL_DATA_BASE || "\\\\200.100.100.18\\Engineer\\TEST-ENGINEER\\Automation ENG\\NONNYA\\Production_Work\\Serial_data";
// ⚠ BADPART ต้องมาก่อน MACHINE — รอบแรกหลังเปิดจะได้รู้ว่าอ่าน BadPart.db ได้ ไม่ต้องคำนวณ BAD PART แบบเดิม (judgeParts) ของวันนี้
// ⚠ FCT ต้องมาก่อน ICT — ชิ้น SKIP ของ ICT ตัดสินจาก FCT ที่ก๊อปมาในรอบเดียวกัน (ictSkips)
const FILES = { EOL03: "EOL03.db", EOL04: "EOL04.db", COMMU: path.join("Commu", "Commu.db"), BADPART: path.join("BadPart", "BadPart.db"), MACHINE: path.join("Machine", "Machine.db"), FCT: path.join("FCT", "FCT.db"), ICT: path.join("ICT", "ICT.db") };
/* BAD PART ของ AUTOMATION 2 = ผลจริงของเครื่อง BAD PART SEPARATION (MES success/fail) ที่ BadPartCount เขียนลง BadPart/BadPart.db
 * (6 พ.ย. 2026 หน้างานเปลี่ยน Count_EOL/machine.py ให้ใช้ไฟล์นี้แทนการคำนวณเอง — เดิมชิ้นรุ่นที่เข้าไลน์ที่ UV CURING ไม่มีแถว HEAT STAKING เลยขึ้น NO DATA = NG ทั้งที่ผ่าน)
 * ตั้งแต่วันกะนี้ใช้ BadPart.db · วันก่อนหน้าคงยอดเดิม (judgeParts) ไม่ไปเปลี่ยน OEE ที่รายงานแล้ว · อ่าน BadPart.db ไม่ได้ = ถอยไป judgeParts */
const BADPART_SINCE = "2026-11-06";
const POLL_MS = 20e3;
const ACTIVE_MS = 3 * 60e3;            // ไม่มีใครถามเกินนี้ = หยุดถามไดรฟ์
const SHIFT_H = 7;
/* OEE เริ่มใช้ Serial_data ตั้งแต่วันกะนี้ — วันก่อนหน้ายังเป็นตัวเลขจาก log เดิม ไม่ไปเปลี่ยนยอดที่รายงานไปแล้ว
 * (เทียบ 3–31 ต.ค.: Serial นับได้ต่างจาก log ราว 0–5% บางวันมากกว่านั้น) */
const OEE_SINCE = "2026-11-02";
/* กติกาใหม่ของ OEE (3 พ.ย. 2026 หน้างาน: "UPDATE ICT FCT มาแล้วจะได้เป็น REAL TIME ... ปรับคำนวณ OEE ใหม่") เริ่มวันกะนี้
 * Automation 1 จาก Serial_data · CT ชุดใหม่ · ของเสียจากเครื่องเข้า Non Quality — วันก่อนหน้าคงยอดที่รายงานไปแล้ว */
const NEW_SINCE = "2026-11-03";

const pad = (n) => String(n).padStart(2, "0");
const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const dash = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function windows(now) {
  const h = now.getHours();
  const dayD = new Date(now.getTime() - SHIFT_H * 3600e3);
  const day = stamp(dayD);
  const isDay = h >= SHIFT_H && h < 19;
  return { dayStart: +`${day}070000`, shiftStart: +`${day}${isDay ? "070000" : "190000"}`, key: `${day}${isDay ? "A" : "C"}`, lookback: +`${stamp(new Date(dayD.getTime() - 2 * 864e5))}070000` };
}
const tsOf = (n) => { const s = String(n || ""); return s.length === 14 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}` : ""; };

const state = {};                      // EOL03/EOL04/COMMU -> { last, shift:{ok,ng}, day:{ok,ng}, at } · MACHINE -> { <process>: { เหมือนกัน } }
const seen = {};                       // ไฟล์ -> mtimeMs ที่อ่านล่าสุด
const hours = {};                      // ไฟล์ -> { วันกะ: [แถวรายชั่วโมง] } ให้ OEE
const hoursFrom = {};                  // ไฟล์ -> วันกะแรกที่รอบหน้าต้องอ่านซ้ำ (วันเก่ากว่านั้นไม่เปลี่ยนแล้ว)
const gaps = {};                       // ไฟล์ -> { วันกะ: [ช่วงหยุด] } ให้ Line Stop
const finals = {};                     // ไฟล์ -> { วันกะ: ยอดตามผลล่าสุด } MACHINE = BAD PART · ICT/FCT = PASS/FAIL ให้ OEE + Monitor
const paces = {};                      // ไฟล์ -> { วันกะ: { p25, n } } รอบจริง วินาที/ชิ้น ให้ OEE เลือก CT (rollPace · 26 พ.ย. 2026)
let running = false, lastAsk = 0, lastKey = "", onChange = () => {};
let badpartOk = false;                 // (worker) อ่าน BadPart.db ได้แล้วอย่างน้อยครั้งหนึ่ง = ไม่ต้องคำนวณ BAD PART แบบเดิมของวันนี้
let eolAt = 0;                         // (worker) เวลาที่ตัดสิน EOL ข้ามเครื่องครั้งล่าสุด
let ictWait = false;                   // (worker) มีชิ้น SKIP ของ ICT รอ FCT อยู่ = อ่าน ICT ซ้ำทุกรอบ (สำเนาเดิม ไม่ก๊อปใหม่) จนตัดสินครบ
const EOL_EVERY_MS = 60e3;             // Print.db เปลี่ยน/รอผล PRINT อย่างเดียว = ตัดสิน EOL ใหม่ไม่ถี่กว่านี้ (EOL03/04 เปลี่ยน = ทำทันที)
const MASTER_FILE = path.join(path.dirname(BASE), "LOG_EOL", "test_master.txt");
const PRINT_FILE = path.join(BASE, "Print", "Print.db");
let masters = new Set(), masterMt = null;   // ตัวเทส (ตัวเช็คเครื่อง ไม่ใช่งานผลิต) ไม่นับยอด
let eolFrom = NEW_SINCE, eolWaiting = false; // วันกะแรกที่รอบหน้าต้องตัดสิน EOL ใหม่ · มีชิ้นรอผล PRINT = ต้องคิดใหม่ทุกรอบ (PrintCheck เงียบเกินกำหนดแล้วจะนับตามผลเทส)

/* แถวรายชั่วโมงหน้าตาเดียวกับ machine_logs.lineHourly() — OEE เอาไปใช้ต่อได้เลย
 * ชิ้นดี = serial ไม่ซ้ำในวันกะ (เทสซ้ำไม่นับเพิ่ม) · NG = ทุกครั้งที่ไม่ผ่าน · pcs = ดี + NG เพื่อให้ pcs - ng = ชิ้นดี
 * fin (EOL/COMMU ตั้งแต่ NEW_SINCE) = นับเฉพาะแถวผลล่าสุดของชิ้น ลงชั่วโมงของแถวนั้น · แถวอื่นยังขยับเวลาเริ่ม/จบ เพราะเครื่องทำงานจริง */
function rollHours(rows, fin) {
  const out = {}, passed = new Set();
  for (const r of rows) {
    const s = String(r.t);
    if (s.length !== 14) continue;
    const hour = +s.slice(8, 10), hms = `${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}`;
    const sd = dash(new Date(new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), hour).getTime() - SHIFT_H * 3600e3));
    const list = out[sd] || (out[sd] = {});
    const k = `${r.station}|${r.machine}|${hour}`;
    const o = list[k] || (list[k] = { sd, hour, station: r.station, machine: r.machine, pcs: 0, ng: 0, first_ts: hms, last_ts: hms, live: true });
    o.last_ts = hms;
    if (fin && sd >= NEW_SINCE) {
      const v = fin(r);
      if (v === 1) o.pcs++; else if (v === 0) { o.pcs++; o.ng++; }
    } else if (r.ok === 1) {
      const key = `${sd}|${r.station}|${r.machine}|${r.serial}`;
      if (!passed.has(key)) { passed.add(key); o.pcs++; }
    } else if (r.ok === 0) { o.pcs++; o.ng++; }
  }
  Object.keys(out).forEach((sd) => { out[sd] = Object.values(out[sd]); });
  return out;
}

/* ช่วงหยุด = ระยะห่างระหว่างชิ้นต่อกันของสถานีเดียวกัน หน้าตาเดียวกับ machine_logs.stationGapsDay() (3 พ.ย. 2026 หน้างาน: "LINE STOP ดูฐานอันใหม่จะได้เป็น REALTIME")
 * เกณฑ์ = 60 วิ เท่า log เดิม · COMMU เทสเป็นชุดละ 4 slot ห่างกันเป็นปกติ ใช้ 180 วิ (2 พ.ย.: 60 วิ = 115 ช่วง · 180 วิ = 32 ช่วง · เวลารวมต่างกันไม่ถึง 12%)
 * ชื่อสถานี A2 แปลงเป็นชื่อเดียวกับ log (ST_PROCESS) · LABEL ไม่มีใน log และไม่อยู่ในลำดับไลน์ จึงไม่เอามาตัดสิน "เครื่องแรกที่หยุด"
 * ICT รอบปกติ ~7 นาที ใช้ 600 วิ · FCT รอบปกติ ~65 วิ ใช้ 180 วิ (วันกะ 2 พ.ย.: ICT 11 ช่วง 790 นาที · FCT 14 ช่วง 717 นาที ใกล้กันทั้งคู่) */
const GAP_SEC = { EOL03: 60, EOL04: 60, MACHINE: 60, COMMU: 180, ICT: 600, FCT: 180 };
const GAP_STATION = { "LOAD CARRIER": "LOAD_CARRIER", CLEANING: "DUST_REMOVAL", "PRESS FIT": "PRESS_FIT", "HEAT STAKING": "HEAT_STAKING", "CLOSE HOUSING": "CLOSE_HOUSING",
  "DISPENSING SEALANT": "DISPENSING", "UV CURING": "UV", "AOI SEALANT": "AOI", "TIGHTNESS TEST": "LEAKAGE_TEST" };
function rollGaps(st, rows) {
  const out = {}, prev = {};
  const msOf = (s) => new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14)).getTime();
  for (const r of rows) {
    const s = String(r.t);
    if (s.length !== 14) continue;
    const station = st === "MACHINE" ? GAP_STATION[r.station] : r.station;
    if (!station) continue;
    const k = `${station}|${r.machine}`, ms = msOf(s), p = prev[k];
    prev[k] = { ms, s };
    if (!p || (ms - p.ms) / 1000 < GAP_SEC[st]) continue;
    const sd = dash(new Date(p.ms - SHIFT_H * 3600e3));
    (out[sd] = out[sd] || []).push({ station, machine: r.machine, gap_start: tsOf(p.s), gap_end: tsOf(s), seconds: Math.round((ms - p.ms) / 1000) });
  }
  return out;
}

/* รอบจริงรายวัน (26 พ.ย. 2026 หน้างาน: "ทำให้ OEE AUTOMATION ปรับ CT ตามที่ real time เพราะเหมือน AUTOMATION 2 จะเร็วขึ้นมั้งเพราะมีการเปลี่ยนตำแหน่ง")
 * วิธีเดียวกับตอนตั้ง CT_DEFAULT ใน oee_board.js: ตัดช่วงหยุด (ห่างเกิน PACE_GAP_SEC) แล้วแบ่งท่อนเดินต่อเนื่องเป็นหน้าต่าง ~30 นาที
 * วินาทีต่อชิ้นของแต่ละหน้าต่าง → ค่า P25 ของวันกะ (จังหวะที่เดินได้จริงเมื่อไม่มีอะไรกวน) · n = จำนวนหน้าต่าง (น้อย = วันนั้นเดินเป็นช่วงสั้น ๆ เชื่อไม่ได้)
 * สถานีปลายไลน์ที่ใช้ CT ของไลน์: A2 = TIGHTNESS TEST · A1 = FCT (คอขวด) · EOL03/EOL04 · COMMU ไม่วัด (CT ยังเป็นค่าชีต ดู oee_board.js)
 * ช่วงหยุดใช้ 90 วิ ไม่ใช่ GAP_SEC 60 — A2 หน่วง 60–90 วิ เป็นพัก ๆ ทั้งที่ไลน์เดิน (25–26 พ.ย. ใช้ 60 วิ แล้วหน้าต่างหายครึ่งหนึ่ง) */
const PACE_STATION = { MACHINE: "TIGHTNESS TEST", FCT: "FCT", EOL03: "EOL", EOL04: "EOL" };
const PACE_WIN_MS = 30 * 60e3, PACE_MIN_PCS = 20, PACE_GAP_SEC = { MACHINE: 90, FCT: 180, EOL03: 90, EOL04: 90 };
function rollPace(st, rows) {
  const want = PACE_STATION[st];
  if (!want) return undefined;
  const msOf = (s) => new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14)).getTime();
  const per = {};
  let seg = [], last = 0;
  const flush = () => {
    for (let i = 0; i < seg.length;) {
      let j = i;
      while (j + 1 < seg.length && seg[j + 1] - seg[i] <= PACE_WIN_MS) j++;
      const n = j - i, dur = seg[j] - seg[i];
      if (n >= PACE_MIN_PCS && dur >= PACE_WIN_MS * 2 / 3) { const sd = dash(new Date(seg[i] - SHIFT_H * 3600e3)); (per[sd] = per[sd] || []).push(dur / 1000 / n); }
      i = j + 1;
    }
    seg = [];
  };
  for (const r of rows) {
    if (r.station !== want) continue;
    const s = String(r.t);
    if (s.length !== 14) continue;
    const t = msOf(s);
    if (last && t - last > PACE_GAP_SEC[st] * 1000) flush();
    seg.push(t); last = t;
  }
  flush();
  const out = {};
  Object.entries(per).forEach(([sd, a]) => {
    const s = a.sort((x, y) => x - y), i = (s.length - 1) * 0.25, lo = Math.floor(i), hi = Math.ceil(i);
    out[sd] = { p25: Math.round((s[lo] + (s[hi] - s[lo]) * (i - lo)) * 10) / 10, n: s.length };
  });
  return out;
}

/* นับตามผลล่าสุดของแต่ละ serial — rows ต้องเรียง at, ok DESC (เวลาเดียวกันทั้ง PASS และ FAIL = FAIL เหมือนโปรแกรมต้นทาง) */
function latestCount(rows, from) {
  const last = new Map();
  for (const r of rows) if (r.t >= from && r.ok !== 2) last.set(r.serial, r.ok);
  let ok = 0, ng = 0;
  last.forEach((v) => { if (v === 1) ok++; else ng++; });
  return { ok, ng };
}
const sdOfStamp = (n) => {
  const s = String(n);
  return dash(new Date(new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10)).getTime() - SHIFT_H * 3600e3));
};
const shiftOfStamp = (n) => { const h = +String(n).slice(8, 10); return h >= SHIFT_H && h < 19 ? "A" : "C"; };
const stampFull = (d) => +`${stamp(d)}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const emptyFinal = () => ({ pass: 0, fail: 0, nodata: 0 });
function addFinal(out, sd, shift, ok, nodata) {
  const d = out[sd] || (out[sd] = { ...emptyFinal(), shift: { A: emptyFinal(), C: emptyFinal() } });
  [d, d.shift[shift]].forEach((x) => { if (ok) x.pass++; else { x.fail++; if (nodata) x.nodata++; } });
}
/* ICT/FCT: 1 serial ต่อวันกะ ตามผลล่าสุด · กะ = กะของแถวผลล่าสุด */
function rollLatest(rows) {
  const last = {};
  for (const r of rows) {
    if (r.ok === 2) continue;
    const sd = sdOfStamp(r.t);
    (last[sd] = last[sd] || new Map()).set(r.serial, r);
  }
  const out = {};
  Object.entries(last).forEach(([sd, m]) => m.forEach((r) => addFinal(out, sd, shiftOfStamp(r.t), r.ok === 1, false)));
  return out;
}
/* ===== ชิ้น SKIP ของ ICT (19 พ.ย. 2026) =====
 * หน้างาน: "ถ้ามี SKIP ให้อิงกับ FCT ด้วย เพราะถ้า ICT เป็นไฟล์ SKIP FCT จะไม่มีไฟล์ของ serial นั้น" — วันกะ 18 พ.ย. ICT 54 ชิ้น เดิมนับได้ 49
 * ชิ้นที่มีแต่ SKIP ไม่เคยมีผล PASS/FAIL ใน ICT.db เลย (แบบ tested() ของ Count_EOL/ict.py): FCT มี serial นี้ = ผ่าน ICT · ไม่มี = NG
 * ตัดสิน NG เมื่อชิ้นที่ผ่าน ICT ในรอบเดียวกัน (แผงเดียวกัน) ไปถึง FCT ครบแล้ว หรือรอบนั้นเลย SKIP_WAIT_MS — ก่อนนั้น = รอ ยังไม่นับ
 *   (รอบปกติ FCT เทสครบแผงใน ~15–20 นาที · 12 พ.ย. เคยห่าง ICT → FCT ถึง 114 นาที จึงไม่ใช้เวลาสั้น) · ตัดสิน NG ไปแล้ว FCT มาเจอทีหลัง = กลับเป็นผ่าน
 * คืนแถวสมมติ ok 1/0 เวลาเดียวกับรอบ SKIP ล่าสุดของชิ้น ให้นับรวมกับแถวจริง · อ่าน FCT ไม่ได้ = ไม่นับ SKIP เหมือนก่อน 19 พ.ย.
 * วันกะก่อน ICT_SKIP_SINCE คงยอดเดิม ไม่ไปเปลี่ยน OEE ที่รายงานแล้ว */
const ICT_SKIP_SINCE = "2026-11-18", SKIP_WAIT_MS = 3 * 3600e3;
function inList(db, sql, serials) {
  const out = new Set(), list = [...serials];
  for (let i = 0; i < list.length; i += 500) {
    const part = list.slice(i, i + 500);
    db.prepare(sql.replace("?*", part.map(() => "?").join(","))).all(...part).forEach((r) => out.add(r.serial));
  }
  return out;
}
function ictSkips(db, rows, now) {
  const lastSkip = new Map(), tested = new Set(), passAt = new Map();
  for (const r of rows) {
    if (r.ok === 2) lastSkip.set(r.serial, r);
    else {
      tested.add(r.serial);
      if (r.ok === 1) (passAt.get(r.t) || passAt.set(r.t, []).get(r.t)).push(r.serial);
    }
  }
  const cand = [...lastSkip.keys()].filter((s) => !tested.has(s) && sdOfStamp(lastSkip.get(s).t) >= ICT_SKIP_SINCE);
  if (!cand.length) return { add: [], wait: 0 };
  const before = inList(db, "SELECT DISTINCT serial FROM events WHERE ok != 2 AND serial IN (?*)", cand);   // มีผลก่อนช่วงที่อ่าน
  const skipOnly = cand.filter((s) => !before.has(s));
  const mates = new Set(skipOnly.flatMap((s) => passAt.get(lastSkip.get(s).t) || []));
  let atFct;
  const { DatabaseSync } = require("node:sqlite");
  let fdb;
  try {
    fdb = new DatabaseSync(path.join(os.tmpdir(), "maint_serial_FCT.db"), { readOnly: true });
    atFct = inList(fdb, "SELECT DISTINCT serial FROM events WHERE serial IN (?*)", [...skipOnly, ...mates]);
  } catch { return { add: [], wait: 0 }; } finally { if (fdb) fdb.close(); }
  const cut = stampFull(new Date(now.getTime() - SKIP_WAIT_MS)), add = [];
  let wait = 0;
  for (const s of skipOnly) {
    const r = lastSkip.get(s), mine = passAt.get(r.t) || [];
    if (atFct.has(s)) add.push({ ...r, ok: 1 });
    else if ((mine.length && mine.every((x) => atFct.has(x))) || r.t <= cut) add.push({ ...r, ok: 0 });
    else wait++;
  }
  return { add, wait };
}
/* BadPart.db — ถอดจาก latest_results() / bad_summary() ใน Count_EOL/machine.py (6 พ.ย. 2026)
 * 1 serial นับครั้งเดียวต่อกะ ตามผลล่าสุดในกะ (FAIL แล้วใส่ใหม่ผ่าน = PASS · เวลาเดียวกัน = FAIL) · ไม่มี NO DATA · ยอดวัน = รวม 2 กะ */
function rollBadPart(rows) {
  const last = new Map();
  for (const r of rows) {
    const k = sdOfStamp(r.t) + shiftOfStamp(r.t) + "|" + r.serial, cur = last.get(k);
    if (!cur || r.t > cur.t || (r.t === cur.t && r.ok < cur.ok)) last.set(k, r);
  }
  const out = {};
  last.forEach((r) => addFinal(out, sdOfStamp(r.t), shiftOfStamp(r.t), r.ok === 1, false));
  return out;
}
/* (เลิกใช้ตั้งแต่ BADPART_SINCE เหลือไว้ให้วันก่อนหน้า + ทางถอย) BAD PART ของ AUTOMATION 2 = ผลรวมของ 1 ชิ้น — ถอดจาก judge() ใน Count_EOL/machine.py รุ่นก่อน 6 พ.ย. 2026
 * FAIL = ผลล่าสุดของ process ไหนก็ตามเป็น FAIL (รีเทสผ่านที่ process นั้นแล้ว = ไม่นับ) หรือถึงปลายไลน์แล้ว HEAT STAKING / AOI SEALANT ไม่มีผล (NO DATA)
 * ยังไม่ถึงปลายไลน์ + ยังไม่ FAIL = ยังเดินอยู่ ไม่นับ · ชิ้นอยู่กะที่ถึงปลายไลน์ครั้งแรก (ยังไม่ถึง = เวลา FAIL ล่าสุด)
 * เพิ่งถึงปลายไลน์ไม่เกิน 10 นาทีแล้วยังขาดแถว = รอก่อน โปรแกรมต้นทางเติมจาก History ทุก 5 นาที
 * ⚠ rows ต้องย้อนก่อนวันที่ตัดสินอย่างน้อย 1 กะ ไม่งั้นชิ้นคร่อมกะขาดแถวต้นไลน์แล้วขึ้น NO DATA ผิด */
const LINE_ORDER = ["LOAD CARRIER", "CLEANING", "LABEL", "PRESS FIT", "HEAT STAKING", "CLOSE HOUSING", "DISPENSING SEALANT", "UV CURING", "AOI SEALANT", "TIGHTNESS TEST"];
const LINE_END = "TIGHTNESS TEST", BAD_MUST = ["HEAT STAKING", "AOI SEALANT"], NODATA_WAIT_MS = 10 * 60e3;
function judgeParts(rows, now, fromDay) {
  const cut = stampFull(new Date(now.getTime() - NODATA_WAIT_MS));
  const pieces = new Map();
  for (const r of rows) {
    if (!pieces.has(r.serial)) pieces.set(r.serial, new Map());
    const seen = pieces.get(r.serial);
    if (!seen.has(r.station)) seen.set(r.station, []);
    seen.get(r.station).push(r);
  }
  const out = {};
  pieces.forEach((seen) => {
    const latest = {};
    seen.forEach((hits, p) => {
      for (const h of hits) {
        if (h.ok === 2) continue;
        const cur = latest[p];
        if (!cur || h.t > cur.t || (h.t === cur.t && h.ok < cur.ok)) latest[p] = h;
      }
    });
    const failed = Object.keys(latest).filter((p) => latest[p].ok === 0);
    const done = seen.has(LINE_END);
    if (!done && !failed.length) return;
    const at = done ? Math.min(...seen.get(LINE_END).map((h) => h.t)) : Math.max(...failed.map((p) => latest[p].t));
    const settled = at <= cut;
    const missing = done && settled ? LINE_ORDER.filter((p) => !seen.has(p)) : [];
    const nodata = done ? LINE_ORDER.filter((p) => seen.has(p) && !latest[p]).concat(missing) : [];
    const hit = BAD_MUST.filter((p) => nodata.includes(p));
    if (done && !failed.length && !hit.length && !settled && BAD_MUST.some((p) => !seen.has(p))) return;
    const sd = sdOfStamp(at);
    if (sd >= fromDay) addFinal(out, sd, shiftOfStamp(at), !failed.length && !hit.length, hit.length > 0);
  });
  return out;
}

/* ===== ผลล่าสุด EOL/COMMU — ถอดจาก Count_EOL (monitor.py summarize · serialdb.py · app.py sync) ถ้าโปรแกรมนั้นเปลี่ยนกติกาต้องแก้ตาม =====
 * 1 ชิ้นนับครั้งเดียวตามผลล่าสุดในช่วงนั้น รีเทสผ่าน = ไม่เป็น NG · เวลาเดียวกันทั้ง OK และ NG = NG · ไม่นับตัวเทส
 * EOL: รวม 2 เครื่อง นับที่เครื่องที่เทสล่าสุด · ตัวเทส = test_master.txt หรือเทสเกิน 10 รอบ · TEST ผ่านแล้ว PRINT Fail = NG · ยังไม่มีผล PRINT = รอ ยังไม่นับ (PrintCheck เงียบเกิน 5 นาที = นับตามผลเทส)
 * COMMU: 1 ชิ้น = SSN (คอลัมน์ eolsn) ไม่รู้ SSN ใช้ SN · ชิ้น NG กลับไปเทส EOL จะได้ SN ใหม่ ถ้านับด้วย SN จะค้างเป็น NG ทั้งที่ผ่านแล้ว · ไม่มี PRINT */
const TEST_OVER = 10, PRINT_STALE_MS = 5 * 60e3;
const eolKey = (r) => r.serial, commuKey = (r) => r.eolsn || r.serial;
function lastOf(rows, keyOf, from, to) {
  const last = new Map();
  for (const r of rows) {
    if (r.t < from || r.t >= to) continue;
    const k = keyOf(r), c = last.get(k);
    if (!c || r.t > c.t || (r.t === c.t && r.ok < c.ok)) last.set(k, r);
  }
  return last;
}
/* แถวสุดท้ายของชิ้น -> 1 ดี · 0 NG · null ไม่นับ (ตัวเทส / รอผล PRINT) */
function verdict(r, ctx) {
  if (ctx.skip(r)) return null;
  if (r.ok !== 1 || !ctx.print) return r.ok;
  const res = ctx.print.map.get(r.serial + "|" + r.t) || "";
  if (res === "fail") return 0;
  // serial = EOLSN (ไม่รู้ SSN) ค้น MES ไม่ได้ -> นับตามผลเทส
  if (res !== "pass" && ctx.print.waitFrom && r.t >= ctx.print.waitFrom && r.serial !== r.eolsn) return null;
  return 1;
}
function tally(rows, keyOf, ctx, from, to = Infinity) {
  const by = {};
  lastOf(rows, keyOf, from, to).forEach((r) => {
    const v = verdict(r, ctx);
    if (v === null) return;
    const c = by[r.machine] || (by[r.machine] = { ok: 0, ng: 0 });
    if (v === 1) c.ok++; else c.ng++;
  });
  return by;
}
/* ให้ rollHours: แถวนี้เป็นผลล่าสุดของชิ้นในวันกะไหม -> ผลตัดสิน · ไม่ใช่ = null */
function finOf(rows, keyOf, ctx) {
  const last = new Map();
  for (const r of rows) {
    const k = sdOfStamp(r.t) + "|" + keyOf(r), c = last.get(k);
    if (!c || r.t > c.t || (r.t === c.t && r.ok < c.ok)) last.set(k, r);
  }
  const picked = new Map();
  last.forEach((r) => picked.set(r, verdict(r, ctx)));
  return (r) => (picked.has(r) ? picked.get(r) : null);
}
async function readMasters() {
  try {
    const info = await fs.promises.stat(MASTER_FILE);
    if (info.mtimeMs === masterMt) return false;
    const txt = await fs.promises.readFile(MASTER_FILE, "utf8");
    masters = new Set(txt.replace(/^\uFEFF/, "").split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith("#")));
    masterMt = info.mtimeMs;
    return true;
  } catch { return false; }              // ไดรฟ์หลุด = ใช้รายชื่อเดิม
}
/* ผล EOL PRINT -> { map: "serial|time" -> ผล, waitFrom } · อ่านไม่ได้ / PrintCheck เงียบ = ไม่รอ (waitFrom 0) */
function readPrint(file, now, fromT) {
  const { DatabaseSync } = require("node:sqlite");
  const out = { map: new Map(), waitFrom: 0 };
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const meta = {};
    db.prepare("SELECT key, value FROM meta").all().forEach((r) => { meta[r.key] = r.value; });
    const alive = meta.alive ? new Date(meta.alive) : null;
    if (alive && !isNaN(alive) && now - alive <= PRINT_STALE_MS) out.waitFrom = stampFull(new Date(alive.getTime() - (+meta.lookback_hours || 16) * 3600e3));
    db.prepare("SELECT serial, time, result FROM prints WHERE time >= ?").all(fromT).forEach((r) => out.map.set(r.serial + "|" + r.time, String(r.result).toLowerCase()));
  } catch { /* ยังไม่มีไฟล์ / PrintCheck กำลังสร้างไฟล์ */ } finally { if (db) db.close(); }
  return out;
}
/* แถวของ 2 เครื่อง + กติกาตัวเทส/PRINT · อ่านจากไฟล์ที่ก๊อปลงเครื่องแล้ว */
function loadEol(files, printFile, fromT, now) {
  const { DatabaseSync } = require("node:sqlite");
  const rows = [], rounds = new Map();
  for (const [machine, file] of Object.entries(files)) {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      db.prepare("SELECT serial, COUNT(*) n FROM tests GROUP BY serial").all().forEach((r) => rounds.set(r.serial, (rounds.get(r.serial) || 0) + r.n));
      db.prepare("SELECT serial, time t, ok, eolsn FROM tests WHERE time >= ? ORDER BY time").all(fromT).forEach((r) => rows.push({ ...r, station: "EOL", machine }));
    } finally { db.close(); }
  }
  return { rows, ctx: { skip: (r) => masters.has(r.serial) || (rounds.get(r.serial) || 0) > TEST_OVER, print: readPrint(printFile, now, fromT) } };
}
/* ตัดสิน EOL ข้ามเครื่องแล้วเขียนทับค่าของแต่ละเครื่อง (ที่ readLocal นับแบบเครื่องเดียวไว้เป็นทางถอย)
 * คืน { moved: ยอดเปลี่ยน, patch: ชิ้นที่ส่งให้เธรดหลักเก็บ (applyPatch) } */
function judgeEol(w, now) {
  const tmp = (st) => path.join(os.tmpdir(), `maint_serial_${st}.db`);
  const { rows, ctx } = loadEol({ EOL03: tmp("EOL03"), EOL04: tmp("EOL04") }, tmp("PRINT"), +`${eolFrom.replace(/-/g, "")}070000`, now);
  const shift = tally(rows, eolKey, ctx, w.shiftStart), day = tally(rows, eolKey, ctx, w.dayStart);
  const hrs = rollHours(rows, finOf(rows, eolKey, ctx));
  let moved = false;
  const patches = [];
  for (const st of ["EOL03", "EOL04"]) {
    const v = { ...state[st], shift: shift[st] || { ok: 0, ng: 0 }, day: day[st] || { ok: 0, ng: 0 } };
    if (JSON.stringify([v.shift, v.day]) !== JSON.stringify([state[st].shift, state[st].day])) moved = true;
    state[st] = v;
    const mine = {};
    Object.keys(hrs).forEach((sd) => { const m = hrs[sd].filter((x) => x.machine === st); if (m.length) mine[sd] = m; });
    patches.push({ st, from: eolFrom, v, hrs: mine });
  }
  eolWaiting = !!ctx.print.waitFrom && rows.some((r) => r.ok === 1 && r.t >= ctx.print.waitFrom && !ctx.print.map.has(r.serial + "|" + r.t));
  eolFrom = [dash(new Date(now.getTime() - (SHIFT_H + 24) * 3600e3)), NEW_SINCE].sort().pop();
  return { moved, patches };
}

const OF_TESTS = { EOL03: ["EOL", "EOL03"], EOL04: ["EOL", "EOL04"], COMMU: ["COMMU", ""] };
function readLocal(st, file, w, fromT, from, now) {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    let v, rows, fn = null, fin = null;
    if (st === "BADPART") {   // ยอดอย่างเดียว ไม่มีแถวรายชั่วโมง/ช่วงหยุด (oeeRows รวมทุกไฟล์ ห้ามใส่)
      const last = db.prepare("SELECT MAX(at) t FROM events").get().t;
      rows = db.prepare("SELECT serial, at t, ok FROM events WHERE at >= ? AND ok IN (0, 1)").all(fromT);
      return { v: { last: tsOf(last), at: Date.now() }, hrs: {}, gp: {}, fn: rollBadPart(rows) };
    }
    if (st === "ICT" || st === "FCT") {
      const last = db.prepare("SELECT MAX(at) t FROM events").get().t;
      rows = db.prepare("SELECT serial, at t, ok FROM events WHERE at >= ? ORDER BY at, ok DESC").all(fromT).map((r) => ({ ...r, station: st, machine: "" }));
      const newest = db.prepare("SELECT process FROM events ORDER BY at DESC LIMIT 1").get();   // process = เลขรุ่นที่เครื่องรันอยู่ (ด่าน Model ไม่ตรงใบ Setup)
      let all = rows, wait = 0;
      if (st === "ICT") {   // ชิ้น SKIP อิง FCT (ictSkips) — ช่วงหยุดยังใช้แถวจริงเท่านั้น
        const sk = ictSkips(db, rows, now);
        if (sk.add.length) all = rows.concat(sk.add).sort((a, b) => a.t - b.t || b.ok - a.ok);
        wait = sk.wait;
      }
      v = { last: tsOf(last), shift: latestCount(all, w.shiftStart), day: latestCount(all, w.dayStart), at: Date.now(), model: (newest && newest.process) || "" };
      return { v, hrs: rollHours(all, null), gp: rollGaps(st, rows), fn: rollLatest(all), wait, pc: rollPace(st, rows) };
    } else if (st === "MACHINE") {
      // รายสถานี — ย้อนไม่เกินไม่กี่วัน ใช้ index ของ at ไฟล์โตแค่ไหนก็ไม่ช้า
      // BAD PART แบบเดิม (judgeParts) ต้องการเฉพาะวันก่อน BADPART_SINCE หรืออ่าน BadPart.db ไม่ได้เลย — ต้องย้อนเพิ่มอีก 1 วันให้เห็นแถวต้นไลน์ของชิ้นคร่อมกะ
      const judge = from < BADPART_SINCE || !badpartOk;
      const back = +`${stamp(new Date(new Date(from + "T00:00:00").getTime() - 864e5))}070000`;
      const all = db.prepare("SELECT process station, '' machine, serial, at t, ok FROM events WHERE at >= ? ORDER BY at, ok DESC").all(judge ? Math.min(back, w.lookback) : Math.min(fromT, w.dayStart));
      rows = all.filter((r) => r.t >= fromT);
      if (judge) fn = judgeParts(all, now, from);
      const byP = new Map();   // แบ่งตามสถานีรอบเดียว (เดิมกรองทั้งก้อนซ้ำทีละสถานี)
      for (const x of all) if (x.t >= w.dayStart) { if (!byP.has(x.station)) byP.set(x.station, []); byP.get(x.station).push(x); }
      v = {};
      db.prepare("SELECT process p, MAX(at) t FROM events WHERE at >= ? GROUP BY process").all(w.lookback).forEach((r) => {
        const mine = byP.get(r.p) || [];
        v[r.p] = { last: tsOf(r.t), shift: latestCount(mine, w.shiftStart), day: latestCount(mine, w.dayStart), at: Date.now() };
      });
    } else {
      const last = db.prepare("SELECT MAX(time) t FROM tests").get().t;
      const [station, machine] = OF_TESTS[st];
      rows = db.prepare("SELECT serial, time t, ok, eolsn FROM tests WHERE time >= ? ORDER BY time").all(fromT).map((r) => ({ ...r, station, machine }));
      // EOL ตรงนี้ยังเป็นเครื่องเดียว scan() ตัดสินข้ามเครื่องต่อ (judgeEol) ถ้าทำไม่สำเร็จค่านี้คือทางถอย
      const keyOf = st === "COMMU" ? commuKey : eolKey;
      const ctx = { skip: st === "COMMU" ? (r) => masters.has(r.serial) || masters.has(r.eolsn) : (r) => masters.has(r.serial) };
      const count = (from) => tally(rows, keyOf, ctx, from)[machine] || { ok: 0, ng: 0 };
      v = { last: tsOf(last), shift: count(w.shiftStart), day: count(w.dayStart), at: Date.now() };
      fin = finOf(rows, keyOf, ctx);
    }
    return { v, hrs: rollHours(rows, fin), gp: rollGaps(st, rows), fn, pc: rollPace(st, rows) };
  } finally { db.close(); }
}

/* ===== worker vs เธรดหลัก (6 พ.ย. 2026) =====
 * หน้างาน: "ทำไมเว็ปหยุดบอกจัง" / "มันเหลืองไม่หยุดเลยนะทั้งที่แต่ก่อนไม่ถี่ขนาดนนี้" — วัดแล้ว readLocal/judgeEol (sqlite แบบ sync) บล็อกเธรดหลัก
 * รอบละ 1–2.5 วิ ทุก 20 วิ (รอบแรก 13 วิ) · RAM เต็มแล้ว node โดนดันลงดิสก์ งานเดียวกันยืดเป็นหลายสิบวิ = ไอคอนเหลือง เว็บไม่ตอบทุกคน
 * ตอนนี้: ก๊อป/อ่าน/คำนวณทั้งหมดอยู่ใน worker (ไฟล์นี้เอง) · เธรดหลักเก็บแค่ผลที่ worker ส่งมา (applyPatch) แล้วตอบหน้าเว็บทันที
 * ⚠ อย่าย้ายงานอ่าน sqlite / คำนวณกลับมาเธรดหลัก · ผลที่ส่งข้ามเธรดเป็น "ชิ้นที่เปลี่ยน" (วันกะ >= from) ไม่ใช่ทั้งก้อน — hours สะสมทุกวันตั้งแต่ OEE_SINCE */

/* เก็บผลของไฟล์หนึ่ง: วันกะ >= from ทิ้งแล้วแทนด้วยของใหม่ · ฟิลด์ที่ไม่มี (undefined) = ไม่แตะ */
function applyPatch(p) {
  if (p.v !== undefined) state[p.st] = p.v;
  const put = (bag, add) => {
    const store = bag[p.st] || (bag[p.st] = {});
    Object.keys(store).forEach((sd) => { if (sd >= p.from) delete store[sd]; });
    Object.assign(store, add);
  };
  if (p.hrs) put(hours, p.hrs);
  if (p.gp) put(gaps, p.gp);
  if (p.fn) put(finals, p.fn);
  if (p.pc) put(paces, p.pc);
}

/* (worker) อ่านไฟล์ที่เปลี่ยน → ส่ง patch ทีละไฟล์ด้วย send() · คืน true = มีอะไรเปลี่ยน */
async function scan(send) {
  if (running) return false;
  running = true;
  let changed = false;
  scan.ok = [];
  try {
    const now = new Date(), w = windows(now);
    const newMasters = await readMasters();
    const force = w.key !== lastKey || newMasters;   // เปลี่ยนกะ: ตัวเลขต้องเริ่มนับใหม่ถึงไฟล์จะยังไม่เปลี่ยน · รายชื่อตัวเทสเปลี่ยน: ยอดเปลี่ยน
    lastKey = w.key;
    let eolNow = force, eolSoon = eolWaiting;        // eolNow = ตัดสินเลย · eolSoon = ตัดสินถ้าครบ EOL_EVERY_MS
    let fctMoved = false;                            // FCT เปลี่ยน = ชิ้น SKIP ของ ICT อาจไปถึง FCT แล้ว ต้องนับ ICT ใหม่
    for (const [st, rel] of Object.entries(FILES)) {
      try {
        const src = path.join(BASE, rel);
        const info = await fs.promises.stat(src);
        scan.ok.push(st);
        const again = st === "ICT" && (fctMoved || ictWait);   // ICT ไม่เปลี่ยนแต่ต้องตัดสินชิ้น SKIP ใหม่
        if (!force && !again && seen[st] === info.mtimeMs) continue;
        const tmp = path.join(os.tmpdir(), `maint_serial_${st}.db`);
        if (seen[st] !== info.mtimeMs || !fs.existsSync(tmp)) await fs.promises.copyFile(src, tmp);   // ไฟล์เดิม = ใช้สำเนาที่มีอยู่ ไม่ก๊อปข้ามเครือข่ายซ้ำ
        const from = hoursFrom[st] || OEE_SINCE;
        const { v, hrs, gp, fn, wait, pc } = readLocal(st, tmp, w, +`${from.replace(/-/g, "")}070000`, from, now);
        seen[st] = info.mtimeMs;
        state[st] = v;
        if (st === "EOL03" || st === "EOL04") eolNow = true;
        if (st === "BADPART") badpartOk = true;
        if (st === "FCT") fctMoved = true;
        if (st === "ICT") ictWait = wait > 0;
        send({ st, from, v, hrs, gp, fn: fn || undefined, pc });
        // วันกะที่จบไปแล้วเกิน 1 วันไม่มีชิ้นเพิ่ม รอบหน้าไม่ต้องอ่านซ้ำ
        hoursFrom[st] = [dash(new Date(now.getTime() - (SHIFT_H + 24) * 3600e3)), OEE_SINCE].sort().pop();
        changed = true;
      } catch { /* ไดรฟ์หลุด/ก๊อปชนจังหวะเขียน = เก็บค่าเดิม รอบหน้าลองใหม่ */ }
    }
    try {
      const info = await fs.promises.stat(PRINT_FILE);
      if (seen.PRINT !== info.mtimeMs) {
        await fs.promises.copyFile(PRINT_FILE, path.join(os.tmpdir(), "maint_serial_PRINT.db"));
        seen.PRINT = info.mtimeMs;
        eolSoon = true;
      }
    } catch { /* ไม่มี Print.db = นับตามผลเทส */ }
    // Print.db เขียนเกือบทุก 20 วิ — เดิมตัดสิน EOL ใหม่ทุกรอบ ตอนนี้ไม่ถี่กว่า EOL_EVERY_MS ถ้า EOL03/04 ไม่เปลี่ยน
    if ((eolNow || (eolSoon && Date.now() - eolAt >= EOL_EVERY_MS)) && seen.EOL03 && seen.EOL04) {
      try {
        eolAt = Date.now();
        const r = judgeEol(w, now);
        r.patches.forEach(send);
        if (r.moved) changed = true;
      } catch { /* ค้างค่าเครื่องเดียวจาก readLocal รอบหน้าลองใหม่ */ }
    }
  } finally { running = false; }
  return changed;
}

const { Worker, isMainThread, parentPort } = require("worker_threads");
if (!isMainThread && parentPort) {
  // ===== ฝั่ง worker: รอคำสั่ง "scan" จากเธรดหลัก =====
  parentPort.on("message", async (m) => {
    if (m !== "scan") return;
    let changed = false;
    try { changed = await scan((p) => parentPort.postMessage({ type: "patch", p })); } catch { /* รอบหน้าลองใหม่ */ }
    parentPort.postMessage({ type: "done", changed, ok: scan.ok || [] });
  });
}

// ===== ฝั่งเธรดหลัก: สั่ง worker แล้วเก็บผล =====
let worker = null, busy = false;
const alive = {};                      // ไฟล์ -> เวลาที่ถามไดรฟ์สำเร็จล่าสุด (เธรดหลัก) — Line Stop "กำลังหยุดอยู่" (26 พ.ย. 2026)
function kick() {
  if (busy) return;
  if (!worker) {
    try { worker = new Worker(__filename); } catch { return; }
    worker.unref();   // ไม่ทำให้ server ปิดไม่ลง
    worker.on("message", (m) => {
      if (m.type === "patch") applyPatch(m.p);
      else if (m.type === "done") { busy = false; const t = Date.now(); (m.ok || []).forEach((st) => { alive[st] = t; }); if (m.changed) onChange(); }
    });
    // worker ล้ม = รอบหน้าเปิดใหม่ (อ่านใหม่ตั้งแต่ OEE_SINCE ใน worker เอง ไม่บล็อกเธรดหลัก) · ค่าเดิมยังตอบหน้าเว็บได้
    worker.on("error", () => {});
    worker.on("exit", () => { worker = null; busy = false; });
  }
  busy = true;
  worker.postMessage("scan");
}

// MACHINE (BAD PART) ตั้งแต่ BADPART_SINCE = ผลจริงจาก BadPart.db · ยังอ่านไม่ได้ = ถอยไปตัวคำนวณเดิม
const finalOf = (st, sd) => (st === "MACHINE" && sd >= BADPART_SINCE && finals.BADPART ? finals.BADPART : finals[st]);

function touch() {
  const first = !lastAsk;
  lastAsk = Date.now();
  if (first) kick();
}

module.exports = {
  OEE_SINCE, NEW_SINCE,
  start(cb) {
    onChange = cb || onChange;
    setInterval(() => { if (Date.now() - lastAsk <= ACTIVE_MS) kick(); }, POLL_MS).unref();
  },
  // เรียกตอนหน้า Monitor ถาม — คืนค่าที่อ่านไว้ทันที ไม่รอไดรฟ์
  get() { touch(); return state; },
  // เรียกตอน Line Stop ถาม — ช่วงหยุดของวันกะ · null = ยังไม่เคยอ่านไฟล์นี้ได้ (ให้ผู้เรียกถอยไปใช้ log)
  gapsDay(st, day) { touch(); return gaps[st] ? (gaps[st][day] || []) : null; },
  // รอบจริงรายวัน { วันกะ: { p25, n } } ให้ OEE เลือก CT · ยังไม่เคยอ่านไฟล์นี้ได้ = null
  paceDays(st) { touch(); return paces[st] || null; },
  // ยอดตามผลล่าสุดของวันกะ { pass, fail, nodata } — MACHINE = BAD PART · ICT/FCT = PASS/FAIL · ยังไม่เคยอ่านได้ = null
  finalDay(st, sd) { const f = finalOf(st, sd); return f ? f[sd] || emptyFinal() : null; },
  // ยอดเดียวกันของกะนี้ + วันนี้ ให้หน้า Monitor
  finalNow(st) {
    const sd = dash(new Date(Date.now() - SHIFT_H * 3600e3)), f = finalOf(st, sd);
    if (!f) return null;
    const w = windows(new Date()), d = f[sd];
    return { shift: d ? d.shift[w.key.slice(-1)] : emptyFinal(), day: d ? { pass: d.pass, fail: d.fail, nodata: d.nodata } : emptyFinal() };
  },
  // เวลาที่ถามไดรฟ์ของไฟล์นั้นสำเร็จล่าสุด (ms) · 0 = ยังไม่เคย — ไฟล์ไม่เปลี่ยนก็นับ (= เครื่องไม่มีชิ้นใหม่จริง ไม่ใช่ไดรฟ์หลุด)
  aliveAt(st) { return alive[st] || 0; },
  // เวลาชิ้นล่าสุดของไฟล์นั้น "YYYY-MM-DD HH:MM:SS" · ไม่มี = ""
  lastTs(st) {
    const v = state[st];
    if (!v) return "";
    return st === "MACHINE" ? Object.values(v).reduce((m, x) => (x.last > m ? x.last : m), "") : v.last || "";
  },
  // เรียกตอน OEE คำนวณ — แถวรายชั่วโมงของวันกะ from..to (ที่อ่านไว้แล้ว) หน้าตาเดียวกับ machine_logs.lineHourly()
  oeeRows(from, to) {
    touch();
    const out = [];
    Object.values(hours).forEach((store) => Object.keys(store).forEach((sd) => { if (sd >= from && sd <= to) out.push(...store[sd]); }));
    return out;
  },
};
