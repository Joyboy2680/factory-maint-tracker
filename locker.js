/* ============================================================
   locker.js — ตู้อะไหล่ล็อกไฟฟ้า (กลอนโซลินอยด์) ของ AUTOMATION (29 ต.ค. 2026)

   หน้างาน: "ESP 32 อีกตัว+หน้าจอที่สามารถกดได้ ... เลือกว่าจะเอา Spare Part อันไหน แล้ว servo ตู้นั้นก็เปิดออก
            แล้วก็ลด เพิ่ม Spare part ตามจำนวนที่เลือก มีตู้อยู่ 33 ตู้" → ตู้เหล็กบานเปิด อยู่จุดเดียวกัน ไม่มีบัตร RFID
            → "ให้ทำเก็บไว้ก่อนค่อยเอาลงเว็ป"
            → 17 พ.ย. 2026 "ขอตู้ลดจำนวนตัวล็อคเหลือ 32" = 32 ตู้ (ชิปกลอน 2 + ชิปประตู 2 + รีเลย์ 16 ช่อง 2 แผง พอดี)
   ⇒ ทำครบแต่ **ปิดไว้** (cfg.enabled = false) — ปิดอยู่ = หน้าเว็บไม่มีอะไรเรื่องตู้โผล่เลย ยกเว้นเมนูของผู้ดูแล
     เปิดใช้ = ผู้ดูแล → หน้า Spare → 🗄️ ตู้อะไหล่ → ติ๊กเปิดระบบ (ไม่ต้องแก้ไฟล์/รีสตาร์ท)

   ใช้แทน servo: กลอนโซลินอยด์ 12V จ่ายไฟสั้น ๆ = ปลดกลอน · ปิดประตูแล้วล็อกเองด้วยสปริง
   จอ = แท็บเล็ตเปิดหน้า /spare?zone=AUTOMATION&kiosk=1 (ใช้หน้าเบิกเดิม) · บอร์ด ESP32 คุมกลอนอย่างเดียว
   โปรแกรมบอร์ด = esp32/spare_locker/ · ต่อสาย = esp32/README.md · รายละเอียด = docs/spare-locker.md

   บอร์ดถามเข้ามาเองทุก 1 วิ (บอร์ดไม่เปิดพอร์ตรับคำสั่ง — เครื่องอื่นในวงแลนสั่งเปิดตู้ตรง ๆ ไม่ได้)
     POST /api/locker/sync {doors:"0010…", done:[id…], fw, rssi, err, count}  หัว x-device-key (กุญแจเดียวกับบอร์ดปุ่มช่าง)
       doors = ประตูตู้ที่ 1..N  "0" ปิด · "1" เปิด · "?" ไม่มีเซ็นเซอร์
     ← {ok, pulse, count, beep, open:[[id, ตู้], …]}
   คำสั่งเปิดที่บอร์ดไม่มารับภายใน CMD_TTL_MS = ทิ้ง (ไม่สำเร็จ) — ห้ามให้ตู้เด้งเปิดทีหลังตอนคนเดินไปแล้ว

   ใครเปิดได้: เบิก/เติม/รับของเข้า (สมาชิกขึ้นไปของพื้นที่) เปิดตู้ของอะไหล่ตัวนั้นพร้อมกันผ่าน spare.js
              ปุ่ม "เปิดตู้" ตรง ๆ (ไม่ผูกกับการเบิก) = หัวหน้าของพื้นที่ / ผู้ดูแล
   ทุกคำขอจดลงประวัติการใช้งาน (audit.js) · คำสั่งล่าสุด 100 รายการเก็บใน data.db ตาราง locker_kv ด้วย
   SSE ส่ง type "locker" ไม่ใช่ "update" — ประตูเปิด/ปิดทีไรทุกหน้าของทุกคนจะโหลดใหม่หมดถ้าใช้ "update"
   ============================================================ */
const ZONE = "AUTOMATION";
const MAX_CAB = 64;              // MCP23017 ได้ 8 ตัว (0x20-0x27) = กลอน 4 ตัว × 16 + เซ็นเซอร์ 4 ตัว × 16
const DEF_COUNT = 32;           // 17 พ.ย. 2026 ลดจาก 33 · ค่าที่ผู้ดูแลตั้งในหน้า 🗄️ ตู้อะไหล่ (locker_kv cfg) ทับค่านี้
const ONLINE_MS = 5000;          // บอร์ดถามทุก 1 วิ — เงียบ 5 วิ = ออฟไลน์
const CMD_TTL_MS = 10000;        // คำสั่งเปิดที่ค้างเกินนี้ = ไม่สำเร็จ (บอร์ดจะไม่ได้รับอีกแล้ว)
const PULSE_MS = 800;            // จ่ายไฟกลอนกี่ ms (บอร์ดตัดที่ 3000 เองอีกชั้น — จ่ายค้างกลอนไหม้)
const OPEN_WARN_S = 60;          // ประตูเปิดค้างเกินนี้ = เตือน + buzzer ที่ตู้
const LOG_MAX = 100;

const ST_LABEL = { wait: "รอบอร์ดรับคำสั่ง", sent: "ส่งให้บอร์ดแล้ว", done: "เปิดแล้ว", fail: "ไม่สำเร็จ" };

module.exports = function registerLocker(app, deps) {
  const { db, USE_SQLITE, reqUser, isAdmin, canEditZone, broadcastNow, deviceKey } = deps;
  const userName = (u) => (u && (u.displayName || u.username)) || "";

  /* ---------- ค่าตั้ง + บันทึกคำสั่ง (data.db ตาราง locker_kv แยกจาก kv ของ store) ---------- */
  let cfg = { enabled: false, count: DEF_COUNT, zone: ZONE };
  let cmds = [];                 // ใหม่สุดก่อน {id, n, by, why, at, st, sentAt, doneAt, err}
  const kvGet = (k) => { try { const r = db.prepare("SELECT v FROM locker_kv WHERE k = ?").get(k); return r ? JSON.parse(r.v) : null; } catch { return null; } };
  const kvSet = (k, v) => { if (USE_SQLITE) db.prepare("INSERT OR REPLACE INTO locker_kv(k, v) VALUES(?, ?)").run(k, JSON.stringify(v)); };
  if (USE_SQLITE) {
    try {
      db.exec("CREATE TABLE IF NOT EXISTS locker_kv (k TEXT PRIMARY KEY, v TEXT);");
      Object.assign(cfg, kvGet("cfg") || {});
      cmds = (kvGet("log") || []).map((c) => (c.st === "wait" || c.st === "sent")
        ? Object.assign(c, { st: "fail", err: "เซิร์ฟเวอร์รีสตาร์ทระหว่างรอ" }) : c);
    } catch (e) { console.log("[locker] เปิดตาราง locker_kv ไม่ได้:", e.message); }
  }
  cfg.count = Math.min(MAX_CAB, Math.max(1, parseInt(cfg.count, 10) || DEF_COUNT));
  const saveLog = () => { try { kvSet("log", cmds.slice(0, LOG_MAX)); } catch (e) { console.log("[locker] บันทึกประวัติตู้ไม่ได้:", e.message); } };

  /* ---------- สถานะบอร์ด (ในหน่วยความจำ — รีสตาร์ทแล้วรอบอร์ดถามเข้ามาใหม่ 1 วิ) ---------- */
  const board = { at: 0, ip: "", rssi: null, fw: "", err: "", count: 0 };
  let doors = "";                // ตัวที่ i = ตู้ i+1
  const doorAt = [];             // เวลาที่ประตูตู้นั้นเปลี่ยนล่าสุด
  const forced = new Set();      // ตู้ที่ประตูเปิดโดยไม่มีคำสั่งจากเว็บ (ไขกุญแจ / งัด)
  let seq = Date.now() % 1e9;    // ไม่เริ่ม 1 ใหม่ทุกครั้งที่รีสตาร์ท — บอร์ดอาจยังส่ง done ของเลขเก่ามา
  const online = () => !!board.at && Date.now() - board.at <= ONLINE_MS;

  let pingT = null;
  const ping = () => { if (!pingT) pingT = setTimeout(() => { pingT = null; broadcastNow("locker"); }, 300); };

  const devOk = (req) => {
    const k = String((deviceKey && deviceKey()) || ""), got = String(req.get("x-device-key") || "");
    return !!k && got.length === k.length && require("crypto").timingSafeEqual(Buffer.from(got), Buffer.from(k));
  };

  function expire(now) {
    let ch = false;
    for (const c of cmds) {
      if ((c.st === "wait" || c.st === "sent") && now - c.at > CMD_TTL_MS) {
        c.err = c.st === "wait" ? "บอร์ดไม่ได้มารับคำสั่ง" : "บอร์ดไม่ตอบว่าเปิดแล้ว";
        c.st = "fail"; ch = true;
      }
    }
    if (ch) { saveLog(); ping(); }
  }
  // เช็คทุก 2 วิ: คำสั่งค้างหมดเวลา + บอร์ดเพิ่งหลุด (หน้าเว็บจะได้เปลี่ยนเป็นออฟไลน์เองโดยไม่ต้องรอใครกด)
  let wasOnline = false;
  setInterval(() => {
    expire(Date.now());
    const on = online();
    if (on !== wasOnline) { wasOnline = on; ping(); }
  }, 2000).unref();

  const openLong = (now) => [...doors].reduce((a, d, i) => (d === "1" && now - (doorAt[i] || now) > OPEN_WARN_S * 1000 ? a.concat(i + 1) : a), []);

  /* สั่งเปิดตู้ n — spare.js เรียกตอนเบิก/เติม/รับของ · route ปุ่ม "เปิดตู้" ของหัวหน้าก็เรียกตัวนี้
   * บอร์ดออฟไลน์ = ไม่เข้าคิว ตอบ error ทันที (spare.js เช็ค online() ก่อนหักสต็อกด้วย) */
  function open(n, by, why) {
    n = parseInt(n, 10);
    if (!cfg.enabled) return { error: "ระบบตู้ล็อกยังปิดอยู่" };
    if (!(n >= 1 && n <= cfg.count)) return { error: `ไม่มีตู้ ${n}` };
    if (!online()) return { error: "บอร์ดตู้ไม่ได้ติดต่อเข้ามา — ตู้เปิดไม่ได้ (เช็คไฟเลี้ยงบอร์ด / WiFi)", offline: true };
    const now = Date.now();
    expire(now);
    const dup = cmds.find((c) => c.n === n && (c.st === "wait" || c.st === "sent"));
    if (dup) return { ok: true, id: dup.id, n };          // กดซ้ำระหว่างรอ = คำสั่งเดิม ไม่เด้งสองรอบ
    const c = { id: ++seq, n, by: String(by || "").slice(0, 60), why: String(why || "").slice(0, 120), at: now, st: "wait" };
    cmds.unshift(c);
    if (cmds.length > LOG_MAX) cmds.length = LOG_MAX;
    saveLog(); ping();
    return { ok: true, id: c.id, n };
  }
  const enabled = (zone) => !!cfg.enabled && (!zone || zone === cfg.zone);
  const canOpenManual = (u) => !!u && (isAdmin(u) || (u.role === "leader" && (!canEditZone || canEditZone(u, cfg.zone))));

  /* ---------- บอร์ดถามเข้ามา ---------- */
  app.post("/api/locker/sync", (req, res) => {
    if (!devOk(req)) return res.status(401).json({ error: "กุญแจบอร์ดไม่ถูกต้อง" });
    const b = req.body || {}, now = Date.now();
    let ch = !online();
    board.at = now; board.ip = String(req.ip || "").replace(/^::ffff:/, "");
    board.rssi = Number.isFinite(+b.rssi) ? +b.rssi : null;
    board.fw = String(b.fw || "").slice(0, 20);
    const err = String(b.err || "").slice(0, 160);
    if (err !== board.err) { board.err = err; ch = true; }
    board.count = parseInt(b.count, 10) || 0;
    const d = String(b.doors || "").replace(/[^01?]/g, "").slice(0, MAX_CAB);
    for (let i = 0; i < Math.max(d.length, doors.length); i++) {
      const was = doors[i] || "", is = d[i] || "";
      if (was === is) continue;
      ch = true; doorAt[i] = now;
      // ปิด → เปิด โดยไม่มีคำสั่งจากเว็บใน 1 นาที = เปิดด้วยกุญแจ / งัด (บอร์ดเพิ่งกลับมา "" → "1" ไม่นับ)
      if (was === "0" && is === "1" && !cmds.some((c) => c.n === i + 1 && (c.st === "sent" || c.st === "done") && now - c.at < 60e3)) {
        forced.add(i + 1);
        console.log(`[locker] ตู้ ${i + 1} ประตูเปิดโดยไม่ได้สั่งผ่านเว็บ`);
      }
      if (is !== "1") forced.delete(i + 1);
    }
    doors = d;
    let logCh = false;
    for (const id of [].concat(b.done || []).slice(0, 32)) {
      const c = cmds.find((x) => x.id === +id);
      if (c && c.st !== "done") { c.st = "done"; c.doneAt = now; delete c.err; logCh = true; }
    }
    expire(now);
    const out = [];
    for (const c of cmds.slice().reverse()) {
      if (c.st === "wait") { c.st = "sent"; c.sentAt = now; out.push([c.id, c.n]); logCh = true; }
    }
    if (logCh) saveLog();
    if (ch || logCh) ping();
    res.json({ ok: true, pulse: PULSE_MS, count: cfg.count, beep: cfg.enabled && openLong(now).length ? 1 : 0, open: out });
  });

  /* ---------- หน้าเว็บ ---------- */
  app.get("/api/locker", (req, res) => {
    const u = reqUser(req), now = Date.now();
    expire(now);
    const long = new Set(openLong(now));
    res.json({
      enabled: !!cfg.enabled, zone: cfg.zone, count: cfg.count, openWarnSec: OPEN_WARN_S, now,
      online: online(), seenAt: board.at || 0, rssi: board.rssi, fw: board.fw, ip: board.ip, err: board.err, boardCount: board.count,
      doors: Array.from({ length: cfg.count }, (_, i) => ({
        n: i + 1, door: doors[i] === "1" ? "open" : doors[i] === "0" ? "closed" : "unknown",
        since: doorAt[i] || 0, forced: forced.has(i + 1), long: long.has(i + 1),
      })),
      cmds: cmds.slice(0, 20).map((c) => ({ id: c.id, n: c.n, by: c.by, why: c.why, at: c.at, st: c.st, label: ST_LABEL[c.st] || c.st, doneAt: c.doneAt || 0, err: c.err || "" })),
      canOpen: canOpenManual(u), isAdmin: !!(u && isAdmin(u)),
    });
  });

  // ปุ่ม "เปิดตู้" ตรง ๆ (ไม่หัก/ไม่เพิ่มสต็อก) — หัวหน้าของพื้นที่ / ผู้ดูแล
  app.post("/api/locker/open", (req, res) => {
    const u = reqUser(req);
    if (!canOpenManual(u)) return res.status(403).json({ error: "เปิดตู้ตรง ๆ ได้เฉพาะหัวหน้าของพื้นที่ / ผู้ดูแล — สมาชิกเปิดตู้ได้ตอนเบิก / เติมอะไหล่" });
    const b = req.body || {};
    const why = String(b.why || "").trim() || "เปิดจากหน้าตู้อะไหล่";
    const r = open(b.n, userName(u), why);
    res.status(r.ok ? 200 : r.offline ? 409 : 400).json(r);
  });

  // เปิด/ปิดระบบ + จำนวนตู้ — ผู้ดูแลเท่านั้น
  app.post("/api/locker/config", (req, res) => {
    if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบเท่านั้น" });
    const b = req.body || {};
    if (b.enabled !== undefined) cfg.enabled = !!b.enabled;
    if (b.count !== undefined) {
      const n = parseInt(b.count, 10);
      if (!(n >= 1 && n <= MAX_CAB)) return res.status(400).json({ error: `จำนวนตู้ต้องอยู่ระหว่าง 1–${MAX_CAB}` });
      cfg.count = n;
    }
    try { kvSet("cfg", cfg); } catch (e) { return res.status(500).json({ error: "บันทึกไม่ได้: " + e.message }); }
    ping();
    res.json({ ok: true, enabled: cfg.enabled, count: cfg.count });
  });

  return {
    enabled, online, open,
    // here = หน้า Spare ของพื้นที่นี้คือพื้นที่ของตู้ (เมนูตั้งค่าตู้ของผู้ดูแลโผล่เฉพาะที่นี่)
    info: (zone) => ({ enabled: enabled(zone), count: cfg.count, here: !zone || zone === cfg.zone }),
  };
};
