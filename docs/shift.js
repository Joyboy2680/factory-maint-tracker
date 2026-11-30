/* ===== Shift Change Meeting — เขียนใหม่ 18 ก.ย. 2026 =====
 * หน้างาน: "RENEW ไปเลย เอาให้สวย เข้าใจง่าย กรอกง่าย … มีการแสดงให้เลือกอาการย้อนหลังของเครื่องนั้นๆ
 *          ปรับให้ใช้กับโทรศัพท์ได้ด้วย … แต่ห้ามข้อมูลหาย"
 *
 * โครงใหม่:
 *   กะนี้       หน้าแรก — รู้เองว่ากะไหน (A 07-19 / C 19-07) · ปุ่มใหญ่ "แจ้งปัญหา" / "ฝากงานส่งกะ"
 *               · สถานะเครื่องทุกตัว · ปัญหาที่ยังไม่จบ (รวมที่ค้างจากกะก่อน) กดเปลี่ยนสถานะได้ทันที
 *   ใบแจ้งปัญหา เลือกเครื่องด้วยปุ่ม -> ขึ้น "อาการที่เคยเกิดกับเครื่องนี้" ให้แตะใช้ (GET /api/shift/history)
 *               สถานะ/ความรุนแรง/กะ เป็นปุ่มกด ไม่ใช่ dropdown · มือถือเต็มจอ ปุ่มบันทึกติดล่าง
 *
 * ⚠ ห้ามข้อมูลหาย — กติกา 2 ชั้น:
 *   1. หน้าเว็บส่ง "ทุกช่องของใบเดิม" กลับไปเสมอ (base = ใบเดิม แล้วทับเฉพาะช่องที่มีในฟอร์ม)
 *   2. server เติมทับ: ช่องที่ไม่มีใน body = ค่าเดิม (keepOld ใน server.js) — ชั้นนี้กันหน้าเว็บรุ่นเก่า/ลืมส่ง
 *   ช่องที่ฟอร์มใหม่ไม่ได้โชว์ (leader, leaderA/C, signXxx) จึงไม่หายตอนแก้ใบ
 * ⚠ api() ต้อง throw เมื่อพัง (กฎกลางใน public/CLAUDE.md) ตัวเรียกทุกตัวมี try/catch แล้วบอกผู้ใช้ */
const $ = (id) => document.getElementById(id);
let authToken = sessionStorage.getItem("dcm_token") || "";
let currentRole = "guest";
let user = {};
let CFG = { processes: [], shifts: [], severity: [], issueStatus: [], handoverStatus: [], owners: {}, shiftTime: {} };
let ISSUES = [], HANDOVERS = [], CAL_ISSUES = [], CAL_HO = [], OPEN = [], NOW_ISSUES = [], NOW_HO = [];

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
  return j;
}
const post = (url, body) => api(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
function escapeHtml(s){return (s==null?"":String(s)).replace(/[&<>"']/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
const esc = escapeHtml;
const pad = (n) => String(n).padStart(2, "0");
function toLocalYMD(d){ return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; }
function today(){ return toLocalYMD(new Date()); }
function hhmm(d){ d=d||new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
const TH_DAYS=["อาทิตย์","จันทร์","อังคาร","พุธ","พฤหัสบดี","ศุกร์","เสาร์"];
const TH_MONTHS=["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน","กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];
const TH_MON=["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
function fmtDate(s){ if(!s)return "—"; const d=s.split("-"); return `${+d[2]}/${+d[1]}/${(+d[0])+543}`; }
function fmtShort(s){ if(!s)return "—"; const d=s.split("-"); return `${+d[2]} ${TH_MON[+d[1]-1]}`; }
function daysAgo(ymd){ return Math.round((new Date(today()+"T00:00:00")-new Date(ymd+"T00:00:00"))/864e5); }
function openLightbox(src){
  let img=$("lightboxImg");
  if(!img){ img=document.createElement("img"); img.id="lightboxImg"; img.alt="รูปขยาย"; $("lightbox").appendChild(img); }
  img.src=src; $("lightbox").classList.remove("hidden");
}
const shiftLetter = (s) => (String(s||"").match(/Shift\s*([A-Z])/i)||[])[1] || String(s||"");

/* กะตอนนี้ — A 07:00-19:00 · C 19:00-07:00 (SHIFT_TIME ฝั่ง server)
 * ⚠ หลังเที่ยงคืนถึง 07:00 ยังเป็น "กะ C ของเมื่อวาน" — ใบที่แจ้งตอนตี 3 ต้องลงวันที่เมื่อวาน
 *   ไม่งั้นกะ C คืนหนึ่งแตกเป็นสองวันในปฏิทิน / Export */
function currentShift(){
  const d=new Date(), h=d.getHours();
  if(h>=7&&h<19)return { shift:"Shift A", date:toLocalYMD(d) };
  const y=new Date(d); if(h<7)y.setDate(y.getDate()-1);
  return { shift:"Shift C", date:toLocalYMD(y) };
}

/* ---------- popup ---------- */
function shConfirm({icon="❓",title="",message="",okText="ตกลง",cancelText="ยกเลิก",danger=false}={}){
  return new Promise((resolve)=>{
    const box=document.createElement("div");
    box.className="rv-modal";
    box.innerHTML=`<div class="rv-card">
      <div class="rv-head"><span class="rv-icon">${icon}</span><span class="rv-title">${esc(title)}</span></div>
      <div class="rv-msg">${esc(message).replace(/\n/g,"<br>")}</div>
      <div class="rv-btns">
        ${cancelText===null?"":`<button class="rv-cancel">${esc(cancelText)}</button>`}
        <button class="rv-ok${danger?" rv-danger":""}">${esc(okText)}</button>
      </div></div>`;
    document.body.appendChild(box);
    const done=(v)=>{box.remove();resolve(v);};
    const cb=box.querySelector(".rv-cancel"); if(cb)cb.onclick=()=>done(false);
    box.querySelector(".rv-ok").onclick=()=>done(true);
    box.onclick=(e)=>{if(e.target===box)done(false);};
  });
}
const shAlert=(title,message,icon="⚠️")=>shConfirm({icon,title,message,okText:"ปิด",cancelText:null});
let toastT=0;
function toast(msg){
  let t=$("sxToast");
  if(!t){ t=document.createElement("div"); t.id="sxToast"; t.className="sx-toast"; document.body.appendChild(t); }
  t.textContent=msg; t.classList.add("on");
  clearTimeout(toastT); toastT=setTimeout(()=>t.classList.remove("on"),2200);
}

/* ---------- Login ---------- */
const ROLE_LABEL={admin:"ผู้ดูแลระบบ",leader:"หัวหน้า",member:"สมาชิก",guest:"ผู้เยี่ยมชม"};
function canEditSh(){ return currentRole==="member"||currentRole==="leader"||currentRole==="admin"; }
function showApp(){ $("loginScreen").classList.add("hidden"); $("app").classList.remove("hidden"); }
function showLogin(){ if($("loginScreen"))$("loginScreen").classList.remove("hidden"); }
function toggleRegister(show){
  if($("regBox"))$("regBox").style.display=show?"block":"none";
  if($("loginBox"))$("loginBox").style.display=show?"none":"block";
}
function setSession(token,u){
  authToken=token; sessionStorage.setItem("dcm_token",token);
  user={name:u.username,displayName:u.displayName||"",emoji:u.emoji||"",sup:!!u.supervisor};
  currentRole=u.role||"guest";
}
function enterApp(){
  document.body.classList.toggle("role-noedit",!canEditSh());
  document.body.classList.toggle("role-noadmin",currentRole!=="admin");
  const nameEl=$("sideName");
  if(nameEl)nameEl.innerHTML=`${user.emoji?`<span class="side-emoji">${esc(user.emoji)}</span> `:""}${esc(user.displayName||user.name||"—")}`;
  const ipEl=$("sideIP");
  if(ipEl)ipEl.innerHTML=`<span class="role-badge role-${currentRole}">${user&&user.sup?"Supervisor":(ROLE_LABEL[currentRole]||currentRole)}</span>`;
  showApp(); boot();
}
function initLogin(){
  if(authToken){
    api("/api/auth/me").then((r)=>{
      if(r&&r.user){ setSession(authToken,r.user); enterApp(); }
      else { authToken=""; sessionStorage.removeItem("dcm_token"); showLogin(); }
    }).catch(()=>showLogin());
  } else showLogin();
  if($("loginBtn"))$("loginBtn").onclick=doLogin;
  if($("guestBtn"))$("guestBtn").onclick=doGuest;
  if($("registerBtn"))$("registerBtn").onclick=doRegister;
  if($("showRegister"))$("showRegister").onclick=()=>toggleRegister(true);
  if($("showLogin"))$("showLogin").onclick=()=>toggleRegister(false);
  if($("loginName"))$("loginName").addEventListener("keydown",(e)=>{if(e.key==="Enter")$("loginPass").focus();});
  if($("loginPass"))$("loginPass").addEventListener("keydown",(e)=>{if(e.key==="Enter")doLogin();});
}
async function doLogin(){
  const username=$("loginName").value.trim(), password=$("loginPass").value;
  if(!username){$("loginErr").textContent="กรุณากรอกชื่อผู้ใช้";return;}
  try{
    const r=await post("/api/auth/login",{username,password});
    if(r.ok){ setSession(r.token,r.user); enterApp(); }
    else $("loginErr").textContent=r.error||"เข้าสู่ระบบไม่สำเร็จ";
  }catch(e){ $("loginErr").textContent=e.message; }
}
async function doGuest(){
  try{ const r=await api("/api/auth/guest",{method:"POST"}); if(r.ok){ setSession(r.token,r.user); enterApp(); } }
  catch(e){ $("loginErr").textContent=e.message; }
}
async function doRegister(){
  const username=$("regName").value.trim(), password=$("regPass").value;
  const name=($("regReal")?$("regReal").value:"").trim();
  if(username.length<2||password.length<4){$("regErr").style.color="#dc2626";$("regErr").textContent="ชื่อผู้ใช้อย่างน้อย 2 ตัว · รหัสผ่านอย่างน้อย 4 ตัว";return;}
  try{
    const r=await post("/api/auth/register",{username,password,name,zone:new URLSearchParams(location.search).get("zone")||undefined});
    if(r.ok){ $("regErr").style.color="#16a34a"; $("regErr").textContent=r.message||"สมัครแล้ว รออนุมัติ"; setTimeout(()=>toggleRegister(false),2000); }
    else { $("regErr").style.color="#dc2626"; $("regErr").textContent=r.error||"สมัครไม่สำเร็จ"; }
  }catch(e){ $("regErr").style.color="#dc2626"; $("regErr").textContent=e.message; }
}
async function doLogout(){
  try{ await api("/api/auth/logout",{method:"POST"}); }catch{}
  authToken=""; sessionStorage.removeItem("dcm_token"); location.href="/";
}

/* ---------- Theme ---------- */
function initTheme(){
  const apply=(dark)=>{
    document.body.classList.toggle("dark",!!dark);
    const b=$("themeToggle");
    if(b){ b.textContent=dark?"☀️":"🌙"; b.title=dark?"สลับเป็นธีมสว่าง":"สลับเป็นธีมมืด"; }
    try{ localStorage.setItem("dcm_theme",dark?"dark":"light"); }catch{}
  };
  let dark=false;
  try{
    const saved=localStorage.getItem("dcm_theme");
    if(saved)dark=(saved==="dark");
    else dark=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;
  }catch{}
  apply(dark);
  const b=$("themeToggle");
  if(b)b.onclick=()=>apply(!document.body.classList.contains("dark"));
}

/* ---------- Navigation ---------- */
let curView="now";
function showView(v){
  curView=v;
  document.querySelectorAll(".nav-item[data-view]").forEach((b)=>b.classList.toggle("active",b.dataset.view===v));
  document.querySelectorAll(".view").forEach((s)=>s.classList.add("hidden"));
  $("view-"+v).classList.remove("hidden");
  refreshView();
  if(window.matchMedia("(max-width: 860px)").matches)document.querySelector(".sidebar").classList.remove("expanded");
}
function refreshView(){
  const run=(p)=>Promise.resolve(p).catch((e)=>shAlert("โหลดข้อมูลไม่สำเร็จ",e.message));
  if(curView==="now")run(renderNow());
  if(curView==="dash")run(renderDash());
  if(curView==="calendar")run(renderCal());
  if(curView==="issues")run(loadIssues());
  if(curView==="handover")run(loadHandover());
  if(curView==="owner")renderOwners();
}
function initNav(){
  document.querySelectorAll(".nav-item[data-view]").forEach((btn)=>{ btn.onclick=()=>showView(btn.dataset.view); });
  const mt=$("menuToggle");
  if(mt)mt.onclick=()=>{
    const sb=document.querySelector(".sidebar");
    if(window.matchMedia("(max-width: 860px)").matches) sb.classList.toggle("expanded");
    else sb.classList.toggle("collapsed");
  };
  const ov=$("navOverlay"); if(ov)ov.onclick=()=>document.querySelector(".sidebar").classList.remove("expanded");
  const nc=$("navClose"); if(nc)nc.onclick=()=>document.querySelector(".sidebar").classList.remove("expanded");
  if($("logoutBtn"))$("logoutBtn").onclick=doLogout;
}

/* ---------- ของใช้ร่วม: ปุ่มเลือกแบบแถบ (segmented) ---------- */
const STATUS_INFO={
  Run:{ic:"🟢",th:"เดินได้",sub:"มีอาการแต่ยังผลิตได้"},
  Stop:{ic:"🔴",th:"หยุด",sub:"เครื่องหยุดผลิต"},
  Pending:{ic:"🟡",th:"รอ",sub:"รอของ / รอคน / รอติดตาม"},
  Resolved:{ic:"✅",th:"จบแล้ว",sub:"แก้เสร็จแล้ว"},
};
const HO_INFO={
  "Pending":{ic:"🕒",th:"รอทำ"},"In Progress":{ic:"🔧",th:"กำลังทำ"},
  "Done":{ic:"✅",th:"เสร็จแล้ว"},"Not Done":{ic:"⛔",th:"ทำไม่ได้"},
};
const SEV_INFO={Low:"ต่ำ",Medium:"กลาง",High:"สูง",Critical:"วิกฤต"};
const cls=(s)=>String(s||"").toLowerCase().replace(/\s+/g,"-");
function seg(el,values,cur,label,onPick,kind){
  el.dataset.val=cur||"";
  el.innerHTML=values.map((v)=>{
    const L=label(v);
    return `<button type="button" class="sx-opt ${kind}-${cls(v)}${v===cur?" on":""}" data-v="${esc(v)}">${L}</button>`;
  }).join("");
  el.onclick=(e)=>{
    const b=e.target.closest(".sx-opt"); if(!b)return;
    el.dataset.val=b.dataset.v;
    el.querySelectorAll(".sx-opt").forEach((x)=>x.classList.toggle("on",x===b));
    if(onPick)onPick(b.dataset.v);
  };
}
const segVal=(el)=>el.dataset.val||"";
function setSeg(el,v){ el.dataset.val=v; el.querySelectorAll(".sx-opt").forEach((x)=>x.classList.toggle("on",x.dataset.v===v)); }

/* ---------- ปุ่มเลือกเครื่อง ---------- */
/* สีสถานะของเครื่อง = ปัญหาที่ยังไม่จบที่ "หนักสุด" (Stop > Pending > Run) */
const ST_RANK={Stop:3,Pending:2,Run:1};
function machineState(){
  const st={};
  OPEN.forEach((x)=>{ const cur=st[x.process]; if(!cur||(ST_RANK[x.status]||0)>(ST_RANK[cur.status]||0))st[x.process]={status:x.status,n:0}; });
  OPEN.forEach((x)=>{ st[x.process].n++; });
  return st;
}
function pickGrid(el,q,cur,onPick,extra){
  const st=machineState();
  const qq=String(q||"").trim().toLowerCase();
  let list=CFG.processes.filter((p)=>!qq||p.toLowerCase().includes(qq));
  // หัวข้อเก่าที่ไม่อยู่ในรายการ (ใบส่งกะเขียนหัวข้อเองได้) — ต้องเลือกค้างไว้ได้ ไม่งั้นแก้ใบแล้วหัวข้อหาย
  if(cur&&!CFG.processes.includes(cur))list=[cur,...list];
  let html=list.map((p)=>{
    const s=st[p];
    return `<button type="button" class="sx-chip${p===cur?" on":""}${s?" has-"+cls(s.status):""}" data-p="${esc(p)}">
      <span>${esc(p)}</span>${s?`<i class="sx-chip-st st-${cls(s.status)}" title="${esc(s.status)} ${s.n} เรื่อง">${s.n}</i>`:""}</button>`;
  }).join("");
  if(extra&&qq&&!CFG.processes.some((p)=>p.toLowerCase()===qq))
    html+=`<button type="button" class="sx-chip sx-chip-new" data-p="${esc(q.trim())}">＋ ใช้ "${esc(q.trim())}"</button>`;
  el.innerHTML=html||`<div class="sx-empty">ไม่เจอเครื่องที่ค้น</div>`;
  el.onclick=(e)=>{
    const b=e.target.closest(".sx-chip"); if(!b)return;
    el.querySelectorAll(".sx-chip").forEach((x)=>x.classList.toggle("on",x===b));
    onPick(b.dataset.p);
  };
}

/* ---------- หน้า "กะนี้" ---------- */
async function renderNow(){
  const cs=currentShift();
  const d=new Date(cs.date+"T00:00:00");
  const isA=cs.shift==="Shift A";
  $("nowHero").innerHTML=`<div class="sx-hero-in ${isA?"hero-a":"hero-c"}">
    <div class="sx-hero-ic">${isA?"🌅":"🌙"}</div>
    <div class="sx-hero-t"><b>กะ ${esc(shiftLetter(cs.shift))}</b> <span>${esc(CFG.shiftTime[cs.shift]||"")}</span>
      <div class="sx-hero-d">${TH_DAYS[d.getDay()]} ${d.getDate()} ${TH_MONTHS[d.getMonth()]} ${d.getFullYear()+543}</div></div>
    <div class="sx-hero-clock" id="nowClock">${hhmm()}</div></div>`;
  const [open,mine,ho]=await Promise.all([
    api("/api/shift/issues?status=OPEN"),
    api(`/api/shift/issues?date=${cs.date}`),
    api(`/api/shift/handover?date=${cs.date}`),
  ]);
  OPEN=Array.isArray(open)?open:[]; NOW_ISSUES=Array.isArray(mine)?mine:[]; NOW_HO=Array.isArray(ho)?ho:[];
  // สถานะเครื่อง
  const st=machineState();
  $("nowMachines").innerHTML=CFG.processes.map((p)=>{
    const s=st[p];
    return `<button type="button" class="sx-mc ${s?"mc-"+cls(s.status):"mc-ok"}" data-p="${esc(p)}">
      <span class="sx-mc-dot"></span><span class="sx-mc-n">${esc(p)}</span>
      <span class="sx-mc-s">${s?`${STATUS_INFO[s.status]?STATUS_INFO[s.status].th:esc(s.status)}${s.n>1?` · ${s.n} เรื่อง`:""}`:"ปกติ"}</span></button>`;
  }).join("");
  $("nowMachines").onclick=(e)=>{ const b=e.target.closest(".sx-mc"); if(b)openMachine(b.dataset.p); };
  // ยังไม่จบ — หยุดก่อน แล้วรอ แล้วเดินได้ · ในกลุ่มเดียวกันค้างนานสุดก่อน
  const rank={Stop:0,Pending:1,Run:2};
  const openSorted=OPEN.slice().sort((a,b)=>(rank[a.status]??9)-(rank[b.status]??9)||(a.date<b.date?-1:a.date>b.date?1:a.id-b.id));
  $("nowOpenN").textContent=OPEN.length||"";
  $("nowOpen").innerHTML=openSorted.length?openSorted.map((x)=>issueCard(x,true)).join("")
    :`<div class="sx-empty sx-empty-ok">🎉 ไม่มีปัญหาค้าง — เครื่องเดินปกติทุกตัว</div>`;
  const done=NOW_ISSUES.filter((x)=>x.status==="Resolved"&&x.shift===cs.shift);
  $("nowDoneN").textContent=done.length||"";
  $("nowDone").innerHTML=done.length?done.map((x)=>issueCard(x,false)).join(""):`<div class="sx-empty">ยังไม่มี</div>`;
  $("nowHoN").textContent=NOW_HO.length||"";
  $("nowHo").innerHTML=NOW_HO.length?NOW_HO.map(hoCard).join("")
    :`<div class="sx-empty">ยังไม่มีงานฝากส่งกะวันนี้${canEditSh()?" — กด \"ฝากงานส่งกะ\" ด้านบน":""}</div>`;
  bindCards($("view-now"));
}
function issueCard(x,quick){
  const age=daysAgo(x.date);
  const imgs=(x.images||[]).length;
  const q=quick&&canEditSh()?`<div class="sx-q" data-id="${x.id}">
      ${["Run","Stop","Pending"].map((s)=>`<button type="button" class="sx-qb qb-${cls(s)}${x.status===s?" on":""}" data-st="${s}">${STATUS_INFO[s].ic} ${STATUS_INFO[s].th}</button>`).join("")}
      <button type="button" class="sx-qb qb-resolved" data-st="Resolved">✓ จบแล้ว</button></div>`:"";
  return `<div class="sx-card sc-${cls(x.status)}" data-id="${x.id}">
    <div class="sx-card-top">
      <span class="sx-pill st-${cls(x.status)}">${STATUS_INFO[x.status]?STATUS_INFO[x.status].ic+" "+STATUS_INFO[x.status].th:esc(x.status)}</span>
      <b class="sx-card-mc">${esc(x.process||"—")}</b>
      ${x.severity&&x.severity!=="Low"?`<span class="badge sv-${cls(x.severity)}">${esc(x.severity)}</span>`:""}
      <span class="sx-card-when">กะ ${esc(shiftLetter(x.shift))} · ${fmtShort(x.date)}${quick&&age>0?` <em class="sx-age">ค้าง ${age} วัน</em>`:""}</span>
    </div>
    <div class="sx-card-dt">${esc(x.detail||"—")}</div>
    ${x.remark?`<div class="sx-card-rm">↳ ${esc(x.remark)}</div>`:""}
    <div class="sx-card-meta">👤 ${esc(x.owner||"—")}${x.startTime?` · ⏱ ${esc(x.startTime)}${x.resolvedTime?"–"+esc(x.resolvedTime):""}`:""}${imgs?` · 📷 ${imgs}`:""}</div>
    ${q}
  </div>`;
}
function hoCard(x){
  const hi=HO_INFO[x.status]||{ic:"",th:x.status};
  return `<div class="sx-card sx-card-ho hs-card-${cls(x.status)}" data-hoid="${x.id}">
    <div class="sx-card-top">
      <span class="sx-pill hs-${cls(x.status)}">${hi.ic} ${esc(hi.th)}</span>
      <b class="sx-card-mc">${esc(x.topic||"—")}</b>
      ${x.priority&&x.priority!=="Low"?`<span class="badge sv-${cls(x.priority)}">${esc(x.priority)}</span>`:""}
      <span class="sx-card-when">กะ ${esc(shiftLetter(x.shift))} · ${fmtShort(x.date)}</span>
    </div>
    <div class="sx-card-dt">${esc(x.action||"—")}</div>
    <div class="sx-card-meta">👤 ${esc(x.owner||"—")}${x.remark?` · 📝 ${esc(x.remark)}`:""}</div>
  </div>`;
}
function bindCards(root){
  root.querySelectorAll(".sx-card[data-id]").forEach((c)=>{
    c.onclick=(e)=>{
      if(e.target.closest(".sx-q"))return;
      const id=+c.dataset.id;
      const it=[...OPEN,...NOW_ISSUES,...ISSUES,...CAL_ISSUES].find((x)=>x.id===id);
      if(it)openView(it);
    };
  });
  root.querySelectorAll(".sx-card[data-hoid]").forEach((c)=>{
    c.onclick=()=>{ const it=[...NOW_HO,...HANDOVERS,...CAL_HO].find((x)=>x.id===+c.dataset.hoid); if(it&&canEditSh())openHo(it); };
  });
  root.querySelectorAll(".sx-q .sx-qb").forEach((b)=>{
    b.onclick=async(e)=>{
      e.stopPropagation();
      const id=+b.closest(".sx-q").dataset.id;
      const it=[...OPEN,...NOW_ISSUES,...ISSUES].find((x)=>x.id===id); if(!it)return;
      const st=b.dataset.st;
      if(st===it.status)return;
      const body={...it,status:st};
      if(st==="Resolved"){
        const ok=await shConfirm({icon:"✅",title:`ปิดเรื่อง ${it.process||""}`,message:`"${it.detail||""}"\nแก้เสร็จแล้วใช่ไหม? (ลงเวลาแก้เสร็จเป็นตอนนี้)`,okText:"ใช่ จบแล้ว"});
        if(!ok)return;
        if(!body.resolvedTime)body.resolvedTime=hhmm();
        if(!body.resolvedDay)body.resolvedDay=today();
      }
      b.disabled=true;
      try{
        const r=await post("/api/shift/issues",body);
        if(!r.ok)throw new Error(r.error||"บันทึกไม่สำเร็จ");
        toast(`${it.process}: ${STATUS_INFO[st].th}`);
        refreshView();
      }catch(err){ b.disabled=false; shAlert("เปลี่ยนสถานะไม่สำเร็จ",err.message); }
    };
  });
}
/* แตะเครื่องบนหน้ากะนี้ = ดูประวัติของเครื่องนั้น (+ปุ่มแจ้งปัญหาของเครื่องนั้น) */
async function openMachine(p){
  $("vmTitle").textContent=`🏭 ${p}`;
  $("vmBody").innerHTML=`<div class="sx-empty">กำลังโหลดประวัติ…</div>`;
  $("vmEdit").classList.toggle("hidden",!canEditSh());
  $("vmEdit").textContent="⚠️ แจ้งปัญหาเครื่องนี้";
  $("vmEdit").onclick=()=>{ closeModal("viewModal"); openIssue(null,{process:p}); };
  $("vmBack").onclick=()=>closeModal("viewModal");
  $("viewModal").classList.remove("hidden");
  try{
    const h=await api(`/api/shift/history?process=${encodeURIComponent(p)}`);
    const open=OPEN.filter((x)=>x.process===p);
    $("vmBody").innerHTML=`
      <div class="sx-vm-sum">${open.length?`<b class="sx-bad">ยังไม่จบ ${open.length} เรื่อง</b>`:`<b class="sx-good">ไม่มีปัญหาค้าง</b>`} · เคยแจ้งทั้งหมด ${h.total||0} ครั้ง · ผู้ดูแล ${esc(CFG.owners[p]||"—")}</div>
      ${histHtml(h,false)}`;
    bindHist($("vmBody"),null);
  }catch(e){ $("vmBody").innerHTML=`<div class="sx-empty">${esc(e.message)}</div>`; }
}

/* ---------- ประวัติอาการของเครื่อง (ใช้ทั้งในใบแจ้งปัญหาและหน้าดูเครื่อง) ---------- */
function histHtml(h,pickable){
  if(!h||(!h.symptoms.length&&!h.recent.length))return `<div class="sx-hist-empty">ยังไม่เคยมีประวัติปัญหาของ ${esc(h?h.process:"")} — เป็นเรื่องแรก</div>`;
  const sym=h.symptoms.map((s,i)=>`<button type="button" class="sx-sym${pickable?"":" ro"}" data-i="${i}" title="${pickable?"แตะเพื่อใช้อาการนี้":""}">
      <span class="sx-sym-t">${esc(s.text)}</span>
      <span class="sx-sym-m">${s.count>1?`<b>${s.count} ครั้ง</b> · `:""}ล่าสุด ${fmtShort(s.last)}${s.fix?` · แก้: ${esc(s.fix)}`:""}</span></button>`).join("");
  const rec=h.recent.slice(0,6).map((x)=>`<div class="sx-tl" data-id="${x.id}">
      <span class="sx-tl-d">${fmtShort(x.date)}<br><i>กะ ${esc(shiftLetter(x.shift))}</i></span>
      <span class="sx-tl-dot st-${cls(x.status)}"></span>
      <span class="sx-tl-b"><span class="sx-tl-t">${esc(x.detail||"—")}</span>
        <span class="sx-tl-m">${STATUS_INFO[x.status]?STATUS_INFO[x.status].th:esc(x.status)} · 👤 ${esc(x.owner||"—")}${x.images?` · 📷 ${x.images}`:""}${x.remark?` · ${esc(x.remark)}`:""}</span></span></div>`).join("");
  return `${sym?`<div class="sx-hist-h">🩺 อาการที่เคยเกิดกับ ${esc(h.process)} ${pickable?"<span>— แตะเพื่อใช้</span>":""}</div><div class="sx-syms">${sym}</div>`:""}
    ${rec?`<div class="sx-hist-h">🕘 ครั้งล่าสุดของเครื่องนี้</div><div class="sx-tls">${rec}</div>`:""}`;
}
let HIST=null;
function bindHist(box,onPickSym){
  box.querySelectorAll(".sx-sym").forEach((b)=>{
    b.onclick=()=>{ if(onPickSym&&HIST)onPickSym(HIST.symptoms[+b.dataset.i]); };
  });
  box.querySelectorAll(".sx-tl").forEach((r)=>{
    r.onclick=async()=>{
      try{
        const all=await api(`/api/shift/issues?process=${encodeURIComponent(HIST?HIST.process:"")}`);
        const it=(Array.isArray(all)?all:[]).find((x)=>x.id===+r.dataset.id);
        if(it){ closeModal("issueModal",true); openView(it); }
      }catch(e){ shAlert("เปิดไม่ได้",e.message); }
    };
  });
}
async function loadHist(proc,exclude){
  const box=$("imHist");
  if(!proc){ box.classList.add("hidden"); return; }
  box.classList.remove("hidden");
  box.innerHTML=`<div class="sx-hist-empty">กำลังโหลดประวัติของ ${esc(proc)}…</div>`;
  try{
    HIST=await api(`/api/shift/history?process=${encodeURIComponent(proc)}${exclude?`&exclude=${exclude}`:""}`);
    if(imProc!==proc)return;          // ผู้ใช้เปลี่ยนเครื่องไปแล้วระหว่างรอ
    box.innerHTML=histHtml(HIST,true);
    bindHist(box,(s)=>{
      const cur=$("imDetail").value.trim();
      $("imDetail").value=cur&&cur!==s.text?cur+"\n"+s.text:s.text;
      if(s.severity&&!editIssue)setSeg($("imSevSeg"),s.severity);
      $("imDetail").focus();
      toast("ใช้อาการเดิมแล้ว — แก้เพิ่มได้");
    });
  }catch(e){ box.innerHTML=`<div class="sx-hist-empty">โหลดประวัติไม่ได้: ${esc(e.message)}</div>`; }
}

/* ---------- ใบแจ้งปัญหา ---------- */
let editIssue=null, imProc="", imImages=[];
function imgSrc(v){ return v.startsWith("data:") ? v : "/shift_images/"+v; }
function renderImgPreview(){
  const box=$("imImgPreview");
  box.innerHTML=imImages.map((v,i)=>`
    <div class="img-thumb"><img src="${imgSrc(v)}" data-full="${imgSrc(v)}" alt="รูปที่ ${i+1}" />
      <button type="button" class="img-del" data-i="${i}" title="ลบรูป">✕</button></div>`).join("");
  box.querySelectorAll("img").forEach((img)=>{ img.onclick=()=>openLightbox(img.dataset.full); });
  box.querySelectorAll(".img-del").forEach((b)=>{ b.onclick=()=>{ imImages.splice(+b.dataset.i,1); renderImgPreview(); }; });
  const full=imImages.length>=6;
  $("imImgBtn").disabled=full; $("imCamBtn").disabled=full;
  $("imImgN").textContent=imImages.length?`${imImages.length}/6 รูป`:"";
}
/* ย่อรูปก่อนส่ง (ด้านยาว 1280) — รูปมือถือ 3-5 MB x 6 รูปชน limit ของ server ได้
 * ย่อไม่ได้ก็ส่งของเดิม ดีกว่าไม่ได้รูปเลย (ท่าเดียวกับ shrinkShot ใน shots.js) */
async function shrink(file){
  const dataUrl=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(file);});
  try{
    const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=dataUrl;});
    const sc=Math.min(1,1280/Math.max(img.width,img.height));
    if(sc>=1&&dataUrl.length<900*1024)return dataUrl;
    const c=document.createElement("canvas");
    c.width=Math.max(1,Math.round(img.width*sc)); c.height=Math.max(1,Math.round(img.height*sc));
    c.getContext("2d").drawImage(img,0,0,c.width,c.height);
    return c.toDataURL("image/jpeg",0.8);
  }catch{ return dataUrl; }
}
function initImageUpload(){
  const add=async(files)=>{
    for(const f of [...files]){
      if(imImages.length>=6)break;
      if(!f.type.startsWith("image/"))continue;
      imImages.push(await shrink(f));
    }
    renderImgPreview();
  };
  $("imImgBtn").onclick=()=>$("imImages").click();
  $("imCamBtn").onclick=()=>$("imCam").click();
  $("imImages").onchange=async()=>{ await add($("imImages").files); $("imImages").value=""; };
  $("imCam").onchange=async()=>{ await add($("imCam").files); $("imCam").value=""; };
}
function openIssue(it,preset){
  preset=preset||{};
  editIssue=it||null;
  const cs=currentShift();
  $("imTitle").textContent=it?`แก้ไขปัญหา · ${fmtDate(it.date)}`:"⚠️ แจ้งปัญหา";
  imProc=it?it.process:(preset.process||"");
  $("imProcQ").value="";
  pickGrid($("imProcGrid"),"",imProc,onPickProc,false);
  $("imDetail").value=it?it.detail||"":"";
  seg($("imStatusSeg"),CFG.issueStatus,it?it.status:"Run",
    (v)=>`<b>${STATUS_INFO[v]?STATUS_INFO[v].ic:""} ${STATUS_INFO[v]?STATUS_INFO[v].th:esc(v)}</b><small>${esc(v)}${STATUS_INFO[v]?" · "+STATUS_INFO[v].sub:""}</small>`,
    (v)=>{ if(v==="Resolved"&&!$("imResolvedTime").value)$("imResolvedTime").value=hhmm(); },"so");
  seg($("imSevSeg"),CFG.severity,it?it.severity:"Low",(v)=>`${esc(v)} <small>${SEV_INFO[v]||""}</small>`,null,"sv");
  seg($("imShiftSeg"),CFG.shifts,it?it.shift:(preset.shift||cs.shift),(v)=>`${v==="Shift A"?"🌅":"🌙"} กะ ${esc(shiftLetter(v))}`,null,"shf");
  $("imDate").value=it?it.date:(preset.date||cs.date);
  $("imOwner").value=it?it.owner||"":(CFG.owners[imProc]||"");
  $("imStartTime").value=it?it.startTime||"":hhmm();
  $("imResolvedTime").value=it?it.resolvedTime||"":"";
  $("imStartDay").value=it?it.startDay||"":"";
  $("imResolvedDay").value=it?it.resolvedDay||"":"";
  $("imMoreDays").open=!!(it&&(it.startDay||it.resolvedDay));
  $("imRemark").value=it?it.remark||"":"";
  imImages=it&&Array.isArray(it.images)?it.images.slice():[];
  renderImgPreview();
  $("imErr").textContent="";
  $("imDel").classList.toggle("hidden",!it||!canEditSh());
  loadHist(imProc,it?it.id:0);
  $("issueModal").classList.remove("hidden");
  const body=$("issueModal").querySelector(".modal-body"); if(body)body.scrollTop=0;
}
function onPickProc(p){
  imProc=p;
  // เติมผู้รับผิดชอบให้ถ้ายังว่าง หรือยังเป็นชื่อที่ระบบเติมให้เครื่องก่อนหน้า (คนพิมพ์เองไม่ทับ)
  const cur=$("imOwner").value.trim();
  if(!editIssue&&(!cur||Object.values(CFG.owners).includes(cur)))$("imOwner").value=CFG.owners[p]||cur;
  loadHist(p,editIssue?editIssue.id:0);
}
async function saveIssue(){
  const btn=$("imSave");
  const status=segVal($("imStatusSeg"));
  /* base = ใบเดิมทั้งใบ แล้วทับเฉพาะช่องในฟอร์ม — ช่องที่ฟอร์มนี้ไม่มี (leader ฯลฯ) ต้องไม่หาย */
  const body={...(editIssue||{}),
    id:editIssue?editIssue.id:undefined,
    date:$("imDate").value, shift:segVal($("imShiftSeg")), process:imProc,
    owner:$("imOwner").value.trim(), severity:segVal($("imSevSeg")), status,
    startTime:$("imStartTime").value, resolvedTime:$("imResolvedTime").value,
    startDay:$("imStartDay").value, resolvedDay:$("imResolvedDay").value,
    detail:$("imDetail").value.trim(), remark:$("imRemark").value.trim(), images:imImages,
  };
  ["created_by","created_at","updated_by","updated_at"].forEach((k)=>delete body[k]);
  if(!body.process){ $("imErr").textContent="เลือกเครื่องก่อน (ข้อ 1)"; $("imProcGrid").scrollIntoView({block:"center"}); return; }
  if(!body.detail){ $("imErr").textContent="เขียนอาการก่อน (ข้อ 2) — แตะอาการเดิมจากประวัติก็ได้"; $("imDetail").focus(); return; }
  if(!body.date){ $("imErr").textContent="เลือกวันที่ก่อน"; return; }
  if(status==="Resolved"&&!body.resolvedTime)body.resolvedTime=hhmm();
  const old=btn.textContent; btn.disabled=true; btn.textContent="⏳ กำลังบันทึก…";
  try{
    const r=await post("/api/shift/issues",body);
    if(!r.ok)throw new Error(r.error||"บันทึกไม่สำเร็จ");
    closeModal("issueModal",true);
    toast(editIssue?"แก้ไขแล้ว":"แจ้งปัญหาแล้ว");
    refreshView();
  }catch(e){ $("imErr").textContent=e.message; }
  finally{ btn.disabled=false; btn.textContent=old; }
}
async function delIssue(){
  if(!editIssue)return;
  const ok=await shConfirm({icon:"🗑",title:"ลบปัญหา",message:`ลบ "${editIssue.detail||""}" ใช่ไหม?\nลบแล้วเอากลับไม่ได้`,okText:"ลบ",danger:true});
  if(!ok)return;
  try{
    const r=await api("/api/shift/issues/"+editIssue.id,{method:"DELETE"});
    if(!r.ok)throw new Error(r.error||"ลบไม่สำเร็จ");
    closeModal("issueModal",true); refreshView();
  }catch(e){ $("imErr").textContent=e.message; }
}

/* ---------- ดูรายละเอียด ---------- */
async function openView(it,backYmd){
  if(!it)return;
  $("vmTitle").textContent=`${it.process||"ปัญหา"} · ${fmtDate(it.date)}`;
  const si=STATUS_INFO[it.status];
  const row=(label,val)=>val?`<div class="vm-row"><div class="vm-label">${label}</div><div class="vm-val">${esc(val)}</div></div>`:"";
  const imgs=(it.images&&it.images.length)?`<div class="vm-row"><div class="vm-label">รูปประกอบ</div>
      <div class="vm-imgs">${it.images.map((im,i)=>`<img src="/shift_images/${esc(im)}" data-full="/shift_images/${esc(im)}" alt="รูปที่ ${i+1}"/>`).join("")}</div></div>`:"";
  const timeStr=it.startTime?`${it.startTime}${it.resolvedTime?" → "+it.resolvedTime:""}`:(it.resolvedTime?"แก้เสร็จ "+it.resolvedTime:"");
  const days=(it.startDay||it.resolvedDay)?`${it.startDay?fmtDate(it.startDay):"—"} → ${it.resolvedDay?fmtDate(it.resolvedDay):"—"}`:"";
  $("vmBody").innerHTML=`
    <div class="vm-head-row"><span class="sx-pill st-${cls(it.status)}">${si?si.ic+" "+si.th:esc(it.status)}</span>
      <span class="badge sh-${shiftLetter(it.shift)==="A"?"a":"c"}">กะ ${esc(shiftLetter(it.shift))}</span>
      <span class="badge sv-${cls(it.severity)}">${esc(it.severity||"")}</span></div>
    ${row("อาการ / สิ่งที่ทำ",it.detail)}
    ${row("ผู้รับผิดชอบ",it.owner)}
    ${row("เวลา",timeStr)}
    ${row("ช่วงวันที่",days)}
    ${row("วิธีแก้ / ติดตามต่อ",it.remark)}
    ${row("หัวหน้ากะ",it.leader)}
    ${imgs}
    <div class="vm-by">บันทึกโดย ${esc(it.created_by||"—")}${it.updated_by&&it.updated_at&&it.updated_at!==it.created_at?` · แก้ล่าสุด ${esc(it.updated_by)}`:""}</div>
    <div id="vmHist" class="sx-hist"></div>`;
  $("vmBody").querySelectorAll(".vm-imgs img").forEach((img)=>{ img.onclick=()=>openLightbox(img.dataset.full); });
  $("vmEdit").textContent="✏️ แก้ไข";
  $("vmEdit").classList.toggle("hidden",!canEditSh());
  $("vmEdit").onclick=()=>{ closeModal("viewModal"); openIssue(it); };
  $("vmBack").onclick=()=>{ closeModal("viewModal"); if(backYmd)openDay(backYmd); };
  $("viewModal").classList.remove("hidden");
  try{
    HIST=await api(`/api/shift/history?process=${encodeURIComponent(it.process||"")}&exclude=${it.id}`);
    $("vmHist").innerHTML=histHtml(HIST,false);
    bindHist($("vmHist"),null);
  }catch{}
}

/* ---------- ส่งกะ ---------- */
let editHo=null, hmTopic="";
async function loadHistHo(topic){
  const box=$("hmHist");
  if(!topic||!CFG.processes.includes(topic)){ box.classList.add("hidden"); return; }
  box.classList.remove("hidden");
  try{
    const h=await api(`/api/shift/history?process=${encodeURIComponent(topic)}`);
    if(hmTopic!==topic)return;
    const open=h.recent.filter((x)=>x.status!=="Resolved");
    box.innerHTML=(open.length||h.handovers.length)?`
      ${open.length?`<div class="sx-hist-h">🔴 ปัญหาที่ยังไม่จบของ ${esc(topic)} <span>— แตะเพื่อฝากต่อ</span></div>
        <div class="sx-syms">${open.map((x,i)=>`<button type="button" class="sx-sym" data-i="${i}"><span class="sx-sym-t">${esc(x.detail)}</span>
          <span class="sx-sym-m">${STATUS_INFO[x.status]?STATUS_INFO[x.status].th:esc(x.status)} · ${fmtShort(x.date)}</span></button>`).join("")}</div>`:""}
      ${h.handovers.length?`<div class="sx-hist-h">📋 ส่งกะครั้งก่อนของเครื่องนี้</div><div class="sx-tls">${h.handovers.map((x)=>`
        <div class="sx-tl ro"><span class="sx-tl-d">${fmtShort(x.date)}<br><i>กะ ${esc(shiftLetter(x.shift))}</i></span>
          <span class="sx-tl-dot hs-${cls(x.status)}"></span><span class="sx-tl-b"><span class="sx-tl-t">${esc(x.action||"—")}</span>
          <span class="sx-tl-m">${esc((HO_INFO[x.status]||{}).th||x.status)} · 👤 ${esc(x.owner||"—")}</span></span></div>`).join("")}</div>`:""}`
      :`<div class="sx-hist-empty">${esc(topic)} ไม่มีปัญหาค้าง และยังไม่เคยมีงานฝากส่งกะ</div>`;
    box.querySelectorAll(".sx-sym").forEach((b)=>{ b.onclick=()=>{
      const x=open[+b.dataset.i]; if(!x)return;
      const cur=$("hmAction").value.trim();
      const t=`ติดตาม: ${x.detail}`;
      $("hmAction").value=cur?cur+"\n"+t:t; $("hmAction").focus();
    }; });
  }catch(e){ box.innerHTML=`<div class="sx-hist-empty">${esc(e.message)}</div>`; }
}
function openHo(it,preset){
  preset=preset||{};
  editHo=it||null;
  const cs=currentShift();
  $("hmTitle").textContent=it?`แก้ไขงานส่งกะ · ${fmtDate(it.date)}`:"📋 ฝากงานส่งกะ";
  hmTopic=it?it.topic||"":(preset.topic||"");
  $("hmTopicQ").value="";
  const draw=(q)=>pickGrid($("hmTopicGrid"),q,hmTopic,(p)=>{ hmTopic=p; loadHistHo(p); if(!$("hmOwner").value.trim())$("hmOwner").value=CFG.owners[p]||""; },true);
  draw("");
  $("hmTopicQ").oninput=()=>draw($("hmTopicQ").value);
  $("hmAction").value=it?it.action||"":"";
  seg($("hmStatusSeg"),CFG.handoverStatus,it?it.status:"Pending",(v)=>`<b>${(HO_INFO[v]||{}).ic||""} ${esc((HO_INFO[v]||{}).th||v)}</b><small>${esc(v)}</small>`,null,"ho");
  seg($("hmPriSeg"),CFG.severity,it?it.priority:"Low",(v)=>`${esc(v)} <small>${SEV_INFO[v]||""}</small>`,null,"sv");
  seg($("hmShiftSeg"),CFG.shifts,it?it.shift:cs.shift,(v)=>`${v==="Shift A"?"🌅":"🌙"} กะ ${esc(shiftLetter(v))}`,null,"shf");
  $("hmDate").value=it?it.date:cs.date;
  $("hmOwner").value=it?it.owner||"":"";
  $("hmRemark").value=it?it.remark||"":"";
  $("hmErr").textContent="";
  $("hmDel").classList.toggle("hidden",!it||!canEditSh());
  loadHistHo(hmTopic);
  $("hoModal").classList.remove("hidden");
}
async function saveHo(){
  const btn=$("hmSave");
  const body={...(editHo||{}),
    id:editHo?editHo.id:undefined,
    date:$("hmDate").value, shift:segVal($("hmShiftSeg")), topic:hmTopic,
    owner:$("hmOwner").value.trim(), status:segVal($("hmStatusSeg")), priority:segVal($("hmPriSeg")),
    action:$("hmAction").value.trim(), remark:$("hmRemark").value.trim(),
  };
  ["created_by","created_at","updated_by","updated_at"].forEach((k)=>delete body[k]);
  if(!body.action){ $("hmErr").textContent="เขียนเรื่องที่จะฝากก่อน (ข้อ 2)"; $("hmAction").focus(); return; }
  if(!body.date){ $("hmErr").textContent="เลือกวันที่ก่อน"; return; }
  // หัวหน้ากะ/ลงชื่อ ของวันนั้นเก็บซ้ำไว้ทุกหัวข้อ (แบบเดิม) — หัวข้อใหม่ยืมของหัวข้อเดิมในวันเดียวกัน
  if(!editHo){
    const same=HANDOVERS.concat(NOW_HO).find((h)=>h.date===body.date);
    if(same)["leaderA","leaderC","signLeaderA","signTechA","signLeaderC","signTechC"].forEach((k)=>{ if(same[k])body[k]=same[k]; });
  }
  const old=btn.textContent; btn.disabled=true; btn.textContent="⏳ กำลังบันทึก…";
  try{
    const r=await post("/api/shift/handover",body);
    if(!r.ok)throw new Error(r.error||"บันทึกไม่สำเร็จ");
    closeModal("hoModal",true); toast("บันทึกงานส่งกะแล้ว"); refreshView();
  }catch(e){ $("hmErr").textContent=e.message; }
  finally{ btn.disabled=false; btn.textContent=old; }
}
async function delHo(){
  if(!editHo)return;
  const ok=await shConfirm({icon:"🗑",title:"ลบงานส่งกะ",message:"ต้องการลบหัวข้อนี้ใช่ไหม?",okText:"ลบ",danger:true});
  if(!ok)return;
  try{
    const r=await api("/api/shift/handover/"+editHo.id,{method:"DELETE"});
    if(!r.ok)throw new Error(r.error||"ลบไม่สำเร็จ");
    closeModal("hoModal",true); refreshView();
  }catch(e){ $("hmErr").textContent=e.message; }
}
async function loadHandover(){
  const r=await api("/api/shift/handover");
  HANDOVERS=Array.isArray(r)?r:[];
  renderHandover();
}
function renderHandover(){
  if(!HANDOVERS.length){ $("hoDays").innerHTML=`<div class="sx-empty">ยังไม่มีงานฝากส่งกะ</div>`; return; }
  const byDay={}; HANDOVERS.forEach((x)=>{(byDay[x.date]=byDay[x.date]||[]).push(x);});
  const days=Object.keys(byDay).sort().reverse();
  const ro=canEditSh()?"":" disabled";
  $("hoDays").innerHTML=days.map((d)=>{
    const list=byDay[d], last=list[0]||{};
    const dd=new Date(d+"T00:00:00");
    return `<div class="ho-day sx-hoday" data-date="${d}">
      <div class="ho-day-head">📅 ${TH_DAYS[dd.getDay()]} ${fmtDate(d)} <span>${list.length} หัวข้อ</span></div>
      <div class="sx-cards">${list.map(hoCard).join("")}</div>
      <details class="sx-more sx-sign"><summary>✍️ หัวหน้ากะ / ลงชื่อรับทราบ${last.signLeaderA||last.signLeaderC?" ✓":""}</summary>
        <div class="sign-grid">
          <div class="sg-row"><label>🌅 หัวหน้ากะ A</label><input type="text" class="hoLeaderA" value="${esc(last.leaderA||"")}" placeholder="ชื่อ"${ro} /></div>
          <div class="sg-row"><label>🌙 หัวหน้ากะ C</label><input type="text" class="hoLeaderC" value="${esc(last.leaderC||"")}" placeholder="ชื่อ"${ro} /></div>
          <div class="sg-row"><label>ลงชื่อ หัวหน้ากะ A</label><input type="text" class="sgLeaderA" value="${esc(last.signLeaderA||"")}" placeholder="ลงชื่อ"${ro} /></div>
          <div class="sg-row"><label>ลงชื่อ ช่างกะ A</label><input type="text" class="sgTechA" value="${esc(last.signTechA||"")}" placeholder="ลงชื่อรับทราบ"${ro} /></div>
          <div class="sg-row"><label>ลงชื่อ หัวหน้ากะ C</label><input type="text" class="sgLeaderC" value="${esc(last.signLeaderC||"")}" placeholder="ลงชื่อ"${ro} /></div>
          <div class="sg-row"><label>ลงชื่อ ช่างกะ C</label><input type="text" class="sgTechC" value="${esc(last.signTechC||"")}" placeholder="ลงชื่อรับทราบ"${ro} /></div>
        </div>
        <div class="sign-foot"><button class="mini-btn mini-ok sgSaveBtn edit-only">บันทึกการลงชื่อ</button><span class="sg-msg"></span></div>
      </details></div>`;
  }).join("");
  bindCards($("hoDays"));
  document.querySelectorAll("#hoDays .sgSaveBtn").forEach((b)=>{ b.onclick=()=>saveSignForDay(b.closest(".ho-day")); });
}
async function saveSignForDay(dayEl){
  if(!dayEl)return;
  const date=dayEl.dataset.date;
  const msg=dayEl.querySelector(".sg-msg"); msg.style.color=""; msg.textContent="กำลังบันทึก…";
  const dayItems=HANDOVERS.filter((h)=>h.date===date);
  const g=(c)=>{ const el=dayEl.querySelector("."+c); return el?el.value.trim():""; };
  const sign={leaderA:g("hoLeaderA"),leaderC:g("hoLeaderC"),signLeaderA:g("sgLeaderA"),signTechA:g("sgTechA"),signLeaderC:g("sgLeaderC"),signTechC:g("sgTechC")};
  let n=0;
  try{
    for(const h of dayItems){
      const body={...h,...sign}; ["created_by","created_at","updated_by","updated_at"].forEach((k)=>delete body[k]);
      const r=await post("/api/shift/handover",body);
      if(r.ok)n++;
    }
    msg.style.color="#16a34a"; msg.textContent=`บันทึกแล้ว (${n} หัวข้อ)`;
    setTimeout(()=>{msg.textContent="";},2500);
  }catch(e){ msg.style.color="#dc2626"; msg.textContent=e.message; }
}

/* ---------- ปัญหาทั้งหมด ---------- */
let isStatus="ALL";
async function loadIssues(){
  const q=[];
  if($("isFrom").value)q.push("from="+$("isFrom").value);
  if($("isTo").value)q.push("to="+$("isTo").value);
  const sh=$("isShift").value, pr=$("isProcess").value;
  if(sh&&sh!=="ALL")q.push("shift="+encodeURIComponent(sh));
  if(pr&&pr!=="ALL")q.push("process="+encodeURIComponent(pr));
  if(isStatus!=="ALL")q.push("status="+encodeURIComponent(isStatus));
  const r=await api("/api/shift/issues"+(q.length?"?"+q.join("&"):""));
  ISSUES=Array.isArray(r)?r:[];
  renderIssues();
}
function renderIssues(){
  const s=$("isSearch").value.trim().toLowerCase();
  const list=s?ISSUES.filter((x)=>[x.detail,x.owner,x.remark,x.process].some((v)=>String(v||"").toLowerCase().includes(s))):ISSUES;
  if(!list.length){ $("issueList").innerHTML=`<div class="sx-empty">ไม่มีปัญหาในช่วงที่เลือก</div>`; return; }
  const byDate={}; list.forEach((x)=>{(byDate[x.date]=byDate[x.date]||[]).push(x);});
  $("issueList").innerHTML=Object.keys(byDate).sort().reverse().map((d)=>{
    const dd=new Date(d+"T00:00:00");
    return `<div class="sx-date-h">📅 ${TH_DAYS[dd.getDay()]} ${fmtDate(d)} <span>${byDate[d].length} เรื่อง</span></div>
      <div class="sx-cards">${byDate[d].map((x)=>issueCard(x,x.status!=="Resolved")).join("")}</div>`;
  }).join("");
  bindCards($("issueList"));
}

/* ---------- สรุปภาพรวม ---------- */
async function renderDash(){
  const from=$("dashFrom").value, to=$("dashTo").value;
  const q=[]; if(from)q.push("from="+from); if(to)q.push("to="+to);
  const s=await api("/api/shift/summary"+(q.length?"?"+q.join("&"):""));
  const bs=s.byStatus||{};
  $("dashStats").innerHTML=`
    <div class="sh-stat"><b>${s.total||0}</b><span>ปัญหาทั้งหมด</span></div>
    <div class="sh-stat pend"><b>${s.open||0}</b><span>ยังไม่จบ</span></div>
    <div class="sh-stat st-run"><b>${bs["Run"]||0}</b><span>Run</span></div>
    <div class="sh-stat st-stop"><b>${bs["Stop"]||0}</b><span>Stop</span></div>
    <div class="sh-stat st-resolved"><b>${bs["Resolved"]||0}</b><span>Resolved</span></div>`;
  const top=s.topProcess||[];
  const max=Math.max(1,...top.map((t)=>t.count));
  $("dashTop").innerHTML=top.length?top.map((t)=>`
    <button type="button" class="tp-row sx-tp" data-p="${esc(t.name||"")}"><span class="tp-name">${esc(t.name||"—")}</span>
      <div class="tp-bar"><div class="tp-fill" style="width:${t.count/max*100}%"></div></div>
      <span class="tp-num">${t.count}</span></button>`).join(""):`<div class="sx-empty">ยังไม่มีข้อมูล</div>`;
  $("dashTop").querySelectorAll(".sx-tp").forEach((b)=>{ b.onclick=()=>openMachine(b.dataset.p); });
}

/* ---------- ปฏิทิน ---------- */
let calDate=new Date();
async function renderCal(){
  const y=calDate.getFullYear(), m0=calDate.getMonth();
  $("calTitle").textContent=`${TH_MONTHS[m0]} ${y+543}`;
  const first=toLocalYMD(new Date(y,m0,1)), last=toLocalYMD(new Date(y,m0+1,0));
  const [a,b]=await Promise.all([api(`/api/shift/issues?from=${first}&to=${last}`),api("/api/shift/handover")]);
  CAL_ISSUES=Array.isArray(a)?a:[]; CAL_HO=Array.isArray(b)?b:[];
  const byDay={}; CAL_ISSUES.forEach((r)=>{(byDay[r.date]=byDay[r.date]||[]).push(r);});
  const hoByDay={}; CAL_HO.forEach((r)=>{(hoByDay[r.date]=hoByDay[r.date]||[]).push(r);});
  const start=new Date(y,m0,1-new Date(y,m0,1).getDay());
  const td=today();
  let html="";
  for(let i=0;i<42;i++){
    const d=new Date(start); d.setDate(start.getDate()+i);
    const ymd=toLocalYMD(d);
    const other=d.getMonth()!==m0, isToday=ymd===td, isSun=d.getDay()===0;
    const evs=byDay[ymd]||[], hos=hoByDay[ymd]||[];
    const shown=evs.slice(0,3), more=evs.length-shown.length;
    html+=`<div class="cal-cell ${other?"other":""} ${isToday?"today":""} ${isSun?"sun":""}" data-date="${ymd}">
      <div class="cal-date">${d.getDate()}</div>
      <div class="cal-events">
        ${shown.map((e)=>`<div class="cal-ev ev-${cls(e.status)}" title="${esc(e.detail||"")}">${esc(e.process||"")}</div>`).join("")}
        ${more>0?`<div class="cal-more">+${more}</div>`:""}
        ${hos.length?`<div class="cal-ho">📋 ส่งกะ ${hos.length}</div>`:""}
      </div></div>`;
  }
  $("calGrid").innerHTML=html;
  document.querySelectorAll("#calGrid .cal-cell").forEach((c)=>{ c.onclick=()=>openDay(c.dataset.date); });
}
function openDay(ymd){
  const list=CAL_ISSUES.filter((x)=>x.date===ymd);
  const hos=CAL_HO.filter((x)=>x.date===ymd);
  const open=list.filter((x)=>x.status!=="Resolved"), done=list.filter((x)=>x.status==="Resolved");
  $("dmTitle").textContent=fmtDate(ymd);
  $("dmSub").textContent=`ค้างอยู่ ${open.length} · จบแล้ว ${done.length}${hos.length?` · ส่งกะ ${hos.length}`:""}`;
  $("dmList").innerHTML=(!list.length&&!hos.length)
    ?`<div class="sx-empty">วันนี้ยังไม่มีปัญหาที่บันทึกไว้</div>`
    :`${open.length?`<div class="sx-hist-h">🔴 ยังค้างอยู่</div><div class="sx-cards">${open.map((x)=>issueCard(x,false)).join("")}</div>`:""}
      ${done.length?`<div class="sx-hist-h">✅ จบแล้ว</div><div class="sx-cards">${done.map((x)=>issueCard(x,false)).join("")}</div>`:""}
      ${hos.length?`<div class="sx-hist-h">📋 ส่งกะ</div><div class="sx-cards">${hos.map(hoCard).join("")}</div>`:""}`;
  $("dmList").querySelectorAll(".sx-card[data-id]").forEach((c)=>{
    c.onclick=()=>{ const it=CAL_ISSUES.find((x)=>x.id===+c.dataset.id); if(it){ closeModal("dayModal"); openView(it,ymd); } };
  });
  $("dmList").querySelectorAll(".sx-card[data-hoid]").forEach((c)=>{
    c.onclick=()=>{ const it=CAL_HO.find((x)=>x.id===+c.dataset.hoid); if(it&&canEditSh()){ closeModal("dayModal"); openHo(it); } };
  });
  $("dmAdd").onclick=()=>{ closeModal("dayModal"); openIssue(null,{date:ymd}); };
  $("dayModal").classList.remove("hidden");
}

/* ---------- Process Owner ---------- */
let ownerDraft={};
function renderOwners(){
  ownerDraft=Object.assign({},CFG.owners||{});
  const ro=currentRole==="admin"?"":" disabled";
  $("ownGrid").innerHTML=CFG.processes.map((p)=>`
    <div class="own-row"><label>${esc(p)}</label>
      <input type="text" data-proc="${esc(p)}" value="${esc(ownerDraft[p]||"")}" placeholder="ผู้รับผิดชอบ"${ro} /></div>`).join("");
  $("ownGrid").querySelectorAll("input").forEach((inp)=>{ inp.oninput=()=>{ ownerDraft[inp.dataset.proc]=inp.value.trim(); }; });
}
async function saveOwners(){
  try{
    const r=await post("/api/shift/owners",{owners:ownerDraft});
    if(!r.ok)throw new Error(r.error||"บันทึกไม่สำเร็จ");
    CFG.owners=r.owners||ownerDraft; fillOwners(); toast("อัปเดตผู้รับผิดชอบแล้ว");
  }catch(e){ shAlert("บันทึกไม่สำเร็จ",e.message); }
}
function fillOwners(){
  const owners=[...new Set(Object.values(CFG.owners||{}).filter(Boolean))];
  $("ownerList").innerHTML=owners.map((n)=>`<option value="${esc(n)}">`).join("");
}

/* ---------- ปิดโมดัล: ถามก่อนถ้ากรอกค้างอยู่ ---------- */
function formDirty(id){
  if(id==="issueModal")return !editIssue&&($("imDetail").value.trim()||imImages.length);
  if(id==="hoModal")return !editHo&&$("hmAction").value.trim();
  return false;
}
async function closeModal(id,force){
  if(!force&&formDirty(id)){
    const ok=await shConfirm({icon:"✋",title:"ปิดใบนี้?",message:"ที่กรอกไว้ยังไม่ได้บันทึก ปิดแล้วจะหายหมด",okText:"ปิดทิ้ง",cancelText:"กรอกต่อ",danger:true});
    if(!ok)return;
  }
  $(id).classList.add("hidden");
}

/* ---------- bind ---------- */
function initUI(){
  const w=new Date(); w.setDate(w.getDate()-30);
  $("isFrom").value=toLocalYMD(w); $("isTo").value=today();
  const d=new Date(); d.setDate(d.getDate()-30);
  $("dashFrom").value=toLocalYMD(d); $("dashTo").value=today();
  $("dashFrom").onchange=renderDash; $("dashTo").onchange=renderDash;
  $("shExportBtn").onclick=()=>{
    const q=[];
    if($("dashFrom").value)q.push("from="+$("dashFrom").value);
    if($("dashTo").value)q.push("to="+$("dashTo").value);
    window.open("/api/shift/export"+(q.length?"?"+q.join("&"):""),"_blank");
  };
  ["isFrom","isTo","isShift","isProcess"].forEach((id)=>{ $(id).onchange=()=>loadIssues().catch((e)=>shAlert("โหลดไม่สำเร็จ",e.message)); });
  $("isSearch").oninput=renderIssues;
  $("isAdd").onclick=()=>openIssue(null);
  $("nowAddIssue").onclick=()=>openIssue(null);
  $("nowAddHo").onclick=()=>openHo(null);
  $("imSave").onclick=saveIssue; $("imDel").onclick=delIssue;
  $("imProcQ").oninput=()=>pickGrid($("imProcGrid"),$("imProcQ").value,imProc,onPickProc,false);
  $("hoAdd").onclick=()=>openHo(null);
  $("hmSave").onclick=saveHo; $("hmDel").onclick=delHo;
  $("ownSave").onclick=saveOwners;
  $("calPrev").onclick=()=>{calDate.setMonth(calDate.getMonth()-1);refreshView();};
  $("calNext").onclick=()=>{calDate.setMonth(calDate.getMonth()+1);refreshView();};
  $("calToday").onclick=()=>{calDate=new Date();refreshView();};
  $("calAdd").onclick=()=>openIssue(null);
  document.querySelectorAll("[data-close]").forEach((b)=>{ b.onclick=()=>closeModal(b.dataset.close); });
  document.querySelectorAll("[data-now]").forEach((b)=>{ b.onclick=()=>{ $(b.dataset.now).value=hhmm(); }; });
  document.querySelectorAll(".modal").forEach((m)=>{ m.addEventListener("click",(e)=>{ if(e.target===m)closeModal(m.id); }); });
  document.addEventListener("keydown",(e)=>{
    if(e.key!=="Escape")return;
    const m=[...document.querySelectorAll(".modal")].find((x)=>!x.classList.contains("hidden"));
    if(m)closeModal(m.id);
  });
  // นาฬิกาบนหน้ากะนี้ + เปลี่ยนกะเองตอน 07:00 / 19:00 โดยไม่ต้องรีเฟรช
  let lastShift=currentShift().shift+currentShift().date;
  setInterval(()=>{
    const c=$("nowClock"); if(c)c.textContent=hhmm();
    const cs=currentShift(), k=cs.shift+cs.date;
    if(k!==lastShift){ lastShift=k; if(curView==="now")refreshView(); }
  },30000);
}
async function boot(){
  liveSync({ page: "shift", onUpdate: refreshView });   // อัปเดตเองเมื่อคนอื่นบันทึก (30 ก.ย. 2026 — livesync.js)
  try{
    CFG=await api("/api/shift/config");
    CFG.owners=CFG.owners||{}; CFG.shiftTime=CFG.shiftTime||{};
  }catch(e){ return shAlert("โหลดการตั้งค่าไม่สำเร็จ",e.message); }
  $("isShift").innerHTML=`<option value="ALL">ทุกกะ</option>`+CFG.shifts.map((v)=>`<option value="${esc(v)}">${esc(v)}</option>`).join("");
  $("isProcess").innerHTML=`<option value="ALL">ทุกเครื่อง</option>`+CFG.processes.map((v)=>`<option value="${esc(v)}">${esc(v)}</option>`).join("");
  seg($("isStatusSeg"),["ALL",...CFG.issueStatus],"ALL",(v)=>v==="ALL"?"ทั้งหมด":`${STATUS_INFO[v]?STATUS_INFO[v].ic:""} ${esc(v)}`,
    (v)=>{ isStatus=v; loadIssues().catch((e)=>shAlert("โหลดไม่สำเร็จ",e.message)); },"so");
  fillOwners();
  initImageUpload();
  refreshView();
  // หน้านี้ไม่มี SSE — หน้า "กะนี้" ดึงใหม่เองทุก 1 นาที (เว้นตอนกรอกใบค้างอยู่ จะได้ไม่วาดทับ)
  setInterval(()=>{ if(document.visibilityState==="visible"&&curView==="now"&&document.querySelectorAll(".modal:not(.hidden)").length===0)refreshView(); },60000);
}
initTheme();
initNav();
initUI();
initLogin();
