/* เข้ารหัสค่าลับตอนเขียนลงฐานข้อมูล (30 ก.ย. 2026)
 *
 * รหัสเครื่องที่ช่างพิมพ์ (store.passcodes) · โทเคนใน QR หน้าเครื่อง (store.qrTokens) · รหัสผ่านบัญชีเมล (store.mail.pass)
 * เดิมเก็บเป็นตัวอักษรตรง ๆ ใน db/data.db — ใครได้ไฟล์ .db (หรือไฟล์สำรองที่ส่งไป network share ทุกวัน)
 * ก็อ่านรหัสทุกเครื่อง + ลิงก์ QR + รหัสเมลของโรงงานได้หมด
 *
 * ทำไมไม่ hash: แอดมินต้องกด "แสดงรหัส" ของเครื่องได้ (POST /api/passcodes/reveal) และต้องส่งเมลด้วยรหัสจริง
 * จึงใช้ AES-256-GCM กุญแจอยู่ที่ config.local.json (secretKey) — **คนละไฟล์กับ DB** ไฟล์ .db ที่หลุดไปอย่างเดียวอ่านไม่ออก
 *
 * ⚠ เข้ารหัสที่ "ขอบ" เท่านั้น: load() เปิดออกเป็นตัวอักษรปกติใน memory · save() ปิดก่อนเขียน
 *   โค้ดที่เหลือทั้งหมดใช้ค่าในหน่วยความจำเหมือนเดิม ไม่ต้องรู้เรื่องนี้เลย
 * ⚠ ค่าเก่าที่ยังไม่ได้เข้ารหัส (ไม่ขึ้นต้น enc:v1:) อ่านได้ตามเดิม แล้วถูกเข้ารหัสตอน save() ครั้งถัดไป
 * ⚠⚠ ย้ายเครื่อง/กู้ DB ต้องเอา config.local.json ไปด้วยเสมอ — ไม่มีกุญแจ = รหัสเครื่องกับโทเคน QR อ่านไม่ออก
 *   (ป้าย QR ที่พิมพ์ไว้จะใช้ไม่ได้ ต้องสุ่มรหัส/ออกโทเคนใหม่) ดู docs/move-server.md */
const crypto = require("crypto");
const fs = require("fs");

const PFX = "enc:v1:";
let KEY = null;

// อ่านกุญแจจาก config.local.json — ไม่มีก็สร้างใหม่แล้วเขียนกลับ (ครั้งแรกครั้งเดียว)
function initKey(configFile) {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(configFile, "utf8")) || {}; } catch {}
  if (!/^[0-9a-f]{64}$/i.test(String(cfg.secretKey || ""))) {
    cfg.secretKey = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(configFile, JSON.stringify(cfg, null, 2), "utf8");
    console.log("[secrets] สร้างกุญแจเข้ารหัสใหม่ใน config.local.json — ย้ายเครื่องต้องเอาไฟล์นี้ไปด้วย");
  }
  KEY = Buffer.from(cfg.secretKey, "hex");
  return cfg.secretKey;
}

/* จำคู่ ตัวจริง→ตัวเข้ารหัส ไว้ — save() เขียน kv ทุกครั้ง รหัส ~1,650 ตัว + โทเคนอีกเท่ากัน
 * ถ้าเข้ารหัสใหม่ทุกรอบ (IV สุ่ม) จะกิน CPU ทุกครั้งที่มีคนบันทึกใบ · ข้อความเดียวกันได้ตัวเข้ารหัสเดิม = บอกได้แค่ว่า "ค่าเท่ากัน" ยอมรับได้ */
const memo = new Map();
function seal(v) {
  if (typeof v !== "string" || !v || v.startsWith(PFX) || !KEY) return v;
  if (memo.has(v)) return memo.get(v);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const ct = Buffer.concat([c.update(v, "utf8"), c.final()]);
  const out = PFX + Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
  memo.set(v, out);
  return out;
}

let openFails = 0;
function open(v) {
  if (typeof v !== "string" || !v.startsWith(PFX)) return v;      // ค่าเก่าที่ยังไม่ได้เข้ารหัส
  try {
    const b = Buffer.from(v.slice(PFX.length), "base64");
    const d = crypto.createDecipheriv("aes-256-gcm", KEY, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    const plain = Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
    memo.set(plain, v);          // save() รอบแรกหลังเปิดเครื่องจะเขียนค่าเดิมกลับ ไม่เปลี่ยนทั้งตาราง
    return plain;
  } catch {
    openFails++;
    return v;   // กุญแจไม่ตรง — คืนของเดิมไว้ (ไม่ทำลายข้อมูล) แล้วฟ้องใน log ผ่าน failCount()
  }
}

const mapVals = (o, fn) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, fn(v)]));
const sealMap = (o) => mapVals(o, seal);
const openMap = (o) => mapVals(o, open);
// เมล: เข้ารหัสเฉพาะช่อง pass โครงอื่นเหมือนเดิม (สคริปต์อื่นที่อ่าน kv mail ยังอ่านได้)
const sealMail = (m) => (m && m.pass ? { ...m, pass: seal(m.pass) } : m);
const openMail = (m) => (m && m.pass ? { ...m, pass: open(m.pass) } : m);

module.exports = { initKey, seal, open, sealMap, openMap, sealMail, openMail, failCount: () => openFails, PFX };
