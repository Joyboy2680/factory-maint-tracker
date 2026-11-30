/* ห่อ / แกะ ไฟล์อัปเดตโค้ดที่วางไว้บนไดรฟ์กลางของโรงงาน (14 ต.ค. 2026 · docs/git-update.md)
 *
 *   node update_pack.js seal <git bundle> <ไฟล์ปลายทาง .pack>     ← เครื่องพัฒนา (update_send.ps1)
 *   node update_pack.js open <ไฟล์ .pack> <git bundle ปลายทาง>    ← เครื่องเซิร์ฟเวอร์ (auto_update.ps1)
 *
 * ไดรฟ์กลางมีคนอื่นเข้าได้ จึงเข้ารหัสทั้งไฟล์ด้วย AES-256-GCM:
 *   - อ่านไม่ออก  — คนที่เปิดไดรฟ์เห็นแค่ว่ามีไฟล์
 *   - ปลอมไม่ได้  — แก้แม้แต่ไบต์เดียว open จะไม่ผ่าน เครื่องเซิร์ฟเวอร์ไม่รับ
 * กุญแจทำจาก secretKey ใน config.local.json ซึ่งมีแค่ในสองเครื่อง (ไฟล์นั้นไปกับ external drive ตอนย้ายเครื่อง)
 * ⚠ ห้ามพิมพ์กุญแจหรือ secretKey ออก log
 *
 * exit: 0 สำเร็จ · 2 แกะไม่ออก (กุญแจไม่ตรง / ไฟล์ถูกแก้ / ไม่ใช่ไฟล์ของเรา) · 3 อย่างอื่น (หาไฟล์ไม่เจอ เขียนไม่ได้ ฯลฯ) */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const MAGIC = Buffer.from("MUPD1\n", "ascii");
const MAX = 200 * 1048576;   // โค้ดทั้งประวัติ ~4 MB — เกินนี้ไม่ใช่ของเรา

function key() {
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "config.local.json"), "utf8"));
  if (!/^[0-9a-f]{64}$/i.test(String(cfg.secretKey || ""))) throw new Error("config.local.json ไม่มี secretKey");
  return crypto.createHmac("sha256", String(cfg.secretKey)).update("maint-update-pack-v1").digest();
}
/* เขียนลงชื่อชั่วคราวก่อนแล้วค่อยเปลี่ยนชื่อ — อีกเครื่องจะไม่มีวันอ่านเจอไฟล์ที่เขียนค้างครึ่งเดียว */
function writeWhole(file, buf) {
  const tmp = file + ".part";
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
}

function seal(src, dst) {
  const plain = fs.readFileSync(src);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  writeWhole(dst, Buffer.concat([MAGIC, iv, c.getAuthTag(), ct]));
}
function open(src, dst) {
  if (fs.statSync(src).size > MAX) { const e = new Error("ไฟล์ใหญ่เกินไป"); e.bad = true; throw e; }
  const b = fs.readFileSync(src);
  const n = MAGIC.length;
  if (b.length < n + 28 || !b.subarray(0, n).equals(MAGIC)) { const e = new Error("ไม่ใช่ไฟล์อัปเดตของระบบนี้"); e.bad = true; throw e; }
  const d = crypto.createDecipheriv("aes-256-gcm", key(), b.subarray(n, n + 12));
  d.setAuthTag(b.subarray(n + 12, n + 28));
  let plain;
  try { plain = Buffer.concat([d.update(b.subarray(n + 28)), d.final()]); }
  catch { const e = new Error("แกะไม่ออก — กุญแจไม่ตรงกัน หรือไฟล์ถูกแก้"); e.bad = true; throw e; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  writeWhole(dst, plain);
}

const [cmd, a, b] = process.argv.slice(2);
try {
  if (cmd === "seal" && a && b) seal(a, b);
  else if (cmd === "open" && a && b) open(a, b);
  else { console.error("usage: node update_pack.js seal|open <from> <to>"); process.exit(3); }
} catch (e) {
  console.error(e.message);
  process.exit(e.bad ? 2 : 3);
}
