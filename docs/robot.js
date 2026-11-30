/* ===== รถหุ่นยนต์ส่งของ (20 พ.ย. 2026) — server = robot.js ที่ราก · docs/robot.md =====
 * ดู: ทุกคน (ไม่ต้องล็อกอิน) · เรียก/ส่ง/ปล่อยรถ: บัญชีพนักงาน (member ขึ้นไป) · แก้แผนที่: ผู้ดูแลระบบ
 * แผนที่หน่วยเป็นเมตร (SVG viewBox = ขนาดพื้นที่จริง) — วาดให้ใกล้ของจริง ทางเลี้ยงซ้าย/ขวาคิดจากรูปนี้
 * ตำแหน่งรถระหว่างจุด = ประมาณจากเวลาที่ออกจากจุดล่าสุด × ความเร็วที่ตั้งไว้ (ถึงแท็กถัดไปเมื่อไรก็ตรงอีกที)
 * SSE type "robot" = ไปถามใหม่ · ถามซ้ำเองทุก 3 วิด้วย (สถานะออนไลน์/ตำแหน่ง) */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const tok = () => { try { return sessionStorage.getItem("dcm_token") || ""; } catch { return ""; } };
const SVGNS = "http://www.w3.org/2000/svg";
const ACT = { S: "ตรงไป", L: "ชิดซ้าย", R: "ชิดขวา", U: "กลับหัว", X: "หยุด", C: "วิ่งต่อ" };

let D = null, gotAt = 0, EDIT = null, MODE = "move", SEL = null, LINK = null, DRAG = null, busy = false;

async function api(url, opt = {}) {
  let r;
  try {
    r = await fetch(url, { ...opt, headers: { "Content-Type": "application/json", "x-auth-token": tok(), ...(opt.headers || {}) } });
  } catch { throw new Error("ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"); }
  let j;
  try { j = await r.json(); } catch { throw new Error(`เซิร์ฟเวอร์ตอบผิดรูปแบบ (${r.status})`); }
  if (!r.ok || (j && j.error)) throw new Error((j && j.error) || `ผิดพลาด (${r.status})`);
  return j;
}
const post = (url, body, method = "POST") => api(url, { method, body: JSON.stringify(body || {}) });

let msgT = 0;
function say(text, bad) {
  const el = $("rbHint");
  el.className = "rb-hint" + (bad ? " bad" : " ok");
  el.textContent = text;
  clearTimeout(msgT);
  msgT = setTimeout(() => { el.className = "rb-hint"; drawHint(); }, 6000);
}

async function load() {
  try {
    const j = await api("/api/robot");
    const oldTag = D && D.robot.lastTagAt;
    D = j; gotAt = Date.now();
    // กำลังพิมพ์/เลือกในแผงข้าง = ห้ามวาดแผงทับ (ถามใหม่ทุก 3 วิ)
    const typing = document.activeElement && $("rbSide").contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName);
    drawJog(); drawSet(); if (window.rbBlkSync) rbBlkSync();
    if (!EDIT) { drawStatus(); drawMap(); if (!typing) drawSide(); drawHint(); $("rbEditBtn").hidden = !(D.me && D.me.admin); $("rbTools").hidden = true; }
    else if (!typing && oldTag !== D.robot.lastTagAt && D.robot.lastTag) drawSide();
  } catch (e) {
    $("rbStatus").innerHTML = `<div class="ob-err">โหลดข้อมูลไม่ได้: ${esc(e.message)}</div>`;
  }
}

/* ใช้แผนที่ฉบับแก้ (ตอนแก้) หรือฉบับจริง */
const MAP = () => (EDIT ? EDIT.map : D.map);
const node = (id) => MAP().nodes.find((n) => n.id === id);

/* ---------- วาดแผนที่ ---------- */
function el(tag, attrs, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

function robotXY() {
  const r = D.robot, m = D.map;
  const at = m.nodes.find((n) => n.id === (r.pos || {}).node);
  if (!at) return null;
  if (r.phase !== "moving" || !r.plan) return { x: at.x, y: at.y, ang: null };
  const p = r.plan.path, i = p.indexOf(at.id);
  const nx = i >= 0 && i < p.length - 1 ? m.nodes.find((n) => n.id === p[i + 1]) : null;
  if (!nx) return { x: at.x, y: at.y, ang: null };
  const len = Math.hypot(nx.x - at.x, nx.y - at.y) || 1;
  const t = r.paused || r.st !== "M" ? (r.legMs / 1000) : (r.legMs + Date.now() - gotAt) / 1000;
  const f = Math.min(0.95, (t * (D.speed || 0.3)) / len);
  return { x: at.x + (nx.x - at.x) * f, y: at.y + (nx.y - at.y) * f, ang: Math.atan2(nx.y - at.y, nx.x - at.x) * 180 / Math.PI };
}

function drawMap() {
  const svg = $("rbSvg"), m = MAP();
  svg.innerHTML = "";
  const g = el("g", { class: "rb-grid" }, svg);
  el("rect", { x: 0, y: 0, width: m.w, height: m.h, class: "rb-floor" }, g);
  const step = m.w > 80 || m.h > 80 ? 5 : 1;
  for (let x = step; x < m.w; x += step) el("line", { x1: x, y1: 0, x2: x, y2: m.h, class: x % 5 ? "" : "maj" }, g);
  for (let y = step; y < m.h; y += step) el("line", { x1: 0, y1: y, x2: m.w, y2: y, class: y % 5 ? "" : "maj" }, g);
  // ขนาดตัวอักษร (เมตร) — ไม่เล็กกว่า ~11px บนจอจริง (มือถือแผนที่หดจนอ่านไม่ออก)
  const pxPerM = (svg.clientWidth || 600) / (m.w + 1.2);
  const fs = Math.max(0.35, Math.min(m.w, m.h) / 32, 11 / pxPerM);
  const pad = Math.max(0.6, fs * 2.4);   // ชื่อจุดที่ขอบแผนที่ไม่โดนตัด
  svg.setAttribute("viewBox", `${-pad} ${-pad} ${m.w + pad * 2} ${m.h + pad * 2}`);
  svg.parentElement.style.aspectRatio = `${m.w + pad * 2} / ${m.h + pad * 2}`;
  svg.style.setProperty("--fs", fs);

  // เส้นทางที่รถกำลังไป
  const route = !EDIT && D.robot.plan ? D.robot.plan.path : [];
  const onRoute = (a, b) => { for (let i = 0; i < route.length - 1; i++) if ((route[i] === a && route[i + 1] === b)) return true; return false; };
  const eg = el("g", {}, svg);
  m.edges.forEach((e, i) => {
    const a = node(e.a), b = node(e.b);
    if (!a || !b) return;
    const sel = SEL && SEL.edge === i;
    const ln = el("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "rb-edge" + (onRoute(e.a, e.b) || onRoute(e.b, e.a) ? " route" : "") + (sel ? " sel" : ""), "data-e": i }, eg);
    ln.style.strokeWidth = fs * 0.32;
    if (e.oneway) {
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, an = Math.atan2(b.y - a.y, b.x - a.x), s = fs * 0.7;
      el("path", { d: `M ${s} 0 L ${-s * 0.7} ${s * 0.7} L ${-s * 0.7} ${-s * 0.7} Z`, class: "rb-arrow", transform: `translate(${mx} ${my}) rotate(${an * 180 / Math.PI})` }, eg);
    }
    // เส้นหนาโปร่งใสไว้กดง่าย
    const hit = el("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "rb-ehit", "data-e": i }, eg);
    hit.style.strokeWidth = fs * 1.6;
  });

  const ng = el("g", {}, svg);
  const calls = new Set((D.calls || []).map((c) => c.node));
  for (const n of m.nodes) {
    const kind = n.home ? "home" : n.station ? "st" : "pt";
    const r = (kind === "pt" ? 0.45 : 0.8) * fs;
    const gg = el("g", { class: `rb-node ${kind}${n.tag || n.mark ? " has-tag" : ""}${SEL && SEL.node === n.id ? " sel" : ""}${LINK === n.id ? " link" : ""}${calls.has(n.id) ? " called" : ""}`, "data-n": n.id, transform: `translate(${n.x} ${n.y})` }, ng);
    if (calls.has(n.id)) { const c = el("circle", { r: r * 1.9, class: "rb-callring" }, gg); c.style.strokeWidth = fs * 0.15; }
    const c = kind === "pt" ? el("circle", { r }, gg) : el("rect", { x: -r, y: -r, width: r * 2, height: r * 2, rx: r * 0.35 }, gg);
    c.style.strokeWidth = fs * 0.12;
    if (n.tag || n.mark) { const t = el("circle", { r: r * 0.35, class: "rb-tagdot", cx: r * 0.75, cy: -r * 0.75 }, gg); t.style.strokeWidth = fs * 0.06; }
    if (kind !== "pt") { const h = el("text", { y: r * 0.36, class: "rb-hmi", "font-size": fs }, gg); h.textContent = n.home ? "⌂" : n.hmi || ""; }
    if (n.name) { const t = el("text", { y: r + fs * 1.05, class: "rb-label", "font-size": fs }, gg); t.textContent = n.name; }
  }

  if (EDIT && GHOST) {   // รถบนแผนที่ตอนแก้ (ประมาณจากที่สั่งขยับ) · หมุนตามเข็ม = องศาติดลบ เพราะแกน y ชี้ลง
    const s = fs * 1.15;
    const rg = el("g", { class: "rb-ghost", transform: `translate(${GHOST.x} ${GHOST.y}) rotate(${-GHOST.h})` }, svg);
    el("rect", { x: -s, y: -s * 0.75, width: s * 2, height: s * 1.5, rx: s * 0.35 }, rg).style.strokeWidth = fs * 0.14;
    el("path", { d: `M ${s * 0.95} 0 L ${s * 0.2} ${s * 0.5} L ${s * 0.2} ${-s * 0.5} Z` }, rg);
  }
  if (!EDIT) {
    const p = robotXY();
    if (p) {
      const s = fs * 1.15;
      const rg = el("g", { class: `rb-car st-${D.robot.online ? D.robot.st || "I" : "off"}`, transform: `translate(${p.x} ${p.y})${p.ang == null ? "" : ` rotate(${p.ang})`}` }, svg);
      el("rect", { x: -s, y: -s * 0.75, width: s * 2, height: s * 1.5, rx: s * 0.35 }, rg).style.strokeWidth = fs * 0.12;
      if (p.ang != null) el("path", { d: `M ${s * 0.95} 0 L ${s * 0.2} ${s * 0.5} L ${s * 0.2} ${-s * 0.5} Z`, class: "rb-carnose" }, rg);
      const t = el("text", { y: s * 0.35, class: "rb-carico", "font-size": s * 1.1 }, rg);
      t.textContent = p.ang == null ? "🤖" : "";
    }
  }
}

/* ---------- แผงข้าง ---------- */
function drawStatus() {
  const r = D.robot, st = [];
  if (EDIT) { $("rbStatus").innerHTML = `<span class="ob-pill warn">✏️ กำลังแก้แผนที่ — ยังไม่บันทึก</span>`; return; }
  st.push(r.online ? `<span class="ob-pill"><i class="rb-dot on"></i>รถออนไลน์</span>` : `<span class="ob-pill warn"><i class="rb-dot"></i>รถขาดการติดต่อ${r.seenAgo != null ? ` (${r.seenAgo} วิ)` : ""}</span>`);
  if (r.battPct != null) st.push(`<span class="${r.battLow ? "rb-low" : ""}">🔋 <b>${r.battPct}%</b> <small>${r.batt.toFixed(1)} V</small></span>`);
  else if (r.batt > 5) st.push(`<span>แบต <b>${r.batt.toFixed(1)} V</b></span>`);
  const bump = bumpText(r);
  if (bump) st.push(`<span class="${r.st === "O" ? "rb-low" : ""}">🛡️ ${bump}</span>`);
  if (r.online && r.pir === 1) st.push(`<span class="rb-low">🙋 มีคนใกล้รถ</span>`);
  if (r.rssi != null && r.online) st.push(`<span>📶 <b>${r.rssi} dBm</b></span>`);
  st.push(`<span>คิวเรียก <b>${D.calls.length}</b></span>`);
  $("rbStatus").innerHTML = st.join("");
}

/* ระยะของข้างหน้า (กันชน HC-SR04) เป็นข้อความสั้น · null = ไม่ต้องโชว์ (รถออฟไลน์) */
function bumpText(r) {
  if (!r.online) return null;
  if (!D.bump || !D.bump.stopCm) return "กันชนปิดอยู่";
  if (r.cm == null || r.cm < 0) return /^robot-1$/.test(r.fw || "") ? "บอร์ดยังไม่มีกันชน (ลงโปรแกรมใหม่)" : "เซนเซอร์ระยะไม่ตอบ";
  if (r.cm >= 400) return "ข้างหน้าโล่ง";
  return `ข้างหน้า <b>${r.cm >= 100 ? (r.cm / 100).toFixed(1) + " ม." : r.cm + " ซม."}</b>`;
}
/* เซนเซอร์เส้น 8 ช่อง เป็นจุด (ซ้าย → ขวา มองจากหลังรถ) — ไว้ดูตอนตั้งรถ */
function lineDots(s) { return s ? `<span class="rb-ldots" title="ซ้าย → ขวา">${[...s].map((c) => `<i class="${c === "1" ? "on" : ""}"></i>`).join("")}</span>` : ""; }

function nodeName(id) { const n = D.map.nodes.find((x) => x.id === id); return n ? n.name || "จุดไม่มีชื่อ" : "?"; }

function drawSide() {
  const side = $("rbSide");
  if (EDIT) { side.innerHTML = editPanel(); bindEditPanel(); return; }
  const r = D.robot, me = D.me;
  const bad = r.online && ["L", "E", "W"].includes(r.st);
  let state = r.online ? (r.paused ? "หยุดชั่วคราว" : r.phaseLabel) : "ขาดการติดต่อ";
  const where = r.pos && r.pos.node ? nodeName(r.pos.node) : "ยังไม่รู้ — แตะจุดที่รถจอดบนแผนที่ แล้วกด \"รถอยู่ตรงนี้\"";
  const job = r.job ? `<div class="rb-kv"><span>กำลังไป</span><b>${esc(r.job.name)}</b><small>${esc({ goto: "สั่งไป", call: "มีคนเรียก", home: "กลับจุดเริ่มต้น" }[r.job.kind] || "")}${r.job.by ? " · " + esc(r.job.by) : ""}</small></div>` : "";
  const warn = (bad ? `<div class="rb-warn">⚠️ ${esc(r.stLabel)}</div>` : "")
    + (r.online && r.st === "O" ? `<div class="rb-warn amber">🛡️ ${r.pir === 1 ? "มีคนขวางหน้ารถ — รอคนหลบแล้วไปต่อเอง" : esc(r.stLabel)}${r.cm > 0 ? ` (${r.cm} ซม.)` : ""}${r.oMs > 30000 && r.pir !== 1 ? "<br>ขวางนานแล้ว — น่าจะเป็นของวางขวางทาง ต้องมีคนไปยกออก" : ""}</div>` : "")
    + (r.online && r.job && r.st === "I" && r.pir === 1 && D.bump.pir ? `<div class="rb-warn amber">🙋 มีคนขยับอยู่ใกล้รถ — รอคนถอยห่าง 3 วิแล้วออกตัวเอง</div>` : "")
    + (r.battLow ? `<div class="rb-warn amber">🔋 แบตเหลือ ${r.battPct}% — ส่งงานที่ทำอยู่เสร็จแล้วกลับจุดเริ่มต้น · คิวเรียกรอจนชาร์จ</div>` : "")
    + (r.msg ? `<div class="rb-warn">⚠️ ${esc(r.msg)}</div>` : "")
    + (r.prog ? `<div class="rb-prog">🧩 โปรแกรม <b>${esc(r.prog.name)}</b> · ${esc(r.prog.step || "…")}${me.canCall ? ` <button type="button" class="ob-btn rb-danger" data-act="progstop">■ หยุดโปรแกรม</button>` : ""}</div>`
      : r.progLast && Date.now() - r.progLast.at < 120000 ? `<div class="rb-prog done">🧩 ${esc(r.progLast.name)} — ${esc(r.progLast.msg)}</div>` : "");
  const can = me.canCall;
  const btns = can ? `<div class="rb-btns">
      <button type="button" class="ob-btn ob-primary" data-act="release" ${r.phase === "moving" && !r.paused ? "disabled" : ""}>▶ ปล่อยรถ <small>ไปคิวถัดไป / กลับจุดเริ่มต้น</small></button>
      ${r.paused ? `<button type="button" class="ob-btn" data-act="resume">▶ เดินต่อ</button>` : `<button type="button" class="ob-btn" data-act="pause">⏸ หยุดชั่วคราว</button>`}
      ${r.job ? `<button type="button" class="ob-btn rb-danger" data-act="cancel">✕ ยกเลิกงาน</button>` : ""}
    </div>` : `<div class="rb-note">เข้าสู่ระบบ (มุมขวาบน) เพื่อเรียกหรือสั่งรถ</div>`;
  const calls = D.calls.length ? D.calls.map((c, i) => `<li><b>${i + 1}.</b> ${esc(c.name)} <small>${esc(c.by || "")} · ${new Date(c.at).toTimeString().slice(0, 5)}</small>
      ${can ? `<button type="button" class="rb-x" data-uncall="${esc(c.id)}" title="ยกเลิกคิวนี้">✕</button>` : ""}</li>`).join("") : `<li class="rb-none">ไม่มีใครเรียก</li>`;
  const sts = D.map.nodes.filter((n) => n.station).sort((a, b) => (a.hmi || 99) - (b.hmi || 99));
  const stList = sts.length ? sts.map((n) => `<li class="${SEL && SEL.node === n.id ? "sel" : ""}"><span class="rb-sno">${n.home ? "⌂" : n.hmi || "–"}</span><span class="rb-sname">${esc(n.name)}${n.tag || n.mark ? "" : ` <small class="rb-bad">ไม่มีแถบขวาง/แท็ก</small>`}</span>
      ${can ? `<button type="button" class="ob-btn" data-call="${esc(n.id)}">📣 เรียกมาที่นี่</button><button type="button" class="ob-btn" data-goto="${esc(n.id)}">ส่งไป</button>` : ""}</li>`).join("")
    : `<li class="rb-none">ยังไม่มีจุดรับ-ส่ง${me.admin ? " — กด ✏️ แก้แผนที่" : " — ให้ผู้ดูแลวาดแผนที่ก่อน"}</li>`;
  let selBox = "";
  if (SEL && SEL.node && can) {
    const n = D.map.nodes.find((x) => x.id === SEL.node);
    if (n) {
      const nb = D.map.edges.filter((e) => e.a === n.id || e.b === n.id).map((e) => (e.a === n.id ? e.b : e.a));
      selBox = `<div class="ob-panel rb-selbox"><b>📍 ${esc(n.name || "จุดไม่มีชื่อ")}</b>
        <div class="rb-row">รถอยู่ตรงนี้ หันหัวไปทาง <select id="rbFace"><option value="">ไม่รู้</option>${nb.map((id) => `<option value="${esc(id)}">${esc(nodeName(id))}</option>`).join("")}</select>
        <button type="button" class="ob-btn" id="rbHere">ตั้ง</button></div>
        <small>ใช้ตอนเพิ่งวางรถ / ย้ายรถด้วยมือ — ปกติรถรู้เองจากแท็ก</small></div>`;
    }
  }
  side.innerHTML = `
    <section class="ob-panel rb-car-card ${bad ? "bad" : r.online ? "on" : ""}">
      <div class="rb-state">${esc(state)}</div>
      <div class="rb-kv"><span>อยู่ที่</span><b>${esc(where)}</b></div>
      ${job}${warn}${btns}
      ${r.online && r.line ? `<div class="rb-tagline">เซนเซอร์เส้น ${lineDots(r.line)}</div>` : ""}
      ${r.lastTag ? `<div class="rb-tagline">แท็กล่าสุด <code>${esc(r.lastTag)}</code> ${r.lastTagNode ? "= " + esc(nodeName(r.lastTagNode)) : "<b class=\"rb-bad\">ยังไม่ได้ผูกกับจุดไหน</b>"} · ${r.lastTagAgo} วิที่แล้ว</div>` : ""}
    </section>
    ${selBox}
    <section class="ob-panel"><h2>คิวเรียกรถ</h2><ol class="rb-calls">${calls}</ol></section>
    <section class="ob-panel"><h2>จุดรับ-ส่ง</h2><ul class="rb-sts">${stList}</ul></section>`;
  side.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => act(b, b.dataset.act)));
  side.querySelectorAll("[data-call]").forEach((b) => (b.onclick = () => run(b, () => post("/api/robot/call", { node: b.dataset.call }), "เรียกรถแล้ว")));
  side.querySelectorAll("[data-goto]").forEach((b) => (b.onclick = () => run(b, () => post("/api/robot/goto", { node: b.dataset.goto }), "สั่งรถแล้ว")));
  side.querySelectorAll("[data-uncall]").forEach((b) => (b.onclick = () => run(b, () => api("/api/robot/call/" + b.dataset.uncall, { method: "DELETE" }), "ยกเลิกคิวแล้ว")));
  if ($("rbHere")) $("rbHere").onclick = () => run($("rbHere"), () => post("/api/robot/here", { node: SEL.node, facing: $("rbFace").value }), "ตั้งตำแหน่งรถแล้ว");
}

/* ปุ่มที่ยิงงาน: กดแล้วบอกว่ากำลังทำ · ล้มแล้วบอก */
async function run(btn, fn, okText) {
  if (busy) return;
  busy = true;
  const old = btn.innerHTML;
  btn.disabled = true; btn.textContent = "กำลังส่ง…";
  try { await fn(); say(okText); await load(); }
  catch (e) { say(e.message, true); btn.disabled = false; btn.innerHTML = old; }
  finally { busy = false; }
}
let cancelArm = 0;
function act(btn, a) {
  if (a === "cancel" && Date.now() - cancelArm > 3000) { cancelArm = Date.now(); btn.textContent = "กดอีกครั้งเพื่อยกเลิก"; return; }
  const map = { release: ["/api/robot/release", {}, "ปล่อยรถแล้ว"], pause: ["/api/robot/pause", { on: true }, "สั่งหยุดแล้ว"],
    resume: ["/api/robot/pause", { on: false }, "เดินต่อแล้ว"], cancel: ["/api/robot/cancel", {}, "ยกเลิกงานแล้ว — รถหยุด"],
    progstop: ["/api/robot/prog/stop", {}, "หยุดโปรแกรมแล้ว"] }[a];
  run(btn, () => post(map[0], map[1]), map[2]);
}

function drawHint() {
  const el = $("rbHint");
  if (el.classList.contains("bad") || el.classList.contains("ok")) return;
  if (EDIT) {
    el.textContent = { move: "แตะจุดเพื่อแก้รายละเอียด · ลากจุดเพื่อย้าย · แตะเส้นเพื่อตั้งทางเดียว",
      add: "แตะพื้นที่ว่างเพื่อวางจุดใหม่ (ปัดเศษ 0.5 ม.) · วางต่อกันได้เลย จุดใหม่ต่อเส้นจากจุดที่เลือกไว้ให้เอง",
      link: LINK ? "แตะจุดปลายอีกจุดเพื่อต่อเส้น (แตะที่ว่าง = ยกเลิก)" : "แตะจุดแรก แล้วแตะจุดที่สองเพื่อต่อเส้น",
      del: "แตะจุดหรือเส้นที่จะลบ" }[MODE];
  } else el.textContent = D && D.map.nodes.length ? "แตะจุดบนแผนที่เพื่อดู/สั่ง · 📣 เรียกมาที่นี่ = รถมาหาเรา (ถ้ารถไม่ว่างจะเข้าคิว)" : "";
}

function draw() {
  drawStatus(); drawMap(); drawSide(); drawHint(); drawJog(); drawSet();
  $("rbEditBtn").hidden = !(D.me && D.me.admin) || !!EDIT;
  $("rbTools").hidden = !EDIT;
}

/* ---------- แก้แผนที่ ---------- */
let seq = 0;
const newId = () => { let id; do { id = "n" + Date.now().toString(36).slice(-4) + (seq++).toString(36); } while (EDIT.map.nodes.some((n) => n.id === id)); return id; };

function startEdit() {
  EDIT = { ver: D.ver, speed: D.speed, map: JSON.parse(JSON.stringify(D.map)) };
  MODE = "move"; SEL = null; LINK = null;
  $("rbW").value = EDIT.map.w; $("rbH").value = EDIT.map.h; $("rbSpeed").value = EDIT.speed;
  setMode("move");
  draw();
}
function stopEdit() { EDIT = null; SEL = null; LINK = null; draw(); }
function setMode(m) {
  MODE = m; LINK = null;
  $("rbModes").querySelectorAll("[data-m]").forEach((b) => b.classList.toggle("on", b.dataset.m === m));
  $("rbSvg").dataset.mode = m;
  drawHint(); if (EDIT) drawMap();
}

function editPanel() {
  const m = EDIT.map;
  const r = D.robot;
  const tagNote = r.lastTag ? `<div class="rb-tagline">แท็กล่าสุดที่รถอ่าน <code>${esc(r.lastTag)}</code> (${r.lastTagAgo} วิที่แล้ว)${r.lastTagNode ? " — ผูกกับ " + esc(nodeName(r.lastTagNode)) + " อยู่" : ""}</div>` : `<div class="rb-note">ยังไม่มีแท็กที่รถอ่าน — ยกบัตรแท็กแตะเครื่องอ่านใต้รถ แล้วเลขจะขึ้นตรงนี้</div>`;
  let body = `<p class="rb-note">แตะจุดบนแผนที่เพื่อแก้ชื่อ / ผูกแท็ก / ตั้งเป็นจุดรับ-ส่ง</p>`;
  if (SEL && SEL.node) {
    const n = m.nodes.find((x) => x.id === SEL.node);
    if (n) body = `<div class="rb-form">
      <label>ชื่อจุด <input id="fName" maxlength="40" value="${esc(n.name)}" placeholder="เช่น คลังอะไหล่ / ไลน์ 1" /></label>
      <label class="rb-chk"><input type="checkbox" id="fStation" ${n.station || n.home ? "checked" : ""} ${n.home ? "disabled" : ""}/> จุดรับ-ส่ง (เรียกรถได้ / มีปุ่มบนจอรถ)</label>
      <label class="rb-chk"><input type="checkbox" id="fHome" ${n.home ? "checked" : ""}/> จุดเริ่มต้น (รถกลับมาจอดที่นี่)</label>
      <label>หมายเลขปุ่มบนจอรถ <input type="number" id="fHmi" min="0" max="90" value="${n.hmi || ""}" placeholder="1–90" /></label>
      <label class="rb-chk"><input type="checkbox" id="fMark" ${n.mark ? "checked" : ""}/> มีแถบแม่เหล็กขวางบนพื้น (รถนับจุดนี้)</label>
      <label>แท็ก RFID (ถ้ามี) <input id="fTag" maxlength="20" value="${esc(n.tag)}" placeholder="เช่น 04A1B2C3" /></label>
      ${r.lastTag ? `<button type="button" class="ob-btn" id="fUseTag">ใช้แท็กล่าสุด ${esc(r.lastTag)}</button>` : ""}
      <div class="rb-xy"><label>X (เมตร) <input type="number" id="fX" step="0.1" min="0" max="${m.w}" value="${n.x}" /></label>
        <label>Y (เมตร) <input type="number" id="fY" step="0.1" min="0" max="${m.h}" value="${n.y}" /></label></div>
      <small>วัดจากมุมซ้ายบนของแผนที่ (X ไปทางขวา · Y ลงล่าง) · ลากจุดบนแผนที่ก็ได้</small></div>`;
  } else if (SEL && SEL.edge != null) {
    const e = m.edges[SEL.edge];
    if (e) {
      const a = m.nodes.find((x) => x.id === e.a), b = m.nodes.find((x) => x.id === e.b);
      body = `<div class="rb-form"><b>เส้น ${esc(a.name || "จุด")} ↔ ${esc(b.name || "จุด")}</b>
        <small>ยาว ${Math.hypot(a.x - b.x, a.y - b.y).toFixed(1)} ม.</small>
        <label class="rb-chk"><input type="radio" name="fOw" value="0" ${e.oneway ? "" : "checked"}/> วิ่งได้สองทาง</label>
        <label class="rb-chk"><input type="radio" name="fOw" value="1" ${e.oneway ? "checked" : ""}/> ทางเดียว ${esc(a.name || "จุด")} → ${esc(b.name || "จุด")}</label>
        <button type="button" class="ob-btn" id="fFlip">สลับทิศ</button></div>`;
    }
  }
  return `<section class="ob-panel"><h2>${SEL ? "รายละเอียด" : "แก้แผนที่"}</h2>${body}${tagNote}</section>
    <section class="ob-panel rb-note">
      <b>วาดยังไงให้รถวิ่งถูก</b>
      <ol>
        <li>ตั้งกว้าง×ยาวเป็นเมตรตามพื้นที่จริง แล้ววางจุดให้ตรงตำแหน่งจริง (ทางเลี้ยงซ้าย/ขวาคิดจากรูปนี้)</li>
        <li>จุดที่ต้องมี <b>แถบแม่เหล็กขวาง</b> (หรือแท็ก): จุดรับ-ส่งทุกจุด + ทางแยกทุกจุด · จุดหักมุมไม่ต้องมี · ติ๊กให้ตรงกับพื้นจริงทุกจุด (รถนับแถบ — ขาดหรือเกินแถบเดียว รถหยุดผิดจุด)</li>
        <li>จุดรับ-ส่ง: แถบขวางตรงที่อยากให้รถหยุด · ทางแยก: ทำเป็นรูปตัว Y (โค้งกว้าง ≥50 ซม.) แถบขวาง<b>ที่โคนตัว Y ก่อนแยก ~20 ซม.</b> แถบเดียวต่อแยก</li>
      </ol>
    </section>`;
}

function bindEditPanel() {
  const n = SEL && SEL.node ? EDIT.map.nodes.find((x) => x.id === SEL.node) : null;
  if (n) {
    $("fName").oninput = () => { n.name = $("fName").value; drawMap(); };
    $("fStation").onchange = () => { n.station = $("fStation").checked; drawMap(); };
    $("fHome").onchange = () => {
      if ($("fHome").checked) EDIT.map.nodes.forEach((x) => { x.home = false; });
      n.home = $("fHome").checked; if (n.home) n.station = true;
      drawMap(); drawSide();
    };
    $("fHmi").oninput = () => { n.hmi = parseInt($("fHmi").value, 10) || 0; drawMap(); };
    $("fMark").onchange = () => { n.mark = $("fMark").checked; drawMap(); };
    // พิมพ์ตำแหน่งเป็นเมตร (วัดตลับเมตรหน้างาน) — ปัดและไม่ให้เกินขอบแผนที่ แบบเดียวกับ server
    const xy = (v, max) => Math.max(0, Math.min(max, Math.round((parseFloat(v) || 0) * 100) / 100));
    $("fX").oninput = () => { n.x = xy($("fX").value, EDIT.map.w); drawMap(); };
    $("fY").oninput = () => { n.y = xy($("fY").value, EDIT.map.h); drawMap(); };
    $("fTag").oninput = () => { n.tag = $("fTag").value.toUpperCase().replace(/[^0-9A-F]/g, ""); drawMap(); };
    if ($("fUseTag")) $("fUseTag").onclick = () => {
      EDIT.map.nodes.forEach((x) => { if (x.tag === D.robot.lastTag) x.tag = ""; });
      n.tag = D.robot.lastTag; $("fTag").value = n.tag; drawMap();
    };
  }
  const e = SEL && SEL.edge != null ? EDIT.map.edges[SEL.edge] : null;
  if (e) {
    document.querySelectorAll("[name=fOw]").forEach((r) => (r.onchange = () => { e.oneway = r.value === "1"; drawMap(); }));
    $("fFlip").onclick = () => { [e.a, e.b] = [e.b, e.a]; drawMap(); drawSide(); };
  }
}

function svgPt(ev) {
  const svg = $("rbSvg"), p = svg.createSVGPoint();
  p.x = ev.clientX; p.y = ev.clientY;
  return p.matrixTransform(svg.getScreenCTM().inverse());
}
const snap = (v, max) => Math.max(0, Math.min(max, Math.round(v * 2) / 2));

function onDown(ev) {
  const t = ev.target.closest("[data-n],[data-e]");
  const nId = t && t.dataset.n, eI = t && t.dataset.e != null ? +t.dataset.e : null;
  if (!EDIT) {
    if (nId) { SEL = { node: nId }; drawMap(); drawSide(); }
    return;
  }
  const m = EDIT.map;
  if (MODE === "move") {
    if (nId) { SEL = { node: nId }; DRAG = { id: nId, moved: false }; $("rbSvg").setPointerCapture(ev.pointerId); }
    else if (eI != null) SEL = { edge: eI };
    else SEL = null;
    drawMap(); drawSide();
  } else if (MODE === "add") {
    if (nId) { SEL = { node: nId }; drawMap(); drawSide(); return; }
    const p = svgPt(ev), x = snap(p.x, m.w), y = snap(p.y, m.h);
    if (m.nodes.some((n) => Math.hypot(n.x - x, n.y - y) < 0.3)) return;
    const id = newId();
    m.nodes.push({ id, name: "", x, y, tag: "", mark: false, station: false, home: false, hmi: 0 });
    if (SEL && SEL.node && m.nodes.some((n) => n.id === SEL.node)) m.edges.push({ a: SEL.node, b: id, oneway: false });
    SEL = { node: id };
    drawMap(); drawSide();
  } else if (MODE === "link") {
    if (!nId) { LINK = null; drawHint(); drawMap(); return; }
    if (!LINK) { LINK = nId; }
    else if (LINK !== nId) {
      if (!m.edges.some((e) => (e.a === LINK && e.b === nId) || (e.a === nId && e.b === LINK))) m.edges.push({ a: LINK, b: nId, oneway: false });
      LINK = nId;   // ต่อเป็นสายได้เรื่อย ๆ
    }
    drawHint(); drawMap();
  } else if (MODE === "del") {
    if (nId) {
      m.nodes = m.nodes.filter((n) => n.id !== nId);
      m.edges = m.edges.filter((e) => e.a !== nId && e.b !== nId);
    } else if (eI != null) m.edges.splice(eI, 1);
    SEL = null; drawMap(); drawSide();
  }
}
function onMove(ev) {
  if (!DRAG || !EDIT) return;
  const n = EDIT.map.nodes.find((x) => x.id === DRAG.id);
  if (!n) return;
  const p = svgPt(ev);
  n.x = snap(p.x, EDIT.map.w); n.y = snap(p.y, EDIT.map.h);
  DRAG.moved = true;
  drawMap();
}
function onUp() { if (DRAG && DRAG.moved) drawSide(); DRAG = null; }

async function saveMap(btn) {
  const m = EDIT.map;
  m.w = Number($("rbW").value) || m.w; m.h = Number($("rbH").value) || m.h;
  const bad = m.nodes.filter((n) => (n.station || n.home) && !String(n.name || "").trim());
  if (bad.length) { SEL = { node: bad[0].id }; drawMap(); drawSide(); return say("จุดรับ-ส่งต้องมีชื่อ — ใส่ชื่อจุดที่เลือกให้ก่อน", true); }
  await run(btn, async () => {
    const j = await post("/api/robot/map", { ver: EDIT.ver, map: m, speed: Number($("rbSpeed").value) }, "PUT");
    EDIT = null; SEL = null; return j;
  }, "บันทึกแผนที่แล้ว");
  if (!EDIT) draw();
}

/* ---------- ปุ่มบังคับรถ (กดค้าง = วิ่ง) ----------
 * ส่ง /api/robot/jog ซ้ำทุก 250 ms ตอนกดค้าง · server ให้อายุคำสั่ง 600 ms → ปล่อย/เน็ตหลุด/ปิดแท็บ = รถหยุดเอง
 * ส่ง "S" ตอนปล่อยด้วย (หยุดเร็วขึ้น ไม่ต้องรอหมดอายุ) */
let jogDir = "", jogT = 0;
const jogKeys = new Set();
function jogSend(dir) {
  return post("/api/robot/jog", { dir, pct: Number($("rbJogPct").value) }).catch((e) => {
    if (dir !== "S") { jogStop(); $("rbJogNote").textContent = e.message; $("rbJogNote").classList.add("bad"); }
  });
}
function jogStart(dir) {
  if (dir === "S") return jogStop();
  if (jogDir === dir) return;
  jogDir = dir;
  $("rbJogNote").classList.remove("bad");
  $("rbPad").querySelectorAll("[data-j]").forEach((b) => b.classList.toggle("on", b.dataset.j === dir));
  clearInterval(jogT);
  jogSend(dir);
  jogT = setInterval(() => jogSend(jogDir), 250);
}
function jogStop() {
  const was = jogDir;
  clearInterval(jogT); jogT = 0; jogDir = "";
  $("rbPad").querySelectorAll(".on").forEach((b) => b.classList.remove("on"));
  if (was) jogSend("S");
}
function jogFromKeys() {
  const k = jogKeys, f = k.has("F"), b = k.has("B"), l = k.has("L"), r = k.has("R");
  const dir = f ? (l ? "FL" : r ? "FR" : "F") : b ? (l ? "BL" : r ? "BR" : "B") : l ? "L" : r ? "R" : "";
  if (dir) jogStart(dir); else jogStop();
}
function drawJog() {
  drawMove();
  const box = $("rbJog");
  const show = !!(D && !EDIT && D.me && D.me.canCall);
  box.hidden = !show;
  if (!show) { if (jogDir) jogStop(); return; }
  const r = D.robot, why = !r.online ? "รถขาดการติดต่อ" : r.job ? "รถกำลังทำงาน — กด ✕ ยกเลิกงานก่อน" : "";
  $("rbPad").querySelectorAll("button").forEach((b) => { b.disabled = !!why; });
  if (why && jogDir) jogStop();
  const note = $("rbJogNote");
  if (!note.classList.contains("bad")) note.textContent = why || (r.jog && !jogDir ? `${r.jogBy || "มีคน"}กำลังบังคับรถอยู่` : "กดค้าง = วิ่ง · ปล่อย = หยุด · เน็ตหลุด รถหยุดเองใน 0.6 วิ · คอม: ปุ่มลูกศร / W A S D · บังคับแล้วต้องกด \"รถอยู่ตรงนี้\" ใหม่");
}
function initJog() {
  const pad = $("rbPad");
  pad.addEventListener("pointerdown", (ev) => {
    const b = ev.target.closest("[data-j]"); if (!b || b.disabled) return;
    ev.preventDefault();
    try { b.setPointerCapture(ev.pointerId); } catch {}
    jogStart(b.dataset.j);
  });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => pad.addEventListener(t, () => jogStop()));
  pad.addEventListener("contextmenu", (ev) => ev.preventDefault());
  $("rbJogPct").oninput = () => { $("rbJogPctV").textContent = $("rbJogPct").value + "%"; };
  const KEY = { ArrowUp: "F", KeyW: "F", ArrowDown: "B", KeyS: "B", ArrowLeft: "L", KeyA: "L", ArrowRight: "R", KeyD: "R" };
  document.addEventListener("keydown", (ev) => {
    const d = KEY[ev.code];
    if (!d || $("rbJog").hidden || !$("rbBlk").hidden || /^(INPUT|SELECT|TEXTAREA)$/.test((ev.target || {}).tagName || "")) return;   // หน้าต่างต่อบล็อกเปิด = ปุ่มลูกศรเป็นของบล็อก
    if ($("rbPad").querySelector("button").disabled) return;
    ev.preventDefault();
    if (ev.repeat) return;
    jogKeys.add(d); jogFromKeys();
  });
  document.addEventListener("keyup", (ev) => { const d = KEY[ev.code]; if (d && jogKeys.delete(d)) jogFromKeys(); });
  const off = () => { jogKeys.clear(); jogStop(); };
  window.addEventListener("blur", off);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "visible") off(); });
}

/* ---------- ขยับตามระยะ (24 พ.ย. 2026) ----------
 * สั่ง ซม./เมตร/องศา → server แปลงเป็นเวลาด้วยค่าเทียบ (D.cal) → รถจับเวลาเอง · รถไม่มี encoder = ระยะจริงคลาดได้ เทียบใหม่ได้
 * ตอนแก้แผนที่: GHOST = รถบนแผนที่ประมาณจากที่สั่ง (x,y เมตร · h องศา 0 = ขวา 90 = ขึ้น) → "วางจุดตรงรถ" */
let GHOST = null, LAST_MV = null, MV_PCT = null;   // MV_PCT = ความแรงที่เลือก (null = ค่าเริ่มของ server)
const MV_NAME = { F: "เดินหน้า", B: "ถอย", L: "หมุนซ้าย", R: "หมุนขวา" };
function drawMove() {
  const box = $("rbMove");
  const show = !!(D && D.me && D.me.canCall);
  box.hidden = !show;
  if (!show) return;
  const r = D.robot, mv = r.move;
  const why = !r.online ? "รถขาดการติดต่อ" : r.job ? "รถกำลังทำงาน — กด ✕ ยกเลิกงานก่อน" : "";
  box.querySelectorAll("[data-mv]").forEach((b) => { b.disabled = !!why || !!mv || !!r.ftest; });
  drawFt(why);
  const note = $("rbMvNote");
  if (!note.classList.contains("bad")) note.textContent = why || (mv ? (mv.acked ? `กำลัง${MV_NAME[mv.dir]} ${mv.amount}${"LR".includes(mv.dir) ? "°" : " ซม."} · เหลือ ~${(mv.leftMs / 1000).toFixed(1)} วิ` : "ส่งคำสั่งแล้ว รอรถรับ…")
    : "ระยะคิดจากเวลา (รถไม่มีตัววัดรอบล้อ) — คลาดได้ตามแบต/พื้น/ของบนรถ · ไม่ตรงให้เทียบใหม่ข้างล่าง");
  $("rbMvGhost").hidden = !EDIT;
  if (EDIT) $("rbGhostNote").textContent = GHOST ? `รถอยู่ประมาณ X ${GHOST.x.toFixed(2)} · Y ${GHOST.y.toFixed(2)} ม. · หัวรถ ${Math.round(((GHOST.h % 360) + 360) % 360)}°` : "เลือกจุดที่รถจอดอยู่จริง เลือกทิศหัวรถ แล้วกด 📍 — จากนั้นสั่งขยับ รถบนแผนที่ขยับตาม";
  const pct = mvPct(), c = D.cal.at[pct];
  const chips = $("rbMvPcts"), want = D.cal.pcts.join(",");
  if (chips.dataset.p !== want) {   // วาดปุ่มความแรงครั้งเดียว (วาดทับทุก 3 วิ = ปุ่มกระพริบใต้นิ้ว)
    chips.dataset.p = want;
    chips.innerHTML = D.cal.pcts.map((p) => `<button type="button" class="ob-chip" data-pct="${p}">${p}%</button>`).join("");
    chips.querySelectorAll("[data-pct]").forEach((b) => (b.onclick = () => { MV_PCT = +b.dataset.pct; drawMove(); }));
  }
  chips.querySelectorAll("[data-pct]").forEach((b) => b.classList.toggle("on", +b.dataset.pct === pct));
  $("rbMvCal").hidden = false;   // 24 พ.ย.: เทียบระยะ/ปรับล้อ เปิดให้คนที่บังคับรถได้ (เดิมแอดมิน)
  {
    $("rbCalNow").textContent = `ความแรง ${pct}%: เดิน ${c.cmPerS} ซม./วิ · หมุน ${c.degPerS} องศา/วิ${c.est ? " (ยังไม่เคยเทียบ — ประมาณจากความแรงอื่น)" : ""} — สั่งแล้ววัดระยะจริงด้วยตลับเมตร ใส่ตัวเลขที่วัดได้แล้วกดปรับ`;
    $("rbCalAsked").textContent = LAST_MV ? `${MV_NAME[LAST_MV.dir]} ${LAST_MV.amount} ${"LR".includes(LAST_MV.dir) ? "องศา" : "ซม."} ที่ ${LAST_MV.pct}%` : "—";
    $("rbCalApply").disabled = !LAST_MV;
  }
}
/* ตั้งค่ารถ (ล้อ · กันชน · แบต) — ช่องที่กำลังพิมพ์อยู่ไม่โดนเขียนทับตอนโหลดใหม่ทุก 3 วิ */
const pct1 = (x) => Math.round(x * 1000) / 10;   // 0.985 → 98.5
function fillIn(id, v) {
  const el = $(id), s = String(v);
  if (document.activeElement === el || el.dataset.v === s) return;
  el.value = s; el.dataset.v = s;
}
/* 🩺 ตรวจรถ (26 พ.ย. 2026) — จากค่าที่รถส่งมาเท่านั้น · ok / warn / bad */
function drawDiag() {
  const box = $("rbDiag");
  box.hidden = !D;
  if (!D) return;
  const r = D.robot, rows = [];
  const add = (cls, name, txt, fix) => rows.push(`<li class="${cls}"><b>${cls === "ok" ? "✅" : cls === "warn" ? "⚠️" : "❌"}</b><span><b>${name}:</b> ${txt}${fix ? `<small>${fix}</small>` : ""}</span></li>`);
  if (!r.online) {
    add("bad", "WiFi / ต่อเว็บ", r.seenAgo != null ? `ขาดการติดต่อ (${r.seenAgo} วิที่แล้ว)` : "ยังไม่เคยต่อเข้ามา", "เปิดสวิตช์รถ · ไฟบนรถม่วงกระพริบ = หา WiFi ไม่เจอ / อยู่ไกลเกิน");
    $("rbDiagList").innerHTML = rows.join(""); return;
  }
  const rs = r.rssi, old = /^robot-[12]$/.test(r.fw || "");
  add(rs == null ? "warn" : rs >= -70 ? "ok" : rs >= -85 ? "warn" : "bad", "WiFi / ต่อเว็บ", rs == null ? "ต่ออยู่" : `ต่ออยู่ · สัญญาณ ${rs} dBm (${rs >= -70 ? "ดี" : rs >= -85 ? "พอใช้" : "อ่อน"})`, rs != null && rs < -70 ? "วิ่งไกลกว่านี้อาจหลุดบ้าง" : "");
  add(old ? "warn" : "ok", "โปรแกรมในรถ", r.fw || "-", old ? "ตัวเก่า — ยังไม่มีปุ่ม 🧲 ทดสอบวิ่งตามเทป" : "");
  if (r.st === "E") add("bad", "ไฟมอเตอร์", "ถูกตัด", "ปลดปุ่มฉุกเฉิน แล้วกดปุ่มบนรถ");
  else add("ok", "ไฟมอเตอร์", "มีไฟ");
  if (r.battPct == null) add("warn", "แบต", "ไม่รู้ %", "ยังไม่ได้ต่อสายวัดแบต (100k/10k เข้า P33)");
  else add(r.battLow ? "bad" : r.battPct < 35 ? "warn" : "ok", "แบต", `${r.battPct}% (${r.batt.toFixed(1)} V)`, r.battLow ? "แบตต่ำ — ชาร์จ" : "");
  const ln = r.line || "", on = (ln.match(/1/g) || []).length;
  if (!ln) add("bad", "เซนเซอร์เทปแม่เหล็ก", "ไม่มีค่าส่งมา");
  else if (!on) add("warn", "เซนเซอร์เทปแม่เหล็ก", `${lineDots(ln)} ไม่เห็นเทป`, "วางรถคร่อมเทป · ยังไม่ติดเลย = เช็คไฟ 24V ของเซนเซอร์ / หันแม่เหล็กอีกขั้ว");
  else if (on === ln.length) add("warn", "เซนเซอร์เทปแม่เหล็ก", `${lineDots(ln)} เห็นทุกช่อง`, "อยู่บนแถบขวางพอดี — ถ้ายกรถขึ้นแล้วยังติดทุกช่อง = เซนเซอร์/สายมีปัญหา");
  else add("ok", "เซนเซอร์เทปแม่เหล็ก", `${lineDots(ln)} เห็นเทป ${on} ช่อง`);
  if (r.cm == null || r.cm < 0) add("bad", "กันชน HC-SR04", "ไม่ตอบ", "เช็คสาย Trig → P5 · Echo ผ่าน 10k → P12 (+20k ลง GND) · VCC 5V · GND");
  else add("ok", "กันชน HC-SR04", r.cm >= 400 ? "ตอบ · ข้างหน้าโล่ง" : `ตอบ · ข้างหน้า ${r.cm} ซม.`, r.cm >= 400 ? "เอามือบังห่าง ~20 ซม. ตัวเลขต้องเปลี่ยน" : "");
  if (r.look == null || r.look < 0) add("bad", "เซอร์โว + PCA9685", "ไม่เจอบอร์ด PCA9685", "เช็คสาย SDA → P4 · SCL → P0 · VCC → 3V3 · GND · แล้วปิด-เปิดรถใหม่");
  else add("ok", "เซอร์โว + PCA9685", `เจอบอร์ด · สั่งมุม ${r.look}°`, "ระบบเห็นแค่บอร์ด — ดูด้วยตาว่าเซอร์โวหมุนจริง (ไม่หมุน = เช็คปลั๊กช่อง 0 / ไฟ V+ 5V)");
  if (r.pir === -1) add("warn", "PIR โดมขาว", "ไม่มี / บอร์ดไม่รองรับ");
  else if (r.pir === -2) add("warn", "PIR โดมขาว", "กำลังอุ่นเครื่อง (60 วิแรกหลังเปิดรถ)");
  else add("ok", "PIR โดมขาว", r.pir === 1 ? "เห็นคนอยู่" : "ไม่เห็นใคร", "เดินผ่านหน้ารถ ต้องขึ้นว่าเห็นคนอยู่ · ไม่ต่อสายจะขึ้นไม่เห็นใครตลอด");
  $("rbDiagList").innerHTML = rows.join("");
}
function drawSet() {
  drawDiag();
  const show = !!(D && D.me && D.me.canCall);
  $("rbSet").hidden = !show;
  if (!show) return;
  const r = D.robot;
  $("rbTrimNow").textContent = `ซ้าย ${pct1(D.trim.L)}% · ขวา ${pct1(D.trim.R)}%`;
  fillIn("rbTrimL", pct1(D.trim.L)); fillIn("rbTrimR", pct1(D.trim.R));
  fillIn("rbBumpCm", D.bump.stopCm);
  if (D.line) {
    fillIn("rbLinePct", D.line.pct); fillIn("rbLineKp", D.line.kp); fillIn("rbLineKd", D.line.kd);
    if (document.activeElement !== $("rbTurn90")) $("rbTurn90").checked = !!D.line.turn90;
  }
  if (document.activeElement !== $("rbPirOn")) $("rbPirOn").checked = !!D.bump.pir;
  $("rbPirNow").textContent = !r.online ? "" : r.pir === 1 ? "· เห็นคนอยู่" : r.pir === 0 ? "· ไม่เห็นใคร" : r.pir === -2 ? "· กำลังอุ่นเครื่อง (60 วิแรก)" : "· บอร์ดยังไม่รองรับ";
  $("rbBumpNow").innerHTML = bumpText(r) || "";
  fillIn("rbBattLow", D.battCfg.low); fillIn("rbBattFull", D.battCfg.full); fillIn("rbBattEmpty", D.battCfg.empty);
  $("rbBattNow").textContent = r.battPct != null ? `ตอนนี้ ${r.battPct}% (${r.batt.toFixed(1)} V)` : r.online ? "ยังไม่ได้ต่อสายวัดแบต (P33)" : "";
  const cm = $("rbJogCm");
  const bt = bumpText(r);
  cm.innerHTML = bt ? `🛡️ ${bt}` : "";
  cm.classList.toggle("warn", r.online && D.bump.stopCm > 0 && r.cm > 0 && r.cm < D.bump.stopCm);
}
function mvPct() { return D.cal.pcts.includes(MV_PCT) ? MV_PCT : D.cal.def; }
function ghostStep(dir, amount) {
  if (!GHOST) return;
  if (dir === "L") GHOST.h += amount;
  else if (dir === "R") GHOST.h -= amount;
  else {
    const d = (dir === "F" ? 1 : -1) * amount / 100, a = GHOST.h * Math.PI / 180;
    GHOST.x += d * Math.cos(a); GHOST.y -= d * Math.sin(a);   // แกน y ของแผนที่ชี้ลง
  }
}
async function moveSend(dir) {
  const turn = dir === "L" || dir === "R";
  const amount = turn ? Number($("rbMvDeg").value) : Number($("rbMvDist").value) * Number($("rbMvUnit").value);
  const note = $("rbMvNote");
  note.classList.remove("bad");
  if (!(amount > 0)) { note.textContent = "ใส่ระยะ/มุมมากกว่า 0"; note.classList.add("bad"); return; }
  if (jogDir) jogStop();
  try {
    const pct = mvPct();
    await post("/api/robot/move", { dir, amount, pct });
    LAST_MV = { dir, amount, pct };
    ghostStep(dir, amount);
    if (EDIT) drawMap();
    await load();
  } catch (e) { note.textContent = e.message; note.classList.add("bad"); }
}
/* 🧲 ทดสอบวิ่งตามเทป (26 พ.ย. 2026) */
function drawFt(why) {
  const r = D.robot, ft = r.ftest, note = $("rbFtNote");
  $("rbFtGo").disabled = !!why || !!ft || !!r.move;
  if (note.classList.contains("bad") && !ft) return;
  note.classList.remove("bad");
  const last = r.ftLast;
  note.textContent = ft
    ? (ft.acked ? `${r.st === "R" ? "เจอเทปเฉียง กำลังหัน 90°" : "กำลังวิ่งตามเทป"} · ผ่านแถบขวาง ${ft.marks}${ft.n ? ` / ${ft.n}` : ""} · เหลือ ~${Math.ceil(ft.leftMs / 1000)} วิ · กด ■ หยุด ได้ตลอด` : "ส่งคำสั่งแล้ว รอรถรับ…")
    : last ? `รอบล่าสุด: จบเพราะ ${last.label} · ${last.sec} วิ · ผ่านแถบขวาง ${last.marks}`
    : "วางรถคร่อมเทปแล้วกดเริ่ม — รถวิ่งความเร็วงานจริง เลี้ยวตามเทปเอง · หยุดที่แถบ 0 = ไม่หยุดที่แถบ (แค่นับ) · เทปหมด = หยุดเอง";
}
function initMove() {
  $("rbFtGo").onclick = async () => {
    const note = $("rbFtNote");
    note.classList.remove("bad");
    if (jogDir) jogStop();
    try { await post("/api/robot/follow", { n: Number($("rbFtN").value) || 0, sec: Number($("rbFtSec").value) || 30, afterCm: Number($("rbFtAfter").value) || 0 }); await load(); }
    catch (e) { note.textContent = e.message; note.classList.add("bad"); }
  };
  $("rbMove").querySelectorAll("[data-mv]").forEach((b) => (b.onclick = () => moveSend(b.dataset.mv)));
  $("rbMvStop").onclick = async () => {
    try { await post("/api/robot/move/stop", {}); $("rbMvNote").classList.remove("bad"); await load(); }
    catch (e) { $("rbMvNote").textContent = e.message; $("rbMvNote").classList.add("bad"); }
  };
  $("rbGhostSet").onclick = () => {
    const n = SEL && SEL.node && EDIT && EDIT.map.nodes.find((x) => x.id === SEL.node);
    if (!n) return say("แตะเลือกจุดที่รถจอดอยู่บนแผนที่ก่อน", true);
    GHOST = { x: n.x, y: n.y, h: Number($("rbGhostH").value) };
    drawMap(); drawMove();
  };
  $("rbGhostAdd").onclick = () => {
    if (!EDIT || !GHOST) return say("กด 📍 วางรถที่จุดที่เลือกก่อน", true);
    const m = EDIT.map, x = Math.max(0, Math.min(m.w, Math.round(GHOST.x * 100) / 100)), y = Math.max(0, Math.min(m.h, Math.round(GHOST.y * 100) / 100));
    if (m.nodes.some((n) => Math.hypot(n.x - x, n.y - y) < 0.1)) return say("ตรงนี้มีจุดอยู่แล้ว", true);
    const id = newId();
    m.nodes.push({ id, name: "", x, y, tag: "", mark: false, station: false, home: false, hmi: 0 });
    if (SEL && SEL.node && m.nodes.some((n) => n.id === SEL.node)) m.edges.push({ a: SEL.node, b: id, oneway: false });
    SEL = { node: id };
    drawMap(); drawSide();
    say("วางจุดใหม่ตรงรถแล้ว — อย่าลืม 💾 บันทึกแผนที่");
  };
  const calSend = async (body) => {
    try { await post("/api/robot/cal", body); $("rbCalGot").value = ""; say("ปรับค่าเทียบแล้ว — ลองสั่งใหม่ดู"); await load(); }
    catch (e) { say(e.message, true); }
  };
  $("rbCalApply").onclick = () => LAST_MV && calSend({ kind: "LR".includes(LAST_MV.dir) ? "turn" : "move", pct: LAST_MV.pct, asked: LAST_MV.amount, got: Number($("rbCalGot").value) });
  // ปรับล้อให้วิ่งตรง: ล้อไหนช้ากว่า เร่งตัวนั้นก่อน (สูงสุด 100%) — ถึง 100% แล้วค่อยลดอีกข้าง
  const setSend = async (url, body, ok) => {
    try { await post(url, body); ["rbTrimL", "rbTrimR", "rbBumpCm", "rbBattLow", "rbBattFull", "rbBattEmpty"].forEach((id) => ($(id).dataset.v = "")); await load(); say(ok); }
    catch (e) { say(e.message, true); }
  };
  const trimSend = (body) => setSend("/api/robot/trim", body, "ส่งค่าล้อแล้ว — รถได้ค่าใหม่ในไม่กี่วินาที ลองกด ↑ ค้างดู");
  // รถเอียงไปซ้าย = ล้อขวาเร็วกว่า → เร่งซ้ายก่อน (สูงสุด 100%) ถึงแล้วค่อยลดขวา · ครั้งละ 0.5% (25 พ.ย.: บอร์ด robot-2 ละเอียดถึง 0.1%)
  const STEP = 0.005;
  $("rbSet").querySelectorAll("[data-trim]").forEach((b) => (b.onclick = () => {
    let { L, R } = D.trim; const r3 = (x) => Math.round(x * 1000) / 1000, up = (x) => Math.min(1, r3(x + STEP)), dn = (x) => r3(x - STEP);
    if (b.dataset.trim === "Rfast") { if (L < 1) L = up(L); else R = dn(R); }
    else { if (R < 1) R = up(R); else L = dn(L); }
    trimSend({ L, R });
  }));
  $("rbTrimSave").onclick = () => {
    const L = Number($("rbTrimL").value) / 100, R = Number($("rbTrimR").value) / 100;
    if (!(L >= 0.5 && L <= 1 && R >= 0.5 && R <= 1)) return say("ล้อซ้าย/ขวาต้องอยู่ระหว่าง 50–100%", true);
    trimSend({ L, R });
  };
  $("rbTrimReset").onclick = () => trimSend({ reset: true });
  const bumpSend = () => setSend("/api/robot/bump", { stopCm: Number($("rbBumpCm").value), pir: $("rbPirOn").checked }, "ตั้งกันชนแล้ว");
  $("rbBumpSave").onclick = bumpSend;
  const lineSend = () => setSend("/api/robot/line", { pct: Number($("rbLinePct").value), kp: Number($("rbLineKp").value), kd: Number($("rbLineKd").value), turn90: $("rbTurn90").checked }, "ตั้งค่าวิ่งตามเทปแล้ว");
  $("rbLineSave").onclick = lineSend;
  $("rbTurn90").onchange = lineSend;
  $("rbLineReset").onclick = () => setSend("/api/robot/line", { reset: true }, "คืนค่าวิ่งตามเทปเริ่มต้นแล้ว");
  $("rbPirOn").onchange = bumpSend;
  $("rbBattSave").onclick = () => setSend("/api/robot/batt", { low: Number($("rbBattLow").value), full: Number($("rbBattFull").value), empty: Number($("rbBattEmpty").value) }, "ตั้งค่าแบตแล้ว");
  $("rbCalReset").onclick = () => calSend({ reset: true });
}

/* ---------- เริ่ม ---------- */
function initTheme() {
  const apply = (dark) => {
    document.body.classList.toggle("dark", dark);
    document.documentElement.classList.remove("ob-dark-pre");
    $("obTheme").textContent = dark ? "☀️" : "🌙";
  };
  const saved = lsGet("dcm_theme");
  apply(saved ? saved === "dark" : !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches));
  $("obTheme").onclick = () => { const d = !document.body.classList.contains("dark"); apply(d); lsSet("dcm_theme", d ? "dark" : "light"); };
}

function boot() {
  initTheme();
  const svg = $("rbSvg");
  svg.addEventListener("pointerdown", onDown);
  svg.addEventListener("pointermove", onMove);
  svg.addEventListener("pointerup", onUp);
  svg.addEventListener("pointercancel", onUp);
  initJog();
  initMove();
  $("rbEditBtn").onclick = startEdit;
  $("rbCancelEdit").onclick = stopEdit;
  $("rbSave").onclick = () => saveMap($("rbSave"));
  $("rbModes").querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => setMode(b.dataset.m)));
  ["rbW", "rbH"].forEach((id) => ($(id).onchange = () => {
    const v = Math.max(2, Math.min(500, Number($(id).value) || 2));
    EDIT.map[id === "rbW" ? "w" : "h"] = v; drawMap();
  }));
  if (window.I18N && I18N.href) $("obHome").href = I18N.href("/");
  load();
  // ขยับรถบนแผนที่ระหว่างจุด (ประมาณจากเวลา) + ถามใหม่ทุก 3 วิ
  setInterval(() => { if (D && !EDIT && D.robot.phase === "moving") drawMap(); }, 500);
  setInterval(() => { if (!busy && document.visibilityState === "visible") load(); }, 3000);
  try {
    let t = 0;
    const es = new EventSource("/api/events?name=-&ip=robot");
    es.onmessage = (ev) => {
      let d; try { d = JSON.parse(ev.data); } catch { return; }
      if (d.type === "connected") { if (typeof checkAppVersion === "function") checkAppVersion(d.ver); return; }
      if (d.type === "robot") { clearTimeout(t); t = setTimeout(load, 200); }
    };
  } catch {}
}
boot();
