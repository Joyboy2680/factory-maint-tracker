/* ===== กันโหลดรูปเก็บ — "ดูได้ แต่ไม่ให้เซฟ" =====
 * ใส่ไว้ทุกหน้า (แท็ก <script src="nosave.js"> ก่อนสคริปต์ของหน้านั้น)
 * ครอบคลุมรูปทุกใบในระบบ: รูปที่ช่างถ่าย, รูปคู่มือ, รูปอะไหล่, รูปประชุมส่งกะ,
 * รูป Revision Log, QR — ไม่ต้องไปแปะรายรูป รูปที่ JS วาดมาทีหลังก็โดนด้วย
 * เพราะดักที่ document ไม่ได้ผูกกับ element
 *
 * สิ่งที่กันได้จริง (ทางลัดที่คนทั่วไปใช้):
 *   - คลิกขวา > Save image as...      (contextmenu)
 *   - ลากรูปออกไปวางที่โฟลเดอร์/แชท   (dragstart)
 *   - กดค้างบนมือถือแล้วเด้งเมนูเซฟ    (touch callout + user-select)
 *   - Ctrl+S / Ctrl+U บนหน้าที่มีรูป
 *
 * สิ่งที่กัน "ไม่ได้" และไม่มีทางกันได้ด้วย JS — ต้องรู้ไว้ อย่าเข้าใจผิดว่าปลอดภัยแล้ว:
 *   - เปิด DevTools แล้วหยิบไฟล์จากแท็บ Network
 *   - ก๊อป URL ของรูป (/check_images/xxx.jpg) ไปเปิดตรงๆ แล้วเซฟ
 *   - screenshot / ถ่ายจอด้วยมือถืออีกเครื่อง
 * ถ้าต้องการกันจริงจังกว่านี้ต้องกันที่ฝั่ง server (เช็ค session + Referer ก่อนส่งไฟล์รูป)
 * — ยังไม่ได้ทำ ดู docs/check-photos.md
 */
(function () {
  "use strict";

  // รูปทุกชนิดที่แสดงบนหน้า — canvas ด้วย เพราะ QR ถูกวาดเป็น canvas
  function isImage(el) {
    if (!el || !el.tagName) return false;
    var t = el.tagName.toUpperCase();
    return t === "IMG" || t === "CANVAS" || t === "PICTURE" || t === "SVG";
  }
  function inViewer(el) {
    return !!(el && el.closest && el.closest(".lightbox, .cam-stage, .shot-thumb, .img-thumb"));
  }

  document.addEventListener("contextmenu", function (e) {
    if (isImage(e.target) || inViewer(e.target)) e.preventDefault();
  }, true);

  document.addEventListener("dragstart", function (e) {
    if (isImage(e.target)) e.preventDefault();
  }, true);

  // Ctrl+S (save page) / Ctrl+U (view source) — ทางลัดที่ได้รูปไปทั้งหน้า
  document.addEventListener("keydown", function (e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    var k = (e.key || "").toLowerCase();
    if (k === "s" || k === "u") e.preventDefault();
  }, true);

  // กดค้างบนมือถือ (iOS/Android) แล้วเด้งเมนู "บันทึกรูปภาพ"
  var css = document.createElement("style");
  css.textContent =
    "img,canvas{-webkit-touch-callout:none;-webkit-user-drag:none;user-drag:none;" +
    "-webkit-user-select:none;user-select:none;}";
  (document.head || document.documentElement).appendChild(css);
})();
