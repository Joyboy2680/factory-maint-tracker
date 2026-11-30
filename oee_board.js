// ============ OEE Dashboard ของ AUTOMATION — สูตรเดียวกับชีต "IEE Daily Report 2026 - Summary" (14 ต.ค. 2026) ============
// หน้างาน: "ปรับหน้าตา OEE หน่อย ไหน ๆ ก็ได้ข้อมูลมาจากการกรอก line stop เพิ่มแล้ว ทำให้มันเป็นหน้า dashboard สวย ๆ แทน
//           และไม่ต้องดึงข้อมูลมาแสดงเยอะจนเว็บค้าง เอาแค่ OEE ที่คำนวณตามไฟล์ที่ให้ไป … เอาแค่ Automation"
//
// สูตรถอดจาก Production/OEE/IEE Daily Report 2026 - Summary.csv (เช็คย้อนกับหลายวันแล้ว ตรงทุกช่อง):
//   Total Time    = 1440 นาทีต่อวันกะ (07:00 → 07:00) · วันนี้ = ถึงเวลาล่าสุดที่มีข้อมูลเครื่อง
//   Schedule Time = Total − No load − Plan stop
//   Useful Time   = ชิ้นดี × CT มาตรฐานของไลน์
//   Non Quality   = ของเสีย (Q'ty ของแถว Quality ใน Line Stop) × CT
//   Unknow        = Schedule − Useful − Wait Material − Change Over − Break Down − Non Quality   (ชีตคิดเป็น "ส่วนที่เหลือ")
//   OEE = Useful / Schedule · TEEP = Useful / Total · หลายวัน = รวมนาทีก่อนแล้วค่อยหาร (แบบแถวรายเดือนของชีต)
//
// ข้อมูลมาจากไหน (ชีตเดิม Production พิมพ์มือทั้งหมด — ที่นี่ใช้ของที่ระบบมีอยู่แล้ว):
//   ชิ้น     = log เครื่อง: A2 สถานีที่ชิ้นมากสุดของวัน · A1 FCT (ปลายไลน์) · EOL3/EOL4 เครื่อง EOL03/EOL04 · COMMU 4 slot รวมกัน
//              ชิ้นดี = ชิ้น − ชิ้น NG ใน log
//              ตั้งแต่ 2 พ.ย. 2026 A2/EOL/COMMU ใช้ Serial_data แทน log (serial_data.js · สด ชิ้นดีนับ serial ไม่ซ้ำ)
//              ตั้งแต่ 3 พ.ย. 2026 (NEW_SINCE) A1 ก็ใช้ Serial_data · ชิ้นดี A1 = FCT · ของเสีย A1 = FCT + ICT ตามผลล่าสุด · A2 = BAD PART (กติกา Count_EOL/machine.py)
//   นาทีหยุด = ตาราง line_stop ที่ Production กรอก (เวลาเครื่องถ้าผูกแล้ว ไม่งั้นเวลาที่พิมพ์)
//   No load  = แถว "No load" ที่กรอก + ช่วงก่อนชิ้นแรก/หลังชิ้นสุดท้ายของวันที่ไม่มีใครกรอกอะไรไว้เลย (ไลน์ไม่ได้เดิน)
//              ชีตเดิมมีคนพิมพ์ No load เอง — ที่นี่ไม่งั้นกะที่ไม่ได้เปิดไลน์ทั้งกะจะไปกองเป็น Unknow หมด
//              ไม่มีชิ้นทั้งวัน + ไม่มีใบ = No load ทั้งวัน (ชีตก็ลงแบบนี้: Schedule 0 · OEE 0%) → หน้าเว็บขึ้น "ไม่ได้เดิน"
//   CT       = ค่ามัธยฐานของ Useful/Q'ty ในชีต ส.ค.–ก.ย. 2026 (CT_DEFAULT) · ผู้ดูแลแก้ได้ที่หน้าเว็บ (ตาราง oee_board_ct)
//
// ⚠ อ่านแค่ชิ้นรายชั่วโมง + แถว line_stop ของช่วงที่ขอ แล้วคืนตัวเลขสรุป (ไม่กี่ KB) — ห้ามส่งช่วงหยุดรายชิ้นไปหน้าเว็บ
// ⚠ ข้อมูลเครื่อง A2/EOL/COMMU จาก machine_logs.js (เว็บดูดเอง — ไม่อ่าน V7 แล้ว 14 ต.ค. 2026) · Automation 1 อ่านแคช auto1_* อย่างเดียว แล้วสั่งสแกนเบื้องหลัง (worker)
// เรียกใช้จาก server.js: require("./oee_board.js")(app, deps)   ดู docs/oee-traceability.md
const path = require("path");
const { LINES } = require("./line_stop.js");
const serial = require("./serial_data.js");
const SERIAL_STALE = 10 * 60e3;
const NEW_SINCE = serial.NEW_SINCE;
const A2_END = "TIGHTNESS TEST";         // ปลายไลน์ของ AUTOMATION 2 ใน Machine.db
const isA1Row = (r) => r.station === "ICT" || r.station === "FCT";

const SHIFT_H = 7;                       // วันกะตัด 07:00 — ต้องตรงกับ SHIFT_START_HOUR ใน machine_logs.js / auto1_logs.js
const MAX_DAYS = 93;
const TODAY_TAIL = 90 * 60e3;            // วันนี้: ชิ้นสุดท้ายห่างจากเวลาข้อมูลล่าสุดไม่เกินนี้ = ไลน์ยังเดินอยู่ (ช่วงหลังชิ้นสุดท้ายยังนับเป็นเวลาตามแผน)
const CACHE_MS = 60e3;
/* Plan Stop ที่ไม่ใส่เวลาจบ ลากข้ามวันจนถึง Plan Start (17 ต.ค. 2026 — planWindows) · ลืมกด Plan Start ได้ 2 ทางกันข้อมูลหาย:
 * ไลน์กลับมาผลิตจริง = ตัดเอง (ชิ้นในชั่วโมงนั้น ≥ RUN_SHARE ของกำลังผลิตตาม CT และ ≥ RUN_MIN ชิ้น — ชิ้นทดลองเครื่องไม่นับ)
 * และลากได้ไม่เกิน CARRY_DAYS (ต้องตรงกับ line_stop.js) */
const CARRY_DAYS = 14, RUN_SHARE = 0.25, RUN_MIN = 10;
/* วันที่ OEE รวม 5 ไลน์ต่ำกว่านี้ = ไม่ได้รันงานจริง (ทดลองเครื่อง / รีงาน) -> ทั้งวันทุกไลน์นับเป็นหยุดตามแผน (17 ต.ค. 2026 — lowRunDays)
 * หน้างาน: "ถ้าวันนั้น OEE ทั้งหมด 5 รวมกันต่ำกว่า 10% ถือว่าไม่รันงาน … วันนั้นต้องเป็น Plan Stop ทั้งหมด เพราะ OEE ต่ำกว่า 10 นี่แปลก ถือว่าทดลองเครื่องหรือรีงาน" */
const LOW_RUN_OEE = 10;
/* CT มาตรฐาน (วินาที/ชิ้น) — มัธยฐานของ Useful Time × 60 / Q'ty ในชีต Summary ส.ค.–ก.ย. 2026
 * (ทั้งปี: A1 17.4 · A2 20.7 · EOL3 32.5 · EOL4 32.3 · COMMU 25.5 — EOL4 เปลี่ยนรุ่นช่วงกลางปี ค่าล่าสุดแม่นกว่า) */
const CT_BEFORE = { A2: 20.1, A1: 17.9, EOL3: 31.5, EOL4: 26.5, COMMU: 25.5 };
/* CT ชุดใหม่ใช้ตั้งแต่ NEW_SINCE (3 พ.ย. 2026 หน้างาน: "เอาเวลาไปเพิ่มใน OEE ... ICT FCT คำนวณเอา ... ทำของ AUTOMATION 2 ด้วย ... EOL 04 CT พอๆกับ 03")
 * คำนวณจาก Serial_data: ตัดช่วงหยุดออก แล้วหา เวลาเดิน ÷ ชิ้น ของท่อนเดินต่อเนื่องราว 30 นาที เอาค่า P25 (จังหวะที่เดินได้จริงเมื่อไม่มีอะไรกวน)
 * A1 = FCT (คอขวด) 23.3 ตรงกับจับเวลา 418.45 วิ/18 ชิ้น = 23.25 · A2 = TIGHTNESS TEST 20.1 เท่าค่าชีต
 * EOL4 เดิม 26.5 เร็วกว่าที่เครื่องทำได้จริง (รอบจริง 30–31 วิ · จับเวลา 30.38) · EOL3 รอบจริง 31.7 คงค่าเดิม · COMMU ยังไม่ได้สั่งเปลี่ยน
 * ⚠ เป็นค่าคงที่ ห้ามคำนวณสดจากวันนั้น ๆ — ถ้า CT ตามความเร็วจริง ไลน์ช้าลงแค่ไหน OEE ก็ไม่ลด */
const CT_DEFAULT = { A2: 20.1, A1: 23.3, EOL3: 31.5, EOL4: 31.4, COMMU: 25.5 };
/* CT ตามรอบจริง (26 พ.ย. 2026 หน้างาน: "ทำให้ OEE AUTOMATION ปรับ CT ตามที่ real time เพราะเหมือน AUTOMATION 2 จะเร็วขึ้นมั้งเพราะมีการเปลี่ยนตำแหน่ง")
 * วัดแล้ว A2 ย้ายตำแหน่ง (หยุด 8 พ.ย. 06:35 – 25 พ.ย. 18:00) รอบจริงทุกสถานี 20.2–20.5 → 19.2–19.6 วิ
 * กติกา: รอบจริงรายวัน = P25 จาก serial_data.rollPace (วิธีเดียวกับตอนตั้ง CT_DEFAULT) · เฉลี่ย AUTO_CT_DAYS วันล่าสุดที่เดินจริง (≥ AUTO_CT_MIN_WIN หน้าต่าง 30 นาที)
 *   ถึงวันนั้น · **ใช้เฉพาะตอนเร็วกว่ามาตรฐานตั้งแต่ AUTO_CT_GAIN** (1.5%) · ช้ากว่า/ใกล้เคียง = ค่ามาตรฐานเดิม
 * ⚠ ไม่ให้ CT ขึ้นตามไลน์ที่ช้าลง — เหตุผลเดิมของ CT คงที่ยังอยู่: ไลน์ช้าลงแล้ว OEE ต้องลด
 * ⚠ AUTO_CT_GAIN กันความแกว่งเล็ก ๆ — ตอนแรกตั้ง 3% แล้ว A2 (เร็วขึ้น ~3.0% เทียบมาตรฐาน) สลับไปมาระหว่างวัน 19.4 ↔ 20.1 · 1.5% = EOL3 ที่เร็วกว่า 1% ไม่ขยับ
 *   ไลน์ที่เร็วกว่าเกิน 1.5% สองวันติด = CT ลงตามจริง (ถูกหลัก: CT คือรอบที่เครื่องทำได้จริง ไม่ควรได้ OEE เพิ่มจากการที่ CT ช้ากว่าเครื่อง)
 * ⚠ AUTO_CT_FLOOR กันข้อมูลเพี้ยน (เวลาซ้ำ/ไฟล์เขียนเป็นก้อน) ดึง CT ต่ำจน OEE ร่วง · ค่าที่ผู้ดูแลแก้เอง (oee_board_ct) ยังชนะเสมอ
 * ⚠ เริ่มวันกะ AUTO_CT_SINCE — วันก่อนหน้าคงยอดที่รายงานไปแล้ว · COMMU ไม่อยู่ใน AUTO_CT_FILE (CT 25.5 ยังเป็นค่าชีต ข้อมูลจริงต่างมาก ดู docs) */
const AUTO_CT_FILE = { A2: "MACHINE", A1: "FCT", EOL3: "EOL03", EOL4: "EOL04" };
const AUTO_CT_SINCE = "2026-11-25", AUTO_CT_DAYS = 2, AUTO_CT_MIN_WIN = 5, AUTO_CT_GAIN = 0.015, AUTO_CT_FLOOR = 0.85;
/* เวลารายกระบวนการที่โชว์ในหน้า OEE · per = ชิ้นต่อรอบ · sec = วินาทีต่อรอบ · src: sheet = จับเวลา (ไม่มีข้อมูลเครื่อง) · real = คำนวณจาก Serial_data · ตัวที่ 4 = ใช้เป็น CT ของไลน์
 * A1 ไลน์เดินตามคอขวด FCT: ICT เครื่องจริงเร็วกว่านี้ (จับเวลา 253.82 วิ) แต่รอบจริง ~413 วิ เพราะรอ FCT */
const PROC_CT = {
  A1: { per: 18, steps: [["Loading", 5.06, "sheet"], ["ICT", 413, "real"], ["FCT", 419.4, "real", true], ["Cutting", 89.66, "sheet"], ["Unload", 174.91, "sheet"]] },
  A2: { per: 1, steps: [["Load Carrier", 20, "real"], ["Cleaning", 20.3, "real"], ["Label", 20.3, "real"], ["Press Fit", 20.6, "real"], ["Heat Staking", 20.6, "real"], ["Close Housing", 20.9, "real"],
    ["Dispensing", 20.4, "real"], ["UV Curing", 20.3, "real"], ["AOI", 20.3, "real"], ["Tightness Test", 20.1, "real", true]] },
  EOL3: { per: 1, steps: [["EOL 03", 31.5, "real", true]] },
  EOL4: { per: 1, steps: [["EOL 04", 31.4, "real", true]] },
};
const LOSS_KEY = { NOLOAD: "noload", PLANSTOP: "plan", WAITMAT: "wait", CHANGEOVER: "co", BREAKDOWN: "bd", UNKNOWN: "unkRec" };
const SUM_KEYS = ["total", "noload", "plan", "sched", "wait", "co", "bd", "nq", "unk", "unkRec", "unkOpen", "useful", "pcs", "good", "ng", "ents"];

const pad = (n) => String(n).padStart(2, "0");
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const addDay = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const ymdLocal = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const shiftDayOf = (ms) => ymdLocal(ms - SHIFT_H * 3600e3);
const t0Of = (sd) => new Date(`${sd}T${pad(SHIFT_H)}:00:00`).getTime();          // เวลาท้องถิ่นของเครื่อง server
const tsMs = (s) => (s ? new Date(String(s).replace(" ", "T")).getTime() || 0 : 0);
/* แถวรายชั่วโมง (วันกะ, ชั่วโมงปฏิทิน, "HH:MM:SS") -> เวลาจริง · ชั่วโมง 0-6 อยู่วันถัดไป */
const hourMs = (sd, hour, hms) => {
  const day = hour < SHIFT_H ? addDay(sd, 1) : sd;
  const t = /^\d{2}:\d{2}:\d{2}/.test(String(hms || "")) ? String(hms).slice(0, 8) : `${pad(hour)}:00:00`;
  return new Date(`${day}T${t}`).getTime();
};
const slot = (hour) => (hour - SHIFT_H + 24) % 24;     // ช่องที่ 0 = 07:00
// fts = ชิ้นแรกของแต่ละชั่วโมง — ใช้หาว่าไลน์กลับมาเดินเมื่อไรตอนใบหยุดยังไม่ใส่เวลาจบ (calcDay)
const bucket = () => ({ pcs: 0, ng: 0, first: 0, last: 0, hrs: Array(24).fill(0), fts: Array(24).fill(0) });
function addRow(b, pcs, ng, f, l, hour) {
  b.pcs += +pcs || 0; b.ng += +ng || 0; b.hrs[slot(hour)] += +pcs || 0;
  if (f && +pcs > 0 && (!b.fts[slot(hour)] || f < b.fts[slot(hour)])) b.fts[slot(hour)] = f;
  if (f && (!b.first || f < b.first)) b.first = f;
  if (l && l > b.last) b.last = l;
}
/* ความยาวรวมของช่วง [a,b] หลายช่วงหลังรวมส่วนที่ซ้อนกัน */
function unionLen(iv) {
  const s = iv.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let len = 0, ca = 0, cb = 0;
  for (const [a, b] of s) {
    if (a > cb) { len += cb - ca; ca = a; cb = b; } else if (b > cb) cb = b;
  }
  return len + (cb - ca);
}
const clip = ([a, b], lo, hi) => [Math.max(a, lo), Math.min(b, hi)];
const r1 = (x) => Math.round(x * 10) / 10;

module.exports = function registerOeeBoard(app, deps) {
  const { db, USE_SQLITE, mlogs, auto1, auto1Path, broadcast, reqUser, isAdmin, adminPwOK } = deps;
  if (!USE_SQLITE || !db) { console.log("[oee-board] ต้องใช้ SQLite — ปิดหน้า OEE Dashboard"); return; }
  db.exec(`CREATE TABLE IF NOT EXISTS oee_board_ct (
    line TEXT PRIMARY KEY, sec REAL NOT NULL, by_user TEXT DEFAULT '', at TEXT DEFAULT (datetime('now','localtime')))`);

  // ค่าที่ผู้ดูแลแก้เอง (ใช้กับทุกวัน) · ไม่ได้แก้ = วันก่อน NEW_SINCE ใช้ CT เดิม ยอดที่รายงานไปแล้วไม่เปลี่ยน
  const ctOver = () => {
    const o = {};
    try { db.prepare("SELECT line, sec FROM oee_board_ct").all().forEach((r) => { if (r.sec > 0 && CT_DEFAULT[r.line] != null) o[r.line] = +r.sec; }); } catch {}
    return o;
  };
  const ctNow = () => ({ ...CT_DEFAULT, ...ctOver() });
  /* CT ของไลน์-วัน + ที่มา (src: admin = ผู้ดูแลแก้ · auto = ตามรอบจริง · std = มาตรฐาน) — ดู AUTO_CT_* ข้างบน */
  function ctInfo(line, day, over) {
    if (over[line] != null) return { ct: over[line], src: "admin" };
    const base = (day >= NEW_SINCE ? CT_DEFAULT : CT_BEFORE)[line], st = AUTO_CT_FILE[line];
    const pace = st && day >= AUTO_CT_SINCE ? serial.paceDays(st) : null;
    if (!pace) return { ct: base, src: "std", base };
    const ds = Object.keys(pace).filter((d) => d <= day && pace[d].n >= AUTO_CT_MIN_WIN).sort().slice(-AUTO_CT_DAYS);
    if (ds.length < AUTO_CT_DAYS) return { ct: base, src: "std", base };
    const real = r1(ds.reduce((s, d) => s + pace[d].p25, 0) / ds.length);
    if (real > base * (1 - AUTO_CT_GAIN)) return { ct: base, src: "std", base, real, days: ds };
    return { ct: Math.max(real, r1(base * AUTO_CT_FLOOR)), src: "auto", base, real, days: ds };
  }
  const ctFor = (line, day, over) => ctInfo(line, day, over).ct;

  /* ไลน์|วันกะ ที่มี Serial_data = ใช้ Serial_data แทน log ทั้งวัน (ห้ามรวมกัน ชิ้นจะนับซ้ำ) · serial_data.js อ่านเฉพาะตั้งแต่ OEE_SINCE
   * log ใหม่กว่า Serial_data เกิน SERIAL_STALE = โปรแกรมที่เขียนไฟล์หยุดไป -> ถอยไปใช้ log ตัวเลขไม่ค้าง */
  const lineOfRow = (r) => (isA1Row(r) ? "A1" : r.station === "EOL" ? (r.machine === "EOL03" ? "EOL3" : r.machine === "EOL04" ? "EOL4" : "") : r.station === "COMMU" ? "COMMU" : "A2");
  function withSerial(logs, live) {
    const key = (r) => lineOfRow(r) + "|" + r.sd;
    const lastOf = (list) => {
      const m = {};
      list.forEach((r) => { const l = hourMs(r.sd, r.hour, r.last_ts); if (l > (m[key(r)] || 0)) m[key(r)] = l; });
      return m;
    };
    const sLast = lastOf(live), lLast = lastOf(logs);
    const use = (k) => !!sLast[k] && !(lLast[k] > sLast[k] + SERIAL_STALE);
    return logs.filter((r) => !use(key(r))).concat(live.filter((r) => use(key(r))));
  }

  /* ชิ้นออกจากไลน์ ต่อ ไลน์|วันกะ + เวลาข้อมูลล่าสุดของแต่ละแหล่ง */
  function machineOutput(from, to) {
    const out = {}, notes = [], a1Live = {};
    const get = (ln, sd) => out[ln + "|" + sd] || (out[ln + "|" + sd] = bucket());
    let v7Last = 0, a1Last = 0;
    const logRows = mlogs.lineHourly(null, from, to);
    if (!Array.isArray(logRows)) notes.push("อ่านข้อมูลเครื่องไม่ได้: " + ((logRows && logRows.error) || "ไม่ทราบสาเหตุ"));
    const rows = withSerial(Array.isArray(logRows) ? logRows : [], serial.oeeRows(from, to));
    {
      const proc = {};                 // วันกะ -> สถานี -> bucket (A2 เลือกสถานีที่ชิ้นมากสุด ห้ามบวก)
      for (const r of rows) {
        const f = hourMs(r.sd, r.hour, r.first_ts), l = hourMs(r.sd, r.hour, r.last_ts);
        if (isA1Row(r)) {
          if (r.sd >= NEW_SINCE) {
            const k = r.sd + "|" + r.station, b = a1Live[k] || (a1Live[k] = bucket());
            b.live = true;
            addRow(b, r.pcs, r.ng, f, l, r.hour);
          }
          continue;
        }
        if (l > v7Last) v7Last = l;
        let b;
        if (r.station === "EOL") {
          const ln = r.machine === "EOL03" ? "EOL3" : r.machine === "EOL04" ? "EOL4" : "";
          if (!ln) continue;
          b = get(ln, r.sd);
        } else if (r.station === "COMMU") b = get("COMMU", r.sd);
        else { const s = (proc[r.sd] = proc[r.sd] || {}); b = s[r.station] || (s[r.station] = bucket()); }
        if (r.live) b.live = true;
        addRow(b, r.pcs, r.ng, f, l, r.hour);
      }
      Object.entries(proc).forEach(([sd, sts]) => {
        const max = Object.values(sts).reduce((m, b) => (b.pcs > m.pcs ? b : m), bucket());
        const end = sts[A2_END];
        // ตั้งแต่ NEW_SINCE: กราฟรายชั่วโมงใช้ปลายไลน์ · ชิ้นดี/ของเสียใช้ BAD PART รายชิ้น · ปลายไลน์ได้น้อยผิดปกติ (โปรแกรมเขียนไม่ครบ) = ถอยไปสถานีที่ชิ้นมากสุด
        const pick = sd >= NEW_SINCE && end && end.pcs >= max.pcs * 0.8 ? end : max;
        const bad = sd >= NEW_SINCE && pick === end && pick.live ? serial.finalDay("MACHINE", sd) : null;
        if (bad) { pick.pcs = bad.pass + bad.fail; pick.ng = bad.fail; }
        out["A2|" + sd] = pick;
      });
    }
    // Automation 1 — แคช log ดิบของ ICT/FCT ใน data.db (auto1_logs.js) · FCT = ปลายไลน์ (ICT นับชิ้นซ้ำตอนเทสใหม่)
    try {
      auto1.ensureTables(db);
      const y = (d) => d.replace(/-/g, "");
      const a1 = db.prepare(`SELECT day, hour, station, pcs, ng, first_ts, last_ts FROM auto1_hourly
        WHERE day BETWEEN ? AND ? AND pcs > 0`).all(y(addDay(from, -1)), y(addDay(to, 1)));
      const per = {};
      for (const r of a1) {
        const cal = `${r.day.slice(0, 4)}-${r.day.slice(4, 6)}-${r.day.slice(6, 8)}`;
        const sd = r.hour < SHIFT_H ? addDay(cal, -1) : cal;
        if (sd < from || sd > to) continue;
        const k = sd + "|" + r.station;
        const b = per[k] || (per[k] = bucket());
        const f = hourMs(sd, r.hour, r.first_ts), l = hourMs(sd, r.hour, r.last_ts);
        if (l > a1Last) a1Last = l;
        addRow(b, r.pcs, r.ng, f, l, r.hour);
      }
      // วันกะ NEW_SINCE ขึ้นไป: Serial_data ก่อน (FCT = ชิ้นดี · NG รวม ICT) · log ใหม่กว่าเกิน SERIAL_STALE = โปรแกรมเขียนไฟล์หยุดไป ถอยไปใช้ log
      const sds = new Set([...Object.keys(per), ...Object.keys(a1Live)].map((k) => k.split("|")[0]));
      sds.forEach((sd) => {
        const log = per[sd + "|FCT"] || per[sd + "|ICT"];
        const liveF = a1Live[sd + "|FCT"], liveI = a1Live[sd + "|ICT"], live = liveF || liveI;
        if (live && !(log && log.last > live.last + SERIAL_STALE)) {
          // ตามผลล่าสุด รีเทสผ่านแล้วไม่เป็นของเสีย · ไม่ผ่าน ICT = ไม่ไปถึง FCT จึงบวกได้ไม่ซ้ำ
          const vF = serial.finalDay("FCT", sd), vI = serial.finalDay("ICT", sd);
          if (liveF && vF) { liveF.pcs = vF.pass + vF.fail; liveF.ng = vF.fail; }
          if (liveF && vI) { liveF.pcs += vI.fail; liveF.ng += vI.fail; } else if (liveI && vI) { liveI.pcs = vI.pass + vI.fail; liveI.ng = vI.fail; }
          a1Last = Math.max(a1Last, liveF ? liveF.last : 0, liveI ? liveI.last : 0);
          out["A1|" + sd] = live;
        } else if (log) out["A1|" + sd] = log;
      });
    } catch (e) { notes.push("อ่านแคช log ของ Automation 1 ไม่ได้: " + e.message); }
    return { out, last: { v7: v7Last, a1: a1Last }, notes };
  }

  /* ชั่วโมงแรกหลังเวลา a ที่ไลน์ "ผลิตจริง" -> เวลาชิ้นแรกของชั่วโมงนั้น (ไม่เจอ = Infinity)
   * ผลิตจริง = ชิ้นในชั่วโมงนั้น ≥ RUN_SHARE × (เวลาที่เหลือของชั่วโมงหลังชิ้นแรก ÷ CT) และ ≥ RUN_MIN — ชิ้นทดลองเครื่องตอนหยุดไม่นับ
   * fts ต้องเกิน a + 1 นาที = ทุกชิ้นของชั่วโมงนั้นมาหลังเวลาหยุด (ละเอียดระดับชั่วโมง แบบเดียวกับก่อน 17 ต.ค.) */
  function runBack(code, a, out, ct, lastDay) {
    for (let sd = shiftDayOf(a); sd <= lastDay; sd = addDay(sd, 1)) {
      const o = out[code + "|" + sd];
      if (!o) continue;
      for (let s = 0; s < 24; s++) {
        const f = o.fts[s];
        if (!f || f <= a + 60e3) continue;
        const left = t0Of(sd) + (s + 1) * 3600e3 - f;
        if (o.hrs[s] >= Math.max(RUN_MIN, (RUN_SHARE * left) / 1000 / ct)) return f;
      }
    }
    return Infinity;
  }
  /* Plan Stop ที่ไม่ใส่เวลาจบ (กรอกจากเว็บ) = หยุดตามแผนจนถึงก่อนสุดของ: Plan Start ถัดไป · ไลน์กลับมาผลิตจริง · CARRY_DAYS
   * (17 ต.ค. 2026 — หน้างาน: "ถ้าวันก่อนใส่ Plan STOP ก็ไม่ต้องขึ้น OEE ของวันถัดมาเพราะไม่มีแผน · เพิ่ม Plan Start จะได้รู้ว่าเริ่มรันงานแล้ว")
   * เดิม (16 ต.ค.) หยุดถึงชิ้นแรกหลังเวลาเริ่ม + ไม่ข้ามวัน — ชิ้นทดลองชิ้นเดียวก็ตัด และวันถัดมาไม่รู้ว่ายังหยุดอยู่
   * ใบที่จับคู่กับเครื่องแล้ว (มี m_end) แต่ Production ไม่ใส่เวลาจบ ก็นับแบบนี้ — m_end ของเครื่อง = ชิ้นถัดไป ซึ่งอาจเป็นชิ้นทดลอง
   * คืน { line: [[a,b],...] } รวมช่วงที่ซ้อนกันแล้ว · b = Infinity = ยังหยุดอยู่ */
  function planWindows(opens, starts, out, ct, lastDay) {
    const win = {};
    for (const e of opens) {
      const a = tsMs(e.m_start || e.t_start);
      if (!a) continue;
      const go = starts.filter((s) => s.line === e.line && s.t > a).reduce((m, s) => Math.min(m, s.t), Infinity);
      const b = Math.min(go, runBack(e.line, a, out, ct[e.line], lastDay), a + CARRY_DAYS * 864e5);
      (win[e.line] = win[e.line] || []).push([a, b]);
    }
    Object.keys(win).forEach((ln) => {
      const m = [];
      win[ln].sort((x, y) => x[0] - y[0]).forEach((w) => {
        const last = m[m.length - 1];
        if (last && w[0] <= last[1]) last[1] = Math.max(last[1], w[1]); else m.push([...w]);
      });
      win[ln] = m;
    });
    return win;
  }
  const isOpenPlan = (e) => e.loss === "PLANSTOP" && !e.t_end && e.src !== "import";
  /* ใบ Plan Stop ไม่ใส่เวลาจบใบเดียว จบเมื่อไร/เพราะอะไร — ให้แถบ "หยุดตามแผนอยู่" ของหน้า Line Stop ใช้กติกาเดียวกับ OEE
   * คืน { end (ms · Infinity = ยังหยุดอยู่), why: "start" | "run" | "cap" | "", endDay, endTs } */
  function planEnd(line, startTs) {
    const a = tsMs(startTs);
    if (!a) return null;
    const today = shiftDayOf(Date.now());
    const go = db.prepare("SELECT t_start FROM line_stop WHERE line=? AND loss='PLANSTART' AND t_start > ? ORDER BY t_start LIMIT 1").get(line, startTs);
    const goMs = go ? tsMs(go.t_start) : Infinity;
    const { out } = machineOutput(shiftDayOf(a), today);
    const runMs = runBack(line, a, out, ctNow()[line], today);
    const capMs = a + CARRY_DAYS * 864e5 <= Date.now() ? a + CARRY_DAYS * 864e5 : Infinity;   // ยังไม่ถึงกำหนด = ยังหยุดอยู่
    const end = Math.min(goMs, runMs, capMs);
    const why = end === Infinity ? "" : end === goMs ? "start" : end === runMs ? "run" : "cap";
    return { end, why, endDay: end === Infinity ? "" : shiftDayOf(end), endTs: end === Infinity ? "" : ymdLocal(end) + " " + new Date(end).toTimeString().slice(0, 8) };
  }
  module.exports.planEnd = planEnd;      // line_stop.js (planOpenAt) เรียกตอนเปิดหน้า Line Stop

  /* หนึ่งไลน์ หนึ่งวันกะ — คืน null ถ้าวันนั้นยังไม่เริ่ม
   * win = ช่วงหยุดตามแผนข้ามวัน (planWindows) · goTs = เวลา Plan Start ของไลน์นี้ (ตัดใบ "ไม่มีงานเข้า" ที่ไม่ใส่เวลาจบด้วย) */
  function calcDay(code, sd, o, ents, ct, nowMs, lastData, win, goTs) {
    const T0 = t0Of(sd), Tend = T0 + 1440 * 60e3;
    let T1 = Tend;
    const today = nowMs < Tend;
    if (today) T1 = lastData > T0 && lastData < nowMs ? lastData : nowMs;
    if (T1 <= T0) return null;
    const rec = { noload: 0, plan: 0, wait: 0, co: 0, bd: 0, unkRec: 0 };
    let ng = 0;
    const iv = [], planIv = [];
    for (const e of ents) {
      if (e.loss === "QUALITY") { ng += +e.qty || 0; continue; }
      if (e.loss === "PLANSTART" || isOpenPlan(e)) continue;          // Plan Stop ไม่ใส่เวลาจบ = มาทาง win แทน
      const a = tsMs(e.m_start || e.t_start);
      let b = tsMs(e.m_end || e.t_end);
      /* ใส่แค่เวลาเริ่ม ยังไม่ใส่เวลาจบ (16 ต.ค. 2026 — หน้างาน: "PLAN STOP กดแล้ว OEE ไม่หยุด") — เดิมข้ามทั้งใบ
       * ไม่มีงานเข้า: หยุดถึง "ชิ้นแรกหลังเวลาเริ่ม" หรือ Plan Start (ก่อนสุด) · ยังไม่มีทั้งคู่ = ถึงตอนนี้ (วันนี้) / ถึงจบกะ (วันก่อน)
       * (หยุดตามแผนย้ายไป planWindows แล้ว 17 ต.ค.) · ละเอียดระดับชั่วโมง (log เก็บชิ้นแรกรายชั่วโมง)
       * ⚠ เฉพาะที่กรอกจากเว็บ — ใบนำเข้าจากชีตเก่า (src=import) ไม่มีเวลาจบเพราะชีตเก็บแบบอื่น
       *   ลองแล้วทำ COMMU มิ.ย.–ส.ค. เพี้ยนทั้งวัน · สาเหตุอื่น (เครื่องเสีย/รอของ) ไม่ใส่เวลาจบ = ยังไม่รู้ ให้ช่างใส่เอง */
      if (a && !b && e.loss === "NOLOAD" && e.src !== "import") {
        const back = [...(o ? o.fts : []), ...goTs].filter((t) => t > a + 60e3);
        b = back.length ? Math.min(...back) : T1;
      }
      if (!a || !b || b <= a) continue;
      const c = clip([a, b], T0, T1);
      if (c[1] <= c[0]) continue;
      iv.push(c);
      if (e.loss === "PLANSTOP") planIv.push(c);
      const k = LOSS_KEY[e.loss];
      if (k) rec[k] += (c[1] - c[0]) / 60e3;
    }
    /* ช่วงหยุดตามแผนข้ามวัน — นับเฉพาะส่วนที่ใบ Plan Stop อื่นยังไม่คลุม (Production แตะแถวเครื่องหยุดใส่ Plan Stop
     * ระหว่างที่ใบไม่ใส่เวลาจบยังคลุมอยู่ — ทำกันจริง) · ใบที่ซ้อนกันเองยังบวกตรง ๆ แบบชีต Summary (เทียบชีตแล้วตรง ห้ามเปลี่ยน) */
    const planEnt = unionLen(planIv);
    for (const w of win) {
      const c = clip(w, T0, T1);
      if (c[1] > c[0]) { iv.push(c); planIv.push(c); }
    }
    const planU = unionLen(planIv);
    rec.plan += (planU - planEnt) / 60e3;
    const planAll = T1 > T0 && planU >= T1 - T0 - 60e3;   // หยุดตามแผนทั้งวัน (ถึงตอนนี้) -> การ์ดขึ้น "หยุดตามแผน"
    const pcs = o ? o.pcs : 0, good = o ? Math.max(0, o.pcs - o.ng) : 0;
    // ของเสียจากเครื่องสด (A2 = BAD PART) เรื่องเดียวกับแถว Quality ที่คนกรอก ใช้ค่าที่มากกว่า ห้ามบวกกัน · ย้ายเวลาจาก Unknow ไป Non Quality เท่านั้น
    if (o && o.live && sd >= NEW_SINCE) ng = Math.max(ng, o.ng);
    // ช่วงนอก "ชิ้นแรก → ชิ้นสุดท้าย" ที่ไม่มีใครกรอกอะไรไว้ = ไลน์ไม่ได้เดิน (No load)
    let outside;
    if (pcs > 0) {
      const wS = Math.max(T0, o.first || T0);
      let wE = Math.min(T1, o.last || T1);
      if (today && T1 - (o.last || 0) <= TODAY_TAIL) wE = T1;
      outside = [[T0, wS], [wE, T1]];
    } else outside = [[T0, T1]];
    const outLen = outside.reduce((s, [a, b]) => s + Math.max(0, b - a), 0);
    const covered = outside.reduce((s, w) => s + unionLen(iv.map((x) => clip(x, w[0], w[1]))), 0);
    const autoNoload = Math.max(0, outLen - covered) / 60e3;
    const total = (T1 - T0) / 60e3;
    const noload = rec.noload + autoNoload;
    const sched = Math.max(0, total - noload - rec.plan);
    const ctM = ct / 60;
    const nq = ng * ctM, useful = Math.min(sched, good * ctM);
    const unk = Math.max(0, sched - useful - rec.wait - rec.co - rec.bd - nq);
    return {
      d: sd, today, total, noload, plan: rec.plan, sched, wait: rec.wait, co: rec.co, bd: rec.bd, nq,
      unk, unkRec: rec.unkRec, unkOpen: Math.max(0, unk - rec.unkRec), useful, pcs, good, ng, ents: ents.length, planAll,
      over: good * ctM > sched + 1,                    // CT สูงเกินจริง (ชิ้นเยอะกว่าเวลาที่มี) — หน้าเว็บเตือนให้เช็ค CT
      hrs: o ? o.hrs : null,
    };
  }
  const ratio = (s) => ({ oee: s.sched > 0 ? r1((s.useful / s.sched) * 100) : null, teep: s.total > 0 ? r1((s.useful / s.total) * 100) : null });
  const sumOf = (arr) => {
    const s = {}; SUM_KEYS.forEach((k) => { s[k] = 0; });
    arr.forEach((x) => SUM_KEYS.forEach((k) => { s[k] += x[k] || 0; }));
    return s;
  };
  const pack = (s) => { const o = {}; SUM_KEYS.forEach((k) => { o[k] = r1(s[k]); }); return { ...o, ...ratio(s) }; };

  /* วันที่ OEE รวม 5 ไลน์ < LOW_RUN_OEE = ทดลองเครื่อง / รีงาน -> ทุกไลน์ของวันนั้น: เวลาตามแผนทั้งหมดย้ายไปหยุดตามแผน
   * (Plan stop = Total · No load/Schedule/Useful/Loss เป็น 0 · OEE ไม่มี) แต่ชิ้น/ของเสียยังโชว์ (มีข้อมูลให้ดู) · แก้แถวใน rowsOf ตรง ๆ · คืนรายการวันที่โดน
   * ⚠ ไม่ใช้กับวันนี้ (วันยังไม่จบ — เช้า ๆ OEE ยังต่ำเป็นปกติ) · คำนวณสดทุกครั้ง: ข้อมูลเครื่องมาเพิ่มทีหลังจนเกิน 10% = กลับมาเป็นวันปกติเอง
   * ⚠ log เครื่องไม่มาทั้งโรงงาน (ทุกไลน์ 0 ชิ้น) ก็เข้าเงื่อนไขนี้ — การ์ด/แถบสถานะจึงบอกว่าวันไหนโดน ไม่ใช่เงียบ */
  function lowRunDays(days, rowsOf) {
    const hit = [];
    for (const d of days) {
      const rs = Object.values(rowsOf).map((rows) => rows.find((r) => r.d === d)).filter(Boolean);
      if (!rs.length || rs.some((r) => r.today)) continue;
      const sched = rs.reduce((a, r) => a + r.sched, 0), useful = rs.reduce((a, r) => a + r.useful, 0);
      if (!(sched > 0) || (useful / sched) * 100 >= LOW_RUN_OEE) continue;
      hit.push({ d, oee: r1((useful / sched) * 100) });
      rs.forEach((r) => {
        r.plan = r.total;                                   // "วันนั้นต้องเป็น Plan Stop ทั้งหมด" — รวม No load ด้วย
        ["noload", "sched", "useful", "wait", "co", "bd", "nq", "unk", "unkRec", "unkOpen"].forEach((k) => { r[k] = 0; });
        r.over = false; r.lowRun = true; r.planAll = true;
      });
    }
    return hit;
  }

  const _memo = new Map();
  function board(from, to) {
    const ct = ctNow(), over = ctOver();
    const key = [from, to, JSON.stringify(ct)].join("|");
    const hit = _memo.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.v;
    const nowMs = Date.now();
    const codes = LINES.map((l) => l.code);
    const inL = `line IN (${codes.map(() => "?").join(",")})`;
    // Plan Stop ไม่ใส่เวลาจบที่ยังลากมาถึงช่วงนี้ได้ (ย้อน CARRY_DAYS) + Plan Start ทั้งหมดตั้งแต่ตอนนั้น
    const back = addDay(from, -CARRY_DAYS);
    const opens = db.prepare(`SELECT line, day, t_start, t_end, m_start, loss, src FROM line_stop
      WHERE day BETWEEN ? AND ? AND loss='PLANSTOP' AND t_end='' AND src!='import' AND ${inL} ORDER BY t_start`).all(back, to, ...codes);
    const starts = db.prepare(`SELECT line, t_start FROM line_stop WHERE day BETWEEN ? AND ? AND loss='PLANSTART' AND ${inL}`)
      .all(back, to, ...codes).map((r) => ({ line: r.line, t: tsMs(r.t_start) })).filter((s) => s.t);
    // ข้อมูลเครื่องต้องย้อนไปถึงวันที่เริ่มหยุด — ไว้หาว่าไลน์กลับมาผลิตจริงเมื่อไร (runBack)
    const outFrom = opens.reduce((m, e) => (e.day < m ? e.day : m), from);
    const { out, last, notes } = machineOutput(outFrom, to);
    const win = planWindows(opens, starts, out, ct, to);
    const ents = db.prepare(`SELECT line, day, t_start, t_end, m_start, m_end, loss, qty, src FROM line_stop
      WHERE day BETWEEN ? AND ? AND ${inL}`).all(from, to, ...codes);
    const byLD = {};
    ents.forEach((e) => { (byLD[e.line + "|" + e.day] = byLD[e.line + "|" + e.day] || []).push(e); });
    const days = [];
    for (let d = from; d <= to; d = addDay(d, 1)) days.push(d);
    const single = from === to;
    const fmt = (ms) => (ms ? ymdLocal(ms) + " " + new Date(ms).toTimeString().slice(0, 5) : "");
    const rowsOf = {};
    LINES.forEach((L) => {
      const lastData = L.code === "A1" ? last.a1 : last.v7;
      const lw = win[L.code] || [], goTs = starts.filter((s) => s.line === L.code).map((s) => s.t);
      rowsOf[L.code] = days.map((d) => calcDay(L.code, d, out[L.code + "|" + d], byLD[L.code + "|" + d] || [], ctFor(L.code, d, over), nowMs, lastData, lw, goTs)).filter(Boolean);
    });
    const lowDays = lowRunDays(days, rowsOf);
    const lines = LINES.map((L) => {
      const lw = win[L.code] || [];
      const rows = rowsOf[L.code];
      const s = sumOf(rows);
      // ยังหยุดตามแผนอยู่ ณ ท้ายช่วง (ยังไม่มี Plan Start · ยังไม่กลับมาผลิต) -> การ์ดบอก "หยุดตามแผนตั้งแต่ …"
      const endMs = Math.min(nowMs, t0Of(to) + 1440 * 60e3);
      const w = lw.find(([a, b]) => a < endMs && b >= endMs);
      return {
        code: L.code, name: L.name, ct: ctFor(L.code, to, over), ctInfo: ctInfo(L.code, to, over), over: rows.some((r) => r.over),
        sum: pack(s), planAll: rows.length > 0 && rows.every((r) => r.planAll), planSince: w ? fmt(w[0]) : "",
        lowRun: rows.length > 0 && rows.every((r) => r.lowRun || r.planAll) && rows.some((r) => r.lowRun),
        days: rows.map((r) => ({ d: r.d, ...ratio(r), good: r.good, sched: r1(r.sched), useful: r1(r.useful), unkOpen: r1(r.unkOpen), run: r.pcs > 0 || r.sched > 0, plan: r.planAll, low: !!r.lowRun })),
        hrs: single && rows[0] ? rows[0].hrs : null,
      };
    });
    const all = sumOf(lines.map((l) => l.sum));
    const v = {
      ok: true, from, to, today: shiftDayOf(nowMs), shiftHour: SHIFT_H, lines, all: pack(all), ct, ctDefault: CT_DEFAULT, ctProc: PROC_CT, ctSince: NEW_SINCE, lowDays, lowRunOee: LOW_RUN_OEE,
      dataTo: { v7: fmt(last.v7), a1: fmt(last.a1) }, notes,
    };
    _memo.clear();                       // เก็บแค่ช่วงล่าสุดช่วงเดียว — คนส่วนใหญ่ดูช่วงเดียวกัน (วันนี้/เดือนนี้)
    _memo.set(key, { at: Date.now(), v });
    return v;
  }

  app.get("/oee-board", (req, res) => res.sendFile(path.join(__dirname, "public", "oeeboard.html")));

  app.get("/api/oee-board", (req, res) => {
    const today = shiftDayOf(Date.now());
    let from = String(req.query.from || today), to = String(req.query.to || from);
    if (!isDay(from) || !isDay(to) || from > to) return res.status(400).json({ ok: false, error: "ช่วงวันที่ไม่ถูกต้อง" });
    if (to > today) to = today;                          // อนาคตยังไม่มีอะไรให้นับ
    if (from > to) from = to;
    const n = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
    if (n > MAX_DAYS) return res.status(400).json({ ok: false, error: `เลือกได้ไม่เกิน ${MAX_DAYS} วันต่อครั้ง` });
    try {
      const v = board(from, to);
      // Automation 1: สั่งสแกน log ดิบเบื้องหลัง (worker) เฉพาะ 45 วันท้ายช่วง — เสร็จแล้ว broadcast ให้หน้าเว็บถามใหม่เอง
      const a1From = addDay(to, -44) > from ? addDay(to, -44) : from;
      // มี Serial_data ของ FCT แล้ว วันกะ NEW_SINCE ขึ้นไปไม่ต้องสแกน log ข้ามเครือข่าย (เครื่องเซิร์ฟเวอร์ RAM ตึง)
      const a1To = serial.lastTs("FCT") && to >= NEW_SINCE ? addDay(NEW_SINCE, -1) : to;
      let scanning = false;
      try {
        if (a1From <= a1To) {
          auto1.refreshRangeAsync(db, auto1Path(), a1From, a1To).then((did) => { if (did) { _memo.clear(); broadcast(); } }).catch(() => {});
          scanning = auto1.pendingScan(db, a1From, a1To);
        }
      } catch {}
      res.json({ ...v, scanning });
    } catch (e) { res.status(500).json({ ok: false, error: "คำนวณ OEE ไม่ได้: " + (e.message || e) }); }
  });

  /* แก้ CT มาตรฐาน — ผู้ดูแลเท่านั้น (ล็อกอินเป็น admin หรือใส่รหัสแอดมิน) · ค่าว่าง/0 = กลับไปใช้ค่าจากชีต */
  app.post("/api/oee-board/ct", (req, res) => {
    const b = req.body || {}, u = reqUser(req);
    if (!isAdmin(u) && !adminPwOK(b.password)) return res.status(403).json({ ok: false, error: "รหัสแอดมินไม่ถูกต้อง" });
    const ct = b.ct || {};
    const who = (u && (u.displayName || u.username)) || "admin";
    const up = db.prepare(`INSERT OR REPLACE INTO oee_board_ct (line, sec, by_user, at) VALUES (?,?,?,datetime('now','localtime'))`);
    const del = db.prepare("DELETE FROM oee_board_ct WHERE line=?");
    for (const L of LINES) {
      if (!(L.code in ct)) continue;
      const v = +ct[L.code];
      if (!v) { del.run(L.code); continue; }
      if (!(v >= 1 && v <= 600)) return res.status(400).json({ ok: false, error: `CT ของ ${L.name} ต้องอยู่ระหว่าง 1–600 วินาที` });
      up.run(L.code, Math.round(v * 100) / 100, who);
    }
    _memo.clear();
    console.log(`[oee-board] ${who} แก้ CT มาตรฐาน`);
    broadcast();
    res.json({ ok: true, ct: ctNow() });
  });
};
