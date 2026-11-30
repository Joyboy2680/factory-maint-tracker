/* ===== กระดิ่ง "🔔 ขอ Setup" ในหน้า Daily (22 ก.ย. 2026) =====
 * หน้างาน: "Production กดแล้ว engineer ในพื้นที่นั้นรู้" — ช่างเปิดหน้า Daily ค้างไว้ทั้งกะอยู่แล้ว
 * จึงวางกระดิ่งไว้ที่นี่ ไม่ต้องให้ช่างไปเปิดหน้า /setup ค้างอีกจอ
 *
 * - เป็น "เมนูในแถบข้าง" (#setupAlertPill) + เลขมุมปุ่ม ☰ บนมือถือ (#setupAlertDot)
 *   ท่าเดียวกับ 📝 บันทึกใหม่ — ⚠ ปุ่มลอยมุมจอเคยทับปุ่มบันทึกของใบเช็คบนมือถือ (public/CLAUDE.md)
 * - app.js เรียก setupBell.refresh() จาก refreshAll() = ทุกครั้งที่ SSE บอกว่ามีของใหม่ ไม่ต้องตั้งเวลาถามเอง
 * - โชว์เฉพาะสมาชิกขึ้นไป (ช่าง) · พื้นที่ที่ไม่มีระบบนี้ server ตอบ n=0 ปุ่มก็ไม่ขึ้นเอง
 * - นับเพิ่ม = ปุ่มกระพริบ + เสียงสั้น 2 ที (ไม่เด้งกล่องทับ — ช่างอาจกำลังกรอกใบอยู่)
 * - ⚠ เป็นแค่ "กระดิ่ง" — การรับงาน/กรอกผลทั้งหมดอยู่หน้า /setup (setup.js) */
window.setupBell = (function () {
  let last = -1, audio = null;
  const SILENT = true;   // false = กลับไปติ๊ด + แถบแจ้งแบบเดิม
  function beep() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.28].forEach((t) => {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = "sine"; o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, audio.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + t + 0.22);
        o.connect(g).connect(audio.destination);
        o.start(audio.currentTime + t); o.stop(audio.currentTime + t + 0.24);
      });
    } catch (e) {}
  }
  async function refresh(zone, token, role) {
    const pill = document.getElementById("setupAlertPill");
    const dot = document.getElementById("setupAlertDot");
    if (!pill) return;
    const hide = () => { pill.hidden = true; if (dot) dot.hidden = true; };
    if (!["member", "leader", "admin"].includes(role) || !zone || zone === "ALL") return hide();
    let j = null;
    try {
      const r = await fetch("/api/setup/pending?zone=" + encodeURIComponent(zone), { headers: token ? { "x-auth-token": token } : {} });
      j = await r.json();
    } catch (e) { return; }                       // ถามไม่สำเร็จ = คงของเดิมไว้ ไม่ใช่ล้างเป็นศูนย์
    if (!j || typeof j.n !== "number") return;
    const n = j.n;
    pill.hidden = !n;
    pill.href = "/setup?zone=" + encodeURIComponent(zone);
    const b = document.getElementById("setupAlertN"); if (b) b.textContent = n;
    pill.title = (j.list || []).map((x) => `#${x.id} ${x.machineName} → ${x.toModel}` +
      (x.status === "after" ? " (เช็คหลังใช้งาน)" : x.status === "approve" ? " (รออนุมัติ)" : "")).join("\n");
    if (dot) { dot.hidden = !n; dot.textContent = n > 99 ? "99+" : n; }
    /* 28 พ.ย. 2026 หน้างาน: "pop up แจ้งเตือน เอาไว้ 3 zone ALL AREA, Setup, Line stop … เอากระดิ่งมาก็ได้แต่ขึ้นแค่เลขพอไม่ต้องเตือน"
     * = หน้า Daily / Fixture ขึ้นแค่เลข — ไม่ติ๊ด ไม่กระพริบ ไม่มีแถบลงมาจากด้านบนแล้ว (beep()/banner() เก็บไว้ ไม่ได้เรียก) */
    if (SILENT) { last = n; return; }
    if (last >= 0 && n > last) {
      pill.classList.remove("pulse"); void pill.offsetWidth; pill.classList.add("pulse"); beep();
      banner(j.list || [], zone);
    }
    last = n;
  }
  /* แถบลงมาจาก "ด้านบน" จอ ตอนมีคำขอใหม่ (22 ก.ย. 2026 — หน้างาน: "แล้วจะรู้ได้ไงว่า Production ส่งคำร้องมา")
   * เลขในเมนูอย่างเดียวคนดู Dashboard อยู่ไม่เห็น · ⚠ อยู่บน ไม่ใช่ล่าง — ล่างจอคือปุ่มบันทึกของใบเช็คบนมือถือ
   * ไม่บังงาน: ไม่มีพื้นหลังดำคลุม · หายเองใน 15 วิ · แตะ ✕ ปิดได้ · แตะ "ไปดู" = เปิดหน้า /setup */
  let bnT = 0;
  function banner(list, zone) {
    const x = list.filter((r) => r.status === "req").slice(-1)[0] || list.slice(-1)[0];
    if (!x) return;
    let b = document.getElementById("setupBanner");
    if (!b) {
      b = document.createElement("div"); b.id = "setupBanner"; b.className = "setup-banner";
      b.setAttribute("role", "status");
      document.body.appendChild(b);
      b.addEventListener("click", (e) => { if (e.target.closest(".sb-x")) { b.classList.remove("on"); } });
    }
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const what = x.status === "req" ? `Production ขอ Setup <b>${esc(x.groupName || x.machineName)}</b> → <b>${esc(x.toModel)}</b>`
      : x.status === "after" ? `รอเช็คหลังใช้งาน <b>${esc(x.machineName)}</b> · ${esc(x.toModel)}`
      : `รอ ENG อนุมัติ <b>${esc(x.machineName)}</b> · ${esc(x.toModel)}`;
    b.innerHTML = `<span class="sb-ic">🔔</span><span class="sb-t">${what}${x.requestBy ? `<small>โดย ${esc(x.requestBy)}</small>` : ""}</span>
      <a class="sb-go" href="/setup?zone=${encodeURIComponent(zone)}">ไปดู</a><button type="button" class="sb-x" title="ปิด">✕</button>`;
    b.classList.add("on");
    clearTimeout(bnT); bnT = setTimeout(() => b.classList.remove("on"), 15000);
  }
  return { refresh };
})();
