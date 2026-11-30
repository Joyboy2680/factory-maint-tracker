/* ===== Spare Part app logic ===== */
const $ = (id) => document.getElementById(id);
// ใช้ token เดียวกับ Daily Check (login ครั้งเดียวใช้ได้ทั้ง 2 ระบบ)
let authToken = sessionStorage.getItem("dcm_token") || "";
let currentRole = "guest";
let user = {};
/* ===== ZONE ===== *
 * อะไหล่แยกตามโซน — โซนมาจาก ?zone= ที่การ์ดหน้าแรกพาเข้ามา
 * จำไว้ใน sessionStorage ด้วย เผื่อผู้ใช้กดลิงก์ในหน้านี้แล้ว query หาย
 * ทุก request ที่ยิงไป /api/spare/* จะถูกเติม zone ให้อัตโนมัติใน api() */
const currentZone = (function(){
  const q=new URLSearchParams(location.search).get("zone");
  if(q){ sessionStorage.setItem("dcm_zone",q); return q; }
  return sessionStorage.getItem("dcm_zone") || "AUTOMATION";
})();
// เติม ?zone= ให้ URL (ใช้ทั้งใน api() และลิงก์ export ที่เปิดแท็บใหม่)
function withZone(url){
  if(url.indexOf("/api/spare")!==0) return url;
  return url + (url.indexOf("?")>=0 ? "&" : "?") + "zone=" + encodeURIComponent(currentZone);
}
async function api(url, opt) {
  opt = opt || {};
  const go = () => fetch(withZone(url), Object.assign({}, opt, { headers: Object.assign({}, opt.headers, authToken ? { "x-auth-token": authToken } : {}) }));
  let r = await go();
  // session หมดอายุ (ไม่ได้ใช้งาน 30 นาที — มือถือที่เปิดค้าง) → เข้าสู่ระบบใหม่ในกล่อง แล้วยิงซ้ำ ตะกร้า/ฟอร์มไม่หาย (30 ต.ค. 2026)
  if (r.status === 401 && authToken && url.indexOf("/api/auth/") !== 0) {
    let j = {}; try { j = await r.clone().json(); } catch {}
    if (j.relogin && await relogin()) r = await go();
  }
  try { return await r.json(); } catch { return {}; }
}
/* กล่องเข้าสู่ระบบใหม่ — ห้ามใช้ showLogin() (ซ่อนทั้งแอป ของที่กรอกค้างหาย) · หลายคำขอชนพร้อมกัน = กล่องเดียว */
let reloginP = null;
function relogin(){
  if(reloginP) return reloginP;
  reloginP = new Promise((resolve)=>{
    const box=document.createElement("div");
    box.className="sp-modal";
    box.innerHTML=`<div class="sp-card sp-relogin">
      <div class="sp-head"><span class="sp-icon">🔑</span><span class="sp-title">หมดเวลาเข้าใช้</span></div>
      <div class="sp-msg">ไม่ได้ใช้งานเกิน 30 นาที ระบบออกจากระบบให้อัตโนมัติ<br>เข้าสู่ระบบใหม่แล้วทำรายการต่อได้เลย — ของที่เลือกไว้ยังอยู่</div>
      <input class="rl-user" type="text" autocomplete="username" placeholder="ชื่อผู้ใช้" value="${escapeHtml(user.name||"")}" />
      <input class="rl-pass" type="password" autocomplete="current-password" placeholder="รหัสผ่าน" />
      <div class="rl-err"></div>
      <div class="sp-btns"><button class="sp-cancel">ไว้ทีหลัง</button><button class="sp-ok">เข้าสู่ระบบ</button></div>
    </div>`;
    document.body.appendChild(box);
    const q=(s)=>box.querySelector(s), done=(v)=>{ box.remove(); reloginP=null; resolve(v); };
    const submit=async()=>{
      const username=q(".rl-user").value.trim(), password=q(".rl-pass").value, ok=q(".sp-ok");
      if(!username||!password){ q(".rl-err").textContent="กรอกชื่อผู้ใช้และรหัสผ่าน"; return; }
      ok.disabled=true; ok.textContent="กำลังเข้าสู่ระบบ…";
      try{
        const r=await fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username,password})});
        const j=await r.json().catch(()=>({}));
        if(!j.ok){ q(".rl-err").textContent=j.error||"เข้าสู่ระบบไม่สำเร็จ"; return; }
        setSession(j.token,j.user); applyRoleUI(); renderSideProfile(); done(true);
      }catch{ q(".rl-err").textContent="ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"; }
      finally{ ok.disabled=false; ok.textContent="เข้าสู่ระบบ"; }
    };
    q(".sp-cancel").onclick=()=>done(false);
    q(".sp-ok").onclick=submit;
    q(".rl-pass").addEventListener("keydown",(e)=>{ if(e.key==="Enter")submit(); });
    (user.name?q(".rl-pass"):q(".rl-user")).focus();
  });
  return reloginP;
}
// กลับมาที่แท็บ/ปลดล็อกจอมือถือ = เช็คก่อนว่ายังเข้าใช้อยู่ไหม จะได้ไม่ไปรู้ตอนกดสั่งซื้อ
document.addEventListener("visibilitychange",async()=>{
  if(document.hidden||!authToken||currentRole==="guest"||reloginP)return;
  try{
    const r=await fetch("/api/auth/me",{headers:{"x-auth-token":authToken}});
    if(r.status===401) relogin();
  }catch{}
});
function escapeHtml(s){return (s==null?"":String(s)).replace(/[&<>"']/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function imgTag(img,cls,fallback){
  return img ? `<img class="${cls}" src="/spare_images/${escapeHtml(img)}" loading="lazy" />`
             : `<div class="${cls.replace('img','noimg').replace('-img','-noimg')}">${fallback||"📦"}</div>`;
}
function openLightbox(src){$("lightboxImg").src=src;$("lightbox").classList.remove("hidden");}

/* ===== QR Code ===== */
// วาด QR + ชื่อ/รหัสอะไหล่ ลงบน canvas -> คืน dataURL (พร้อมพิมพ์ติดสติกเกอร์)
function makeQrCard(url, item, name){
  return new Promise((resolve)=>{
    const work=$("qrWork"); work.innerHTML="";
    const holder=document.createElement("div"); work.appendChild(holder);
    new QRCode(holder,{text:url,width:420,height:420,correctLevel:QRCode.CorrectLevel.M});
    // qrcode.js วาดเป็น canvas -> รอให้วาดเสร็จ
    setTimeout(()=>{
      const src=holder.querySelector("canvas");
      if(!src){ resolve(null); return; }
      const W=480, H=580;
      const c=document.createElement("canvas"); c.width=W; c.height=H;
      const x=c.getContext("2d");
      x.fillStyle="#fff"; x.fillRect(0,0,W,H);
      // กรอบ
      x.strokeStyle="#cbd5e1"; x.lineWidth=3; x.strokeRect(10,10,W-20,H-20);
      // QR ตรงกลางบน
      x.drawImage(src,30,30,420,420);
      // เส้นคั่น
      x.strokeStyle="#e2e8f0"; x.lineWidth=2;
      x.beginPath(); x.moveTo(30,470); x.lineTo(W-30,470); x.stroke();
      // รหัสอะไหล่
      x.fillStyle="#0d9488"; x.font="bold 30px 'Segoe UI',sans-serif"; x.textAlign="center";
      x.fillText(item.slice(0,26), W/2, 508);
      // ชื่ออะไหล่ (ตัดบรรทัดถ้ายาว)
      x.fillStyle="#0f172a"; x.font="bold 26px 'Segoe UI',sans-serif";
      const words=String(name).split(" "); let line="", y=545;
      words.forEach((w)=>{
        const t=line?line+" "+w:w;
        if(x.measureText(t).width>W-70 && line){ x.fillText(line,W/2,y); line=w; y+=32; }
        else line=t;
      });
      if(line && y<=565) x.fillText(line.slice(0,40), W/2, y);
      work.innerHTML="";
      resolve(c.toDataURL("image/png"));
    },60);
  });
}
async function initQrModal(){
  const m=$("qrModal"); if(!m)return;
  // เติม URL เซิร์ฟเวอร์ (ต้องเป็น IP จริง ไม่ใช่ localhost — มือถือถึงจะเข้าได้)
  try{
    const info=await api("/api/server-info");
    const sel=$("qrBaseUrl");
    const urls=(info.urls||[]).filter((u)=>!u.includes("127.0.0.1"));
    sel.innerHTML=urls.length?urls.map((u)=>`<option value="${u}">${u}</option>`).join("")
                             :`<option value="${location.origin}">${location.origin}</option>`;
  }catch{}
  // เติม path ที่เคยตั้งไว้
  try{ const r=await api("/api/spare/qr-path"); if(r.ok)$("qrPath").value=r.path||""; }catch{}
  m.classList.remove("hidden");
  $("qrErr").textContent=""; $("qrPreview").classList.add("hidden"); $("qrProgress").classList.add("hidden");
}
async function generateQr(){
  const base=$("qrBaseUrl").value, dir=$("qrPath").value.trim(), which=$("qrWhich").value;
  const err=$("qrErr"); err.textContent="";
  if(!dir){ err.textContent="กรุณาใส่ที่อยู่โฟลเดอร์"; return; }
  if(base.includes("localhost")){ err.textContent="⚠ อย่าใช้ localhost — มือถือจะเปิดไม่ได้ ให้เลือก IP ของเครื่องเซิร์ฟเวอร์"; return; }

  // เลือกว่าจะสร้างให้ตัวไหน
  let list=PARTS.slice();
  if(which==="tab"){
    const q=($("stockSearch").value||"").toLowerCase();
    list=PARTS.filter((p)=>!p.retired&&(!q||partHit(p,q))
      &&(stockTab==="ALL"||(p.group||"BOTH")===stockTab));
  }
  if(!list.length){ err.textContent="ไม่มีอะไหล่ให้สร้าง QR"; return; }

  // บันทึก path ไว้ใช้ครั้งหน้า
  try{ await api("/api/spare/qr-path",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({path:dir})}); }catch{}

  const btn=$("qrGen"); btn.disabled=true; btn.textContent="กำลังสร้าง…";
  $("qrProgress").classList.remove("hidden");
  const fill=$("qrBarFill"), txt=$("qrProgTxt");
  const files=[];
  try{
    for(let i=0;i<list.length;i++){
      const p=list[i];
      const url=`${base}/p/${p.id}`;
      const dataUrl=await makeQrCard(url,p.item,p.name);
      if(dataUrl){
        const safe=`${String(p.id).padStart(3,"0")}_${p.item}_${p.name}`.replace(/[\\/:*?"<>|]/g,"_");
        files.push({name:safe,dataUrl});
      }
      const pct=Math.round((i+1)/list.length*100);
      fill.style.width=pct+"%"; txt.textContent=`สร้างรูป ${i+1}/${list.length} — ${p.item}`;
    }
    txt.textContent=`กำลังบันทึก ${files.length} ไฟล์ลงโฟลเดอร์…`;
    // ส่งทีละ 10 ไฟล์ (กัน request ใหญ่เกิน)
    let saved=0; const errs=[];
    for(let i=0;i<files.length;i+=10){
      const chunk=files.slice(i,i+10);
      const r=await api("/api/spare/qr-save",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({files:chunk,path:dir})});
      if(r.error){ errs.push(r.error); break; }
      saved+=r.saved||0;
      if(r.errors&&r.errors.length)errs.push(...r.errors);
      txt.textContent=`บันทึกแล้ว ${saved}/${files.length} ไฟล์`;
    }
    $("qrProgress").classList.add("hidden");
    if(errs.length&&!saved){
      await spareConfirm({icon:"❌",title:"บันทึกไม่สำเร็จ",message:errs[0],okText:"ปิด",cancelText:null});
    }else{
      // โชว์ตัวอย่าง 1 รูป
      if(files[0]){
        const pv=$("qrPreview");
        pv.classList.remove("hidden");
        pv.innerHTML=`<div class="qr-pv-label">ตัวอย่าง QR ที่สร้าง:</div><img src="${files[0].dataUrl}" />`;
      }
      await spareConfirm({icon:"✓",title:"สร้าง QR สำเร็จ",
        message:`บันทึก ${saved} ไฟล์ลงโฟลเดอร์แล้ว\n\n${dir}\n\nสแกนแล้วจะเห็นจำนวนคงเหลือล่าสุดเสมอ`,
        okText:"เยี่ยม",cancelText:null});
    }
  }catch(e){
    $("qrProgress").classList.add("hidden");
    err.textContent="เกิดข้อผิดพลาด: "+e.message;
  }finally{
    btn.disabled=false; btn.textContent="สร้าง + บันทึกลงโฟลเดอร์";
  }
}

/* ---------- popup ยืนยันแบบสวย (แทน confirm ของ browser) ---------- */
function spareConfirm({icon="❓",title="",message="",okText="ตกลง",cancelText="ยกเลิก",danger=false}={}){
  return new Promise((resolve)=>{
    const box=document.createElement("div");
    box.className="sp-modal";
    box.innerHTML=`<div class="sp-card">
      <div class="sp-head"><span class="sp-icon">${icon}</span><span class="sp-title">${escapeHtml(title)}</span></div>
      <div class="sp-msg">${escapeHtml(message).replace(/\n/g,"<br>")}</div>
      <div class="sp-btns">
        ${cancelText===null?"":`<button class="sp-cancel">${escapeHtml(cancelText)}</button>`}
        <button class="sp-ok${danger?" sp-danger":""}">${escapeHtml(okText)}</button>
      </div>
    </div>`;
    document.body.appendChild(box);
    const done=(v)=>{box.remove();resolve(v);};
    const cb=box.querySelector(".sp-cancel"); if(cb)cb.onclick=()=>done(false);
    box.querySelector(".sp-ok").onclick=()=>done(true);
    box.onclick=(e)=>{if(e.target===box)done(false);};
  });
}

/* ---------- Login / Register / Guest (ระบบเดียวกับ Daily Check) ---------- */
const ROLE_LABEL = { admin:"ผู้ดูแลระบบ", leader:"หัวหน้า", member:"สมาชิก", guest:"ผู้เยี่ยมชม" };
function canEditSpare(){ return currentRole==="member"||currentRole==="leader"||currentRole==="admin"; }
function isAdminSpare(){ return currentRole==="admin"; }
function isLeadSpare(){ return currentRole==="leader"||currentRole==="admin"; }

function showApp(){ $("loginScreen").classList.add("hidden"); $("app").classList.remove("hidden"); }
function showLogin(){ if($("loginScreen"))$("loginScreen").classList.remove("hidden"); }
function toggleRegister(show){
  if($("regBox"))$("regBox").style.display=show?"block":"none";
  if($("loginBox"))$("loginBox").style.display=show?"none":"block";
}
function setSession(token,u){
  /* บัญชีฝ่ายผลิต (dept PROD) เปิดหน้า Daily / PM / อะไหล่ไม่ได้ — หน้างานสั่ง 23 ต.ค. 2026 "ห้ามเปิดหน้า Daily/PM/อะไหล่เลย"
   * พาไปหน้าแรกฝั่ง Production ของพื้นที่นั้น (ขอ Setup / Line Stop) · token คงไว้ หน้า Setup ในแท็บเดียวกันใช้ต่อได้ */
  if(u&&u.dept==="PROD"){
    prodLeaving=true;   // enterApp() ที่ตามมาต้องไม่วาดอะไรต่อ (user ยังไม่ได้ตั้ง)
    sessionStorage.setItem("dcm_token",token);
    // สแกน QR หน้าเครื่องมา (?m=) = ไปใบขอ Setup ของเครื่องนั้นเลย (หน้า Setup ข้ามเองถ้าเครื่องนี้ไม่มีใบ Setup)
    const qm=new URLSearchParams(location.search).get("m"), z=new URLSearchParams(location.search).get("zone")||u.zone||"AUTOMATION";
    location.replace(qm?"/setup?"+new URLSearchParams({zone:z,dept:"PRODUCTION",req:qm}).toString():"/?dept=PRODUCTION&zone="+encodeURIComponent(z));
    return;
  }
  authToken=token; sessionStorage.setItem("dcm_token",token);
  user={name:u.username,displayName:u.displayName||"",emoji:u.emoji||"",status:u.status||"",sup:!!u.supervisor};
  currentRole=u.role||"guest";
}
let prodLeaving=false;   // บัญชี Production กำลังถูกพาออกจากหน้านี้ (setSession)
function enterApp(){
  if(prodLeaving)return;
  applyRoleUI();
  renderSideProfile();
  showApp();
  boot();
}
// ซ่อน/แสดงปุ่มตามสิทธิ์
function applyRoleUI(){
  document.body.classList.toggle("role-noedit",!canEditSpare());   // guest แก้ไม่ได้
  document.body.classList.toggle("role-noadmin",!isAdminSpare());  // ไม่ใช่ admin: QR / ตั้งขั้นต่ำรวม / ตั้งค่าเมล
  document.body.classList.toggle("role-nolead",!isLeadSpare());    // ไม่ใช่หัวหน้า: ลบ / ย้ายไลน์ (เพิ่ม-แก้อะไหล่สมาชิกทำได้แล้ว 5 ต.ค. 2026)
}
function renderSideProfile(){
  const nameEl=$("sideName"); if(!nameEl)return;
  const disp=(user.displayName||user.name||"—");
  nameEl.innerHTML=`${user.emoji?`<span class="side-emoji">${escapeHtml(user.emoji)}</span> `:""}${escapeHtml(disp)}`;
  const ipEl=$("sideIP");
  if(ipEl){
    ipEl.innerHTML=`<span class="role-badge role-${currentRole}">${user&&user.sup?"Supervisor":(ROLE_LABEL[currentRole]||currentRole)}</span>`;
    ipEl.style.display="";
  }
}
function initLogin(){
  // มี token เดิม -> เช็คว่ายังใช้ได้ไหม
  if(authToken){
    api("/api/auth/me").then((r)=>{
      if(r && r.user){ setSession(authToken,r.user); enterApp(); }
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
  const r=await api("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username,password})});
  if(r.ok){ setSession(r.token,r.user); enterApp(); }
  else $("loginErr").textContent=r.error||"เข้าสู่ระบบไม่สำเร็จ";
}
async function doGuest(){
  const r=await api("/api/auth/guest",{method:"POST"});
  if(r.ok){ setSession(r.token,r.user); enterApp(); }
}
async function doRegister(){
  const username=$("regName").value.trim(), password=$("regPass").value;
  if(username.length<2||password.length<3){$("regErr").textContent="ชื่อ ≥ 2 ตัว, รหัส ≥ 3 ตัว";return;}
  // สมัครจากหน้าไหน = เป็นสมาชิกของพื้นที่นั้น
  const r=await api("/api/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username,password,zone:currentZone})});
  if(r.ok){ $("regErr").style.color="#16a34a"; $("regErr").textContent=r.message||"สมัครแล้ว รออนุมัติ"; setTimeout(()=>toggleRegister(false),2000); }
  else { $("regErr").style.color="#dc2626"; $("regErr").textContent=r.error||"สมัครไม่สำเร็จ"; }
}
async function doLogout(){
  try{ await api("/api/auth/logout",{method:"POST"}); }catch{}
  authToken=""; sessionStorage.removeItem("dcm_token"); location.href="/";
}
function currentUser(){ return { name: user.displayName||user.name||"", role: currentRole }; }

/* ---------- Nav ---------- */
function initNav(){
  document.querySelectorAll(".nav-item[data-view]").forEach((btn)=>{
    btn.onclick=()=>{
      document.querySelectorAll(".nav-item").forEach((b)=>b.classList.remove("active"));
      btn.classList.add("active");
      const v=btn.dataset.view;
      document.querySelectorAll(".view").forEach((s)=>s.classList.add("hidden"));
      $("view-"+v).classList.remove("hidden");
      if(v==="stock")renderStock();
      if(v==="issue"){ renderIssueList(); fetchHistory().then(renderIssueList); }
      if(v==="order"){ renderOrderList(); renderCart(); }
      if(v==="status")loadStatus();
      if(v==="history")loadHistory();
      if(v==="repair"&&window.loadRepairs)loadRepairs();   // ส่งซ่อม / Calibration (spare_repair.js · 28 พ.ย. 2026)
      if(v==="minlead")renderMinLead();
      if(v==="mailcfg")loadMailCfg();
      if(v==="locker"){ renderLocker(); loadLocker(); }
      if(window.matchMedia("(max-width: 860px)").matches)
        document.querySelector(".sidebar").classList.remove("expanded");
    };
  });
  const mt=$("menuToggle");
  if(mt)mt.onclick=()=>{
    const sb=document.querySelector(".sidebar");
    if(window.matchMedia("(max-width: 860px)").matches) sb.classList.toggle("expanded");
    else sb.classList.toggle("collapsed");
  };
  const ov=$("navOverlay"); if(ov)ov.onclick=()=>document.querySelector(".sidebar").classList.remove("expanded");
  const nc=$("navClose"); if(nc)nc.onclick=()=>document.querySelector(".sidebar").classList.remove("expanded");
  $("logoutBtn").onclick=doLogout;
}

/* ---------- Data ---------- */
let PARTS=[];
async function loadParts(){ PARTS = await api("/api/spare/parts"); }


/* ================= ตั้งขั้นต่ำ / Lead time (แอดมิน) =================
 * ของบางชิ้นนานๆ เปลี่ยนที เกณฑ์เดียวกันหมดเลยไม่เวิร์ค — ตั้งรายชิ้นได้ที่นี่
 * แก้ในตารางแล้วกดบันทึกทีเดียว (ส่งเฉพาะแถวที่แก้) */
const MIN_DEFAULT=3;
function mlState(p){
  const min=+p.min>0?+p.min:MIN_DEFAULT;
  if(!p.qty)return "out";
  return p.qty<=min?"low":"ok";
}
function renderMinLead(){
  const box=$("mlTable"); if(!box)return;
  const q=($("mlSearch").value||"").toLowerCase();
  const f=$("mlFilter").value;
  let list=PARTS.filter((p)=>!p.retired&&(!q||partHit(p,q)));
  if(f==="NOTSET")list=list.filter((p)=>!(+p.min>0));
  else if(f==="LOW")list=list.filter((p)=>mlState(p)!=="ok");
  else if(f==="LEAD")list=list.filter((p)=>+p.lead>=14);
  $("mlCount").textContent=`${list.length} รายการ`;
  if(!list.length){ box.innerHTML=`<div class="empty-msg">ไม่พบอะไหล่</div>`; return; }
  const badge={out:'<span class="ml-tag out">หมด</span>',low:'<span class="ml-tag low">ถึงจุดสั่ง</span>',ok:''};
  box.innerHTML=`<table class="ml-table">
    <thead><tr><th>รหัส</th><th>ชื่ออะไหล่</th><th>คงเหลือ</th><th>ขั้นต่ำ</th><th>Lead time (วัน)</th><th></th></tr></thead>
    <tbody>${list.map((p)=>`<tr data-id="${p.id}">
      <td class="ml-item">${escapeHtml(p.item)}</td>
      <td>${escapeHtml(p.name)}</td>
      <td class="ml-qty ${mlState(p)!=="ok"?"low":""}">${p.qty}</td>
      <td><input type="number" class="ml-in ml-min" data-id="${p.id}" min="0" value="${+p.min||0}" placeholder="0" /></td>
      <td><input type="number" class="ml-in ml-lead" data-id="${p.id}" min="0" value="${+p.lead||0}" placeholder="0" /></td>
      <td>${badge[mlState(p)]||""}</td>
    </tr>`).join("")}</tbody></table>`;
}
async function saveMinLead(){
  const msg=$("mlMsg"), btn=$("mlSave");
  const changed=[];
  document.querySelectorAll("#mlTable tr[data-id]").forEach((tr)=>{
    const id=+tr.dataset.id, p=PARTS.find((x)=>x.id===id); if(!p)return;
    const min=+tr.querySelector(".ml-min").value||0, lead=+tr.querySelector(".ml-lead").value||0;
    if(min!==(+p.min||0)||lead!==(+p.lead||0))changed.push({p,min,lead});
  });
  if(!changed.length){ msg.textContent="ไม่มีอะไรเปลี่ยน"; msg.style.color="#64748b"; return; }
  btn.disabled=true;
  let ok=0,err="";
  for(let i=0;i<changed.length;i++){
    const c=changed[i];
    msg.textContent=`กำลังบันทึก ${i+1}/${changed.length}…`; msg.style.color="";
    const r=await api("/api/spare/parts",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({id:c.p.id,item:c.p.item,name:c.p.name,qty:c.p.qty,group:c.p.group,min:c.min,lead:c.lead})});
    if(r&&r.ok)ok++; else { err=(r&&r.error)||"ไม่สำเร็จ"; break; }
  }
  btn.disabled=false;
  if(err){ msg.textContent=`บันทึกได้ ${ok}/${changed.length} — ${err}`; msg.style.color="#dc2626"; }
  else { msg.textContent=`✓ บันทึกแล้ว ${ok} รายการ`; msg.style.color="#16a34a"; }
  await loadParts(); renderMinLead(); renderStock();
}

/* ---------- Stock view ---------- */
/* กลุ่มอะไหล่ — ชื่อ/สีของทุกกลุ่มที่ระบบรู้จัก (ใช้ทั้งแท็บ, ป้ายบนการ์ด, หัวข้อกลุ่ม, ปุ่มย้ายไลน์)
 * ส่วน "พื้นที่นี้มีกลุ่มอะไรบ้าง" มาจาก GET /api/spare/config ตอนบูต -> SPARE_CFG
 * เพราะ AUTOMATION 1/2, EOL, COMMU เป็นไลน์ของ AUTOMATION เท่านั้น
 * พื้นที่อย่าง SIS/BOSCH ไม่แบ่งไลน์ -> hasGroups=false แล้วซ่อน UI เรื่องกลุ่มทั้งหมด */
let SPARE_CFG={hasGroups:true,groups:[]};
const zoneGroupCodes=()=>SPARE_CFG.groups.map((g)=>g.code);
const GROUP_ORDER=["AUTO1","AUTO2","EOL","COMMU","BOTH"];
const GROUP_LABEL={AUTO1:"AUTO 1",AUTO2:"AUTO 2",EOL:"EOL",COMMU:"COMMU",BOTH:"ทั้ง 2 ไลน์"};
const GROUP_TITLE={AUTO1:"AUTOMATION 1",AUTO2:"AUTOMATION 2",EOL:"EOL",COMMU:"COMMU",BOTH:"ใช้ได้ทั้ง 2 ไลน์"};
/* ไลน์ที่หัวหน้าเพิ่มเอง (30 ต.ค. 2026 · g.custom จาก /api/spare/config) — ชื่อมาจาก server · สีวน 4 สี pg-x0..3
 * มีไลน์เพิ่มเองแล้ว BOTH = "ทุกไลน์" (ไม่ใช่ "ทั้ง 2 ไลน์") */
const gOf=(c)=>SPARE_CFG.groups.find((g)=>g.code===c);
const hasCustomLine=()=>SPARE_CFG.groups.some((g)=>g.custom);
const gShort=(c)=>c==="BOTH"&&hasCustomLine()?"ทุกไลน์":(GROUP_LABEL[c]||(gOf(c)||{}).label||c);
const gTitle=(c)=>(gOf(c)||{}).label||GROUP_TITLE[c]||c;
const gCls=(c)=>{ const cu=SPARE_CFG.groups.filter((g)=>g.custom), i=cu.findIndex((g)=>g.code===c); return i<0?"pg-"+c.toLowerCase():"pg-x"+(i%4); };
const gTag=(c)=>c?`<span class="pg-tag ${gCls(c)}">${escapeHtml(gShort(c))}</span>`:"";
/* ที่เก็บ (p.loc — 30 ต.ค. 2026 หน้างาน: "เพิ่มว่าอยู่ตู้ไหนด้วย จะได้ง่ายต่อการหา") — ขึ้นทุกที่ที่เห็นอะไหล่ + ค้นหาได้ */
const locTag=(p)=>p.loc?`<span class="sp-loc" title="ที่เก็บ">📍 <span data-no-i18n>${escapeHtml(p.loc)}</span></span>`:"";
// ⚠ ค่าที่คนพิมพ์ห้ามแปล (data-no-i18n) — โหมด EN เคยแปล "ตู้ 5" เป็น "Locker 5"
const partHit=(p,q)=>p.item.toLowerCase().includes(q)||p.name.toLowerCase().includes(q)||(p.loc||"").toLowerCase().includes(q);
function partCard(p){
  const min=+p.min>0?+p.min:3;
  const retired=!!p.retired;
  const low = !retired&&p.qty<=min;
  const lead=+p.lead>0?+p.lead:0;
  const g = SPARE_CFG.hasGroups ? (p.group||"BOTH") : "";   // พื้นที่ที่ไม่แบ่งไลน์ = ไม่มีป้ายกลุ่ม
  const sel = moveMode && moveSel.has(p.id);
  return `<div class="part-card${moveMode?" movable":""}${sel?" msel":""}${retired?" retired":""}" data-id="${p.id}">
    ${retired?`<div class="retired-tag">🚫 เลิกใช้แล้ว</div>`:""}
    ${moveMode?`<div class="msel-mark">${sel?"✓":""}</div>`:""}
    ${p.img?`<img class="part-img" src="/spare_images/${escapeHtml(p.img)}" loading="lazy" data-full="/spare_images/${escapeHtml(p.img)}"/>`:`<div class="part-noimg">📦</div>`}
    <div class="part-body">
      <div class="part-top">
        <span class="part-item">${escapeHtml(p.item)}</span>
        ${gTag(g)}${cabTag(p)}
      </div>
      <div class="part-name">${escapeHtml(p.name)}</div>
      ${locTag(p)}
      <span class="part-qty ${low?"low":""}">คงเหลือ ${p.qty}${+p.min>0?` <small>/ ขั้นต่ำ ${min}</small>`:""}</span>
      ${lead?`<span class="part-lead ${lead>=14?"long":""}">⏳ รอของ ${lead} วัน</span>`:""}
      <div class="part-actions">
        <button class="pa-edit" data-id="${p.id}">แก้ไข</button>
        <button class="pa-del" data-id="${p.id}">ลบ</button>
      </div>
    </div>
  </div>`;
}
let stockTab="ALL", moveMode=false, moveSel=new Set();

function renderStock(){
  const q=($("stockSearch").value||"").toLowerCase();
  let list=PARTS.filter((p)=>!q||partHit(p,q));
  // ของที่เลิกใช้แล้วซ่อนไว้ ดูได้จากแท็บ "เลิกใช้แล้ว" อย่างเดียว
  if(stockTab==="RETIRED")list=list.filter((p)=>p.retired);
  else{
    list=list.filter((p)=>!p.retired);
    if(stockTab!=="ALL")list=list.filter((p)=>(p.group||"BOTH")===stockTab);
  }
  $("stockCount").textContent=`${list.length} รายการ`;

  if(!list.length){ $("stockGrid").innerHTML=`<div class="empty-msg">ไม่พบอะไหล่</div>`; return; }

  // แท็บ "ทั้งหมด" -> จัดกลุ่มให้ดูง่าย / แท็บอื่น -> แสดงตรงๆ
  if(stockTab==="ALL" && SPARE_CFG.hasGroups){
    const order=zoneGroupCodes();
    const groups={}; order.forEach((g)=>{groups[g]=[];});
    const fallback=order.includes("BOTH")?"BOTH":order[0];
    list.forEach((p)=>{(groups[p.group]||groups[fallback]).push(p);});
    $("stockGrid").innerHTML=order.filter((g)=>groups[g].length).map((g)=>
      `<div class="sgroup-head">${escapeHtml(gTitle(g))} <span>${groups[g].length} รายการ</span></div>
       <div class="stock-grid-inner">${groups[g].map(partCard).join("")}</div>`
    ).join("");
  }else{
    $("stockGrid").innerHTML=`<div class="stock-grid-inner">${list.map(partCard).join("")}</div>`;
  }
  bindStockCards();
}
function bindStockCards(){
  const grid=$("stockGrid");
  if(moveMode){
    // โหมดย้าย: คลิกการ์ดเพื่อเลือก
    grid.querySelectorAll(".part-card").forEach((c)=>{
      c.onclick=(e)=>{
        e.preventDefault();
        const id=+c.dataset.id;
        if(moveSel.has(id))moveSel.delete(id); else moveSel.add(id);
        renderStock(); updateMoveBar();
      };
    });
    return;
  }
  grid.querySelectorAll(".part-img").forEach((img)=>{img.onclick=()=>openLightbox(img.dataset.full);});
  grid.querySelectorAll(".pa-edit").forEach((b)=>{b.onclick=()=>openPartModal(PARTS.find((x)=>x.id===+b.dataset.id));});
  grid.querySelectorAll(".pa-del").forEach((b)=>{
    b.onclick=async()=>{
      const p=PARTS.find((x)=>x.id===+b.dataset.id);
      const ok=await spareConfirm({icon:"🗑",title:"ลบอะไหล่",message:`ต้องการลบ "${p.name}" ออกจากคลังใช่ไหม?`,okText:"ลบ",cancelText:"ยกเลิก",danger:true});
      if(!ok)return;
      const r=await api("/api/spare/parts/"+p.id,{method:"DELETE"});
      if(r&&r.error){ await spareConfirm({icon:"❌",title:"ลบไม่สำเร็จ",message:r.error,okText:"ปิด",cancelText:null}); return; }
      await loadParts(); renderStock();
    };
  });
}
function updateMoveBar(){
  const bar=$("moveBar"); if(!bar)return;
  bar.classList.toggle("hidden",!moveMode);
  const c=$("moveCount"); if(c)c.textContent=`เลือกแล้ว ${moveSel.size} รายการ`;
}
function initStockTabs(){
  // ผูกที่กล่อง ไม่ใช่ทีละปุ่ม เพราะแท็บกลุ่มตรงกลางถูกสร้างทีหลัง (applySpareConfig)
  const tabBox=$("stockTabs");
  if(tabBox)tabBox.addEventListener("click",(e)=>{
    const b=e.target.closest(".stab"); if(!b||!tabBox.contains(b))return;
    tabBox.querySelectorAll(".stab").forEach((x)=>x.classList.remove("active"));
    b.classList.add("active");
    stockTab=b.dataset.g; renderStock();
  });
  const mb=$("moveModeBtn");
  if(mb)mb.onclick=()=>{
    moveMode=!moveMode; moveSel.clear();
    mb.classList.toggle("mini-ok",moveMode);
    mb.textContent=moveMode?"✕ ออกจากโหมดย้าย":"↔ ย้ายไลน์";
    renderStock(); updateMoveBar();
  };
  if($("mlSave"))$("mlSave").onclick=saveMinLead;
  if($("mlSearch"))$("mlSearch").oninput=renderMinLead;
  if($("mlFilter"))$("mlFilter").onchange=renderMinLead;
  const ex=$("spExportBtn");
  if(ex)ex.onclick=()=>window.open(withZone("/api/spare/export"),"_blank");
  const qb=$("qrBtn");
  if(qb)qb.onclick=initQrModal;
  const qg=$("qrGen");
  if(qg)qg.onclick=generateQr;
  const mc=$("moveCancel");
  if(mc)mc.onclick=()=>{ moveMode=false; moveSel.clear(); if(mb){mb.classList.remove("mini-ok");mb.textContent="↔ ย้ายไลน์";} renderStock(); updateMoveBar(); };
  // ปุ่ม "ย้ายไป" ก็สร้างทีหลังเหมือนกัน -> ผูกที่ #moveBar
  const moveBox=$("moveBar");
  if(moveBox)moveBox.addEventListener("click",async(e)=>{
    const b=e.target.closest("[data-to]"); if(!b||!moveBox.contains(b))return;
    {
      if(!moveSel.size){ await spareConfirm({icon:"📦",title:"ยังไม่ได้เลือก",message:"คลิกที่การ์ดอะไหล่เพื่อเลือกก่อน",okText:"เข้าใจแล้ว",cancelText:null}); return; }
      const to=b.dataset.to;
      const label=gTitle(to);
      const ok=await spareConfirm({icon:"↔",title:"ย้ายไลน์",message:`ย้ายอะไหล่ ${moveSel.size} รายการ ไปที่ "${label}" ใช่ไหม?`,okText:"ย้ายเลย",cancelText:"ยกเลิก"});
      if(!ok)return;
      const r=await api("/api/spare/parts/move",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({ids:[...moveSel],group:to})});
      if(r.ok){
        await spareConfirm({icon:"✓",title:"ย้ายสำเร็จ",message:`ย้ายแล้ว ${r.moved} รายการ`,okText:"เยี่ยม",cancelText:null});
        moveSel.clear(); await loadParts(); renderStock(); updateMoveBar();
      }else{
        await spareConfirm({icon:"❌",title:"ย้ายไม่สำเร็จ",message:r.error||"เกิดข้อผิดพลาด",okText:"ปิด",cancelText:null});
      }
    }
  });
}

/* ---------- Part modal (add/edit) ---------- */
let pImg=null;
function openPartModal(p){
  pImg=null;
  $("partModalTitle").textContent = p?"แก้ไขอะไหล่":"เพิ่มอะไหล่";
  $("pItem").value=p?p.item:"";
  $("pName").value=p?p.name:"";
  $("pQty").value=p?p.qty:0;
  if($("pRetired"))$("pRetired").checked=!!(p&&p.retired);
  if($("pMin"))$("pMin").value=p&&p.min?p.min:0;
  if($("pLead"))$("pLead").value=p&&p.lead?p.lead:0;
  if($("pGroup"))$("pGroup").value=(p&&p.group)?p.group:"BOTH";
  if($("pCab"))$("pCab").value=p&&p.cabinet?p.cabinet:0;
  $("pLoc").value=p&&p.loc||"";
  $("pLocList").innerHTML=[...new Set(PARTS.map((x)=>x.loc).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"th",{numeric:true}))
    .map((v)=>`<option value="${escapeHtml(v)}">`).join("");   // ที่เก็บที่มีอยู่แล้ว — สะกดให้ตรงกัน ค้นแล้วเจอครบ
  $("pErr").textContent="";
  $("pPreview").innerHTML = p&&p.img?`<img src="/spare_images/${p.img}" style="width:90px;height:90px;object-fit:cover;border-radius:8px"/>`:"";
  $("pDropText").classList.toggle("hidden", !!(p&&p.img));
  $("partModal").dataset.id = p?p.id:"";
  // 21 ต.ค. 2026: สมาชิกแก้จำนวนตรง ๆ ได้แล้ว (server จด p.qtyEdit ว่าใครแก้) — "เลิกใช้แล้ว" ยังเป็นของหัวหน้า
  if($("pRetired"))$("pRetired").disabled=!!p&&!isLeadSpare();
  const qe=p&&p.qtyEdit;
  $("pQtyNote").textContent=!p?"— จำนวนที่มีอยู่จริงตอนนี้"
    :qe?`— แก้ล่าสุดโดย ${qe.by} ${fmtDate(qe.at)} (จาก ${qe.from} เป็น ${qe.to})`:"— จำนวนที่มีอยู่จริงตอนนี้";
  const who=[p&&p.createdBy&&`เพิ่มโดย ${p.createdBy}${p.createdAt?" "+fmtDate(p.createdAt):""}`,
    p&&p.updatedBy&&`แก้ล่าสุดโดย ${p.updatedBy}${p.updatedAt?" "+fmtDate(p.updatedAt):""}`].filter(Boolean).join(" · ");
  $("pWho").textContent=who;
  $("partModal").classList.remove("hidden");
  setTimeout(()=>$(p?"pName":"pItem").focus(),60);
}
/* ย่อรูปอะไหล่ก่อนส่ง (16 พ.ย. 2026 — มองอนาคต 10 ปี) เกณฑ์เดียวกับ shrinkShot ใน shots.js: ด้านยาว 1280 px · JPEG 0.8
 * เดิมส่งรูปเต็มจากกล้อง เฉลี่ย 4.7 MB/รูป (151 รูป = 592 MB) · server ย่อซ้ำอีกชั้นใน worker (img_shrink.js) ถ้ายังใหญ่ */
async function sparShrink(dataUrl){
  try{
    const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=dataUrl;});
    const scale=Math.min(1,1280/Math.max(img.width,img.height));
    if(scale>=1&&dataUrl.length<900*1024)return dataUrl;
    const c=document.createElement("canvas");
    c.width=Math.max(1,Math.round(img.width*scale)); c.height=Math.max(1,Math.round(img.height*scale));
    c.getContext("2d").drawImage(img,0,0,c.width,c.height);
    return c.toDataURL("image/jpeg",0.8);
  }catch{ return dataUrl; }
}
/* เลือกรูป / ถ่ายรูปอะไหล่ (cam = เปิดแอปกล้องของเครื่อง — 17 พ.ย. 2026) · ทั้งสองทางย่อด้วย sparShrink ก่อนส่ง */
function pickPartImg(cam){
  const inp=document.createElement("input");inp.type="file";inp.accept="image/*";
  if(cam)inp.setAttribute("capture","environment");
  inp.onchange=()=>{const f=inp.files[0];if(!f)return;const r=new FileReader();
    r.onload=async()=>{pImg=await sparShrink(r.result);$("pDropText").classList.add("hidden");
      $("pPreview").innerHTML=`<img src="${pImg}" style="width:90px;height:90px;object-fit:cover;border-radius:8px"/>`;};
    r.readAsDataURL(f);};
  inp.click();
}
/* มือถือ/แท็บเล็ต — เหมือน camIsPhone() ใน shots.js (หน้า Spare ไม่ได้โหลด shots.js) */
const spIsPhone=()=>/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.maxTouchPoints>1&&/Macintosh/.test(navigator.userAgent));
function initPartModal(){
  $("pDrop").onclick=()=>pickPartImg(false);
  if(spIsPhone()){ $("pPicBtns").hidden=false; $("pCamBtn").onclick=()=>pickPartImg(true); $("pPickBtn").onclick=()=>pickPartImg(false); }
  $("pSave").onclick=async()=>{
    const item=$("pItem").value.trim(), name=$("pName").value.trim();
    if(!item||!name){$("pErr").textContent="กรอกรหัสและชื่ออะไหล่";return;}
    const body={item,name,qty:+$("pQty").value||0,min:+($("pMin")||{}).value||0,lead:+($("pLead")||{}).value||0,retired:!!($("pRetired")||{}).checked,group:$("pGroup")?$("pGroup").value:"BOTH"};
    const id=$("partModal").dataset.id; if(id)body.id=+id;
    body.loc=$("pLoc").value.trim();
    if(lockOn())body.cabinet=Math.max(0,Math.floor(+$("pCab").value||0));   // ระบบตู้ปิด = ไม่ส่ง = server ไม่แตะเลขตู้เดิม
    if(pImg)body.dataUrl=pImg;
    const btn=$("pSave"); btn.disabled=true; btn.textContent="กำลังบันทึก…";
    try{
      const r=await api("/api/spare/parts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      if(!r||!r.ok){$("pErr").textContent=(r&&r.error)||"บันทึกไม่สำเร็จ";return;}
      $("partModal").classList.add("hidden");
      spToast(id?`✓ แก้ ${item} แล้ว`:`✓ เพิ่ม ${item} เข้าคลังแล้ว`,"ok");
      await loadParts(); renderStock();
      const v=(document.querySelector(".nav-item.active[data-view]")||{}).dataset||{};
      if(v.view==="issue")renderIssueList(); else if(v.view==="order")renderOrderList();
    }catch{ $("pErr").textContent="ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"; }
    finally{ btn.disabled=false; btn.textContent="บันทึก"; }
  };
  $("addPartBtn").onclick=()=>openPartModal(null);
  $("stockSearch").oninput=renderStock;
}

/* ---------- รายการอะไหล่แบบแถว — ใช้ทั้งหน้าเบิกและหน้าสั่งซื้อ (5 ต.ค. 2026) ----------
 * หน้างาน: "ปรับหน้าการเบิกและอื่นๆให้ดูน่าใช้" — เดิมการ์ดรูปใหญ่ 3 คอลัมน์ + ฟอร์มอีกฝั่ง
 * บนมือถือฟอร์มไปอยู่ท้ายรายการยาว ๆ (เลือกแล้วต้องเลื่อนลงไปหาช่องจำนวน) และสีบอกใกล้หมดใช้เกณฑ์ตายตัว ≤5
 * ตอนนี้: แถวเตี้ย (รูปย่อ · รหัส · ชื่อ · คงเหลือสีตามขั้นต่ำของชิ้นนั้น) → แตะ = ใบเบิก/ใส่ตะกร้าเด้งขึ้นมา (#wdModal)
 * ⚠ สีใกล้หมดใช้ขั้นต่ำของแต่ละชิ้น (min หรือ 3) ตัวเดียวกับหน้าคลัง/เมล — ไม่ใช่ ≤5 แบบเดิม */
const pMin=(p)=>(+p.min>0?+p.min:MIN_DEFAULT);
const stOf=(p)=>p.retired?"retired":!p.qty?"out":(p.qty<=pMin(p)?"low":"ok");
const ST_TXT={ok:"คงเหลือ",low:"ใกล้หมด",out:"หมด",retired:"เลิกใช้"};
const PAGE={ issue:{g:"ALL",st:"",sort:""}, order:{g:"ALL",st:"",sort:"need"} };
let HIST=[], histLoaded=false;
const myName=()=>currentUser().name;
const sameDay=(a,b)=>a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();
let spToastT=0;
function spToast(msg,kind){
  let t=$("spToast");
  if(!t){ t=document.createElement("div"); t.id="spToast"; t.className="sp-toast"; document.body.appendChild(t); }
  t.textContent=msg; t.className="sp-toast on"+(kind?" "+kind:"");
  clearTimeout(spToastT); spToastT=setTimeout(()=>t.classList.remove("on"),3200);
}
async function fetchHistory(){
  try{ const h=await api("/api/spare/history"); HIST=Array.isArray(h)?h:[]; histLoaded=true; }catch{ HIST=HIST||[]; }
}
function usedCount(p){ return HIST.reduce((a,h)=>a+((h.partId===p.id||(h.item===p.item&&h.name===p.name))?1:0),0); }
function listFor(mode,q){
  const S=PAGE[mode]; q=(q||"").trim().toLowerCase();
  let list=PARTS.filter((p)=>!p.retired&&(!q||partHit(p,q)));
  if(S.g!=="ALL")list=list.filter((p)=>(p.group||"BOTH")===S.g);
  if(S.st)list=list.filter((p)=>stOf(p)===S.st);
  const rank={out:0,low:1,ok:2};
  if(S.sort==="asc")list.sort((a,b)=>a.qty-b.qty);
  else if(S.sort==="desc")list.sort((a,b)=>b.qty-a.qty);
  else if(S.sort==="used")list.sort((a,b)=>usedCount(b)-usedCount(a));
  else if(S.sort==="need")list.sort((a,b)=>rank[stOf(a)]-rank[stOf(b)]||a.qty-b.qty);
  else if(SPARE_CFG.hasGroups){ const o=zoneGroupCodes(); list.sort((a,b)=>o.indexOf(a.group||"BOTH")-o.indexOf(b.group||"BOTH")); }
  return list;
}
function chipsHtml(mode){
  const S=PAGE[mode], all=PARTS.filter((p)=>!p.retired);
  const n=(st)=>all.filter((p)=>stOf(p)===st).length;
  const c=(attr,val,label,on,cls)=>`<button type="button" class="sp-chip${on?" on":""}${cls?" "+cls:""}" data-${attr}="${val}">${label}</button>`;
  return c("g","ALL","ทั้งหมด",S.g==="ALL")
    +(SPARE_CFG.hasGroups?SPARE_CFG.groups.map((g)=>c("g",g.code,escapeHtml(gShort(g.code)),S.g===g.code)).join(""):"")
    +`<span class="sp-chip-sep"></span>`
    +c("st","low",`⚠ ใกล้หมด <b>${n("low")}</b>`,S.st==="low","sp-chip-low")
    +c("st","out",`✕ หมด <b>${n("out")}</b>`,S.st==="out","sp-chip-out");
}
function partRow(p,mode){
  const st=stOf(p), g=SPARE_CFG.hasGroups?(p.group||"BOTH"):"";
  // ระบบตู้ล็อกเปิดอยู่: ของหมดยังแตะได้ — เพื่อ "เติมเข้า" (ปิดอยู่ = แถวหมดกดไม่ได้เหมือนเดิม)
  const refill=mode==="issue"&&!p.qty&&lockOn();
  const off=mode==="issue"&&!p.qty&&!refill;
  const inCart=mode==="order"&&cart.find((c)=>c.id===p.id);
  return `<button type="button" class="sp-row st-${st}${inCart?" sp-in":""}" data-id="${p.id}"${off?" disabled":""}>
    ${p.img?`<img class="sp-th" src="/spare_images/${escapeHtml(p.img)}" loading="lazy" alt="" />`:`<span class="sp-th sp-th-no">📦</span>`}
    <span class="sp-m">
      <span class="sp-l1"><b class="sp-code">${escapeHtml(p.item)}</b>${gTag(g)}${cabTag(p)}</span>
      <span class="sp-name">${escapeHtml(p.name)}</span>
      ${locTag(p)}
      ${inCart?`<span class="sp-incart">🛒 ในตะกร้า ×${inCart.qty} · ${escapeHtml(inCart.priority)}</span>`:""}
    </span>
    <span class="sp-q"><b>${p.qty}</b><small>${ST_TXT[st]}</small></span>
    <span class="sp-go">${off?"หมด":refill?"เติม ›":mode==="issue"?"เบิก ›":inCart?"แก้ ›":"สั่ง ›"}</span>
  </button>`;
}
function renderPartList(mode){
  const box=$(mode+"List"), q=$(mode+"Search").value;
  $(mode+"Chips").innerHTML=chipsHtml(mode);
  const list=listFor(mode,q);
  box.innerHTML=list.map((p)=>partRow(p,mode)).join("")
    ||`<div class="empty-msg">${q?`ไม่พบ "${escapeHtml(q)}"`:"ไม่มีอะไหล่ในกลุ่มนี้"}${canEditSpare()?` — <button type="button" class="sp-link" data-add-part>＋ เพิ่มอะไหล่ใหม่</button>`:""}</div>`;
}
function renderIssueList(){
  renderPartList("issue");
  // วันนี้ฉันเบิกอะไรไปแล้ว — แตะ = เบิกตัวเดิมอีกครั้ง (งานซ้ำ ๆ ของกะ)
  const today=new Date(), me=myName();
  const mine=HIST.filter((h)=>h.by===me&&sameDay(new Date(h.at),today));
  $("issueMine").innerHTML=mine.length?`<span class="sp-mine-h">วันนี้คุณเบิก ${mine.length} ครั้ง:</span>`+mine.slice(0,8).map((h)=>{
    const p=PARTS.find((x)=>x.id===h.partId)||PARTS.find((x)=>x.item===h.item&&x.name===h.name);
    return `<button type="button" class="sp-mine-i"${p?` data-id="${p.id}"`:" disabled"} title="${escapeHtml(h.name)}">${escapeHtml(h.item)} <b>×${h.qty}</b> <small>${fmtTime(h.at)}</small></button>`;
  }).join(""):"";
}
function renderOrderList(){ renderPartList("order"); }
function fmtTime(iso){ const d=new Date(iso); return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0"); }
// สแกน/พิมพ์แล้ว Enter: รหัสตรงตัว หรือเหลือตัวเดียว = เปิดใบเลย · สแกน QR ป้ายอะไหล่ (…/p/<id>) ก็ได้
function pickFromSearch(mode){
  const inp=$(mode+"Search"), v=inp.value.trim(); if(!v)return;
  const m=v.match(/\/p\/(\d+)\s*$/);
  let p=m?PARTS.find((x)=>x.id===+m[1]):null;
  if(!p)p=PARTS.find((x)=>!x.retired&&x.item.toLowerCase()===v.toLowerCase());
  if(!p){ const l=listFor(mode,v); if(l.length===1)p=l[0]; }
  if(p){ if(m)inp.value=p.item; renderPartList(mode); if(mode==="issue")renderIssueList(); openQtySheet(p,mode); }
}
function initPartLists(){
  ["issue","order"].forEach((mode)=>{
    $(mode+"Search").oninput=()=>(mode==="issue"?renderIssueList():renderOrderList());
    $(mode+"Search").onkeydown=(e)=>{ if(e.key==="Enter"){ e.preventDefault(); pickFromSearch(mode); } };
    $(mode+"Sort").value=PAGE[mode].sort;
    $(mode+"Sort").onchange=()=>{ PAGE[mode].sort=$(mode+"Sort").value; mode==="issue"?renderIssueList():renderOrderList(); };
    $(mode+"Chips").onclick=(e)=>{
      const b=e.target.closest(".sp-chip"); if(!b)return;
      const S=PAGE[mode];
      if(b.dataset.g)S.g=b.dataset.g;
      if(b.dataset.st)S.st=S.st===b.dataset.st?"":b.dataset.st;     // แตะซ้ำ = เลิกกรอง
      mode==="issue"?renderIssueList():renderOrderList();
    };
    $(mode+"List").onclick=(e)=>{
      if(e.target.closest("[data-add-part]")){ openPartModal(null); return; }
      const r=e.target.closest(".sp-row"); if(!r||r.disabled)return;
      openQtySheet(PARTS.find((x)=>x.id===+r.dataset.id),mode);
    };
  });
  $("issueMine").onclick=(e)=>{ const b=e.target.closest(".sp-mine-i[data-id]"); if(b)openQtySheet(PARTS.find((x)=>x.id===+b.dataset.id),"issue"); };
}

/* ---------- ใบเบิก / ใส่ตะกร้า (#wdModal) ----------
 * ปุ่ม − / + กับปุ่มลัดจำนวน (ไม่ต้องเรียกคีย์บอร์ดมือถือ) · บอกทันทีว่าเหลือเท่าไรหลังเบิก และถ้าต่ำกว่าขั้นต่ำ
 * ผู้เบิกคือคนที่ล็อกอินอยู่ (server ใช้ชื่อจาก session ไม่ได้รับจากหน้าเว็บแล้ว) · "ใช้กับเครื่อง/งาน" ไม่บังคับ */
let SHEET=null;
/* dir = "out" เบิก / "in" เติม — "เติมเข้า" มีเฉพาะตอนเปิดระบบตู้ล็อก (29 ต.ค. 2026) ไม่ส่ง = เบิก (ของหมด = เติม) */
function openQtySheet(p,mode,dir){
  if(!p)return;
  if(!canEditSpare()){ spareConfirm({icon:"🔒",title:"ผู้เยี่ยมชมดูได้อย่างเดียว",message:"เข้าสู่ระบบเป็นสมาชิกก่อนถึงจะเบิก / สั่งซื้อได้",okText:"เข้าใจแล้ว",cancelText:null}); return; }
  const issue=mode==="issue", inCart=!issue&&cart.find((c)=>c.id===p.id);
  if(!issue||!lockOn())dir="out"; else if(!dir)dir=p.qty?"out":"in";
  const fill=dir==="in";
  SHEET={p,mode,dir,pri:inCart?inCart.priority:"ปกติ"};
  const st=stOf(p), min=pMin(p), lead=+p.lead||0;
  $("wdTitle").textContent=issue?(fill?"เติมอะไหล่เข้าคลัง":"เบิกอะไหล่"):(inCart?"แก้รายการในตะกร้า":"ใส่ตะกร้าสั่งซื้อ");
  $("wdDirBox").hidden=!(issue&&lockOn());
  $("wdDir").querySelectorAll("button").forEach((b)=>b.classList.toggle("on",b.dataset.d===dir));
  // เปิดตู้: เฉพาะชิ้นที่ผูกตู้ไว้ · แท็บเล็ตหน้าตู้ (KIOSK) ติ๊กให้เอง · มือถือ/คอมไม่ติ๊ก (กันตู้เด้งเปิดตอนคนอยู่ที่อื่น)
  const cabOk=issue&&lockOn()&&!!p.cabinet;
  $("wdOpenBox").hidden=!cabOk;
  $("wdOpen").checked=cabOk&&KIOSK;
  $("wdOpenTxt").textContent=cabOk?`🔓 เปิดตู้ ${p.cabinet} ให้ด้วย`:"";
  $("wdPart").innerHTML=`${p.img?`<img class="sp-wd-img" src="/spare_images/${escapeHtml(p.img)}" alt="" data-full="/spare_images/${escapeHtml(p.img)}" />`:`<span class="sp-wd-img sp-th-no">📦</span>`}
    <div class="sp-wd-info"><div class="sp-code">${escapeHtml(p.item)}</div><div class="sp-wd-name">${escapeHtml(p.name)}</div>${locTag(p)}
      <div class="sp-wd-stock st-${st}">คงเหลือ <b>${p.qty}</b> ชิ้น <small>· ขั้นต่ำ ${min}${lead?` · สั่งแล้วรอของ ${lead} วัน`:""}</small></div></div>`;
  $("wdQtyH").textContent=issue?(fill?"จำนวนที่เติม":"จำนวนที่เบิก"):"จำนวนที่สั่ง";
  const suggest=Math.max(1,min*2-p.qty);               // สั่งให้กลับไปมีราว ๆ 2 เท่าของขั้นต่ำ
  $("wdQty").value=issue?1:(inCart?inCart.qty:suggest);
  $("wdQty").max=issue&&!fill?p.qty:9999;
  const quick=fill?[1,2,5,10,20]:issue?[1,2,5,10].filter((n)=>n<p.qty):[...new Set([suggest,5,10,20,50])].sort((a,b)=>a-b);
  $("wdQuick").innerHTML=quick.map((n)=>`<button type="button" data-n="${n}">${n}${!issue&&n===suggest?" <small>แนะนำ</small>":""}</button>`).join("")
    +(issue&&!fill&&p.qty>1?`<button type="button" data-n="${p.qty}">ทั้งหมด ${p.qty}</button>`:"");
  $("wdPriBox").classList.toggle("hidden",issue);
  $("wdNoteBox").classList.toggle("hidden",!issue);
  $("wdPri").querySelectorAll("button").forEach((b)=>b.classList.toggle("on",b.dataset.p===SHEET.pri));
  $("wdNote").value="";
  $("wdNoteH").innerHTML=fill?"มาจากไหน <small>(ไม่บังคับ)</small>":"ใช้กับเครื่อง / งาน <small>(ไม่บังคับ)</small>";
  $("wdNote").placeholder=fill?"เช่น คืนของ · ซื้อเอง · ย้ายมาจากตู้อื่น":"เช่น Press-fit · เปลี่ยน Pin";
  $("wdNoteList").innerHTML=fill?"":[...new Set(HIST.map((h)=>h.note).filter(Boolean))].slice(0,30).map((n)=>`<option value="${escapeHtml(n)}">`).join("");
  $("wdBy").innerHTML=fill?`ผู้เติม <b>${escapeHtml(myName())}</b> · จำนวนในคลังเพิ่มทันที`
    :issue?`ผู้เบิก <b>${escapeHtml(myName())}</b> · บันทึกลงประวัติการเบิก`:`ใส่ตะกร้าก่อน แล้วกด <b>ยืนยันสั่งซื้อ</b> ที่รายการสั่งซื้อ`;
  $("wdErr").textContent="";
  syncSheet();
  $("wdModal").classList.remove("hidden");
  setTimeout(()=>{ const q=$("wdQty"); q.focus(); q.select(); },60);
}
function syncSheet(){
  if(!SHEET)return;
  const {p,mode}=SHEET, issue=mode==="issue";
  const q=Math.floor(+$("wdQty").value||0), min=pMin(p);
  const left=p.qty-q, after=$("wdAfter");
  const cab=!$("wdOpenBox").hidden&&$("wdOpen").checked?` · เปิดตู้ ${p.cabinet}`:"";
  if(issue&&SHEET.dir==="in"){
    after.className="sp-after"+(q<1||q>9999?" bad":"");
    after.innerHTML=q<1?"ใส่จำนวนอย่างน้อย 1":q>9999?"มากเกินไป — ครั้งละไม่เกิน 9999":`หลังเติมคลังจะมี <b>${p.qty+q}</b> ชิ้น`;
    $("wdGo").textContent=q>=1&&q<=9999?`ยืนยันเติม ${q} ชิ้น${cab}`:"ยืนยันเติม";
    $("wdGo").disabled=q<1||q>9999;
  }else if(issue){
    after.className="sp-after"+(q<1||left<0?" bad":left<=min?" warn":"");
    after.innerHTML=q<1?"ใส่จำนวนอย่างน้อย 1":left<0?`เกินที่มี — คงเหลือแค่ ${p.qty} ชิ้น`
      :`เหลือหลังเบิก <b>${left}</b> ชิ้น${left===0?" — หมดคลัง อย่าลืมสั่งเพิ่ม":left<=min?` — ต่ำกว่าขั้นต่ำ (${min}) อย่าลืมสั่งเพิ่ม`:""}`;
    $("wdGo").textContent=q>=1&&left>=0?`ยืนยันเบิก ${q} ชิ้น${cab}`:"ยืนยันเบิก";
    $("wdGo").disabled=q<1||left<0;
  }else{
    after.className="sp-after"+(q<1?" bad":"");
    after.innerHTML=q<1?"ใส่จำนวนอย่างน้อย 1":`ได้ของแล้วคลังจะมี <b>${p.qty+q}</b> ชิ้น`;
    $("wdGo").textContent=cart.find((c)=>c.id===p.id)?`แก้เป็น ${q} ชิ้น`:`ใส่ตะกร้า ${q} ชิ้น`;
    $("wdGo").disabled=q<1;
  }
}
async function sheetGo(){
  const {p,mode}=SHEET, q=Math.floor(+$("wdQty").value||0);
  if(mode==="order"){
    const c=cart.find((x)=>x.id===p.id);
    if(c){ c.qty=q; c.priority=SHEET.pri; } else cart.push({id:p.id,item:p.item,name:p.name,qty:q,priority:SHEET.pri});
    $("wdModal").classList.add("hidden");
    renderCart(); renderOrderList(); spToast(`🛒 ${p.item} ×${q} อยู่ในตะกร้าแล้ว`);
    return;
  }
  const fill=SHEET.dir==="in";
  const open=!$("wdOpenBox").hidden&&$("wdOpen").checked;
  const btn=$("wdGo"); btn.disabled=true; btn.textContent="กำลังบันทึก…";
  try{
    const r=await api(fill?"/api/spare/restock":"/api/spare/withdraw",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({id:p.id,qty:q,note:$("wdNote").value.trim(),by:myName(),open})});
    if(!r||!r.ok){ $("wdErr").textContent=(r&&r.error)||(fill?"เติมไม่สำเร็จ — ลองใหม่อีกครั้ง":"เบิกไม่สำเร็จ — ลองใหม่อีกครั้ง"); return; }
    $("wdModal").classList.add("hidden");
    if(fill)spToast(`✓ เติม ${p.item} +${q} แล้ว — คลังมี ${r.qty}`,"ok");
    else spToast(`✓ เบิก ${p.item} ×${q} แล้ว — เหลือ ${r.remain}${r.low?" ⚠ ใกล้หมด":""}`,r.low?"warn":"ok");
    $("issueSearch").value="";
    await Promise.all([loadParts(),fetchHistory()]);
    renderIssueList();
    if(r.cabinet)await watchCab(r.cabinet);
    kioskSoon(10000);                     // แท็บเล็ตหน้าตู้: ทำเสร็จแล้วออกจากระบบเองใน 10 วิ (แตะจออีก = ใช้ต่อได้)
  }catch(e){ $("wdErr").textContent="ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"; }
  finally{ btn.disabled=false; syncSheet(); }
}
function initSheet(){
  $("wdQty").oninput=syncSheet;
  $("wdQty").onkeydown=(e)=>{ if(e.key==="Enter"&&!$("wdGo").disabled){ e.preventDefault(); sheetGo(); } };
  $("wdMinus").onclick=()=>{ $("wdQty").value=Math.max(1,(+$("wdQty").value||1)-1); syncSheet(); };
  $("wdPlus").onclick=()=>{ $("wdQty").value=(+$("wdQty").value||0)+1; syncSheet(); };
  $("wdQuick").onclick=(e)=>{ const b=e.target.closest("[data-n]"); if(b){ $("wdQty").value=b.dataset.n; syncSheet(); } };
  $("wdPri").onclick=(e)=>{ const b=e.target.closest("[data-p]"); if(!b)return; SHEET.pri=b.dataset.p;
    $("wdPri").querySelectorAll("button").forEach((x)=>x.classList.toggle("on",x===b)); };
  $("wdGo").onclick=sheetGo;
  $("wdDir").onclick=(e)=>{ const b=e.target.closest("[data-d]"); if(b&&SHEET&&b.dataset.d!==SHEET.dir)openQtySheet(SHEET.p,"issue",b.dataset.d); };
  $("wdOpen").onchange=syncSheet;
  $("wdPart").onclick=(e)=>{ const i=e.target.closest("img[data-full]"); if(i)openLightbox(i.dataset.full); };
  // ปุ่มปิดของหน้าต่าง (data-close) + กดพื้นหลังปิด
  document.addEventListener("click",(e)=>{ const c=e.target.closest("[data-close]"); if(c)$(c.dataset.close).classList.add("hidden"); });
  $("wdModal").addEventListener("click",(e)=>{ if(e.target===$("wdModal"))$("wdModal").classList.add("hidden"); });
}

/* ---------- ตู้อะไหล่ล็อกไฟฟ้า (29 ต.ค. 2026 · locker.js · docs/spare-locker.md) ----------
 * หน้างาน: "เลือกว่าจะเอา Spare Part อันไหนแล้ว ... ตู้นั้นก็เปิดออก แล้วก็ลด เพิ่ม Spare part ตามจำนวนที่เลือก" → "ให้ทำเก็บไว้ก่อน"
 * ระบบปิดอยู่ (SPARE_CFG.locker.enabled=false) = ทุกอย่างข้างล่างซ่อนหมด หน้าเหมือนเดิมเป๊ะ — เปิดได้ที่เมนู 🗄️ ตู้อะไหล่ (ผู้ดูแล)
 * KIOSK = แท็บเล็ตหน้าตู้ (?kiosk=1 จำไว้ในเครื่องนั้น · ?kiosk=0 เลิก): ติ๊ก "เปิดตู้" ให้เอง + ออกจากระบบเองหลังเบิก/เติม 10 วิ
 *   และเมื่อไม่มีคนแตะ 2 นาที — แท็บเล็ตใช้ร่วมกัน คนแรกเบิกแล้วเดินไป คนต่อไปจะเบิกในชื่อคนแรก */
const KIOSK=(function(){
  try{
    const q=new URLSearchParams(location.search).get("kiosk");
    if(q==="1")localStorage.setItem("spare_kiosk","1"); else if(q==="0")localStorage.removeItem("spare_kiosk");
    return localStorage.getItem("spare_kiosk")==="1";
  }catch{ return false; }
})();
const lockOn=()=>!!(SPARE_CFG.locker&&SPARE_CFG.locker.enabled);
const cabTag=(p)=>lockOn()&&p.cabinet?`<span class="sp-cab" title="อยู่ตู้ล็อกที่ ${p.cabinet}">🗄 ${p.cabinet}</span>`:"";
function applyLockUI(){
  const L=SPARE_CFG.locker||{};
  if($("navLocker"))$("navLocker").hidden=!(lockOn()||(isAdminSpare()&&L.here));
  if($("pCabBox"))$("pCabBox").hidden=!lockOn();
  if($("pCab"))$("pCab").max=L.count||64;
}
function redrawSpareView(){
  const v=((document.querySelector(".nav-item.active[data-view]")||{}).dataset||{}).view;
  if(v==="stock")renderStock(); else if(v==="issue")renderIssueList(); else if(v==="order")renderOrderList();
}
let kioskT=0;
function kioskBye(){
  if(!KIOSK||!authToken)return;
  const go=()=>{ authToken=""; sessionStorage.removeItem("dcm_token"); location.replace("/spare?zone="+encodeURIComponent(currentZone)); };
  // มีหน้าต่างเปิดอยู่ (กำลังกรอกใบเบิก) = รอก่อน ไม่ตัดกลางคัน
  if([...document.querySelectorAll(".modal")].some((m)=>!m.classList.contains("hidden"))){ kioskSoon(30000); return; }
  api("/api/auth/logout",{method:"POST"}).then(go,go);
}
function kioskSoon(ms){ if(!KIOSK)return; clearTimeout(kioskT); kioskT=setTimeout(kioskBye,ms); }
if(KIOSK)["pointerdown","keydown"].forEach((ev)=>document.addEventListener(ev,()=>{ if(authToken&&!$("app").classList.contains("hidden"))kioskSoon(120000); },true));

/* รอดูว่าบอร์ดเปิดตู้แล้วจริงไหม (คำสั่งค้างเกิน 10 วิ server ตัดเป็นไม่สำเร็จเอง) */
async function watchCab(c){
  if(!c)return;
  if(c.error){
    await spareConfirm({icon:"🔒",title:"ตู้ไม่เปิด",message:`${c.error}\n\nจำนวนในคลังบันทึกไปแล้ว — ให้หัวหน้าเปิดตู้ให้ที่เมนู 🗄️ ตู้อะไหล่`,okText:"เข้าใจแล้ว",cancelText:null});
    return;
  }
  spToast(`🔓 กำลังเปิดตู้ ${c.n}…`);
  const t0=Date.now();
  while(Date.now()-t0<14000){
    await new Promise((r)=>setTimeout(r,700));
    let d; try{ d=await api("/api/locker"); }catch{ continue; }
    const x=((d&&d.cmds)||[]).find((k)=>k.id===c.id); if(!x)continue;
    if(x.st==="done"){ spToast(`✓ ตู้ ${c.n} เปิดแล้ว — หยิบ / เก็บของแล้วปิดประตูให้สนิท`,"ok"); return; }
    if(x.st==="fail")break;
  }
  await spareConfirm({icon:"🔒",title:`ตู้ ${c.n} ไม่เปิด`,message:"บอร์ดตู้ไม่ตอบ — จำนวนในคลังบันทึกไปแล้ว\nให้หัวหน้าเปิดตู้ให้ที่เมนู 🗄️ ตู้อะไหล่ หรือแจ้งช่างเช็คบอร์ด",okText:"เข้าใจแล้ว",cancelText:null});
}

let LK=null;
async function loadLocker(){
  let d; try{ d=await api("/api/locker"); }catch{ return; }
  if(!d||!Array.isArray(d.doors))return;
  LK=d;
  // เปิด/ปิดระบบจากเครื่องอื่น → หน้านี้ตามทันโดยไม่ต้องรีเฟรช
  const L=SPARE_CFG.locker||(SPARE_CFG.locker={});
  const en=!!d.enabled&&!!L.here;
  if(en!==lockOn()||L.count!==d.count){ L.enabled=en; L.count=d.count; applyLockUI(); redrawSpareView(); }
  if(!$("view-locker").classList.contains("hidden"))renderLocker();
}
const lkAgo=(ms)=>{ const s=Math.max(0,Math.round((Date.now()-ms)/1000)); return s<60?`${s} วิ`:s<3600?`${Math.floor(s/60)} นาที`:`${Math.floor(s/3600)} ชม.`; };
const lkTime=(ms)=>{ const d=new Date(ms); return `${d.getDate()}/${d.getMonth()+1} ${fmtTime(d.toISOString())}`; };
function renderLocker(){
  const d=LK; if(!d)return;
  $("lkAdmin").hidden=!d.isAdmin;
  if(d.isAdmin&&document.activeElement!==$("lkCount")){ $("lkEnabled").checked=!!d.enabled; $("lkCount").value=d.count; }
  const st=!d.seenAt?["none","⚪ บอร์ดตู้ยังไม่เคยติดต่อเข้ามา","ต่อไฟเลี้ยงบอร์ด แล้วลงโปรแกรม esp32/spare_locker ก่อน"]
    :d.online?["on","🟢 บอร์ดตู้ออนไลน์",[d.rssi!=null?`WiFi ${d.rssi} dBm`:"",d.fw,d.ip].filter(Boolean).join(" · ")]
    :["bad","🔴 บอร์ดตู้ไม่ได้ติดต่อ",`ล่าสุด ${lkTime(d.seenAt)} — เช็คไฟเลี้ยงบอร์ด / WiFi · ตอนนี้เบิกแบบเปิดตู้ไม่ได้`];
  $("lkBoard").className="lk-board lk-"+st[0];
  $("lkBoard").innerHTML=`<b>${st[1]}</b><span>${escapeHtml(st[2])}</span>`
    +(!d.enabled?`<span class="lk-warn">ระบบตู้ล็อกปิดอยู่ — หน้าเบิกยังทำงานแบบเดิม ตู้ไม่เปิดตามการเบิก</span>`:"")
    +(d.err?`<span class="lk-warn">⚠ บอร์ดแจ้ง: ${escapeHtml(d.err)}</span>`:"")
    +(d.boardCount&&d.boardCount!==d.count?`<span class="lk-warn">⚠ โปรแกรมบอร์ดตั้งไว้ ${d.boardCount} ตู้ แต่เว็บตั้ง ${d.count} ตู้</span>`:"");
  const parts={};
  PARTS.forEach((p)=>{ if(p.cabinet&&!p.retired)(parts[p.cabinet]=parts[p.cabinet]||[]).push(p); });
  const busy=new Set((d.cmds||[]).filter((c)=>c.st==="wait"||c.st==="sent").map((c)=>c.n));
  $("lkGrid").innerHTML=d.doors.map((x)=>{
    const ps=parts[x.n]||[];
    const cls=x.forced?"forced":x.long?"long":x.door;
    const txt=x.forced?"⚠ เปิดโดยไม่ได้สั่งจากเว็บ":x.door==="open"?`เปิดอยู่ ${x.since?lkAgo(x.since):""}`:x.door==="closed"?"ปิด · ล็อก":"ไม่รู้สถานะประตู";
    return `<div class="lk-cab lk-${cls}">
      <div class="lk-top"><span class="lk-n">${x.n}</span><span class="lk-door">${txt}</span></div>
      <div class="lk-parts">${ps.length?ps.slice(0,3).map((p)=>`<span title="${escapeHtml(p.name)}">${escapeHtml(p.item)} <b>${p.qty}</b></span>`).join("")
        +(ps.length>3?`<span class="lk-more">+${ps.length-3}</span>`:""):`<span class="lk-empty">ยังไม่ได้ผูกอะไหล่</span>`}</div>
      ${d.canOpen&&d.enabled?`<button type="button" class="lk-btn" data-n="${x.n}"${busy.has(x.n)||!d.online?" disabled":""}>${busy.has(x.n)?"⏳ กำลังเปิด":"🔓 เปิดตู้"}</button>`:""}
    </div>`;
  }).join("");
  $("lkLog").innerHTML=(d.cmds||[]).length?d.cmds.map((c)=>`<div class="lk-li lk-li-${c.st}">
      <span class="lk-li-t">${lkTime(c.at)}</span><b>ตู้ ${c.n}</b><span class="lk-li-w">${escapeHtml(c.why)}</span>
      <span class="lk-li-by">${escapeHtml(c.by)}</span><span class="lk-li-st">${c.st==="done"?"✓":c.st==="fail"?"✕":"⏳"} ${escapeHtml(c.label)}${c.err?` — ${escapeHtml(c.err)}`:""}</span>
    </div>`).join(""):`<div class="empty-msg">ยังไม่มีการเปิดตู้</div>`;
}
async function lkOpen(n){
  const ok=await spareConfirm({icon:"🔓",title:`เปิดตู้ ${n}`,message:"เปิดตู้โดยไม่หัก / ไม่เพิ่มสต็อก\nใช้ตอนจัดของ ตรวจนับ หรือเก็บของที่บันทึกไปแล้ว — ระบบจดชื่อคุณไว้",okText:`เปิดตู้ ${n}`,cancelText:"ยกเลิก"});
  if(!ok)return;
  let r;
  try{ r=await api("/api/locker/open",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({n})}); }
  catch{ r={error:"ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"}; }
  if(!r||!r.ok){ await spareConfirm({icon:"❌",title:"เปิดตู้ไม่ได้",message:(r&&r.error)||"เกิดข้อผิดพลาด",okText:"ปิด",cancelText:null}); return; }
  loadLocker(); watchCab(r);
}
function initLocker(){
  $("lkGrid").onclick=(e)=>{ const b=e.target.closest(".lk-btn[data-n]"); if(b&&!b.disabled)lkOpen(+b.dataset.n); };
  $("lkSave").onclick=async()=>{
    const btn=$("lkSave"), msg=$("lkMsg");
    btn.disabled=true; btn.textContent="กำลังบันทึก…"; msg.textContent="";
    try{
      const r=await api("/api/locker/config",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({enabled:$("lkEnabled").checked,count:+$("lkCount").value||0})});
      if(!r||!r.ok){ msg.style.color="var(--bad,#dc2626)"; msg.textContent=(r&&r.error)||"บันทึกไม่สำเร็จ"; return; }
      msg.style.color="var(--ok,#16a34a)"; msg.textContent=r.enabled?"✓ เปิดระบบแล้ว":"✓ ปิดระบบแล้ว";
      $("lkCount").blur(); await loadLocker();
    }catch{ msg.style.color="var(--bad,#dc2626)"; msg.textContent="ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"; }
    finally{ btn.disabled=false; btn.textContent="บันทึก"; }
  };
  // ระยะเวลา "เปิดอยู่ N วิ" ต้องเดินเอง — SSE มาแค่ตอนประตูเปลี่ยน
  setInterval(()=>{ if(!document.hidden&&!$("view-locker").classList.contains("hidden"))loadLocker(); },5000);
}

/* ---------- ตะกร้าสั่งซื้อ ---------- */
let cart=[];
/* ส่งเข้าไลน์ (30 ต.ค. 2026): "PART" = ตามไลน์ของอะไหล่แต่ละชิ้น · หรือรหัสไลน์ของพื้นที่ (ปุ่มวาดจากแท็บไลน์ใน applySpareConfig)
 * เดิมตายตัว Automation 1 / 2 / ทั้งคู่ ทุกพื้นที่ — EOL / COMMU / ไลน์ที่เพิ่มเองเลือกไม่ได้ */
const orderLineSel=()=>{ const r=document.querySelector('input[name="oline"]:checked'); return r?r.value:"PART"; };
function cartLine(c){
  if(!SPARE_CFG.hasGroups)return "";
  const l=orderLineSel(); if(l!=="PART")return l;
  const p=PARTS.find((x)=>x.id===c.id); return (p&&p.group)||"BOTH";
}
function renderOrderLines(){
  const ol=$("orderLineOpts"), row=$("orderLineRow"); if(!ol)return;
  const has=SPARE_CFG.hasGroups, cur=orderLineSel();
  // BOTH ใช้ชื่อเต็ม "ใช้ได้ทุกไลน์" — ตัวกรองสถานะมี "ทุกไลน์" (= ไม่กรอง) อยู่แล้ว ชื่อสั้นซ้ำกันจนแยกไม่ออก
  const nm=(c)=>c==="BOTH"?gTitle(c):gShort(c);
  row.hidden=!has;
  ol.innerHTML=!has?"":[["PART","ตามไลน์ของอะไหล่"],...SPARE_CFG.groups.map((g)=>[g.code,nm(g.code)])]
    .map(([v,t])=>`<label><input type="radio" name="oline" value="${escapeHtml(v)}"${v===cur?" checked":""} /> ${escapeHtml(t)}</label>`).join("");
  if(has&&!ol.querySelector("input:checked")) ol.querySelector("input").checked=true;   // ไลน์ที่เลือกไว้ถูกลบ = กลับไปตามไลน์ของอะไหล่
  const sl=$("statusLine");
  if(sl){
    const v=sl.value;
    sl.innerHTML=`<option value="">ทุกไลน์</option>`+(has?SPARE_CFG.groups.map((g)=>`<option value="${escapeHtml(g.code)}">${escapeHtml(nm(g.code))}</option>`).join(""):"");
    sl.value=zoneGroupCodes().includes(v)?v:""; sl.hidden=!has;
  }
}
function renderCart(){
  $("cartN").textContent=cart.length; $("cartN").classList.toggle("on",!!cart.length);
  if(!cart.length){$("cartList").innerHTML=`<div class="cart-empty">ยังไม่มีรายการ — แตะอะไหล่เพื่อใส่ตะกร้า</div>`;$("orderSubmit").disabled=true;$("orderSubmit").textContent="ยืนยันสั่งซื้อ";return;}
  $("orderSubmit").disabled=false; $("orderSubmit").textContent=`ยืนยันสั่งซื้อ ${cart.length} รายการ`;
  $("cartList").innerHTML=cart.map((c,i)=>`
    <div class="cart-row" data-i="${i}">
      <div class="cr-name"><span class="cr-item">${escapeHtml(c.item)}</span> ${escapeHtml(c.name)} ${gTag(cartLine(c))}</div>
      <span class="cr-qty">×${c.qty}</span>
      <span class="cr-pri ${c.priority}">${c.priority}</span>
      <button class="cr-del" data-i="${i}" title="เอาออกจากตะกร้า">✕</button>
    </div>`).join("");
}
function initOrder(){
  $("orderLineOpts").onchange=renderCart;   // ป้ายไลน์ในตะกร้าตามที่เลือก
  $("cartList").onclick=(e)=>{
    const d=e.target.closest(".cr-del");
    if(d){ cart.splice(+d.dataset.i,1); renderCart(); renderOrderList(); return; }
    const r=e.target.closest(".cart-row"); if(!r)return;
    const c=cart[+r.dataset.i]; openQtySheet(PARTS.find((x)=>x.id===c.id),"order");   // แตะแถว = แก้จำนวน/ความเร่งด่วน
  };
  $("orderSubmit").onclick=async()=>{
    if(!cart.length)return;
    const line=orderLineSel(), has=SPARE_CFG.hasGroups;
    const ok=await spareConfirm({icon:"🛒",title:`ยืนยันสั่งซื้อ ${cart.length} รายการ`,
      message:cart.map((c)=>`• ${c.item} ${c.name} ×${c.qty} (${c.priority})${has?" → "+gShort(cartLine(c)):""}`).join("\n")
        +`\n\nระบบส่งเมลแจ้งสั่งซื้อให้อัตโนมัติ (ถ้าตั้งค่าไว้)`,
      okText:"สั่งซื้อเลย",cancelText:"กลับไปแก้"});
    if(!ok)return;
    const btn=$("orderSubmit"), msg=$("orderMsg"); btn.disabled=true; btn.textContent="กำลังสั่งซื้อ…";
    try{
      const r=await api("/api/spare/order",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({items:cart,line,by:myName()})});
      if(!r||r.error){msg.style.color="#dc2626";msg.textContent=(r&&r.error)||"สั่งซื้อไม่สำเร็จ";return;}
      msg.style.color="#16a34a";
      let m=`✓ สั่งซื้อสำเร็จ ${r.count} รายการ — ดูที่ สถานะการสั่งซื้อ`;
      if(r.mail) m+=r.mail.ok?` · 📧 ส่งเมลแล้ว`:` · ⚠ เมลไม่ได้ส่ง (${r.mail.error||"ยังไม่ตั้งค่า"})`;
      msg.textContent=m;
      // มือถือ: ข้อความใต้ปุ่มอาจอยู่นอกจอ — เมลไม่ไปต้องเห็นใน toast ด้วย ไม่ใช่ขึ้น "✓" อย่างเดียว
      spToast(r.mail&&!r.mail.ok?"✓ สั่งซื้อแล้ว · ⚠ เมลไม่ได้ส่ง":"✓ สั่งซื้อแล้ว"+(r.mail&&r.mail.ok?" · 📧 ส่งเมลแล้ว":""),r.mail&&!r.mail.ok?"warn":"ok");
      cart=[];
    }catch{ msg.style.color="#dc2626"; msg.textContent="ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"; }
    finally{ renderCart(); renderOrderList(); }
  };
}

/* ---------- Status ---------- */
async function loadStatus(){
  const line=$("statusLine").value, status=$("statusFilter").value;
  let url="/api/spare/orders?";
  if(line)url+="line="+encodeURIComponent(line)+"&";
  if(status)url+="status="+encodeURIComponent(status);
  const res=await api(url), orders=Array.isArray(res)?res:[];
  $("statusList").innerHTML = orders.length ? orders.map((o)=>`
    <div class="st-card">
      ${o.img?`<img src="/spare_images/${escapeHtml(o.img)}"/>`:`<div class="st-noimg">📦</div>`}
      <div class="st-info">
        <div class="st-item">${escapeHtml(o.item)}</div>
        <div class="st-name">${escapeHtml(o.name)} <span style="color:#64748b">×${o.qty}</span></div>
        <div class="st-meta">${escapeHtml(o.priority||"ปกติ")} · ขอเมื่อ ${fmtDate(o.at)} · โดย ${escapeHtml(o.by||"-")}</div>
      </div>
      ${o.lineLabel||o.line?`<span class="st-line">${escapeHtml(o.lineLabel||o.line)}</span>`:""}
      <span class="st-badge ${o.status}">${o.status}</span>
      <div class="st-acts">
        ${o.status!=="ได้รับแล้ว"?`<button class="ok" data-id="${o.id}" data-s="ได้รับแล้ว">รับเข้า</button>`:""}
        ${o.status!=="ยกเลิก"?`<button class="cancel" data-id="${o.id}" data-s="ยกเลิก">ยกเลิก</button>`:""}
        ${o.status!=="กำลังรอ"?`<button data-id="${o.id}" data-s="กำลังรอ">คืนสถานะรอ</button>`:""}
      </div>
    </div>`).join("") : `<div class="empty-msg">ไม่มีรายการสั่งซื้อ</div>`;
  $("statusList").querySelectorAll(".st-acts button").forEach((b)=>{
    b.onclick=async()=>{
      // ตู้ล็อก (29 ต.ค. 2026): อะไหล่ของใบนี้ผูกตู้ไว้ = รับเข้าแล้วเปิดตู้ให้เก็บของด้วย
      const o=orders.find((x)=>x.id===+b.dataset.id)||{};
      const p=PARTS.find((x)=>x.item===o.item&&x.name===o.name);
      const cab=b.dataset.s==="ได้รับแล้ว"&&lockOn()&&p&&p.cabinet?p.cabinet:0;
      if(b.dataset.s==="ได้รับแล้ว"){
        const ok=await spareConfirm({icon:"📥",title:"รับของเข้าคลัง",message:"ยืนยันรับของเข้าคลัง?\n\nระบบจะบวกจำนวนเข้าสต็อกให้อัตโนมัติ"+(cab?`\nแล้วเปิดตู้ ${cab} ให้เก็บของ`:""),okText:cab?`รับเข้า + เปิดตู้ ${cab}`:"รับเข้าคลัง",cancelText:"ยกเลิก"});
        if(!ok)return;
      }
      b.disabled=true;
      const r=await api("/api/spare/order-status",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:+b.dataset.id,status:b.dataset.s,open:!!cab})});
      b.disabled=false;
      if(r&&r.error){   // เช่น ผู้เยี่ยมชมกดเข้ามา -> บอกไปเลย ไม่ใช่กดแล้วเงียบ
        await spareConfirm({icon:"🔒",title:"ทำรายการไม่ได้",message:r.error,okText:"เข้าใจแล้ว",cancelText:null});
        return;
      }
      await loadParts();loadStatus();
      if(r&&r.cabinet)watchCab(r.cabinet);
    };
  });
}
function initStatus(){ $("statusLine").onchange=loadStatus; $("statusFilter").onchange=loadStatus; }

/* ---------- ตั้งค่าเมลสั่งซื้อ (admin) ---------- */
let mailCfgLoaded=false;
async function loadMailCfg(){
  const c=await api("/api/spare/mail-config");
  if(c.error){$("mcMsg").style.color="#dc2626";$("mcMsg").textContent=c.error;return;}
  $("mcTo").value=c.to||""; $("mcCc").value=c.cc||"";
  $("mcSubject").value=c.subject||""; $("mcGreeting").value=c.greeting||"";
  $("mcIntro").value=c.intro||""; $("mcFooter").value=c.footer||"";
  $("mcAttachImages").checked=!!c.attachImages;
  mailCfgLoaded=true;
  renderMailPreview();
}
function renderMailPreview(){
  // ตัวอย่างใช้อะไหล่สต็อกน้อยสุด 2 รายการ
  const sample=PARTS.slice().sort((a,b)=>(a.qty||0)-(b.qty||0)).slice(0,2);
  const rows=sample.map((p,i)=>`
    <tr>
      <td>${i+1}</td><td style="font-weight:700">${escapeHtml(p.item)}</td>
      <td>${escapeHtml(p.name)}</td>
      <td style="color:#dc2626;font-weight:700;text-align:center">${p.qty}</td>
      <td style="text-align:center">1</td>
      <td style="text-align:center">${$("mcAttachImages").checked&&p.img?`<img src="/spare_images/${escapeHtml(p.img)}" style="width:44px;height:44px;object-fit:cover;border-radius:5px"/>`:"-"}</td>
    </tr>`).join("");
  $("mailPreview").innerHTML=`
    <div class="mp-line"><b>ถึง:</b> ${escapeHtml($("mcTo").value||"(ยังไม่ได้ตั้ง)")}</div>
    <div class="mp-line"><b>หัวข้อ:</b> ${escapeHtml($("mcSubject").value)}</div>
    <hr>
    <p>${escapeHtml($("mcGreeting").value)}</p>
    <p>${escapeHtml($("mcIntro").value)}</p>
    <table class="mp-table">
      <thead><tr><th>#</th><th>รหัส</th><th>ชื่อ</th><th>เหลือ</th><th>สั่ง</th><th>รูป</th></tr></thead>
      <tbody>${rows||`<tr><td colspan="6" style="text-align:center;color:#94a3b8">ไม่มีอะไหล่ตัวอย่าง</td></tr>`}</tbody>
    </table>
    <p>${escapeHtml($("mcFooter").value)}</p>`;
}
function initMailCfg(){
  ["mcTo","mcCc","mcSubject","mcGreeting","mcIntro","mcFooter"].forEach((id)=>{
    const el=$(id); if(el)el.oninput=renderMailPreview;
  });
  const chk=$("mcAttachImages"); if(chk)chk.onchange=renderMailPreview;
  const save=$("mcSave");
  if(save)save.onclick=async()=>{
    const msg=$("mcMsg");
    if(!$("mcTo").value.trim()){msg.style.color="#dc2626";msg.textContent="กรุณาใส่อีเมลผู้รับ";return;}
    const r=await api("/api/spare/mail-config",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({to:$("mcTo").value.trim(),cc:$("mcCc").value.trim(),
        subject:$("mcSubject").value,greeting:$("mcGreeting").value,intro:$("mcIntro").value,
        footer:$("mcFooter").value,attachImages:$("mcAttachImages").checked})});
    if(r.error){msg.style.color="#dc2626";msg.textContent=r.error;return;}
    msg.style.color="#16a34a";msg.textContent="✓ บันทึกการตั้งค่าแล้ว";
  };
  const test=$("mcTest");
  if(test)test.onclick=async()=>{
    const msg=$("mcMsg");
    msg.style.color="#64748b";msg.textContent="กำลังส่งเมลทดสอบ...";
    const r=await api("/api/spare/mail-test",{method:"POST"});
    if(r.ok){msg.style.color="#16a34a";msg.textContent=`✓ ส่งเมลทดสอบสำเร็จ (${r.count} รายการ) เช็คกล่องเมลผู้รับ`;}
    else{msg.style.color="#dc2626";msg.textContent="⚠ ส่งไม่สำเร็จ: "+(r.error||"ไม่ทราบสาเหตุ");}
  };
}

/* ---------- History (5 ต.ค. 2026: ค้นหา · ช่วงวัน · ของฉัน · จัดกลุ่มตามวัน · ใช้กับเครื่องไหน) ---------- */
const TH_DAY=["อาทิตย์","จันทร์","อังคาร","พุธ","พฤหัสบดี","ศุกร์","เสาร์"];
const TH_MON_S=["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
async function loadHistory(){ await fetchHistory(); renderHistory(); }
function renderHistory(){
  const q=($("hiSearch").value||"").trim().toLowerCase(), days=+$("hiRange").value, mine=$("hiMine").checked, me=myName();
  const from=days?Date.now()-days*86400000:0;
  const list=HIST.filter((h)=>(!from||new Date(h.at).getTime()>=from)&&(!mine||h.by===me)
    &&(!q||[h.item,h.name,h.by,h.note].join(" ").toLowerCase().includes(q)));
  const pcs=list.reduce((a,h)=>a+(+h.qty||0),0);
  const cnt={}; list.forEach((h)=>{ const k=h.item+" "+h.name; cnt[k]=(cnt[k]||0)+(+h.qty||0); });
  const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1])[0];
  $("hiSum").innerHTML=`<div class="sp-kpi"><b>${list.length}</b><span>ครั้งที่เบิก</span></div>
    <div class="sp-kpi"><b>${pcs}</b><span>ชิ้นรวม</span></div>
    ${top?`<div class="sp-kpi sp-kpi-wide"><b>${escapeHtml(top[0])}</b><span>เบิกมากสุด ${top[1]} ชิ้น</span></div>`:""}`;
  if(!list.length){ $("historyList").innerHTML=`<div class="empty-msg">${HIST.length?"ไม่พบประวัติตามที่กรอง":"ยังไม่มีประวัติการเบิก"}</div>`; return; }
  let html="", last="";
  list.forEach((x)=>{
    const d=new Date(x.at), key=d.toDateString();
    if(key!==last){ last=key;
      const n=list.filter((y)=>new Date(y.at).toDateString()===key).length;
      html+=`<div class="hi-day">${sameDay(d,new Date())?"วันนี้ · ":""}วัน${TH_DAY[d.getDay()]} ${d.getDate()} ${TH_MON_S[d.getMonth()]} ${d.getFullYear()+543}<span>${n} ครั้ง</span></div>`; }
    const p=PARTS.find((y)=>y.id===x.partId)||PARTS.find((y)=>y.item===x.item&&y.name===x.name);
    html+=`<div class="hi-row">
      ${p&&p.img?`<img class="hi-th" src="/spare_images/${escapeHtml(p.img)}" loading="lazy" alt="" />`:`<div class="hi-icon">📉</div>`}
      <div class="hi-info">
        <div class="hi-name"><span class="hi-code">${escapeHtml(x.item)}</span> ${escapeHtml(x.name)}</div>
        <div class="hi-meta">${fmtTime(x.at)} · โดย ${escapeHtml(x.by||"-")}${x.note?` · <span class="hi-note">ใช้กับ ${escapeHtml(x.note)}</span>`:""}</div>
      </div>
      <div class="hi-qty">−${x.qty}</div>
    </div>`;
  });
  $("historyList").innerHTML=html;
}
function initHistory(){
  $("hiSearch").oninput=renderHistory; $("hiRange").onchange=renderHistory; $("hiMine").onchange=renderHistory;
}

function fmtDate(iso){
  if(!iso)return "-";
  const d=new Date(iso);
  return d.toLocaleString("th-TH",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"});
}

/* ---------- ZONE: ป้ายบอกพื้นที่ + ลิงก์กลับหน้าหลักให้พาโซนกลับไปด้วย ---------- */
async function initZoneUI(){
  const badge=$("zoneBadge");
  // ลิงก์ "กลับหน้าหลัก" ทุกอัน -> กลับไปหน้ารวมระบบของพื้นที่นี้ ไม่ใช่หน้าเลือกพื้นที่
  document.querySelectorAll('a[href="/"]').forEach((a)=>{ a.href="/?zone="+encodeURIComponent(currentZone); });
  if(!badge)return;
  let name=currentZone;
  try{
    const zones=await (await fetch("/api/zones")).json();
    const z=Array.isArray(zones)&&zones.find((x)=>x.code===currentZone);
    if(z)name=(z.name||z.code);
  }catch{}
  badge.textContent=name.toUpperCase();
  badge.hidden=false;
}

/* ---------- จัดการแท็บไลน์ (30 ต.ค. 2026) ----------
 * หน้างาน: "ทำให้สามารถเพิ่มมาได้อีก Zone ใน Spare part" → เลือกแล้วว่า = แท็บไลน์
 * หัวหน้าของพื้นที่ / ผู้ดูแล เพิ่ม · เปลี่ยนชื่อ · ลบ (เฉพาะไลน์ที่เพิ่มเอง และไม่มีอะไหล่อยู่) — server เช็คสิทธิ์อีกชั้น
 * ไลน์หลัก (AUTO 1/2 · EOL · COMMU) ล็อกไว้ */
function renderLineMgr(){
  const box=$("lineList"); if(!box)return;
  const gs=SPARE_CFG.groups||[];
  box.innerHTML=!gs.length?`<div class="sp-note">พื้นที่นี้ยังไม่แบ่งไลน์ — เพิ่มไลน์แรกแล้ว อะไหล่เดิมทั้งหมดจะอยู่ใน "ใช้ได้ทุกไลน์" (ย้ายเข้าไลน์ด้วยปุ่ม ↔ ย้ายไลน์)</div>`
    :gs.map((g)=>`<div class="ln-row" data-code="${g.code}">${gTag(g.code)}
      ${g.custom?`<input class="ln-name" type="text" maxlength="30" value="${escapeHtml(g.label)}" />`:`<b class="ln-label">${escapeHtml(g.label)}</b>`}
      <span class="ln-n">${g.n||0} รายการ</span>
      ${g.custom?`<button type="button" class="mini-btn ln-save">บันทึกชื่อ</button><button type="button" class="mini-btn ln-del">ลบ</button>`
        :`<span class="ln-lock">${g.code==="BOTH"?"ไม่ระบุไลน์":"ไลน์หลัก"}</span>`}</div>`).join("");
}
async function lineCall(url,body,okMsg){
  const err=$("lineErr"); err.textContent="";
  try{
    const r=await api(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    if(!r||!r.ok){ err.textContent=(r&&r.error)||"ไม่สำเร็จ"; return false; }
    await applySpareConfig(); await loadParts(); renderStock();
    const v=(document.querySelector(".nav-item.active[data-view]")||{}).dataset||{};
    if(v.view==="issue")renderIssueList(); else if(v.view==="order")renderOrderList();
    renderLineMgr(); spToast(okMsg,"ok"); return true;
  }catch(e){ err.textContent=e.message||"ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"; return false; }
}
function initLineMgr(){
  const m=$("lineModal"), btn=$("lineMgrBtn"); if(!m||!btn)return;
  btn.onclick=()=>{ $("lineErr").textContent=""; $("lineNew").value=""; renderLineMgr(); m.classList.remove("hidden"); setTimeout(()=>$("lineNew").focus(),60); };
  m.querySelectorAll("[data-line-x]").forEach((b)=>{ b.onclick=()=>m.classList.add("hidden"); });
  const add=async()=>{
    const label=$("lineNew").value.trim(); if(!label){ $("lineErr").textContent="ใส่ชื่อไลน์"; return; }
    const b=$("lineAdd"); b.disabled=true;
    try{ if(await lineCall("/api/spare/lines",{label},`✓ เพิ่มไลน์ ${label} แล้ว`)) $("lineNew").value=""; }finally{ b.disabled=false; }
  };
  $("lineAdd").onclick=add;
  $("lineNew").onkeydown=(e)=>{ if(e.key==="Enter"){ e.preventDefault(); add(); } };
  $("lineList").addEventListener("click",async(e)=>{
    const row=e.target.closest(".ln-row"); if(!row)return;
    const code=row.dataset.code, g=gOf(code)||{};
    if(e.target.closest(".ln-save")){
      const label=row.querySelector(".ln-name").value.trim();
      if(label===g.label)return;
      await lineCall("/api/spare/lines/rename",{code,label},`✓ เปลี่ยนชื่อเป็น ${label} แล้ว`);
    }else if(e.target.closest(".ln-del")){
      if(g.n){ $("lineErr").textContent=`ไลน์ "${g.label}" ยังมีอะไหล่ ${g.n} รายการ — ย้ายไปไลน์อื่นก่อน (ปุ่ม ↔ ย้ายไลน์ · รวมที่เลิกใช้แล้ว)`; return; }
      const ok=await spareConfirm({icon:"🗑",title:"ลบแท็บไลน์",message:`ลบไลน์ "${g.label}" ใช่ไหม?`,okText:"ลบ",cancelText:"ยกเลิก",danger:true});
      if(ok) await lineCall("/api/spare/lines/delete",{code},`✓ ลบไลน์ ${g.label} แล้ว`);
    }
  });
}

/* ---------- Boot ---------- */
/* วาด UI เรื่องกลุ่ม/ไลน์ตามพื้นที่ — แท็บกลาง, ปุ่ม "ย้ายไป", ช่องเลือกไลน์ในฟอร์ม
 * พื้นที่ที่ไม่แบ่งไลน์ (SIS/BOSCH) จะไม่มีทั้งสามอย่างนี้ และปุ่ม "ย้ายไลน์" ก็ถูกซ่อนด้วย
 * เรียกครั้งเดียวตอนบูต หลังได้ค่าจาก /api/spare/config */
async function applySpareConfig(){
  try{
    const r=await fetch(withZone("/api/spare/config"));
    const cfg=await r.json();
    if(cfg&&Array.isArray(cfg.groups)) SPARE_CFG=cfg;
  }catch{}
  const has=SPARE_CFG.hasGroups;

  const tabs=$("stockTabsGroups");
  if(tabs) tabs.innerHTML=!has?"":SPARE_CFG.groups
    .map((g)=>`<button class="stab${stockTab===g.code?" active":""}" data-g="${g.code}">${escapeHtml(g.label)}</button>`).join("");

  const tg=$("moveTargets");
  if(tg) tg.innerHTML=!has?"":SPARE_CFG.groups
    .map((g)=>`<button class="mini-btn" data-to="${g.code}">${escapeHtml(gShort(g.code))}</button>`).join("");

  const sel=$("pGroup"), lab=$("pGroupLabel");
  if(sel) sel.innerHTML=!has?"":SPARE_CFG.groups
    .map((g)=>`<option value="${g.code}">${escapeHtml(g.label)}</option>`).join("");
  if(sel) sel.hidden=!has;
  if(lab) lab.hidden=!has;

  const mb=$("moveModeBtn");
  if(mb) mb.hidden=!has;                       // ไม่มีไลน์ให้ย้าย ก็ไม่ต้องมีปุ่ม
  // แท็บที่เลือกอยู่หายไป (ไลน์ถูกลบ / พื้นที่เลิกแบ่งไลน์) = กลับไป "ทั้งหมด"
  const codes=zoneGroupCodes();
  if(stockTab!=="ALL"&&stockTab!=="RETIRED"&&!codes.includes(stockTab)) stockTab="ALL";
  Object.values(PAGE).forEach((S)=>{ if(S.g!=="ALL"&&!codes.includes(S.g)) S.g="ALL"; });
  const tb=$("stockTabs");
  if(tb) tb.querySelectorAll('.stab[data-g="ALL"],.stab[data-g="RETIRED"]').forEach((b)=>b.classList.toggle("active",b.dataset.g===stockTab));
  if($("lineMgrBtn")) $("lineMgrBtn").hidden=!isLeadSpare();
  renderOrderLines(); if($("cartList")) renderCart();   // ส่งเข้าไลน์ + ตัวกรองสถานะ ตามแท็บไลน์ล่าสุด
  if($("lineModal")&&!$("lineModal").classList.contains("hidden")) renderLineMgr();
  applyLockUI();                               // ตู้ล็อกไฟฟ้า — ระบบปิด = ซ่อนทุกอย่างเรื่องตู้
}

async function boot(){
  /* อัปเดตเองเมื่อคนอื่นแก้ (30 ก.ย. 2026 — livesync.js) · โหลดอะไหล่ใหม่แล้ววาดหน้าที่เปิดอยู่ซ้ำ */
  liveSync({ page: "spare", onUpdate: async () => {
    await applySpareConfig();                  // แท็บไลน์อาจถูกเพิ่ม/เปลี่ยนชื่อ/ลบจากจออื่น
    await loadParts();
    const v = (document.querySelector(".nav-item.active[data-view]") || {}).dataset;
    const cur = v && v.view;
    if (cur === "stock") renderStock(); else if (cur === "issue") { await fetchHistory(); renderIssueList(); } else if (cur === "order") renderOrderList();
    else if (cur === "status") loadStatus(); else if (cur === "history") loadHistory(); else if (cur === "minlead") renderMinLead();
    else if (cur === "locker") loadLocker();
    else if (cur === "repair" && window.loadRepairs) loadRepairs();
  },
  // ตู้ล็อก: ประตูเปิด/ปิด · คำสั่งเปิดตู้ · เปิด/ปิดระบบ — SSE type "locker" (ไม่ใช่ "update" ไม่ให้ทุกหน้าโหลดใหม่)
  on: { locker: () => { if (SPARE_CFG.locker && SPARE_CFG.locker.here) loadLocker(); } } });
  await applySpareConfig();
  await loadParts();
  renderStock();
  // แท็บเล็ตหน้าตู้: เข้ามาแล้วไปหน้าเบิกเลย + นับถอยหลังออกจากระบบเมื่อไม่มีคนแตะ
  if(KIOSK){ const b=document.querySelector('.nav-item[data-view="issue"]'); if(b)b.click(); kioskSoon(120000); }
}
initZoneUI();
initLogin();
initNav();
initStockTabs();
initPartModal();
initLineMgr();
initMailCfg();
initPartLists();
initSheet();
initOrder();
initHistory();
initStatus();
initLocker();
