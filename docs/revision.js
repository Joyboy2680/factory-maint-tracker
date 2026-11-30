/* ===== Revision Log — เขียนใหม่ 18 ก.ย. 2026 (คู่กับหน้า Shift) =====
 * หน้างาน: "ใน AUTOMATION ปรับเปลี่ยนให้ SHIFT CHAGING … + REVISION แต่ห้ามข้อมูลหาย"
 *
 * หน้าแรก = รายการบันทึก (การ์ด) + แถบเครื่อง (ตัวเลข = รอ Verified) + ปุ่มใหญ่ "บันทึกการแก้โปรแกรม"
 * ใบบันทึก: เลือกเครื่องด้วยปุ่ม -> ขึ้น "Revision ที่ผ่านมาของเครื่องนี้" (แตะเพื่อยกโปรแกรม/ที่เก็บไฟล์มาใช้)
 *           เลข Rev. ตั้งให้เอง (GET /api/rev/next-no) · สถานะเป็นปุ่ม · ก่อน/หลังแก้วางคู่กัน พร้อมกล้อง
 *
 * ⚠ ห้ามข้อมูลหาย — กติกาเดียวกับ shift.js: ส่งใบเดิมทั้งใบกลับไป (base = ใบเดิม) +
 *   server เติมทับช่องที่ไม่ได้ส่ง (keepOld ใน server.js) · รูป 3 ชุด (images / imagesBefore / imagesAfter)
 *   ส่งเป็นชื่อไฟล์เดิม + data: ของรูปใหม่ ตามเดิม
 * ⚠ รายชื่อเครื่องในใบ = เครื่องของพื้นที่ใน ?zone= (ไม่ส่ง = AUTOMATION) ที่ไม่ได้ซ่อน
 *   แต่ใบเก่าที่เป็นของเครื่องนอกลิสต์ต้องยังเลือกค้างได้ ไม่งั้นเปิดแก้แล้วเครื่องหาย */
const $ = (id) => document.getElementById(id);
let authToken = sessionStorage.getItem("dcm_token") || "";
let currentRole = "guest";
let user = {};
let CFG = { machines: [], status: [] };
let LOGS = [], CAL_LOGS = [];
const ZONE = (new URLSearchParams(location.search).get("zone") || "AUTOMATION").toUpperCase();
const ST_OK = "Verified ผ่านแล้ว", ST_FIXED = "แก้ไขแล้ว", ST_WAIT = "รอตรวจสอบ";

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
const TH_DAYS=["อาทิตย์","จันทร์","อังคาร","พุธ","พฤหัสบดี","ศุกร์","เสาร์"];
const TH_MONTHS=["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน","กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];
const TH_MON=["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
function fmtDate(s){ if(!s)return "—"; const d=s.split("-"); return `${+d[2]}/${+d[1]}/${(+d[0])+543}`; }
function fmtShort(s){ if(!s)return "—"; const d=s.split("-"); return `${+d[2]} ${TH_MON[+d[1]-1]} ${String((+d[0])+543).slice(2)}`; }
function mcOf(code){ return CFG.machines.find((x)=>x.code===code)||{code,name:code,color:"#94a3b8"}; }
function mcName(code){ return mcOf(code).name; }
function statusClass(s){ return s===ST_OK?"rs-ok":(s===ST_FIXED?"rs-fixed":"rs-wait"); }
const ST_INFO={ [ST_WAIT]:{ic:"🕒",sub:"แก้แล้ว รอคนตรวจ"}, [ST_FIXED]:{ic:"🔧",sub:"แก้แล้ว ยังไม่ได้ทดสอบครบ"}, [ST_OK]:{ic:"✅",sub:"ตรวจแล้ว ผ่าน"} };
function openLightbox(src){
  let img=$("lightboxImg");
  if(!img){ img=document.createElement("img"); img.id="lightboxImg"; img.alt="รูปขยาย"; $("lightbox").appendChild(img); }
  img.src=src; $("lightbox").classList.remove("hidden");
}

/* ---------- popup ---------- */
function rvConfirm({icon="❓",title="",message="",okText="ตกลง",cancelText="ยกเลิก",danger=false}={}){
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
const rvAlert=(title,message)=>rvConfirm({icon:"⚠️",title,message,okText:"ปิด",cancelText:null});
let toastT=0;
function toast(msg){
  let t=$("sxToast");
  if(!t){ t=document.createElement("div"); t.id="sxToast"; t.className="sx-toast"; document.body.appendChild(t); }
  t.textContent=msg; t.classList.add("on");
  clearTimeout(toastT); toastT=setTimeout(()=>t.classList.remove("on"),2200);
}

/* ---------- Login ---------- */
const ROLE_LABEL = { admin:"ผู้ดูแลระบบ", leader:"หัวหน้า", member:"สมาชิก", guest:"ผู้เยี่ยมชม" };
function canEditRv(){ return currentRole==="member"||currentRole==="leader"||currentRole==="admin"; }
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
  document.body.classList.toggle("role-noedit",!canEditRv());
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
    const r=await post("/api/auth/register",{username,password,name,zone:ZONE});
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
let curView="logs";
function showView(v){
  curView=v;
  document.querySelectorAll(".nav-item[data-view]").forEach((b)=>b.classList.toggle("active",b.dataset.view===v));
  document.querySelectorAll(".view").forEach((s)=>s.classList.add("hidden"));
  $("view-"+v).classList.remove("hidden");
  refreshView();
  if(window.matchMedia("(max-width: 860px)").matches)document.querySelector(".sidebar").classList.remove("expanded");
}
function refreshView(){
  const run=(p)=>Promise.resolve(p).catch((e)=>rvAlert("โหลดข้อมูลไม่สำเร็จ",e.message));
  if(curView==="logs")run(loadLogs());
  if(curView==="calendar")run(renderCal());
  if(curView==="dash")run(renderDash());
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

/* ---------- ของใช้ร่วม ---------- */
const cls=(s)=>String(s||"").toLowerCase().replace(/\s+/g,"-");
function seg(el,values,cur,label,onPick){
  el.dataset.val=cur||"";
  el.innerHTML=values.map((v)=>`<button type="button" class="sx-opt ${v==="ALL"?"":"rso-"+statusClass(v)}${v===cur?" on":""}" data-v="${esc(v)}">${label(v)}</button>`).join("");
  el.onclick=(e)=>{
    const b=e.target.closest(".sx-opt"); if(!b)return;
    el.dataset.val=b.dataset.v;
    el.querySelectorAll(".sx-opt").forEach((x)=>x.classList.toggle("on",x===b));
    if(onPick)onPick(b.dataset.v);
  };
}
/* เครื่องที่เลือกได้ = ของพื้นที่นี้ที่ไม่ได้ซ่อน (+ เครื่องของใบเก่าที่อยู่นอกลิสต์ ถ้ากำลังแก้ใบนั้น) */
function zoneMachines(extra){
  const list=CFG.machines.filter((m)=>!m.hidden&&(m.zone||"AUTOMATION")===ZONE);
  if(extra&&!list.some((m)=>m.code===extra))list.unshift(mcOf(extra));
  return list;
}
function mcPicker(el,q,cur,onPick,badge){
  const qq=String(q||"").trim().toLowerCase();
  const list=zoneMachines(cur).filter((m)=>!qq||m.name.toLowerCase().includes(qq)||m.code.toLowerCase().includes(qq)||(m.group||"").toLowerCase().includes(qq));
  let g0=null, html="";
  list.forEach((m)=>{
    if(m.group&&m.group!==g0&&!qq){ html+=`<div class="rx-grp">${esc(m.group)}</div>`; g0=m.group; }
    const n=badge?badge(m.code):0;
    html+=`<button type="button" class="sx-chip${m.code===cur?" on":""}" data-c="${esc(m.code)}">
      <i class="rx-dot" style="background:${esc(m.color||"#94a3b8")}"></i><span>${esc(m.name)}</span>${n?`<i class="sx-chip-st st-pending">${n}</i>`:""}</button>`;
  });
  el.innerHTML=html||`<div class="sx-empty">ไม่เจอเครื่องที่ค้น</div>`;
  el.onclick=(e)=>{
    const b=e.target.closest(".sx-chip"); if(!b)return;
    const again=b.classList.contains("on");
    el.querySelectorAll(".sx-chip").forEach((x)=>x.classList.toggle("on",x===b&&!again));
    onPick(again?"":b.dataset.c);
  };
}
function fillLists(all){
  const uniq=(arr)=>[...new Set(arr.filter(Boolean))];
  $("fixerList").innerHTML=uniq(all.map((x)=>x.fixedBy)).map((n)=>`<option value="${esc(n)}">`).join("");
  $("locList").innerHTML=uniq([...all.map((x)=>x.oldLoc),...all.map((x)=>x.newLoc)]).map((n)=>`<option value="${esc(n)}">`).join("");
  $("progList").innerHTML=uniq(all.map((x)=>x.program)).map((n)=>`<option value="${esc(n)}">`).join("");
}

/* ---------- รายการ (หน้าแรก) ---------- */
let fMc="", fStatus="ALL", ALL_LOGS=[];
async function loadLogs(){
  const p=[];
  if($("fFrom").value)p.push("from="+$("fFrom").value);
  if($("fTo").value)p.push("to="+$("fTo").value);
  const q=$("fSearch").value.trim(); if(q)p.push("q="+encodeURIComponent(q));
  const [inRange,all]=await Promise.all([api("/api/rev/logs"+(p.length?"?"+p.join("&"):"")),api("/api/rev/logs")]);
  LOGS=Array.isArray(inRange)?inRange:[]; ALL_LOGS=Array.isArray(all)?all:[];
  fillLists(ALL_LOGS);
  // แถบเครื่อง: ตัวเลข = รอ Verified (นับทุกช่วงเวลา — ของค้างเก่าต้องเห็น)
  const wait={}; ALL_LOGS.forEach((x)=>{ if(x.status!==ST_OK)wait[x.machine]=(wait[x.machine]||0)+1; });
  mcPicker($("mcStrip"),"",fMc,(c)=>{ fMc=c; renderLogs(); },(c)=>wait[c]||0);
  renderLogs();
}
function logCard(x){
  const m=mcOf(x.machine);
  const nImg=(x.images||[]).length+(x.imagesBefore||[]).length+(x.imagesAfter||[]).length;
  const si=ST_INFO[x.status]||{ic:""};
  return `<div class="sx-card rx-card ${statusClass(x.status)}-card" data-id="${x.id}">
    <div class="sx-card-top">
      <span class="badge ${statusClass(x.status)}">${si.ic} ${esc(x.status)}</span>
      <b class="sx-card-mc"><i class="rx-dot" style="background:${esc(m.color||"#94a3b8")}"></i>${esc(m.name)}</b>
      <span class="rx-rev">${esc(x.revNo||"—")}</span>
      <span class="sx-card-when">${fmtShort(x.date)}</span>
    </div>
    ${x.module?`<div class="sx-card-dt">🛠️ ${esc(x.module)}</div>`:""}
    ${x.issue?`<div class="rx-issue">❓ ${esc(x.issue)}</div>`:""}
    <div class="sx-card-meta">${x.program?`💻 ${esc(x.program)} · `:""}👤 ${esc(x.fixedBy||"—")}${nImg?` · 📷 ${nImg}`:""}${x.testResult?` · ผลทดสอบ: ${esc(x.testResult)}`:""}</div>
    ${x.status!==ST_OK&&canEditRv()?`<div class="sx-q"><button type="button" class="sx-qb qb-resolved rx-verify" data-id="${x.id}">✓ Verified ผ่านแล้ว</button></div>`:""}
  </div>`;
}
function renderLogs(){
  let list=LOGS.slice();
  if(fMc)list=list.filter((x)=>x.machine===fMc);
  if(fStatus!=="ALL")list=list.filter((x)=>x.status===fStatus);
  if(!list.length){
    $("logList").innerHTML=`<div class="sx-empty">${LOGS.length?"ไม่มีรายการตามที่เลือก":"ยังไม่มีบันทึก Revision ในช่วงนี้"}</div>`;
    return;
  }
  const byDate={}; list.forEach((x)=>{(byDate[x.date]=byDate[x.date]||[]).push(x);});
  $("logList").innerHTML=Object.keys(byDate).sort().reverse().map((d)=>{
    const dd=new Date(d+"T00:00:00");
    return `<div class="sx-date-h">📅 ${TH_DAYS[dd.getDay()]} ${fmtDate(d)} <span>${byDate[d].length} รายการ</span></div>
      <div class="sx-cards">${byDate[d].map(logCard).join("")}</div>`;
  }).join("");
  bindLogCards($("logList"),list);
}
function bindLogCards(root,list){
  root.querySelectorAll(".rx-card").forEach((c)=>{
    c.onclick=(e)=>{ if(e.target.closest(".sx-q"))return; const it=list.find((x)=>x.id===+c.dataset.id); if(it)openView(it); };
  });
  root.querySelectorAll(".rx-verify").forEach((b)=>{
    b.onclick=async(e)=>{ e.stopPropagation(); await verify(+b.dataset.id,b); };
  });
}
async function verify(id,btn){
  const it=[...LOGS,...ALL_LOGS,...CAL_LOGS].find((x)=>x.id===id);
  const ok=await rvConfirm({icon:"✅",title:"Verified ผ่านแล้ว?",message:`${it?mcName(it.machine)+" · "+(it.revNo||""):""}\nยืนยันว่าตรวจแล้วผ่าน`,okText:"ยืนยัน"});
  if(!ok)return false;
  if(btn)btn.disabled=true;
  try{
    const r=await api("/api/rev/verify/"+id,{method:"POST"});
    if(!r.ok)throw new Error(r.error||"ทำรายการไม่สำเร็จ");
    toast("Verified แล้ว"); refreshView(); return true;
  }catch(e){ if(btn)btn.disabled=false; rvAlert("ทำรายการไม่สำเร็จ",e.message); return false; }
}

/* ---------- ประวัติของเครื่อง (ในใบบันทึก + หน้าดูรายละเอียด) ---------- */
function histHtml(code,list,pickable){
  const name=mcName(code);
  if(!list.length)return `<div class="sx-hist-empty">ยังไม่เคยบันทึก Revision ของ ${esc(name)} — เป็นรายการแรก</div>`;
  return `<div class="sx-hist-h">🕘 Revision ที่ผ่านมาของ ${esc(name)} ${pickable?"<span>— แตะเพื่อยกโปรแกรม / ที่เก็บไฟล์มาใช้</span>":""}</div>
    <div class="sx-tls">${list.slice(0,6).map((x,i)=>`<div class="sx-tl${pickable?"":" ro"}" data-i="${i}">
      <span class="sx-tl-d">${esc(x.revNo||"—")}<br><i>${fmtShort(x.date)}</i></span>
      <span class="sx-tl-dot ${x.status===ST_OK?"st-run":x.status===ST_FIXED?"st-pending":"st-stop"}"></span>
      <span class="sx-tl-b"><span class="sx-tl-t">${esc(x.module||x.issue||"—")}</span>
        <span class="sx-tl-m">${esc(x.status)}${x.program?" · 💻 "+esc(x.program):""} · 👤 ${esc(x.fixedBy||"—")}</span></span></div>`).join("")}</div>`;
}
let rmMc="";
async function loadRmHist(code){
  const box=$("rmHist");
  if(!code){ box.classList.add("hidden"); return; }
  box.classList.remove("hidden");
  box.innerHTML=`<div class="sx-hist-empty">กำลังโหลด…</div>`;
  try{
    const all=await api("/api/rev/logs?machine="+encodeURIComponent(code));
    if(rmMc!==code)return;
    const list=(Array.isArray(all)?all:[]).filter((x)=>!editRev||x.id!==editRev.id);
    box.innerHTML=histHtml(code,list,true);
    box.querySelectorAll(".sx-tl").forEach((r)=>{
      r.onclick=()=>{
        const x=list[+r.dataset.i]; if(!x)return;
        // ยกเฉพาะของที่มักซ้ำกันระหว่างครั้ง (โปรแกรม/ที่เก็บไฟล์/ผู้แก้) — ไม่ทับช่องที่กรอกไว้แล้ว
        const fill=(id,v)=>{ if(v&&!$(id).value.trim())$(id).value=v; };
        fill("rmProgram",x.program); fill("rmOldLoc",x.oldLoc); fill("rmNewLoc",x.newLoc);
        if(x.oldLoc||x.newLoc)$("rmFilesBox").open=true;
        toast(`ยกข้อมูลจาก ${x.revNo||"ครั้งก่อน"} มาแล้ว`);
      };
    });
  }catch(e){ box.innerHTML=`<div class="sx-hist-empty">${esc(e.message)}</div>`; }
}
async function setNextRev(){
  if(editRev||!rmMc)return;
  try{
    const r=await api("/api/rev/next-no?machine="+encodeURIComponent(rmMc));
    if(r.ok&&!rmRevTouched){ $("rmRevNo").value=r.revNo; $("rmRevAuto").style.visibility="visible"; }
  }catch{}
}

/* ---------- รูป 3 ชุด ---------- */
const IMGS={ main:[], before:[], after:[] };
const IMG_BOX={ main:"rmImgPreview", before:"rmBeforePreview", after:"rmAfterPreview" };
function imgSrc(v){ return v.startsWith("data:")?v:"/rev_images/"+v; }
function renderImgs(){
  Object.keys(IMGS).forEach((k)=>{
    const box=$(IMG_BOX[k]);
    box.innerHTML=IMGS[k].map((v,i)=>`<div class="img-thumb"><img src="${imgSrc(v)}" data-full="${imgSrc(v)}" alt="รูปที่ ${i+1}"/>
      <button type="button" class="img-del" data-k="${k}" data-i="${i}" title="ลบรูป">✕</button></div>`).join("");
    box.querySelectorAll("img").forEach((img)=>{ img.onclick=()=>openLightbox(img.dataset.full); });
    box.querySelectorAll(".img-del").forEach((b)=>{ b.onclick=()=>{ IMGS[b.dataset.k].splice(+b.dataset.i,1); renderImgs(); }; });
  });
  document.querySelectorAll("#revModal .sx-photo").forEach((b)=>{ b.disabled=IMGS[b.dataset.set].length>=6; });
}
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
let imgTarget="main";
function initImages(){
  document.querySelectorAll("#revModal .sx-photo").forEach((b)=>{
    b.onclick=()=>{ imgTarget=b.dataset.set; (b.dataset.cam?$("rmCam"):$("rmFile")).click(); };
  });
  const add=async(inp)=>{
    for(const f of [...inp.files]){
      if(IMGS[imgTarget].length>=6)break;
      if(!f.type.startsWith("image/"))continue;
      IMGS[imgTarget].push(await shrink(f));
    }
    inp.value=""; renderImgs();
  };
  $("rmFile").onchange=()=>add($("rmFile"));
  $("rmCam").onchange=()=>add($("rmCam"));
}

/* ---------- ใบบันทึก ---------- */
let editRev=null, rmRevTouched=false;
function openRev(it,preset){
  preset=preset||{};
  editRev=it||null; rmRevTouched=false;
  $("rmTitle").textContent=it?`แก้ไข Revision · ${it.revNo||""}`:"🛠️ บันทึกการแก้โปรแกรม";
  rmMc=it?it.machine:(preset.machine||fMc||"");
  $("rmMcQ").value="";
  mcPicker($("rmMcGrid"),"",rmMc,onPickMc);
  $("rmRevNo").value=it?it.revNo||"":"";
  $("rmRevAuto").style.visibility="hidden";
  $("rmDate").value=it?it.date:(preset.date||today());
  seg($("rmStatusSeg"),CFG.status,it?it.status:ST_WAIT,(v)=>`<b>${(ST_INFO[v]||{}).ic||""} ${esc(v)}</b><small>${esc((ST_INFO[v]||{}).sub||"")}</small>`);
  const set=(id,v)=>{ $(id).value=v||""; };
  set("rmProgram",it&&it.program); set("rmModule",it&&it.module); set("rmIssue",it&&it.issue);
  set("rmBefore",it&&it.before); set("rmAfter",it&&it.after);
  set("rmOldFile",it&&it.oldFile); set("rmOldLoc",it&&it.oldLoc); set("rmNewFile",it&&it.newFile); set("rmNewLoc",it&&it.newLoc);
  set("rmTestResult",it&&it.testResult); set("rmRemark",it&&it.remark);
  $("rmFixedBy").value=it?it.fixedBy||"":(user.displayName||user.name||"");
  $("rmFilesBox").open=!!(it&&(it.oldFile||it.oldLoc||it.newFile||it.newLoc));
  IMGS.main=it&&Array.isArray(it.images)?it.images.slice():[];
  IMGS.before=it&&Array.isArray(it.imagesBefore)?it.imagesBefore.slice():[];
  IMGS.after=it&&Array.isArray(it.imagesAfter)?it.imagesAfter.slice():[];
  renderImgs();
  $("rmErr").textContent="";
  $("rmDel").classList.toggle("hidden",!it||!canEditRv());
  loadRmHist(rmMc); setNextRev();
  $("revModal").classList.remove("hidden");
  const body=$("revModal").querySelector(".modal-body"); if(body)body.scrollTop=0;
}
function onPickMc(c){ rmMc=c; loadRmHist(c); setNextRev(); }
async function saveRev(){
  const btn=$("rmSave");
  const v=(id)=>$(id).value.trim();
  /* base = ใบเดิมทั้งใบ — ช่องที่ฟอร์มไม่ได้แตะต้องไม่หาย */
  const body={...(editRev||{}),
    id:editRev?editRev.id:undefined,
    date:$("rmDate").value, machine:rmMc, revNo:v("rmRevNo"),
    program:v("rmProgram"), module:v("rmModule"), issue:v("rmIssue"), before:v("rmBefore"), after:v("rmAfter"),
    oldFile:v("rmOldFile"), oldLoc:v("rmOldLoc"), newFile:v("rmNewFile"), newLoc:v("rmNewLoc"),
    fixedBy:v("rmFixedBy"), testResult:v("rmTestResult"), status:$("rmStatusSeg").dataset.val||ST_WAIT, remark:v("rmRemark"),
    images:IMGS.main, imagesBefore:IMGS.before, imagesAfter:IMGS.after,
  };
  ["created_by","created_at","updated_by","updated_at"].forEach((k)=>delete body[k]);
  if(!body.machine){ $("rmErr").textContent="เลือกเครื่องก่อน (ข้อ 1)"; $("rmMcGrid").scrollIntoView({block:"center"}); return; }
  if(!body.date){ $("rmErr").textContent="เลือกวันที่ก่อน"; return; }
  if(!body.module&&!body.issue){ $("rmErr").textContent="เขียนสิ่งที่แก้ หรือสาเหตุ อย่างน้อยหนึ่งช่อง (ข้อ 3)"; $("rmModule").focus(); return; }
  const old=btn.textContent; btn.disabled=true; btn.textContent="⏳ กำลังบันทึก…";
  try{
    const r=await post("/api/rev/logs",body);
    if(!r.ok)throw new Error(r.error||"บันทึกไม่สำเร็จ");
    closeModal("revModal",true); toast(editRev?"แก้ไขแล้ว":"บันทึก Revision แล้ว"); refreshView();
  }catch(e){ $("rmErr").textContent=e.message; }
  finally{ btn.disabled=false; btn.textContent=old; }
}
async function delRev(){
  if(!editRev)return;
  const ok=await rvConfirm({icon:"🗑",title:"ลบรายการ",message:`ลบ ${editRev.revNo||"รายการนี้"} ของ ${mcName(editRev.machine)} ใช่ไหม?\nลบแล้วเอากลับไม่ได้ (รูปถูกลบด้วย)`,okText:"ลบ",danger:true});
  if(!ok)return;
  try{
    const r=await api("/api/rev/logs/"+editRev.id,{method:"DELETE"});
    if(!r.ok)throw new Error(r.error||"ลบไม่สำเร็จ");
    closeModal("revModal",true); refreshView();
  }catch(e){ $("rmErr").textContent=e.message; }
}

/* ---------- ดูรายละเอียด ---------- */
async function openView(it){
  if(!it)return;
  $("vmTitle").textContent=`${mcName(it.machine)} · ${it.revNo||"—"}`;
  const row=(label,val)=>val?`<div class="vm-row"><div class="vm-label">${label}</div><div class="vm-val">${esc(val)}</div></div>`:"";
  const imgsHtml=(arr)=>arr&&arr.length?`<div class="vm-imgs vm-imgs-inline">${arr.map((im,i)=>`<img src="/rev_images/${esc(im)}" data-full="/rev_images/${esc(im)}" alt="รูปที่ ${i+1}"/>`).join("")}</div>`:"";
  $("vmBody").innerHTML=`
    <div class="vm-head-row"><span class="vm-date">📅 ${fmtDate(it.date)}</span> <span class="badge ${statusClass(it.status)}">${esc(it.status)}</span></div>
    ${row("โปรแกรม/ระบบ",it.program)}
    ${row("ไฟล์/Module ที่แก้",it.module)}
    ${row("สาเหตุ/ปัญหา",it.issue)}
    <div class="vm-ba">
      <div class="vm-ba-col vm-before"><div class="vm-ba-t">🔴 ก่อนแก้ไข</div>${esc(it.before||"—")}${imgsHtml(it.imagesBefore)}</div>
      <div class="vm-ba-col vm-after"><div class="vm-ba-t">🟢 หลังแก้ไข</div>${esc(it.after||"—")}${imgsHtml(it.imagesAfter)}</div>
    </div>
    ${row("Backup ไฟล์เดิม",it.oldFile||it.oldLoc?`${it.oldFile||"—"}${it.oldLoc?" ("+it.oldLoc+")":""}`:"")}
    ${row("ไฟล์ใหม่",it.newFile||it.newLoc?`${it.newFile||"—"}${it.newLoc?" ("+it.newLoc+")":""}`:"")}
    ${row("ผู้แก้ไข",it.fixedBy)}
    ${row("ผลทดสอบ",it.testResult)}
    ${row("หมายเหตุ",it.remark)}
    ${it.images&&it.images.length?`<div class="vm-row"><div class="vm-label">รูปเพิ่มเติม</div>${imgsHtml(it.images)}</div>`:""}
    <div class="vm-by">บันทึกโดย ${esc(it.created_by||"—")}${it.updated_by&&it.updated_at&&it.updated_at!==it.created_at?` · แก้ล่าสุด ${esc(it.updated_by)}`:""}</div>
    <div id="vmHist" class="sx-hist"></div>`;
  $("vmBody").querySelectorAll(".vm-imgs img").forEach((img)=>{ img.onclick=()=>openLightbox(img.dataset.full); });
  const vBtn=$("vmVerify");
  vBtn.classList.toggle("hidden",it.status===ST_OK||!canEditRv());
  vBtn.onclick=async()=>{ if(await verify(it.id,vBtn))closeModal("viewModal",true); };
  $("vmEdit").classList.toggle("hidden",!canEditRv());
  $("vmEdit").onclick=()=>{ closeModal("viewModal",true); openRev(it); };
  $("viewModal").classList.remove("hidden");
  try{
    const all=await api("/api/rev/logs?machine="+encodeURIComponent(it.machine));
    $("vmHist").innerHTML=histHtml(it.machine,(Array.isArray(all)?all:[]).filter((x)=>x.id!==it.id),false);
  }catch{}
}

/* ---------- ปฏิทิน ---------- */
let calDate=new Date();
async function renderCal(){
  const y=calDate.getFullYear(), m0=calDate.getMonth();
  $("calTitle").textContent=`${TH_MONTHS[m0]} ${y+543}`;
  const first=toLocalYMD(new Date(y,m0,1)), last=toLocalYMD(new Date(y,m0+1,0));
  const mc=$("calMachine").value;
  const p=[`from=${first}`,`to=${last}`]; if(mc&&mc!=="ALL")p.push("machine="+encodeURIComponent(mc));
  const r=await api("/api/rev/logs?"+p.join("&"));
  CAL_LOGS=Array.isArray(r)?r:[];
  const byDay={}; CAL_LOGS.forEach((x)=>{(byDay[x.date]=byDay[x.date]||[]).push(x);});
  const start=new Date(y,m0,1-new Date(y,m0,1).getDay());
  const td=today();
  let html="";
  for(let i=0;i<42;i++){
    const d=new Date(start); d.setDate(start.getDate()+i);
    const ymd=toLocalYMD(d);
    const other=d.getMonth()!==m0, isSun=d.getDay()===0;
    const evs=byDay[ymd]||[], shown=evs.slice(0,3), more=evs.length-shown.length;
    html+=`<div class="cal-cell ${other?"other":""} ${ymd===td?"today":""} ${isSun?"sun":""}" data-date="${ymd}">
      <div class="cal-date">${d.getDate()}</div>
      <div class="cal-events">
        ${shown.map((e)=>`<div class="cal-ev ev-${statusClass(e.status)}" title="${esc(e.issue||e.module||"")}">${esc(mcName(e.machine))}</div>`).join("")}
        ${more>0?`<div class="cal-more">+${more} อื่นๆ</div>`:""}
      </div></div>`;
  }
  $("calGrid").innerHTML=html;
  document.querySelectorAll("#calGrid .cal-cell").forEach((c)=>{ c.onclick=()=>openDay(c.dataset.date); });
}
function openDay(ymd){
  const list=CAL_LOGS.filter((x)=>x.date===ymd);
  $("dmTitle").textContent=`📅 ${fmtDate(ymd)} — ${list.length} รายการ`;
  $("dmList").innerHTML=list.length?`<div class="sx-cards">${list.map(logCard).join("")}</div>`:`<div class="sx-empty">ไม่มีรายการของวันนี้</div>`;
  $("dmList").querySelectorAll(".rx-card").forEach((c)=>{
    c.onclick=(e)=>{ if(e.target.closest(".sx-q"))return; const it=list.find((x)=>x.id===+c.dataset.id); if(it){ closeModal("dayModal",true); openView(it); } };
  });
  $("dmList").querySelectorAll(".rx-verify").forEach((b)=>{ b.onclick=async(e)=>{ e.stopPropagation(); if(await verify(+b.dataset.id,b))closeModal("dayModal",true); }; });
  $("dmAdd").onclick=()=>{ closeModal("dayModal",true); openRev(null,{date:ymd}); };
  $("dayModal").classList.remove("hidden");
}

/* ---------- ภาพรวม ---------- */
async function renderDash(){
  const from=$("dashFrom").value, to=$("dashTo").value;
  const q=[]; if(from)q.push("from="+from); if(to)q.push("to="+to);
  const s=await api("/api/rev/summary"+(q.length?"?"+q.join("&"):""));
  const bs=s.byStatus||{};
  $("dashStats").innerHTML=`
    <div class="rv-stat"><b>${s.total||0}</b><span>แก้ไขทั้งหมด</span></div>
    <div class="rv-stat pend"><b>${s.pending||0}</b><span>ยังไม่ Verified</span></div>
    <div class="rv-stat rs-wait"><b>${bs[ST_WAIT]||0}</b><span>${ST_WAIT}</span></div>
    <div class="rv-stat rs-fixed"><b>${bs[ST_FIXED]||0}</b><span>${ST_FIXED}</span></div>
    <div class="rv-stat rs-ok"><b>${bs[ST_OK]||0}</b><span>${ST_OK}</span></div>`;
  const top=s.topMachine||[];
  const max=Math.max(1,...top.map((t)=>t.count));
  $("dashTop").innerHTML=top.length?top.map((t)=>`
    <button type="button" class="tp-row sx-tp" data-c="${esc(t.code)}"><span class="tp-name">${esc(t.name||"—")}</span>
      <div class="tp-bar"><div class="tp-fill" style="width:${t.count/max*100}%"></div></div>
      <span class="tp-num">${t.count}</span></button>`).join(""):`<div class="sx-empty">ยังไม่มีข้อมูล</div>`;
  $("dashTop").querySelectorAll(".sx-tp").forEach((b)=>{ b.onclick=()=>{ fMc=b.dataset.c; showView("logs"); }; });
}

/* ---------- ปิดโมดัล ---------- */
async function closeModal(id,force){
  if(!force&&id==="revModal"&&!editRev&&($("rmModule").value.trim()||$("rmIssue").value.trim()||IMGS.main.length+IMGS.before.length+IMGS.after.length)){
    const ok=await rvConfirm({icon:"✋",title:"ปิดใบนี้?",message:"ที่กรอกไว้ยังไม่ได้บันทึก ปิดแล้วจะหายหมด",okText:"ปิดทิ้ง",cancelText:"กรอกต่อ",danger:true});
    if(!ok)return;
  }
  $(id).classList.add("hidden");
}

/* ---------- bind ---------- */
function initUI(){
  const d=new Date(); d.setDate(d.getDate()-90);
  $("fFrom").value=toLocalYMD(d); $("fTo").value=today();
  const d2=new Date(); d2.setDate(d2.getDate()-30);
  $("dashFrom").value=toLocalYMD(d2); $("dashTo").value=today();
  $("dashFrom").onchange=()=>refreshView(); $("dashTo").onchange=()=>refreshView();
  ["fFrom","fTo"].forEach((id)=>{ $(id).onchange=()=>refreshView(); });
  let t=null;
  $("fSearch").oninput=()=>{ clearTimeout(t); t=setTimeout(()=>refreshView(),300); };
  $("calPrev").onclick=()=>{calDate.setMonth(calDate.getMonth()-1);refreshView();};
  $("calNext").onclick=()=>{calDate.setMonth(calDate.getMonth()+1);refreshView();};
  $("calToday").onclick=()=>{calDate=new Date();refreshView();};
  $("calMachine").onchange=()=>refreshView();
  $("calAdd").onclick=()=>openRev(null);
  $("addBtn").onclick=()=>openRev(null);
  $("rmSave").onclick=saveRev; $("rmDel").onclick=delRev;
  $("rmMcQ").oninput=()=>mcPicker($("rmMcGrid"),$("rmMcQ").value,rmMc,onPickMc);
  $("rmRevNo").oninput=()=>{ rmRevTouched=true; $("rmRevAuto").style.visibility="hidden"; };
  $("exportBtn").onclick=()=>{
    const q=[]; if($("fFrom").value)q.push("from="+$("fFrom").value); if($("fTo").value)q.push("to="+$("fTo").value);
    window.location.href="/api/rev/export"+(q.length?"?"+q.join("&"):"");
  };
  document.querySelectorAll("[data-close]").forEach((b)=>{ b.onclick=()=>closeModal(b.dataset.close); });
  document.querySelectorAll(".modal").forEach((m)=>{ m.addEventListener("click",(e)=>{ if(e.target===m)closeModal(m.id); }); });
  document.addEventListener("keydown",(e)=>{
    if(e.key!=="Escape")return;
    const m=[...document.querySelectorAll(".modal")].find((x)=>!x.classList.contains("hidden"));
    if(m)closeModal(m.id);
  });
  initImages();
}
async function boot(){
  liveSync({ page: "revision", onUpdate: refreshView });   // อัปเดตเองเมื่อคนอื่นบันทึก (30 ก.ย. 2026 — livesync.js)
  try{ CFG=await api("/api/rev/config"); }
  catch(e){ return rvAlert("โหลดการตั้งค่าไม่สำเร็จ",e.message); }
  $("calMachine").innerHTML=`<option value="ALL">ทุกเครื่อง</option>`+zoneMachines().map((m)=>`<option value="${esc(m.code)}">${esc(m.name)}</option>`).join("");
  seg($("fStatusSeg"),["ALL",...CFG.status],"ALL",(v)=>v==="ALL"?"ทั้งหมด":`${(ST_INFO[v]||{}).ic||""} ${esc(v)}`,(v)=>{ fStatus=v; renderLogs(); });
  refreshView();
}
initTheme();
initNav();
initUI();
initLogin();
