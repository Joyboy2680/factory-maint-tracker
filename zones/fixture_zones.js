/* พื้นที่ที่ใช้ระบบ "fixture" (เช็ค fixture เดือนละครั้งจากใบ .xlsx ของโรงงาน)
 *
 * ตารางนี้เป็นแหล่งความจริงที่เดียวของทั้ง 2 ฝั่ง:
 *   - fixture.js       ใช้รู้ว่ามีพื้นที่ไหนบ้าง อ่าน zones/<CODE>/fixtures.json ของใครไปเสิร์ฟ
 *   - extract.js       ใช้รู้ว่าจะไปถอดใบจากโฟลเดอร์ไหน แล้วเขียนผลลงที่ไหน
 * เพิ่มพื้นที่ใหม่ = เพิ่มบรรทัดตรงนี้ + รัน `node zones/FIXTURE/extract.js <CODE>` + เติม
 * "fixture" ลงใน systems ของโซนนั้นใน server.js (ดู zones/README.md)
 *
 * src = โฟลเดอร์ใบต้นฉบับ (relative จากรากโปรเจกต์) — Export เขียนกลับลงไฟล์พวกนี้
 * โครงใบต้องเป็นแบบเดียวกัน (แถว 6-27 = รายการ, คอลัมน์ I..T = ม.ค.-ธ.ค., แถว 28/29/31
 * = วันที่/ผู้ปฏิบัติงาน/ผู้อนุมัติ) ซึ่งใบ Bosch ก็ใช้ฟอร์มเดียวกันเป๊ะ ตรวจแล้ว */
module.exports = {
  FIXTURE: { src: ["Check sheet", "Fixture"], label: "Fixture" },
  BOSCH: { src: ["Check sheet", "BOSCH", "fixture"], label: "Bosch" },
  /* KOITO (18 ก.ย. 2026) หน้างาน: "KOITO มี FIXTURE ให้แล้วนะ ทำเหมือนเดิมเลยเชื่อมกัน"
   * ใบใน `Check sheet/KOITO/Main. fixture koito|nal` = สมุดชุดเดียวกับ
   * `Check sheet/Fixture/Main. fixture koito|nal` ที่ FIXTURE ถอดอยู่แล้ว (105 ตัว)
   *   dirs   อ่านเฉพาะ 2 โฟลเดอร์นี้ — ที่เหลือใน Check sheet/KOITO คือใบเช็คเครื่องรายวันของ FCT
   *   parent ยืม id จาก FIXTURE (จับคู่ ไฟล์+ชีต) ผลตรวจจึงใช้ใบเดียวกัน เหมือน BOSCH ทุกอย่าง */
  KOITO: { src: ["Check sheet", "KOITO"], dirs: ["Main. fixture koito", "Main. fixture nal"],
           parent: "FIXTURE", label: "Koito" },
/* ⚠ ICT / FCT / CUTTING **ไม่ได้อยู่ในตารางนี้แล้ว** (8 ก.ย. 2026)
   * รอบแรกตั้งไว้เป็นพื้นที่ fixture แต่ของจริงที่หน้างานใช้คือใบเช็คเครื่องรายวัน
   * ย้ายไปเป็น daily + PM + spare แล้ว — ดู zones/ALLMACHINE/
   * ถ้าเติมกลับมาที่นี่ หน้า /fixture?zone=ICT จะกลับมาโผล่ซ้อนกับหน้า Daily ของพื้นที่เดียวกัน */
};
