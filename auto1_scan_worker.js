// ตัวสแกน log ดิบของ Automation 1 ที่รันใน worker thread (25 ก.ย. 2026)
// สแกน 1 สถานี 1 วัน = list ไฟล์ข้ามเครือข่าย ~15 วิ — ทำใน thread หลักแล้วทั้ง server ค้างทุกคน
// worker ตัวเดียวรับงานทีละชิ้น ({id, base, day, station}) จาก scanDayAsync() ใน auto1_logs.js
// ไม่แตะ DB (thread หลักเป็นคนเขียน) · ถูกปิดทิ้งเมื่อว่าง 1 นาที
const { parentPort } = require("worker_threads");
const fs = require("fs");
const path = require("path");
const a1 = require("./auto1_logs.js");

parentPort.on("message", ({ id, base, day, station }) => {
  try {
    // โฟลเดอร์สถานีหาย/เน็ตหลุดกลางทาง = ถือว่าสแกนไม่สำเร็จ ห้ามคืน [] (จะกลายเป็น "0 ชิ้น" ค้างในแคช)
    if (!fs.existsSync(path.join(base, station))) throw new Error("เข้าโฟลเดอร์ " + station + " ไม่ได้");
    const evs = station === "ICT" ? a1.scanIct(base, day) : a1.scanFct(base, day);
    parentPort.postMessage({ id, ok: true, evs });
  } catch (e) {
    parentPort.postMessage({ id, ok: false, error: String((e && e.message) || e) });
  }
});
