/* ===== settings.js — หน้าตั้งค่าระบบ (เฉพาะผู้ดูแลระบบ) =====
 * ย้ายมาจากหน้า Daily Check (อื่นๆ / จัดการผู้ใช้) ตอนแยกระบบเป็นหลายพื้นที่
 * ที่ย้ายมา = ของที่ "ใช้ร่วมกันทุกพื้นที่" — SMTP, ผู้รับเมล, Auto-Export,
 *            สำรองข้อมูล, รหัสแอดมิน, จัดการผู้ใช้
 * ที่ยังอยู่ในหน้า Daily = ของที่เป็นรายเครื่อง/รายพื้นที่ — รูปคู่มือ, รหัสเครื่อง,
 *            จัดการใบตรวจเช็ค Daily/PM, แก้ข้อมูลหลายรายการ
 * ใช้ token เดียวกับหน้าอื่น (sessionStorage.dcm_token) — ไม่มี token = ให้ล็อกอินก่อน
 */
const $ = (id) => document.getElementById(id);
let authToken = sessionStorage.getItem("dcm_token") || "";
let user = {};
/* Supervisor มอบสิทธิ์ได้ (14 ต.ค. 2026) — เข้าหน้านี้ได้เฉพาะหัวข้อ "ผู้ใช้" (ยศ ผู้เยี่ยมชม/สมาชิก/หัวหน้า + ติ๊กพื้นที่)
 * การ์ดของตัวเอง/ผู้ดูแลระบบ/Supervisor ล็อก (server ส่ง u.locked) · รีเซ็ตรหัส/ลบ/ชื่อ ยังของผู้ดูแลระบบ
 * อีเมลรายคน Supervisor ใส่ได้ทุกการ์ดยกเว้นผู้ดูแลระบบ รวมการ์ดที่ล็อก (15 ต.ค. 2026)
 * ⚠ ตรงนี้แค่ซ่อนปุ่ม — ตัวกันจริงคือ grantDeny() ฝั่ง server */
let supMode = false;
async function api(url, opt) {
  opt = opt || {};
  opt.headers = Object.assign({}, opt.headers, authToken ? { "x-auth-token": authToken } : {});
  const r = await fetch(url, opt);
  try { return await r.json(); } catch { return {}; }
}
function escapeHtml(s){return (s==null?"":String(s)).replace(/[&<>"']/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function fmtDateTime(iso){
  if(!iso)return "-";
  const d=new Date(iso);
  return isNaN(d)?"-":d.toLocaleString("th-TH",{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"});
}
// หน้านี้ไม่มีข้อมูลรวมให้รีเฟรช — cleanGuests ที่ย้ายมาเรียกตัวนี้ จึงทำเป็นตัวเปล่า
async function refreshAll(){}

/* ---------- กล่องยืนยัน (ก๊อปมาจาก app.js ใช้ CSS .nice-* ชุดเดียวกัน) ---------- */
function niceConfirm({title,icon,message,items,okText,cancelText,danger}){
  return new Promise((resolve)=>{
    const box=document.createElement("div");
    box.className="nice-modal";
    const itemsHtml=items&&items.length
      ? `<ul class="nice-list">${items.slice(0,20).map((t)=>`<li>${escapeHtml(t)}</li>`).join("")}${items.length>20?`<li class="nice-more">…และอีก ${items.length-20} ข้อ</li>`:""}</ul>`
      : "";
    box.innerHTML=`<div class="nice-card">
      <div class="nice-head"><span class="nice-icon">${icon||"⚠️"}</span><span class="nice-title">${escapeHtml(title||"ยืนยัน")}</span></div>
      ${message?`<div class="nice-msg">${escapeHtml(message)}</div>`:""}
      ${itemsHtml}
      <div class="nice-btns">
        ${cancelText===null?"":`<button class="nice-cancel">${escapeHtml(cancelText||"ยกเลิก")}</button>`}
        <button class="nice-ok${danger?" nice-danger":""}">${escapeHtml(okText||"ตกลง")}</button>
      </div>
    </div>`;
    document.body.appendChild(box);
    const done=(v)=>{box.remove();resolve(v);};
    const cancelBtn=box.querySelector(".nice-cancel");
    if(cancelBtn)cancelBtn.onclick=()=>done(false);
    box.querySelector(".nice-ok").onclick=()=>done(true);
    box.onclick=(e)=>{if(e.target===box)done(false);};
  });
}

/* กล่องบอกอย่างเดียว (แทน alert) — ปุ่มเดียว หน้าตาเดียวกับ niceConfirm
 * หน้านี้ไม่ได้โหลด ui.js เลยต้องมีของตัวเอง เหมือน niceConfirm ข้างบน */
function niceAlert({title,icon,message,okText}={}){
  return niceConfirm({icon:icon||"\u274C",title:title||"ไม่สำเร็จ",message,
    okText:okText||"ปิด",cancelText:null});
}

/* ---------- สำรองข้อมูล ---------- */
async function loadBackupStatus(){
  const box=$("backupInfo"); if(!box)return;
  try{
    const s=await api("/api/backup/status");
    const mb=(n)=>(n/1048576).toFixed(1)+" MB";
    /* สถานะก๊อปขึ้น Network (30 ก.ย. 2026) — ล้ม = แถบแดง ระบบลองใหม่เองทุกชั่วโมง */
    const n=s.net;
    const netHtml=!n?`<div class="bk-net">Network: <em>ยังไม่ได้ตั้ง path ที่ Auto-Export</em></div>`
      :n.failSince?`<div class="bk-net bk-net-bad">⚠ ก๊อปขึ้น Network ไม่สำเร็จตั้งแต่ <b>${fmtDateTime(n.failSince)}</b> (${n.fails||0} ครั้ง) — ${escapeHtml(n.error||"")}<br><small>ระบบลองใหม่ทุกชั่วโมงและเติมวันที่ขาดให้เอง · เกิน 24 ชม. ส่งเมลแจ้งผู้รับที่ตั้งไว้</small></div>`
      :`<div class="bk-net bk-net-ok">✓ Network ล่าสุด ${n.okAt?fmtDateTime(n.okAt):"—"} · <code>${escapeHtml(n.dir||"")}</code></div>`;
    /* พื้นที่ดิสก์ว่าง (16 พ.ย. 2026 — มองอนาคต 10 ปี) ต่ำกว่าเกณฑ์ = แถบแดง + server เมลแจ้งวันละครั้ง */
    const dk=s.disk||{};
    const diskHtml=dk.freeGB==null?"":dk.low
      ?`<div class="bk-net bk-net-bad">⚠ ดิสก์ที่เก็บเว็บเหลือว่าง <b>${dk.freeGB} GB</b> จาก ${dk.totalGB} GB (ต่ำกว่า ${dk.warnGB} GB) — ย้ายรูปปีเก่า / เพิ่มดิสก์ ก่อนเต็ม</div>`
      :`<div class="bk-net bk-net-ok">💾 ดิสก์ว่าง ${dk.freeGB} GB จาก ${dk.totalGB} GB</div>`;
    box.innerHTML=`<div class="bk-last">สำรองล่าสุด: <b>${s.last?fmtDateTime(s.last):"ยังไม่เคย"}</b></div>`+netHtml+diskHtml
      +(s.list&&s.list.length
        ? `<div class="bk-files">${s.list.map((f)=>
            `<span class="bk-file"><b>${escapeHtml(f.file)}</b><em>${mb(f.size)}</em></span>`).join("")}</div>`
        : "");
  }catch{ box.textContent="ดูสถานะไม่ได้"; }
}
async function backupNow(){
  const msg=$("backupMsg"), btn=$("backupNow");
  btn.disabled=true; msg.textContent="กำลังสำรอง…"; msg.style.color="";
  const r=await api("/api/backup/now",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
  btn.disabled=false;
  if(r&&r.ok){
    msg.textContent=`✓ สำรองแล้ว ${r.file}${r.net?" · ก๊อปไป Network แล้ว":""}`; msg.style.color="var(--ok)";
    loadBackupStatus();
  }else{ msg.textContent=(r&&r.error)||"สำรองไม่สำเร็จ"; msg.style.color="var(--bad)"; }
}

/* ---------- เปลี่ยนรหัสแอดมิน ---------- */
/* รหัสแอดมินยังเป็นค่าตั้งต้น (admin1234) = ต้องเปลี่ยนก่อนใช้หัวข้ออื่น (30 ก.ย. 2026)
 * รหัสนี้กันทุกปุ่มสำคัญ (ลบรูป / ตั้งรหัสเครื่อง / เปลี่ยนฟอร์ม) — ค่าตั้งต้นเขียนอยู่ในเอกสารให้ทุกคนอ่านได้
 * pwForce=true → showSec() ดึงกลับมาหน้า รหัสแอดมิน เสมอ จนกว่าจะเปลี่ยนสำเร็จ */
let pwForce=false;
async function loadAdminPwStatus(){
  const w=$("adminPwWarn"); if(!w)return;
  try{ const s=await api("/api/admin-pw/status"); w.classList.toggle("hidden",!s.isDefault);
    if($("navPwWarn"))$("navPwWarn").classList.toggle("hidden",!s.isDefault);
    const was=pwForce; pwForce=!!s.isDefault;
    w.textContent=pwForce?"⛔ ยังใช้รหัสแอดมินตั้งต้น (admin1234) ที่ใครก็รู้ — ต้องเปลี่ยนก่อนถึงจะใช้หัวข้ออื่นได้":w.textContent;
    if(pwForce&&(location.hash||"")!=="#adminpw")location.hash="adminpw";
    else if(was&&!pwForce)location.hash="users";
  }catch{}
}
async function saveAdminPw(){
  const msg=$("apwMsg"), cur=$("apwCur").value, a=$("apwNew").value, b=$("apwNew2").value;
  const say=(t,ok)=>{ if(msg){msg.textContent=t;msg.style.color=ok?"var(--ok)":"var(--bad)";} };
  if(!cur)return say("ใส่รหัสเดิมก่อน");
  if(a.length<6)return say("รหัสใหม่ต้องยาวอย่างน้อย 6 ตัว");
  if(a!==b)return say("รหัสใหม่ทั้ง 2 ช่องไม่ตรงกัน");
  const btn=$("apwSave"); btn.disabled=true; say("กำลังบันทึก…",true);
  const r=await api("/api/admin-pw",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({current:cur,next:a})});
  btn.disabled=false;
  if(r&&r.ok){
    $("apwCur").value=$("apwNew").value=$("apwNew2").value="";
    say("✓ เปลี่ยนรหัสแล้ว — จำรหัสใหม่ให้ดี",true);
    loadAdminPwStatus();
  }else say((r&&r.error)||"เปลี่ยนรหัสไม่สำเร็จ");
}

/* ---------- จัดการผู้ใช้ ---------- */
let settingsZones=[];   // รายชื่อพื้นที่ — ใช้วาด dropdown ย้ายพื้นที่ของผู้ใช้
async function renderUsers(){
  if(!settingsZones.length){ try{ settingsZones=await (await fetch("/api/zones")).json(); }catch{} }
  let users=[];
  try{ users=await api("/api/users"); }catch{}
  if(!Array.isArray(users)){
    $("usersStats").innerHTML=""; $("usersPending").innerHTML="";
    $("usersActive").innerHTML=`<div class="users-empty">เฉพาะผู้ดูแลระบบหรือ Supervisor</div>`; return;
  }
  /* Supervisor (28 ก.ย. 2026) — เก็บเป็น role "leader" + u.supervisor ฝั่ง server (สิทธิ์เท่าหัวหน้า ต่างแค่รอบเมล)
   * หน้านี้แยกเป็น "ยศ" ของมันเองด้วย rk() ให้ป้าย/ตัวนับ/กลุ่ม/dropdown เห็นเป็นคนละยศ */
  const rk=(u)=>u.role==="leader"&&u.supervisor?"supervisor":u.role;
  const roleName={guest:"ผู้เยี่ยมชม",member:"สมาชิก",leader:"หัวหน้า",supervisor:"Supervisor",admin:"ผู้ดูแลระบบ"};
  /* ตัวย่อในวงกลม — ย่อจาก **ชื่อที่แสดง** ไม่ใช่ username
   * ไม่งั้นบัญชีที่ username เป็นเลขพนักงานจะขึ้น "00"/"02" เหมือนกันหมดทั้งหน้า
   * ภาษาไทยไม่มีตัวพิมพ์ใหญ่ toUpperCase จึงไม่กระทบ */
  const initials=(u)=>String((u&&u.displayName)||(u&&u.username)||"")
    .replace(/[^A-Za-zก-๙0-9]/g,"").slice(0,2).toUpperCase()||"U";
  // สถิติ
  const cnt={guest:0,member:0,leader:0,supervisor:0,admin:0};
  users.forEach((u)=>{cnt[rk(u)]=(cnt[rk(u)]||0)+1;});
  $("usersStats").innerHTML=["admin","supervisor","leader","member","guest"].map((r)=>
    `<div class="ustat ustat-${r}"><div class="ustat-n">${cnt[r]||0}</div><div class="ustat-l">${roleName[r]}</div></div>`
  ).join("");
  // จำนวนรออนุมัติ → ป้ายตัวเลขบนเมนู "ผู้ใช้"
  const nPend=users.filter((u)=>u.role==="guest").length;
  if($("navPending")){ $("navPending").textContent=nPend; $("navPending").classList.toggle("hidden",!nPend); }
  /* เตือนว่ายังมีคนที่ระบบไม่รู้ชื่อ — คนพวกนี้เข้าระบบกรอกใบเช็คได้ตามปกติ
   * แล้วใบจะเซ็นด้วยชื่อผู้ใช้/เลขพนักงาน ซึ่งย้อนกลับไปหาตัวคนไม่ได้
   * ไม่ได้ไปบล็อกการใช้งาน — บล็อกแล้วคนทั้งกะจะกรอกใบไม่ได้ ได้ไม่คุ้มเสีย */
  const noNameList=users.filter((u)=>!u.nameFrom&&u.role!=="guest");
  const warn=$("usersNoName");
  if(warn) warn.innerHTML = noNameList.length
    ? `<div class="unoname-bar"><b>⚠️ ยังไม่มีชื่อ ${noNameList.length} คน</b>
        <span>ใบเช็คที่คนพวกนี้กรอกจะเซ็นเป็น "${escapeHtml(noNameList[0].username)}" แทนชื่อคน
        — ใส่ชื่อในช่องของแต่ละคนด้านล่างได้เลย ไม่ต้องรีสตาร์ท</span>
        <span class="unoname-who">${noNameList.map((u)=>escapeHtml(u.username)).join(" · ")}</span></div>`
    : "";
  // การ์ดผู้ใช้ 1 คน
  /* ชื่อในการ์ด — คนที่สมัครด้วย "เลขพนักงาน" ให้โชว์ชื่อจริงจากทะเบียน (Name_List)
   * แล้วต่อท้ายด้วยเลขตัวเล็ก ๆ ไม่งั้นผู้ดูแลอ่านรายชื่อแล้วไม่รู้ว่าเลขไหนคือใคร */
  const uLabel=(u)=>u.displayName&&u.displayName!==u.username
    ? `${escapeHtml(u.displayName)} <span class="uemp">${escapeHtml(u.username)}</span>`
    : escapeHtml(u.username);
  /* ⚠ "ยังไม่มีชื่อ" = nameFrom ว่าง -> หน้าจอโชว์ username ล้วน ซึ่งไม่บอกว่าเป็นใคร
   * คนแบบนี้ LOGIN เข้ามากรอกใบเช็คได้ตามปกติ แล้วใบก็จะเซ็นด้วยเลขพนักงาน
   * (หน้างานทัก 11 ก.ย. 2026) -> ต้องเห็นได้ทันทีว่าเหลือใครบ้างที่ยังไม่ได้ตั้งชื่อ */
  const noName=(u)=>!u.nameFrom;
  /* สีประจำ "คน" — เอาสีของพื้นที่ที่เขาดูแลมาใส่กรอบการ์ดกับวงกลมย่อชื่อ
   * เดิมสมาชิกทุกคนวงกลมฟ้าเหมือนกันหมด กวาดตาแล้วแยกไม่ออกว่าใครอยู่พื้นที่ไหน
   * หัวหน้า/ผู้ดูแล = ทุกพื้นที่ ไม่มีสีพื้นที่เดียว จึงคงสีตามสิทธิ์เหมือนเดิม
   * ดูแลหลายพื้นที่ = ไล่สีของพื้นที่แรกไปพื้นที่ที่สอง เห็นปุ๊บรู้ว่าคนนี้คร่อมพื้นที่ */
  const zColor=(c)=>zoneOf(c).color||"";
  const cardStyle=(u)=>{
    if(u.role!=="member")return "";
    const zs=zonesOf(u).map(zColor).filter(Boolean);
    if(!zs.length)return "";
    return ` style="--zc:${zs[0]};--zc2:${zs[1]||zs[0]}"`;
  };
  // ช่องอีเมลรายคน — ใช้ทั้งการ์ดปกติและการ์ดที่ล็อก (Supervisor ใส่เมลให้ Supervisor คนอื่น/ตัวเองได้)
  const mailBox=(u)=>`<div class="umail">
        <input type="email" class="umail-in" data-u="${escapeHtml(u.username)}"
          value="${escapeHtml(u.email||"")}" placeholder="${u.role==="leader"?(u.supervisor?"อีเมล — รับสรุปรายเดือน":"อีเมล — รับเมลรายอาทิตย์"):"อีเมล (ยังไม่บังคับ)"}" autocomplete="off" />
        <button class="umail-save" data-u="${escapeHtml(u.username)}" title="บันทึกอีเมล">บันทึก</button>
        ${u.hasLinkKey?`<button class="umail-key" data-u="${escapeHtml(u.username)}"
          title="ออกลิงก์ส่วนตัวใหม่ — ลิงก์ในเมลเก่าจะใช้ไม่ได้ทันที">ออกลิงก์ใหม่</button>`:""}
      </div>`;
  const card=(u)=>{
    if(u.role==="admin"||u.locked) return `<div class="ucard ucard-admin${supMode&&u.role!=="admin"?" has-mail":""}">
      <div class="uavatar av-admin">${initials(u)}</div>
      <div class="uinfo"><div class="uname">${uLabel(u)}</div><div class="urole"><span class="role-badge role-${rk(u)}">${roleName[rk(u)]}</span>${u.role==="admin"?"":" "+(Array.isArray(u.zones)&&u.zones.length?u.zones:[u.zone]).map((c)=>c==="ALL"?`<span class="uz-tag uz-all">ทุกพื้นที่</span>`:`<span class="uz-tag" style="--zc:${(settingsZones.find((x)=>x.code===c)||{}).color||"#94a3b8"}">${escapeHtml(c)}</span>`).join("")}</div></div>
      <div class="uact"><span class="ulocked"${u.locked?' title="บัญชีตัวเอง / Supervisor — ให้ผู้ดูแลระบบแก้ให้"':""}>แก้ไขไม่ได้</span></div>${supMode&&u.role!=="admin"?mailBox(u):""}</div>`;
    /* หัวหน้า/ผู้ดูแลทำได้ทุกพื้นที่อยู่แล้ว — ช่องเลือกพื้นที่จึงมีความหมายเฉพาะสมาชิก
     * ติ๊กได้หลายพื้นที่ เพราะบางคนวิ่งเช็คหลายพื้นที่ (u.zones) ติ๊กแล้วบันทึกทันที
     * ติ๊กออกจนเหลือศูนย์ไม่ได้ — server ก็ปฏิเสธ ที่นี่กันไว้ก่อนจะได้ไม่ต้องรอ error */
    /* ---------- พื้นที่ที่สมาชิกคนนี้เช็คได้ (จัดใหม่ 9 ก.ย. 2026) ----------
     * หน้างานทัก: "ตรงว่าสมาชิกเช็คเครื่องไหนได้บ้าง ถ้าไม่จัดมันจะเริ่มรกแล้ว"
     * เดิมโชว์ช่องติ๊กครบทุกพื้นที่ในทุกการ์ด = 7 ช่อง x 46 คน ล้นเป็น 3 บรรทัดต่อการ์ด
     * และจะรกขึ้นอีกทุกครั้งที่เพิ่มพื้นที่ใหม่
     * ตอนนี้: ปกติโชว์แค่ "พื้นที่ที่เขามีจริง" เป็นป้ายสีของพื้นที่นั้น กดแล้วค่อยกางช่องติ๊ก
     * -> การ์ดเหลือบรรทัดเดียว และกวาดตาดูรายชื่อได้ว่าใครดูแลอะไรบ้าง */
    const myZones = Array.isArray(u.zones)&&u.zones.length ? u.zones : [u.zone];
    /* ⚠ อย่าเรียก zoneOf() ตรงนี้ — มันถูกประกาศด้วย const ทีหลังในฟังก์ชันเดียวกัน
     * card() ถูกเรียกก่อนบรรทัดนั้น เลยชน temporal dead zone แล้วหน้าจอว่างทั้งหน้า */
    const zChip=(c)=>{ if(c==="ALL")return `<span class="uz-tag uz-all">ทุกพื้นที่</span>`;
      const z=settingsZones.find((x)=>x.code===c)||{};
      return `<span class="uz-tag" style="--zc:${z.color||"#94a3b8"}">${escapeHtml(z.code||c)}</span>`; };
    const shown=myZones.slice(0,3), more=myZones.length-shown.length;
    const summary=`<button type="button" class="uzone-sum" data-u="${escapeHtml(u.username)}"
        title="พื้นที่ที่แก้ไขข้อมูลได้ — กดเพื่อเลือก">${
        myZones.length?shown.map(zChip).join("")+(more>0?`<span class="uz-more">+${more}</span>`:"")
                      :`<span class="uz-none">ยังไม่ได้กำหนดพื้นที่</span>`}<span class="uz-edit">แก้</span></button>`;
    /* ช่องติ๊กจัดกลุ่มตาม "พื้นที่แม่" — ICT/FCT/CUTTING อยู่ใต้ ALL MACHINE
     * เรียงแบบแบนเหมือนเดิมจะอ่านไม่ออกว่าอันไหนเป็นลูกของอะไร */
    // กลุ่ม flat (ALL MACHINE · 26 พ.ย. 2026) = ไม่มีหัวข้อกลุ่ม ICT/FCT/CUTTING เรียงกับพื้นที่อื่นเหมือนหน้าแรก
    const grouped=(z)=>!!(z.parent&&z.parent.name&&!z.parent.flat);
    const tops=settingsZones.filter((z)=>!grouped(z));
    const kids={};
    settingsZones.filter(grouped).forEach((z)=>{ (kids[z.parent.name]=kids[z.parent.name]||[]).push(z); });
    const chkOf=(z)=>`<label class="uzone-chip${myZones.includes(z.code)?" on":""}">
      <input type="checkbox" class="zone-chk" data-u="${escapeHtml(u.username)}" value="${escapeHtml(z.code)}"${
        myZones.includes(z.code)?" checked":""}>${escapeHtml(z.code)}</label>`;
    /* 28 ก.ย. 2026 หน้างาน: "หัวหน้าให้มีจำกัดเลือกพื้นที่ด้วย เพราะเช็คได้แค่ Zone นั้นๆ"
     * เดิมหัวหน้า/Supervisor ได้ทุกพื้นที่อัตโนมัติ ไม่มีช่องเลือก — ตอนนี้เลือกเหมือนสมาชิก + มีช่อง "ทุกพื้นที่" (ALL)
     * ให้คนที่ดูแลจริงทุกพื้นที่ · ผู้ดูแลระบบยังทุกพื้นที่เสมอ (server: seesAllZones) */
    const isAdminRow=u.role==="admin";
    const zoneCell = isAdminRow
      ? `<span class="uzone uzone-all" title="ผู้ดูแลระบบดูแลได้ทุกพื้นที่">ทุกพื้นที่</span>`
      : summary;
    /* ⚠ ช่องติ๊กต้องเป็น "ลูกของการ์ด" ไม่ใช่ซ้อนอยู่ใน .urole
     * ไม่งั้นตอนกางออกมันจะไปทับ dropdown สิทธิ์กับปุ่มด้านขวาของการ์ด */
    const allChk = u.role==="leader" ? chkOf({code:"ALL"}).replace(">ALL</label>",">ทุกพื้นที่</label>") : "";
    const zonePicker = isAdminRow ? "" : `<div class="uzone-pick" title="ติ๊กได้มากกว่า 1 พื้นที่">${
      allChk+tops.map(chkOf).join("")
      +Object.keys(kids).map((g)=>`<span class="uz-grp"><span class="uz-grp-h">${escapeHtml(g)}</span>${kids[g].map(chkOf).join("")}</span>`).join("")
    }</div>`;
    /* ⚠ ช่องอีเมลซ่อนไว้จนกว่าจะกด "แก้" — ยังไม่ได้เปิดใช้ส่งเมลรายคน
     * โชว์ทุกใบตลอดเวลา = การ์ดสูงขึ้นอีกบรรทัดคูณ 46 คน กลับไปรกเหมือนเดิม
     * ใบที่กรอกอีเมลไว้แล้วให้โชว์ตลอด จะได้เห็นว่าใครมีแล้วบ้างโดยไม่ต้องกดทีละใบ */
    return `<div class="ucard${u.role==="member"?" ucard-zone":""}${u.email||u.role==="leader"?" has-mail":""}"${cardStyle(u)}>
      <div class="uavatar av-${u.role}">${initials(u)}</div>
      <div class="uinfo">
        <div class="uname">${uLabel(u)}</div>
        <div class="urole"><span class="role-badge role-${rk(u)}">${roleName[rk(u)]}</span> ${zoneCell}${
          u.mustChangePw?`<span class="upw-wait" title="รีเซ็ตรหัสไว้แล้ว รอเจ้าตัวเข้ามาตั้งรหัสใหม่">\u{1F511} รอตั้งรหัสใหม่</span>`:""}</div>
      </div>
      <div class="uact">
        <select class="role-sel" data-u="${escapeHtml(u.username)}" title="เปลี่ยนสิทธิ์">
          <option value="guest"${u.role==="guest"?" selected":""}>ผู้เยี่ยมชม</option>
          <option value="member"${u.role==="member"?" selected":""}>สมาชิก</option>
          <option value="leader"${rk(u)==="leader"?" selected":""}>หัวหน้า</option>
          ${supMode?"":`<option value="supervisor"${rk(u)==="supervisor"?" selected":""}>Supervisor</option>`}
        </select>
        ${supMode?"":`<button class="user-pw" data-u="${escapeHtml(u.username)}" title="รีเซ็ตรหัสผ่าน (กรณีลืมรหัส)">\u{1F511}</button>
        <button class="user-del" data-u="${escapeHtml(u.username)}" title="ลบผู้ใช้">🗑</button>`}
      </div>
      ${zonePicker}${supMode?mailBox(u)+"</div>":`
      <!-- อีเมลรายคน (เตรียมไว้ 9 ก.ย. 2026 ยังไม่ได้เปิดส่งเมลรายคน)
           มีไว้ให้เมลในอนาคตส่งถึงตัวคนได้ และลิงก์ในเมลเข้าเป็นคนนั้นจริง ๆ -->
      <!-- ชื่อที่แสดง — ผู้ดูแลตั้งให้ได้จากที่นี่ (เพิ่ม 11 ก.ย. 2026)
           เดิมตั้งได้ทางเดียวคือแก้ Name_List/*.xlsx แล้วรีสตาร์ท ซึ่งหน้างานทำเองไม่ได้
           ⚠ ชื่อต้นอย่างเดียว ไม่เอานามสกุล — ช่อง "ผู้ตรวจ" ในใบจริงแคบ ใส่เต็มแล้วล้นกรอบ
           ⚠ แก้แล้วมีผลกับใบ "ที่จะบันทึกต่อจากนี้" ใบเก่าเก็บชื่อไว้ตั้งแต่ตอนเซ็น -->
      <div class="uname-edit${noName(u)?" need":""}">
        <input type="text" class="uname-in" data-u="${escapeHtml(u.username)}" maxlength="30"
          value="${escapeHtml(u.displayName&&u.displayName!==u.username?u.displayName:"")}"
          placeholder="${noName(u)?"ยังไม่มีชื่อ — ใส่ชื่อจริงให้ด้วย":"ชื่อจริง (ชื่อต้น)"}" autocomplete="off" />
        <button class="uname-save" data-u="${escapeHtml(u.username)}" title="บันทึกชื่อ">บันทึก</button>
        ${u.nameFrom==="register"?`<span class="uname-src" title="ชื่อนี้มาจากทะเบียนพนักงาน Name_List — พิมพ์ทับได้">ทะเบียน</span>`:""}
      </div>
      ${mailBox(u)}</div>`}`;
  };
  /* ---------- ลำดับการแสดง (8 ก.ย. 2026) ----------
   * เดิมเรียงตามลำดับที่สมัครเข้ามา พอมี 46 คนแล้วหาคนไม่เจอ
   * เรียง: สิทธิ์สูงก่อน (ผู้ดูแล > หัวหน้า > สมาชิก) แล้วค่อยเรียง **ชื่อไทย** ในกลุ่มเดียวกัน
   * ⚠ ต้อง localeCompare ด้วย "th" ไม่งั้นสระ/วรรณยุกต์ไทยเรียงมั่ว (เ- ไป- ต้องมาก่อน ก)
   * ⚠ เรียงด้วย "ชื่อที่แสดง" ไม่ใช่ username เพราะคนส่วนใหญ่ username เป็นเลขพนักงาน
   *   ถ้าเรียงด้วยเลขจะได้ลำดับที่ไม่มีความหมายกับคนอ่าน */
  const RANK={admin:0,supervisor:1,leader:2,member:3,guest:4};
  const sortKey=(u)=>String(u.displayName||u.username);
  const byRoleName=(a,b)=>(RANK[rk(a)]-RANK[rk(b)])||sortKey(a).localeCompare(sortKey(b),"th");
  // รออนุมัติ (guest ที่สมัครเข้ามา)
  const pending=users.filter((u)=>u.role==="guest").sort(byRoleName);
  const active=users.filter((u)=>u.role!=="guest").sort(byRoleName);
  /* ปุ่ม "อนุมัติทั้งหมดเป็นสมาชิก" (17 พ.ย. 2026 · todo ข้อ 45) — เดิมต้องเลือกยศทีละการ์ด
   * ⚠ ข้ามบัญชี Production (dept PROD): ตั้งยศฝั่งช่างให้ = server ย้ายออกจากฝ่ายผลิต (ดู /api/users/:u/role)
   *   และข้ามการ์ดที่ล็อก (Supervisor แก้ไม่ได้) · ยิงเส้นเดิมทีละคน server ตรวจสิทธิ์ครบทุกครั้ง */
  const bulkable=pending.filter((u)=>u.dept!=="PROD"&&!u.locked);
  $("usersPending").innerHTML = pending.length
    ? `<div class="users-head"><span class="uh-dot uh-wait"></span>รออนุมัติ (${pending.length})${bulkable.length>1
        ?`<button type="button" id="approveAllBtn" class="mini-btn mini-ok users-bulk">อนุมัติทั้งหมดเป็นสมาชิก (${bulkable.length})</button>`:""}</div>
       <p class="users-sub">สมัครเข้ามาใหม่ ยังเป็นผู้เยี่ยมชม — เลื่อนเป็น "สมาชิก" เพื่อให้บันทึกได้ หรือ "หัวหน้า" / "Supervisor" เพื่อให้ Approve ได้</p>
       <div class="ucard-grid">${pending.map(card).join("")}</div>`
    : "";
  /* คั่นหัวข้อย่อย — สิทธิ์ก่อน แล้ว "สมาชิก" แตกย่อยตามพื้นที่ที่ดูแล (8 ก.ย. 2026)
   * ผู้ดูแล/หัวหน้าไม่ต้องแตกตามพื้นที่ เพราะทำได้ทุกพื้นที่อยู่แล้ว
   * คนที่ติ๊กไว้หลายพื้นที่ไปรวมกลุ่มเดียว "ดูแลหลายพื้นที่" — ไม่ซ้ำในหลายกลุ่ม
   * ไม่งั้นนับหัวไม่ตรงและกดแก้คนเดิมได้จากสองที่ ซึ่งชวนงง
   * ลำดับพื้นที่ตาม /api/zones (AUTOMATION → SIS → BOSCH → FIXTURE) กลุ่มไหนไม่มีคนก็ไม่ขึ้น */
  const zonesOf=(u)=>(Array.isArray(u.zones)&&u.zones.length?u.zones:[u.zone]).filter(Boolean);
  const zoneOf=(c)=>settingsZones.find((x)=>x.code===c)||{};
  const zoneLabel=(c)=>String((zoneOf(c).name)||c).toUpperCase();
  const members=active.filter((u)=>u.role==="member");
  /* สีหัวข้อ — ใช้ "สีประจำพื้นที่" ชุดเดียวกับหน้าแรก (z.color ใน /api/zones)
   * จะได้จำสีได้ตรงกันทั้งระบบ ไม่ต้องมาไล่จำสีใหม่เฉพาะหน้านี้
   * ส่วนกลุ่มตามสิทธิ์ใช้สีเดียวกับป้าย role-badge ที่มีอยู่แล้ว (เขียว=ผู้ดูแล เหลือง=หัวหน้า) */
  const grp=[
    {label:"ผู้ดูแลระบบ",color:"#22c55e",list:active.filter((u)=>u.role==="admin")},
    {label:"Supervisor",color:"#a78bfa",sub:"สิทธิ์เท่าหัวหน้า · รับเมลสรุปรายเดือน · เฉพาะพื้นที่ที่ติ๊ก",list:active.filter((u)=>rk(u)==="supervisor")},
    {label:"หัวหน้า",color:"#f59e0b",sub:"รับเมลรายอาทิตย์ · เฉพาะพื้นที่ที่ติ๊ก",list:active.filter((u)=>rk(u)==="leader")},
  ];
  const known=new Set(settingsZones.map((z)=>z.code));
  settingsZones.forEach((z)=>{
    const list=members.filter((u)=>zonesOf(u).length===1&&zonesOf(u)[0]===z.code);
    // ใช้ไอคอนประจำพื้นที่แทน ✏️ กวาดตาแล้วรู้เลยว่ากลุ่มไหนของใคร
    if(list.length)grp.push({label:`สมาชิก · ${zoneLabel(z.code)}`,color:z.color,list});
  });
  const orphan=members.filter((u)=>zonesOf(u).length===1&&!known.has(zonesOf(u)[0]));
  if(orphan.length)grp.push({label:"สมาชิก · พื้นที่ที่ไม่มีแล้ว",color:"#f87171",sub:"พื้นที่นี้ไม่มีในระบบแล้ว — ติ๊กพื้นที่ใหม่ให้ด้วย",list:orphan});
  const multi=members.filter((u)=>zonesOf(u).length>1);
  if(multi.length)grp.push({label:"สมาชิก · หลายพื้นที่",color:"#94a3b8",sub:"ติ๊กไว้มากกว่า 1 พื้นที่",list:multi});
  const groupHtml=grp.filter((g)=>g.list.length).map((g)=>
    `<div class="users-grp" style="--gc:${g.color||"var(--muted)"}">
       <span class="users-grp-dot"></span>${g.label}
       <span class="users-grp-n">${g.list.length}</span>${
      g.sub?`<span class="users-grp-sub">${g.sub}</span>`:""}</div>
     <div class="ucard-grid">${g.list.map(card).join("")}</div>`).join("");
  $("usersActive").innerHTML=`<div class="users-head"><span class="uh-dot uh-ok"></span>ผู้ใช้ในระบบ (${active.length})</div>`
    +(groupHtml||'<div class="users-empty">ยังไม่มีสมาชิก</div>');
  filterUsers();
  // wire
  if($("approveAllBtn"))$("approveAllBtn").onclick=()=>approveAllPending(bulkable);
  document.querySelectorAll("#view-users .role-sel").forEach((s)=>{s.onchange=async()=>{
    const r=await api(`/api/users/${encodeURIComponent(s.dataset.u)}/role`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({role:s.value})});
    if(!r.ok)niceAlert({title:"เปลี่ยนไม่สำเร็จ",message:r.error||"ลองใหม่อีกครั้ง"}); renderUsers();
  };});
  document.querySelectorAll("#view-users .zone-chk").forEach((chk)=>{chk.onchange=async()=>{
    const name=chk.dataset.u;
    const boxes=[...document.querySelectorAll(`#view-users .zone-chk[data-u="${CSS.escape(name)}"]`)];
    const zones=boxes.filter((b)=>b.checked).map((b)=>b.value);
    if(!zones.length){ chk.checked=true;
      niceAlert({icon:"\u{1F3ED}",title:"ต้องมีอย่างน้อย 1 พื้นที่",
        message:"บัญชีที่ไม่มีพื้นที่เลยจะบันทึกใบเช็คไม่ได้ — ถ้าจะย้ายพื้นที่ ให้ติ๊กที่ใหม่ก่อนแล้วค่อยเอาที่เก่าออก"});
      return; }
    const r=await api(`/api/users/${encodeURIComponent(name)}/zone`,{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({zones})});
    if(!r.ok)niceAlert({title:"เปลี่ยนพื้นที่ไม่สำเร็จ",message:r.error||"ลองใหม่อีกครั้ง"}); renderUsers();
  };});
  /* รีเซ็ตรหัสให้คนที่ลืมรหัส — ระบบสุ่มรหัสชั่วคราวมาให้ ผู้ดูแลอ่านจากหน้าจอแล้วบอกเจ้าตัวเอง
     (ไม่ได้ส่งไปทางไหน) เจ้าตัวเข้ามาแล้วระบบจะบังคับให้ตั้งรหัสใหม่ทันที */
  document.querySelectorAll("#view-users .user-pw").forEach((b)=>{b.onclick=async()=>{
    const name=b.dataset.u;
    const ok=await niceConfirm({icon:"\u{1F511}",title:"รีเซ็ตรหัสผ่าน",
      message:`ตั้งรหัสชั่วคราวใหม่ให้ "${name}" ใช่ไหม?`,
      items:["รหัสเดิมของเขาจะใช้ไม่ได้ทันที",
             "ถ้ากำลังเปิดค้างอยู่ จะถูกให้ออกจากระบบ",
             "เข้ามาใหม่แล้วระบบจะบังคับให้ตั้งรหัสของตัวเองก่อนใช้งาน"],
      okText:"รีเซ็ตรหัส",cancelText:"ยกเลิก",danger:true});
    if(!ok)return;
    const r=await api(`/api/users/${encodeURIComponent(name)}/reset-password`,{method:"POST",
      headers:{"Content-Type":"application/json"},body:"{}"});
    if(!r.ok){ await niceAlert({title:"รีเซ็ตรหัสผ่านไม่สำเร็จ",message:r.error||"ลองใหม่อีกครั้ง"}); return; }
    showTempPassword(name,r.password);
    renderUsers();
  };});
  document.querySelectorAll("#view-users .user-del").forEach((b)=>{b.onclick=async()=>{
    const ok=await niceConfirm({icon:"🗑",title:"ลบผู้ใช้",message:`ต้องการลบผู้ใช้ "${b.dataset.u}" ใช่ไหม?`,okText:"ลบ",cancelText:"ยกเลิก",danger:true});
    if(!ok)return;
    await api(`/api/users/${encodeURIComponent(b.dataset.u)}`,{method:"DELETE"}); renderUsers();
  };});
  /* กดป้ายพื้นที่ = กางช่องติ๊กของการ์ดนั้น · เปิดได้ทีละใบ ไม่งั้นกางหมดก็รกเหมือนเดิม */
  document.querySelectorAll("#view-users .uzone-sum").forEach((b)=>{b.onclick=()=>{
    const card=b.closest(".ucard"), open=card.classList.contains("zone-editing");
    document.querySelectorAll("#view-users .ucard.zone-editing").forEach((c)=>c.classList.remove("zone-editing"));
    if(!open)card.classList.add("zone-editing");
  };});
  /* ---------- อีเมลรายคน (เตรียมไว้ 9 ก.ย. 2026) ----------
   * ยังไม่มีการส่งเมลรายคน — กรอกไว้ก่อนเพื่อให้พร้อมตอนเปิดใช้
   * กด Enter ในช่องก็บันทึกได้ ไม่ต้องเอื้อมไปกดปุ่ม */
  const saveMail=async(name,val)=>{
    const r=await api(`/api/users/${encodeURIComponent(name)}/email`,{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({email:val})});
    if(!r||!r.ok){ await niceAlert({title:"บันทึกอีเมลไม่สำเร็จ",message:(r&&r.error)||"ลองใหม่อีกครั้ง"}); return false; }
    return true;
  };
  /* บันทึกชื่อ — ตั้งให้คนอื่นได้เฉพาะผู้ดูแล (server กันไว้อีกชั้น)
   * broadcastPresence ฝั่ง server ทำให้แถบ "ใครออนไลน์" เปลี่ยนชื่อตามทันที */
  document.querySelectorAll("#view-users .uname-save").forEach((b)=>{b.onclick=async()=>{
    const inp=document.querySelector(`#view-users .uname-in[data-u="${CSS.escape(b.dataset.u)}"]`);
    const r=await api(`/api/users/${encodeURIComponent(b.dataset.u)}/name`,{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({displayName:inp?inp.value:""})});
    if(!r||!r.ok){ await niceAlert({title:"บันทึกชื่อไม่สำเร็จ",message:(r&&r.error)||"ลองใหม่อีกครั้ง"}); return; }
    renderUsers();
  };});
  document.querySelectorAll("#view-users .umail-save").forEach((b)=>{b.onclick=async()=>{
    const inp=document.querySelector(`#view-users .umail-in[data-u="${CSS.escape(b.dataset.u)}"]`);
    if(!inp)return;
    if(await saveMail(b.dataset.u,inp.value.trim()))renderUsers();
  };});
  document.querySelectorAll("#view-users .umail-in").forEach((i)=>{i.onkeydown=async(e)=>{
    if(e.key!=="Enter")return;
    e.preventDefault();
    if(await saveMail(i.dataset.u,i.value.trim()))renderUsers();
  };});
  /* ออกลิงก์ส่วนตัวใหม่ = ลิงก์ในเมลเก่าตายทันที ใช้ตอนเมลหลุดไปอยู่ในมือคนอื่น
   * ⚠ ต้องเตือนให้ชัดว่าเมลเก่าใช้ไม่ได้แล้ว ไม่งั้นหัวหน้ากดเล่นแล้วลิงก์ที่แจกไปพังหมด */
  document.querySelectorAll("#view-users .umail-key").forEach((b)=>{b.onclick=async()=>{
    const ok=await niceConfirm({icon:"🔗",title:"ออกลิงก์ส่วนตัวใหม่",
      message:`ออกลิงก์ใหม่ให้ "${b.dataset.u}"\n\nลิงก์ที่เคยส่งไปในเมลเก่าจะใช้ไม่ได้ทันที`,
      okText:"ออกลิงก์ใหม่",cancelText:"ยกเลิก",danger:true});
    if(!ok)return;
    const r=await api(`/api/users/${encodeURIComponent(b.dataset.u)}/reset-link`,{method:"POST",
      headers:{"Content-Type":"application/json"},body:"{}"});
    if(!r||!r.ok)niceAlert({title:"ออกลิงก์ใหม่ไม่สำเร็จ",message:(r&&r.error)||"ลองใหม่อีกครั้ง"}); else renderUsers();
  };});
}

/* โชว์รหัสชั่วคราวครั้งเดียว — ปิดกล่องแล้วดูซ้ำไม่ได้ (ระบบเก็บแต่ค่าที่ hash แล้ว)
   จงใจไม่ส่งเข้าเมล/แชท เพราะรหัสไม่ควรไปค้างอยู่ในกล่องข้อความของใคร */
function showTempPassword(name,pw){
  const box=document.createElement("div");
  box.className="profile-modal";
  box.innerHTML=`<div class="profile-card pw-card">
    <div class="profile-title">\u{1F511} รหัสชั่วคราวของ ${escapeHtml(name)}
      <span class="profile-lock">แจ้งให้เจ้าตัวทราบ แล้วให้เข้าระบบตั้งรหัสใหม่ทันที</span></div>
    <div class="temp-pw" id="tempPw">${escapeHtml(pw)}</div>
    <p class="mail-note">กล่องนี้แสดงรหัส <b>ครั้งเดียว</b> — ปิดแล้วดูซ้ำไม่ได้ ถ้าลืมให้กดรีเซ็ตใหม่<br>
      รหัสเดิมของเขาใช้ไม่ได้แล้ว และเครื่องที่เปิดค้างไว้ถูกให้ออกจากระบบทั้งหมด</p>
    <div class="profile-btns">
      <button id="tpCopy" class="pf-ghost">\u{1F4CB} คัดลอก</button>
      <button id="tpClose" class="pf-save">ปิด</button>
    </div>
  </div>`;
  document.body.appendChild(box);
  box.querySelector("#tpClose").onclick=()=>box.remove();
  box.querySelector("#tpCopy").onclick=async()=>{
    const b=box.querySelector("#tpCopy");
    try{ await navigator.clipboard.writeText(pw); b.textContent="\u2713 คัดลอกแล้ว"; }
    catch{ b.textContent="คัดลอกไม่ได้ — อ่านจากจอแทน"; }
  };
}

async function cleanGuests(){
  const ok=await niceConfirm({icon:"🧹",title:"ล้างผู้เยี่ยมชม",
    message:"ลบบัญชีผู้เยี่ยมชม (Guest) ที่ไม่ได้ใช้งานแล้วออกจากระบบ\n\nคนที่กำลังใช้งานอยู่จะไม่ถูกลบ · ผู้ใช้จริงไม่กระทบ",
    okText:"ล้างเลย",cancelText:"ยกเลิก"});
  if(!ok)return;
  const btn=$("cleanGuestBtn"); if(btn){btn.disabled=true;btn.textContent="กำลังล้าง…";}
  try{
    const r=await api("/api/users/clean-guests",{method:"POST"});
    if(r.ok){
      await niceConfirm({icon:"✓",title:"ล้างเรียบร้อย",
        message:r.removed?`ลบผู้เยี่ยมชม ${r.removed} บัญชี${r.left?` · เหลือที่ยังใช้งานอยู่ ${r.left} คน`:""}`:"ไม่มีบัญชีผู้เยี่ยมชมค้างให้ลบ",
        okText:"ปิด",cancelText:null});
      await refreshAll();
      if(typeof renderUsers==="function")renderUsers();
    }else{
      await niceConfirm({icon:"❌",title:"ไม่สำเร็จ",message:r.error||"ล้างไม่สำเร็จ",okText:"ปิด",cancelText:null});
    }
  }catch(e){
    await niceConfirm({icon:"❌",title:"เกิดข้อผิดพลาด",message:"ล้างไม่สำเร็จ ลองใหม่อีกครั้ง",okText:"ปิด",cancelText:null});
  }finally{
    if(btn){btn.disabled=false;btn.textContent="ล้างผู้เยี่ยมชม";}
  }
}


/* ---------- Mail settings ---------- */
const MAIL_PRESETS={ gmail:{host:"smtp.gmail.com",port:587,secure:false}, outlook:{host:"smtp.office365.com",port:587,secure:false} };
function applyMailProvider(){
  const p=$("mailProvider").value;
  const custom=$("mailCustomRows");
  if(p==="custom"){ custom.style.display=""; }
  else{
    custom.style.display="none";
    const pre=MAIL_PRESETS[p];
    $("mailHost").value=pre.host; $("mailPort").value=pre.port; $("mailSecure").checked=pre.secure;
  }
  // hint ตามผู้ให้บริการ
  const hint=$("mailHint"); if(!hint)return;
  if(p==="gmail")hint.innerHTML=`Gmail ต้องเปิด 2-Step แล้วสร้าง <b>App Password</b> มาใส่ — รหัสเข้า Gmail ปกติใช้ไม่ได้`;
  else if(p==="outlook")hint.innerHTML=`Outlook/Office365: ใส่อีเมล + รหัส + ส่งหา (Host/Port ตั้งให้อัตโนมัติ)`;
  else hint.innerHTML=`กำหนดเอง: กรอก SMTP Host/Port ของผู้ให้บริการอีเมลคุณเอง`;
}
// ส่งสรุปสัปดาห์ตอนนี้ (อะไหล่ + งานค้าง)
async function loadMailSettings(){
  try{
    const m=await api("/api/mail-settings");
    $("mailEnabled").checked=!!m.enabled;
    if($("mailAutoSend"))$("mailAutoSend").checked=!!m.autoSend;
    if($("mailPmRemind"))$("mailPmRemind").checked=(m.pmRemind!==false);   // ไม่ได้ตั้ง = เปิดไว้
    if($("mailWeekly"))$("mailWeekly").checked=(m.weeklyAlert!==false);
    if($("rptAttach"))$("rptAttach").checked=!!m.reportAttach;
    if($("rptSave"))$("rptSave").checked=!!m.reportSave;
    if($("supMonthly"))$("supMonthly").checked=(m.supMonthly!==false);
    if($("navMailOff"))$("navMailOff").classList.toggle("hidden",!!m.enabled);

    fillReportZones(m.reportZones||[], m.reportBrowser);
    $("mailHost").value=m.host||"smtp.gmail.com";
    $("mailPort").value=m.port||587;
    $("mailSecure").checked=!!m.secure;
    $("mailUser").value=m.user||"";
    $("mailTo").value=m.to||"";
    if($("mailSupTo"))$("mailSupTo").value=m.supTo||"";
    renderMailZoneRows(m.zones||[], m.zoneTo||{}, m.staff||[]);
    renderMailSendGrid(m.zones||[], m.resolved||{});
    $("mailPass").placeholder=m.hasPass?"บันทึกไว้แล้ว - เว้นว่างถ้าไม่เปลี่ยน":"รหัส App Password 16 หลัก";
    // เดาผู้ให้บริการจาก host ที่บันทึกไว้
    const h=(m.host||"").toLowerCase();
    $("mailProvider").value = h.includes("gmail")?"gmail" : (h.includes("office365")||h.includes("outlook"))?"outlook" : (m.host?"custom":"gmail");
    applyMailProvider();
  }catch{}
}
/* หัวหน้า / Supervisor ที่ใส่อีเมลไว้แล้ว — ให้เห็นว่าเมลแต่ละรอบไปถึงใคร (อีเมลรายคนกรอกที่หัวข้อ ผู้ใช้) */
function renderMailStaff(list){
  const box=$("mailStaff"); if(!box)return;
  const row=(sup)=>{
    const L=list.filter((x)=>!!x.supervisor===sup);
    const who=L.length?L.map((x)=>`<span class="adm-chip" title="${escapeHtml(x.email)}">${escapeHtml(x.name)}</span>`).join("")
      :`<span class="adm-none">ยังไม่มีใครใส่อีเมล</span>`;
    return `<div class="adm-staff-row"><b>${sup?"Supervisor":"หัวหน้า"}</b><div>${who}</div></div>`;
  };
  box.innerHTML=row(false)+row(true)+`<p class="mail-note">ใส่อีเมลรายคนที่หัวข้อ <a href="#users" data-go="users">ผู้ใช้</a> — ช่องอีเมลอยู่ในการ์ดของแต่ละคน</p>`;
}
/* ---------- ผู้รับเมลแยกตามพื้นที่ ----------
 * เว้นว่าง = ใช้ช่อง "ส่งหา" ด้านบน (ที่อยู่กลาง) — พฤติกรรมเดิมทุกอย่าง
 * กรอกเมื่อต้องการให้เมลของพื้นที่นั้นไปหาคนดูแลเองคนอื่น */
let mailZones=[];      // รายชื่อพื้นที่ล่าสุดจาก /api/mail-settings (ใช้วาดทั้ง 2 ตาราง)
function renderMailZoneRows(zones, zoneTo, staff){
  mailZones=Array.isArray(zones)?zones:[];
  const box=$("mailZoneRows"); if(!box)return;
  /* ตารางเดียวทั้งสองยศ (28 ก.ย. 2026) — หน้างาน: "ผู้รับของพื้นที่ทำมาทำไม มันควรทำด้วยกัน · ตารางไม่แสดงเต็ม ๆ"
   * ใต้ช่องของแต่ละยศบอกด้วยว่ามีอีเมลรายคนของใครส่งเพิ่มให้เอง (อีเมลรายคนใส่ที่หน้า ผู้ใช้) */
  const people=(code,sup)=>(staff||[]).filter((p)=>!!p.supervisor===sup&&((p.zones||[]).includes(code)||(p.zones||[]).includes("ALL")));
  const chips=(L)=>L.length?`<div class="rc-staff">+ ${L.map((p)=>`<span title="${escapeHtml(p.email)}">${escapeHtml(p.name)}</span>`).join(" · ")}</div>`:"";
  const inp=(attr,c,v,ph)=>`<input type="text" ${attr}="${c}" autocomplete="off" autocorrect="off" spellcheck="false" name="dcm_${attr}_${c}" placeholder="${ph}" value="${escapeHtml(v||"")}" />`;
  box.innerHTML=mailZones.map((z)=>{
    const v=zoneTo[z.code]||{}, c=escapeHtml(z.code);
    return `<tr>
      <td><b>${escapeHtml((z.name||z.code).toUpperCase())}</b></td>
      <td data-l="หัวหน้า · รายอาทิตย์">${inp("data-mailzone-to",c,v.to,"ใช้แถวทุกพื้นที่")}${chips(people(z.code,false))}</td>
      <td data-l="cc">${inp("data-mailzone-cc",c,v.cc,"—")}</td>
      <td data-l="Supervisor · รายเดือน">${inp("data-mailzone-sup",c,v.sup,"ใช้แถวทุกพื้นที่")}${chips(people(z.code,true))}</td>
    </tr>`;
  }).join("");
}
function collectMailZoneRows(){
  const out={};
  const put=(code,k,val)=>{ if(!val)return; (out[code]=out[code]||{})[k]=val; };
  document.querySelectorAll("[data-mailzone-to]").forEach((el)=>put(el.dataset.mailzoneTo,"to",el.value.trim()));
  document.querySelectorAll("[data-mailzone-cc]").forEach((el)=>put(el.dataset.mailzoneCc,"cc",el.value.trim()));
  document.querySelectorAll("[data-mailzone-sup]").forEach((el)=>put(el.dataset.mailzoneSup,"sup",el.value.trim()));
  return out;
}
/* ---------- ตารางส่งเองตอนนี้ ----------
 * 1 แถว = 1 พื้นที่ + บอกด้วยว่าเมลจะไปเข้ากล่องของใคร (ผู้รับของพื้นที่นั้น หรือที่อยู่กลาง)
 * ปุ่มทุกตัวใช้ data-act/data-zone แล้วให้ onMailSendClick จัดการทีเดียว */
const MAIL_ACTS=[
  {act:"test",   label:"ทดสอบ",       hint:"เช็คว่าส่งออกได้ไหม"},
  {act:"link",   label:"ลิงก์ Approve", hint:"ให้หัวหน้าเข้ามากดอนุมัติ"},
  {act:"pm",     label:"เตือน PM",     hint:"เครื่องที่ยังทำ PM ไม่ครบ"},
  {act:"weekly", label:"สรุปสัปดาห์",  hint:"อะไหล่ใกล้หมด + งานค้าง"},
  // เมลสั่งซื้ออะไหล่ส่งตอนกดสั่งซื้อจริงเท่านั้น — ที่นี่จึงมีแต่ปุ่มดูตัวอย่าง
  {act:"sup",    label:"สรุปเดือน",     hint:"ถึง Supervisor · เดือนก่อน"},
  {act:"spare",  label:"สั่งซื้ออะไหล่", hint:"ดูตัวอย่างได้อย่างเดียว", seeOnly:true},
];
function renderMailSendGrid(zones, resolved){
  const box=$("mailSendGrid"); if(!box)return;
  const head=`<div class="msg-row msg-head"><div class="msg-zone">พื้นที่ / ผู้รับ</div>`+
    MAIL_ACTS.map((a)=>`<div class="msg-act"><b>${escapeHtml(a.label)}</b><em>${escapeHtml(a.hint)}</em></div>`).join("")+`</div>`;
  const who=(r)=>{
    if(!r)return "ส่งตามตารางผู้รับของแต่ละพื้นที่";
    const L=r.leader||"— ยังไม่ได้ตั้ง —", S=r.sup||"— ยังไม่ได้ตั้ง —";
    return `หัวหน้า: ${L}${r.cc?" · cc "+r.cc:""}\nSupervisor: ${S}`;
  };
  const row=(name,sub,zone)=>`<div class="msg-row">
      <div class="msg-zone"><b>${escapeHtml(name)}</b><em>${escapeHtml(sub)}</em></div>`+
    MAIL_ACTS.map((a)=>`<div class="msg-act"><span class="msg-mlabel">${escapeHtml(a.label)}</span><div class="msg-pair">
        <button type="button" class="mini-btn msg-see" data-see="${a.act}" data-zone="${escapeHtml(zone)}" title="ดูตัวอย่าง (ไม่ส่งจริง)">ดู</button>
        ${a.seeOnly?"":`<button type="button" class="mini-btn" data-act="${a.act}" data-zone="${escapeHtml(zone)}">ส่ง<span class="msg-btn-label"> ${escapeHtml(a.label)}</span></button>`}
      </div></div>`).join("")+
    `</div>`;
  let html=head+row("ทุกพื้นที่",who(null),"ALL");
  (zones||[]).forEach((z)=>{ html+=row((z.name||z.code).toUpperCase(), who((resolved||{})[z.code]), z.code); });
  box.innerHTML=html;
}
// จับคลิกปุ่มในตารางส่งเอง
async function onMailSendClick(e){
  // ปุ่ม "ดู" — เปิดตัวอย่างเมลในแท็บใหม่ ไม่มีเมลออกไปหาใคร
  const see=e.target.closest("button[data-see]");
  if(see){
    const z=see.dataset.zone;
    // เปิดหน้า mailpreview.html (URL จริง refresh ได้) — หน้านั้นค่อยยิง API พร้อม token เอง
    // (แท็บที่เปิดด้วย window.open จะได้ sessionStorage ติดไปด้วย) — token จึงไม่โผล่ใน URL
    window.open(`/mail-preview?type=${encodeURIComponent(see.dataset.see)}`+
                (z&&z!=="ALL"?`&zone=${encodeURIComponent(z)}`:""),"_blank");
    return;
  }
  const btn=e.target.closest("button[data-act]"); if(!btn)return;
  const act=btn.dataset.act, zone=btn.dataset.zone;
  const zoneLabel=zone==="ALL"?"ทุกพื้นที่":zone;
  const msg=$("mailMsg");
  const say=(t,c)=>{ if(msg){msg.textContent=t;msg.style.color=c||"";} };

  // สรุปสัปดาห์: ให้ดูก่อนว่ามีอะไรจะส่ง
  if(act==="weekly"){
    let p=null;
    try{ p=await api("/api/weekly-alert/preview"+(zone==="ALL"?"":"?zone="+encodeURIComponent(zone))); }catch{}
    if(p){
      const ok=await niceConfirm({icon:"📋",title:`ส่งสรุปสัปดาห์ — ${zoneLabel}`,
        message:`อะไหล่หมด ${p.out} รายการ · ใกล้หมด ${p.low} รายการ · งานค้างในกะ ${p.issues} เรื่อง\n\nส่งเมลเลยไหม?`,
        okText:"ส่งเลย",cancelText:"ยกเลิก"});
      if(!ok)return;
    }
  }

  await saveMailSettings(true);          // ใช้ค่าล่าสุดเสมอ (เงียบ ๆ ไม่ต้องขึ้นข้อความซ้อน)
  document.querySelectorAll("#mailSendGrid button").forEach((b)=>b.disabled=true);
  say(`กำลังส่ง ${MAIL_ACTS.find((a)=>a.act===act).label} — ${zoneLabel}…`,"var(--muted)");
  const url={test:"/api/mail-test",link:"/api/mail-send-link",pm:"/api/pm/remind-now",weekly:"/api/weekly-alert/send",sup:"/api/mail-send-sup"}[act];
  let r;
  try{
    r=await api(url,{method:"POST",headers:{"Content-Type":"application/json"},
                     body:JSON.stringify(zone==="ALL"?{}:{zone})});
  }catch{ r={ok:false,error:"หมดเวลารอ"}; }
  document.querySelectorAll("#mailSendGrid button").forEach((b)=>b.disabled=false);

  if(r&&r.ok&&r.skipped){ say(`ไม่ได้ส่ง — ${r.reason||"ไม่มีอะไรต้องส่ง"} (${zoneLabel})`,"var(--warn)"); return; }
  if(r&&r.ok){
    let detail="";
    if(act==="test"&&r.to)detail=` → ${r.to}`;
    else if(r.zones&&r.zones.length)detail=` → ${r.zones.join(" / ")}`;
    say(`✓ ส่งแล้ว: ${MAIL_ACTS.find((a)=>a.act===act).label}${detail}`,"var(--ok)");
  }else{
    say(`ส่งไม่สำเร็จ: ${(r&&r.error)||"ไม่ทราบสาเหตุ"}`,"var(--bad)");
  }
}

/* ส่งสรุปประจำเดือน (Supervisor) ไปที่อีเมลที่พิมพ์ที่เดียว — ไว้ดูหน้าตาก่อน ไม่ส่งถึงผู้รับจริง (28 ก.ย. 2026)
 * ทุกพื้นที่ที่มีใบ Daily รวมเป็นฉบับเดียว + แนบ PDF พื้นที่ละไฟล์ (สร้าง PDF ราวพื้นที่ละ 5-10 วินาที) */
async function mailTrySend(){
  const to=($("mailTryTo").value||"").trim(), msg=$("mailMsg"), btn=$("mailTrySend");
  const say=(t,c)=>{ if(msg){msg.textContent=t;msg.style.color=c||"";} };
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)){ say("ใส่อีเมลให้ถูกรูปแบบก่อน","var(--bad)"); $("mailTryTo").focus(); return; }
  btn.disabled=true; say("กำลังสร้างรายงานและส่งไปที่ "+to+" … (พื้นที่ละราว 5-10 วินาที)","var(--muted)");
  let r; try{ r=await api("/api/mail-send-sup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({to})}); }catch{ r={ok:false,error:"หมดเวลารอ"}; }
  btn.disabled=false;
  if(r&&r.ok&&!r.skipped) say("ส่งตัวอย่างแล้ว → "+to+(r.zones?" ("+r.zones.join(", ")+")":""),"var(--ok)");
  else if(r&&r.skipped) say("ไม่ได้ส่ง — "+(r.reason||""),"var(--warn)");
  else say("ส่งไม่สำเร็จ: "+((r&&r.error)||"ไม่ทราบสาเหตุ"),"var(--bad)");
}
async function saveMailSettings(quiet){
  const provider=$("mailProvider").value;
  // gmail/outlook เติม host/port ให้อัตโนมัติ
  if(provider!=="custom"){ const pre=MAIL_PRESETS[provider]; $("mailHost").value=pre.host; $("mailPort").value=pre.port; $("mailSecure").checked=pre.secure; }
  const body={
    enabled:$("mailEnabled").checked,
    autoSend:$("mailAutoSend")?$("mailAutoSend").checked:false,
    pmRemind:$("mailPmRemind")?$("mailPmRemind").checked:true,
    weeklyAlert:$("mailWeekly")?$("mailWeekly").checked:true,
    reportAttach:$("rptAttach")?$("rptAttach").checked:undefined,
    reportSave:$("rptSave")?$("rptSave").checked:undefined,
    supMonthly:$("supMonthly")?$("supMonthly").checked:undefined,
    host:$("mailHost").value.trim(),
    port:+$("mailPort").value||587,
    secure:$("mailSecure").checked,
    user:$("mailUser").value.trim(),
    to:$("mailTo").value.trim(),
    supTo:$("mailSupTo")?$("mailSupTo").value.trim():undefined,
    zoneTo:collectMailZoneRows(),
  };
  const pw=$("mailPass").value;
  if(pw)body.pass=pw;
  const msg=$("mailMsg");
  if(!quiet){msg.textContent="กำลังบันทึก...";msg.style.color="var(--muted)";}
  try{
    await api("/api/mail-settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    if(!quiet){msg.textContent="✓ บันทึกแล้ว";msg.style.color="var(--ok)";}
    $("mailPass").value="";
    await loadMailSettings();
  }catch(e){ if(!quiet){msg.textContent="บันทึกไม่สำเร็จ";msg.style.color="var(--bad)";} }
}
/* ---------- รายงานสรุป Daily + PM (PDF) — 25 ก.ย. 2026 ----------
 * ดู/ดาวน์โหลดด้วย fetch + token แล้วเปิดเป็น blob — ไม่เอา token ใส่ URL (แบบเดียวกับหน้าดูตัวอย่างเมล) */
function fillReportZones(zones, hasBrowser){
  const sel=$("rptZone"); if(!sel)return;
  const cur=sel.value;
  sel.innerHTML=zones.map((z)=>`<option value="${escapeHtml(z)}">${escapeHtml(z)}</option>`).join("");
  if(cur&&zones.includes(cur))sel.value=cur;
  if(!hasBrowser)rptMsg("⚠ ไม่พบ Edge/Chrome บนเครื่อง server — ไฟล์ที่ได้จะเป็น .html แทน PDF","var(--warn)");
}
function rptMsg(t,c){ const m=$("rptMsg"); if(m){m.textContent=t;m.style.color=c||"var(--muted)";} }
function rptUrl(fmt){
  const q=new URLSearchParams({zone:$("rptZone").value,format:fmt});
  if($("rptMonth").value)q.set("month",$("rptMonth").value);
  return "/api/report/summary?"+q.toString();
}
async function rptFetch(fmt){
  if(!$("rptZone").value){rptMsg("ยังไม่มีพื้นที่ที่มีเครื่อง","var(--bad)");return null;}
  const r=await fetch(rptUrl(fmt),{headers:{"x-auth-token":authToken}});
  if(!r.ok){ let e="สร้างรายงานไม่สำเร็จ"; try{e=(await r.json()).error||e;}catch{} rptMsg(e,"var(--bad)"); return null; }
  return r.blob();
}
async function rptView(){
  const w=window.open("","_blank");   // เปิดก่อนรอ ไม่งั้นเบราว์เซอร์บล็อกป๊อปอัป
  rptMsg("กำลังสร้างรายงาน…");
  const b=await rptFetch("html");
  if(!b){ if(w)w.close(); return; }
  const url=URL.createObjectURL(b);
  if(w)w.location.href=url; else location.href=url;
  rptMsg("");
}
async function rptPdf(){
  const btn=$("rptPdf"); btn.disabled=true; rptMsg("กำลังสร้าง PDF… (ราว 5-10 วินาที)");
  try{
    const b=await rptFetch("pdf"); if(!b)return;
    const a=document.createElement("a"); a.href=URL.createObjectURL(b);
    a.download="Summary "+$("rptZone").value+".pdf"; document.body.appendChild(a); a.click(); a.remove();
    rptMsg("✓ ดาวน์โหลดแล้ว","var(--ok)");
  }finally{ btn.disabled=false; }
}
async function rptSaveNow(){
  const btn=$("rptSaveNow"); btn.disabled=true; rptMsg("กำลังสร้างและเก็บทุกพื้นที่… (พื้นที่ละราว 5 วินาที)");
  try{
    const r=await api("/api/report/save-now",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
    const res=r.results||[];
    if(r.error){rptMsg(r.error,"var(--bad)");return;}
    const bad=res.filter((x)=>!x.ok);
    rptMsg(bad.length?`เก็บได้ ${res.length-bad.length}/${res.length} พื้นที่ — ${bad[0].zone}: ${bad[0].error}`:`✓ เก็บแล้ว ${res.length} พื้นที่`, bad.length?"var(--bad)":"var(--ok)");
  }finally{ btn.disabled=false; }
}
async function loadNetExport(){
  try{ const n=await api("/api/net-export");
    if($("netEnabled"))$("netEnabled").checked=!!n.enabled;
    if($("netPath"))$("netPath").value=n.path||"";
  }catch{}
}
async function saveNetExport(){
  const msg=$("netMsg");msg.textContent="กำลังบันทึก...";msg.style.color="var(--muted)";
  try{
    const r=await api("/api/net-export",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({enabled:$("netEnabled").checked,path:$("netPath").value.trim()})});
    /* ⚠ เดิมขึ้น "✓ บันทึกแล้ว" ทุกครั้งโดยไม่ดูคำตอบ — server ปฏิเสธ (ไม่ใช่ผู้ดูแล/หมดเวลา) ก็ยังขึ้นสำเร็จ
     * หน้างานติ๊กปิด Auto-Export แล้วนึกว่าปิดแล้ว แต่ในระบบยังเปิดอยู่ (เจอ 15 ก.ย. 2026)
     * ตอนนี้เชื่อค่าที่ server ตอบกลับมาเท่านั้น แล้วตั้งช่องติ๊กตามของจริง */
    if(!r||r.error)throw new Error((r&&r.error)||"");
    if($("netEnabled"))$("netEnabled").checked=!!r.enabled;
    msg.textContent=r.enabled?"✓ บันทึกแล้ว — Auto-Export เปิดอยู่":"✓ บันทึกแล้ว — Auto-Export ปิดอยู่";msg.style.color="var(--ok)";
  }catch(e){msg.textContent="บันทึกไม่สำเร็จ"+(e&&e.message?" — "+e.message:"");msg.style.color="var(--bad)";}
}
/* ⚠ ปุ่มนี้กดซ้ำไม่ได้ระหว่างที่ยังรันอยู่ — ปิดปุ่มไว้เลย
 * ฝั่งเซิร์ฟเวอร์มีตัวกันรันซ้อนอีกชั้น (netExportBusy ใน server.js) กดซ้ำจะได้
 * ผลของรอบเดิมกลับมาพร้อม joined:true ไม่ใช่รันชุดใหม่ ตรงนี้แค่กันไม่ให้กดตั้งแต่แรก */
async function netExportNow(){
  const msg=$("netMsg"), btn=$("netExportNow");
  await saveNetExport();
  if(btn){btn.disabled=true;btn.style.opacity=".55";}
  msg.textContent="กำลัง Export ไป Network… (อาจใช้เวลาสักครู่)";msg.style.color="var(--muted)";
  try{
    const r=await api("/api/net-export-now",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
    if(r.ok){
      const pm=r.pm&&r.pm.ok?` · PM ทั้งเล่ม ✓`:(r.pm&&r.pm.error?` · PM ไม่สำเร็จ (${r.pm.error})`:"");
      const j=r.joined?" (รอบที่กำลังรันอยู่แล้ว ไม่ได้เริ่มรอบใหม่)":"";
      msg.textContent=`✓ Export สำเร็จ Daily ${r.count}/${r.total} เครื่อง${pm}${j}`;msg.style.color="var(--ok)";
    }
    else{msg.textContent="ไม่สำเร็จ: "+(r.error||"");msg.style.color="var(--bad)";}
  }catch(e){msg.textContent="ไม่สำเร็จ (หมดเวลารอ)";msg.style.color="var(--bad)";}
  finally{if(btn){btn.disabled=false;btn.style.opacity="";}}
}

/* เมลแนบไฟล์ Excel (zip ทุกเครื่องในรอบ 15 วัน) — **ซ่อนไว้ ไม่ได้ใช้งาน**
 * ไม่มีปุ่มไหนเรียกฟังก์ชันนี้ และตัวจับเวลาฝั่งเซิร์ฟเวอร์ก็ส่งแค่ "ลิงก์ Approve"
 * ไม่ได้ส่งไฟล์แนบ — เก็บโค้ดไว้เผื่อวันหลังอยากเปิดใช้ อย่าลบ
 * เปิดใช้: เพิ่มปุ่ม id="mailSendNow" ในตาราง แล้วผูก onclick มาที่นี่ */
async function mailSendNow(){
  const msg=$("mailMsg");
  await saveMailSettings();
  msg.textContent="⏳ กำลังสร้างไฟล์และส่งเมล...";msg.style.color="var(--muted)";
  try{
    const r=await api("/api/mail-send-now",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
    if(r.ok){msg.textContent=`✓ ส่งสำเร็จ (${r.count} เครื่อง, ${r.sizeMB||"?"} MB) เช็คกล่องอีเมล`;msg.style.color="var(--ok)";}
    else{msg.textContent="ส่งไม่สำเร็จ: "+(r.error||"");msg.style.color="var(--bad)";}
  }catch(e){msg.textContent="ส่งไม่สำเร็จ (หมดเวลารอ) ลองใหม่อีกครั้ง";msg.style.color="var(--bad)";}
}

/* ---------- เข้าสู่ระบบ / เริ่มหน้า ---------- */
/* ---------- FIXTURE: Auto-Export + เมลสรุปเดือน (ย้ายมาจากหน้า /fixture 8 ก.ย. 2026) ----------
 * ⚠ ไม่ได้ย้าย "ข้อมูล" ไปไหน ยังใช้ API เดิม /api/fixture/settings?zone= ที่เดียว
 *   หน้า /fixture ก็ยังตั้งได้เหมือนเดิม — ที่นี่แค่เอามารวมไว้ให้ผู้ดูแลไม่ต้องเปิดหลายที่
 * ⚠ POST ต้องใส่รหัสแอดมิน (adminPwOK ฝั่ง server) จึงถามครั้งเดียวตอนกดบันทึก
 *   แล้วยิงทีละพื้นที่ ไม่ถามซ้ำรายพื้นที่ */
let fxMailZones=[];
async function loadFixtureMail(){
  const box=$("fxMailRows"); if(!box)return;
  let zones=[];
  try{ const z=await api("/api/zones"); zones=(z&&(z.zones||z))||[]; }catch{}
  // เฉพาะพื้นที่ที่ใช้ระบบ fixture (ดู systems ของแต่ละพื้นที่ใน server.js)
  const fxZones=zones.filter((z)=>Array.isArray(z.systems)&&z.systems.includes("fixture"));
  if(!fxZones.length){ box.innerHTML='<p class="mail-note">ยังไม่มีพื้นที่ไหนใช้ระบบ FIXTURE</p>'; return; }
  const rows=[];
  for(const z of fxZones){
    let st=null;
    try{ st=await api("/api/fixture/settings?zone="+encodeURIComponent(z.code)); }catch{}
    if(!st||st.error)continue;
    rows.push({code:z.code,name:(z.name||z.code),st});
  }
  fxMailZones=rows;
  box.innerHTML=rows.map((r)=>`<div class="fxm-row" data-z="${escapeHtml(r.code)}">
    <div class="fxm-name">${escapeHtml(String(r.name).toUpperCase())}</div>
    <div class="fxm-fields">
      <label class="fxm-chk"><input type="checkbox" data-fx="auto"${r.st.autoExport?" checked":""} /> Auto-Export สิ้นเดือน</label>
      <label class="fxm-chk"><input type="checkbox" data-fx="mail"${r.st.autoMail?" checked":""} /> เมลสรุปประจำเดือน</label>
      <input type="text" data-fx="to" placeholder="${escapeHtml(r.st.mailFallback||"ส่งหา — เว้นว่าง = ใช้ที่อยู่กลาง")}" value="${escapeHtml(r.st.mailTo||"")}" />
      <input type="text" data-fx="cc" placeholder="cc (ถ้ามี)" value="${escapeHtml(r.st.mailCc||"")}" />
      <button type="button" class="mini-btn" data-fxsend="${escapeHtml(r.code)}">ส่งสรุปเดี๋ยวนี้</button>
    </div>
    <div class="fxm-hint">${r.st.netOn?"":'<b class="warn">Auto-Export ปิดอยู่ทั้งระบบ</b> · '}${r.st.mailReady?"":'<b class="warn">ยังไม่ได้ตั้ง SMTP</b> · '}ปลายทาง: ${r.st.netPath?escapeHtml(r.st.netPath):"<i>ยังไม่ได้ตั้ง</i>"}</div>
  </div>`).join("");
  box.querySelectorAll("[data-fxsend]").forEach((b)=>{ b.onclick=()=>fixtureMailNow(b.dataset.fxsend,b); });
}
// ถามรหัสแอดมินครั้งเดียว (ใช้กล่องเดียวกับที่หน้าอื่นใช้ไม่ได้ เพราะหน้านี้ไม่ได้โหลด ui.js)
function askAdminPw(title){
  return new Promise((resolve)=>{
    const box=document.createElement("div");
    box.className="nice-modal";
    box.innerHTML=`<div class="nice-card"><div class="nice-head"><span class="nice-icon">🔑</span>
      <span class="nice-title">${escapeHtml(title||"ใส่รหัสแอดมิน")}</span></div>
      <div class="nice-msg"><input type="password" id="apwIn" class="nice-input" placeholder="รหัสแอดมิน"
        style="width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:8px;font-size:15px" /></div>
      <div class="nice-btns"><button class="nice-cancel">ยกเลิก</button><button class="nice-ok">ตกลง</button></div></div>`;
    document.body.appendChild(box);
    const inp=box.querySelector("#apwIn"); setTimeout(()=>inp.focus(),50);
    const done=(v)=>{ box.remove(); resolve(v); };
    box.querySelector(".nice-cancel").onclick=()=>done(null);
    box.querySelector(".nice-ok").onclick=()=>done(inp.value);
    inp.onkeydown=(e)=>{ if(e.key==="Enter")done(inp.value); if(e.key==="Escape")done(null); };
    box.onclick=(e)=>{ if(e.target===box)done(null); };
  });
}
async function saveFixtureMail(){
  const msg=$("fxMailMsg"); if(msg)msg.textContent="";
  const pw=await askAdminPw("ใส่รหัสแอดมินเพื่อบันทึกการตั้งค่า FIXTURE");
  if(pw===null)return;
  let ok=0,fail=0;
  for(const row of document.querySelectorAll(".fxm-row")){
    const z=row.dataset.z;
    const g=(k)=>row.querySelector(`[data-fx="${k}"]`);
    const r=await api("/api/fixture/settings?zone="+encodeURIComponent(z),{method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({password:pw,autoExport:g("auto").checked,autoMail:g("mail").checked,
        mailTo:g("to").value.trim(),mailCc:g("cc").value.trim()})});
    if(r&&!r.error)ok++; else fail++;
  }
  if(msg){ msg.textContent=fail?`บันทึกได้ ${ok} · ไม่สำเร็จ ${fail} (รหัสแอดมินถูกไหม)`:`บันทึกแล้ว ${ok} พื้นที่`;
    msg.className="mail-msg"+(fail?" err":" ok"); }
}
async function fixtureMailNow(zone,btn){
  const msg=$("fxMailMsg"); if(msg){ msg.textContent=""; }
  const pw=await askAdminPw("ใส่รหัสแอดมินเพื่อส่งเมลสรุป "+zone);
  if(pw===null)return;
  const old=btn.textContent; btn.disabled=true; btn.textContent="กำลังส่ง…";
  const d=new Date();
  const r=await api("/api/fixture/mail-now?zone="+encodeURIComponent(zone),{method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({password:pw,year:d.getFullYear(),month:d.getMonth()+1})});
  btn.disabled=false; btn.textContent=old;
  if(msg){ msg.textContent=(r&&!r.error)
    ? `ส่ง ${zone} ไปที่ ${r.to} แล้ว · ครบ ${r.done} · ไม่ครบ ${r.partial} · ยังไม่เริ่ม ${r.none}`
    : `ส่ง ${zone} ไม่สำเร็จ — ${(r&&r.error)||"ตรวจรหัสแอดมิน/ผู้รับ/SMTP"}`;
    msg.className="mail-msg"+((r&&!r.error)?" ok":" err"); }
}

async function approveAllPending(list){
  const nm=(u)=>u.displayName||u.username;
  const ok=await niceConfirm({icon:"✅",title:`อนุมัติ ${list.length} คนเป็นสมาชิก?`,
    message:"ทุกคนจะบันทึกใบเช็คได้ในพื้นที่ที่สมัครไว้ · บัญชี Production ไม่รวมในนี้ (อนุมัติทีละการ์ด)",
    items:list.map((u)=>`${nm(u)} · ${u.zone||""}`),okText:"อนุมัติทั้งหมด",cancelText:"ยกเลิก"});
  if(!ok)return;
  const btn=$("approveAllBtn"); if(btn)btn.disabled=true;
  const fail=[];
  for(const u of list){
    const r=await api(`/api/users/${encodeURIComponent(u.username)}/role`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({role:"member"})});
    if(!r||!r.ok)fail.push(`${nm(u)} — ${(r&&r.error)||"ไม่สำเร็จ"}`);
  }
  if(fail.length)niceAlert({title:`อนุมัติไม่สำเร็จ ${fail.length} คน`,message:fail.join(" · ")});   // niceAlert ของหน้านี้ไม่มี items
  renderUsers();
}

/* ---------- ความพร้อมพื้นที่ (17 พ.ย. 2026) ----------
 * หน้างาน: "จะเตรียมข้อมูลของแต่ละโซนเอาไว้" — ข้อมูลจาก GET /api/zones/ready (server.js ใต้ /api/zones/check)
 * server ส่งตัวเลขดิบ · ข้อความ "ยังขาดอะไร" แต่งที่นี่ (คำแปลอยู่ใน i18n-dict.js) ยกเว้น problems ที่มาจาก zoneCheck ตอนบูต
 * โหลดทุกครั้งที่เปิดหัวข้อ (ข้อมูลเปลี่ยนตามการใช้งาน) · ⚠ server ไม่ส่งอีเมล/รหัสเครื่อง/ลิงก์ QR มา — อย่าเพิ่ม */
let readyBusy=false;
async function loadReady(){
  const box=$("readyList"), sum=$("readySum"); if(!box||readyBusy)return;
  readyBusy=true;
  try{
    const r=await api("/api/zones/ready");
    if(!r||!r.ok){ box.textContent=(r&&r.error)||"โหลดไม่สำเร็จ"; return; }
    const th=(d)=>{ if(!d)return "—"; const x=new Date(d+"T00:00:00"); return isNaN(x)?d:x.toLocaleDateString("th-TH",{day:"numeric",month:"short"}); };
    const some=(a,n)=>a.length<=n?a.join(", "):a.slice(0,n).join(", ")+` …และอีก ${a.length-n} เครื่อง`;
    let nUse=0,nIdle=0,nTodo=0;
    box.innerHTML=r.zones.map((z)=>{
      const todo=[];
      const hasDaily=z.systems.includes("daily");
      if(z.fixture){
        if(!z.fixtures)todo.push("ยังไม่มีข้อมูล fixture");
      }else if(!z.machines){
        // "ยังไม่มีเครื่องใน MACHINES" มากับ problems ของ zoneCheck อยู่แล้ว ไม่ต้องพูดซ้ำ
      }else{
        if(!z.leaders.length&&!z.sups.length)todo.push("ยังไม่มีหัวหน้า / Supervisor ที่อนุมัติใบของพื้นที่นี้ได้ — ตั้งที่หัวข้อ ผู้ใช้");
        if(!z.members)todo.push("ยังไม่มีสมาชิก (ช่าง) ในพื้นที่นี้");
        if(!z.mail)todo.push("ยังไม่มีผู้รับเมล — ตั้งที่หัวข้อ อีเมลแจ้งเตือน");
        if(z.passcode<z.machines)todo.push(`ตั้งรหัสเครื่องแล้ว ${z.passcode}/${z.machines} เครื่อง`);
        if(z.qr<z.machines)todo.push(`ป้าย QR พร้อมพิมพ์ ${z.qr}/${z.machines} เครื่อง`);
        if(z.pmGeneric)todo.push(`PM ยังเป็นรายการกลาง 5 ข้อ ${z.pmGeneric}/${z.pm} เครื่อง — รอใบ PM จริงของโรงงาน`);
        if(hasDaily&&!z.daily)todo.push("30 วันล่าสุดยังไม่มีใบ Daily เลย");
        else if(hasDaily&&z.unused.length)todo.push(`ไม่มีใครเช็คใน 30 วัน ${z.unused.length} เครื่อง: ${some(z.unused,8)} — ถ้าเลิกใช้แล้วให้ซ่อนเครื่อง`);
        if(z.daily&&z.pending)todo.push(`Daily รออนุมัติ: ${z.pending}`);   // ไม่มีคำว่า "ใบ" เดี่ยว ๆ — dict แปลเป็น "past sheets"
      }
      const tech=z.problems||[];
      const state=z.fixture?(z.fixtures?"use":"none"):!z.machines?"none":z.daily?"use":"idle";
      if(state==="use")nUse++; else if(state==="idle")nIdle++;
      if(todo.length||tech.length)nTodo++;
      const pill={use:["ใช้งานอยู่","ok"],idle:["ยังไม่เริ่มใช้","warn"],none:["ยังไม่มีเครื่อง","off"]}[state];
      const people=[
        z.leaders.length?`หัวหน้า <b>${escapeHtml(z.leaders.join(", "))}</b>`:"หัวหน้า <em>ไม่มี</em>",
        z.sups.length?`Supervisor <b>${escapeHtml(z.sups.join(", "))}</b>`:"",
        `สมาชิก <b>${z.members}</b> คน`,
      ].filter(Boolean).join(" · ");
      const stats=z.fixture
        ?[["fixture",z.fixtures]]
        :[["เครื่อง",z.machines+(z.hidden?` <small>(ซ่อน ${z.hidden})</small>`:"")],
          ["ใบ Daily 30 วัน",z.daily],["เช็คแล้ว",`${z.usedMachines}/${z.machines}`],["รออนุมัติ",z.pending],
          ["ล่าสุด",th(z.last)],["PM",z.pm?(z.pmGeneric?`กลาง ${z.pmGeneric}/${z.pm}`:`${z.pm}`):"—"],
          ["รหัสเครื่อง",`${z.passcode}/${z.machines}`],["ป้าย QR",`${z.qr}/${z.machines}`],["ผู้รับเมล",z.mail?"✓":"✗"]];
      return `<article class="rdy-card rdy-${state}">
        <header class="rdy-h"><span class="rdy-name">${escapeHtml(z.icon)} ${escapeHtml(z.name)}</span><span class="rdy-pill ${pill[1]}">${pill[0]}</span></header>
        ${state==="none"&&!z.fixture?"":`<dl class="rdy-stats">${stats.map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`}
        ${z.fixture||!z.machines?"":`<p class="rdy-people">${people}</p>`}
        ${todo.length||tech.length?`<ul class="rdy-todo">${todo.map((t)=>`<li>${escapeHtml(t)}</li>`).join("")}${tech.map((t)=>`<li class="rdy-tech">${escapeHtml(t)}</li>`).join("")}</ul>`
          :`<p class="rdy-done">✓ ครบแล้ว</p>`}
      </article>`;
    }).join("")+`<p class="rdy-foot">ช่วงที่นับ ${th(r.from)} – ${th(r.to)} · <span class="rdy-tech-key">ตัวเอียง</span> = ของที่ต้องแก้ในโปรแกรม (ตรวจตอนเปิดเซิร์ฟเวอร์ ${r.checkedAt?fmtDateTime(r.checkedAt):"—"})</p>`;
    if(sum)sum.innerHTML=[["พื้นที่ทั้งหมด",r.zones.length],["ใช้งานอยู่",nUse],["ยังไม่เริ่มใช้",nIdle],["ยังมีของขาด",nTodo]]
      .map(([l,n])=>`<div class="ustat"><p class="ustat-n">${n}</p><p class="ustat-l">${l}</p></div>`).join("");
  }catch{ box.textContent="โหลดไม่สำเร็จ"; }
  finally{ readyBusy=false; }
}

/* ---------- เมนูหัวข้อ (จัดใหม่ 28 ก.ย. 2026) ----------
 * หน้างาน: "ระบบหลังบ้านเริ่มรก" — เดิม 7 หัวข้อยาวต่อกันหน้าเดียว ตอนนี้โชว์ทีละหัวข้อ
 * หัวข้อที่เปิดอยู่เก็บใน #hash (กดย้อนกลับของเบราว์เซอร์ได้ · รีเฟรชแล้วอยู่หัวข้อเดิม)
 * ลิงก์ในเนื้อหาที่มี data-go="ชื่อหัวข้อ" พาไปหัวข้อนั้นได้เหมือนกัน */
const SECS=["users","ready","log","mail","export","fixture","xlsform","backup","adminpw"];
function showSec(name){
  if(!SECS.includes(name)||(supMode&&name!=="log"))name="users";
  if(pwForce&&name!=="adminpw"){ name="adminpw"; if(location.hash!=="#adminpw")history.replaceState(null,"","#adminpw"); }
  document.querySelectorAll(".adm-sec").forEach((el)=>el.classList.toggle("on",el.dataset.sec===name));
  document.querySelectorAll("#admNav a[data-sec]").forEach((a)=>{
    const on=a.dataset.sec===name; a.classList.toggle("on",on);
    if(on)a.setAttribute("aria-current","page"); else a.removeAttribute("aria-current");
    if(on&&a.scrollIntoView&&window.matchMedia("(max-width:760px)").matches)a.scrollIntoView({block:"nearest",inline:"center"});
  });
  const main=$("admMain"); if(main)main.scrollTop=0;
  if($("admPick"))$("admPick").value=name;
  if(name==="log")logOpen();
  if(name==="ready")loadReady();
}
// ตัวเลือกของ dropdown มือถือ = ข้อความในเมนูซ้าย (+ ตัวเลขรออนุมัติ / จุดเตือน ถ้ามี) — เรียกซ้ำได้ทุกครั้งที่ป้ายเปลี่ยน
function syncAdmPick(){
  const sel=$("admPick"); if(!sel)return;
  const cur=sel.value;
  sel.innerHTML=[...document.querySelectorAll("#admNav a[data-sec]")].filter((a)=>!supMode||a.dataset.sec==="users"||a.dataset.sec==="log").map((a)=>{
    const lbl=(a.querySelector("span")||a).textContent.trim();
    const badge=a.querySelector("em:not(.hidden)");
    const extra=badge?(badge.textContent.trim()?` (${badge.textContent.trim()})`:" •"):"";
    return `<option value="${a.dataset.sec}">${escapeHtml(lbl+extra)}</option>`;
  }).join("");
  sel.value=cur||((location.hash||"").replace("#","")||"users");
}
function initNav(){
  syncAdmPick();
  if($("admPick"))$("admPick").onchange=(e)=>{ location.hash=e.target.value; };
  // ป้ายบนเมนู (รออนุมัติ / ปิดอยู่ / รหัสตั้งต้น) ถูกเปิด-ปิดทีหลังตอนโหลดข้อมูล — ตามให้ dropdown เห็นด้วย
  // ⚠ เฝ้าเฉพาะลิงก์ในเมนู ไม่ใช่ทั้ง nav — select อยู่ใน nav ด้วย เฝ้าทั้งก้อนแล้ววนไม่จบ (sync เขียน select → observer ยิงซ้ำ)
  if(window.MutationObserver){ const ob=new MutationObserver(syncAdmPick); document.querySelectorAll("#admNav a[data-sec]").forEach((a)=>ob.observe(a,{subtree:true,attributes:true,attributeFilter:["class"],childList:true,characterData:true})); }
  const go=()=>showSec((location.hash||"").replace("#",""));
  window.addEventListener("hashchange",go);
  document.addEventListener("click",(e)=>{
    const a=e.target.closest("a[data-go]"); if(!a)return;
    e.preventDefault(); location.hash=a.dataset.go;
  });
  go();
}
/* ค้นหาผู้ใช้ — 46+ คนแล้ว กวาดตาหาเองไม่ไหว · กรองจากตัวหนังสือในการ์ด + ค่าในช่องชื่อ/อีเมล
 * กลุ่มที่ไม่เหลือใครซ่อนหัวข้อไปด้วย · renderUsers() เรียกซ้ำทุกครั้งที่วาดใหม่ คำค้นจึงไม่หลุด */
function filterUsers(){
  const q=(($("userFind")||{}).value||"").trim().toLowerCase();
  let shown=0;
  document.querySelectorAll("#view-users .ucard-grid").forEach((grid)=>{
    let n=0;
    grid.querySelectorAll(".ucard").forEach((c)=>{
      // ⚠ ไม่เอา textContent ทั้งการ์ด — dropdown สิทธิ์มีคำว่า Supervisor/หัวหน้า ทุกใบ ค้นยศแล้วเจอทุกคน
      const hay=(((c.querySelector(".uinfo")||c).textContent)+" "+[...c.querySelectorAll("input[type=text],input[type=email]")].map((i)=>i.value).join(" ")).toLowerCase();
      const hit=!q||hay.includes(q);
      c.classList.toggle("hidden",!hit); if(hit)n++;
    });
    grid.classList.toggle("hidden",!n);
    const head=grid.previousElementSibling;
    if(head&&head.classList.contains("users-grp"))head.classList.toggle("hidden",!n);
    shown+=n;
  });
  if($("userFindNone"))$("userFindNone").classList.toggle("hidden",!q||shown>0);
}
/* ---------- ประวัติการใช้งาน (15 ต.ค. 2026) — ข้อมูลจาก GET /api/audit (audit.js) ----------
 * เปิดหัวข้อครั้งแรกถึงค่อยโหลด (ไม่ยิงตอนบูตหน้า) · เปลี่ยนตัวกรอง = โหลดใหม่ · "ดูเก่ากว่านี้" ต่อท้ายด้วย before=id
 * ค่าเริ่มต้น 7 วันล่าสุด · ดาวน์โหลด = CSV (มี BOM ให้ Excel อ่านภาษาไทยออก) ตามตัวกรองเดียวกัน สูงสุด 20,000 แถว */
let logRows=[], logMoreId=0, logBooted=false, logTimer=0;
const ROLE_TH={admin:"ผู้ดูแลระบบ",supervisor:"Supervisor",leader:"หัวหน้า",member:"สมาชิก",guest:"ผู้เยี่ยมชม"};
const ymdLocal=(d)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
function initLog(){
  if(!$("sec-log"))return;
  const t=new Date(), f=new Date(t); f.setDate(t.getDate()-6);
  $("logFrom").value=ymdLocal(f); $("logTo").value=ymdLocal(t);
  ["logFrom","logTo","logUser","logCat","logZone","logFail"].forEach((id)=>{ $(id).onchange=()=>loadLog(); });
  $("logQ").oninput=()=>{ clearTimeout(logTimer); logTimer=setTimeout(()=>loadLog(),350); };
  $("logMore").onclick=()=>loadLog(true);
  $("logCsv").onclick=logCsv;
}
function logOpen(){ if(!logBooted){ logBooted=true; loadLog(); } }
function logParams(extra){
  const p=new URLSearchParams();
  const v=(id)=>($(id)&&$(id).value||"").trim();
  if(v("logFrom"))p.set("from",v("logFrom")); if(v("logTo"))p.set("to",v("logTo"));
  if(v("logUser"))p.set("user",v("logUser")); if(v("logCat"))p.set("cat",v("logCat"));
  if(v("logZone"))p.set("zone",v("logZone")); if(v("logQ"))p.set("q",v("logQ"));
  if($("logFail").checked)p.set("fail","1");
  Object.entries(extra||{}).forEach(([k,val])=>p.set(k,val));
  return p.toString();
}
// ตัวเลือก คน / หมวด / พื้นที่ — เติมจากคำตอบ แต่คงค่าที่เลือกไว้
function logFillSelect(id,items,first){
  const sel=$(id), cur=sel.value;
  sel.innerHTML=`<option value="">${first}</option>`+items.map(([v,t])=>`<option value="${escapeHtml(v)}">${escapeHtml(t)}</option>`).join("");
  if(cur&&![...sel.options].some((o)=>o.value===cur))sel.insertAdjacentHTML("beforeend",`<option value="${escapeHtml(cur)}">${escapeHtml(cur)}</option>`);
  sel.value=cur;
}
async function loadLog(more){
  const sum=$("logSum");
  if(!more){ logRows=[]; logMoreId=0; sum.textContent="กำลังโหลด…"; }
  let r=null;
  try{ r=await api("/api/audit?"+logParams(more&&logMoreId?{before:logMoreId}:{})); }catch{}
  if(!r||!r.ok){ sum.textContent="โหลดไม่สำเร็จ — "+((r&&r.error)||"ลองใหม่อีกครั้ง"); return; }
  if(!more){
    logFillSelect("logUser",(r.people||[]).map((p)=>[p.user,(p.name&&p.name!==p.user?p.name+" · ":"")+p.user+" ("+p.n+")"]),"ทุกคน");
    logFillSelect("logCat",(r.cats||[]).map((c)=>[c,c]),"ทุกหมวด");
    if(!settingsZones.length){ try{ settingsZones=await (await fetch("/api/zones")).json(); }catch{} }
    logFillSelect("logZone",settingsZones.map((z)=>[z.code,String(z.name||z.code).toUpperCase()]),"ทุกพื้นที่");
  }
  logRows=logRows.concat(r.rows||[]);
  logMoreId=logRows.length?logRows[logRows.length-1].id:0;
  $("logMore").classList.toggle("hidden",!r.more);
  const nFail=logRows.filter((x)=>!x.ok).length;
  sum.textContent=logRows.length?`${logRows.length.toLocaleString()} รายการ${r.more?" (ยังมีเก่ากว่านี้)":""}${nFail?` · ไม่สำเร็จ ${nFail}`:""}`:"";
  renderLog();
}
function renderLog(){
  const box=$("logList");
  if(!logRows.length){ box.innerHTML=`<p class="adm-empty">ไม่มีประวัติในช่วงนี้</p>`; return; }
  const dayTh=(ts)=>new Date(ts).toLocaleDateString("th-TH",{weekday:"long",day:"numeric",month:"short",year:"numeric"});
  const hm=(ts)=>new Date(ts).toLocaleTimeString("th-TH",{hour:"2-digit",minute:"2-digit"});
  let html="", last="";
  for(const x of logRows){
    const d=dayTh(x.ts);
    if(d!==last){ html+=`<div class="log-day">${escapeHtml(d)}</div>`; last=d; }
    const who=x.name||x.user||"ไม่ได้เข้าสู่ระบบ";
    const sub=[x.name&&x.user&&x.name!==x.user?x.user:"",ROLE_TH[x.role]||"",x.ip].filter(Boolean).join(" · ");
    html+=`<div class="log-row${x.ok?"":" fail"}">
      <div class="log-t" title="${escapeHtml(new Date(x.ts).toLocaleString("th-TH"))}">${hm(x.ts)}</div>
      <div class="log-who" title="${escapeHtml(who+(sub?" · "+sub:""))}"><b>${escapeHtml(who)}</b><small>${escapeHtml(sub)}</small></div>
      <div class="log-what"><span class="log-cat">${escapeHtml(x.cat)}</span><span class="log-act">${escapeHtml(x.action)}</span>${
        x.target?` <span class="log-tg">${escapeHtml(x.target)}</span>`:""}${x.zone?`<span class="log-z">${escapeHtml(x.zone)}</span>`:""}${
        x.detail?`<div class="log-dt">${escapeHtml(x.detail)}</div>`:""}</div>
    </div>`;
  }
  box.innerHTML=html;
}
async function logCsv(){
  const b=$("logCsv"); b.disabled=true; const old=b.textContent; b.textContent="กำลังเตรียม…";
  try{
    const r=await api("/api/audit?"+logParams({limit:20000}));
    if(!r||!r.ok){ niceAlert({title:"ดาวน์โหลดไม่สำเร็จ",message:(r&&r.error)||"ลองใหม่อีกครั้ง"}); return; }
    const q=(v)=>`"${String(v==null?"":v).replace(/"/g,'""')}"`;
    const head=["วันที่","เวลา","ผู้ใช้","ชื่อ","สิทธิ์","หมวด","ทำอะไร","กับอะไร","พื้นที่","ผล","รายละเอียด","เครื่อง (IP)"];
    const lines=[head.map(q).join(",")].concat((r.rows||[]).map((x)=>{ const d=new Date(x.ts);
      return [ymdLocal(d),d.toLocaleTimeString("th-TH",{hour12:false}),x.user,x.name,ROLE_TH[x.role]||x.role,x.cat,x.action,x.target,x.zone,
        x.ok?"สำเร็จ":"ไม่สำเร็จ ("+x.status+")",x.detail,x.ip].map(q).join(","); }));
    const blob=new Blob(["\ufeff"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"});
    const a=document.createElement("a");
    a.href=URL.createObjectURL(blob); a.download=`ประวัติการใช้งาน_${$("logFrom").value||"ทั้งหมด"}_${$("logTo").value||""}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),5000);
    if(r.more)niceAlert({title:"ดาวน์โหลดได้ 20,000 แถวแรก",message:"ช่วงนี้มีมากกว่า 20,000 รายการ — เลือกช่วงวันให้สั้นลงถ้าต้องการครบ"});
  }finally{ b.disabled=false; b.textContent=old; }
}
function showLogin(msg){
  $("gate").classList.remove("hidden");
  $("panel").classList.add("hidden");
  if(msg){ $("gateMsg").textContent=msg; }
}
async function boot(){
  liveSync({ page: "settings" });   // แถบ "มีเวอร์ชันใหม่" อย่างเดียว — ไม่วาดทับฟอร์มที่กำลังแก้ (30 ก.ย. 2026)
  if(!authToken) return showLogin("หน้านี้สำหรับผู้ดูแลระบบ / Supervisor — เข้าสู่ระบบก่อน");
  let me=null;
  try{ me=await api("/api/auth/me"); }catch{}
  if(!me||!me.user) return showLogin("เข้าสู่ระบบหมดอายุ — เข้าใหม่อีกครั้ง");
  user=me.user;
  supMode=user.role!=="admin"&&!!user.supervisor;
  if(user.role!=="admin"&&!supMode) return showLogin('บัญชี "'+(user.name||user.username)+'" ไม่ใช่ผู้ดูแลระบบหรือ Supervisor');
  // ยังใช้รหัสตั้งต้น / โดนรีเซ็ต → ตั้งรหัสใหม่ที่หน้า Daily ก่อน (กล่องตั้งรหัสอยู่ที่นั่น) — 30 ก.ย. 2026
  if(user.mustChangePw) return showLogin('บัญชีนี้ต้องตั้งรหัสผ่านใหม่ก่อน — เปิดหน้า Daily Check (/automation) ระบบจะให้ตั้งรหัสทันที แล้วค่อยกลับมาหน้านี้');
  $("gate").classList.add("hidden");
  $("panel").classList.remove("hidden");
  $("whoami").textContent=user.name||user.username;
  if(supMode){
    // Supervisor: หัวข้อ "ผู้ใช้" อย่างเดียว — ไม่โหลดหัวข้ออื่น (server ปฏิเสธอยู่แล้ว ไม่ต้องยิงให้ error)
    document.body.classList.add("sup-mode");
    if($("whoRole"))$("whoRole").textContent="Supervisor";
    initLog();
    initNav();
    if($("userFind"))$("userFind").oninput=filterUsers;
    renderUsers();
    return;
  }

  // ผูกปุ่มทั้งหมด
  if($("mailProvider"))$("mailProvider").onchange=applyMailProvider;
  if($("mailSendGrid"))$("mailSendGrid").onclick=onMailSendClick;
  if($("mailTrySend"))$("mailTrySend").onclick=mailTrySend;
  if($("mailSave"))$("mailSave").onclick=()=>saveMailSettings();
  if($("netSave"))$("netSave").onclick=saveNetExport;
  if($("netExportNow"))$("netExportNow").onclick=netExportNow;
  if($("rptView"))$("rptView").onclick=rptView;
  if($("rptPdf"))$("rptPdf").onclick=rptPdf;
  if($("rptSaveNow"))$("rptSaveNow").onclick=rptSaveNow;
  // สวิตช์เก็บรายงานอยู่หัวข้อ Auto-Export แต่เก็บในก้อนตั้งค่าเมล — ติ๊กแล้วบันทึกเลย ไม่ต้องหาปุ่ม
  if($("rptSave"))$("rptSave").onchange=async()=>{ await saveMailSettings(true); rptMsg("✓ บันทึกสวิตช์แล้ว","var(--ok)"); };
  if($("backupNow"))$("backupNow").onclick=backupNow;
  if($("apwSave"))$("apwSave").onclick=saveAdminPw;
  if($("cleanGuestBtn"))$("cleanGuestBtn").onclick=cleanGuests;
  if($("readyReload"))$("readyReload").onclick=loadReady;

  if($("fxMailSave"))$("fxMailSave").onclick=saveFixtureMail;
  initLog();
  initNav();
  if($("userFind"))$("userFind").oninput=filterUsers;
  loadMailSettings();
  loadNetExport();
  loadFixtureMail();
  loadBackupStatus();
  loadAdminPwStatus();
  initXlsForm();
  renderUsers();
}

/* ---------- ฟอร์มใบเช็ค Excel: อัปโหลด -> ระบบอ่านโครงให้ -> ตรวจทาน -> บันทึก ----------
 * ตัวเลขทุกช่องในหน้านี้เป็น "เลขแบบ Excel" (แถว/คอลัมน์เริ่มที่ 1) ให้ตรงกับที่เห็นในโปรแกรม
 * ฝั่ง server แปลงเป็น 0-based ก่อนเขียนลง xls_map.json (ดู POST /api/xlsform/save) */
let xfJob = null, xfSheets = [], xfMachineList = [];

function xfColName(n) {                       // 1 -> A, 27 -> AA (ไว้โชว์คู่กับเลขคอลัมน์)
  let s = "", x = +n || 0;
  while (x > 0) { const r = (x - 1) % 26; s = String.fromCharCode(65 + r) + s; x = Math.floor((x - 1) / 26); }
  return s || "-";
}

async function xfLoadList() {
  const box = document.getElementById("xfList");
  if (!box) return;
  try {
    const r = await api("/api/xlsform");
    if (r.error) { box.textContent = r.error; return; }
    xfMachineList = r.machines || [];
    const noForm = xfMachineList.filter((m) => !m.hasForm);
    const zoneOf = {};
    xfMachineList.forEach((m) => { zoneOf[m.code] = m.zone || ""; });
    box.innerHTML =
      (r.templates || []).sort((a, b) => a.tpl.localeCompare(b.tpl)).map((t) => {
        const zs = [...new Set(t.machines.map((c) => zoneOf[c]).filter(Boolean))];
        return `<div>• <b>${escapeHtml(t.tpl)}</b> (${escapeHtml(t.file || "-")}${t.exists ? "" : " — <span style='color:#dc2626'>ไม่พบไฟล์</span>"})
          · ${t.sheets.length} ชีต · ${escapeHtml(zs.join("/") || "-")} · เครื่อง: ${t.machines.map(escapeHtml).join(", ") || "-"}</div>`;
      }).join("") +
      (noForm.length ? `<div style="margin-top:8px">เครื่องที่ยังไม่มีฟอร์ม: <b>${noForm.map((m) => escapeHtml(m.code)).join(", ")}</b></div>` : "") +
      (r.canDetect ? "" : `<div style="margin-top:8px;color:#dc2626">เครื่องนี้อ่านฟอร์มอัตโนมัติไม่ได้ (ต้องเป็น Windows ที่มี Excel)</div>`);
  } catch { box.textContent = "โหลดไม่สำเร็จ"; }
}

function xfRenderSheets() {
  const box = document.getElementById("xfSheets");
  box.innerHTML = xfSheets.map((s, i) => {
    const items = Object.entries(s.itemRow).sort((a, b) => (+a[0]) - (+b[0]));
    return `<div class="mail-row" style="display:block;margin-bottom:10px">
      <label style="display:flex;align-items:center;gap:8px">
        <input type="checkbox" data-xf-use="${i}" ${s.use ? "checked" : ""} />
        <b>ชีต "${escapeHtml(s.name)}"</b> <span class="mail-note">(ลำดับที่ ${s.sheetIndex + 1})</span>
      </label>
      ${(s.notes || []).map((n) => `<div class="mail-note" style="color:#b45309">⚠ ${escapeHtml(n)}</div>`).join("")}
      <div class="bulk-form" style="margin-top:6px">
        <div class="mail-btns" style="flex-wrap:wrap;gap:10px">
          <span>วันที่ <input type="number" data-xf="dayStart" data-i="${i}" value="${s.dayStart}" style="width:60px" />
                ถึง <input type="number" data-xf="dayEnd" data-i="${i}" value="${s.dayEnd}" style="width:60px" /></span>
          <span>คอลัมน์วันแรก <input type="number" data-xf="day1col" data-i="${i}" value="${s.day1col}" style="width:70px" />
                <span class="mail-note">(${xfColName(s.day1col)})</span></span>
          <span>แถวผู้ตรวจรายวัน <input type="number" data-xf="cbRow" data-i="${i}" value="${s.cbRow}" style="width:70px" /></span>
          <span>แถวหัวหน้า (สัปดาห์) <input type="number" data-xf="leaderRow" data-i="${i}" value="${s.leaderRow}" style="width:70px" /></span>
          <span>แถว Supervisor (เดือน) <input type="number" data-xf="monthlyRow" data-i="${i}" value="${s.monthlyRow||0}" style="width:70px" /></span>
        </div>
        <div class="mail-note">
          หัวข้อที่อ่านได้ ${items.length} ข้อ:
          ${items.map(([no, row]) => `ข้อ ${escapeHtml(no)} → แถว ${row}`).join(" · ") || "— ไม่เจอ —"}
        </div>
        <div class="mail-note">
          ${(s.leaderCols || []).length > 1 && (s.leaderCols || []).length < (s.dayEnd - s.dayStart + 1)
            ? `ฟอร์มนี้ตีกล่องหัวหน้าไว้ ${s.leaderCols.length} กล่อง (คอลัมน์ ${s.leaderCols.join(", ")}) — จะลงชื่อกล่องละครั้ง`
            : `ฟอร์มนี้ไม่ได้ตีกล่องหัวหน้า — จะลงชื่อที่กลางสัปดาห์ให้แทน`}
        </div>
      </div>
    </div>`;
  }).join("");

  box.querySelectorAll("[data-xf]").forEach((el) => {
    el.onchange = () => { xfSheets[+el.dataset.i][el.dataset.xf] = +el.value || 0; xfRenderSheets(); };
  });
  box.querySelectorAll("[data-xf-use]").forEach((el) => {
    el.onchange = () => { xfSheets[+el.dataset.xfUse].use = el.checked; };
  });
}

/* แยกหัวข้อตามพื้นที่ — ฟอร์มของแต่ละพื้นที่คนละเล่มกัน ถ้าเรียงรวมกันเฉย ๆ
 * เผลอติ๊กเครื่องข้ามพื้นที่ได้ง่าย (ดูหมายเหตุเรื่อง zone ใน CLAUDE.md) */
function xfRenderMachines() {
  const box = document.getElementById("xfMachines");
  const zones = [];
  xfMachineList.forEach((m) => { const z = m.zone || "-"; if (!zones.includes(z)) zones.push(z); });
  box.innerHTML = zones.map((z) => {
    const mcs = xfMachineList.filter((m) => (m.zone || "-") === z);
    return `<div class="mail-note" style="width:100%;margin:6px 0 2px"><b>${escapeHtml(z)}</b> · ${mcs.length} เครื่อง</div>` +
      mcs.map((m) =>
        `<label class="bulk-chip"><input type="checkbox" data-xf-mc="${escapeHtml(m.code)}" />
      ${escapeHtml(m.name)} <span class="mail-note">(${escapeHtml(m.code)}${m.hasForm ? "" : " · ยังไม่มีฟอร์ม"})</span></label>`).join("");
  }).join("");
}

function initXlsForm() {
  const fileEl = document.getElementById("xfFile");
  const msg = document.getElementById("xfMsg");
  if (!fileEl) return;

  document.getElementById("xfAnalyze").onclick = async () => {
    const f = fileEl.files && fileEl.files[0];
    if (!f) { msg.textContent = "เลือกไฟล์ก่อน"; return; }
    msg.textContent = `กำลังอ่านฟอร์ม… (${(f.size / 1048576).toFixed(1)} MB — ไฟล์ใหญ่อาจใช้เวลาสักครู่)`;
    try {
      const r = await fetch("/api/xlsform/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", "x-file-name": encodeURIComponent(f.name),
                   "x-auth-token": sessionStorage.getItem("dcm_token") || "" },
        body: f,
      });
      const j = await r.json();
      if (!j.ok) { msg.textContent = j.error || "อ่านไม่สำเร็จ"; return; }
      xfJob = j.job;
      // ใช้เฉพาะชีตที่อ่านโครงได้ครบพอจะใช้งาน
      xfSheets = (j.sheets || []).map((s) => ({
        sheetIndex: s.sheetIndex, name: s.name, notes: s.notes || [],
        dayStart: s.dayStart || 1, dayEnd: s.dayEnd || 31, day1col: s.day1col || 0,
        cbRow: s.cbRow || 0, leaderRow: s.leaderRow || 0, monthlyRow: s.monthlyRow || 0, leaderCols: s.leaderCols || [],
        itemRow: (s.items || []).reduce((a, it) => { a[it.no] = it.row; return a; }, {}),
        use: !!(s.day1col && (s.items || []).length),
      }));
      msg.textContent = `อ่านได้ ${xfSheets.length} ชีต`;
      document.getElementById("xfResult").classList.remove("hidden");
      document.getElementById("xfTpl").value = (j.orig || "").replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20);
      xfRenderSheets(); xfRenderMachines();
    } catch (e) { msg.textContent = "อ่านไม่สำเร็จ: " + e.message; }
  };

  document.getElementById("xfCancel").onclick = () => {
    xfJob = null; xfSheets = [];
    document.getElementById("xfResult").classList.add("hidden");
    msg.textContent = "";
  };

  document.getElementById("xfSave").onclick = async () => {
    const sm = document.getElementById("xfSaveMsg");
    const use = xfSheets.filter((s) => s.use);
    const machines = [...document.querySelectorAll("[data-xf-mc]:checked")].map((el) => el.dataset.xfMc);
    if (!use.length) { sm.textContent = "เลือกชีตอย่างน้อย 1 ชีต"; return; }
    if (!machines.length) { sm.textContent = "เลือกเครื่องอย่างน้อย 1 เครื่อง"; return; }
    const tpl = document.getElementById("xfTpl").value.trim();
    if (!tpl) { sm.textContent = "ตั้งรหัสฟอร์มก่อน"; return; }
    const okSave = await niceConfirm({
      icon: "\u{1F4C4}", title: `บันทึกฟอร์มนี้ให้ ${machines.length} เครื่อง?`,
      message: "ไฟล์เดิมที่ชื่อซ้ำจะถูกสำรองไว้ให้ก่อนทับ",
      okText: "บันทึก", cancelText: "ยกเลิก",
    });
    if (!okSave) return;
    sm.textContent = "กำลังบันทึก…";
    const r = await api("/api/xlsform/save", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job: xfJob, tpl, machines, sheets: use }),
    });
    if (r.error) { sm.textContent = r.error; return; }
    sm.textContent = `บันทึกแล้ว — ${r.machines.join(", ")} ใช้ฟอร์ม ${r.file}`;
    document.getElementById("xfResult").classList.add("hidden");
    xfJob = null; xfLoadList();
  };

  xfLoadList();
}

async function doLogin(){
  var u=$("gateUser").value.trim(), p=$("gatePass").value;
  var msg=$("gateMsg");
  if(!u||!p){ msg.textContent="ใส่ชื่อผู้ใช้และรหัสผ่าน"; return; }
  msg.textContent="กำลังเข้าสู่ระบบ…";
  try{
    var res=await fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({username:u,password:p})});
    var r=await res.json();
    if(r&&r.token){ authToken=r.token; sessionStorage.setItem("dcm_token",r.token); boot(); }
    else msg.textContent=(r&&r.error)||"เข้าสู่ระบบไม่สำเร็จ";
  }catch(e){ msg.textContent="เชื่อมต่อเซิร์ฟเวอร์ไม่ได้"; }
}
$("gateBtn").onclick=doLogin;
$("gatePass").addEventListener("keydown",function(e){ if(e.key==="Enter")doLogin(); });
boot();
