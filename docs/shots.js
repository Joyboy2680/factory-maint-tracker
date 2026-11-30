/* ===== รูปที่ช่างถ่ายตอนตรวจเช็ค — ใช้ร่วมกันทุกหน้า =====
 * เดิมอยู่ใน app.js แยกออกมา 2 ก.ย. 2026 ตอนทำหน้า Fixture ซึ่งต้องใช้ระบบเดียวกัน
 *
 * โหลดไฟล์นี้ **ก่อน** app.js / fixture.js เสมอ (ตัวแปร const ด้านล่างต้องมีก่อนถูกเรียกใช้)
 * และหน้าไหนจะใช้ ต้องมี markup พวกนี้ในหน้า: #shotCam #camModal
 * (#shotFile / #shotMenu เลิกใช้ 22 ก.ย. 2026 — ถอดปุ่ม "เลือกจากไฟล์" ออก ดู shotCamera())
 * (ก๊อปจาก index.html ได้เลย — ดูบล็อกใต้คอมเมนต์ "ตัวเลือกรูปของปุ่มกล้องในใบเช็ค")
 *
 * ctx = หน้าไหน/ใบไหน: "daily" | "pm" | "fixture"
 * ต้องมี $() กับ escapeHtml() เป็น global จากไฟล์ของหน้านั้น (เรียกตอน runtime เท่านั้น
 * จึงไม่สนลำดับการโหลด) */
/* ---------- รูปที่ช่างถ่ายตอนตรวจเช็ค (ใช้ร่วมกัน Daily + PM) ----------
 * ไม่บังคับถ่าย — ข้อไหนไม่มีรูปก็บันทึกได้เหมือนเดิมทุกอย่าง
 * คนละเรื่องกับ "รูปคู่มือ" (imagesForItem / pmImagesForItem) ที่ผู้ดูแลตั้งไว้เป็นตัวอย่างวิธีตรวจ
 *
 * SHOTS[ctx][เลขข้อ] = [ "data:..." (รูปใหม่) | "chk_xxx.jpg" (รูปเดิมที่เก็บไว้แล้ว) ]
 * ปุ่ม/รูปย่อถูกวาดใหม่ทุกครั้งที่ render ตาราง จึงผูก event แบบ delegate ที่ document ครั้งเดียว
 * (ผูกรายปุ่มจะหลุดกับปุ่มที่วาดทีหลัง — บั๊กเดียวกับแท็บไลน์ของ Spare Part) */
const SHOTS={daily:{},pm:{},fixture:{}};   // ctx: daily = ใบเช็ครายวัน · pm = PM รายเดือน · fixture = ใบ fixture
const SHOT_MAX=6;              // รูปต่อ 1 ข้อ (ฝั่ง server ก็ตัดที่ 6 เหมือนกัน)
const SHOT_MAX_MB=5;           // ต่อ 1 ไฟล์ ก่อนย่อ
const SHOT_MAX_PX=1280;        // ด้านยาวสุดหลังย่อ
const SHOT_Q=0.8;              // คุณภาพ JPEG หลังย่อ
let shotTarget=null;           // {ctx,key} ของปุ่มที่เพิ่งกด
function shotSrc(v){ return String(v).startsWith("data:")?v:"/check_images/"+v; }
function shotList(ctx,key){ return (SHOTS[ctx]||{})[String(key)]||[]; }
/* ย่อรูปในเครื่องก่อนส่ง — จำเป็น ไม่ใช่ของแถม
 * ใบเช็ค 20 ข้อ ถ่ายข้อละ 2-3 รูปจากมือถือ = หลายสิบ MB ชน limit 20MB ของ express.json ทันที */
async function shrinkShot(file){
  const dataUrl=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(file);});
  try{
    const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=dataUrl;});
    const scale=Math.min(1,SHOT_MAX_PX/Math.max(img.width,img.height));
    if(scale>=1&&dataUrl.length<900*1024)return dataUrl;   // เล็กอยู่แล้ว ไม่ต้องแปลงซ้ำให้เสียคุณภาพ
    const c=document.createElement("canvas");
    c.width=Math.max(1,Math.round(img.width*scale));
    c.height=Math.max(1,Math.round(img.height*scale));
    c.getContext("2d").drawImage(img,0,0,c.width,c.height);
    return c.toDataURL("image/jpeg",SHOT_Q);
  }catch{ return dataUrl; }   // ย่อไม่ได้ก็ส่งของเดิมไป ดีกว่าไม่ได้รูปเลย
}
// แถบปุ่มกล้อง + รูปย่อของข้อหนึ่ง (ro = ดูได้อย่างเดียว ซ่อนปุ่มเพิ่ม/ลบ)
/* cap = ป้ายกำกับว่ารูปชุดนี้เป็นของอะไร (เช่น "ข้อ 10. ตรวจสอบ Probe Pin")
 * ติดไว้บนแถบ แล้วตอนเปิดดูรูปใหญ่จะขึ้นชื่อข้อให้เห็น — ไม่งั้นเปิดมาแล้วไม่รู้ว่ารูปของข้อไหน
 * (หน้างานถามมา 4 ก.ย. 2026) · ไม่ส่ง cap มาก็ทำงานเหมือนเดิมทุกอย่าง */
function shotBar(ctx,key,ro,cap){
  const list=shotList(ctx,key);
  if(ro&&!list.length)return"";                       // อ่านอย่างเดียวและไม่มีรูป = ไม่ต้องเปลืองที่
  const thumbs=list.map((v,i)=>`<span class="shot-thumb"><img src="${shotSrc(v)}" loading="lazy" />`+
    (ro?"":`<button type="button" class="shot-del" data-i="${i}" title="ลบรูปนี้">✕</button>`)+`</span>`).join("");
  const full=list.length>=SHOT_MAX;
  const addBtn=ro?"":`<button type="button" class="shot-add" ${full?"disabled":""}
    title="${full?`ครบ ${SHOT_MAX} รูปแล้ว`:"ถ่ายรูป"}">📷${list.length?` ${list.length}`:""}</button>`;
  return `<div class="shot-bar" data-ctx="${ctx}" data-key="${escapeHtml(String(key))}"${ro?' data-ro="1"':""}${cap?` data-cap="${escapeHtml(String(cap))}"`:""}>${addBtn}${thumbs}</div>`;
}
function redrawShotBar(bar){
  const ctx=bar.dataset.ctx,key=bar.dataset.key;
  const ro=bar.dataset.ro==="1";
  const cap=bar.dataset.cap||"";   // วาดใหม่ต้องไม่ทำป้ายชื่อข้อหาย
  bar.outerHTML=shotBar(ctx,key,ro,cap)||`<div class="shot-bar" data-ctx="${ctx}" data-key="${escapeHtml(key)}" data-ro="1"></div>`;
  /* ตะขอให้หน้าที่ใช้รูปไปวาดอย่างอื่นตามได้ — เพิ่ม/ลบรูป ผ่านทางนี้ทั้งคู่
   * ตอนนี้มีหน้า Fixture ใช้ (syncNoteSum) เพื่อให้สรุปใต้บันทึกเพิ่มเติมทันรูป */
  if(typeof window.onShotsChange==="function")window.onShotsChange(ctx,key);
}
// เติมรูปเดิมของ record ที่เปิดอยู่ (เรียกก่อน render ตารางเสมอ)
function loadShots(ctx,savedItems){
  SHOTS[ctx]={};
  (savedItems||[]).forEach((it)=>{
    // Daily/PM อ้างข้อด้วย it.no ส่วนใบ fixture ใช้ it.key (เพราะข้อย่อยเป็น "2.1" ไม่ใช่ตัวเลขล้วน)
    const k=(it&&(it.no!==undefined?it.no:it.key));
    if(it&&k!==undefined&&Array.isArray(it.images)&&it.images.length)SHOTS[ctx][String(k)]=it.images.slice();
  });
}
// เก็บรูปที่เลือก/ถ่ายมาเข้าข้อที่กดไว้ แล้ววาดแถบใหม่
async function addShotFiles(files){
  const t=shotTarget; if(!t)return;
  SHOTS[t.ctx]=SHOTS[t.ctx]||{};
  const l=SHOTS[t.ctx][t.key]=SHOTS[t.ctx][t.key]||[];
  let tooBig=0;
  for(const f of [...files]){
    if(l.length>=SHOT_MAX)break;
    if(!f.type.startsWith("image/"))continue;
    if(f.size>SHOT_MAX_MB*1024*1024){tooBig++;continue;}
    l.push(await shrinkShot(f));
  }
  refreshShotTarget();
  if(tooBig)niceAlert({icon:"\u{1F5BC}",title:`ข้ามไป ${tooBig} รูป`,
    message:`รูปที่ข้ามไฟล์ใหญ่เกิน ${SHOT_MAX_MB}MB — ถ่ายใหม่จากปุ่มกล้องในใบเช็คจะถูกย่อให้เอง`});
}
function addShotDataUrl(dataUrl){
  const t=shotTarget; if(!t||!dataUrl)return;
  SHOTS[t.ctx]=SHOTS[t.ctx]||{};
  const l=SHOTS[t.ctx][t.key]=SHOTS[t.ctx][t.key]||[];
  if(l.length>=SHOT_MAX){
    niceAlert({icon:"\u{1F4F7}",title:`ครบ ${SHOT_MAX} รูปแล้ว`,message:"ถ้าจะเพิ่มรูปใหม่ ให้ลบรูปเดิมออกก่อน"});
    return;}
  l.push(dataUrl);
  refreshShotTarget();
}
function refreshShotTarget(){
  const t=shotTarget; if(!t)return;
  const bar=document.querySelector(`.shot-bar[data-ctx="${t.ctx}"][data-key="${CSS.escape(t.key)}"]`);
  if(bar)redrawShotBar(bar);
}

/* ---------- กล้องในแอป ----------
 * `capture` ใน <input type=file> สั่งกล้องได้เฉพาะ "มือถือ" บนคอมมันเป็นแค่กล่องเลือกไฟล์
 * บนคอมจึงต้องใช้ getUserMedia เปิดเว็บแคมเอง (แพตเทิร์นเดียวกับตัวสแกน QR ของหน้านี้)
 *
 * ข้อจำกัดที่ต้องรู้: getUserMedia ใช้ได้เฉพาะ "secure context" = https หรือ localhost
 * เปิดผ่าน LAN แบบ http://192.168.x.x เบราว์เซอร์บล็อกกล้องเสมอ ไม่ใช่บั๊ก
 * เครื่องที่โดนบล็อกจะตกไปใช้ input capture ให้อัตโนมัติ (มือถือได้กล้องจริง คอมได้กล่องเลือกไฟล์)
 *
 * ตั้งแต่มี certs/server.pfx เซิร์ฟเวอร์เปิดพอร์ต https ให้ด้วย (ดู docs/https-camera.md)
 * httpsSelfUrl() จึงถาม /api/server-info ว่ามีลิงก์ https ไหม แล้วเสนอให้ย้ายไปเปิดลิงก์นั้น
 * — เดิมบอกได้แค่ "ใช้ไม่ได้" ซึ่งไม่ช่วยอะไรกับคนหน้างาน */
let camStream=null, camFacing="environment", camShotData=null;
/* มือถือ/แท็บเล็ต (จอสัมผัส) — มีแอปกล้องของเครื่องให้เปิดผ่าน <input capture> ได้เสมอแม้เป็น http
 * บนคอม capture เป็นแค่กล่องเลือกไฟล์ (= หยิบรูปเก่ามาแนบได้) จึงไม่ให้ปุ่มนี้ */
function camIsPhone(){
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.maxTouchPoints>1&&/Macintosh/.test(navigator.userAgent));   // iPadOS แอบอ้างเป็น Mac
}
/* เปิดแอปกล้องของมือถือ (5 ต.ค. 2026 หน้างาน: "อนาคตอาจใช้โทรศัพท์ส่วนตัว ถ้าไม่กด flag ถ่ายรูปยาก
 * ต้องเอาปุ่มถ่ายรูปที่เป็นของเครื่องตัวเองกลับมา") — กล้องในหน้าเว็บต้องตั้ง Chrome flag ทีละเครื่อง
 * ซึ่งมือถือส่วนตัวไม่มีใครไปตั้ง · ปุ่มนี้อยู่ในกล่องกล้องเสมอบนมือถือ เลือกได้ทั้งสองทาง */
function camOpenNative(){
  closeCam();
  nativeCam();
}
/* แอปกล้องของเครื่อง — แบบเดียวกับหน้า Spare (pickPartImg · 26 พ.ย. 2026 หน้างาน: "ทำให้กดกล้องแล้วไปกล้องถ่ายรูปเหมือน spare part
 *   ถ้าตั้ง chrome-flag ก็กล้องเว็บ ถ้าไม่ได้ตั้งก็กล้องตัวเอง")
 * ⚠ สร้าง <input capture> ใหม่ทุกครั้ง และ click() ทันทีในจังหวะเดียวกับนิ้วกด — ห้ามมี await คั่นก่อน click
 *   เดิมเครื่องที่ไม่ใช่มือถือ (รวมมือถือที่เปิด "เว็บไซต์เวอร์ชันเดสก์ท็อป" / แท็บเล็ตบางรุ่น) ถาม server ก่อน (await) แล้วค่อย click
 *   เบราว์เซอร์บางตัวนับว่าไม่ได้มาจากการกด เลยไม่เปิดกล้อง · ตัว input ที่ซ่อนไว้ในหน้า (#shotCam) ใช้ซ้ำแล้วบางเครื่องไม่เปิดกล้องอีก
 * ⚠ คอมที่เปิดผ่าน http และไม่ได้ตั้ง flag ยังได้กล่องเลือกไฟล์ — เบราว์เซอร์บนคอมไม่มีแอปกล้องให้เว็บเรียก (ข้อจำกัดของเบราว์เซอร์ ไม่ใช่ของเว็บ) */
let _natCam=null;
function nativeCam(){
  if(_natCam)_natCam.remove();
  const inp=document.createElement("input");
  inp.type="file"; inp.accept="image/*"; inp.setAttribute("capture","environment");
  inp.style.display="none";
  document.body.appendChild(inp);
  inp.onchange=async()=>{ try{ await addShotFiles(inp.files); } finally { inp.remove(); if(_natCam===inp)_natCam=null; } };
  _natCam=inp;
  inp.click();
}
function camCanUseWebcam(){
  return !!(window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}
/* ลิงก์ https ของเซิร์ฟเวอร์ตัวเดียวกัน (ถ้าทำใบรับรองไว้แล้ว) — ถามครั้งเดียวแล้วจำไว้
 * คืน "" เมื่อยังไม่ได้ทำใบรับรอง หรือหน้านี้เป็น https อยู่แล้ว */
let _httpsUrl;
async function httpsSelfUrl(){
  if(_httpsUrl!==undefined)return _httpsUrl;
  _httpsUrl="";
  if(location.protocol!=="https:"){
    try{
      const j=await (await fetch("/api/server-info")).json();
      if(j&&j.https&&j.httpsPort)
        _httpsUrl="https://"+location.hostname+":"+j.httpsPort+location.pathname+location.search;
    }catch{}
  }
  return _httpsUrl;
}
function stopCam(){
  if(camStream){ camStream.getTracks().forEach((t)=>t.stop()); camStream=null; }
  const v=$("camVideo"); if(v)v.srcObject=null;
}
function closeCam(){ stopCam(); $("camModal").classList.add("hidden"); camShotData=null; }
function camSetMode(previewing){
  $("camShot").classList.toggle("hidden",!previewing);
  $("camVideo").classList.toggle("hidden",previewing);
  $("camSnap").classList.toggle("hidden",previewing);
  $("camSwitch").classList.toggle("hidden",previewing);
  if($("camNative"))$("camNative").classList.toggle("hidden",previewing||!camIsPhone());
  $("camRetake").classList.toggle("hidden",!previewing);
  $("camUse").classList.toggle("hidden",!previewing);
  $("camHint").textContent=previewing?"ชัดพอไหม? กด \"ใช้รูปนี้\" เพื่อแนบเข้าข้อนี้":"เล็งให้ตรงจุดที่ต้องการ แล้วกด \"ถ่าย\"";
}
async function camStart(){
  const v=$("camVideo");
  $("camErr").textContent="";
  stopCam();
  try{
    camStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:camFacing},audio:false});
    v.srcObject=camStream; v.setAttribute("playsinline",true); await v.play();
  }catch(e){
    // ไม่มีกล้อง/ไม่ให้สิทธิ์/ไม่ใช่ https — บอกให้ชัดว่าทำอะไรต่อได้
    $("camErr").textContent="เปิดกล้องไม่ได้ — "+(e&&e.name==="NotAllowedError"?"เบราว์เซอร์ยังไม่อนุญาตให้ใช้กล้อง":"เครื่องนี้อาจไม่มีกล้อง หรือเปิดเว็บผ่าน http (กล้องใช้ได้เฉพาะ https กับ localhost)");
    $("camHint").textContent=camIsPhone()?"กดปุ่ม \"📱 แอปกล้องของมือถือ\" ด้านล่างแทน":"กดปิด แล้วถ่ายด้วยมือถือแทน";
  }
}
async function openCam(){
  camShotData=null;
  camSetMode(false);
  $("camModal").classList.remove("hidden");
  await camStart();
}
function camSnap(){
  const v=$("camVideo");
  if(!v.videoWidth){ $("camErr").textContent="กล้องยังไม่พร้อม รอสักครู่แล้วลองใหม่"; return; }
  // ย่อตอนถ่ายเลย ใช้เกณฑ์เดียวกับ shrinkShot จะได้ไม่มีรูปใหญ่หลุดเข้าระบบคนละทาง
  const scale=Math.min(1,SHOT_MAX_PX/Math.max(v.videoWidth,v.videoHeight));
  const c=document.createElement("canvas");
  c.width=Math.round(v.videoWidth*scale); c.height=Math.round(v.videoHeight*scale);
  c.getContext("2d").drawImage(v,0,0,c.width,c.height);
  camShotData=c.toDataURL("image/jpeg",SHOT_Q);
  $("camShot").src=camShotData;
  stopCam();                       // ดับกล้องระหว่างดูรูป ไฟกล้องจะได้ไม่ค้าง
  camSetMode(true);
}
function initCam(){
  if(!$("camModal"))return;
  $("camClose").onclick=closeCam;
  $("camSnap").onclick=camSnap;
  $("camRetake").onclick=async()=>{ camShotData=null; camSetMode(false); await camStart(); };
  $("camUse").onclick=()=>{ const d=camShotData; closeCam(); addShotDataUrl(d); };
  if($("camNative"))$("camNative").onclick=camOpenNative;
  $("camSwitch").onclick=async()=>{ camFacing=(camFacing==="environment")?"user":"environment"; await camStart(); };
  $("camModal").onclick=(e)=>{ if(e.target===$("camModal"))closeCam(); };
}

// เมนูเล็กๆ ตรงปุ่ม 📷 — เลิกใช้แล้ว (ไม่มี #shotMenu ในหน้า) คงไว้เผื่อหน้าเก่า · closeShotMenu เช็คว่ามีก่อนเสมอ
function openShotMenu(btn){
  const menu=$("shotMenu");
  const r=btn.getBoundingClientRect();
  menu.classList.remove("hidden");
  // วางใต้ปุ่ม แล้วดันกลับเข้าจอถ้าล้นขวา/ล่าง
  const mw=menu.offsetWidth, mh=menu.offsetHeight;
  let left=r.left, top=r.bottom+6;
  if(left+mw>window.innerWidth-8)left=window.innerWidth-mw-8;
  if(top+mh>window.innerHeight-8)top=r.top-mh-6;
  menu.style.left=Math.max(8,left)+"px";
  menu.style.top=Math.max(8,top)+"px";
}
function closeShotMenu(){ const m=$("shotMenu"); if(m)m.classList.add("hidden"); }

/* ⚠ ถอดปุ่ม "🖼️ เลือกจากไฟล์" ออกแล้ว (22 ก.ย. 2026 หน้างานสั่ง "เอาปุ่มเพิ่มไฟล์ออก")
 * รูปในใบเช็คคือหลักฐานว่า "วันนี้" ไปดูเครื่องจริง — หยิบรูปเก่าจากคลังมาแนบได้ = หลักฐานไม่มีความหมาย
 * กด 📷 จึงไปกล้องเลย ไม่มีเมนูให้เลือกแล้ว (เหลือทางเดียว เมนูก็แค่เพิ่มการกดหนึ่งที)
 * ⚠ ข้อจำกัดของเบราว์เซอร์: บน "คอม" ที่เปิดเว็บแบบ http กล้องในแอปใช้ไม่ได้ และ <input capture>
 *   กลายเป็นกล่องเลือกไฟล์ธรรมดา — ปิดทางนี้จากฝั่งเว็บไม่ได้ ต้องเปิดแบบ https / Chrome flag
 *   (docs/https-camera.md) · มือถือไม่มีปัญหา: capture เปิดแอปกล้อง ไม่ได้เปิดคลังรูป */
async function shotCamera(){
  closeShotMenu();
  if(camCanUseWebcam()){ await openCam(); return; }   // ตั้ง Chrome flag / https = กล้องในเว็บ
  /* ไม่ได้ตั้ง = แอปกล้องของเครื่องเลย (nativeCam — click ทันที ไม่มี await คั่น)
   * คอมที่เซิร์ฟเวอร์มีลิงก์ https แล้ว (_httpsUrl ถามไว้ตั้งแต่โหลดหน้า ใน initShots) = เสนอย้ายไปลิงก์นั้นก่อน */
  const u=!camIsPhone()?_httpsUrl:"";
  if(!u){ nativeCam(); return; }
  {
    const okHttps=await niceConfirm({
      icon:"\u{1F4F7}", title:"กล้องในแอปใช้ได้เฉพาะลิงก์แบบ https",
      message:"ย้ายไปเปิดหน้านี้แบบ https เลยไหม?\n"+u
        +"\n\n(ครั้งแรกเบราว์เซอร์จะเตือนเรื่องใบรับรอง กด \"ขั้นสูง / Advanced\" แล้วไปต่อ — ทำครั้งเดียวต่อเครื่อง)",
      okText:"ย้ายไป https", cancelText:"ไม่ต้อง",
    });
    if(okHttps){ location.href=u; return; }
  }
  nativeCam();
}
function initShots(){
  const cam=$("shotCam");
  if(!cam)return;
  initCam();
  if(!camCanUseWebcam()&&!camIsPhone())httpsSelfUrl();   // ถามไว้ก่อน ตอนกด 📷 จะได้ไม่ต้อง await (ดู nativeCam)
  document.addEventListener("click",(e)=>{
    const del=e.target.closest(".shot-del");
    if(del){
      const bar=del.closest(".shot-bar");
      const l=shotList(bar.dataset.ctx,bar.dataset.key);
      l.splice(+del.dataset.i,1);
      redrawShotBar(bar);
      return;
    }
    const add=e.target.closest(".shot-add");
    if(add){
      const bar=add.closest(".shot-bar");
      shotTarget={ctx:bar.dataset.ctx,key:bar.dataset.key};
      shotCamera();
      return;
    }
    if(e.target.closest("#shotMenu"))return;   // คลิกในเมนู ปล่อยให้ปุ่มของมันจัดการ
    closeShotMenu();
    const th=e.target.closest(".shot-thumb img");
    if(th){
      // เปิดดูทั้งชุดของข้อนั้น ไม่ใช่รูปเดียว
      const bar=th.closest(".shot-bar");
      const list=shotList(bar.dataset.ctx,bar.dataset.key).map(shotSrc);
      const i=[...bar.querySelectorAll(".shot-thumb img")].indexOf(th);
      /* ป้ายบนแถบบอกแค่ "ข้อไหน" — เติม "เครื่องไหน วันไหน" จากหน้าที่เปิดใบอยู่ (shotContextLabel)
       * หน้าไหนไม่ได้ประกาศฟังก์ชันนี้ (fixture) ก็ได้ป้ายเดิม */
      const where=typeof shotContextLabel==="function"?shotContextLabel(bar.dataset.ctx):"";
      openGallery(list,Math.max(0,i),[where,bar.dataset.cap||""].filter(Boolean).join(" · "));
    }
  });
  cam.onchange=async()=>{ await addShotFiles(cam.files); cam.value=""; };
  window.addEventListener("resize",closeShotMenu);
  window.addEventListener("scroll",closeShotMenu,true);
}
// รูปของข้อหนึ่ง ในรูปแบบที่ส่งขึ้น server (ไม่มีรูป = ไม่ต้องส่ง field นี้)
function shotsFor(ctx,key){ const l=shotList(ctx,key); return l.length?l.slice():undefined; }
/* จุดกล้องในตารางเมทริกซ์ — กดแล้วเปิดดูรูปของช่องนั้นได้เลย
 * ช่องในตาราง (โดยเฉพาะ PM) เป็นปุ่มเปิดใบเช็คอยู่แล้ว ถ้าดักคลิกแบบปกติจะโดนช่องกินไปก่อน
 * เลยดักที่ document แบบ capture แล้ว stopPropagation ไว้ ดู initMxShots() */
function mxShotTag(imgs,cap){
  const list=(imgs||[]).map(shotSrc);
  if(!list.length)return"";
  return `<span class="mx-shot" role="button" tabindex="0" data-imgs="${escapeHtml(list.join("|"))}"
    ${cap?`data-cap="${escapeHtml(String(cap))}"`:""}
    title="${escapeHtml(cap?cap+" — ":"")}ดูรูปที่ถ่ายไว้ ${list.length} รูป">📷</span>`;
}
/* ตัวเปิดดูรูปกลางของหน้านี้ — ใช้กับทุกที่ที่ "แค่ดู" ไม่ได้แก้
 * ใครอยากให้กดดูรูปได้ แค่ใส่ data-imgs="src1|src2|..." ไว้บน element
 * ตอนนี้มี: จุด 📷 ในตาราง (mxShotTag), รูปย่อในหน้าต่างรายวันของปฏิทิน (dayShots)
 * ต้องดักแบบ capture เพราะของพวกนี้อยู่ในช่อง/การ์ดที่เป็นปุ่มอยู่แล้ว (ช่อง PM, การ์ดวัน)
 * ถ้าดักแบบ bubble ปกติ ปุ่มข้างนอกจะกินคลิกไปก่อน แล้วใบเช็คเด้งทับรูป */
/* ---------- ดูรูปหลายรูปในกล่องเดียว (มีลูกศรซ้าย-ขวา) ----------
 * ใช้กับรูปที่ช่างถ่าย ซึ่งข้อหนึ่งมีได้ถึง 6 รูป — เปิดทีละรูปแล้วต้องปิดเปิดใหม่มันทรมาน
 * ย้ายมาจาก app.js (3 ก.ย. 2026) เพราะ initMxShots/shotBar ในไฟล์นี้เป็นคนเรียก
 * หน้า Fixture ที่ไม่ได้โหลด app.js จึงกดจุด 📷 แล้วเงียบสนิท
 * **หน้าไหนจะใช้ต้องมี markup #lightbox ในหน้าด้วย** (ก๊อปจาก index.html) */
let galleryList=[], galleryAt=0, galleryCap="";
function openLightbox(src,cap){
  galleryList=[]; galleryCap="";
  if(!$("lightbox"))return;
  $("lightboxPrev").classList.add("hidden");
  $("lightboxNext").classList.add("hidden");
  $("lightboxImg").src=src;
  $("lightboxCap").textContent=cap||"";
  $("lightbox").classList.remove("hidden");
}
/* cap = ป้ายว่ารูปชุดนี้เป็นของอะไร (ข้อความเดียวใช้ทั้งชุด หรือ array ทีละรูปก็ได้) */
function openGallery(list,at,cap){
  galleryList=(list||[]).slice(); galleryAt=at||0; galleryCap=cap||"";
  if(!galleryList.length||!$("lightbox"))return;
  showGalleryAt(galleryAt);
  $("lightbox").classList.remove("hidden");
}
/* เวลาของรูป — อ่านจากชื่อไฟล์ที่ server ตั้งตอนเก็บ (`<prefix>_<ms>_<สุ่ม6>.jpg` ดู saveImagesTo)
 * หน้างานขอ 18 ก.ย. 2026: "การดูรูปใน DAILY ไม่บอกเวลา" — ไม่ต้องเก็บฟิลด์ใหม่ ข้อมูลอยู่ในชื่อไฟล์แล้ว
 * ทุกรูปเก่าจึงได้เวลาด้วยทันที · รูปที่เพิ่งถ่ายแต่ยังไม่กดบันทึก (data:) ยังไม่มีเวลา = บอกตรง ๆ */
function shotTimeText(src){
  const s=String(src||"");
  if(s.startsWith("data:"))return "ยังไม่ได้บันทึก";
  const m=s.match(/_(\d{13})_[a-z0-9]{3,8}\.[a-z]+$/i);
  if(!m)return "";
  const d=new Date(+m[1]);
  if(isNaN(d))return "";
  const p=(n)=>String(n).padStart(2,"0");
  return `🕒 ${p(d.getDate())}/${p(d.getMonth()+1)}/${d.getFullYear()+543} ${p(d.getHours())}:${p(d.getMinutes())} น.`;
}
function showGalleryAt(i){
  if(!galleryList.length)return;
  galleryAt=(i+galleryList.length)%galleryList.length;   // วนรอบ
  const many=galleryList.length>1;
  $("lightboxImg").src=galleryList[galleryAt];
  const c=Array.isArray(galleryCap)?(galleryCap[galleryAt]||""):galleryCap;
  $("lightboxCap").textContent=[c,shotTimeText(galleryList[galleryAt]),many?`รูปที่ ${galleryAt+1} จาก ${galleryList.length}`:""].filter(Boolean).join(" · ");
  $("lightboxPrev").classList.toggle("hidden",!many);
  $("lightboxNext").classList.toggle("hidden",!many);
}
function initGallery(){
  const lb=$("lightbox"); if(!lb)return;
  const p=$("lightboxPrev"), n=$("lightboxNext"), x=$("lightboxClose");
  if(p)p.onclick=(e)=>{ e.stopPropagation(); showGalleryAt(galleryAt-1); };
  if(n)n.onclick=(e)=>{ e.stopPropagation(); showGalleryAt(galleryAt+1); };
  if(x)x.onclick=()=>lb.classList.add("hidden");
  lb.onclick=(e)=>{ if(e.target===lb)lb.classList.add("hidden"); };
  document.addEventListener("keydown",(e)=>{
    if(lb.classList.contains("hidden"))return;
    if(e.key==="Escape"){ lb.classList.add("hidden"); return; }
    if(galleryList.length<2)return;
    if(e.key==="ArrowLeft")showGalleryAt(galleryAt-1);
    else if(e.key==="ArrowRight")showGalleryAt(galleryAt+1);
  });
}

/* อ่าน data-cap: ป้ายเดียว (ใช้ทั้งชุด) หรือ "ป้าย1|ป้าย2|..." (คนละป้ายต่อรูป)
 * กล่องหมายเหตุของใบ Fixture ใช้แบบหลัง เพราะรูปในใบเดียวมาจากคนละข้อ */
function capOf(host,n){
  const c=host.dataset.cap||"";
  if(!c)return"";
  const parts=c.split("|");
  return parts.length>1&&parts.length===n?parts:c;
}
function initMxShots(){
  const openFrom=(host,imgEl)=>{
    const list=(host.dataset.imgs||"").split("|").filter(Boolean);
    if(!list.length)return;
    // กดที่รูปย่อไหน ก็เปิดรูปนั้นก่อน
    let at=0;
    if(imgEl){ const i=[...host.querySelectorAll("img")].indexOf(imgEl); if(i>=0)at=i; }
    openGallery(list,at,capOf(host,list.length));
  };
  document.addEventListener("click",(e)=>{
    const host=e.target.closest&&e.target.closest("[data-imgs]");
    if(!host)return;
    e.stopPropagation(); e.preventDefault();
    openFrom(host, e.target.tagName==="IMG"?e.target:null);
  },true);
  document.addEventListener("keydown",(e)=>{
    if(e.key!=="Enter"&&e.key!==" ")return;
    const s=document.activeElement;
    if(!s||!s.dataset||!s.dataset.imgs)return;
    e.stopPropagation(); e.preventDefault();
    openFrom(s,null);
  },true);
}
// รูปย่อของข้อหนึ่ง สำหรับที่ที่มีเนื้อที่พอ (หน้าต่างรายวันของปฏิทิน)
/* ป้ายของข้อหนึ่ง: "เครื่อง · ข้อ 4.1 ชื่อข้อ" (7 ก.ย. 2026)
 * ⚠ "|" คือตัวคั่นของ data-cap ต้องตัดออกจากชื่อข้อ ไม่งั้นป้ายจะเหลื่อมกันทั้งชุด */
function shotCap(it,who){
  const no=(it&&it.no!=null)?String(it.no).trim():"";
  const nm=String((it&&it.item)||"").trim();
  const part=(no?"ข้อ "+no+" ":"")+nm;
  return [who,part].filter(Boolean).join(" · ").split("|").join(" ").trim();
}
/* รูปทั้งใบ + ป้ายของแต่ละรูป — เดินลูปเดียวคืนทั้งคู่
 * ⚠ ห้ามแยกเขียนเป็นสองฟังก์ชัน วันหนึ่งจะเหลื่อมกันโดยไม่มีใครรู้ = ป้ายโกหกคนอ่าน */
function shotsOfRec(rec,who){
  const src=[],cap=[];
  ((rec&&rec.items)||[]).forEach((it)=>{
    (it.images||[]).forEach((f)=>{ src.push(shotSrc(f)); cap.push(shotCap(it,who)); });
  });
  return {src,cap};
}
function dayShots(imgs,cap){
  const list=(imgs||[]).map(shotSrc);
  if(!list.length)return"";
  return `<span class="day-shots" role="button" tabindex="0" data-imgs="${escapeHtml(list.join("|"))}"
    ${cap?`data-cap="${escapeHtml(Array.isArray(cap)?cap.join("|"):String(cap))}"`:""}
    title="${escapeHtml(cap&&!Array.isArray(cap)?cap+" — ":"")}ดูรูปที่ถ่ายไว้ ${list.length} รูป">`+
    list.map((s)=>`<img src="${escapeHtml(s)}" loading="lazy" />`).join("")+`</span>`;
}
// รวมรูปทั้งใบ (ทุกข้อ) — ใช้ตอนอยากดูรูปของทั้ง record รวดเดียว
function allShotsOf(rec){ return shotsOfRec(rec).src; }
function shotCountTag(list,label,caps){
  if(!list.length)return"";
  return `<span class="shot-count" role="button" tabindex="0" data-imgs="${escapeHtml(list.join("|"))}"
    ${caps&&caps.length===list.length?`data-cap="${escapeHtml(caps.join("|"))}"`:""}
    title="${escapeHtml(label||"ดูรูปที่ถ่ายไว้")} ${list.length} รูป">📷 ${list.length}</span>`;
}
