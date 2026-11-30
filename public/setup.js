/* ===== ใบขอ Setup (Setup Requisition) — 22 ก.ย. 2026 =====
 * หน้างาน: "ทำใบเช็คออนไลน์ให้ Production … Production กดแล้ว engineer ในพื้นที่นั้นรู้ และง่ายต่อ Production
 *          model ถ้าใส่ก็ให้เก็บจำไว้ … สแกนในคอมก็ได้หรือโทรศัพท์ก็ได้ … อะไร Production ต้องกรอกก็เก็บไว้"
 *
 * ขั้นตอน = Flow ที่วาดข้างใบจริง (ดู setup_req.js ฝั่ง server):
 *   req → setting → confirm → running → after → approve → done   (+ cancelled)
 *
 * ⚠ Production ไม่ต้องล็อกอิน — ชื่อผู้ขอ/ผู้ตรวจรับพิมพ์เอง แล้วจำไว้ในเครื่อง (localStorage su_name)
 *   งานของช่าง/ENG ต้องล็อกอิน (server กันเอง ไม่ได้พึ่งปุ่มซ่อน)
 * ⚠ รุ่นที่เคยใช้ จำไว้ฝั่ง server (/api/setup/models) — พิมพ์/สแกนรุ่นเดิม PCB/ลูกค้าขึ้นให้เอง
 *   ค่าของช่าง (Fixture/Program/Rev.) ของรุ่นนั้นเติมให้เอง (ขอบเขียว) — หน้างานสั่ง 22 ก.ย. 2026
 * ⚠ สแกน = เครื่องสแกนบาร์โค้ดพิมพ์ลงช่องในการ์ดแล้วกด Enter ให้เอง · ไม่มีปุ่มถ่ายรูปสแกนแล้ว (รอบ 3)
 * ⚠ แจ้งช่างเข้ามือถือทางเมล / Teams ตั้งที่เมนู 🔔 แจ้งเตือน (setup_req.js notify()) */
const $ = (id) => document.getElementById(id);
const QS = new URLSearchParams(location.search);
const ZONE = QS.get("zone") || "AUTOMATION";
const DEPT = QS.get("dept") || "";
let authToken = sessionStorage.getItem("dcm_token") || "";
let user = null, role = "";
let CFG = { forms: {}, machines: [], current: {}, names: [] };
let REQS = [], MODELS = {};
let TECH = null;     // สถานะช่างจากปุ่มหน้างาน (ESP32) — null = ไม่มีบอร์ด
/* ?k=<โทเคนใน QR> ที่ติดมากับลิงก์สแกนหน้าเครื่อง — ลบออกจากแถบที่อยู่ (โทเคน = กุญแจของเครื่อง ไม่ให้ค้างในประวัติ / ส่งลิงก์ต่อ)
 * ⚠ หน้านี้ไม่ใช้ k — ช่างสแกนตอนกดบันทึกแทน (saveEng · 31 ต.ค. 2026) · Production ไม่ต้องสแกน */
if (QS.get("k")) { QS.delete("k"); try { history.replaceState(null, "", location.pathname + "?" + QS.toString() + location.hash); } catch {} }

/* ---------- ของใช้ร่วม ---------- */
async function api(url, opt) {
  opt = opt || {};
  opt.headers = Object.assign({}, opt.headers, authToken ? { "x-auth-token": authToken } : {});
  let r;
  try { r = await fetch(url, opt); }
  catch { throw new Error("ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"); }
  let j;
  try { j = await r.json(); }
  catch { throw new Error(`เซิร์ฟเวอร์ตอบกลับผิดรูปแบบ (รหัส ${r.status}) — ลองใหม่อีกครั้ง`); }
  if (j && typeof j === "object" && !Array.isArray(j)) j._status = r.status;
  // 24 พ.ย. 2026 ผู้เยี่ยมชม/ไม่ได้ล็อกอินบันทึก-ลบไม่ได้แล้ว (ด่านกลางใน server.js) → เปิดหน้าต่างล็อกอินให้เลย
  if (j && j.needLogin) openLogin(j.error);
  return j;
}
const post = (url, body) => api(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
const esc = (s) => (s == null ? "" : String(s)).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const escapeHtml = esc;                 // shots.js (ปุ่มกล้อง) เรียกชื่อนี้
/* ข้อ Probe pin ของช่าง ต้องถ่ายรูป (5 ต.ค. 2026 — "ค่าที่กรอกของ Engineer ใน Change model เฉพาะพวก Probe Pin ให้ถ่ายรูปด้วย")
 * = "ตรวจสอบ Couter" (เลขนับ Probe pin ของ fixture) + "ตรวจสอบ Probe pin" · ⚠ ต้องตรงกับ SHOT_RE ใน setup_req.js
 * ข้อพวกนี้ไม่ถูกพับรวมในปุ่ม "✓ ปกติทั้ง N ข้อ" — อยู่บนสุดคู่กับข้อตัวเลข เพราะต้องกดถ่ายรูปทีละข้อ */
// รอบ 2 (5 ต.ค. 2026): "เอาแค่ตัวเลขพอที่ต้องใส่ Probe Pin" — เฉพาะข้อตัวเลข ไม่รวมข้อ O/X "ตรวจสอบ Probe pin"
const SU_SHOT_RE = /^ตรวจสอบ\s*cou?n?ter$/i;
// ฟอร์มของใบ — ใบที่สร้างก่อนเปลี่ยนใบชุดใหม่ (30 ต.ค. 2026) server ส่งฟอร์มรุ่นของมันมาใน r.formDef (เลขข้อของชุดใหม่เลื่อน)
const formOfR = (r) => r.formDef || CFG.forms[r.form];
const keysOfIt = (it) => (it.slots ? it.slots.map((_, i) => `${it.no}#${i}`) : [it.no]);
const suNeedShot = (it) => !!it.num && SU_SHOT_RE.test(String(it.name || "").trim());
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
function fmtAt(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${d.getDate()} ${TH_MON[d.getMonth()]} ${hhmm(d)}`;
}
/* ผู้ดูแลแก้เวลาในใบ (4 พ.ย. 2026) — โชว์เฉพาะขั้นที่เกิดแล้ว ชื่อช่องชุดเดียวกับ TIME_FIELDS ใน setup_req.js */
const ADM_TIMES = [["reqAt", "เวลาขอ Setup"], ["acceptAt", "รับงาน (Start)"], ["finishAt", "Setup เสร็จ (Finish)"], ["confirmAt", "เริ่มผลิต"],
  ["endAt", "จบการผลิต"], ["afterAt", "เช็คหลังใช้เสร็จ"], ["approveAt", "อนุมัติ"]];
function admTimesBox(t) {
  const local = (iso) => { const d = new Date(iso); return `${ymd(d)}T${hhmm(d)}`; };
  const rows = ADM_TIMES.filter(([k]) => t[k]);
  if (!rows.length) return "";
  return `<div class="su-adm-times"><b>🕒 เวลาในใบ</b><small>เวลาที่ระบบลงพร้อมกันจะเปลี่ยนตามกัน · แถว Change Over ใน Line Stop ปรับตามให้</small>
    <div class="sx-row">${rows.map(([k, L]) => `<div class="sx-f"><span>${L}</span><input type="datetime-local" data-time="${k}" data-orig="${local(t[k])}" value="${local(t[k])}" /></div>`).join("")}</div></div>`;
}
function ago(iso) {
  if (!iso) return "";
  const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  if (m < 1) return "เมื่อกี้";
  if (m < 60) return `${m} นาที`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} ชม. ${m % 60} นาที` : `${Math.floor(h / 24)} วัน`;
}
function dur(a, b) {
  if (!a || !b) return "";
  const m = Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000));
  return m < 60 ? `${m} นาที` : `${Math.floor(m / 60)} ชม. ${m % 60} นาที`;
}
const mKey = (m) => String(m || "").replace(/\s+/g, " ").trim().toUpperCase();
let toastT = 0;
function toast(msg) {
  let t = $("sxToast");
  if (!t) { t = document.createElement("div"); t.id = "sxToast"; t.className = "sx-toast"; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add("on");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2600);
}
const lsGet = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

/* ---------- ใครใช้อยู่ ---------- */
const isTech = () => !!user && ["member", "leader", "admin"].includes(role);
const isLead = () => !!user && ["leader", "admin"].includes(role);
// บัญชีที่ server นับเป็นคนบันทึก (กติกาเดียวกับ who() ใน setup_req.js) — ผู้เยี่ยมชม / Production รออนุมัติ = ต้องพิมพ์ชื่อ
const realMe = () => !!user && !user.guest && (user.role !== "guest" || (user.dept === "PROD" && !!user.approved));
const myName = () => (realMe() ? (user.displayName || user.username) : lsGet("su_name"));
function applyUser() {
  $("sideName").textContent = user ? (user.displayName || user.username) : "Production";
  $("sideIP").textContent = !user ? "ไม่ได้เข้าสู่ระบบ" : isProdUser() ? (user.approved ? "Production " + String(user.prodRole || "member").toUpperCase() : "Production (รออนุมัติ)")
    : (user.supervisor ? "Supervisor" : { admin: "ผู้ดูแลระบบ", leader: "หัวหน้า / ENG", member: "ช่าง", guest: "ผู้เยี่ยมชม" }[role] || role);
  $("loginOpen").classList.toggle("hidden", isTech() || isProdUser());
  $("logoutBtn").classList.toggle("hidden", !user);
  $("navNotify").hidden = !isLead();
  $("navProd").hidden = !canProdManage();
  if (curView === "notify" && !isLead()) showView("board");
  if (curView === "prod" && !canProdManage()) showView("board");
  if (canProdManage()) loadProdCount();
}
/* บัญชี Production (23 ต.ค. 2026) — role ยังเป็น guest · dept "PROD" + prodRole (member < senior < leader) · ดู server.js PROD_RANK */
const isProdUser = () => !!user && user.dept === "PROD";
const canProdManage = () => !!user && (role === "admin" || (isProdUser() && user.approved && ["senior", "leader"].includes(user.prodRole)));
function showReg(on) { $("loginBox").hidden = on; $("regBox").hidden = !on; $("regErr").textContent = ""; (on ? $("regName") : $("loginName")).focus(); }
async function doRegister() {
  const username = $("regName").value.trim(), password = $("regPass").value, name = $("regReal").value.trim();
  if (username.length < 2) { $("regErr").textContent = "กรอกเลขพนักงาน"; return; }
  const btn = $("registerBtn"); btn.disabled = true;
  try {
    const r = await post("/api/auth/register", { username, password, name, zone: ZONE, dept: "PROD" });
    $("regErr").style.color = r.ok ? "#16a34a" : "";
    $("regErr").textContent = r.ok ? (r.message || "สมัครแล้ว") : (r.error || "สมัครไม่สำเร็จ");
    if (r.ok) { $("loginName").value = username; $("regPass").value = ""; setTimeout(() => { $("regErr").style.color = ""; showReg(false); }, 2200); }
  } catch (e) { $("regErr").textContent = e.message; }
  finally { btn.disabled = false; }
}
const PROD_LBL = { member: "MEMBER", senior: "SENIOR", leader: "LEADER" };
let prodUsers = [], prodMe = null;
async function loadProdCount() {
  // applyUser() วิ่งทุกครั้งที่วาดใหม่ (SSE) — ถามรายชื่อไม่เกินทุก 30 วิ ยกเว้นตอนเปิดหน้า "คน Production"
  if (curView !== "prod" && Date.now() - (loadProdCount.t || 0) < 30000) return;
  loadProdCount.t = Date.now();
  try {
    const r = await api(`/api/prod/users?zone=${encodeURIComponent(ZONE)}`); if (!r || !r.ok) return;
    prodUsers = r.users; prodMe = r.me;
    const n = prodUsers.filter((u) => !u.approved && !u.locked).length;
    $("navProdN").textContent = n; $("navProdN").hidden = !n;
    if (curView === "prod") renderProd();
  } catch {}
}
function renderProd() {
  const box = $("prodList"); if (!box) return;
  const isLeader = prodMe && (prodMe.prodRole === "leader" || prodMe.prodRole === "admin");
  const rows = prodUsers.slice().sort((a, b) => (a.approved - b.approved) || String(a.username).localeCompare(String(b.username)));
  box.innerHTML = rows.length ? rows.map((u) => {
    const st = u.approved ? `<span class="su-prod-rank su-prod-${esc(u.prodRole)}">${PROD_LBL[u.prodRole] || u.prodRole}</span>` : `<span class="su-prod-rank su-prod-wait">รออนุมัติ</span>`;
    const btns = u.locked ? `<span class="su-prod-lock">แก้ไม่ได้</span>` : isLeader
      ? `<select class="su-prod-sel" data-u="${esc(u.username)}">${Object.keys(PROD_LBL).map((k) => `<option value="${k}"${u.approved && u.prodRole === k ? " selected" : ""}>${PROD_LBL[k]}</option>`).join("")}</select>
         <button type="button" class="btn-primary su-prod-go" data-u="${esc(u.username)}">${u.approved ? "บันทึกยศ" : "อนุมัติ"}</button>
         ${u.approved ? `<button type="button" class="btn-ghost su-prod-sus" data-u="${esc(u.username)}">ระงับ</button>` : ""}`
      : (u.approved ? `<button type="button" class="btn-ghost su-prod-sus" data-u="${esc(u.username)}">ระงับ</button>`
        : `<button type="button" class="btn-primary su-prod-ok" data-u="${esc(u.username)}">อนุมัติเป็น MEMBER</button>`);
    return `<div class="sx-card su-prod-row${u.approved ? "" : " su-prod-new"}"><div class="su-prod-who"><b>${esc(u.displayName || u.username)}</b>
      <small>${esc(u.username)} · ${esc((u.zones || []).join(", "))}</small></div>${st}<div class="su-prod-act">${btns}</div></div>`;
  }).join("") : `<div class="sx-empty">ยังไม่มีคนสมัครบัญชี Production ในพื้นที่ของคุณ</div>`;
}
async function prodAct(username, op, prodRole) {
  const r = await post("/api/prod/users/" + encodeURIComponent(username), { op, prodRole });
  if (!r.ok) return niceAlert({ title: "ทำไม่สำเร็จ", message: r.error || "ลองใหม่อีกครั้ง" });
  toast(op === "suspend" ? "ระงับแล้ว" : "บันทึกแล้ว");
  loadProdCount();
}
async function initSession() {
  if (!authToken) return;
  try {
    const r = await api("/api/auth/me");
    if (r && r.user) { user = r.user; role = r.user.role || ""; }
    else { authToken = ""; sessionStorage.removeItem("dcm_token"); }
  } catch {}
}
function openLogin(msg) {
  $("loginErr").textContent = msg || "";
  $("loginScreen").classList.remove("hidden");
  setTimeout(() => $("loginName").focus(), 50);
}
async function doLogin() {
  const username = $("loginName").value.trim(), password = $("loginPass").value;
  if (!username) { $("loginErr").textContent = "กรุณากรอกชื่อผู้ใช้"; return; }
  const btn = $("loginBtn"); btn.disabled = true;
  try {
    const r = await post("/api/auth/login", { username, password });
    if (!r.ok) { $("loginErr").textContent = r.error || "เข้าสู่ระบบไม่สำเร็จ"; return; }
    authToken = r.token; sessionStorage.setItem("dcm_token", r.token);
    user = r.user; role = r.user.role || "";
    $("loginPass").value = "";
    $("loginScreen").classList.add("hidden");
    applyUser(); renderAll(); toast(`เข้าสู่ระบบแล้ว — ${user.displayName || user.username}`);
    // กดเข้าสู่ระบบจากในใบ (ส่วนของช่าง) = เปิดใบเดิมใหม่ในโหมดของช่างเลย ไม่ต้องไปหาใบอีกรอบ
    if (EN && EN.r && !$("engModal").classList.contains("hidden")) {
      const fresh = REQS.find((x) => x.id === EN.r.id) || EN.r;
      modalDirty.engModal = false; openReq(fresh);
    }
  } catch (e) { $("loginErr").textContent = e.message; }
  finally { btn.disabled = false; }
}
async function doLogout() {
  try { await api("/api/auth/logout", { method: "POST" }); } catch {}
  authToken = ""; sessionStorage.removeItem("dcm_token"); user = null; role = "";
  applyUser(); renderAll();
}
// งานของช่าง — ยังไม่ล็อกอินก็เปิดหน้าต่างล็อกอินให้เลย ไม่ใช่ขึ้น error แล้วทิ้งไว้
function needTech() {
  if (isTech()) return true;
  openLogin("งานส่วนนี้ของช่าง — เข้าสู่ระบบก่อน");
  return false;
}
function needLead() {
  if (isLead()) return true;
  if (!user) openLogin("อนุมัติได้เฉพาะหัวหน้า / ENG — เข้าสู่ระบบก่อน");
  else niceAlert({ icon: "🔒", title: "อนุมัติไม่ได้", message: "อนุมัติได้เฉพาะหัวหน้า / ผู้ดูแลระบบ" });
  return false;
}

/* ---------- ธีม · เมนู ---------- */
function initTheme() {
  const apply = (dark) => {
    document.body.classList.toggle("dark", !!dark);
    $("themeToggle").textContent = dark ? "☀️" : "🌙";
    lsSet("dcm_theme", dark ? "dark" : "light");
  };
  let dark = lsGet("dcm_theme") ? lsGet("dcm_theme") === "dark" : !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  apply(dark);
  $("themeToggle").onclick = () => apply(!document.body.classList.contains("dark"));
}
let curView = "board";
function showView(v) {
  curView = v;
  document.querySelectorAll(".nav-item[data-view]").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
  document.querySelectorAll(".view").forEach((s) => s.classList.add("hidden"));
  $("view-" + v).classList.remove("hidden");
  document.querySelector(".sidebar").classList.remove("expanded");
  renderAll();
}
function initNav() {
  document.querySelectorAll(".nav-item[data-view]").forEach((b) => { b.onclick = () => showView(b.dataset.view); });
  const sb = document.querySelector(".sidebar");
  $("menuToggle").onclick = () => {
    if (matchMedia("(max-width: 860px)").matches) sb.classList.toggle("expanded");
    else sb.classList.toggle("collapsed");
  };
  $("navOverlay").onclick = () => sb.classList.remove("expanded");
  $("navClose").onclick = () => sb.classList.remove("expanded");
  $("homeLink").href = "/?" + new URLSearchParams({ ...(DEPT ? { dept: DEPT } : {}), zone: ZONE }).toString();
  $("loginOpen").onclick = () => openLogin("");
  $("loginClose").onclick = () => $("loginScreen").classList.add("hidden");
  $("loginBtn").onclick = doLogin;
  $("prodRegOpen").onclick = () => showReg(true);
  $("regBack").onclick = () => showReg(false);
  $("registerBtn").onclick = doRegister;
  $("regPass").addEventListener("keydown", (e) => { if (e.key === "Enter") doRegister(); });
  $("prodList").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-u]"); if (!b) return;
    const u = b.dataset.u;
    if (b.classList.contains("su-prod-ok")) prodAct(u, "approve", "member");
    else if (b.classList.contains("su-prod-sus")) prodAct(u, "suspend");
    else if (b.classList.contains("su-prod-go")) prodAct(u, "rank", b.parentElement.querySelector("select").value);
  });
  $("loginName").addEventListener("keydown", (e) => { if (e.key === "Enter") $("loginPass").focus(); });
  $("loginPass").addEventListener("keydown", (e) => { if (e.key === "Enter") doLogin(); });
  $("logoutBtn").onclick = doLogout;
  document.addEventListener("click", (e) => {
    const c = e.target.closest("[data-close]");
    if (c) closeModal(c.dataset.close);
    const n = e.target.closest(".sx-now[data-now]");
    if (n) $(n.dataset.now).value = hhmm(new Date());
  });
}

/* ---------- สถานะ ---------- */
const ST = {
  req:       { ic: "🔔", th: "รอช่างรับงาน",        who: "ช่าง" },
  setting:   { ic: "🔧", th: "ช่างกำลัง Setup",      who: "ช่าง" },
  confirm:   { ic: "✋", th: "รอ Production ตรวจรับ", who: "Production" },
  running:   { ic: "▶️", th: "กำลังผลิต",            who: "Production" },
  after:     { ic: "🧰", th: "รอช่างเช็คหลังใช้งาน",  who: "ช่าง" },
  approve:   { ic: "📝", th: "รอ ENG อนุมัติ",        who: "ENG" },
  done:      { ic: "✅", th: "เสร็จสมบูรณ์",          who: "" },
  cancelled: { ic: "✖️", th: "ยกเลิก",               who: "" },
};
// ขั้นบนการ์ด — ชื่อตาม Flow setup ข้างใบจริง
const FLOW = [["req", "ขอ Setup"], ["setting", "ช่าง Setup"], ["confirm", "ตรวจรับ"], ["running", "ผลิต"],
  ["after", "เช็คหลังใช้"], ["approve", "อนุมัติ"]];          // อนุมัติอัตโนมัติตามคนเช็คหลังใช้งาน (30 ต.ค. 2026)
const FLOW_IDX = { req: 0, setting: 1, confirm: 2, running: 3, after: 4, approve: 5, done: 6 };
// ลำดับหัวข้อบนหน้าแรก = ใครต้องทำอะไรก่อน (งานที่คนอื่นรออยู่ขึ้นบน)
const BOARD = ["req", "confirm", "after", "approve", "setting", "running"];

function flowBar(r) {
  if (r.status === "cancelled") return "";
  const at = FLOW_IDX[r.status];
  return `<div class="su-flow">${FLOW.map(([k, t], i) =>
    `<span class="su-fs${i < at ? " done" : ""}${i === at ? " now" : ""}"><i></i>${t}</span>`).join("")}</div>`;
}
function actionsOf(r) {
  const b = (act, label, cls) => `<button type="button" class="sx-qb su-act ${cls || ""}" data-act="${act}" data-id="${r.id}">${label}</button>`;
  switch (r.status) {
    case "req": return b("accept", "🔧 รับงาน (ช่าง)", "qb-main") + b("cancel", "ยกเลิกคำขอ");
    case "setting": return b("fill", "📝 กรอกผล Setup", "qb-main");
    case "confirm": return b("confirm", "✋ ตรวจรับ · เริ่มผลิต", "qb-main qb-prod");
    case "running": return b("end", "🏁 จบการผลิตรุ่นนี้", "qb-prod");
    case "after": return b("after", "🧰 เช็คหลังใช้งาน", "qb-main");
    case "approve": return b("approve", "✅ อนุมัติ (ENG)", "qb-main qb-ok") + b("reject", "↩ ตีกลับ");
    default: return "";
  }
}
function card(r) {
  const s = ST[r.status] || { ic: "", th: r.status };
  const p = r.prod || {};
  const late = r.status === "req" && (Date.now() - new Date(r.times.reqAt)) > 15 * 60000;
  const wait = { req: r.times.reqAt, confirm: r.times.finishAt, after: r.times.endAt || r.times.afterAt, approve: r.times.afterAt }[r.status];
  const tech = r.people && (r.people.acceptBy || "");
  return `<div class="sx-card su-card su-st-${r.status}${late ? " su-late" : ""}" data-view-id="${r.id}">
    <div class="sx-card-top">
      <span class="sx-card-mc">${esc(r.machineName || r.machine)}</span>
      <span class="sx-pill su-pill su-pill-${r.status}">${s.ic} ${esc(s.th)}</span>
      <span class="sx-card-when">#${r.id}${wait ? ` · รอมา ${esc(ago(wait))}` : ` · ${esc(fmtAt(r.updated_at))}`}</span>
    </div>
    <div class="su-mdl"><span class="su-from" title="From model">${esc(p.fromModel || "—")}</span><span class="su-arrow">→</span><b class="su-to" title="To model">${esc(p.toModel)}</b></div>
    <div class="sx-card-meta">${[p.pcbName && `PCB ${esc(p.pcbName)}`, p.customer && esc(p.customer),
      `ขอโดย ${esc(p.requestBy)} ${esc(fmtAt(r.times.reqAt))}`, tech && `ช่าง ${esc(tech)}`].filter(Boolean).join(" · ")}</div>
    ${r.rejectNote && r.status === "after" ? `<div class="su-reject">↩ ENG ตีกลับ: ${esc(r.rejectNote)}</div>` : ""}
    ${r.cancelReason ? `<div class="sx-card-meta">เหตุผลที่ยกเลิก: ${esc(r.cancelReason)}</div>` : ""}
    ${flowBar(r)}
    ${actionsOf(r) ? `<div class="sx-q">${actionsOf(r)}</div>` : ""}
  </div>`;
}

/* ---------- โหลดข้อมูล ---------- */
async function loadAll() {
  const [cfg, reqs, models, tech] = await Promise.all([
    api(`/api/setup/config?zone=${encodeURIComponent(ZONE)}`),
    api(`/api/setup/reqs?zone=${encodeURIComponent(ZONE)}`),
    api(`/api/setup/models?zone=${encodeURIComponent(ZONE)}`),
    api(`/api/setup/tech?zone=${encodeURIComponent(ZONE)}`).catch(() => null),
  ]);
  if (tech) { TECH = tech.tech || null; setModelAlarm(tech.modelAlarm); }
  if (cfg && cfg.machines) CFG = cfg;
  if (Array.isArray(reqs)) REQS = reqs;
  if (Array.isArray(models)) { MODELS = {}; models.forEach((m) => { MODELS[mKey(m.model)] = m; }); }
  fillLists();
}
function fillLists() {
  const opt = (arr) => [...new Set(arr.filter(Boolean))].slice(0, 300).map((v) => `<option value="${esc(v)}">`).join("");
  const ms = Object.values(MODELS);
  $("modelList").innerHTML = opt(ms.map((m) => m.model));
  $("pcbList").innerHTML = opt(ms.map((m) => m.pcbName));
  $("custList").innerHTML = opt(ms.map((m) => m.customer));
  $("nameList").innerHTML = opt([lsGet("su_name"), ...(CFG.names || [])]);
  const hm = $("hMachine");
  if (hm.options.length <= 1) hm.innerHTML += CFG.machines.map((m) => `<option value="${esc(m.code)}">${esc(m.name)}</option>`).join("");
  ["scMachine", "mlMachine"].forEach((id) => {
    const sm = $(id);
    if (sm.options.length <= 1) sm.innerHTML += CFG.machines.map((m) => `<option value="${esc(m.code)}">${esc(m.name)}</option>`).join("");
  });
}

/* ---------- กระดิ่ง: งานที่ "คนที่เปิดจออยู่" ต้องทำ ----------
 * ช่าง = รอรับงาน + รอเช็คหลังใช้งาน · หัวหน้า/ENG = + รออนุมัติ · Production (ไม่ได้ล็อกอิน) = รอตรวจรับ
 * นับเพิ่มขึ้นเมื่อไร = เสียงเตือน 2 ที (เบราว์เซอร์ยอมให้มีเสียงหลังจากมีคนแตะหน้าจอแล้วครั้งหนึ่ง) */
let bellLast = -1, audioCtx = null;
/* ใบใหม่ของเครื่องที่รุ่นเก่ายังรอเช็คหลังใช้งาน = ซ่อนไว้ก่อน (31 ต.ค. 2026 หน้างาน: "ให้ซ่อนอันใหม่ก่อน หลังทำ after use เสร็จก็ขึ้นให้ทำอันต่อไปเลย")
 * server ก็ไม่ให้รับงานใบนั้นจนกว่าใบเก่าจะเช็คเสร็จ (setup_req.js accept) · แถวใบเก่าบอกว่ามีใบถัดไปรออยู่ */
const afterOf = (r) => REQS.find((x) => x.machine === r.machine && x.id < r.id && x.status === "after");
const waitAfter = (r) => isTech() && r.status === "req" && !!afterOf(r);   // เฉพาะช่าง — Production เห็นรายการเหมือนเดิม ("ไม่ต้องยุ่งอะไรกับ PRODUCTION")
const nextOf = (r) => REQS.filter((x) => x.machine === r.machine && x.id > r.id && ["req", "setting", "confirm"].includes(x.status)).sort((a, b) => a.id - b.id)[0];
function myQueue() {
  if (isTech()) return REQS.filter((r) => (r.status === "req" && !waitAfter(r)) || r.status === "after" || (isLead() && r.status === "approve"));
  return REQS.filter((r) => r.status === "confirm");
}
function beep() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.28].forEach((t) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "sine"; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, audioCtx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + t + 0.22);
      o.connect(g).connect(audioCtx.destination);
      o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.24);
    });
  } catch {}
}
function updateBell() {
  const n = myQueue().length;
  $("navPendN").hidden = !n; $("navPendN").textContent = n;
  $("menuDot").hidden = !n; $("menuDot").textContent = n > 99 ? "99+" : n;
  document.title = (n ? `(${n}) ` : "") + "Setup Requisition — ใบขอ Setup";
  if (bellLast >= 0 && n > bellLast) beep();
  bellLast = n;
}

/* ---------- หน้าแรก = รายการใบ แบบหน้า Line Stop (5 ต.ค. 2026) ----------
 * หน้างาน: "Production Change Model ทำแบบ Line Stop นี่แหละ … แค่แบ่งในส่วนของ Engineer กับ Production"
 *          "ที่เรามีปัญหาคือมันยากในการใช้ … Line Stop รูปแบบมันดูง่าย"
 * → แถบกรองเครื่องบนสุด (ป้ายเล็ก = รุ่นที่ผลิตอยู่ · เลขมุม = ใบที่ค้าง) · ตัวเลขสรุป · ปุ่ม ＋ ขอเปลี่ยนรุ่น ·
 *   รายการใบเรียง "ใครต้องทำก่อน" (รอช่างรับ → รอตรวจรับ → รอเช็คหลังใช้ → รออนุมัติ → กำลัง Setup → กำลังผลิต → จบแล้ว)
 * ใบเดียวสองส่วน: บน 🏭 Production · ล่าง 🔧 Engineer (openNew / openEng)
 * ⚠ เดิม (รอบ 3 · 22 ก.ย.) หน้าแรกเป็นการ์ดเครื่องที่สแกนรุ่นลงในการ์ด — ถอดแล้ว (สำรอง: _bak/public/setup.js/*.bak_prelsstyle)
 *   เครื่องสแกนยิงลงช่อง "เปลี่ยนเป็นรุ่น" ในใบแทน · Enter = ไปช่องถัดไป ไม่ส่งเอง (ส่ง = กดปุ่ม) กันยิงผิดเครื่อง
 * ⚠ server / ขั้นตอน / สิทธิ์ ไม่ได้เปลี่ยนเลย (setup_req.js) — เปลี่ยนแค่หน้าตา */
let MFILTER = lsGet("su_mc");
const OPEN_ORDER = { req: 0, confirm: 1, after: 2, approve: 3, setting: 4, running: 5 };
// สีแถบซ้ายของแถว ยืมสถานะของ Line Stop: ส้ม = รอคน · ฟ้า = กำลังทำ · ม่วง = รอ Production · เขียว = ผลิต/จบ · เทา = ขั้นหลังผลิต
const ROW_ST = { req: "st-todo", setting: "st-wait", confirm: "st-qty", running: "st-done", after: "st-manual", approve: "st-manual", done: "st-done", cancelled: "st-manual su-r-off" };
function goLabel(r) {
  if (r.status === "confirm") return "ตรวจรับ ›";
  if (isTech() && r.status === "req") return "รับงาน ›";
  if (isTech() && r.status === "setting") return "กรอกผล ›";
  if (isTech() && r.status === "after") return "เช็คหลังใช้ ›";
  if (isLead() && r.status === "approve") return "อนุมัติ ›";
  return "ดู ›";
}
/* แถบกรองเครื่อง = ช่องค้นหา + dropdown (19 พ.ย. 2026 — หน้างาน: "ปรับให้ดีหน่อย กับทุก ZONE … พอมันเยอะมันจะรกและไม่เป็นระเบียบ"
 * → "เอาเป็น dropdown และช่องค้นหา" → "ให้ปรับทุก ZONE ทั้ง setup และ line stop") — กติกาเดียวกับตัวกรองเครื่องของ Line Stop
 * - ตัวเลือก = ชื่อเครื่อง · รุ่นที่ผลิตอยู่ · (N ใบค้าง) · พื้นที่เครื่องเยอะ (FIXTURE 260) แบ่ง optgroup "มีใบในรายการ" ไว้บนสุด
 * - พิมพ์ค้น (ชื่อ / รหัส / รุ่น) = กรองตัวเลือก (สร้าง <option> ใหม่ — <option hidden> ใช้ไม่ได้บน iOS) แล้วเลือกเครื่องแรกที่เจอให้เลย
 * - ช่องค้นหาสร้างครั้งเดียว — renderBoard() วาดซ้ำทุก SSE ห้ามทับช่องที่กำลังพิมพ์
 * ของเดิม (ชิปทีละเครื่อง): _bak/public/setup.js/setup.js.bak_pre_mcf_all_1119 */
let SU_MQ = "", SU_OPEN = {};
function suPick(code) { MFILTER = code; lsSet("su_mc", MFILTER); renderBoard(); }
function fillSuPick(fromSearch) {
  const sel = $("suMcPick");
  const q = SU_MQ.trim().toLowerCase();
  const mdl = (c) => (CFG.current[c] || {}).model || "";
  const hit = CFG.machines.filter((m) => !q || `${m.name} ${m.code} ${mdl(m.code)}`.toLowerCase().includes(q));
  const cnt = (c) => (c ? SU_OPEN[c] || 0 : Object.values(SU_OPEN).reduce((a, n) => a + n, 0));
  const opt = (code, label) => `<option value="${esc(code)}">${esc(label)}${cnt(code) ? ` (${cnt(code)} ใบค้าง)` : ""}</option>`;
  const one = (m) => opt(m.code, m.name + (mdl(m.code) ? " · " + mdl(m.code) : ""));
  let body;
  if (bigZone()) {
    const has = hit.filter((m) => REQS.some((r) => r.machine === m.code)), rest = hit.filter((m) => !has.includes(m));
    // ⚠ ตัวแปลอัตโนมัติ (I18N.auto) ไม่แปล attribute "label" ของ optgroup — แปลเองจาก I18N_DICT (มีเฉพาะตอนใช้ EN)
    const tr = (s) => (window.I18N_DICT && window.I18N_DICT[s]) || s;
    body = (has.length ? `<optgroup label="${esc(tr("มีใบในรายการ"))}">${has.map(one).join("")}</optgroup>` : "")
      + (rest.length ? `<optgroup label="${esc(tr("เครื่องอื่นในพื้นที่นี้"))}">${rest.map(one).join("")}</optgroup>` : "");
  } else body = hit.map(one).join("");
  sel.innerHTML = (q ? "" : opt("", "ทุกเครื่อง")) + (body || `<option value="" disabled>ไม่พบเครื่องที่ค้น</option>`);
  if (fromSearch && q && hit.length && !hit.some((m) => m.code === MFILTER)) return suPick(hit[0].code);
  sel.value = MFILTER;
  if (sel.value !== MFILTER) sel.selectedIndex = -1;          // ค้นอยู่แล้วเครื่องที่ดูไม่อยู่ในผล = ไม่โชว์ชื่อผิดตัว
  sel.classList.toggle("on", !!MFILTER);
}
function drawFilter() {
  SU_OPEN = {};
  REQS.forEach((r) => { if (OPEN_ORDER[r.status] !== undefined && r.status !== "running" && !waitAfter(r)) SU_OPEN[r.machine] = (SU_OPEN[r.machine] || 0) + 1; });
  if (!$("suMcQ")) {
    $("suFilter").innerHTML = `<label class="ls-mcq"><span aria-hidden="true">🔍</span>
        <input type="search" id="suMcQ" placeholder="ค้นหาเครื่อง" autocomplete="off" aria-label="ค้นหาเครื่อง" /></label>
      <select class="ls-mcpick" id="suMcPick" aria-label="เลือกเครื่อง"></select>`;
    $("suMcQ").value = SU_MQ;
    $("suMcQ").oninput = () => { SU_MQ = $("suMcQ").value; fillSuPick(true); };
    $("suMcPick").onchange = (ev) => { if (ev.target.value || !SU_MQ.trim()) suPick(ev.target.value); };
  }
  fillSuPick(false);
}
function rowHtml(r) {
  const s = ST[r.status] || { ic: "", th: r.status };
  const p = r.prod || {}, t = r.times || {}, pe = r.people || {};
  const at = new Date(t.reqAt || r.created_at);
  const wait = { req: t.reqAt, setting: t.acceptAt, confirm: t.finishAt, after: t.endAt || t.afterAt, approve: t.afterAt }[r.status];
  const mine = myQueue().some((x) => x.id === r.id);
  const meta = [r.groupName && esc(r.groupName), p.pcbName && `PCB ${esc(p.pcbName)}`, p.customer && esc(p.customer), `✍️ ${esc(p.requestBy)}`,
    pe.acceptBy && `🔧 ${esc(pe.acceptBy)}`, `#${r.id}`].filter(Boolean).map((x) => `<span>${x}</span>`).join("");
  return `<button type="button" class="ls-row ${ROW_ST[r.status] || ""}${mine ? " su-mine" : ""}" data-view-id="${r.id}">
    <span class="ls-t"><b>${hhmm(at)}</b><small>${at.getDate()} ${TH_MON[at.getMonth()]}</small></span>
    <span class="ls-m">
      <span class="ls-l1"><b class="ls-mc">🔀 ${esc(r.machineName || r.machine)}</b><span class="sx-pill su-pill su-pill-${r.status}">${s.ic} ${esc(s.th)}</span>${wait ? `<span class="ls-dur">รอมา ${esc(ago(wait))}</span>` : ""}</span>
      <span class="ls-issue su-mdl-l">${esc(p.fromModel || "—")} → <b>${esc(p.toModel)}</b></span>
      <span class="ls-l3">${meta}</span>
      ${r.rejectNote && r.status === "after" ? `<span class="su-reject">↩ ENG ตีกลับ: ${esc(r.rejectNote)}</span>` : ""}
      ${r.cancelReason ? `<span class="ls-l3">เหตุผลที่ยกเลิก: ${esc(r.cancelReason)}</span>` : ""}
      ${r.status === "after" && nextOf(r) ? `<span class="su-next">⏭ ใบถัดไป #${nextOf(r).id} → <b>${esc(nextOf(r).prod.toModel)}</b> รออยู่ — เช็คหลังใช้เสร็จแล้วขึ้นให้ทำต่อเลย</span>` : ""}
    </span>
    <span class="ls-go">${goLabel(r)}</span>
  </button>`;
}
function renderBoard() {
  if (MFILTER && !CFG.machines.some((m) => m.code === MFILTER)) MFILTER = "";
  drawFilter();
  const all = REQS.filter((r) => (!MFILTER || r.machine === MFILTER) && !waitAfter(r));
  const rows = all.filter((r) => !$("suOnlyOpen").checked || !["done", "cancelled"].includes(r.status))
    .sort((a, b) => (OPEN_ORDER[a.status] ?? 9) - (OPEN_ORDER[b.status] ?? 9) || b.id - a.id);
  const n = (...st) => all.filter((r) => st.includes(r.status)).length;
  const q = myQueue();
  const who = isTech() ? (isLead() ? "หัวหน้า / ENG" : "ช่าง") : "Production";
  $("suStatus").innerHTML = (q.length ? `<b class="su-q-on">🔔 มีงานรอ${who === "Production" ? "คุณตรวจรับ" : "คุณ"} ${q.length} ใบ</b> · ` : "")
    + `<span class="ls-st-i">✍️</span> Production ขอเปลี่ยนรุ่น (ส่วนบน) · ช่างเปิดใบเดิมแล้วกรอกผล Setup (ส่วนล่าง) — แทนใบ Setup Requisition`;
  $("suSum").innerHTML = `
    <div class="ls-kpi${n("req") ? " warn" : " ok"}"><b>${n("req")}</b><span>รอช่างรับงาน</span></div>
    <div class="ls-kpi"><b>${n("setting")}</b><span>ช่างกำลัง Setup</span></div>
    <div class="ls-kpi${n("confirm") ? " warn" : ""}"><b>${n("confirm")}</b><span>รอ Production ตรวจรับ</span></div>
    <div class="ls-kpi"><b>${n("after", "approve")}</b><span>รอเช็คหลังใช้ / ENG อนุมัติ</span></div>`;
  $("suList").innerHTML = rows.map(rowHtml).join("")
    || `<div class="sx-empty${all.length ? " sx-empty-ok" : ""}">${all.length ? "✅ ไม่มีใบที่ค้างอยู่" : "ยังไม่มีใบขอเปลี่ยนรุ่น — กด ＋ ขอเปลี่ยนรุ่น"}</div>`;
}
/* ป้ายสถานะช่าง — ปุ่มกดค้าง 3 ปุ่มที่โต๊ะช่าง (🔴 ไม่ว่าง · 🟡 กำลังเปลี่ยน · 🟢 พร้อมทำงาน) ผ่านบอร์ด ESP32
 * Production เห็นก่อนกดขอ ว่าช่างว่างไหม · บอร์ดเงียบเกิน 30 วิ = บอกว่าขาดการติดต่อ (ไม่โชว์สถานะเก่าเหมือนเป็นของจริง) */
const TECH_IC = { busy: "🔴", changing: "🟡", ready: "🟢", none: "⚪" };
function renderTech() {
  const el = $("suTech"); if (!el) return;
  if (!TECH) { el.hidden = true; return; }
  el.hidden = false;
  const at = TECH.at ? hhmm(new Date(TECH.at)) : "";
  el.className = "su-tech " + (TECH.online ? "su-tech-" + TECH.state : "su-tech-off");
  el.innerHTML = TECH.online
    ? `<span class="su-tech-ic">${TECH_IC[TECH.state] || "⚪"}</span><span>ช่าง: <b>${esc(TECH.label)}</b>${at ? ` <small>ตั้งแต่ ${at} น.</small>` : ""}</span>`
      + (TECH.conflict ? `<small class="su-tech-warn">กดค้างหลายปุ่ม — ใช้ปุ่มที่กดล่าสุด</small>` : "")
    : `<span class="su-tech-ic">⚠️</span><span>ปุ่มสถานะช่างขาดการติดต่อ <small>(ล่าสุด: ${esc(TECH.label)}${at ? ` ${at} น.` : ""})</small></span>`;
}
setInterval(async () => {              // บอร์ดดับไม่มี SSE บอก — ถามเองทุก 30 วิ
  try { const j = await api(`/api/setup/tech?zone=${encodeURIComponent(ZONE)}`); TECH = j.tech || null; renderTech(); setModelAlarm(j.modelAlarm); } catch {}
}, 30000);
/* ICT รันรุ่นไม่ตรงใบ Setup (4 พ.ย. 2026) — ตรง = ไม่ขึ้นอะไร · ไม่ตรง = แถบแดง + เสียงครั้งเดียวต่อคู่รุ่น */
let modelAlarmKey = "";
function setModelAlarm(a) {
  const el = $("suModelAlarm"); if (!el) return;
  el.hidden = !a;
  const key = a ? `${a.id}|${a.running}` : "";
  if (a) el.innerHTML = `<b>🚨 ICT รันรุ่นไม่ตรงใบ Setup</b> เครื่องรัน <b>${esc(a.running)}</b> · ใบ Setup #${esc(a.id)} ขอ <b>${esc(a.expect)}</b> <small>ชิ้นล่าสุด ${esc(String(a.last).slice(11, 16))}</small>`;
  if (key && key !== modelAlarmKey) beep();
  modelAlarmKey = key;
}
function initBoard() {
  $("suOnlyOpen").checked = lsGet("su_only") === "1";
  $("suOnlyOpen").onchange = () => { lsSet("su_only", $("suOnlyOpen").checked ? "1" : ""); renderBoard(); };
  $("suAdd").onclick = () => openNew(MFILTER);
}

/* ---------- ประวัติ ---------- */
let HIST = [];
async function loadHistory() {
  const q = new URLSearchParams({ zone: ZONE, all: "1" });
  if ($("hFrom").value) q.set("from", $("hFrom").value);
  if ($("hTo").value) q.set("to", $("hTo").value);
  if ($("hMachine").value) q.set("machine", $("hMachine").value);
  HIST = await api("/api/setup/reqs?" + q.toString());
  renderHistory();
}
function renderHistory() {
  const k = $("hSearch").value.trim().toLowerCase();
  const list = (HIST || []).filter((r) => !k || [r.prod.fromModel, r.prod.toModel, r.prod.pcbName, r.prod.customer,
    r.prod.requestBy, r.people.acceptBy, r.machineName].join(" ").toLowerCase().includes(k));
  $("hList").innerHTML = list.map(card).join("") || `<div class="sx-empty">ไม่พบใบขอ Setup ในช่วงนี้</div>`;
}

/* ---------- รุ่นที่จำไว้ ---------- */
function renderModels() {
  const k = $("mSearch").value.trim().toLowerCase();
  const list = Object.values(MODELS).filter((m) => !k || [m.model, m.pcbName, m.customer].join(" ").toLowerCase().includes(k));
  $("mList").innerHTML = list.map((m) => {
    const eng = Object.entries(m.eng || {}).map(([f, e]) =>
      `<span class="su-eng-mem"><b>${esc(f)}</b> ${esc([e.fixtureName, e.sn && "S/N " + e.sn, e.programName, e.rev && "Rev. " + e.rev, e.swVersion && "SW " + e.swVersion].filter(Boolean).join(" · "))}</span>`).join("");
    return `<div class="su-model">
      <div class="su-model-h"><b>${esc(m.model)}</b><span>ใช้ ${m.count || 0} ครั้ง · ล่าสุด ${esc(fmtAt(m.lastAt))}</span>
        ${isLead() ? `<button type="button" class="su-del" data-del-model="${esc(m.model)}" title="ลบรุ่นนี้ออกจากรายการที่จำไว้">🗑</button>` : ""}</div>
      <div class="su-model-b">PCB <b>${esc(m.pcbName || "—")}</b> · Customer <b>${esc(m.customer || "—")}</b></div>
      ${eng ? `<div class="su-model-e">${eng}</div>` : ""}
    </div>`;
  }).join("") || `<div class="sx-empty">ยังไม่มีรุ่นที่จำไว้ — ขอ Setup ครั้งแรกแล้วระบบจะเริ่มจำ</div>`;
}

/* ---------- ปฏิทินรุ่น (30 ต.ค. 2026 — หน้างาน: "ทำให้มีปฏิทินได้ไหม จะได้รู้ว่าวันนี้รัน MODEL อะไรไปบ้าง") ----------
 * ช่วงผลิตของใบ = Production ตรวจรับ (confirmAt) → จบการผลิต (endAt) · ยังผลิตอยู่ = ถึงตอนนี้ — กติกาเดียวกับ runOf() ใน setup_req.js
 * ขอจาก server เฉพาะใบที่ผลิตคาบเกี่ยว 6 สัปดาห์ที่ปฏิทินโชว์ (runFrom/runTo) — รุ่นที่เริ่มเดือนก่อนแล้วยังผลิตอยู่ก็ติดมา · ข้ามเที่ยงคืน = ขึ้นทั้งสองวัน
 * รอบ 2 (30 ต.ค. 2026): "ทำให้เป็น เช่น 01-900453-00-00 แล้วข้างในค่อยเป็นใบ Setup" — ช่อง/รายการของวันจัดกลุ่มตาม "รุ่น" (byModel)
 *   สีช่อง = รุ่น (mColor) · ใต้รุ่น = ใบ Setup ของแต่ละเครื่อง (แถบสี = เครื่อง) · กดหัวรุ่น = ไปรายการรุ่นของรุ่นนั้น */
const SC_COLORS = ["#2563eb", "#16a34a", "#d97706", "#7c3aed", "#db2777", "#0891b2", "#65a30d", "#dc2626", "#475569", "#9333ea"];
const TH_MONTH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const scColor = (code) => { const i = CFG.machines.findIndex((m) => m.code === code); return SC_COLORS[Math.max(0, i) % SC_COLORS.length]; };
// สีประจำรุ่น — ได้สีเดิมทุกครั้งทุกหน้า (hash ชื่อรุ่น)
const mColor = (model) => { let h = 0; for (const c of String(model || "")) h = (h * 31 + c.charCodeAt(0)) >>> 0; return SC_COLORS[h % SC_COLORS.length]; };
const SC = { m: null, sel: "", list: [] };
function scRun(r) {
  const t = r.times || {};
  if (!t.confirmAt) return null;
  const live = !t.endAt && r.status === "running";
  return { s: new Date(t.confirmAt), e: new Date(t.endAt || (live ? Date.now() : t.afterAt || t.approveAt || t.confirmAt)), live };
}
const dayOf = (key) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
// ใบที่ช่วงผลิตคาบเกี่ยว [a, b) เรียงตามเวลาเริ่ม
const runsIn = (list, a, b) => (list || []).map((r) => ({ r, x: scRun(r) }))
  .filter((o) => o.x && o.x.s < b && (o.x.e > a || o.x.s >= a)).sort((p, q) => p.x.s - q.x.s);
const scOnDay = (key) => runsIn(SC.list, dayOf(key), addDays(dayOf(key), 1));
// จัดกลุ่มตามรุ่น — รุ่นเดียวผลิตหลายเครื่อง = 1 กลุ่ม ข้างในเป็นใบ Setup ของแต่ละเครื่อง
function byModel(rows) {
  const g = new Map();
  rows.forEach((o) => { const k = o.r.prod.toModel || "—"; if (!g.has(k)) g.set(k, []); g.get(k).push(o); });
  return [...g.entries()].map(([model, items]) => ({ model, items, mcs: [...new Set(items.map((o) => o.r.machine))] }));
}
const durTxt = (ms) => { const mm = Math.max(0, Math.round(ms / 60000)); return mm < 60 ? `${mm} นาที` : `${Math.floor(mm / 60)} ชม. ${mm % 60} นาที`; };
const dLabel = (d) => `${d.getDate()} ${TH_MON[d.getMonth()]} ${d.getFullYear() + 543}`;
async function loadCal() {
  if (!SC.m) { const d = new Date(); SC.m = new Date(d.getFullYear(), d.getMonth(), 1); }
  if (!SC.sel) SC.sel = ymd(new Date());
  const start = new Date(SC.m.getFullYear(), SC.m.getMonth(), 1 - SC.m.getDay());
  const q = new URLSearchParams({ zone: ZONE, runFrom: ymd(start), runTo: ymd(addDays(start, 41)) });
  if ($("scMachine").value) q.set("machine", $("scMachine").value);
  SC.list = await api("/api/setup/reqs?" + q.toString());
  renderCal();
}
function renderCal() {
  const y = SC.m.getFullYear(), m0 = SC.m.getMonth();
  $("scTitle").textContent = `${TH_MONTH_FULL[m0]} ${y + 543}`;
  const start = new Date(y, m0, 1 - SC.m.getDay());
  const today = ymd(new Date());
  let html = "";
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i), key = ymd(d);
    const gs = byModel(scOnDay(key));
    const shown = gs.slice(0, 4), more = gs.length - shown.length;
    html += `<div class="cal-cell${d.getMonth() !== m0 ? " other" : ""}${key === today ? " today" : ""}${d.getDay() === 0 ? " sun" : ""}${key === SC.sel ? " su-cal-sel" : ""}" data-sc-day="${key}">
      <div class="cal-date">${d.getDate()}</div>
      <div class="cal-events">${shown.map((g) => `<div class="cal-ev" style="background:${mColor(g.model)}"
          title="${esc(g.model)} · ${esc(g.mcs.map((c) => (CFG.machines.find((m) => m.code === c) || {}).name || c).join(", "))}">${esc(g.model)}${g.mcs.length > 1 ? ` ×${g.mcs.length}` : ""}</div>`).join("")}
        ${more > 0 ? `<div class="cal-more">+${more} อื่นๆ</div>` : ""}</div></div>`;
  }
  $("scGrid").innerHTML = html;
  renderCalDay();
}
// แถวใบ Setup หนึ่งใบในรายการของวัน — ใต้หัวรุ่น จึงเด่นที่ "เครื่อง" (รุ่นอยู่บนหัวกลุ่มแล้ว)
function sheetRow(r, x, a, b) {
  const s = a && x.s < a ? a : x.s, e = b && x.e > b ? b : x.e;
  const from = a && x.s < a ? `ต่อจาก ${fmtAt(x.s.toISOString())}` : hhmm(x.s);
  const to = x.live ? `<span class="su-day-live">กำลังผลิต</span>` : b && x.e > b ? `ต่อถึง ${fmtAt(x.e.toISOString())}` : hhmm(x.e);
  return `<button type="button" class="su-day-row" data-view-id="${r.id}">
    <i class="su-day-bar" style="background:${scColor(r.machine)}"></i>
    <span class="su-day-m">${esc(r.machineName || r.machine)}<small>ใบ Setup #${r.id}</small></span>
    <span class="su-day-t">${from} – ${to}</span>
    <span class="su-day-s">${a ? "ในวันนี้ " + durTxt(e - s) + " · " : ""}${esc((ST[r.status] || {}).th || r.status)}</span>
  </button>`;
}
function renderCalDay() {
  const key = SC.sel, a = dayOf(key), b = addDays(a, 1);
  const gs = byModel(scOnDay(key));
  const isToday = key === ymd(new Date());
  const n = gs.reduce((t, g) => t + g.items.length, 0);
  $("scDay").innerHTML = `<div class="su-day-h"><b>${isToday ? "วันนี้ · " : ""}${dLabel(a)}</b>
      <span>${gs.length ? `รัน ${gs.length} รุ่น · ใบขอ Setup ${n}` : ""}</span></div>
    ${gs.map((g) => {
      const p = g.items[0].r.prod || {};
      return `<div class="su-dg">
        <button type="button" class="su-dg-h" data-go-model="${esc(g.model)}" data-go-day="${key}" title="ดูรุ่นนี้ในรายการรุ่น">
          <i class="su-dg-dot" style="background:${mColor(g.model)}"></i>
          <span class="su-dg-m">${esc(g.model)}</span>
          <span class="su-dg-n">${g.mcs.length} เครื่อง</span>
          ${p.pcbName || p.customer ? `<span class="su-dg-s">${[p.pcbName && "PCB " + esc(p.pcbName), esc(p.customer || "")].filter(Boolean).join(" · ")}</span>` : ""}
        </button>
        <div class="su-dg-list">${g.items.map(({ r, x }) => sheetRow(r, x, a, b)).join("")}</div>
      </div>`;
    }).join("") || `<div class="su-day-empty">${isToday ? "วันนี้ยังไม่มีรุ่นที่ผลิต" : "ไม่มีรุ่นที่ผลิตในวันนี้"}</div>`}`;
}
function initCal() {
  const go = (m) => { SC.m = m; loadCal().catch((e) => niceAlert({ title: "โหลดปฏิทินไม่สำเร็จ", message: e.message })); };
  $("scPrev").onclick = () => go(new Date(SC.m.getFullYear(), SC.m.getMonth() - 1, 1));
  $("scNext").onclick = () => go(new Date(SC.m.getFullYear(), SC.m.getMonth() + 1, 1));
  $("scToday").onclick = () => { const d = new Date(); SC.sel = ymd(d); go(new Date(d.getFullYear(), d.getMonth(), 1)); };
  $("scMachine").onchange = () => go(SC.m);
  $("scExport").onclick = () => openExport({ mode: "day", day: SC.sel, month: SC.sel.slice(0, 7), machine: $("scMachine").value, model: "" });
  $("scGrid").addEventListener("click", (e) => {
    const c = e.target.closest("[data-sc-day]"); if (!c) return;
    SC.sel = c.dataset.scDay;
    const d = dayOf(SC.sel);
    if (d.getMonth() !== SC.m.getMonth()) return go(new Date(d.getFullYear(), d.getMonth(), 1));   // วันของเดือนข้าง ๆ = ไปเดือนนั้น
    renderCal();
    if (matchMedia("(max-width: 1199px)").matches) $("scDay").scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
  // หัวรุ่น → รายการรุ่นของรุ่นนั้น เดือนของวันที่เลือก
  $("scDay").addEventListener("click", (e) => {
    const h = e.target.closest("[data-go-model]"); if (!h) return;
    const d = dayOf(h.dataset.goDay);
    ML.y = d.getFullYear(); ML.mo = d.getMonth() + 1; ML.model = h.dataset.goModel; $("mlQ").value = "";
    showView("mlist");
  });
}

/* ---------- รายการรุ่น (30 ต.ค. 2026 — หน้างาน: "คล้ายๆ รายการใน DAILY อ่ะ แต่เป็น MODEL แทน แล้วจะได้โหลดไฟล์ได้ว่าจะโหลดรายเดือนหรือวัน") ----------
 * ชั้นเดียวกับรายการทั้งหมดของ Daily (คลาส mo-card / rec-card / mx-table ของ style.css):
 *   ไม่เลือกเดือน = การ์ดเดือน · เลือกเดือน (หรือพิมพ์ค้น) = การ์ดรุ่น · กดรุ่น = ตารางเครื่อง × วัน + รายการใบ Setup ของรุ่นนั้น
 * ข้อมูลทั้งปีครั้งเดียว (runFrom/runTo ทั้งปี) แล้วกรองในหน้า · ใบที่ผลิตคร่อมเดือน = นับทั้งสองเดือน */
const ML = { y: 0, mo: 0, model: "", list: [], ly: 0, lm: null };
const mRange = (y, mo) => (mo ? [new Date(y, mo - 1, 1), new Date(y, mo, 1)] : [new Date(y, 0, 1), new Date(y + 1, 0, 1)]);
// วันที่ (YYYY-MM-DD) ที่ใบนี้ผลิตอยู่ ภายในช่วง [a, b)
function runDays(x, a, b) {
  const out = [];
  const s = x.s < a ? a : x.s, e = x.e > b ? b : x.e;
  for (let d = new Date(s.getFullYear(), s.getMonth(), s.getDate()); d <= e && d < b; d = addDays(d, 1)) out.push(ymd(d));
  return out;
}
function syncMlSel() {
  const ys = $("mlYear"), now = new Date().getFullYear();
  if (!ys.options.length) for (let y = now; y >= 2026; y--) ys.innerHTML += `<option value="${y}">${y + 543}</option>`;
  const ms = $("mlMonth");
  if (ms.options.length <= 1) ms.innerHTML += TH_MONTH_FULL.map((t, i) => `<option value="${i + 1}">${t}</option>`).join("");
  ys.value = String(ML.y); ms.value = String(ML.mo);
}
async function loadMList() {
  if (!ML.y) { const d = new Date(); ML.y = d.getFullYear(); ML.mo = d.getMonth() + 1; }
  syncMlSel();
  const q = new URLSearchParams({ zone: ZONE, runFrom: `${ML.y}-01-01`, runTo: `${ML.y}-12-31` });
  if ($("mlMachine").value) q.set("machine", $("mlMachine").value);
  ML.list = await api("/api/setup/reqs?" + q.toString());
  renderMList();
}
function renderMList() {
  const k = $("mlQ").value.trim().toLowerCase();
  const hit = (r) => !k || [r.prod.toModel, r.prod.pcbName, r.prod.customer].join(" ").toLowerCase().includes(k);
  const [a, b] = mRange(ML.y, ML.mo);
  const rows = runsIn(ML.list.filter(hit), a, b);
  $("mlBody").innerHTML = ML.model ? mlModel(rows.filter((o) => o.r.prod.toModel === ML.model), a, b)
    : ML.mo || k ? mlModels(rows, a, b) : mlMonths();
  // ตารางเครื่อง × วัน เลื่อนไปคอลัมน์วันนี้เอง (ท่าเดียวกับตาราง Daily — mxScrollToNow)
  const sc = $("mlBody").querySelector(".mx-scroll"), now = sc && sc.querySelector(".mx-date-now");
  if (now) sc.scrollLeft = Math.max(0, now.offsetLeft - sc.clientWidth + now.offsetWidth + 40);
}
function mlMonths() {
  const cards = [];
  for (let mo = 12; mo >= 1; mo--) {
    const [a, b] = mRange(ML.y, mo);
    const rows = runsIn(ML.list, a, b);
    if (!rows.length) continue;
    const gs = byModel(rows);
    const live = rows.filter((o) => o.x.live).length;
    cards.push(`<div class="mo-card" data-ml-mo="${mo}">
      <div class="mo-name">${TH_MONTH_FULL[mo - 1]}</div>
      <div class="mo-stats">
        <span class="mo-stat"><b>${gs.length}</b> รุ่น</span>
        <span class="mo-stat"><b>${rows.length}</b> ใบ Setup</span>
        <span class="mo-stat"><b>${new Set(rows.map((o) => o.r.machine)).size}</b> เครื่อง</span>
        ${live ? `<span class="mo-stat rc-ok">กำลังผลิต ${live}</span>` : ""}
      </div>
      <span class="mo-go">ดูรุ่น →</span>
    </div>`);
  }
  return cards.length ? `<div class="mo-hint">ปี ${ML.y + 543} · เลือกเดือนที่ต้องการดู</div><div class="rec-cards mo-cards">${cards.join("")}</div>`
    : `<div class="rec-empty">ยังไม่มีรุ่นที่ผลิตในปี ${ML.y + 543}</div>`;
}
function mlModels(rows, a, b) {
  const back = ML.mo ? `<div class="mx-head-bar"><button type="button" class="rec-back" data-ml-back="mo">← กลับเลือกเดือน</button>
    <span class="mx-title">${TH_MONTH_FULL[ML.mo - 1]} ${ML.y + 543}</span></div>` : "";
  if (!rows.length) return back + `<div class="rec-empty">ไม่มีรุ่นที่ผลิตในช่วงที่เลือก</div>`;
  const gs = byModel(rows).sort((p, q) => q.items[q.items.length - 1].x.s - p.items[p.items.length - 1].x.s);   // ผลิตล่าสุดก่อน
  return back + `<div class="rec-cards">${gs.map((g) => {
    const p = g.items[0].r.prod || {};
    const days = new Set(g.items.flatMap((o) => runDays(o.x, a, b)));
    const live = g.items.filter((o) => o.x.live).length;
    const first = g.items[0].x.s, last = g.items.reduce((t, o) => (o.x.e > t ? o.x.e : t), g.items[0].x.e);
    return `<div class="rec-card" data-ml-model="${esc(g.model)}">
      <div class="rc-bar" style="background:${mColor(g.model)}"></div>
      <div class="rc-body">
        <div class="rc-name" style="color:${mColor(g.model)}">${esc(g.model)}</div>
        ${p.pcbName || p.customer ? `<div class="su-ml-sub">${[p.pcbName && "PCB " + esc(p.pcbName), esc(p.customer || "")].filter(Boolean).join(" · ")}</div>` : ""}
        <div class="rc-stats">
          <span class="rc-stat"><b>${g.mcs.length}</b> เครื่อง</span>
          <span class="rc-stat"><b>${g.items.length}</b> ใบ Setup</span>
          <span class="rc-stat"><b>${days.size}</b> วันที่ผลิต</span>
          <span class="rc-stat">${first.getDate()} ${TH_MON[first.getMonth()]} – ${live ? "ตอนนี้" : `${last.getDate()} ${TH_MON[last.getMonth()]}`}</span>
          ${live ? `<span class="rc-stat rc-ok">กำลังผลิต ${live}</span>` : ""}
        </div>
      </div>
      <button type="button" class="rc-view" data-ml-model="${esc(g.model)}">ดูใบ Setup →</button>
    </div>`;
  }).join("")}</div>`;
}
function mlModel(rows, a, b) {
  const head = `<div class="mx-head-bar"><button type="button" class="rec-back" data-ml-back="model">← กลับดูทุกรุ่น</button>
    <span class="mx-title" style="color:${mColor(ML.model)}">${esc(ML.model)}</span>
    <span class="mx-sub">${ML.mo ? `${TH_MONTH_FULL[ML.mo - 1]} ${ML.y + 543}` : `ปี ${ML.y + 543}`}${rows.length ? ` · ใบ Setup ${rows.length} · ${new Set(rows.map((o) => o.r.machine)).size} เครื่อง` : ""}</span>
    <button type="button" class="btn-export su-ml-xp" data-ml-xp="1">⬇ โหลดไฟล์รุ่นนี้</button></div>`;
  if (!rows.length) return head + `<div class="rec-empty">ไม่มีใบ Setup ของรุ่นนี้ในช่วงที่เลือก</div>`;
  const p = rows[0].r.prod || {};
  const info = p.pcbName || p.customer ? `<div class="su-ml-sub su-ml-info">${[p.pcbName && "PCB " + esc(p.pcbName), p.customer && "Customer " + esc(p.customer)].filter(Boolean).join(" · ")}</div>` : "";
  // ตาราง: แถว = เครื่อง (ลำดับรายการเครื่อง) · คอลัมน์ = ทุกวันของเดือน (ตัดอนาคต) หรือ 12 เดือนถ้าดูทั้งปี — กฎกลาง "ช่วงที่ไม่มีต้องเห็น"
  const mcs = CFG.machines.map((m) => m.code).filter((c) => rows.some((o) => o.r.machine === c));
  rows.forEach((o) => { if (!mcs.includes(o.r.machine)) mcs.push(o.r.machine); });
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayKey = ymd(today);
  let cols;
  if (ML.mo) {
    cols = [];
    for (let d = new Date(a); d < b && d <= today; d = addDays(d, 1)) cols.push({ key: ymd(d), lbl: `${d.getDate()}/${d.getMonth() + 1}`, now: ymd(d) === todayKey, a: d, b: addDays(d, 1) });
  } else cols = TH_MON.map((t, i) => ({ key: i, lbl: t, now: ML.y === today.getFullYear() && i === today.getMonth(), a: new Date(ML.y, i, 1), b: new Date(ML.y, i + 1, 1) }));
  const nm = (c) => (CFG.machines.find((m) => m.code === c) || {}).name || c;
  const cell = (c, col) => {
    const hit = rows.filter((o) => o.r.machine === c && o.x.s < col.b && (o.x.e > col.a || o.x.s >= col.a));
    if (!hit.length) return `<span class="mx-none">·</span>`;
    if (!ML.mo) return `<span class="mx-val">${new Set(hit.flatMap((o) => runDays(o.x, col.a, col.b))).size} วัน</span>`;
    return hit.map((o) => `<button type="button" class="su-mx-run${o.x.live ? " live" : ""}" data-view-id="${o.r.id}" style="background:${scColor(c)}"
      title="ใบ Setup #${o.r.id} · ${hhmm(o.x.s)}${o.x.live ? " – กำลังผลิต" : ` – ${fmtAt(o.x.e.toISOString())}`}">#${o.r.id}</button>`).join("");
  };
  const table = `<div class="mx-scroll"><table class="mx-table"><thead><tr><th class="mx-item-col">เครื่อง</th>
      ${cols.map((col) => `<th class="mx-date${col.now ? " mx-date-now" : ""}"><span class="mx-dnum">${col.lbl}</span></th>`).join("")}</tr></thead>
    <tbody>${mcs.map((c) => `<tr><td class="mx-item-col"><i class="su-mx-dot" style="background:${scColor(c)}"></i>${esc(nm(c))}</td>
      ${cols.map((col) => `<td>${cell(c, col)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  // รายการใบ Setup ของรุ่นนี้ — กดแถว = เปิดใบ · 🖨️ = ใบจริง Excel ใบนั้น
  const list = `<div class="table-wrap su-ml-list"><table class="data-table"><thead><tr><th>ใบ</th><th>เครื่อง</th><th>เวลาขอ Setup</th><th>เริ่มผลิต (Setup เสร็จ)</th><th title="นับจากเวลาขอ Setup ถึงเริ่มผลิต">Change Over (เปลี่ยนรุ่น)</th><th>จบการผลิต</th><th title="นับจากเริ่มผลิตถึงจบการผลิต">เวลาผลิต</th>
      <th>สถานะ</th><th>ช่าง Setup</th><th>ผู้อนุมัติ</th><th></th></tr></thead><tbody>
    ${rows.slice().reverse().map(({ r, x }) => `<tr class="su-ml-tr" data-view-id="${r.id}"><td>#${r.id}</td><td>${esc(r.machineName || r.machine)}</td>
      <td>${fmtAt(r.times.reqAt)}</td><td>${fmtAt(x.s.toISOString())}</td><td>${durTxt(changeOverMs(r, x))}</td><td>${x.live ? `<span class="su-day-live">กำลังผลิต</span>` : fmtAt(x.e.toISOString())}</td>
      <td>${durTxt(x.e - x.s)}</td><td>${esc((ST[r.status] || {}).th || r.status)}</td>
      <td>${esc((r.eng || {}).setupBy || r.people.finishBy || "—")}</td><td>${esc(r.people.approveBy || "—")}</td>
      <td><button type="button" class="btn-ghost su-xls-one" data-xls-id="${r.id}" title="ใบ Setup จริง (Excel) ใบนี้">🖨️ Excel</button></td></tr>`).join("")}
    </tbody></table></div>`;
  return head + info + table + list;
}
function initMList() {
  $("mlYear").onchange = () => { ML.y = +$("mlYear").value; loadMList().catch((e) => niceAlert({ title: "โหลดรายการรุ่นไม่สำเร็จ", message: e.message })); };
  $("mlMachine").onchange = () => loadMList().catch((e) => niceAlert({ title: "โหลดรายการรุ่นไม่สำเร็จ", message: e.message }));
  $("mlMonth").onchange = () => { ML.mo = +$("mlMonth").value; renderMList(); };
  $("mlQ").addEventListener("input", () => { ML.model = ""; renderMList(); });
  $("mlExport").onclick = () => mlExport();
  $("mlBody").addEventListener("click", (e) => {
    const mo = e.target.closest("[data-ml-mo]");
    if (mo) { ML.mo = +mo.dataset.mlMo; $("mlMonth").value = String(ML.mo); return renderMList(); }
    const md = e.target.closest("[data-ml-model]");
    if (md) { ML.model = md.dataset.mlModel; renderMList(); $("mlBody").scrollIntoView({ block: "start" }); return; }
    const bk = e.target.closest("[data-ml-back]");
    if (bk) { if (bk.dataset.mlBack === "model") ML.model = ""; else { ML.mo = 0; $("mlMonth").value = "0"; } return renderMList(); }
    if (e.target.closest("[data-ml-xp]")) mlExport();
  });
}
// ปุ่มโหลดไฟล์ของรายการรุ่น — ช่วงตั้งต้น = เดือนที่ดูอยู่ (ทั้งปี = เดือนนี้) · ดูรุ่นเดียวอยู่ = เฉพาะรุ่นนั้น
function mlExport() {
  const now = new Date();
  const mo = ML.mo || (ML.y === now.getFullYear() ? now.getMonth() + 1 : 12);
  const month = `${ML.y}-${pad(mo)}`;
  const day = month === ymd(now).slice(0, 7) ? ymd(now) : `${month}-01`;
  openExport({ mode: "month", day, month, machine: $("mlMachine").value, model: ML.model });
}

/* ---------- โหลดไฟล์รายวัน / รายเดือน (30 ต.ค. 2026) ----------
 * สรุปรายการรุ่น = .csv ไฟล์เดียว (สร้างในหน้าเว็บ ไม่ต้องรอ Excel — มี BOM ให้ Excel อ่านไทยออก)
 * ใบ Setup จริง = /api/setup/:id/export ทีละใบตามลำดับ (server เปิด Excel เติมใบ ~10 วิ/ใบ) — หลายใบ = ถามก่อนพร้อมจำนวน (กติกาเดียวกับ Export ของ Daily)
 * ช่วง = ใบที่ "ผลิตอยู่" ในวัน/เดือนนั้น (runsIn เดียวกับปฏิทิน) · ตามตัวกรองเครื่อง + รุ่นที่ดูอยู่ */
const XP = { mode: "day", day: "", month: "", machine: "", model: "", rows: [], seq: 0 };
function xpRange() {
  if (XP.mode === "day") { const a = dayOf($("xpDay").value || ymd(new Date())); return [a, addDays(a, 1)]; }
  const [y, m] = ($("xpMonth").value || ymd(new Date()).slice(0, 7)).split("-").map(Number);
  return mRange(y, m);
}
function openExport(o) {
  Object.assign(XP, o);
  $("xpDay").value = XP.day; $("xpMonth").value = XP.month;
  const mc = XP.machine ? (CFG.machines.find((m) => m.code === XP.machine) || {}).name || XP.machine : "ทุกเครื่อง";
  $("xpScope").textContent = `${XP.model ? "รุ่น " + XP.model : "ทุกรุ่น"} · ${mc}`;
  xpMode(XP.mode);
  openModal("xpModal");
}
function xpMode(m) {
  XP.mode = m;
  document.querySelectorAll("[data-xp-mode]").forEach((b) => b.classList.toggle("active", b.dataset.xpMode === m));
  $("xpDay").classList.toggle("hidden", m !== "day");
  $("xpMonth").classList.toggle("hidden", m !== "month");
  xpCount();
}
async function xpCount() {
  const seq = ++XP.seq;
  const [a, b] = xpRange();
  $("xpCnt").textContent = "กำลังนับ…"; $("xpGo").disabled = true;
  try {
    const q = new URLSearchParams({ zone: ZONE, runFrom: ymd(a), runTo: ymd(addDays(b, -1)) });
    if (XP.machine) q.set("machine", XP.machine);
    const list = await api("/api/setup/reqs?" + q.toString());
    if (seq !== XP.seq) return;                                   // เปลี่ยนวันระหว่างรอ = ทิ้งผลเก่า
    XP.rows = runsIn(list.filter((r) => !XP.model || r.prod.toModel === XP.model), a, b);
    const gs = byModel(XP.rows);
    $("xpCnt").innerHTML = XP.rows.length ? `${XP.mode === "day" ? dLabel(a) : `${TH_MONTH_FULL[a.getMonth()]} ${a.getFullYear() + 543}`} · <b>${gs.length}</b> รุ่น · ใบ Setup <b>${XP.rows.length}</b>`
      : `ไม่มีรุ่นที่ผลิตในช่วงนี้`;
    $("xpXlsHint").textContent = XP.rows.length ? `${XP.rows.length} ไฟล์ · ทีละใบ ใบละราว 10 วินาที` : "ทีละใบ ใบละราว 10 วินาที";
    $("xpGo").disabled = !XP.rows.length;
  } catch (e) { if (seq === XP.seq) $("xpCnt").textContent = e.message; }
}
// Change Over ของใบนี้ = เวลาขอ Setup ถึงเริ่มผลิต (3 พ.ย. 2026 หน้างาน: "ปรับคำให้ดูเข้าใจง่ายว่านี่คืออะไร") · แถวใน Line Stop ของ AUTOMATION 1 รวม 4 ใบเป็นแถวเดียว
const changeOverMs = (r, x) => Math.max(0, x.s - new Date(r.times.reqAt));
function xpCsv(rows, tag) {
  const q = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
  const dt = (d) => `${ymd(d)} ${hhmm(d)}`;
  const head = ["ใบ Setup", "รุ่น (To model)", "จากรุ่น", "PCB name", "Customer", "เครื่อง", "เวลาขอ Setup", "เริ่มผลิต (Setup เสร็จ)",
    "Change Over เปลี่ยนรุ่น (นาที) = ขอ Setup ถึงเริ่มผลิต", "จบการผลิต", "เวลาผลิต (นาที) = เริ่มผลิตถึงจบการผลิต", "สถานะ",
    "ผู้ขอ", "ช่าง Setup", "ผู้ตรวจรับ", "ผู้เช็คหลังใช้งาน", "ผู้อนุมัติ"];
  const lines = [head.map(q).join(",")].concat(rows.map(({ r, x }) => {
    const p = r.prod || {}, pe = r.people || {};
    return [`#${r.id}`, p.toModel, p.fromModel, p.pcbName, p.customer, r.machineName || r.machine, dt(new Date(r.times.reqAt)), dt(x.s), Math.round(changeOverMs(r, x) / 60000), x.live ? "กำลังผลิต" : dt(x.e),
      Math.round((x.e - x.s) / 60000), (ST[r.status] || {}).th || r.status, p.requestBy, (r.eng || {}).setupBy || pe.finishBy,
      pe.confirmBy, pe.afterBy, pe.approveBy].map(q).join(",");
  }));
  const name = `ModelRun_${ZONE}_${tag}${XP.model ? "_" + XP.model.replace(/[\\/:*?"<>|]/g, "") : ""}.csv`;
  const url = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const el = document.createElement("a"); el.href = url; el.download = name; document.body.appendChild(el); el.click(); el.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return name;
}
async function xpGo() {
  const rows = XP.rows.slice();
  const sum = $("xpSum").checked, xls = $("xpXls").checked;
  if (!rows.length) return;
  if (!sum && !xls) return niceAlert({ icon: "⬇", title: "ยังไม่ได้เลือกไฟล์", message: "ติ๊กอย่างน้อย 1 อย่าง — สรุปรายการรุ่น หรือ ใบ Setup จริง" });
  if (xls && rows.length > 1) {
    const ok = await niceConfirm({ icon: "🖨️", title: `โหลดใบ Setup จริง ${rows.length} ไฟล์`,
      message: `ใบละราว 10 วินาที (รวมราว ${Math.max(1, Math.round(rows.length * 10 / 60))} นาที) ไฟล์จะทยอยลงมาทีละใบ\nถ้าเบราว์เซอร์ถาม "ดาวน์โหลดหลายไฟล์" ให้กดอนุญาต`,
      okText: `โหลด ${rows.length} ไฟล์` });
    if (!ok) return;
  }
  const [a] = xpRange();
  const tag = XP.mode === "day" ? ymd(a) : ymd(a).slice(0, 7);
  const btn = $("xpGo"), t0 = btn.textContent;
  btn.disabled = true;
  let okN = 0; const bad = [];
  try {
    if (sum) xpCsv(rows, tag);
    if (xls) for (let i = 0; i < rows.length; i++) {
      btn.textContent = `⏳ ใบที่ ${i + 1}/${rows.length}…`;
      try { await downloadSheet(rows[i].r); okN++; } catch (e) { bad.push(`#${rows[i].r.id} ${rows[i].r.machineName || rows[i].r.machine}: ${e.message}`); }
    }
  } finally { btn.disabled = false; btn.textContent = t0; }
  if (bad.length) niceAlert({ icon: "⚠️", title: `โหลดไม่สำเร็จ ${bad.length} ใบ`, message: xls ? `สำเร็จ ${okN} ใบ` : "", items: bad.slice(0, 12) });
  else toast(`⬇ โหลดแล้ว${sum ? " · สรุปรายการรุ่น" : ""}${xls ? ` · ใบ Setup ${okN} ไฟล์` : ""}`);
}
function initExport() {
  document.querySelectorAll("[data-xp-mode]").forEach((b) => { b.onclick = () => xpMode(b.dataset.xpMode); });
  $("xpDay").onchange = () => xpCount();
  $("xpMonth").onchange = () => xpCount();
  $("xpGo").onclick = () => xpGo();
}

/* พื้นที่ที่ยังขอ Setup ไม่ได้ (18 พ.ย. 2026) — waiting = รอใบจริง · elsewhere = เครื่องของพื้นที่นี้ขอที่พื้นที่อื่น (FCT → FIXTURE) */
function renderWait() {
  const to = CFG.elsewhere || "";
  document.body.classList.toggle("su-wait-on", !!(CFG.waiting || to));
  if (to) $("suWait").innerHTML = `<b>เครื่องของพื้นที่นี้ขอ Setup ที่พื้นที่ ${esc(to)}</b>
    <p>ช่าง Fixture เป็นผู้รับงาน Setup ของเครื่อง FCT ทุกเครื่อง</p>
    <a class="btn-primary su-wait-go" href="/setup?zone=${encodeURIComponent(to)}">ไปหน้าใบขอ Setup ›</a>`;
  else if (CFG.waiting) $("suWait").innerHTML = `<b>ยังไม่มีใบ Setup ของพื้นที่นี้</b>
    <p>เตรียมระบบไว้แล้ว ขอ Setup ได้เมื่อได้รับใบจริงของพื้นที่นี้</p>`;
}
function renderAll(force) {
  applyUser();
  renderWait();
  renderTech();
  updateBell();
  if (curView === "board") renderBoard(force);
  if (curView === "notify") loadNotify().catch((e) => niceAlert({ title: "โหลดการตั้งค่าไม่สำเร็จ", message: e.message }));
  if (curView === "history") loadHistory().catch((e) => niceAlert({ title: "โหลดประวัติไม่สำเร็จ", message: e.message }));
  if (curView === "models") renderModels();
  if (curView === "cal") loadCal().catch((e) => niceAlert({ title: "โหลดปฏิทินไม่สำเร็จ", message: e.message }));
  if (curView === "mlist") loadMList().catch((e) => niceAlert({ title: "โหลดรายการรุ่นไม่สำเร็จ", message: e.message }));
  if (curView === "prod") { renderProd(); loadProdCount(); }
}

/* ---------- โมดัล ---------- */
const modalDirty = {};
async function closeModal(id) {
  if (modalDirty[id]) {
    const ok = await niceConfirm({ icon: "⚠️", title: "ยังไม่ได้บันทึก", message: "ปิดแล้วข้อมูลที่กรอกไว้จะหาย", okText: "ปิดเลย", cancelText: "กรอกต่อ", danger: true });
    if (!ok) return;
  }
  modalDirty[id] = false;
  $(id).classList.add("hidden");
}
function openModal(id) { modalDirty[id] = false; $(id).classList.remove("hidden"); const b = $(id).querySelector(".modal-body"); if (b) b.scrollTop = 0; }

/* ถามชื่อ (Production ไม่ได้ล็อกอิน) — เติมชื่อที่เคยใช้ในเครื่องนี้ให้เลย แก้ได้ */
function askName({ icon = "✍️", title, message = "", okText = "ตกลง", reason = false, reasonLabel = "เหตุผล" }) {
  return new Promise((resolve) => {
    const box = document.createElement("div");
    box.className = "nice-modal";
    box.innerHTML = `<div class="nice-card su-ask">
      <div class="nice-head"><span class="nice-icon">${icon}</span><span class="nice-title">${esc(title)}</span></div>
      ${message ? `<div class="nice-msg">${esc(message)}</div>` : ""}
      ${realMe() ? `<div class="su-ask-me">ในนาม <b>${esc(myName())}</b></div>`
        : `<div class="su-ask-f"><span>ชื่อ</span><input type="text" class="su-ask-name" list="nameList" value="${esc(myName())}" autocomplete="off" /></div>`}
      ${reason ? `<div class="su-ask-f"><span>${esc(reasonLabel)}</span><textarea class="su-ask-why" rows="2"></textarea></div>` : ""}
      <div class="su-ask-err"></div>
      <div class="nice-btns"><button type="button" class="nice-cancel">ยกเลิก</button><button type="button" class="nice-ok">${esc(okText)}</button></div>
    </div>`;
    document.body.appendChild(box);
    const nm = box.querySelector(".su-ask-name"), why = box.querySelector(".su-ask-why");
    const finish = (v) => { box.remove(); resolve(v); };
    box.querySelector(".nice-cancel").onclick = () => finish(null);
    box.querySelector(".nice-ok").onclick = () => {
      const by = realMe() ? myName() : nm.value.trim();
      if (!by) { box.querySelector(".su-ask-err").textContent = "ใส่ชื่อก่อน"; nm.focus(); return; }
      if (!realMe()) lsSet("su_name", by);
      finish({ by, reason: why ? why.value.trim() : "" });
    };
    setTimeout(() => (nm || why || box.querySelector(".nice-ok")).focus(), 30);
  });
}

/* ---------- 1. ขอเปลี่ยนรุ่น = ส่วน 🏭 Production ของใบ (5 ต.ค. 2026 แบบ Line Stop) ----------
 * เลือกเครื่อง (ปุ่ม · ป้ายเล็กบอกรุ่นที่ผลิตอยู่) → สแกน/พิมพ์รุ่นใหม่ → PCB / Customer ขึ้นเองถ้าเคยใช้ → เวลา → ชื่อ → ส่ง
 * ส่วน 🔧 Engineer ว่างไว้ ช่างมาเปิดใบเดิมกรอกทีหลัง (แบบใบแจ้งเครื่องหยุดของ ROBOT SOLDERING)
 * ⚠ เครื่องที่มีคำขอค้าง (req/setting/confirm) กดไม่ได้ — server ตอบ 409 อยู่แล้ว บอกตั้งแต่ปุ่มดีกว่า
 * ⚠ ช่องที่ระบบเติมให้ (จากรุ่น / PCB / Customer) ติด data-auto — คนพิมพ์ทับแล้วระบบไม่แตะอีก */
let NEWMC = "";
const busyOf = (code) => REQS.find((r) => r.machine === code && ["req", "setting", "confirm"].includes(r.status));
/* กลุ่มที่ขอครั้งเดียวได้ใบครบทุกเครื่อง (AUTOMATION 1 = ICT FCT MILLING UNLOAD · 3 พ.ย. 2026) — ปุ่มเลือกเป็นปุ่มเดียว ช่างยังเห็นใบแยกเครื่องเหมือนเดิม */
const groupOf = (code) => (CFG.groups || []).find((g) => g.code === code || g.machines.includes(code));
const mcName = (code) => (CFG.machines.find((m) => m.code === code) || {}).name || code;
const grpBusy = (g) => g.machines.map(busyOf).filter(Boolean);
const grpFull = (g) => grpBusy(g).length === g.machines.length;
// รุ่นที่ผลิตอยู่ของกลุ่ม — ทุกเครื่องรุ่นเดียวกัน = รุ่นนั้น · ไม่เหมือนกัน = ว่าง (server ใช้รุ่นของแต่ละเครื่องเอง)
function grpCur(g) {
  const list = [...new Set(g.machines.map((c) => (CFG.current[c] || {}).model || ""))];
  return list.length === 1 ? list[0] : "";
}
function openNew(mc) {
  EN = { isNew: true };
  const g0 = groupOf(mc);
  NEWMC = g0 ? (grpFull(g0) ? "" : g0.code) : CFG.machines.some((m) => m.code === mc) && !busyOf(mc) ? mc : "";
  $("enTitle").textContent = "ขอเปลี่ยนรุ่น (Change Model)";
  $("enSub").textContent = "Production กรอกส่วนบนแล้วกดส่ง — ช่างได้รับแจ้งทันที";
  $("enBody").innerHTML = `
    <section class="ls-part ls-part-prod">
      <div class="ls-part-h"><span>🏭 Production</span><small>ผู้ขอเปลี่ยนรุ่น (For production)</small></div>
      <div class="sx-step">
        <div class="sx-step-h"><span class="sx-num">1</span> เครื่อง <span class="sx-req">*</span></div>
        ${bigZone() ? `<input id="npMcQ" class="ls-in su-np-q" type="search" autocomplete="off" spellcheck="false" enterkeyhint="search"
          placeholder="พิมพ์ Checker no. เช่น 0888" aria-label="ค้นหาเครื่อง" />` : ""}
        <div class="sx-seg ls-cause su-np-mc" id="npMc"></div>
        <div id="npMcHint" class="ls-hint"></div>
      </div>
      <div class="sx-step">
        <div class="sx-step-h"><span class="sx-num">2</span> เปลี่ยนเป็นรุ่น <span class="sx-req">*</span></div>
        <input id="npTo" class="ls-in su-np-to" list="modelList" autocomplete="off" spellcheck="false" enterkeyhint="next"
          placeholder="สแกน / พิมพ์รุ่นใหม่" aria-label="เปลี่ยนเป็นรุ่น" />
        <div id="npMemo" class="ls-hint"></div>
        <div class="sx-row">
          <label class="sx-f">จากรุ่น (ที่ผลิตอยู่)<input id="npFrom" class="ls-in" list="modelList" autocomplete="off" /></label>
          <label class="sx-f">PCB name<input id="npPcb" class="ls-in" list="pcbList" autocomplete="off" /></label>
          <label class="sx-f">Customer<input id="npCust" class="ls-in" list="custList" autocomplete="off" /></label>
        </div>
      </div>
      <div class="sx-row">
        <label class="sx-f"><span class="sx-lbl">เวลาแจ้ง <span class="sx-req">*</span></span>
          <span class="sx-time"><input type="time" id="npTime" value="${hhmm(new Date())}" /><button type="button" class="sx-now" data-now="npTime">ตอนนี้</button></span></label>
        <div class="sx-f"><span class="sx-lbl">ผู้ขอ</span><div class="ls-hint su-np-who">กดส่งแล้วใส่ User และรหัส ชื่อในใบมาจากบัญชีนั้น</div></div>
      </div>
    </section>
    <section class="ls-part ls-part-tech">
      <div class="ls-part-h"><span>🔧 Engineer / ช่าง</span><small>ช่างกรอกหลังรับงาน (For engineer) — Production ส่งคำขอได้เลย เว้นส่วนนี้ไว้</small></div>
      <div class="su-tech-wait">ส่งแล้วช่างได้รับแจ้ง (หน้า Daily · เมล · Teams) แล้วมาเปิดใบนี้กด <b>รับงาน</b> และกรอกผล Setup ที่ส่วนนี้</div>
      ${TECH && TECH.online && ["busy", "changing"].includes(TECH.state)
        ? `<div class="su-tech-wait su-tw-off">${TECH_IC[TECH.state]} ตอนนี้ช่าง<b>${esc(TECH.label)}</b> — ส่งได้ คำขอจะรอคิว ช่างได้ยินเสียงเตือนเป็นระยะ</div>` : ""}
    </section>
    <div id="enErr" class="guide-err su-err"></div>`;
  $("enFoot").innerHTML = `<div class="spacer"></div><button type="button" class="btn-ghost" data-close="engModal">ยกเลิก</button>
    <button type="button" class="btn-primary" id="npSend">ส่งคำขอ · แจ้งช่าง</button>`;
  $("npSend").onclick = sendNew;
  drawNpMc(); npSyncFrom();
  openModal("engModal");
  setTimeout(() => (NEWMC ? $("npTo") : $("npMcQ") || ($("npMc").querySelector("button:not([disabled])") || $("npTo"))).focus(), 60);
}
/* พื้นที่เครื่องเยอะ (FIXTURE = เครื่อง FCT 260 เครื่อง · 17 พ.ย. 2026) — ปุ่มเรียงทุกเครื่องไม่ไหว
 * ช่องค้นหา Checker no. / ชื่อ แล้วโชว์ไม่เกิน NP_MAX ปุ่ม · ไม่พิมพ์ = เครื่องที่เคยขอ Setup ล่าสุด · Enter ตอนเจอเครื่องเดียว = เลือกเลย */
const BIG_ZONE = 24, NP_MAX = 24;
const bigZone = () => CFG.machines.length > BIG_ZONE;
const mcHit = (m, q) => { const k = q.toLowerCase().replace(/\s+/g, ""); return !k || `${m.code} ${m.name}`.toLowerCase().replace(/\s+/g, "").includes(k); };
function npBigList() {
  const q = ($("npMcQ") || {}).value || "";
  const sel = CFG.machines.find((m) => m.code === NEWMC);
  let list, more = 0, hint = "";
  if (q.trim()) {
    const hit = CFG.machines.filter((m) => mcHit(m, q.trim()));
    list = hit.slice(0, NP_MAX); more = hit.length - list.length;
    hint = !hit.length ? `ไม่เจอเครื่องที่ตรงกับ "${q.trim()}"` : more ? `เจอ ${hit.length} เครื่อง — พิมพ์เพิ่มให้แคบลง` : "";
  } else {
    // ยังไม่พิมพ์ = เครื่องที่มีใบล่าสุด (ใหม่ก่อน)
    const last = {};
    REQS.forEach((r) => { if (!last[r.machine] || r.id > last[r.machine]) last[r.machine] = r.id; });
    list = CFG.machines.filter((m) => last[m.code]).sort((a, b) => last[b.code] - last[a.code]).slice(0, 12);
    hint = list.length ? "เคยขอล่าสุด — หรือพิมพ์ Checker no. ด้านบน" : "พิมพ์ Checker no. หรือชื่อเครื่องด้านบน";
  }
  if (sel && !list.includes(sel)) list = [sel, ...list];
  return { list, hint };
}
function drawNpMc() {
  const g = groupOf(NEWMC);
  $("npMcHint").textContent = g ? `${g.machines.map(mcName).join(" · ")} — ส่งครั้งเดียวได้ใบแยกเครื่องละใบ · ช่างทำทีละเครื่องเหมือนเดิม` : "";
  const drawn = {};
  const big = bigZone() ? npBigList() : null;
  if (big) $("npMcHint").textContent = big.hint;
  $("npMc").innerHTML = (big ? big.list : CFG.machines).map((m) => {
    const gm = groupOf(m.code);
    if (gm) {                              // สมาชิกตัวแรกของกลุ่ม = ปุ่มเดียวของทั้งกลุ่ม · ตัวอื่นข้าม
      if (drawn[gm.code]) return "";
      drawn[gm.code] = 1;
      const bs = grpBusy(gm), cur = grpCur(gm);
      return `<button type="button" class="sx-opt${gm.code === NEWMC ? " on" : ""}" data-np-mc="${esc(gm.code)}"${grpFull(gm) ? " disabled" : ""}
        title="${esc(gm.machines.map(mcName).join(" · "))}">
        <b>${esc(gm.name)}</b><small>${bs.length ? `คำขอค้าง ${esc(bs.map((b) => `${mcName(b.machine)} #${b.id}`).join(" · "))}` : `ผลิตอยู่ ${esc(cur || "หลายรุ่น")}`}</small></button>`;
    }
    const b = busyOf(m.code), cur = (CFG.current[m.code] || {}).model;
    return `<button type="button" class="sx-opt${m.code === NEWMC ? " on" : ""}" data-np-mc="${esc(m.code)}"${b ? ` disabled title="มีคำขอค้าง #${b.id} → ${esc(b.prod.toModel)}"` : ""}>
      <b>${esc(m.name)}</b><small>${b ? `คำขอค้าง #${b.id}` : `ผลิตอยู่ ${esc(cur || "—")}`}</small></button>`;
  }).join("") || (big ? "" : `<div class="sx-empty">พื้นที่นี้ยังไม่มีเครื่องที่ใช้ใบขอ Setup</div>`);
}
// เลือกเครื่อง = "จากรุ่น" เติมรุ่นที่ผลิตอยู่ของเครื่องนั้น (ทับเฉพาะค่าที่ระบบเติมเอง)
function npSyncFrom() {
  const g = groupOf(NEWMC);
  const f = $("npFrom"), cur = g ? grpCur(g) : NEWMC ? ((CFG.current[NEWMC] || {}).model || "") : "";
  if (!f.value || f.dataset.auto === "1") { f.value = cur; f.dataset.auto = "1"; }
}
// รุ่นที่เคยใช้ → PCB / Customer ที่จำไว้ (fill=true ตอนกด Enter / ออกจากช่อง)
function npPeek(fill) {
  const v = $("npTo").value.trim(), m = MODELS[mKey(v)];
  $("npMemo").innerHTML = !v ? "" : m
    ? `🧠 รุ่นที่เคยใช้ (${m.count || 0} ครั้ง) · PCB <b>${esc(m.pcbName || "—")}</b> · ${esc(m.customer || "—")}`
    : "รุ่นใหม่ — ใส่ PCB / Customer ครั้งเดียว ครั้งหน้าระบบจำให้ (ข้ามได้)";
  if (!m || !fill) return;
  if (m.model !== v) $("npTo").value = m.model;          // ตัวพิมพ์เล็ก/ใหญ่ ให้ตรงกับที่เคยใช้
  [["npPcb", m.pcbName], ["npCust", m.customer]].forEach(([id, val]) => {
    const i = $(id);
    if (val && (!i.value || i.dataset.auto === "1")) { i.value = val; i.dataset.auto = "1"; }
  });
}
async function sendNew() {
  npPeek(true);
  const body = { zone: ZONE, machine: NEWMC, toModel: $("npTo").value.trim(), fromModel: $("npFrom").value.trim(),
    pcbName: $("npPcb").value.trim(), customer: $("npCust").value.trim(), date: ymd(new Date()), time: $("npTime").value };
  const err = !body.machine ? ["เลือกเครื่องก่อน", null] : !body.toModel ? ["สแกน / พิมพ์รุ่นที่จะเปลี่ยนไป", "npTo"]
    : !body.time ? ["ใส่เวลาแจ้ง", "npTime"] : null;
  if (err) { $("enErr").textContent = err[0]; if (err[1]) $(err[1]).focus(); return; }
  const btn = $("npSend");
  btn.disabled = true; btn.textContent = "กำลังส่ง…"; $("enErr").textContent = "";
  try {
    // พื้นที่ไม่ต้องล็อกอิน (SIS · 24 พ.ย. 2026 หน้างาน: "แจ้งช่างไม่ต้อง login setup ด้วยของ sis") = ถามชื่อผู้ขอแทน User + รหัส
    let r;
    if (CFG.noLogin) {
      const a = await askName({ icon: "🔔", title: "ส่งคำขอ Setup · แจ้งช่าง", message: "ใส่ชื่อผู้ขอ — ไม่ต้องเข้าสู่ระบบ", okText: "ส่งคำขอ" });
      if (!a) return;
      r = await post("/api/setup/request", { ...body, by: a.by });
    } else r = await askReqAuth(body);      // ถาม User + รหัส แล้วส่ง · ปิดกล่อง = ยังไม่ได้ส่ง
    if (!r) return;
    if (!r.ok) { $("enErr").textContent = r.error || "ส่งคำขอไม่สำเร็จ"; return; }
    // ใบที่ขอจากจอนี้ = จอนี้ไม่เด้ง Pop up ใส่ตัวเอง (25 พ.ย. 2026 · lsalert.js)
    if (typeof window.lsAlertMine === "function") window.lsAlertMine("S", (r.reqs || [r.req]).filter(Boolean).map((x) => x.id));
    modalDirty.engModal = false;
    $("engModal").classList.add("hidden");
    toast(r.reqs ? `${(groupOf(body.machine) || {}).name}: ส่งคำขอแล้ว (${r.reqs.map((x) => `${x.machineName} #${x.id}`).join(" · ")}) — แจ้งช่างแล้ว`
      : `ส่งคำขอ #${r.req.id} แล้ว — แจ้งช่างพื้นที่ ${ZONE} แล้ว`);
    await refresh(true);
  } catch (e) { $("enErr").textContent = e.message; }
  finally { btn.disabled = false; btn.textContent = "ส่งคำขอ · แจ้งช่าง"; }
}
/* กดขอ Setup ต้องใส่ User + รหัสทุกครั้ง (4 พ.ย. 2026) — รหัสผิดอยู่ในกล่องเดิม แก้แล้วกดใหม่ได้ ของที่กรอกในใบไม่หาย
 * ไม่ได้เข้าสู่ระบบให้ เครื่องหน้างานใช้ร่วมกัน คนถัดไปต้องไม่ได้ session ค้าง · ใช้คลาส nice-* ของ ui.js หน้าตาเดียวกับกล่องสแกน */
function askReqAuth(body) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "nice-modal su-auth";
    wrap.innerHTML = `<form class="nice-card" autocomplete="off" role="dialog" aria-modal="true" aria-label="ยืนยันตัวตนก่อนขอ Setup">
      <div class="nice-head"><span class="nice-icon">🔑</span><span class="nice-title">ใส่ User และรหัสก่อนส่งคำขอ</span></div>
      <div class="nice-msg">ชื่อผู้ขอในใบมาจากบัญชีนี้</div>
      <label class="su-auth-f">User<input id="raUser" class="ls-in" autocomplete="off" spellcheck="false" autocapitalize="off" value="${esc(user && !user.guest ? user.username : "")}" /></label>
      <label class="su-auth-f">รหัส<input id="raPass" class="ls-in" type="password" autocomplete="off" /></label>
      <div id="raErr" class="guide-err su-err" role="alert"></div>
      <div class="ls-hint">ยังไม่มีบัญชี: ปิดกล่องนี้ กด 🔑 เข้าสู่ระบบ แล้วเลือกสมัครบัญชี Production</div>
      <div class="nice-btns"><button type="button" class="nice-cancel" id="raNo">ยกเลิก</button><button type="submit" class="nice-ok" id="raGo">ส่งคำขอ</button></div>
    </form>`;
    document.body.appendChild(wrap);
    const close = (v) => { wrap.remove(); resolve(v); };
    const u = wrap.querySelector("#raUser"), p = wrap.querySelector("#raPass"), er = wrap.querySelector("#raErr"), go = wrap.querySelector("#raGo");
    wrap.querySelector("#raNo").onclick = () => close(null);
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") close(null); });
    wrap.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      if (!u.value.trim() || !p.value) { er.textContent = "ใส่ User และรหัสให้ครบ"; (u.value.trim() ? p : u).focus(); return; }
      go.disabled = true; er.textContent = "";
      try {
        const r = await post("/api/setup/request", { ...body, authUser: u.value.trim(), authPass: p.value });
        if (r && r.needLogin) { er.textContent = r.error; p.value = ""; p.focus(); return; }
        close(r);
      } catch (x) { er.textContent = x.message; }
      finally { go.disabled = false; }
    };
    setTimeout(() => (u.value ? p : u).focus(), 40);
  });
}
function initNew() {
  const body = $("enBody");
  body.addEventListener("click", (e) => {
    const b = e.target.closest("[data-np-mc]"); if (!b || b.disabled) return;
    NEWMC = b.dataset.npMc; drawNpMc(); npSyncFrom();
    $("npTo").focus();
  });
  body.addEventListener("keydown", (e) => {
    if (e.target.id !== "npMcQ" || e.key !== "Enter") return;
    e.preventDefault();
    const bs = [...$("npMc").querySelectorAll("button[data-np-mc]:not([disabled])")];
    const q = e.target.value.trim(), one = bs.length === 1 ? bs[0] : bs.find((b) => b.dataset.npMc.toLowerCase().endsWith(q.toLowerCase()) && q);
    if (one) one.click();
  });
  body.addEventListener("input", (e) => {
    const id = e.target.id;
    if (id === "npMcQ") { drawNpMc(); return; }
    if (["npFrom", "npPcb", "npCust"].includes(id)) delete e.target.dataset.auto;
    if (id === "npTo") npPeek(false);
  });
  body.addEventListener("change", (e) => { if (e.target.id === "npTo") npPeek(true); });
  // เครื่องสแกนกด Enter ให้เอง = ไปช่องถัดไปที่ยังว่าง (ไม่ส่งเอง — ส่งต้องกดปุ่ม กันยิงผิดเครื่อง)
  body.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !EN || !EN.isNew || e.target.tagName !== "INPUT") return;
    e.preventDefault();
    if (e.target.id === "npTo") npPeek(true);
    const order = ["npTo", "npPcb", "npCust", "npBy"].map($).filter((i) => i && !i.disabled);
    const next = order.slice(order.indexOf(e.target) + 1).find((i) => !i.value.trim());
    (next || $("npSend")).focus();
  });
}

/* ---------- 2-5. ใบของช่าง ----------
 * mode: "before" = กรอกผล Setup · "after" = เช็คหลังใช้งาน · "view" = ดูอย่างเดียว (+ ปุ่มของขั้นนั้นที่ท้ายใบ) */
let EN = null;      // { r, f, mode, base }
const SYMS = ["O", "X", "⊗", "-"];
const SYM_TIP = { O: "ปกติ พร้อมใช้งาน", X: "ผิดปกติ ไม่สามารถใช้งานได้", "⊗": "ผิดปกติและทำการแก้ไขแล้ว", "-": "ไม่ใช้ / ไม่มีอุปกรณ์ในเครื่อง" };
const ENG_LABEL = { fixtureName: "Fixture name", sn: "S/N", programName: "Program name", rev: "Rev.", swVersion: "Software version" };
function symBtns(col, no, cur, ro, list) {
  return `<div class="su-sym${ro ? " ro" : ""}" data-col="${col}" data-no="${esc(no)}" data-val="${esc(cur || "")}">${(list || SYMS).map((s) => {
    const v = typeof s === "string" ? s : s[0], t = typeof s === "string" ? s : s[1];
    return `<button type="button" class="su-s su-s-${v === "⊗" ? "fix" : v === "-" ? "na" : v.toLowerCase()}${v === cur ? " on" : ""}" data-v="${esc(v)}" title="${esc(SYM_TIP[v] || t)}"${ro ? " disabled" : ""}>${esc(t)}</button>`;
  }).join("")}</div>`;
}
function roVal(v) {
  if (!v) return `<span class="su-rv su-rv-empty">—</span>`;
  const k = v === "⊗" ? "fix" : v === "-" ? "na" : SYMS.includes(v) ? v.toLowerCase() : "num";
  return `<span class="su-rv su-rv-${k}">${esc(v)}</span>`;
}
/* รอบ 2 (หน้างาน: "ยังดูใช้ยาก แล้วให้จำที่ engineer ออกด้วยได้ไหม จะได้ใช้ง่าย ๆ")
 * - Fixture / S/N / Program / Rev. / SW ของรุ่นนี้ครั้งก่อน **เติมให้เลย** (ขอบเขียว + ป้าย "🧠 จำไว้") — แก้ทับได้
 *   ⚠ เดิมเป็นปุ่ม "แตะเพื่อใช้" ตามกติกาข้อระบุ Jig ของ Daily · หน้างานสั่งให้เติมเองแล้ว (22 ก.ย. 2026)
 * - เลข Counter / จำนวนแผ่นครั้งก่อน = ตัวอย่างจาง ๆ ในช่อง (placeholder) ไม่ใช่ค่า — เลขพวกนี้เปลี่ยนทุกครั้ง
 * - ปุ่ม "✓ ข้อที่เหลือปกติทั้งหมด" เติม O เฉพาะข้อที่ยังว่าง (ข้อที่ติ๊ก X / ⊗ / - ไว้ไม่ถูกแตะ)
 * - กล่องปัญหาที่พบ/วิธีแก้ โผล่เองเมื่อมี X / ⊗ · ลายเซ็นเติมให้แล้ว พับไว้ */
function openEng(r, mode) {
  const f = formOfR(r);
  if (!f) return niceAlert({ title: "ไม่พบฟอร์ม", message: `ไม่มีใบ ${r.form} ในระบบ` });
  EN = { r, f, mode, base: r.updated_at };
  const e = r.eng || {}, p = r.prod || {}, t = r.times || {}, pe = r.people || {};
  // รูปเดิมของใบนี้ → SHOTS.setup (คีย์ "before:<ข้อ>" / "after:<ข้อ>") ต้องมาก่อนวาดแถบกล้อง
  SHOTS.setup = {};
  Object.entries(e.shots || {}).forEach(([k, v]) => { if (Array.isArray(v) && v.length) SHOTS.setup[k] = v.slice(); });
  // ใบที่ไม่มีคอลัมน์หลังใช้งาน (AUTO2) — โหมด "after" (ENG ตีกลับ) = แก้คอลัมน์ก่อนใช้งานแล้วส่ง ENG ใหม่
  const noAft = !!f.noAfterPhase;
  /* mode "admin" = ผู้ดูแลระบบแก้ข้อมูลใบได้ทุกขั้น (31 ต.ค. 2026 หน้างาน: "ทำให้ ADMIN แก้ไขข้อมูล SETUP ได้ด้วยได้ไหม")
   * ทุกช่องแก้ได้ (ส่วน Production · Fixture/โปรแกรม · ก่อน/หลังใช้งาน · Set Up Check) · บันทึก = ไม่เปลี่ยนขั้น ไม่ตรวจความครบ (server: save + admin:1) */
  const adm = mode === "admin";
  const edB = mode === "before" || (mode === "after" && noAft) || adm, edA = mode === "after" && !noAft, edAny = edB || edA;
  const col = edA ? "after" : "before";
  $("enTitle").textContent = `${r.machineName} → ${p.toModel}`;
  $("enSub").textContent = `#${r.id} · ${f.title} · ${f.formatNo || ""}`;
  let mem = (MODELS[mKey(p.toModel)] && MODELS[mKey(p.toModel)].eng || {})[r.form] || null, memFrom = "";
  /* รุ่นใหม่ที่ยังไม่เคยจำ = เติมจากใบล่าสุดของเครื่องนี้ (รุ่นไหนก็ได้) — 31 ต.ค. 2026 หน้างาน: "ไม่เห็นมีอันเก่าขึ้นเลยอย่าง Program Name"
   * (EOL3/EOL4 ใช้ฟอร์มเดียวกัน จึงเทียบเครื่องด้วย) · ป้ายบอกว่ามาจากรุ่นไหน ให้ช่างแก้ให้ตรงรุ่นใหม่ */
  if (!mem && edB) {
    const last = Object.values(MODELS).map((m) => ({ model: m.model, x: (m.eng || {})[r.form] }))
      .filter((o) => o.x && (!o.x.machine || o.x.machine === r.machine))
      .sort((a, b) => String(b.x.at || "").localeCompare(String(a.x.at || "")))[0];
    if (last) { mem = last.x; memFrom = last.model; }
  }
  const nums = (mem && mem.nums) || {};
  const engF = f.engFields.filter((k) => ENG_LABEL[k]);
  let usedMem = false;
  const engVal = (k) => {
    if (e[k]) return { v: e[k], mem: false };
    /* 2 พ.ย. 2026 หน้างาน: "Program name เอาโมเดลที่ Production ขอมาใส่ Engineer จะได้ไม่ต้องมาเปลี่ยนเองเผื่อพลาด"
     * ตั้งต้นจากรุ่นที่ขอ ไม่ใช้ค่าจำของรุ่นเก่า · ช่างแก้ทับได้ · ใบที่บันทึกค่าไว้แล้วคงค่าเดิม (บรรทัดบน)
     * เครื่องที่เคยลง "-" (UNLOAD ไม่มีโปรแกรม) = คง "-" ตามค่าจำข้างล่าง ไม่เอาชื่อรุ่นไปใส่เป็นชื่อโปรแกรมปลอม */
    if (k === "programName" && edB && !adm && p.toModel && !(mem && mem[k] === "-")) return { v: p.toModel, mem: true, fromModel: true };
    if (edB && !adm && mem && mem[k]) { usedMem = true; return { v: mem[k], mem: true }; }
    return { v: "", mem: false };
  };
  const showAfter = !noAft && (edA || ["after", "approve", "done"].includes(r.status) || Object.keys(e.after || {}).length);
  const numIn = (c, key, v, it) => `<input class="su-num" data-col="${c}" data-no="${esc(key)}" value="${esc(v)}" inputmode="decimal"
      ${it.min != null ? `data-min="${it.min}" data-max="${it.max}"` : ""}
      placeholder="${it.min != null ? `${it.min} - ${it.max}${it.unit ? " " + esc(it.unit) : ""}` : nums[key] ? (it.slots ? "เดิม " : "ครั้งก่อน ") + esc(nums[key]) : "ตัวเลข"}" />`;
  const NA = `<span class="su-na-cell">ไม่ต้องตรวจ</span>`;
  /* ช่องผลของข้อหนึ่ง — ข้อหลายช่อง (Commu Counter Slot0-3 · Cutting Router หัว 0/1/2 · AUTO2 Master Leakage OK/NG)
   * เก็บคีย์ "<ข้อ>#<ลำดับช่อง>" · ข้อลงค่า = ช่องตัวเลข (+ หน่วยของใบ) · ข้อ O/X = ปุ่มสัญลักษณ์ */
  const cellOf = (c, it, ed) => {
    const vals = e[c] || {};
    if (it.slots) return `<div class="su-slots${it.kind === "master" ? " su-slots-m" : ""}" style="--su-n:${it.slots.length}">${it.slots.map((sl, i) => {
      const k = `${it.no}#${i}`, v = vals[k] || "";
      const inner = !ed ? roVal(v === "NONE" ? "ไม่มี Master" : v)
        : it.kind === "master" ? symBtns(c, k, v, false, [["OK", "OK"], ["NG", "NG"], ["NONE", "ไม่มี Master"]]) : numIn(c, k, v, it);
      return `<label class="su-slot"><small>${esc(sl)}</small>${inner}</label>`;
    }).join("")}</div>`;
    const v = vals[it.no] || "";
    if (!ed) return roVal(v);
    return it.num ? `<span class="su-numwrap">${numIn(c, it.no, v, it)}${it.unit ? `<em class="su-unit">${esc(it.unit)}</em>` : ""}</span>` : symBtns(c, it.no, v);
  };
  const rowOf = (it) => {
    // ข้อ Probe pin: แถบกล้องของคอลัมน์ที่กำลังกรอก (กรอกได้) · โหมดดู = รูปของทั้งก่อน/หลังใช้ (อ่านอย่างเดียว)
    const shot = !suNeedShot(it) ? "" : edAny
      ? `<div class="su-shot-need">📷 ${it.slots ? `ต้องถ่ายรูป ${it.slots.length} รูป ช่องละ 1 รูป` : "ต้องถ่ายรูปแนบ"} (ข้อ Probe pin)</div>${shotBar("setup", `${col}:${it.no}`, false, `${r.machineName} · ข้อ ${it.disp || it.no} ${it.name}`)}`
      : ["before", "after"].map((c) => shotBar("setup", `${c}:${it.no}`, true, `${r.machineName} · ข้อ ${it.disp || it.no} ${it.name} (${c === "after" ? "หลังใช้" : "ก่อนใช้"})`)).join("");
    const meta = (it.std ? `<small>${esc(it.std)}</small>` : "") + (it.method ? `<small class="su-meth">วิธีตรวจ: ${esc(it.method)}</small>` : "");
    /* ใบที่มีทั้งก่อน/หลังใช้งาน (31 ต.ค. 2026 หน้างาน: "เวลากด view ข้างในมันสีเดียวกันหมดเลยตรงด้านล่าง")
     * สองคอลัมน์เป็น O เขียวเหมือนกันทั้งแถบ หัวตารางเลื่อนหายแล้วแยกไม่ออก → คอลัมน์หลังใช้งานพื้นม่วงอ่อน (.su-col-a)
     * + หัวตารางติดบน · มือถือ (หัวตารางซ่อน) มีป้ายเล็กในช่อง (.su-cl) */
    const two = showAfter && (edA || adm || !edAny);
    const CL = (t) => (two ? `<i class="su-cl">${t}</i>` : "");
    return `<tr class="su-row" data-no="${esc(it.no)}"${it.sec ? ` data-sec="${esc(it.sec)}"` : ""}>
      <td class="su-no">${esc(it.disp || it.no)}</td>
      <td class="su-item">${esc(it.name)}${it.num && it.kind !== "master" ? ` <em class="su-tag">ลงค่า</em>` : ""}${meta}${shot}</td>
      ${showAfter && edA ? `<td class="su-cell su-cell-ro">${CL("ก่อนใช้งาน")}${cellOf("before", it, false)}</td>` : ""}
      <td class="su-cell${edA ? " su-col-a" : ""}">${edA ? CL("หลังใช้งาน") + (it.noAfter ? NA : cellOf("after", it, true)) : CL("ก่อนใช้งาน") + cellOf("before", it, edB)}</td>
      ${showAfter && !edAny ? `<td class="su-cell su-col-a">${CL("หลังใช้งาน")}${it.noAfter ? NA : cellOf("after", it, false)}</td>` : ""}
      ${showAfter && adm ? `<td class="su-cell su-col-a">${CL("หลังใช้งาน")}${it.noAfter ? NA : cellOf("after", it, true)}</td>` : ""}</tr>`;
  };
  /* 30 ต.ค. 2026 หน้างาน: "ไม่ต้องซ่อนหัวข้อ setup แสดงลงมาเหมือนเช็คเครื่องเลย"
   * เดิม (รอบ 3) ข้อ O/X ย่อเหลือปุ่ม "✓ ปกติทั้ง N ข้อ" ข้อตัวเลขแยกไว้บน — ตอนนี้ทุกข้อลงมาตามลำดับใบจริงเหมือนใบเช็ค Daily
   * ใบทั้งไลน์ (AUTO2) แบ่งหมวดตามสถานี + ชื่อเครื่อง — สแกนเครื่องไหนมาก็เลื่อนไปหมวดนั้น (gotoSec) */
  const listItems = f.items.filter((it) => !(edA && it.noAfter));
  const nCols = 3 + (showAfter && (edA || adm) ? 1 : 0) + (showAfter && !edAny ? 1 : 0);
  const stName = (sec) => Object.values(CFG.alias || {}).filter((a) => a.to === r.machine && a.sec === sec).map((a) => a.name).join(" · ");
  const items = (f.sections || []).length
    ? f.sections.map((sc) => {
      const its = listItems.filter((it) => it.sec === sc.no);
      if (!its.length) return "";
      const st = stName(sc.no);
      return `<tr class="su-sec" id="suSec-${esc(sc.no)}" data-sec="${esc(sc.no)}"><td colspan="${nCols}"><span class="su-sec-t"><b>${esc(sc.no)}.0 ${esc(sc.name)}</b>${st ? `<small>เครื่อง ${esc(st)}</small>` : ""}</span><span class="su-sec-n" data-secn="${esc(sc.no)}"></span></td></tr>${its.map(rowOf).join("")}`;
    }).join("")
    : listItems.map(rowOf).join("");
  const su = e.setup || {};
  const setupRows = f.setup.map((s) => {
    const v = su[s.no] || "";
    let cell;
    if (!edB) cell = roVal(v === "NONE" ? "ไม่มี Master" : v);
    else if (s.kind === "masterOk" || s.kind === "masterNg")
      cell = symBtns("setup", s.no, v, false, [["OK", "OK"], ["NG", "NG"], ["NONE", "ไม่มี Master"]]);
    else if (s.kind === "pieces") cell = `<input class="su-num" data-col="setup" data-no="${esc(s.no)}" value="${esc(v)}" inputmode="numeric"
      placeholder="${nums["s" + s.no] ? "ครั้งก่อน " + esc(nums["s" + s.no]) : "จำนวนแผ่น"}" />`;
    else cell = symBtns("setup", s.no, v, false, [["O", "O"], ["X", "X"]]);
    return `<tr class="su-row" data-no="${esc(s.no)}"><td class="su-no">${esc(s.no)}</td>
      <td class="su-item">${esc(s.name)}<small>มาตรฐาน: ${esc(s.std)}</small></td><td class="su-cell">${cell}</td></tr>`;
  }).join("");
  const steps = e.ngSteps || [];
  const ngBox = f.ngSteps ? `<details class="sx-more su-ngsteps"${steps.some(Boolean) ? " open" : ""}>
    <summary>บันทึก Step master NG (${steps.filter(Boolean).length}/${f.ngSteps}) — กรอกเท่าที่มี</summary>
    <div class="su-ng-grid">${Array.from({ length: f.ngSteps }, (_, i) =>
      `<label class="su-ng"><span>${i + 1}</span><input type="text" data-ng="${i}" value="${esc(steps[i] || "")}"${edB ? "" : " disabled"} /></label>`).join("")}</div></details>` : "";
  const hasProb = !!(e.problem || e.fix) || Object.values(e[col] || {}).some((v) => v === "X" || v === "⊗");
  const tl = [["ขอ Setup", t.reqAt, pe.reqBy], ["รับงาน (Start)", t.acceptAt, pe.acceptBy], ["Setup เสร็จ (Finish)", t.finishAt, pe.finishBy],
    ["Production ตรวจรับ", t.confirmAt, pe.confirmBy], ["จบการผลิต", t.endAt, pe.endBy], ["เช็คหลังใช้งาน", t.afterAt, pe.afterBy],
    ["อนุมัติ", t.approveAt, pe.approveBy], ["ยกเลิก", t.cancelAt, pe.cancelBy]].filter((x) => x[1]);
  const engInputs = engF.map((k) => {
    const x = engVal(k);
    return `<div class="sx-f"><span>${esc((f.fieldLabels || {})[k] || ENG_LABEL[k])}${k === "programName" || k === "fixtureName" ? ` <b class="sx-req">*</b>` : ""}${x.fromModel ? ` <em class="su-tag">ตามรุ่นที่ขอ</em>` : ""}</span>
      <input type="text" data-eng="${k}" value="${esc(x.v)}"${x.mem ? ` class="su-mem"` : ""}${edB ? "" : " disabled"} autocomplete="off" /></div>`;
  }).join("");
  const setupBy = e.setupBy || (edB && !adm ? myName() : ""), checkBy = e.checkBy || (edA ? myName() : "");
  /* ใบเดียวสองส่วน (5 ต.ค. 2026 แบบ Line Stop): บน 🏭 Production · ล่าง 🔧 Engineer
   * ส่วนช่างยังไม่มีอะไรให้ดู (รอรับงาน / กำลัง Setup แต่คนดูไม่ใช่ช่าง / ยกเลิก) = กล่องสถานะ + ปุ่มของขั้นนั้นแทนฟอร์มเปล่า
   * ยังไม่ได้ล็อกอิน = ปุ่ม "ช่างเข้าสู่ระบบ" ในส่วนนั้นเลย (ล็อกอินเสร็จ doLogin เปิดใบเดิมใหม่ในโหมดของช่าง) */
  const loginBtn = (txt) => `<button type="button" class="btn-ghost su-login-in" data-login-msg="${esc(txt)}">🔑 ${esc(txt)}</button>`;
  let techGate = "";
  if (adm) techGate = `<div class="su-tech-wait su-adm-note">✏️ ผู้ดูแลระบบแก้ข้อมูล — บันทึกแล้วใบอยู่ขั้นเดิม ไม่ตรวจความครบ · จดลงลำดับเหตุการณ์ว่าแก้อะไร</div>`;
  else if (r.status === "req") techGate = `<div class="su-tech-wait">🔔 รอช่างรับงาน · ขอมา ${esc(ago(t.reqAt))}</div>
    ${isTech() ? `<button type="button" class="btn-primary su-act su-tech-go" data-act="accept" data-id="${r.id}">🔧 รับงาน · เริ่มจับเวลา Setup</button>` : loginBtn("ช่างเข้าสู่ระบบเพื่อรับงาน")}`;
  else if (r.status === "setting" && !edB) techGate = `<div class="su-tech-wait">🔧 ${esc(pe.acceptBy || "ช่าง")} กำลัง Setup ตั้งแต่ ${esc(fmtAt(t.acceptAt))} (${esc(ago(t.acceptAt))})</div>
    ${isTech() ? "" : loginBtn("ช่างเข้าสู่ระบบเพื่อกรอกผล")}`;
  else if (r.status === "cancelled") techGate = `<div class="su-tech-wait su-tw-off">✖️ ยกเลิกคำขอ${r.cancelReason ? " — " + esc(r.cancelReason) : ""}</div>`;
  /* ส่วน Technician เป็นสีเขียวเมื่อช่างทำส่วนของตัวเองเสร็จ (30 ต.ค. 2026 หน้างาน: "ถ้ารับงานเสร็จหมดให้เปลี่ยน Technician เป็นสีเขียว")
   * 31 ต.ค. 2026 แก้: เดิมเขียวเฉพาะใบจบ (done) — Setup เสร็จแล้วรอ Production ตรวจรับ / กำลังผลิต ยังเป็นสีเดิม หน้างาน: "setup เสร็จไปนาน … ยังไม่เขียว"
   * → Setup เสร็จ (confirm · running) = เขียว · รอเช็คหลังใช้ (after) = งานของช่างอีกรอบ กลับเป็นสีเดิม · จบใบ = เขียว */
  const techDone = ["confirm", "running", "approve", "done"].includes(r.status) && !edAny;
  const techSub = adm ? "✏️ ผู้ดูแลระบบแก้ข้อมูล" : edB ? "กรอกผล Setup แล้วกด ✓ Setup เสร็จ ท้ายใบ" : edA ? "เช็คหลังใช้งาน แล้วกด ✓ เช็คเสร็จ ท้ายใบ"
    : r.status === "done" ? "✓ ช่างทำครบทุกขั้นแล้ว" : techDone ? "✓ ช่าง Setup เสร็จแล้ว" : "ช่างกรอกหลังรับงาน (For engineer)";
  const prodNote = { req: "ส่งคำขอแล้ว — รอช่างรับงาน (ยกเลิกคำขอได้ที่ท้ายใบ)", setting: "ช่างกำลัง Setup — เสร็จแล้วระบบเริ่มผลิตให้เอง",
    confirm: "✋ ช่าง Setup เสร็จแล้ว — ดูผลด้านล่าง แล้วกด <b>ตรวจรับ · เริ่มผลิต</b> ท้ายใบ",
    running: "▶️ กำลังผลิตรุ่นนี้ — เริ่มผลิตอัตโนมัติตอนช่าง Setup เสร็จ · จบการผลิตกดท้ายใบ (ขอรุ่นถัดไปของเครื่องนี้ = จบให้เอง)" }[r.status];
  $("enBody").innerHTML = `
    <section class="ls-part ls-part-prod">
      <div class="ls-part-h"><span>🏭 Production</span><small>ผู้ขอเปลี่ยนรุ่น (For production)</small></div>
    <div class="su-prod-line">🏭 <b>${esc(r.machineName)}</b> · ${esc(p.fromModel || "—")} → <b class="su-to">${esc(p.toModel)}</b>
      ${p.pcbName ? `· PCB ${esc(p.pcbName)}` : ""} ${p.customer ? `· ${esc(p.customer)}` : ""}
      <small>ขอโดย ${esc(p.requestBy)} · ${esc(fmtAt(t.reqAt))}</small></div>
    ${adm ? `<div class="sx-row su-adm-prod">${[["fromModel", "จากรุ่น"], ["toModel", "เปลี่ยนเป็นรุ่น"], ["pcbName", "PCB name"], ["customer", "Customer"]].map(([k, t]) =>
      `<div class="sx-f"><span>${t}</span><input type="text" data-prod="${k}" value="${esc(p[k] || "")}" autocomplete="off" /></div>`).join("")}</div>` : ""}
    ${prodNote && !adm ? `<div class="su-prod-note su-pn-${r.status}">${prodNote}</div>` : ""}
    ${r.status === "confirm" ? resultSummary(r, f) : ""}
    ${adm ? admTimesBox(t) : ""}
    </section>
    <section class="ls-part ls-part-tech${techDone ? " su-tech-done" : ""}">
      <div class="ls-part-h"><span>${techDone ? "✅" : "🔧"} Engineer / ช่าง</span><small>${esc(techSub)}</small></div>
    ${r.rejectNote && r.status === "after" ? `<div class="su-reject su-reject-big">↩ ENG ตีกลับ: ${esc(r.rejectNote)}</div>` : ""}
    ${r.status === "after" && !isTech() ? loginBtn("ช่างเข้าสู่ระบบเพื่อเช็คหลังใช้งาน") : ""}
    ${techGate}${r.status === "cancelled" ? "" : `
    ${!edAny && t.finishAt && r.status !== "confirm" ? resultSummary(r, f) : ""}
    <div class="sx-step">
      <div class="sx-step-h"><span class="sx-num">1</span> Fixture / โปรแกรม</div>
      ${usedMem ? (memFrom
        ? `<div class="su-mem-tag su-mem-old">🧠 รุ่นใหม่ — เติมจากใบล่าสุดของเครื่องนี้ (รุ่น ${esc(memFrom)} · ${esc(fmtAt(mem.at))}) — แก้ให้ตรงรุ่นใหม่ก่อนส่ง</div>`
        : `<div class="su-mem-tag">🧠 เติมจากครั้งก่อนของรุ่นนี้ (${esc(fmtAt(mem.at))}) — ตรวจให้ตรงของจริง</div>`) : ""}
      <div class="sx-row">${engInputs}</div>
      <div class="su-times"><span>Start <b>${esc(t.acceptAt ? hhmm(new Date(t.acceptAt)) : "—")}</b></span>
        <span>Finish <b>${esc(t.finishAt ? hhmm(new Date(t.finishAt)) : "—")}</b></span>
        <span>Total <b>${esc(dur(t.acceptAt, t.finishAt) || "—")}</b></span></div>
    </div>
    <div class="sx-step">
      <div class="sx-step-h"><span class="sx-num">2</span> ${edA ? "ตรวจหลังใช้งาน (After use)" : "ตรวจก่อนใช้งาน (Before use)"}
        <span class="su-prog" id="enProg"></span></div>
      ${edAny ? `<button type="button" class="su-link su-restok" id="enRestOk">ข้อ O/X ที่ยังว่าง = ปกติ (O) ทั้งหมด</button>` : ""}
      <details class="sx-more su-legend-box"><summary>ความหมายสัญลักษณ์ · มาตรฐาน</summary>
        <div class="su-legend">${SYMS.map((sy) => `<span>${roVal(sy)} ${esc(SYM_TIP[sy])}</span>`).join("")}</div>
        ${f.refStd ? `<div class="su-ref">มาตรฐานการตรวจสอบ: ${esc(f.refStd)}</div>` : ""}</details>
      <table class="su-tbl"><thead><tr><th>ข้อ</th><th>หัวข้อ</th>${edA ? `<th>ก่อน</th><th class="su-col-a">หลังใช้งาน</th>` : `<th>ก่อนใช้งาน</th>${showAfter && (!edAny || adm) ? `<th class="su-col-a">หลังใช้งาน</th>` : ""}`}</tr></thead>
        <tbody>${items}</tbody></table>
    </div>
    ${edA || !f.setup.length ? "" : `<div class="sx-step">
      <div class="sx-step-h"><span class="sx-num">3</span> Set Up Check</div>
      <table class="su-tbl"><tbody>${setupRows}</tbody></table>
      ${ngBox}
      ${f.notes && f.notes.length ? `<details class="sx-more"><summary>หมายเหตุของใบ</summary><div class="su-notes">${f.notes.map((n) => esc(n)).join("<br>")}</div></details>` : ""}
    </div>`}
    <div class="sx-step${hasProb || !edAny ? "" : " hidden"}" id="enProbBox">
      <div class="sx-step-h"><span class="sx-num">!</span> ปัญหาที่พบ / วิธีแก้ไข</div>
      <div class="sx-row">
        <div class="sx-f"><span>ปัญหาที่พบ</span><textarea data-eng="problem" rows="2"${edAny ? "" : " disabled"}>${esc(e.problem || "")}</textarea></div>
        <div class="sx-f"><span>วิธีการแก้ไข</span><textarea data-eng="fix" rows="2"${edAny ? "" : " disabled"}>${esc(e.fix || "")}</textarea></div>
      </div>
    </div>
    ${edAny && !hasProb ? `<button type="button" class="su-link su-addprob" id="enProbOpen">+ บันทึกปัญหา / หมายเหตุ</button>` : ""}
    <details class="sx-more su-sign">
      <summary>✍️ ลงชื่อ: Setup by <b>${esc(setupBy || "—")}</b> · Check by <b>${esc(checkBy || "—")}</b></summary>
      <div class="sx-row">
        <div class="sx-f"><span>Setup by (Technician)</span><input type="text" data-eng="setupBy" value="${esc(setupBy)}"${edB ? "" : " disabled"} /></div>
        <div class="sx-f"><span>Check by (Technician)</span><input type="text" data-eng="checkBy" value="${esc(checkBy)}"${edAny ? "" : " disabled"} /></div>
      </div>
    </details>
    `}
    </section>
    ${tl.length ? `<details class="sx-more su-tl"><summary>🕒 ลำดับเหตุการณ์ของใบนี้ (${tl.length})</summary>
      ${tl.map(([k, at, by]) => `<div class="su-tl-row"><span>${esc(fmtAt(at))}</span><b>${esc(k)}</b><i>${esc(by || "")}</i></div>`).join("")}</details>` : ""}
    <div id="enErr" class="guide-err su-err"></div>`;
  // ปุ่มท้ายใบ
  const fb = [];
  if (adm) fb.push(`<button type="button" class="btn-primary" id="enAdmSave">💾 บันทึกการแก้ไข</button>`);
  // ผู้ดูแลระบบ: ทุกใบ (ยกเว้นยกเลิก) มีปุ่มเข้าโหมดแก้ข้อมูล
  else if (isAdminUI() && r.status !== "cancelled") fb.push(`<button type="button" class="btn-ghost" id="enAdmEdit" title="ผู้ดูแลระบบแก้ข้อมูลใบนี้ — ไม่เปลี่ยนขั้น">✏️<span class="su-hide-m"> แก้ไข (ผู้ดูแล)</span></button>`);
  const draftBtn = `<button type="button" class="btn-ghost" id="enDraft" title="เก็บไว้ก่อน ยังไม่ส่ง">💾<span class="su-hide-m"> เก็บไว้ก่อน</span></button>`;
  if (adm) { /* ปุ่มเดียว: บันทึกการแก้ไข */ }
  else if (edB) fb.push(draftBtn, mode === "after"
    ? `<button type="button" class="btn-primary" id="enFinish">✓ แก้แล้ว · จบใบ</button>`
    : `<button type="button" class="btn-primary" id="enFinish" title="จบ Setup — ระบบตรวจรับและเริ่มผลิตให้ทันที">✓ Setup เสร็จ · เริ่มผลิต</button>`);
  else if (edA) fb.push(draftBtn,
    `<button type="button" class="btn-primary" id="enFinish" title="จบใบ — อนุมัติในชื่อคนที่เช็คหลังใช้งาน">✓ เช็คเสร็จ · อนุมัติ</button>`);
  else if (r.status === "confirm") fb.push(`<button type="button" class="btn-primary su-act" data-act="confirm" data-id="${r.id}">✋ ตรวจรับ · เริ่มผลิต</button>`);
  else if (r.status === "running") fb.push(`<button type="button" class="btn-ghost su-act" data-act="end" data-id="${r.id}">🏁 จบการผลิตรุ่นนี้</button>`);
  else if (r.status === "approve") fb.push(`<button type="button" class="btn-ghost su-act" data-act="reject" data-id="${r.id}">↩ ตีกลับ</button>`,
    `<button type="button" class="btn-primary su-act" data-act="approve" data-id="${r.id}">✅ อนุมัติ</button>`);
  // ใบจบแล้ว (อนุมัติอัตโนมัติ) — หัวหน้ายังตีกลับให้ช่างเช็คใหม่ได้
  else if (r.status === "done" && isLead()) fb.push(`<button type="button" class="btn-ghost su-act" data-act="reject" data-id="${r.id}">↩ ตีกลับ</button>`);
  else if (r.status === "req") fb.push(`<button type="button" class="btn-ghost su-act" data-act="cancel" data-id="${r.id}">ยกเลิกคำขอ</button>`,
    ...(isTech() ? [`<button type="button" class="btn-primary su-act" data-act="accept" data-id="${r.id}">🔧 รับงาน</button>`] : []));
  else if (r.status === "setting" && isTech()) fb.push(`<button type="button" class="btn-primary su-act" data-act="fill" data-id="${r.id}">📝 กรอกผล Setup</button>`);
  else if (r.status === "after" && isTech()) fb.push(`<button type="button" class="btn-primary su-act" data-act="after" data-id="${r.id}">🧰 เช็คหลังใช้งาน</button>`);
  $("enFoot").innerHTML = `${isAdminUI() ? `<button type="button" class="btn-ghost btn-del" id="enDel">ลบ</button>` : ""}
    <button type="button" class="btn-ghost su-xls" id="enXls" title="ส่งออกเป็นใบ Setup Requisition ของจริง (Excel) — เปิดแล้วสั่งพิมพ์ได้เลย">🖨️<span class="su-hide-m"> ใบจริง (Excel)</span></button>
    <div class="spacer"></div>
    <button type="button" class="btn-ghost${fb.length ? " su-hide-m" : ""}" data-close="engModal">ปิด</button>${fb.join("")}`;
  if ($("enDraft")) $("enDraft").onclick = () => saveEng("");
  if ($("enAdmSave")) $("enAdmSave").onclick = () => saveEng("");
  if ($("enAdmEdit")) $("enAdmEdit").onclick = () => openEng(EN.r, "admin");
  if ($("enFinish")) $("enFinish").onclick = () => saveEng(mode === "after" ? "afterDone" : "finish");
  if ($("enDel")) $("enDel").onclick = () => deleteReq(r.id);
  $("enXls").onclick = () => exportReq(r, $("enXls"));
  // เติม O ให้ข้อ O/X ที่ยังว่าง (ข้อ X / ⊗ / - · ช่องตัวเลข · Master OK/NG ไม่ถูกแตะ)
  const fillRestO = () => {
    let n = 0;
    document.querySelectorAll(`#enBody .su-sym[data-col="${col}"]`).forEach((box) => {
      if (box.dataset.val || !box.querySelector('.su-s[data-v="O"]')) return;
      box.dataset.val = "O"; n++;
      box.querySelectorAll(".su-s").forEach((x) => x.classList.toggle("on", x.dataset.v === "O"));
    });
    modalDirty.engModal = true; syncProg();
    return n;
  };
  if ($("enRestOk")) $("enRestOk").onclick = () => { const n = fillRestO(); toast(n ? `ติ๊ก O ให้ ${n} ข้อ` : "ทุกข้อมีผลแล้ว"); };
  if ($("enProbOpen")) $("enProbOpen").onclick = () => { $("enProbBox").classList.remove("hidden"); $("enProbOpen").remove(); $("enProbBox").querySelector("textarea").focus(); };
  syncProg();
  openModal("engModal");
}
const isAdminUI = () => role === "admin";
/* Export ลงใบ Setup Requisition จริง (5 ต.ค. 2026 — "ขอแบบ form เดิมเป๊ะๆ")
 * server เติมค่าลงไฟล์ต้นฉบับผ่าน Excel (~10 วิ) จึงยิง fetch แล้วค่อยบันทึก ไม่ใช่ลิงก์ตรง ๆ
 * — ลิงก์ตรงตอนล้มจะได้ไฟล์ JSON ข้อความ error แทนใบ และปุ่มนิ่งจนคนกดซ้ำ
 * ⚠ เปลี่ยนแก้ในใบแล้วยังไม่กดบันทึก = ใบที่ออกเป็นข้อมูลที่บันทึกล่าสุด (บอกไว้ในกล่องเตือน) */
async function exportReq(r, btn) {
  if (modalDirty.engModal) {
    const ok = await niceConfirm({ icon: "🖨️", title: "ยังไม่ได้บันทึกที่แก้ไว้", message: "ใบที่ส่งออกจะเป็นข้อมูลที่บันทึกล่าสุด — ถ้าอยากให้มีที่เพิ่งกรอก กด \"เก็บไว้ก่อน\" ก่อน", okText: "ส่งออกเลย", cancelText: "กลับไปบันทึกก่อน" });
    if (!ok) return;
  }
  const t0 = btn.innerHTML;
  btn.disabled = true; btn.innerHTML = "⏳<span class=\"su-hide-m\"> กำลังสร้างใบ…</span>";
  try {
    const name = await downloadSheet(r);
    toast(`🖨️ ส่งออกแล้ว — ${name}`);
  } catch (e) { niceAlert({ icon: "⚠️", title: "ส่งออกใบจริงไม่สำเร็จ", message: e.message }); }
  finally { btn.disabled = false; btn.innerHTML = t0; }
}
// ดึงใบจริง (Excel) หนึ่งใบแล้วบันทึกลงเครื่อง — ล้ม = throw ข้อความภาษาคน (ใช้ทั้งปุ่มในใบ และโหลดหลายใบ)
async function downloadSheet(r) {
  let resp;
  try { resp = await fetch(`/api/setup/${r.id}/export`, { headers: authToken ? { "x-auth-token": authToken } : {} }); }
  catch { throw new Error("ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"); }
  if (!resp.ok) {
    let msg = `ส่งออกไม่สำเร็จ (รหัส ${resp.status})`;
    try { const j = await resp.json(); if (j && j.error) msg = j.error; } catch {}
    throw new Error(msg);
  }
  const cd = resp.headers.get("Content-Disposition") || "";
  const m = cd.match(/filename\*=UTF-8''([^;]+)/);
  const name = m ? decodeURIComponent(m[1]) : `ChangeModel_${r.id}.xls`;
  const url = URL.createObjectURL(await resp.blob());
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return name;
}
/* เปิดใบจากรายการ — ถึงตาช่าง (กำลัง Setup / รอเช็คหลังใช้) และล็อกอินอยู่ = เปิดแบบกรอกได้เลย
 * แล้วเลื่อนลงส่วนของช่างให้ (ท่าเดียวกับใบแจ้งเครื่องหยุด ROBOT SOLDERING) · นอกนั้นเปิดดู + ปุ่มของขั้นนั้นท้ายใบ */
function openReq(r) {
  const mode = isTech() && r.status === "setting" ? "before" : isTech() && r.status === "after" ? "after" : "view";
  openEng(r, mode);
  if (mode !== "view" || (isTech() && r.status === "req"))
    setTimeout(() => { const p = document.querySelector("#enBody .ls-part-tech"); if (p) p.scrollIntoView({ block: "start", behavior: "smooth" }); }, 60);
}
/* สรุปผล Setup บรรทัดเดียวต่อเรื่อง — Production กด "ตรวจรับ" จากการ์ดแล้วเห็นอันนี้บนสุด
 * สีเขียว = ตรงมาตรฐาน · แดง = ไม่ตรง (ปกติส่งมาไม่ได้อยู่แล้ว server กันไว้ แต่ใบเก่า/ตีกลับอาจมี) */
function resultSummary(r, f) {
  const e = r.eng || {}, b = e.before || {}, su = e.setup || {};
  const cnt = { O: 0, "⊗": 0, "-": 0, X: 0 };
  f.items.forEach((it) => { if (!it.num && !it.slots && cnt[b[it.no]] !== undefined) cnt[b[it.no]]++; });
  const ms = f.setup.map((s) => {
    const v = su[s.no] || "—";
    const good = s.kind === "masterOk" ? v === "OK" : s.kind === "masterNg" ? v === "NG" : s.kind === "pieces" ? +v > 3 : v === "O";
    // ไม่มี Master = ส่งได้แล้ว (30 ต.ค. 2026) — สีส้ม ไม่ใช่แดง
    const cls = v === "NONE" ? "na" : good ? "ok" : "bad";
    const lbl = s.kind === "masterOk" ? "Master OK" : s.kind === "masterNg" ? "Master NG" : s.kind === "pieces" ? "ชิ้นงานทดลอง" : s.kind === "log" ? "Log data" : s.name.replace(/^ตรวจสอบ\s*/, "");
    return `<li class="${cls}"><span>${lbl}</span><b>${esc(s.kind === "pieces" ? v + " แผ่น" : v === "NONE" ? "ไม่มี Master" : v)}</b></li>`;
  }).join("");
  const nums = f.items.filter((it) => (it.num || it.slots) && keysOfIt(it).some((k) => b[k])).map((it) => {
    const v = it.slots ? it.slots.map((sl, i) => `${sl} ${b[`${it.no}#${i}`] === "NONE" ? "ไม่มี Master" : b[`${it.no}#${i}`] || "—"}`).join(" · ") : `${b[it.no]}${it.unit ? " " + it.unit : ""}`;
    const good = it.kind === "master" ? it.expect.every((x, i) => [x, "NONE"].includes(b[`${it.no}#${i}`]))
      : it.min != null ? !(+b[it.no] < it.min || +b[it.no] > it.max) : true;
    const none = it.kind === "master" && it.slots.some((x, i) => b[`${it.no}#${i}`] === "NONE");
    return `<li class="${!good ? "bad" : none ? "na" : ""}"><span>${esc((it.disp ? it.disp + " " : "") + it.name.replace(/^ตรวจสอบ\s*/, ""))}</span><b>${esc(v)}</b></li>`;
  }).join("");
  return `<div class="su-sum">
    <div class="su-sum-h">ผล Setup <small>${esc(e.setupBy || r.people.finishBy || "")} · ${esc(fmtAt(r.times.finishAt))}</small></div>
    <ul>
      <li class="${cnt.X ? "bad" : "ok"}"><span>ตรวจก่อนใช้งาน</span><b>ปกติ ${cnt.O}${cnt["⊗"] ? ` · แก้แล้ว ${cnt["⊗"]}` : ""}${cnt["-"] ? ` · ไม่ใช้ ${cnt["-"]}` : ""}${cnt.X ? ` · ผิดปกติ ${cnt.X}` : ""}</b></li>
      ${nums}${ms}
      <li><span>Program</span><b>${esc([e.programName, e.rev && "Rev. " + e.rev, e.swVersion && "SW " + e.swVersion].filter(Boolean).join(" · ") || "—")}</b></li>
      ${e.fixtureName ? `<li><span>Fixture</span><b>${esc([e.fixtureName, e.sn && "S/N " + e.sn].filter(Boolean).join(" · "))}</b></li>` : ""}
    </ul></div>`;
}
/* ความคืบหน้า + ทาสีข้อผิดปกติ · fromUser = เพิ่งกด/กรอกเสร็จ (ไม่ใช่ตอนเปิดใบ)
 * ใบทั้งไลน์ (AUTO2) — หมวดของสถานีครบแล้ว = บอก + เลื่อนไปหมวดถัดไปที่ยังไม่ครบ
 * (30 ต.ค. 2026 หน้างาน: "เช็ค 1 อันไปเครื่องต่อไปเลย") · ช่องตัวเลขนับตอนออกจากช่อง (change) ไม่ใช่ทุกตัวอักษร */
// ข้อ Master NG ของใบนี้ตอนนี้เป็น "ไม่มี Master" ไหม (อ่านจากปุ่มในจอก่อน ไม่มีปุ่ม = จากใบที่บันทึกแล้ว)
function masterNgNone(f) {
  const s = f.setup.find((x) => x.kind === "masterNg");
  if (!s) return false;
  const box = document.querySelector(`#enBody .su-sym[data-col="setup"][data-no="${CSS.escape(s.no)}"]`);
  return (box ? box.dataset.val : ((EN.r.eng || {}).setup || {})[s.no]) === "NONE";
}
function syncProg(fromUser) {
  if (!EN || EN.isNew) return;
  const f = EN.f, col = EN.mode === "after" && !f.noAfterPhase ? "after" : "before";
  // ไม่มี Master NG = ไม่มี Step ให้กรอก ซ่อนกล่องไว้ (ใบที่กรอก Step ไปแล้วยังโชว์ ของเดิมไม่หายจากตา)
  const ngBox = document.querySelector("#enBody .su-ngsteps");
  if (ngBox) ngBox.classList.toggle("hidden", masterNgNone(f) && ![...ngBox.querySelectorAll("[data-ng]")].some((i) => i.value.trim()));
  const its = f.items.filter((it) => !(col === "after" && it.noAfter));
  const valOf = (row, k) => {
    const sym = row && row.querySelector(`.su-sym[data-col="${col}"][data-no="${CSS.escape(k)}"]`);
    const num = row && row.querySelector(`.su-num[data-col="${col}"][data-no="${CSS.escape(k)}"]`);
    return sym ? sym.dataset.val : num ? num.value.trim() : (((EN.r.eng || {})[col] || {})[k] || "");
  };
  let done = 0, bad = 0;
  const sec = {};
  its.forEach((it) => {
    const row = document.querySelector(`#enBody tr.su-row[data-no="${CSS.escape(it.no)}"]`);
    const vs = keysOfIt(it).map((k) => valOf(row, k));
    const full = vs.every(Boolean);
    const out = it.min != null && vs[0] && vs[0] !== "-" && isFinite(+vs[0]) && (+vs[0] < it.min || +vs[0] > it.max);
    const wrong = it.kind === "master" && vs.some((v, i) => v && v !== "NONE" && v !== it.expect[i]);
    if (full) done++;
    if (vs.includes("X") || vs.includes("⊗")) bad++;
    if (row) {
      row.classList.toggle("su-bad", vs.includes("X") || out || wrong);
      row.classList.toggle("su-fixed", vs.includes("⊗"));
      const inp = row.querySelector(".su-num[data-min]");
      if (inp) inp.classList.toggle("su-out", !!out);
    }
    if (it.sec) { const S = sec[it.sec] || (sec[it.sec] = { n: 0, d: 0 }); S.n++; if (full && !out && !wrong) S.d++; }
  });
  if (bad && $("enProbBox") && $("enProbBox").classList.contains("hidden")) {
    $("enProbBox").classList.remove("hidden");
    if ($("enProbOpen")) $("enProbOpen").remove();
  }
  const pg = $("enProg");
  if (pg) pg.innerHTML = `ตรวจแล้ว <b>${done}/${its.length}</b>${bad ? ` · <span class="sx-bad">ผิดปกติ ${bad}</span>` : ""}`;
  EN.secDone = {};
  Object.entries(sec).forEach(([k, S]) => {
    const el = document.querySelector(`#enBody [data-secn="${CSS.escape(k)}"]`);
    if (el) { el.textContent = S.d === S.n ? "✓ ครบ" : `${S.d}/${S.n}`; el.classList.toggle("ok", S.d === S.n); }
    EN.secDone[k] = S.d === S.n;
  });
  // สถานะที่ "ประกาศไปแล้ว" แยกจากของจริง — พิมพ์ (input) อัปเดตตัวเลขก่อน แล้ว change ตอนออกจากช่องค่อยเลื่อนไปหมวดถัดไป
  if (!EN.secUser) EN.secUser = { ...EN.secDone };
  if (!fromUser || !(f.sections || []).length) return;
  const was = EN.secUser;
  EN.secUser = { ...EN.secDone };
  const just = Object.keys(EN.secDone).find((k) => EN.secDone[k] && !was[k]);
  if (!just) return;
  const order = f.sections.map((x) => x.no);
  const nxt = [...order.slice(order.indexOf(just) + 1), ...order.slice(0, order.indexOf(just))].find((k) => EN.secDone[k] === false);
  const nm = (k) => { const x = f.sections.find((y) => y.no === k); return x ? x.name : k; };
  if (!nxt) { toast(`✓ ${nm(just)} ครบ — ทุกเครื่องครบแล้ว`); return; }
  toast(`✓ ${nm(just)} ครบ → ไปเครื่องต่อไป: ${nm(nxt)}`);
  setTimeout(() => gotoSec(nxt), 350);
}
// เลื่อนไปหมวดของสถานี (สแกน QR เครื่องนั้นมา / หมวดก่อนหน้าครบแล้ว)
function gotoSec(sec) {
  const el = document.getElementById("suSec-" + sec);
  if (el) el.scrollIntoView({ block: "start", behavior: "smooth" });
}
function collectEng() {
  const out = { before: {}, after: {}, setup: {} };
  document.querySelectorAll("#enBody .su-sym:not(.ro)").forEach((s) => { if (out[s.dataset.col]) out[s.dataset.col][s.dataset.no] = s.dataset.val || ""; });
  document.querySelectorAll("#enBody .su-num").forEach((i) => { if (out[i.dataset.col]) out[i.dataset.col][i.dataset.no] = i.value.trim(); });
  document.querySelectorAll("#enBody [data-eng]:not([disabled])").forEach((i) => { out[i.dataset.eng] = i.value; });
  const ng = [...document.querySelectorAll("#enBody [data-ng]:not([disabled])")];
  if (ng.length) out.ngSteps = ng.map((i) => i.value.trim());
  // รูปข้อ Probe pin ทุกคอลัมน์ (รูปใหม่เป็น data: · รูปเดิมเป็นชื่อไฟล์ — server แยกเอง)
  out.shots = {};
  Object.entries(SHOTS.setup || {}).forEach(([k, v]) => { out.shots[k] = (v || []).slice(); });
  return out;
}
/* ช่างกดบันทึก (Setup เสร็จ / เช็คเสร็จ) ต้องสแกน QR ที่เครื่อง — 31 ต.ค. 2026 หน้างาน:
 * "การกดบันทึกมันของ ENGINEER ว่า setup ยังเครื่องไหน เมื่อเช็คเสร็จให้ทำการกดบันทึกแล้วเด้งให้สแกนมา"
 * ส่งไปก่อนโดยไม่มี QR → server ตรวจความครบก่อน (ไม่ครบ = รายการข้อที่ขาด ไม่ต้องสแกนเปล่า ๆ) → ครบแล้วตอบ needScan
 * → กล่องถ่าย QR (askCode ของ ui.js — ทางเดียวกับรหัสเครื่องของหน้า Daily · มี "พิมพ์รหัสเองแทน") → verify ยิง /scanok
 * → ส่งซ้ำพร้อม qrToken · ใบทั้งไลน์ (AUTO2) สแกนสถานีไหนในไลน์ก็ได้ · "เก็บไว้ก่อน" ไม่ต้องสแกน · Production ไม่เกี่ยว */
function askMachineQr(r) {
  let tok = "";
  return askCode({
    icon: "📷", title: "สแกน QR ที่เครื่องก่อนบันทึก", subject: r.machineName || r.machine,
    hint: (CFG.machines.find((m) => m.code === r.machine) || {}).line ? "สแกน QR ของเครื่องไหนในไลน์ก็ได้" : "ยืนยันว่าทำที่เครื่องนี้จริง",
    scan: true, qrFirst: true, errText: "QR นี้ไม่ใช่ของเครื่องนี้",
    verify: async (code) => {
      try { const j = await post(`/api/setup/${r.id}/scanok`, { qrToken: code }); if (j.ok) { tok = code; return true; } } catch {}
      return false;
    },
  }).then((ok) => (ok ? tok : ""));
}
async function saveEng(action, allowOverwrite, qrToken) {
  const { r, f } = EN;
  const body = { ...collectEng(), action, baseUpdatedAt: EN.base };
  if (qrToken) body.qrToken = qrToken;
  if (EN.mode === "admin") {
    body.admin = 1; body.prod = {};
    document.querySelectorAll("#enBody [data-prod]").forEach((i) => { body.prod[i.dataset.prod] = i.value.trim(); });
    // ส่งเฉพาะช่องที่แก้จริง ช่องกรอกละเอียดแค่นาที ส่งทุกช่องจะทำให้วินาทีเดิมหายทั้งใบ · ลบช่องจนว่าง = คงเวลาเดิม
    body.times = {};
    document.querySelectorAll("#enBody [data-time]").forEach((i) => { if (i.value && i.value !== i.dataset.orig) body.times[i.dataset.time] = new Date(i.value).toISOString(); });
  }
  if (allowOverwrite) body.allowOverwrite = 1;
  // กด "ไม่มี Master" ที่ข้อ Master NG = ไม่มี Step ให้บันทึก ไม่ต้องถาม (2 พ.ย. 2026 หน้างาน: "ICT SETUP ยังขึ้น … ทั้งที่กด None Master")
  if (action === "finish" && f.ngSteps && !masterNgNone(f) && !(body.ngSteps || []).some(Boolean)) {
    const ok = await niceConfirm({ icon: "📝", title: "ยังไม่ได้บันทึก Step master NG",
      message: "ใบจริงให้บันทึก Step ที่ Master NG ตรวจจับได้ — ส่งเลยไหม", okText: "ส่งเลย", cancelText: "กลับไปกรอก" });
    if (!ok) return;
  }
  const btns = [...document.querySelectorAll("#enFoot button")];
  btns.forEach((b) => { b.disabled = true; });
  const main = action ? $("enFinish") : $("enDraft"); const t0 = main ? main.textContent : "";
  if (main) main.textContent = "กำลังบันทึก…";
  $("enErr").innerHTML = "";
  try {
    const res = await post(`/api/setup/${r.id}/save`, body);
    if (res.conflict) {
      const ok = await niceConfirm({ icon: "⚠️", title: "มีคนแก้ใบนี้ไปแล้ว",
        message: `${res.by || "คนอื่น"} บันทึกใบนี้เมื่อ ${fmtAt(res.at)} ระหว่างที่คุณเปิดค้างไว้\nบันทึกทับของเขาไหม`, okText: "บันทึกทับ", cancelText: "ยกเลิก", danger: true });
      if (ok) return saveEng(action, true, qrToken);
      return;
    }
    if (res.needScan && !qrToken) {
      btns.forEach((b) => { b.disabled = false; }); if (main) main.textContent = t0;
      const tok = await askMachineQr(r);
      if (tok) return saveEng(action, allowOverwrite, tok);
      $("enErr").textContent = "ยังไม่ได้บันทึก — ต้องสแกน QR ที่เครื่องก่อน";
      return;
    }
    if (!res.ok) {
      $("enErr").innerHTML = `<b>${esc(res.error || "บันทึกไม่สำเร็จ")}</b>${res.problems ? `<ul>${res.problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}`;
      $("enErr").scrollIntoView({ block: "nearest" });
      if (res.problems) niceAlert({ icon: "⛔", title: res.error, message: "ยังขาด / ผิดมาตรฐาน:", items: res.problems.slice(0, 12) });
      return;
    }
    EN.base = res.req.updated_at; EN.r = res.req;
    const i = REQS.findIndex((x) => x.id === r.id); if (i >= 0) REQS[i] = res.req;
    modalDirty.engModal = false;
    if (EN.mode === "admin") { $("engModal").classList.add("hidden"); toast("✏️ บันทึกการแก้ไขแล้ว"); }
    else if (action) {
      $("engModal").classList.add("hidden");
      toast(action === "finish" ? "✓ Setup เสร็จ — เริ่มผลิตแล้ว (แจ้ง Production แล้ว)" : "✓ เช็คหลังใช้งานเสร็จ — อนุมัติแล้ว");
    } else toast("💾 บันทึกแล้ว");
    await refresh();
    // เช็คหลังใช้เสร็จ = ขึ้นใบรุ่นใหม่ของเครื่องนี้ให้ทำต่อเลย (31 ต.ค. 2026)
    if (action === "afterDone") {
      const nx = nextOf(res.req);
      if (nx) { openReq(nx); toast(`✓ เช็คหลังใช้เสร็จ — ต่อใบรุ่นใหม่ #${nx.id} → ${nx.prod.toModel}`); }
    }
  } catch (e) { $("enErr").textContent = e.message; }
  finally { btns.forEach((b) => { b.disabled = false; }); if (main) main.textContent = t0; }
}
function initEng() {
  $("enBody").addEventListener("click", (e) => {
    const b = e.target.closest(".su-sym:not(.ro) .su-s"); if (!b || b.disabled) return;
    const box = b.parentElement;
    const v = box.dataset.val === b.dataset.v ? "" : b.dataset.v;      // แตะซ้ำ = ล้าง
    box.dataset.val = v;
    box.querySelectorAll(".su-s").forEach((x) => x.classList.toggle("on", x.dataset.v === v));
    modalDirty.engModal = true; syncProg(true);
  });
  $("enBody").addEventListener("input", (e) => {
    if (e.target.classList && e.target.classList.contains("su-mem")) e.target.classList.remove("su-mem");
    modalDirty.engModal = true; syncProg();
  });
  $("enBody").addEventListener("change", (e) => { if (e.target.classList && e.target.classList.contains("su-num")) syncProg(true); });
}

/* ---------- ปุ่มบนการ์ด ---------- */
async function act(action, id) {
  const r = REQS.find((x) => x.id === +id) || (HIST || []).find((x) => x.id === +id) || SC.list.find((x) => x.id === +id) || ML.list.find((x) => x.id === +id);
  if (!r) return;
  try {
    if (action === "view") return openReq(r);
    if (action === "accept") {
      if (!needTech()) return;
      const res = await post(`/api/setup/${id}/accept`, {});
      if (!res.ok) return niceAlert({ icon: "⚠️", title: "รับงานไม่สำเร็จ", message: res.error });
      toast(`🔧 รับงาน #${id} แล้ว — เริ่มจับเวลา Setup`);
      await refresh();
      return openEng(res.req, "before");
    }
    if (action === "fill") { if (!needTech()) return; return openEng(r, "before"); }
    if (action === "after") { if (!needTech()) return; return openEng(r, "after"); }
    if (action === "confirm") {
      // Production ตรวจรับ = ต้องเห็นผล Setup ก่อน — กดจากการ์ดจึงเปิดใบให้ดูก่อน กดในใบค่อยถามชื่อ
      if ($("engModal").classList.contains("hidden")) return openEng(r, "view");
      const a = await askName({ icon: "✋", title: `ตรวจรับ Setup #${id} · ${r.machineName}`,
        message: `รุ่น ${r.prod.toModel} — ตรวจชิ้นงาน / Master แล้ว พร้อมเริ่มผลิต`, okText: "✓ ตรวจรับ เริ่มผลิต" });
      if (!a) return;
      const res = await post(`/api/setup/${id}/confirm`, { by: a.by });
      if (!res.ok) return niceAlert({ icon: "⚠️", title: "ตรวจรับไม่สำเร็จ", message: res.error });
      $("engModal").classList.add("hidden"); toast(`▶️ เริ่มผลิต ${r.prod.toModel} แล้ว`);
      return refresh();
    }
    if (action === "end") {
      const endSet = r.batch ? REQS.filter((x) => x.batch === r.batch && x.status === "running") : [r];
      const a = await askName({ icon: "🏁", title: endSet.length > 1 ? `จบการผลิต ${r.groupName} ทั้งชุด · ${r.prod.toModel}` : `จบการผลิต ${r.prod.toModel}`,
        message: `${endSet.length > 1 ? endSet.map((x) => `${x.machineName} #${x.id}`).join(" · ") + "\n" : ""}จบแล้วช่างจะได้รับแจ้งให้เช็คหลังใช้งาน\n(ขอ Setup รุ่นถัดไปของเครื่องนี้ = จบให้อัตโนมัติ ไม่ต้องกดปุ่มนี้)`, okText: "จบการผลิต" });
      if (!a) return;
      const res = await post(`/api/setup/${id}/end`, { by: a.by });
      if (!res.ok) return niceAlert({ icon: "⚠️", title: "ไม่สำเร็จ", message: res.error });
      toast("🏁 จบการผลิตแล้ว — แจ้งช่างเช็คหลังใช้งาน"); return refresh();
    }
    if (action === "cancel") {
      const sibs = r.batch ? REQS.filter((x) => x.batch === r.batch && x.status === "req") : [r];
      const a = await askName({ icon: "✖️", title: sibs.length > 1 ? `ยกเลิกคำขอ ${r.groupName} ทั้งชุด` : `ยกเลิกคำขอ #${id}`,
        message: `${sibs.length > 1 ? sibs.map((x) => `${x.machineName} #${x.id}`).join(" · ") : r.machineName} → ${r.prod.toModel}`, okText: "ยกเลิกคำขอ", reason: true, reasonLabel: "เหตุผล (ถ้ามี)" });
      if (!a) return;
      const res = await post(`/api/setup/${id}/cancel`, { by: a.by, reason: a.reason });
      if (!res.ok) return niceAlert({ icon: "⚠️", title: "ยกเลิกไม่สำเร็จ", message: res.error });
      toast("ยกเลิกคำขอแล้ว"); return refresh();
    }
    if (action === "approve") {
      if (!needLead()) return;
      const ok = await niceConfirm({ icon: "✅", title: `อนุมัติใบ Setup #${id}`, message: `${r.machineName} · ${r.prod.toModel}\nในนาม ${myName()}`, okText: "อนุมัติ" });
      if (!ok) return;
      const res = await post(`/api/setup/${id}/approve`, {});
      if (!res.ok) return niceAlert({ icon: "⚠️", title: "อนุมัติไม่สำเร็จ", message: res.error });
      $("engModal").classList.add("hidden"); toast("✅ อนุมัติแล้ว"); return refresh();
    }
    if (action === "reject") {
      if (!needLead()) return;
      const a = await askName({ icon: "↩", title: `ตีกลับใบ #${id} ให้ช่างแก้`, okText: "ตีกลับ", reason: true, reasonLabel: "ต้องแก้อะไร" });
      if (!a) return;
      const res = await post(`/api/setup/${id}/approve`, { reject: 1, note: a.reason });
      if (!res.ok) return niceAlert({ icon: "⚠️", title: "ไม่สำเร็จ", message: res.error });
      $("engModal").classList.add("hidden"); toast("↩ ตีกลับให้ช่างแล้ว"); return refresh();
    }
  } catch (e) { niceAlert({ icon: "⚠️", title: "ทำรายการไม่สำเร็จ", message: e.message }); }
}
async function deleteReq(id) {
  const ok = await niceConfirm({ icon: "🗑", title: `ลบใบ #${id}`, message: "ลบถาวร กู้คืนไม่ได้", okText: "ลบ", danger: true });
  if (!ok) return;
  try {
    const res = await api(`/api/setup/${id}`, { method: "DELETE" });
    if (!res.ok) return niceAlert({ title: "ลบไม่สำเร็จ", message: res.error });
    modalDirty.engModal = false; $("engModal").classList.add("hidden"); toast("ลบแล้ว"); refresh();
  } catch (e) { niceAlert({ title: "ลบไม่สำเร็จ", message: e.message }); }
}
function initCards() {
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".su-act");
    if (b) { e.stopPropagation(); act(b.dataset.act, b.dataset.id); return; }
    const xb = e.target.closest("[data-xls-id]");
    if (xb) { const r = ML.list.find((x) => x.id === +xb.dataset.xlsId); if (r) exportReq(r, xb); return; }
    const c = e.target.closest("[data-view-id]");
    if (c) act("view", c.dataset.viewId);
    const lg = e.target.closest(".su-login-in");
    if (lg) { openLogin(lg.dataset.loginMsg || ""); return; }
    const d = e.target.closest("[data-del-model]");
    if (d) delModel(d.dataset.delModel);
  });
  ["hFrom", "hTo", "hMachine"].forEach((id) => $(id).addEventListener("change", () => loadHistory().catch((e) => niceAlert({ title: "โหลดไม่สำเร็จ", message: e.message }))));
  $("hSearch").addEventListener("input", renderHistory);
  $("mSearch").addEventListener("input", renderModels);
}
async function delModel(model) {
  const ok = await niceConfirm({ icon: "🗑", title: `ลบรุ่น ${model}`, message: "ลบออกจากรายการที่จำไว้เท่านั้น — ใบเก่าที่ใช้รุ่นนี้ไม่ถูกแตะ", okText: "ลบ", danger: true });
  if (!ok) return;
  try {
    const res = await api(`/api/setup/models/${encodeURIComponent(model)}?zone=${encodeURIComponent(ZONE)}`, { method: "DELETE" });
    if (!res.ok) return niceAlert({ title: "ลบไม่สำเร็จ", message: res.error });
    await refresh();
  } catch (e) { niceAlert({ title: "ลบไม่สำเร็จ", message: e.message }); }
}

/* ---------- 🔔 แจ้งเตือนเข้ามือถือ (เมล / Teams) ----------
 * หัวหน้าดูได้ · ผู้ดูแลแก้ได้ (server กันเอง) · ปุ่มทดสอบส่ง "ของจริง" ไปผู้รับที่ตั้งไว้ด้วยใบตัวอย่าง */
const EV_TH = { req: "ขอ Setup", after: "รอเช็คหลังใช้", confirm: "Setup เสร็จ เริ่มผลิต", test: "ทดสอบ" };
async function loadNotify() {
  const j = await api(`/api/setup/notify?zone=${encodeURIComponent(ZONE)}`);
  if (j.error) throw new Error(j.error);
  $("nfOn").checked = j.on; $("nfEng").value = j.eng; $("nfProd").value = j.prod; $("nfTeams").value = j.teams;
  ["nfOn", "nfEng", "nfProd", "nfTeams", "nfSave", "nfTest"].forEach((id) => { $(id).disabled = !j.canEdit; });
  const warn = [!j.smtp && "ยังไม่ได้ตั้งค่าเมล (SMTP) — ตั้งที่ ตั้งค่าระบบ ก่อน อีเมลถึงจะส่งได้",
    !j.canEdit && "แก้ได้เฉพาะผู้ดูแลระบบ"].filter(Boolean);
  $("nfWarn").classList.toggle("hidden", !warn.length); $("nfWarn").textContent = warn.join(" · ");
  $("nfLog").innerHTML = (j.log || []).map((l) => `<div class="su-nf-li"><span>${esc(fmtAt(l.at))}</span>
      <b>${l.id ? "#" + l.id + " " : ""}${esc(EV_TH[l.ev] || l.ev)}</b>
      <span>${(l.results || []).map((x) => `<i class="${x.ok ? "ok" : "bad"}">${x.ch === "mail" ? "อีเมล" : "Teams"} ${x.ok ? "ส่งแล้ว" : "ไม่สำเร็จ: " + esc(x.error || "")}</i>`).join(" ")}</span></div>`).join("")
    || `<div class="sx-empty">ยังไม่มีการส่ง</div>`;
}
async function saveNotify() {
  const b = $("nfSave"); b.disabled = true; $("nfMsg").textContent = "";
  try {
    const r = await post(`/api/setup/notify?zone=${encodeURIComponent(ZONE)}`,
      { on: $("nfOn").checked, eng: $("nfEng").value, prod: $("nfProd").value, teams: $("nfTeams").value.trim() });
    if (!r.ok) { $("nfMsg").className = "su-nf-msg bad"; $("nfMsg").textContent = r.error || "บันทึกไม่สำเร็จ"; return; }
    $("nfMsg").className = "su-nf-msg ok"; $("nfMsg").textContent = "บันทึกแล้ว";
    $("nfEng").value = r.eng; $("nfProd").value = r.prod;
  } catch (e) { $("nfMsg").className = "su-nf-msg bad"; $("nfMsg").textContent = e.message; }
  finally { b.disabled = false; }
}
async function testNotify() {
  const ok = await niceConfirm({ icon: "📨", title: "ส่งข้อความทดสอบ",
    message: "ส่งของจริงไปทุกอีเมล / ช่อง Teams ที่บันทึกไว้ (ใบตัวอย่าง ไม่ได้สร้างใบในระบบ)\nบันทึกการตั้งค่าก่อนถ้าเพิ่งแก้", okText: "ส่งเลย" });
  if (!ok) return;
  const b = $("nfTest"); b.disabled = true; b.textContent = "กำลังส่ง…";
  try {
    const r = await post(`/api/setup/notify/test?zone=${encodeURIComponent(ZONE)}`, {});
    if (r.error) niceAlert({ title: "ส่งไม่ได้", message: r.error });
    else niceAlert({ icon: r.ok ? "✅" : "⚠️", title: r.ok ? "ส่งแล้ว — เช็คมือถือได้เลย" : "ส่งได้ไม่ครบ",
      message: "", items: r.results.map((x) => `${EV_TH[x.ev]} · ${x.ch === "mail" ? "อีเมล " + (x.to || "") : "Teams"} — ${x.ok ? "ส่งแล้ว" : "ไม่สำเร็จ: " + x.error}`) });
    await loadNotify();
  } catch (e) { niceAlert({ title: "ส่งไม่ได้", message: e.message }); }
  finally { b.disabled = false; b.textContent = "ส่งข้อความทดสอบ"; }
}
function initNotify() {
  $("nfSave").onclick = saveNotify;
  $("nfTest").onclick = testNotify;
}

/* ---------- realtime ---------- */
let refreshT = 0;
async function refresh(force) {
  try { await loadAll(); } catch (e) { toast(e.message); return; }
  renderAll(force);
}
function connect() {
  const es = new EventSource(`/api/events?name=${encodeURIComponent(myName() || "Production")}&ip=setup`);
  es.onmessage = (e) => {
    let d; try { d = JSON.parse(e.data); } catch { return; }
    if (d.type === "connected") { if (typeof checkAppVersion === "function") checkAppVersion(d.ver, { autoReload: true }); return; }
    // ไม่วาดทับตอนช่างกรอกใบค้างอยู่ — กระดิ่งยังขยับ (updateBell) แต่ใบไม่ถูกรีเซ็ต
    if (d.type === "update") { clearTimeout(refreshT); refreshT = setTimeout(async () => {
      try { await loadAll(); } catch { return; }
      updateBell();
      renderTech();
      if ($("engModal").classList.contains("hidden")) renderAll();
    }, 800); }
  };
}

(async function boot() {
  initTheme(); initNav(); initBoard(); initNew(); initEng(); initCards(); initCal(); initMList(); initExport(); initNotify();
  initShots(); initGallery();       // ปุ่มกล้องข้อ Probe pin + กล่องดูรูป (shots.js)
  window.onShotsChange = (ctx) => { if (ctx === "setup") modalDirty.engModal = true; };
  await initSession();
  applyUser();
  try { await loadAll(); }
  catch (e) { niceAlert({ icon: "⚠️", title: "โหลดข้อมูลไม่สำเร็จ", message: e.message }); }
  renderAll();
  connect();
  /* เปิดหน้ามาพร้อม ?req=<เครื่อง> (QR หน้าเครื่อง) — 30 ต.ค. 2026 หน้างาน: "เวลาสแกนเครื่องเพื่อ setup ให้ไปที่ใบ setup เครื่องนั้นๆเลย"
   * เครื่องมีใบที่ยังไม่จบ (รอรับงาน / กำลัง Setup / รอตรวจรับ / รอเช็คหลังใช้ / รออนุมัติ) = เปิดใบนั้นเลย (ช่าง = โหมดกรอก)
   * ไม่มี / กำลังผลิตอยู่ = ใบขอเปลี่ยนรุ่นใหม่ของเครื่องนั้น (เคอร์เซอร์รอที่ช่องสแกน)
   * สถานีของใบทั้งไลน์ (LOADCAR … = AUTO2) — สแกนเครื่องไหนก็ได้ = ใบ AUTO2 แล้วเลื่อนไปหมวดของเครื่องนั้น */
  const m = QS.get("req");
  const al = m && (CFG.alias || {})[m];
  const mc = al ? al.to : m;
  /* 31 ต.ค. 2026 หน้างาน: "เวลาสแกนเช็คที่เครื่องให้ขึ้นเช็ค After use ก่อนเมื่อเช็คเสร็จก็ไป ใบเช็คจริง"
   * ช่าง: รุ่นเก่ารอเช็คหลังใช้งาน = เปิดใบนั้นก่อน (เก่าสุดก่อน) → กด "✓ เช็คเสร็จ" แล้ว saveEng พาไปใบใหม่ของเครื่องนี้เอง
   * Production / ยังไม่ล็อกอิน: แบบเดิมทุกอย่าง (ใบล่าสุดที่ยังไม่จบ / ใบขอเปลี่ยนรุ่น) — "ไม่ต้องยุ่งอะไรกับ PRODUCTION" */
  if (mc && CFG.machines.some((x) => x.code === mc)) {
    const mine = REQS.filter((x) => x.machine === mc);
    const aft = isTech() ? mine.filter((x) => x.status === "after").sort((a, b) => a.id - b.id)[0] : null;
    const live = mine.filter((x) => ["req", "setting", "confirm", "approve"].concat(isTech() ? [] : ["after"]).includes(x.status)).sort((a, b) => b.id - a.id)[0];
    const go = aft || live;
    if (go) {
      openReq(go); if (al) setTimeout(() => gotoSec(al.sec), 400);
      if (aft && nextOf(aft)) toast(`🧰 เช็คหลังใช้งานรุ่น ${aft.prod.toModel} ก่อน — เสร็จแล้วไปใบรุ่น ${nextOf(aft).prod.toModel} ให้เอง`);
    }
    else openNew(mc);
  }
  /* ?id= = ลิงก์จากเมล / Teams — เปิดใบนั้นเลย (ใบเก่ากว่า 14 วันไม่อยู่ใน REQS ถามทีละใบ) */
  const id = +QS.get("id");
  if (id) {
    let r = REQS.find((x) => x.id === id);
    if (!r) { try { const j = await api(`/api/setup/reqs/${id}?zone=${encodeURIComponent(ZONE)}`); if (j && j.id) r = j; } catch {} }
    if (r) openReq(r); else toast(`ไม่พบใบ #${id}`);
  }
})();
