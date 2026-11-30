/* รถส่งของในหน้า Line Stop (AUTOMATION) — 25 พ.ย. 2026
 * หน้างาน: "ในเว็ปแสดงตำแหน่งรถได้ไหมว่าไปไหนแล้ว ให้ PRODUCTION กดเรียกรถจากในเว็ปได้ไหม ไว้ในหน้าไลน์ Stop Automation"
 * - แถบเล็กบนสุดของรายการ: รถอยู่ไหน / กำลังไปไหน · แบต · คิว · ปุ่ม "📣 เรียกรถ" → หน้าต่างแผนที่ย่อ + ปุ่มเรียกทีละจุด
 * - อ่าน GET /api/robot ตัวเดียวกับหน้า /robot · อัปเดตตามสัญญาณ SSE "robot" ที่ linestop.js ส่งต่อมา (lsRobotPing) — ไม่เปิดสายที่สอง
 * - เรียก / ยกเลิกคิว / ปล่อยรถ = Production ที่อนุมัติแล้วกดได้ (canSummon ใน robot.js) · บังคับรถ/แก้แผนที่ยังอยู่หน้า /robot
 * ดู docs/robot.md หัวข้อ "เรียกรถจากหน้า Line Stop" */
(function () {
  const ZONES = ["AUTOMATION"];
  const zone = new URLSearchParams(location.search).get("zone") || "AUTOMATION";
  if (!ZONES.includes(zone)) return;

  const SVGNS = "http://www.w3.org/2000/svg";
  const q = (id) => document.getElementById(id);
  const h = (s) => (s == null ? "" : String(s)).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const tok = () => { try { return (typeof authToken === "string" && authToken) || sessionStorage.getItem("dcm_token") || ""; } catch { return ""; } };
  let D = null, gotAt = 0, busy = false, loadT = 0, tickT = 0;

  async function call(url, method, body) {
    const opt = { method: method || "GET", headers: { "x-auth-token": tok() } };
    if (body) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
    let r, j;
    try { r = await fetch(url, opt); } catch { throw new Error("ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"); }
    try { j = await r.json(); } catch { throw new Error(`เซิร์ฟเวอร์ตอบกลับผิดรูปแบบ (รหัส ${r.status})`); }
    if (!r.ok) {
      if (r.status === 401 && typeof openLogin === "function") openLogin(j.error);
      throw new Error(j.error || `ทำไม่สำเร็จ (รหัส ${r.status})`);
    }
    return j;
  }
  const say = (m) => { if (typeof toast === "function") toast(m); };

  /* ---------- ข้อความสถานะ ---------- */
  const nodeOf = (id) => (D && D.map.nodes.find((n) => n.id === id)) || null;
  const nameOf = (id) => { const n = nodeOf(id); return n ? n.name || "จุดไม่มีชื่อ" : ""; };
  function stateText() {
    const r = D.robot;
    if (!r.online) return { cls: "off", t: "รถขาดการติดต่อ", s: "เปิดรถ / เช็ค WiFi ของรถ" };
    const where = r.pos && r.pos.node ? nameOf(r.pos.node) : "";
    let cls = "on", t;
    if (["L", "E", "W"].includes(r.st)) { cls = "bad"; t = r.stLabel; }
    else if (r.st === "O") { cls = "warn"; t = r.pir === 1 ? "มีคนขวางหน้ารถ — รอคนหลบแล้วไปต่อเอง" : "มีของขวางหน้ารถ — รอทางโล่งแล้วไปต่อเอง"; }
    else if (r.paused) { cls = "warn"; t = "หยุดชั่วคราว"; }
    else if (r.phase === "moving" && r.job) t = r.job.kind === "home" ? "กำลังกลับจุดเริ่มต้น" : `กำลังไป: ${r.job.name}`;
    else if (r.phase === "arrived") t = `ถึงแล้ว: ${where || r.job && r.job.name || ""} — รอรับของ`;
    else if (r.phase === "home") t = "จอดที่จุดเริ่มต้น — ว่าง";
    else t = where ? `จอดอยู่ที่: ${where}` : "จอดอยู่ — ยังไม่รู้ตำแหน่ง";
    const s = [];
    if (r.phase === "moving" && where && r.job && where !== r.job.name) s.push(`ผ่าน: ${where}`);
    if (r.job && r.job.by && r.job.kind === "call") s.push(`เรียกโดย: ${r.job.by}`);
    if (r.battPct != null) s.push(`🔋 ${r.battPct}%${r.battLow ? " แบตต่ำ" : ""}`);
    s.push(`คิว ${D.calls.length}`);
    return { cls, t, s: s.join(" · ") };
  }

  /* ---------- แถบบนรายการ ---------- */
  function strip() {
    let el = q("lsRb");
    if (!el) {
      const anchor = q("lsStatus");
      if (!anchor) return;
      el = document.createElement("div");
      el.id = "lsRb"; el.className = "ls-rb";
      anchor.parentNode.insertBefore(el, anchor);
      el.addEventListener("click", (e) => { if (e.target.closest("button")) open(); });
    }
    const st = stateText();
    el.className = `ls-rb st-${st.cls}`;
    el.innerHTML = `<span class="ls-rb-ic">🤖</span>
      <div class="ls-rb-t"><span class="ls-rb-h">รถส่งของ <i class="ls-rb-dot"></i> <b>${h(st.t)}</b></span><small>${h(st.s)}</small></div>
      <button type="button" class="btn-primary ls-rb-go">📣 เรียกรถ / ดูแผนที่</button>`;
  }

  /* ---------- หน้าต่าง: แผนที่ย่อ + ปุ่มเรียก ---------- */
  function modal() {
    let m = q("lrModal");
    if (m) return m;
    m = document.createElement("div");
    m.id = "lrModal"; m.className = "modal hidden";
    m.innerHTML = `<div class="modal-card ls-rb-card">
      <div class="modal-head"><div><h3>🤖 รถส่งของ</h3><div class="ls-sub" id="lrSub"></div></div>
        <button class="modal-x" type="button" id="lrX">✕</button></div>
      <div class="modal-body" id="lrBody"></div></div>`;
    document.body.appendChild(m);
    m.addEventListener("click", onClick);
    q("lrX").onclick = close;
    m.addEventListener("mousedown", (e) => { if (e.target === m) close(); });
    return m;
  }
  const isOpen = () => { const m = q("lrModal"); return !!m && !m.classList.contains("hidden"); };
  function open() { modal().classList.remove("hidden"); draw(); load(); }
  function close() { const m = q("lrModal"); if (m) m.classList.add("hidden"); }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen()) close(); });

  function draw() {
    if (!D) return;
    strip();
    if (!isOpen()) return;
    const r = D.robot, me = D.me || {}, st = stateText();
    q("lrSub").textContent = st.s;
    const sts = D.map.nodes.filter((n) => n.station).sort((a, b) => (b.home ? 1 : 0) - (a.home ? 1 : 0) || (a.hmi || 99) - (b.hmi || 99));
    const qIdx = (id) => D.calls.findIndex((c) => c.node === id);
    const here = r.pos && r.pos.node;
    const warns = (r.battLow ? `<div class="ls-rb-warn">🔋 แบตเหลือ ${r.battPct}% — ส่งงานที่ทำอยู่เสร็จแล้วกลับจุดเริ่มต้น · คิวเรียกรอจนชาร์จ</div>` : "")
      + (r.online && r.msg ? `<div class="ls-rb-warn bad">⚠️ ${h(r.msg)}</div>` : "");
    const release = me.canSummon && r.online && r.phase === "arrived"
      ? `<button type="button" class="btn-primary ls-rb-rel" data-act="release">✓ รับของแล้ว — ปล่อยรถ <small>ไปคิวถัดไป / กลับจุดเริ่มต้น</small></button>` : "";
    const rows = sts.length ? sts.map((n) => {
      const i = qIdx(n.id), c = D.calls[i];
      const tag = (here === n.id ? `<span class="ls-rb-here">🤖 รถอยู่ที่นี่</span>` : "")
        + (c ? `<span class="ls-rb-q">คิวที่ ${i + 1} · ${h(c.by || "")} ${new Date(c.at).toTimeString().slice(0, 5)}</span>` : "");
      const btn = !me.canSummon || n.home || (here === n.id && r.phase !== "moving") ? ""   // รถจอดอยู่ตรงนี้แล้ว ไม่ต้องเรียก
        : c ? `<button type="button" class="btn-ghost ls-rb-x" data-uncall="${h(c.id)}">✕ ยกเลิกคิว</button>`
        : `<button type="button" class="btn-primary ls-rb-call" data-call="${h(n.id)}">📣 เรียกมาที่นี่</button>`;
      return `<li><span class="ls-rb-no">${n.home ? "⌂" : h(n.hmi || "–")}</span><span class="ls-rb-nm"><b>${h(n.name || "จุดไม่มีชื่อ")}</b>${tag}</span>${btn}</li>`;
    }).join("") : `<li class="ls-rb-none">ยังไม่มีจุดรับ-ส่งในแผนที่ — ให้ผู้ดูแลวาดแผนที่ที่หน้า /robot ก่อน</li>`;
    const login = me.canSummon ? "" : `<div class="ls-rb-login">เข้าสู่ระบบด้วยบัญชีพนักงาน หรือบัญชี Production ที่อนุมัติแล้ว เพื่อเรียกรถ
      ${typeof openLogin === "function" ? `<button type="button" class="btn-ghost" data-act="login">🔑 เข้าสู่ระบบ</button>` : ""}</div>`;
    q("lrBody").innerHTML = `<div class="ls-rb-now st-${st.cls}"><i class="ls-rb-dot"></i><b>${h(st.t)}</b></div>${warns}${release}
      ${D.map.nodes.length ? `<div class="ls-rb-map"><svg id="lrSvg" preserveAspectRatio="xMidYMid meet"></svg></div>` : ""}
      ${login}<ul class="ls-rb-list">${rows}</ul>
      <a class="ls-rb-full" href="/robot">🗺️ เปิดหน้ารถหุ่นยนต์เต็ม</a>`;
    drawMap();
  }

  function carXY() {
    const r = D.robot, at = nodeOf((r.pos || {}).node);
    if (!at) return null;
    if (r.phase !== "moving" || !r.plan) return { x: at.x, y: at.y, ang: null };
    const p = r.plan.path, i = p.indexOf(at.id);
    const nx = i >= 0 && i < p.length - 1 ? nodeOf(p[i + 1]) : null;
    if (!nx) return { x: at.x, y: at.y, ang: null };
    const len = Math.hypot(nx.x - at.x, nx.y - at.y) || 1;
    const t = r.paused || r.st !== "M" ? r.legMs / 1000 : (r.legMs + Date.now() - gotAt) / 1000;
    const f = Math.min(0.95, (t * (D.speed || 0.3)) / len);
    return { x: at.x + (nx.x - at.x) * f, y: at.y + (nx.y - at.y) * f, ang: Math.atan2(nx.y - at.y, nx.x - at.x) * 180 / Math.PI };
  }
  const mk = (tag, a, parent) => { const e = document.createElementNS(SVGNS, tag); for (const k in a) e.setAttribute(k, a[k]); parent.appendChild(e); return e; };
  function drawMap() {
    const svg = q("lrSvg");
    if (!svg) return;
    const m = D.map, nodes = m.nodes;
    // กรอบตามจุดที่มีจริง (ไม่ใช่ทั้งพื้นที่) — แผนที่ย่อจะได้ไม่เหลือที่ว่าง
    const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const span = Math.max(x1 - x0, y1 - y0, 2);
    const fs = Math.max(0.35, span / 22), pad = fs * 2.6;
    const vw = x1 - x0 + pad * 2, vh = y1 - y0 + pad * 2;
    svg.setAttribute("viewBox", `${x0 - pad} ${y0 - pad} ${vw} ${vh}`);
    svg.parentElement.style.aspectRatio = `${vw} / ${Math.max(vh, vw * 0.35)}`;
    svg.innerHTML = "";
    const route = D.robot.plan && D.robot.phase === "moving" ? D.robot.plan.path : [];
    const onRoute = (a, b) => route.some((id, i) => i < route.length - 1 && ((id === a && route[i + 1] === b) || (id === b && route[i + 1] === a)));
    for (const e of m.edges) {
      const a = nodeOf(e.a), b = nodeOf(e.b);
      if (!a || !b) continue;
      mk("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "lr-edge" + (onRoute(e.a, e.b) ? " route" : ""), "stroke-width": fs * 0.3 }, svg);
    }
    const called = new Set(D.calls.map((c) => c.node));
    for (const n of nodes) {
      const kind = n.home ? "home" : n.station ? "st" : "pt";
      const r = (kind === "pt" ? 0.4 : 0.8) * fs;
      const g = mk("g", { class: `lr-node ${kind}${called.has(n.id) ? " called" : ""}`, transform: `translate(${n.x} ${n.y})` }, svg);
      if (called.has(n.id)) mk("circle", { r: r * 1.9, class: "lr-ring", "stroke-width": fs * 0.15 }, g);
      if (kind === "pt") mk("circle", { r, "stroke-width": fs * 0.12 }, g);
      else mk("rect", { x: -r, y: -r, width: r * 2, height: r * 2, rx: r * 0.35, "stroke-width": fs * 0.12 }, g);
      if (kind !== "pt") mk("text", { y: r * 0.36, class: "lr-hmi", "font-size": fs }, g).textContent = n.home ? "⌂" : n.hmi || "";
      if (n.name && kind !== "pt") mk("text", { y: r + fs * 1.05, class: "lr-label", "font-size": fs }, g).textContent = n.name;
    }
    const p = carXY();
    if (p) {
      const s = fs * 1.15;
      const g = mk("g", { class: `lr-car${D.robot.online ? "" : " off"}`, transform: `translate(${p.x} ${p.y})${p.ang == null ? "" : ` rotate(${p.ang})`}` }, svg);
      mk("rect", { x: -s, y: -s * 0.75, width: s * 2, height: s * 1.5, rx: s * 0.35, "stroke-width": fs * 0.12 }, g);
      if (p.ang != null) mk("path", { d: `M ${s * 0.95} 0 L ${s * 0.2} ${s * 0.5} L ${s * 0.2} ${-s * 0.5} Z`, class: "lr-nose" }, g);
      else mk("text", { y: s * 0.35, "font-size": s * 1.1, class: "lr-ico" }, g).textContent = "🤖";
    }
  }

  async function onClick(e) {
    const b = e.target.closest("button");
    if (!b || busy) return;
    const d = b.dataset;
    if (d.act === "login") { close(); openLogin(); return; }
    let url, method = "POST", body = null, ok;
    if (d.call) { url = "/api/robot/call"; body = { node: d.call }; ok = `เรียกรถแล้ว: ${nameOf(d.call)} — เข้าคิว`; }
    else if (d.uncall) { url = "/api/robot/call/" + encodeURIComponent(d.uncall); method = "DELETE"; ok = "ยกเลิกคิวแล้ว"; }
    else if (d.act === "release") { url = "/api/robot/release"; body = {}; ok = "ปล่อยรถแล้ว"; }
    else return;
    busy = true;
    const txt = b.innerHTML;
    b.disabled = true; b.textContent = "กำลังส่ง…";
    try { await call(url, method, body); say(ok); await load(); }
    catch (err) { say(err.message); b.disabled = false; b.innerHTML = txt; }
    finally { busy = false; }
  }

  async function load() {
    try { D = await call("/api/robot"); gotAt = Date.now(); draw(); }
    catch { /* เงียบ — แถบรถเป็นของเสริม ไม่ให้กวนหน้า Line Stop */ }
  }
  // สัญญาณ "robot" จาก SSE ของ linestop.js — รวบหลายครั้งเป็นครั้งเดียว
  window.lsRobotPing = () => { clearTimeout(loadT); loadT = setTimeout(load, 400); };
  // รถกำลังวิ่ง + เปิดแผนที่อยู่ = ขยับรถบนแผนที่ทุกวิ (ประมาณจากเวลา × ความเร็ว เหมือนหน้า /robot)
  tickT = setInterval(() => { if (D && isOpen() && !document.hidden && D.robot.phase === "moving") drawMap(); }, 1000);
  setInterval(() => { if (!document.hidden) load(); }, 30000);   // กันสาย SSE หลุดเงียบ ๆ
  load();
})();
