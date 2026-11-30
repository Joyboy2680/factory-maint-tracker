/* ============================================================
   robot.js — รถหุ่นยนต์ส่งของ (AGV) วิ่งตามเส้นบนพื้น สั่งจากเว็บ (20 พ.ย. 2026)

   หน้างาน: "เราจะทำ robot เดินไปตามทางที่จะเขียนไว้ ... ควบคุมจากในเว็ปของเราจะได้วาดตำแหน่งได้ถูก
            แล้วจะได้ให้มันเดินไปยังจุดที่เรากำหนดเอาไว้ ... กดปุ่มเพื่อกลับมาจุดเริ่มต้น
            หรือถ้ามีที่อื่นเรียกก็ให้ไปตรงนั้นแทนที่จะไปจุดเริ่มต้น"

   รถรู้ตำแหน่งจาก "จุดสังเกตบนพื้น" ไม่ใช่จาก WiFi (WiFi คลาด 3–5 เมตร ใช้นำทางไม่ได้) — 2 แบบ ใช้ปนกันได้:
     · แถบแม่เหล็กขวางทาง (node.mark) = รถ "นับ" ว่าผ่านมากี่แถบ ไม่ต้องซื้ออะไร (ใช้อยู่ 20 พ.ย. 2026) — ในแผนส่งเป็นแท็ก "*"
     · แท็ก RFID (node.tag) = รถรู้ชื่อจุดเลย อ่านพลาด/วิ่งผิดทางแก้เองได้ (ต้องซื้อ RC522)
   ระหว่างจุด รถวิ่งตามเส้น (เทปแม่เหล็ก/เทปดำ) เอง · ตำแหน่งระหว่างจุดบนหน้าเว็บ = ประมาณจากเวลา × ความเร็ว
   แผนที่ = จุด (node) + เส้นที่ต่อกัน (edge) วาดในหน้า /robot เป็นเมตร → ทางเลี้ยงซ้าย/ขวาคิดจากรูปที่วาด

   ⚠ แผนเส้นทางคิดที่ server ทั้งหมด แล้วส่งให้รถเป็นรายการ "แท็ก : ทำอะไร" ทั้งเส้นทีเดียว
     WiFi หลุดกลางทาง รถยังวิ่งจนถึงปลายทางได้ (แค่หน้าเว็บไม่อัปเดต)
     ทำอะไร: S ตรงไป/ตามเส้นเดียวที่มี · L ชิดเส้นซ้ายตรงทางแยก · R ชิดขวา · U กลับหัว · X หยุด (ถึงแล้ว)
   รถถาม POST /api/robot/dev/sync ทุก 0.5–1 วิ (หัว x-device-key = setupDeviceKey ตัวเดียวกับบอร์ดปุ่มช่าง)
     ตอบเป็นข้อความบรรทัดละค่า (บอร์ดไม่ต้องลงไลบรารี JSON) — ดู devReply()
   ที่เก็บ db/robot.json (แผนที่ + คิวเรียก + ตำแหน่งล่าสุด) · โปรแกรมรถ esp32/robot_car · เอกสาร docs/robot.md
   ============================================================ */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const OFFLINE_MS = 5000;   // รถถามทุก ≤1 วิ — เงียบ 5 วิ = ขาดการติดต่อ
const UTURN_COST = 3;      // กลับหัวกลางทาง = เสียเวลาเท่าวิ่ง 3 เมตร (ให้หาทางวนก่อนถ้าใกล้กว่า)
const MAX_NODES = 300;
const PHASE = { home: "จอดที่จุดเริ่มต้น", idle: "จอดรอ", moving: "กำลังไป", arrived: "ถึงแล้ว รอกดปุ่มปล่อยรถ" };
const ST = { I: "จอด", M: "วิ่ง", W: "เจอแท็กที่ไม่ได้อยู่ในเส้นทาง — รอแผนใหม่", L: "หลุดเส้น — ยกรถกลับเข้าเส้นแล้วกดปุ่ม",
  E: "ไฟมอเตอร์ถูกตัด (ปุ่มฉุกเฉิน) — ปลดแล้วกดปุ่ม", P: "หยุดชั่วคราว", J: "บังคับด้วยมือ",
  O: "มีของขวางหน้ารถ — รอทางโล่งแล้วไปต่อเอง", F: "ทดสอบวิ่งตามเทป", R: "เจอเทปเฉียง — หัน 90° ตามเทป" };
// 🧲 ทดสอบวิ่งตามเทป (26 พ.ย. 2026) — เหตุที่จบรอบ (รถส่ง ftw มา)
const FT_WHY = { A: "เลยแถบขวางไปครบระยะที่ตั้ง", T: "ครบเวลา", L: "เทปหมด / หลุดเทป", M: "ถึงแถบขวางที่ตั้งไว้", X: "กดหยุด", N: "เน็ตหลุด — รถหยุดเอง", E: "ไฟมอเตอร์ถูกตัด (ปุ่มฉุกเฉิน)", B: "รถไม่ว่าง (กำลังทำงานอื่น / ไม่มีไฟมอเตอร์)", "?": "รถไม่ตอบ — ต้องลงโปรแกรมรถตัวใหม่ (robot-3)" };
const FT_MAX_S = 120;
// 🧲 วิ่งตามเทป (26 พ.ย. 2026) — ปรับจากหน้าเว็บ ไม่ต้องลงโปรแกรมรถใหม่ · pct = % ของแรงสูงสุดปุ่มบังคับ (58% ≈ BASE_PWM 70 เดิม)
// turn90 = เจอเทปเฉียง/ครึ่งแถบ หยุดแล้วหัน 90° ไปทางนั้น (ปิดไว้ก่อน) · หมุนที่แรง 50% → เวลาหมุน 90° คิดจากค่าเทียบมุมที่ 50%
const LINE_DEF = { pct: 58, kp: 22, kd: 40, turn90: false };
const TURN_PCT = 50;
const JOG_MS = 600;        // ปุ่มบังคับ: หน้าเว็บส่งซ้ำทุก 0.25 วิตอนกดค้าง · ขาดเกินนี้ (ปล่อยปุ่ม/เน็ตหลุด) = รถหยุดเอง
const JOG_DIRS = ["F", "B", "L", "R", "FL", "FR", "BL", "BR"];
// ขยับตามระยะ (24 พ.ย. 2026): รถไม่มี encoder → แปลงระยะ/มุมเป็นเวลาด้วยค่าที่เทียบกับของจริง (S.cal) · รถจับเวลาเอง
const MOVE_PCT = 40;          // ความแรงเริ่มต้นตอนขยับตามระยะ
const MOVE_PCTS = [20, 30, 40, 50, 60, 80, 100];   // 24 พ.ย.: เลือกความแรงได้ · ค่าเทียบ (cal) แยกตามความแรง — ความแรงที่ยังไม่เทียบ = ประมาณจากที่ใกล้สุด
const MOVE_MAX_MS = 3600000;  // 24 พ.ย. ผู้ใช้ขอไม่จำกัด (ลองไกลๆ) → กันพิมพ์ผิดแค่ 1 ชม. · เน็ตหลุดกลางทาง รถยังวิ่งจนครบเวลา — กดปุ่มฉุกเฉินบนรถ / ■ หยุด
const CAL_DEF = { cmPerS: 15, degPerS: 30 };   // ที่ความแรง 40%
const TRIM_DEF = { L: 0.985, R: 1.0 };         // 25 พ.ย.: บอร์ด robot-2 ส่ง PWM ละเอียดขึ้น (เดิม 98/99% ได้ค่าเท่ากัน) → เริ่มกลางทาง          // ล้อไหนเร็วกว่า ลดตัวนั้น · 24 พ.ย.: 0.98 ขวายังเร็วกว่า → 0.99 (ใช้จนกว่าจะมีคนกดปรับจากหน้าเว็บ — S.trimSet)
// กันชน HC-SR04 (25 พ.ย. 2026): ของใกล้กว่า stopCm = รถหยุดรอ ทางโล่งแล้วไปต่อเอง · 0 = ปิด
const BUMP_DEF = { stopCm: 40, pir: true };   // pir = เช็คคนก่อนออกตัว (PIR โดมขาว — รถจอดแล้วมีคนขยับใกล้ = รอ)
// แบตต่ำ → กลับจุดเริ่มต้น (25 พ.ย. 2026 หน้างาน: "ถ้าแบตเหลือ 20% ก็ให้มันกลับมาที่จุดเริ่ม")
// % คิดเป็นเส้นตรงจากโวลต์ (full = 100% · empty = 0%) — แก้ได้จากหน้าเว็บให้ตรงชนิดแบตจริง
// โวลต์ตกตอนมอเตอร์ดึงไฟ → ต้องต่ำค้าง LOW_HOLD_MS ถึงนับ · ชาร์จแล้วต้องขึ้นถึง low+10% ถึงกลับมารับงาน
const BATT_DEF = { full: 28.0, empty: 23.5, low: 20 };
const LOW_HOLD_MS = 30000;

module.exports = function registerRobot(app, deps) {
  const { DB_DIR, broadcastNow, deviceKey, reqUser, canEdit, isAdmin, signName } = deps;
  // เรียกรถ / ยกเลิกคิว / ปล่อยรถ = Production ที่อนุมัติแล้วด้วย (25 พ.ย. 2026 หน้างาน: "ให้ PRODUCTION กดเรียกรถจากในเว็ปได้ไหม ไว้ในหน้าไลน์ Stop Automation")
  //   บังคับ/แก้แผนที่/ตั้งค่า ยังเป็นช่างขึ้นไป (canEdit) เหมือนเดิม
  const canSummon = (u) => !!canEdit(u) || !!(deps.realWriter && deps.realWriter(u));
  const FILE = path.join(DB_DIR, "robot.json");

  /* ---------- ที่เก็บ ---------- */
  const S = { ver: 0, speed: 0.3, map: { w: 30, h: 15, nodes: [], edges: [] }, calls: [], pos: { node: null, prev: null }, seq: 0 };
  try { Object.assign(S, JSON.parse(fs.readFileSync(FILE, "utf8"))); } catch (e) { if (e.code !== "ENOENT") console.log("[robot] อ่าน db/robot.json ไม่ได้:", e.message); }
  // S.cal = { "40": {cmPerS, degPerS}, "60": {...} } แยกตามความแรง · ของเก่า (ก่อน 24 พ.ย. เย็น) เป็นค่าเดียว = ของ 40%
  if (!S.cal || S.cal.cmPerS) S.cal = { [MOVE_PCT]: { ...CAL_DEF, ...(S.cal || {}) } };
  S.trim = S.trimSet ? { ...TRIM_DEF, ...(S.trim || {}) } : { ...TRIM_DEF };
  S.bump = { ...BUMP_DEF, ...(S.bump || {}) };
  S.batt = { ...BATT_DEF, ...(S.batt || {}) };
  S.line = { ...LINE_DEF, ...(S.line || {}) };
  if (!Array.isArray(S.progs)) S.progs = [];   // โปรแกรมบล็อก [{id,name,ws,ast,by,at}]
  // อัตราที่ความแรง pct: เทียบแล้ว = ใช้ตรงๆ · ยังไม่เทียบ = คูณสัดส่วนจากความแรงที่เทียบแล้วใกล้สุด (est = ประมาณ)
  const calAt = (pct) => {
    if (S.cal[pct]) return { ...S.cal[pct], est: false };
    const ks = Object.keys(S.cal).map(Number).filter((k) => k > 0);
    const k = ks.length ? ks.reduce((a, b) => (Math.abs(b - pct) < Math.abs(a - pct) ? b : a)) : MOVE_PCT;
    const c = S.cal[k] || CAL_DEF, f = pct / k, r2 = (x) => Math.round(x * 100) / 100;
    return { cmPerS: r2(c.cmPerS * f), degPerS: r2(c.degPerS * f), est: true };
  };
  const persist = () => {
    try { fs.mkdirSync(DB_DIR, { recursive: true }); fs.writeFileSync(FILE + ".tmp", JSON.stringify(S)); fs.renameSync(FILE + ".tmp", FILE); }
    catch (e) { console.log("[robot] บันทึก db/robot.json ไม่ได้:", e.message); }
  };

  /* ---------- สถานะรถ (หน่วยความจำ) ---------- */
  const R = { seenAt: 0, boot: "", st: "", step: 0, batt: 0, rssi: null, fw: "", line: "", ip: "", cm: -1, look: -1, pir: -1, oSince: 0, lowSince: 0, battLow: false,
    tagSeq: null, evtSeq: null, lastTag: "", lastTagAt: 0,
    phase: "idle", paused: false, stepSeen: 0, job: null, plan: null, planId: 0, legAt: 0, msg: "", wasOnline: false };
  const online = () => !!R.seenAt && Date.now() - R.seenAt <= OFFLINE_MS;

  let pingT = null;
  const ping = () => { if (!pingT) pingT = setTimeout(() => { pingT = null; broadcastNow("robot"); }, 300); };

  /* ---------- แผนที่ ---------- */
  const N = (id) => S.map.nodes.find((n) => n.id === id) || null;
  const byTag = (t) => (t ? S.map.nodes.find((n) => n.tag && n.tag === t) || null : null);
  const homeNode = () => S.map.nodes.find((n) => n.home) || null;
  const out = (id) => {
    const r = [];
    for (const e of S.map.edges) {
      if (e.a === id) r.push(e.b);
      else if (e.b === id && !e.oneway) r.push(e.a);
    }
    return r;
  };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // มุมแบบคณิต (แกน y ของจอชี้ลง → กลับเครื่องหมาย) · บวก = เลี้ยวซ้าย
  const ang = (a, b) => Math.atan2(-(b.y - a.y), b.x - a.x);
  const norm = (r) => { while (r > Math.PI) r -= 2 * Math.PI; while (r <= -Math.PI) r += 2 * Math.PI; return r; };

  /* ที่จุด n (มาจาก prev) จะไป next ต้องทำอะไร */
  function actAt(prevId, nId, nextId) {
    if (!nextId) return "X";
    if (prevId && nextId === prevId) return "U";
    const n = N(nId), p = N(prevId);
    const cands = out(nId).filter((m) => m !== prevId);
    if (!p || cands.length <= 1) return "S";
    const inA = ang(p, n);
    const order = cands.map((m) => ({ m, d: norm(ang(n, N(m)) - inA) })).sort((a, b) => b.d - a.d); // ซ้ายสุดก่อน
    const i = order.findIndex((o) => o.m === nextId);
    return i === 0 ? "L" : i === order.length - 1 ? "R" : "S";
  }

  /* เส้นทางสั้นสุดจาก (from, หันมาจาก prev) ถึง target — คิดรวมทิศหัวรถ (กลับหัวมีราคา) */
  function route(from, prev, target) {
    const key = (n, p) => n + "|" + (p || "");
    const D = new Map(), back = new Map(), done = new Set();
    const k0 = key(from, prev);
    D.set(k0, 0);
    const st = new Map([[k0, [from, prev]]]);
    for (;;) {
      let bk = null, bd = Infinity;
      for (const [k, d] of D) if (!done.has(k) && d < bd) { bd = d; bk = k; }
      if (bk == null) return null;
      done.add(bk);
      const [n, p] = st.get(bk);
      if (n === target) {
        const pathIds = [n];
        let k = bk;
        while (back.has(k)) { k = back.get(k); pathIds.unshift(st.get(k)[0]); }
        return pathIds;
      }
      for (const m of out(n)) {
        const c = bd + dist(N(n), N(m)) + (p && m === p ? UTURN_COST : 0);
        const mk = key(m, n);
        if (c < (D.has(mk) ? D.get(mk) : Infinity)) { D.set(mk, c); back.set(mk, bk); st.set(mk, [m, n]); }
      }
    }
  }

  /* สร้างแผนให้รถ — จอดอยู่ที่ pos หรือกำลังวิ่งอยู่บนเส้น (moving = {from: จุดที่ผ่านล่าสุด, to: จุดถัดไป})
   * แท็กที่ต้องมี: จุดที่ต้องตัดสินใจ (L/R/U/X) · จุดหักมุมที่ไม่มีทางแยก (S) ไม่ต้องมีแท็กก็ได้ */
  function makePlan(targetId, moving) {
    const T = N(targetId);
    if (!T) return { error: "ไม่พบจุดปลายทาง" };
    let full, start;
    if (moving) {
      const tail = route(moving.to, moving.from, targetId);
      if (!tail) return { error: `ไปถึง "${T.name}" ไม่ได้ — เส้นในแผนที่ไม่ต่อกัน` };
      full = [moving.from, ...tail]; start = "C";
    } else {
      const from = S.pos.node;
      if (!from || !N(from)) return { error: "ยังไม่รู้ว่ารถอยู่จุดไหน — ให้รถอ่านแท็กสักจุดก่อน (ยกบัตรแท็กแตะเครื่องอ่านใต้รถ) หรือกด \"รถอยู่ตรงนี้\" ในแผนที่" };
      if (from === targetId) return { here: true };
      const prev = S.pos.prev && N(S.pos.prev) && out(from).includes(S.pos.prev) ? S.pos.prev : null;
      // แถบขวางนับอย่างเดียว วิ่งผิดทางแล้วรถไม่รู้ตัว → ทิศหัวรถต้องรู้แน่ก่อนออก (จุดปลายตันมีทางเดียว ไม่ต้องรู้)
      if (!prev && out(from).length > 1 && !N(from).tag)
        return { error: `ยังไม่รู้ว่ารถหันหัวไปทางไหน — แตะจุด "${N(from).name || "ที่รถอยู่"}" บนแผนที่ แล้วกด "รถอยู่ตรงนี้" พร้อมเลือกทิศ` };
      full = route(from, prev, targetId);
      if (!full) return { error: `ไปถึง "${T.name}" ไม่ได้ — เส้นในแผนที่ไม่ต่อกัน` };
      start = actAt(prev, from, full[1]);
    }
    const steps = [];
    for (let i = 1; i < full.length; i++) {
      const act = actAt(full[i - 1], full[i], full[i + 1]);
      const n = N(full[i]);
      // จุดที่มีแท็ก/แถบขวาง = รถเจอแน่ ต้องอยู่ในแผนทุกจุด (แถบขวางนับตามลำดับ ขาดจุดเดียวนับเพี้ยนทั้งเส้น)
      const key = n.tag || (n.mark ? "*" : "");
      if (!key) {
        if (act === "S") continue;
        return { error: `จุด "${n.name || n.id}" ยังไม่มีแถบแม่เหล็กขวาง/แท็ก — รถจะไม่รู้ว่าถึงตรงนั้นแล้ว (ติ๊กในหน้าแก้แผนที่)` };
      }
      steps.push({ tag: key, act, node: n.id });
    }
    return { path: full, start, steps };
  }

  /* ---------- งานของรถ ---------- */
  const nm = (id) => { const n = N(id); return n ? n.name || n.id : "?"; };

  function arrive() {
    const n = N(S.pos.node);
    const job = R.job;
    R.job = null; R.plan = null; R.msg = "";
    // ใครเรียกจุดนี้ไว้ = รถมาแล้ว ลบคิวทิ้ง
    const before = S.calls.length;
    S.calls = S.calls.filter((c) => c.node !== S.pos.node);
    if (S.calls.length !== before) persist();
    R.phase = n && n.home ? "home" : "arrived";
    if (R.phase === "home" && S.calls.length && !R.battLow && !R.prog) dispatchNext();
    if (job) R.lastJob = { ...job, doneAt: Date.now() };
    ping();
  }

  function setJob(job) {
    if (R.ftest) return "กำลังทดสอบวิ่งตามเทป — กด ■ หยุดก่อน";
    const moving = R.phase === "moving" && R.plan && online() ? movingLeg() : null;
    const p = makePlan(job.node, moving);
    if (p.error) { R.msg = p.error; ping(); return p.error; }
    R.job = { ...job, at: Date.now() };
    R.msg = "";
    if (p.here) { R.plan = null; arrive(); return null; }
    R.plan = { id: ++S.seq, ...p };
    R.stepSeen = 0;
    persist();
    R.phase = "moving";
    if (!moving) R.legAt = Date.now();
    ping();
    return null;
  }

  /* รถอยู่บนเส้นไหนตอนนี้ (จุดที่ผ่านล่าสุด → จุดถัดไปตามแผน) */
  function movingLeg() {
    const pth = R.plan.path, i = pth.indexOf(S.pos.node);
    if (i < 0 || i >= pth.length - 1) return null;
    return { from: pth[i], to: pth[i + 1] };
  }

  function dispatchNext() {
    S.calls = S.calls.filter((c) => N(c.node));
    while (S.calls.length && S.calls[0].node === S.pos.node && R.phase !== "moving") S.calls.shift();
    persist();
    if (!S.calls.length) return false;
    const c = S.calls[0];
    return setJob({ kind: "call", node: c.node, by: c.by }) == null;
  }

  function goHome(by) {
    const h = homeNode();
    if (!h) { R.msg = "ยังไม่ได้ตั้งจุดเริ่มต้น (หน้าแก้แผนที่ → เลือกจุด → ติ๊ก \"จุดเริ่มต้น\")"; ping(); return R.msg; }
    if (S.pos.node === h.id && R.phase !== "moving") { R.phase = "home"; R.job = null; R.plan = null; ping(); return null; }
    return setJob({ kind: "home", node: h.id, by });
  }

  /* ปล่อยรถ (ปุ่มบนรถ / จอบนรถ / เว็บ): มีคนเรียกรออยู่ = ไปหาคนนั้น · ไม่มี = กลับจุดเริ่มต้น */
  function release(by) {
    if (R.paused || ["L", "E"].includes(R.st)) { R.paused = false; R.msg = ""; ping(); return null; }  // ปุ่มเดียวกัน = เดินต่อ
    if (R.prog) { if (R.prog.cur && R.prog.cur.op === "btn") { R.prog.btn = true; ping(); } return null; }   // โปรแกรมบล็อกรันอยู่ = ปุ่มเป็นของโปรแกรม
    if (R.phase === "moving") return null;
    if (R.battLow) return goHome("แบตต่ำ");   // คิวเรียกยังอยู่ — ชาร์จแล้วค่อยไป
    if (dispatchNext()) return null;
    return goHome(by);
  }

  function addCall(nodeId, by) {
    const n = N(nodeId);
    if (!n) return "ไม่พบจุดนี้ในแผนที่";
    if (!n.station) return "จุดนี้ไม่ใช่จุดรับ-ส่ง";
    if (S.calls.some((c) => c.node === nodeId)) return null;   // เรียกซ้ำ = คิวเดิม
    S.calls.push({ id: crypto.randomBytes(4).toString("hex"), node: nodeId, by, at: Date.now() });
    persist();
    // รถจอดว่างที่จุดเริ่มต้น หรือกำลังกลับจุดเริ่มต้น = ไปหาคนเรียกเลย
    if (online() && !R.paused && !R.battLow && !R.prog && (R.phase === "home" || R.phase === "idle" || (R.job && R.job.kind === "home"))) dispatchNext();
    ping();
    return null;
  }

  /* ---------- แบต ---------- */
  // โวลต์ต่ำกว่า 10 = ยังไม่ได้ต่อตัวต้านทานแบ่งไฟเข้า P33 (ขาลอย) → ไม่รู้ % ไม่ทำอะไร
  const battPct = () => (R.batt >= 10 ? Math.max(0, Math.min(100, Math.round((R.batt - S.batt.empty) / (S.batt.full - S.batt.empty) * 100))) : null);
  function battCheck(now) {
    const p = battPct();
    if (p == null || S.batt.low <= 0) { if (R.battLow) { R.battLow = false; ping(); } R.lowSince = 0; return; }
    if (p <= S.batt.low) { if (!R.lowSince) R.lowSince = now; }
    else R.lowSince = 0;
    if (!R.battLow && R.lowSince && now - R.lowSince >= LOW_HOLD_MS) {
      R.battLow = true; ping();
      if (R.prog) { progEnd("หยุดโปรแกรม: แบตต่ำ — กลับจุดเริ่มต้น", true); goHome("แบตต่ำ"); }
      // จอดรออยู่นอกจุดเริ่มต้น = กลับเลย · กำลังส่งของ = ส่งให้เสร็จก่อน · ถึงแล้วรอคนรับของ = กดปล่อยแล้วกลับ (release)
      if (R.phase === "idle" && !R.job && !R.paused && !R.jog && !R.move) goHome("แบตต่ำ");
    } else if (R.battLow && p >= S.batt.low + 10) {
      R.battLow = false; ping();
      if (R.phase === "home" && S.calls.length && !R.paused && !R.prog) dispatchNext();   // ชาร์จแล้ว = ไปคิวที่ค้าง
    }
  }

  /* ---------- โปรแกรมบล็อก (25 พ.ย. 2026 หน้างาน: "ทำแบบเอา BLOCK มาต่อได้ไหมคล้ายๆ MICROBIT") ----------
   * หน้าเว็บต่อบล็อก (Blockly) แล้วแปลงเป็นลำดับขั้น (AST) ส่งมา · server ทำทีละขั้นด้วยคำสั่งเดิม (setJob / startMove)
   * ⚠ ไม่ใช่โค้ด — เป็นข้อมูลที่ผ่าน cleanProg() (บล็อกที่รู้จักเท่านั้น · ตัวเลขถูกบีบช่วง) · ไม่ต้องลงโปรแกรมรถใหม่
   * โปรแกรมที่กำลังรันอยู่ในหน่วยความจำ (R.prog) — server รีสตาร์ท = โปรแกรมหยุด · ระหว่างรัน คิวเรียกรอไว้ ไม่แย่งรถ */
  const PROG_MAX = 300, PROGS_MAX = 50;
  const num = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d; };
  const pctOf = (v) => (MOVE_PCTS.includes(+v) ? +v : MOVE_PCT);
  function cleanCond(c, d = 0) {
    const k = c && String(c.k || "");
    if (!k || d > 6) return { k: "false" };
    if (k === "batt") return { k, v: num(c.v, 0, 100, 20) };
    if (k === "near") return { k, v: num(c.v, 2, 400, 50) };
    if (k === "person" || k === "calls") return { k };
    if (k === "at") return { k, node: String(c.node || "").slice(0, 20) };
    if (k === "not") return { k, c: cleanCond(c.c, d + 1) };
    if (k === "and" || k === "or") return { k, a: cleanCond(c.a, d + 1), b: cleanCond(c.b, d + 1) };
    return { k: "false" };
  }
  function cleanProg(list, depth = 0, cnt = { n: 0 }) {
    if (!Array.isArray(list)) return [];
    if (depth > 10) throw new Error("บล็อกซ้อนกันลึกเกิน 10 ชั้น");
    return list.map((s) => {
      if (++cnt.n > PROG_MAX) throw new Error(`โปรแกรมยาวเกิน ${PROG_MAX} บล็อก`);
      const op = String((s && s.op) || ""), b = String((s && s.b) || "").slice(0, 40);
      const sub = (x) => cleanProg(x, depth + 1, cnt);
      switch (op) {
        case "goto": case "here": return { op, b, node: String(s.node || "").slice(0, 20) };
        case "home": case "btn": case "stop": return { op, b };
        case "move": return { op, b, dir: s.dir === "B" ? "B" : "F", cm: num(s.cm, 1, 100000, 50), pct: pctOf(s.pct) };
        case "turn": return { op, b, dir: s.dir === "R" ? "R" : "L", deg: num(s.deg, 1, 3600, 90), pct: pctOf(s.pct) };
        case "wait": return { op, b, s: num(s.s, 0.1, 3600, 1) };
        case "repeat": return { op, b, n: Math.round(num(s.n, 0, 1000, 1)), body: sub(s.body) };
        case "forever": return { op, b, body: sub(s.body) };
        case "if": return { op, b, cond: cleanCond(s.cond), then: sub(s.then), else: sub(s.else) };
        case "until": return { op, b, cond: cleanCond(s.cond) };
        default: throw new Error(`บล็อกที่ server ไม่รู้จัก: ${op.slice(0, 20) || "(ว่าง)"}`);
      }
    });
  }
  function condTrue(c) {
    switch (c.k) {
      case "batt": { const p = battPct(); return p != null && p < c.v; }
      case "near": return R.cm > 0 && R.cm < c.v;
      case "person": return R.pir === 1;
      case "calls": return S.calls.length > 0;
      case "at": return !!c.node && S.pos.node === c.node;
      case "not": return !condTrue(c.c);
      case "and": return condTrue(c.a) && condTrue(c.b);
      case "or": return condTrue(c.a) || condTrue(c.b);
      default: return false;
    }
  }
  function stepLabel(st) {
    if (!st) return "";
    return { goto: () => `ไปจุด ${nm(st.node)}`, home: () => "กลับจุดเริ่มต้น", move: () => `${st.dir === "F" ? "เดินหน้า" : "ถอย"} ${st.cm} ซม.`,
      turn: () => `หมุน${st.dir === "L" ? "ซ้าย" : "ขวา"} ${st.deg} องศา`, wait: () => `รอ ${st.s} วิ`, btn: () => "รอกดปุ่มบนรถ",
      until: () => "รอจนกว่าเงื่อนไขเป็นจริง", here: () => `ตั้งว่ารถอยู่ที่ ${nm(st.node)}` }[st.op]?.() || "";
  }
  function progEnd(msg, halt) {
    const P = R.prog; if (!P) return;
    R.prog = null;
    R.progLast = { name: P.name, msg, at: Date.now() };
    if (halt) { R.move = null; R.jog = null; R.job = null; R.plan = null; R.phase = "idle"; }
    ping();
  }
  function progStart(ast, name, by) {
    if (R.prog) return "มีโปรแกรมรันอยู่แล้ว — กดหยุดก่อน";
    if (!online()) return "รถขาดการติดต่อ — เปิดรถ/เช็ค WiFi ก่อน";
    if (R.job) return "รถกำลังทำงานอยู่ — กด ✕ ยกเลิกงานก่อน";
    if (R.battLow) return "แบตต่ำ — ชาร์จก่อนรันโปรแกรม";
    if (!ast.length) return "ยังไม่มีบล็อกใต้ \"เมื่อกดเริ่ม\"";
    R.prog = { name, by, at: Date.now(), stack: [{ list: ast, i: 0, loop: 1 }], cur: null, started: false };
    R.progLast = null; R.jog = null; R.move = null;
    ping(); progTick();
    return null;
  }
  // ทำทีละขั้น: คืน true = ขั้นนี้จบ ไปขั้นต่อไป · false = ยังรอ
  function progStep(P, st, now) {
    const first = !P.started; P.started = true;
    switch (st.op) {
      case "goto": case "home": {
        if (first) {
          const err = st.op === "home" ? goHome(`โปรแกรม ${P.name}`) : !N(st.node) ? "ยังไม่ได้เลือกจุด (หรือจุดถูกลบจากแผนที่)" : setJob({ kind: "goto", node: st.node, by: `โปรแกรม ${P.name}` });
          if (err) { progEnd(`หยุดที่บล็อก "${stepLabel(st)}": ${err}`); return null; }
          return false;
        }
        return !R.job && R.phase !== "moving";
      }
      case "move": case "turn": {
        if (first) {
          const err = startMove(st.op === "move" ? st.dir : st.dir, st.op === "move" ? st.cm : st.deg, st.pct);
          if (err) { progEnd(`หยุดที่บล็อก "${stepLabel(st)}": ${err}`); return null; }
          P.mvSeq = R.move.seq; return false;
        }
        const m = R.move;
        if (!m || m.seq !== P.mvSeq) { if (!P.acked) { progEnd(`หยุดที่บล็อก "${stepLabel(st)}": รถไม่รับคำสั่ง (เน็ต?)`); return null; } return true; }
        if (m.acked) P.acked = true;
        return m.acked && now >= m.at + m.ms + 300 && R.st !== "J";   // กันชนหยุดกลางทาง = รถนับเวลาต่อเอง → รอจนรถไม่ใช่ J
      }
      case "here": {   // ขยับตามระยะแล้วรถไม่รู้ตำแหน่ง → บอกว่าตอนนี้อยู่จุดไหน (เหมือนกด "รถอยู่ตรงนี้")
        const n = N(st.node);
        if (!n) { progEnd(`หยุดที่บล็อก "ตั้งว่ารถอยู่ที่จุด": ยังไม่ได้เลือกจุด (หรือจุดถูกลบจากแผนที่)`); return null; }
        S.pos = { node: n.id, prev: null }; R.phase = n.home ? "home" : "idle"; persist(); ping(); return true;
      }
      case "wait": if (first) P.until = now + st.s * 1000; return now >= P.until;
      case "btn": if (first) P.btn = false; return !!P.btn;
      case "until": return condTrue(st.cond);
      case "stop": progEnd("จบ (บล็อกหยุดโปรแกรม)"); return null;
      case "repeat": if (st.n > 0 && st.body.length) P.stack.push({ list: st.body, i: 0, loop: st.n }); return true;
      case "forever": if (st.body.length) P.stack.push({ list: st.body, i: 0, loop: Infinity }); return true;
      case "if": { const l = condTrue(st.cond) ? st.then : st.else; if (l.length) P.stack.push({ list: l, i: 0, loop: 1 }); return true; }
    }
    return true;
  }
  function progTick() {
    const now = Date.now();
    for (let guard = 0; guard < 60; guard++) {   // บล็อกที่จบทันที (ถ้า/ทำซ้ำ) ทำต่อกันได้ในรอบเดียว — กันวนไม่รู้จบด้วย guard
      const P = R.prog;
      if (!P || R.paused) return;
      if (!P.cur) {
        const fr = P.stack[P.stack.length - 1];
        if (!fr) return progEnd("จบโปรแกรม");
        if (fr.i >= fr.list.length) {
          if (fr.loop > 1) { if (fr.loop !== Infinity) fr.loop--; fr.i = 0; ping(); return; }   // รอบใหม่ = พักหนึ่งจังหวะ (ทำซ้ำตลอดที่ไม่มีอะไรรอ จะไม่กิน CPU)
          P.stack.pop(); continue;
        }
        P.cur = fr.list[fr.i++]; P.started = false; P.acked = false;
        ping();
      }
      const r = progStep(P, P.cur, now);
      if (r === null || !R.prog) return;
      if (!r) return;
      P.cur = null;
    }
  }
  setInterval(progTick, 250).unref();

  /* ---------- คุยกับรถ ---------- */
  const devOk = (req) => {
    const k = String((deviceKey && deviceKey()) || ""), got = String(req.get("x-device-key") || "");
    return !!k && got.length === k.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(k));
  };
  const cleanTag = (t) => String(t || "").toUpperCase().replace(/[^0-9A-F]/g, "").slice(0, 20);

  function handleEvent(evt) {
    const m = /^hmi:(\d+)$/.exec(evt);
    if (evt === "btn") return release("ปุ่มบนรถ");
    if (!m) return;
    const v = +m[1];
    if (v === 99) return release("จอบนรถ");
    if (v === 98) { R.paused = true; ping(); return; }
    if (v === 97) { R.paused = false; ping(); return; }
    const n = S.map.nodes.find((x) => x.station && +x.hmi === v);
    if (!n) { R.msg = `จอบนรถกดปุ่มหมายเลข ${v} แต่ไม่มีจุดไหนตั้งหมายเลขนี้`; ping(); return; }
    setJob({ kind: "goto", node: n.id, by: "จอบนรถ" });
  }

  function hmiState() {
    if (R.st === "L") return 5;
    if (R.st === "E") return 6;
    if (R.st === "W" || R.msg) return 7;
    if (R.paused) return 4;
    return { home: 1, idle: 1, moving: 2, arrived: 3 }[R.phase] || 1;
  }

  /* ตอบรถเป็นข้อความ: plan= / start= / steps= (เฉพาะตอนแผนเปลี่ยน) · run= · hmi= · ack= */
  function devReply(b) {
    const lines = [];
    const want = R.plan ? R.plan.id : 0;
    if (+b.plan !== want) {
      lines.push(`plan=${want}`);
      if (R.plan) {
        lines.push(`start=${R.plan.start}`);
        lines.push(`steps=${R.plan.steps.map((s) => `${s.tag}:${s.act}`).join(",")}`);
      }
    }
    lines.push(`run=${R.paused ? 0 : 1}`);
    const hn = (id) => { const n = N(id); return n && n.station ? +n.hmi || 0 : 0; };
    lines.push(`hmi=${hmiState()},${hn(S.pos.node)},${R.job ? hn(R.job.node) : 0},${S.calls.length}`);
    lines.push(`ack=${R.evtSeq == null ? -1 : R.evtSeq}`);
    lines.push(`tr=${Math.round(S.trim.L * 1000)},${Math.round(S.trim.R * 1000)}`);
    lines.push(`lf=${S.line.pct},${Math.round(S.line.kp * 10)},${Math.round(S.line.kd * 10)},${S.line.turn90 ? 1 : 0},${Math.round(90 / calAt(TURN_PCT).degPerS * 1000)}`);   // วิ่งตามเทป: ความเร็ว,KP,KD,หัน90,ms หมุน 90°
    lines.push(`ob=${S.bump.stopCm},${S.bump.pir ? 1 : 0}`);   // กันชน: หยุดเมื่อของใกล้กว่ากี่ ซม. (0 = ปิด) , เช็คคนก่อนออกตัว   // ปรับล้อให้วิ่งตรง (ส่งทุกรอบ — รถรีสตาร์ทก็ได้ค่าคืนเอง)
    // ขยับตามระยะ: mv=seq,ทิศ,ความแรง,ms (ส่งจนรถตอบ seq กลับมา) · mv=0 = หยุดถ้ากำลังขยับ (ต้องอยู่ก่อน jog=)
    if (R.move && Date.now() > R.move.at + R.move.ms + 4000) R.move = null;
    if (!R.move) lines.push("mv=0");
    else if (!R.move.acked) lines.push(`mv=${R.move.seq},${R.move.dir},${R.move.pct},${R.move.ms}`);
    // ทดสอบวิ่งตามเทป: ft=seq,ms,หยุดที่แถบที่ N (ส่งจนรถตอบ seq) · ft=0 = หยุดถ้ากำลังทดสอบ (server รีสตาร์ท = รถหยุดด้วย)
    if (!R.ftest) lines.push("ft=0");
    else if (!R.ftest.acked) lines.push(`ft=${R.ftest.seq},${R.ftest.ms},${R.ftest.n},${R.ftest.afterMs}`);
    // บังคับด้วยมือ: ทิศ,ความแรง %,อีกกี่ ms (รถนับเวลาเอง — ไม่ได้ต่ออายุ = หยุด)
    const jl = R.jog ? R.jog.until - Date.now() : 0;
    lines.push(jl > 0 ? `jog=${R.jog.dir},${R.jog.pct},${Math.min(JOG_MS, jl)}` : "jog=-");
    return lines.join("\n") + "\n";
  }

  app.post("/api/robot/dev/sync", (req, res) => {
    if (!devOk(req)) return res.status(401).type("text").send("err=key\n");
    const b = req.body || {}, now = Date.now();
    const boot = String(b.boot || "").slice(0, 16);
    if (boot !== R.boot) {
      R.boot = boot; R.tagSeq = null; R.evtSeq = null; R.move = null;
      // รถรีสตาร์ทกลางงาน = แผนในตัวรถหายไปแล้ว → ส่งแผนใหม่จากจุดล่าสุด
      if (R.job) { const j = R.job; R.phase = "idle"; R.plan = null; setJob(j); }
    }
    const prevSt = R.st, wasOn = online();
    R.seenAt = now; R.st = ST[b.st] ? b.st : "I"; R.step = +b.step || 0;
    R.batt = Math.max(0, Math.min(99, Number(b.batt) || 0)); R.rssi = Number.isFinite(+b.rssi) ? +b.rssi : null;
    R.fw = String(b.fw || "").slice(0, 20); R.line = String(b.line || "").replace(/[^01]/g, "").slice(0, 16);
    const cm = Number.isFinite(+b.cm) ? Math.round(+b.cm) : -1;   // บอร์ดเก่า (robot-1) ไม่ส่ง = -1
    if ((cm < 0) !== (R.cm < 0)) ping();
    R.cm = cm; R.look = Number.isFinite(+b.look) ? +b.look : -1;
    const pir = Number.isFinite(+b.pir) ? +b.pir : -1;
    if (pir !== R.pir) ping();
    R.pir = pir;
    if (b.st === "O") { if (!R.oSince) R.oSince = now; } else R.oSince = 0;   // ขวางนาน = ของวางขวาง ต้องมีคนไปยก
    R.ip = String(req.ip || "").replace(/^::ffff:/, "");
    let changed = !wasOn || prevSt !== R.st;
    if (R.move && !R.move.acked && +b.mv === R.move.seq) { R.move.acked = true; R.move.at = now; changed = true; }
    if (R.ftest) {
      const ft = R.ftest, m = +b.ftm || 0;
      if (!ft.acked && +b.ft === ft.seq) { ft.acked = true; ft.at = now; changed = true; }
      if (ft.acked && m !== ft.marks) { ft.marks = m; changed = true; }
      const done = ft.acked ? R.st !== "F" && R.st !== "R" : now - ft.at > 10000;   // รถตัวเก่าไม่รู้จัก ft = ไม่ตอบ
      if (done) {
        const why = ft.acked ? String(b.ftw || "") : "?";
        R.ftLast = { why, label: FT_WHY[why] || "จบ", marks: ft.acked ? m : 0, sec: ft.acked ? Math.round((now - ft.at) / 1000) : 0, by: ft.by, at: now };
        R.ftest = null; changed = true;
        if (S.calls.length && !R.paused && !R.battLow && !R.prog && (R.phase === "home" || R.phase === "idle")) dispatchNext();
      }
    }

    // อ่านแท็กใหม่
    const tagSeq = +b.tagSeq;
    if (Number.isFinite(tagSeq) && tagSeq !== R.tagSeq) {
      const first = R.tagSeq == null;
      R.tagSeq = tagSeq;
      const tag = cleanTag(b.tag);
      if (tag && (!first || tagSeq > 0)) {
        R.lastTag = tag; R.lastTagAt = now; changed = true;
        const n = byTag(tag);
        if (n && n.id !== S.pos.node) {
          let prev = S.pos.node;
          if (R.plan) { const i = R.plan.path.indexOf(n.id); if (i > 0) prev = R.plan.path[i - 1]; }
          S.pos = { node: n.id, prev: prev && out(n.id).includes(prev) ? prev : null };
          R.legAt = now;
          persist();
        }
      }
    }
    // รถผ่านจุดในแผนไปแล้วกี่จุด (step) → ตำแหน่ง — ทางเดียวที่รู้ตำแหน่งเมื่อใช้แถบขวาง (ไม่มีชื่อจุดมาด้วย)
    if (R.plan && +b.plan === R.plan.id) {
      const k = Math.max(0, Math.min(R.step, R.plan.steps.length));
      if (k > R.stepSeen) {
        const node = R.plan.steps[k - 1].node, i = R.plan.path.indexOf(node);
        if (node !== S.pos.node) { S.pos = { node, prev: i > 0 ? R.plan.path[i - 1] : null }; R.legAt = now; persist(); }
        changed = true;
      }
      R.stepSeen = k;
    }
    // รถจบแผนแล้ว (หยุดที่แท็ก X)
    if (R.plan && +b.plan === R.plan.id && R.st === "I" && R.step >= R.plan.steps.length) arrive();
    // เจอแท็กนอกเส้นทาง = รถหยุดรอ → คิดแผนใหม่ · แท็กอยู่ในแผนที่ = คิดจากจุดนั้น
    // แท็กที่ไม่ได้ผูกกับจุดไหน = ไม่รู้ว่าอยู่ไหน → คิดต่อจากเส้นเดิม (start=C รถวิ่งต่อ)
    if (R.st === "W" && R.job && R.plan && +b.plan === R.plan.id) {
      const j = R.job;
      if (byTag(R.lastTag)) { R.phase = "idle"; R.plan = null; }
      setJob(j);
    }

    const evtSeq = +b.evtSeq;
    if (Number.isFinite(evtSeq) && evtSeq !== R.evtSeq) {
      const first = R.evtSeq == null;
      R.evtSeq = evtSeq;
      if (!first && b.evt) handleEvent(String(b.evt).slice(0, 12));
    }
    battCheck(now);
    if (changed) ping();
    res.type("text").send(devReply(b));
  });

  // ขาดการติดต่อ → บอกหน้าเว็บ
  setInterval(() => { const on = online(); if (on !== R.wasOnline) { R.wasOnline = on; ping(); } }, 2000).unref();

  /* ---------- หน้าเว็บ ---------- */
  app.get("/robot", (req, res) => res.sendFile(path.join(__dirname, "public", "robot.html")));

  app.get("/api/robot", (req, res) => {
    const u = reqUser(req);
    const now = Date.now();
    res.json({
      ver: S.ver, speed: S.speed, map: S.map, calls: S.calls.map((c) => ({ ...c, name: nm(c.node) })),
      robot: {
        online: online(), seenAgo: R.seenAt ? Math.round((now - R.seenAt) / 1000) : null,
        st: R.st, stLabel: ST[R.st] || "", phase: R.phase, phaseLabel: PHASE[R.phase] || R.phase, paused: R.paused,
        pos: S.pos, job: R.job ? { ...R.job, name: nm(R.job.node) } : null,
        plan: R.plan ? { path: R.plan.path, steps: R.plan.steps.map((s) => s.node + ":" + s.act), start: R.plan.start } : null,
        legMs: R.legAt ? now - R.legAt : 0,
        batt: R.batt, battPct: battPct(), battLow: R.battLow, cm: R.cm, look: R.look, pir: R.pir, oMs: R.oSince ? now - R.oSince : 0, rssi: R.rssi, fw: R.fw, line: R.line, msg: R.msg, jog: !!(R.jog && R.jog.until > now), jogBy: R.jogBy || "",
        move: R.move ? { dir: R.move.dir, amount: R.move.amount, ms: R.move.ms, acked: R.move.acked, leftMs: R.move.acked ? Math.max(0, R.move.at + R.move.ms - now) : null } : null,
        prog: R.prog ? { name: R.prog.name, by: R.prog.by, at: R.prog.at, cur: R.prog.cur ? R.prog.cur.b : "", step: stepLabel(R.prog.cur) } : null,
        progLast: R.progLast || null,
        ftest: R.ftest ? { acked: R.ftest.acked, n: R.ftest.n, afterCm: R.ftest.afterCm, marks: R.ftest.marks, sec: R.ftest.ms / 1000, leftMs: R.ftest.acked ? Math.max(0, R.ftest.at + R.ftest.ms - now) : null, by: R.ftest.by } : null,
        ftLast: R.ftLast || null,
        lastTag: R.lastTag, lastTagAt: R.lastTagAt, lastTagAgo: R.lastTagAt ? Math.round((now - R.lastTagAt) / 1000) : null,
        lastTagNode: R.lastTag ? (byTag(R.lastTag) || {}).id || null : null,
      },
      cal: { pcts: MOVE_PCTS, def: MOVE_PCT, at: Object.fromEntries(MOVE_PCTS.map((p) => [p, calAt(p)])) },
      trim: S.trim, bump: S.bump, battCfg: S.batt, line: S.line,
      me: { canCall: !!canEdit(u), canSummon: canSummon(u), admin: !!isAdmin(u) },
    });
  });

  const needUser = (req, res) => {
    const u = reqUser(req);
    if (!canEdit(u)) { res.status(401).json({ error: "ต้องเข้าสู่ระบบก่อน (บัญชีพนักงาน)" }); return null; }
    return u;
  };
  const reply = (res, err) => (err ? res.status(400).json({ error: err }) : res.json({ ok: true }));
  const needSummon = (req, res) => {
    const u = reqUser(req);
    if (!canSummon(u)) { res.status(401).json({ error: "ต้องเข้าสู่ระบบก่อน (บัญชีพนักงาน / Production ที่อนุมัติแล้ว)" }); return null; }
    return u;
  };

  app.post("/api/robot/call", (req, res) => { const u = needSummon(req, res); if (u) reply(res, addCall(String((req.body || {}).node || ""), signName(u))); });
  app.delete("/api/robot/call/:id", (req, res) => {
    if (!needSummon(req, res)) return;
    const i = S.calls.findIndex((c) => c.id === req.params.id);
    if (i < 0) return res.status(404).json({ error: "ไม่พบคิวนี้ (อาจถูกยกเลิก/รถไปถึงแล้ว)" });
    const [c] = S.calls.splice(i, 1);
    persist();
    // รถกำลังไปหาคิวที่ถูกยกเลิก → ไปคิวถัดไป / กลับจุดเริ่มต้น
    if (R.job && R.job.kind === "call" && R.job.node === c.node) { if (!dispatchNext()) goHome("ยกเลิกคิว"); }
    ping(); res.json({ ok: true });
  });
  app.post("/api/robot/goto", (req, res) => {
    const u = needUser(req, res); if (!u) return;
    const n = N(String((req.body || {}).node || ""));
    if (!n) return res.status(400).json({ error: "ไม่พบจุดนี้ในแผนที่" });
    if (!online()) return res.status(400).json({ error: "รถขาดการติดต่อ — เปิดรถ/เช็ค WiFi ก่อน" });
    if (R.prog) return res.status(400).json({ error: "โปรแกรมบล็อกกำลังทำงาน — กดหยุดโปรแกรมก่อน" });
    reply(res, setJob({ kind: "goto", node: n.id, by: signName(u) }));
  });
  app.post("/api/robot/release", (req, res) => { const u = needSummon(req, res); if (u) reply(res, release(signName(u))); });
  app.post("/api/robot/pause", (req, res) => {
    if (!needUser(req, res)) return;
    R.paused = !!(req.body || {}).on; ping(); res.json({ ok: true });
  });
  // ยกเลิกงาน = รถหยุดทันที ล้างแผน (คิวเรียกยังอยู่)
  /* ปุ่มบังคับรถจากหน้าเว็บ (ทดสอบมอเตอร์/ย้ายรถ ก่อนมีเซนเซอร์) — กดค้างส่งซ้ำ · dir "S" = หยุดทันที
   * ห้ามระหว่างมีงาน (ยกเลิกงานก่อน) · บังคับแล้วรถไม่รู้ว่าอยู่จุดไหน → ล้างตำแหน่ง ต้องกด "รถอยู่ตรงนี้" ใหม่ */
  app.post("/api/robot/jog", (req, res) => {
    const u = needUser(req, res); if (!u) return;
    const b = req.body || {}, dir = String(b.dir || "");
    if (dir === "S") { R.jog = null; return res.json({ ok: true }); }
    if (!JOG_DIRS.includes(dir)) return res.status(400).json({ error: "ทิศไม่ถูกต้อง" });
    if (!online()) return res.status(400).json({ error: "รถขาดการติดต่อ — เปิดรถ/เช็ค WiFi ก่อน" });
    if (R.job) return res.status(400).json({ error: "รถกำลังทำงานอยู่ — กด ✕ ยกเลิกงานก่อนบังคับด้วยมือ" });
    if (R.prog) return res.status(400).json({ error: "โปรแกรมบล็อกกำลังทำงาน — กดหยุดโปรแกรมก่อน" });
    const pct = Math.max(10, Math.min(100, Math.round(Number(b.pct) || 40)));
    if (!R.jog) {
      R.jogBy = signName(u);
      if (S.pos.node) { S.pos = { node: null, prev: null }; R.phase = "idle"; persist(); ping(); }
    }
    R.jog = { dir, pct, until: Date.now() + JOG_MS }; R.move = null;
    res.json({ ok: true });
  });

  /* ขยับตามระยะ: F/B = ซม. · L/R = องศา → เวลา (ms) จาก S.cal · รถจับเวลาเอง (แม่นกว่าให้ server นับ — WiFi หน่วงไม่กระทบ)
   * ระยะจริงคลาดได้ตามแบต/พื้น/น้ำหนัก — เทียบใหม่ด้วย /api/robot/cal */
  app.post("/api/robot/move", (req, res) => {
    const u = needUser(req, res); if (!u) return;
    const b = req.body || {};
    if (R.prog) return res.status(400).json({ error: "โปรแกรมบล็อกกำลังทำงาน — กดหยุดโปรแกรมก่อน" });
    const err = startMove(String(b.dir || ""), Number(b.amount), b.pct);
    if (err) return res.status(400).json({ error: err });
    res.json({ ok: true, ms: R.move.ms });
  });
  function startMove(dir, amount, pctIn) {   // ใช้ทั้งปุ่ม 📏 และโปรแกรมบล็อก
    if (!["F", "B", "L", "R"].includes(dir)) return "ทิศไม่ถูกต้อง";
    if (!(amount > 0)) return "ใส่ระยะ/มุมมากกว่า 0";
    if (!online()) return "รถขาดการติดต่อ — เปิดรถ/เช็ค WiFi ก่อน";
    if (R.job) return "รถกำลังทำงานอยู่ — กด ✕ ยกเลิกงานก่อน";
    const turn = dir === "L" || dir === "R";
    const pct = pctOf(pctIn), c = calAt(pct);
    const ms = Math.round(amount / (turn ? c.degPerS : c.cmPerS) * 1000);
    if (ms > MOVE_MAX_MS) return "ไกลเกินไป (เกิน 1 ชม.) — เช็คตัวเลข/หน่วย";
    R.jog = null;
    R.move = { seq: (Date.now() + Math.floor(Math.random() * 1000)) % 1e9, dir, pct, ms, amount, at: Date.now(), acked: false };
    if (S.pos.node) { S.pos = { node: null, prev: null }; R.phase = "idle"; persist(); }
    ping();
    return null;
  }
  app.post("/api/robot/move/stop", (req, res) => {
    if (!needUser(req, res)) return;
    R.move = null; R.jog = null; ftStop(); ping(); res.json({ ok: true });
  });
  // เทียบระยะ: สั่งไป asked แต่วัดได้จริง got → ปรับอัตรา (ซม./วิ หรือ องศา/วิ) ตามสัดส่วน — คนที่บังคับรถได้
  app.post("/api/robot/cal", (req, res) => {
    if (!needUser(req, res)) return;   // 24 พ.ย.: เปิดให้คนที่บังคับรถได้ (เดิมแอดมิน — คนตั้งรถหน้างานไม่ใช่แอดมิน) · audit จดชื่อทุกครั้ง
    const b = req.body || {}, k = b.kind === "turn" ? "degPerS" : "cmPerS", asked = Number(b.asked), got = Number(b.got);
    const pct = MOVE_PCTS.includes(+b.pct) ? +b.pct : MOVE_PCT;
    if (b.reset) S.cal = { [MOVE_PCT]: { ...CAL_DEF } };
    else {
      if (!(asked > 0) || !(got > 0)) return res.status(400).json({ error: "ใส่ระยะที่สั่ง และระยะที่วัดได้จริง (มากกว่า 0)" });
      const c = calAt(pct); delete c.est;   // ความแรงที่ยังไม่เคยเทียบ = เริ่มจากค่าประมาณ แล้วกลายเป็นค่าเทียบของตัวเอง
      c[k] = Math.max(1, Math.min(1000, Math.round(c[k] * got / asked * 100) / 100));
      S.cal[pct] = c;
    }
    persist(); ping(); res.json({ ok: true });
  });
  // ปรับล้อให้วิ่งตรง (24 พ.ย. 2026): TRIM ซ้าย/ขวา 0.5–1.0 → รถได้ค่าใหม่รอบ sync ถัดไป ไม่ต้องลงโปรแกรมใหม่ — คนที่บังคับรถได้
  app.post("/api/robot/trim", (req, res) => {
    if (!needUser(req, res)) return;
    const b = req.body || {}, cl = (x, d) => (Number.isFinite(+x) ? Math.max(0.5, Math.min(1, Math.round(+x * 1000) / 1000)) : d);
    S.trim = b.reset ? { ...TRIM_DEF } : { L: cl(b.L, S.trim.L), R: cl(b.R, S.trim.R) }; S.trimSet = !b.reset;
    persist(); ping(); res.json({ ok: true, trim: S.trim });
  });

  // กันชน: ระยะหยุด (ซม.) · 0 = ปิด — คนที่บังคับรถได้
  app.post("/api/robot/bump", (req, res) => {
    if (!needUser(req, res)) return;
    const b = req.body || {}, v = Math.round(Number(b.stopCm));
    if (!(v >= 0 && v <= 200)) return res.status(400).json({ error: "ระยะหยุด 0–200 ซม. (0 = ปิดกันชน)" });
    S.bump = { stopCm: v, pir: b.pir == null ? S.bump.pir : !!b.pir }; persist(); ping(); res.json({ ok: true });
  });
  // แบต: โวลต์เต็ม/หมด + % ที่ให้กลับจุดเริ่มต้น (0 = ไม่กลับเอง) — คนที่บังคับรถได้
  app.post("/api/robot/batt", (req, res) => {
    if (!needUser(req, res)) return;
    const b = req.body || {};
    if (b.reset) S.batt = { ...BATT_DEF };
    else {
      const full = Number(b.full), empty = Number(b.empty), low = Math.round(Number(b.low));
      if (!(full > empty && empty >= 5 && full <= 60)) return res.status(400).json({ error: "โวลต์แบตเต็มต้องมากกว่าตอนหมด (5–60 V)" });
      if (!(low >= 0 && low <= 80)) return res.status(400).json({ error: "% แบตต่ำ 0–80 (0 = ไม่กลับเอง)" });
      S.batt = { full: Math.round(full * 10) / 10, empty: Math.round(empty * 10) / 10, low };
    }
    R.lowSince = 0; persist(); ping(); res.json({ ok: true });
  });

  app.post("/api/robot/cancel", (req, res) => {
    if (!needUser(req, res)) return;
    if (R.prog) progEnd("หยุด (กดยกเลิกงาน)", true);
    R.job = null; R.plan = null; R.phase = "idle"; R.msg = ""; ftStop(); ping(); res.json({ ok: true });
  });

  /* 🧲 ทดสอบวิ่งตามเทป (26 พ.ย. 2026) — ดูว่ารถวิ่งตามเทปตรงไหม ไม่ต้องมีแผนที่ · คนที่บังคับรถได้
   * รถวิ่งความเร็วปกติของงานจริง หยุดเอง: ครบเวลา (≤ 2 นาที) / เทปหมด / ถึงแถบขวางที่ N (0 = ไม่หยุดที่แถบ แค่นับ) / ■ หยุด / เน็ตหลุด */
  app.post("/api/robot/follow", (req, res) => {
    const u = needUser(req, res); if (!u) return;
    const b = req.body || {};
    if (!online()) return res.status(400).json({ error: "รถขาดการติดต่อ — เปิดรถ/เช็ค WiFi ก่อน" });
    if (R.job) return res.status(400).json({ error: "รถกำลังทำงานอยู่ — กด ✕ ยกเลิกงานก่อน" });
    if (R.prog) return res.status(400).json({ error: "โปรแกรมบล็อกกำลังทำงาน — กดหยุดโปรแกรมก่อน" });
    if (/^robot-[12]$/.test(R.fw)) return res.status(400).json({ error: "โปรแกรมในรถยังเป็นตัวเก่า — ต้องลงโปรแกรมรถตัวใหม่ (robot-3) ก่อน" });
    const sec = Math.max(3, Math.min(FT_MAX_S, Math.round(Number(b.sec) || 30)));
    const n = Math.max(0, Math.min(99, Math.round(Number(b.n) || 0)));
    const afterCm = n ? Math.max(0, Math.min(2000, Math.round(Number(b.afterCm) || 0))) : 0;   // ถึงแถบที่ N แล้ววิ่งต่ออีกกี่ ซม. (ประมาณจากค่าเทียบระยะที่ความเร็ววิ่งตามเทป)
    const afterMs = afterCm ? Math.min(120000, Math.round(afterCm / calAt(S.line.pct).cmPerS * 1000)) : 0;
    R.jog = null; R.move = null;
    R.ftest = { seq: (Date.now() + Math.floor(Math.random() * 1000)) % 1e9, ms: sec * 1000, n, afterCm, afterMs, marks: 0, at: Date.now(), acked: false, by: signName(u) };
    if (S.pos.node) { S.pos = { node: null, prev: null }; R.phase = "idle"; persist(); }
    ping(); res.json({ ok: true });
  });
  // ตั้งค่าวิ่งตามเทป: ความเร็ว % · KP/KD · เจอเทปเฉียงหัน 90° — คนที่บังคับรถได้ · รถได้ค่าใหม่รอบ sync ถัดไป
  app.post("/api/robot/line", (req, res) => {
    if (!needUser(req, res)) return;
    const b = req.body || {};
    if (b.reset) S.line = { ...LINE_DEF };
    else {
      const pct = Math.round(Number(b.pct ?? S.line.pct)), kp = Number(b.kp ?? S.line.kp), kd = Number(b.kd ?? S.line.kd);
      if (!(pct >= 10 && pct <= 100)) return res.status(400).json({ error: "ความเร็ว 10–100%" });
      if (!(kp > 0 && kp <= 200) || !(kd >= 0 && kd <= 200)) return res.status(400).json({ error: "KP 0.1–200 · KD 0–200" });
      S.line = { pct, kp: Math.round(kp * 10) / 10, kd: Math.round(kd * 10) / 10, turn90: b.turn90 == null ? S.line.turn90 : !!b.turn90 };
    }
    persist(); ping(); res.json({ ok: true });
  });
  app.post("/api/robot/follow/stop", (req, res) => {
    if (!needUser(req, res)) return;
    ftStop(); ping(); res.json({ ok: true });
  });
  // กดหยุดกลางรอบ = จดผลไว้ให้หน้าเว็บ (รถส่ง ft=0 แล้วหยุดเองรอบ sync ถัดไป)
  function ftStop() {
    const ft = R.ftest; if (!ft) return;
    R.ftLast = { why: "X", label: FT_WHY.X, marks: ft.marks, sec: ft.acked ? Math.round((Date.now() - ft.at) / 1000) : 0, by: ft.by, at: Date.now() };
    R.ftest = null;
  }

  /* โปรแกรมบล็อก: เก็บ (S.progs) · รัน · หยุด — คนที่บังคับรถได้ */
  app.get("/api/robot/progs", (req, res) => res.json(S.progs.map((p) => ({ id: p.id, name: p.name, by: p.by, at: p.at, ws: p.ws }))));
  app.post("/api/robot/progs", (req, res) => {
    const u = needUser(req, res); if (!u) return;
    const b = req.body || {}, name = String(b.name || "").trim().slice(0, 40);
    if (!name) return res.status(400).json({ error: "ตั้งชื่อโปรแกรมก่อน" });
    if (!b.ws || typeof b.ws !== "object" || JSON.stringify(b.ws).length > 200000) return res.status(400).json({ error: "โปรแกรมใหญ่เกินไป" });
    let ast; try { ast = cleanProg(b.ast); } catch (e) { return res.status(400).json({ error: e.message }); }
    let p = S.progs.find((x) => x.id === b.id) || S.progs.find((x) => x.name === name);
    if (!p) {
      if (S.progs.length >= PROGS_MAX) return res.status(400).json({ error: `เก็บได้ ${PROGS_MAX} โปรแกรม — ลบอันเก่าก่อน` });
      p = { id: crypto.randomBytes(4).toString("hex") }; S.progs.push(p);
    }
    Object.assign(p, { name, ws: b.ws, ast, by: signName(u), at: Date.now() });
    persist(); ping(); res.json({ ok: true, id: p.id });
  });
  app.delete("/api/robot/progs/:id", (req, res) => {
    if (!needUser(req, res)) return;
    const i = S.progs.findIndex((p) => p.id === req.params.id);
    if (i < 0) return res.status(404).json({ error: "ไม่พบโปรแกรมนี้" });
    S.progs.splice(i, 1); persist(); ping(); res.json({ ok: true });
  });
  app.post("/api/robot/prog/run", (req, res) => {
    const u = needUser(req, res); if (!u) return;
    const b = req.body || {};
    let ast; try { ast = cleanProg(b.ast); } catch (e) { return res.status(400).json({ error: e.message }); }
    reply(res, progStart(ast, String(b.name || "ไม่มีชื่อ").trim().slice(0, 40) || "ไม่มีชื่อ", signName(u)));
  });
  app.post("/api/robot/prog/stop", (req, res) => {
    if (!needUser(req, res)) return;
    if (R.prog) progEnd("หยุด (กดหยุดโปรแกรม)", true);
    res.json({ ok: true });
  });
  // บอกเว็บว่ารถอยู่จุดไหน หันหัวไปทางไหน (ตอนเพิ่งวางรถ / ย้ายรถด้วยมือ)
  app.post("/api/robot/here", (req, res) => {
    if (!needUser(req, res)) return;
    const b = req.body || {}, n = N(String(b.node || ""));
    if (!n) return res.status(400).json({ error: "ไม่พบจุดนี้ในแผนที่" });
    // หันหัวไปทาง facing = มาจากอีกฝั่ง → prev = เพื่อนบ้านอีกตัว (มีตัวเดียวถึงรู้แน่)
    // ไม่รู้ทิศ = แผนแรกเดาเอา ถ้ารถวิ่งผิดทางจะเจอแท็กนอกเส้นทาง แล้ว server คิดแผนใหม่ให้เอง
    const facing = String(b.facing || "");
    const others = out(n.id).filter((m) => m !== facing);
    S.pos = { node: n.id, prev: facing && out(n.id).includes(facing) && others.length === 1 ? others[0] : null };
    R.job = null; R.plan = null; R.phase = n.home ? "home" : "idle";
    persist(); ping(); res.json({ ok: true });
  });

  // แก้แผนที่ — แอดมินเท่านั้น · ver กันสองคนแก้ทับกัน
  app.put("/api/robot/map", (req, res) => {
    const u = reqUser(req);
    if (!isAdmin(u)) return res.status(403).json({ error: "แก้แผนที่ได้เฉพาะผู้ดูแลระบบ" });
    const b = req.body || {};
    if (+b.ver !== S.ver) return res.status(409).json({ error: "มีคนแก้แผนที่ไปก่อนแล้ว — โหลดหน้าใหม่แล้วแก้อีกรอบ" });
    const m = b.map || {};
    const w = Math.max(2, Math.min(500, Number(m.w) || 30)), h = Math.max(2, Math.min(500, Number(m.h) || 15));
    const nodes = [], ids = new Set(), tags = new Set(), hmis = new Set();
    let homes = 0;
    for (const x of Array.isArray(m.nodes) ? m.nodes.slice(0, MAX_NODES) : []) {
      const id = String(x.id || "").replace(/[^\w-]/g, "").slice(0, 20);
      if (!id || ids.has(id)) return res.status(400).json({ error: "รหัสจุดซ้ำ/ว่าง" });
      ids.add(id);
      const name = String(x.name || "").trim().slice(0, 40);
      const tag = cleanTag(x.tag);
      if (tag && tags.has(tag)) return res.status(400).json({ error: `แท็ก ${tag} ผูกกับหลายจุด — แท็กหนึ่งใบใช้ได้จุดเดียว` });
      if (tag) tags.add(tag);
      const station = !!x.station || !!x.home;
      let hmi = station ? Math.max(0, Math.min(90, parseInt(x.hmi, 10) || 0)) : 0;
      if (hmi && hmis.has(hmi)) return res.status(400).json({ error: `หมายเลขปุ่มบนจอ ${hmi} ซ้ำกันหลายจุด` });
      if (hmi) hmis.add(hmi);
      if (x.home) homes++;
      if (station && !name) return res.status(400).json({ error: "จุดรับ-ส่งต้องมีชื่อ" });
      nodes.push({ id, name, x: Math.max(0, Math.min(w, Math.round((+x.x || 0) * 100) / 100)), y: Math.max(0, Math.min(h, Math.round((+x.y || 0) * 100) / 100)),
        tag, mark: !!x.mark, station, home: !!x.home, hmi });
    }
    if (homes > 1) return res.status(400).json({ error: "จุดเริ่มต้นมีได้จุดเดียว" });
    const edges = [], ek = new Set();
    for (const e of Array.isArray(m.edges) ? m.edges : []) {
      const a = String(e.a || ""), c = String(e.b || "");
      if (!ids.has(a) || !ids.has(c) || a === c) continue;
      const k = [a, c].sort().join("|");
      if (ek.has(k)) continue;
      ek.add(k);
      edges.push({ a, b: c, oneway: !!e.oneway });
    }
    S.map = { w, h, nodes, edges };
    if (Number(b.speed) > 0) S.speed = Math.min(2, Number(b.speed));
    S.ver++;
    // จุดที่ถูกลบ — ล้างตำแหน่ง/คิว/งานที่อ้างถึง
    if (S.pos.node && !ids.has(S.pos.node)) S.pos = { node: null, prev: null };
    if (S.pos.prev && !ids.has(S.pos.prev)) S.pos.prev = null;
    S.calls = S.calls.filter((c) => ids.has(c.node));
    if (R.job && !ids.has(R.job.node)) { R.job = null; R.plan = null; R.phase = "idle"; }
    persist(); ping();
    res.json({ ok: true, ver: S.ver });
  });

  return { makePlan, route, actAt, state: () => ({ S, R }) };
};
