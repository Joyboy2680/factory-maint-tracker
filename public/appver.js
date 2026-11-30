/* ===== แถบเตือน "มีเวอร์ชันใหม่" — ใช้ร่วมกันทุกหน้า =====
 * เดิมอยู่ใน app.js (หน้า Daily) แยกออกมา 2 ก.ย. 2026 ตอนทำหน้า Fixture
 *
 * ปัญหาที่แก้: จอหน้างานกับมือถือเปิดค้างไว้ข้ามวัน พอมีการอัปเดตโค้ดหน้าเว็บ
 * ตัวที่ค้างอยู่ยังรัน .js ตัวเก่าที่โหลดไปแล้ว (ไม่โหลดใหม่จนกว่าจะรีเฟรช)
 * เคยทำให้เข้าใจผิดว่า "แก้แล้วแต่ยังเห็นของเดิม" ทั้งที่ฝั่ง server ถูกแล้ว
 *
 * วิธีใช้: หน้าไหนมี EventSource อยู่แล้ว ให้เรียกตอนได้ event "connected"
 *     if (d.type === "connected") checkAppVersion(d.ver);
 * server ใส่ APP_VER มากับ event นั้นให้เอง (ดู server.js) และ SSE จะต่อใหม่ทุกครั้งที่
 * server รีสตาร์ต = ทุกครั้งที่อัปเดตโค้ด จึงไม่ต้องมี polling แยก
 *
 * ปกติ **ไม่รีเฟรชให้เอง** เพราะคนอาจกำลังกรอกใบเช็คค้างอยู่ — ขึ้นแถบให้กดเอง
 * ยกเว้นหน้าของฝ่ายผลิต (/setup /linestop · 3 พ.ย. 2026): ส่ง { autoReload: true } = รีเฟรชเองตอนไม่มีใครกรอกค้าง
 * เหตุ: จอ Production เปิดค้างด้วยหน้าเก่า กดขอ ICT เครื่องเดียวทั้งที่รวมเป็น AUTOMATION 1 แล้ว (ใบ #57)
 * CSS ของแถบอยู่ใน style.css (.ver-bar) ซึ่งทุกหน้าโหลดอยู่แล้ว */
/* ===== ตัวสำรองสุดท้าย: อย่าให้ error ตายเงียบ =====
 * เพิ่ม 9 ก.ย. 2026 หลังทดสอบเจอว่า promise ที่ reject แล้วไม่มีใครรับ ทำให้ "จอนิ่ง"
 * ช่างกดบันทึก ไม่มีอะไรขึ้นบนจอเลย นึกว่าเครื่องค้าง กดซ้ำ แล้วใบไม่เข้าระบบโดยไม่มีใครรู้
 * อยู่ในไฟล์นี้เพราะเป็นไฟล์ที่ทุกหน้าที่มี EventSource โหลดอยู่แล้ว (index.html, fixture.html)
 * ⚠ นี่คือ "ตาข่ายรับ" ไม่ใช่ทางแก้ — จุดไหนที่รู้ว่าล้มได้ต้องมี try/catch ของตัวเอง
 *   เพื่อบอกได้ว่าล้มตอนทำอะไรอยู่ ตัวนี้บอกได้แค่ว่ามีอะไรพัง
 * ขึ้นเป็นแถบล่างจอ ไม่ใช่ alert() — alert บล็อกทั้งหน้าและเด้งซ้ำได้ไม่รู้จบ */
/* CSS ของแถบ (.ver-bar / .err-bar) อยู่ใน style.css — แต่ Traceability / Station / หน้าแรก / ป้ายอะไหล่ / พิมพ์ QR
 * ไม่ได้โหลด style.css (ธีมของตัวเอง) แถบจะโผล่เป็นตัวหนังสือเปล่า ๆ ท้ายหน้า → ใส่ CSS ชุดเดียวกันให้เองครั้งเดียว (30 ก.ย. 2026)
 * ⚠ แก้หน้าตาแถบ ต้องแก้ทั้งที่นี่และใน style.css */
function ensureBarCss() {
  if (ensureBarCss.done) return; ensureBarCss.done = true;
  if (document.querySelector('link[href$="style.css"]')) return;
  const st = document.createElement("style");
  st.textContent = ".ver-bar{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:9999;display:flex;align-items:center;gap:12px;"
    + "max-width:calc(100vw - 24px);padding:11px 16px;border-radius:10px;font-size:13.5px;line-height:1.5;font-family:inherit;"
    + "background:#1e293b;color:#f1f5f9;box-shadow:0 6px 24px rgba(0,0,0,.28)}"
    + ".ver-bar b{color:#fde68a}.ver-bar button{flex:none;padding:6px 14px;border:0;border-radius:7px;cursor:pointer;font-family:inherit;"
    + "font-size:13px;font-weight:700;background:#38bdf8;color:#082f49}.ver-bar button:hover{background:#7dd3fc}"
    + ".err-bar{bottom:74px;background:#7f1d1d}.err-bar b{color:#fecaca}.err-bar button{background:#fca5a5;color:#450a0a}";
  document.head.appendChild(st);
}
function errBar(msg) {
  ensureBarCss();
  let bar = document.getElementById("errBar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "errBar"; bar.className = "ver-bar err-bar";
    document.body.appendChild(bar);
  }
  bar.innerHTML = "";
  const t = document.createElement("span");
  t.innerHTML = "\u26A0\uFE0F <b>เกิดข้อผิดพลาด</b> — " + String(msg || "ไม่ทราบสาเหตุ").slice(0, 160);
  const b = document.createElement("button");
  b.textContent = "ปิด";
  b.onclick = () => bar.remove();
  bar.appendChild(t); bar.appendChild(b);
  clearTimeout(errBar._t);
  errBar._t = setTimeout(() => bar.remove(), 12000);
}
window.addEventListener("unhandledrejection", (e) => {
  const r = e && e.reason;
  errBar((r && r.message) || r || "คำสั่งล่าสุดทำไม่สำเร็จ");
});
window.addEventListener("error", (e) => { if (e && e.message) errBar(e.message); });

/* ไม่มีหน้าต่างเปิดอยู่ และไม่ได้พิมพ์ค้างในช่องข้อความ — ช่องติ๊ก/วันที่ไม่นับ ไม่งั้นจอที่กดตัวกรองทิ้งไว้จะไม่รีเฟรชเลย */
function appIdle() {
  if (document.querySelector(".modal:not(.hidden), .nice-modal:not(.hidden), .lightbox:not(.hidden), #loginScreen:not(.hidden), .sx-modal:not(.hidden), .ob-modal:not(.hidden), .lsa-ov:not([hidden])")) return false;
  const a = document.activeElement;
  if (a && a.tagName === "TEXTAREA") return false;
  return !(a && a.tagName === "INPUT" && !["checkbox", "radio", "button", "date", "month"].includes(a.type));
}
/* หน่วงสุ่ม 3–30 วิ ไม่ให้ทุกจอโหลดพร้อมกันตอนเซิร์ฟเวอร์เพิ่งฟื้น · ถามเซิร์ฟเวอร์ก่อนโหลด ไม่งั้นรีสตาร์ทซ้อนแล้วจอค้างหน้า error ของเบราว์เซอร์ */
function autoReloadWhenIdle() {
  if (autoReloadWhenIdle.on) return;
  autoReloadWhenIdle.on = true;
  const tick = async () => {
    if (appIdle()) {
      try {
        const r = await fetch(location.href, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(15000) });
        if (r.ok && appIdle()) { location.reload(); return; }
      } catch {}
    }
    setTimeout(tick, 5000);
  };
  setTimeout(tick, 3000 + Math.random() * 27000);
}
const SILENT_RELOAD = true;
let appVerSeen = null;
function checkAppVersion(ver, opts) {
  if (!ver) return;
  if (appVerSeen === null) { appVerSeen = ver; return; }   // ครั้งแรกแค่จำไว้
  if (appVerSeen === ver) return;
  appVerSeen = ver;
  /* 24 พ.ย. 2026 หน้างาน: "อยากให้เว็บไม่ต้องโชว์ว่ามีการเปลี่ยนแปลง ให้เปลี่ยนเองได้ไหม แบบเมื่อมีคนเปิดเว็บค้างไว้อัปเดตเอง"
   * → ทุกหน้ารีเฟรชเองเงียบ ๆ ไม่ขึ้นแถบ — แต่ยังรอจนไม่มีหน้าต่างเปิด/ไม่ได้พิมพ์ค้าง (appIdle) ใบที่กรอกค้างจึงไม่หาย
   * แถบเดิมข้างล่างเก็บไว้ (ปิดด้วย SILENT_RELOAD) เผื่อหน้างานอยากได้คืน */
  if (SILENT_RELOAD) { autoReloadWhenIdle(); return; }
  const auto = !!(opts && opts.autoReload);
  if (auto) autoReloadWhenIdle();
  if (document.getElementById("verBar")) return;           // ขึ้นแล้วไม่ต้องซ้ำ
  ensureBarCss();
  const bar = document.createElement("div");
  bar.id = "verBar"; bar.className = "ver-bar";
  bar.innerHTML = auto ? `<span>\u{1F504} <b>มีเวอร์ชันใหม่</b> — จะโหลดใหม่ให้เองเมื่อไม่มีงานที่กรอกค้าง</span>`
    : `<span>\u{1F504} <b>มีเวอร์ชันใหม่</b> — หน้านี้ยังเป็นของเก่า กดโหลดใหม่เพื่อให้ตรงกัน</span>`;
  const btn = document.createElement("button");
  btn.textContent = "โหลดใหม่";
  btn.onclick = () => location.reload(true);
  bar.appendChild(btn);
  document.body.appendChild(bar);
}

/* ===== สาย SSE ห้ามกินช่องจนกดไปหน้าอื่นไม่ได้ (25 พ.ย. 2026) =====
 * หน้างาน: "ทำไมกด ZONE บางครั้งยังค้างอยู่อ่ะ"
 * ต้นเหตุ: เว็บเป็น http (HTTP/1.1) เบราว์เซอร์ต่อเครื่องเซิร์ฟเวอร์พร้อมกันได้แค่ 6 สาย ทุกแท็บรวมกัน
 *   และทุกหน้าถือสาย /api/events ค้างไว้หน้าละ 1 สาย → เปิดเว็บค้างไว้ 5 แท็บ แท็บที่ 6 กดการ์ดพื้นที่แล้วค้างไม่ไปไหน
 *   (ทดสอบบนเว็บจริง: แท็บ 1–5 กดแล้วไป 0.7–1.3 วิ · แท็บที่ 6 ค้างเกิน 30 วิ) — สายของหน้าตัวเองก็ยังค้างอยู่ตอนขอหน้าใหม่
 * ทางแก้ที่นี่ที่เดียว (ไฟล์นี้โหลดก่อนทุกไฟล์ที่เปิด EventSource): ห่อ EventSource ให้
 *   - แท็บที่ถูกซ่อน (สลับไปแท็บอื่น / ย่อหน้าต่าง) เกิน 3 วิ = ปิดสาย · กลับมาเห็น = ต่อใหม่ + ยิงสัญญาณ "โหลดใหม่" ให้หน้าตามของที่พลาดไป
 *   - กดลิงก์ไปหน้าอื่น (beforeunload) = ปิดสายของหน้านี้ก่อนเบราว์เซอร์ขอหน้าใหม่
 * โค้ดของแต่ละหน้าไม่ต้องแก้ (ใช้ onmessage / onopen / onerror / addEventListener / close เหมือนเดิม)
 * สัญญาณที่ยิงตอนต่อใหม่ = ชนิดเดียวกับที่ server ส่ง (update / iot / robot / monitor / locker) ซึ่งเป็นแค่ "ไปโหลดใหม่" ไม่มีข้อมูลในตัว
 * Pop up แจ้งเครื่องหยุด (lsalert.js) ถามทุก 8 วิเองอยู่แล้ว ไม่ได้พึ่งสายนี้ — แท็บที่ซ่อนก็ยังเด้ง */
(function () {
  const Native = window.EventSource;
  if (!Native || Native.__guard) return;
  const HIDE_MS = 3000, PINGS = ["update", "iot", "robot", "monitor", "locker"];
  const live = new Set();
  function Guarded(url, cfg) {
    this.url = String(url); this._cfg = cfg; this._ls = []; this._es = null; this._closed = false; this._resumed = false;
    this.onmessage = null; this.onopen = null; this.onerror = null;
    live.add(this);
    if (!document.hidden) this._open();
  }
  Guarded.prototype._open = function () {
    const me = this, es = new Native(this.url, this._cfg);
    this._es = es;
    es.onopen = (e) => {
      if (me.onopen) me.onopen(e);
      if (!me._resumed) return;
      me._resumed = false;
      // ต่อใหม่หลังปิดไป = ให้หน้าโหลดของที่พลาดไประหว่างซ่อน
      PINGS.forEach((t) => { try { if (me.onmessage) me.onmessage(new MessageEvent("message", { data: JSON.stringify({ type: t, at: Date.now() }) })); } catch {} });
    };
    es.onerror = (e) => { if (me.onerror) me.onerror(e); };
    es.onmessage = (e) => { if (me.onmessage) me.onmessage(e); };
    this._ls.forEach(([t, f, o]) => es.addEventListener(t, f, o));
  };
  Guarded.prototype._pause = function () { if (this._es) { this._es.close(); this._es = null; this._resumed = true; } };
  Guarded.prototype._resume = function () { if (!this._closed && !this._es) this._open(); };
  Guarded.prototype.close = function () { this._closed = true; if (this._es) { this._es.close(); this._es = null; } live.delete(this); };
  Guarded.prototype.addEventListener = function (t, f, o) { this._ls.push([t, f, o]); if (this._es) this._es.addEventListener(t, f, o); };
  Guarded.prototype.removeEventListener = function (t, f, o) { this._ls = this._ls.filter((x) => !(x[0] === t && x[1] === f)); if (this._es) this._es.removeEventListener(t, f, o); };
  Object.defineProperty(Guarded.prototype, "readyState", { get() { return this._es ? this._es.readyState : (this._closed ? 2 : 0); } });
  Guarded.CONNECTING = 0; Guarded.OPEN = 1; Guarded.CLOSED = 2; Guarded.__guard = true;
  window.EventSource = Guarded;
  let hideT = null, leaveT = null;
  const pauseAll = () => live.forEach((g) => g._pause());
  const resumeAll = () => { clearTimeout(leaveT); if (!document.hidden) live.forEach((g) => g._resume()); };
  document.addEventListener("visibilitychange", () => {
    clearTimeout(hideT);
    if (document.hidden) hideT = setTimeout(pauseAll, HIDE_MS); else resumeAll();
  });
  /* กดลิงก์ / รีเฟรช: ปิดสายก่อนขอหน้าใหม่ · ถ้าการออกถูกยกเลิก (หน้าถาม "ออกจากหน้านี้?" แล้วกดอยู่ต่อ)
   * ต่อกลับเมื่อผู้ใช้แตะจอ/พิมพ์ หรือครบ 20 วิ — ไม่ต่อกลับเร็ว ไม่งั้นแย่งช่องคืนตอนหน้าใหม่ยังโหลดไม่เสร็จ */
  window.addEventListener("beforeunload", () => {
    pauseAll();
    clearTimeout(leaveT); leaveT = setTimeout(resumeAll, 20000);
    const back = () => { removeEventListener("pointerdown", back, true); removeEventListener("keydown", back, true); resumeAll(); };
    setTimeout(() => { addEventListener("pointerdown", back, true); addEventListener("keydown", back, true); }, 500);
  });
  window.addEventListener("pageshow", (e) => { if (e.persisted) resumeAll(); });   // กดย้อนกลับแล้วได้หน้าเดิมจาก cache
})();
