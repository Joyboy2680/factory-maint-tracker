/* ===== ต่อ SSE ให้หน้าที่ยังไม่มี (30 ก.ย. 2026) =====
 * หน้า Spare / OEE (กรอกมือ) / Shift / Revision / ตั้งค่าระบบ เดิมไม่มี EventSource เลย:
 *   - คนอื่นแก้ข้อมูล จอเราไม่ขยับจนกว่าจะกดรีเฟรชเอง
 *   - อัปเดตโค้ดแล้ว แท็บที่เปิดค้างไม่มีแถบ "มีเวอร์ชันใหม่" (checkAppVersion ใน appver.js) รัน .js เก่าต่อไปเรื่อย ๆ
 *
 * ใช้: liveSync({ page: "spare", onUpdate: () => ... })   (โหลด appver.js ก่อนไฟล์นี้)
 *   onUpdate ไม่ส่ง = ได้แค่แถบเวอร์ชันใหม่ (หน้าตั้งค่าระบบ — ฟอร์มยาว รีเฟรชทับตอนพิมพ์ไม่ได้)
 * กติกาเดียวกับ refreshSoon() ของ app.js: รอ 1.5 วิ รวบหลาย event เป็นครั้งเดียว
 * ⚠ กำลังพิมพ์ / มีหน้าต่างเปิดอยู่ = เลื่อนไปก่อน (เช็คใหม่ทุก 5 วิ) — ห้ามวาดทับของที่คนกำลังกรอก */
function liveSync(opts) {
  if (liveSync._on) return;           // boot() ถูกเรียกซ้ำตอนล็อกอินใหม่ได้ — ต่อสายเดียวพอ
  liveSync._on = true;
  opts = opts || {};
  const busy = () => {
    if (opts.busy && opts.busy()) return true;
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== "checkbox" && a.type !== "radio") return true;
    return !![...document.querySelectorAll(".modal, .nice-overlay, .sx-modal")]
      .some((m) => !m.classList.contains("hidden") && getComputedStyle(m).display !== "none");
  };
  let t = 0;
  const run = () => {
    if (busy()) { t = setTimeout(run, 5000); return; }
    try { Promise.resolve(opts.onUpdate()).catch(() => {}); } catch {}
  };
  try {
    const es = new EventSource(`/api/events?name=${encodeURIComponent(opts.name || "-")}&ip=${encodeURIComponent(opts.page || "-")}`);
    es.onmessage = (ev) => {
      let d; try { d = JSON.parse(ev.data); } catch { return; }
      if (d.type === "connected") { if (typeof checkAppVersion === "function") checkAppVersion(d.ver); return; }
      // สัญญาณเฉพาะเรื่อง เช่น "locker" (ตู้อะไหล่) — liveSync({ on: { locker: fn } }) · ไม่ผ่านด่าน busy เพราะไม่ได้วาดทับฟอร์ม
      if (opts.on && typeof opts.on[d.type] === "function") { try { opts.on[d.type](d); } catch {} return; }
      if (d.type !== "update" || !opts.onUpdate) return;
      clearTimeout(t);
      t = setTimeout(run, 1500);
    };
  } catch {}
}
