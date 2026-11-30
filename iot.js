/* ============================================================
   iot.js — บอร์ด ESP32 อ่านไฟทาวเวอร์ (เขียว/เหลือง/แดง) ของเครื่อง แล้วส่งเข้าเว็บ (27 ต.ค. 2026)

   หน้างาน: "ทำให้หน่อยอยากทำ iot ด้วยถ้าคู่กับเว็ปนี้พอได้ไหม"
   เดิมเว็บรู้แค่ "ชิ้นงาน" จาก log เครื่อง (machine_logs.js) — เครื่องหยุด/Alarm เมื่อไรต้องรอคนกรอก Line Stop
   ตอนนี้: บอร์ดหนึ่งตัวต่อเครื่อง อ่านไฟทาวเวอร์ผ่านโมดูล optocoupler (ฝั่ง 24V ไม่แตะบอร์ด) แล้วบอกเว็บเอง
   โปรแกรมบอร์ด = esp32/machine_lamp/ · วิธีต่อสาย = esp32/README.md · รายละเอียด = docs/iot.md

   บอร์ดส่ง  POST /api/iot/report {machine, g, y, r, since, rssi, fw}  หัว x-device-key (กุญแจเดียวกับบอร์ดปุ่มช่าง)
     g/y/r   = ไฟแต่ละดวง 0 ดับ · 1 ติด · 2 กระพริบ
     since   = วินาทีที่ไฟชุดนี้ค้างมาแล้ว (นับในบอร์ด) — เว็บล่ม/WiFi หลุดแล้วกลับมา ก็ยังรู้ว่าเริ่มเมื่อไร
     ส่งตอนไฟเปลี่ยน (นิ่ง 3 วิ) + ทุก 30 วิ = สัญญาณว่ายังอยู่ · เงียบเกิน LOST_MS = "ขาดการติดต่อ"
   สถานะคิดที่ server (stateOf) ไม่ใช่ในบอร์ด — เปลี่ยนกติกาสีไม่ต้องลงโปรแกรมบอร์ดใหม่ (เก็บไฟดิบไว้ใน lamps ด้วย)

   เก็บ db/iot.db (ไฟล์แยกจาก data.db แบบ audit.db) — แถวเฉพาะตอนสถานะเปลี่ยน ไม่เก็บทุก 30 วิ
   SSE ส่ง type "iot" ไม่ใช่ "update" — ไฟเปลี่ยนทีไรทุกหน้าของเว็บจะโหลดใหม่หมดถ้าใช้ "update"
   ============================================================ */
const fs = require("fs");
const path = require("path");

const LOST_MS = 90e3;            // บอร์ดส่งทุก 30 วิ — เงียบ 3 รอบ = ขาดการติดต่อ
const SHIFT_H = 7;               // วันของกะ 07:00 → 06:59 (เหมือน machine_logs.js / OEE)
const MAX_SINCE = 7 * 86400;     // บอร์ดบอกย้อนได้ไม่เกิน 7 วัน (กันค่าเพี้ยน)
const STATES = {
  run: "เดินเครื่อง", idle: "รอ / เตือน", alarm: "Alarm", off: "ไฟดับ", lost: "ขาดการติดต่อ",
};

/* ไฟ → สถานะ: แดง (ติด/กระพริบ) ชนะทุกอย่าง · เขียว = เดิน · เหลืองอย่างเดียว = รอ/เตือน · ไม่มีไฟเลย = ไฟดับ (ปิดเครื่อง)
 * ⚠ เครื่องบางรุ่นใช้สีไม่เหมือนกัน — แก้ที่นี่ที่เดียว ข้อมูลเก่าคิดใหม่ได้จาก lamps */
function stateOf(g, y, r) {
  if (r) return "alarm";
  if (g) return "run";
  if (y) return "idle";
  return "off";
}

const pad = (n) => String(n).padStart(2, "0");
const fmt = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const parse = (s) => new Date(String(s).replace(" ", "T")).getTime();
const shiftDay = (ms) => fmt(ms - SHIFT_H * 3600e3).slice(0, 10);

module.exports = function registerIot(app, deps) {
  const { DB_DIR, broadcastNow, deviceKey, machineInfo, zoneName } = deps;

  let db = null;
  try {
    const { DatabaseSync } = require("node:sqlite");
    fs.mkdirSync(DB_DIR, { recursive: true });
    db = new DatabaseSync(path.join(DB_DIR, "iot.db"));
    db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;");
    db.exec(`
      CREATE TABLE IF NOT EXISTS iot_event (
        id INTEGER PRIMARY KEY, machine TEXT NOT NULL, ts TEXT NOT NULL, state TEXT NOT NULL, lamps TEXT DEFAULT '');
      CREATE INDEX IF NOT EXISTS iot_m_ts ON iot_event(machine, ts);`);
  } catch (e) {
    console.log("[iot] เปิด db/iot.db ไม่ได้ — ปิดส่วน IoT:", e.message);
    db = null;
  }

  /* สถานะล่าสุดของแต่ละเครื่อง (แถวท้ายสุดใน DB) + บอร์ดติดต่อมาล่าสุดเมื่อไร (ในหน่วยความจำ) */
  const last = {}, seen = {};
  const bootMs = Date.now();
  const lastOf = (code) => db.prepare("SELECT id, ts, state, lamps FROM iot_event WHERE machine = ? ORDER BY ts DESC, id DESC LIMIT 1").get(code) || null;
  if (db) {
    for (const r of db.prepare("SELECT DISTINCT machine FROM iot_event").all()) {
      last[r.machine] = lastOf(r.machine);
      // เพิ่งเปิด server — ให้เวลาบอร์ดส่งมาก่อน LOST_MS ถึงจะนับว่าขาด
      if (last[r.machine] && last[r.machine].state !== "lost") seen[r.machine] = { at: bootMs, boot: true };
    }
  }
  const insert = (code, ms, state, lamps) => {
    const ts = fmt(ms);
    const info = db.prepare("INSERT INTO iot_event (machine, ts, state, lamps) VALUES (?,?,?,?)").run(code, ts, state, lamps || "");
    last[code] = { id: Number(info.lastInsertRowid), ts, state, lamps: lamps || "" };
  };

  // รวบหลายเครื่องที่เปลี่ยนพร้อมกันเป็นสัญญาณเดียว (payload ไม่มีข้อมูล — หน้า /iot ไปถามเอง)
  let pingT = null;
  const ping = () => { if (!pingT) pingT = setTimeout(() => { pingT = null; broadcastNow("iot"); }, 1000); };

  const devOk = (req) => {
    const k = String((deviceKey && deviceKey()) || ""), got = String(req.get("x-device-key") || "");
    return !!k && got.length === k.length && require("crypto").timingSafeEqual(Buffer.from(got), Buffer.from(k));
  };
  const lamp = (v) => ([0, 1, 2].includes(+v) ? +v : 0);

  app.post("/api/iot/report", (req, res) => {
    if (!devOk(req)) return res.status(401).json({ error: "กุญแจบอร์ดไม่ถูกต้อง" });
    if (!db) return res.status(503).json({ error: "IoT ปิดอยู่ — เซิร์ฟเวอร์เปิดไฟล์ db/iot.db ไม่ได้" });
    const b = req.body || {};
    const code = String(b.machine || "").trim();
    const m = machineInfo(code);
    if (!m) return res.status(400).json({ error: `ไม่รู้จักรหัสเครื่อง "${code.slice(0, 30)}" — แก้ MACHINE_CODE ในโปรแกรมบอร์ด` });
    const g = lamp(b.g), y = lamp(b.y), r = lamp(b.r);
    const state = stateOf(g, y, r), lamps = `${g}${y}${r}`;
    const now = Date.now();
    const since = Math.max(0, Math.min(Number(b.since) || 0, MAX_SINCE));
    const t0 = now - since * 1000;
    seen[code] = { at: now, rssi: Number.isFinite(+b.rssi) ? +b.rssi : null, fw: String(b.fw || "").slice(0, 20), ip: String(req.ip || "").replace(/^::ffff:/, "") };
    let L = last[code] || null, changed = false;
    // ขาดการติดต่อไป แต่ไฟชุดนี้ค้างมาตั้งแต่ก่อนขาด = ช่วงที่ขาดคือสถานะนี้ทั้งช่วง → ลบแถว "ขาดการติดต่อ" ทิ้ง
    if (L && L.state === "lost" && t0 <= parse(L.ts)) {
      db.prepare("DELETE FROM iot_event WHERE id = ?").run(L.id);
      L = last[code] = lastOf(code);
      if (!L) delete last[code];
      changed = true;
    }
    if (!L || L.state !== state) {
      const at = Math.min(now, Math.max(t0, L ? parse(L.ts) + 1000 : 0));
      insert(code, at, state, lamps);
      changed = true;
    }
    if (changed) ping();
    res.json({ ok: true, machine: code, state, label: STATES[state] });
  });

  // บอร์ดเงียบเกิน LOST_MS = ขาดการติดต่อ (นับตั้งแต่ครั้งสุดท้ายที่ติดต่อมา)
  if (db) {
    setInterval(() => {
      const now = Date.now();
      for (const code of Object.keys(seen)) {
        const L = last[code];
        if (!L || L.state === "lost" || now - seen[code].at <= LOST_MS) continue;
        try { insert(code, Math.max(seen[code].at, parse(L.ts) + 1000), "lost", ""); ping(); }
        catch (e) { console.log("[iot] บันทึกขาดการติดต่อไม่ได้:", e.message); }
      }
    }, 15e3).unref();
  }

  /* ช่วงสถานะของวันกะ day (07:00 → 07:00 วันถัดไป) ตัดที่ตอนนี้ — [วินาทีเริ่ม, วินาทีจบ, สถานะ] นับจาก 07:00
   * ก่อนแถวแรกของบอร์ด = ไม่มีข้อมูล (ไม่นับเวลา) */
  function dayOf(code, day, now) {
    const start = new Date(`${day}T${pad(SHIFT_H)}:00:00`).getTime(), end = start + 86400e3, cap = Math.min(end, now);
    const segs = [], dur = { run: 0, idle: 0, alarm: 0, off: 0, lost: 0 };
    if (cap <= start) return { segs, dur };
    const prev = db.prepare("SELECT ts, state FROM iot_event WHERE machine = ? AND ts < ? ORDER BY ts DESC, id DESC LIMIT 1").get(code, fmt(start));
    const rows = db.prepare("SELECT ts, state FROM iot_event WHERE machine = ? AND ts >= ? AND ts < ? ORDER BY ts, id").all(code, fmt(start), fmt(cap));
    let cur = prev ? { st: prev.state, at: start } : null;
    const close = (to) => {
      if (!cur || to <= cur.at) return;
      const a = Math.round((cur.at - start) / 1000), z = Math.round((to - start) / 1000);
      const p = segs[segs.length - 1];
      if (p && p[2] === cur.st && p[1] === a) p[1] = z; else segs.push([a, z, cur.st]);
      dur[cur.st] = (dur[cur.st] || 0) + (z - a);
    };
    for (const r of rows) { const t = parse(r.ts); close(t); cur = { st: r.state, at: t }; }
    close(cap);
    return { segs, dur };
  }

  app.get("/iot", (req, res) => res.sendFile(path.join(__dirname, "public", "iot.html")));

  // ดูอย่างเดียว ไม่ต้องล็อกอิน (แบบหน้า OEE) — ?zone= พื้นที่ · ?day= วันของกะ (ว่าง = วันนี้)
  app.get("/api/iot", (req, res) => {
    if (!db) return res.json({ off: true, zones: [], machines: [], states: STATES });
    const now = Date.now(), today = shiftDay(now);
    let day = String(req.query.day || "");
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || day > today) day = today;
    const all = Object.keys(last).map((code) => ({ code, m: machineInfo(code) })).filter((x) => x.m && !x.m.hidden);
    const zones = [...new Set(all.map((x) => x.m.zone))].map((z) => ({ code: z, name: zoneName(z), n: all.filter((x) => x.m.zone === z).length }));
    let zone = String(req.query.zone || "");
    if (!zones.some((z) => z.code === zone)) zone = (zones[0] || {}).code || "";
    const machines = all.filter((x) => x.m.zone === zone).sort((a, b) => a.m.order - b.m.order).map(({ code, m }) => {
      const L = last[code], s = seen[code] || {};
      const online = L.state !== "lost" && !!s.at && !s.boot && now - s.at <= LOST_MS;
      return {
        code, name: m.name, state: L.state, label: STATES[L.state] || L.state, lamps: L.lamps, since: L.ts,
        online, seenAt: s.at && !s.boot ? fmt(s.at) : "", rssi: s.rssi == null ? null : s.rssi, fw: s.fw || "",
        ...dayOf(code, day, now),
      };
    });
    res.json({ now: fmt(now), today, day, zone, zoneName: zone ? zoneName(zone) : "", zones, machines, states: STATES, lostSec: LOST_MS / 1000 });
  });

  /* สถานะไฟของเครื่อง เฉพาะตอนบอร์ดยังติดต่ออยู่ (หน้า /monitor ใช้ก่อน log เครื่อง) — ไม่มีบอร์ด/ขาดการติดต่อ = null */
  const live = (code) => {
    const L = last[code], s = seen[code] || {};
    return L && L.state !== "lost" && s.at && !s.boot && Date.now() - s.at <= LOST_MS ? L.state : null;
  };
  return { stateOf, live };
};
