/* ===== Fixture ที่กำลังใช้ (17 พ.ย. 2026) =====
 * ถาม /api/setup/fixtures ครั้งเดียวต่อการวาด (เครื่องที่ใบ Setup มีช่อง Fixture + ประวัติการใช้ของแต่ละตัว) — server = setup_req.js
 * ใบ Setup เปลี่ยน → server ส่ง SSE "update" → หน้านี้ถามใหม่ · วาดซ้ำทุก 60 วิ (เวลา "ใช้มาแล้ว" เดินเอง)
 * ⚠ หน้านี้ไม่ต้องล็อกอิน (ดูอย่างเดียว) · ยังไม่มีลิงก์ในเมนู — เปิดตรงที่ /fixture-inuse */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const QS = new URLSearchParams(location.search);
const pad = (n) => String(n).padStart(2, "0");
const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const when = (iso) => { if (!iso) return "—"; const d = new Date(iso); return `${d.getDate()} ${TH_MON[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const day = (iso) => { if (!iso) return "—"; const d = new Date(iso); return `${d.getDate()} ${TH_MON[d.getMonth()]}`; };

/* วินาที → "1 ชม. 20 นาที" (แยกคำไทยเป็นท่อน ให้ตัวแปลอังกฤษจับทีละคำได้) — ชุดเดียวกับ iot.js */
function dur(sec) {
  sec = Math.max(0, Math.round(sec));
  if (sec < 60) return "< 1 นาที";
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} นาที`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h >= 24) return `${Math.floor(h / 24)} วัน ${h % 24} ชม.`;
  return r ? `${h} ชม. ${r} นาที` : `${h} ชม.`;
}
const span = (a, b) => (Date.parse(b || new Date().toISOString()) - Date.parse(a)) / 1000;

const STATE = {
  use: "กำลังใช้งาน", after: "รอเช็คหลังใช้งาน", change: "กำลังเปลี่ยน Fixture", idle: "ว่าง — ถอดแล้ว", none: "ยังไม่มีใบขอ Setup",
};
const ZONE = QS.get("zone") || "";
let D = null, ZN = {}, RUN = 0, loadT = 0;

async function api(url) {
  let r;
  try { r = await fetch(url); } catch { throw new Error("ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณแล้วลองใหม่"); }
  let j;
  try { j = await r.json(); } catch { throw new Error(`เซิร์ฟเวอร์ตอบผิดรูปแบบ (${r.status})`); }
  if (!r.ok || (j && j.error)) throw new Error((j && j.error) || `ผิดพลาด (${r.status})`);
  return j;
}

async function load() {
  const my = ++RUN;
  try {
    const [j, zs] = await Promise.all([
      api("/api/setup/fixtures" + (ZONE ? "?zone=" + encodeURIComponent(ZONE) : "")),
      Object.keys(ZN).length ? null : api("/api/zones").catch(() => []),
    ]);
    if (my !== RUN) return;
    if (zs) zs.forEach((z) => { ZN[z.code] = z.name; });
    D = j;
    draw();
  } catch (e) {
    if (my !== RUN) return;
    $("fuStatus").innerHTML = `<div class="ob-err">โหลดข้อมูลไม่ได้: ${esc(e.message)}</div>`;
  }
}
const loadSoon = () => { clearTimeout(loadT); loadT = setTimeout(load, 700); };

/* ---------- ภาพ fixture (SVG) ---------- */
// ICT / UNLOAD = แท่นเข็ม (bed-of-nails): แผ่นกดลงมาบน PCB · MILLING = Jig ตัดบอร์ด: หัว Router วิ่งไปมา
function art(form) {
  const pins = [42, 54, 66, 78, 90, 102, 114].map((x) => `<line class="pin" x1="${x}" y1="58" x2="${x}" y2="68"/>`).join("");
  const body = form === "MILLING"
    ? `<rect class="metal2" x="14" y="70" width="132" height="18" rx="3"/>
       <rect class="metal" x="22" y="62" width="116" height="10" rx="2"/>
       <rect class="pcb" x="34" y="56" width="92" height="7" rx="1"/>
       <rect class="metal2" x="10" y="8" width="140" height="6" rx="2"/>
       <g class="spindle"><rect class="metal" x="68" y="12" width="24" height="26" rx="3"/>
         <rect class="metal2" x="76" y="38" width="8" height="8"/><rect class="bit" x="78.5" y="46" width="3" height="10" rx="1"/></g>
       <circle class="led" cx="136" cy="79" r="4"/>`
    : `<rect class="metal2" x="16" y="68" width="128" height="22" rx="4"/>
       ${pins}
       <rect class="pcb" x="32" y="50" width="96" height="7" rx="1"/>
       <rect class="metal2" x="10" y="4" width="140" height="8" rx="2"/>
       <g class="press"><rect class="metal2" x="74" y="10" width="12" height="14"/><rect class="metal" x="28" y="22" width="104" height="11" rx="2"/></g>
       <circle class="led" cx="130" cy="79" r="4"/>`;
  return `<svg class="fu-art" viewBox="0 0 160 96" aria-hidden="true">${body}</svg>`;
}
// ว่าง / ยังไม่มีใบ = กรอบเส้นประแทนตัวจริง
const artEmpty = () => `<svg class="fu-art" viewBox="0 0 160 96" aria-hidden="true"><rect class="ghost" x="24" y="22" width="112" height="56" rx="8"/></svg>`;

/* ---------- วาด ---------- */
function draw() {
  const ms = D.machines || [];
  const n = (s) => ms.filter((m) => m.state === s).length;
  $("fuStatus").innerHTML = [
    `<span>กำลังใช้ <b class="num">${ms.filter((m) => m.state === "use" && m.cur).length}</b> ตัว</span>`,
    n("after") ? `<span>รอเช็คหลังใช้งาน <b class="num">${n("after")}</b></span>` : "",
    n("change") ? `<span>กำลังเปลี่ยน <b class="num">${n("change")}</b></span>` : "",
    `<span>อัปเดต ${esc(when(D.at))}</span>`,
  ].join("");
  if (!ms.length) { $("fuGrid").innerHTML = `<div class="ob-err">ยังไม่มีเครื่องที่ใบขอ Setup มีช่อง Fixture</div>`; return; }
  $("fuGrid").innerHTML = ms.map(card).join("");
  $("fuGrid").querySelectorAll("button[data-i]").forEach((b) => { b.onclick = () => openInfo(ms[+b.dataset.i]); });
}

function card(m, i) {
  const c = m.cur, zn = ZN[m.zone] || m.zone;
  let name, sub, pic = artEmpty();
  if (m.state === "use" || m.state === "after") {
    if (c) {
      name = esc(c.fixture); pic = art(m.form);
      sub = [`รุ่น <b>${esc(c.model)}</b>`].concat(m.state === "use" ? [`เริ่มใช้ ${esc(when(c.start))}`, `ใช้มาแล้ว <b>${dur(span(c.start))}</b>`] : [`จบการผลิต ${esc(when(c.end))}`]);
    } else {
      name = `<span class="fu-name none">ไม่ได้กรอกชื่อในใบขอ Setup</span>`;
      sub = ["!เครื่องกำลังผลิตอยู่ แต่ช่อง " + esc(m.label) + " ว่างหรือเป็น \"-\""];
    }
  } else if (m.state === "change") {
    const nx = m.next || {};
    name = c ? esc(c.fixture) : `<span class="fu-name none">—</span>`;
    if (c) pic = art(m.form);
    // FIXTURE: fixture = ตัวเครื่องเอง (ชื่อเดิม) — บอกแค่เปลี่ยนรุ่น ไม่พิมพ์ชื่อซ้ำ
    sub = c && nx.fixture && nx.fixture === c.fixture
      ? [`กำลังเปลี่ยนรุ่นเป็น <b>${esc(nx.model || "—")}</b>`]
      : [`กำลังเปลี่ยนเป็น <b>${esc(nx.fixture || "ยังไม่ได้กรอก")}</b>`, `รุ่น <b>${esc(nx.model || "—")}</b>`];
  } else if (m.state === "idle") {
    const d = m.done || {};
    name = `<span class="fu-name none">ว่าง</span>`;
    sub = d.fixture ? [`ล่าสุดใช้ <b>${esc(d.fixture)}</b>`, `ถอด ${esc(when(d.off))}`] : ["ไม่มี fixture ติดเครื่อง"];
  } else {
    name = `<span class="fu-name none">—</span>`;
    sub = ["เครื่องนี้ยังไม่เคยมีใบขอ Setup"];
  }
  const key = (c && c.key) || (m.done && m.done.key) || "";
  const tag = key ? "button" : "div";
  return `<${tag} ${key ? `type="button" data-i="${i}"` : ""} class="fu-card st-${m.state}">
    ${pic}
    <div class="fu-info">
      <div class="fu-mc"><b>${esc(m.name)}</b><span class="fu-zone">${esc(zn)}</span></div>
      <div class="fu-lbl">${esc(m.label)}</div>
      <div class="fu-name">${name}</div>
      <div class="fu-state"><i></i>${STATE[m.state]}</div>
      <div class="fu-sub">${sub.map((x) => x[0] === "!" ? `<span class="w">${x.slice(1)}</span>` : `<span>${x}</span>`).join("")}</div>
    </div>
  </${tag}>`;
}

/* ---------- รายละเอียด + ประวัติ ---------- */
function openInfo(m) {
  const c = m.cur || m.done || {};
  const hist = (D.history || {})[c.key] || [];
  const total = hist.reduce((s, h) => s + span(h.start, h.end), 0);
  const zones = [...new Set(hist.map((h) => ZN[h.zone] || h.zone))];
  const machines = [...new Set(hist.map((h) => h.name))];
  const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : "");
  $("fuMTitle").textContent = c.fixture || "Fixture";
  $("fuMBody").innerHTML = `
    <dl class="fu-dl">
      ${row("สถานะ", `<span class="fu-state" style="--st:var(--u-${m.state === "none" ? "idle" : m.state})"><i></i>${STATE[m.state]}</span>`)}
      ${row("พื้นที่", esc(ZN[m.zone] || m.zone))}
      ${row("เครื่อง", esc(m.name))}
      ${row("รุ่นที่ผลิต", esc(c.model))}
      ${row(m.state === "idle" ? "ใช้ล่าสุด" : "เริ่มใช้", esc(when(c.start)))}
      ${m.state === "use" ? row("ใช้มาแล้ว", dur(span(c.start))) : ""}
      ${row("ผู้ Setup", esc(c.setupBy))}
      ${row("S/N", esc(c.sn))}
      ${row("Program", esc(c.program))}
      ${row("Rev.", esc(c.rev))}
      ${row("ใบขอ Setup", c.reqId ? "#" + c.reqId : "")}
    </dl>
    <h4 class="fu-h4">ประวัติการใช้ fixture ตัวนี้</h4>
    <div class="fu-sum"><span>ใช้ไปแล้ว <b class="num">${hist.length}</b> ครั้ง</span><span>รวม <b>${dur(total)}</b></span>
      <span>พื้นที่ <b>${esc(zones.join(", ") || "—")}</b></span><span>เครื่อง <b>${esc(machines.join(", ") || "—")}</b></span></div>
    ${hist.length ? `<div class="fu-tw"><table class="fu-tbl"><thead><tr><th>เริ่มใช้</th><th>เครื่อง</th><th>รุ่น</th><th>นาน</th></tr></thead><tbody>
      ${hist.slice(0, 15).map((h) => `<tr class="${h.id === c.reqId && m.state === "use" ? "now" : ""}"><td class="num">${esc(day(h.start))}</td><td>${esc(h.name)}</td>
        <td>${esc(h.model)}</td><td class="num">${h.end ? dur(span(h.start, h.end)) : "ยังใช้อยู่"}</td></tr>`).join("")}
      </tbody></table></div>` : `<p class="ob-mnote">ยังไม่มีประวัติ</p>`}
    ${hist.length > 15 ? `<p class="ob-mnote">แสดง 15 ครั้งล่าสุด จากทั้งหมด ${hist.length} ครั้ง</p>` : ""}`;
  $("fuModal").hidden = false;
  $("fuMClose").focus();
}
const closeInfo = () => { $("fuModal").hidden = true; };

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
  const z = encodeURIComponent(ZONE || "AUTOMATION");
  $("fuSetup").href = `/setup?zone=${z}`;
  $("obHome").href = `/?zone=${z}`;
  if (window.I18N && I18N.href) ["fuSetup", "obHome"].forEach((id) => { $(id).href = I18N.href($(id).href); });
  $("fuMClose").onclick = closeInfo;
  $("fuModal").onclick = (e) => { if (e.target === $("fuModal")) closeInfo(); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("fuModal").hidden) closeInfo(); });
  load();
  setInterval(() => { if (D && $("fuModal").hidden) draw(); }, 60e3);
  try {
    const es = new EventSource("/api/events?name=-&ip=fixture-inuse");
    es.onmessage = (ev) => {
      let d; try { d = JSON.parse(ev.data); } catch { return; }
      if (d.type === "connected") { if (typeof checkAppVersion === "function") checkAppVersion(d.ver); return; }
      if (d.type === "update") loadSoon();
    };
  } catch {}
}
boot();
