/* ===== ปุ่ม เข้าสู่ระบบ / ออกจากระบบ มุมขวาบน — ทุกหน้า (16 พ.ย. 2026) =====
 * หน้างานสั่ง: "ทำให้มี login logout ทางขวามือตั้งแต่หน้าแรกหน่อยได้ไหมและแสดงทุกหน้า
 *              เพราะตอนนี้ logout ต้องเข้าไปข้างในสุดมันเสียเวลา"
 * เดิมปุ่มออกจากระบบอยู่ท้ายแถบเมนูซ้ายของแต่ละระบบ (มือถือต้องกด ☰ แล้วเลื่อนลงสุด) และหน้าแรกไม่มีเลย
 *
 * ไฟล์เดียวใช้ทุกหน้า — ใส่ <script src="/userbar.js" defer> ไว้ท้ายหน้า ไม่ต้องแก้ JS ของหน้านั้น
 * - token เดียวกับทุกหน้า (sessionStorage.dcm_token) · ชื่อมาจาก GET /api/auth/me
 * - ออกจากระบบ = POST /api/auth/logout + ล้าง dcm_token/dcm_admpw (เหมือน doLogout ของ app.js) แล้วรีโหลดหน้าเดิม
 *   ⚠ กดสองครั้ง (ครั้งแรกปุ่มเปลี่ยนเป็น "กดอีกครั้ง") — ปุ่มอยู่มุมบนกดโดนง่าย และอาจมีใบเช็คกรอกค้างอยู่
 * - ยังไม่ล็อกอิน: หน้าที่มีหน้า login ของตัวเองเต็มจอ (#loginScreen) = ซ่อนปุ่มนี้ (ไม่ซ้อนกันสองที่)
 *   หน้าที่มีปุ่ม #loginOpen ของตัวเอง (/setup /linestop — มีสมัครบัญชี Production) = กดแล้วเปิดของหน้านั้น
 *   หน้าอื่น (หน้าแรก, Monitor, IoT, OEE Dashboard ...) = กล่องเข้าสู่ระบบเล็ก ๆ ของไฟล์นี้ แล้วรีโหลดหน้า
 *   ให้หน้านั้นอ่าน token ใหม่เอง (บัญชีฝ่ายผลิต/ต้องเปลี่ยนรหัส ฯลฯ หน้านั้นจัดการต่อเหมือนเดิม)
 * - หน้าที่ล็อกอิน/ออกเองด้วยปุ่มเดิม (หรือหมดเวลา 30 นาที) — ไฟล์นี้เช็ค token ทุก 2 วิ แล้ววาดใหม่เอง
 *   (sessionStorage ในแท็บเดียวกันไม่มี event ให้ฟัง)
 *
 * ที่วาง (ห้ามทับปุ่มเดิมของหน้า):
 *   หน้าที่มีแถบเมนูซ้าย (.app .sidebar) — คอม: ลอยมุมขวาบน + ดัน .content ลง 16px · มือถือ: อยู่ในแถบหัวข้างปุ่ม ☰
 *   หน้าอื่น — ข้างปุ่มภาษา ไทย|EN ที่แถบหัว (ถ้าปุ่มภาษาลอยอยู่ = ลอยไปวางทางซ้ายของมัน)
 * ⚠ z-index 40 ต่ำกว่า .modal (50) — โมดัลบนมือถือมีปุ่ม ✕ มุมขวาบน ห้ามให้ปุ่มนี้ไปทับ */
(function () {
  if (window.__ubar) return; window.__ubar = 1;
  const TOK = "dcm_token";
  const tok = () => { try { return sessionStorage.getItem(TOK) || ""; } catch { return ""; } };
  const EN = { "เข้าสู่ระบบ": "Log in", "ออกจากระบบ": "Log out", "กดอีกครั้งเพื่อออก": "Tap again to log out",
    "ชื่อผู้ใช้งาน": "Username", "กลับหน้าหลัก": "Back to home", "ย้อนกลับ": "Back to previous page", "รหัสผ่าน": "Password", "ยกเลิก": "Cancel", "ยืนยัน": "Confirm", "กำลังเข้าสู่ระบบ…": "Logging in…",
    "ใส่ชื่อผู้ใช้และรหัสผ่าน": "Enter your username and password",
    "เข้าดูแบบผู้เยี่ยมชม": "View as guest", "สมัครสมาชิกใหม่": "Sign up", "สมัครสมาชิก": "Sign up", "← กลับไปเข้าสู่ระบบ": "← Back to log in",
    "ชื่อจริง": "First name", "ชื่อต้น ไม่ต้องใส่นามสกุล": "First name only", "สมัครแล้ว รออนุมัติ": "Signed up — waiting for approval",
    "ชื่อผู้ใช้อย่างน้อย 2 ตัว · รหัสผ่านอย่างน้อย 4 ตัว": "Username at least 2 characters · password at least 4",
    "ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่": "Cannot reach the server — check Wi-Fi and try again" };
  const T = (s) => (window.I18N && I18N.lang === "en" && EN[s]) || s;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* CSS (คอมเมนต์อยู่นอกสตริง — i18n_check สแกนตัวหนังสือไทยในสตริง):
   * - คอม หน้าเมนูซ้าย: ปุ่มลอยมุมขวาบน · ที่ว่างให้ปุ่ม (.content padding-top 46 / .ls-bar) อยู่ใน style.css
 *   เพื่อให้มีตั้งแต่หน้าแรกโหลด — เดิมใส่จากที่นี่หลังโหลดเสร็จ เนื้อหาเลยเด้งลง 20px (16 พ.ย. 2026)
   * - Line Stop: .ls-bar ติดขอบบนด้วย margin ลบเท่า padding ของ .content (linestop.css) — ดึงกลับขึ้นขอบเท่าเดิม
   *   แล้วเว้นทางขวา 250px ให้ปุ่มนี้ (ปุ่มวันที่ไม่โดนทับ)
   * - โผล่ครั้งแรกค่อย ๆ จางเข้า + เลื่อนลง (ubIn = dropIn ของหน้าแรก 0.8 วิ) — หน้างาน: "ทำไมทีนี้มันไม่ค่อย ๆ โผล่ขึ้นมาเหมือนอันอื่น"
 *   ใส่ครั้งเดียวตอนโผล่ครั้งแรกของหน้า (ub-anim) ไม่เล่นซ้ำทุกรอบเช็ค 2 วิ
 * - มือถือ หน้าเมนูซ้าย: แถบหัวแคบ (ชื่อระบบ + ☰) เหลือแค่ปุ่มออก ซ่อนชื่อ (ชื่อดูใน ☰ ได้ / title ของปุ่ม) */
  const css = document.createElement("style");
  css.textContent = `
#ubar{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 4px 0 12px;border-radius:999px;box-sizing:border-box;
  background:rgba(15,23,42,.9);border:1px solid rgba(255,255,255,.16);color:#f1f5f9;font-weight:600;font-size:13px;line-height:1;font-family:inherit;
  box-shadow:0 2px 10px rgba(0,0,0,.18);white-space:nowrap;z-index:40;flex:none}
#ubar[hidden]{display:none}
#ubar.ub-anim{animation:ubIn .8s cubic-bezier(.2,.8,.2,1)}
@keyframes ubIn{from{opacity:0;transform:translateY(-16px)}to{opacity:1;transform:translateY(0)}}
@media (prefers-reduced-motion:reduce){#ubar.ub-anim{animation:none}}
#ubar.ub-out{padding:0}
#ubar .ub-name{max-width:150px;overflow:hidden;text-overflow:ellipsis}
#ubar button{height:28px;padding:0 12px;border:0;border-radius:999px;cursor:pointer;font:inherit;font-weight:700;white-space:nowrap}
#ubar .ub-off{background:rgba(239,68,68,.2);color:#fecaca}
#ubar .ub-off:hover{background:rgba(239,68,68,.35)}
#ubar .ub-off.ub-sure{background:#dc2626;color:#fff}
#ubar .ub-in{height:32px;padding:0 14px;background:#2563eb;color:#fff}
#ubar .ub-in:hover{background:#1d4ed8}
#ubar.ub-fix{position:fixed}
#ubar.ub-h{padding-left:3px}
#ubar.ub-out.ub-h{padding:0 1px 0 3px}
#ubar .ub-home{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:999px;flex:none;
  font-size:15px;line-height:1;text-decoration:none;color:inherit;background:rgba(255,255,255,.1)}
#ubar .ub-home:hover{background:rgba(255,255,255,.24)}
#ubar .ub-back{border:0;padding:0;font:inherit;font-size:17px;font-weight:800;cursor:pointer;margin-right:4px}
#ubar .ub-sep{width:1px;height:16px;background:rgba(255,255,255,.2);margin:0 4px}
#ubar.ub-out .ub-sep{display:none}
#ubar.ub-compact{padding:0 3px}
#ubar.ub-compact .ub-name,#ubar.ub-icon .ub-name,#ubar.ub-icon .ub-t{display:none}
#ubar.ub-icon{padding:0 3px}
#ubar.ub-icon button{padding:0 10px}
#ubar button.ub-back,#ubar.ub-icon button.ub-back{width:28px;height:28px;padding:0;border-radius:999px;background:rgba(255,255,255,.1);color:inherit}
#ubar button.ub-back:hover{background:rgba(255,255,255,.24)}
@media (min-width:861px){
  body.ub-app #ubar{position:fixed;top:6px;right:30px}
}
@media (max-width:860px){
  body.ub-app #ubar{position:static;margin-left:auto;margin-right:8px;padding:0 3px;background:rgba(255,255,255,.1)}
  body.ub-app #ubar.ub-out{padding:0}
  body.ub-app #ubar .ub-name{display:none}
  body.ub-app #ubar~.menu-toggle{margin-left:0}
  #ubar .ub-name{max-width:84px}
}
@media (max-width:380px){ #ubar .ub-name{max-width:56px} #ubar button{padding:0 9px} }
@media print{ #ubar,#ubarBox{display:none !important} }
#ubarBox{position:fixed;inset:0;z-index:9000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,.6)}
#ubarBox form{width:100%;max-width:340px;padding:22px;border-radius:14px;background:#fff;color:#0f172a;font-family:inherit;box-shadow:0 20px 50px rgba(0,0,0,.35)}
#ubarBox h3{margin:0 0 14px;font-size:18px}
#ubarBox label{display:block;margin:10px 0 4px;font-size:13px;font-weight:600;color:#475569}
#ubarBox input{width:100%;box-sizing:border-box;height:42px;padding:0 12px;border:1px solid #cbd5e1;border-radius:9px;font:inherit;font-size:15px}
#ubarBox .ub-err{min-height:18px;margin-top:10px;font-size:13px;color:#dc2626}
#ubarBox .ub-row{display:flex;gap:8px;margin-top:8px}
#ubarBox .ub-row button{flex:1;height:42px;border:0;border-radius:9px;font:inherit;font-weight:700;cursor:pointer}
#ubarBox .ub-go{background:#2563eb;color:#fff}
#ubarBox .ub-go:disabled{opacity:.6}
#ubarBox .ub-cancel{background:#e2e8f0;color:#334155}
#ubarBox .ub-reg[hidden]{display:none}
#ubarBox .ub-links{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;margin-top:12px;padding-top:10px;border-top:1px solid #e2e8f0}
#ubarBox .ub-links button{border:0;background:none;padding:6px 2px;font:inherit;font-size:13px;font-weight:600;color:#2563eb;cursor:pointer}
#ubarBox .ub-links button:disabled{opacity:.5}`;
  document.head.appendChild(css);

  const bar = document.createElement("div");
  bar.id = "ubar"; bar.hidden = true;
  let anchor = null;    // ปุ่มภาษาที่ลอยอยู่ (หน้าแรก ฯลฯ) — ปุ่มนี้ไปอยู่ที่เดิมของมัน แล้วเลื่อนปุ่มภาษาไปทางซ้าย
  let placed = false;   // ยังหาที่วางจริงไม่เจอ = ยังไม่โชว์ (เดิมโผล่มุมบนก่อนแล้วกระโดดไป — 16 พ.ย. 2026)

  /* หาที่วาง — ปุ่มนี้อยู่ "ขวาสุด" แทนที่ปุ่มภาษา ส่วนปุ่มภาษาขยับมาทางซ้าย (16 พ.ย. 2026 หน้างาน:
   * "ปุ่ม LOGIN เอามาตำแหน่งของเปลี่ยนภาษาสลับตำแหน่งกัน") · เรียกซ้ำเพราะบางหน้าวาดแถบหัวทีหลัง
   * (หน้าตั้งค่า: ด่านรอเช็คสิทธิ์ก่อนแล้วค่อยโชว์แถบหัวแอดมิน · fixture: หน้าหลักโผล่หลังล็อกอิน)
   * คืน true = วางแล้ว · false = ยังไม่เจอที่ (ยังไม่โชว์ รอรอบหน้า) */
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  function mount(allowFallback) {
    const brand = document.querySelector(".app .sidebar .brand");
    if (brand) {
      document.body.classList.add("ub-app");
      if (bar.parentNode !== brand) { const tg = brand.querySelector(".menu-toggle"); tg ? brand.insertBefore(bar, tg) : brand.appendChild(bar); }
      return (placed = true);
    }
    // ปุ่มภาษาที่อยู่แถบหัว (บน 140px แรก ไม่อยู่ในหน้า login ที่ซ่อนอยู่)
    // [data-lang-switch] = กล่องที่ i18n.js หาเอง · .lang-switch = กล่องที่หน้านั้นเรียก mountSwitch() เอง (หน้าแรก)
    const sw = [...document.querySelectorAll("[data-lang-switch], .lang-switch")].find((e) =>
      !e.closest("#loginScreen") && shown(e) && e.getBoundingClientRect().top < 140);
    const pos = sw && getComputedStyle(sw).position;
    if (sw && pos !== "fixed" && pos !== "absolute") {
      releaseAnchor();
      if (bar.previousElementSibling !== sw) { bar.classList.remove("ub-fix"); sw.after(bar); }   // อยู่ถัดจากปุ่มภาษา = ขวาของมัน
      return (placed = true);
    }
    if (sw) {                                   // ปุ่มภาษาลอย (หน้าแรก/ด่านหน้าตั้งค่า/ป้ายอะไหล่)
      if (anchor !== sw) releaseAnchor();
      anchor = sw;
      if (!bar.classList.contains("ub-fix") || bar.parentNode !== document.body) { bar.classList.add("ub-fix"); document.body.appendChild(bar); }
      placed = true; place(); return true;
    }
    // ไม่มีปุ่มภาษาในแถบหัว แต่มีแถบหัวแบบแถวเดียว (หน้าพิมพ์ QR) = ต่อท้ายแถบนั้น
    const head = document.querySelector("body > .bar, body > header");
    if (head && shown(head)) {
      releaseAnchor();
      if (bar.parentNode !== head) { bar.classList.remove("ub-fix"); bar.style.marginLeft = "auto"; head.appendChild(bar); }
      return (placed = true);
    }
    if (!allowFallback) return placed;          // ยังไม่เจอ — ไม่วางมั่ว (เดิมวางมุมบนก่อน = กระโดด)
    releaseAnchor();
    if (!bar.classList.contains("ub-fix")) { bar.classList.add("ub-fix"); document.body.appendChild(bar); }
    placed = true; place(); return true;
  }
  /* ปุ่มภาษาลอย: ปุ่มนี้ไปอยู่ตรงที่ปุ่มภาษาเคยอยู่ (ค่า top/right จาก CSS — ไม่ใช้ตำแหน่งที่เห็น
   * เพราะหน้าแรกมีอนิเมชันเลื่อนปุ่มภาษาลงมาตอนเปิด จับตำแหน่งตอนนั้น = ปุ่มนี้เบี้ยวแล้วค่อยขยับ) */
  function place() {
    if (!bar.classList.contains("ub-fix")) return;
    if (!anchor) { bar.style.top = "10px"; bar.style.right = "12px"; return; }
    const cs = getComputedStyle(anchor);
    if (!anchor.dataset.ubR0) anchor.dataset.ubR0 = String(parseFloat(cs.right) || 0);
    const r0 = +anchor.dataset.ubR0;
    let top;
    if (cs.position === "fixed") top = parseFloat(cs.top) || 0;
    else { const rc = anchor.getBoundingClientRect(); top = rc.top; }
    bar.style.top = Math.max(4, top + (anchor.offsetHeight - 34) / 2) + "px";
    bar.style.right = (cs.position === "fixed" ? r0 : innerWidth - anchor.getBoundingClientRect().right - (parseFloat(cs.right) - r0)) + "px";
    anchor.style.right = bar.hidden ? "" : (r0 + bar.offsetWidth + 8) + "px";   // ปุ่มภาษาขยับซ้ายเท่าความกว้างปุ่มนี้
  }
  function releaseAnchor() {
    if (anchor) { anchor.style.right = ""; delete anchor.dataset.ubR0; }
    anchor = null;
  }
  addEventListener("resize", place);

  // หน้านั้นมีหน้า login ของตัวเองเปิดเต็มจออยู่ไหม
  const pageLoginShown = () => {
    const ls = document.getElementById("loginScreen");
    return !!ls && !ls.classList.contains("hidden") && getComputedStyle(ls).display !== "none";
  };

  /* ปุ่มบ้าน 🏠 (17 พ.ย. 2026 หน้างาน: "เอา LOGOUT ซ้ายล่างออกกับ Back to home แล้วเอาเป็น ICON รูปบ้านมาไว้ขวาบนแทน")
   * เฉพาะหน้าที่มีเมนูซ้าย — ลิงก์ "กลับหน้าหลัก" เดิมในเมนูถูกซ่อนด้วย style.css (ไม่ลบ) แล้วปุ่มนี้ใช้ href ของมันตอนกด
   * (/setup /linestop ใส่ ?zone= ให้ลิงก์เดิมเอง) · หน้าอื่นมีปุ่มบ้านของตัวเองอยู่แล้ว (IoT, OEE Dashboard, Monitor, ตั้งค่า) */
  const homeLink = () => document.querySelector(".app .sidebar #homeLink, .app .sidebar .nav a.nav-item[href='/'], .app .sidebar .nav a.nav-item[href^='/?'], #hbHome");   // spare/shift ฯลฯ เปลี่ยนเป็น /?zone= เอง
  // #hbHome = หน้ารวมทุกพื้นที่ /hub (27 พ.ย. 2026 หน้างาน: "ปุ่มกลับบ้าน ALL AREA มันอยู่ซ้ายแทนที่จะอยู่ขวา") — ปุ่มเดิมซ้ายซ่อนใน hub.css
  /* ← ย้อนกลับ (27 พ.ย. 2026 หน้างาน: "เวลากดเชื่อมไปหน้าไหน ให้มีกดกลับด้วยสิ")
   * โผล่เฉพาะตอนมาจากการกดลิงก์ในเว็บนี้ (referrer = เว็บเดียวกัน คนละหน้า) — เปิดตรง/สแกน QR มา = ไม่มี (ไม่มีหน้าให้กลับ)
   * กด = history.back() กลับไปหน้าที่กดมา (ตำแหน่งเลื่อน/ตัวกรองของหน้านั้นยังอยู่) · ทุกหน้าที่โหลด userbar.js ได้ปุ่มนี้ */
  const canBack = (() => {
    try {
      if (history.length < 2 || !document.referrer) return false;
      const r = new URL(document.referrer);
      return r.origin === location.origin && (r.pathname + r.search) !== (location.pathname + location.search);
    } catch { return false; }
  })();
  const backHtml = () => canBack ? `<button type="button" class="ub-home ub-back" title="${esc(T("ย้อนกลับ"))}" aria-label="${esc(T("ย้อนกลับ"))}">←</button>` : "";
  const homeHtml = () => {
    const h = homeLink() ? `<a class="ub-home" href="/" title="${esc(T("กลับหน้าหลัก"))}" aria-label="${esc(T("กลับหน้าหลัก"))}">🏠</a>` : "";
    const b = backHtml();
    return b || h ? b + h + `<span class="ub-sep"></span>` : "";
  };
  function bindHome() {
    const a = bar.querySelector("a.ub-home");
    if (a) a.onclick = () => { const l = homeLink(); if (l) a.href = l.href; };
    const b = bar.querySelector(".ub-back");
    if (b) b.onclick = () => history.back();
  }

  let me = null, lastTok = null, sureTimer = 0, drawn = "";
  let pending = false;   // มี token แต่ยังไม่รู้ชื่อ (ไม่มีในที่จำ) = ยังไม่โชว์ ไม่งั้นขึ้น "เข้าสู่ระบบ" แวบหนึ่งแล้วเปลี่ยนเป็นชื่อ
  /* ชื่อคนที่ล็อกอินจำไว้ในแท็บ (คู่กับ token) — เปิดหน้าใหม่วาดชื่อได้ทันที ไม่ต้องรอถาม server ก่อน (ปุ่มไม่กะพริบ/ไม่เด้ง)
   * ยังถาม /api/auth/me ทุกครั้งเหมือนเดิม ถ้าไม่ตรงก็วาดใหม่ */
  const UB = "dcm_ubar";
  const cacheGet = () => { try { const c = JSON.parse(sessionStorage.getItem(UB) || "null"); return c && c.t === tok() ? c : null; } catch { return null; } };
  const cacheSet = () => { try { if (me && lastTok) sessionStorage.setItem(UB, JSON.stringify({ t: lastTok, n: me.displayName || me.username || "" })); else sessionStorage.removeItem(UB); } catch {} };
  // โชว์/ซ่อนตามที่วาง + หน้า login ของหน้านั้น แล้วจัดตำแหน่ง (ความกว้างปุ่มเปลี่ยน = ปุ่มภาษาต้องขยับตาม)
  let animated = false;
  function vis() {
    bar.hidden = !placed || pending || (!me && pageLoginShown());
    if (!bar.hidden && !animated) { animated = true; bar.classList.add("ub-anim"); }
    place();
    fit();
    place();   // ย่อแล้วความกว้างเปลี่ยน — ปุ่มภาษาที่ลอยอยู่ต้องขยับตาม
  }
  /* แถวหัวแคบ (มือถือ) ปุ่มเต็มล้นขอบขวา = ย่อทีละขั้น: ซ่อนชื่อ → เหลือแค่ไอคอน ⏏/🔑 (ชื่อ/คำยังอยู่ใน title)
   * วัดจาก "ทั้งหน้ากว้างเกินจอ" ด้วย — แถวปุ่มบางหน้า (IoT, OEE Dashboard) ไม่ตัดบรรทัด ปุ่มท้ายแถวโดนดันออกนอกจอ */
  function fit() {
    bar.classList.remove("ub-compact", "ub-icon");
    if (bar.hidden) return;
    const p = bar.parentElement, over = (el) => el && el !== document.body && el.scrollWidth > el.clientWidth + 1;
    const bad = () => bar.getBoundingClientRect().right > innerWidth - 2 || document.documentElement.scrollWidth > innerWidth + 1
      || over(p) || over(p && p.parentElement);
    if (!bad()) return;
    if (me) { bar.classList.add("ub-compact"); if (!bad()) return; bar.classList.remove("ub-compact"); }
    bar.classList.add("ub-icon");
  }
  addEventListener("resize", () => fit());
  function draw() {
    clearTimeout(sureTimer);
    const hh = homeHtml();
    const key = (hh ? "h:" : "") + (me ? "in:" + (me.displayName || me.username || "") + ":" + (window.I18N && I18N.lang) : "out:" + (window.I18N && I18N.lang));
    if (key !== drawn || bar.querySelector(".ub-sure")) {
      drawn = key;
      bar.classList.toggle("ub-h", !!hh);
      if (me) {
        bar.classList.remove("ub-out");
        const nm = me.displayName || me.username || "";
        bar.innerHTML = hh + `<span class="ub-name" title="${esc(nm)}">👤 ${esc(nm)}</span><button type="button" class="ub-off" title="${esc(nm)} · ${esc(T("ออกจากระบบ"))}">⏏<span class="ub-t">${esc(T("ออกจากระบบ"))}</span></button>`;
        bar.querySelector(".ub-off").onclick = logout;
      } else {
        bar.classList.add("ub-out");
        bar.innerHTML = hh + `<button type="button" class="ub-in" title="${esc(T("เข้าสู่ระบบ"))}">🔑<span class="ub-t"> ${esc(T("เข้าสู่ระบบ"))}</span></button>`;
        bar.querySelector(".ub-in").onclick = login;
      }
      bindHome();
    }
    vis();
  }

  async function check() {
    const t = tok();
    if (t === lastTok) { if (!me) { const h = !placed || pageLoginShown(); if (bar.hidden !== h) vis(); } return; }
    lastTok = t;
    if (!t) { me = null; pending = false; cacheSet(); return draw(); }
    try {
      const r = await fetch("/api/auth/me", { headers: { "x-auth-token": t }, cache: "no-store" });
      if (tok() !== t) return;                       // token เปลี่ยนระหว่างรอ — รอบหน้าค่อยวาด
      me = r.ok ? ((await r.json()).user || null) : null;
    } catch { lastTok = null; return; }                // เน็ตกระตุก — ลองใหม่รอบหน้า ไม่ลบ token
    pending = false;
    cacheSet();
    draw();
  }

  async function logout(ev) {
    const b = ev.currentTarget;
    if (!b.classList.contains("ub-sure")) {
      // โหมดไอคอน (แถวหัวแคบ) ใช้คำสั้น ไม่งั้นปุ่มยืดดันแถวล้นจอ
      b.classList.add("ub-sure"); b.textContent = "⏏ " + T(bar.classList.contains("ub-icon") ? "ยืนยัน" : "กดอีกครั้งเพื่อออก");
      sureTimer = setTimeout(draw, 3000);
      return;
    }
    b.disabled = true;
    const t = tok();
    try { await fetch("/api/auth/logout", { method: "POST", headers: { "x-auth-token": t } }); } catch {}
    try { sessionStorage.removeItem(TOK); sessionStorage.removeItem("dcm_admpw"); sessionStorage.removeItem(UB); } catch {}
    location.reload();
  }

  function login() {
    const own = document.getElementById("loginOpen");
    if (own) return own.click();
    if (document.getElementById("ubarBox")) return;
    const box = document.createElement("div");
    box.id = "ubarBox";
    /* ผู้เยี่ยมชม + สมัครสมาชิก (27 พ.ย. 2026 หน้างาน: "กด LOGIN ไม่มีให้เลือกสมัครกับ GUEST แก้ให้ด้วย")
     * ทางเดียวกับหน้า login เต็มจอของ Daily (app.js doGuest / doRegister) — สมัครจากหน้าไหน = สมาชิกของพื้นที่ ?zone= ของหน้านั้น */
    box.innerHTML = `<form autocomplete="on"><h3>🔑 <span class="ub-h3">${esc(T("เข้าสู่ระบบ"))}</span></h3>
      <label>${esc(T("ชื่อผู้ใช้งาน"))}</label><input name="username" autocomplete="username" autocapitalize="off">
      <div class="ub-reg" hidden><label>${esc(T("ชื่อจริง"))}</label><input name="realname" maxlength="30" placeholder="${esc(T("ชื่อต้น ไม่ต้องใส่นามสกุล"))}"></div>
      <label>${esc(T("รหัสผ่าน"))}</label><input name="password" type="password" autocomplete="current-password">
      <div class="ub-err"></div>
      <div class="ub-row"><button type="button" class="ub-cancel">${esc(T("ยกเลิก"))}</button><button class="ub-go">${esc(T("เข้าสู่ระบบ"))}</button></div>
      <div class="ub-links"><button type="button" class="ub-guest">👁️ ${esc(T("เข้าดูแบบผู้เยี่ยมชม"))}</button><button type="button" class="ub-toreg">${esc(T("สมัครสมาชิกใหม่"))}</button></div></form>`;
    document.body.appendChild(box);
    const f = box.querySelector("form"), err = box.querySelector(".ub-err"), go = box.querySelector(".ub-go");
    const close = () => box.remove();
    box.querySelector(".ub-cancel").onclick = close;
    box.addEventListener("mousedown", (e) => { if (e.target === box) close(); });
    box.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    let reg = false;
    const goText = () => T(reg ? "สมัครสมาชิก" : "เข้าสู่ระบบ");
    const setMode = (r) => {
      reg = r; err.textContent = ""; err.style.color = "";
      box.querySelector(".ub-reg").hidden = !r;
      box.querySelector(".ub-h3").textContent = goText();
      go.textContent = goText();
      box.querySelector(".ub-toreg").textContent = T(r ? "← กลับไปเข้าสู่ระบบ" : "สมัครสมาชิกใหม่");
      f.password.autocomplete = r ? "new-password" : "current-password";
      f.username.focus();
    };
    box.querySelector(".ub-toreg").onclick = () => setMode(!reg);
    box.querySelector(".ub-guest").onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; err.textContent = "";
      try {
        const r = await fetch("/api/auth/guest", { method: "POST" });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.token) { try { sessionStorage.setItem(TOK, j.token); } catch {} location.reload(); return; }
        err.textContent = j.error || ("HTTP " + r.status);
      } catch { err.textContent = T("ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"); }
      b.disabled = false;
    };
    async function register() {
      const username = f.username.value.trim(), password = f.password.value, name = f.realname.value.trim();
      if (username.length < 2 || password.length < 4) { err.textContent = T("ชื่อผู้ใช้อย่างน้อย 2 ตัว · รหัสผ่านอย่างน้อย 4 ตัว"); return; }
      const zone = new URLSearchParams(location.search).get("zone") || "";
      go.disabled = true; err.textContent = "";
      try {
        const r = await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password, name, zone }) });
        const j = await r.json().catch(() => ({}));
        if (r.ok) { err.style.color = "#16a34a"; err.textContent = j.message || T("สมัครแล้ว รออนุมัติ"); f.password.value = ""; }
        else { err.style.color = ""; err.textContent = j.error || ("HTTP " + r.status); }
      } catch { err.textContent = T("ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"); }
      go.disabled = false;
    }
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (reg) return register();
      const username = f.username.value.trim(), password = f.password.value;
      if (!username || !password) { err.textContent = T("ใส่ชื่อผู้ใช้และรหัสผ่าน"); return; }
      go.disabled = true; go.textContent = T("กำลังเข้าสู่ระบบ…"); err.textContent = "";
      try {
        const r = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.token) { try { sessionStorage.setItem(TOK, j.token); } catch {} location.reload(); return; }
        err.textContent = j.error || ("HTTP " + r.status);
      } catch { err.textContent = T("ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"); }
      go.disabled = false; go.textContent = T("เข้าสู่ระบบ");
    };
    f.username.focus();
  }

  /* เริ่มทันทีที่สคริปต์รัน (defer = DOM ครบแล้ว) — เดิมรอ load แล้วหน้าที่มีเมนูซ้ายเนื้อหาถูกดันลงทีหลัง (เด้ง)
   * 3 วิแรกหาที่วางทุกเฟรม (ปุ่มภาษาบางหน้าถูกวาดทีหลัง / แถบหัวเลื่อนตอนโหลด) ยังไม่เจอ = ยังไม่โชว์
   * เกิน 3 วิยังไม่เจอ = วางมุมขวาบน · หลังจากนั้นเช็คทุก 2 วิ (หน้าเปลี่ยนแถบหัว / ล็อกอิน-ออกจากปุ่มเดิมของหน้า) */
  window.ubLogin = login;   // หน้าแรก ENGINEER (26 พ.ย. 2026) เปิดกล่องเดียวกันจากการ์ด "เข้าสู่ระบบ"
  function start() {
    const c = cacheGet();
    if (c) me = { displayName: c.n };
    else pending = !!tok();
    draw();
    check();
    const t0 = performance.now();
    (function loop() {
      const was = placed, late = performance.now() - t0 > 3000;
      mount(late);
      if (placed !== was) vis(); else if (placed && anchor) place();
      if (!late) requestAnimationFrame(loop);
    })();
    setInterval(() => { if (mount(true)) vis(); check(); }, 2000);
    if (window.I18N && I18N.onChange) I18N.onChange(() => setTimeout(draw, 0));
  }
  start();
})();
