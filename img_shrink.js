/* ===== ย่อรูปที่อัปโหลด — ทำใน worker thread (16 พ.ย. 2026) =====
 * หน้างาน: "มองอนาคต 10 ปี" — รูปอะไหล่ไม่เคยถูกย่อ 151 รูป = 592 MB (เฉลี่ย 4.7 MB/รูป จากกล้องมือถือตรง ๆ)
 * ส่วนรูปใบเช็คถูกย่อในหน้าเว็บ (shrinkShot ใน public/shots.js) เหลือเฉลี่ย 64 KB
 *
 * ใช้เกณฑ์เดียวกับ shrinkShot: ด้านยาวสุด 1280 px · JPEG คุณภาพ 80 · เล็กอยู่แล้ว (≤1280 px และ < 900 KB) = คืนของเดิม
 * ⚠ jimp ถอดรหัส JPEG 5 MB ใช้ CPU ~1 วินาที — ห้ามทำบนเธรดหลัก (เว็บค้างทั้งโรงงาน) จึงแยกเป็น worker ต่อรูป
 * ⚠ ย่อไม่ได้ (ไฟล์เสีย/ไม่ใช่รูป) = คืนของเดิม ไม่ throw — ได้รูปใหญ่ดีกว่าไม่ได้รูปเลย
 *
 * ใช้: const { shrinkImage } = require("./img_shrink");  const out = await shrinkImage(buf, "jpg");
 */
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");
const MAX_PX = 1280, JPG_Q = 80, SMALL_BYTES = 900 * 1024;

if (!isMainThread && workerData && workerData.__imgShrink) {
  (async () => {
    const buf = Buffer.from(workerData.buf);
    try {
      const Jimp = require("jimp");
      const img = await Jimp.read(buf);
      const w = img.bitmap.width, h = img.bitmap.height, big = Math.max(w, h);
      if (big <= MAX_PX && buf.length < SMALL_BYTES) return parentPort.postMessage({ same: true });
      if (big > MAX_PX) img.scaleToFit(MAX_PX, MAX_PX);
      const png = /^png$/i.test(workerData.ext);
      const out = png ? await img.getBufferAsync(Jimp.MIME_PNG) : await img.quality(JPG_Q).getBufferAsync(Jimp.MIME_JPEG);
      parentPort.postMessage({ out, w: img.bitmap.width, h: img.bitmap.height });
    } catch (e) { parentPort.postMessage({ same: true, error: e.message }); }
  })();
}

/** คืน Buffer ที่ย่อแล้ว (หรือของเดิมถ้าเล็กอยู่แล้ว/ย่อไม่ได้/ย่อแล้วใหญ่กว่า) */
function shrinkImage(buf, ext) {
  return new Promise((resolve) => {
    let w;
    try { w = new Worker(__filename, { workerData: { __imgShrink: 1, buf, ext: String(ext || "jpg") } }); }
    catch { return resolve(buf); }
    const t = setTimeout(() => { w.terminate(); resolve(buf); }, 60e3);   // รูปแปลก ๆ ค้าง = ยอมใช้ของเดิม
    w.once("message", (m) => {
      clearTimeout(t); w.terminate();
      resolve(m && m.out && Buffer.from(m.out).length < buf.length ? Buffer.from(m.out) : buf);
    });
    w.once("error", () => { clearTimeout(t); resolve(buf); });
  });
}

/* ===== รูปย่อสำหรับฝังใน Excel (26 พ.ย. 2026 หน้างาน: "spare part อยากให้เวลากด EXPORT เอารูปไปด้วย") =====
 * รูปอะไหล่จริงรวม ~28 MB (199 รูป) — ฝังตรง ๆ ไฟล์ Excel บวมเปิดช้า จึงย่อเป็นสี่เหลี่ยมจัตุรัส THUMB_PX พื้นขาว
 *   (contain — รูปไม่บิด · ทุกรูปขนาดเท่ากัน ไม่ต้องเก็บกว้าง/สูง · PNG โปร่งใสไม่กลายเป็นดำ)
 * ทำทั้งชุดใน worker เดียว (ถอดรหัสรูปใช้ CPU ~0.2 วิ/รูป — ห้ามบนเธรดหลัก) · อ่านไม่ได้ = ข้าม (ช่องรูปว่าง) ไม่ throw */
const THUMB_PX = 160;
if (!isMainThread && workerData && workerData.__thumbs) {
  (async () => {
    const Jimp = require("jimp"), fs = require("fs"), out = {};
    for (const [key, fp] of workerData.list) {
      try {
        const img = await Jimp.read(fs.readFileSync(fp));
        img.background(0xFFFFFFFF).contain(THUMB_PX, THUMB_PX);
        out[key] = await img.quality(75).getBufferAsync(Jimp.MIME_JPEG);
      } catch {}
    }
    parentPort.postMessage(out);
  })();
}

/** list = [[key, path], ...] → { key: Buffer JPEG THUMB_PX×THUMB_PX } (รูปที่ย่อไม่ได้ไม่อยู่ในผลลัพธ์) */
function thumbImages(list) {
  return new Promise((resolve) => {
    if (!list.length) return resolve({});
    let w;
    try { w = new Worker(__filename, { workerData: { __thumbs: 1, list } }); }
    catch { return resolve({}); }
    const t = setTimeout(() => { w.terminate(); resolve({}); }, 120e3);
    w.once("message", (m) => {
      clearTimeout(t); w.terminate();
      const r = {}; Object.entries(m || {}).forEach(([k, v]) => (r[k] = Buffer.from(v)));
      resolve(r);
    });
    w.once("error", () => { clearTimeout(t); resolve({}); });
  });
}

module.exports = { shrinkImage, thumbImages, MAX_PX, JPG_Q, THUMB_PX };
