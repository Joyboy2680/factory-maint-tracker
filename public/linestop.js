/* ===== บันทึกหยุดไลน์ (Line Stop) — 25 ก.ย. 2026 =====
 * หน้างาน: "Production จะได้กรอกแล้วเรามีเวลาจากเครื่องจักร ... ขึ้นแค่เครื่องที่หยุดเครื่องแรกเครื่องเดียวพอ
 *          ไม่งั้นกรอกตาเหลือก · OEE DATA เครื่องจะมาทุก 30 นาที ถ้า Production สร้างขึ้นมาก่อนแล้ว ถ้ามันตรงก็เอาไปใส่เลย"
 *
 * แถวในรายการมี 3 แบบ (server = line_stop.js):
 *   เครื่องหยุด ยังไม่มีสาเหตุ   -> ส้ม "ใส่สาเหตุ"   (เวลาจากเครื่อง ไม่ต้องพิมพ์)
 *   เครื่องหยุด มีสาเหตุแล้ว     -> เขียว
 *   ใบที่ Production ใส่เวลาเอง -> ฟ้า "รอข้อมูลเครื่อง" (เวลายังมาไม่ถึง) / เทา "ไม่พบในข้อมูลเครื่อง"
 *     ข้อมูลเครื่องมาแล้วเวลาตรง -> server จับคู่ให้เอง แถวกลายเป็นเขียว
 * ⚠ ไม่ต้องล็อกอิน — ชื่อผู้บันทึกจำไว้ใน localStorage ls_name
 *   ล็อกอินได้ (26 ต.ค. 2026 — ปุ่มในแถบข้าง หรือล็อกอินมาจาก /setup ในแท็บเดียวกัน) = ชื่อผู้บันทึกเป็นชื่อบัญชี แก้ช่องไม่ได้
 * ⚠ หยุดสั้นซ่อนได้ต่อไลน์ (ls_min_<ไลน์>) แต่แถวที่มีสาเหตุแล้วโชว์เสมอ และการจับคู่ใช้ทุกช่วงไม่สนตัวกรอง */
const $ = (id) => document.getElementById(id);
const QS = new URLSearchParams(location.search);
const ZONE = QS.get("zone") || "AUTOMATION";
const DEPT = QS.get("dept") || "";
const SHIFT_H = 7;
const MIN_DEFAULT = { A2: 2, A1: 0, EOL3: 5, EOL4: 5, COMMU: 5 };   // นาที — จากสถิติชีตเดิม (EOL จดแต่ ≥5 นาที)
let CFG = { lines: [], loss: [], issues: {}, names: [] };
let LINE = "", DAY = "", DATA = null, ROWS = [], EDIT = null;
// บัญชีที่ล็อกอิน (26 ต.ค. 2026) — หน้างาน: "production ไม่ได้เข้าสู่ระบบในหน้า Production หรอ"
//   เดิมหน้านี้ไม่ส่ง token เลย ล็อกอินที่ /setup มาแล้วก็ยังต้องพิมพ์ชื่อเอง (server ใช้ชื่อบัญชีอยู่แล้วถ้าได้ token)
let authToken = "";
try { authToken = sessionStorage.getItem("dcm_token") || ""; } catch {}
let ME = null;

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
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const lsGet = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const tsMs = (s) => new Date(String(s).replace(" ", "T")).getTime();
const hm = (ts) => (ts ? String(ts).slice(11, 16) : "");
const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const fmtDay = (d) => { const [y, m, dd] = d.split("-").map(Number); return `${dd} ${TH_MON[m - 1]} ${y + 543}`; };
function mins(sec) {
  const m = Math.round(sec / 60);
  if (m < 1) return "< 1 นาที";
  return m < 60 ? `${m} นาที` : `${Math.floor(m / 60)} ชม. ${m % 60} นาที`;
}
/* วันของกะ — ก่อน 07:00 ยังเป็นกะของเมื่อวาน (ตรงกับชีตเดิมและหน้า Machine OEE) */
function shiftToday() {
  const d = new Date();
  if (d.getHours() < SHIFT_H) d.setDate(d.getDate() - 1);
  return ymd(d);
}
const addDay = (d, n) => { const t = new Date(d + "T00:00:00"); t.setDate(t.getDate() + n); return ymd(t); };
const stName = (s) => String(s || "").replace(/_/g, " ");
const lossOf = (c) => CFG.loss.find((l) => l.code === c) || { code: c, sheet: c, th: c, ic: "•" };
let toastT = 0;
function toast(msg) {
  let t = $("sxToast");
  if (!t) { t = document.createElement("div"); t.id = "sxToast"; t.className = "sx-toast"; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add("on");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2600);
}
const minOf = (line) => { const v = lsGet("ls_min_" + line); return v === "" ? (MIN_DEFAULT[line] ?? 0) : +v; };

/* ---------- กะ (6 ต.ค. 2026) ----------
 * หน้างาน: "แบ่งช่วงการแสดงได้ไหม แบบกะเช้าโชว์ถึงเปลี่ยนกะ แล้วกะดึกก็แสดงกะดึก แต่เราสามารถเลือกได้ว่าจะดูกะเช้าหรือดึก"
 * กะเช้า (A) 07:00–19:00 · กะดึก (C) 19:00–07:00 ของวันกะเดียวกัน = SHIFT_TIME ใน server.js / หน้า Shift Change
 * เปิดหน้า / กด "วันนี้" = กะปัจจุบัน · กำลังดูกะปัจจุบันอยู่ ถึง 07:00 / 19:00 เลื่อนไปกะใหม่เอง · เลือกกะอื่น/วันอื่นเองแล้ว ไม่เลื่อนให้
 * กรองแค่หน้าจอ — Export / จับคู่อัตโนมัติ ยังใช้ทั้งวันกะ */
const NIGHT_H = 19;
const SHIFTS = [["A", "☀️ กะเช้า", "07–19"], ["C", "🌙 กะดึก", "19–07"], ["", "ทั้งวัน", ""]];
let SHIFT = "", SHIFT_CNT = null;
const shiftOfH = (h) => (h >= SHIFT_H && h < NIGHT_H ? "A" : "C");
const curShift = () => shiftOfH(new Date().getHours());
const shiftOfHm = (v) => shiftOfH(+String(v).slice(0, 2));
const inShift = (ms) => !SHIFT || shiftOfH(new Date(ms).getHours()) === SHIFT;
const shiftName = (k) => (k === "A" ? "กะเช้า" : k === "C" ? "กะดึก" : "ทั้งวัน");
function drawShift() {
  const c = SHIFT_CNT || {};
  $("lsShift").innerHTML = SHIFTS.map(([k, t, h]) =>
    `<button type="button" class="ls-sbtn${k === SHIFT ? " on" : ""}" data-sh="${k}">${t}${h ? `<small>${h}</small>` : ""}<i class="ls-badge"${c[k] ? "" : " hidden"}>${c[k] || ""}</i></button>`).join("");
  $("lsShift").querySelectorAll("[data-sh]").forEach((b) => { b.onclick = () => { SHIFT = b.dataset.sh; drawShift(); render(); }; });
}
/* ข้อความว่างของหน้า — "ของวันนี้" -> "ของกะเช้า" · ดูกะดึกของวันนี้ก่อน 19:00 = ยังไม่ถึงกะ */
function scopeTxt() { return SHIFT ? shiftName(SHIFT) : "วันนี้"; }
const nightNotYet = () => SHIFT === "C" && DAY === shiftToday() && curShift() === "A";

/* ---------- ธีม · เมนู ---------- */
function initShell() {
  const apply = (dark) => {
    document.body.classList.toggle("dark", !!dark);
    $("themeToggle").textContent = dark ? "☀️" : "🌙";
    lsSet("dcm_theme", dark ? "dark" : "light");
  };
  apply(lsGet("dcm_theme") ? lsGet("dcm_theme") === "dark" : !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches));
  $("themeToggle").onclick = () => apply(!document.body.classList.contains("dark"));
  const sb = document.querySelector(".sidebar");
  $("menuToggle").onclick = () => {
    if (matchMedia("(max-width: 860px)").matches) sb.classList.toggle("expanded");
    else sb.classList.toggle("collapsed");
  };
  $("navOverlay").onclick = () => sb.classList.remove("expanded");
  $("navClose").onclick = () => sb.classList.remove("expanded");
  $("homeLink").href = "/?" + new URLSearchParams({ ...(DEPT ? { dept: DEPT } : {}), zone: ZONE }).toString();
  $("navDay").onclick = () => sb.classList.remove("expanded");
  $("navExport").onclick = () => { sb.classList.remove("expanded"); openExport(); };
  $("navMc").onclick = () => { sb.classList.remove("expanded"); openAddMc(); };
  document.querySelectorAll("[data-close]").forEach((b) => { b.onclick = () => closeModal(b.dataset.close); });
  document.querySelectorAll("[data-now]").forEach((b) => {
    b.onclick = () => { const d = new Date(); $(b.dataset.now).value = `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  });
  $("loginOpen").onclick = () => { sb.classList.remove("expanded"); openLogin(); };
  $("loginClose").onclick = () => $("loginScreen").classList.add("hidden");
  $("loginBtn").onclick = doLogin;
  $("loginPass").onkeydown = (ev) => { if (ev.key === "Enter") doLogin(); };
  $("loginName").onkeydown = (ev) => { if (ev.key === "Enter") $("loginPass").focus(); };
  $("logoutBtn").onclick = doLogout;
  $("prodRegOpen").onclick = () => showReg(true);
  $("regBack").onclick = () => showReg(false);
  $("registerBtn").onclick = doRegister;
  $("regPass2").onkeydown = (ev) => { if (ev.key === "Enter") doRegister(); };
  applyUser();
}

/* ---------- เข้าสู่ระบบ (ไม่บังคับ) ---------- */
// นับเฉพาะบัญชีจริง: Production (dept PROD) หรือช่าง/หัวหน้า/ผู้ดูแล — ผู้เยี่ยมชม (guest ชั่วคราวจากหน้าอื่น) ไม่นับ ไม่ส่ง token
const realAcct = (u) => !!u && (u.dept === "PROD" || ["member", "leader", "admin"].includes(u.role));
const acctName = () => (ME ? ME.displayName || ME.username : "");
/* ปุ่มลบ (24 พ.ย. 2026 หน้างาน: "ปุ่มลบให้เห็น เฉพาะ LEADER ขึ้นไป และสำหรับ PRODUCTION ให้ SENIOR ของ SIS")
 * กติกาเดียวกับ canDelStop ใน server.js — ที่นี่แค่ซ่อนปุ่ม server ตรวจอีกชั้น */
function canDel(code) {
  if (!ME) return false;
  if (ME.role === "admin") return true;
  const L = ((CFG && CFG.lines) || []).find((l) => l.code === code) || {};
  const mine = (z) => !!ME.allZones || (ME.zones || []).includes(z);
  const zs = L.zones || [];
  if (ME.role === "leader") return zs.some(mine);
  return !!L.prodDel && ME.dept === "PROD" && !!ME.approved && ["senior", "leader"].includes(ME.prodRole) && zs.some(mine);
}
async function initSession() {
  if (!authToken) return;
  try {
    const r = await api("/api/auth/me");
    if (r && r.user && realAcct(r.user)) ME = r.user;
    else authToken = "";               // หมดอายุ / guest — ไม่ลบของใน sessionStorage (หน้าอื่นในแท็บนี้ยังใช้อยู่)
  } catch {}
}
function applyUser() {
  $("sideName").textContent = acctName() || lsGet("ls_name") || "Production";
  // ไม่ล็อกอิน: SIS แจ้งช่างได้ · AUTOMATION (หน้าไม่ใช่ ROBOT) บันทึกได้ด้วยชื่อที่พิมพ์ (26 พ.ย. 2026) · ที่เหลือดูอย่างเดียว
  $("sideIP").textContent = !ME ? (ROBOT ? (RL && RL.noLogin ? "แจ้งช่างได้เลย ไม่ต้องเข้าสู่ระบบ" : "ดูได้อย่างเดียว — เข้าสู่ระบบก่อนบันทึก") : "บันทึกได้เลย ไม่ต้องเข้าสู่ระบบ (พิมพ์ชื่อผู้บันทึก)")
    : ME.dept === "PROD" ? (ME.approved ? "Production " + String(ME.prodRole || "member").toUpperCase() : "Production (รออนุมัติ)")
    : ME.supervisor ? "Supervisor" : { admin: "ผู้ดูแลระบบ", leader: "หัวหน้า / ENG", member: "ช่าง" }[ME.role] || ME.role;
  $("loginOpen").classList.toggle("hidden", !!ME);
  $("logoutBtn").classList.toggle("hidden", !ME);
}
/* สมัครบัญชี Production ในหน้าต่างเข้าสู่ระบบ (26 พ.ย. 2026) — แบบเดียวกับ /setup (doRegister ใน setup.js) · zone = พื้นที่ของหน้านี้ */
function showReg(on) {
  $("loginBox").hidden = on; $("regBox").hidden = !on; $("regErr").textContent = ""; $("regErr").style.color = "";
  $("regZone").textContent = ZONE;
  setTimeout(() => (on ? $("regName") : $("loginName")).focus(), 30);
}
async function doRegister() {
  const username = $("regName").value.trim(), password = $("regPass").value, name = $("regReal").value.trim();
  if (username.length < 2) { $("regErr").textContent = "กรอกเลขพนักงาน"; return; }
  if (password !== $("regPass2").value) { $("regErr").textContent = "รหัสผ่านสองช่องไม่ตรงกัน"; return; }
  const btn = $("registerBtn"); btn.disabled = true;
  try {
    const r = await post("/api/auth/register", { username, password, name, zone: ZONE, dept: "PROD" });
    $("regErr").style.color = r.ok ? "#16a34a" : "";
    $("regErr").textContent = r.ok ? (r.message || "สมัครแล้ว") : (r.error || "สมัครไม่สำเร็จ");
    if (r.ok) { $("loginName").value = username; $("regPass").value = ""; $("regPass2").value = ""; setTimeout(() => { if (!$("regBox").hidden) showReg(false); }, 2500); }
  } catch (e) { $("regErr").textContent = e.message; }
  finally { btn.disabled = false; }
}
function openLogin(msg) {
  showReg(false);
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
    authToken = r.token;
    try { sessionStorage.setItem("dcm_token", r.token); } catch {}
    ME = realAcct(r.user) ? r.user : null;
    if (!ME) authToken = "";
    $("loginPass").value = "";
    $("loginScreen").classList.add("hidden");
    applyUser();
    loadConfig(true).then(syncMcNav);   // สิทธิ์เพิ่มเครื่องตามบัญชีที่เพิ่งเข้า
    toast(ME ? `เข้าสู่ระบบแล้ว — ${acctName()}` : "บัญชีนี้ยังไม่ได้รับอนุมัติ — บันทึกได้โดยพิมพ์ชื่อเอง");
  } catch (e) { $("loginErr").textContent = e.message; }
  finally { btn.disabled = false; }
}
async function doLogout() {
  if (modalOpen()) { toast("ปิดหน้าต่างที่กรอกอยู่ก่อน"); return; }
  try { await api("/api/auth/logout", { method: "POST" }); } catch {}
  authToken = ""; ME = null;
  try { sessionStorage.removeItem("dcm_token"); } catch {}
  document.querySelector(".sidebar").classList.remove("expanded");
  applyUser(); toast("ออกจากระบบแล้ว");
  loadConfig(true).then(syncMcNav);
}
/* ---------- เพิ่มเครื่องของไลน์ (25 พ.ย. 2026) ----------
 * หน้างาน: "ด้านข้างของ LINE STOP ทุก ZONE ทำให้สามารถเพิ่มเครื่องได้ไหม เห็น LEADER ขึ้นไป"
 * เมนูโผล่เมื่อ server บอกว่าบัญชีนี้เพิ่มเครื่องได้อย่างน้อยหนึ่งไลน์ (lines[].canAddMc = หัวหน้า/ENG/ผู้ดูแล ของพื้นที่) — server เช็คซ้ำตอนบันทึก
 * เครื่องจากใบ Daily = ดูอย่างเดียว · เครื่องที่เพิ่มจากหน้านี้ = ลบได้ (ใบเก่ายังขึ้นชื่อ) */
const mcLines = () => ((CFG && CFG.lines) || []).filter((l) => l.canAddMc);
function syncMcNav() { $("navMc").style.display = mcLines().length ? "" : "none"; }
function lineMcList(L) { return L.robot ? rsMachines() : L.mcs || []; }
let MC_LINE = "";
function openAddMc() {
  const ls = mcLines();
  if (!ls.length) return toast("เพิ่มเครื่องได้เฉพาะหัวหน้า / ENG ขึ้นไป — เข้าสู่ระบบก่อน");
  if (!ls.some((l) => l.code === MC_LINE)) MC_LINE = (ls.find((l) => l.code === LINE) || ls[0]).code;
  drawAddMc();
  $("mcModal").classList.remove("hidden");
  setTimeout(() => { const i = $("mcName"); if (i) i.focus(); }, 60);
}
function drawAddMc(msg) {
  const ls = mcLines(), L = ls.find((l) => l.code === MC_LINE) || ls[0];
  if (!L) { closeModal("mcModal"); syncMcNav(); return; }
  const all = lineMcList(L), list = [...all.filter((m) => m.extra), ...all.filter((m) => !m.extra)];   // ที่เพิ่มเองขึ้นก่อน
  const groups = [...new Set(list.map((m) => m.group || "").filter(Boolean))];
  const keep = { name: ($("mcName") || {}).value || "", grp: ($("mcGrp") || {}).value || "" };
  $("mcBody").innerHTML = `
    ${ls.length > 1 ? `<label class="ls-mcm-row"><span>ไลน์</span><select id="mcLine">${ls.map((l) => `<option value="${esc(l.code)}"${l.code === L.code ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select></label>` : `<div class="ls-mcm-line">ไลน์ <b>${esc(L.name)}</b></div>`}
    <div class="ls-mcm-add">
      <input type="text" id="mcName" maxlength="60" placeholder="ชื่อเครื่อง เช่น CONVEYOR 2" value="${esc(keep.name)}" />
      ${L.robot ? `<input type="text" id="mcGrp" maxlength="60" list="mcGrpList" placeholder="กลุ่ม (ไม่ใส่ก็ได้)" value="${esc(keep.grp)}" /><datalist id="mcGrpList">${groups.map((g) => `<option value="${esc(g)}">`).join("")}</datalist>` : ""}
      <button type="button" class="btn-primary" id="mcAdd">➕ เพิ่ม</button>
    </div>
    <div class="ls-err" id="mcErr">${esc(msg || "")}</div>
    <div class="ls-mcm-h">เครื่องในไลน์นี้ (${list.length})</div>
    <div class="ls-mcm-list">${list.map((m) => `<div class="ls-mcm-it${m.extra ? " extra" : ""}">
        <span class="ls-mcm-n">${esc(m.name)}${m.group ? ` <small>· ${esc(m.group)}</small>` : ""}</span>
        ${m.extra ? `<button type="button" class="ls-mcm-del" data-mc-del="${esc(m.code)}" title="ลบเครื่องนี้">🗑️</button>` : `<small class="ls-mcm-tag">จากใบ Daily</small>`}
      </div>`).join("") || `<div class="sx-empty">ยังไม่มีเครื่อง</div>`}</div>`;
  if ($("mcLine")) $("mcLine").onchange = () => { MC_LINE = $("mcLine").value; drawAddMc(); };
  $("mcName").onkeydown = (e) => { if (e.key === "Enter") addLineMc(); };
  $("mcAdd").onclick = addLineMc;
  $("mcBody").querySelectorAll("[data-mc-del]").forEach((b) => { b.onclick = () => delLineMc(b.dataset.mcDel); });
}
async function addLineMc() {
  const name = $("mcName").value.trim(), btn = $("mcAdd");
  if (!name) { $("mcErr").textContent = "ใส่ชื่อเครื่อง"; $("mcName").focus(); return; }
  btn.disabled = true; btn.textContent = "กำลังเพิ่ม…";
  try {
    const r = await post("/api/linestop/machine", { line: MC_LINE, name, group: $("mcGrp") ? $("mcGrp").value.trim() : "", zone: ZONE });
    if (!r.ok) { $("mcErr").textContent = r.error || "เพิ่มไม่สำเร็จ"; return; }
    $("mcName").value = "";
    await loadConfig(true); syncMcNav();
    drawAddMc(); render();
    toast(`เพิ่มเครื่อง ${r.name} แล้ว`);
  } catch (e) { $("mcErr").textContent = e.message; }
  finally { if (document.body.contains(btn)) { btn.disabled = false; btn.textContent = "➕ เพิ่ม"; } }
}
async function delLineMc(code) {
  const L = mcLines().find((l) => l.code === MC_LINE) || {};
  const m = lineMcList(L).find((x) => x.code === code) || { name: code };
  const ok = await niceConfirm({ icon: "🗑️", title: "ลบเครื่องนี้?", message: `${m.name} — ใบแจ้งหยุดที่บันทึกไว้แล้วไม่หาย (ยังขึ้นชื่อเครื่องเดิม)`, okText: "ลบ", cancelText: "ไม่ลบ", danger: true });
  if (!ok) return;
  try {
    const r = await post(`/api/linestop/machine/${encodeURIComponent(code)}/delete`, {});
    if (!r.ok) return drawAddMc(r.error || "ลบไม่สำเร็จ");
    await loadConfig(true); syncMcNav();
    drawAddMc(); render();
    toast(`ลบเครื่อง ${m.name} แล้ว`);
  } catch (e) { drawAddMc(e.message); }
}
function closeModal(id) {
  $(id).classList.add("hidden");
  if (id === "stopModal" || id === "rsModal") { EDIT = null; RS_EDIT = null; if (pendingReload) { pendingReload = false; loadDay(); } }
}

/* ---------- ไลน์ · วันที่ ---------- */
/* แถบเลือกไลน์ = ช่องค้นหา + dropdown (19 พ.ย. 2026 — หน้างาน "ให้ปรับทุก ZONE ทั้ง setup และ line stop")
 * หน้าตาเดียวกับตัวกรองเครื่องของ ROBOT/SIS ข้างล่าง (คลาส ls-mcf) · ค้นได้ทั้งชื่อไลน์และชื่อ/รหัสเครื่องในไลน์ (l.mcs)
 * → พิมพ์ชื่อเครื่องแล้วไปไลน์ของเครื่องนั้นเลย · ตัวเลข "รอใส่สาเหตุ" รู้เฉพาะไลน์ที่โหลดอยู่ (LINE_TODO — ข้อมูลโหลดทีละไลน์)
 * ของเดิม (แท็บทีละไลน์): _bak/public/linestop.js/linestop.js.bak_pre_mcf_all_1119 */
let LQ = "", LINE_TODO = {};
function pickLine(code) { LINE = code; lsSet("ls_line", LINE); fillLinePick(false); drawMin(); loadDay(); }
function fillLinePick(fromSearch) {
  const sel = $("lsLinePick");
  const q = LQ.trim().toLowerCase();
  const hit = CFG.lines.filter((l) => !q || [l.name, l.code, ...(l.mcs || []).map((m) => `${m.name} ${m.code}`)].join(" ").toLowerCase().includes(q));
  sel.innerHTML = hit.map((l) => `<option value="${esc(l.code)}">${esc(l.name)}${l.machine ? "" : " (ใส่เวลาเอง)"}${LINE_TODO[l.code] ? ` (${LINE_TODO[l.code]} รอใส่สาเหตุ)` : ""}</option>`).join("")
    || `<option value="" disabled>ไม่พบไลน์ที่ค้น</option>`;
  if (fromSearch && q && hit.length && !hit.some((l) => l.code === LINE)) return pickLine(hit[0].code);
  sel.value = LINE;
  if (sel.value !== LINE) sel.selectedIndex = -1;
}
function drawLines() {
  $("lsLines").classList.add("ls-mcf");
  if (!$("lsLineQ")) {
    $("lsLines").innerHTML = `<label class="ls-mcq"><span aria-hidden="true">🔍</span>
        <input type="search" id="lsLineQ" placeholder="ค้นหาไลน์หรือเครื่อง" autocomplete="off" aria-label="ค้นหาไลน์หรือเครื่อง" /></label>
      <select class="ls-mcpick" id="lsLinePick" aria-label="เลือกไลน์"></select>`;
    $("lsLineQ").value = LQ;
    $("lsLineQ").oninput = () => { LQ = $("lsLineQ").value; fillLinePick(true); };
    $("lsLinePick").onchange = (ev) => { if (ev.target.value) pickLine(ev.target.value); };
  }
  fillLinePick(false);
}
function drawMin() {
  const cur = minOf(LINE);
  const opts = [[0, "ทั้งหมด"], [1, "≥ 1 นาที"], [2, "≥ 2 นาที"], [5, "≥ 5 นาที"]];
  const L = CFG.lines.find((l) => l.code === LINE);
  $("lsMin").innerHTML = L && L.machine
    ? `<span class="ls-min-l">แสดงหยุด</span>` + opts.map(([v, t]) => `<button type="button" class="ls-mbtn${v === cur ? " on" : ""}" data-min="${v}">${t}</button>`).join("")
    : "";
  $("lsMin").querySelectorAll("[data-min]").forEach((b) => {
    b.onclick = () => { lsSet("ls_min_" + LINE, b.dataset.min); drawMin(); render(); };
  });
}
function setDay(d) {
  const today = shiftToday();
  DAY = d > today ? today : d;
  $("dDay").value = DAY;
  $("dDay").max = today;
  $("dNext").disabled = DAY >= today;
  $("dToday").classList.toggle("on", DAY === today);
  loadDay();
}

/* ---------- โหลด + วาด ---------- */
let loadSeq = 0, pendingReload = false;
const modalOpen = () => !$("stopModal").classList.contains("hidden") || !$("rsModal").classList.contains("hidden");
// เปิดใบจาก ?open= ครั้งเดียว หลังโหลดวันนั้นเสร็จ (เรียกท้าย loadDay)
function openFromLink() {
  if (!OPEN_ID || !ROBOT || !DATA) return;
  const e = (DATA.entries || []).find((x) => x.id === OPEN_ID);
  OPEN_ID = 0;
  if (!e) { toast("ไม่พบใบนี้ในวันที่เลือก — อาจปิดงานไปแล้ว"); return; }
  openRobot(e);
  if (!e.tech_no && !e.fix_end) rsAcceptOpen();
}
async function loadDay() {
  const my = ++loadSeq;
  if (!DATA || DATA.line !== LINE || DATA.day !== DAY) $("lsList").innerHTML = `<div class="sx-empty">กำลังโหลด…</div>`;
  try {
    const d = await api(`/api/linestop/day?line=${encodeURIComponent(LINE)}&day=${DAY}`);
    if (my !== loadSeq) return;                 // เปลี่ยนไลน์/วันระหว่างรอ — ทิ้งผลเก่า
    if (!d || !d.ok) throw new Error((d && d.error) || "โหลดไม่สำเร็จ");
    DATA = d;
    if (d.matched) toast(`ข้อมูลเครื่องมาแล้ว — จับคู่ให้ ${d.matched} รายการ`);
    render();
    openFromLink();
  } catch (e) {
    if (my !== loadSeq) return;
    $("lsList").innerHTML = `<div class="sx-empty">${esc(e.message)} <button type="button" class="btn-ghost" onclick="loadDay()">ลองใหม่</button></div>`;
  }
}
function buildRows() {
  const d = DATA, byKey = {};
  d.entries.forEach((e) => { if (e.gap_key) byKey[e.gap_key] = e; });
  const rows = d.stops.map((s) => ({ kind: "m", t: tsMs(s.start), s, e: byKey[s.key] || null }));
  const keys = new Set(d.stops.map((s) => s.key));
  d.entries.filter((e) => !e.gap_key || !keys.has(e.gap_key)).forEach((e) => rows.push({ kind: "e", t: tsMs(e.m_start || e.t_start), e }));
  return rows.sort((a, b) => a.t - b.t);
}
/* Plan Start (17 ต.ค. 2026) — ไม่ใช่การหยุด เป็นเวลาที่ไลน์เริ่มเดินตามแผน · Plan Stop ที่ไม่ใส่เวลาจบ = หยุดข้ามวันจนกว่าจะกด Plan Start
 * (หน้างาน: "ถ้าวันก่อนใส่ Plan STOP ก็ไม่ต้องขึ้น OEE ของวันถัดมาเพราะไม่มีแผน เพิ่มประเภท Plan Start จะได้รู้ว่าเริ่มรันงานแล้ว") */
const isMark = (code) => !!lossOf(code).mark;
const openPlan = (e) => e && e.loss === "PLANSTOP" && !e.t_end && e.src !== "import";
function stateOf(r) {
  if (r.kind === "m") return r.e ? "done" : "todo";
  if (r.e.loss === "QUALITY") return "qty";
  if (isMark(r.e.loss)) return "start";
  if (r.e.gap_key) return "done";                  // ผูกไว้กับช่วงที่ตอนนี้ถูกตัดด้วยเกณฑ์ขั้นต่ำ
  const L = CFG.lines.find((l) => l.code === LINE);
  if (!L || !L.machine || DATA.noMachine || r.e.src === "setup") return "manual";   // COMMU ก่อนมี Serial_data · Change Over จากใบ Setup ไม่ต้องจับคู่กับเครื่อง
  return !DATA.lastTs || tsMs(r.e.t_start) > tsMs(DATA.lastTs) ? "wait" : "nomatch";
}
/* ไลน์หยุดอยู่ตอนนี้ (real time · 26 พ.ย. 2026 หน้างาน: "line stop automation ปรับเป็น real time เลย")
 * server ส่ง ongoing {since: เวลาชิ้นล่าสุด} เมื่อไม่มีชิ้นใหม่ทั้งไลน์เกินเกณฑ์ (LIVE_GAP ใน line_stop.js) · ขึ้นแถบแดงเหนือรายการ + นาฬิกาเดินทุกวินาที
 * โชว์เมื่อหยุดนานถึงตัวกรอง "≥ N นาที" ของไลน์นั้นด้วย · เครื่องกลับมาเดิน = server ยิง "monitor" → โหลดใหม่ → แถบหาย แถวใหม่ขึ้นให้ใส่สาเหตุ */
let LIVE_SKEW = 0;
function liveBox() {
  let b = $("lsLive");
  if (!b) { b = document.createElement("div"); b.id = "lsLive"; b.className = "ls-live"; b.hidden = true; $("lsList").before(b); }
  return b;
}
function liveTick() {
  const b = liveBox(), o = DATA && DATA.ongoing;
  const on = !!(o && !ROBOT && DATA.line === LINE && DAY === shiftToday() && inShift(Date.now()));
  if (!on) { b.hidden = true; return; }
  const sec = Math.max(0, Math.round((Date.now() + LIVE_SKEW - tsMs(o.since)) / 1000));
  if (sec < Math.max(60, minOf(LINE) * 60)) { b.hidden = true; return; }
  const p = (n) => String(n).padStart(2, "0");
  const clock = sec >= 3600 ? `${Math.floor(sec / 3600)}:${p(Math.floor((sec % 3600) / 60))}:${p(sec % 60)}` : `${Math.floor(sec / 60)}:${p(sec % 60)}`;
  const t = b.querySelector("[data-live-clock]");
  if (t && !b.hidden && b.dataset.since === o.since) { t.textContent = clock; return; }
  b.dataset.since = o.since;
  b.innerHTML = `<span class="ls-live-dot" aria-hidden="true"></span><b>ไลน์หยุดอยู่ตอนนี้</b>
    <span class="ls-live-t">⏱ <b data-live-clock>${clock}</b></span>
    <span class="ls-live-s">ชิ้นล่าสุด ${hm(o.since)}${String(o.since).slice(16, 19)} · เครื่องกลับมาเดินแล้วแถวจะขึ้นให้ใส่สาเหตุเอง</span>`;
  b.hidden = false;
}
function render() {
  const d = DATA;
  if (!d) return;
  LIVE_SKEW = d.now ? tsMs(d.now) - Date.now() : 0;
  liveTick();
  if (ROBOT) { $("lsPlan").hidden = true; return renderRobot(); }
  const L0 = CFG.lines.find((l) => l.code === LINE) || {};
  const L = d.noMachine ? { ...L0, machine: false } : L0;   // วันก่อนมีเวลาจากเครื่องของไลน์นี้ = หน้าตาแบบใส่เวลาเอง
  const min = minOf(LINE) * 60;
  const every = buildRows();
  SHIFT_CNT = { A: 0, C: 0, "": 0 };
  every.forEach((r) => { if (stateOf(r) === "todo" && r.s.sec >= min) { SHIFT_CNT[shiftOfH(new Date(r.t).getHours())]++; SHIFT_CNT[""]++; } });
  drawShift();
  const all = every.filter((r) => inShift(r.t));
  const onlyTodo = $("lsOnlyTodo").checked;
  let hidden = 0;
  ROWS = all.filter((r) => {
    const st = stateOf(r);
    if (r.kind === "m" && !r.e && r.s.sec < min) { hidden++; return false; }
    if (onlyTodo && st !== "todo") return false;
    return true;
  });
  const todo = all.filter((r) => stateOf(r) === "todo" && r.s.sec >= min).length;
  if ((LINE_TODO[LINE] || 0) !== todo) { LINE_TODO[LINE] = todo; if ($("lsLinePick")) fillLinePick(false); }

  // แถบสถานะ: ข้อมูลเครื่องถึงกี่โมง
  const today = DAY === shiftToday();
  $("lsStatus").innerHTML = !L.machine
    ? `<span class="ls-st-i">✍️</span> ไลน์นี้ยังไม่มีเวลาหยุดจากเครื่อง — ใส่เวลาเองแบบชีตเดิม`
    : d.note ? `<span class="ls-st-i">⚠️</span> ${esc(d.note)}`
    : `<span class="ls-st-i">🕒</span> ข้อมูลเครื่องล่าสุด <b>${esc(d.lastTs ? fmtDay(d.lastTs.slice(0, 10)) + " " + hm(d.lastTs) : "—")}</b>`
      + (today ? (d.live ? ` <span class="ls-st-s">· สดจาก Serial_data — เครื่องมีข้อมูลใหม่แล้วหน้านี้อัปเดตเอง · กำลังหยุดอยู่ขึ้นแถบแดงด้านบน</span>`
        : ` <span class="ls-st-s">· มาใหม่ทุก ~30 นาที ถ้าบันทึกก่อน พอเวลาตรงระบบจับคู่ให้เอง</span>`) : "");
  drawPlan();

  // สรุปวัน: เวลาหยุดรวมของ "เครื่องแรก" + แยกตามประเภท
  const stopSec = all.filter((r) => r.kind === "m" && r.s.sec >= min).reduce((a, r) => a + r.s.sec, 0);
  const byLoss = {};
  all.forEach((r) => {
    if (!r.e) return;
    const sec = r.kind === "m" ? r.s.sec : (r.e.m_start && r.e.m_end ? (tsMs(r.e.m_end) - tsMs(r.e.m_start)) / 1000
      : r.e.t_end ? (tsMs(r.e.t_end) - tsMs(r.e.t_start)) / 1000 : 0);
    const k = r.e.loss; byLoss[k] = byLoss[k] || { sec: 0, n: 0, qty: 0, at: [] };
    byLoss[k].sec += sec; byLoss[k].n++; byLoss[k].qty += +r.e.qty || 0; byLoss[k].at.push(hm(r.e.t_start));
    if (openPlan(r.e)) byLoss[k].open = true;              // ยังไม่จบ — นับนาทีไม่ได้ (เดิมขึ้น "< 1 นาที")
  });
  $("lsSum").innerHTML = `
    <div class="ls-kpi${todo ? " warn" : " ok"}"><b>${todo}</b><span>ยังไม่ใส่สาเหตุ</span></div>
    ${L.machine ? `<div class="ls-kpi"><b>${all.filter((r) => r.kind === "m" && r.s.sec >= min).length}</b><span>ครั้งที่ไลน์หยุด</span></div>
    <div class="ls-kpi"><b>${mins(stopSec)}</b><span>หยุดรวม (เครื่องแรก)</span></div>` : ""}
    <div class="ls-bylos">${Object.keys(byLoss).map((k) => { const l = lossOf(k), v = byLoss[k];
      return `<span class="ls-lp lp-${k}">${l.ic} ${esc(l.sheet)} · ${k === "QUALITY" ? v.qty + " ชิ้น" : l.mark ? v.at.join(", ") : v.open ? (v.sec >= 60 ? mins(v.sec) + " + " : "") + "หยุดจนกว่าจะ Plan Start" : mins(v.sec)}</span>`; }).join("")}</div>`;

  if (!ROWS.length) {
    $("lsList").innerHTML = `<div class="sx-empty${!todo && all.length ? " sx-empty-ok" : ""}">${
      all.length ? (onlyTodo ? "✅ ใส่สาเหตุครบทุกครั้งที่หยุดแล้ว" : "ไม่มีรายการที่ตรงกับตัวกรอง")
      : nightNotYet() ? "🌙 ยังไม่ถึงกะดึก (เริ่ม 19:00)"
      : L.machine ? (today ? `ยังไม่มีข้อมูลหยุดของ${scopeTxt()}` : `${scopeTxt()}ไม่มีข้อมูลหยุดจากเครื่อง`) : `ยังไม่มีการบันทึกหยุดของ${scopeTxt()}`}</div>`
      + (hidden ? `<div class="ls-hid">ซ่อนหยุดสั้นไว้ ${hidden} ครั้ง — กด "ทั้งหมด" ด้านบนเพื่อดู</div>` : "");
    return;
  }
  $("lsList").innerHTML = ROWS.map((r, i) => rowHtml(r, i)).join("")
    + (hidden ? `<div class="ls-hid">ซ่อนหยุดสั้นกว่า ${minOf(LINE)} นาที ไว้ ${hidden} ครั้ง</div>` : "");
  $("lsList").querySelectorAll("[data-row]").forEach((b) => { b.onclick = () => openStop(ROWS[+b.dataset.row]); });
}
function rowHtml(r, i) {
  const st = stateOf(r), e = r.e, s = r.s;
  const a = s ? s.start : (e.m_start || e.t_start), b = s ? s.end : (e.m_end || e.t_end);
  const sec = s ? s.sec : (a && b ? (tsMs(b) - tsMs(a)) / 1000 : 0);
  const l = e ? lossOf(e.loss) : null;
  const pill = st === "todo" ? `<span class="sx-pill st-pending">ยังไม่ใส่สาเหตุ</span>`
    : st === "wait" ? `<span class="sx-pill st-resolved">⏳ รอข้อมูลเครื่อง</span>`
    : st === "nomatch" ? `<span class="sx-pill ls-pill-grey">ไม่พบในข้อมูลเครื่อง</span>` : "";
  const what = e ? `<span class="ls-lp lp-${e.loss}">${l.ic} ${esc(l.sheet)}</span>${e.loss === "QUALITY" ? ` <b>${e.qty} ชิ้น</b>` : ""}`
    + (openPlan(e) ? `<span class="ls-plan-tag">⏳ หยุดจนกว่าจะกด Plan Start</span>` : l.mark ? `<span class="ls-plan-tag go">ไลน์เริ่มเดินตามแผน</span>`
      : e.src === "setup" ? `<span class="ls-plan-tag go">ระบบลงให้เอง: ขอ Setup ถึงเริ่มผลิต</span>` : "") : "";
  // Production เลือกเครื่องต้นเหตุเอง — "ST||" = Process ก่อนหน้า/ถัดไปที่ไม่ได้หยุดใน log (26 ต.ค. 2026)
  const cz = s && e && e.cause_key ? (s.members || []).find((m) => m.key === e.cause_key)
    || (/^[^|]+\|\|$/.test(e.cause_key) ? { station: e.cause_key.split("|")[0], machine: "" } : null) : null;
  const mc = cz ? `🏭 <b>${esc(stName(cz.station))}${cz.machine ? " / " + esc(cz.machine) : ""}</b> หยุดก่อน <small class="ls-by">(Production ระบุ)</small>`
      + ` <span class="ls-follow" title="${esc((s.members || []).map((m) => stName(m.station)).join(", "))}">+${(s.members || []).length - 1} เครื่องหยุดตาม</span>`
    : s ? `🏭 <b>${esc(stName(s.station))}${s.machine && !/^EOL/.test(s.machine) ? " / " + esc(s.machine) : ""}</b> หยุดก่อน`
      + (s.follow.length ? ` <span class="ls-follow" title="${esc(s.follow.map(stName).join(", "))}">+${s.follow.length} เครื่องหยุดตาม</span>` : "")
    : e && e.m_station ? `🏭 ${esc(stName(e.m_station))}` : "";
  return `<button type="button" class="ls-row st-${st}" data-row="${i}">
    <span class="ls-t"><b>${hm(a)}</b>${b && e?.loss !== "QUALITY" ? `<small>– ${hm(b)}</small>` : ""}</span>
    <span class="ls-m">
      <span class="ls-l1">${what}${pill}${sec && e?.loss !== "QUALITY" ? `<span class="ls-dur">${mins(sec)}</span>` : ""}</span>
      ${e && e.issue ? `<span class="ls-issue">${esc(e.issue)}</span>` : ""}
      <span class="ls-l3">${mc}${e && e.by_name ? `<span class="ls-by">✍️ ${esc(e.by_name)}</span>` : ""}</span>
    </span>
    <span class="ls-go">${st === "todo" ? "ใส่สาเหตุ ›" : "แก้ ›"}</span>
  </button>`;
}

/* แถบ "หยุดตามแผนอยู่" — Plan Stop ที่ไม่ใส่เวลาจบ (วันนี้หรือวันก่อน) ยังไม่มี Plan Start ตามมา (server: planOpenAt) */
function drawPlan() {
  const p = DATA && DATA.planOpen, box = $("lsPlan");
  box.hidden = !p;
  if (!p) { box.innerHTML = ""; return; }
  const when = (p.day !== DAY ? fmtDay(p.start.slice(0, 10)) + " " : "") + hm(p.start);
  // resumed = ไลน์กลับมาผลิตจริงแล้วแต่ยังไม่มีใครกด Plan Start — OEE ตัดเองที่เวลานั้นแล้ว (oee_board.js planEnd)
  const back = p.resumed ? (p.resumed.slice(0, 10) !== p.start.slice(0, 10) ? fmtDay(p.resumed.slice(0, 10)) + " " : "") + hm(p.resumed) : "";
  box.innerHTML = `<span class="ls-plan-t"><span>🗓️ <b>หยุดตามแผนตั้งแต่ ${esc(when)}</b>${p.issue ? ` · ${esc(p.issue)}` : ""}</span>
      <small>${back ? `เครื่องกลับมาผลิตตั้งแต่ ~${esc(back)} แต่ยังไม่มีใครกด Plan Start — OEE เริ่มนับจากเวลาเครื่องให้แล้ว กด Plan Start เพื่อลงเวลาเริ่มจริง`
        : "OEE ไม่นับช่วงนี้จนกว่าไลน์จะเริ่มเดิน — เริ่มเดินแล้วกด Plan Start"}</small></span>
    <button type="button" class="btn-primary ls-plan-go" id="lsPlanGo">▶️ Plan Start</button>`;
  $("lsPlanGo").onclick = () => { openStop(null); pickedLoss = "PLANSTART"; drawLoss(); syncQty(); };
}

/* ---------- ใส่สาเหตุ ---------- */
let pickedLoss = "";
function drawLoss() {
  // Plan Start ไม่ใช่การหยุด — ไม่ให้เลือกกับแถวที่ผูกกับเครื่องหยุด
  const linked = !!(EDIT && (EDIT.s || (EDIT.e && EDIT.e.gap_key)));
  $("smLoss").innerHTML = CFG.loss.filter((l) => !(linked && l.mark)).map((l) =>
    `<button type="button" class="sx-opt ls-lo${l.code === pickedLoss ? " on" : ""}" data-loss="${l.code}">
       <b>${l.ic} ${esc(l.sheet)}</b><small>${esc(l.th)}</small></button>`).join("");
  $("smLoss").querySelectorAll("[data-loss]").forEach((b) => { b.onclick = () => { pickedLoss = b.dataset.loss; drawLoss(); syncQty(); }; });
}
function syncQty() {
  const q = pickedLoss === "QUALITY", mk = isMark(pickedLoss);
  $("smQtyBox").classList.toggle("hidden", !q);
  $("smIssueReq").classList.toggle("hidden", q || mk);
  // Plan Start: มีแค่เวลาเริ่มเดิน · ทั้งไลน์ (ไม่ต้องเลือกเครื่อง) · สาเหตุไม่บังคับ
  $("smEndBox").classList.toggle("hidden", mk);
  $("smStartL").textContent = mk ? "เริ่มเดิน" : "เริ่มหยุด";
  $("smTimeH").textContent = mk ? "เวลาเริ่มเดิน" : SHOW_MC ? "เครื่อง · เวลาหยุด" : "เวลาหยุด";
  $("smMcBox").classList.toggle("hidden", !SHOW_MC || mk);
  $("smTimeHint").textContent = mk ? "ไลน์เริ่มเดินตามแผน — หยุดตามแผนที่ไม่ได้ใส่เวลาจบจะสิ้นสุดตรงนี้ และ OEE เริ่มนับต่อจากเวลานี้"
    : "ข้อมูลเครื่องมาทุก ~30 นาที — ถ้าเวลาตรงกับที่เครื่องหยุด ระบบจับคู่ให้เอง แล้วใช้เวลาจากเครื่องแทน";
  if (EDIT && !EDIT.e && !EDIT.s) $("smTitle").textContent = mk ? "▶️ Plan Start — ไลน์เริ่มเดิน" : "บันทึกหยุด (ใส่เวลาเอง)";
  if (q && !$("smStart").value && !$("smStart").disabled) $("smStart").value = "07:00";
}
/* 6 ต.ค. 2026 หน้างาน: "มีการกรอกค่ามาแล้วพอไปดูก็ไม่เห็นมีอาการใหม่มาเลย"
 * เดิมโชว์ 12 อันดับใช้บ่อยสุด — ประวัติชีตเดิมนับเป็นร้อย อาการที่เพิ่งพิมพ์ (1 ครั้ง) ไม่เคยขึ้น
 * ตอนนี้: ที่พิมพ์ล่าสุด (recent จาก server · ป้าย "ใหม่") ขึ้นก่อน แล้วต่อด้วยใช้บ่อย · พิมพ์ในช่อง = ค้นจากทั้งชุด */
function drawIssues() {
  const pool = CFG.issues[LINE] || [];
  const t = $("smIssue").value.trim().toLowerCase();
  const list = t ? pool.filter((x) => x.issue.toLowerCase().includes(t)).slice(0, 16)
    : [...pool.filter((x) => x.recent).slice(0, 6), ...pool.filter((x) => !x.recent)].slice(0, 16);
  $("smIssues").innerHTML = list.length
    ? list.map((x, i) => `<button type="button" class="sx-chip${x.issue.toLowerCase() === t ? " on" : ""}" data-iss="${i}" title="ใช้ไปแล้ว ${x.n} ครั้ง">${x.recent ? '<i class="ls-new">ใหม่</i>' : ""}${esc(x.issue)}</button>`).join("")
    : `<span class="ls-hint">${t && pool.length ? "ไม่มีที่ตรงกับที่พิมพ์ — บันทึกได้เลย ครั้งหน้าขึ้นเป็นปุ่มเอง" : "ยังไม่มีสาเหตุที่เคยใส่ของไลน์นี้"}</span>`;
  $("smIssues").querySelectorAll("[data-iss]").forEach((b) => {
    b.onclick = () => {
      const x = list[+b.dataset.iss];
      $("smIssue").value = x.issue;
      causeFromIssue();
      drawIssues();
      if (!pickedLoss && x.loss) { pickedLoss = x.loss; drawLoss(); syncQty(); }
    };
  });
}
/* เครื่องที่หยุดก่อนจริง (1 ต.ค. 2026) — ไลน์ A2 หยุดพร้อมกันทั้งไลน์ ข้อมูลเครื่องบอกต้นเหตุไม่ได้ ให้ Production เลือก */
let pickedCause = "", pickedNear = "", NEAR = [], CAUSE_GRP = null, causeTouched = false;
/* ---------- เครื่องของใบที่เพิ่มเอง (6 ต.ค. 2026) ----------
 * หน้างาน: "ใน PRODUCTION LINE STOP เวลาเพิ่มเองไม่มีให้เลือกเครื่อง" — รายชื่อมาจาก CFG.lines[].mcs (line_stop.js)
 * "*" = ทั้งไลน์ (รอวัตถุดิบ / หยุดตามแผน ไม่ใช่เครื่องใดเครื่องหนึ่ง) · เก็บเป็นชื่อเครื่องใน m_station
 * สแกน QR หน้าเครื่องมา (?m=) = เลือกเครื่องนั้นไว้ให้ (QR_MC) */
const QR_MC = QS.get("m") || "";
/* มาจากหน้า OEE Dashboard (/oee-board) ปุ่ม "ยังไม่ระบุสาเหตุ … ใส่ใน Line Stop" (14 ต.ค. 2026) — เปิดไลน์+วันนั้น ดูทั้งวัน */
const GO_LINE = QS.get("line") || "", GO_DAY = /^\d{4}-\d{2}-\d{2}$/.test(QS.get("day") || "") ? QS.get("day") : "";
/* ?open=<id> (28 พ.ย. 2026) — มาจากกระดิ่งของหน้าแรก/Daily (lsalert.js) หรือ ALL AREAS: เปิด "ใบรายการเครื่องหยุด" ใบนั้นเลย
 * หน้างาน: "กดกระดิ่งมันไม่ได้ขึ้นหน้านี้ มันขึ้นอีกอันที่ผมบอกให้เอาออก" · ใบที่ยังไม่มีช่าง = กางส่วนช่างให้ใส่เลขรับงานเลย */
let OPEN_ID = +(QS.get("open") || 0) || 0;
let pickedMc = "", SHOW_MC = false;
const lineMcs = (code) => ((CFG.lines.find((l) => l.code === code) || {}).mcs) || [];
function drawMc() {
  const opts = [...lineMcs(LINE).map((m) => [m.code, m.name]), ["*", "ทั้งไลน์"]];
  $("smMc").innerHTML = opts.map(([c, n]) =>
    `<button type="button" class="sx-opt${c === pickedMc ? " on" : ""}" data-mc="${esc(c)}"><b>${esc(n)}</b></button>`).join("");
  $("smMc").querySelectorAll("[data-mc]").forEach((b) => { b.onclick = () => { pickedMc = b.dataset.mc; drawMc(); }; });
}
const hms = (ts) => (ts ? String(ts).slice(11, 19) : "");
/* ตัวเลือก "เครื่องที่หยุดก่อนจริง" (26 ต.ค. 2026) — หน้างาน: "อยากให้มีตัวเลือก เครื่องมันเอง Process ก่อนหน้า Process หลัง
 *   ถ้าอยู่ท้ายก็ไปยัง Process แรก เพราะตอนนี้มันเลือกเครื่องเดียวมันอาจจะยังผิดได้"
 * ลำดับ: Process ก่อนหน้า · เครื่องแรกตาม log · Process ถัดไป (วนรอบ: ก่อนตัวแรก = ตัวท้าย · ถัดจากตัวท้าย = ตัวแรก — CFG.lines[].order)
 * แล้วต่อด้วยเครื่องอื่นที่หยุดในกลุ่มเดียวกัน · ก่อน/หลังที่ไม่ได้หยุดใน log = คีย์ "STATION||" (server ตรวจว่าเป็นเพื่อนบ้านจริง) */
function causeOpts(grp) {
  const o = (CFG.lines.find((l) => l.code === LINE) || {}).order || [];
  const mem = grp.members || [];
  const at = (st, tag) => { const m = mem.find((x) => x.station === st); return { ...(m || { key: `${st}||`, station: st, machine: "", start: "" }), tag }; };
  const self = { ...(mem.find((x) => x.key === grp.key) || { key: grp.key, station: grp.station, machine: grp.machine, start: grp.start }), tag: "self" };
  const i = o.indexOf(grp.station);
  const out = [];
  if (i >= 0 && o.length > 1) {
    const prev = o[(i - 1 + o.length) % o.length], next = o[(i + 1) % o.length];
    // ไลน์ 2 สถานี (A1: ICT/FCT) ก่อน = ถัดไป = อีกเครื่อง — ใช้ทิศที่ไม่ต้องวนรอบ
    if (next !== prev || i > 0) out.push(at(prev, i === 0 ? "prevWrap" : "prev"));
    out.push(self);
    if (next !== prev || i === 0) out.push(at(next, i === o.length - 1 ? "nextWrap" : "next"));
  } else out.push(self);
  mem.forEach((m) => { if (!out.some((x) => x.station === m.station && (x.machine || "") === (m.machine || ""))) out.push({ ...m, tag: "" }); });
  return out;
}
const CAUSE_TAG = { prev: "⬅ Process ก่อนหน้า", prevWrap: "⬅ Process ก่อนหน้า (ท้ายไลน์)", self: "แรกสุดตาม log", next: "Process ถัดไป ➡", nextWrap: "Process ถัดไป ➡ (ต้นไลน์)" };
function drawCause(grp) {
  $("smCause").innerHTML = causeOpts(grp).map((m) =>
    `<button type="button" class="sx-opt${m.key === pickedCause ? " on" : ""}" data-ck="${esc(m.key)}">
       <b>${esc(stName(m.station))}${m.machine ? " / " + esc(m.machine) : ""}</b><small>${[CAUSE_TAG[m.tag] || "", m.start ? hms(m.start) : ""].filter(Boolean).join(" · ")}</small></button>`).join("");
  $("smCause").querySelectorAll("[data-ck]").forEach((b) => { b.onclick = () => { pickedCause = b.dataset.ck; causeTouched = true; drawCause(grp); }; });
}
/* สาเหตุที่พิมพ์/แตะเลือกเอ่ยชื่อเครื่องในกลุ่ม (เช่น "Press fit upload data fail") -> เลือกเครื่องนั้นให้เอง
 * เฉพาะตอนที่ยังไม่ได้แตะเลือกเครื่องเอง */
function causeFromIssue() {
  if (!CAUSE_GRP || causeTouched) return;
  const t = $("smIssue").value.toLowerCase().replace(/[_\s]+/g, " ");
  const m = causeOpts(CAUSE_GRP).find((x) => t.includes(stName(x.station).toLowerCase()));
  if (m && m.key !== pickedCause) { pickedCause = m.key; drawCause(CAUSE_GRP); }
}
function drawNear() {
  $("smNear").innerHTML = NEAR.map(({ s, d }) =>
    `<button type="button" class="sx-opt${s.key === pickedNear ? " on" : ""}" data-nk="${esc(s.key)}">
       <b>${hm(s.start)}–${hm(s.end)} · ${esc(stName(s.station))}</b><small>${mins(s.sec)} · ${d === 0 ? "ตรงเวลา" : `${d < 0 ? "เร็วกว่า" : "ช้ากว่า"}ที่จด ${Math.abs(d)} นาที`}</small></button>`).join("");
  $("smNear").querySelectorAll("[data-nk]").forEach((b) => {
    b.onclick = () => { pickedNear = pickedNear === b.dataset.nk ? "" : b.dataset.nk; drawNear(); $("smTimeStep").classList.toggle("hidden", !!pickedNear); };
  });
}
function openStop(r) {
  EDIT = r || { kind: "new" };
  const e = EDIT.e || null, s = EDIT.s || null;
  const linked = !!(s || (e && e.gap_key));
  const L = CFG.lines.find((l) => l.code === LINE) || {};
  $("smTitle").textContent = e ? "แก้สาเหตุการหยุด" : s ? "ใส่สาเหตุการหยุด" : "บันทึกหยุด (ใส่เวลาเอง)";
  $("smSub").innerHTML = `${esc(L.name || LINE)} · วันกะ ${fmtDay(DAY)}` + (s
    ? `<br>🏭 เครื่องแรกตาม log <b>${esc(stName(s.station))}</b> ${hm(s.start)}–${hm(s.end)} (${mins(s.sec)})${s.follow.length ? ` · +${s.follow.length} เครื่องหยุดตาม` : ""}`
    : e && e.gap_key ? `<br>🏭 จับคู่กับเครื่อง <b>${esc(stName(e.m_station))}</b> ${hm(e.m_start)}–${hm(e.m_end)} แล้ว` : "");
  // ผูกกับเครื่องแล้ว = เวลามาจากเครื่อง ไม่ต้องให้พิมพ์
  $("smTimeStep").classList.toggle("hidden", linked);
  ["smN2", "smN3"].forEach((id, i) => { $(id).textContent = linked ? i + 1 : i + 2; });
  $("smStart").disabled = linked; $("smEnd").disabled = linked;
  const mcs = lineMcs(LINE), showMc = !linked && mcs.length > 0;
  SHOW_MC = showMc;                                   // syncQty() ซ่อนช่องเครื่องตอนเลือก Plan Start
  $("smMcBox").classList.toggle("hidden", !showMc);
  $("smTimeH").textContent = showMc ? "เครื่อง · เวลาหยุด" : "เวลาหยุด";
  pickedMc = !showMc ? "" : e ? (e.m_station === "ทั้งไลน์" ? "*" : ((mcs.find((m) => m.name === e.m_station) || {}).code || ""))
    : (mcs.some((m) => m.code === QR_MC) ? QR_MC : "");
  if (showMc) drawMc();
  const now = new Date();
  $("smStart").value = e && !linked ? hm(e.t_start) : (!linked && DAY === shiftToday() ? `${pad(now.getHours())}:${pad(now.getMinutes())}` : "");
  $("smEnd").value = e && !linked ? hm(e.t_end) : "";
  pickedLoss = e ? e.loss : "";
  $("smIssue").value = e ? e.issue || "" : "";
  $("smQty").value = e && e.qty ? e.qty : "";
  $("smName").value = acctName() || lsGet("ls_name");
  $("smName").readOnly = !!ME;              // ล็อกอินอยู่ = server ใช้ชื่อบัญชี ช่องนี้จึงแก้ไม่ได้
  $("nameList").innerHTML = [...new Set([lsGet("ls_name"), ...(CFG.names || [])].filter(Boolean))].map((n) => `<option value="${esc(n)}">`).join("");
  $("smErr").textContent = "";
  $("smDel").classList.toggle("hidden", !e || e.src === "import" || !canDel(e.line));
  // เครื่องที่หยุดก่อนจริง — กลุ่มที่มีหลายเครื่องหยุดพร้อมกัน หรือไลน์ที่มี Process ก่อน/หลังให้เลือก (A1 / A2)
  const grp = s || (e && e.gap_key ? DATA.stops.find((x) => x.key === e.gap_key) : null);
  const many = !!(grp && causeOpts(grp).length > 1);
  $("smCauseStep").classList.toggle("hidden", !many);
  pickedCause = many ? ((e && e.cause_key) || grp.key) : "";
  CAUSE_GRP = many ? grp : null;
  causeTouched = !!(e && e.cause_key);      // เคยเลือกไว้แล้ว ไม่เดาทับ
  if (many) drawCause(grp);
  // ใบที่ใส่เวลาเองแต่ไม่ตรงข้อมูลเครื่อง — ช่วงหยุดที่ยังไม่มีใครผูก ใกล้เวลาที่จด ±20 นาที
  pickedNear = "";
  NEAR = [];
  if (e && !e.gap_key && e.loss !== "QUALITY" && L.machine) {
    const used = new Set(DATA.entries.filter((x) => x.gap_key).map((x) => x.gap_key));
    const t = tsMs(e.t_start);
    NEAR = DATA.stops.filter((x) => !used.has(x.key))
      .map((x) => ({ s: x, d: Math.round((tsMs(x.start) - t) / 60000) }))
      .filter((x) => Math.abs(x.d) <= 20)
      .sort((a, b) => Math.abs(a.d) - Math.abs(b.d)).slice(0, 4);
  }
  $("smNearStep").classList.toggle("hidden", !NEAR.length);
  if (NEAR.length) drawNear();
  drawLoss(); syncQty(); drawIssues();
  $("stopModal").classList.remove("hidden");
}
async function saveStop() {
  const e = EDIT.e || null, s = EDIT.s || null;
  const name = $("smName").value.trim();
  const body = { line: LINE, day: DAY, loss: pickedLoss, issue: $("smIssue").value.trim(), qty: +$("smQty").value || 0, name };
  if (e) { body.id = e.id; body.baseUpd = e.upd; }
  if (s) body.gapKey = s.key;
  else if (pickedNear) body.gapKey = pickedNear;          // ผูกใบที่จดเวลาคลาดเข้ากับช่วงหยุดของเครื่อง
  else if (!e || !e.gap_key) { body.start = $("smStart").value; body.end = isMark(pickedLoss) ? "" : $("smEnd").value; }
  if (!$("smCauseStep").classList.contains("hidden")) body.causeKey = pickedCause;
  const needMc = !$("smMcBox").classList.contains("hidden") && body.start !== undefined;
  if (needMc) body.machine = pickedMc;
  const err = needMc && !pickedMc ? "เลือกเครื่องที่หยุด (หรือ ทั้งไลน์)" : !pickedLoss ? "เลือกประเภทก่อน" : !name ? "ใส่ชื่อผู้บันทึก"
    : pickedLoss === "QUALITY" && !body.qty ? "ใส่จำนวนของเสีย (ชิ้น)"
    : pickedLoss !== "QUALITY" && !isMark(pickedLoss) && !body.issue ? "ใส่สาเหตุ (แตะเลือกจากที่เคยใส่ได้)"
    : body.start === "" ? (isMark(pickedLoss) ? "ใส่เวลาเริ่มเดิน" : "ใส่เวลาเริ่มหยุด") : "";
  if (err) { $("smErr").textContent = err; return; }
  const btn = $("smSave");
  btn.disabled = true; btn.textContent = "กำลังบันทึก…";
  try {
    const r = await post("/api/linestop/entry", body);
    if (!r.ok) { $("smErr").textContent = r.error || "บันทึกไม่สำเร็จ"; if (r._status === 409) loadDay(); return; }
    if (!ME) lsSet("ls_name", name);
    applyUser();
    pendingReload = false;
    closeModal("stopModal");
    const sh = body.start ? shiftOfHm(body.start) : "";      // ใส่เวลาของอีกกะ -> ไปที่กะนั้น ไม่งั้นแถวที่เพิ่งบันทึกหายจากจอ
    if (SHIFT && sh && sh !== SHIFT) { SHIFT = sh; toast(`บันทึกแล้ว — อยู่ใน${shiftName(sh)}`); } else toast("บันทึกแล้ว");
    loadDay(); loadConfig(true);
  } catch (x) { $("smErr").textContent = x.message; }
  finally { btn.disabled = false; btn.textContent = "บันทึก"; }
}
async function delStop() {
  const e = EDIT && EDIT.e;
  if (!e) return;
  const ok = await niceConfirm({ icon: "🗑️", title: "ลบรายการนี้?", message: `${hm(e.m_start || e.t_start)} ${lossOf(e.loss).sheet} — ${e.issue || ""}`,
    okText: "ลบ", cancelText: "ไม่ลบ", danger: true });
  if (!ok) return;
  try {
    // ส่งชื่อคนลบไปด้วย — server จดไว้ใน line_stop_del (30 ก.ย. 2026)
    const r = await post(`/api/linestop/entry/${e.id}/delete`, { name: ($("smName").value || lsGet("ls_name") || "").trim() });
    if (!r.ok) { $("smErr").textContent = r.error || "ลบไม่สำเร็จ"; return; }
    closeModal("stopModal"); toast("ลบแล้ว"); loadDay();
  } catch (x) { $("smErr").textContent = x.message; }
}

/* ---------- Export ---------- */
let EX_HINT = "";
function openExport() {
  $("exLine").innerHTML = ROBOT
    ? `<option value="">ทุกเครื่อง</option>` + rsMachines().map((m) => `<option value="${esc(m.code)}">${esc(m.name)}</option>`).join("")
    : `<option value="">ทุกไลน์ของ AUTOMATION</option>` + CFG.lines.map((l) => `<option value="${l.code}">${esc(l.name)}</option>`).join("");
  if (ROBOT) {
    $("exLineL").textContent = "เครื่อง";
    $("exSub").textContent = "คอลัมน์ตามใบ AUTO SOLDERING ROBOT MACHINE DOWNTIME RECORD (For operator / For technician)";
    $("exHint").textContent = "วันที่เป็นวันของกะ (ตัด 07:00) · หยุดรวม = เวลาแจ้ง → ซ่อมเสร็จ";
  }
  $("exRowsF").hidden = ROBOT;
  EX_HINT = $("exHint").textContent;
  // ขั้นต่ำของแต่ละไลน์ที่ตั้งไว้ในหน้านี้ — ให้ "ยังไม่ใส่" ใน Export นับเหมือนตัวเลขบนจอ
  const mins = () => CFG.lines.map((l) => `${l.code}:${minOf(l.code)}`).join(",");
  if (!$("exFrom").value) { $("exFrom").value = DAY.slice(0, 8) + "01"; $("exTo").value = DAY; }
  const upd = () => {
    const f = $("exFrom").value, t = $("exTo").value;
    const rows = ROBOT ? "" : $("exRows").value;
    // แบบรวมที่ยังไม่ใส่ต้องอ่านข้อมูลเครื่องทีละวัน — server จำกัด 93 วัน · กันไว้ที่หน้านี้ด้วย ไม่งั้นกดแล้วได้ไฟล์ error
    const tooLong = rows && rows !== "filled" && f && t && (Date.parse(t) - Date.parse(f)) / 864e5 + 1 > 93;
    $("exGo").classList.toggle("ls-dl-off", !!tooLong);
    $("exHint").textContent = tooLong ? "⚠ แบบรวมที่ยังไม่ใส่ เลือกได้ไม่เกิน 3 เดือนต่อครั้ง — แบ่งช่วงวันที่" : EX_HINT;
    if (tooLong) { $("exGo").href = "#"; return; }
    if (rows && rows !== "filled") $("exHint").textContent = "รวมที่ยังไม่ใส่ = อ่านข้อมูลเครื่องทีละวัน ใช้เวลาราว 20 วินาทีต่อเดือน (ทุกไลน์) — กดแล้วรอไฟล์สักครู่ · " + EX_HINT;
    $("exGo").href = f && t ? `/api/linestop/export?from=${f}&to=${t}&line=${encodeURIComponent($("exLine").value)}&zone=${encodeURIComponent(ZONE)}`
      + (rows && rows !== "filled" ? `&rows=${rows}&mins=${encodeURIComponent(mins())}` : "") : "#";
  };
  ["exFrom", "exTo", "exLine", "exRows"].forEach((id) => { $(id).onchange = upd; });
  upd();
  $("expModal").classList.remove("hidden");
}

/* ===== ROBOT SOLDERING — แจ้งเครื่องหยุด (2 ต.ค. 2026) =====
 * หน้างาน: "เพิ่ม Line Stop ใน Robot Soldering … มีของ Production และเทคนิคในหน้าเดียว โดยเทคนิคจะต้องใส่ user name (เลข)
 *          แล้วระบบจะขึ้นเป็นชื่อให้ · แบ่งไว้ข้างบนของ Production ข้างล่างของเทคนิค · เพิ่มอาการได้เหมือนของ Auto"
 * ไลน์เดียว "RS" (server: line_stop.js saveRobot) · แถบไลน์กลายเป็นตัวกรองเครื่อง · ไม่มีเวลาจากเครื่อง ไม่มีประเภทหยุด
 * สถานะแถว: todo = รอช่าง (ยังไม่มีเลขช่าง) · wait = กำลังซ่อม (มีช่างแต่ยังไม่เสร็จ) · done = ซ่อมเสร็จ */
let ROBOT = false, MFILTER = "", RS_EDIT = null, rsMc = "";
/* 19 พ.ย. 2026 ใบแบบนี้ใช้กับ SIS ด้วย ("line stop อ่ะเอามาเลยเหมือน robot soldering ก่อน") — ไลน์มาจาก config (RS / SIS) ไม่เขียนตาย
 * RL.iron = มีช่อง Iron short (Robot เท่านั้น) · RL.icon = ไอคอนหน้าชื่อเครื่องในรายการ */
let RL = {};
const rsMcKey = () => (LINE === "RS" ? "ls_rs_mc" : "ls_rs_mc_" + LINE);   // RS ใช้คีย์เดิม (ค่าที่จำไว้ไม่หาย)
const rsMachines = () => (CFG.robot && CFG.robot.machines) || [];
const rsName = (code) => (rsMachines().find((m) => m.code === code) || {}).name || (CFG.mcNames || {})[code] || code;   // mcNames = เครื่องที่เพิ่มจากหน้านี้ รวมที่ลบแล้ว
const rsState = (e) => (!e.tech_no ? "todo" : !e.fix_end ? "wait" : "done");
// ⚠ คั่นหลายอาการด้วย ";" — มีอาการที่มี "," อยู่ในตัว ("ปรับแกน X,Y,Z") · ต้องตรงกับ split ใน line_stop.js
const rsSplit = (t) => String(t || "").split(/\s*[;\n]\s*/).map((x) => x.trim()).filter(Boolean);
function initRobotShell() {
  RL = CFG.lines.find((l) => l.robot) || {};
  LINE = RL.code;
  MFILTER = lsGet(rsMcKey());
  if (MFILTER && !rsMachines().some((m) => m.code === MFILTER)) MFILTER = "";   // เครื่องที่ถูกซ่อน/ลบไปแล้ว = ทุกเครื่อง
  $("rsIronWrap").classList.toggle("hidden", !RL.iron);
  document.querySelector(".brand-text").textContent = "แจ้งเครื่องหยุด";
  $("navDay").innerHTML = `<span class="nav-ic">🛑</span> แจ้งเครื่องหยุด`;
  $("navExportTxt").textContent = "Export CSV (ใบ Downtime)";
  $("oeeLink").style.display = "none";          // .nav-item ตั้ง display:flex ชนะ [hidden]
  $("lsLines").classList.add("ls-mcf");         // ตัวกรองเครื่อง 12 ปุ่ม — ปุ่มเตี้ยกว่าแท็บไลน์
  $("lsOnlyTxt").textContent = "เฉพาะที่ช่างยังไม่ปิดงาน";
  $("lsAdd").textContent = "＋ แจ้งเครื่องหยุด";
  $("lsMin").innerHTML = "";
  document.title = "แจ้งเครื่องหยุด — " + (RL.name || "");
  // Dashboard (24 พ.ย. 2026) — เฉพาะไลน์ robot · .nav-item ตั้ง display:flex ชนะ [hidden] จึงใช้ style.display
  $("navDash").style.display = "";
  $("navDash").onclick = () => { document.querySelector(".sidebar").classList.remove("expanded"); openDash(); };
  $("navDay").addEventListener("click", closeDash);
  $("rsAct").onclick = () => {
    const e = RS_EDIT; if (!e) return;
    /* ยังไม่มีช่าง = รับงานในใบนี้เลย (28 พ.ย. 2026 — เดิมปิดใบแล้วเปิดกล่อง Pop up · หน้างาน: "มันขึ้นอีกอันที่ผมบอกให้เอาออก")
     * กดครั้งแรก = กางส่วนช่าง + เลขพนักงานที่เคยใส่ (lsa_no ชุดเดียวกับ Pop up) · ชื่อขึ้นแล้วกด "✔ ยืนยันรับงาน" = /accept (เริ่มนับเวลาซ่อม) แล้วเปิดใบเดิมใหม่ */
    if (!e.tech_no) {
      if ($("rsModal").querySelector(".ls-part-tech").classList.contains("hidden")) { rsAcceptOpen(); return; }
      rsAcceptGo(e); return;
    }
    /* ✅ ซ่อมเสร็จ (27 พ.ย. 2026 หน้างาน: "กด repair DONE แล้วไม่ขึ้นกล้อง … มันมีให้กรอกแล้วจะให้กรอกอีกเพื่อ")
     * เดิมปิดหน้าต่างนี้แล้วเปิดกล่องซ่อมเสร็จของ Pop up = กรอกวิธีแก้/เลขช่างซ้ำ และกล้องไม่เด้งถ้า Pop up ยังไม่ได้โหลดใบนั้น
     * ตอนนี้ใช้ช่องในหน้าต่างนี้เลย: เช็คครบ → ใส่เวลาเสร็จ = ตอนนี้ (ถ้ายังว่าง) → ใบที่ต้องสแกน เปิดกล้องทันที → สแกนผ่าน = บันทึกปิดงาน */
    // 28 พ.ย. 2026 หน้างาน: "ถ้ากด repair DONE ให้มันใส่เวลาเสร็จไปด้วยเผื่อลืมใส่" — ใส่เวลาเสร็จ (และเวลาเริ่มซ่อมถ้าว่าง) ทันทีที่กด ก่อนเช็คช่องอื่น
    { const n = new Date(), t = `${pad(n.getHours())}:${pad(n.getMinutes())}`;
      if (!$("rsFixEnd").value) $("rsFixEnd").value = t;
      if (!$("rsFixStart").value) $("rsFixStart").value = e.fix_start ? hm(e.fix_start) : $("rsFixEnd").value; }
    const fix = $("rsFix").value.trim(), no = $("rsTechNo").value.trim();
    const err = !no ? "ช่างใส่เลขพนักงาน (username) ก่อน" : !fix ? "ใส่การแก้ปัญหาก่อนปิดงาน" : "";
    if (err) { $("rsErr").textContent = err; (no ? $("rsFix") : $("rsTechNo")).focus(); return; }
    $("rsErr").textContent = "";
    if (e.scan && window.lsQr && !window.lsQr.token(e.machine)) {
      window.lsQr.scan({ machine: e.machine, name: rsName(e.machine) }, (msg) => {
        if (msg === null) return;                       // ปิดกล้องเอง — ของที่กรอกยังอยู่ กดใหม่ได้
        if (msg) { $("rsErr").textContent = msg; return; }
        saveRobot();
      });
      return;
    }
    saveRobot();
  };
}
function rsAcceptOpen() {
  const tp = $("rsModal").querySelector(".ls-part-tech");
  tp.classList.remove("hidden");
  if (!$("rsTechNo").value) $("rsTechNo").value = lsGet("lsa_no");
  lookupTech();
  $("rsAct").textContent = "✔ ยืนยันรับงาน";
  $("rsErr").textContent = "";
  setTimeout(() => { tp.scrollIntoView({ block: "start", behavior: "smooth" }); if (matchMedia("(pointer:fine)").matches) $("rsTechNo").focus(); }, 60);
}
async function rsAcceptGo(e) {
  const no = $("rsTechNo").value.trim();
  if (!/^\d{3,10}$/.test(no)) { $("rsErr").textContent = "ช่างใส่เลขพนักงาน (username) ก่อน"; $("rsTechNo").focus(); return; }
  const btn = $("rsAct"); btn.disabled = true; btn.textContent = "กำลังบันทึก…";
  try {
    const r = await post(`/api/linestop/entry/${e.id}/accept`, { no });
    if (!r.ok) { $("rsErr").textContent = r.error || "รับงานไม่สำเร็จ"; btn.textContent = "✔ ยืนยันรับงาน"; return; }
    lsSet("lsa_no", no);
    toast(`รับงานแล้ว — ${r.name || ""} · เริ่มนับเวลาซ่อม`);
    if (typeof window.lsAlertRefresh === "function") window.lsAlertRefresh();
    OPEN_ID = e.id;                                  // โหลดวันใหม่แล้วเปิดใบเดิม (ตอนนี้มีช่างแล้ว = ปุ่ม ✅ ซ่อมเสร็จ)
    closeModal("rsModal"); pendingReload = false;
    await loadDay();
  } catch (err) { $("rsErr").textContent = err.message || "ติดต่อเซิร์ฟเวอร์ไม่ได้"; btn.textContent = "✔ ยืนยันรับงาน"; }
  finally { btn.disabled = false; }
}
/* แถบบน = ตัวกรองเครื่อง — ช่องค้นหา + dropdown (19 พ.ย. 2026)
 * หน้างาน (ส่งรูป SIS 14 ปุ่มเรียง 4 แถวกว้างไม่เท่ากัน): "ปรับให้ดีหน่อย กับทุก ZONE … พอมันเยอะมันจะรกและไม่เป็นระเบียบ" → "เอาเป็น dropdown และช่องค้นหา"
 * - dropdown = ทุกเครื่อง + รายเครื่อง (หลายกลุ่ม = optgroup เช่น ROBOT: APOLLO / JAPAN UNIX) · ตัวเลขในวงเล็บ = รายการที่ช่างยังไม่ปิดงานของกะที่ดู
 * - พิมพ์ค้น (ชื่อ / รหัส / กลุ่ม) = กรองตัวเลือก (สร้าง <option> ใหม่ — <option hidden> ใช้ไม่ได้บน iOS) และเลือกเครื่องแรกที่เจอให้เลย
 *   (กติกาเดียวกับ bindMachineSearch ของหน้า Daily: เครื่องที่เลือกไว้ไม่อยู่ในผลค้น = เลือกตัวแรกแล้ววาดใหม่ ไม่ปล่อยให้จอค้างของเครื่องเก่า)
 * - ช่องค้นหาสร้างครั้งเดียว — render() วาดซ้ำทุก SSE ห้ามทับช่องที่กำลังพิมพ์ */
let MQ = "", MF_OPEN = {};
const mfCnt = (code) => (code ? MF_OPEN[code] || 0 : Object.values(MF_OPEN).reduce((a, n) => a + n, 0));
function pickMc(code) { MFILTER = code; lsSet(rsMcKey(), MFILTER); render(); }
function fillMcPick(fromSearch) {
  const sel = $("lsMcPick");
  const q = MQ.trim().toLowerCase();
  const mcs = rsMachines().filter((m) => !q || `${m.name} ${m.code} ${m.group || ""}`.toLowerCase().includes(q));
  const groups = [...new Set(rsMachines().map((m) => m.group || ""))];
  const multi = groups.length > 1;
  const opt = (code, label) => `<option value="${esc(code)}">${esc(label)}${mfCnt(code) ? ` (${mfCnt(code)} รอปิดงาน)` : ""}</option>`;
  const body = groups.map((g) => {
    const o = mcs.filter((m) => (m.group || "") === g).map((m) => opt(m.code, m.name)).join("");
    return !o ? "" : multi ? `<optgroup label="${esc(g || "-")}">${o}</optgroup>` : o;
  }).join("");
  sel.innerHTML = (q ? "" : opt("", "ทุกเครื่อง")) + (body || `<option value="" disabled>ไม่พบเครื่องที่ค้น</option>`);
  if (fromSearch && q && mcs.length && !mcs.some((m) => m.code === MFILTER)) return pickMc(mcs[0].code);
  sel.value = MFILTER;
  if (sel.value !== MFILTER) sel.selectedIndex = -1;          // ค้นอยู่แล้วเครื่องที่ดูไม่อยู่ในผล = ไม่โชว์ชื่อผิดตัว
  sel.classList.toggle("on", !!MFILTER);
}
function drawRobotFilter() {
  MF_OPEN = {};
  ((DATA && DATA.entries) || []).forEach((e) => { if (rsState(e) !== "done" && inShift(tsMs(e.t_start))) MF_OPEN[e.machine] = (MF_OPEN[e.machine] || 0) + 1; });
  if (!$("lsMcQ")) {
    $("lsLines").innerHTML = `<label class="ls-mcq"><span aria-hidden="true">🔍</span>
        <input type="search" id="lsMcQ" placeholder="ค้นหาเครื่อง" autocomplete="off" aria-label="ค้นหาเครื่อง" /></label>
      <select class="ls-mcpick" id="lsMcPick" aria-label="เลือกเครื่อง"></select>`;
    $("lsMcQ").value = MQ;
    $("lsMcQ").oninput = () => { MQ = $("lsMcQ").value; fillMcPick(true); };
    $("lsMcPick").onchange = (ev) => { if (ev.target.value || !MQ.trim()) pickMc(ev.target.value); };
  }
  fillMcPick(false);
}
function renderRobot() {
  const d = DATA;
  drawRobotFilter();
  const mine = d.entries.filter((e) => !MFILTER || e.machine === MFILTER);
  SHIFT_CNT = { A: 0, C: 0, "": 0 };
  mine.forEach((e) => { if (rsState(e) !== "done") { SHIFT_CNT[shiftOfH(new Date(tsMs(e.t_start)).getHours())]++; SHIFT_CNT[""]++; } });
  drawShift();
  const all = mine.filter((e) => inShift(tsMs(e.t_start)));
  const onlyOpen = $("lsOnlyTodo").checked;
  const rows = all.filter((e) => !onlyOpen || rsState(e) !== "done");
  const waitN = all.filter((e) => rsState(e) === "todo").length, fixN = all.filter((e) => rsState(e) === "wait").length;
  const downSec = all.filter((e) => e.fix_end).reduce((a, e) => a + (tsMs(e.fix_end) - tsMs(e.t_start)) / 1000, 0);
  $("lsStatus").innerHTML = RL.alert
    ? `<span class="ls-st-i">🔔</span> Production แจ้งเครื่องหยุด → จอช่าง (เข้าสู่ระบบบัญชีช่าง) เด้งเตือน + บอร์ดร้อง → ช่างกด <b>รับงาน</b> (เริ่มนับเวลา) → กด <b>ซ่อมเสร็จ</b> (หยุดเวลา)`
    : `<span class="ls-st-i">✍️</span> Production แจ้งเครื่องหยุด (ส่วนบน) · ช่างเปิดรายการเดิมแล้วเติมการแก้ปัญหา (ส่วนล่าง) — แทนใบ DOWNTIME RECORD`;
  $("lsSum").innerHTML = `
    <div class="ls-kpi${waitN ? " warn" : " ok"}"><b>${waitN}</b><span>รอช่าง</span></div>
    <div class="ls-kpi"><b>${fixN}</b><span>กำลังซ่อม</span></div>
    <div class="ls-kpi"><b>${all.length}</b><span>ครั้งที่แจ้ง${MFILTER ? " (" + esc(rsName(MFILTER)) + ")" : ""}</span></div>
    <div class="ls-kpi"><b>${mins(downSec)}</b><span>หยุดรวม (แจ้ง → ซ่อมเสร็จ)</span></div>`;
  /* แบ่ง 2 หมวด ยังไม่ปิด / ปิดแล้ว (27 พ.ย. 2026 หน้างาน: "ตอนทุกเครื่อง … อันที่ยังไม่ปิดมันอยู่ล่างสุด")
   * ยังไม่ปิด: รอช่างก่อน แล้วกำลังซ่อม · ในหมวดใหม่สุดก่อน */
  const newest = (a, b) => tsMs(b.t_start) - tsMs(a.t_start);
  const openRows = rows.filter((e) => rsState(e) !== "done").sort((a, b) => (rsState(a) === "todo" ? 0 : 1) - (rsState(b) === "todo" ? 0 : 1) || newest(a, b));
  const doneRows = rows.filter((e) => rsState(e) === "done").sort(newest);
  rows.splice(0, rows.length, ...openRows, ...doneRows);
  ROWS = rows.map((e) => ({ kind: "rs", e }));
  if (!rows.length) {
    $("lsList").innerHTML = `<div class="sx-empty${all.length ? " sx-empty-ok" : ""}">${all.length ? "✅ ช่างปิดงานครบทุกรายการแล้ว" : nightNotYet() ? "🌙 ยังไม่ถึงกะดึก (เริ่ม 19:00)" : `ยังไม่มีการแจ้งเครื่องหยุดของ${scopeTxt()}`}</div>`;
    return;
  }
  const secH = (i) => i === 0 && openRows.length ? `<div class="ls-sec-h open">🔴 ยังไม่ปิด <b>${openRows.length}</b></div>`
    : i === openRows.length && doneRows.length ? `<div class="ls-sec-h done">✅ ปิดแล้ว <b>${doneRows.length}</b></div>` : "";
  $("lsList").innerHTML = rows.map((e, i) => {
    const st = rsState(e);
    const sec = e.fix_end ? (tsMs(e.fix_end) - tsMs(e.t_start)) / 1000 : 0;
    const pill = st === "todo" ? `<span class="sx-pill st-pending">รอช่าง</span>` : st === "wait" ? `<span class="sx-pill st-resolved">🔧 กำลังซ่อม</span>` : "";
    return secH(i) + `<button type="button" class="ls-row st-${st === "wait" ? "wait" : st}" data-row="${i}">
      <span class="ls-t"><b>${hm(e.t_start)}</b>${e.fix_end ? `<small>– ${hm(e.fix_end)}</small>` : ""}</span>
      <span class="ls-m">
        <span class="ls-l1"><b class="ls-mc">${RL.icon || "⚙️"} ${esc(rsName(e.machine))}</b>${pill}${sec ? `<span class="ls-dur">${mins(sec)}</span>` : ""}</span>
        <span class="ls-issue">${esc(e.issue)}</span>
        ${e.fix ? `<span class="ls-issue ls-fixline">🔧 ${esc(e.fix)}</span>` : ""}
        <span class="ls-l3">${e.model ? `<span>Model ${esc(e.model)}</span>` : ""}<span>✍️ ${esc(e.by_name)}</span>${e.tech_name ? `<span>🔧 ${esc(e.tech_name)} (${esc(e.tech_no)})</span>` : ""}${e.iron ? `<span>Iron short ${e.iron}</span>` : ""}</span>
      </span>
      <span class="ls-go">${st === "todo" ? (RL.alert ? "รอช่างรับ ›" : "ช่างเติม ›") : "แก้ ›"}</span>
    </button>`;
  }).join("");
  $("lsList").querySelectorAll("[data-row]").forEach((b) => { b.onclick = () => openRobot(ROWS[+b.dataset.row].e); });
}
/* ปุ่มอาการ/วิธีแก้ — แตะ = ใส่/เอาออกจากช่องข้อความ (เลือกได้หลายอย่าง คั่นด้วย "; ") · พิมพ์เองก็ได้ ปุ่มติดสีตามข้อความ */
function rsChips(boxId, taId, list) {
  const box = $(boxId), ta = $(taId);
  const items = (list || []).slice(0, 40);
  const draw = () => {
    const cur = rsSplit(ta.value).map((x) => x.toLowerCase());
    box.innerHTML = items.length ? items.map((x, i) => `<button type="button" class="sx-chip${cur.includes(x.text.toLowerCase()) ? " on" : ""}" data-i="${i}"${x.n ? ` title="ใช้ไปแล้ว ${x.n} ครั้ง"` : ""}>${esc(x.text)}</button>`).join("")
      : `<span class="ls-hint">ยังไม่มีรายการ — พิมพ์ได้เลย</span>`;
    box.querySelectorAll("[data-i]").forEach((b) => {
      b.onclick = () => {
        const t = items[+b.dataset.i].text, now = rsSplit(ta.value);
        const has = now.findIndex((x) => x.toLowerCase() === t.toLowerCase());
        if (has >= 0) now.splice(has, 1); else now.push(t);
        ta.value = now.join("; ");
        draw();
      };
    });
  };
  ta.oninput = draw;
  draw();
}
function drawRsMachine() {
  $("rsMachine").innerHTML = rsMachines().map((m) =>
    `<button type="button" class="sx-opt${m.code === rsMc ? " on" : ""}" data-mc="${esc(m.code)}"><b>${esc(m.name)}</b><small>${esc(m.group || "")}</small></button>`).join("");
  $("rsMachine").querySelectorAll("[data-mc]").forEach((b) => { b.onclick = () => { rsMc = b.dataset.mc; drawRsMachine(); }; });
}
let rsTechSeq = 0, rsTechT = 0;
function lookupTech() {
  const no = $("rsTechNo").value.trim(), out = $("rsTechName");
  clearTimeout(rsTechT);
  if (!no) { out.textContent = "—"; out.className = "ls-tn"; return; }
  if (!/^\d{3,10}$/.test(no)) { out.textContent = "ใส่เป็นตัวเลข"; out.className = "ls-tn bad"; return; }
  out.textContent = "กำลังหา…"; out.className = "ls-tn";
  const my = ++rsTechSeq;
  rsTechT = setTimeout(async () => {
    try {
      const r = await api("/api/linestop/emp?no=" + encodeURIComponent(no));
      if (my !== rsTechSeq) return;
      out.textContent = r.name ? r.name : "ไม่พบเลขนี้ในระบบ";
      out.className = "ls-tn " + (r.name ? "ok" : "bad");
    } catch (e) { if (my === rsTechSeq) { out.textContent = e.message; out.className = "ls-tn bad"; } }
  }, 250);
}
function openRobot(e) {
  RS_EDIT = e || null;
  const now = new Date(), nowHm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  $("rsTitle").textContent = e ? "รายการเครื่องหยุด" : "แจ้งเครื่องหยุด";
  $("rsSub").innerHTML = `${esc(RL.name || "")} · วันกะ ${fmtDay(DAY)}` + (e && e.tech_at ? ` · ช่างแก้ล่าสุด ${esc(new Date(e.tech_at).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }))}` : "");
  rsMc = e ? e.machine : MFILTER;
  drawRsMachine();
  $("rsStart").value = e ? hm(e.t_start) : (DAY === shiftToday() ? nowHm : "");
  $("rsModel").value = e ? e.model || "" : "";
  $("rsProb").value = e ? e.issue || "" : "";
  $("rsName").value = e ? e.by_name || "" : lsGet("ls_name");
  $("rsTechNo").value = e ? e.tech_no || "" : "";
  $("rsFixStart").value = e ? hm(e.fix_start) : "";
  $("rsFixEnd").value = e ? hm(e.fix_end) : "";
  $("rsFix").value = e ? e.fix || "" : "";
  $("rsIron").value = e && e.iron ? e.iron : "";
  $("nameList").innerHTML = [...new Set([lsGet("ls_name"), ...(CFG.names || [])].filter(Boolean))].map((n) => `<option value="${esc(n)}">`).join("");
  $("rsModelList").innerHTML = ((CFG.robot && CFG.robot.models) || []).map((n) => `<option value="${esc(n)}">`).join("");
  rsChips("rsProbChips", "rsProb", CFG.robot && CFG.robot.prob);
  rsChips("rsFixChips", "rsFix", CFG.robot && CFG.robot.fix);
  lookupTech();
  if (e && e.tech_name) { $("rsTechName").textContent = e.tech_name; $("rsTechName").className = "ls-tn ok"; }
  $("rsErr").textContent = "";
  $("rsDel").classList.toggle("hidden", !e || !canDel(e.line));
  /* ไลน์ที่มี Pop up (SIS · 24 พ.ย. 2026 หน้างาน: "แจ้งเครื่องหยุด SIS ถ้าแจ้งแสดงแค่ PRODUCTION")
   * ใบแจ้ง/ใบที่ยังไม่มีช่าง = ส่วน Production อย่างเดียว · ช่างรับงานผ่าน Pop up (ปุ่ม #rsAct) · รับแล้วเปิดดู = เห็นส่วนช่างไว้แก้ย้อนหลัง */
  const prodOnly = !!RL.alert && !(e && e.tech_no);
  $("rsModal").querySelector(".ls-part-tech").classList.toggle("hidden", prodOnly);
  const act = RL.alert && e && !e.fix_end ? (e.tech_no ? "✅ ซ่อมเสร็จ" : "🔧 ช่างรับงาน") : "";
  $("rsAct").textContent = act; $("rsAct").classList.toggle("hidden", !act);
  $("rsSave").textContent = RL.alert && !e ? "🔔 แจ้งช่าง" : "บันทึก";
  $("rsModal").classList.remove("hidden");
  // เปิดรายการที่ช่างยังไม่ปิดงาน = ส่วนใหญ่คือช่างมาเติม — เลื่อนไปส่วนล่างให้เลย (ส่วนบนยังอยู่ เลื่อนขึ้นไปแก้ได้)
  const body = $("rsModal").querySelector(".modal-body");
  body.scrollTop = 0;
  if (e && !e.fix_end && !prodOnly) setTimeout(() => $("rsModal").querySelector(".ls-part-tech").scrollIntoView({ block: "start", behavior: "smooth" }), 60);
}
async function saveRobot() {
  const e = RS_EDIT;
  const body = { line: LINE, day: DAY, machine: rsMc, start: $("rsStart").value, model: $("rsModel").value.trim(),
    issue: $("rsProb").value.trim(), name: $("rsName").value.trim(),
    techNo: $("rsTechNo").value.trim(), fixStart: $("rsFixStart").value, fixEnd: $("rsFixEnd").value,
    fix: $("rsFix").value.trim(), iron: RL.iron ? +$("rsIron").value || 0 : 0 };
  if (e) { body.id = e.id; body.baseUpd = e.upd; }
  // กุญแจ QR หน้าเครื่องที่เพิ่งสแกน (ไลน์ที่ปิดงานต้องสแกน · lsalert.js) — ชื่อช่อง qrToken: audit.js ไม่จดคีย์ที่มีคำว่า token
  const qk = window.lsQr && body.machine ? window.lsQr.token(body.machine) : "";
  if (qk) body.qrToken = qk;
  const tech = body.techNo || body.fix || body.fixStart || body.fixEnd || body.iron;
  const err = !body.machine ? "เลือกเครื่องก่อน" : !body.start ? "ใส่เวลาแจ้ง" : !body.issue ? "ใส่ปัญหาที่พบ" : !body.name ? "ใส่ชื่อผู้แจ้ง"
    : tech && !body.techNo ? "ช่างใส่เลขพนักงาน (username) ก่อน"
    : body.fixEnd && !body.fix ? "ใส่การแก้ปัญหาก่อนปิดงาน" : "";
  if (err) { $("rsErr").textContent = err; return; }
  const btn = $("rsSave");
  btn.disabled = true; btn.textContent = "กำลังบันทึก…";
  try {
    const r = await post("/api/linestop/entry", body);
    if (!r.ok) { $("rsErr").textContent = r.error || "บันทึกไม่สำเร็จ"; if (r._status === 409) loadDay(); return; }
    if (!e) { lsSet("ls_name", body.name); applyUser(); }
    pendingReload = false;
    closeModal("rsModal");
    if (SHIFT && shiftOfHm(body.start) !== SHIFT) SHIFT = shiftOfHm(body.start);
    toast(body.fixEnd ? "ปิดงานแล้ว" : tech ? `บันทึกแล้ว — ช่าง ${r.techName || ""}` : RL.alert && !e ? "แจ้งแล้ว — เด้งเตือนช่างทุกจอ + บอร์ดร้อง" : "แจ้งแล้ว — รอช่าง");
    // ใบใหม่ที่แจ้งจากจอนี้ = จอนี้ไม่เด้ง Pop up ใส่ตัวเอง (25 พ.ย. 2026 · lsalert.js)
    if (RL.alert && !e && r.id && typeof window.lsAlertMine === "function") window.lsAlertMine("L", r.id);
    if (RL.alert && typeof window.lsAlertRefresh === "function") window.lsAlertRefresh();
    loadDay(); loadConfig(true);
  } catch (x) { $("rsErr").textContent = x.message; }
  finally { btn.disabled = false; btn.textContent = RL.alert && !RS_EDIT ? "🔔 แจ้งช่าง" : "บันทึก"; }
}
async function delRobot() {
  const e = RS_EDIT;
  if (!e) return;
  const ok = await niceConfirm({ icon: "🗑️", title: "ลบรายการนี้?", message: `${hm(e.t_start)} ${rsName(e.machine)} — ${e.issue || ""}`,
    okText: "ลบ", cancelText: "ไม่ลบ", danger: true });
  if (!ok) return;
  try {
    const r = await post(`/api/linestop/entry/${e.id}/delete`, { name: ($("rsName").value || lsGet("ls_name") || "").trim() });
    if (!r.ok) { $("rsErr").textContent = r.error || "ลบไม่สำเร็จ"; return; }
    closeModal("rsModal"); toast("ลบแล้ว"); loadDay();
  } catch (x) { $("rsErr").textContent = x.message; }
}

/* ---------- Dashboard ใบแจ้งเครื่องหยุด (24 พ.ย. 2026) ----------
 * หน้างาน: "ใน LINE STOP SIS ให้ทำ DASHBOARD มาด้วยว่าเครื่องไหนเสียบ่อย ใครรับงานบ่อย นานแค่ไหนตั้งแต่เริ่ม" (ดูแนวจากหน้าสรุปผลงานช่าง ไม่ได้ก๊อป)
 * ข้อมูล = GET /api/linestop/dash (line_stop.js) · ตัวเลขเวลาใช้ "ค่ากลาง" — ใบที่ลืมปิดข้ามวันไม่ลากตัวเลขทั้งก้อน
 * แสดงแทนรายการในหน้าเดียวกัน (body.ls-dash-on ซ่อนแถบวันที่/รายการ) · เมนู "แจ้งเครื่องหยุด" = กลับ */
let DASH = { preset: lsGet("ls_dash_p") || "month", from: "", to: "" };
const dPresets = [["today", "วันนี้"], ["7d", "7 วัน"], ["month", "เดือนนี้"], ["last", "เดือนก่อน"], ["year", "ปีนี้"]];
function dashRange(p) {
  const t = shiftToday(), d = new Date(t + "T00:00:00");
  if (p === "today") return [t, t];
  if (p === "7d") return [addDay(t, -6), t];
  if (p === "last") return [ymd(new Date(d.getFullYear(), d.getMonth() - 1, 1)), ymd(new Date(d.getFullYear(), d.getMonth(), 0))];
  if (p === "year") return [`${d.getFullYear()}-01-01`, t];
  return [ymd(new Date(d.getFullYear(), d.getMonth(), 1)), t];
}
const dMin = (m) => (m == null ? "—" : mins(m * 60));
function closeDash() {
  document.body.classList.remove("ls-dash-on"); $("lsDash").hidden = true;
  $("navDay").classList.add("active"); $("navDash").classList.remove("active");
}
function openDash() {
  document.body.classList.add("ls-dash-on"); $("lsDash").hidden = false;
  $("navDay").classList.remove("active"); $("navDash").classList.add("active");
  if (!DASH.from) [DASH.from, DASH.to] = dashRange(DASH.preset);
  $("lsDash").innerHTML = `<div class="ld-bar">
      <div class="ld-title">📊 Dashboard — ${esc(RL.name || "")}</div>
      <div class="ld-seg" role="radiogroup" aria-label="ช่วงเวลา">${dPresets.map(([k, t]) => `<button type="button" role="radio" aria-checked="${DASH.preset === k}" data-p="${k}" class="${DASH.preset === k ? "on" : ""}">${t}</button>`).join("")}</div>
      <label class="ld-d"><span>ตั้งแต่</span><input type="date" id="ldFrom" value="${DASH.from}" /></label>
      <label class="ld-d"><span>ถึง</span><input type="date" id="ldTo" value="${DASH.to}" /></label>
    </div><div id="ldBody" class="ld-body"><div class="sx-empty">กำลังโหลด…</div></div>`;
  $("lsDash").querySelectorAll("[data-p]").forEach((b) => { b.onclick = () => { DASH.preset = b.dataset.p; lsSet("ls_dash_p", DASH.preset); DASH.from = ""; openDash(); }; });
  const pick = () => { const f = $("ldFrom").value, t = $("ldTo").value; if (!f || !t) return; DASH = { preset: "", from: f <= t ? f : t, to: f <= t ? t : f }; openDash(); };
  $("ldFrom").onchange = pick; $("ldTo").onchange = pick;
  loadDash();
}
async function loadDash() {
  try {
    const r = await api(`/api/linestop/dash?zone=${encodeURIComponent(ZONE)}&from=${DASH.from}&to=${DASH.to}`);
    if (!r.ok) throw new Error(r.error || "โหลดไม่สำเร็จ");
    renderDash(r);
  } catch (e) { $("ldBody").innerHTML = `<div class="sx-empty">${esc(e.message)}</div>`; }
}
function renderDash(r) {
  const T = r.total;
  if (!T.n) { $("ldBody").innerHTML = `<div class="sx-empty">ไม่มีการแจ้งเครื่องหยุดในช่วงนี้</div>`; return; }
  const bar = (v, max) => `<span class="ld-track"><span class="ld-fill" style="width:${max ? Math.max(3, Math.round((v / max) * 100)) : 0}%"></span></span>`;
  const mMax = Math.max(0, ...r.machines.map((m) => m.n)), tMax = Math.max(0, ...r.techs.map((m) => m.n)), iMax = Math.max(0, ...r.issues.map((m) => m.n));
  const dMax = Math.max(1, ...r.days.map((d) => d.n));
  const dayLbl = (d) => { const [, m, dd] = d.split("-").map(Number); return `${dd}/${m}`; };
  $("ldBody").innerHTML = `
    <div class="ld-kpis">
      <div class="ld-kpi"><span>ครั้งที่แจ้ง</span><b>${T.n}</b><small>${T.open ? `ยังไม่ปิดงาน ${T.open}` : "ปิดงานครบ"} · ${T.machines} เครื่อง</small></div>
      <div class="ld-kpi"><span>เวลาหยุดรวม</span><b>${dMin(T.down)}</b><small>แจ้ง → ซ่อมเสร็จ (เฉพาะที่ปิดแล้ว)</small></div>
      <div class="ld-kpi"><span>รอช่างรับงาน</span><b>${dMin(T.medWait)}</b><small>ค่ากลาง · แจ้ง → รับงาน</small></div>
      <div class="ld-kpi"><span>เวลาซ่อม</span><b>${dMin(T.medRep)}</b><small>ค่ากลาง · รับงาน → เสร็จ</small></div>
    </div>
    <div class="ld-grid">
      <section class="ld-card"><h3>🛠️ เครื่องที่เสียบ่อย</h3><p class="ld-sub">เรียงตามจำนวนครั้ง</p>
        <ol class="ld-list">${r.machines.slice(0, 10).map((m) => `<li><div class="ld-l1"><b>${esc(m.name)}</b><span class="ld-n">${m.n} ครั้ง</span></div>${bar(m.n, mMax)}
          <div class="ld-l3">หยุดรวม ${dMin(m.down)} · รอช่าง ${dMin(m.medWait)} · ซ่อม ${dMin(m.medRep)}</div></li>`).join("")}</ol></section>
      <section class="ld-card"><h3>👷 ช่างที่รับงานบ่อย</h3><p class="ld-sub">จำนวนงานที่รับ · ค่ากลางเวลารอรับ / ซ่อม</p>
        ${r.techs.length ? `<ol class="ld-list">${r.techs.slice(0, 10).map((t, i) => `<li><div class="ld-l1"><span class="ld-rank">${i + 1}</span><b>${esc(t.name)}</b><small class="ld-no">${esc(t.no)}</small><span class="ld-n">${t.n} งาน</span></div>${bar(t.n, tMax)}
          <div class="ld-l3">รอรับ ${dMin(t.medWait)} · ซ่อม ${dMin(t.medRep)} · ซ่อมรวม ${dMin(t.rep)}</div></li>`).join("")}</ol>` : `<div class="ld-none">ยังไม่มีช่างรับงานในช่วงนี้</div>`}</section>
      <section class="ld-card"><h3>⚠️ อาการที่พบบ่อย</h3><p class="ld-sub">นับแยกทีละอาการ</p>
        <ol class="ld-list">${r.issues.map((x) => `<li><div class="ld-l1"><span class="ld-iss">${esc(x.text)}</span><span class="ld-n">${x.n}</span></div>${bar(x.n, iMax)}</li>`).join("")}</ol></section>
      <section class="ld-card ld-wide"><h3>📅 จำนวนครั้งรายวัน</h3><p class="ld-sub">ชี้ที่แท่งเพื่อดูตัวเลข</p>
        <div class="ld-chart">${r.days.map((d) => `<span class="ld-col" title="${dayLbl(d.day)} · ${d.n} ครั้ง · หยุด ${dMin(d.down)}"><span class="ld-colbar${d.n ? "" : " zero"}" style="height:${Math.round((d.n / dMax) * 100)}%"></span></span>`).join("")}</div>
        <div class="ld-axis"><span>${dayLbl(r.from)}</span><span>สูงสุด ${dMax} ครั้ง/วัน</span><span>${dayLbl(r.to)}</span></div></section>
      <section class="ld-card ld-wide"><h3>📋 รายการ</h3><p class="ld-sub">ล่าสุดก่อน · ${r.list.length} รายการ</p>
        <div class="ld-tw"><table class="ld-tbl"><thead><tr><th>วันที่</th><th>เครื่อง</th><th>อาการ</th><th>ช่าง</th><th class="num">รอรับ</th><th class="num">ซ่อม</th></tr></thead>
        <tbody>${r.list.map((x) => `<tr${x.open ? ' class="open"' : ""}><td>${dayLbl(x.day)} ${hm(x.at)}</td><td>${esc(x.name)}</td><td class="iss">${esc(x.issue)}${x.fix ? `<small>🔧 ${esc(x.fix)}</small>` : ""}</td>
          <td>${x.tech ? esc(x.tech) : `<span class="ld-wait">รอช่าง</span>`}</td><td class="num">${dMin(x.wait)}</td><td class="num">${x.open ? `<span class="ld-wait">ยังไม่เสร็จ</span>` : dMin(x.rep)}</td></tr>`).join("")}</tbody></table></div></section>
    </div>`;
}

/* ---------- เริ่ม ---------- */
async function loadConfig(quiet) {
  try {
    const c = await api("/api/linestop/config?zone=" + encodeURIComponent(ZONE));
    if (c && c.ok) CFG = c;
  } catch (e) { if (!quiet) throw e; }
}
async function boot() {
  await initSession();
  initShell();
  try { await loadConfig(); }
  catch (e) { $("lsList").innerHTML = `<div class="sx-empty">${esc(e.message)}</div>`; return; }
  ROBOT = CFG.lines.some((l) => l.robot);
  syncMcNav();
  // สแกน QR หน้าเครื่องแล้วเลือก "Production" (หน้า Daily ส่งมาที่ /linestop?zone=…&m=<รหัสเครื่อง>)
  const qrLine = ROBOT ? null : CFG.lines.find((l) => (l.mcs || []).some((m) => m.code === QR_MC));
  const qrRobot = ROBOT && rsMachines().some((m) => m.code === QR_MC);
  if (ROBOT) { initRobotShell(); applyUser(); if (qrRobot) MFILTER = QR_MC; }   // applyUser ซ้ำ: ข้อความแถบข้างดู RL.noLogin (SIS)
  else {
    const saved = lsGet("ls_line");
    const goLine = CFG.lines.some((l) => l.code === GO_LINE) ? GO_LINE : "";
    LINE = qrLine ? qrLine.code : goLine || (CFG.lines.some((l) => l.code === saved) ? saved : (CFG.lines[0] || {}).code);
    if (qrLine || goLine) lsSet("ls_line", LINE);
    drawLines(); drawMin();
  }
  if (QR_MC || GO_LINE || GO_DAY || OPEN_ID) { const u = new URL(location.href); ["m", "line", "day", "open"].forEach((k) => u.searchParams.delete(k)); history.replaceState(null, "", u); }  // รีเฟรชแล้วไม่เปิดฟอร์มซ้ำ
  $("dPrev").onclick = () => setDay(addDay(DAY, -1));
  $("dNext").onclick = () => setDay(addDay(DAY, 1));
  $("dToday").onclick = () => { SHIFT = curShift(); setDay(shiftToday()); };
  $("dDay").onchange = () => { if ($("dDay").value) setDay($("dDay").value); };
  $("lsOnlyTodo").onchange = render;
  $("lsAdd").onclick = () => (ROBOT ? openRobot(null) : openStop(null));
  $("smSave").onclick = saveStop;
  $("smDel").onclick = delStop;
  $("rsSave").onclick = saveRobot;
  $("rsDel").onclick = delRobot;
  $("rsTechNo").addEventListener("input", lookupTech);
  $("smIssue").addEventListener("input", () => { causeFromIssue(); drawIssues(); });
  SHIFT = GO_DAY ? "" : curShift();
  setDay(GO_DAY && GO_DAY <= shiftToday() ? GO_DAY : shiftToday());
  if (qrRobot) openRobot(null);                                   // ROBOT: เปิดใบแจ้งพร้อมเลือกเครื่องไว้
  else if (qrLine && !qrLine.machine) openStop(null);              // ไลน์ที่ไม่มีข้อมูลเครื่อง (COMMU) = ต้องเพิ่มเองอยู่แล้ว
  else if (qrLine) toast(`📍 ${(qrLine.mcs.find((m) => m.code === QR_MC) || {}).name} · ${qrLine.name} — แตะแถวที่หยุด หรือกด ＋ เพิ่มเอง`);
  // ตอนดูวันนี้ถามใหม่ทุก 1 นาที (3 พ.ย. 2026 — Serial_data สด ไม่มี SSE บอก · server ถามไดรฟ์เองทุก 20 วิ ตอบจากที่อ่านไว้ ไม่ช้า) · จับคู่อัตโนมัติเกิดเองโดยไม่ต้องกดรีเฟรช
  // 26 พ.ย. 2026 real time: ข้อมูลเครื่องใหม่มาทาง SSE "monitor" ด้านล่างแล้ว — รอบนี้เหลือเป็นตัวสำรอง 30 วิ (และทำให้ server ยังถามไดรฟ์ต่อ)
  setInterval(() => {
    if (document.hidden || DAY !== shiftToday()) return;
    if (modalOpen()) { pendingReload = true; return; }
    loadDay();
  }, 30 * 1000);
  setInterval(liveTick, 1000);
  // เปลี่ยนกะ 07:00 / 19:00 — ดูกะปัจจุบันอยู่ = เลื่อนตามไปกะใหม่ · ดู "ทั้งวัน" ของวันนี้ = ข้ามไปวันใหม่ตอน 07:00
  // กำลังกรอกอยู่ = รอปิดกล่องก่อน (รอบหน้าเช็คใหม่) · เลือกกะอื่น/วันอื่นไว้เอง = ไม่ยุ่ง แค่วาดใหม่
  let liveDay = shiftToday(), liveSh = curShift();
  setInterval(() => {
    const d = shiftToday(), sh = curShift();
    if (d === liveDay && sh === liveSh) return;
    if (modalOpen()) return;
    const follow = DAY === liveDay && SHIFT === liveSh, allDay = DAY === liveDay && SHIFT === "";
    liveDay = d; liveSh = sh;
    if (follow) { SHIFT = sh; setDay(d); toast(`เปลี่ยนเป็น${shiftName(sh)}แล้ว`); }
    else if (allDay) setDay(d);
    else setDay(DAY);                                          // วาดปุ่ม "วันนี้" / ข้อความใหม่
  }, 60 * 1000);
  // คนอื่นบันทึก -> โหลดใหม่ (หน่วง 1.5 วิ รวบหลายครั้งเป็นครั้งเดียว) · ถ้ากำลังกรอกอยู่ รอปิดกล่องก่อน
  try {
    const es = new EventSource(`/api/events?name=${encodeURIComponent(acctName() || lsGet("ls_name") || "Production")}&ip=linestop`);
    let t = 0;
    es.onmessage = (ev) => {
      let d; try { d = JSON.parse(ev.data); } catch { return; }
      if (d.type === "connected") { if (typeof checkAppVersion === "function") checkAppVersion(d.ver, { autoReload: true }); return; }
      if (d.type === "robot") { if (window.lsRobotPing) window.lsRobotPing(); return; }   // แถบรถส่งของ (lsrobot.js · AUTOMATION)
      // "monitor" = Serial_data อ่านไฟล์ใหม่แล้ว (เครื่องมีชิ้นใหม่ · ถามไดรฟ์ทุก 20 วิ) — ดูวันนี้อยู่ = โหลดใหม่ แต่ไม่ถี่กว่า 10 วิ (ping นี้มาจากหน้า Daily ด้วย)
      if (d.type === "monitor") {
        if (ROBOT || DAY !== shiftToday() || document.hidden || Date.now() - (es.liveAt || 0) < 10e3) return;
        es.liveAt = Date.now();
        if (modalOpen()) { pendingReload = true; return; }
        loadDay();
        return;
      }
      if (d.type !== "update") return;
      clearTimeout(t);
      t = setTimeout(() => {
        if (modalOpen()) { pendingReload = true; return; }
        loadDay();
      }, 1500);
    };
  } catch {}
}
boot();
