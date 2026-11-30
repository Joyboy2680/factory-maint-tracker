/* ===== ⏰ ถึงเวลา PM ในหน้า Daily (26 พ.ย. 2026) =====
 * หน้างาน: "ให้มี NOTIFY แจ้งเตือนเมื่อถึงเวลา PM แล้ว"
 * PM ทำเดือนละใบ — ตั้งแต่วันที่ 1 ของเดือน เครื่องที่ใบเดือนนี้ยังไม่ครบ = ถึงเวลาแล้ว (server: GET /api/pm/due · กติกา "ครบ" ตัวเดียวกับเมลเตือนวันที่ 25)
 *
 * - เมนู "⏰ ถึงเวลา PM N" ในแถบข้าง (#pmDuePill) ท่าเดียวกับ 📝 / 🔔 — ⚠ ห้ามทำปุ่มลอย (ทับปุ่มบันทึกของใบเช็คบนมือถือ · public/CLAUDE.md)
 * - แถบด้านบน (.setup-banner.pm-banner) **วันละครั้งต่อพื้นที่** ต่อเครื่อง (localStorage.pm_due_seen) · ไม่บังงาน หายเองใน 20 วิ · ไม่มีเสียง
 * - กด = ไปหน้า PM Preventive · โชว์เฉพาะสมาชิกขึ้นไป (คนทำ PM) · พื้นที่ "ALL" ไม่โชว์
 * - app.js เรียก pmBell.refresh() จาก refreshAll() = SSE มาเมื่อไร (มีคนบันทึกใบ PM) เลขลดเอง */
window.pmBell = (function () {
  const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const ls = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
  const goPm = () => { const b = document.querySelector('.nav-item[data-view="pm"]'); if (b) b.click(); };
  let bound = false;
  async function refresh(zone, role) {
    const pill = document.getElementById("pmDuePill");
    if (!pill) return;
    if (!bound) { bound = true; pill.addEventListener("click", goPm); }   // ⚠ addEventListener — bindUI ตั้ง .onclick ทุก .nav-item ทีหลัง
    if (!["member", "leader", "admin"].includes(role) || !zone || zone === "ALL") { pill.hidden = true; return; }
    let j = null;
    try { j = await (await fetch("/api/pm/due?zone=" + encodeURIComponent(zone), { cache: "no-store" })).json(); } catch (e) { return; }   // ถามไม่ได้ = คงของเดิม
    if (!j || !Array.isArray(j.list)) return;
    const n = j.list.length;
    pill.hidden = !n;
    const b = document.getElementById("pmDueN"); if (b) b.textContent = n;
    pill.title = j.list.map((x) => `${x.name} — ${x.state === "none" ? "ยังไม่ได้เริ่ม" : "ทำแล้ว " + x.done + "/" + x.total}`).join("\n");
    if (!n) return;
    const key = zone + "|" + new Date().toISOString().slice(0, 10);
    if (ls.get("pm_due_seen") === key) return;
    ls.set("pm_due_seen", key);
    banner(n, j.month);
  }
  let bnT = 0;
  function banner(n, month) {
    let b = document.getElementById("pmBanner");
    if (!b) {
      b = document.createElement("div"); b.id = "pmBanner"; b.className = "setup-banner pm-banner";
      b.setAttribute("role", "status");
      document.body.appendChild(b);
      b.addEventListener("click", (e) => {
        if (e.target.closest(".sb-x")) b.classList.remove("on");
        if (e.target.closest(".sb-go")) { b.classList.remove("on"); goPm(); }
      });
    }
    b.innerHTML = `<span class="sb-ic">⏰</span><span class="sb-t">ถึงเวลา PM เดือน ${esc(TH_MON[(month || 1) - 1])} — ยังไม่ครบ <b>${n}</b> เครื่อง<small>บันทึกใบ PM ได้ที่หน้า PM Preventive</small></span>
      <button type="button" class="sb-go">ไปที่ PM</button><button type="button" class="sb-x" title="ปิด">✕</button>`;
    // แถบของ 🔔 ขอ Setup ใช้ที่เดียวกัน — มีอยู่แล้วให้แถบนี้ลงต่ำกว่า
    const sb = document.getElementById("setupBanner");
    b.style.top = sb && sb.classList.contains("on") ? (sb.offsetHeight + 18) + "px" : "";
    b.classList.add("on");
    clearTimeout(bnT); bnT = setTimeout(() => b.classList.remove("on"), 20000);
  }
  return { refresh };
})();
