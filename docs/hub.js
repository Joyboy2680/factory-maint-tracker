/* ===== หน้ารวมทุกพื้นที่ /hub (25 พ.ย. 2026) =====
 * หน้างาน: "ในทุก ZONE เพิ่ม ZONE ใหม่มา คือ รวม ทุก LINE STOP และ SETUP ทำให้เราสามารถเลือกที่จะให้แสดง ZONE ที่อยากเห็นได้เหมือนติดดาว
 *   เมื่อมีการขอ หรือ LINE STOP ถ้าติดดาวไว้ก็จะขึ้นแจ้งเตือนให้อย่างชัดเจนว่ามาจาก ZONE ไหน ทำ DASHBOARD ไว้ด้วย ...
 *   บอกด้วยว่า ใครไปไหนกำลังทำอะไรอยู่คล้าย MONITOR ... ไว้ทางขวาเป็นหัวตัวการ์ตูน"
 * - ข้อมูลทั้งหน้ามาจาก GET /api/hub ครั้งเดียว (hub_board.js) · SSE "update"/"monitor" = ถามใหม่ · ถามเองทุก 20 วิ (นาฬิกา/ของที่ไม่มีสัญญาณ)
 * - ติดดาว = localStorage.hub_stars (ของเครื่องนี้) · ไม่ติดดาวสักพื้นที่ = ถือว่าดูทุกพื้นที่ (แจ้งเตือนทุกพื้นที่)
 * - แจ้งเตือน: ใบ Line Stop ใหม่ (วันนี้) / ใบขอ Setup ใหม่ ของพื้นที่ที่ติดดาว = แถบใหญ่ด้านบนบอกพื้นที่ชัด ๆ + ติ๊ก + ชื่อแท็บกระพริบ — ค้างจนกดปิด
 *   ของที่มีอยู่แล้วตอนเปิดหน้า ไม่เด้ง (จำไว้ใน sessionStorage.hub_seen — รีเฟรชหน้าก็ไม่เด้งซ้ำ)
 * - หัวการ์ตูน = SVG วาดเอง (สีหมวกตามงาน) · มีไฟล์ /hub_img/<ชนิด>.png = ใช้รูปนั้นแทน (server บอกใน imgs) */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (s == null ? "" : String(s)).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ls = { get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  const ss = { get: (k) => { try { return sessionStorage.getItem(k) || ""; } catch { return ""; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} } };
  const pad = (n) => String(n).padStart(2, "0");
  const hm = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : pad(d.getHours()) + ":" + pad(d.getMinutes()); };
  const dur = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
  };
  const EN = () => !!(window.I18N && I18N.lang === "en");

  let D = null, skew = 0, VIEW = ls.get("hub_view") === "all" ? "all" : "star";
  let STARS = new Set((ls.get("hub_stars") || "").split(",").filter(Boolean));
  let SOUND = ls.get("hub_sound") !== "off";
  const zoneOf = (code) => ((D && D.zones) || []).find((z) => z.code === code) || { code, name: code, color: "#64748b", icon: "🏭" };
  const zName = (code) => String(zoneOf(code).name || code).toUpperCase();
  /* สีพื้นที่ในหน้านี้ (27 พ.ย. 2026 หน้างาน: "ALL AREA DASHBOARD กับ ALL แบ่งสีให้ชัดกว่านี้ได้ไหม")
   * สีเดิมใน ZONES มีฟ้า 4 ตัว (AUTOMATION / LINE 2 / ICT / MAKITA) แดง 2 ม่วง 2 — หน้านี้เอาหลายพื้นที่มาวางติดกันเลยแยกไม่ออก
   * ชุดนี้แยกทั้งสีและความสว่าง (ตรวจด้วยตัวตรวจสี dataviz) · ป้ายพื้นที่มีไอคอน+ชื่อเสมอ สีจึงเป็นตัวช่วย ไม่ใช่ตัวบอกเดียว
   * ใช้เฉพาะหน้านี้ หน้าแรกยังใช้สีเดิมของ ZONES · พื้นที่ใหม่ที่ไม่อยู่ในนี้ = สีจาก ZONES */
  const HUB_ZC = { AUTOMATION: "#2563eb", AUTOMATION2: "#64748b", SIS: "#14b8a6", BOSCH: "#dc2626", KOITO: "#ea580c", NAL: "#ca8a04",
    MAKITA: "#155e75", ROBOT_SOLDERING: "#db2777", ROBOT_PNP: "#c026d3", FIXTURE: "#7c3aed", ICT: "#38bdf8", FCT: "#15803d", CUTTING: "#65a30d" };
  const zColor = (code) => HUB_ZC[code] || zoneOf(code).color || "#64748b";
  // ตัวหนังสือบนป้ายสีพื้นที่ — สีอ่อน (ICT ฟ้าอ่อน · SIS · NAL) ใช้ตัวดำ ไม่งั้นตัวขาวอ่านไม่ออก (คอนทราสต์ < 4.5)
  const zText = (code) => { const h = zColor(code).replace("#", ""); const c = [0, 2, 4].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; return 1.05 / (L + 0.05) < 4.5 ? "#0f172a" : "#fff"; };
  const zChip = (code, big) => code ? `<span class="hb-zc${big ? " big" : ""}" style="--zc:${esc(zColor(code))};--zt:${zText(code)}">${esc(zoneOf(code).icon || "🏭")} ${esc(zName(code))}</span>` : "";
  const starredAny = () => STARS.size > 0;
  /* ---------- MONITOR ของพื้นที่ (28 พ.ย. 2026) ----------
   * หน้างาน: "ใน all area เอา fixture in use ออก เอาไปใส่ใน MONITOR ของทุก ZONE ที่ใช้ FIXTURE เลย เพิ่ม MONITOR กับทุก ZONE
   *   เรื่องเครื่องแสดงแบบ realtime ค่อยว่ากัน"
   * /monitor?zone=<พื้นที่> (ไม่ใช่ AUTOMATION — ตัวนั้นยังเป็นผังไลน์ monitor.html) = หน้านี้ในโหมดพื้นที่เดียว (monitor.js ส่ง hub.html ให้)
   * ไม่มีดาว · ไม่มีเสียง · กระดิ่งขึ้นแค่เลข (ไม่สั่น ไม่มีป้าย) · มีกล่อง 🧩 Fixture ที่ใช้อยู่ (หน้า ALL AREAS ไม่มีแล้ว)
   * FCT: ใบขอ Setup ของเครื่อง FCT อยู่ที่พื้นที่ FIXTURE (SETUP_FROM_ZONE ใน setup_req.js) จึงพ่วง FIXTURE มาด้วย */
  const ZM = /^\/monitor/.test(location.pathname) ? (new URLSearchParams(location.search).get("zone") || "").toUpperCase().replace(/[^A-Z0-9_]/g, "") : "";
  const ZS = ZM ? [ZM, ...({ FCT: ["FIXTURE"] }[ZM] || [])] : null;
  if (ZS) document.documentElement.classList.add("hb-zm");
  // พื้นที่ที่ "ดูอยู่" — ดาว (ไม่ติดดาวเลย = ทุกพื้นที่) / ทุกพื้นที่
  const watching = (code) => ZS ? ZS.includes(code) : VIEW === "all" || !starredAny() || STARS.has(code);
  // แจ้งเตือนเฉพาะพื้นที่ที่ติดดาว (ไม่ติดเลย = ทุกพื้นที่) — ไม่ขึ้นกับปุ่มดูทุกพื้นที่
  const alerting = (code) => ZS ? ZS.includes(code) : !starredAny() || STARS.has(code);

  /* ---------- ธีม ---------- */
  function applyTheme(dark) {
    document.documentElement.classList.toggle("hb-dark", !!dark);
    $("hbTheme").textContent = dark ? "☀️" : "🌙";
  }
  const savedTheme = ls.get("dcm_theme");
  applyTheme(savedTheme ? savedTheme === "dark" : !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches));
  $("hbTheme").onclick = () => { const d = !document.documentElement.classList.contains("hb-dark"); ls.set("dcm_theme", d ? "dark" : "light"); applyTheme(d); };
  if (window.I18N && I18N.mountSwitch) document.querySelectorAll("[data-lang-switch]").forEach((el) => { try { I18N.mountSwitch(el); } catch {} });
  try { const h = ZM ? "/?zone=" + encodeURIComponent(ZM) : "/"; $("hbHome").href = I18N.href ? I18N.href(h) : h; } catch {}
  if (ZS) { try { $("hbFxMore").href = "/fixture-inuse?zone=" + encodeURIComponent(ZS[ZS.length - 1]); } catch {} }

  /* ---------- ปุ่มบนแถบ ---------- */
  function drawView() { document.querySelectorAll(".hb-seg [data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === VIEW)); }
  document.querySelectorAll(".hb-seg [data-view]").forEach((b) => { b.onclick = () => { VIEW = b.dataset.view; ls.set("hub_view", VIEW); drawView(); draw(); }; });
  function drawSound() { const t = SOUND ? "เสียงเปิด" : "เสียงปิด"; $("hbSound").innerHTML = (SOUND ? "🔊" : "🔇") + ` <span class="hb-lbl">${t}</span>`; $("hbSound").title = t; $("hbSound").setAttribute("aria-label", t);$("hbSound").classList.toggle("off", !SOUND); }
  $("hbSound").onclick = () => { SOUND = !SOUND; ls.set("hub_sound", SOUND ? "on" : "off"); drawSound(); if (SOUND) beep(); };
  drawView(); drawSound();

  /* ---------- เสียง (เบราว์เซอร์บางตัวเงียบจนกว่าจะแตะหน้าจอครั้งแรก) ---------- */
  let actx = null;
  function beep() {
    if (!SOUND) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.22, 0.44, 0.9, 1.12, 1.34].forEach((t, i) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = "square"; o.frequency.value = i % 3 === 2 ? 1568 : 1319; g.gain.value = 0.07;
        o.connect(g); g.connect(actx.destination);
        o.start(actx.currentTime + t); o.stop(actx.currentTime + t + 0.15);
      });
    } catch {}
  }
  document.addEventListener("pointerdown", () => { try { if (actx && actx.state === "suspended") actx.resume(); } catch {} }, { passive: true });

  /* ---------- ติดดาว ---------- */
  function saveStars() { ls.set("hub_stars", [...STARS].join(",")); }
  function toggleStar(code) { if (STARS.has(code)) STARS.delete(code); else STARS.add(code); saveStars(); draw(); }
  document.addEventListener("click", (e) => {
    const s = e.target.closest("[data-star]");
    if (s) { e.preventDefault(); toggleStar(s.dataset.star); return; }
  });
  // พื้นที่ที่มีระบบให้ดู (Line Stop / Setup) หรือมีของเกิดขึ้นวันนี้
  function zonesWithData() {
    if (ZS) return D.zones.filter((z) => ZS.includes(z.code));
    const has = new Set();
    (D.stops.open || []).concat(D.stops.today || []).forEach((x) => has.add(x.zone));
    (D.setups.open || []).concat(D.setups.today || []).forEach((x) => has.add(x.zone));
    return D.zones.filter((z) => z.stop || z.setup || has.has(z.code));
  }
  function drawStars() {
    $("hbStars").innerHTML = zonesWithData().map((z) => `<button type="button" class="hb-star${STARS.has(z.code) ? " on" : ""}" data-star="${esc(z.code)}" style="--zc:${esc(zColor(z.code))}" aria-pressed="${STARS.has(z.code)}">
        <span class="st">${STARS.has(z.code) ? "★" : "☆"}</span> ${esc(z.icon || "🏭")} ${esc(String(z.name || z.code).toUpperCase())}</button>`).join("")
      + (starredAny() ? "" : `<span class="hb-star-note">ยังไม่ได้ติดดาว — ตอนนี้แจ้งเตือนทุกพื้นที่</span>`);
  }

  /* ---------- ข้อความสถานะ ---------- */
  const SU_ST = { req: ["🔔", "รอช่างรับงาน"], setting: ["🔧", "ช่างกำลัง Setup"], confirm: ["✋", "รอ Production ตรวจรับ"], after: ["🧰", "รอช่างเช็คหลังใช้งาน"], approve: ["📝", "รอ ENG อนุมัติ"],
    running: ["▶️", "กำลังผลิต"], done: ["✅", "เสร็จสมบูรณ์"] };
  const TECH = (t) => !t ? "" : !t.online ? `<span class="hb-tech off">⚠️ ปุ่มช่างขาดการติดต่อ</span>`
    : t.state === "busy" ? `<span class="hb-tech busy">🔴 ช่างไม่ว่าง</span>` : t.state === "ready" ? `<span class="hb-tech ready">🟢 ช่างพร้อม</span>` : "";
  const since = (iso, cls) => iso ? `<b class="${cls || ""}" data-since="${esc(iso)}">${dur(Date.now() + skew - new Date(iso).getTime())}</b>` : "";

  /* ---------- การ์ดพื้นที่ (Dashboard รายพื้นที่) ---------- */
  function zoneCard(z) {
    const code = z.code;
    const open = D.stops.open.filter((x) => x.zone === code), wait = open.filter((x) => x.state === "wait"), fix = open.filter((x) => x.state === "fix");
    const today = D.stops.today.filter((x) => x.zone === code && x.src === "web");
    const stopMin = today.reduce((a, x) => a + (x.min || 0), 0);
    const su = D.setups.open.filter((x) => x.zone === code), suToday = D.setups.today.filter((x) => x.zone === code);
    const n = (st) => su.filter((x) => x.status === st).length;
    const urgent = wait.length + n("req");
    const tech = D.setups.tech[code];
    const stopRows = open.slice(0, 5).map((x) => `<a class="hb-row ${x.state}" href="${esc(hrefOf("stop", code, x))}">
        <span class="i">${x.state === "wait" ? "🛑" : "🔧"}</span><span class="t"><b>${esc(x.name)}</b> ${esc(x.issue || "")}</span>
        <span class="w">${x.state === "wait" ? "รอ" : esc(x.tech || "")} ${since(x.state === "wait" ? x.at : x.fixStart)}</span></a>`).join("");
    const suRows = su.filter((x) => ["req", "setting", "confirm", "after"].includes(x.status)).slice(0, 5).map((x) => `<a class="hb-row su-${x.status}" href="/setup?zone=${encodeURIComponent(code)}&id=${encodeURIComponent(x.id)}">
        <span class="i">${SU_ST[x.status][0]}</span><span class="t"><b>${esc(x.machineName)}</b>${x.toModel ? ` → ${esc(x.toModel)}` : ""}</span>
        <span class="w">${x.status === "setting" ? esc(x.acceptBy || "") + " " + since(x.acceptAt) : since(x.at)}</span></a>`).join("");
    return `<article class="hb-zone${urgent ? " urgent" : ""}" style="--zc:${esc(zColor(z.code))}">
      <header><span class="ic">${esc(z.icon || "🏭")}</span><h3>${esc(String(z.name || code).toUpperCase())}</h3>
        <button type="button" class="hb-zstar${STARS.has(code) ? " on" : ""}" data-star="${esc(code)}" title="${STARS.has(code) ? "เอาดาวออก" : "ติดดาวพื้นที่นี้"}">${STARS.has(code) ? "★" : "☆"}</button></header>
      ${z.stop || open.length || today.length ? `<div class="hb-blk">
        <div class="hb-blk-h">🛑 Line Stop <a href="/linestop?zone=${encodeURIComponent(code)}">เปิด →</a></div>
        <div class="hb-nums">
          <span class="${wait.length ? "bad" : ""}"><b>${wait.length}</b>รอช่าง</span>
          <span class="${fix.length ? "act" : ""}"><b>${fix.length}</b>กำลังซ่อม</span>
          <span><b>${today.length}</b>ครั้งวันนี้</span>
          <span><b>${stopMin}</b>นาทีหยุดรวม</span>
        </div>${stopRows}</div>` : ""}
      ${z.setup || su.length || suToday.length ? `<div class="hb-blk">
        <div class="hb-blk-h">🔀 Setup ${TECH(tech)} <a href="/setup?zone=${encodeURIComponent(code)}">เปิด →</a></div>
        <div class="hb-nums">
          <span class="${n("req") ? "bad" : ""}"><b>${n("req")}</b>รอรับงาน</span>
          <span class="${n("setting") ? "act" : ""}"><b>${n("setting")}</b>กำลัง Setup</span>
          <span><b>${n("confirm") + n("after") + n("approve")}</b>รอขั้นถัดไป</span>
          <span><b>${suToday.length}</b>ขอวันนี้</span>
        </div>${suRows}</div>` : ""}
    </article>`;
  }

  /* ---------- KPI รวมของพื้นที่ที่ดูอยู่ ---------- */
  function drawKpis(zs) {
    const inZ = (x) => zs.includes(x.zone);
    const open = D.stops.open.filter(inZ), su = D.setups.open.filter(inZ);
    const today = D.stops.today.filter((x) => inZ(x) && x.src === "web");
    const waitN = open.filter((x) => x.state === "wait").length + su.filter((x) => x.status === "req").length;
    const workN = open.filter((x) => x.state === "fix").length + su.filter((x) => x.status === "setting").length;
    const min = today.reduce((a, x) => a + (x.min || 0), 0);
    $("hbKpis").innerHTML = `
      <div class="hb-kpi${waitN ? " bad" : " ok"}"><b>${waitN}</b><span>รอช่างรับงาน</span></div>
      <div class="hb-kpi${workN ? " act" : ""}"><b>${workN}</b><span>กำลังซ่อม / Setup</span></div>
      <div class="hb-kpi"><b>${today.length}</b><span>Line Stop วันนี้ · ${min} นาที</span></div>
      <div class="hb-kpi"><b>${D.setups.today.filter(inZ).length}</b><span>ขอ Setup วันนี้</span></div>`;
  }

  /* ---------- รายการวันนี้ (รวม Line Stop + Setup เรียงใหม่สุดก่อน) ---------- */
  function drawFeed(zs) {
    const inZ = (x) => zs.includes(x.zone);
    const ev = [
      ...D.stops.today.filter(inZ).map((x) => ({ t: x.start, z: x.zone, html: `<span class="i">${x.src === "setup" ? "🔁" : x.robot ? "🛑" : esc(x.lossIc || "🛑")}</span>
        <span class="t"><b>${esc(x.name || x.lineName)}</b> ${x.robot ? "" : `<small>${esc(x.lineName)} · ${esc(x.lossTh)}</small> `}${esc(x.issue || "")}</span>
        <span class="w">${x.min != null ? `${x.min} นาที` : x.robot ? (x.state === "wait" ? "รอช่าง" : x.state === "fix" ? "กำลังซ่อม" : "") : "ยังหยุดอยู่"}${x.by ? ` · ${esc(x.by)}` : ""}</span>`,
        href: `/linestop?zone=${encodeURIComponent(x.zone)}` })),
      ...D.setups.today.filter(inZ).map((x) => ({ t: x.at, z: x.zone, html: `<span class="i">🔀</span>
        <span class="t"><b>${esc(x.machineName)}</b>${x.toModel ? ` → ${esc(x.toModel)}` : ""} <small>${esc((SU_ST[x.status] || ["", x.status])[1])}</small></span>
        <span class="w">${x.requestBy ? esc(x.requestBy) : ""}</span>`, href: `/setup?zone=${encodeURIComponent(x.zone)}&id=${encodeURIComponent(x.id)}` })),
    ].sort((a, b) => (b.t || "").localeCompare(a.t || "")).slice(0, 80);
    $("hbFeedSub").textContent = ev.length ? `(${ev.length})` : "";
    $("hbFeed").innerHTML = ev.map((e) => `<a class="hb-ev" href="${esc(e.href)}"><span class="tm">${hm(e.t)}</span>${zChip(e.z)}${e.html}</a>`).join("")
      || `<p class="hb-empty">ยังไม่มี Line Stop / ขอ Setup ของวันนี้ในพื้นที่ที่ดูอยู่</p>`;
  }

  /* ---------- ใครกำลังทำอะไร + หัวการ์ตูน ---------- */
  const KIND = { fix: { c: "#ef4444", ic: "🔧", th: "กำลังซ่อม" }, setup: { c: "#8b5cf6", ic: "🔀", th: "กำลัง Setup" },
    daily: { c: "#16a34a", ic: "📋", th: "กำลังเช็ค Daily" }, night: { c: "#6366f1", ic: "🌙", th: "กำลังเช็ค Probe PIN กะดึก" }, pm: { c: "#2563eb", ic: "🛠️", th: "กำลังทำ PM" }, online: { c: "#94a3b8", ic: "💬", th: "ออนไลน์ — ยังไม่มีงานค้าง" } };
  const hash = (s) => { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h; };
  const SKIN = ["#f6d2b0", "#eec19b", "#dca77f", "#c68c63"], HAIR = ["#1f2937", "#3b2a1f", "#4b3621", "#111827", "#6b4f3a"];
  function avatar(name, kind) {
    const img = (D.imgs || {})[kind];
    if (img) return `<img class="hb-av" src="${esc(img)}" alt="" loading="lazy" />`;
    const h = hash(name), skin = SKIN[h % SKIN.length], hair = HAIR[(h >> 3) % HAIR.length], hat = (KIND[kind] || KIND.online).c;
    const blush = (h >> 5) % 2 ? `<circle cx="22" cy="40" r="3.2" fill="#f87171" opacity=".35"/><circle cx="42" cy="40" r="3.2" fill="#f87171" opacity=".35"/>` : "";
    const mouth = kind === "fix" ? `<path d="M26 45 q6 -3 12 0" stroke="#7c2d12" stroke-width="2.2" fill="none" stroke-linecap="round"/>`
      : `<path d="M25 43 q7 6 14 0" stroke="#7c2d12" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
    return `<svg class="hb-av" viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="31" fill="${hat}" opacity=".16"/>
      <ellipse cx="32" cy="37" rx="17" ry="18" fill="${skin}"/>
      <path d="M15 33 q2 -9 17 -10 q15 1 17 10 v-4 q-1 -13 -17 -14 q-16 1 -17 14z" fill="${hair}"/>
      <path d="M12 27 q2 -16 20 -17 q18 1 20 17z" fill="${hat}"/>
      <rect x="9" y="25" width="46" height="5" rx="2.5" fill="${hat}"/>
      <rect x="29" y="11" width="6" height="15" rx="3" fill="#fff" opacity=".35"/>
      <circle cx="25" cy="36" r="2.4" fill="#1f2937"/><circle cx="39" cy="36" r="2.4" fill="#1f2937"/>
      <circle cx="25.8" cy="35.2" r=".8" fill="#fff"/><circle cx="39.8" cy="35.2" r=".8" fill="#fff"/>
      ${blush}${mouth}
    </svg>`;
  }
  function jobText(j) {
    const k = KIND[j.kind] || KIND.online;
    if (j.kind === "fix") return `${k.th} <b>${esc(j.machine)}</b>${j.issue ? ` <small>${esc(j.issue)}</small>` : ""}`;
    if (j.kind === "setup") return `${k.th} <b>${esc(j.machine)}</b>${j.model ? ` → ${esc(j.model)}` : ""}`;
    if (j.kind === "daily" || j.kind === "pm" || j.kind === "night") return `${k.th} <b>${esc(j.machine)}</b>`;
    return k.th;
  }
  function drawPeople(zs) {
    const ps = (D.people || []).map((p) => ({ ...p, jobs: p.jobs.filter((j) => j.kind === "online" || !j.zone || zs.includes(j.zone)) })).filter((p) => p.jobs.length);
    const busy = ps.filter((p) => p.jobs[0].kind !== "online"), idle = ps.filter((p) => p.jobs[0].kind === "online");
    const card = (p) => {
      const j = p.jobs[0], k = KIND[j.kind] || KIND.online;
      return `<div class="hb-person k-${esc(j.kind)}" style="--kc:${k.c}">
        <div class="hb-face">${avatar(p.name, j.kind)}<span class="hb-badge">${k.ic}</span></div>
        <div class="hb-pinfo"><div class="hb-pname">${esc(p.name)}</div>
          ${p.jobs.map((x) => `<div class="hb-job">${jobText(x)} ${x.zone ? zChip(x.zone) : ""} ${x.since ? `<span class="hb-el">⏱ ${since(x.since)}</span>` : ""}</div>`).join("")}
        </div></div>`;
    };
    $("hbPeople").innerHTML = (busy.length ? busy.map(card).join("") : `<p class="hb-empty">ตอนนี้ยังไม่มีใครรับงานในพื้นที่ที่ดูอยู่</p>`)
      + (idle.length ? `<div class="hb-idle-h">ออนไลน์อยู่ (${idle.length})</div><div class="hb-idle">${idle.map((p) => `<span class="hb-chip-p" title="${esc(p.name)}">${avatar(p.name, "online")}<span>${esc(p.name)}</span></span>`).join("")}</div>` : "");
  }

  /* ---------- วาดทั้งหน้า ---------- */
  function draw() {
    if (!D) return;
    drawStars();
    const all = zonesWithData();
    const shown = all.filter((z) => watching(z.code));
    const zs = shown.map((z) => z.code);
    if (ZS) {
      $("hbH1").textContent = "🛰️ MONITOR · " + zName(ZM);
      baseTitle = "MONITOR · " + zName(ZM); if (!alerts.length) document.title = baseTitle;
      $("hbSub").textContent = "Line Stop · Setup · Fixture · ใครกำลังทำอะไร — เฉพาะพื้นที่นี้";
    } else
    $("hbSub").textContent = (MINE ? "เฉพาะพื้นที่ของบัญชีนี้ · " : "") + (VIEW === "all" ? `ทุกพื้นที่ (${all.length})` : starredAny() ? `พื้นที่ที่ติดดาว (${STARS.size})` : "ยังไม่ได้ติดดาว — แสดงทุกพื้นที่");
    drawKpis(zs);
    // พื้นที่ที่มีงานค้างขึ้นก่อน แล้วค่อยเรียงตามลำดับเดิม
    const urg = (code) => D.stops.open.filter((x) => x.zone === code && x.state === "wait").length + D.setups.open.filter((x) => x.zone === code && x.status === "req").length;
    $("hbZones").innerHTML = shown.slice().sort((a, b) => urg(b.code) - urg(a.code)).map(zoneCard).join("")
      || `<p class="hb-empty">ยังไม่มีพื้นที่ที่ติดดาว — แตะ ☆ ด้านบนเพื่อเลือกพื้นที่ที่ดูแล</p>`;
    drawFx();
    drawFeed(zs);
    drawPeople(zs);
    if (TAB === "dash") drawDash();   // ติด/ถอดดาว = กรองพื้นที่ใหม่
  }

  /* ---------- Fixture ที่ใช้อยู่ (27 พ.ย. 2026 หน้างาน: "ในหน้า ALL AREA ให้มี DASHBOARD และดูว่า FIXTURE อะไรใช้อยู่ได้เครื่องไหน ZONE อะไร") ----------
   * ข้อมูล = GET /api/setup/fixtures (setup_req.js · ตัวเดียวกับหน้า /fixture-inuse) — มาจากช่อง Fixture name ของใบขอ Setup
   *   เฉพาะเครื่องที่ใบมีช่องนี้ (ICT · UNLOAD · MILLING · พื้นที่ FIXTURE ใช้ชื่อเครื่อง) · พื้นที่ตามดาว/ทุกพื้นที่เหมือนส่วนอื่น
   * แสดงครบทุกเครื่อง ไม่พับ: กำลังใช้ → รอเช็คหลังใช้ → กำลังเปลี่ยน → ว่าง → ยังไม่มีใบ · ค้นชื่อ fixture แล้วรู้เลยว่าอยู่เครื่องไหน */
  let FX = null, FXQ = "";
  const FX_ST = { use: ["🟢", "กำลังใช้งาน"], after: ["🧰", "รอเช็คหลังใช้งาน"], change: ["🔀", "กำลังเปลี่ยน Fixture"], idle: ["⚪", "ว่าง — ถอดแล้ว"], none: ["·", "ยังไม่มีใบขอ Setup"] };
  const FX_ORD = { use: 0, after: 1, change: 2, idle: 3, none: 4 };
  // ใช้มากี่วัน — fixture ติดเครื่องเป็นวัน ๆ (h:mm:ss แบบใบซ่อมอ่านยาก "224:58:34") · วาดใหม่ทุกรอบโหลด 20 วิ พอ
  const fxAge = (iso) => { const ms = Date.now() + skew - new Date(iso).getTime(); if (!(ms > 0)) return ""; const h = Math.floor(ms / 36e5), d = Math.floor(h / 24);
    return d ? `${d} วัน ${h % 24} ชม.` : h ? `${h} ชม. ${Math.floor(ms / 6e4) % 60} นาที` : `${Math.floor(ms / 6e4)} นาที`; };
  function drawFx() {
    if (!ZS) return;   // 28 พ.ย. 2026 ย้ายไปอยู่ MONITOR ของพื้นที่ — หน้า ALL AREAS ไม่มีกล่องนี้แล้ว (hub.css ซ่อน)
    const all = ((FX && FX.machines) || []).filter((m) => watching(m.zone));
    $("hbFxWrap").classList.toggle("hb-nofx", !!FX && !all.length);   // พื้นที่ที่ไม่มีเครื่องที่ใบ Setup มีช่อง Fixture = ไม่มีกล่อง
    const q = FXQ.trim().toUpperCase();
    const txt = (m) => [m.cur && m.cur.fixture, m.next && m.next.fixture, m.done && m.done.fixture, m.name, m.code, m.cur && m.cur.model, m.next && m.next.model, zName(m.zone)].filter(Boolean).join(" ").toUpperCase();
    const ms = all.filter((m) => !q || txt(m).includes(q))
      .sort((a, b) => FX_ORD[a.state] - FX_ORD[b.state] || String(a.zone).localeCompare(b.zone) || String(a.name).localeCompare(b.name));
    const n = (st) => all.filter((m) => m.state === st).length;
    $("hbFxSub").textContent = FX ? `(${all.length} เครื่อง)` : "";
    $("hbFxKpis").innerHTML = all.length ? `
      <span class="hb-fxk use"><b>${all.filter((m) => m.state === "use" && m.cur).length}</b>กำลังใช้</span>
      <span class="hb-fxk after"><b>${n("after")}</b>รอเช็คหลังใช้งาน</span>
      <span class="hb-fxk change"><b>${n("change")}</b>กำลังเปลี่ยน</span>
      <span class="hb-fxk"><b>${n("idle") + n("none")}</b>ว่าง</span>` : "";
    if (!FX) { $("hbFx").innerHTML = `<p class="hb-empty">กำลังโหลด…</p>`; return; }
    if (!all.length) { $("hbFx").innerHTML = `<p class="hb-empty">พื้นที่ที่ดูอยู่ไม่มีเครื่องที่ใบขอ Setup มีช่อง Fixture</p>`; return; }
    if (!ms.length) { $("hbFx").innerHTML = `<p class="hb-empty">ไม่พบ "${esc(FXQ)}"</p>`; return; }
    $("hbFx").innerHTML = `<div class="hb-fx-hd" aria-hidden="true"><span>Fixture</span><span>เครื่อง · พื้นที่</span><span>รุ่น</span><span>สถานะ</span></div>` + ms.map((m) => {
      const st = FX_ST[m.state] || FX_ST.none;
      let fx = "", model = "", since = "";
      if ((m.state === "use" || m.state === "after")) {
        fx = m.cur ? `<b>${esc(m.cur.fixture)}</b>` : `<i>ไม่ได้กรอกชื่อในใบขอ Setup</i>`;
        model = m.cur ? esc(m.cur.model || "—") : "—"; since = m.cur && m.cur.start;
      } else if (m.state === "change") {
        fx = `${m.cur ? `<b>${esc(m.cur.fixture)}</b>` : "—"} → <b>${esc((m.next && m.next.fixture) || "ยังไม่ได้กรอก")}</b>`;
        model = esc((m.next && m.next.model) || "—");
      } else if (m.state === "idle") {
        fx = `<i>ว่าง</i>${m.done && m.done.fixture ? ` <small>(ล่าสุด ${esc(m.done.fixture)})</small>` : ""}`; model = "—"; since = m.done && m.done.off;
      } else { fx = "<i>—</i>"; model = "—"; }
      return `<a class="hb-fxr s-${esc(m.state)}" href="/fixture-inuse?zone=${encodeURIComponent(m.zone)}">
        <span class="f">${fx}</span>
        <span class="m"><b>${esc(m.name)}</b> ${zChip(m.zone)}</span>
        <span class="md">${model}</span>
        <span class="st">${st[0]} ${esc(st[1])}${since ? ` <small>⏱ <b>${fxAge(since)}</b></small>` : ""}</span></a>`;
    }).join("");
  }
  $("hbFxQ").addEventListener("input", (e) => { FXQ = e.target.value; if (D) drawFx(); });
  /* ---------- 📊 Dashboard รวมทุกพื้นที่ (27 พ.ย. 2026 หน้างาน: "ในหน้า ALL AREA ให้มี DASHBOARD" → "อยากได้ Dashboard รวม") ----------
   * แท็บ ตอนนี้ / Dashboard (localStorage.hub_tab) · ข้อมูล GET /api/hub/dash?from&to (hub_board.js) = แถวดิบทุกพื้นที่ → กรองพื้นที่ตามดาวแล้วรวมที่นี่
   * stops[i] = [พื้นที่, วันกะ, เครื่อง, ปัญหา, ช่าง, หยุด(นาที), รอช่าง, ซ่อม, ยังไม่ปิด] · setups[i] = [พื้นที่, วันกะ, เครื่อง, ช่าง, รอช่าง, Setup(นาที), ยังไม่เสร็จ] · -1 = ไม่มีค่า
   * เวลาเป็น "ค่ากลาง" (median) เหมือน Dashboard ของ Line Stop — ใบที่ลืมปิดข้ามวันไม่ลากตัวเลข · หยุดรวมเป็นผลรวม */
  let TAB = ls.get("hub_tab") === "dash" ? "dash" : "now", RANGE = ls.get("hub_range") || "30", DASH = null, dashKey = "", dashAt = 0;
  const p2 = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  function rangeOf(r) {
    const today = new Date(Date.now() + skew - 7 * 3600e3);       // วันกะ ตัด 07:00
    const from = new Date(today);
    if (r === "7") from.setDate(from.getDate() - 6);
    else if (r === "30") from.setDate(from.getDate() - 29);
    else if (r === "month") from.setDate(1);
    return { from: ymd(from), to: ymd(today) };
  }
  const thDay = (s) => { const [y, m, d] = s.split("-").map(Number); return `${d} ${["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."][m - 1]} ${String(y + 543).slice(2)}`; };
  const medOf = (xs) => { const v = xs.filter((x) => x >= 0).sort((a, b) => a - b); if (!v.length) return null; const m = v.length >> 1; return Math.round(v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2); };
  const minTxt = (m) => m == null ? "—" : m >= 600 ? `${Math.round(m / 60)} ชม.` : m >= 60 ? `${Math.floor(m / 60)} ชม. ${m % 60} นาที` : `${m} นาที`;
  function setTab(t) {
    TAB = t; ls.set("hub_tab", t);
    document.querySelectorAll(".hb-tabs [data-tab]").forEach((b) => { b.classList.toggle("on", b.dataset.tab === t); b.setAttribute("aria-selected", String(b.dataset.tab === t)); });
    document.querySelectorAll(".hb-now").forEach((e) => { e.hidden = t !== "now"; });
    $("hbDash").hidden = t !== "dash";
    if (t === "dash") loadDash();
  }
  document.querySelectorAll(".hb-tabs [data-tab]").forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });
  document.querySelectorAll(".hb-dr [data-range]").forEach((b) => { b.onclick = () => { RANGE = b.dataset.range; ls.set("hub_range", RANGE); loadDash(); }; });
  async function loadDash(force) {
    const { from, to } = rangeOf(RANGE), key = from + "|" + to;
    document.querySelectorAll(".hb-dr [data-range]").forEach((b) => b.classList.toggle("on", b.dataset.range === RANGE));
    $("hbDrT").textContent = from === to ? thDay(from) : `${thDay(from)} – ${thDay(to)}`;
    if (!force && DASH && key === dashKey && Date.now() - dashAt < 60e3) return drawDash();
    if (key !== dashKey) $("hbDashBody").innerHTML = `<p class="hb-loading">กำลังโหลด…</p>`;
    try {
      const r = await fetch(`/api/hub/dash?from=${from}&to=${to}`, { cache: "no-store" });
      const j = await r.json();
      if (!j || !j.ok) throw new Error((j && j.error) || "โหลดไม่สำเร็จ");
      DASH = j; dashKey = key; dashAt = Date.now();
      drawDash();
    } catch (e) { $("hbDashBody").innerHTML = `<p class="hb-empty">${esc(e.message || "ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi")}</p>`; }
  }
  // แถบในตาราง/อันดับ: ยาวตามค่ามากสุดของชุดนั้น · ตัวเลขอยู่นอกแถบเสมอ (สีตัวอักษรไม่ขึ้นกับสีแถบ)
  const bar = (v, max, cls, zc) => `<span class="hb-bar${cls ? " " + cls : ""}"><i style="${zc ? `background:${zColor(zc)};` : ""}width:${max ? Math.max(v ? 3 : 0, Math.round((v / max) * 100)) : 0}%"></i></span>`;
  function drawDash() {
    if (!DASH || TAB !== "dash") return;
    const ok = (z) => watching(z) && (!MINE || MINE.has(z));
    const S = DASH.stops.filter((r) => ok(r[0])), U = DASH.setups.filter((r) => ok(r[0]));
    const downSum = S.reduce((a, r) => a + Math.max(0, r[5]), 0);
    const kpi = (v, t, sub, cls) => `<div class="hb-kpi${cls ? " " + cls : ""}"><b>${v}</b><span>${t}</span>${sub ? `<small>${sub}</small>` : ""}</div>`;
    const openS = S.filter((r) => r[8]).length, openU = U.filter((r) => r[6]).length;
    let html = `<div class="hb-kpis hb-dk">
      ${kpi(S.length, "Line Stop (ครั้ง)", openS ? `ยังไม่ปิด ${openS}` : "", "")}
      ${kpi(minTxt(downSum), "หยุดรวม", "", "")}
      ${kpi(minTxt(medOf(S.map((r) => r[6]))), "รอช่างรับงาน (ค่ากลาง)", "", "")}
      ${kpi(minTxt(medOf(S.map((r) => r[7]))), "ซ่อม (ค่ากลาง)", "", "")}
      ${kpi(U.length, "ขอ Setup (ครั้ง)", openU ? `ยังไม่เสร็จ ${openU}` : "", "")}
      ${kpi(minTxt(medOf(U.map((r) => r[5]))), "Setup ใช้เวลา (ค่ากลาง)", "", "")}
    </div>`;
    if (!S.length && !U.length) { $("hbDashBody").innerHTML = html + `<p class="hb-empty">ช่วงนี้ยังไม่มี Line Stop / ขอ Setup ในพื้นที่ที่ดูอยู่</p>`; return; }
    // ---- รายพื้นที่ ----
    const zs = [...new Set([...S.map((r) => r[0]), ...U.map((r) => r[0])])].map((z) => {
      const s = S.filter((r) => r[0] === z), u = U.filter((r) => r[0] === z);
      return { z, n: s.length, down: s.reduce((a, r) => a + Math.max(0, r[5]), 0), wait: medOf(s.map((r) => r[6])), rep: medOf(s.map((r) => r[7])), su: u.length, sut: medOf(u.map((r) => r[5])) };
    }).sort((a, b) => b.n - a.n || b.su - a.su);
    const mxN = Math.max(...zs.map((x) => x.n)), mxD = Math.max(...zs.map((x) => x.down)), mxU = Math.max(...zs.map((x) => x.su));
    html += `<section class="hb-card"><h2 class="hb-h">🗺️ รายพื้นที่</h2><div class="hb-tw"><table class="hb-tbl">
      <thead><tr><th>พื้นที่</th><th>Line Stop</th><th>หยุดรวม</th><th>รอช่าง</th><th>ซ่อม</th><th>ขอ Setup</th><th>Setup ใช้เวลา</th></tr></thead><tbody>
      ${zs.map((x) => `<tr><td>${zChip(x.z)}</td>
        <td><span class="hb-num">${x.n}</span>${bar(x.n, mxN, "", x.z)}</td>
        <td><span class="hb-num">${minTxt(x.down)}</span>${bar(x.down, mxD, "", x.z)}</td>
        <td class="hb-num">${minTxt(x.wait)}</td><td class="hb-num">${minTxt(x.rep)}</td>
        <td><span class="hb-num">${x.su}</span>${bar(x.su, mxU, "", x.z)}</td><td class="hb-num">${minTxt(x.sut)}</td></tr>`).join("")}
      </tbody></table></div></section>`;
    // ---- ต่อวัน (Line Stop ซ้อนสีตามพื้นที่ · ครบทุกวันในช่วง วันที่ไม่มี = 0) ----
    // สีพื้นที่ซ้อนในแท่งเดียว + คำอธิบายสีใต้กราฟ (ชื่อ+ไอคอน) · ลำดับชั้นตามลำดับพื้นที่ของหน้าแรก (ไม่เรียงตามจำนวน = สีไม่สลับที่)
    // เกิน 8 พื้นที่ในช่วงนั้น = ที่เหลือรวมเป็น "อื่น ๆ" สีเทา (เกิน 8 สีตาแยกไม่ออกแล้ว)
    if (DASH.days.length > 1) {
      const order = ((D && D.zones) || []).map((z) => z.code);
      const zIn = [...new Set(S.map((r) => r[0]))].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
      const byN = zIn.slice().sort((a, b) => S.filter((r) => r[0] === b).length - S.filter((r) => r[0] === a).length);
      const keep = new Set(byN.slice(0, byN.length > 8 ? 7 : 8));
      const segs = zIn.filter((z) => keep.has(z)).concat(zIn.some((z) => !keep.has(z)) ? ["_other"] : []);
      const segOf = (z) => (keep.has(z) ? z : "_other");
      const segColor = (k) => (k === "_other" ? "#94a3b8" : zColor(k));
      const segName = (k) => (k === "_other" ? "อื่น ๆ" : zName(k));
      const per = DASH.days.map((d) => {
        const rows = S.filter((r) => r[1] === d), c = {};
        rows.forEach((r) => { const k = segOf(r[0]); c[k] = (c[k] || 0) + 1; });
        return { d, n: rows.length, c, u: U.filter((r) => r[1] === d).length };
      });
      const mx = Math.max(1, ...per.map((x) => x.n));
      html += `<section class="hb-card"><h2 class="hb-h">📈 Line Stop ต่อวัน <small>· แตะแท่งดูตัวเลข</small></h2>
        <div class="hb-cols" style="--n:${per.length}">${per.map((x) => `<div class="hb-col" tabindex="0"
          title="${thDay(x.d)} · Line Stop ${x.n} ครั้ง${segs.filter((k) => x.c[k]).map((k) => ` · ${segName(k)} ${x.c[k]}`).join("")} · ขอ Setup ${x.u} ครั้ง">
          <span class="hb-stack" style="height:${Math.round((x.n / mx) * 100)}%">${segs.filter((k) => x.c[k]).map((k) => `<i style="flex:${x.c[k]};background:${segColor(k)}"></i>`).join("")}</span><span class="hb-col-v">${x.n || ""}</span></div>`).join("")}</div>
        <div class="hb-cols-x"><span>${thDay(per[0].d)}</span><span>${thDay(per[per.length - 1].d)}</span></div>
        ${segs.length > 1 ? `<div class="hb-legend">${segs.map((k) => `<span><i style="background:${segColor(k)}"></i>${k === "_other" ? "อื่น ๆ" : `${esc(zoneOf(k).icon || "")} ${esc(zName(k))}`}</span>`).join("")}</div>` : ""}</section>`;
    }
    // ---- อันดับ: เครื่องหยุดบ่อย · ช่าง · ปัญหา ----
    const top = (rows, key, n) => { const m = new Map(); rows.forEach((r) => { const k = key(r); if (!k) return; const o = m.get(k) || { k, r, n: 0, down: 0 }; o.n++; o.down += Math.max(0, r[5]); m.set(k, o); }); return [...m.values()].sort((a, b) => b.n - a.n || b.down - a.down).slice(0, n); };
    const mcs = top(S, (r) => r[0] + "|" + r[2], 10), mxM = mcs.length ? mcs[0].n : 0;
    const techMap = new Map();
    S.forEach((r) => { if (!r[4]) return; const o = techMap.get(r[4]) || { name: r[4], fix: 0, su: 0, w: [] }; o.fix++; o.w.push(r[7]); techMap.set(r[4], o); });
    U.forEach((r) => { if (!r[3]) return; const o = techMap.get(r[3]) || { name: r[3], fix: 0, su: 0, w: [] }; o.su++; techMap.set(r[3], o); });
    const techs = [...techMap.values()].sort((a, b) => (b.fix + b.su) - (a.fix + a.su)).slice(0, 10), mxT = techs.length ? techs[0].fix + techs[0].su : 0;
    const iss = new Map(); S.forEach((r) => String(r[3] || "").split(/\s*[;\n]\s*/).filter(Boolean).forEach((t) => iss.set(t, (iss.get(t) || 0) + 1)));
    const issues = [...iss.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10), mxI = issues.length ? issues[0][1] : 0;
    html += `<div class="hb-tops">
      <section class="hb-card"><h2 class="hb-h">🛑 เครื่องหยุดบ่อย</h2>${mcs.length ? `<ol class="hb-rank">${mcs.map((x) => `<li><span class="t"><b>${esc(x.r[2])}</b> ${zChip(x.r[0])}</span>${bar(x.n, mxM, "", x.r[0])}<span class="v"><b>${x.n}</b> ครั้ง · ${minTxt(x.down)}</span></li>`).join("")}</ol>` : `<p class="hb-empty">—</p>`}</section>
      <section class="hb-card"><h2 class="hb-h">👷 ช่างที่รับงาน</h2>${techs.length ? `<ol class="hb-rank">${techs.map((x) => `<li><span class="t"><b>${esc(x.name)}</b></span>${bar(x.fix + x.su, mxT, "su")}<span class="v">ซ่อม <b>${x.fix}</b> · Setup <b>${x.su}</b>${x.fix ? ` · ซ่อมค่ากลาง ${minTxt(medOf(x.w))}` : ""}</span></li>`).join("")}</ol>` : `<p class="hb-empty">ยังไม่มีช่างรับงานในช่วงนี้</p>`}</section>
      <section class="hb-card"><h2 class="hb-h">⚠️ ปัญหาที่เจอบ่อย</h2>${issues.length ? `<ol class="hb-rank">${issues.map(([t, n]) => `<li><span class="t">${esc(t)}</span>${bar(n, mxI, "dn")}<span class="v"><b>${n}</b> ครั้ง</span></li>`).join("")}</ol>` : `<p class="hb-empty">—</p>`}</section>
    </div>`;
    $("hbDashBody").innerHTML = html;
  }

  async function loadFx() {
    try { const r = await fetch("/api/setup/fixtures", { cache: "no-store" }); const j = await r.json(); if (j && Array.isArray(j.machines)) FX = j; } catch {}
  }
  function tick() {
    document.querySelectorAll("[data-since]").forEach((b) => { b.textContent = dur(Date.now() + skew - new Date(b.dataset.since).getTime()); });
  }

  /* ---------- แจ้งเตือน ---------- */
  let seen = null, alerts = [];
  try { const s = JSON.parse(ss.get("hub_seen") || "null"); if (Array.isArray(s)) seen = new Set(s); } catch {}
  const keysOf = () => [
    ...D.stops.today.filter((x) => x.src === "web").map((x) => ({ k: "L" + x.id, z: x.zone, kind: "stop", x })),
    ...D.stops.open.map((x) => ({ k: "L" + x.id, z: x.zone, kind: "stop", x: { ...x, start: x.at } })),
    ...D.setups.open.filter((x) => x.status === "req").map((x) => ({ k: "S" + x.id, z: x.zone, kind: "setup", x })),
  ];
  function checkNew() {
    const ks = keysOf();
    if (!seen) { seen = new Set(ks.map((e) => e.k)); ss.set("hub_seen", JSON.stringify([...seen])); return; }
    const fresh = [], dup = new Set();
    ks.forEach((e) => { if (!seen.has(e.k) && !dup.has(e.k)) { dup.add(e.k); seen.add(e.k); if (alerting(e.z)) fresh.push(e); } });
    ss.set("hub_seen", JSON.stringify([...seen].slice(-800)));
    if (!fresh.length) return;
    fresh.forEach((e) => alerts.unshift({ ...e, at: Date.now() }));
    alerts = alerts.slice(0, 6);
    drawBell();
    // MONITOR ของพื้นที่ = กระดิ่งขึ้นแค่เลข (28 พ.ย. 2026 หน้างาน: "pop up แจ้งเตือน เอาไว้ 3 zone ALL AREA, Setup, Line stop … เอากระดิ่งมาก็ได้แต่ขึ้นแค่เลขพอ")
    if (!ZS) { beep(); flashTitle(); ring(fresh[0]); }
  }

  /* ---------- กระดิ่ง (27 พ.ย. 2026) ----------
   * หน้างาน: "แจ้งเตือนใน All area เอาไว้เป็นกระดึง" + "รหัส all area ใส่รับงานแล้วไม่ต้อง Login ให้เป็น GUEST
   *   เพื่อที่คนต่อไปที่รับงานจะได้ใส่ของเขา"
   * - เดิมแถบใหญ่ใต้แถบหัว (ค้างจนกดปิด) → ตอนนี้อยู่ในกระดิ่ง: เลขแดง = งานรอช่าง + แจ้งเตือนที่ยังไม่เปิดดู
   *   ของใหม่ = กระดิ่งสั่น + ติ๊ก + ชื่อแท็บกระพริบ + ป้ายเล็กบอกพื้นที่ใต้กระดิ่ง 8 วิ (แตะ = เปิดกระดิ่ง)
   * - Line Stop ที่รอช่าง: รับงานในกระดิ่งได้เลยด้วยเลขพนักงาน — ไม่ล็อกอิน ไม่ส่ง token ไม่จำเลข (จอรวมใช้ร่วมกันหลายคน)
   *   server เปิดเส้นนี้ไว้ใน WRITE_OPEN แล้ว และเช็คว่าเลขนั้นเป็นบัญชีช่างจริง (line_stop.js techAcct)
   * - ขอ Setup ไม่มีรับงานในนี้ (ต้องเลือกเงื่อนไขในหน้า Setup) → ปุ่มเปิดดู */
  let bellOpen = false, acc = null, toastT = 0;
  const waitList = () => !D ? [] : [
    ...D.stops.open.filter((x) => x.state === "wait" && alerting(x.zone)).map((x) => ({ kind: "stop", z: x.zone, x, t: x.at })),
    ...D.setups.open.filter((x) => x.status === "req" && alerting(x.zone)).map((x) => ({ kind: "setup", z: x.zone, x, t: x.at })),
  ].sort((a, b) => String(a.t || "").localeCompare(String(b.t || "")));
  // ใบ Line Stop ที่ยังไม่ปิด (มี day) = เปิดใบนั้นเลย (/linestop?open= · 28 พ.ย. 2026) · ใบอื่น = หน้า Line Stop ของพื้นที่
  const hrefOf = (kind, z, x) => kind === "setup" ? `/setup?zone=${encodeURIComponent(z)}&id=${encodeURIComponent(x.id)}`
    : `/linestop?zone=${encodeURIComponent(z)}` + (x.day && x.id ? `&open=${encodeURIComponent(x.id)}&day=${encodeURIComponent(x.day)}` : "");
  const whatOf = (kind, x) => kind === "setup"
    ? `<b>🔀 ขอ Setup</b> ${esc(x.machineName)}${x.toModel ? ` → <b>${esc(x.toModel)}</b>` : ""}`
    : `<b>🛑 ${esc(x.name || x.lineName || "")}</b>${x.issue ? ` — ${esc(x.issue)}` : ""}`;
  function drawBell() {
    const w = waitList(), wk = new Set(w.map((e) => (e.kind === "setup" ? "S" : "L") + e.x.id));
    const n = w.length + (bellOpen ? 0 : alerts.filter((a) => !a.read && !wk.has(a.k)).length);   // ใบใหม่ที่รอช่างอยู่แล้ว ไม่นับซ้ำ
    const badge = $("hbBellN");
    badge.hidden = !n; badge.textContent = n > 99 ? "99+" : String(n);
    $("hbBell").classList.toggle("has", !!w.length);
    if (!alerts.length) document.title = baseTitle;
    if (bellOpen && !(acc && document.activeElement && document.activeElement.closest("#hbBellPanel"))) drawPanel();
  }
  function drawPanel() {
    const w = waitList();
    const accForm = (x) => `<div class="hb-acc">
        <label class="hb-acc-l" for="hbAccNo">เลขพนักงานช่าง</label>
        <div class="hb-acc-r"><input id="hbAccNo" inputmode="numeric" autocomplete="off" maxlength="10" placeholder="เช่น 003645" value="${esc(acc.no)}" ${acc.busy ? "disabled" : ""} />
          <button type="button" class="hb-acc-ok" data-acc-ok="${esc(x.id)}" ${acc.name && !acc.busy ? "" : "disabled"}>${acc.busy ? "กำลังบันทึก…" : "✔ รับงาน"}</button>
          <button type="button" class="hb-acc-x" data-acc-x title="ยกเลิก" aria-label="ยกเลิก">✕</button></div>
        <div class="hb-acc-who${acc.bad ? " bad" : acc.name ? " ok" : ""}" aria-live="polite">${esc(acc.bad || (acc.name ? "👷 " + acc.name : "ใส่เลขแล้วระบบหาชื่อให้ — ไม่ต้องเข้าสู่ระบบ"))}</div></div>`;
    const waitRow = (e) => {
      const x = e.x, k = (e.kind === "setup" ? "S" : "L") + x.id;
      const btn = e.kind === "stop"
        ? (acc && acc.id === x.id ? "" : `<button type="button" class="hb-acc-go" data-acc="${esc(x.id)}">🔧 รับงาน</button>`)
        : `<a class="hb-go" href="${esc(hrefOf(e.kind, e.z, x))}">เปิดดู</a>`;
      return `<div class="hb-bi wait" style="--zc:${esc(zColor(e.z))}" data-k="${esc(k)}">
        <div class="hb-bi-top">${zChip(e.z)}<span class="hb-bi-t">รอ ${since(e.t, "hb-bi-since")}</span></div>
        <div class="hb-bi-w">${whatOf(e.kind, x)}${x.by || x.requestBy ? ` <small>· ${esc(x.by || x.requestBy)}</small>` : ""}</div>
        ${btn ? `<div class="hb-bi-act">${btn}</div>` : ""}${e.kind === "stop" && acc && acc.id === x.id ? accForm(x) : ""}</div>`;
    };
    const waitKeys = new Set(w.map((e) => (e.kind === "setup" ? "S" : "L") + e.x.id));
    const rec = alerts.filter((a) => !waitKeys.has(a.k));
    $("hbBellPanel").innerHTML = `
      <div class="hb-bp-h"><b>🔔 แจ้งเตือน</b><small>${ZS ? esc(zName(ZM)) : starredAny() ? `พื้นที่ที่ติดดาว (${STARS.size})` : "ทุกพื้นที่"}</small>
        <button type="button" class="hb-bp-x" data-bell-close title="ปิด" aria-label="ปิด">✕</button></div>
      <div class="hb-bp-body">
        <div class="hb-bp-sec">รอช่างรับงาน <b>${w.length}</b></div>
        ${w.length ? w.map(waitRow).join("") : `<p class="hb-empty">ไม่มีงานรอช่าง 👍</p>`}
        ${rec.length ? `<div class="hb-bp-sec">ล่าสุด <button type="button" class="hb-bp-clr" data-bell-clear>ล้าง</button></div>`
          + rec.map((a) => `<a class="hb-bi" style="--zc:${esc(zColor(a.z))}" href="${esc(hrefOf(a.kind, a.z, a.x))}">
              <div class="hb-bi-top">${zChip(a.z)}<span class="hb-bi-t">${hm(a.x.start || a.x.at)}</span></div>
              <div class="hb-bi-w">${a.kind === "setup" ? whatOf("setup", a.x) : `<b>🛑 Line Stop</b> ${esc(a.x.name || a.x.lineName || "")}${a.x.issue ? ` — ${esc(a.x.issue)}` : ""}`}</div></a>`).join("") : ""}
      </div>`;
    const inp = $("hbAccNo");
    if (inp && acc && !acc.busy) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  }
  function openBell(on) {
    bellOpen = on;
    $("hbBellPanel").hidden = !on; $("hbBell").setAttribute("aria-expanded", String(on));
    if (on) { alerts.forEach((a) => { a.read = true; }); $("hbToast").hidden = true; drawPanel(); } else acc = null;
    drawBell();
  }
  function ring(e) {
    const b = $("hbBell"); b.classList.remove("ring"); void b.offsetWidth; b.classList.add("ring");
    if (bellOpen || !e) return;
    const t = $("hbToast");
    t.innerHTML = `${zChip(e.z, true)}<span>${e.kind === "setup" ? "🔀 ขอ Setup ใหม่" : "🛑 Line Stop ใหม่"}</span>`;
    t.style.setProperty("--zc", zColor(e.z)); t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 8000);
  }
  let empSeq = 0, empT = 0;
  function lookupEmp() {
    const no = acc.no.trim(), my = ++empSeq;
    acc.name = ""; acc.bad = "";
    clearTimeout(empT);
    const paint = () => {
      const who = document.querySelector(".hb-acc-who"), ok = document.querySelector("[data-acc-ok]");
      if (who) { who.className = "hb-acc-who" + (acc.bad ? " bad" : acc.name ? " ok" : ""); who.textContent = acc.bad || (acc.name ? "👷 " + acc.name : no ? "กำลังหา…" : "ใส่เลขแล้วระบบหาชื่อให้ — ไม่ต้องเข้าสู่ระบบ"); }
      if (ok) ok.disabled = !acc.name || acc.busy;
    };
    if (no && !/^\d{3,10}$/.test(no)) { acc.bad = "ใส่เป็นตัวเลข"; return paint(); }
    paint();
    if (!no) return;
    empT = setTimeout(async () => {
      try {
        const r = await fetch("/api/linestop/emp?no=" + encodeURIComponent(no), { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (my !== empSeq || !acc) return;
        if (j.name) acc.name = j.name; else acc.bad = "ไม่พบเลขนี้ในระบบ";
      } catch { if (my === empSeq && acc) acc.bad = "ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"; }
      paint();
    }, 250);
  }
  async function doAccept(id) {
    if (!acc || acc.busy || !acc.name) return;
    acc.busy = true; drawPanel();
    let msg = "";
    try {
      // ตั้งใจไม่ส่ง x-auth-token — จอนี้คงเป็นผู้เยี่ยมชม คนต่อไปใส่เลขของตัวเอง
      const r = await fetch(`/api/linestop/entry/${encodeURIComponent(id)}/accept`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ no: acc.no.trim() }) });
      const j = await r.json().catch(() => null);
      if (!j || !j.ok) msg = (j && j.error) || "บันทึกไม่สำเร็จ (" + r.status + ")";
    } catch { msg = "ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"; }
    if (msg) { acc.busy = false; acc.bad = msg; acc.name = ""; drawPanel(); return; }
    const who = acc.name; acc = null;
    load();
    const t = $("hbToast"); t.innerHTML = `<span>✅ รับงานแล้ว — ${esc(who)}</span>`; t.style.setProperty("--zc", "#16a34a"); t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 5000);
  }
  $("hbBell").onclick = (e) => { e.stopPropagation(); openBell(!bellOpen); };
  $("hbToast").onclick = () => openBell(true);
  $("hbBellPanel").addEventListener("click", (e) => {
    e.stopPropagation();
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-bell-close")) return openBell(false);
    if (b.hasAttribute("data-bell-clear")) { alerts = []; drawBell(); return drawPanel(); }
    if (b.dataset.acc) { acc = { id: +b.dataset.acc, no: "", name: "", bad: "", busy: false }; return drawPanel(); }
    if (b.hasAttribute("data-acc-x")) { acc = null; return drawPanel(); }
    if (b.dataset.accOk) return doAccept(+b.dataset.accOk);
  });
  $("hbBellPanel").addEventListener("input", (e) => { if (e.target.id === "hbAccNo" && acc) { acc.no = e.target.value.replace(/\D/g, ""); if (e.target.value !== acc.no) e.target.value = acc.no; lookupEmp(); } });
  $("hbBellPanel").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "hbAccNo" && acc) doAccept(acc.id); });
  document.addEventListener("click", (e) => { if (bellOpen && !e.target.closest(".hb-bell-wrap")) openBell(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && bellOpen) openBell(false); });
  let baseTitle = document.title;
  let flashT = 0;
  function flashTitle() {
    clearInterval(flashT);
    let on = false, n = 0;
    flashT = setInterval(() => {
      if (!alerts.length || ++n > 40) { clearInterval(flashT); document.title = baseTitle; return; }
      on = !on; document.title = on ? `(${alerts.length}) 🔔 ${zName(alerts[0].z)}` : baseTitle;
    }, 1000);
  }

  /* ---------- ?mine=1 = เฉพาะพื้นที่ของบัญชีที่เข้าสู่ระบบ (26 พ.ย. 2026) ----------
   * หน้างาน: "ให้มี ALL AREAS ด้วย ถ้าเปิดก็เจอแค่ ZONE เฉพาะ" — การ์ด ALL AREAS ของฝ่าย ENGINEER ลิงก์มาแบบนี้
   * ผู้ดูแล / ติ๊ก "ทุกพื้นที่" = เห็นทุกพื้นที่ · ไม่ได้เข้าสู่ระบบ = ทุกพื้นที่เหมือนเดิม (หน้านี้ดูอย่างเดียว)
   * กรองทุกส่วน: ดาว · การ์ด · KPI · รายการวันนี้ · แจ้งเตือน · คนกำลังทำงาน */
  let MINE = null, mineReady = !!ZS || !/[?&]mine=1\b/.test(location.search);
  async function loadMine() {
    try {
      const t = sessionStorage.getItem("dcm_token") || "";
      if (!t) return;
      const r = await fetch("/api/auth/me", { headers: { "x-auth-token": t }, cache: "no-store" });
      if (!r.ok) return;
      const u = (await r.json()).user;
      if (u && !u.allZones && !(u.role === "guest" && !u.dept)) MINE = new Set(u.zones || []);
    } catch {} finally { mineReady = true; }
  }
  function scopeMine(j) {
    if (!MINE) return j;
    const ok = (z) => MINE.has(z);
    const f = (a) => (Array.isArray(a) ? a.filter((x) => ok(x.zone)) : a);
    j.zones = (j.zones || []).filter((z) => ok(z.code));
    j.stops = { ...j.stops, open: f(j.stops.open), today: f(j.stops.today) };
    const tech = {}; Object.entries((j.setups && j.setups.tech) || {}).forEach(([k, v]) => { if (ok(k)) tech[k] = v; });
    j.setups = { ...j.setups, open: f(j.setups.open), today: f(j.setups.today), tech };
    j.people = (j.people || []).filter((p) => !p.zone || ok(p.zone));
    return j;
  }

  /* ---------- โหลด ---------- */
  let loading = false, again = false;
  async function load() {
    if (loading) { again = true; return; }
    loading = true;
    try {
      if (!mineReady) await loadMine();
      const fxP = ZS ? loadFx() : null;
      const r = await fetch("/api/hub", { cache: "no-store" });
      const j = await r.json();
      if (!j || !j.ok) throw new Error((j && j.error) || "โหลดไม่สำเร็จ");
      await fxP;
      D = scopeMine(j); skew = new Date(j.now).getTime() - Date.now();
      draw(); checkNew(); drawBell();
    } catch (e) {
      if (!D) $("hbZones").innerHTML = `<p class="hb-empty">${esc(e.message || "ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi")}</p>`;
    } finally {
      loading = false;
      if (again) { again = false; setTimeout(load, 300); }
    }
  }
  setTab(TAB);
  load();
  setInterval(load, 20e3);
  setInterval(() => { if (TAB === "dash" && !document.hidden) loadDash(true); }, 120e3);   // Dashboard ถามใหม่ทุก 2 นาที
  setInterval(tick, 1000);
  if (typeof liveSync === "function") liveSync({ page: "hub", busy: () => false, onUpdate: load, on: { monitor: () => load() } });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
})();
