/* ===== ถามข้อมูล V7 — วงกลมแบบ Jarvis มุมขวาล่าง กดแล้วกล่องแชทเด้งขึ้น (23 ต.ค. 2026) =====
 * หน้างาน: "ให้เป็นเหมือนวงกลม Javis ทางขวาแล้วขึ้นมาให้แชทได้ไหม"
 * server = ask_v7.js (POST /api/ask) · ตัวค้น = ask_v7_worker.js (อ่าน traceability.db ของ V7 อย่างเดียว) · ดู docs/ask-v7.md
 *
 * ใส่ในหน้าไหน = <script src="/askbot.js" defer></script> ก่อน </body> — ไฟล์นี้วาดเอง ใส่ CSS เอง ไม่พึ่ง style.css
 * ใช้ token ของหน้าที่ล็อกอินอยู่ (sessionStorage.dcm_token) — หน้านั้นต้องมีหน้า login ของตัวเองอยู่แล้ว
 * ⚠ ซ่อนวงกลมตอนมีหน้าต่าง/กล่องโต้ตอบของหน้าเปิดอยู่ — มุมขวาล่างคือที่ของปุ่มบันทึกใบเช็คบนมือถือ ห้ามบัง
 * ⚠ ไม่มีปุ่มส่งออกไฟล์ (หน้างาน: "ไม่ต้องส่งไฟล์ออก") · แชทจำไว้ในแท็บนี้ (sessionStorage) ย้ายหน้าแล้วยังอยู่
 * ⚠ ห้าม alert/confirm ดิบ (public/CLAUDE.md) — ลบคำในแผง "คำที่กำลังเรียน" ใช้กดสองครั้ง */
(function () {
  if (window.__askbot) return;
  window.__askbot = true;
  /* มือถือไม่มีวงกลม (27 พ.ย. 2026 หน้างาน: "javis ไม่เอาในโทรศัพท์เพราะมันบัง") — จอแคบ หรือจอสัมผัสที่เตี้ย (มือถือแนวนอน)
   * แท็บเล็ต/คอมยังมีเหมือนเดิม */
  try { if (matchMedia("(max-width:760px), (pointer:coarse) and (max-height:500px)").matches) return; } catch {}

  const KEY = "dcm_askbot";
  const tok = () => { try { return sessionStorage.getItem("dcm_token") || ""; } catch { return ""; } };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let state = { open: false, msgs: [], pending: null };
  try { Object.assign(state, JSON.parse(sessionStorage.getItem(KEY) || "{}")); } catch {}
  const persist = () => { try { sessionStorage.setItem(KEY, JSON.stringify({ open: state.open, msgs: state.msgs.slice(-40), pending: state.pending })); } catch {} };
  let me = null, meTok = null, busy = false;
  /* พื้นที่ของหน้าที่เปิดอยู่ — คำตอบแยกตามพื้นที่ (AUTOMATION = V7 · SIS = SIS Traceability · ทุกพื้นที่ = Daily/PM)
   * Daily (app.js) เก็บใน currentZone (let ระดับบนสุด ใช้ร่วมกันข้ามไฟล์ได้) · หน้าอื่นอ่าน ?zone= / sessionStorage.dcm_zone */
  function curZone() {
    try { if (typeof currentZone === "string" && currentZone && currentZone !== "ALL") return currentZone; } catch {}
    const q = new URLSearchParams(location.search).get("zone");
    if (q) return q.toUpperCase();
    try { return (sessionStorage.getItem("dcm_zone") || "").toUpperCase(); } catch { return ""; }
  }
  // ผู้เยี่ยมชมถามไม่ได้ (server 403) — บัญชีฝ่ายผลิต (role guest + dept PROD ที่อนุมัติแล้ว) ถามได้
  const guestOnly = () => !!(me && me.role === "guest" && !(me.dept === "PROD" && me.approved));

  /* ---------- หน้าตา ---------- */
  const css = `
.ab-orb{position:fixed;right:18px;bottom:calc(18px + env(safe-area-inset-bottom,0px));width:62px;height:62px;z-index:2147483000;
  border:0;padding:0;border-radius:50%;cursor:pointer;background:transparent;-webkit-tap-highlight-color:transparent;}
.ab-orb[hidden]{display:none!important;}
.ab-orb:focus-visible{outline:2px solid #67e8f9;outline-offset:4px;}
.ab-core,.ab-ring,.ab-ring2,.ab-glow{position:absolute;border-radius:50%;pointer-events:none;}
.ab-glow{inset:-10px;background:radial-gradient(circle,rgba(34,211,238,.45) 0%,rgba(34,211,238,0) 68%);animation:abPulse 2.8s ease-in-out infinite;}
.ab-core{inset:13px;background:radial-gradient(circle at 38% 34%,#e0fbff 0%,#67e8f9 22%,#0891b2 55%,#083344 100%);
  box-shadow:0 0 14px 2px rgba(34,211,238,.75),inset 0 0 10px rgba(255,255,255,.35);}
.ab-ring{inset:3px;border:2px solid transparent;border-top-color:#67e8f9;border-left-color:#22d3ee;animation:abSpin 3.2s linear infinite;
  filter:drop-shadow(0 0 3px #22d3ee);}
.ab-ring2{inset:7px;border:1.5px dashed rgba(165,243,252,.75);animation:abSpin 9s linear infinite reverse;}
.ab-orb::after{content:"";position:absolute;inset:0;border-radius:50%;background:#06121c;z-index:-1;box-shadow:0 6px 22px -6px rgba(8,51,68,.9);}
.ab-orb.think .ab-ring{animation-duration:.8s;} .ab-orb.think .ab-ring2{animation-duration:2.4s;} .ab-orb.think .ab-glow{animation-duration:.9s;}
.ab-orb:hover .ab-core{box-shadow:0 0 20px 5px rgba(34,211,238,.9),inset 0 0 10px rgba(255,255,255,.45);}
.ab-orb .ab-core,.ab-pupil{transition:transform .14s ease-out;}
.ab-orb .ab-core{transform:translate(calc(var(--ab-x,0)*3.5px),calc(var(--ab-y,0)*3.5px));}
.ab-pupil{position:absolute;left:50%;top:50%;width:13px;height:13px;margin:-6.5px 0 0 -6.5px;border-radius:50%;background:#04121c;
  box-shadow:0 0 0 1.5px rgba(8,51,68,.75),0 0 5px rgba(4,18,28,.8);transform:translate(calc(var(--ab-x,0)*7px),calc(var(--ab-y,0)*7px));}
.ab-pupil::after{content:"";position:absolute;left:2.5px;top:2px;width:4px;height:4px;border-radius:50%;background:#e0fbff;}
@keyframes abSpin{to{transform:rotate(360deg);}}
@keyframes abPulse{0%,100%{transform:scale(.88);opacity:.65;}50%{transform:scale(1.08);opacity:1;}}

.ab-panel{position:fixed;right:18px;bottom:calc(92px + env(safe-area-inset-bottom,0px));z-index:2147483001;
  width:min(540px,calc(100vw - 36px));height:min(680px,calc(100vh - 120px));height:min(680px,calc(100dvh - 120px));
  display:flex;flex-direction:column;min-height:0;background:#08111c;color:#e2edf7;border:1px solid #1d3b55;border-radius:18px;
  box-shadow:0 0 0 1px rgba(34,211,238,.08),0 24px 60px -18px rgba(0,0,0,.75),0 0 40px -16px rgba(34,211,238,.45);
  font-family:'Sarabun','Segoe UI',system-ui,sans-serif;font-size:14px;line-height:1.45;overflow:hidden;
  transform-origin:calc(100% - 31px) calc(100% + 43px);animation:abIn .22s cubic-bezier(.2,.9,.3,1.2);}
.ab-panel[hidden]{display:none!important;}
@keyframes abIn{from{opacity:0;transform:scale(.6);}to{opacity:1;transform:none;}}
.ab-head{flex:none;display:flex;align-items:center;gap:10px;padding:11px 12px 11px 14px;background:#0b1828;border-bottom:1px solid #16324a;}
.ab-mini{position:relative;width:30px;height:30px;flex:none;}
.ab-mini .ab-core{inset:6px;} .ab-mini .ab-ring{inset:0;border-width:1.5px;} .ab-mini .ab-ring2{display:none;}
.ab-ttl{flex:1;min-width:0;}
.ab-ttl b{display:block;font-size:15px;font-weight:800;letter-spacing:.02em;color:#ecfeff;}
.ab-ttl small{display:block;font-size:11.5px;color:#7fa3bf;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ab-hb{flex:none;height:32px;min-width:32px;padding:0 8px;border-radius:9px;border:1px solid #1f3d57;background:#0f2134;color:#cfe6f7;
  cursor:pointer;font:inherit;font-size:13px;font-weight:700;}
.ab-hb:hover{border-color:#22d3ee;color:#fff;}
.ab-log,.ab-tw,.ab-learn{scrollbar-color:#24496a #08111c;scrollbar-width:thin;}
.ab-log{flex:1 1 auto;min-height:0;overflow:auto;padding:14px 12px 6px;display:flex;flex-direction:column;gap:10px;overscroll-behavior:contain;}
.ab-log>*{flex-shrink:0;}
.ab-u{align-self:flex-end;max-width:85%;background:#0e7490;color:#f0fdff;padding:8px 12px;border-radius:14px 14px 4px 14px;white-space:pre-wrap;word-break:break-word;}
.ab-b{align-self:stretch;background:#0d1b2b;border:1px solid #17324b;border-radius:4px 14px 14px 14px;padding:10px 12px;}
.ab-b.err{border-color:#7f1d1d;background:#1b0f14;}
.ab-b h4{margin:0 0 6px;font-size:14.5px;font-weight:800;color:#ecfeff;}
.ab-b p{margin:3px 0;color:#c7d8e8;}
.ab-b p.note{font-size:12.5px;color:#8aa9c2;}
.ab-st{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0;}
.ab-pill{font-size:12.5px;font-weight:800;padding:3px 9px;border-radius:999px;background:#13263a;color:#cfe3f5;border:1px solid #1f3d57;}
.ab-pill.ok,.ab-c.ok{color:#4ade80;} .ab-pill.bad,.ab-c.bad{color:#f87171;} .ab-pill.warn,.ab-c.warn{color:#fbbf24;}
.ab-pill.ok{border-color:#14532d;background:#0c2117;} .ab-pill.bad{border-color:#7f1d1d;background:#220f12;}
.ab-cap{margin:10px 0 4px;font-size:12.5px;font-weight:800;color:#7dd3fc;}
.ab-tw{overflow:auto;max-height:340px;border:1px solid #17324b;border-radius:10px;}
.ab-t{border-collapse:collapse;width:100%;font-size:12.5px;}
.ab-t th{position:sticky;top:0;background:#112539;color:#9fc3dd;font-weight:700;text-align:left;padding:6px 8px;white-space:nowrap;}
.ab-t td{padding:5px 8px;border-top:1px solid #142b40;vertical-align:top;color:#dbe8f4;}
.ab-t td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;}
.ab-t td.t{white-space:nowrap;font-variant-numeric:tabular-nums;}
.ab-a{all:unset;cursor:pointer;color:#67e8f9;text-decoration:underline;text-underline-offset:2px;word-break:break-all;}
.ab-a:hover{color:#fff;} .ab-a:focus-visible{outline:2px solid #67e8f9;border-radius:3px;}
.ab-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;}
.ab-chip{border:1px solid #1e5a73;background:#0c2433;color:#a5f3fc;border-radius:999px;padding:5px 12px;font:inherit;font-size:13px;
  font-weight:700;cursor:pointer;}
.ab-chip:hover{background:#0e7490;color:#fff;border-color:#22d3ee;}
.ab-chip:disabled{opacity:.45;cursor:default;}
.ab-ms{margin-top:6px;font-size:11px;color:#56768f;}
.ab-dots span{display:inline-block;width:6px;height:6px;margin-right:4px;border-radius:50%;background:#22d3ee;animation:abDot 1s infinite;}
.ab-dots span:nth-child(2){animation-delay:.15s;} .ab-dots span:nth-child(3){animation-delay:.3s;}
@keyframes abDot{0%,100%{opacity:.25;transform:translateY(0);}50%{opacity:1;transform:translateY(-3px);}}
.ab-form{flex:none;display:flex;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom,0px));border-top:1px solid #16324a;background:#0b1828;}
.ab-in{flex:1;min-width:0;height:42px;padding:0 12px;border-radius:12px;border:1px solid #1f3d57;background:#06101a;color:#ecfeff;
  font:inherit;font-size:16px;outline:none;}
.ab-in:focus{border-color:#22d3ee;box-shadow:0 0 0 3px rgba(34,211,238,.18);}
.ab-in::placeholder{color:#58748c;}
.ab-send{flex:none;height:42px;padding:0 16px;border:0;border-radius:12px;background:#06b6d4;color:#04222a;font:inherit;font-weight:800;cursor:pointer;}
.ab-send:disabled{opacity:.5;cursor:default;}
.ab-learn{flex:1 1 auto;min-height:0;overflow:auto;padding:12px;}
.ab-learn[hidden],.ab-log[hidden],.ab-form[hidden]{display:none!important;}
.ab-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 0;border-top:1px solid #142b40;}
.ab-row b{color:#ecfeff;} .ab-row small{color:#7fa3bf;}
.ab-row select{height:28px;border-radius:8px;border:1px solid #1f3d57;background:#06101a;color:#e2edf7;font:inherit;font-size:12.5px;}
/* greeting bubble next to the orb */
.ab-hi{position:fixed;right:90px;bottom:calc(30px + env(safe-area-inset-bottom,0px));z-index:2147483000;max-width:min(330px,calc(100vw - 110px));
  padding:9px 14px;border-radius:14px 14px 4px 14px;background:#08111c;color:#ecfeff;border:1px solid #1e5a73;
  box-shadow:0 0 22px -6px rgba(34,211,238,.6),0 10px 26px -12px rgba(0,0,0,.7);font:800 13px/1.35 'Sarabun','Segoe UI',system-ui,sans-serif;
  letter-spacing:.02em;cursor:pointer;animation:abHi .35s cubic-bezier(.2,.9,.3,1.2);}
.ab-hi small{display:block;font-weight:600;font-size:11.5px;color:#7fa3bf;letter-spacing:0;margin-top:2px;}
.ab-hi[hidden]{display:none!important;}
@keyframes abHi{from{opacity:0;transform:translateX(14px) scale(.9);}to{opacity:1;transform:none;}}
@media (max-width:560px){
  .ab-hi{right:76px;bottom:calc(22px + env(safe-area-inset-bottom,0px));}
  .ab-orb{right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));width:54px;height:54px;}
  .ab-core{inset:11px;}
  .ab-panel{inset:0;width:auto;height:100vh;height:100dvh;border-radius:0;border:0;}
  body.ab-on .content,body.ab-on .ob-main{padding-bottom:calc(80px + env(safe-area-inset-bottom,0px));}
}
@media (prefers-reduced-motion:reduce){.ab-ring,.ab-ring2,.ab-glow,.ab-panel,.ab-dots span,.ab-hi{animation:none!important;}.ab-orb .ab-core,.ab-pupil{transition:none;}}
@media print{.ab-orb,.ab-panel,.ab-hi{display:none!important;}}`;
  /* body.ab-on (26 ต.ค. 2026 มือถือ): วงกลมลอยทับของมุมขวาล่างของรายการ (ปุ่มแก้/ลบอะไหล่ใบท้าย · แถว Line Stop ท้าย ·
   * ช่องเลือกเครื่อง) เลื่อนสุดแล้วก็ยังโดนบัง → CSS ข้างบนเผื่อที่ 80px ท้ายกล่องเลื่อนของหน้า (.content · .ob-main ของ OEE Dashboard)
   * ⚠ ห้ามเขียนคอมเมนต์ไทยในสตริง css — i18n_check นับเป็นข้อความบนจอ */
  const st = document.createElement("style"); st.id = "askbot-css"; st.textContent = css; document.head.appendChild(st);

  const orb = document.createElement("button");
  orb.type = "button"; orb.className = "ab-orb"; orb.title = "ถามข้อมูล V7"; orb.setAttribute("aria-label", "ถามข้อมูล V7");
  orb.innerHTML = '<span class="ab-glow"></span><span class="ab-ring2"></span><span class="ab-ring"></span><span class="ab-core"><span class="ab-pupil"></span></span>';
  /* มองตามเมาส์ (2 พ.ย. 2026 หน้างาน: "อยากให้ Javis มองตามเมาส์เราได้") — ส่งทิศไปให้ CSS ทาง --ab-x / --ab-y (-1..1)
   * รวมงานต่อเฟรมด้วย requestAnimationFrame · เมาส์ไม่ขยับ = ไม่มีงานค้าง · นิ้วแตะไม่นับ (มือถือไม่มีเมาส์ให้มอง) ·
   * เมาส์ออกนอกหน้าต่าง = กลับมามองตรง · ผู้ใช้ตั้งลดการเคลื่อนไหวไว้ = ไม่ขยับตาม */
  const LOOK_NEAR = 90;   // px — เมาส์ใกล้กว่านี้ตาเหลือบน้อยลงตามระยะ ไม่สะบัดตอนเมาส์อยู่บนวงกลม
  let lookAt = null, lookFrame = 0;
  const setLook = (x, y) => { orb.style.setProperty("--ab-x", x.toFixed(3)); orb.style.setProperty("--ab-y", y.toFixed(3)); };
  const lookNow = () => {
    lookFrame = 0;
    if (!lookAt || orb.hidden || !orb.isConnected) return;
    const b = orb.getBoundingClientRect();
    const dx = lookAt.x - (b.left + b.width / 2), dy = lookAt.y - (b.top + b.height / 2);
    const d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / LOOK_NEAR) / d;
    setLook(dx * k, dy * k);
  };
  if (!matchMedia("(prefers-reduced-motion:reduce)").matches) {
    window.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      lookAt = { x: e.clientX, y: e.clientY };
      if (!lookFrame) lookFrame = requestAnimationFrame(lookNow);
    }, { passive: true });
    document.documentElement.addEventListener("mouseleave", () => { lookAt = null; setLook(0, 0); });
  }
  const panel = document.createElement("section");
  panel.className = "ab-panel"; panel.hidden = true; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "ถามข้อมูล V7");
  panel.innerHTML = `
    <div class="ab-head">
      <span class="ab-mini"><span class="ab-ring"></span><span class="ab-core"></span></span>
      <div class="ab-ttl"><b>ถามข้อมูล V7</b><small>ICT · FCT · EOL · COMMU · PROCESS — Serial · Yield · NG</small></div>
      <button type="button" class="ab-hb" data-ab="learn" title="คำที่ระบบกำลังเรียน (ผู้ดูแล)" hidden>📚</button>
      <button type="button" class="ab-hb" data-ab="clear" title="เริ่มแชทใหม่">↺</button>
      <button type="button" class="ab-hb" data-ab="close" title="ปิด">✕</button>
    </div>
    <div class="ab-log" aria-live="polite"></div>
    <div class="ab-learn" hidden></div>
    <form class="ab-form" autocomplete="off">
      <input class="ab-in" maxlength="300" placeholder="พิมพ์ Serial หรือถาม เช่น Yield เมื่อวาน" enterkeyhint="send" />
      <button class="ab-send" type="submit">ถาม</button>
    </form>`;
  const mount = () => { document.body.appendChild(orb); document.body.appendChild(panel); };
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);

  const $log = panel.querySelector(".ab-log"), $in = panel.querySelector(".ab-in"), $send = panel.querySelector(".ab-send");
  const $learn = panel.querySelector(".ab-learn"), $form = panel.querySelector(".ab-form");

  /* ---------- วาดข้อความ ---------- */
  const cell = (c, numeric, tcol) => {
    const cls = [numeric ? "n" : "", tcol ? "t" : ""].filter(Boolean).join(" ");
    if (c && typeof c === "object") {
      const inner = c.act ? `<button type="button" class="ab-a" data-act='${esc(JSON.stringify(c.act))}'>${esc(c.text)}</button>` : esc(c.text);
      return `<td class="${cls} ${c.cls ? "ab-c " + esc(c.cls) : ""}">${inner}</td>`;
    }
    return `<td class="${cls}">${esc(c)}</td>`;
  };
  function botHtml(r) {
    let h = r.title ? `<h4>${esc(r.title)}</h4>` : "";
    if (r.status && r.status.length) h += `<div class="ab-st">${r.status.map((s) => `<span class="ab-pill ${esc(s.cls || "")}">${esc(s.text)}</span>`).join("")}</div>`;
    (r.lines || []).forEach((l) => { h += `<p>${esc(l)}</p>`; });
    (r.tables || []).forEach((t) => {
      if (t.caption) h += `<div class="ab-cap">${esc(t.caption)}</div>`;
      if (!t.rows || !t.rows.length) return;
      const num = t.num || [], tcol = (t.head || []).indexOf("เวลา");
      h += `<div class="ab-tw"><table class="ab-t">${t.head && t.head.length ? `<thead><tr>${t.head.map((x) => `<th>${esc(x)}</th>`).join("")}</tr></thead>` : ""}<tbody>${
        t.rows.map((row) => `<tr>${row.map((c, i) => cell(c, num.includes(i), i === tcol)).join("")}</tr>`).join("")}</tbody></table></div>`;
    });
    (r.notes || []).forEach((l) => { h += `<p class="note">${esc(l)}</p>`; });
    if (r.chips && r.chips.length) h += `<div class="ab-chips">${r.chips.map((c) => `<button type="button" class="ab-chip" data-act='${esc(JSON.stringify(c.act))}' data-label="${esc(c.label)}">${esc(c.label)}</button>`).join("")}</div>`;
    if (r.ms != null) h += `<div class="ab-ms">${r.ms} ms</div>`;
    return h;
  }
  function render() {
    $log.innerHTML = state.msgs.map((m) => m.who === "u"
      ? `<div class="ab-u">${esc(m.text)}</div>`
      : `<div class="ab-b ${m.r && m.r.ok === false ? "err" : ""}">${botHtml(m.r || {})}</div>`).join("")
      + (busy ? `<div class="ab-b"><span class="ab-dots"><span></span><span></span><span></span></span> กำลังค้นใน V7…</div>` : "");
    // ตัวเลือกของคำตอบเก่ากดซ้ำได้ (ดูอีกวัน/อีกสถานี) — ยกเว้นตัวที่สอนระบบ กดได้ครั้งเดียว
    $log.querySelectorAll(".ab-b:not(:last-child) .ab-chip").forEach((b) => { try { if (JSON.parse(b.dataset.act).learn) b.disabled = true; } catch {} });
    // เลื่อนให้เห็นต้นคำตอบล่าสุด (คำถามที่เพิ่งพิมพ์อยู่บนสุด) ไม่ใช่ท้ายตาราง
    const us = $log.querySelectorAll(".ab-u"), lastU = us[us.length - 1];
    $log.scrollTop = lastU ? Math.max(0, lastU.offsetTop - 8) : $log.scrollHeight;
  }

  /* ---------- ส่งคำถาม ---------- */
  async function ask(body, label) {
    if (busy) return;
    if (!tok()) {
      state.msgs.push({ who: "b", r: { ok: false, title: "เข้าสู่ระบบก่อนครับ", lines: ["เข้าสู่ระบบในหน้านี้ด้วยบัญชีของตัวเอง แล้วถามใหม่อีกครั้ง"] } });
      persist(); render(); return;
    }
    state.msgs.push({ who: "u", text: label });
    busy = true; orb.classList.add("think"); $send.disabled = true; render();
    let r;
    try {
      const res = await fetch("/api/ask", {
        method: "POST", headers: { "Content-Type": "application/json", "x-auth-token": tok() },
        body: JSON.stringify(Object.assign({ ctx: { pending: state.pending }, zone: curZone() }, body)),
      });
      const j = await res.json().catch(() => ({}));
      r = res.ok ? j : { ok: false, title: j.error || ("ถามไม่สำเร็จ (" + res.status + ")") };
    } catch (e) {
      r = { ok: false, title: "ติดต่อเซิร์ฟเวอร์ไม่ได้", lines: [String(e && e.message || e)] };
    }
    state.pending = r && r.pending || null;
    state.msgs.push({ who: "b", r });
    busy = false; orb.classList.remove("think"); $send.disabled = false;
    persist(); render();
  }
  $form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $in.value.trim(); if (!q) return;
    $in.value = ""; ask({ q }, q);
  });
  $log.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]"); if (!b || b.disabled) return;
    let act; try { act = JSON.parse(b.dataset.act); } catch { return; }
    ask({ act }, b.dataset.label || b.textContent.trim());
  });

  /* ---------- เปิด/ปิด ---------- */
  async function loadMe() {
    if (me || !tok()) return;
    try {
      const r = await fetch("/api/auth/me", { headers: { "x-auth-token": tok() } }).then((x) => x.json());
      me = r && r.user || null;
      panel.querySelector('[data-ab="learn"]').hidden = !(me && me.role === "admin");
    } catch {}
  }
  // ข้อความแรก = คำทักทาย + ตัวอย่างคำถามของพื้นที่ที่เปิดอยู่ (server ประกอบให้ — /api/ask/hello)
  async function fetchHello() {
    try {
      const r = await fetch("/api/ask/hello?zone=" + encodeURIComponent(curZone()), { headers: { "x-auth-token": tok() } });
      return r.ok ? await r.json() : null;
    } catch { return null; }
  }
  async function hello() {
    const h = await fetchHello();
    state.msgs.push({ who: "b", r: h ? { title: h.hello, lines: h.lines, chips: h.chips }
      : { title: "สวัสดีครับ", lines: ["พิมพ์เลข Serial หรือถาม Yield / NG / ขาดเช็ค ได้เลย"] } });
    persist(); render();
  }
  /* ทักทายตอนเข้าหน้า (หน้างาน: "ถ้ามี USER อะไรเข้ามาให้ทักทายว่า HI (USER) WELCOME TO (ZONE)")
   * ครั้งเดียวต่อคน-ต่อพื้นที่ ในแท็บนี้ · โชว์ 7 วิ กดแล้วเปิดแชท · ไม่ทักตอนมีหน้าต่างของหน้าเปิดอยู่ */
  const hiBox = document.createElement("div");
  hiBox.className = "ab-hi"; hiBox.hidden = true; hiBox.setAttribute("role", "status");
  hiBox.addEventListener("click", () => { hiBox.hidden = true; setOpen(true); });
  let hiTimer = 0, hiBusy = false;
  async function greet() {
    if (hiBusy || !tok() || !me || guestOnly() || orb.hidden) return;
    const key = "dcm_askbot_hi", tag = me.username + "|" + curZone();
    let seen = []; try { seen = JSON.parse(sessionStorage.getItem(key) || "[]"); } catch {}
    if (seen.includes(tag)) return;
    hiBusy = true;
    const h = await fetchHello();
    hiBusy = false;
    if (!h || !h.hello) return;
    seen.push(tag); try { sessionStorage.setItem(key, JSON.stringify(seen.slice(-20))); } catch {}
    if (!hiBox.isConnected) document.body.appendChild(hiBox);
    hiBox.innerHTML = `${esc(h.hello)}<small>กดเพื่อถามข้อมูล${h.source ? " · " + esc(h.source) : ""} · Daily Check</small>`;
    hiBox.hidden = false;
    clearTimeout(hiTimer); hiTimer = setTimeout(() => { hiBox.hidden = true; }, 7000);
  }
  function setOpen(v) {
    state.open = v; persist();
    panel.hidden = !v;
    orb.setAttribute("aria-expanded", v ? "true" : "false");
    if (v) {
      if (!state.msgs.length) hello();
      $learn.hidden = true; $log.hidden = false; $form.hidden = false;
      render(); loadMe();
      if (!matchMedia("(max-width:560px)").matches) setTimeout(() => $in.focus(), 50);
    }
    syncOrb();
  }
  orb.addEventListener("click", () => setOpen(panel.hidden));
  panel.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ab]"); if (!b) return;
    if (b.dataset.ab === "close") setOpen(false);
    if (b.dataset.ab === "clear") { state.msgs = []; state.pending = null; render(); hello(); }
    if (b.dataset.ab === "learn") toggleLearn();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) setOpen(false); });

  /* วงกลมหลบเมื่อหน้าเปิดหน้าต่างของตัวเอง (ใบเช็ค · กล่องโต้ตอบ · ลิ้นชักเมนู) หรือยังไม่ล็อกอิน
   * มือถือเปิดแชทแล้วกล่องเต็มจอ — ซ่อนวงกลมด้วย */
  // .sidebar.expanded .nav = ลิ้นชักเมนูมือถือเปิดอยู่ (26 ต.ค. 2026 — วงกลม + ป้ายทักทายทับปุ่มออกจากระบบ/ธีม ในแถบล่างของลิ้นชัก)
  // .profile-modal = แก้โปรไฟล์ / เปลี่ยนรหัสผ่าน (app.js สร้างแล้วลบทิ้ง ไม่ใช้ .modal)
  const BLOCK = ".modal:not(.hidden), .nice-overlay:not(.hidden), .sx-modal:not([hidden]), .ob-modal:not([hidden]), .lightbox:not(.hidden), #loginScreen:not(.hidden), .sidebar.expanded .nav, .profile-modal, .lsa-ov:not([hidden]), .lsa-cam, #ubarBox";
  function syncOrb() {
    if (!orb.isConnected) return;
    const blocked = [...document.querySelectorAll(BLOCK)].some((m) => {
      const cs = getComputedStyle(m);
      return cs.display !== "none" && cs.visibility !== "hidden" && !m.hidden;
    });
    const phoneOpen = !panel.hidden && matchMedia("(max-width:560px)").matches;
    // ล็อกอินใหม่/สลับคน = token เปลี่ยน → อ่านยศใหม่ · ผู้เยี่ยมชมถามไม่ได้ (server ตอบ 403) จึงไม่โชว์วงกลมเลย
    if (tok() !== meTok) { meTok = tok(); me = null; if (meTok) loadMe(); }
    orb.hidden = (blocked && panel.hidden) || !tok() || phoneOpen || guestOnly();
    document.body.classList.toggle("ab-on", !!tok() && !guestOnly());   // เผื่อที่ท้ายหน้าให้วงกลม (CSS ด้านบน)
    if (!tok() && !panel.hidden) panel.hidden = true;
    if (orb.hidden || !panel.hidden) hiBox.hidden = true;
    else if (me) greet();
  }
  setInterval(syncOrb, 700);

  /* ---------- แผงผู้ดูแล: คำที่ระบบกำลังเรียน ---------- */
  const INT = { yield: "Yield", ng: "อาการ NG", retest: "Retest อาการอะไร", serial: "ค้น Serial", help: "วิธีใช้",
    dmiss: "ขาดเช็ค Daily", dng: "ใบ Daily ที่มี NG", dappr: "ใบรออนุมัติ", pmmiss: "PM ค้าง" };
  function toggleLearn() {
    if (!$learn.hidden) { $learn.hidden = true; $log.hidden = false; $form.hidden = false; return; }
    $learn.hidden = false; $log.hidden = true; $form.hidden = true;
    loadLearn();
  }
  async function loadLearn() {
    $learn.innerHTML = '<span class="ab-dots"><span></span><span></span><span></span></span>';
    try {
      const r = await fetch("/api/ask/learn", { headers: { "x-auth-token": tok() } }).then((x) => x.json());
      if (!r.ok) throw new Error(r.error || "โหลดไม่สำเร็จ");
      $learn.innerHTML = `<div class="ab-cap">คำที่ระบบกำลังเรียน — ใช้จริงเมื่อมีคนเลือกตรงกัน ${r.need} คน หรือผู้ดูแลกดยืนยัน</div>` +
        (r.phrases.length ? r.phrases.map((p) => `<div class="ab-row" data-ph="${esc(p.phrase)}">
          <b>"${esc(p.phrase)}"</b> → <select>${Object.keys(INT).map((k) => `<option value="${k}"${k === p.intent ? " selected" : ""}>${esc(INT[k])}</option>`).join("")}</select>
          <small>${p.votes} คนเลือก · ${p.active ? (p.approved ? "✓ ยืนยันแล้ว" : "✓ ใช้แล้ว") : "รอ"}</small>
          <button type="button" class="ab-chip" data-op="approve">ยืนยัน</button>
          <button type="button" class="ab-chip" data-op="delete">ลบ</button></div>`).join("") : "<p>ยังไม่มี</p>") +
        `<div class="ab-cap">คำถามที่ระบบไม่เข้าใจ (ล่าสุด)</div>` +
        (r.unknown.length ? `<div class="ab-tw"><table class="ab-t"><thead><tr><th>เวลา</th><th>คำถาม</th><th>คนเลือก</th></tr></thead><tbody>${
          r.unknown.map((u) => `<tr><td class="t">${esc(u.at)}</td><td>${esc(u.q)}</td><td>${esc(INT[u.picked] || u.picked || "-")}</td></tr>`).join("")}</tbody></table></div>` : "<p>ยังไม่มี</p>") +
        `<div class="ab-chips"><button type="button" class="ab-chip" data-ab="learn">← กลับไปแชท</button></div>`;
    } catch (e) {
      $learn.innerHTML = `<p>${esc(e.message)}</p><div class="ab-chips"><button type="button" class="ab-chip" data-ab="learn">← กลับไปแชท</button></div>`;
    }
  }
  $learn.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-op]"); if (!b) return;
    const row = b.closest("[data-ph]");
    if (b.dataset.op === "delete" && !b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "กดอีกครั้งเพื่อลบ"; return; }
    b.disabled = true;
    try {
      const r = await fetch("/api/ask/learn", {
        method: "POST", headers: { "Content-Type": "application/json", "x-auth-token": tok() },
        body: JSON.stringify({ phrase: row.dataset.ph, op: b.dataset.op, intent: row.querySelector("select").value }),
      }).then((x) => x.json());
      if (!r.ok) throw new Error(r.error || "ไม่สำเร็จ");
      await loadLearn();
    } catch (err) { b.disabled = false; b.textContent = err.message; }
  });

  if (state.open) setTimeout(() => { if (tok()) setOpen(true); }, 300);
})();
