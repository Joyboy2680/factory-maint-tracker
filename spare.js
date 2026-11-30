// ============ Spare Part module ============
// แยกออกมาจาก server.js (เดิมกระจายอยู่หลายจุดในไฟล์เดียวกัน ~5000 บรรทัด)
// เก็บ state, การอ่าน/เขียน DB, และ route ทั้งหมดของฟีเจอร์ Spare Part ไว้ที่นี่
// เรียกใช้จาก server.js ด้วย: const spareApi = require("./spare.js")(app, deps);
// deps ที่ต้องส่งเข้ามา: { db, USE_SQLITE, store, save, reqUser, isAdmin, canEdit, xlSheet, xlDate,
//                        ZONE_CODES, DEFAULT_ZONE }  <- 2 ตัวหลังใช้แยกข้อมูลอะไหล่ตามโซน
// สิ่งที่ module นี้คืนกลับไปให้ server.js ใช้ต่อ (สำหรับเมลเตือนประจำสัปดาห์ที่รวม
// ข้อมูล Spare Part + Shift Change เข้าด้วยกัน — เป็น feature ข้ามโมดูล เลยยังอยู่ที่ server.js):
//   getSpare(), partState(), partMin(), partLead(), LOW_STOCK_AT, SPARE_GROUP_LABEL,
//   spareMailTransporter(), escHtml()
const fs = require("fs");
const path = require("path");
const { shrinkImage, thumbImages } = require("./img_shrink");   // ย่อรูปอะไหล่ใน worker (16 พ.ย. 2026)
const { rowStore } = require("./rowstore");         // ประวัติเบิก/ใบสั่ง แถวละรายการ (16 พ.ย. 2026)
const express = require("express");
const ExcelJS = require("exceljs");
let nodemailer = null;
try { nodemailer = require("nodemailer"); } catch {}

const SPARE_GROUPS = ["AUTO1", "AUTO2", "EOL", "COMMU", "BOTH"];
const SPARE_GROUP_LABEL = { AUTO1: "AUTOMATION 1", AUTO2: "AUTOMATION 2", EOL: "EOL", COMMU: "COMMU", BOTH: "ใช้ได้ทั้ง 2 ไลน์" };

/* ---------- เกณฑ์ "ใกล้หมด" ----------
 * เดิมใช้ตัวเลขเดียวกันหมด (3) ซึ่งไม่ตรงกับของจริง — บางชิ้นนานๆ เปลี่ยนที
 * ตอนนี้ตั้ง "ขั้นต่ำ" (min) ของแต่ละชิ้นได้เอง ถ้าไม่ตั้งไว้ค่อยใช้ค่ากลาง
 * lead = รอของกี่วันหลังสั่ง (ใช้เตือนว่าต้องรีบสั่ง) */
const LOW_STOCK_AT = 3;                       // ค่ากลาง ใช้เฉพาะชิ้นที่ยังไม่ได้ตั้งขั้นต่ำ
const partMin  = (p) => (+p.min > 0 ? +p.min : LOW_STOCK_AT);
const partLead = (p) => (+p.lead > 0 ? +p.lead : 0);
// สถานะ: out = หมด, low = ถึง/ต่ำกว่าขั้นต่ำ, ok = ปกติ
function partState(p) {
  if (p.retired) return "retired";        // เลิกใช้แล้ว — ไม่ต้องเตือน ไม่ต้องสั่งเพิ่ม
  if (!p.qty) return "out";
  return p.qty <= partMin(p) ? "low" : "ok";
}
function escHtml(s) { return (s == null ? "" : String(s)).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

module.exports = function registerSpare(app, deps) {
  const { db, USE_SQLITE, store, save, reqUser, isAdmin, canEdit, xlSheet, xlDate } = deps;
  // ตัวช่วยวาดเมล (โครงเดียวกับเมลอื่นในระบบ) — server.js ส่งมาให้ ดู mailShell ใน server.js
  const mailUI = deps.mailUI || {};

  /* ---------- ZONE ----------
   * อะไหล่ของแต่ละโซนแยกกัน — เก็บ zone ไว้ในตัว part/order/history เลย
   * ของเก่าที่ไม่มี zone ถือว่าเป็นโซนแรก (AUTOMATION) — ดู migrate ใน loadSpare()
   * หน้าเว็บส่ง ?zone= มาทุก request (public/spare.js เติมให้อัตโนมัติ)
   * zone=ALL = ทุกโซน (ใช้กับเมลสรุปรายสัปดาห์/export รวม) */
  const ZONE_CODES = deps.ZONE_CODES || [];
  const DEFAULT_ZONE = deps.DEFAULT_ZONE || ZONE_CODES[0] || "AUTOMATION";
  const zoneOf = (req) => {
    const z = String((req.query && req.query.zone) || (req.body && req.body.zone) || "").trim().toUpperCase();
    if (z === "ALL") return "ALL";
    return ZONE_CODES.includes(z) ? z : DEFAULT_ZONE;
  };
  // พื้นที่ที่เปลี่ยนชื่อทีหลัง (ISIS -> SIS) — ใช้ไล่แก้ข้อมูลเก่าใน loadSpare()
  const ZONE_RENAMED = deps.ZONE_RENAMED || {};

  /* กลุ่ม/ไลน์ของอะไหล่ แยกตามพื้นที่ — server.js เป็นคนกำหนด (ZONE_SPARE_GROUPS)
   * AUTOMATION 1/2, EOL, COMMU เป็นชื่อไลน์ของ AUTOMATION ล้วนๆ พื้นที่อื่นไม่มี
   * พื้นที่ที่ได้ลิสต์ว่าง = ไม่แบ่งไลน์ อะไหล่จะไม่มี group และหน้าเว็บซ่อน UI เรื่องกลุ่มทิ้ง */
  const ZONE_SPARE_GROUPS = deps.ZONE_SPARE_GROUPS || {};
  /* ไลน์ที่หัวหน้าเพิ่มเองจากหน้าเว็บ (30 ต.ค. 2026 — หน้างาน: "ทำให้สามารถเพิ่มมาได้อีก Zone ใน Spare part" = แท็บไลน์)
   * spare.lines = { <พื้นที่>: [{code:"L1", label:"AUTO 3"}] } เก็บใน spare_kv "lines" · รหัส L<n> ไม่ซ้ำในพื้นที่ ไม่ใช้ซ้ำหลังลบ
   * ต่อท้ายไลน์ที่ server.js กำหนด ก่อน BOTH · พื้นที่ที่ไม่เคยแบ่งไลน์ (SIS ฯลฯ) เพิ่มไลน์แรก = เริ่มแบ่งไลน์ (ได้ BOTH มาด้วย)
   * ⚠ ไลน์ของ server.js (AUTO1/AUTO2/EOL/COMMU) แก้/ลบจากเว็บไม่ได้ — ป้ายสีและรหัสฝังอยู่หลายที่ */
  const customLines = (z) => ((spare.lines || {})[z] || []);
  const groupsOfZone = (z) => {
    if (z === "ALL") return SPARE_GROUPS;                            // มุมมองรวมทุกโซน
    const g = ZONE_SPARE_GROUPS[z];
    const base = Array.isArray(g) ? g : SPARE_GROUPS;                // โซนที่ยังไม่ได้ระบุ = ของเดิม
    const extra = customLines(z).map((l) => l.code);
    return extra.length ? [...base.filter((c) => c !== "BOTH"), ...extra, "BOTH"] : base;
  };
  // ชื่อไลน์ — เพิ่มไลน์เองแล้ว "ใช้ได้ทั้ง 2 ไลน์" ไม่จริงอีกต่อไป จึงเป็น "ใช้ได้ทุกไลน์"
  const groupLabel = (z, c) => {
    const l = customLines(z).find((x) => x.code === c);
    if (l) return l.label;
    if (c === "BOTH" && customLines(z).length) return "ใช้ได้ทุกไลน์";
    return SPARE_GROUP_LABEL[c] || c || "";
  };
  const groupLabelOf = (p) => (p && p.group ? groupLabel(zOf(p), p.group) : "");
  /* ใบสั่งซื้อ o.line = รหัสไลน์ชุดเดียวกับแท็บ (30 ต.ค. 2026) · ใบก่อนหน้านั้นเก็บ "Automation1"/"Automation2" — อ่านเป็น AUTO1/AUTO2
   * "" = พื้นที่ที่ไม่แบ่งไลน์ */
  const LEGACY_LINE = { Automation1: "AUTO1", Automation2: "AUTO2" };
  const orderLine = (o) => LEGACY_LINE[o.line] || o.line || "";
  const orderLineLabel = (o) => { const c = orderLine(o); return c ? groupLabel(zOf(o), c) : ""; };
  const zoneHasGroups = (z) => groupsOfZone(z).length > 0;
  // ตรวจกลุ่มที่ส่งมาให้เข้ากับโซน — โซนที่ไม่แบ่งไลน์จะได้ "" (ไม่มีกลุ่ม) เสมอ
  const groupForZone = (z, g) => {
    const allow = groupsOfZone(z);
    if (!allow.length) return "";
    return allow.includes(g) ? g : (allow.includes("BOTH") ? "BOTH" : allow[0]);
  };

  const zOf = (x) => (x && x.zone) || DEFAULT_ZONE;                  // โซนของข้อมูลหนึ่งแถว
  const inZ = (x, z) => z === "ALL" || zOf(x) === z;                 // อยู่ในโซนที่ขอมั้ย
  const zParts   = (z) => spare.parts.filter((p) => inZ(p, z));
  const zOrders  = (z) => spare.orders.filter((o) => inZ(o, z));
  const zHistory = (z) => spare.history.filter((h) => inZ(h, z));

  const SPARE_FILE = path.join(__dirname, "spare_data.json");
  const SPARE_IMG_DIR = path.join(__dirname, "spare_images");
  if (!fs.existsSync(SPARE_IMG_DIR)) fs.mkdirSync(SPARE_IMG_DIR, { recursive: true });
  app.use("/spare_images", express.static(SPARE_IMG_DIR));

  let spare = { parts: [], orders: [], history: [], seq: 0 };
  let histRows = null, orderRows = null;   // rowStore ของประวัติเบิก / ใบสั่งซื้อ (SQLite เท่านั้น)
  let repRows = null;                      // rowStore ของใบส่งซ่อม / Calibration (28 พ.ย. 2026)
  const kvSaved = new Map();               // spare_kv ที่เขียนไว้ล่าสุด — ไม่เปลี่ยนไม่เขียนซ้ำ
  function defaultSpareMailCfg() {
    return {
      to: "", cc: "",
      subject: "แจ้งสั่งซื้ออะไหล่ Spare Part (ใกล้หมด/หมด)",
      greeting: "สวัสดีครับพี่คิว",
      intro: "พอดีว่าของใน Spare Part ชิ้นนี้ใกล้หมดหรือหมดแล้ว จึงอยากทำการสั่งเพิ่ม",
      footer: "ขอบคุณครับ",
      attachImages: true,
    };
  }
  function loadSpare() {
    if (USE_SQLITE) {
      db.exec("CREATE TABLE IF NOT EXISTS spare_kv (k TEXT PRIMARY KEY, v TEXT);");
      // ย้ายจาก spare_data.json ถ้ายังไม่เคย
      const has = db.prepare("SELECT COUNT(*) c FROM spare_kv").get().c;
      if (!has && fs.existsSync(SPARE_FILE)) {
        try {
          const old = JSON.parse(fs.readFileSync(SPARE_FILE, "utf8"));
          const ins = db.prepare("INSERT OR REPLACE INTO spare_kv(k,v) VALUES(?,?)");
          ["parts", "orders", "history", "seq"].forEach((k) => ins.run(k, JSON.stringify(old[k] !== undefined ? old[k] : (k === "seq" ? 0 : []))));
          try { fs.renameSync(SPARE_FILE, SPARE_FILE + ".migrated"); } catch {}
        } catch {}
      }
      const kv = {};
      db.prepare("SELECT k,v FROM spare_kv").all().forEach((row) => { try { kv[row.k] = JSON.parse(row.v); kvSaved.set(row.k, row.v); } catch {} });
      /* ประวัติเบิก + ใบสั่งซื้อ แถวละรายการ (16 พ.ย. 2026 — มองอนาคต 10 ปี: เบิกทุกวันทั้งโรงงาน = หลายหมื่นรายการ
       * เดิมเขียนใหม่ทั้งก้อนทุกครั้งที่เบิก) · ใหม่สุดอยู่หน้า (unshift) จึงโหลดเรียง id มากไปน้อย
       * ก้อนเดิม spare_kv.history/orders ไม่ลบ ไม่เขียนทับอีก = จุดย้อนกลับ · ดู rowstore.js · อะไหล่ (parts) จำนวนจำกัด ยังเป็นก้อนเดิม */
      histRows = rowStore(db, "spare_hist_rows", { order: "desc" });
      orderRows = rowStore(db, "spare_order_rows", { order: "desc" });
      repRows = rowStore(db, "spare_repair_rows", { order: "desc" });
      kv.history = histRows.load(kv.history || []);
      kv.orders = orderRows.load(kv.orders || []);
      spare = { parts: kv.parts || [], orders: kv.orders || [], history: kv.history || [], seq: kv.seq || 0,
                mailCfg: kv.mailCfg || defaultSpareMailCfg(), lines: kv.lines || {}, linesUsed: kv.linesUsed || {},
                repairs: repRows.load([]) };
    } else {
      try { spare = JSON.parse(fs.readFileSync(SPARE_FILE, "utf8")); }
      catch { spare = { parts: [], orders: [], history: [], seq: 0 }; saveSpare(); }
      spare.parts = spare.parts || []; spare.orders = spare.orders || [];
      spare.history = spare.history || []; spare.seq = spare.seq || spare.parts.length;
      spare.mailCfg = spare.mailCfg || defaultSpareMailCfg();
      spare.lines = spare.lines || {}; spare.linesUsed = spare.linesUsed || {};
      spare.repairs = spare.repairs || [];
    }
    // ของเก่า (ก่อนแยกโซน) ทั้งหมดเป็นของโซนแรก — เขียน zone ลงไปครั้งเดียวจบ
    // และไล่เปลี่ยนรหัสพื้นที่ที่ถูกเปลี่ยนชื่อทีหลัง (ISIS -> SIS) ให้ด้วย
    let zfix = 0, zren = 0;
    ["parts", "orders", "history"].forEach((k) => {
      (spare[k] || []).forEach((x) => {
        if (!x.zone) { x.zone = DEFAULT_ZONE; zfix++; return; }
        const nz = ZONE_RENAMED[x.zone];
        if (nz) { x.zone = nz; zren++; }
      });
    });
    if (zfix || zren) saveSpare();
    if (zfix) console.log(`[spare] ตั้งโซน ${DEFAULT_ZONE} ให้ข้อมูลเก่า ${zfix} รายการ`);
    if (zren) console.log(`[spare] เปลี่ยนรหัสพื้นที่เดิมให้ ${zren} รายการ (ISIS → SIS)`);
    // อะไหล่เก่าที่ยังไม่มีกลุ่ม -> ตั้งเป็น "ใช้ได้ทั้ง 2 ไลน์" (BOTH) — ทำทั้ง SQLite และ JSON
    // เฉพาะพื้นที่ที่ยังแบ่งไลน์ พื้นที่อย่าง SIS/BOSCH ไม่มีไลน์ จึงปล่อยให้ไม่มีกลุ่ม
    let fixed = 0;
    (spare.parts || []).forEach((p) => {
      if (!zoneHasGroups(zOf(p))) { if (p.group) { p.group = ""; fixed++; } return; }
      if (!p.group) { p.group = "BOTH"; fixed++; }
    });
    if (fixed) { saveSpare(); console.log(`[spare] ตั้งกลุ่มเริ่มต้นให้อะไหล่ ${fixed} รายการ`); }
  }
  /* ch = { history: [id ที่เพิ่ม/แก้], orders: [id] } (เร็ว) · ไม่ส่ง = เทียบทุกรายการ (ถูกเสมอ) */
  function saveSpare(ch) {
    if (USE_SQLITE) {
      const ins = db.prepare("INSERT OR REPLACE INTO spare_kv(k,v) VALUES(?,?)");
      if (histRows) histRows.save(spare.history, ch && ch.history);
      if (orderRows) orderRows.save(spare.orders, ch && ch.orders);
      if (repRows) repRows.save(spare.repairs || [], ch && ch.repairs);
      const put = (k, v) => { const j = JSON.stringify(v); if (kvSaved.get(k) !== j) { ins.run(k, j); kvSaved.set(k, j); } };
      ["parts", "seq", "mailCfg"].forEach((k) => put(k, spare[k]));
      if (!histRows) put("history", spare.history);
      if (!orderRows) put("orders", spare.orders);
      ["lines", "linesUsed"].forEach((k) => put(k, spare[k] || {}));   // แท็บไลน์ที่เพิ่มจากเว็บ
    } else {
      fs.writeFileSync(SPARE_FILE, JSON.stringify(spare, null, 1), "utf8");
    }
    // 5 ต.ค. 2026: บอกทุกจอที่เปิดหน้า Spare อยู่ให้โหลดใหม่ (livesync.js) — เดิมไม่มี เบิกจากมือถือแล้วจออื่นยังเห็นของเก่า
    if (typeof deps.broadcast === "function") deps.broadcast();
  }

  /* ส่ง token มาแต่หาคนไม่เจอ = session หมดอายุ (ไม่ได้ใช้งาน 30 นาที) → 401 relogin (30 ต.ค. 2026)
   * เดิมตอบ 403 "ผู้เยี่ยมชมดูได้อย่างเดียว" ทั้งที่จอยังขึ้นชื่อคนนั้น — มือถือที่เปิดค้างกดสั่งซื้อ 3 รอบไม่เข้า เมลก็ไม่ไป
   * หน้าเว็บเห็น relogin แล้วเด้งกล่องเข้าสู่ระบบใหม่ ของในตะกร้า/ฟอร์มยังอยู่ แล้วยิงซ้ำให้เอง */
  const sessionGone = (req, res) => {
    if (!req.headers["x-auth-token"] || reqUser(req)) return false;
    res.status(401).json({ error: "หมดเวลาเข้าใช้ (ไม่ได้ใช้งานเกิน 30 นาที) — เข้าสู่ระบบใหม่", relogin: true });
    return true;
  };
  function spareNeedEdit(req, res, next) {
    if (sessionGone(req, res)) return;
    const u = reqUser(req);
    if (!canEdit(u)) return res.status(403).json({ error: "ผู้เยี่ยมชมดูได้อย่างเดียว — เข้าสู่ระบบเป็นสมาชิกก่อน" });
    // สมาชิกเบิก/สั่งอะไหล่ได้เฉพาะคลังของพื้นที่ตัวเอง (หัวหน้า/ผู้ดูแลทำได้ทุกพื้นที่)
    const z = zoneOf(req);
    if (deps.canEditZone && !deps.canEditZone(u, z))
      return res.status(403).json({ error: deps.zoneDenyMsg ? deps.zoneDenyMsg(u, z) : "ไม่มีสิทธิ์ในพื้นที่นี้", wrongZone: true });
    next();
  }
  /* ---------- สิทธิ์จัดการรายการอะไหล่ (5 ต.ค. 2026) ----------
   * หน้างาน: "ทำให้ member สามารถเพิ่มอะไหล่ได้ จะได้ไม่ต้องมาที่หัวหน้าคนเดียว"
   *   สมาชิก (ในพื้นที่ตัวเอง) = เพิ่มอะไหล่ใหม่ · แก้รหัส/ชื่อ/รูป/ไลน์/ขั้นต่ำ/Lead time · แก้จำนวนคงเหลือตรง ๆ (21 ต.ค. 2026)
   *   หัวหน้า (ในพื้นที่ตัวเอง) / ผู้ดูแล = + เลิกใช้ · ลบ · ย้ายไลน์ · ถอยสถานะ "ได้รับแล้ว"
   * 21 ต.ค. 2026 หน้างาน: "ทำให้ member กรอก spare Part ได้ ตอนนี้เพิ่มได้แต่ใส่จำนวนไม่ได้" — เดิมล็อกไว้เพราะแก้ตรง ๆ
   *   ไม่มีร่องรอย ตอนนี้มีแล้ว: p.qtyEdit {by, at, from, to} บนตัวอะไหล่ + audit.js จดทุกคำขอพร้อมตัวเลข
   * ⚠ เช็คพื้นที่จาก "ตัวอะไหล่" ไม่ใช่ ?zone= ที่หน้าเว็บส่งมา (ส่ง zone ตัวเองพ่วง id ของพื้นที่อื่นได้) */
  const userName = (u) => (u && (u.displayName || u.username)) || "";
  const canZ = (u, z) => !deps.canEditZone || deps.canEditZone(u, z);
  const isLeadIn = (u, z) => !!u && (isAdmin(u) || (u.role === "leader" && canZ(u, z)));
  const zoneDeny = (u, z) => (deps.zoneDenyMsg ? deps.zoneDenyMsg(u, z) : "ไม่มีสิทธิ์ในพื้นที่นี้");
  /* ---------- ตู้ล็อกไฟฟ้า (29 ต.ค. 2026 · locker.js · docs/spare-locker.md) ----------
   * p.cabinet = เลขตู้ที่อะไหล่ชิ้นนี้อยู่ (0/ไม่มี = ไม่ได้อยู่ในตู้ล็อก) · หลายชิ้นอยู่ตู้เดียวกันได้
   * เบิก / เติม / รับของเข้า ส่ง open:true มา = สั่งเปิดตู้ของชิ้นนั้นพร้อมกัน — ระบบตู้ปิดอยู่ = ไม่สนใจ open เลย (ทำงานเหมือนเดิม)
   * ⚠ เบิก/เติม: บอร์ดตู้ออฟไลน์ = 409 **ก่อน** แตะสต็อก — ไม่ให้หักของไปแล้วตู้ไม่เปิด */
  const locker = deps.locker || null;
  /* p.loc = ที่เก็บ พิมพ์เอง เช่น "ตู้ 5 ชั้น 2" (30 ต.ค. 2026 — หน้างาน: "เพิ่มว่าอยู่ตู้ไหนด้วย จะได้ง่ายต่อการหา")
   * ทุกพื้นที่ ไม่ขึ้นกับระบบตู้ล็อก · คนละช่องกับ p.cabinet (เลขตู้ล็อกไฟฟ้าที่สั่งเปิด) */
  const locOf = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 40);
  const cabOf = (v) => { const n = parseInt(v, 10); return n > 0 && n <= 64 ? n : 0; };
  const useCab = (b, p) => !!(b.open && locker && p && p.cabinet && locker.enabled(zOf(p)));
  const cabOffline = (p, what) => ({ error: `ตู้ ${p.cabinet} เปิดไม่ได้ — บอร์ดตู้ไม่ได้ติดต่อเข้ามา · ยังไม่ได้${what} (เอาติ๊ก "เปิดตู้" ออกถ้าจะบันทึกอย่างเดียว)`, offline: true });
  function spareNeedLead(req, res, next) {
    if (sessionGone(req, res)) return;
    const u = reqUser(req), z = zoneOf(req);
    if (!isLeadIn(u, z)) return res.status(403).json({ error: "เฉพาะหัวหน้าของพื้นที่นี้ / ผู้ดูแลระบบ" });
    next();
  }
  function spareNeedAdmin(req, res, next) {
    if (sessionGone(req, res)) return;
    if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบเท่านั้น" });
    next();
  }

  // เส้นทาง GET "/spare" (หน้า spare.html) ยังลงทะเบียนที่ server.js รวมกับหน้าอื่นๆ
  // (/, /automation, /traceability, ...) ตามธรรมเนียมเดิมของไฟล์ ไม่ได้ย้ายมาที่นี่

  // ===== QR: เซฟรูป QR ลงโฟลเดอร์ Network (เฉพาะผู้ดูแลระบบ) =====
  // เบราว์เซอร์สร้างรูป QR แล้วส่ง dataURL มา -> server เขียนไฟล์ลง path ที่ตั้งไว้
  app.get("/api/spare/qr-path", (req, res) => {
    if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
    res.json({ ok: true, path: store.spareQrPath || "" });
  });
  app.post("/api/spare/qr-path", (req, res) => {
    if (!isAdmin(reqUser(req))) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
    store.spareQrPath = ((req.body && req.body.path) || "").toString().trim();
    save();
    res.json({ ok: true, path: store.spareQrPath });
  });
  app.post("/api/spare/qr-save", spareNeedAdmin, (req, res) => {
    const b = req.body || {};
    const files = Array.isArray(b.files) ? b.files : [];
    if (!files.length) return res.status(400).json({ error: "ไม่มีรูป QR ส่งมา" });
    const dir = (b.path || store.spareQrPath || "").toString().trim();
    if (!dir) return res.status(400).json({ error: "ยังไม่ได้ตั้งที่อยู่โฟลเดอร์" });
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (e) {
      return res.json({ error: "เข้าโฟลเดอร์ไม่ได้: " + e.message + " — ตรวจสอบว่าเครื่องเซิร์ฟเวอร์เข้าถึง path นี้ได้" });
    }
    let saved = 0; const errs = [];
    files.forEach((f) => {
      try {
        const m = String(f.dataUrl || "").match(/^data:image\/(\w+);base64,(.+)$/);
        if (!m) { errs.push(f.name + ": รูปไม่ถูกต้อง"); return; }
        // กันชื่อไฟล์แปลกๆ (path traversal)
        const safe = String(f.name || "qr").replace(/[\\/:*?"<>|]/g, "_").slice(0, 120);
        fs.writeFileSync(path.join(dir, safe + "." + (m[1] === "jpeg" ? "jpg" : m[1])), Buffer.from(m[2], "base64"));
        saved++;
      } catch (e) { errs.push((f.name || "?") + ": " + e.message); }
    });
    console.log(`[qr] บันทึก QR ${saved} ไฟล์ -> ${dir}`);
    res.json({ ok: true, saved, dir, errors: errs.slice(0, 5) });
  });

  app.get("/api/spare/parts", (req, res) => res.json(zParts(zoneOf(req))));

  /* ค่าคงที่ของหน้า Spare ที่ขึ้นกับพื้นที่ — ตอนนี้มีแค่เรื่องกลุ่ม/ไลน์
   * หน้าเว็บเรียกอันนี้ก่อนวาด แล้วค่อยสร้างแท็บกลุ่ม/ปุ่มย้ายไลน์/ช่องเลือกกลุ่มตามที่ได้มา
   * พื้นที่ที่ไม่แบ่งไลน์ (SIS, BOSCH) จะได้ groups ว่าง = ซ่อน UI เรื่องกลุ่มทั้งหมด */
  app.get("/api/spare/config", (req, res) => {
    const z = zoneOf(req);
    const codes = groupsOfZone(z);
    res.json({
      zone: z,
      hasGroups: codes.length > 0,
      groups: codes.map((c) => ({ code: c, label: groupLabel(z, c),
        custom: customLines(z).some((l) => l.code === c),                 // เพิ่มเองจากเว็บ = เปลี่ยนชื่อ/ลบได้
        n: spare.parts.filter((p) => zOf(p) === z && (p.group || "BOTH") === c).length })),
      locker: locker ? locker.info(z) : { enabled: false, count: 0 },   // ตู้ล็อกไฟฟ้า — enabled:false = หน้าเว็บซ่อนเรื่องตู้ทั้งหมด
    });
  });

  // ===== QR code: ดูข้อมูลอะไหล่ตัวเดียว (เปิดได้ไม่ต้อง login — สำหรับสแกน QR) =====
  app.get("/api/spare/part/:id", (req, res) => {
    const p = spare.parts.find((x) => x.id === +req.params.id);
    if (!p) return res.status(404).json({ error: "ไม่พบอะไหล่" });
    res.json({ ok: true, part: { id: p.id, item: p.item, name: p.name, qty: p.qty, img: p.img, group: p.group || "", groupLabel: groupLabelOf(p), loc: p.loc || "" } });
  });
  // หน้าเว็บที่ QR ชี้มา (สั้นๆ ให้ QR อ่านง่าย)
  app.get("/p/:id", (req, res) => res.sendFile(path.join(__dirname, "public", "part.html")));

  // add/update a part (master)
  app.post("/api/spare/parts", spareNeedEdit, (req, res) => {
    const b = req.body || {};
    const u = reqUser(req), who = userName(u), at = new Date().toISOString();
    b.item = String(b.item || "").trim().slice(0, 60); b.name = String(b.name || "").trim().slice(0, 120);
    if (!b.item || !b.name) return res.status(400).json({ error: "ใส่รหัส (Item) และชื่อ (Name)" });
    // แก้ของเดิม: เช็คสิทธิ์กับพื้นที่ของตัวอะไหล่ + สิ่งที่สมาชิกแก้ไม่ได้ — ก่อนเขียนรูปลงดิสก์
    const old = b.id ? spare.parts.find((x) => x.id === +b.id) : null;
    if (b.id && !old) return res.status(404).json({ error: "ไม่พบพาร์ท" });
    if (old) {
      if (!canZ(u, zOf(old))) return res.status(403).json({ error: zoneDeny(u, zOf(old)), wrongZone: true });
      const lead = isLeadIn(u, zOf(old));
      if (!lead && b.retired !== undefined && !!b.retired !== !!old.retired)
        return res.status(403).json({ error: "ตั้ง \"เลิกใช้แล้ว\" ได้เฉพาะหัวหน้า" });
    }
    // รหัสซ้ำในพื้นที่เดียวกัน (ชื่อเดียวกันด้วย) = น่าจะเพิ่มซ้ำ — กันไว้ เดิมไม่กัน
    const zNew = old ? zOf(old) : zoneOf(req);
    const dup = spare.parts.find((x) => x.id !== (old && old.id) && zOf(x) === zNew && !x.retired
      && x.item.trim().toUpperCase() === b.item.toUpperCase() && x.name.trim().toUpperCase() === b.name.toUpperCase());
    if (dup) return res.status(409).json({ error: `มีอะไหล่นี้อยู่แล้ว (${dup.item} · ${dup.name} คงเหลือ ${dup.qty}) — แก้ที่ตัวเดิมแทน`, id: dup.id });
    let imgFile = "";
    if (b.dataUrl) {
      const mt = String(b.dataUrl).match(/^data:image\/(\w+);base64,(.+)$/);
      if (mt) {
        const ext = mt[1] === "jpeg" ? "jpg" : mt[1];
        imgFile = `part_${++spare.seq}.${ext}`;
        const raw = Buffer.from(mt[2], "base64"), fp = path.join(SPARE_IMG_DIR, imgFile);
        fs.writeFileSync(fp, raw);
        /* ย่อรูปหลังตอบกลับ (16 พ.ย. 2026 — มองอนาคต 10 ปี: เดิมเก็บรูปเต็มจากกล้อง เฉลี่ย 4.7 MB/รูป)
         * หน้าเว็บย่อมาให้แล้ว ตัวนี้คือด่านสำรองสำหรับหน้าเก่า/ช่องทางอื่น · ทำใน worker ไม่บล็อกเว็บ
         * เขียนไฟล์ชั่วคราวแล้ว rename ทับ — คนเปิดรูประหว่างนั้นไม่เจอไฟล์ครึ่ง ๆ */
        if (raw.length > 900 * 1024) shrinkImage(raw, ext).then((out) => {
          if (out === raw) return;
          const tmp = fp + ".tmp";
          fs.promises.writeFile(tmp, out).then(() => fs.promises.rename(tmp, fp))
            .then(() => console.log(`[spare] ย่อรูป ${imgFile} ${(raw.length / 1048576).toFixed(1)} MB -> ${(out.length / 1024).toFixed(0)} KB`))
            .catch((e) => console.log(`[spare] ย่อรูป ${imgFile} ไม่สำเร็จ: ${e.message}`));
        });
      }
    }
    if (b.id) {
      const p = spare.parts.find((x) => x.id === +b.id);
      if (!p) return res.status(404).json({ error: "ไม่พบพาร์ท" });
      p.item = b.item; p.name = b.name;
      if (b.qty !== undefined) {
        const q = Math.max(0, parseInt(b.qty, 10) || 0);
        // ใครแก้จำนวนตรง ๆ ล่าสุด + เดิมเท่าไร — ฟอร์มแก้ไขโชว์ (ประวัติเต็มอยู่ใน "ประวัติการใช้งาน" ของ audit.js)
        if (q !== p.qty) { p.qtyEdit = { by: who, at, from: p.qty, to: q }; p.qty = q; }
      }
      if (b.min !== undefined) p.min = Math.max(0, parseInt(b.min, 10) || 0);
      if (b.lead !== undefined) p.lead = Math.max(0, parseInt(b.lead, 10) || 0);
      if (b.retired !== undefined) p.retired = !!b.retired;   // เลิกใช้แล้ว = ไม่ต้องเตือน/ไม่ต้องสั่ง
      if (b.group !== undefined) p.group = groupForZone(zOf(p), b.group);
      if (b.cabinet !== undefined) p.cabinet = cabOf(b.cabinet);
      if (b.loc !== undefined) p.loc = locOf(b.loc);
      if (imgFile) { try { if (p.img) fs.unlinkSync(path.join(SPARE_IMG_DIR, p.img)); } catch {} p.img = imgFile; }
      p.updatedBy = who; p.updatedAt = at;
      saveSpare(); return res.json({ ok: true, part: p });
    }
    const np = { id: ++spare.seq, zone: zoneOf(req), item: b.item, name: b.name,
                 qty: Math.max(0, parseInt(b.qty, 10) || 0), img: imgFile, createdBy: who, createdAt: at,
                 min: Math.max(0, parseInt(b.min, 10) || 0),
                 lead: Math.max(0, parseInt(b.lead, 10) || 0),
                 retired: !!b.retired,
                 group: groupForZone(zoneOf(req), b.group) };
    if (cabOf(b.cabinet)) np.cabinet = cabOf(b.cabinet);
    if (locOf(b.loc)) np.loc = locOf(b.loc);
    spare.parts.push(np); saveSpare(); res.json({ ok: true, part: np });
  });

  /* ===== จัดการแท็บไลน์ (30 ต.ค. 2026) — หัวหน้าของพื้นที่ / ผู้ดูแล =====
   * เพิ่ม = POST /api/spare/lines {label} · เปลี่ยนชื่อ = /rename {code,label} · ลบ = /delete {code}
   * ⚠ ลบได้เฉพาะไลน์ที่ไม่มีอะไหล่ (รวมที่เลิกใช้) — ย้ายออกก่อนด้วยปุ่ม "ย้ายไลน์" ไม่ย้ายให้เงียบ ๆ */
  const lineLabelOf = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 30);
  const lineTaken = (z, label, except) => groupsOfZone(z)
    .some((c) => c !== except && groupLabel(z, c).toUpperCase() === label.toUpperCase());
  function linesZone(req, res) {
    const z = zoneOf(req);
    if (z === "ALL") { res.status(400).json({ error: "เลือกพื้นที่ก่อน" }); return null; }
    if (!spare.lines) spare.lines = {};
    return z;
  }
  app.post("/api/spare/lines", spareNeedLead, (req, res) => {
    const z = linesZone(req, res); if (!z) return;
    const label = lineLabelOf((req.body || {}).label);
    if (!label) return res.status(400).json({ error: "ใส่ชื่อไลน์" });
    if (lineTaken(z, label)) return res.status(409).json({ error: `มีไลน์ชื่อ "${label}" อยู่แล้ว` });
    const list = customLines(z);
    if (list.length >= 20) return res.status(400).json({ error: "เพิ่มได้สูงสุด 20 ไลน์ต่อพื้นที่" });
    const wasFlat = !zoneHasGroups(z);
    const used = new Set([...(spare.linesUsed || {})[z] || [], ...list.map((l) => l.code)]);
    let n = 1; while (used.has("L" + n)) n++;
    spare.lines[z] = [...list, { code: "L" + n, label, by: userName(reqUser(req)), at: new Date().toISOString() }];
    // พื้นที่ที่ไม่เคยแบ่งไลน์ — อะไหล่เดิมทั้งหมดเป็น "ใช้ได้ทุกไลน์" (เดิมไม่มีกลุ่ม)
    if (wasFlat) spare.parts.forEach((p) => { if (zOf(p) === z && !p.group) p.group = "BOTH"; });
    saveSpare(); res.json({ ok: true, code: "L" + n });
  });
  app.post("/api/spare/lines/rename", spareNeedLead, (req, res) => {
    const z = linesZone(req, res); if (!z) return;
    const b = req.body || {}, label = lineLabelOf(b.label);
    const l = customLines(z).find((x) => x.code === b.code);
    if (!l) return res.status(404).json({ error: "ไลน์นี้เปลี่ยนชื่อไม่ได้ (เป็นไลน์หลักของระบบ หรือถูกลบไปแล้ว)" });
    if (!label) return res.status(400).json({ error: "ใส่ชื่อไลน์" });
    if (lineTaken(z, label, l.code)) return res.status(409).json({ error: `มีไลน์ชื่อ "${label}" อยู่แล้ว` });
    l.label = label;
    saveSpare(); res.json({ ok: true });
  });
  app.post("/api/spare/lines/delete", spareNeedLead, (req, res) => {
    const z = linesZone(req, res); if (!z) return;
    const code = (req.body || {}).code;
    const list = customLines(z);
    if (!list.some((x) => x.code === code)) return res.status(404).json({ error: "ไลน์นี้ลบไม่ได้ (เป็นไลน์หลักของระบบ หรือถูกลบไปแล้ว)" });
    const n = spare.parts.filter((p) => zOf(p) === z && p.group === code).length;
    if (n) return res.status(409).json({ error: `ไลน์นี้ยังมีอะไหล่ ${n} รายการ — ย้ายไปไลน์อื่นก่อน (ปุ่ม ↔ ย้ายไลน์ · รวมที่เลิกใช้แล้ว)`, n });
    spare.lines[z] = list.filter((x) => x.code !== code);
    // จำรหัสที่เคยใช้ — ไม่เอากลับมาใช้ใหม่ (ประวัติ/ลิงก์เก่าจะได้ไม่ชี้ไปไลน์อื่น)
    spare.linesUsed = spare.linesUsed || {}; (spare.linesUsed[z] = spare.linesUsed[z] || []).push(code);
    if (!spare.lines[z].length) delete spare.lines[z];
    // ลบไลน์สุดท้ายของพื้นที่ที่เดิมไม่แบ่งไลน์ = กลับเป็นไม่แบ่งไลน์
    if (!zoneHasGroups(z)) spare.parts.forEach((p) => { if (zOf(p) === z && p.group) p.group = ""; });
    saveSpare(); res.json({ ok: true });
  });

  // delete a part
  // ย้ายอะไหล่ไปกลุ่มอื่น (ย้ายทีละหลายตัวได้) — เฉพาะผู้ดูแลระบบ
  app.post("/api/spare/parts/move", spareNeedLead, (req, res) => {
    const b = req.body || {};
    const ids = Array.isArray(b.ids) ? b.ids.map((x) => +x) : [];
    // ย้ายไลน์ทำได้เฉพาะพื้นที่ที่แบ่งไลน์ (AUTOMATION) — พื้นที่อื่นไม่มีกลุ่มให้ย้าย
    const zMove = zoneOf(req);
    const group = groupsOfZone(zMove).includes(b.group) ? b.group : null;
    if (!ids.length) return res.status(400).json({ error: "ยังไม่ได้เลือกอะไหล่" });
    if (!group) return res.status(400).json({ error: "กลุ่มไม่ถูกต้อง" });
    let n = 0;
    spare.parts.forEach((p) => { if (ids.includes(p.id) && zOf(p) === zMove) { p.group = group; n++; } });
    saveSpare();
    res.json({ ok: true, moved: n, group });
  });

  app.delete("/api/spare/parts/:id", spareNeedLead, (req, res) => {
    const id = +req.params.id;
    const p = spare.parts.find((x) => x.id === id);
    if (p && !isLeadIn(reqUser(req), zOf(p))) return res.status(403).json({ error: "เฉพาะหัวหน้าของพื้นที่นี้ / ผู้ดูแลระบบ" });
    if (p && p.img) { try { fs.unlinkSync(path.join(SPARE_IMG_DIR, p.img)); } catch {} }
    spare.parts = spare.parts.filter((x) => x.id !== id);
    saveSpare(); res.json({ ok: true });
  });

  // withdraw (เบิก) - deduct stock + log history
  app.post("/api/spare/withdraw", spareNeedEdit, (req, res) => {
    const b = req.body || {};
    const p = spare.parts.find((x) => x.id === +b.id);
    if (!p) return res.status(404).json({ error: "ไม่พบพาร์ท" });
    const u = reqUser(req);
    if (!canZ(u, zOf(p))) return res.status(403).json({ error: zoneDeny(u, zOf(p)), wrongZone: true });
    if (p.retired) return res.status(400).json({ error: "อะไหล่นี้เลิกใช้แล้ว" });
    const qty = parseInt(b.qty, 10) || 0;
    if (qty <= 0) return res.status(400).json({ error: "จำนวนไม่ถูกต้อง" });
    if (qty > p.qty) return res.status(400).json({ error: `คงเหลือไม่พอ (มี ${p.qty})` });
    const cab = useCab(b, p);
    if (cab && !locker.online()) return res.status(409).json(cabOffline(p, "หักสต็อก"));
    p.qty -= qty;
    // ชื่อผู้เบิก = คนที่ล็อกอินอยู่ (เดิมรับจาก body = พิมพ์ชื่อใครก็ได้) · note = เบิกไปใช้กับเครื่อง/งานไหน (ไม่บังคับ)
    spare.history.unshift({ id: ++spare.seq, zone: zOf(p), partId: p.id, item: p.item, name: p.name, qty,
      by: userName(u) || String(b.by || ""), note: String(b.note || "").trim().slice(0, 120), at: new Date().toISOString() });
    saveSpare({ history: [spare.history[0].id], orders: [] });
    res.json({ ok: true, remain: p.qty, low: partState(p) !== "ok",
      cabinet: cab ? locker.open(p.cabinet, userName(u), `เบิก ${p.item} ×${qty}`) : null });
  });

  /* เติมของเข้าคลัง/เข้าตู้ (29 ต.ค. 2026 — มากับตู้ล็อก: "ลด เพิ่ม Spare part ตามจำนวนที่เลือก")
   * ของที่ไม่ได้มาจากใบสั่งซื้อ (ใบสั่งซื้อใช้ "รับเข้า" เหมือนเดิม) · สิทธิ์เท่ากับเบิก
   * ร่องรอย = p.qtyEdit {by, at, from, to, via} ชุดเดียวกับแก้จำนวนตรง ๆ + audit.js จดทุกคำขอ */
  app.post("/api/spare/restock", spareNeedEdit, (req, res) => {
    const b = req.body || {};
    const p = spare.parts.find((x) => x.id === +b.id);
    if (!p) return res.status(404).json({ error: "ไม่พบพาร์ท" });
    const u = reqUser(req);
    if (!canZ(u, zOf(p))) return res.status(403).json({ error: zoneDeny(u, zOf(p)), wrongZone: true });
    if (p.retired) return res.status(400).json({ error: "อะไหล่นี้เลิกใช้แล้ว" });
    const qty = parseInt(b.qty, 10) || 0;
    if (qty <= 0 || qty > 9999) return res.status(400).json({ error: "จำนวนไม่ถูกต้อง" });
    const cab = useCab(b, p);
    if (cab && !locker.online()) return res.status(409).json(cabOffline(p, "เพิ่มสต็อก"));
    const who = userName(u), at = new Date().toISOString(), note = String(b.note || "").trim().slice(0, 80);
    p.qtyEdit = { by: who, at, from: p.qty, to: p.qty + qty, via: "เติม" + (note ? " · " + note : "") };
    p.qty += qty;
    p.updatedBy = who; p.updatedAt = at;
    saveSpare();
    res.json({ ok: true, qty: p.qty, cabinet: cab ? locker.open(p.cabinet, who, `เติม ${p.item} +${qty}`) : null });
  });

  // order (สั่งซื้อเข้าคลัง) - create order entries (status waiting)
  // ---------- ส่งเมลสั่งซื้ออะไหล่ (auto เมื่อกดสั่งซื้อ) ----------
  function spareMailTransporter() {
    const cfg = store.mail || {};
    if (!nodemailer || !cfg.host || !cfg.user) return null;
    return nodemailer.createTransport({
      host: cfg.host, port: cfg.port || 587, secure: !!cfg.secure,
      auth: { user: cfg.user, pass: cfg.pass || "" },
      connectionTimeout: 60000, greetingTimeout: 30000, socketTimeout: 120000, pool: false,
    });
  }
  /* ผู้รับเมลสั่งซื้อของโซนหนึ่ง — ไล่ตามลำดับ:
   *   1. spare.mailCfg.to               ผู้รับที่ตั้งในหน้า Spare Part → ตั้งค่าเมล (คนสั่งซื้อ)
   *   2. store.mail.zoneTo[<โซน>].to   ผู้รับเฉพาะของโซนนี้ (ตั้งที่หน้าตั้งค่าระบบ → เมล)
   *   3. store.mail.to                  ที่อยู่กลาง
   * 30 ต.ค. 2026 สลับข้อ 1↔2 — หน้างาน: "ลองส่ง ORDER ไม่มีเมลขึ้น" — เดิม zoneTo มาก่อน ผู้รับใบเช็คของ AUTOMATION (1 คน)
   *   ทับผู้รับที่ตั้งในหน้า Spare (2 คน) เงียบ ๆ เมลสั่งซื้อไปผิดคน ทั้งที่หน้าตั้งค่าเมล Spare บอกว่าส่งให้ 2 คนนั้น */
  function spareMailTo(zone) {
    const m = store.mail || {};
    const z = ((m.zoneTo || {})[zone]) || {};
    const mc = spare.mailCfg || {};
    const own = (mc.to || "").trim();
    return {
      to: own || (z.to || "").trim() || (m.to || "").trim(),
      cc: (own ? (mc.cc || "").trim() : ((z.cc || "").trim() || (mc.cc || "").trim())) || undefined,
    };
  }
  /* วาดเนื้อเมลสั่งซื้อ — ใช้ทั้งตอนส่งจริงและตอนกดดูตัวอย่าง
   * preview=true : ใช้ URL รูปตรง ๆ (cid: ใช้ได้เฉพาะเมลที่มีไฟล์แนบ)
   * คำขึ้นต้น/เนื้อความ/คำลงท้าย มาจากที่ผู้ใช้พิมพ์เองในหน้า Spare Part → ตั้งค่าเมล */
  function buildSpareOrderMail(orders, preview) {
    const mc = spare.mailCfg || defaultSpareMailCfg();
    const zone = zOf(orders[0] || {});
    const attachments = [];
    // รวมรายการ (ไม่ซ้ำ item) + ดึงจำนวนคงเหลือปัจจุบัน
    const seen = new Map();
    orders.forEach((o) => {
      const p = spare.parts.find((x) => x.item === o.item && x.name === o.name && zOf(x) === zOf(o));
      const key = o.item + "|" + o.name;
      if (!seen.has(key)) seen.set(key, { item: o.item, name: o.name, orderQty: 0,
        left: p ? p.qty : "-", img: p ? p.img : "", priority: o.priority, line: o.line });
      seen.get(key).orderQty += o.qty;
    });
    const rows = Array.from(seen.values());
    const th = mailUI.th || ((t, a) => `<th>${t}</th>`);
    const td = mailUI.td || ((t, e) => `<td>${t}</td>`);
    const rowHtml = rows.map((r, i) => {
      let imgCell = "-";
      if (mc.attachImages && r.img) {
        const fp = path.join(SPARE_IMG_DIR, r.img);
        if (fs.existsSync(fp)) {
          if (preview) {
            imgCell = `<img src="/spare_images/${escHtml(r.img)}" style="width:60px;height:60px;object-fit:cover;border-radius:6px;border:1px solid #e2e8f0" />`;
          } else {
            const cid = "spimg" + i;
            attachments.push({ filename: r.img, path: fp, cid });
            imgCell = `<img src="cid:${cid}" style="width:60px;height:60px;object-fit:cover;border-radius:6px;border:1px solid #e2e8f0" />`;
          }
        }
      }
      const urgent = /ด่วน/.test(String(r.priority || ""));
      return `<tr>
        ${td(String(i + 1), "text-align:center;color:#64748b")}
        ${td(escHtml(r.item), "font-family:Consolas,monospace;font-size:12.5px")}
        ${td(escHtml(r.name), "font-weight:600")}
        ${td(String(r.left), "text-align:center;font-weight:700;color:#dc2626")}
        ${td(String(r.orderQty), "text-align:center;font-weight:700")}
        ${td(escHtml(r.priority || "-"), `text-align:center;${urgent ? "color:#b91c1c;font-weight:700" : "color:#64748b"}`)}
        ${td(imgCell, "text-align:center")}
      </tr>`;
    }).join("");
    const table = `<table style="border-collapse:collapse;width:100%;margin-top:6px">
      <thead><tr>${th("#", "center")}${th("รหัสของ")}${th("ชื่ออะไหล่")}${th("คงเหลือ", "center")}${th("สั่งเพิ่ม", "center")}${th("ความเร่งด่วน", "center")}${th("รูป", "center")}</tr></thead>
      <tbody>${rowHtml}</tbody></table>`;
    const body = `<p style="margin:0">${escHtml(mc.greeting)}</p>
      <p style="margin:12px 0 0">${escHtml(mc.intro)}</p>
      ${table}
      <p style="margin:16px 0 0">${escHtml(mc.footer)}</p>`;
    const html = mailUI.shell
      ? mailUI.shell({ icon: "📦", title: "แจ้งสั่งซื้ออะไหล่ Spare Part",
          sub: `รวม ${rows.length} รายการ`, zones: [zone], body, width: 760,
          note: "อีเมลนี้ส่งอัตโนมัติเมื่อมีการกดสั่งซื้อในระบบ Spare Part<br>ข้อความทักทาย/เนื้อความ/คำลงท้าย แก้ได้ที่หน้า Spare Part → ตั้งค่าเมล" })
      : `<div style="font-family:'Segoe UI',Tahoma,sans-serif;font-size:14px;max-width:760px">${body}</div>`;
    return { html, attachments, rows, zone, mc };
  }

  async function sendSpareOrderMail(orders) {
    const mc = spare.mailCfg || defaultSpareMailCfg();
    const smtp = store.mail || {};
    if (!nodemailer || !smtp.host || !smtp.user) return { ok: false, error: "ยังไม่ได้ตั้งค่า SMTP (ในหน้า Daily Check → ตั้งค่าเมล)" };
    // ทุกรายการที่ส่งมาเป็นโซนเดียวกันเสมอ (สั่งซื้อทีละโซน)
    const zone = zOf(orders[0] || {});
    // ติดชื่อโซนหน้าหัวข้อเฉพาะตอนที่มีอะไหล่มากกว่า 1 โซนจริง — โซนเดียวหัวข้อเหมือนเดิม
    const tag = new Set((spare.parts || []).map(zOf)).size > 1 ? `[${zone}] ` : "";
    const { to: mailToAddr, cc: mailCcAddr } = spareMailTo(zone);
    if (!mailToAddr) return { ok: false, error: "ยังไม่ได้ตั้งอีเมลผู้รับ (หน้าตั้งค่าเมล Spare)" };
    const transporter = spareMailTransporter();
    if (!transporter) return { ok: false, error: "สร้างตัวส่งเมลไม่ได้" };

    const built = buildSpareOrderMail(orders, false);
    const { html, attachments, rows } = built;

    try {
      await transporter.sendMail({
        from: smtp.from || smtp.user, to: mailToAddr, cc: mailCcAddr,
        subject: tag + mc.subject, html, attachments,
      });
      // จดว่าส่งแล้ว (จำนวนผู้รับ ไม่พิมพ์ที่อยู่) — เดิมสำเร็จแล้วเงียบ ตามไม่ได้ว่าเมลออกไปหรือยัง
      const nTo = String(mailToAddr).split(/[,;]+/).filter((s) => s.trim()).length;
      console.log(`[spare mail] ส่งแล้ว ${zone} ${rows.length} รายการ → ผู้รับ ${nTo}${mailCcAddr ? " + cc" : ""}`);
      return { ok: true, count: rows.length, to: nTo };
    } catch (e) {
      console.error("[spare mail]", e.message);
      return { ok: false, error: e.message };
    }
  }

  app.post("/api/spare/order", spareNeedEdit, async (req, res) => {
    const b = req.body || {};
    const items = Array.isArray(b.items) ? b.items : [];
    if (!items.length) return res.status(400).json({ error: "ไม่มีรายการสั่งซื้อ" });
    /* ส่งเข้าไลน์ (30 ต.ค. 2026 — เดิมตายตัว Automation1/Automation2/Both ทุกพื้นที่ ไลน์ EOL/COMMU/ที่เพิ่มเองเลือกไม่ได้)
     *   "PART" = ตามไลน์ของอะไหล่แต่ละชิ้น (ค่าเริ่มต้น) · รหัสไลน์ของพื้นที่ (AUTO1, EOL, L1, BOTH …) = ทุกชิ้นเข้าไลน์นั้น
     *   หน้าเก่าที่ยังไม่รีเฟรชส่ง Automation1/2 → AUTO1/2 · "Both" = 2 ใบต่อชิ้นแบบเดิม · ค่าเก่าที่พื้นที่นี้ไม่มี = ตามไลน์ของอะไหล่ */
    const allow = groupsOfZone(zoneOf(req));
    const raw = String(b.line || "PART");
    let line = LEGACY_LINE[raw] || raw;
    if (raw === "Both" && allow.includes("AUTO1") && allow.includes("AUTO2")) line = "Both";
    else if (line !== "PART" && !allow.includes(line)) {
      if (raw === "Both" || LEGACY_LINE[raw]) line = "PART";
      else return res.status(400).json({ error: "ไม่มีไลน์นี้ในพื้นที่แล้ว — รีเฟรชหน้าแล้วเลือกใหม่" });
    }
    const created = [];
    items.forEach((it) => {
      const p = spare.parts.find((x) => x.id === +it.id);
      const lines = line === "Both" ? ["AUTO1", "AUTO2"]
        : [line !== "PART" ? line : !allow.length ? "" : (p && allow.includes(p.group) ? p.group : "BOTH")];
      lines.forEach((ln) => {
        const o = { id: ++spare.seq, zone: p ? zOf(p) : zoneOf(req), item: p ? p.item : (it.item || ""), name: p ? p.name : (it.name || ""),
          qty: parseInt(it.qty, 10) || 0, priority: it.priority || "ปกติ", line: ln,
          img: p ? p.img : "", by: userName(reqUser(req)) || String(b.by || ""),
          status: "กำลังรอ", at: new Date().toISOString(), updated: new Date().toISOString() };
        spare.orders.unshift(o); created.push(o);
      });
    });
    saveSpare({ history: [], orders: created.map((o) => o.id) });
    // ส่งเมล auto (ไม่ให้ error เมลทำให้สั่งซื้อล้มเหลว)
    let mail = { ok: false, error: "ปิดการส่งเมล" };
    if (b.sendMail !== false) {
      try { mail = await sendSpareOrderMail(created); }
      catch (e) { mail = { ok: false, error: e.message }; }
    }
    res.json({ ok: true, count: created.length, mail });
  });

  // list orders (optional ?line= & ?status=)
  app.get("/api/spare/orders", (req, res) => {
    let list = zOrders(zoneOf(req));
    const ql = LEGACY_LINE[req.query.line] || req.query.line;
    if (ql) list = list.filter((o) => orderLine(o) === ql);
    if (req.query.status) list = list.filter((o) => o.status === req.query.status);
    res.json(list.map((o) => Object.assign({}, o, { lineLabel: orderLineLabel(o) })));
  });

  // update order status (กำลังรอ/ได้รับแล้ว/ยกเลิก) - if received, add to stock
  app.post("/api/spare/order-status", spareNeedEdit, (req, res) => {
    const b = req.body || {};
    const o = spare.orders.find((x) => x.id === +b.id);
    if (!o) return res.status(404).json({ error: "ไม่พบรายการ" });
    const newStatus = b.status;
    if (!["กำลังรอ", "ได้รับแล้ว", "ยกเลิก"].includes(newStatus)) return res.status(400).json({ error: "สถานะไม่ถูกต้อง" });
    const u = reqUser(req);
    if (!canZ(u, zOf(o))) return res.status(403).json({ error: zoneDeny(u, zOf(o)), wrongZone: true });
    const p = spare.parts.find((x) => x.item === o.item && x.name === o.name && zOf(x) === zOf(o));
    /* บวกเข้าสต็อก "ครั้งเดียว" ต่อใบ (o.stocked = จำนวนที่บวกไปแล้ว) — 5 ต.ค. 2026
     * เดิม: รับเข้า → คืนสถานะรอ → รับเข้าอีก = บวกซ้ำ 2 รอบ สต็อกเกินของจริง
     * ถอยออกจาก "ได้รับแล้ว" = หักที่บวกไปคืน (ไม่ต่ำกว่า 0) และทำได้เฉพาะหัวหน้า */
    if (o.status === "ได้รับแล้ว" && newStatus !== "ได้รับแล้ว") {
      if (!isLeadIn(u, zOf(o))) return res.status(403).json({ error: "ของรับเข้าคลังแล้ว — ถอยสถานะได้เฉพาะหัวหน้า (ระบบจะหักจำนวนออกจากคลังให้)" });
      const back = o.stocked != null ? o.stocked : o.qty;      // ใบเก่าก่อนมี stocked = บวกไป o.qty
      if (p) p.qty = Math.max(0, p.qty - back);
      o.stocked = 0;
    }
    if (newStatus === "ได้รับแล้ว" && o.status !== "ได้รับแล้ว") {
      if (p) { p.qty += o.qty; o.stocked = o.qty; }
      o.receivedBy = userName(u); o.receivedAt = new Date().toISOString();
    }
    // รับของเข้าแล้วเปิดตู้ให้เก็บ (ตู้ล็อก) — ไม่บล็อกการรับเข้า บอร์ดออฟไลน์ก็รับเข้าได้ แค่บอกว่าตู้ไม่เปิด
    const cab = newStatus === "ได้รับแล้ว" && o.status !== "ได้รับแล้ว" && useCab(b, p);
    o.status = newStatus; o.updated = new Date().toISOString(); o.updatedBy = userName(u);
    saveSpare();
    res.json({ ok: true, cabinet: cab ? locker.open(p.cabinet, userName(u), `รับของเข้า ${p.item} +${o.qty}`) : null });
  });

  // withdrawal history
  app.get("/api/spare/history", (req, res) => res.json(zHistory(zoneOf(req))));

  /* ---------- ส่งซ่อม / Calibration (28 พ.ย. 2026) ----------
   * หน้างาน: "Spare Part เพิ่มหน้าส่งไป ซ่อมหรือ Calibration ปรับให้ง่ายและดูเหมาะสม"
   * ใบ = { id, zone, kind:"repair"|"cal", partId (0 = ของที่ไม่อยู่ในคลัง พิมพ์ชื่อเอง), item, name, img, qty, vendor, reason,
   *        due (YYYY-MM-DD ที่คาดว่าได้คืน), sentBy, sentAt, took (จำนวนที่หักออกจากคลังตอนส่ง · 0 = ถอดจากเครื่อง ไม่ได้อยู่ในคลัง),
   *        status:"sent"|"back"|"cancel", backBy, backAt, result:"ok"|"ng"|"scrap", backNote, stocked (จำนวนที่บวกเข้าคลังตอนรับคืน/ยกเลิก),
   *        calNext (YYYY-MM-DD รอบ Calibration ถัดไป — เฉพาะ cal ที่ผ่าน) }
   * เก็บแถวละใบ (spare_repair_rows) · สิทธิ์: ส่ง/รับคืน = สมาชิกของพื้นที่นั้น · ยกเลิก = คนที่ส่งเองภายใน 1 วัน หรือหัวหน้า/ผู้ดูแล
   * จำนวนในคลังเปลี่ยนเฉพาะตอนติ๊ก "หักออกจากคลัง" / "เข้าคลัง" — ร่องรอยลง p.qtyEdit ชุดเดียวกับเติม/แก้จำนวน · audit.js จดทุกคำขอ */
  const ymdOf = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const txt = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
  const zRepairs = (z) => (spare.repairs || []).filter((r) => inZ(r, z));
  function stockMove(p, delta, who, via) {
    const at = new Date().toISOString(), to = Math.max(0, p.qty + delta);
    p.qtyEdit = { by: who, at, from: p.qty, to, via };
    p.qty = to; p.updatedBy = who; p.updatedAt = at;
  }
  app.get("/api/spare/repairs", (req, res) => res.json(zRepairs(zoneOf(req))));
  app.post("/api/spare/repairs", spareNeedEdit, (req, res) => {
    const b = req.body || {}, u = reqUser(req), who = userName(u), z = zoneOf(req);
    if (z === "ALL") return res.status(400).json({ error: "เลือกพื้นที่ก่อน" });
    const kind = b.kind === "cal" ? "cal" : "repair";
    const qty = parseInt(b.qty, 10) || 0;
    if (qty <= 0 || qty > 9999) return res.status(400).json({ error: "จำนวนไม่ถูกต้อง" });
    let p = null, item = txt(b.item, 60), name = txt(b.name, 120);
    if (b.partId) {
      p = spare.parts.find((x) => x.id === +b.partId);
      if (!p) return res.status(404).json({ error: "ไม่พบอะไหล่" });
      if (zOf(p) !== z) return res.status(403).json({ error: "อะไหล่นี้เป็นของพื้นที่อื่น", wrongZone: true });
      item = p.item; name = p.name;
    }
    if (!name && !item) return res.status(400).json({ error: "ใส่ชื่อของที่ส่ง (หรือเลือกจากคลัง)" });
    const take = !!(p && b.take);
    if (take && qty > p.qty) return res.status(400).json({ error: `ในคลังมีไม่พอ (มี ${p.qty})` });
    const vendor = txt(b.vendor, 80);
    if (!vendor) return res.status(400).json({ error: kind === "cal" ? "ใส่ที่ส่ง Calibration (บริษัท / หน่วยงาน)" : "ใส่ที่ส่งซ่อม (บริษัท / ร้าน / แผนก)" });
    const r = { id: ++spare.seq, zone: z, kind, partId: p ? p.id : 0, item, name, img: p ? p.img || "" : "", qty,
      vendor, reason: txt(b.reason, 200), due: ymdOf(b.due), sentBy: who, sentAt: new Date().toISOString(), took: take ? qty : 0, status: "sent" };
    if (take) stockMove(p, -qty, who, (kind === "cal" ? "ส่ง Calibration" : "ส่งซ่อม") + " · " + vendor);
    spare.repairs.unshift(r);
    saveSpare({ history: [], orders: [], repairs: [r.id] });
    res.json({ ok: true, repair: r, remain: p ? p.qty : null });
  });
  function repOf(req, res) {
    const r = (spare.repairs || []).find((x) => x.id === +req.params.id);
    if (!r) { res.status(404).json({ error: "ไม่พบใบส่งซ่อม" }); return null; }
    const u = reqUser(req);
    if (!canZ(u, zOf(r))) { res.status(403).json({ error: zoneDeny(u, zOf(r)), wrongZone: true }); return null; }
    if (r.status !== "sent") { res.status(409).json({ error: r.status === "back" ? "ใบนี้รับคืนไปแล้ว" : "ใบนี้ยกเลิกไปแล้ว" }); return null; }
    return r;
  }
  app.post("/api/spare/repairs/:id/back", spareNeedEdit, (req, res) => {
    const r = repOf(req, res); if (!r) return;
    const b = req.body || {}, who = userName(reqUser(req));
    const result = ["ok", "ng", "scrap"].includes(b.result) ? b.result : "";
    if (!result) return res.status(400).json({ error: "เลือกผลที่ได้คืน" });
    const p = r.partId ? spare.parts.find((x) => x.id === r.partId) : null;
    const n = result === "ok" && p && b.stock ? Math.min(r.qty, Math.max(1, parseInt(b.stockQty, 10) || r.qty)) : 0;
    if (n) stockMove(p, n, who, (r.kind === "cal" ? "รับคืนจาก Calibration" : "รับคืนจากซ่อม") + " · " + r.vendor);
    Object.assign(r, { status: "back", result, backBy: who, backAt: new Date().toISOString(), backNote: txt(b.note, 200), stocked: n,
      calNext: r.kind === "cal" && result === "ok" ? ymdOf(b.calNext) : "" });
    saveSpare({ history: [], orders: [], repairs: [r.id] });
    res.json({ ok: true, repair: r });
  });
  app.post("/api/spare/repairs/:id/cancel", spareNeedEdit, (req, res) => {
    const r = repOf(req, res); if (!r) return;
    const u = reqUser(req), who = userName(u);
    // คนที่ส่งเองยกเลิกได้ภายใน 1 วัน (กดผิด) · นอกนั้นหัวหน้าของพื้นที่ / ผู้ดูแล
    const own = r.sentBy === who && Date.now() - new Date(r.sentAt).getTime() < 864e5;
    if (!own && !isLeadIn(u, zOf(r))) return res.status(403).json({ error: "ยกเลิกได้เฉพาะคนที่ส่ง (ภายใน 1 วัน) หรือหัวหน้าของพื้นที่" });
    const p = r.took && r.partId ? spare.parts.find((x) => x.id === r.partId) : null;
    if (p) stockMove(p, r.took, who, "ยกเลิกส่งซ่อม — คืนเข้าคลัง");
    Object.assign(r, { status: "cancel", backBy: who, backAt: new Date().toISOString(), stocked: p ? r.took : 0 });
    saveSpare({ history: [], orders: [], repairs: [r.id] });
    res.json({ ok: true });
  });

  // ---------- ตั้งค่าเมลสั่งซื้อ Spare (เห็นเฉพาะ admin) ----------
  app.get("/api/spare/mail-config", (req, res) => {
    const u = reqUser(req);
    if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
    res.json(spare.mailCfg || defaultSpareMailCfg());
  });
  app.post("/api/spare/mail-config", (req, res) => {
    const u = reqUser(req);
    if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
    const b = req.body || {};
    const cur = spare.mailCfg || defaultSpareMailCfg();
    spare.mailCfg = {
      to: (b.to !== undefined ? b.to : cur.to).toString(),
      cc: (b.cc !== undefined ? b.cc : cur.cc).toString(),
      subject: (b.subject !== undefined ? b.subject : cur.subject).toString(),
      greeting: (b.greeting !== undefined ? b.greeting : cur.greeting).toString(),
      intro: (b.intro !== undefined ? b.intro : cur.intro).toString(),
      footer: (b.footer !== undefined ? b.footer : cur.footer).toString(),
      attachImages: b.attachImages !== undefined ? !!b.attachImages : cur.attachImages,
    };
    saveSpare();
    res.json({ ok: true, mailCfg: spare.mailCfg });
  });
  // ทดสอบส่งเมล (ใช้อะไหล่ที่สต็อกน้อยสุด 3 รายการเป็นตัวอย่าง)
  app.post("/api/spare/mail-test", async (req, res) => {
    const u = reqUser(req);
    if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
    const sample = zParts(zoneOf(req)).slice().sort((a, b) => (a.qty || 0) - (b.qty || 0)).slice(0, 3)
      .map((p) => ({ item: p.item, name: p.name, qty: 1, priority: "ปกติ", line: p.group || "", zone: zOf(p) }));
    if (!sample.length) return res.json({ ok: false, error: "ยังไม่มีอะไหล่ในคลังให้ทดสอบ" });
    const r = await sendSpareOrderMail(sample);
    res.json(r);
  });

  /* รูปอะไหล่ใน Export Excel (26 พ.ย. 2026 หน้างาน: "spare part อยากให้เวลากด EXPORT เอารูปไปด้วย")
   * คอลัมน์แรก "รูป" ทั้ง 3 ชีต — ฝังรูปย่อ (img_shrink.thumbImages ใน worker) ไม่ใช่รูปเต็ม (รวม ~28 MB)
   * รูปย่อเก็บที่ spare_images/_xl/<ชื่อรูป>.jpg (ใช้ได้ถ้าใหม่กว่ารูปต้นฉบับ) — ย่อครั้งแรกทั้งคลัง ~40 วิ (199 รูป)
   *   จึงย่อรอไว้เองหลังเปิดเซิร์ฟเวอร์ 2 นาที (ใน worker) คนกด Export ไม่ต้องรอ · รูปใหม่ค่อยย่อตอนกด (~0.2 วิ/รูป)
   * รูปเดียวกันฝังครั้งเดียวต่อไฟล์ (addImage ใช้ id ซ้ำ) */
  const XL_THUMB_DIR = path.join(SPARE_IMG_DIR, "_xl");
  async function partThumbs(names) {
    const r = {}, want = [];
    for (const n of new Set(names.filter(Boolean).map((x) => path.basename(String(x))))) {
      let st; try { st = fs.statSync(path.join(SPARE_IMG_DIR, n)); } catch { continue; }
      const tf = path.join(XL_THUMB_DIR, n + ".jpg");
      try { if (fs.statSync(tf).mtimeMs >= st.mtimeMs) { r[n] = fs.readFileSync(tf); continue; } } catch {}
      want.push([n, path.join(SPARE_IMG_DIR, n)]);
    }
    if (want.length) {
      const got = await thumbImages(want);
      try { fs.mkdirSync(XL_THUMB_DIR, { recursive: true }); } catch {}
      Object.entries(got).forEach(([n, buf]) => { r[n] = buf; try { fs.writeFileSync(path.join(XL_THUMB_DIR, n + ".jpg"), buf); } catch {} });
    }
    return r;
  }
  setTimeout(() => partThumbs(spare.parts.map((p) => p.img)).catch(() => {}), 120e3).unref();
  const XL_IMG_PX = 72, XL_IMG_ROW_PT = 60;
  const XL_IMG_COL = { h: "รูป", k: "__img", w: 12 };
  // ws จาก xlSheet: หัวตารางแถว 3 · ข้อมูลเริ่มแถว 4 · คอลัมน์รูป = คอลัมน์แรก
  function xlPutImages(wb, ws, imgs, thumbs, ids) {
    imgs.forEach((n, i) => {
      const buf = n && thumbs[path.basename(String(n))]; if (!buf) return;
      if (!(n in ids)) ids[n] = wb.addImage({ buffer: buf, extension: "jpeg" });
      ws.getRow(4 + i).height = XL_IMG_ROW_PT;
      ws.addImage(ids[n], { tl: { col: 0.1, row: 3 + i + 0.1 }, ext: { width: XL_IMG_PX, height: XL_IMG_PX }, editAs: "oneCell" });
    });
  }

  // อะไหล่: คงคลัง + ประวัติเบิก + ใบสั่งซื้อ (3 ชีต · มีรูปอะไหล่)
  /* ส่งซ่อม / Calibration ใน Export (28 พ.ย. 2026 หน้างาน: "ทำเลย" — Export + เมลเตือน)
   * ชีต "ส่งซ่อม-Calibration" ต่อท้ายไฟล์ Export เดิม · ?only=repair = ไฟล์ที่มีชีตนี้ชีตเดียว (ปุ่ม Export ในหน้าส่งซ่อม) */
  const REP_KIND = { repair: "ส่งซ่อม", cal: "Calibration" };
  const REP_ST = { sent: "กำลังส่ง", back: "ได้คืนแล้ว", cancel: "ยกเลิก" };
  const REP_RES = { ok: "ใช้ได้", ng: "ไม่ผ่าน", scrap: "ตัดจำหน่าย" };
  function repairSheet(wb, zone, thumbs, ids) {
    const raw = zRepairs(zone).slice().sort((a, b) => b.id - a.id);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const rows = raw.map((r) => {
      const late = r.status === "sent" && r.due && new Date(r.due + "T00:00:00") < today;
      return {
        "ประเภท": REP_KIND[r.kind] || r.kind, "รหัส": r.item || "", "ชื่อ": r.name || "", "จำนวน": r.qty,
        "ส่งไปที่": r.vendor || "", "อาการ / หมายเหตุ": r.reason || "", "วันที่ส่ง": xlDate(r.sentAt), "ผู้ส่ง": r.sentBy || "",
        "นัดรับคืน": r.due || "", "สถานะ": (REP_ST[r.status] || r.status) + (late ? " (เกินนัด)" : ""),
        "ได้คืน / ยกเลิก": xlDate(r.backAt), "ผล": REP_RES[r.result] || "", "เข้าคลัง": r.stocked || "",
        "รอบ Calibration ถัดไป": r.calNext || "", "หมายเหตุตอนรับคืน": r.backNote || "", "ผู้รับคืน": r.status !== "sent" ? r.backBy || "" : "",
      };
    });
    const ws = xlSheet(wb, "ส่งซ่อม-Calibration", [XL_IMG_COL,
      { h: "ประเภท", k: "ประเภท", w: 12, center: true }, { h: "รหัส", k: "รหัส", w: 18 }, { h: "ชื่อ", k: "ชื่อ", w: 30 },
      { h: "จำนวน", k: "จำนวน", w: 8, center: true }, { h: "ส่งไปที่", k: "ส่งไปที่", w: 20 }, { h: "อาการ / หมายเหตุ", k: "อาการ / หมายเหตุ", w: 26 },
      { h: "วันที่ส่ง", k: "วันที่ส่ง", w: 18 }, { h: "ผู้ส่ง", k: "ผู้ส่ง", w: 16 }, { h: "นัดรับคืน", k: "นัดรับคืน", w: 12, center: true },
      { h: "สถานะ", k: "สถานะ", w: 18, center: true }, { h: "ได้คืน / ยกเลิก", k: "ได้คืน / ยกเลิก", w: 18 }, { h: "ผล", k: "ผล", w: 12, center: true },
      { h: "เข้าคลัง", k: "เข้าคลัง", w: 9, center: true }, { h: "รอบ Calibration ถัดไป", k: "รอบ Calibration ถัดไป", w: 16, center: true },
      { h: "หมายเหตุตอนรับคืน", k: "หมายเหตุตอนรับคืน", w: 24 }, { h: "ผู้รับคืน", k: "ผู้รับคืน", w: 16 },
    ], rows);
    xlPutImages(wb, ws, raw.map((r) => r.img || ""), thumbs, ids);
  }
  /* เตือนในเมลสรุปสัปดาห์ (จันทร์ 8:00 · server.js weeklyAlertData) — late = ส่งอยู่และเกินวันนัดรับคืน ·
   * calDue = ใบ Calibration ที่ผ่านล่าสุดของแต่ละชิ้น รอบถัดไปภายใน 30 วันหรือเลยแล้ว (ส่งรอบใหม่ไปแล้ว = ไม่นับ) */
  function repairAlerts(zs) {
    const inZs = (r) => !zs || zs.includes(zOf(r));
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const days = (ymd) => Math.round((new Date(ymd + "T00:00:00") - t0) / 864e5);
    const list = (spare.repairs || []).filter(inZs);
    const late = list.filter((r) => r.status === "sent" && r.due && days(r.due) < 0)
      .map((r) => Object.assign({}, r, { _late: -days(r.due) })).sort((a, b) => b._late - a._late);
    const keyOf = (r) => zOf(r) + "|" + (r.partId ? "P" + r.partId : "F" + (r.item || "") + "|" + (r.name || ""));
    const last = new Map();
    list.filter((r) => r.kind === "cal" && r.status !== "cancel").forEach((r) => { const k = keyOf(r); if (!last.has(k) || last.get(k).id < r.id) last.set(k, r); });
    const calDue = [...last.values()].filter((r) => r.status === "back" && r.result === "ok" && r.calNext && days(r.calNext) <= 30)
      .map((r) => Object.assign({}, r, { _in: days(r.calNext) })).sort((a, b) => a._in - b._in);
    return { late, calDue };
  }
  app.get("/api/spare/export", async (req, res) => {
    try {
      const zone = zoneOf(req);
      const wb = new ExcelJS.Workbook();
      wb.creator = "Spare Part System";
      if (req.query.only === "repair") {
        const thumbs = await partThumbs(zRepairs(zone).map((r) => r.img || ""));
        repairSheet(wb, zone, thumbs, {});
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="SpareRepair_${zone}_${new Date().toISOString().slice(0, 10)}.xlsx"`);
        await wb.xlsx.write(res); return res.end();
      }
      const imgOf = {}; spare.parts.concat(zParts(zone)).forEach((p) => { if (p.img) imgOf[p.item] = p.img; });   // รหัสซ้ำข้ามพื้นที่ = ใช้ของพื้นที่นี้
      const stock = zParts(zone).map((p) => ({
        __pic: p.img || "",
        "รหัสอะไหล่": p.item, "ชื่ออะไหล่": p.name, "ที่เก็บ": p.loc || "", "คงเหลือ": p.qty,
        "ขั้นต่ำที่ควรมี": +p.min > 0 ? +p.min : "",
        "Lead time (วัน)": partLead(p) || "",
        "สถานะสต็อก": { out: "หมด", low: "ใกล้หมด", ok: "ปกติ", retired: "-" }[partState(p)],
        "การใช้งาน": p.retired ? "เลิกใช้แล้ว" : "ใช้อยู่",
        "กลุ่ม/ไลน์": groupLabelOf(p),
      })).sort((a, b) => a["คงเหลือ"] - b["คงเหลือ"]);
      const histRaw = zHistory(zone).slice().reverse(), ordsRaw = zOrders(zone).slice().reverse();
      const pic = { stock: stock.map((r) => r.__pic), hist: histRaw.map((h) => imgOf[h.item] || ""), ords: ordsRaw.map((o) => imgOf[o.item] || o.img || "") };   // รูปปัจจุบันของอะไหล่ก่อน — ใบเก่าจำชื่อรูปที่ถูกแทนไปแล้ว
      const thumbs = await partThumbs([].concat(pic.stock, pic.hist, pic.ords)), ids = {};
      const wsStock = xlSheet(wb, "อะไหล่คงคลัง", [XL_IMG_COL,
        { h: "รหัสอะไหล่", k: "รหัสอะไหล่", w: 20 }, { h: "ชื่ออะไหล่", k: "ชื่ออะไหล่", w: 34 },
        { h: "ที่เก็บ", k: "ที่เก็บ", w: 18 },
        { h: "คงเหลือ", k: "คงเหลือ", w: 10, center: true },
        { h: "ขั้นต่ำที่ควรมี", k: "ขั้นต่ำที่ควรมี", w: 13, center: true },
        { h: "Lead time (วัน)", k: "Lead time (วัน)", w: 13, center: true },
        { h: "สถานะสต็อก", k: "สถานะสต็อก", w: 12, center: true },
        { h: "การใช้งาน", k: "การใช้งาน", w: 12, center: true },
        { h: "กลุ่ม/ไลน์", k: "กลุ่ม/ไลน์", w: 18 },
      ], stock);
      xlPutImages(wb, wsStock, pic.stock, thumbs, ids);
      const hist = histRaw.map((h) => ({
        "วันเวลา": xlDate(h.at), "รหัสอะไหล่": h.item, "ชื่ออะไหล่": h.name,
        "จำนวนที่เบิก": h.qty, "ผู้เบิก": h.by || "", "หมายเหตุ": h.forWhat || h.note || h.remark || "",
      }));
      const wsHist = xlSheet(wb, "ประวัติการเบิก", [XL_IMG_COL,
        { h: "วันเวลา", k: "วันเวลา", w: 18 }, { h: "รหัสอะไหล่", k: "รหัสอะไหล่", w: 18 },
        { h: "ชื่ออะไหล่", k: "ชื่ออะไหล่", w: 30 }, { h: "จำนวนที่เบิก", k: "จำนวนที่เบิก", w: 12, center: true },
        { h: "ผู้เบิก", k: "ผู้เบิก", w: 16 }, { h: "หมายเหตุ", k: "หมายเหตุ", w: 26 },
      ], hist);
      xlPutImages(wb, wsHist, pic.hist, thumbs, ids);
      const ords = ordsRaw.map((o) => ({
        "วันเวลา": xlDate(o.at), "รหัสอะไหล่": o.item, "ชื่ออะไหล่": o.name, "จำนวนที่สั่ง": o.qty,
        "ความเร่งด่วน": o.priority || "", "ไลน์": orderLineLabel(o), "ผู้สั่ง": o.by || "", "สถานะ": o.status || "",
        "อัปเดตล่าสุด": xlDate(o.updated),
      }));
      const wsOrd = xlSheet(wb, "ใบสั่งซื้อ", [XL_IMG_COL,
        { h: "วันเวลา", k: "วันเวลา", w: 18 }, { h: "รหัสอะไหล่", k: "รหัสอะไหล่", w: 18 },
        { h: "ชื่ออะไหล่", k: "ชื่ออะไหล่", w: 30 }, { h: "จำนวนที่สั่ง", k: "จำนวนที่สั่ง", w: 12, center: true },
        { h: "ความเร่งด่วน", k: "ความเร่งด่วน", w: 12, center: true }, { h: "ไลน์", k: "ไลน์", w: 14 },
        { h: "ผู้สั่ง", k: "ผู้สั่ง", w: 16 }, { h: "สถานะ", k: "สถานะ", w: 12, center: true },
        { h: "อัปเดตล่าสุด", k: "อัปเดตล่าสุด", w: 18 },
      ], ords);
      xlPutImages(wb, wsOrd, pic.ords, thumbs, ids);
      repairSheet(wb, zone, await partThumbs(zRepairs(zone).map((r) => r.img || "")), ids);
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="SparePart_${zone}_${new Date().toISOString().slice(0, 10)}.xlsx"`);
      await wb.xlsx.write(res); res.end();
    } catch (e) { res.status(500).send("export error: " + (e.message || e)); }
  });

  loadSpare();

  return { getSpare: () => spare, partState, partMin, partLead, LOW_STOCK_AT, SPARE_GROUP_LABEL, groupLabelOf,
           spareMailTransporter, escHtml, buildSpareOrderMail, spareMailTo, zoneOfPart: zOf, repairAlerts };
};
