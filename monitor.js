// ============ Monitor ผังไลน์ AUTOMATION LINE 1 — หน้า /monitor (2 พ.ย. 2026) ============
// หน้างาน: "อยากได้แบบ Monitor เพิ่มใน ZONE AUTOMATION LINE 1 ... จะได้ดูเหมือนว่าใครทำอะไร"
// ดูอย่างเดียว ไม่เขียนข้อมูลอะไรลง DB — รวมสถานะรายเครื่องให้หน้าเว็บถามครั้งเดียว ดู docs/monitor.md
//   - Daily/PM ของกะนี้ · เวลาชิ้นล่าสุดจาก log เครื่อง · ไฟทาวเวอร์ IoT · Line Stop ของวันกะนี้
//   - ใครกำลังเปิดใบ Daily/PM เครื่องไหนอยู่ = เก็บในหน่วยความจำ (working) หน้า Daily ส่งมาเองทุก 45 วิ
// Setup กับ OEE หน้าเว็บถาม /api/setup/* กับ /api/oee-board ตรง ๆ ไม่คำนวณซ้ำที่นี่
const path = require("path");
const serial = require("./serial_data.js");

const ZONE = "AUTOMATION";
const SHIFT_H = 7;                     // วันของกะตัด 07:00 — ตรงกับ machine_logs.js / line_stop.js
const RUN_WINDOW = 20 * 60e3;          // ไม่มีชิ้นเกินนี้ = ถือว่าหยุด (log ดูดทุก 10 นาที + รอบเครื่อง)
/* log เดิมของ Automation 1 (ICT/FCT) เข้ามาย้อนหลัง ไม่ใช่สด (หน้างาน 2 พ.ย. 2026: "LOG พวกนั้นจะมาตอน 7 โมง ... จะเป็นของเมื่อวาน")
 * เวลาเข้าไม่แน่นอน ใช้ตัดสินเดิน/หยุดไม่ได้ -> 3 พ.ย. 2026 ใช้ Serial_data ของ ICT/FCT แทน (เขียนสด)
 * ตัวนี้เหลือไว้กรณีเข้าไฟล์ Serial_data ไม่ได้: run = null (ไม่รู้) ดีกว่าจางทั้งไลน์ทั้งที่เดินอยู่ */
const NO_LIVE_LOG = new Set(["A1"]);
// เครื่องที่นับสดจาก Serial_data (serial_data.js) · ขวา = ชื่อใน Machine.db ของ AUTOMATION 2
const SERIAL_OF = {
  EOL3: "EOL03", EOL4: "EOL04", COMMU: "COMMU", ICT: "ICT", FCT: "FCT",
  LOADCAR: "LOAD CARRIER", DUSTRM: "CLEANING", PRINTLBL: "LABEL", PRESSFIT: "PRESS FIT", HEATSTAKE: "HEAT STAKING",
  ASSYCOV: "CLOSE HOUSING", DISPENSE: "DISPENSING SEALANT", UVCURE: "UV CURING", AOIUV: "AOI SEALANT", LEAKAGE: "TIGHTNESS TEST",
};
// ไม่มีข้อมูลสดของตัวเอง ใช้ของเครื่องข้าง ๆ: RUN-IN ไลน์เดียวกับ COMMU · OK/NG SEPARATE ต่อจาก TIGHTNESS TEST ทันที
// CONVEYOR FLIP MILLING UNLOAD ไม่มีไฟล์ของตัวเอง งานไหลต่อจาก FCT ใช้จังหวะของ FCT
const BORROW = { RUNIN: "COMMU", OKNGSEP: "LEAKAGE", FLIPICT: "FCT", FLIP: "FCT", MILLING: "FCT", UNLOAD: "FCT" };
const SERIAL_WINDOW = 5 * 60e3;        // ข้อมูลสด: EOL รอบละ ~35 วิ AUTOMATION 2 ~20 วิ FCT ~65 วิ ไม่มีชิ้นเกินนี้ = หยุดจริง
const SERIAL_WINDOW_OF = { ICT: 15 * 60e3 };   // ICT เทสทีละ 18 ชิ้น รอบปกติ ~7 นาที ใช้ 5 นาทีจะจางสลับเดินตลอด
const SERIAL_STALE = 10 * 60e3;        // log เก่าใหม่กว่า Serial_data เกินนี้ = โปรแกรมที่เขียนไฟล์หยุดไป ถอยไปใช้ log
const STOP_GRACE = 3 * 60e3;           // มีชิ้นออกหลังเวลาเริ่มหยุดเกินนี้ = ใบนั้นลืมใส่เวลาจบ เครื่องเดินแล้ว
const WORK_TTL = 100e3;                // หน้า Daily เงียบเกินนี้ = ปิดใบ/เน็ตหลุดไปแล้ว
const AUTO1_EVERY = 3 * 60e3;          // สั่งสแกน log Automation 1 ไม่ถี่กว่านี้ (worker อ่านข้ามเครือข่าย) · มี Serial_data ของ FCT แล้วไม่สแกน
const ACTIVE_LOSS = new Set(["BREAKDOWN", "UNKNOWN", "WAITMAT", "CHANGEOVER", "NOLOAD", "PLANSTOP"]);

// รหัสเครื่องในเว็บ -> สถานีใน log (ไม่มีในนี้ = ไม่มี log ของตัวเอง ใช้ของทั้งไลน์)
const STATION = {
  LOADCAR: "LOAD_CARRIER", DUSTRM: "DUST_REMOVAL", PRESSFIT: "PRESS_FIT", HEATSTAKE: "HEAT_STAKING", ASSYCOV: "CLOSE_HOUSING",
  DISPENSE: "DISPENSING", UVCURE: "UV", AOIUV: "AOI", LEAKAGE: "LEAKAGE_TEST", OKNGSEP: "SEPARATE",
  EOL3: "EOL|EOL03", EOL4: "EOL|EOL04", COMMU: "COMMU", ICT: "ICT", FCT: "FCT",
};
const LINE_OF = (m) => ({ EOL3: "EOL3", EOL4: "EOL4", COMMU: "COMMU", RUNIN: "COMMU" }[m.code] || (m.group === "AUTOMATION 1" ? "A1" : "A2"));

const pad = (n) => String(n).padStart(2, "0");
const ms = (ts) => { const t = new Date(String(ts || "").replace(" ", "T")).getTime(); return isNaN(t) ? 0 : t; };
const localTs = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const shiftInfo = (now) => {
  const h = now.getHours();
  const day = localTs(new Date(now.getTime() - SHIFT_H * 3600e3)).slice(0, 10);
  return { key: h >= SHIFT_H && h < 19 ? "A" : "C", day };
};

module.exports = function registerMonitor(app, deps) {
  const { db, mlogs, auto1, auto1Path, broadcast, broadcastNow, reqUser, signName, canEdit, machines, records, pmRecords, pmCountedDefs, pmNothingDone, hasNG, iot } = deps;

  serial.start(() => broadcastNow("monitor"));
  const working = new Map();           // username -> { machine, kind, name, zone, since, at }
  // 25 พ.ย. 2026: เก็บทุกพื้นที่ (หน้ารวม /hub บอกว่าใครกำลังเช็คเครื่องไหน) — หน้า Monitor ยังเอาเฉพาะ AUTOMATION (liveWork)
  const liveAll = () => { const t = Date.now(); return [...working.values()].filter((w) => t - w.at <= WORK_TTL); };
  const liveWork = () => liveAll().filter((w) => w.zone === ZONE);
  // หมดอายุเงียบ ๆ (ปิดแท็บ/แบตหมด) ก็ต้องเดินกลับ — บอกหน้า Monitor ให้ถามใหม่
  setInterval(() => {
    let gone = false;
    const t = Date.now();
    working.forEach((w, k) => { if (t - w.at > WORK_TTL) { working.delete(k); gone = true; } });
    if (gone) broadcastNow("monitor");
  }, 20e3).unref();

  let auto1At = 0;
  function refreshAuto1(day) {
    if (Date.now() - auto1At < AUTO1_EVERY) return;
    auto1At = Date.now();
    try { auto1.refreshAsync(db, auto1Path(), day).then((did) => { if (did) broadcast(); }).catch(() => {}); } catch {}
  }

  function auto1Last() {
    const out = {};
    try {
      const rows = db.prepare("SELECT day, hour, station, last_ts FROM auto1_hourly WHERE day >= ? ORDER BY day DESC, hour DESC")
        .all(localTs(new Date(Date.now() - 2 * 864e5)).slice(0, 10).replace(/-/g, ""));
      rows.forEach((r) => {
        if (out[r.station]) return;
        const d = String(r.day);
        out[r.station] = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)} ${String(r.last_ts || pad(r.hour) + ":00:00").slice(0, 8)}`;
      });
    } catch {}
    return out;
  }

  function pmState(code, y, mo) {
    const defs = pmCountedDefs(code, mo);
    if (!defs.length) return { due: false };
    const r = pmRecords().find((x) => x.machine === code && x.year === y && x.month === mo);
    if (!r || pmNothingDone(r)) return { due: true, state: "todo", done: 0, total: defs.length };
    const byNo = new Map((r.items || []).map((i) => [String(i.no), i]));
    const handled = (d) => {
      const i = byNo.get(String(d.no));
      return !!i && !!(i.done || i.skip || i.ydone || (Array.isArray(i.weeks) && i.weeks.some(Boolean))
        || (Array.isArray(i.subs) && i.subs.some((x) => x && (x.done || x.skip))));
    };
    const done = defs.filter(handled).length;
    return {
      due: true, state: done >= defs.length ? "done" : "part", done, total: defs.length,
      by: r.updated_by || r.created_by || r.operator || "", at: r.updated_at || r.created_at || "", approved: r.approved_by || "",
    };
  }

  /* ใบ Line Stop ของวันกะนี้ — ช่องเวลาจบว่างไม่ได้แปลว่ายังหยุด: Production ลืมใส่บ่อย (เจอจริงวันเดียวหลายใบ)
   * ถือว่า "ยังหยุดอยู่" ต่อเมื่อเป็นใบล่าสุดของเครื่อง/ไลน์นั้น และเครื่องยังไม่มีชิ้นออกหลังเวลาเริ่มหยุด */
  function stopsOf(day, mcs, lastOfMachine, lastOfLine) {
    let rows = [];
    try {
      rows = db.prepare(`SELECT id, line, t_start, t_end, m_start, m_end, loss, issue, m_station, by_name FROM line_stop
        WHERE day = ? AND line IN ('A1','A2','EOL3','EOL4','COMMU') AND loss NOT IN ('PLANSTART','QUALITY') ORDER BY t_start DESC`).all(day);
    } catch { return []; }
    const norm = (s) => String(s || "").trim().toUpperCase();
    const seen = new Set();
    return rows.map((r) => {
      const start = r.m_start || r.t_start, end = r.m_end || r.t_end;
      const st = norm(r.m_station);
      const hit = st ? mcs.find((m) => norm(m.name) === st || m.code === st || norm(STATION[m.code]).split("|")[0] === st && LINE_OF(m) === r.line) : null;
      const machine = hit ? hit.code : "*";
      const k = r.line + "|" + machine;
      const newest = !seen.has(k);
      seen.add(k);
      const last = (hit && lastOfMachine(hit.code)) || lastOfLine(r.line);
      const active = !end && newest && ACTIVE_LOSS.has(r.loss) && !(ms(last) > ms(start) + STOP_GRACE);
      return { id: r.id, line: r.line, machine, station: r.m_station || "", start, end: end || "", loss: r.loss, issue: r.issue || "", by: r.by_name || "", active };
    });
  }

  /* ชื่อ Production รายไลน์ = คนล่าสุดที่กรอก Line Stop ในกะนี้ (4 พ.ย. 2026 หน้างาน: "ตั้งชื่อให้ PRODUCTION ด้วยตามที่กรอกใน LINE STOP")
   * เฉพาะแถวที่คนกรอก (src='web') ไม่เอาแถวนำเข้า/Change Over อัตโนมัติ · ใช้เวลาที่กรอก (at) กะใหม่จะได้ไม่ขึ้นชื่อคนกะก่อน */
  function prodNames(shift) {
    const out = {};
    try {
      db.prepare(`SELECT line, by_name FROM line_stop WHERE day = ? AND src = 'web' AND by_name != '' AND at >= ?
        AND line IN ('A1','A2','EOL3','EOL4','COMMU') ORDER BY at, id`).all(shift.day, `${shift.day} ${shift.key === "A" ? "07" : "19"}:00:00`)
        .forEach((r) => { out[r.line] = r.by_name; if (r.line === "A1" || r.line === "A2") out.AUTO = r.by_name; });   // Production ฝั่ง Automation ดูทั้ง 1 และ 2 คนเดียว = คนล่าสุดของสองไลน์
    } catch { /* ไม่มีชื่อ = ไม่มีป้าย เครื่องอื่นบนหน้ายังต้องขึ้น */ }
    return out;
  }

  /* /monitor?zone=<พื้นที่อื่น> (28 พ.ย. 2026 หน้างาน: "เพิ่ม MONITOR กับทุก ZONE") = หน้า hub.html โหมดพื้นที่เดียว
   * (Line Stop · Setup · Fixture ที่ใช้อยู่ · ใครทำอะไร — hub.js อ่าน ?zone= เอง) · ไม่มี zone / AUTOMATION = ผังไลน์เดิม */
  app.get("/monitor", (req, res) => {
    const z = String((req.query || {}).zone || "").toUpperCase();
    res.sendFile(path.join(__dirname, "public", z && z !== "AUTOMATION" ? "hub.html" : "monitor.html"));
  });

  app.get("/api/monitor", (req, res) => {
    try {
      const now = new Date(), shift = shiftInfo(now), t = now.getTime();
      if (!serial.lastTs("FCT")) refreshAuto1(shift.day);
      const mcs = machines().filter((m) => m.zone === ZONE && !m.hidden);

      const logs = {};
      try { (mlogs.stationLastAll() || []).forEach((r) => { logs[r.machine ? `${r.station}|${r.machine}` : r.station] = r.ts; }); } catch {}
      // COMMU มี 4 slot — เอาตัวล่าสุด
      Object.keys(logs).filter((k) => k.startsWith("COMMU|")).forEach((k) => { if (!logs.COMMU || logs[k] > logs.COMMU) logs.COMMU = logs[k]; });
      Object.assign(logs, auto1Last());
      const sd = serial.get();
      const sdOf = (code) => { const k = SERIAL_OF[code]; return k ? sd[k] || (sd.MACHINE && sd.MACHINE[k]) || null : null; };
      // ชิ้นล่าสุดของเครื่อง: Serial_data ก่อน (live) · ไม่มี/โปรแกรมเขียนไฟล์หยุดไป = log เดิม
      const stationNow = (code) => {
        const via = BORROW[code] && stationNow(BORROW[code]);
        if (via && via.live) return { ...via, own: false };
        const s = sdOf(code), log = logs[STATION[code]] || "";
        if (s && s.last && !(ms(log) > ms(s.last) + SERIAL_STALE)) return { last: s.last, live: true, own: true };
        return { last: log || (s && s.last) || "", live: false, own: true };
      };
      const lastOfMachine = (code) => { const n = stationNow(code); return n.own ? n.last : ""; };
      const lineLast = {};
      mcs.forEach((m) => {
        const L = LINE_OF(m), v = lastOfMachine(m.code);
        if (v && (!lineLast[L] || v > lineLast[L])) lineLast[L] = v;
      });
      const lastOfLine = (L) => lineLast[L] || "";

      const y = +shift.day.slice(0, 4), mo = +shift.day.slice(5, 7);
      const daily = new Map();
      records().forEach((r) => { if (r.date === shift.day) daily.set(r.machine, r); });

      const out = mcs.map((m) => {
        const r = daily.get(m.code), L = LINE_OF(m);
        const nowSt = stationNow(m.code), own = nowSt.own ? nowSt.last : "", last = nowSt.last || lastOfLine(L), live = nowSt.live;
        let lamp = null;
        try { lamp = iot && iot.live ? iot.live(m.code) : null; } catch {}
        const run = lamp ? lamp === "run" : !live && NO_LIVE_LOG.has(L) ? null : !!last && t - ms(last) <= (live ? SERIAL_WINDOW_OF[m.code] || SERIAL_WINDOW : RUN_WINDOW);
        const cnt = sdOf(m.code);
        return {
          code: m.code, name: m.name, line: L, last, ownLog: !!own, lamp, run, live: !!live,
          count: cnt ? { shift: cnt.shift, day: cnt.day } : null,
          daily: r ? { done: true, by: r.operator || r.created_by || "", at: r.created_at || "", ng: hasNG(r), approved: r.approved_by || "" } : { done: false },
          pm: pmState(m.code, y, mo),
        };
      });

      res.json({
        ok: true, now: now.toISOString(), shift, machines: out, lineLast, a2Bad: serial.finalNow("MACHINE"),
        stops: stopsOf(shift.day, mcs, lastOfMachine, lastOfLine),
        prodNames: prodNames(shift),
        working: liveWork().map((w) => ({ machine: w.machine, kind: w.kind, name: w.name, since: w.since })),
        logs: { lastScan: (mlogs.status() || {}).lastOk || "" },
      });
    } catch (e) { res.status(500).json({ ok: false, error: "อ่านสถานะไม่ได้: " + (e.message || e) }); }
  });

  /* หน้า Daily/PM บอกว่ากำลังทำใบเครื่องไหนอยู่ (ส่งซ้ำทุก 45 วิ · machine ว่าง = ปิดใบแล้ว)
   * เก็บในหน่วยความจำอย่างเดียว ไม่ลงประวัติการใช้งาน (skip ใน audit.js) · ใบของพื้นที่อื่นไม่สน */
  app.post("/api/monitor/working", (req, res) => {
    const u = reqUser(req);
    if (!canEdit(u)) return res.json({ ok: false });
    const b = req.body || {}, code = String(b.machine || ""), kind = b.kind === "pm" ? "pm" : b.kind === "night" ? "night" : "daily";
    const prev = working.get(u.username);
    const m = code ? machines().find((x) => x.code === code && !x.hidden) : null;
    if (!m) {
      if (prev) { working.delete(u.username); broadcastNow("monitor"); }
      return res.json({ ok: true });
    }
    const same = prev && prev.machine === code && prev.kind === kind;
    working.set(u.username, { machine: code, kind, name: signName(u), zone: m.zone, since: same ? prev.since : new Date().toISOString(), at: Date.now() });
    if (!same) broadcastNow("monitor");
    res.json({ ok: true });
  });
  return { workAll: liveAll };   // หน้ารวม /hub (hub_board.js)
};
