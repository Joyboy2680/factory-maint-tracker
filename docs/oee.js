/* ===== OEE Monitor app logic ===== */
const $ = (id) => document.getElementById(id);
let authToken = sessionStorage.getItem("dcm_token") || "";
let currentRole = "guest";
let user = {};
let MACHINES = [], REASONS = [];
let SESSIONS = [];

async function api(url, opt) {
  opt = opt || {};
  opt.headers = Object.assign({}, opt.headers, authToken ? { "x-auth-token": authToken } : {});
  const r = await fetch(url, opt);
  try { return await r.json(); } catch { return {}; }
}
function escapeHtml(s){return (s==null?"":String(s)).replace(/[&<>"']/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function today(){ const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }
function fmtDate(s){ if(!s)return "—"; const d=s.split("-"); return `${+d[2]}/${+d[1]}/${(+d[0])+543}`; }
function mcName(code){ const m=MACHINES.find((x)=>x.code===code); return m?m.name:code; }
function reasonOf(code){ return REASONS.find((r)=>r.code===code)||{code,name:code,color:"#94a3b8"}; }

/* ---------- popup ยืนยัน ---------- */
function oeeConfirm({icon="❓",title="",message="",okText="ตกลง",cancelText="ยกเลิก",danger=false}={}){
  return new Promise((resolve)=>{
    const box=document.createElement("div"); box.className="rv-modal";
    box.innerHTML=`<div class="rv-card"><div class="rv-head"><span class="rv-icon">${icon}</span><span class="rv-title">${escapeHtml(title)}</span></div>
      <div class="rv-msg">${escapeHtml(message).replace(/\n/g,"<br>")}</div>
      <div class="rv-btns">${cancelText===null?"":`<button class="rv-cancel">${escapeHtml(cancelText)}</button>`}<button class="rv-ok${danger?" rv-danger":""}">${escapeHtml(okText)}</button></div></div>`;
    document.body.appendChild(box);
    const done=(v)=>{box.remove();resolve(v);};
    const cb=box.querySelector(".rv-cancel"); if(cb)cb.onclick=()=>done(false);
    box.querySelector(".rv-ok").onclick=()=>done(true);
    box.onclick=(e)=>{if(e.target===box)done(false);};
  });
}

/* ---------- auth ---------- */
const ROLE_LABEL={admin:"ผู้ดูแลระบบ",leader:"หัวหน้า",member:"สมาชิก",guest:"ผู้เยี่ยมชม"};
function canEdit(){ return ["member","leader","admin"].includes(currentRole); }
let canEditGlobal=false;
function isAdmin(){ return currentRole==="admin"; }
function showApp(){ $("loginScreen").classList.add("hidden"); $("app").classList.remove("hidden"); }
function showLogin(){ if($("loginScreen"))$("loginScreen").classList.remove("hidden"); }
function toggleRegister(show){ if($("regBox"))$("regBox").style.display=show?"block":"none"; if($("loginBox"))$("loginBox").style.display=show?"none":"block"; }
function setSession(token,u){ authToken=token; sessionStorage.setItem("dcm_token",token); user={name:u.username,displayName:u.displayName||"",emoji:u.emoji||"",sup:!!u.supervisor}; currentRole=u.role||"guest"; }
function enterApp(){
  canEditGlobal=canEdit();
  document.body.classList.toggle("role-noedit",!canEdit());
  document.body.classList.toggle("role-noadmin",!isAdmin());
  if($("sideName"))$("sideName").innerHTML=`${user.emoji?`${escapeHtml(user.emoji)} `:""}${escapeHtml(user.displayName||user.name||"—")}`;
  if($("sideIP"))$("sideIP").innerHTML=`<span class="role-badge role-${currentRole}">${user&&user.sup?"Supervisor":(ROLE_LABEL[currentRole]||currentRole)}</span>`;
  showApp(); boot();
}
function initLogin(){
  if(authToken){
    api("/api/auth/me").then((r)=>{ if(r&&r.user){ setSession(authToken,r.user); enterApp(); } else { authToken=""; sessionStorage.removeItem("dcm_token"); showLogin(); } }).catch(()=>showLogin());
  } else showLogin();
  if($("loginBtn"))$("loginBtn").onclick=doLogin;
  if($("guestBtn"))$("guestBtn").onclick=doGuest;
  if($("registerBtn"))$("registerBtn").onclick=doRegister;
  if($("showRegister"))$("showRegister").onclick=()=>toggleRegister(true);
  if($("showLogin"))$("showLogin").onclick=()=>toggleRegister(false);
  if($("loginPass"))$("loginPass").addEventListener("keydown",(e)=>{if(e.key==="Enter")doLogin();});
}
async function doLogin(){
  const username=$("loginName").value.trim(), password=$("loginPass").value;
  if(!username){$("loginErr").textContent="กรุณากรอกชื่อผู้ใช้";return;}
  const r=await api("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username,password})});
  if(r.ok){ setSession(r.token,r.user); enterApp(); } else $("loginErr").textContent=r.error||"เข้าสู่ระบบไม่สำเร็จ";
}
async function doGuest(){ const r=await api("/api/auth/guest",{method:"POST"}); if(r.ok){ setSession(r.token,r.user); enterApp(); } }
async function doRegister(){
  const username=$("regName").value.trim(), password=$("regPass").value;
  if(username.length<2||password.length<3){$("regErr").textContent="ชื่อ ≥ 2 ตัว, รหัส ≥ 3 ตัว";return;}
  const r=await api("/api/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username,password})});
  if(r.ok){ $("regErr").style.color="#16a34a"; $("regErr").textContent=r.message||"สมัครแล้ว รออนุมัติ"; setTimeout(()=>toggleRegister(false),2000); }
  else { $("regErr").style.color="#dc2626"; $("regErr").textContent=r.error||"สมัครไม่สำเร็จ"; }
}
async function doLogout(){ try{ await api("/api/auth/logout",{method:"POST"}); }catch{} authToken=""; sessionStorage.removeItem("dcm_token"); location.href="/"; }

/* ---------- theme ---------- */
function initTheme(){
  const apply=(dark)=>{ document.body.classList.toggle("dark",!!dark); const b=$("themeToggle"); if(b)b.textContent=dark?"☀️":"🌙"; try{localStorage.setItem("dcm_theme",dark?"dark":"light");}catch{} };
  let dark=true;
  try{ const s=localStorage.getItem("dcm_theme"); if(s)dark=(s==="dark"); }catch{}
  apply(dark);
  const b=$("themeToggle"); if(b)b.onclick=()=>apply(!document.body.classList.contains("dark"));
}

/* ---------- nav ---------- */
function initNav(){
  document.querySelectorAll(".nav-item").forEach((btn)=>{
    btn.onclick=()=>{
      const v=btn.dataset.view; if(!v)return;
      document.querySelectorAll(".nav-item").forEach((b)=>b.classList.remove("active"));
      btn.classList.add("active");
      document.querySelectorAll(".view").forEach((s)=>s.classList.add("hidden"));
      $("view-"+v).classList.remove("hidden");
      if(v==="dash")renderDash();
      if(v==="sessions")loadSessions();
      if(v==="reasons")renderReasons();
      if(window.matchMedia("(max-width: 860px)").matches) document.querySelector(".sidebar").classList.remove("expanded");
    };
  });
  const mt=$("menuToggle"); if(mt)mt.onclick=()=>{ const sb=document.querySelector(".sidebar"); if(window.matchMedia("(max-width:860px)").matches)sb.classList.toggle("expanded"); else sb.classList.toggle("collapsed"); };
  const ov=$("navOverlay"); if(ov)ov.onclick=()=>document.querySelector(".sidebar").classList.remove("expanded");
  const nc=$("navClose"); if(nc)nc.onclick=()=>document.querySelector(".sidebar").classList.remove("expanded");
  if($("logoutBtn"))$("logoutBtn").onclick=doLogout;
}

/* ---------- SVG gauge วงกลม ---------- */
function gaugeColor(pct){ if(pct>=85)return "#22c55e"; if(pct>=60)return "#f59e0b"; return "#ef4444"; }
function drawGauge(el,pct){
  pct=Math.max(0,Math.min(100,+pct||0));
  const r=54, cx=70, cy=70, circ=2*Math.PI*r;
  const off=circ*(1-pct/100);
  const col=gaugeColor(pct);
  el.innerHTML=`<svg viewBox="0 0 140 140" class="gauge-svg">
    <circle cx="${cx}" cy="${cy}" r="${r}" class="gauge-track"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" class="gauge-fill" stroke="${col}"
      stroke-dasharray="${circ}" stroke-dashoffset="${off}" transform="rotate(-90 ${cx} ${cy})"/>
    <text x="${cx}" y="${cy}" class="gauge-num" fill="${col}">${pct.toFixed(2)}%</text>
  </svg>`;
}

/* ---------- Dashboard ---------- */
async function renderDash(){
  const mc=$("dashMc").value, from=$("dashFrom").value, to=$("dashTo").value;
  $("dashMcName").textContent=mc&&mc!=="ALL"?mcName(mc):"— ทุกเครื่อง —";
  const q=[]; if(mc&&mc!=="ALL")q.push("machine="+encodeURIComponent(mc));
  if(from)q.push("from="+from); if(to)q.push("to="+to);
  const s=await api("/api/oee/summary"+(q.length?"?"+q.join("&"):""));
  if(!s.count){ $("dashEmpty").classList.remove("hidden"); $("dashBody").classList.add("hidden"); return; }
  $("dashEmpty").classList.add("hidden"); $("dashBody").classList.remove("hidden");
  const a=s.avg;
  drawGauge($("gOee"),a.oee); drawGauge($("gAvail"),a.availability);
  drawGauge($("gPerf"),a.performance); drawGauge($("gQual"),a.quality); drawGauge($("gTeep"),a.teep);
  // KPI
  const sessions=await api("/api/oee/sessions"+(q.length?"?"+q.join("&"):""));
  const tHr=sessions.length?Math.round(sessions.reduce((x,z)=>x+(z.calc.targetPerHr||0),0)/sessions.length):0;
  $("kTarget").textContent=tHr||"—";
  $("kTotal").textContent=s.totalPcs.toLocaleString();
  $("kGood").textContent=s.goodPcs.toLocaleString();
  $("kDefect").textContent=s.defectPcs.toLocaleString();
  $("kDown").textContent=Object.values(s.downByReason).reduce((x,z)=>x+z,0);
  // downtime bars
  const entries=Object.entries(s.downByReason).sort((x,z)=>z[1]-x[1]);
  const maxMin=Math.max(1,...entries.map((e)=>e[1]));
  $("downBars").innerHTML=entries.length?entries.map(([code,min])=>{
    const rs=reasonOf(code);
    return `<div class="db-row"><span class="db-name"><span class="db-dot" style="background:${rs.color}"></span>${escapeHtml(rs.name)}</span>
      <div class="db-track"><div class="db-fill" style="width:${min/maxMin*100}%;background:${rs.color}"></div></div>
      <span class="db-min">${min} นาที</span></div>`;
  }).join(""):`<div class="empty-msg">ไม่มีเวลาเครื่องหยุดในช่วงนี้ 🎉</div>`;
  // list
  $("dashList").innerHTML=sessions.slice(0,10).map((z)=>rowSession(z)).join("")||`<div class="empty-msg">—</div>`;
  bindSessionRows("dashList");

  // ===== เฟส 2: กราฟรายชั่วโมง + ตาราง + ควบคุม + การ์ดขวา =====
  // ใช้ session ล่าสุดเป็นตัวหลักแสดง (ถ้าเลือกเครื่องเดียว)
  const latest=sessions[0];
  renderHourly(sessions);
  renderProdTable(sessions);
  renderControl(mc,latest);
  renderSideCards(latest,s);
}

// กราฟผลผลิตรายชั่วโมง (แท่ง output + เส้น OEE%)
function renderHourly(sessions){
  // รวม hourly จากทุก session ในช่วง (ตาม hour)
  const byHour={};
  sessions.forEach((z)=>{ (z.calc.hourly||[]).forEach((h)=>{
    if(!byHour[h.hour])byHour[h.hour]={pcs:0,target:h.target||0};
    byHour[h.hour].pcs+=h.pcs; byHour[h.hour].target=Math.max(byHour[h.hour].target,h.target||0);
  }); });
  const hours=Object.keys(byHour).sort();
  if(!hours.length){ $("hourlyChart").innerHTML=`<div class="empty-msg">ยังไม่มีข้อมูลรายชั่วโมง</div>`; $("hourlySub").textContent=""; return; }
  const maxPcs=Math.max(1,...hours.map((h)=>byHour[h].pcs));
  const W=Math.max(600,hours.length*54), H=240, pad=30, bw=Math.min(38,(W-pad*2)/hours.length-8);
  const x=(i)=>pad+i*((W-pad*2)/hours.length)+((W-pad*2)/hours.length-bw)/2;
  const bars=hours.map((h,i)=>{
    const bh=(byHour[h].pcs/maxPcs)*(H-pad*2);
    return `<rect x="${x(i)}" y="${H-pad-bh}" width="${bw}" height="${bh}" rx="3" fill="#3b82f6" opacity="0.85"/>
      <text x="${x(i)+bw/2}" y="${H-pad+14}" class="hc-xlabel">${h}</text>
      <text x="${x(i)+bw/2}" y="${H-pad-bh-5}" class="hc-val">${byHour[h].pcs}</text>`;
  }).join("");
  // เส้น OEE% (pcs/target)
  const pts=hours.map((h,i)=>{
    const oeePct=byHour[h].target>0?Math.min(100,byHour[h].pcs/byHour[h].target*100):0;
    return [x(i)+bw/2, H-pad-(oeePct/100)*(H-pad*2)];
  });
  const line=pts.map((p,i)=>(i?"L":"M")+p[0]+","+p[1]).join(" ");
  const dots=pts.map((p)=>`<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="#22c55e"/>`).join("");
  $("hourlyChart").innerHTML=`<svg viewBox="0 0 ${W} ${H}" class="hc-svg" preserveAspectRatio="xMinYMid meet">
    <line x1="${pad}" y1="${H-pad}" x2="${W-pad}" y2="${H-pad}" class="hc-axis"/>
    ${bars}<path d="${line}" class="hc-line"/>${dots}</svg>`;
  const totalPcs=hours.reduce((a,h)=>a+byHour[h].pcs,0);
  $("hourlySub").textContent=`รวม ${totalPcs.toLocaleString()} ชิ้น · ${hours.length} ชั่วโมง · แท่ง=Output, เส้นเขียว=OEE%`;
}

// ตารางผลผลิตแยกรุ่น รายชั่วโมง
function renderProdTable(sessions){
  // จัดกลุ่มตาม model แล้วแยกรายชั่วโมง
  const hoursSet=new Set(), byModel={};
  sessions.forEach((z)=>{
    const model=z.model||"(ไม่ระบุรุ่น)";
    if(!byModel[model])byModel[model]={};
    (z.calc.hourly||[]).forEach((h)=>{ hoursSet.add(h.hour); byModel[model][h.hour]=(byModel[model][h.hour]||0)+h.pcs; });
  });
  const hours=[...hoursSet].sort();
  const models=Object.keys(byModel);
  if(!models.length||!hours.length){ $("prodTable").innerHTML=`<div class="empty-msg">ยังไม่มีข้อมูลผลผลิต</div>`; return; }
  const colTotal={}; let grand=0;
  const rows=models.map((m)=>{
    let rowTotal=0;
    const cells=hours.map((h)=>{ const v=byModel[m][h]||0; rowTotal+=v; colTotal[h]=(colTotal[h]||0)+v; return `<td>${v||""}</td>`; }).join("");
    grand+=rowTotal;
    return `<tr><td class="pt-model">${escapeHtml(m)}</td>${cells}<td class="pt-total">${rowTotal.toLocaleString()}</td></tr>`;
  }).join("");
  const totalRow=`<tr class="pt-sum"><td>รวม</td>${hours.map((h)=>`<td>${colTotal[h]||""}</td>`).join("")}<td>${grand.toLocaleString()}</td></tr>`;
  $("prodTable").innerHTML=`<table class="prod-table"><thead><tr><th>รุ่น</th>${hours.map((h)=>`<th>${h}</th>`).join("")}<th>รวม</th></tr></thead>
    <tbody>${rows}${totalRow}</tbody></table>`;
}

// ปุ่มควบคุม + สถานะ
const STATUS_LABEL={RUNNING:"RUNNING",STOP:"STOP",DOWN:"DOWN",WAITMAT:"WAIT MAT",QUALITY:"QUALITY",MAINT:"MAINT",NEWMODEL:"NEW MODEL",NOLOAD:"NO LOAD"};
let ctrlSessionId=null;
function renderControl(mc,latest){
  const panel=$("controlPanel");
  if(mc==="ALL"||!latest){ panel.classList.add("hidden"); return; }
  panel.classList.remove("hidden");
  ctrlSessionId=latest.id;
  const st=latest.status||"RUNNING";
  const badge=$("mcStatusBadge");
  badge.textContent=STATUS_LABEL[st]||st;
  badge.className="mc-status ms-"+st.toLowerCase();
  panel.querySelectorAll(".ctrl-btn").forEach((b)=>{
    b.classList.toggle("active",b.dataset.st===st);
    b.onclick=async()=>{
      if(!canEditGlobal){ return; }
      const r=await api("/api/oee/status/"+ctrlSessionId,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({status:b.dataset.st})});
      if(r.ok)renderDash();
    };
  });
}

// การ์ดด้านขวา
function renderSideCards(latest,summary){
  if(!latest){ $("solderBody").innerHTML=$("qualityBody").innerHTML=$("defectBody").innerHTML=`<div class="sc-empty">—</div>`; return; }
  // Solder
  if(latest.solderId){
    const lifePct=latest.solderLifeHrs>0?60:0; // แสดงแถบคงเหลือคร่าวๆ
    $("solderState").textContent="ACTIVE"; $("solderState").className="sc-tag sc-active";
    $("solderBody").innerHTML=`
      <div class="sc-big">${escapeHtml(latest.solderId)}</div>
      <div class="sc-line"><span>คงเหลือ</span><b>${latest.solderRemain||0} g</b></div>
      <div class="sc-line"><span>อายุใช้งาน</span><b>${latest.solderLifeHrs||0} ชม.</b></div>
      ${latest.solderStart?`<div class="sc-line"><span>เริ่มใช้</span><b>${escapeHtml(latest.solderStart)}</b></div>`:""}`;
  } else { $("solderState").textContent="—"; $("solderState").className="sc-tag"; $("solderBody").innerHTML=`<div class="sc-empty">ยังไม่มีข้อมูล solder</div>`; }
  // Quality audit
  const q=latest.calc.quality;
  $("qualityBody").innerHTML=`
    <div class="sc-line"><span>Defect (pcs)</span><b class="${(summary.defectPcs||0)>0?"k-red":""}">${summary.defectPcs||0}</b></div>
    <div class="sc-line"><span>Quality %</span><b style="color:${q>=99?"#22c55e":q>=95?"#f59e0b":"#ef4444"}">${q.toFixed(2)}</b></div>
    <div class="sc-line"><span>NG Count</span><b>${latest.ngCount||0}</b></div>`;
  // Top defects
  const defs=(latest.topDefects||[]).filter((d)=>d.name).sort((a,b)=>b.count-a.count);
  $("defectBody").innerHTML=defs.length?defs.slice(0,5).map((d)=>`
    <div class="sc-line"><span>${escapeHtml(d.name)}</span><b>${d.count}</b></div>`).join(""):`<div class="sc-empty">ไม่มีของเสีย 🎉</div>`;
}
function rowSession(z){
  const c=z.calc;
  return `<div class="oee-row" data-id="${z.id}">
    <div class="or-date">${fmtDate(z.date)}</div>
    <div class="or-mc">${escapeHtml(mcName(z.machine))}${z.shift?` · ${escapeHtml(z.shift)}`:""}</div>
    <div class="or-oee" style="color:${gaugeColor(c.oee)}">OEE ${c.oee.toFixed(1)}%</div>
    <div class="or-sub">A ${c.availability.toFixed(0)} · P ${c.performance.toFixed(0)} · Q ${c.quality.toFixed(0)}</div>
    <div class="or-pcs">${(z.totalPcs||0).toLocaleString()} ชิ้น${c.downMinutes?` · หยุด ${c.downMinutes} น.`:""}</div>
  </div>`;
}
function bindSessionRows(containerId){
  $(containerId).querySelectorAll(".oee-row").forEach((r)=>{
    r.onclick=()=>{ const z=SESSIONS.find((x)=>x.id===+r.dataset.id); if(z)openSession(z); else api("/api/oee/session/"+r.dataset.id).then((s)=>{if(s&&s.id)openSession(s);}); };
  });
}

/* ---------- บันทึกรอบผลิต ---------- */
async function loadSessions(){
  const mc=$("sesMc").value;
  const q=mc&&mc!=="ALL"?"?machine="+encodeURIComponent(mc):"";
  SESSIONS=await api("/api/oee/sessions"+q);
  renderSessions();
}
function renderSessions(){
  if(!SESSIONS.length){ $("sesList").innerHTML=`<div class="empty-msg">ยังไม่มีรอบผลิต กด "เพิ่มรอบผลิต" เพื่อเริ่ม</div>`; return; }
  $("sesList").innerHTML=SESSIONS.map((z)=>rowSession(z)).join("");
  bindSessionRows("sesList");
}

let dtRows=[];  // downtime ในฟอร์ม
let hrRows=[];  // hourly ในฟอร์ม
let editSesId=null;
function renderHrRows(){
  $("smHourly").innerHTML=hrRows.map((h,i)=>`
    <div class="hr-row">
      <input type="text" class="hr-hour" data-i="${i}" value="${escapeHtml(h.hour||"")}" placeholder="ชม. (เช่น 08)" maxlength="2" />
      <input type="number" class="hr-pcs" data-i="${i}" value="${h.pcs||""}" placeholder="จำนวนชิ้น" min="0" />
      <input type="text" class="hr-model" data-i="${i}" value="${escapeHtml(h.model||"")}" placeholder="รุ่น (ถ้ามี)" />
      <button type="button" class="dt-del" data-i="${i}">✕</button>
    </div>`).join("")||`<div class="dt-empty">ไม่กรอกก็ได้ — ระบบจะกระจายจำนวนที่ผลิตทั้งหมดตามชั่วโมงให้เอง</div>`;
  $("smHourly").querySelectorAll(".hr-hour").forEach((e)=>e.oninput=()=>hrRows[+e.dataset.i].hour=e.value.replace(/\D/g,"").slice(0,2));
  $("smHourly").querySelectorAll(".hr-pcs").forEach((e)=>e.oninput=()=>hrRows[+e.dataset.i].pcs=+e.value||0);
  $("smHourly").querySelectorAll(".hr-model").forEach((e)=>e.oninput=()=>hrRows[+e.dataset.i].model=e.value);
  $("smHourly").querySelectorAll(".dt-del").forEach((b)=>b.onclick=()=>{hrRows.splice(+b.dataset.i,1);renderHrRows();});
}
function renderDtRows(){
  $("smDowntimes").innerHTML=dtRows.map((d,i)=>`
    <div class="dt-row">
      <select class="dt-reason" data-i="${i}">${REASONS.map((r)=>`<option value="${r.code}"${r.code===d.reason?" selected":""}>${escapeHtml(r.name)}</option>`).join("")}</select>
      <input type="number" class="dt-min" data-i="${i}" min="0" value="${d.minutes||""}" placeholder="นาที" />
      <input type="text" class="dt-note" data-i="${i}" value="${escapeHtml(d.note||"")}" placeholder="หมายเหตุ (ถ้ามี)" />
      <button type="button" class="dt-del" data-i="${i}">✕</button>
    </div>`).join("")||`<div class="dt-empty">ยังไม่มีช่วงหยุด — ถ้าเครื่องเดินตลอดไม่ต้องเพิ่ม</div>`;
  $("smDowntimes").querySelectorAll(".dt-reason").forEach((s)=>s.onchange=()=>{dtRows[+s.dataset.i].reason=s.value;updatePreview();});
  $("smDowntimes").querySelectorAll(".dt-min").forEach((s)=>s.oninput=()=>{dtRows[+s.dataset.i].minutes=+s.value||0;updatePreview();});
  $("smDowntimes").querySelectorAll(".dt-note").forEach((s)=>s.oninput=()=>{dtRows[+s.dataset.i].note=s.value;});
  $("smDowntimes").querySelectorAll(".dt-del").forEach((b)=>b.onclick=()=>{dtRows.splice(+b.dataset.i,1);renderDtRows();updatePreview();});
}
// คำนวณ preview สดฝั่ง client (ให้เหมือน server)
function calcClient(){
  const plannedMin=Math.max(0,+$("smPlanned").value||0);
  const downMin=dtRows.reduce((a,d)=>a+(Math.max(0,+d.minutes||0)),0);
  const runMin=Math.max(0,plannedMin-downMin);
  const cycleSec=Math.max(0,+$("smCycle").value||0);
  const pcsPerCycle=Math.max(1,+$("smPcsCycle").value||1);
  const totalPcs=Math.max(0,+$("smTotal").value||0);
  const defectPcs=Math.max(0,+$("smDefect").value||0);
  const goodPcs=Math.max(0,totalPcs-defectPcs);
  const availability=plannedMin>0?runMin/plannedMin:0;
  const idealPerPcsMin=cycleSec>0?(cycleSec/pcsPerCycle)/60:0;
  const performance=runMin>0&&idealPerPcsMin>0?Math.min(1,(totalPcs*idealPerPcsMin)/runMin):0;
  const quality=totalPcs>0?goodPcs/totalPcs:0;
  const oeeVal=availability*performance*quality;
  const calMin=Math.max(plannedMin,+$("smCalendar").value||1440);
  const teep=oeeVal*(plannedMin/calMin);
  const pct=(v)=>Math.round(v*10000)/100;
  return {availability:pct(availability),performance:pct(performance),quality:pct(quality),oee:pct(oeeVal),teep:pct(teep),runMin,downMin};
}
function updatePreview(){
  const c=calcClient();
  $("smPreview").innerHTML=`
    <div class="cp-title">ผลคำนวณ (อัตโนมัติ)</div>
    <div class="cp-grid">
      <div class="cp-item cp-oee"><span>OEE</span><b style="color:${gaugeColor(c.oee)}">${c.oee.toFixed(2)}%</b></div>
      <div class="cp-item"><span>Availability</span><b>${c.availability.toFixed(2)}%</b></div>
      <div class="cp-item"><span>Performance</span><b>${c.performance.toFixed(2)}%</b></div>
      <div class="cp-item"><span>Quality</span><b>${c.quality.toFixed(2)}%</b></div>
      <div class="cp-item"><span>TEEP</span><b>${c.teep.toFixed(2)}%</b></div>
    </div>
    <div class="cp-note">เดินจริง ${c.runMin} นาที · หยุด ${c.downMin} นาที · OEE = A×P×Q</div>`;
}
function openSession(z){
  editSesId=z?z.id:null;
  $("smTitle").textContent=z?"แก้ไขรอบผลิต":"เพิ่มรอบผลิต";
  $("smDate").value=z?z.date:today();
  $("smMachine").value=z?z.machine:($("sesMc").value!=="ALL"?$("sesMc").value:MACHINES[0].code);
  $("smShift").value=z?z.shift||"":"";
  $("smWO").value=z?z.workOrder||"":"";
  $("smCustomer").value=z?z.customer||"":"";
  $("smModel").value=z?z.model||"":"";
  $("smMaterial").value=z?z.materialCd||"":"";
  $("smPlanned").value=z?z.plannedMinutes||"":"";
  $("smCalendar").value=z?z.calendarMinutes||1440:1440;
  $("smCycle").value=z?z.cycleTime||"":"";
  $("smPcsCycle").value=z?z.pcsPerCycle||1:1;
  $("smTotal").value=z?z.totalPcs||"":"";
  $("smDefect").value=z?z.defectPcs||0:0;
  $("smRemark").value=z?z.remark||"":"";
  dtRows=z&&Array.isArray(z.downtimes)?z.downtimes.map((d)=>({...d})):[];
  hrRows=z&&Array.isArray(z.hourly)?z.hourly.map((h)=>({...h})):[];
  traceDefects=z&&Array.isArray(z.topDefects)?z.topDefects.slice():[];
  if($("smTraceMsg")){$("smTraceMsg").textContent="";$("smTraceMsg").className="trace-msg";}
  renderDtRows(); renderHrRows(); updatePreview();
  $("smStatus").value=z?z.status||"RUNNING":"RUNNING";
  $("smNg").value=z?z.ngCount||"":"";
  $("smSolderId").value=z?z.solderId||"":"";
  $("smSolderRemain").value=z?z.solderRemain||"":"";
  $("smSolderLife").value=z?z.solderLifeHrs||"":"";
  $("smSolderStart").value=z?z.solderStart||"":"";
  $("smErr").textContent="";
  $("smDel").classList.toggle("hidden",!z||!canEdit());
  $("sesModal").classList.remove("hidden");
}
async function saveSession(){
  const body={
    id:editSesId||undefined,
    date:$("smDate").value, machine:$("smMachine").value, shift:$("smShift").value.trim(),
    customer:$("smCustomer").value.trim(), model:$("smModel").value.trim(), materialCd:$("smMaterial").value.trim(),
    workOrder:$("smWO").value.trim(),
    plannedMinutes:+$("smPlanned").value||0, calendarMinutes:+$("smCalendar").value||1440,
    cycleTime:+$("smCycle").value||0, pcsPerCycle:+$("smPcsCycle").value||1,
    totalPcs:+$("smTotal").value||0, defectPcs:+$("smDefect").value||0,
    downtimes:dtRows.filter((d)=>(+d.minutes||0)>0), remark:$("smRemark").value.trim(),
    hourly:hrRows.filter((h)=>h.hour&&(+h.pcs||0)>=0).map((h)=>({hour:h.hour,pcs:+h.pcs||0,model:h.model||""})),
    status:$("smStatus").value,
    ngCount:+$("smNg").value||0,
    solderId:$("smSolderId").value.trim(), solderRemain:+$("smSolderRemain").value||0,
    solderLifeHrs:+$("smSolderLife").value||0, solderStart:$("smSolderStart").value.trim(),
    topDefects:traceDefects,
  };
  if(!body.date||!body.machine){$("smErr").textContent="กรุณาระบุวันที่และเครื่องจักร";return;}
  const r=await api("/api/oee/sessions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(r.ok){ $("sesModal").classList.add("hidden"); await loadSessions(); }
  else $("smErr").textContent=r.error||"บันทึกไม่สำเร็จ";
}
async function delSession(){
  const ok=await oeeConfirm({icon:"🗑",title:"ลบรอบผลิต",message:"ต้องการลบรอบผลิตนี้ใช่ไหม?",okText:"ลบ",cancelText:"ยกเลิก",danger:true});
  if(!ok)return;
  const r=await api("/api/oee/sessions/"+editSesId,{method:"DELETE"});
  if(r.ok){ $("sesModal").classList.add("hidden"); await loadSessions(); }
}

/* ---------- ดึงข้อมูลจาก Traceability ---------- */
// map เครื่อง OEE → สถานีใน Traceability
function traceStationOf(mcCode){
  const c=(mcCode||"").toUpperCase();
  if(c.includes("ICT"))return "ICT";
  if(c.includes("FCT"))return "FCT";
  if(c.includes("EOL"))return "EOL";
  if(c.includes("COMMU"))return "COMMU";
  return "ALL";
}
async function fetchFromTrace(){
  const date=$("smDate").value;
  if(!date){ $("smTraceMsg").className="trace-msg tm-err"; $("smTraceMsg").textContent="กรุณาเลือกวันที่ก่อน"; return; }
  const station=traceStationOf($("smMachine").value);
  $("smTraceMsg").className="trace-msg tm-load"; $("smTraceMsg").textContent="กำลังดึงข้อมูล…";
  const r=await api(`/api/oee/from-trace?date=${encodeURIComponent(date)}&station=${encodeURIComponent(station)}`);
  if(!r||r.ok===false){
    $("smTraceMsg").className="trace-msg tm-err";
    $("smTraceMsg").textContent=(r&&r.error)||"ดึงข้อมูลไม่สำเร็จ — ยังไม่ได้ตั้งค่าฐานข้อมูล Traceability หรือไม่มีข้อมูลวันนี้";
    return;
  }
  if(!r.totalPcs){
    $("smTraceMsg").className="trace-msg tm-err";
    $("smTraceMsg").textContent=`ไม่พบข้อมูลผลิตของวันที่ ${date} (สถานี ${station}) — กรอกเองได้`;
    return;
  }
  // เติมข้อมูลลงฟอร์ม
  $("smTotal").value=r.totalPcs;
  $("smDefect").value=r.defectPcs;
  if(Array.isArray(r.hourly)&&r.hourly.length){
    hrRows=r.hourly.map((h)=>({hour:h.hour,pcs:h.pcs,model:$("smModel").value||""}));
    renderHrRows();
  }
  traceDefects=Array.isArray(r.topDefects)?r.topDefects:[];
  updatePreview();
  $("smTraceMsg").className="trace-msg tm-ok";
  let msg=`✓ ดึงแล้ว: ผลิต ${r.totalPcs.toLocaleString()} ชิ้น · เสีย ${r.defectPcs.toLocaleString()} · Quality ${r.quality}%${r.hourly.length?` · รายชั่วโมง ${r.hourly.length} ช่วง`:""}`;
  $("smTraceMsg").textContent=msg;

  // ── ตรวจจับ cycle time + ช่วงเครื่องหยุด จากเวลาเทสจริง ──
  // เติมให้อัตโนมัติ เหลือแค่ให้คนเลือก "สาเหตุ" ของแต่ละช่วงที่หยุด
  const a=await api(`/api/oee/auto-detect?date=${encodeURIComponent(date)}&station=${encodeURIComponent(station)}&machine=${encodeURIComponent(traceMachineOf($("smMachine").value,station))}`);
  if(a&&a.ok){
    if(a.cycleSec>0&&!(+$("smCycle").value>0)) $("smCycle").value=a.cycleSec;
    if(Array.isArray(a.stops)&&a.stops.length){
      const def=REASONS[0]?REASONS[0].code:"UNKNOWN";
      const added=a.stops.map((s)=>({reason:def,minutes:s.minutes,
        note:`ตรวจพบอัตโนมัติ ${s.from}–${s.to}`}));
      // ไม่ทับของที่กรอกไว้แล้ว — ต่อท้ายเฉพาะที่ยังไม่มี note เดียวกัน
      const have=new Set(dtRows.map((d)=>d.note||""));
      added.forEach((d)=>{ if(!have.has(d.note)) dtRows.push(d); });
      renderDtRows();
    }
    updatePreview();
    $("smTraceMsg").textContent=msg+
      ` · cycle ${a.cycleSec}s · เครื่องหยุด ${a.stops.length} ครั้ง ${a.downMinutes} นาที`+
      ` · Availability ${a.availability}%`+
      (a.stops.length?" (⚠ เลือกสาเหตุที่หยุดด้วย)":"");
  }
}
// map เครื่อง OEE -> ตัวระบุเครื่องใน Traceability
//   EOL ใช้ machine_no (ตัวเลขท้ายรหัสเครื่อง) | FCT แกะจากชื่อไฟล์ (IEE_FCT01)
function traceMachineOf(mcCode,station){
  const c=(mcCode||"").toUpperCase();
  if(station==="EOL"){ const m=c.match(/(\d+)\s*$/); return m?String(+m[1]):""; }
  if(station==="FCT"){ const m=c.match(/(IEE_[A-Z]+\d+)/); return m?m[1]:""; }
  return "";
}
let traceDefects=[];

/* ---------- ตั้งค่าเหตุผล ---------- */
let reasonDraft=[];
function renderReasons(){
  reasonDraft=REASONS.map((r)=>({...r}));
  drawReasonRows();
  $("reasonSave").style.display=isAdmin()?"inline-block":"none";
  $("reasonAdd").style.display=isAdmin()?"inline-block":"none";
}
function drawReasonRows(){
  $("reasonRows").innerHTML=reasonDraft.map((r,i)=>`
    <div class="rs-row">
      <input type="color" class="rs-color" data-i="${i}" value="${r.color}" ${isAdmin()?"":"disabled"} />
      <input type="text" class="rs-name" data-i="${i}" value="${escapeHtml(r.name)}" placeholder="ชื่อเหตุผล" ${isAdmin()?"":"disabled"} />
      <label class="rs-planned"><input type="checkbox" class="rs-plan" data-i="${i}" ${r.planned?"checked":""} ${isAdmin()?"":"disabled"} /> Planned</label>
      ${isAdmin()?`<button type="button" class="rs-del" data-i="${i}">✕</button>`:""}
    </div>`).join("");
  $("reasonRows").querySelectorAll(".rs-color").forEach((e)=>e.oninput=()=>reasonDraft[+e.dataset.i].color=e.value);
  $("reasonRows").querySelectorAll(".rs-name").forEach((e)=>e.oninput=()=>reasonDraft[+e.dataset.i].name=e.value);
  $("reasonRows").querySelectorAll(".rs-plan").forEach((e)=>e.onchange=()=>reasonDraft[+e.dataset.i].planned=e.checked);
  $("reasonRows").querySelectorAll(".rs-del").forEach((b)=>b.onclick=()=>{reasonDraft.splice(+b.dataset.i,1);drawReasonRows();});
}
async function saveReasons(){
  const withCode=reasonDraft.map((r)=>({...r,code:r.code||r.name.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,12)||"R"+Date.now()}));
  const r=await api("/api/oee/reasons",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({reasons:withCode})});
  if(r.ok){ REASONS=r.reasons; $("reasonMsg").style.color="#16a34a"; $("reasonMsg").textContent="บันทึกแล้ว"; setTimeout(()=>$("reasonMsg").textContent="",2000); }
  else { $("reasonMsg").style.color="#dc2626"; $("reasonMsg").textContent=r.error||"บันทึกไม่สำเร็จ"; }
}

/* ---------- init ---------- */
function fillMachineSelects(){
  const optsAll=`<option value="ALL">ทุกเครื่อง</option>`+MACHINES.map((m)=>`<option value="${m.code}">${escapeHtml(m.name)}</option>`).join("");
  if($("dashMc"))$("dashMc").innerHTML=optsAll;
  if($("sesMc"))$("sesMc").innerHTML=optsAll;
  if($("smMachine"))$("smMachine").innerHTML=MACHINES.map((m)=>`<option value="${m.code}">${escapeHtml(m.name)}</option>`).join("");
}
function initUI(){
  const d=new Date(); d.setDate(d.getDate()-30);
  $("dashFrom").value=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  $("dashTo").value=today();
  $("dashMc").onchange=renderDash; $("dashFrom").onchange=renderDash; $("dashTo").onchange=renderDash;
  $("sesMc").onchange=loadSessions;
  if($("sesAdd"))$("sesAdd").onclick=()=>openSession(null);
  if($("smSave"))$("smSave").onclick=saveSession;
  if($("smDel"))$("smDel").onclick=delSession;
  if($("smAddDt"))$("smAddDt").onclick=()=>{ dtRows.push({reason:REASONS[0]?REASONS[0].code:"UNKNOWN",minutes:0,note:""}); renderDtRows(); };
  if($("smFetchTrace"))$("smFetchTrace").onclick=fetchFromTrace;
  if($("smAddHr"))$("smAddHr").onclick=()=>{ const last=hrRows.length?(+hrRows[hrRows.length-1].hour+1)%24:8; hrRows.push({hour:String(last).padStart(2,"0"),pcs:0,model:""}); renderHrRows(); };
  if($("smMachine"))$("smMachine").onchange=()=>{};
  ["smPlanned","smCycle","smPcsCycle","smTotal","smDefect","smCalendar"].forEach((id)=>{ if($(id))$(id).oninput=updatePreview; });
  if($("reasonAdd"))$("reasonAdd").onclick=()=>{ reasonDraft.push({code:"",name:"",color:"#94a3b8",planned:false}); drawReasonRows(); };
  if($("reasonSave"))$("reasonSave").onclick=saveReasons;
  document.querySelectorAll(".modal").forEach((m)=>m.addEventListener("click",(e)=>{if(e.target===m)m.classList.add("hidden");}));
}
async function boot(){
  // อัปเดตเองเมื่อคนอื่นบันทึก (30 ก.ย. 2026 — livesync.js)
  liveSync({ page: "oee", onUpdate: () => {
    const v = (document.querySelector(".nav-item.active[data-view]") || {}).dataset;
    if (v && v.view === "sessions") return loadSessions();
    if (v && v.view === "dash") return renderDash();
  } });
  const cfg=await api("/api/oee/config");
  MACHINES=cfg.machines||[]; REASONS=cfg.reasons||[];
  fillMachineSelects();
  await renderDash();
}
initTheme();
initNav();
initUI();
initLogin();
