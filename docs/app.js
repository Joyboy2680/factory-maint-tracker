/* ====== Daily Check Machine - Checklist Edition ====== */
/* CSS ของหน้านี้ย้ายไปอยู่ที่ public/admin.css แล้ว (โหลดด้วย <link> ใน index.html)
   หน้าตั้งค่าระบบ (settings.html) ใช้ไฟล์เดียวกัน — อย่ายัดกลับมาไว้ใน JS อีก */

const TH_MONTHS = ["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน",
  "กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];

let MACHINES = [], machineMap = {}, CHECKLISTS = {};
// โซนของโรงงาน — ตอนนี้มีแค่ AUTOMATION แต่โครงรองรับหลายโซนแล้ว (ดู ZONES ใน server.js)
let ZONES = [], zoneMap = {};
let user = null, calDate = new Date(), allRecords = [];

/* ---------- ZONE helpers ---------- */
// record เก็บแค่ machine code → หาโซนจากเครื่องเสมอ (ไม่มี zone ในตัว record)
function zoneOfMachine(code){
  const m=machineMap[code]||(PM_MACHINES||[]).find((x)=>x.code===code);
  return (m&&m.zone)||(ZONES[0]&&ZONES[0].code)||"AUTOMATION";
}
function zoneInfo(code){
  return zoneMap[code]||{code,name:code,color:"#64748b",icon:"🏭"};
}
// กรอง record ตามโซน — "ALL" = ไม่กรอง
function inZone(machineCode,zone){
  return !zone||zone==="ALL"||zoneOfMachine(machineCode)===zone;
}
// โซนที่กำลังดูอยู่ ("ALL" = ทุกโซน)
//   เข้าจากการ์ดหน้าแรก (/automation?zone=AUTOMATION) -> ล็อกไว้ที่โซนนั้นเลย
//   เข้า /automation ตรง ๆ -> เริ่มที่ "ทุกโซน" แล้วค่อยไล่เลือกจากการ์ด ZONE ในหน้ารายการ
//   ?zone อยู่ใน URL อยู่แล้ว การกด refresh จึงยังอยู่โซนเดิม ไม่ต้องเก็บ state ซ้ำ
let currentZone="ALL";
// ────────────────────────────────────────────────────────────────────────────
// สวิตช์เดียวคุมการ "แสดงชื่อโซน" ในแอปนี้
//   false = หน้าตาเหมือนก่อนมีโซน — ไม่มีชั้นการ์ด ZONE, ไม่มีป้ายโซน, ไม่มี dropdown โซน
//           (ตอนนี้เลือกโซนที่หน้าแรกแล้ว เข้ามาถึงนี่ก็อยู่ในโซนเดียวอยู่แล้ว)
//   true  = เปิดชั้นการ์ด ZONE กลับมา (เดือน → ZONE → เครื่อง) + ป้ายโซน + dropdown
//
// การกรองตามโซนยังทำงานเต็มที่ทั้งสองแบบ (currentZone มาจาก ?zone= ใน URL) —
// สวิตช์นี้คุมแค่ "หน้าตา" เท่านั้น  โค้ดการ์ด ZONE ยังอยู่ครบ ห้ามลบ
const SHOW_ZONE_LAYER=false;
// ────────────────────────────────────────────────────────────────────────────
// สวิตช์แผง "กำลังออนไลน์" ใน sidebar (รายชื่อคนที่เปิดหน้านี้ค้างอยู่)
//   false = ซ่อนแผงทิ้ง  ·  true = โชว์กลับมา
// ซ่อนเฉยๆ ไม่ได้ลบ — โค้ด renderPresence() กับสาย SSE ฝั่ง server ยังอยู่ครบ
// ป้าย "● เชื่อมต่อแล้ว" (#liveStatus) เป็นคนละอัน ไม่โดนสวิตช์นี้ ยังขึ้นตามเดิม
const SHOW_ONLINE_PANEL=false;
// ────────────────────────────────────────────────────────────────────────────
// เครื่อง/รายการ "ในขอบเขตโซนที่กำลังดูอยู่" — currentZone==="ALL" คืนทุกอย่างเหมือนเดิม
// ทุกหน้าในแอปนี้ (ปฏิทิน/Dashboard/PM/QR/ฟอร์มบันทึก) ดึงผ่าน 2 ฟังก์ชันนี้
/* เครื่องที่ "แสดงบนจอ" ของโซนที่ดูอยู่ — ทุกลิสต์ที่ผู้ใช้เห็นต้องผ่านตัวนี้
 * m.hidden = เครื่องที่ยังอยู่ในระบบแต่หน้างานไม่ได้เช็คแล้ว (ตั้งใน MACHINES ฝั่ง server)
 * ตัดออกแค่ "ลิสต์ที่โชว์" เท่านั้น — machineMap ยังมีครบ ใบเช็คเก่าของเครื่องที่ซ่อนจึงยังขึ้นชื่อถูก */
function zMachines(){
  const vis=MACHINES.filter((m)=>!m.hidden);
  return currentZone==="ALL"?vis:vis.filter((m)=>m.zone===currentZone);
}
// เครื่องที่ซ่อนไว้ (m.hidden ฝั่ง server) — ข้อมูลเก่ายังอยู่ใน DB แต่ไม่ต้องโผล่ในหน้าจอไหนอีก
// ทั้งการ์ดสรุป ตารางรายการทั้งหมด ปฏิทิน และตัวนับของวัน ต้องกรองด้วยตัวนี้เหมือนกันหมด
function isHiddenMc(code){ return !!(machineMap[code]||{}).hidden; }
function zRecords(){
  const vis=allRecords.filter((r)=>!isHiddenMc(r.machine));
  return currentZone==="ALL"?vis:vis.filter((r)=>inZone(r.machine,currentZone));
}
// เครื่อง PM ที่มี checklist และอยู่ในโซนที่กำลังดูอยู่
function zPmMachines(codes){
  return PM_MACHINES.filter((m)=>codes.includes(m.code)&&inZone(m.code,currentZone)&&!m.hidden);
}
// ป้ายโซนบน sidebar — บอกว่ากำลังดูโซนไหน กดเพื่อกลับไปดูทุกโซน
function renderZoneChip(){
  const el=$("zoneChip"); if(!el)return;
  if(!SHOW_ZONE_LAYER||currentZone==="ALL"){ el.classList.add("hidden"); el.innerHTML=""; return; }
  const z=zoneInfo(currentZone);
  el.classList.remove("hidden");
  el.style.setProperty("--zone-color",z.color||"#3b82f6");
  el.innerHTML=`<span class="zc-ic">${z.icon||"🏭"}</span>
    <span class="zc-name">${escapeHtml((z.name||currentZone).toUpperCase())}</span>
    <button type="button" class="zc-clear" title="ดูทั้งหมด">✕</button>`;
  el.querySelector(".zc-clear").onclick=()=>switchZone("ALL");
}
// เปลี่ยนโซนทั้งแอป — ต้องสร้าง dropdown เครื่องใหม่ เพราะรายชื่อเครื่องเปลี่ยนตามโซน
// เรียกได้จากทุกทาง: ป้ายโซน, dropdown "ทุกโซน", การ์ด ZONE, ปุ่ม "← กลับเลือกโซน"
function switchZone(code){
  const next=(code&&zoneMap[code])?code:"ALL";
  if(next===currentZone){ renderZoneChip(); return; }
  currentZone=next;
  const u=new URL(location.href);
  if(currentZone==="ALL")u.searchParams.delete("zone"); else u.searchParams.set("zone",currentZone);
  history.replaceState(null,"",u);      // กด refresh แล้วยังอยู่โซนเดิม
  if(typeof applyRoleUI==="function")applyRoleUI();   // สลับพื้นที่ = สิทธิ์อาจเปลี่ยน
  // dropdown เครื่องพวกนี้สร้างครั้งเดียวแล้วจำไว้ ต้องล้างให้สร้างใหม่ตามโซนใหม่
  pmInited=false;                                    // หน้า PM (#pmMachine) สร้างใน initPmView
  if($("bulkMachine"))$("bulkMachine").innerHTML="";  // กล่อง bulk สร้างใน fillBulkSelects
  matrixGuides={};                                   // cache รูปคู่มือของตาราง ผูกกับเครื่อง
  // เก็บช่วงเวลาที่ผู้ใช้เลือกไว้ — buildSelectors() รีเซ็ต dropdown ทั้งหมด
  const keep={recYear:$("recYear").value,recMonth:$("recMonth").value,
              dashYear:$("dashYear").value,dashMonth:$("dashMonth").value};
  buildSelectors();
  Object.entries(keep).forEach(([id,v])=>{ if($(id))$(id).value=v; });
  $("recMachine").value="ALL";
  renderZoneChip();
}
// ให้ currentZone ตาม <select id="recZone"> เสมอ (การ์ด/ปุ่มกลับ เซ็ตค่าลง select ตรง ๆ)
function syncZoneFromSelect(){
  // ตอน SHOW_ZONE_LAYER=false ไม่มีชั้นการ์ดพื้นที่ให้กด -> currentZone คือความจริง
  // ห้ามให้ค่าใน <select> (ที่ถูกซ่อนไว้และเคยถูกรีเซ็ตเป็น ALL) ลากโซนหลุด
  if(!SHOW_ZONE_LAYER){ if($("recZone"))$("recZone").value=currentZone; return; }
  const v=$("recZone")?$("recZone").value:"ALL";
  if(v!==currentZone)switchZone(v);
}
/* โซนที่หน้า "รายการทั้งหมด" กำลังดูอยู่ — ใช้ตัวนี้เท่านั้น อย่าอ่าน #recZone ตรง ๆ
 * เพราะ <select> ถูกซ่อนตอนปิดชั้นพื้นที่ และมีหลายที่ที่รีเซ็ตมันเป็น "ALL"
 * ผลคือกดสลับ Daily/PM ทีเดียว หลุดไปเห็นของทุกพื้นที่ (และ "อนุมัติทั้งหมด" ก็ไปโดนพื้นที่อื่น) */
function recZoneVal(){
  if(!SHOW_ZONE_LAYER)return currentZone;
  return $("recZone")?$("recZone").value:"ALL";
}
// อ่านโซนจาก URL — ต้องเรียก "ก่อน" buildSelectors() เพราะ dropdown เครื่องต่าง ๆ
// ถูกกรองตาม currentZone (ตัว <select> โซนเองถูกเซ็ตค่าใน buildSelectors)
function applyZoneFromUrl(){
  const p=new URLSearchParams(location.search);
  const z=p.get("zone");
  let next=(z&&zoneMap[z])?z:"ALL";
  /* เข้าผ่าน QR หน้าเครื่อง (?m=ICT&k=…) ไม่มี zone ติดมาด้วย — เอาพื้นที่ของเครื่องนั้นเลย
   * ไม่งั้นสแกนบนมือถือแล้วได้ทั้งโรงงานปนกัน และ zoneReadOnly() ก็ไม่ทำงาน
   * (มันคืน false ตอน currentZone==="ALL") คนพื้นที่อื่นจะกรอกจนจบแล้วค่อยโดน 403 ตอนกดบันทึก
   * ทำฝั่งนี้แทนการฝัง zone ลง QR เพราะป้ายที่พิมพ์แปะไปแล้วจะได้ไม่ต้องพิมพ์ใหม่ */
  if(next==="ALL"){
    const mz=(machineMap[p.get("m")]||{}).zone;
    if(mz&&zoneMap[mz])next=mz;
  }
  currentZone=next;
  // เขียนกลับลง URL ด้วย กด refresh หรือแชร์ลิงก์ต่อแล้วยังอยู่พื้นที่เดิม
  if(currentZone!=="ALL"&&z!==currentZone){
    const u=new URL(location.href); u.searchParams.set("zone",currentZone); history.replaceState(null,"",u);
  }
  // ลิงก์ "กลับหน้าหลัก" -> กลับไปหน้ารวมระบบของพื้นที่นี้ ไม่ใช่หน้าเลือกพื้นที่
  if(currentZone!=="ALL")
    document.querySelectorAll('a[href="/"]').forEach((a)=>{ a.href="/?zone="+encodeURIComponent(currentZone); });
}

const $ = (id) => document.getElementById(id);
let authToken = sessionStorage.getItem("dcm_token") || "";
/* ---------- จำรหัสแอดมินไว้ระหว่างที่ยังเปิดใช้งานอยู่ ----------
 * รหัสแอดมิน (adminPwOK ฝั่ง server) เป็นด่านที่สองของทุกปุ่มที่แก้ของกลาง — ต้องอยู่
 * เพราะเครื่องหน้างานล็อกอินค้างไว้ตลอด (session ของ admin ไม่หมดอายุ)
 * แต่ไม่ต้องพิมพ์ซ้ำทุกครั้ง: พิมพ์ครั้งแรกในแท็บนี้แล้วจำไว้จนกว่าจะออกจากระบบ/ปิดแท็บ
 * เก็บใน sessionStorage (แท็บใครแท็บมัน ปิดแล้วหาย) — ไม่ได้ส่งไปไหนเพิ่ม เพราะเดิมก็ส่งรหัสนี้ไปกับทุกคำสั่งอยู่แล้ว
 * รหัสผิดเมื่อไหร่ (server ตอบ "รหัสแอดมินไม่ถูกต้อง") ลืมทันที รอบหน้าจะถามใหม่ */
const ADM_PW_KEY = "dcm_admpw";
const admPwGet = () => { try { return sessionStorage.getItem(ADM_PW_KEY) || ""; } catch { return ""; } };
const admPwSet = (v) => { try { v ? sessionStorage.setItem(ADM_PW_KEY, v) : sessionStorage.removeItem(ADM_PW_KEY); } catch {} };
// ช่องรหัสแอดมินทุกช่องในหน้านี้ — เติมให้อัตโนมัติเมื่อจำไว้แล้ว
const ADM_PW_SEL = "#dfPw,#pmfPw,#passAdminPw,#adminPwInput";   // รูปคู่มือไม่ใช้รหัสแอดมินแล้ว (16 ต.ค. 2026)
function admPwFill(){
  const v = admPwGet();
  if (!v) return;
  document.querySelectorAll(ADM_PW_SEL).forEach((el) => { if (el && !el.value) el.value = v; });
}

/* โหลดข้อมูลไม่สำเร็จ (30 ก.ย. 2026) — เดิม 13 จุดเป็น catch{} ว่าง: เน็ตกระตุกทีเดียว Dashboard/PM ขึ้นว่าง
 * หรือค้างข้อมูลเก่าโดยไม่มีอะไรบอก คนอ่านนึกว่า "ยังไม่มีใครเช็ค" · ตอนนี้ขึ้นแถบล่างจอ (errBar ใน appver.js)
 * กันถี่: เรื่องเดียวกันขึ้นได้ครั้งเดียวต่อนาที */
const _loadFailAt={};
function loadFail(what,e){
  const now=Date.now(); if(now-(_loadFailAt[what]||0)<60000)return; _loadFailAt[what]=now;
  const msg=`โหลด${what}ไม่สำเร็จ — ข้อมูลบนจออาจเป็นของเดิม ลองรีเฟรช (${(e&&e.message)||"ไม่ทราบสาเหตุ"})`;
  if(typeof errBar==="function")errBar(msg); else console.error(msg);
}
const api = (url, opts) => {
  opts = opts || {};
  opts.headers = Object.assign({}, opts.headers, authToken ? { "x-auth-token": authToken } : {});
  // รหัสผ่านของ "ผู้ใช้" (ล็อกอิน/สมัคร/รีเซ็ต) ไม่ใช่รหัสแอดมิน อย่าไปจำ
  let pw = "";
  if (!/^\/api\/auth\/|reset-password/.test(url)) {
    try { if (typeof opts.body === "string" && opts.body.includes('"password"')) pw = JSON.parse(opts.body).password || ""; } catch {}
  }
  /* ⚠ ทุกทางที่ล้มต้อง throw เป็นข้อความภาษาคนเสมอ ห้ามปล่อยให้ r.json() พังเงียบ ๆ
   * เดิมถ้าเน็ตกระตุก หรือ server ตอบเป็นหน้า HTML (เช่น ก้อนเกิน 20mb) promise จะ reject ลอย
   * ทั้งหน้านี้ไม่มีตัวรับ = จอไม่ขยับเลยสักนิด ช่างคิดว่ามือถือค้าง แล้วใบไม่เข้าระบบ
   * ตัวเรียกต้องมี try/catch ของตัวเอง (ดู saveRecord) — ตัวสำรองสุดท้ายอยู่ใน appver.js */
  return fetch(url, opts).then(
    (r) => r.json().catch(() => {
      throw new Error(r.status >= 500
        ? "เซิร์ฟเวอร์ทำงานผิดพลาด (" + r.status + ") — ลองใหม่อีกครั้ง"
        : "เซิร์ฟเวอร์ตอบกลับมาในรูปแบบที่อ่านไม่ออก (" + r.status + ")");
    }),
    () => { throw new Error("ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"); }
  ).then((j) => {
    if (pw) { if (j && /รหัสแอดมินไม่ถูกต้อง/.test(j.error || "")) admPwSet(""); else if (!(j && j.error)) admPwSet(pw); }
    return j;
  });
};

function escapeHtml(s){return String(s).replace(/[&<>"']/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function toLocalYMD(d){const y=d.getFullYear();const m=String(d.getMonth()+1).padStart(2,"0");const day=String(d.getDate()).padStart(2,"0");return `${y}-${m}-${day}`;}
function fmtDateTime(iso){if(!iso)return"-";const d=new Date(iso);const p=(n)=>String(n).padStart(2,"0");return `${p(d.getDate())}/${p(d.getMonth()+1)}/${d.getFullYear()+543} ${p(d.getHours())}:${p(d.getMinutes())} น.`;}
function fmtDate(ymd){const d=new Date(ymd+"T00:00:00");return `${d.getDate()}/${d.getMonth()+1}/${d.getFullYear()+543}`;}
// 4 symbols from the real paper form
const SYMBOLS = [
  { v:"O", label:"สามารถใช้งานได้", short:"ปกติ" },
  { v:"X", label:"ผิดปกติ ไม่สามารถใช้งานได้", short:"NG" },
  { v:"-", label:"ไม่ได้ใช้งาน", short:"ไม่ใช้" },
  { v:"⊗", label:"พบสิ่งผิดปกติและได้แก้ไขแล้ว", short:"แก้แล้ว" },
];
function countNG(r){return (r.items||[]).filter((i)=>i.result==="X").length;}
function countDone(r){return (r.items||[]).filter((i)=>i.result||i.value).length;}

/* ---------- Login / Register / Guest ---------- */
let currentRole = "guest";
let autoLogoutTimer = null;

/* ---------- สแกน QR หน้าเครื่อง: Production หรือ Engineer (6 ต.ค. 2026) ----------
 * หน้างาน: "อยากให้สแกน QR CODE มีให้เลือกว่าเป็น Production หรือ ENGINEER เพราะในอนาคตจะใช้ร่วมกัน"
 *   + "คืออยากให้แบบเข้าเพื่อแจ้ง Line Stop" — Production ไปหน้าแจ้งหยุดไลน์ของเครื่องนั้น · Engineer = ตรวจเช็คเหมือนเดิม
 * ⚠ ถาม **ก่อนหน้าล็อกอิน** — Production ไม่มีบัญชี (หน้า /linestop ไม่ต้องล็อกอิน)
 * ⚠ ถามเฉพาะพื้นที่ที่มีระบบ linestop (AUTOMATION · ROBOT SOLDERING) — พื้นที่อื่น Production ยังไม่มีอะไรให้ทำ
 *   ถามไปก็แค่เพิ่มอีกหนึ่งแตะให้ช่างทุกครั้งที่สแกน · เพิ่ม linestop ให้พื้นที่ไหน ตัวเลือกโผล่เอง
 * ⚠ ถามไม่สำเร็จ (เน็ต/เซิร์ฟเวอร์) = ไปทางช่างตามเดิม ห้ามขวางการเช็ค · ลิงก์ที่มี ?t= (daily/pm) ข้ามด่านนี้ */
async function qrRoleGate(){
  const p=new URLSearchParams(location.search);
  const m=p.get("m");
  if(!m||!p.get("k")||p.get("t"))return true;
  let mc=null,z=null;
  try{
    const [ms,zs]=await Promise.all([api("/api/machines"),api("/api/zones")]);
    mc=(Array.isArray(ms)?ms:[]).find((x)=>x.code===m);
    z=mc&&(Array.isArray(zs)?zs:[]).find((x)=>x.code===mc.zone);
  }catch{ return true; }
  if(!mc||!z||!(z.systems||[]).includes("linestop"))return true;
  /* SIS ปิดงานซ่อมต้องสแกน QR ที่เครื่อง (26 พ.ย. 2026 หน้างาน: "SIS ตอนปิดงานจะให้สแกนที่เครื่องนั้นๆ")
   * เครื่องนี้มีใบที่ช่างกำลังซ่อมอยู่ = ปุ่ม "✅ ปิดงานซ่อม" บนสุด → จำกุญแจ QR ไว้ในแท็บนี้ (sessionStorage lsa_qr) แล้วไปหน้า Line Stop
   * ให้ lsalert.js เปิดกล่องซ่อมเสร็จของใบนั้น และส่งกุญแจไปกับคำขอ (server เทียบกับกุญแจของเครื่องนั้น) · ถามไม่สำเร็จ = ไม่มีปุ่ม ไม่ขวาง */
  let closing=[];
  try{ const a=await api("/api/linestop/alerts?zone="+encodeURIComponent(mc.zone)); closing=((a&&a.fixing)||[]).filter((x)=>x.machine===m&&x.scan); }catch{}
  const pick=await new Promise((resolve)=>{
    const box=document.createElement("div");
    box.className="nice-modal";
    box.innerHTML=`<div class="nice-card qr-pick">
      <div class="nice-head"><span class="nice-icon">📱</span><span class="nice-title">${escapeHtml(mc.name||m)}</span></div>
      <div class="nice-msg">คุณคือใคร?</div>
      <div class="qr-pick-btns">
        ${closing.map((x)=>`<button class="qrp qrp-close" data-v="close:${x.id}"><span class="qrp-ic">✅</span><b>ปิดงานซ่อม</b><small>${escapeHtml(x.issue||"")}${x.tech?" · 🔧 "+escapeHtml(x.tech):""}</small></button>`).join("")}
        <button class="qrp qrp-prod" data-v="prod"><span class="qrp-ic">🏭</span><b>Production</b><small>แจ้งเครื่องหยุด (Line Stop)</small></button>
        <button class="qrp qrp-eng" data-v="eng"><span class="qrp-ic">🔧</span><b>Engineer</b><small>ตรวจเช็คเครื่อง</small></button>
      </div>
    </div>`;
    document.body.appendChild(box);
    box.querySelectorAll(".qrp").forEach((b)=>{b.onclick=()=>{box.remove();resolve(b.dataset.v);};});
  });
  if(pick==="prod"){ location.href="/linestop?"+new URLSearchParams({zone:mc.zone,m}).toString(); return false; }
  if(String(pick).startsWith("close:")){
    try{ sessionStorage.setItem("lsa_qr",JSON.stringify({m,k:p.get("k"),at:Date.now()})); }catch{}
    location.href="/linestop?"+new URLSearchParams({zone:mc.zone,close:String(pick).slice(6)}).toString(); return false;
  }
  return true;
}
function initLogin(){
  qrRoleGate().then((go)=>{ if(go)initLoginNow(); });
}
function initLoginNow(){
  // ลิงก์เมล: ?leaderkey=X -> เข้าเป็น Leader อัตโนมัติ
  const lk=new URLSearchParams(location.search).get("leaderkey");
  if(lk){
    api("/api/auth/link-login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({key:lk})})
      .then((r)=>{ if(r.ok){ setSession(r.token,r.user); enterApp(); } else { showLogin(); } })
      .catch(()=>showLogin());
    return;
  }
  // ถ้ามี token เดิม -> เช็คว่ายัง valid ไหม
  if(authToken){
    api("/api/auth/me").then((r)=>{
      /* ยังต้องตั้งรหัสใหม่ (รีเซ็ตไว้ / ยังใช้รหัสตั้งต้น) — เดิมเช็คแค่ตอนกดล็อกอิน แต่ session ผู้ดูแลไม่หมดอายุ
       * เครื่องที่ล็อกอินค้างไว้จึงไม่เคยโดนบังคับเลย (30 ก.ย. 2026) */
      if(r && r.user){ setSession(authToken,r.user); if(r.user.mustChangePw){ openPasswordModal({forced:true,pwDefault:!!r.user.pwDefault}); return; } enterApp(); }
      else { authToken=""; sessionStorage.removeItem("dcm_token"); admPwSet(""); showLogin(); }
    }).catch(()=>showLogin());
  } else showLogin();

  if($("loginBtn"))$("loginBtn").onclick=doLogin;
  if($("guestBtn"))$("guestBtn").onclick=doGuest;
  if($("registerBtn"))$("registerBtn").onclick=doRegister;
  if($("showRegister"))$("showRegister").onclick=()=>toggleRegister(true);
  if($("showLogin"))$("showLogin").onclick=()=>toggleRegister(false);
  if($("loginPass"))$("loginPass").addEventListener("keydown",(e)=>{if(e.key==="Enter")doLogin();});
  if($("forgotBtn"))$("forgotBtn").onclick=showForgotHelp;
  mountPwEye("loginPass"); mountPwEye("regPass");
}
function showLogin(){ if($("loginScreen"))$("loginScreen").classList.remove("hidden"); }
function toggleRegister(show){
  if($("regBox"))$("regBox").style.display=show?"block":"none";
  if($("loginBox"))$("loginBox").style.display=show?"none":"block";
}
async function doLogin(){
  const username=$("loginName").value.trim(), password=$("loginPass").value;
  if(!username){$("loginErr").textContent="กรุณากรอกชื่อผู้ใช้";return;}
  const btn=$("loginBtn"); if(btn){btn.disabled=true;btn.textContent="กำลังเข้าสู่ระบบ…";}
  const r=await api("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username,password})});
  if(btn){btn.disabled=false;btn.textContent="เข้าสู่ระบบ";}
  if(r.ok){
    setSession(r.token,r.user);
    // ผู้ดูแลเพิ่งรีเซ็ตรหัสให้ -> ต้องตั้งรหัสของตัวเองก่อน ถึงจะเข้าใช้งานได้
    if(r.user&&r.user.mustChangePw){ openPasswordModal({forced:true,current:password,pwDefault:!!r.user.pwDefault}); return; }
    enterApp();
  }
  else {
    $("loginErr").textContent=r.error||"เข้าสู่ระบบไม่สำเร็จ";
    if(r.wait)startLoginCooldown(r.wait);   // นับถอยหลังให้เห็น จะได้ไม่กดรัวเปล่า ๆ
  }
}
// นับถอยหลังตอนโดนหน่วงเพราะใส่รหัสผิดหลายครั้ง
let loginCooldownTimer=null;
function startLoginCooldown(sec){
  const btn=$("loginBtn"), err=$("loginErr"); if(!btn)return;
  clearInterval(loginCooldownTimer);
  let left=sec; btn.disabled=true;
  const tick=()=>{
    if(left<=0){ clearInterval(loginCooldownTimer); btn.disabled=false; btn.textContent="เข้าสู่ระบบ"; if(err)err.textContent=""; return; }
    btn.textContent=`รออีก ${left} วินาที`; left--;
  };
  tick(); loginCooldownTimer=setInterval(tick,1000);
}
/* "ลืมรหัสผ่าน" - ระบบนี้ไม่ได้เก็บอีเมลรายคน จึงส่งลิงก์รีเซ็ตเองไม่ได้
 * ทางที่ใช้จริงคือไปหาผู้ดูแล/หัวหน้าให้กดรีเซ็ตให้ -> บอกไปเลยว่าต้องหาใคร */
async function showForgotHelp(){
  const box=$("loginErr"); if(!box)return;
  let names="ผู้ดูแลระบบ";
  try{
    const r=await api("/api/auth/who-to-ask");
    const list=(r&&r.admins||[]).map((a)=>(a.displayName||a.username)+(a.role==="admin"?" (ผู้ดูแลระบบ)":a.supervisor?" (Supervisor)":" (หัวหน้า)"));
    if(list.length)names=list.join(" · ");
  }catch{}
  box.style.color="";
  box.innerHTML=`<div class="login-help">
    <b>ลืมรหัสผ่าน?</b>
    <span>ระบบนี้ไม่ได้เก็บอีเมลรายคน จึงส่งลิงก์รีเซ็ตให้เองไม่ได้</span>
    <span>ให้แจ้ง <b>${escapeHtml(names)}</b> กดรีเซ็ตรหัสให้ที่หน้า <b>ตั้งค่าระบบ → จัดการผู้ใช้</b></span>
    <span>จะได้รหัสชั่วคราวมา 1 ชุด เข้าระบบแล้วตั้งรหัสใหม่ของตัวเองทันที</span>
  </div>`;
}
// ปุ่มลูกตาโชว์/ซ่อนรหัส - หน้างานพิมพ์บนจอสัมผัส พิมพ์ผิดแล้วไม่รู้ตัว
function mountPwEye(inputId){
  const inp=$(inputId); if(!inp||inp.dataset.eye)return;
  inp.dataset.eye="1";
  const wrap=document.createElement("div"); wrap.className="pw-wrap";
  inp.parentNode.insertBefore(wrap,inp); wrap.appendChild(inp);
  const b=document.createElement("button");
  b.type="button"; b.className="pw-eye"; b.textContent="\u{1F441}\uFE0F"; b.title="แสดง/ซ่อนรหัสผ่าน";
  b.onclick=()=>{ const on=inp.type==="password"; inp.type=on?"text":"password"; b.classList.toggle("on",on); };
  wrap.appendChild(b);
}
async function doGuest(){
  const r=await api("/api/auth/guest",{method:"POST"});
  if(r.ok){ setSession(r.token,r.user); enterApp(); }
}
async function doRegister(){
  const username=$("regName").value.trim(), password=$("regPass").value;
  /* ชื่อจริง — server บังคับอยู่แล้ว (ยกเว้นเลขพนักงานที่มีในทะเบียน Name_List)
   * ที่นี่ไม่เช็คซ้ำ ปล่อยให้ server ตอบ จะได้ไม่ไปบล็อกคนที่ระบบรู้ชื่ออยู่แล้ว */
  const name=($("regReal")?$("regReal").value:"").trim();
  if(username.length<2||password.length<4){$("regErr").style.color="#dc2626";$("regErr").textContent="ชื่อผู้ใช้อย่างน้อย 2 ตัว · รหัสผ่านอย่างน้อย 4 ตัว";return;}
  // สมัครจากหน้าไหน = เป็นสมาชิกของพื้นที่นั้น (พื้นที่มาจาก ?zone= ใน URL)
  const zoneParam=new URLSearchParams(location.search).get("zone")||"";
  const r=await api("/api/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username,password,name,zone:zoneParam})});
  if(r.ok){ $("regErr").style.color="#16a34a"; $("regErr").textContent=r.message||"สมัครแล้ว รออนุมัติ"; setTimeout(()=>toggleRegister(false),2000); }
  else { $("regErr").style.color="#dc2626"; $("regErr").textContent=r.error||"สมัครไม่สำเร็จ"; }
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
  user={name:u.username,ip:"-",displayName:u.displayName||"",status:u.status||"",emoji:u.emoji||"",
        zone:u.zone,zones:u.zones||(u.zone?[u.zone]:[]),   // zones = ทุกพื้นที่ที่แก้ข้อมูลได้ (คนเดียวดูแลหลายที่ได้)
        allZones:!!u.allZones,mustChangePw:!!u.mustChangePw,
        supervisor:!!u.supervisor};   // Supervisor = role "leader" + ธงนี้ (สิทธิ์เท่าหัวหน้า ต่างแค่ยศที่แสดง/รอบเมล)
  currentRole=u.role;
}
async function doLogout(){
  try{ await api("/api/auth/logout",{method:"POST"}); }catch{}
  authToken=""; sessionStorage.removeItem("dcm_token"); admPwSet("");   // ออกจากระบบ = ลืมรหัสแอดมินด้วย
  location.href="/";
}
// Auto logout 30 นาที (ยกเว้น admin)
function resetAutoLogout(){
  if(autoLogoutTimer)clearTimeout(autoLogoutTimer);
  if(currentRole==="admin")return; // admin ไม่ logout
  autoLogoutTimer=setTimeout(()=>{ niceAlert({icon:"\u{23F0}",title:"หมดเวลาการใช้งาน",message:"ไม่ได้ใช้งานมาเกิน 30 นาที กรุณาเข้าสู่ระบบใหม่"}); doLogout(); }, 30*60*1000);
}

/* ตั้งชื่อที่แสดง/สถานะเองได้เฉพาะหัวหน้าขึ้นไป (หน้างานสั่ง 8 ก.ย. 2026)
 * ต่ำกว่านั้นให้โชว์ชื่อจริงจากทะเบียนพนักงานอย่างเดียว ใบเช็คจะได้ย้อนไปหาตัวคนได้
 * — ปุ่มยังอยู่ แต่กลายเป็น "เปลี่ยนรหัสผ่าน" ตรง ๆ ไม่งั้นสมาชิกจะไม่มีทางเปลี่ยนรหัสเลย */
const canEditProfile=()=>currentRole==="leader"||currentRole==="admin";
function renderSideProfile(){
  const nameEl=$("sideName"); if(!nameEl)return;
  const disp=(user.displayName||user.name);
  const btn=canEditProfile()
    ? `<button class="side-edit-btn" title="แก้ไขชื่อ/สถานะ">✏️</button>`
    : `<button class="side-edit-btn side-pw-btn" title="เปลี่ยนรหัสผ่าน">🔑</button>`;
  nameEl.innerHTML=`${user.emoji?`<span class="side-emoji">${escapeHtml(user.emoji)}</span> `:""}<span class="side-dispname">${escapeHtml(disp)}</span> ${btn}`;
  // status ใต้ป้าย role
  let st=$("sideStatus");
  if(user.status&&canEditProfile()){
    if(!st){ st=document.createElement("div"); st.id="sideStatus"; st.className="side-status"; const badge=$("roleBadge"); if(badge)badge.insertAdjacentElement("afterend",st); else nameEl.insertAdjacentElement("afterend",st); }
    st.textContent="“"+user.status+"”";
  } else if(st){ st.remove(); }
  const eb=nameEl.querySelector(".side-edit-btn");
  if(eb)eb.onclick=()=>{ canEditProfile()?openProfileEditor():openPasswordModal(); };
}
function openProfileEditor(){
  const cur=user.displayName||user.name;
  const box=document.createElement("div");
  box.className="profile-modal";
  box.innerHTML=`<div class="profile-card">
    <div class="profile-title">แก้ไขโปรไฟล์ <span class="profile-lock">🔒 บัญชี ${escapeHtml(user.name)} (ล็อค)</span></div>
    <label>อีโมจิหน้าชื่อ</label>
    <div class="emoji-row">${["","😎","🔥","⭐","🦄","🐱","🚀","💪","🎯","👑","🌈","☕"].map((e)=>`<button class="emoji-pick${(user.emoji||"")===e?" sel":""}" data-e="${e}">${e||"ไม่มี"}</button>`).join("")}</div>
    <label>ชื่อที่แสดง</label>
    <input id="pfName" type="text" maxlength="30" value="${escapeHtml(cur)}" placeholder="ชื่อเล่น/ชื่อที่อยากให้แสดง" />
    <label>สถานะ (ข้อความเล่นๆ)</label>
    <input id="pfStatus" type="text" maxlength="40" value="${escapeHtml(user.status||"")}" placeholder="เช่น กำลังลุย! / ง่วง..." />
    <div class="profile-btns">
      <button id="pfPw" class="pf-ghost pf-pw" title="เปลี่ยนรหัสผ่านของบัญชีนี้">\u{1F511} เปลี่ยนรหัสผ่าน</button>
      <span class="pf-gap"></span>
      <button id="pfCancel" class="pf-ghost">ยกเลิก</button>
      <button id="pfSave" class="pf-save">บันทึก</button>
    </div>
  </div>`;
  document.body.appendChild(box);
  let pickedEmoji=user.emoji||"";
  box.querySelectorAll(".emoji-pick").forEach((b)=>{b.onclick=()=>{pickedEmoji=b.dataset.e;box.querySelectorAll(".emoji-pick").forEach((x)=>x.classList.remove("sel"));b.classList.add("sel");};});
  const close=()=>box.remove();
  box.querySelector("#pfCancel").onclick=close;
  const pfPw=box.querySelector("#pfPw");
  if(pfPw)pfPw.onclick=()=>{ close(); openPasswordModal(); };
  box.onclick=(e)=>{if(e.target===box)close();};
  box.querySelector("#pfSave").onclick=async()=>{
    const displayName=box.querySelector("#pfName").value.trim();
    const status=box.querySelector("#pfStatus").value.trim();
    const r=await api("/api/auth/profile",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({displayName,status,emoji:pickedEmoji})});
    if(r.ok){ user.displayName=r.displayName;user.status=r.status;user.emoji=r.emoji; renderSideProfile(); close(); }
    else niceAlert({title:"บันทึกไม่สำเร็จ",message:r.error||"ลองใหม่อีกครั้ง"});
  };
}

/* ---------- เปลี่ยนรหัสผ่านของตัวเอง ----------
 * forced = ผู้ดูแลเพิ่งรีเซ็ตรหัสให้ ยังไม่ให้เข้าใช้งานจนกว่าจะตั้งรหัสใหม่ (ปิดกล่องไม่ได้)
 * current = รหัสที่เพิ่งใช้ล็อกอิน เติมให้เลย จะได้ไม่ต้องพิมพ์รหัสชั่วคราวยาว ๆ ซ้ำ */
function openPasswordModal(opt){
  opt=opt||{};
  const box=document.createElement("div");
  box.className="profile-modal";
  box.innerHTML=`<div class="profile-card pw-card">
    <div class="profile-title">${opt.forced?"\u{1F511} ตั้งรหัสผ่านใหม่":"\u{1F511} เปลี่ยนรหัสผ่าน"}
      <span class="profile-lock">บัญชี ${escapeHtml(user.name)}</span></div>
    ${opt.forced?`<div class="pw-forced">${opt.pwDefault?"บัญชีนี้ยังใช้รหัสตั้งต้น (1234) ที่ใครก็รู้ — ตั้งรหัสใหม่ก่อนเริ่มใช้งาน":"ผู้ดูแลระบบรีเซ็ตรหัสให้คุณแล้ว — ตั้งรหัสของตัวเองก่อนเริ่มใช้งาน"}</div>`:""}
    <label>รหัสผ่านเดิม</label>
    <input id="pwCur" type="password" autocomplete="off" placeholder="${opt.forced&&!opt.pwDefault?"รหัสชั่วคราวที่ได้รับมา":"รหัสที่ใช้อยู่ตอนนี้"}" value="${escapeHtml(opt.current||"")}" />
    <label>รหัสผ่านใหม่</label>
    <input id="pwNew" type="password" autocomplete="new-password" placeholder="อย่างน้อย 4 ตัว" />
    <label>ยืนยันรหัสผ่านใหม่</label>
    <input id="pwNew2" type="password" autocomplete="new-password" placeholder="พิมพ์รหัสใหม่อีกครั้ง" />
    <div class="pw-msg" id="pwMsg"></div>
    <div class="profile-btns">
      ${opt.forced?"":`<button id="pwCancel" class="pf-ghost">ยกเลิก</button>`}
      <button id="pwSave" class="pf-save">บันทึกรหัสใหม่</button>
    </div>
  </div>`;
  document.body.appendChild(box);
  ["pwCur","pwNew","pwNew2"].forEach(mountPwEye);
  const close=()=>box.remove();
  if(!opt.forced){
    box.querySelector("#pwCancel").onclick=close;
    box.onclick=(e)=>{if(e.target===box)close();};
  }
  const msg=box.querySelector("#pwMsg");
  const say=(t,ok)=>{ msg.textContent=t; msg.className="pw-msg "+(ok?"ok":"bad"); };
  box.querySelector("#pwSave").onclick=async()=>{
    const cur=box.querySelector("#pwCur").value;
    const n1=box.querySelector("#pwNew").value, n2=box.querySelector("#pwNew2").value;
    if(!cur)return say("กรุณาใส่รหัสผ่านเดิม");
    if(n1.length<4)return say("รหัสใหม่ต้องยาวอย่างน้อย 4 ตัว");
    if(n1!==n2)return say("รหัสใหม่สองช่องไม่ตรงกัน");
    if(n1===cur)return say("รหัสใหม่ซ้ำกับรหัสเดิม");
    const r=await api("/api/auth/change-password",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({current:cur,next:n1})});
    if(!r.ok)return say(r.error||"เปลี่ยนรหัสไม่สำเร็จ");
    user.mustChangePw=false;
    say("เปลี่ยนรหัสผ่านแล้ว"+(r.kicked?` · เตะเครื่องอื่นที่ค้างอยู่ออก ${r.kicked} เครื่อง`:""),true);
    setTimeout(()=>{ close(); if(opt.forced)enterApp(); },1200);
  };
}

/* คนของพื้นที่อื่น — เข้ามาดูได้ แต่บันทึก/แก้/อนุมัติไม่ได้
 * (ผู้ดูแล + คนที่ติ๊ก "ทุกพื้นที่" ทำได้ทุกพื้นที่ · หัวหน้า/Supervisor ไม่ได้ทุกพื้นที่อัตโนมัติแล้ว 28 ก.ย. 2026)
 * ตัวจริงกันที่ฝั่ง server อีกชั้น (canEditZone / canApproveZone) อันนี้แค่บอกให้รู้ก่อนกด */
function myZones(){ return (user&&user.zones&&user.zones.length)?user.zones:(user&&user.zone?[user.zone]:[]); }
function zoneReadOnly(){
  if(currentZone==="ALL")return false;
  if(!user||!user.zone)return false;
  if(user.allZones)return false;
  return !myZones().includes(currentZone);
}
function renderZoneWarn(){
  let bar=$("zoneWarn");
  if(!zoneReadOnly()){ if(bar)bar.remove(); return; }
  if(!bar){
    bar=document.createElement("div"); bar.id="zoneWarn"; bar.className="zone-warn";
    const main=document.querySelector("main"); if(main)main.insertAdjacentElement("afterbegin",bar);
  }
  bar.innerHTML=zoneWarnHtml();
}
/* ข้อความ "ดูได้อย่างเดียว" — ใช้ทั้งแถบบนหน้าหลัก และหัวใบเช็คในหน้าต่างกรอก (renderChecklist · 14 ต.ค. 2026) */
function zoneWarnHtml(){
  // ชื่อที่แสดง ไม่ใช่รหัส — รหัส AUTOMATION = "AUTOMATION 1" · AUTOMATION2 = "AUTOMATION 2" (30 ก.ย. 2026)
  const nm=(c)=>c==="ALL"?"ทุกพื้นที่":String(zoneInfo(c).name||c).toUpperCase();
  return `\u{1F441}\uFE0F <b>ดูได้อย่างเดียว</b> — บัญชีนี้ดูแลพื้นที่ <b>${escapeHtml(myZones().map(nm).join(" / "))}</b>
    จึงบันทึก/แก้/อนุมัติข้อมูลของ <b>${escapeHtml(nm(currentZone))}</b> ไม่ได้
    <span class="zw-hint">ถ้าต้องทำงานที่นี่ด้วย ให้ผู้ดูแลระบบหรือ Supervisor ติ๊กพื้นที่เพิ่มให้ที่ ตั้งค่าระบบ → ผู้ใช้</span>`;
}

/* ช่องวันที่: คนทั่วไปเลือกเกินวันนี้ไม่ได้ (ปฏิทินจะกดวันข้างหน้าไม่ลง)
 * ผู้ดูแลระบบไม่จำกัด — server กันไว้อีกชั้นด้วย ห้ามเชื่อฝั่งนี้อย่างเดียว */
function applyDateLimit(){
  const el=$("fDate"); if(!el)return;
  if(currentRole==="admin")el.removeAttribute("max");
  else el.max=toLocalYMD(new Date());
}
function applyRoleUI(){
  // อยู่นอกพื้นที่ตัวเอง = ถือเสมือนผู้เยี่ยมชม ปุ่มบันทึก/แก้/ลบจะหายไปตาม CSS เดิม
  const otherZone = zoneReadOnly();
  const canEdit = !otherZone && (currentRole==="member"||currentRole==="leader"||currentRole==="admin");
  const canApprove = !otherZone && (currentRole==="leader"||currentRole==="admin");
  const isAdmin = (currentRole==="admin");
  renderZoneWarn();
  applyDateLimit();
  document.body.classList.toggle("role-noedit",!canEdit);
  document.body.classList.toggle("role-noapprove",!canApprove);
  document.body.classList.toggle("role-noadmin",!isAdmin);
  document.body.classList.toggle("role-nosup",!(user&&user.supervisor&&currentRole==="leader"));   // ลิงก์ "มอบสิทธิ์ผู้ใช้" (14 ต.ค. 2026)
  document.body.classList.toggle("role-nolog",!(isAdmin||(user&&user.supervisor&&currentRole==="leader")));   // ลิงก์ "ประวัติการใช้งาน" (15 ต.ค. 2026)
  // ป้ายบอกสิทธิ์ข้างชื่อ
  const roleLabel=user&&user.supervisor?"Supervisor":({guest:"ผู้เยี่ยมชม",member:"สมาชิก",leader:"หัวหน้า",admin:"ผู้ดูแลระบบ"}[currentRole]||currentRole);
  let badge=$("roleBadge");
  if(!badge && $("sideName")){ badge=document.createElement("div"); badge.id="roleBadge"; badge.className="role-badge role-"+currentRole; $("sideName").insertAdjacentElement("afterend",badge); }
  if(badge)badge.textContent=roleLabel;
  // เมนู "อื่นๆ" เปิดให้หัวหน้ากับผู้ดูแลระบบ (แผงแก้ข้อมูลหลายรายการยังซ่อนเฉพาะ admin ผ่าน .bulk-panel)
  /* หัวหน้าที่เปิดพื้นที่ที่ตัวเองไม่ได้ดูแล = ไม่เห็นหัวข้อ "จัดการ" ทั้งหมด (30 ก.ย. 2026)
   * เดิมเห็นและกดเข้าไปกรอกได้ แล้วค่อยโดน 403 ตอนบันทึก · admin ไม่มีวันเป็น otherZone */
  const canSeeOther = (currentRole==="leader"||currentRole==="admin") && !otherZone;
  const otherNav=document.querySelector('.nav-item[data-view="other"]');
  if(otherNav)otherNav.style.display=canSeeOther?"":"none";
  const mcNav=document.querySelector('.nav-item[data-view="machines"]');
  if(mcNav)mcNav.style.display=canSeeOther?"":"none";
  if($("navSecManage"))$("navSecManage").style.display=canSeeOther?"":"none";
  // ปุ่มเพิ่มบันทึก (มีหลายที่: addBtn, addBtn2)
  ["addBtn","addBtn2","pmAddBtn"].forEach((id)=>{ const b=$(id); if(b)b.style.display=canEdit?"":"none"; });
}

let prodLeaving=false;   // บัญชี Production กำลังถูกพาออกจากหน้านี้ (setSession)
async function enterApp(){
  if(prodLeaving)return;
  $("loginScreen").classList.add("hidden");
  $("app").classList.remove("hidden");
  applyRoleUI();          // ซ่อน/แสดงปุ่มตามสิทธิ์
  renderSideProfile();    // ชื่อ + emoji + status (แก้ได้)
  resetAutoLogout();      // เริ่มจับเวลา auto logout
  ["click","keydown","mousemove"].forEach((ev)=>document.addEventListener(ev,resetAutoLogout,{passive:true}));
  if($("sideIP"))$("sideIP").style.display="none";
  MACHINES=await api("/api/machines");
  machineMap=Object.fromEntries(MACHINES.map((m)=>[m.code,m]));
  try{ ZONES=await api("/api/zones")||[]; }catch{ ZONES=[]; }
  zoneMap=Object.fromEntries(ZONES.map((z)=>[z.code,z]));
  CHECKLISTS=await api("/api/checklists");
  await loadPasscodeStatus();
  applyZoneFromUrl();   // เข้ามาจากการ์ด ZONE ที่หน้าแรก (/automation?zone=AUTOMATION)
  applyRoleUI();        // เรียกซ้ำ — รอบแรกยังไม่รู้ว่าอยู่พื้นที่ไหน จึงยังตัดสินเรื่องสิทธิ์ข้ามพื้นที่ไม่ได้
  buildSelectors();
  bindUI();
  connectRealtime();
  await refreshAll();
  // ถ้าเข้าผ่าน QR (?m=ICT) -> เปิดฟอร์มเช็คเครื่องนั้นให้เลย
  handleQREntry();
  // ถ้าเข้าผ่านลิงก์เมล (?view=records) -> เปิดหน้ารายการทั้งหมดให้ Leader เลย
  const vp=new URLSearchParams(location.search).get("view");
  if(vp){ const nav=document.querySelector(`.nav-item[data-view="${vp}"]`); if(nav)nav.click(); }
}

async function handleQREntry(){
  const p=new URLSearchParams(location.search);
  const m=p.get("m");
  if(!m||!machineMap[m])return;
  /* ⚠ ต้อง await openModal ให้จบก่อน (9 ต.ค. 2026) — เดิมเรียกแบบไม่รอแล้วตั้งเวลา 150ms
   *   openModal วาดใบของ "เครื่องแรกในพื้นที่" หลังโหลดรูปคู่มือ/เลขสะสมจาก server
   *   ถ้า server/เน็ตช้ากว่า 150ms มันวาดทับใบของเครื่องที่สแกนทีหลัง + เด้งกลับสเต็ป 1
   *   หน้างานเจอ "สแกนเข้าแล้วไปโผล่กรอกเครื่องอื่น แต่สแกนอีกรอบปกติ" (รอบสองเร็วเพราะ server ตื่นแล้ว) */
  const openDaily=async()=>{
    await openModal(null);
    if($("modal").classList.contains("hidden"))return;   // พื้นที่ไม่มีเครื่อง — openModal ปิดไปแล้ว
    $("fMachine").value=m;
    await loadGuides(m);
    await loadChkCarry(m,$("fDate").value);
    renderChecklist(m,null);
    gotoStep2(); // เข้าผ่าน QR -> ข้ามไปหน้าตรวจเช็คเลย
    // เตือนวันที่ค้างย้อนหลังไปทำหลัง "บันทึกเสร็จ" แทน (ดูท้าย saveRecord)
  };
  const openNight=async()=>{
    await openModal(null,null,"night");
    if($("modal").classList.contains("hidden"))return;
    const sel=$("fMachine");
    if(![...sel.options].some((o)=>o.value===m))return;
    sel.value=m;
    await renderNightSheet();
    gotoStep2();
  };
  const openPm=async()=>{
    const now=new Date();
    document.querySelector('.nav-item[data-view="pm"]').click();
    await new Promise((r)=>setTimeout(r,300));
    openPmModal(m,now.getMonth()+1,now.getFullYear());
  };
  // สแกน QR ที่ติดเครื่อง -> ถามก่อนว่าจะเช็ค Daily หรือ PM (ถ้าเครื่องนี้มี PM) หรือขอ Setup (ถ้าเครื่องนี้มีใบ Setup)
  const mode=(p.get("t")||"").toLowerCase();
  if(mode==="pm"){ await ensurePmData(0); if(PM_CHECKLISTS[m])return openPm(); }
  if(mode==="daily")return openDaily();
  if(mode==="night"&&nightOK(m))return openNight();
  await ensurePmData(0);
  /* ปุ่ม "ใบขอ Setup" (23 ต.ค. 2026 — "เวลาสแกนให้มีปุ่มใบ setup ด้วยได้ไหม")
   * เฉพาะเครื่องที่มีฟอร์ม Setup (/api/setup/config ของพื้นที่นั้น — zones/<พื้นที่>/setup_forms.json)
   * กดแล้วไป /setup?req=<เครื่อง> = เปิดใบขอเปลี่ยนรุ่นของเครื่องนั้นเลย (ทางเดียวกับที่หน้า Setup รองรับอยู่แล้ว) */
  const mz=(machineMap[m]||{}).zone||currentZone;
  let hasSetup=false;
  // สถานีของใบทั้งไลน์ (Load carrier … OK-NG separation → ใบ AUTOMATION 2 · 30 ต.ค. 2026) ก็มีปุ่มนี้ — หน้า Setup พาไปหมวดของเครื่องนั้นเอง
  try{ const sc=await api("/api/setup/config?zone="+encodeURIComponent(mz)); hasSetup=!!(sc&&((sc.machines||[]).some((x)=>x.code===m)||(sc.alias||{})[m])); }catch{}
  const hasPm=!!PM_CHECKLISTS[m];
  /* Probe PIN กะดึก (25 พ.ย. 2026) — เครื่องที่มีใบ Probe PIN นอก AUTOMATION · ช่วง 19:00–07:00 ปุ่มนี้ขึ้นก่อน */
  const hasNight=nightOK(m);
  if(!hasPm&&!hasSetup&&!hasNight)return openDaily();   // เครื่องที่ไม่มี PM ไม่มีใบ Setup ไม่มีกะดึก -> เข้า Daily เลยเหมือนเดิม
  const pick=await qrPickMode(machineMap[m].name,{pm:hasPm,setup:hasSetup,night:hasNight,nightFirst:hasNight&&isNightNow()});
  if(pick==="night")openNight();
  else if(pick==="pm")openPm(); else if(pick==="daily")openDaily();
  else if(pick==="setup")location.href="/setup?"+new URLSearchParams({zone:mz,req:m}).toString();
}
/* ---------- เตือนวันที่ยังไม่ได้เช็ค (หลังบันทึก / หลังสแกน QR) ----------
 * สแกนแล้วเปิดใบ "วันนี้" ให้เสมอ ถ้ามีวันก่อนหน้าที่ยังไม่ได้เช็คก็ขึ้นเตือนให้กรอกย้อนหลัง
 * เตือนอย่างเดียว ไม่บล็อก คนกรอกวันนี้ต่อได้ทันที (หน้างานต้องเช็คเครื่องก่อนใช้อยู่แล้ว)
 *
 * ⚠ 9 ก.ย. 2026 หน้างานสั่ง: **"ผ่านวันนั้นมา 2 วันแล้วให้คำเตือนหายไป"** (ใบ Daily ทุกพื้นที่)
 *   เดิมตั้งไว้ 7 วัน ผลคือใบที่ค้างมาทั้งอาทิตย์ตามมาเตือนทุกครั้งที่กดบันทึก
 *   ป๊อปเด้งเป็นสิบวันติดจนคนกดปิดทิ้งโดยไม่อ่าน = คำเตือนที่ไม่มีใครดูเลยไม่มีประโยชน์
 *   ตอนนี้เตือนแค่ 2 วันล่าสุดที่ค้าง (เมื่อวาน + เมื่อวานซืน) เกินกว่านั้นถือว่าปิดรอบไปแล้ว
 * ⚠ **"เลิกเตือน" ไม่ได้แปลว่า "กรอกไม่ได้"** — เลือกวันเองในช่องวันที่แล้วกรอกย้อนได้เหมือนเดิม
 *   (ฝั่ง server ไม่มีเพดานวันย้อนหลัง มีแต่กันวันอนาคต — ดู futureDateProblem) */
const BACKFILL_DAYS=2;
/* ช่วงที่ "โหลดมาเก็บไว้" ยังคง 7 วันเหมือนเดิม ไม่ได้ลดตามคำเตือน
 * เพราะก้อนนี้ยังใช้กันกรอกซ้ำ/ให้ตารางหน้าแรกมีข้อมูลด้วย ไม่ใช่แค่คำเตือนอย่างเดียว */
const LOAD_BACK_DAYS=7;
/* ถามเซิร์ฟเวอร์เฉพาะช่วง 7 วันของเครื่องนี้ แทนที่จะไปหาใน allRecords
 * เพราะ allRecords เก็บแค่ช่วงที่หน้าจอกำลังใช้ ถ้าคนเพิ่งเปิดดูเดือนเก่าอยู่จะหาไม่เจอ
 * แล้วเตือนผิดว่า "ยังไม่ได้เช็ค" ทั้งที่เช็คไปแล้ว (ก้อนเล็กมาก เครื่องเดียว 7 วัน) */
/* refYmd = วันที่บนใบที่เพิ่งกรอก (ไม่ส่งมา = ใช้วันนี้)
 * นับย้อน 7 วัน "จากวันที่บนใบ" ไม่ใช่จากวันนี้ — ไม่งั้นกรอกใบล่วงหน้า (เช่นใบวันที่ 4
 * แต่วันนี้ 2) จะไล่ย้อนไปไกลกว่า 1 อาทิตย์เมื่อมองจากตัวใบ
 * แล้วคัดอีก 2 ชั้น:
 *   - ตัดวันที่ยังไม่ถึง (อนาคต) ออก จะได้ไม่ไปชวนกรอกวันที่ยังไม่เกิด
 *   - ไม่เอาที่เก่ากว่า 7 วันนับจากวันนี้ ตามกติกา "ตัดทุก ๆ 1 อาทิตย์"
 *     (กันกรณีย้อนไปกรอกใบเก่า แล้วมันลากให้ไล่ย้อนไปไม่จบ) */
async function missedDaysOf(machine,refYmd){
  const today=new Date(); today.setHours(0,0,0,0);
  const t=refYmd?new Date(refYmd+"T00:00:00"):new Date(today);
  t.setHours(0,0,0,0);
  const floor=new Date(today); floor.setDate(today.getDate()-BACKFILL_DAYS);   // เก่าสุดที่ยอมให้ย้อน
  const want=[];
  for(let i=1;i<=BACKFILL_DAYS;i++){
    const d=new Date(t); d.setDate(t.getDate()-i);
    if(d>today||d<floor)continue;
    want.push(toLocalYMD(d));
  }
  if(!want.length)return [];
  want.sort();
  let rows=[];
  try{ rows=await api(`/api/records?machine=${encodeURIComponent(machine)}&from=${want[0]}&to=${want[want.length-1]}`)||[]; }
  catch{ return []; }
  const have=new Set(rows.map((r)=>r.date));
  return want.filter((ymd)=>!have.has(ymd));   // เรียงเก่า->ใหม่อยู่แล้ว จะได้ไล่กรอกตามลำดับ
}
async function warnMissedDays(machine,refYmd){
  const miss=await missedDaysOf(machine,refYmd);
  if(!miss.length)return;
  const ok=await niceConfirm({
    icon:"📅",
    title:`ยังไม่ได้เช็ค ${miss.length} วัน`,
    message:`เครื่อง "${(machineMap[machine]||{}).name||machine}" ยังไม่มีบันทึกของวันเหล่านี้ (เตือนย้อนหลัง ${BACKFILL_DAYS} วัน) — กรอกวันนี้ให้เสร็จก่อนแล้วค่อยย้อนไปกรอกก็ได้`,
    items:miss.map((d)=>fmtDate(d)),
    okText:`ไปกรอกวันที่ ${fmtDate(miss[0])}`,
    cancelText:"กรอกวันนี้ก่อน",
  });
  if(!ok)return;
  // เปิดใบเปล่าใบใหม่ให้เลย (ตอนนี้ใบที่เพิ่งบันทึกถูกปิดไปแล้ว) แล้วตั้งเป็นวันที่ค้างเก่าสุด
  await openModal(null);
  $("fMachine").value=machine;
  $("fDate").value=miss[0];        // ย้อนไปวันที่เก่าสุดที่ค้างอยู่
  await loadGuides(machine);
  await loadChkCarry(machine,miss[0]);
  renderChecklist(machine,null);
  gotoStep2();
}
// ป๊อปเลือกว่าจะเช็คอะไร (ปุ่มใหญ่ กดง่ายบนมือถือ)
function qrPickMode(name,opt){
  opt=opt||{pm:true};
  return new Promise((resolve)=>{
    const box=document.createElement("div");
    box.className="nice-modal";
    box.innerHTML=`<div class="nice-card qr-pick">
      <div class="nice-head"><span class="nice-icon">📱</span><span class="nice-title">${escapeHtml(name)}</span></div>
      <div class="nice-msg">จะบันทึกอะไรกับเครื่องนี้?</div>
      <div class="qr-pick-btns">
        ${opt.night&&opt.nightFirst?`<button class="qrp qrp-night" data-v="night"><b>🌙 Probe PIN กะดึก</b><small>เช็คเฉพาะ Probe PIN</small></button>`:""}
        <button class="qrp qrp-daily" data-v="daily"><b>ตรวจเช็ค Daily</b><small>ประจำวัน</small></button>
        ${opt.night&&!opt.nightFirst?`<button class="qrp qrp-night" data-v="night"><b>🌙 Probe PIN กะดึก</b><small>เช็คเฉพาะ Probe PIN</small></button>`:""}
        ${opt.pm?`<button class="qrp qrp-pm" data-v="pm"><b>PM รายเดือน</b><small>บำรุงรักษา</small></button>`:""}
        ${opt.setup?`<button class="qrp qrp-setup" data-v="setup"><b>ใบขอ Setup</b><small>เปลี่ยนรุ่น</small></button>`:""}
      </div>
      <div class="nice-btns"><button class="nice-cancel">ปิด</button></div>
    </div>`;
    document.body.appendChild(box);
    const done=(v)=>{box.remove();resolve(v);};
    box.querySelectorAll(".qrp").forEach((b)=>{b.onclick=()=>done(b.dataset.v);});
    box.querySelector(".nice-cancel").onclick=()=>done(null);
    box.onclick=(e)=>{if(e.target===box)done(null);};
  });
}
$("logoutBtn").onclick=doLogout;
/* ⚠ ต้องใช้ addEventListener ไม่ใช่ .onclick — ปุ่มนี้เป็น .nav-item แล้ว bindUI() วนตั้ง .onclick
 *   ให้ทุก .nav-item ทีหลัง (ของที่ไม่มี data-view จะ return เฉย ๆ) ถ้าใช้ .onclick จะโดนทับจนกดไม่ติด
 * บนมือถือปิดลิ้นชักเมนูก่อน ไม่งั้นกล่องรายการเปิดซ้อนอยู่หลังลิ้นชัก */
if($("noteAlertPill"))$("noteAlertPill").addEventListener("click",()=>{
  document.querySelector(".sidebar").classList.remove("expanded");
  openNoteAlerts();
});

/* ---------- แถบ "มีเวอร์ชันใหม่" ----------
 * ย้ายไป public/appver.js แล้ว (2 ก.ย. 2026) เพราะหน้า Fixture ต้องใช้ตัวเดียวกัน
 * index.html โหลด appver.js ก่อน app.js — เรียก checkAppVersion(ver) ได้เหมือนเดิม */

/* ---------- Realtime + presence ---------- */
/* หน่วงการโหลดใหม่หลังได้ event
 * ทุกครั้งที่ "ใครก็ได้" กดบันทึก server จะยิง SSE หาทุกเครื่องที่เปิดค้างไว้ แล้วทุกเครื่อง
 * โหลดข้อมูลใหม่ทันที — ช่วงเข้ากะที่คนกรอกพร้อมกัน 20 คนในนาทีเดียว = โหลดใหม่ 20 รอบ
 * รวบ event ที่มาติด ๆ กันให้เหลือโหลดครั้งเดียว (ดู docs/scale.md ข้อ ค.) */
let refreshTimer=null;
function refreshSoon(){
  clearTimeout(refreshTimer);
  refreshTimer=setTimeout(()=>{ refreshTimer=null; refreshAll(); },1200);
}
function connectRealtime(){
  const q=`?name=${encodeURIComponent(user.name)}&ip=${encodeURIComponent(user.ip)}`;
  const es=new EventSource("/api/events"+q);
  es.onmessage=(e)=>{
    let d; try{d=JSON.parse(e.data);}catch{return;}
    if(d.type==="update"){
      refreshSoon();
      /* รูปคู่มือ PM ถูกโหลดเก็บไว้ครั้งเดียวตอนเข้าหน้า PM
       * ถ้ามีคนเพิ่มรูปใหม่ แท็บที่เปิดค้างอยู่จะไม่เห็นจนกว่าจะรีโหลด
       * (ฝั่ง Daily ไม่มีปัญหา เพราะโหลดใหม่ทุกครั้งที่เปิดใบเช็ค) */
      if(pmInited)api("/api/pm/guides").then((g)=>{ PM_GUIDES=g||{}; }).catch(()=>{});
    }
    else if(d.type==="presence")renderPresence(d.users);
    else if(d.type==="connected")checkAppVersion(d.ver);
  };
  es.onopen=()=>{$("liveStatus").textContent="● เชื่อมต่อแล้ว";$("liveStatus").classList.remove("off");};
  es.onerror=()=>{$("liveStatus").textContent="● ขาดการเชื่อมต่อ...";$("liveStatus").classList.add("off");};
}
function renderPresence(users){
  if(!SHOW_ONLINE_PANEL)return;        // แผงถูกซ่อน ไม่ต้องเสียแรงวาด
  const box=$("onlineList");if(!box)return;
  $("onlineCount").textContent=users.length;
  const roleIcon={guest:"👁️",member:"✏️",leader:"⭐",admin:"🛡️"};
  box.innerHTML=users.map((u)=>{
    const me=(u.name===user.name&&u.ip===user.ip)?" (คุณ)":"";
    const disp=(u.displayName||u.name);
    const emoji=u.emoji?`<span class="online-emoji">${escapeHtml(u.emoji)}</span>`:"";
    const rIc=u.role?`<span class="online-role" title="${u.role}">${roleIcon[u.role]||""}</span>`:"";
    const status=u.status?`<div class="online-status">“${escapeHtml(u.status)}”</div>`:"";
    return `<div class="online-item">
      <span class="online-dot"></span>
      <div class="online-main">
        <div class="online-nameline">${emoji}<span class="online-name">${escapeHtml(disp)}${me}</span>${rIc}</div>
        ${status}
      </div></div>`;
  }).join("");
}

/* ---------- Selectors ---------- */
function buildSelectors(){
  const nowY=new Date().getFullYear();
  const years=[];for(let y=nowY-2;y<=nowY+1;y++)years.push(y);
  [$("dashYear"),$("recYear")].forEach((sel)=>{
    sel.innerHTML=years.map((y)=>`<option value="${y}">${y+543}</option>`).join("");
    sel.value=nowY;
  });
  const monthOpts=TH_MONTHS.map((m,i)=>`<option value="${i+1}">${m}</option>`).join("");
  $("dashMonth").innerHTML=`<option value="">ทั้งปี</option>`+monthOpts;
  $("dashMonth").value=new Date().getMonth()+1;  // เริ่มต้นที่เดือนปัจจุบัน
  $("recMonth").innerHTML=`<option value="">ทั้งปี</option>`+monthOpts;
  if($("recZone")){
    $("recZone").innerHTML=`<option value="ALL">ทั้งหมด</option>`
      +ZONES.map((z)=>`<option value="${z.code}">${escapeHtml((z.icon?z.icon+" ":"")+z.name.toUpperCase())}</option>`).join("");
    $("recZone").value=currentZone;
    // ซ่อน dropdown ไว้ก่อน แต่ยังอยู่ใน DOM — เป็นตัวเก็บค่าโซนที่โค้ดอื่นอ่าน
    $("recZone").style.display=SHOW_ZONE_LAYER?"":"none";
  }
  renderZoneChip();
  $("recMachine").innerHTML=`<option value="ALL">ทุกเครื่อง</option>`+recMachineOpts();
  $("fMachine").innerHTML=machineOptGroups();
  const gms=$("guideMachineSel");
  if(gms)gms.innerHTML=machineOptGroups();
  const pms=$("passMachineSel");
  if(pms)pms.innerHTML=machineOptGroups();
  fillBulkSelects();
}

// สร้าง <option> แบบจัดกลุ่มตาม group (AUTOMATION 1 / AUTOMATION 2)
/* q = คำค้น (ว่าง = เอาทั้งหมด) — ค้นได้ทั้งชื่อเครื่อง รหัสเครื่อง และชื่อกลุ่ม
 * พื้นที่ FCT มี 287 เครื่อง 45 กลุ่ม เลื่อนหาใน dropdown ไม่ไหวจริง ๆ (หน้างานสั่ง 9 ก.ย. 2026) */
function machineOptGroups(q,list){
  const s=String(q||"").trim().toLowerCase();
  const hit=(m)=>!s||`${m.name||""} ${m.code||""} ${m.group||""}`.toLowerCase().includes(s);
  const groups={};
  (list||zMachines()).filter(hit).forEach((m)=>{const g=m.group||"อื่นๆ";(groups[g]=groups[g]||[]).push(m);});
  return Object.keys(groups).map((g)=>
    `<optgroup label="${g}">`+groups[g].map((m)=>`<option value="${m.code}">${m.name}</option>`).join("")+`</optgroup>`
  ).join("");
}
/* dropdown เครื่องของหน้ารายการทั้งหมด — โหมด PM ใช้รายชื่อเครื่อง PM (30 ก.ย. 2026)
 * หน้างาน: "ทำไมเครื่อง Flip ไม่มีรายการ PM" — FLIP (และ SISFROM59) เป็นเครื่องเฉพาะ PM ไม่มีใน MACHINES
 * dropdown เดิมเป็นรายชื่อ Daily เสมอ กดการ์ด Flip แล้ว select หาค่า "FLIP" ไม่เจอ ค่ากลายเป็น "" → ขึ้น "เครื่องนี้ไม่มีรายการ PM"
 * ⚠ PM_CHECKLISTS โหลดทีหลัง (ensurePmData) — renderRecordsPm เรียก syncRecMachineOpts() ซ้ำหลังโหลดเสร็จ */
function recMachineOpts(q){
  let pm=false; try{ pm=recType==="pm"; }catch{}   // recType ประกาศด้วย let ทีหลังในไฟล์
  return pm?machineOptGroups(q,zPmMachines(Object.keys(PM_CHECKLISTS||{}))):machineOptGroups(q);
}
function syncRecMachineOpts(){
  const sel=$("recMachine"); if(!sel)return;
  const cur=sel.value, q=$("recMachineQ")?$("recMachineQ").value:"";
  sel.innerHTML=`<option value="ALL">ทุกเครื่อง</option>`+recMachineOpts(q);
  sel.value=[...sel.options].some((x)=>x.value===cur)?cur:"ALL";
}
/* ---------- ช่องค้นหาเครื่อง ----------
 * ⚠ กรองแล้ว **สร้าง option ใหม่** ไม่ใช่ซ่อน option เดิม — `<option hidden>` ใช้ไม่ได้จริง
 *   บน Safari/iOS ซึ่งเป็นเครื่องที่หน้างานใช้สแกน QR กันเยอะที่สุด
 * ⚠ ต้องคงเครื่องที่เลือกไว้เสมอ ถ้าคำค้นทำให้ตัวที่เลือกอยู่หลุดออกไปเงียบ ๆ
 *   คนจะกรอกใบให้เครื่องผิดตัวโดยไม่รู้ตัว — เลยเลือกตัวแรกที่ค้นเจอแทน แล้วยิง onChange ให้ */
function bindMachineSearch(inpId, selId, opts){
  const inp=$(inpId), sel=$(selId);
  if(!inp||!sel)return;
  const o=opts||{};
  const apply=()=>{
    const cur=sel.value, q=inp.value;
    sel.innerHTML=(o.allOption?`<option value="ALL">ทุกเครื่อง</option>`:"")+(o.optsFn||machineOptGroups)(q);
    if([...sel.options].some((x)=>x.value===cur))sel.value=cur;
    else if(sel.options.length)sel.selectedIndex=0;
    const n=sel.getElementsByTagName("option").length-(o.allOption?1:0);
    const hint=o.hintId?$(o.hintId):null;
    if(hint)hint.textContent=q.trim()?(n?`เจอ ${n} เครื่อง`:"ไม่เจอเครื่องที่ค้น"):"";
    if(sel.value!==cur&&o.onChange)o.onChange();
  };
  inp.oninput=apply;
  inp.onkeydown=(e)=>{ if(e.key==="Escape"){ inp.value=""; apply(); } };
  inp._applyMachineSearch=apply;
}
// ล้างคำค้น + คืน dropdown ให้ครบทุกเครื่อง (เรียกตอนเปิดหน้าต่างบันทึกใหม่)
function clearMachineSearch(inpId){
  const inp=$(inpId);
  if(!inp)return;
  if(!inp.value)return;
  inp.value="";
  if(inp._applyMachineSearch)inp._applyMachineSearch();
}

/* ---------- Navigation ---------- */
function bindUI(){
  document.querySelectorAll(".nav-item").forEach((btn)=>{
    btn.onclick=()=>{
      const v=btn.dataset.view;
      if(!v) return; // ลิงก์กลับหน้าหลัก (a href) ให้ทำงานปกติ ไม่สลับ view
      document.querySelectorAll(".nav-item").forEach((b)=>b.classList.remove("active"));
      btn.classList.add("active");
      document.querySelectorAll(".view").forEach((s)=>s.classList.add("hidden"));
      $("view-"+v).classList.remove("hidden");
      if(v==="calendar")renderCalendar();
      if(v==="records")renderRecords();
      if(v==="pm")initPmView();
      if(v==="dashboard")renderDashboard();
      if(v==="qr")renderQR();
      if(v==="machines")clReady=clInit();
      if(v==="other"){const gms=$("guideMachineSel");if(gms){guideType==="pm"?loadPmGuidesManage(gms.value):loadManageGuides(gms.value);}loadPasscodePanel();setupOtherAccordion();dfInit();pmfInit();admPwFill();}
      // ปิดเมนูอัตโนมัติบนมือถือ หลังเลือกหน้า
      if(window.matchMedia("(max-width: 860px)").matches){
        document.querySelector(".sidebar").classList.remove("expanded");
      }
    };
  });
  $("dashYear").onchange=renderDashboard;
  $("dashMonth").onchange=renderDashboard;
  // เปลี่ยนโซน = เริ่มดูใหม่ในโซนนั้น (เครื่องที่เลือกไว้เดิมอาจไม่ได้อยู่โซนใหม่)
  if($("recZone"))$("recZone").onchange=()=>{ syncZoneFromSelect(); renderRecords(); };
  $("recMachine").onchange=renderRecords;   // กรองเครื่องเฉย ๆ ช่วงวันที่ไม่เปลี่ยน
  // เปลี่ยนปี/เดือน = ต้องไปโหลดช่วงนั้นมาก่อน (allRecords เก็บเฉพาะช่วงที่ใช้อยู่)
  $("recYear").onchange=async()=>{ await loadRecords(); renderRecords(); };
  $("recMonth").onchange=async()=>{ await loadRecords(); renderRecords(); };
  if($("recTypeDaily"))$("recTypeDaily").onclick=()=>switchRecType("daily");
  if($("recTypePm"))$("recTypePm").onclick=()=>switchRecType("pm");
  $("addBtn").onclick=()=>openModal();
  // หน้า PM: เปิดหน้าต่างบันทึกในโหมด PM เลย + ตั้งเครื่องที่ดูอยู่ให้ (ถ้าเลือกเครื่องเดียวไว้)
  if($("pmAddBtn"))$("pmAddBtn").onclick=async()=>{
    await openModal(null,null,"pm");
    const mc=$("pmMachine")&&$("pmMachine").value, sel=$("fMachine");
    if(mc&&mc!=="ALL"&&[...sel.options].some((o)=>o.value===mc)){ sel.value=mc; fPmInfo(); }
  };
  // ปุ่ม + บันทึก ในปฏิทิน: ถ้าอยู่โหมด PM ให้เปิดเช็ค PM ของเดือนที่ดูอยู่
  $("addBtn2").onclick=()=>{
    if(calMode==="pm"){
      const y=calDate.getFullYear(), mo=calDate.getMonth();
      const today=new Date();
      // ถ้ากำลังดูเดือนปัจจุบัน ใช้วันนี้ ไม่งั้นใช้วันที่ 1 ของเดือนนั้น
      const d=(today.getFullYear()===y&&today.getMonth()===mo)?today:new Date(y,mo,1);
      openPmDayModal(toLocalYMD(d));
      return;
    }
    openModal();
  };
  if($("copyDayBtn"))$("copyDayBtn").onclick=openCopyDay;
  if($("cdSave"))$("cdSave").onclick=doCopyDay;
  if($("cdReset"))$("cdReset").onclick=resetCdPick;
  if($("cdCalPrev"))$("cdCalPrev").onclick=()=>{cdCalDate.setMonth(cdCalDate.getMonth()-1);renderCdCalendar();};
  if($("cdCalNext"))$("cdCalNext").onclick=()=>{cdCalDate.setMonth(cdCalDate.getMonth()+1);renderCdCalendar();};
  // เปลี่ยนเดือนในปฏิทิน = โหลดใบของเดือนนั้นมาก่อนแล้วค่อยวาด
  $("calPrev").onclick=async()=>{calDate.setMonth(calDate.getMonth()-1);await loadRecords();renderCalendar();};
  $("calNext").onclick=async()=>{calDate.setMonth(calDate.getMonth()+1);await loadRecords();renderCalendar();};
  $("calToday").onclick=async()=>{calDate=new Date();await loadRecords();renderCalendar();};
  if($("calModeDaily"))$("calModeDaily").onclick=()=>{calMode="daily";$("calModeDaily").classList.add("active");$("calModePm").classList.remove("active");renderCalendar();};
  if($("calModePm"))$("calModePm").onclick=()=>{calMode="pm";$("calModePm").classList.add("active");$("calModeDaily").classList.remove("active");renderCalendar();};
  $("modalClose").onclick=$("modalCancel").onclick=closeModal;
  $("modalSave").onclick=saveRecord;
  if($("gotoChecklist"))$("gotoChecklist").onclick=gotoStep2;
  if($("fTypeDaily"))$("fTypeDaily").onclick=()=>setFormType("daily");
  if($("fTypePm"))$("fTypePm").onclick=()=>setFormType("pm");
  if($("gotoPm"))$("gotoPm").onclick=gotoPmFromModal;
  $("fDate").addEventListener("change",()=>{ if(fType==="pm")fPmInfo(); else if(fType==="night")renderNightSheet(); });
  if($("fTypeNight"))$("fTypeNight").onclick=()=>setFormType("night");
  /* ช่องค้นหาเครื่อง — หน้าบันทึกการตรวจเช็ค กับ หน้ารายการทั้งหมด
   * หน้าบันทึก: เปลี่ยนเครื่องแล้วต้องโหลด checklist ใหม่ จึงส่ง onChange ไปเรียก onMachineChange
   * หน้ารายการ: เปลี่ยนเครื่องแล้ววาดตารางใหม่พอ */
  bindMachineSearch("fMachineQ","fMachine",{ hintId:"fMachineHint", optsFn:fMachineOpts,
    onChange:()=>{ const s=$("fMachine"); if(s&&s.onchange)s.onchange(); } });
  bindMachineSearch("recMachineQ","recMachine",{ allOption:true, hintId:"recMachineHint", optsFn:recMachineOpts,
    onChange:()=>renderRecords() });
  if($("backToStep1"))$("backToStep1").onclick=backToStep1;
  $("modalDelete").onclick=deleteRecord;
  $("dayClose").onclick=()=>$("dayModal").classList.add("hidden");
  $("dashExport").onclick=()=>exportExcel("dashboard");
  $("recExport").onclick=recExportClick;
  $("approveAllBtn").onclick=()=>approveAll({btn:$("approveAllBtn")});   // ข้างนอก = ทุกเครื่องของพื้นที่ (Daily ต้องเลือกเดือน · PM ทั้งปีได้)
  if($("bulkPreview"))$("bulkPreview").onclick=bulkPreview;
  if($("bulkScope"))$("bulkScope").onchange=updateBulkScope;
  if($("bulkAction"))$("bulkAction").onchange=updateBulkScope;
  if($("bulkTypeDaily"))$("bulkTypeDaily").onclick=()=>switchBulkType("daily");
  if($("bulkTypePm"))$("bulkTypePm").onclick=async()=>{ await ensurePmData(0); switchBulkType("pm"); };
  $("calExport").onclick=()=>exportExcel("calendar");
  $("fMachine").onchange=async()=>{
    if(fType==="pm"){ fPmInfo(); return; }      // โหมด PM — ไม่มีใบ Daily ให้วาด
    if(fType==="night")return renderNightSheet();   // กะดึก — โหลดใบของคืนนั้น (มีแล้ว = แก้ใบเดิม)
    const mc=$("fMachine").value;
    await loadGuides(mc);
    await loadChkCarry(mc,$("fDate").value);   // เลขนับสะสมเป็นของ "เครื่องนั้น" ต้องโหลดใหม่ทุกครั้งที่สลับ
    if($("fMachine").value!==mc)return;        // สลับเครื่องต่อระหว่างรอ server — ให้รอบหลังเป็นคนวาด ไม่งั้นใบเครื่องเก่าทับ
    renderChecklist(mc,null);
  };
  // แผง "กำลังออนไลน์" — ซ่อนไว้ (ดู SHOW_ONLINE_PANEL ข้างบนไฟล์)
  if(!SHOW_ONLINE_PANEL&&$("onlinePanel"))$("onlinePanel").classList.add("hidden");
  initShots();     // ปุ่มกล้องของใบเช็ค Daily + PM (ผูก event แบบ delegate ครั้งเดียว)
  initGallery();   // ลูกศรซ้าย-ขวาในกล่องดูรูป
  initMxShots();   // จุด 📷 ในตารางรายการทั้งหมด กดดูรูปได้
  /* 24 พ.ย. 2026 หน้างาน: "ในการเช็คให้เอาวงกลมทั้งหมดออก เหลือไว้แค่ - กับล้างทั้งหมด" — ปุ่ม "ทั้งหมด O" ถอดออกจาก index.html แล้ว
   * (กดทีเดียวผ่านทุกข้อ = ไม่ได้ดูจริง) · เหลือ "ทั้งหมด -" (เครื่องไม่ได้ใช้วันนั้น) กับ "ล้างทั้งหมด" */
  if($("allOK"))$("allOK").onclick=()=>{document.querySelectorAll(".chk-row").forEach((row)=>setRowResult(row,"O"));updateNGBadge();};
  $("allDash").onclick=()=>{document.querySelectorAll(".chk-row").forEach((row)=>setRowResult(row,"-"));updateNGBadge();};
  $("allClear").onclick=()=>{document.querySelectorAll(".chk-row").forEach((row)=>setRowResult(row,""));updateNGBadge();};
  $("guideAdminBtn").onclick=guideAdminUpload;
  if($("guideCopyBtn"))$("guideCopyBtn").onclick=guideCopyAll;   // ก๊อปรูปทั้งเครื่อง (20 พ.ย. 2026)
  const gms=$("guideMachineSel");
  if(gms)gms.onchange=()=>{ guideType==="pm"?loadPmGuidesManage(gms.value):loadManageGuides(gms.value); };
  if($("guideTypeDaily"))$("guideTypeDaily").onclick=()=>switchGuideType("daily");
  if($("guideTypePm"))$("guideTypePm").onclick=()=>switchGuideType("pm");
  if($("legendToggle"))$("legendToggle").onclick=()=>$("symLegend").classList.toggle("show");
  if($("cpJump"))$("cpJump").onclick=()=>jumpToUnfilled(null);
  if($("passSave"))$("passSave").onclick=savePasscode;
  if($("passQrPrint"))$("passQrPrint").onclick=printPasscodeQR;
  if($("passMachineSel"))$("passMachineSel").onchange=()=>showPasscodeFor($("passMachineSel").value);
  if($("mNameSave"))$("mNameSave").onclick=saveMachineName;
  bindGuideModal();
  const mt=$("menuToggle");
  if(mt)mt.onclick=()=>{
    const sb=document.querySelector(".sidebar");
    if(window.matchMedia("(max-width: 860px)").matches){
      sb.classList.toggle("expanded");
    }else{
      sb.classList.toggle("collapsed");
    }
  };
  const ov=$("navOverlay");
  if(ov)ov.onclick=()=>document.querySelector(".sidebar").classList.remove("expanded");
  const nc=$("navClose");
  if(nc)nc.onclick=()=>document.querySelector(".sidebar").classList.remove("expanded");
  $("lightboxClose").onclick=()=>$("lightbox").classList.add("hidden");
  $("lightbox").onclick=(e)=>{if(e.target.id==="lightbox")$("lightbox").classList.add("hidden");};
}

/* ---------- ช่วงวันที่ที่โหลดมาเก็บไว้ใน allRecords ----------
 * เมื่อก่อนโหลด "ทุกใบตั้งแต่วันแรก" ทีเดียวจบ ซึ่งพอข้อมูลโตถึงหลักหมื่นจะกลายเป็น 31 MB
 * ต่อการโหลดหนึ่งครั้ง และหน้านี้โหลดใหม่ทุกครั้งที่มีใครกดบันทึก (ผ่าน SSE) ดู docs/scale.md
 * ตอนนี้โหลดเฉพาะช่วงที่หน้าจอต้องใช้จริง = ปกติเดือนเดียว (~298 KB)
 *
 * ช่วงที่ต้องใช้มี 3 ก้อน ถ้าก้อนไหนติดกันก็รวบเป็นคำขอเดียว:
 *   1. ย้อนหลัง LOAD_BACK_DAYS วัน + วันนี้  — ใช้กันกรอกซ้ำ กับเตือนวันที่ยังไม่ได้เช็ค
 *   2. ตารางปฏิทินของเดือนที่เปิดอยู่ (42 ช่อง คร่อมเดือนก่อน/หลังด้วย)
 *   3. ปี/เดือนที่เลือกไว้ในหน้า "รายการทั้งหมด"
 * ⚠ ที่ไหนก็ตามที่เปลี่ยนเดือน/ปี ต้อง await loadRecords() ก่อน render ไม่งั้นตารางจะว่าง */
function rangesNeeded(){
  const out=[];
  const t=new Date(); t.setHours(0,0,0,0);
  const back=new Date(t); back.setDate(t.getDate()-LOAD_BACK_DAYS-1);
  out.push([toLocalYMD(back),toLocalYMD(t)]);
  const first=new Date(calDate.getFullYear(),calDate.getMonth(),1);
  const gs=new Date(first); gs.setDate(1-first.getDay());
  const ge=new Date(gs); ge.setDate(gs.getDate()+41);
  out.push([toLocalYMD(gs),toLocalYMD(ge)]);
  const y=+(($("recYear")||{}).value||0), m=+(($("recMonth")||{}).value||0);
  if(y){
    const a=new Date(y,m?m-1:0,1), b=m?new Date(y,m,0):new Date(y,11,31);
    out.push([toLocalYMD(a),toLocalYMD(b)]);
  }
  // เรียงแล้วรวบก้อนที่ทับกัน/ติดกัน ให้เหลือคำขอน้อยที่สุด
  out.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  const merged=[];
  out.forEach((r)=>{
    const last=merged[merged.length-1];
    if(last&&r[0]<=last[1])last[1]=r[1]>last[1]?r[1]:last[1];
    else merged.push([r[0],r[1]]);
  });
  return merged;
}
/* ===== Supervisor รับรองรายเดือน (30 ก.ย. 2026 — หน้างานเลือก "แยก 2 ชั้น") =====
 * หัวหน้า Approve รายวัน (approved_by · แถว Leader) · Supervisor รับรองทั้งเดือนต่อเครื่อง (server: store.supSign · แถว Supervisor)
 * เดิมช่องอนุมัติมีช่องเดียว Supervisor กด Approve แล้วชื่อหัวหน้าหาย · SUP_SIGNS = { เครื่อง: {by, at} } ของเดือนที่เลือกในหน้ารายการ */
let SUP_SIGNS={}, supSignFor="";
const canSupUI=()=>(currentRole==="admin"||!!(user&&user.supervisor))&&!zoneReadOnly();
async function loadSupSigns(){
  const y=$("recYear")&&$("recYear").value, m=$("recMonth")&&$("recMonth").value;
  if(!y||!m){ SUP_SIGNS={}; supSignFor=""; return; }
  const key=`${currentZone}|${y}|${m}`;
  try{ const r=await api(`/api/records/sup-sign?zone=${encodeURIComponent(currentZone||"ALL")}&year=${y}&month=${m}`); SUP_SIGNS=(r&&r.signs)||{}; supSignFor=key; }
  catch(e){ loadFail("สถานะรับรองของ Supervisor",e); }
}
async function supSignFlow(opts){
  opts=opts||{};
  const year=$("recYear").value, month=$("recMonth").value;
  if(!month){ await niceAlert({icon:"📅",title:"เลือกเดือนก่อน",message:"Supervisor รับรองเป็นรายเดือน — เลือกเดือนที่จะรับรองก่อน"}); return; }
  const machine=opts.machine||"ALL", undo=!!opts.undo;
  const body={year:+year,month:+month,zone:currentZone||"ALL",machine,undo};
  const btn=opts.btn; const old=btn?btn.textContent:"";
  if(btn){ btn.disabled=true; btn.textContent="กำลังตรวจสอบ…"; }
  try{
    const pv=await api("/api/records/sup-sign",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...body,preview:true})});
    if(!pv||!pv.ok)throw new Error((pv&&pv.error)||"ตรวจสอบไม่สำเร็จ");
    const list=pv.list||[];
    if(!list.length){ await niceAlert({icon:"📭",title:"ไม่มีเครื่องให้รับรอง",message:"เดือนนี้ยังไม่มีใบเช็คของเครื่องในพื้นที่นี้"}); return; }
    const mName=TH_MONTHS[+month-1]+" "+(+year+543);
    const waitSum=list.reduce((a,x)=>a+x.waitLeader,0);
    const lines=list.slice(0,14).map((x)=>`• ${x.name} — ${x.days} วัน${x.waitLeader?` · ⚠ หัวหน้ายังไม่ Approve ${x.waitLeader} วัน`:""}${x.signedBy?` · รับรองแล้วโดย ${x.signedBy}`:""}`).join("\n");
    const ok=await niceConfirm({icon:undo?"↩":"✍️",
      title:undo?`ยกเลิกการรับรอง ${mName}`:`Supervisor รับรอง ${mName}`,
      message:(undo?"ถอนชื่อ Supervisor ออกจากเดือนนี้ (การ Approve รายวันของหัวหน้าไม่เปลี่ยน)\n\n"
        :`ชื่อคุณจะลงแถว "Supervisor ( Monthy )" ของใบเช็ค ${list.length} เครื่อง · การ Approve รายวันของหัวหน้าไม่ถูกแตะ${waitSum?`\n⚠ ยังมีวันที่หัวหน้ายังไม่ Approve รวม ${waitSum} วัน — รับรองได้ แต่ควรให้หัวหน้า Approve ก่อน`:""}\n\n`)
        +lines+(list.length>14?`\n…และอีก ${list.length-14} เครื่อง`:""),
      okText:undo?"ยกเลิกการรับรอง":"รับรอง",cancelText:"ไม่ทำ",danger:undo});
    if(!ok)return;
    if(btn)btn.textContent=undo?"กำลังยกเลิก…":"กำลังรับรอง…";
    const r=await api("/api/records/sup-sign",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    if(!r||!r.ok)throw new Error((r&&r.error)||"ไม่สำเร็จ");
    await loadSupSigns(); renderRecords();
  }catch(e){ niceAlert({title:undo?"ยกเลิกไม่สำเร็จ":"รับรองไม่สำเร็จ",message:(e&&e.message)||"ลองใหม่อีกครั้ง"}); }
  finally{ if(btn&&btn.isConnected){ btn.disabled=false; btn.textContent=old; } }
}
/* ⚠ คำขอเก่าที่ตอบช้าห้ามเขียนทับของใหม่ (3 พ.ย. 2026) — ช่วงวันที่เปลี่ยนตามเดือนที่เลือก
 * SSE ยิงโหลด "เดือนเดียว" ค้างอยู่ แล้วผู้ใช้กดกลับไปดูทั้งปี ถ้าคำขอเดือนตอบทีหลัง การ์ดเดือนจะหายอีก
 * คำขอเก่าจึงไม่เขียน allRecords แต่รอผลของคำขอล่าสุดแทน คนที่รออยู่จะได้ข้อมูลครบเสมอ */
let recLoadSeq=0, recLoadLast=null;
function loadRecords(){
  const seq=++recLoadSeq;
  recLoadLast=(async()=>{
    loadSupSigns();          // ไม่ต้องรอพร้อมกันกับใบ — ตารางวาดใหม่เองตอนเสร็จ (ดู renderRecords ใน then)
    const rs=rangesNeeded();
    const parts=await Promise.all(rs.map(([f,t])=>api(`/api/records?from=${f}&to=${t}`)));
    if(seq!==recLoadSeq)return recLoadLast;
    const byId={};
    parts.forEach((list)=>{ (list||[]).forEach((r)=>{ byId[r.id]=r; }); });
    allRecords=Object.values(byId).sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:b.id-a.id);
    return allRecords;
  })();
  return recLoadLast;
}
async function refreshAll(){
  await loadRecords();
  loadNoteAlerts();       // ปุ่มแจ้งเตือนบันทึกใหม่ของหัวหน้า — ไม่รอ ไม่ให้แดชบอร์ดช้าตาม
  // 🔔 Production ขอ Setup — กระดิ่งของช่าง (public/setupbell.js · หน้า /setup) ไม่รอเหมือนกัน
  if(window.setupBell)setupBell.refresh(currentZone,authToken,currentRole);
  // ⏰ ถึงเวลา PM — เครื่องที่ใบ PM เดือนนี้ยังไม่ครบ (public/pmbell.js · 26 พ.ย. 2026) ไม่รอ
  if(window.pmBell)pmBell.refresh(currentZone,currentRole);
  /* รอ Dashboard ก่อน แล้วค่อยวาดหน้า PM — สองตัวนี้เขียน PM_RECORDS ตัวเดียวกัน (2 พ.ย. 2026 PM realtime)
   * หน้า PM Preventive เดิมไม่อยู่ในรอบนี้เลย ต้องกดรีเฟรชถึงเห็นใบที่คนอื่นเพิ่งบันทึก */
  try{ await renderDashboard(); }catch(e){ loadFail("Dashboard",e); }
  if(pmInited&&!$("view-pm").classList.contains("hidden"))renderPm().catch((e)=>loadFail("ใบ PM",e));
  if(!$("view-calendar").classList.contains("hidden"))renderCalendar();
  if(!$("view-records").classList.contains("hidden"))renderRecords();
}

/* ===== แจ้งเตือน "บันทึกเพิ่มเติม" ถึงหัวหน้า (14 ก.ย. 2026) =====
 * หน้างานสั่ง: "DAILY ทุกตัวมีช่องกรอก ถ้ากรอกไปก็ให้มีแจ้งเตือน ให้หัวหน้าเช็คว่ากรอกอะไรมา"
 * server ติดธง noteAlert ตอนข้อความในช่อง "บันทึกเพิ่มเติม (ทั้งใบ)" เปลี่ยน (stampNoteAlert)
 * ⚠ ถาม server ทุกครั้ง (/api/records/note-alerts) ไม่กรองจาก allRecords
 *   เพราะ allRecords มีแค่ช่วงวันที่กำลังดู ใบเก่ากว่านั้นที่ยังไม่มีคนอ่านจะหายเงียบ
 * ⚠ เรียกจาก refreshAll() — SSE ยิงมาเมื่อไรปุ่มก็อัปเดตเอง ไม่ต้องตั้งเวลาถามซ้ำ
 * ⚠ ไม่เด้งกล่องใส่หัวหน้าเอง (อาจกำลังกรอกใบอยู่) — ปุ่มกระพริบรอบเดียวตอนมีใบใหม่เพิ่ม */
let NOTE_ALERTS=[], noteAlertLast=-1;
const isLeaderUI=()=>currentRole==="leader"||currentRole==="admin";
async function loadNoteAlerts(){
  const pill=$("noteAlertPill"); if(!pill)return;
  if(!isLeaderUI()){ pill.hidden=true; if($("noteAlertDot"))$("noteAlertDot").hidden=true; return; }
  let rows=null;
  try{ rows=await api("/api/records/note-alerts?zone="+encodeURIComponent(currentZone||"ALL")); }catch{}
  if(!Array.isArray(rows))return;          // ถามไม่สำเร็จ = คงของเดิมไว้ ไม่ใช่ล้างเป็นศูนย์
  NOTE_ALERTS=rows;
  const cnt=rows.length;
  pill.hidden=!cnt;
  $("noteAlertN").textContent=cnt;
  const dot=$("noteAlertDot");                // เลขมุมปุ่ม ☰ (มือถือ) — CSS ซ่อนบนคอมเอง
  if(dot){ dot.hidden=!cnt; dot.textContent=cnt>99?"99+":cnt; }
  if(noteAlertLast>=0&&cnt>noteAlertLast){ pill.classList.remove("pulse"); void pill.offsetWidth; pill.classList.add("pulse"); }
  noteAlertLast=cnt;
}
async function markNoteSeen(ids){
  const r=await api("/api/records/note-seen",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({ids,leader_name:user.displayName||user.name})});
  if(!r||!r.ok){ await niceAlert({title:"รับทราบไม่สำเร็จ",message:(r&&r.error)||"ลองใหม่อีกครั้ง"}); return false; }
  NOTE_ALERTS=NOTE_ALERTS.filter((x)=>!ids.includes(x.id));
  return true;
}
/* กล่องรายการ — ใช้โครง .nice-modal/.nice-card ของ ui.js ให้หน้าตาเหมือนกล่องอื่นทั้งระบบ
 * ⚠ ข้อความต้องเป็นชุดที่ช่างพิมพ์มาเป๊ะ ไม่ย่อ (white-space:pre-line) หัวหน้าต้องเห็นของจริง */
function openNoteAlerts(){
  const box=document.createElement("div");
  box.className="nice-modal";
  const draw=()=>{
    if(!NOTE_ALERTS.length){ box.remove(); loadNoteAlerts(); return; }
    box.innerHTML=`<div class="nice-card na-card">
      <div class="nice-head"><span class="nice-icon">📝</span><span class="nice-title">บันทึกเพิ่มเติมรออ่าน ${NOTE_ALERTS.length} ใบ</span></div>
      <div class="na-list">${NOTE_ALERTS.map((a)=>{
        const m=machineMap[a.machine]||{name:a.machine};
        const inWin=allRecords.some((r)=>r.id===a.id);
        return `<div class="na-row" data-id="${a.id}">
          <div class="na-top"><b>${escapeHtml(m.name)}</b><span>${escapeHtml(fmtDate(a.date))}</span></div>
          <div class="na-who">โดย ${escapeHtml(a.by||"-")} · ${escapeHtml(fmtDateTime(a.at))}</div>
          <div class="na-note">${escapeHtml(a.note)}</div>
          <div class="na-act">
            ${inWin?`<button type="button" class="na-open">ดูทั้งใบ</button>`:""}
            <button type="button" class="na-seen">✓ รับทราบ</button>
          </div></div>`;}).join("")}</div>
      <div class="nice-btns">
        <button class="nice-cancel">ปิด</button>
        <button class="nice-ok na-all">รับทราบทั้งหมด</button>
      </div></div>`;
    box.querySelector(".nice-cancel").onclick=()=>box.remove();
    box.querySelector(".na-all").onclick=async()=>{
      if(await markNoteSeen(NOTE_ALERTS.map((x)=>x.id)))draw();
    };
    box.querySelectorAll(".na-row").forEach((row)=>{
      const id=+row.dataset.id;
      row.querySelector(".na-seen").onclick=async()=>{ if(await markNoteSeen([id]))draw(); };
      const op=row.querySelector(".na-open");
      if(op)op.onclick=()=>{ box.remove(); showRecordDetail(id); };
    });
  };
  box.onclick=(e)=>{ if(e.target===box)box.remove(); };
  document.body.appendChild(box);
  draw();
}

/* ---------- Dashboard ---------- */
/* 18 ก.ย. 2026 — เขียนใหม่ตามที่หน้างานขอ 2 ข้อ:
 *   1. "การ์ดใน DAILY ทำให้แจ้งเตือน PM ด้วยและจำนวน PROBE เหมือนการ์ด BOSCH ทำให้เหมือนการ์ด BOSCH เลย"
 *      -> การ์ดรายเครื่องหน้าตาเดียวกับการ์ด fixture (public/fixture.js search()):
 *         ชื่อ · PROBE PIN เลข/เพดาน · เช็คล่าสุด · PM เดือนนี้ · ป้ายสถานะ
 *         พื้นการ์ด = ความเร่งด่วน (แดง เมื่อวานไม่ได้เช็ค · เหลือง วันนี้ยังไม่เช็ค · เขียว วันนี้เช็คแล้ว)
 *         แถบซ้าย = ความคืบหน้าของช่วงที่ดูอยู่ (ไม่ขาดเลย / ขาดบางวัน / ยังไม่เช็คเลย) — แกนเดียวกับ fixture
 *   2. "หลอดกราฟใน DASHBOARD ให้เปลี่ยนเป็นแสดงบอกว่าไม่ได้เช็ควันไหน … บาง ZONE มีเยอะ ยาว"
 *      -> ตารางเครื่อง x วัน (เลือกทั้งปี = เครื่อง x เดือน นับวันที่ขาด) + ติ๊ก "เฉพาะเครื่องที่ขาดเช็ค"
 * ข้อมูลมาจาก GET /api/dashboard/board ครั้งเดียวทั้งพื้นที่ (FCT มี 263 เครื่อง ห้ามยิงทีละเครื่อง)
 * PM ใช้ pmProgressOf() ตัวเดียวกับหน้า PM — กติกา "ทำครบ" ต้องตรงกันทุกหน้า
 * ⚠ คลาส fx-card* / fx-st / fx-appr-tag ยืมชื่อมาจากหน้า fixture แต่ **สไตล์ของหน้านี้อยู่ใน style.css**
 *   (index.html ไม่ได้โหลด fixture.css) — แก้หน้าตาการ์ดฝั่งไหนต้องตามไปแก้อีกฝั่งด้วย */
const DASH_MON=["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
const dashNum=(n)=>Number(n).toLocaleString("en-US");
const dashDay=(ymd)=>{ const d=new Date(ymd+"T00:00:00"); return `${d.getDate()} ${DASH_MON[d.getMonth()]}`; };
let dashOnlyMiss=(()=>{ try{ return localStorage.getItem("dcm_dash_onlymiss")==="1"; }catch{ return false; } })();
async function dashJump(code,year,month){
  /* การ์ด/ชื่อเครื่องตรงนี้คือ Daily เสมอ (ตาราง PM ของ Dashboard ใช้ gotoPmMatrix) — 3 พ.ย. 2026
   * ค้างโหมด PM หรือคำค้นเครื่องไว้ = dropdown ไม่มีเครื่องนี้ ตั้งค่าไม่ติด ค่ากลายเป็น "" แล้วตารางว่าง */
  recType="daily";
  $("recTypeDaily").classList.add("active");
  $("recTypePm").classList.remove("active");
  if($("recMachineQ"))$("recMachineQ").value="";
  syncRecMachineOpts();
  $("recMachine").value=code; $("recYear").value=year; $("recMonth").value=month;
  // ตั้งโซนให้ตรงกับเครื่องด้วย ปุ่ม "กลับ" ในตารางจะได้พากลับมาที่โซนที่ถูก
  if($("recZone"))$("recZone").value=zoneOfMachine(code);
  await loadRecords();   // ตั้ง .value เองไม่ทำให้ onchange ทำงาน ต้องโหลดช่วงเดือนนั้นเอง
  document.querySelector('.nav-item[data-view="records"]').click();
}
/* ข้อความ + ปุ่มในหน้าที่พื้นที่ยังไม่มีเครื่อง (30 ก.ย. 2026)
 * หน้างาน: "อยากให้เพิ่มเครื่องใหม่แล้วการเช็คได้ ถ้าจะแก้ต้องมาแก้โค้ด อยากให้ทำได้เลยในเว็บ"
 * หัวหน้า/ผู้ดูแล = ปุ่มพาไปหน้า 🛠️ เครื่อง & รายการเช็ค · คนอื่น = บอกว่าให้หัวหน้าเพิ่ม (ไม่ใช่ไปแก้ไฟล์) */
function zoneEmptyAdd(kind){
  const lead=currentRole==="leader"||currentRole==="admin";
  const what=kind==="pm"?"ใบ PM ของพื้นที่นี้":"เครื่องกับใบเช็คของพื้นที่นี้";
  return lead
    ?`<p>ยังไม่ได้เพิ่ม${what}เข้าระบบ — เพิ่มจากหน้าเว็บได้เลย ไม่ต้องแก้โค้ด</p>
       <button type="button" class="mini-btn mini-ok ze-add" data-ze-add="${kind}">${kind==="pm"?"➕ เพิ่มเครื่อง / เปิดใบ PM":"➕ เพิ่มเครื่องใหม่"}</button>`
    :`<p>ยังไม่ได้เพิ่ม${what}เข้าระบบ<br>ให้หัวหน้าเพิ่มเครื่องที่เมนู 🛠️ เครื่อง &amp; รายการเช็ค</p>`;
}
// ไปหน้า เครื่อง & รายการเช็ค (pm = เปิดแท็บ PM · อื่น ๆ = เปิดฟอร์มเพิ่มเครื่องให้เลย)
async function goMachines(kind){
  const nav=document.querySelector('.nav-item[data-view="machines"]'); if(!nav)return;
  nav.click();              // ตัวผูกเมนูเรียก clInit() ให้แล้ว — รอตัวนั้น ไม่เรียกซ้ำ (เรียกซ้อนแล้ว dropdown แข่งกันวาด)
  await clReady;
  if(kind==="pm"&&zPmMachines(Object.keys(PM_CHECKLISTS||{})).length+clPmCandidates().length){ await clSwitch("pm"); return; }
  if($("clNew")&&$("clNew").hidden)clNewOpen();
}
document.addEventListener("click",(e)=>{
  const b=e.target.closest&&e.target.closest("[data-ze-add]"); if(!b)return;
  goMachines(b.dataset.zeAdd);
});
async function renderDashboard(){
  const year=$("dashYear").value, month=$("dashMonth").value;
  // โซนที่ยังไม่ได้ใส่เครื่อง — บอกให้ชัดแทนที่จะโชว์หน้าว่างเปล่า
  if(!zMachines().length){
    $("statCards").innerHTML=`<div class="zone-empty">
      <div class="ze-ic">🏗️</div>
      <div class="ze-title">${escapeHtml((zoneInfo(currentZone).name||currentZone).toUpperCase())} ยังไม่มีเครื่อง</div>
      ${zoneEmptyAdd("daily")}
    </div>`;
    $("barChart").innerHTML="";
    return;
  }
  const y=+year, mo=month?+month:0;
  const p2=(n)=>String(n).padStart(2,"0");
  const from=mo?`${y}-${p2(mo)}-01`:`${y}-01-01`;
  const to=mo?toLocalYMD(new Date(y,mo,0)):`${y}-12-31`;
  const today=toLocalYMD(new Date());
  const yest=toLocalYMD(new Date(Date.now()-864e5));
  let board=null;
  try{ board=await api(`/api/dashboard/board?zone=${encodeURIComponent(currentZone)}&from=${from}&to=${to}`); }catch(e){ loadFail("ตารางขาดเช็คของ Dashboard",e); }
  if(!board||board.error){ $("statCards").innerHTML=`<div class="rec-empty">โหลดภาพรวมไม่สำเร็จ ลองรีเฟรชหน้า</div>`; $("barChart").innerHTML=""; return; }
  // PM ของเดือนที่ดู (ทั้งปี = เดือนนี้ถ้าเป็นปีปัจจุบัน ไม่งั้น ธ.ค.) — กติกาเดียวกับการ์ดสรุป PM
  const pmMo=mo||((new Date().getFullYear()===y)?new Date().getMonth()+1:12);
  try{ await ensurePmData(y); }catch(e){ loadFail("ข้อมูล PM",e); }

  // วันที่ "ต้องเช็คแล้ว" ในช่วงที่ดู = ถึงเมื่อวาน (วันนี้ยังมีเวลา ไม่นับเป็นขาด)
  const dayList=[];
  for(let d=new Date(from+"T00:00:00");toLocalYMD(d)<=to;d.setDate(d.getDate()+1))dayList.push(toLocalYMD(d));
  const due=dayList.filter((d)=>d<today);
  const orderMap=Object.fromEntries(MACHINES.map((m,i)=>[m.code,i]));
  const list=zMachines().slice().sort((a,b)=>(orderMap[a.code]??1e9)-(orderMap[b.code]??1e9)).map((m)=>{
    const dm=board.days[m.code]||{};
    const recDays=Object.keys(dm);
    const count=recDays.reduce((a,k)=>a+dm[k][0],0);
    const ngDays=recDays.filter((k)=>dm[k][1]).length;
    const wait=recDays.filter((k)=>!dm[k][2]).length;
    /* นับขาดตั้งแต่ใบแรกของเครื่องนี้เท่านั้น — ก่อนหน้านั้นเครื่องยังไม่ได้เข้าระบบ ไม่ใช่ "ลืมเช็ค"
     * (ยังไม่เคยมีใบเลย = ยังไม่นับสักวัน การ์ดขึ้น "ยังไม่เคยเช็ค" แทน) */
    const first=board.first&&board.first[m.code];
    const miss=first?due.filter((d)=>d>=first&&!dm[d]):[];
    const pin=board.pin[m.code]||null;
    let pinSt="";
    if(pin&&pin.v!=null&&pin.band)pinSt=pin.v>=pin.band.max?"ng":pin.v>=pin.band.min?"warn":"ok";
    let pm=null;
    if((PM_CHECKLISTS[m.code]||[]).length){
      const rec=(PM_RECORDS||[]).find((r)=>r.machine===m.code&&r.year===y&&r.month===pmMo);
      const {done,total}=pmProgressOf(m.code,rec,pmMo);
      pm={done,total,full:!!total&&done>=total,appr:!!(rec&&rec.approved_by)};
    }
    return {m,dm,count,ngDays,wait,miss,first,inToday:today>=from&&today<=to,todayOk:!!dm[today],
      yestMiss:miss.includes(yest),pin,pinSt,pm,last:board.last[m.code]||null};
  });

  /* ---- การ์ด ---- */
  const card=(x)=>{
    const {m}=x;
    const urg=x.inToday
      ? (x.todayOk?"done":x.yestMiss?"late":"soon")
      : (x.miss.length?"late":x.count?"done":"none");
    const stripe=!x.count?"none":x.miss.length?"part":"ok";
    let pinHtml="";
    if(x.pin){
      const b=x.pin.band, bits=[];
      if(x.pin.v!=null)bits.push(`<span class="fx-pin-val" title="${b?`เกณฑ์ ${dashNum(b.min)}-${dashNum(b.max)}`:""}"><b>${dashNum(x.pin.v)}</b>${b?`<i class="fx-pin-max">/${dashNum(b.max)}</i>`:""}</span>`);
      // สอง <i> ติดกันเฉย ๆ จะอ่านเป็น "เปลี่ยนแล้วก.ค. 2569" — ต้องแยกเป็นสองชิ้นให้ join คั่นให้
      else if(x.pin.repl)bits.push(`<i>🔧 เปลี่ยนแล้ว</i>`,`<i>${escapeHtml(x.pin.repl)}</i>`);
      else bits.push(`<i>ยังไม่มีเลข${b?` · เพดาน ${dashNum(b.max)}`:""}${x.pin.pm?" · ลงในใบ PM":""}</i>`);
      /* เลขยกมาจากนอกช่วงที่ดู = บอกเดือนกำกับ (ท่าเดียวกับการ์ด fixture)
       * เลขของ SIS มาจาก "ใบ PM รายเดือน" (x.pin.pm) — บอกเดือนเสมอ ไม่งั้นคนอ่านนึกว่าเป็นเลขของวันนี้ */
      if(x.pin.v!=null&&x.pin.when&&(x.pin.pm||(x.pin.date&&(x.pin.date<from||x.pin.date>to))))
        bits.push(`<i>${x.pin.pm?"จากใบ PM ":""}${escapeHtml(x.pin.when)}</i>`);
      pinHtml=`<span class="fx-card-pin ${x.pinSt?"pin-"+x.pinSt:""}">PROBE PIN ${bits.join(" · ")}</span>`;
    }
    /* ข้อนับหลายตัว (SIS ใบ 05-10-26: Probe pin + Connector แยก Left/Right — 6 ต.ค. 2026)
     * "ใน dashboard ก็เพิ่มแสดงตัวพวกนี้ให้ด้วย" — บรรทัดละข้อนับ เลขทุกข้าง · สีตามข้างที่แย่สุด */
    const cnt=board.cnt&&board.cnt[m.code];
    if(cnt&&cnt.length){
      const stOf=(v,b)=>v==null||!b?"":v>b.max?"ng":v>=b.min?"warn":"ok";
      const rank={"":0,ok:1,warn:2,ng:3};
      pinHtml=cnt.map((c)=>{
        const b=c.band; let worst="", newest="";
        const sides=c.sides.map((sd)=>{
          const lb=escapeHtml((sd.lbl||"").replace(/^left$/i,"L").replace(/^right$/i,"R"));
          if(sd.repl)return `<i>${lb} 🔧 เปลี่ยนแล้ว</i>`;
          if(sd.v==null)return `<i>${lb} –</i>`;
          const st=stOf(sd.v,b); if(rank[st]>rank[worst])worst=st;
          if(sd.date&&sd.date>newest)newest=sd.date;
          return `<span class="fx-pin-val cnt-${st}"><i>${lb}</i> <b>${dashNum(sd.v)}</b></span>`;
        });
        const old=newest&&(newest<from||newest>to)?` <i>(${escapeHtml(dashDay(newest))})</i>`:"";
        // หัว (ชื่อ + เพดาน) บรรทัดหนึ่ง เลขแต่ละข้างเป็นก้อนเดียว — การ์ดแคบแล้วไม่ตัดกลางระหว่าง L กับเลข
        return `<span class="fx-card-pin mc-cnt ${worst?"pin-"+worst:""}" title="${b?`เกณฑ์เปลี่ยน ${dashNum(b.min)}-${dashNum(b.max)}`:""}"><span class="mc-cnt-h">${c.part}${b?` <i class="fx-pin-max">/${dashNum(b.max)}</i>`:""}${old}</span>${sides.join("")}</span>`;
      }).join("");
    }
    const last=x.last
      ? `<span class="fx-when-row">🗓️ เช็คล่าสุด ${escapeHtml(dashDay(x.last.date))}${x.last.by?" · "+escapeHtml(x.last.by):""}</span>`
      : `<span class="fx-when-row fx-card-never">ยังไม่เคยเช็ค</span>`;
    const missRow=(!due.length||!x.first||x.first>due[due.length-1])?""
      : x.miss.length?`<span class="fx-when-row fx-when-next late">⚠ ขาดเช็ค ${x.miss.length} วัน</span>`
      : `<span class="fx-when-row mc-allok">✓ ไม่ขาดสักวัน</span>`;
    let pmHtml="";
    if(x.pm){
      const lbl=`PM ${DASH_MON[pmMo-1]}`;
      pmHtml=x.pm.full?`<span class="mc-pm ok">🛠️ ${lbl} ครบแล้ว${x.pm.appr?" · อนุมัติแล้ว":""}</span>`
        :x.pm.done?`<span class="mc-pm part">🛠️ ${lbl} ทำแล้ว ${x.pm.done}/${x.pm.total}</span>`
        :`<span class="mc-pm none">🛠️ ${lbl} ยังไม่ทำ</span>`;
    }
    const todayTag=x.inToday?(x.todayOk?`<span class="fx-st ok">วันนี้เช็คแล้ว</span>`:`<span class="fx-st part">วันนี้ยังไม่เช็ค</span>`):"";
    return `<div class="stat-card mc-card ${stripe} due-${urg}" data-code="${escapeHtml(m.code)}" title="กดดูตารางผลตรวจของเครื่องนี้">
      <span class="mc-name"><i class="mc-dot" style="background:${escapeHtml(m.color||"#94a3b8")}"></i>${escapeHtml(m.name)}</span>
      <span class="fx-card-name">${escapeHtml(m.group||"")}${x.count?` · ${mo?"เดือนนี้":"ปีนี้"} ${x.count} ใบ`:""}</span>
      ${pinHtml}
      <span class="fx-card-when">${last}${missRow}</span>
      ${pmHtml}
      <span class="fx-card-foot">
        ${todayTag}
        ${x.ngDays?`<span class="pm-ng-tag">⚠ NG ${x.ngDays} วัน</span>`:""}
        ${x.count?(x.wait?`<span class="mc-wait">รออนุมัติ ${x.wait}</span>`:`<span class="fx-appr-tag">✓ อนุมัติแล้ว</span>`):""}
      </span>
    </div>`;
  };
  let lastGrp=null, html="";
  list.forEach((x)=>{
    const g=x.m.group||"อื่นๆ";
    if(g!==lastGrp){ html+=`<div class="stat-group-head">${escapeHtml(g)}</div>`; lastGrp=g; }
    html+=card(x);
  });
  $("statCards").innerHTML=html;
  $("statCards").querySelectorAll(".mc-card").forEach((c)=>{ c.onclick=()=>dashJump(c.dataset.code,year,month); });

  /* ---- ตาราง "วันที่ยังไม่ได้เช็ค" (แทนหลอดกราฟเดิม) ----
   * ⚠ ช่องว่างในตาราง = "ยังไม่ถึงวัน" เท่านั้น — วันที่ผ่านมาแล้วต้องเป็น ✓ หรือ ✕ เสมอ
   *   ไม่งั้นคนอ่านแยกไม่ออกว่า "ไม่ได้เช็ค" กับ "ยังไม่ถึง" */
  const cols=mo
    ? dayList.map((d)=>{ const dt=new Date(d+"T00:00:00"); return {key:d,label:dt.getDate(),sun:dt.getDay()===0,today:d===today,fut:d>today}; })
    : DASH_MON.map((l,i)=>({key:i+1,label:l,fut:`${y}-${p2(i+1)}-01`>today,today:y===new Date().getFullYear()&&i===new Date().getMonth()}));
  const rows=dashOnlyMiss?list.filter((x)=>x.miss.length):list;
  const cellOf=(x,c)=>{
    if(mo){
      const v=x.dm[c.key], sun=c.sun?" mt-sun":"";
      if(v)return `<td class="mt-c ${v[1]?"mt-ng":"mt-ok"}${sun}" title="${escapeHtml(x.m.name)} · ${dashDay(c.key)} · ${v[0]} ใบ${v[1]?" · มี NG":""}${v[2]?" · อนุมัติแล้ว":" · รออนุมัติ"}">${v[1]?"!":"✓"}</td>`;
      if(c.today)return `<td class="mt-c mt-now" title="วันนี้ยังไม่เช็ค">·</td>`;
      if(c.fut)return `<td class="mt-c mt-fut${sun}"></td>`;
      if(!x.first||c.key<x.first)return `<td class="mt-c mt-pre" title="${escapeHtml(x.m.name)} ยังไม่เริ่มใช้ในระบบ (ใบแรก: ${x.first?dashDay(x.first):"ยังไม่มี"})"></td>`;
      return `<td class="mt-c mt-miss${sun}" title="${escapeHtml(x.m.name)} · ${dashDay(c.key)} · ไม่ได้เช็ค">✕</td>`;
    }
    if(c.fut)return `<td class="mt-c mt-fut"></td>`;
    if(!x.first||`${y}-${p2(c.key)}-31`<x.first)return `<td class="mt-c mt-pre" title="ยังไม่เริ่มใช้ในระบบ"></td>`;
    const pre=`${y}-${p2(c.key)}-`;
    const n=x.miss.filter((d)=>d.startsWith(pre)).length;
    if(n)return `<td class="mt-c mt-miss mt-num" title="${escapeHtml(x.m.name)} · ${DASH_MON[c.key-1]} ขาด ${n} วัน">${n}</td>`;
    return `<td class="mt-c mt-ok" title="${DASH_MON[c.key-1]} ไม่ขาดสักวัน">✓</td>`;
  };
  /* ตาราง PM (23 ก.ย. 2026 หน้างานขอ "หน้า Dashboard ทำให้ดูของ PM ด้วยได้ไหมตรงตาราง") */
  $("dashTblTitle").textContent=dashTbl==="pm"?"PM เดือนไหนยังไม่ครบ":"วันที่ยังไม่ได้เช็ค";
  if(dashTbl==="pm"){ await renderDashPm(y,mo); return; }
  const missAll=list.filter((x)=>x.miss.length).length;
  let t=dashTools(missAll,list.length,"เฉพาะที่ขาดเช็ค",
    `<b class="mt-ok">✓</b> เช็คแล้ว <b class="mt-ng">!</b> มี NG <b class="mt-miss">${mo?"✕":"3"}</b> ${mo?"ไม่ได้เช็ค":"ขาดกี่วัน"} ${mo?`<b class="mt-now">·</b> วันนี้ยังไม่เช็ค`:""} <b class="mt-pre"></b> ยังไม่เริ่มใช้`);
  if(!rows.length){
    t+=`<div class="mt-empty">🎉 ไม่มีเครื่องไหนขาดเช็คใน${mo?"เดือนนี้":"ปีนี้"}</div>`;
  }else{
    t+=`<div class="mt-wrap"><table class="miss-tbl ${mo?"mt-days":"mt-months"}"><thead><tr><th class="mt-name">เครื่อง</th>`
      +cols.map((c)=>`<th class="${c.sun?"mt-sun":""}${c.today?" mt-todayh":""}">${c.label}</th>`).join("")
      +`<th class="mt-sum">ขาด</th></tr></thead><tbody>`;
    let g0=null;
    rows.forEach((x)=>{
      const g=x.m.group||"อื่นๆ";
      if(g!==g0){ t+=`<tr class="mt-grp"><td colspan="${cols.length+2}"><span class="mt-grp-l">${escapeHtml(g)}</span></td></tr>`; g0=g; }
      t+=`<tr><td class="mt-name"><button type="button" class="mt-mc" data-code="${escapeHtml(x.m.code)}" title="ดูตารางผลตรวจ">${escapeHtml(x.m.name)}</button></td>`
        +cols.map((c)=>cellOf(x,c)).join("")
        +`<td class="mt-sum${x.miss.length?" bad":""}">${x.miss.length||"–"}</td></tr>`;
    });
    t+=`</tbody></table></div>`;
  }
  $("barChart").innerHTML=t;
  bindDashTools();
  $("barChart").querySelectorAll(".mt-mc").forEach((b)=>{ b.onclick=()=>dashJump(b.dataset.code,year,month); });
}
/* ---- แถบเหนือตาราง: [Daily | PM] + [ทุกเครื่อง | เฉพาะที่ขาด] ----
 * ตัวกรองเดิมเป็นช่องติ๊ก "เฉพาะเครื่องที่ขาดเช็ค" แล้วหน้างานถาม "ติ๊กตรงตารางมีไว้ทำไม" (23 ก.ย. 2026)
 * -> ทำเป็นปุ่มสองทางที่เห็นทั้งสองตัวเลือก + จำนวนเครื่อง จะได้รู้ว่ามันคือตัวกรอง
 * คลาส rec-type-switch/rec-type ยืมหน้าตาจากสวิตช์ Daily|PM ของหน้า "รายการทั้งหมด" ให้เหมือนกัน */
let dashTbl=(()=>{ try{ return localStorage.getItem("dcm_dash_tbl")==="pm"?"pm":"daily"; }catch{ return "daily"; } })();
function dashSeg(id,label,opts,cur){
  return `<div class="rec-type-switch mt-seg" id="${id}" role="group" aria-label="${escapeHtml(label)}">`
    +opts.map(([v,l])=>`<button type="button" class="rec-type${v===cur?" active":""}" data-v="${v}" aria-pressed="${v===cur}">${escapeHtml(l)}</button>`).join("")
    +`</div>`;
}
function dashTools(missN,allN,missLbl,legend){
  return `<div class="mt-tools">
      <div class="mt-segs">
        ${dashSeg("mtMode","ตารางของ",[["daily","Daily"],["pm","PM"]],dashTbl)}
        ${dashSeg("mtOnly","แสดงเครื่อง",[["all",`ทุกเครื่อง (${allN})`],["miss",`${missLbl} (${missN})`]],dashOnlyMiss?"miss":"all")}
      </div>
      <span class="mt-legend">${legend}</span>
    </div>`;
}
function bindDashTools(){
  const pick=(id,fn)=>{ const g=$(id); if(g)g.onclick=(e)=>{ const b=e.target.closest("button[data-v]"); if(b&&!b.classList.contains("active"))fn(b.dataset.v); }; };
  pick("mtMode",(v)=>{ dashTbl=v; try{ localStorage.setItem("dcm_dash_tbl",v); }catch{} renderDashboard(); });
  pick("mtOnly",(v)=>{ dashOnlyMiss=v==="miss"; try{ localStorage.setItem("dcm_dash_onlymiss",dashOnlyMiss?"1":"0"); }catch{} renderDashboard(); });
}
/* ---- ตาราง PM: เครื่อง x 12 เดือน ----
 * PM ทำเดือนละครั้ง จึงเป็นทั้งปีเสมอ (เลือกเดือนไว้ = แค่ขีดเส้นใต้เดือนนั้น)
 * "ครบ" ใช้ pmProgressOf() ตัวเดียวกับการ์ดและหน้า PM — ห้ามนับเองใหม่
 * ⚠ เดือนก่อนใบ PM ใบแรกของเครื่อง = "ยังไม่เริ่มใช้" ไม่ใช่ "ไม่ได้ทำ" (กติกาเดียวกับตาราง Daily)
 *   ต้องดูปีก่อนด้วย ไม่งั้นเดือน ม.ค. ที่ลืมทำจะกลายเป็น "ยังไม่เริ่มใช้" ทั้งที่ทำมาตั้งแต่ปีก่อน
 * 26 ต.ค. 2026 หน้างาน: "Dashboard ปรับตรงตาราง PM ให้กดไม่ได้" — ช่องเป็นตัวอักษรเฉย ๆ (เดิมกดแล้วเปิดใบ PM)
 *   ชื่อเครื่อง = ไปดูตาราง PM ของเครื่องนั้น (gotoPmMatrix) แบบเดียวกับชื่อเครื่องของตาราง Daily ที่พาไปดูตาราง ไม่ได้เปิดใบกรอก */
const dashPmPrev={};   // ปี -> Set(เครื่องที่มีใบ PM ในปีก่อนหน้า) โหลดครั้งเดียวต่อปี
async function renderDashPm(y,mo){
  const mcs=zPmMachines(Object.keys(PM_CHECKLISTS||{}));
  if(!(y in dashPmPrev)){
    let prev=[]; try{ prev=await api("/api/pm/records?year="+(y-1)); }catch(e){ loadFail("ใบ PM ปีก่อน",e); }
    dashPmPrev[y]=new Set((Array.isArray(prev)?prev:[]).map((r)=>r.machine));
  }
  const now=new Date(), cy=now.getFullYear();
  const cur=y<cy?13:y>cy?0:now.getMonth()+1;   // เดือนที่กำลังทำอยู่ — เดือนก่อนหน้าต้องครบแล้ว
  const hl=mo||(y===cy?cur:y<cy?12:1);   // เดือนที่ขีดเส้นใต้ + เดือนที่ปุ่มชื่อเครื่องเปิด
  const recs=(PM_RECORDS||[]).filter((r)=>r.year===y);
  const list=mcs.map((m)=>{
    const mine=recs.filter((r)=>r.machine===m.code);
    const first=dashPmPrev[y].has(m.code)?1:(mine.length?Math.min(...mine.map((r)=>+r.month)):0);
    const cells=[]; let miss=0;
    for(let k=1;k<=12;k++){
      if(k>cur){ cells.push({k,st:"fut"}); continue; }
      if(!first||k<first){ cells.push({k,st:"pre"}); continue; }
      const rec=mine.find((r)=>+r.month===k);
      const {done,total}=pmProgressOf(m.code,rec,k);
      if(!total){ cells.push({k,st:"none"}); continue; }
      const ng=!!(rec&&(rec.items||[]).some((i)=>i.ng&&!i.ngFixed));
      if(done>=total){ cells.push({k,st:ng?"ng":"ok",done,total,appr:!!(rec&&rec.approved_by)}); continue; }
      if(k===cur){ cells.push({k,st:"now",done,total}); continue; }
      miss++; cells.push({k,st:"miss",done,total});
    }
    return {m,cells,miss,first};
  });
  const missAll=list.filter((x)=>x.miss).length;
  let t=dashTools(missAll,list.length,"เฉพาะที่ PM ค้าง",
    `<b class="mt-ok">✓</b> ครบ <b class="mt-ng">!</b> ผิดปกติยังไม่แก้ <b class="mt-miss">✕</b> ไม่ได้ทำ <b class="mt-miss">3/7</b> ทำไม่ครบ <b class="mt-now">·</b> เดือนนี้ <b class="mt-pre"></b> ยังไม่เริ่มใช้`);
  const rows=dashOnlyMiss?list.filter((x)=>x.miss):list;
  if(!list.length)t+=`<div class="mt-empty mt-empty-none">พื้นที่นี้ยังไม่มีใบ PM</div>`;
  else if(!rows.length)t+=`<div class="mt-empty">🎉 ไม่มีเครื่องไหน PM ค้างในปีนี้</div>`;
  else{
    const cellOf=(x,c)=>{
      const nm=escapeHtml(x.m.name), ml=DASH_MON[c.k-1];
      if(c.st==="fut")return `<td class="mt-c mt-fut"></td>`;
      if(c.st==="pre")return `<td class="mt-c mt-pre" title="${nm} ยังไม่เริ่มทำ PM ในระบบ"></td>`;
      if(c.st==="none")return `<td class="mt-c mt-fut" title="${nm} · ${ml} ไม่มีรายการ PM ที่ต้องทำ">–</td>`;
      const pr=`${c.done}/${c.total}`;
      const [cls,txt,tip]=
          c.st==="ok"  ?["mt-ok","✓",`PM ${ml} ครบ ${pr}${c.appr?" · อนุมัติแล้ว":" · รออนุมัติ"}`]
        : c.st==="ng"  ?["mt-ng","!",`PM ${ml} ครบ ${pr} แต่มีข้อผิดปกติที่ยังไม่แก้`]
        : c.st==="now" ?["mt-now",c.done?pr:"·",`PM ${ml} (เดือนนี้) ทำแล้ว ${pr}`]
        :               ["mt-miss",c.done?pr:"✕",c.done?`PM ${ml} ทำไม่ครบ ${pr}`:`PM ${ml} ไม่ได้ทำ`];
      return `<td class="mt-c mt-pmc ${cls}" title="${nm} · ${tip}">${txt}</td>`;
    };
    t+=`<div class="mt-wrap"><table class="miss-tbl mt-months mt-pm"><thead><tr><th class="mt-name">เครื่อง</th>`
      +DASH_MON.map((l,i)=>`<th class="${i+1===hl?"mt-todayh":""}">${l}</th>`).join("")
      +`<th class="mt-sum">ค้าง</th></tr></thead><tbody>`;
    let g0=null;
    rows.forEach((x)=>{
      const g=x.m.group||"อื่นๆ";
      if(g!==g0){ t+=`<tr class="mt-grp"><td colspan="14"><span class="mt-grp-l">${escapeHtml(g)}</span></td></tr>`; g0=g; }
      t+=`<tr><td class="mt-name"><button type="button" class="mt-mc" data-code="${escapeHtml(x.m.code)}" title="ดูตาราง PM">${escapeHtml(x.m.name)}</button></td>`
        +x.cells.map((c)=>cellOf(x,c)).join("")
        +`<td class="mt-sum${x.miss?" bad":""}">${x.miss||"–"}</td></tr>`;
    });
    t+=`</tbody></table></div>`;
  }
  $("barChart").innerHTML=t;
  // มือถือเห็นแค่ 3 เดือนแรก — เลื่อนให้เห็นเดือนที่ขีดเส้นใต้ไว้เลย ไม่ต้องปัดหาเอง
  const tw=$("barChart").querySelector(".mt-wrap"), th=tw&&tw.querySelector("th.mt-todayh");
  if(th&&th.offsetLeft+th.offsetWidth>tw.clientWidth)tw.scrollLeft=th.offsetLeft+th.offsetWidth-tw.clientWidth+60;
  bindDashTools();
  $("barChart").querySelectorAll(".mt-mc").forEach((b)=>{ b.onclick=()=>gotoPmMatrix(b.dataset.code,hl,y); });
}

/* ---------- Calendar ---------- */
function recordsInMonth(year,month0){
  return zRecords().filter((r)=>{const d=new Date(r.date+"T00:00:00");return d.getFullYear()===year&&d.getMonth()===month0;});
}
let calMode="daily";  // "daily" หรือ "pm"
function renderCalendar(){
  const year=calDate.getFullYear(), month0=calDate.getMonth();
  $("calTitle").textContent=`${TH_MONTHS[month0]} ${year+543}`;
  if(calMode==="pm"){ renderCalendarPm(year,month0); return; }
  /* 24 พ.ย. 2026 หน้างาน: "ถ้าดูปฏิทินของ ZONE FCT นะยุ่งเหยิงมาก ปรับหน่อย"
   * เดิม: คำอธิบายสีครบทุกเครื่อง (FCT 260 เครื่อง = 26 แถว ปฏิทินตกไปใต้จอ) + ช่องละ 4 แถบชื่อเครื่อง "+N อื่นๆ"
   * ตอนนี้ พื้นที่ที่เครื่องเยอะ (CAL_FEW ขึ้นไป) = แถวสรุปบรรทัดเดียว + ช่องวันบอก "เช็ค k/ทั้งหมด เครื่อง" แถบความคืบหน้า และ ⚠ NG
   * พื้นที่เครื่องน้อยยังเป็นแถบชื่อเครื่องเหมือนเดิม (เห็นชื่อทันที) · รายเครื่องดูได้ในหน้าต่างรายวันเหมือนเดิม (แตะวันที่) */
  const mcs=zMachines(), many=mcs.length>CAL_FEW;
  const byDay={}; zRecords().forEach((r)=>{(byDay[r.date]||=[]).push(r);});
  const inMon=Object.entries(byDay).filter(([k])=>{const d=new Date(k+"T00:00:00");return d.getFullYear()===year&&d.getMonth()===month0;}).flatMap(([,v])=>v);
  $("calLegend").innerHTML=many
    ?`<div class="cal-sum"><span>📋 <b>${mcs.length}</b> เครื่องในพื้นที่นี้</span><span>เดือนนี้บันทึก <b>${inMon.length}</b> ใบ</span>${inMon.some(countNG)?`<span class="cal-sum-ng">⚠ NG <b>${inMon.filter(countNG).length}</b> ใบ</span>`:""}<span class="cal-sum-hint">แตะวันที่เพื่อดูรายเครื่อง</span></div>`
    :mcs.map((m)=>`<div class="legend-item"><span class="legend-dot" style="background:${m.color}"></span>${m.name}</div>`).join("");
  const first=new Date(year,month0,1);
  const start=new Date(year,month0,1-first.getDay());
  const today=new Date();today.setHours(0,0,0,0);
  let html="";
  for(let i=0;i<42;i++){
    const d=new Date(start);d.setDate(start.getDate()+i);
    const ymd=toLocalYMD(d);
    const other=d.getMonth()!==month0;
    const isToday=d.getTime()===today.getTime();
    const isSun=d.getDay()===0;
    const evs=byDay[ymd]||[];
    const shown=evs.slice(0,4);
    const more=evs.length-shown.length;
    /* รูปของทุกใบในวันนั้น — กดที่มุมช่องดูได้เลย ไม่ต้องเปิดเข้าไปหา
     * ป้ายต้องมี "ชื่อเครื่อง" ด้วย เพราะช่องเดียวรวมรูปจากหลายเครื่อง (7 ก.ย. 2026) */
    const dayImgs=[],dayCaps=[];
    evs.forEach((e)=>{
      const r=shotsOfRec(e,(machineMap[e.machine]||{}).name||e.machine);
      dayImgs.push(...r.src); dayCaps.push(...r.cap);
    });
    // วันนี้มีเครื่องไหนถูกเช็คซ้ำไหม (เครื่องเดียวกัน 2 ใบขึ้นไปในวันเดียว)
    const dupHere=dupKeys(evs).length;
    html+=`<div class="cal-cell ${other?'other':''} ${isToday?'today':''} ${isSun?'sun':''}${dupHere?' cal-dup':''}" data-date="${ymd}">
      <div class="cal-date">${d.getDate()}${dupHere?`<span class="cal-dup-tag" title="วันนี้มีเครื่องที่เช็คซ้ำ ${dupHere} เครื่อง">ซ้ำ ${dupHere}</span>`:""}${shotCountTag(dayImgs,"ดูรูปที่ถ่ายไว้ในวันนี้",dayCaps)}</div>
      <div class="cal-events">
        ${many?calCountHtml(new Set(evs.map((e)=>e.machine)).size,mcs.length,evs.filter(countNG).length)
        :shown.map((e)=>{const ng=countNG(e);return `<div class="cal-ev" style="background:${machineMap[e.machine]?.color||'#888'}">${machineMap[e.machine]?.name||e.machine}${ng?` ⚠${ng}`:""}</div>`;}).join("")
          +(more>0?`<div class="cal-more">+${more} อื่นๆ</div>`:"")}
      </div></div>`;
  }
  $("calGrid").innerHTML=html;
  document.querySelectorAll(".cal-cell").forEach((c)=>{c.onclick=()=>openDayModal(c.dataset.date);});
}
const CAL_FEW=8;   // เครื่องในพื้นที่มากกว่านี้ = ปฏิทินแบบสรุปตัวเลข (ดู renderCalendar)
// ช่องวันแบบสรุป: "✓ k/ทั้งหมด" + แถบความคืบหน้า + ⚠ NG · k=0 = ว่าง (ช่องว่างแปลว่ายังไม่มีใบ)
function calCountHtml(k,total,ng,unit){
  if(!k)return "";
  const pct=total?Math.min(100,Math.round(k/total*100)):0;
  return `<div class="cal-cnt${pct>=100?" full":""}"><b>${k}</b><small>/${total} ${unit||"เครื่อง"}</small></div>`
    +`<div class="cal-bar"><span style="width:${Math.max(4,pct)}%"></span></div>`
    +(ng?`<div class="cal-ngc">⚠ NG ${ng}</div>`:"");
}
// ปฏิทินโหมด PM — แสดงว่าเดือนนี้เครื่องไหนทำ PM แล้ว (คลิกไปหน้า PM)
async function renderCalendarPm(year,month0){
  await ensurePmData(0);
  const pmMcs=PM_MACHINES.filter((m)=>inZone(m.code,currentZone)&&!m.hidden), pmMany=pmMcs.length>CAL_FEW;
  $("calLegend").innerHTML=pmMany
    ?`<div class="cal-sum"><span>🔧 <b>${pmMcs.length}</b> เครื่องที่มีใบ PM</span><span class="cal-sum-hint">แตะวันที่เพื่อดูรายเครื่อง</span></div>`
    :pmMcs.map((m)=>`<div class="legend-item"><span class="legend-dot" style="background:${m.color}"></span>${m.name}</div>`).join("");
  let pmRecs=[];
  try{ pmRecs=await api("/api/pm/records?year="+year); }catch(e){ loadFail("ใบ PM",e); }
  const month=month0+1;
  // สร้าง map: วันที่ -> [{machine, no, note}] จาก field date ของแต่ละรายการ
  // รวมทุกวันที่ที่มีการทำงาน: งานหลัก, รายสัปดาห์ (แยกแต่ละสัปดาห์), ข้อย่อย และงานรายปี
  const byDay={};
  const put=(d,mc,no)=>{ if(d)(byDay[d]||=[]).push({machine:mc,no}); };
  /* รูปผูกกับ "ข้อ" ไม่ได้ผูกกับวัน จึงเอาไปแขวนที่ it.date ที่เดียว
   * (ข้อรายสัปดาห์ it.date = วันของสัปดาห์แรกที่ติ๊ก) ถ้าแขวนทุก wdates
   * รูปเดียวจะโผล่ซ้ำ 4 วัน */
  const imgByDay={},capByDay={};
  /* เก็บป้าย "เครื่อง · ข้อ N ชื่อข้อ" คู่กันไปทีละรูป — ช่องเดียวรวมรูปจากหลายเครื่อง
   * ถ้าไม่มีป้าย เปิดรูปจากปฏิทินแล้วไม่รู้ว่ามาจากข้อไหน (หน้างานทัก 7 ก.ย. 2026) */
  const putImg=(d,imgs,it,who)=>{
    if(!d||!imgs||!imgs.length)return;
    (imgByDay[d]||=[]).push(...imgs.map(shotSrc));
    (capByDay[d]||=[]).push(...imgs.map(()=>shotCap(it,who)));
  };
  pmRecs.filter((r)=>r.month===month&&inZone(r.machine,currentZone)).forEach((r)=>{
    const who=(machineMap[r.machine]||{}).name||r.machine;
    (r.items||[]).forEach((it)=>{
      if(Array.isArray(it.wdates)&&it.wdates.some(Boolean)) it.wdates.forEach((d)=>put(d,r.machine,it.no));
      else put(it.date,r.machine,it.no);
      (Array.isArray(it.subs)?it.subs:[]).forEach((sb)=>put(sb&&sb.date,r.machine,it.no));
      put(it.ydate,r.machine,it.no);
      putImg(it.date,it.images,it,who);
    });
  });
  const first=new Date(year,month0,1);
  const start=new Date(year,month0,1-first.getDay());
  const today=new Date();today.setHours(0,0,0,0);
  let html="";
  for(let i=0;i<42;i++){
    const d=new Date(start);d.setDate(start.getDate()+i);
    const ymd=toLocalYMD(d);
    const other=d.getMonth()!==month0;
    const isToday=d.getTime()===today.getTime();
    const isSun=d.getDay()===0;
    const evs=byDay[ymd]||[];
    // จัดกลุ่มตามเครื่อง (1 เครื่องแสดง 1 แถบ ต่อให้มีหลายรายการ)
    const byMc={}; evs.forEach((e)=>{ byMc[e.machine]=(byMc[e.machine]||0)+1; });
    const mcodes=Object.keys(byMc);
    const shown=mcodes.slice(0,4);
    const more=mcodes.length-shown.length;
    html+=`<div class="cal-cell ${other?'other':''} ${isToday?'today':''} ${isSun?'sun':''}" data-date="${ymd}">
      <div class="cal-date">${d.getDate()}${shotCountTag(imgByDay[ymd]||[],"ดูรูป PM ที่ถ่ายไว้ในวันนี้",capByDay[ymd]||[])}</div>
      <div class="cal-events">
        ${pmMany?calCountHtml(mcodes.length,pmMcs.length,0)
        :shown.map((mc)=>`<div class="cal-ev" style="background:${machineMap[mc]?.color||'#888'}">${machineMap[mc]?.name||mc} (${byMc[mc]})</div>`).join("")
          +(more>0?`<div class="cal-more">+${more} อื่นๆ</div>`:"")}
      </div></div>`;
  }
  $("calGrid").innerHTML=html;
  document.querySelectorAll(".cal-cell").forEach((c)=>{c.onclick=()=>openPmDayModal(c.dataset.date);});
}
// popup ของปฏิทินโหมด PM: เลือกเครื่องเพื่อเช็ค/แก้ไข PM ของเดือนนั้น
async function openPmDayModal(ymd){
  const d=new Date(ymd+"T00:00:00");
  const year=d.getFullYear(), month=d.getMonth()+1;
  const canEdit=!zoneReadOnly()&&(currentRole==="member"||currentRole==="leader"||currentRole==="admin");
  $("dayTitle").textContent=`PM — ${d.getDate()} ${TH_MONTHS[d.getMonth()]} ${year+543}`;
  $("dayBody").innerHTML=`<div class="day-empty">กำลังโหลด…</div>`;
  $("dayAdd").style.display="none";
  $("dayModal").classList.remove("hidden");
  await ensurePmData(year);
  const codes=Object.keys(PM_CHECKLISTS||{});
  const mcList=zPmMachines(codes);
  const recOf=(code)=>PM_RECORDS.find((r)=>r.machine===code&&r.year===year&&r.month===month);
  // เครื่องที่ทำ PM ในวันนี้พอดี (ขึ้นก่อน)
  const doneToday={};
  PM_RECORDS.filter((r)=>r.year===year&&r.month===month).forEach((r)=>{
    const hit=()=>{doneToday[r.machine]=(doneToday[r.machine]||0)+1;};
    (r.items||[]).forEach((it)=>{
      if(Array.isArray(it.wdates)&&it.wdates.some(Boolean)) it.wdates.forEach((d)=>{ if(d===ymd)hit(); });
      else if(it.date===ymd)hit();
      (Array.isArray(it.subs)?it.subs:[]).forEach((sb)=>{ if(sb&&sb.date===ymd)hit(); });
      if(it.ydate===ymd)hit();
    });
  });
  const sorted=[...mcList].sort((a,b)=>(doneToday[b.code]||0)-(doneToday[a.code]||0));
  $("dayBody").innerHTML=`<div class="pm-day-hint">${canEdit?"เลือกเครื่องเพื่อบันทึก/แก้ไขผล PM ของ":"ดูผล PM ของ"} <b>${TH_MONTHS[month-1]} ${year+543}</b>${Object.keys(doneToday).length?` · เครื่องที่ทำในวันนี้จะขึ้นก่อน`:""}</div>
    <div class="pm-day-list">`+sorted.map((m)=>{
      const rec=recOf(m.code);
      const {done,total}=pmProgressOf(m.code,rec,month);
      const todayN=doneToday[m.code]||0;
      return `<div class="pm-day-item" data-mc="${m.code}" data-mo="${month}" data-year="${year}">
        <span class="pm-day-bar" style="background:${m.color}"></span>
        <span class="pm-day-name">${escapeHtml(m.name)}</span>
        <span class="pm-day-stat">${done}/${total} รายการ${rec&&rec.approved_by?' · <b class="pm-appr">✓ อนุมัติ</b>':""}${todayN?` · <b class="pm-day-today">ทำวันนี้ ${todayN}</b>`:""}</span>
        ${(()=>{const sc=shotsOfRec(rec,m.name);return shotCountTag(sc.src,"ดูรูป PM ของเครื่องนี้ทั้งเดือน",sc.cap);})()}
        <span class="pm-day-go">${canEdit?"บันทึก →":"ดู →"}</span>
      </div>`;
    }).join("")+`</div>`;
  $("dayBody").querySelectorAll(".pm-day-item").forEach((el)=>{
    el.onclick=()=>{ $("dayModal").classList.add("hidden"); openPmModal(el.dataset.mc,+el.dataset.mo,+el.dataset.year); };
  });
}
// ล้างบัญชีผู้เยี่ยมชมที่ไม่ได้ใช้แล้ว (admin)
/* ย้ายไปหน้าตั้งค่าระบบแล้ว — ดู public/settings.js (เปิดที่ /settings) */
// ===== แก้ข้อมูลหลายรายการ (admin) =====
/* ================= จัดการรายการตรวจเช็ค (Daily / PM) + สร้างเครื่องใหม่ =================
 * 25 ก.ย. 2026 หน้างาน: "ในที่เห็นเฉพาะ Leader ขึ้นไป อยากให้มีสร้าง PM DAILY เพิ่มเข้าไปแล้วแก้ไข
 *   พอแก้ไขให้ปรับไฟล์ออกมาตามที่แก้ไขเลย เช่น ลบปลูกผักออก ใน excel ข้อ 3 ก็ขยับเป็น 2"
 * - หัวหน้า/ผู้ดูแลบันทึกได้เลย ไม่ต้องใส่รหัสแอดมิน (server เช็ค canApprove)
 * - clGen = Excel ใช้ใบที่ระบบสร้างจากรายการ → บันทึกแล้วเลขข้อเรียงใหม่ 1..n และใบเก่าย้ายเลขตาม (server)
 * - ข้อที่เพิ่มใหม่ติด _new:1 ไว้ — server ต้องรู้ว่าไม่ใช่ข้อเดิม (เลขชั่วคราวอาจชนเลขของข้อที่เพิ่งลบ) */
let clReady=null;   // promise ของ clInit() รอบล่าสุด (goMachines รอตัวนี้)
let clType="daily", clItems=[], clFormNos=[], clFormMonths={}, clFormSubs={}, clEdited=false, clGen=false, clCustom=false, clHasForm=false, clLast=null;
/* รอบเดือนของข้อ PM ตั้งเองได้ (16 ต.ค. 2026) — หน้างาน: "Filter ใน MILLING มัน 1 เดือน อยากปรับเป็นทุก 3 เดือน ... ทำให้ผมสามารถไปตั้งเองได้ไหม"
 * ส่ง it.months = [เดือนที่ต้องทำ] ไปกับรายการ (server cleanPmItems → pmEditMonths) — ใช้กลไกเดียวกับเดือนที่ฟอร์มถมสีไว้:
 * เดือนอื่นใบ PM ขึ้น "ไม่ถึงรอบ" ไม่ทวง ไม่นับ % ไม่ใส่ "-" ตอน Approve · Excel ช่องเดือนนั้นว่าง
 * ไม่มี it.months = ตามฟอร์ม (clFormMonths) / ทุกเดือน · it._cyc = โหมดที่เลือกค้างไว้ (ไม่ส่งผลที่ server) */
const CL_CYCLES=[["monthly","รายเดือน"],["weekly","รายสัปดาห์"],["m2","ทุก 2 เดือน"],["m3","ทุก 3 เดือน"],["m6","ทุก 6 เดือน"],["m12","ปีละครั้ง"],["custom","เลือกเดือนเอง"]];
const CL_CYC_N={m2:6,m3:4,m6:2,m12:1};
const CL_ALL_MO=[1,2,3,4,5,6,7,8,9,10,11,12];
function clMonthsOf(it){
  if(Array.isArray(it.months)&&it.months.length)return it.months.map(Number);
  const f=clFormMonths[String(it.no)];
  return f&&f.length?f.map(Number):CL_ALL_MO.slice();
}
function clCycleOf(it){
  if(it.freq==="weekly")return "weekly";
  if(it._cyc)return it._cyc;
  const m=clMonthsOf(it);
  return m.length>=12?"monthly":clEvenCycle(m);
}
// ตั้งโหมดใหม่ / เลื่อนเดือนเริ่ม — start = เดือนแรกของรอบ
function clSetCycle(it,cyc,start){
  it._cyc=cyc;
  if(cyc==="weekly"){ it.freq="weekly"; delete it.months; return; }
  it.freq="monthly";
  if(cyc==="monthly"){
    // ฟอร์มถมบางเดือนไว้ = ต้องส่ง 12 เดือนไปทับ · ไม่มีฟอร์มถม = ไม่ต้องมี months
    if((clFormMonths[String(it.no)]||[]).length)it.months=CL_ALL_MO.slice(); else delete it.months;
    return;
  }
  const cur=clMonthsOf(it);
  if(cyc==="custom"){ it.months=cur; return; }
  it.months=clCycMonths(cyc,start||(cur.length<12?cur[0]:1));
}
/* ข้อย่อยของ PM (มาจากฟอร์ม — clFormSubs) ตั้งรอบแยกได้: it.subMonths = { ลำดับ: [เดือน] } · ไม่มี = ตามข้อหลัก
 * MILLING ข้อ 2 "เปลี่ยนไส้กรอง Vacuum" ทุก 3 เดือน ทั้งที่ทำความสะอาด (งานหลัก) ยังรายเดือน */
const CL_SUB_CYCLES=[["inherit","ตามข้อหลัก"],["every","ทุกเดือน"],["m2","ทุก 2 เดือน"],["m3","ทุก 3 เดือน"],["m6","ทุก 6 เดือน"],["m12","ปีละครั้ง"],["custom","เลือกเดือนเอง"]];
function clEvenCycle(m){
  const step=12/m.length;
  const even=Number.isInteger(step)&&m.every((x,k)=>k===0||x-m[k-1]===step);
  return (even&&Object.keys(CL_CYC_N).find((k)=>CL_CYC_N[k]===m.length))||"custom";
}
const clCycMonths=(cyc,s)=>{ const n=CL_CYC_N[cyc], step=12/n; return Array.from({length:n},(_,k)=>((s-1+k*step)%12)+1).sort((a,b)=>a-b); };
function clSubMonthsOf(it,si){ const m=it.subMonths&&it.subMonths[si]; return Array.isArray(m)&&m.length?m.map(Number):clMonthsOf(it); }
function clSubCycleOf(it,si){
  if(it._subCyc&&it._subCyc[si])return it._subCyc[si];
  const m=it.subMonths&&it.subMonths[si];
  if(!Array.isArray(m)||!m.length)return "inherit";
  return m.length>=12?"every":clEvenCycle(m.map(Number));
}
function clSetSubCycle(it,si,cyc,start){
  it._subCyc=it._subCyc||{}; it._subCyc[si]=cyc;
  it.subMonths=it.subMonths||{};
  if(cyc==="inherit"){ delete it.subMonths[si]; delete it._subCyc[si]; return; }
  if(cyc==="every"){ it.subMonths[si]=CL_ALL_MO.slice(); return; }
  const cur=clSubMonthsOf(it,si);
  if(cyc==="custom"){ it.subMonths[si]=cur; return; }
  it.subMonths[si]=clCycMonths(cyc,start||(cur.length<12?cur[0]:1));
}
function clChipsHtml(m,i,si,cyc){
  const chips=PM_MONTHS.map((lb,k)=>`<button type="button" class="cl-mo${m.includes(k+1)?" on":""}" data-i="${i}"${si==null?"":` data-si="${si}"`} data-m="${k+1}">${lb}</button>`).join("");
  return `<div class="cl-mo-row">${chips}</div>
      <div class="cl-mo-hint">${cyc==="custom"?"แตะเดือนเพื่อเลือก/เอาออก":"แตะเดือนที่จะเริ่มรอบ"} · ทำ <b>${m.map((x)=>PM_MONTHS[x-1]).join(", ")}</b> · เดือนอื่นไม่ต้องเช็ค (ไม่ทวง · ช่องใน Excel เว้นว่าง)</div>`;
}
function clSubsHtml(it,i){
  const labels=clFormSubs[String(it.no)]||[];
  if(!labels.length)return "";
  return `<div class="cl-pmsubs">${labels.map((lb,si)=>{
    const cyc=clSubCycleOf(it,si);
    const sel=`<select class="cl-in cl-subfreq" data-i="${i}" data-si="${si}">${CL_SUB_CYCLES.map(([v,l])=>`<option value="${v}"${v===cyc?" selected":""}>${l}</option>`).join("")}</select>`;
    const more=(cyc==="inherit"||cyc==="every")?"":`<div class="cl-months">${clChipsHtml(clSubMonthsOf(it,si),i,si,cyc)}</div>`;
    return `<div class="cl-pmsub"><div class="cl-pmsub-top"><span class="cl-subno">ข้อย่อย</span><span class="cl-pmsub-name">${escapeHtml(lb)}</span>${sel}</div>${more}</div>`;
  }).join("")}</div>`;
}
function clCycleHtml(it,i){
  const cyc=clCycleOf(it);
  const sel=`<select class="cl-in cl-freq" data-i="${i}">${CL_CYCLES.map(([v,l])=>`<option value="${v}"${v===cyc?" selected":""}>${l}</option>`).join("")}</select>`;
  if(cyc==="weekly"||cyc==="monthly")return {sel,more:""};
  const m=clMonthsOf(it);
  const f=clFormMonths[String(it.no)]||[];
  const formNote=f.length&&f.join()!==m.join()
    ?`<div class="cl-mo-warn">⚠ ฟอร์มโรงงานเปิดช่องไว้เฉพาะ ${f.map((x)=>PM_MONTHS[x-1]).join(", ")} — เดือนที่ฟอร์มถมสีไว้ Excel ลงให้ไม่ได้</div>`:"";
  return {sel,more:`<div class="cl-months">${clChipsHtml(m,i,null,cyc)}${formNote}</div>`};
}
async function clInit(){
  const sel=$("clMachine"); if(!sel)return;
  if($("clTypeDaily"))$("clTypeDaily").onclick=()=>clSwitch("daily");
  if($("clTypePm"))$("clTypePm").onclick=()=>clSwitch("pm");
  if($("clTypeProbe"))$("clTypeProbe").onclick=()=>clSwitch("probe");
  if($("clAdd"))$("clAdd").onclick=clAddRow;
  if($("clSave"))$("clSave").onclick=clSave;
  if($("clReset"))$("clReset").onclick=clReset;
  if($("clNewBtn"))$("clNewBtn").onclick=clNewOpen;
  if($("clOrderBtn"))$("clOrderBtn").onclick=clOrderOpen;
  if($("clRemove"))$("clRemove").onclick=clRemoveMachine;
  if($("clHiddenBtn"))$("clHiddenBtn").onclick=clHiddenOpen;
  sel.onchange=clLoad;
  await clSwitch("daily");
}
async function clSwitch(t,pick){
  clType=t;
  $("clTypeDaily").classList.toggle("active",t==="daily");
  $("clTypePm").classList.toggle("active",t==="pm");
  if($("clTypeProbe"))$("clTypeProbe").classList.toggle("active",t==="probe");
  // ใบ Probe PIN มีปุ่มบันทึก/คืนค่าของตัวเองในกล่อง — ซ่อนปุ่มของรายการ Daily/PM
  ["clAdd","clSave","clReset"].forEach((id)=>{ if($(id))$(id).style.display=t==="probe"?"none":""; });
  const sel=$("clMachine");
  if(t==="pm"){
    await ensurePmData(0);
    const codes=Object.keys(PM_CHECKLISTS||{});
    sel.innerHTML=zPmMachines(codes).map((m)=>`<option value="${m.code}">${escapeHtml(m.name)}</option>`).join("")
      +clPmCandidates().map((m)=>`<option value="${m.code}">${escapeHtml(m.name)} — ยังไม่มีใบ PM</option>`).join("");
  }else{
    sel.innerHTML=machineOptGroups();   // เฉพาะเครื่องในพื้นที่นี้
  }
  if(pick&&[...sel.options].some((o)=>o.value===pick))sel.value=pick;
  await clLoad();
}
async function clLoad(){
  const box=$("clEditor"); if(!box)return;
  box.innerHTML=`<div class="rec-empty" style="padding:18px">กำลังโหลด…</div>`;
  const mc=$("clMachine").value;
  if(!mc){ box.innerHTML=`<div class="rec-empty" style="padding:18px">ยังไม่มีเครื่องในพื้นที่นี้ — กด "➕ สร้างเครื่องใหม่"</div>`; clItems=[]; clSyncBtns(); return; }
  if(clType==="pm"&&clPmCandidates().some((m)=>m.code===mc)){ clPmEnableBox(mc); return; }
  if(clType==="probe"){ await probeEdLoad(mc); clSyncBtns(); return; }
  try{
    const r=await api(`/api/checklist-edit/${clType}/${mc}`);
    clItems=r.items||[]; clFormNos=r.formNos||[]; clFormMonths=r.formMonths||{}; clFormSubs=r.formSubs||{}; clEdited=!!r.edited;
    clGen=!!r.genForm; clCustom=!!r.custom; clHasForm=!!r.hasForm; clLast=r.lastBy?{by:r.lastBy,at:r.lastAt}:null;
  }catch{ clItems=[]; clEdited=false; clGen=false; clCustom=false; clHasForm=false; clLast=null; }
  clRender();
}
/* เครื่องที่สร้างจากหน้าเว็บโดยไม่ได้ติ๊ก "มีใบ PM ด้วย" — เดิมเปิด PM ทีหลังไม่ได้เลย (30 ก.ย. 2026 "ทำทั้ง PM DAILY")
 * เฉพาะเครื่องจากเว็บ: เครื่องในโค้ดผูกกับเล่ม PM ของโรงงาน (PM_XLS_MAP) เปิดเองแบบนี้ไม่ได้ */
function clPmCandidates(){
  const has=PM_CHECKLISTS||{};
  return zMachines().filter((m)=>m.custom&&!(m.code in has));
}
function clPmEnableBox(mc){
  clItems=[]; clEdited=false; clGen=true; clCustom=true; clHasForm=false; clLast=null;
  const m=MACHINES.find((x)=>x.code===mc)||{code:mc,name:mc};
  const src=zPmMachines(Object.keys(PM_CHECKLISTS||{})).filter((x)=>(PM_CHECKLISTS[x.code]||[]).length);
  const mz=(ZONES.find((z)=>z.code===zoneOfMachine(mc))||{}).mirror;
  const more=mz?PM_MACHINES.filter((x)=>x.zone===mz&&!x.hidden&&(PM_CHECKLISTS[x.code]||[]).length):[];
  const opt=(l)=>l.map((x)=>`<option value="${x.code}">${escapeHtml(x.name)} (${x.code})</option>`).join("");
  $("clEditor").innerHTML=`<div class="cl-pm-on">
      <div class="cl-new-t">🔧 ${escapeHtml(m.name)} ยังไม่มีใบ PM</div>
      <label class="bulk-row"><span>เริ่มจากรายการ PM ของเครื่อง</span><select id="clPmCopy" class="cl-in">
        <option value="">— ไม่ก๊อป เริ่มจากว่าง —</option>${opt(src)}${more.length?`<optgroup label="ไลน์ต้นแบบ">${opt(more)}</optgroup>`:""}</select></label>
      <div class="mail-btns"><button type="button" id="clPmOn" class="mini-btn mini-ok">➕ เปิดใบ PM ให้เครื่องนี้</button><span id="clPmMsg" class="mail-msg"></span></div>
      <p class="mail-hint">เปิดแล้วเครื่องนี้ขึ้นในหน้า PM ทันที · Excel = ใบที่ระบบสร้างจากรายการ</p>
    </div>`;
  clSyncBtns();
  $("clPmOn").onclick=async()=>{
    const btn=$("clPmOn"), msg=$("clPmMsg");
    btn.disabled=true; msg.textContent="กำลังเปิด…"; msg.style.color="";
    try{
      const r=await api(`/api/machines/${encodeURIComponent(mc)}/pm-enable`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({copyFrom:$("clPmCopy").value})});
      if(!r||!r.ok){ msg.textContent=(r&&r.error)||"ไม่สำเร็จ"; msg.style.color="#dc2626"; return; }
      await clReloadMachines();
      await clSwitch("pm",mc);
      $("clMsg").textContent="✓ เปิดใบ PM แล้ว — เพิ่มข้อแล้วกด 💾 บันทึก"; $("clMsg").style.color="#16a34a";
    }catch(e){ msg.textContent=e.message; msg.style.color="#dc2626"; }
    finally{ btn.disabled=false; }
  };
}
/* ===== แก้ใบ Probe PIN (F-EN-004) — 24 พ.ย. 2026 หน้างาน: "ทำให้แก้ฟอร์ม Probe PIN ได้ด้วยได้ไหม" =====
 * แก้ข้อความ/เกณฑ์/วิธีตรวจ + ปิดข้อ · เปิด/ปิดใบของเครื่อง + เลือกฟอร์มยี่ห้อ · ผู้ดูแลระบบเปลี่ยนไฟล์ฟอร์ม Excel ได้
 * เพิ่มข้อไม่ได้ (ใบจริงแถวตายตัว) · แก้ค่าที่บันทึกแล้ว = เปิดใบ Daily เดิมแล้วกดแก้ (ข้อ P อยู่ในใบเดียวกัน) · server /api/probe-edit (server.js) */
let PE=null;
async function probeEdLoad(mc){
  const box=$("clEditor");
  try{ PE=await api(`/api/probe-edit/${encodeURIComponent(mc)}`); }
  catch(e){ box.innerHTML=`<div class="rec-empty" style="padding:18px">${escapeHtml(e.message)}</div>`; return; }
  if(!PE||PE.error){ box.innerHTML=`<div class="rec-empty" style="padding:18px">${escapeHtml((PE&&PE.error)||"โหลดไม่สำเร็จ")}</div>`; return; }
  probeEdDraw();
}
function probeEdDraw(){
  const r=PE, box=$("clEditor"), ro=!r.canEdit?" disabled":"", ov=r.ov||{};
  const val=(no,k,def)=>ov[no]&&typeof ov[no][k]==="string"?ov[no][k]:(def||"");
  const on=(no)=>!(ov[no]&&ov[no].off);
  /* ถ่ายรูป / ติ๊ก รายข้อ (25 พ.ย. 2026 หน้างาน: "ทำให้หัวข้อสามารถเลือกว่าจะให้ถ่ายรูป หรือติ๊ก") — ข้อกรอกค่า (จำนวนครั้ง) บังคับรูปอยู่แล้ว · ข้อลอกค่า (Counter) ไม่มีให้เลือก */
  const shotOn=(no)=>!!(ov[no]&&ov[no].shot);
  const modeSel=(it)=>it.linkTo?"":/\d[\d,.]*\s*[-–]\s*\d/.test(it.spec||"")&&/จำนวน/.test(it.item||"")?`<span class="pe-mode pe-mode-fix">📷 กรอกค่า + รูป (บังคับ)</span>`
    :`<select class="cl-in pe-mode"${ro} title="ข้อนี้ให้ช่างทำอะไร"><option value="">☑️ ติ๊ก / กรอก</option><option value="shot"${shotOn(it.no)?" selected":""}>📷 ถ่ายรูปด้วย (บังคับ)</option></select>`;
  const keyOpt=r.keys.map((k)=>`<option value="${k.key}"${k.key===r.key?" selected":""}${k.file?"":" disabled"}>${escapeHtml(k.brand)} — เกณฑ์ ${escapeHtml(k.range)}${k.key===r.defaultKey?" (ตั้งต้นของเครื่องนี้)":""}${k.file?"":" (ยังไม่มีไฟล์)"}</option>`).join("");
  const row=(it)=>`<div class="pe-row${on(it.no)?"":" pe-off"}" data-no="${escapeHtml(it.no)}">
      <span class="pe-no">${escapeHtml(it.no)}</span>
      <div class="pe-fields">
        <input type="text" class="cl-in pe-item" maxlength="200" value="${escapeHtml(val(it.no,"item",it.item))}" placeholder="ชื่อข้อ"${ro} />
        <div class="pe-two"><input type="text" class="cl-in pe-spec" maxlength="200" value="${escapeHtml(val(it.no,"spec",it.spec))}" placeholder="เกณฑ์ (ไม่มีก็ได้)"${ro} />
          <input type="text" class="cl-in pe-method" maxlength="200" value="${escapeHtml(val(it.no,"method",it.method))}" placeholder="วิธีตรวจ"${ro} /></div>
        ${modeSel(it)}
        ${(it.subs||[]).map((s)=>`<label class="pe-sub${on(s.no)?"":" pe-off"}" data-no="${escapeHtml(s.no)}"><input type="checkbox" class="pe-on"${on(s.no)?" checked":""}${ro} /><span class="pe-no">${escapeHtml(s.no)}</span>
          <input type="text" class="cl-in pe-label" maxlength="200" value="${escapeHtml(val(s.no,"label",s.label))}"${ro} /></label>`).join("")}
        ${it.linkTo?`<small class="pe-note">ค่าข้อนี้ลอกจากข้อ ${escapeHtml(it.linkTo)} ให้เอง (กรอกรอบเดียว)</small>`:""}
      </div>
      <label class="pe-use"><input type="checkbox" class="pe-on"${on(it.no)?" checked":""}${ro} /> ใช้</label>
    </div>`;
  box.innerHTML=`<div class="pe-box">
    <p class="pe-hint">ใบตรวจเช็ค PROBE PIN ประจำวัน (F-EN-004) — ข้อ P ต่อท้ายใบ Daily ของเครื่องนี้ · แก้ชื่อข้อ/เกณฑ์ได้ ปิดข้อที่ไม่ใช้ได้ · <b>เพิ่มข้อใหม่ไม่ได้</b> (ใบจริงมีแถวตายตัว)<br>
      แก้ค่าที่ช่างบันทึกไปแล้ว = เปิดใบ Daily วันนั้นแล้วกดแก้ (ข้อ P อยู่ในใบเดียวกัน)</p>
    ${r.by?`<div class="pe-last">แก้ล่าสุดโดย ${escapeHtml(r.by)}${r.at?" · "+escapeHtml(new Date(r.at).toLocaleString("th-TH",{dateStyle:"short",timeStyle:"short"})):""}</div>`:""}
    <label class="pe-toggle"><input type="checkbox" id="peOn"${r.on?" checked":""}${ro} /> <b>มีใบ Probe PIN สำหรับเครื่องนี้</b>${r.defaultKey?"":` <small>(ระบบไม่ได้ใส่ให้เครื่องนี้เอง — เปิดแล้วเลือกฟอร์มด้านล่าง)</small>`}</label>
    <label class="bulk-row"><span>ใช้ฟอร์ม</span><select id="peKey" class="cl-in"${ro}>${keyOpt}</select></label>
    <div id="peItems" class="pe-items${r.on?"":" pe-dim"}">${r.items.map(row).join("")}</div>
    ${r.canEdit&&(r.same.length||r.every)?`<div class="pe-scope"><b>บันทึกให้</b>
      <label><input type="radio" name="peScope" value="one" checked /> เครื่องนี้เครื่องเดียว</label>
      ${r.same.length?`<label><input type="radio" name="peScope" value="zone" /> ทุกเครื่องที่ใช้ใบเดียวกันในพื้นที่นี้ (${r.same.length+1} เครื่อง)</label>`:""}
      ${r.every?`<label><input type="radio" name="peScope" value="every" /> <span><b>ทุกใบ Probe PIN</b> ทุกพื้นที่ที่แก้ได้ (${r.every+1} เครื่อง)<br><small>ใช้ข้อ เกณฑ์ และถ่ายรูป/ติ๊ก ชุดเดียวกันทุกเครื่อง · ฟอร์มยี่ห้อของแต่ละเครื่องคงเดิม</small></span></label>`:""}
    </div>`:""}
    ${r.canEdit?`<div class="mail-btns"><button type="button" id="peSave" class="mini-btn mini-ok">💾 บันทึกใบ Probe PIN</button>
      ${r.edited?`<button type="button" id="peReset" class="mini-btn">↺ คืนค่าเดิม</button>`:""}<span id="peMsg" class="mail-msg"></span></div>`
      :`<div class="pe-hint">ดูได้อย่างเดียว — แก้ได้เฉพาะหัวหน้า / Supervisor / ผู้ดูแลระบบของพื้นที่นี้</div>`}
    ${r.admin?`<div class="pe-file"><b>📄 เปลี่ยนไฟล์ฟอร์ม Excel (ผู้ดูแลระบบ)</b>
      <span class="pe-hint">ไฟล์ .xlsx ของใบ F-EN-004 ฟอร์ม <b id="peFileKey">${escapeHtml((r.keys.find((k)=>k.key===r.key)||{}).brand||r.key)}</b> — ใช้กับทุกเครื่องที่ใช้ฟอร์มนี้ · ไฟล์เดิมเก็บสำรองไว้ให้</span>
      <input type="file" id="peFile" accept=".xlsx" /><button type="button" id="peUpload" class="mini-btn">⬆️ อัปโหลดฟอร์มใหม่</button><span id="peFileMsg" class="mail-msg"></span></div>`:""}
  </div>`;
  box.querySelectorAll(".pe-on").forEach((cb)=>{ cb.onchange=()=>cb.closest("[data-no]").classList.toggle("pe-off",!cb.checked); });
  if($("peOn"))$("peOn").onchange=()=>$("peItems").classList.toggle("pe-dim",!$("peOn").checked);
  if($("peKey"))$("peKey").onchange=()=>{ if($("peFileKey"))$("peFileKey").textContent=(r.keys.find((k)=>k.key===$("peKey").value)||{}).brand||$("peKey").value; };
  if($("peSave"))$("peSave").onclick=()=>probeEdSave(false);
  if($("peReset"))$("peReset").onclick=()=>probeEdSave(true);
  if($("peUpload"))$("peUpload").onclick=probeEdUpload;
}
function probeEdCollect(){
  const items={}, def={};
  PE.items.forEach((it)=>{ def[it.no]={item:it.item||"",spec:it.spec||"",method:it.method||""}; (it.subs||[]).forEach((s)=>{ def[s.no]={label:s.label||""}; }); });
  $("clEditor").querySelectorAll("[data-no]").forEach((el)=>{
    const no=el.dataset.no, x={}, d=def[no]||{};
    const cb=el.querySelector(":scope > .pe-use .pe-on")||el.querySelector(":scope > .pe-on");
    if(cb&&!cb.checked)x.off=true;
    const md=el.querySelector(":scope > .pe-fields > select.pe-mode");
    if(md&&md.value==="shot")x.shot=true;
    [["item",".pe-item"],["spec",".pe-spec"],["method",".pe-method"],["label",".pe-label"]].forEach(([k,sel])=>{
      const inp=el.querySelector(":scope > "+sel)||el.querySelector(":scope > .pe-fields > "+sel)||el.querySelector(":scope > .pe-fields > .pe-two > "+sel);
      if(inp&&inp.value.trim()!==(d[k]||"").trim())x[k]=inp.value.trim();
    });
    if(Object.keys(x).length)items[no]=x;
  });
  return items;
}
async function probeEdSave(reset){
  const mc=$("clMachine").value, msg=$("peMsg");
  if(reset&&!await niceConfirm({icon:"↺",title:"คืนใบ Probe PIN เป็นค่าเดิม?",message:"ข้อ/เกณฑ์ที่แก้ไว้จะกลับเป็นของตั้งต้น (ค่าที่ช่างบันทึกไว้ไม่หาย)",okText:"คืนค่าเดิม",cancelText:"ไม่"}))return;
  const sc=(document.querySelector('input[name="peScope"]:checked')||{}).value||"one";
  if(sc==="every"&&!reset&&!await niceConfirm({icon:"🔩",title:`ใช้กับทุกใบ Probe PIN (${(PE.every||0)+1} เครื่อง)?`,message:"ข้อ/เกณฑ์/ถ่ายรูป-ติ๊ก ของทุกเครื่องจะเป็นชุดนี้ · ฟอร์มยี่ห้อและการเปิด/ปิดใบของแต่ละเครื่องคงเดิม · ค่าที่ช่างบันทึกไว้ไม่หาย",okText:"ใช้กับทุกใบ",cancelText:"ไม่"}))return;
  const body=reset?{reset:1,all:sc==="zone",scope:sc==="every"?"one":sc}:{off:!$("peOn").checked,key:$("peKey").value,items:probeEdCollect(),all:sc==="zone",scope:sc};
  const btn=$(reset?"peReset":"peSave"), old=btn.textContent;
  btn.disabled=true; btn.textContent="กำลังบันทึก…";
  try{
    const r=await api(`/api/probe-edit/${encodeURIComponent(mc)}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    if(!r||r.error||r.ok===false){ msg.textContent=(r&&r.error)||"บันทึกไม่สำเร็จ"; msg.style.color="var(--bad,#dc2626)"; return; }
    PE=r; await clReloadData(); probeEdDraw();
    $("peMsg").textContent=`✓ บันทึกแล้ว${r.n>1?` (${r.n} เครื่อง)`:""} — มีผลกับการเช็คครั้งต่อไป`; $("peMsg").style.color="var(--ok,#16a34a)";
  }catch(e){ msg.textContent=e.message; msg.style.color="var(--bad,#dc2626)"; }
  finally{ if(document.body.contains(btn)){ btn.disabled=false; btn.textContent=old; } }
}
async function probeEdUpload(){
  const f=$("peFile").files[0], msg=$("peFileMsg"), key=$("peKey").value;
  if(!f){ msg.textContent="เลือกไฟล์ .xlsx ก่อน"; return; }
  if(!/\.xlsx$/i.test(f.name)){ msg.textContent="ต้องเป็นไฟล์ .xlsx (ถ้าเป็น .xls ให้ Save As เป็น .xlsx ก่อน)"; return; }
  const brand=(PE.keys.find((k)=>k.key===key)||{}).brand||key;
  if(!await niceConfirm({icon:"📄",title:`เปลี่ยนไฟล์ฟอร์ม ${brand}?`,message:`ใช้กับทุกเครื่องที่ใช้ฟอร์ม ${brand} ตอน Export ครั้งต่อไป · ไฟล์เดิมเก็บสำรองไว้ให้`,okText:"เปลี่ยนไฟล์",cancelText:"ไม่"}))return;
  const data=await new Promise((ok,no)=>{ const rd=new FileReader(); rd.onload=()=>ok(String(rd.result).split(",")[1]||""); rd.onerror=()=>no(new Error("อ่านไฟล์ไม่ได้")); rd.readAsDataURL(f); });
  const btn=$("peUpload"); btn.disabled=true; msg.textContent="กำลังอัปโหลด…";
  try{
    const r=await api(`/api/probe-form/${encodeURIComponent(key)}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({data})});
    msg.textContent=r&&r.ok?`✓ เปลี่ยนแล้ว — ไฟล์เดิมเก็บไว้เป็น ${r.prev}`:((r&&r.error)||"อัปโหลดไม่สำเร็จ");
    msg.style.color=r&&r.ok?"var(--ok,#16a34a)":"var(--bad,#dc2626)";
  }catch(e){ msg.textContent=e.message; }
  finally{ btn.disabled=false; }
}
function clSyncBtns(){
  // คืนค่าเดิมใช้ไม่ได้กับใบที่ระบบสร้าง (เลขข้อในใบเก่าถูกเรียงใหม่แล้ว) และเครื่องที่สร้างจากเว็บ
  if($("clReset"))$("clReset").hidden=clGen||clCustom||!clEdited;
  // ลบได้ทุกเครื่อง (8 ต.ค. 2026 "machine มันมีแต่เพิ่ม ไม่มีลบ") — เครื่องในโค้ด = ซ่อน (เลิกใช้) ข้อมูลเก่าอยู่ครบ เลิกซ่อนได้
  if($("clRemove"))$("clRemove").hidden=!$("clMachine").value;
}
function clRender(){
  const box=$("clEditor");
  const badge=clCustom?`<span class="cl-edited cl-custom">สร้างจากหน้าเว็บ</span>`:(clEdited?`<span class="cl-edited">แก้ไขไว้แล้ว (ไม่ใช่ค่าตั้งต้น)</span>`:"");
  const last=clLast?`<span class="cl-last">แก้ล่าสุด ${escapeHtml(clLast.by||"")} · ${escapeHtml(new Date(clLast.at).toLocaleString("th-TH",{dateStyle:"medium",timeStyle:"short"}))}</span>`:"";
  // Excel ใช้ใบที่ระบบสร้าง — เครื่องที่สร้างจากเว็บบังคับ · เครื่องที่มีฟอร์มโรงงานเลือกเอง
  const gen=clCustom
    ? `<div class="cl-gen on">📄 Excel = <b>ใบที่ระบบสร้างจากรายการนี้</b> — ลบ/เพิ่ม/ย้ายข้อแล้ว เลขข้อเรียงใหม่ และใบที่ Export ขยับตามทันที</div>`
    : `<label class="cl-gen${clGen?" on":""}"><input type="checkbox" id="clGenChk"${clGen?" checked":""} />
        <span>📄 Excel ใช้<b>ใบที่ระบบสร้างจากรายการนี้</b> แทนฟอร์มของโรงงาน${clHasForm?"":" (เครื่องนี้ไม่มีฟอร์มโรงงานอยู่แล้ว)"}<br>
        <small>ติ๊กแล้ว: บันทึกแล้วเลขข้อเรียงใหม่ 1, 2, 3… ใบที่บันทึกไว้แล้วย้ายเลขตาม · ใบที่ Export ขยับตามรายการ${clHasForm?" · <b>หน้าตาไม่ใช่ฟอร์มเดิมของโรงงาน</b>":""}<br>
        ไม่ติ๊ก: ใช้ฟอร์มโรงงานเหมือนเดิม — ข้อที่เพิ่ม/ลบ <b>ไม่ขยับในฟอร์ม</b> (ฟอร์มผูกแถวกับเลขข้อ)</small></span></label>`;
  const head=`<div class="cl-head">${clItems.length} ข้อ ${badge} ${last}</div>${gen}`;
  const rows=clItems.map((it,i)=>{
    const noForm=clType==="pm"&&!clGen&&clFormNos.length&&!clFormNos.includes(String(it.no));
    /* ข้อย่อย (2.1, 2.2 …) — เพิ่ม/ลบได้จากหน้านี้ (28 ก.ย. 2026) · ข้อย่อยที่เพิ่งเพิ่มติด _new:1 ให้ server รู้ว่าไม่ใช่ตัวเดิม
     * ⚠ แต่ละข้อย่อยต้องส่ง "เลขเดิมของมันเอง" กลับไป — ลบตัวกลางแล้ว server จับคู่ค่าเก่าด้วยเลขนี้ ไม่ใช่ด้วยลำดับ */
    const subs=(it.subs||[]).map((s,j)=>`<div class="cl-sub">
        <span class="cl-subno">${s._new?"ใหม่":escapeHtml(String(s.no))}</span>
        <input type="text" class="cl-in cl-sublabel" data-i="${i}" data-j="${j}" value="${escapeHtml(s.label||"")}" placeholder="ชื่อจุดตรวจย่อย" />
        <button type="button" class="cl-subdel" data-i="${i}" data-j="${j}" title="ลบข้อย่อยนี้">✕</button>
      </div>`).join("");
    return `<div class="cl-row${it._new?" cl-new":""}" data-i="${i}">
      <div class="cl-row-top">
        <span class="cl-no">${it._new?"ข้อใหม่":"ข้อ "+escapeHtml(String(it.no))}</span>
        ${noForm?`<span class="cl-noform" title="ฟอร์ม PM ไม่มีแถวรองรับข้อนี้ เวลา Export จะไม่ถูกกรอกลงฟอร์ม">⚠ ไม่มีในฟอร์ม</span>`:""}
        <label class="cl-shot${it.shot?" on":""}" title="ติ๊กแล้ว: ข้อนี้ทำแล้ว (O / X / กรอกค่า) ต้องแนบรูปก่อนบันทึก · ใส่ - ไม่ต้องถ่าย"><input type="checkbox" class="cl-shotchk" data-i="${i}"${it.shot?" checked":""} /> 📷 บังคับรูป</label>
        <span class="cl-mv">
          <button type="button" class="cl-up" data-i="${i}" title="เลื่อนขึ้น"${i===0?" disabled":""}>▲</button>
          <button type="button" class="cl-down" data-i="${i}" title="เลื่อนลง"${i===clItems.length-1?" disabled":""}>▼</button>
        </span>
        <button type="button" class="cl-del" data-i="${i}">ลบข้อนี้</button>
      </div>
      <input type="text" class="cl-in cl-name" data-i="${i}" value="${escapeHtml(clType==="pm"?(it.name||""):(it.item||""))}" placeholder="ชื่อรายการตรวจ" />
      ${clType==="pm"
        ? (()=>{ const c=clCycleHtml(it,i); return `<div class="cl-line">
             <input type="text" class="cl-in cl-method" data-i="${i}" value="${escapeHtml(it.method||"")}" placeholder="วิธีการ" />
             ${c.sel}
           </div>${c.more}${clSubsHtml(it,i)}`; })()
        : `<div class="cl-line">
             <input type="text" class="cl-in cl-spec" data-i="${i}" value="${escapeHtml(it.spec||"")}" placeholder="Spec (ถ้ามี เช่น 0.4-0.6 Mpa)" />
             <input type="text" class="cl-in cl-method" data-i="${i}" value="${escapeHtml(it.method||"")}" placeholder="วิธี" />
           </div>${subs?`<div class="cl-subs">${subs}</div>`:""}
           <button type="button" class="cl-subadd" data-i="${i}">+ ข้อย่อย</button>`}
    </div>`;
  }).join("");
  const warn=clType==="pm"&&!clGen&&clFormNos.length
    ?`<p class="mail-hint">⚠ ใช้ฟอร์มโรงงานอยู่ — ข้อที่เพิ่มใหม่ติ๊กในระบบได้ แต่<b>จะไม่ถูกกรอกลงฟอร์ม Excel</b> (ติ๊ก "ใบที่ระบบสร้าง" ด้านบนถ้าอยากให้ Excel ตามรายการนี้)</p>`:"";
  box.innerHTML=head+(rows||`<div class="rec-empty" style="padding:14px">ยังไม่มีข้อ — กด "+ เพิ่มข้อ"</div>`)+warn;
  const gc=$("clGenChk");
  if(gc)gc.onchange=async()=>{
    if(gc.checked&&clHasForm){
      const ok=await niceConfirm({icon:"📄",title:"ใช้ใบที่ระบบสร้างแทนฟอร์มโรงงาน?",
        message:"กดบันทึกแล้ว:\n• Excel ของเครื่องนี้จะเป็นใบที่ระบบสร้างจากรายการ (หน้าตาไม่ใช่ฟอร์มเดิม)\n• เลขข้อเรียงใหม่ 1, 2, 3… และใบที่บันทึกไว้แล้วย้ายเลขตาม\n• กลับไปใช้ฟอร์มโรงงานภายหลัง เลขข้ออาจไม่ตรงแถวฟอร์มแล้ว",
        okText:"ใช้ใบที่ระบบสร้าง",cancelText:"ไม่ใช้"});
      if(!ok){ gc.checked=false; return; }
    }
    gc.closest(".cl-gen").classList.toggle("on",gc.checked);
  };
  box.querySelectorAll(".cl-del").forEach((b)=>{
    b.onclick=async()=>{
      const i=+b.dataset.i;
      const ok=await niceConfirm({icon:"🗑️",title:"ลบข้อนี้?",
        message:`"${(clType==="pm"?clItems[i].name:clItems[i].item)||""}"\n\nค่าที่เคยบันทึกไว้ของข้อนี้ไม่หาย แต่จะไม่แสดงในตาราง/Excel อีก`,
        okText:"ลบ",cancelText:"ยกเลิก",danger:true});
      if(!ok)return;
      clCollect(); clItems.splice(i,1); clRender();
    };
  });
  const mv=(i,d)=>{ clCollect(); const j=i+d; if(j<0||j>=clItems.length)return; [clItems[i],clItems[j]]=[clItems[j],clItems[i]]; clRender(); };
  box.querySelectorAll(".cl-subadd").forEach((b)=>{
    b.onclick=()=>{
      clCollect();
      const it=clItems[+b.dataset.i]; it.subs=it.subs||[];
      // เลขชั่วคราว = ต่อจากตัวสุดท้าย (ไม่ชนตัวที่มีอยู่) · ใบที่ระบบสร้างจะถูกเรียงเลขใหม่ตอนบันทึก
      const last=it.subs.reduce((m,x)=>Math.max(m,+String(x.no).split(".").pop()||0),0);
      it.subs.push({no:`${it.no}.${last+1}`,label:"",_new:1});
      clRender();
      const inp=box.querySelector(`.cl-sublabel[data-i="${b.dataset.i}"][data-j="${it.subs.length-1}"]`);
      if(inp)inp.focus();
    };
  });
  box.querySelectorAll(".cl-subdel").forEach((b)=>{
    b.onclick=async()=>{
      clCollect();
      const it=clItems[+b.dataset.i], sj=+b.dataset.j, sub=(it.subs||[])[sj];
      if(sub&&!sub._new&&(sub.label||"").trim()){
        const ok=await niceConfirm({icon:"🗑️",title:"ลบข้อย่อยนี้?",
          message:`"${sub.label}"

ค่าที่เคยบันทึกไว้ของข้อย่อยนี้ไม่หาย แต่จะไม่แสดงในตาราง/Excel อีก`,
          okText:"ลบ",cancelText:"ยกเลิก",danger:true});
        if(!ok)return;
      }
      it.subs.splice(sj,1);
      if(!it.subs.length)delete it.subs;
      clRender();
    };
  });
  box.querySelectorAll(".cl-shotchk").forEach((el)=>{ el.onchange=()=>el.closest(".cl-shot").classList.toggle("on",el.checked); });
  // รอบเดือน PM — เปลี่ยนโหมด / แตะเดือน แล้ววาดใหม่ (clCollect ก่อน ของที่พิมพ์ค้างไม่หาย)
  box.querySelectorAll("select.cl-freq").forEach((el)=>{ el.onchange=()=>{ clCollect(); clSetCycle(clItems[+el.dataset.i],el.value); clRender(); }; });
  box.querySelectorAll("select.cl-subfreq").forEach((el)=>{ el.onchange=()=>{ clCollect(); clSetSubCycle(clItems[+el.dataset.i],+el.dataset.si,el.value); clRender(); }; });
  box.querySelectorAll(".cl-mo[data-si]").forEach((b)=>{
    b.onclick=()=>{
      clCollect();
      const it=clItems[+b.dataset.i], si=+b.dataset.si, mo=+b.dataset.m, cyc=clSubCycleOf(it,si);
      if(cyc==="custom"){
        const cur=clSubMonthsOf(it,si);
        const next=cur.includes(mo)?cur.filter((x)=>x!==mo):cur.concat(mo).sort((a,b)=>a-b);
        if(!next.length)return;
        it.subMonths=it.subMonths||{}; it.subMonths[si]=next;
      }else clSetSubCycle(it,si,cyc,mo);
      clRender();
    };
  });
  box.querySelectorAll(".cl-mo:not([data-si])").forEach((b)=>{
    b.onclick=()=>{
      clCollect();
      const it=clItems[+b.dataset.i], mo=+b.dataset.m, cyc=clCycleOf(it);
      if(cyc==="custom"){
        const cur=clMonthsOf(it);
        const next=cur.includes(mo)?cur.filter((x)=>x!==mo):cur.concat(mo).sort((a,b)=>a-b);
        if(!next.length)return;   // ต้องเหลืออย่างน้อย 1 เดือน (ไม่ทำเลย = ลบข้อ)
        it.months=next;
      }else clSetCycle(it,cyc,mo);
      clRender();
    };
  });
  box.querySelectorAll(".cl-up").forEach((b)=>{ b.onclick=()=>mv(+b.dataset.i,-1); });
  box.querySelectorAll(".cl-down").forEach((b)=>{ b.onclick=()=>mv(+b.dataset.i,1); });
  clSyncBtns();
}
// อ่านค่าที่พิมพ์ในช่องต่างๆ กลับเข้า clItems
function clCollect(){
  const box=$("clEditor");
  box.querySelectorAll(".cl-name").forEach((el)=>{ const i=+el.dataset.i; if(clType==="pm")clItems[i].name=el.value; else clItems[i].item=el.value; });
  box.querySelectorAll(".cl-method").forEach((el)=>{ clItems[+el.dataset.i].method=el.value; });
  box.querySelectorAll(".cl-spec").forEach((el)=>{ clItems[+el.dataset.i].spec=el.value; });
  box.querySelectorAll(".cl-freq").forEach((el)=>{ clItems[+el.dataset.i].freq=el.value==="weekly"?"weekly":"monthly"; });
  // 📷 บังคับรูป (16 ต.ค. 2026) — server เก็บเป็น shot:1 · ด่านจริงอยู่ forcedShotMissing / pmCheckMissing
  box.querySelectorAll(".cl-shotchk").forEach((el)=>{ const it=clItems[+el.dataset.i]; if(!it)return; if(el.checked)it.shot=1; else delete it.shot; });
  box.querySelectorAll(".cl-sublabel").forEach((el)=>{ const it=clItems[+el.dataset.i]; if(it&&it.subs&&it.subs[+el.dataset.j])it.subs[+el.dataset.j].label=el.value; });
  if($("clGenChk"))clGen=$("clGenChk").checked;
}
function clAddRow(){
  if(!$("clMachine").value)return;
  clCollect();
  const nums=clItems.map((x)=>+x.no).filter((n)=>!isNaN(n));
  const next=(nums.length?Math.max(...nums):0)+1;
  clItems.push(clType==="pm"?{no:next,name:"",method:"",freq:"monthly",_new:1}:{no:next,item:"",spec:"",method:"",_new:1});
  clRender();
  const last=$("clEditor").querySelector(".cl-row:last-of-type .cl-name");
  if(last){ last.focus(); last.scrollIntoView({block:"center"}); }
}
// ⚠ หน้ารายการ/PM โหลดรายการตรวจเช็คเก็บไว้ — บันทึก/สร้างเครื่องแล้วต้องโหลดใหม่ ไม่งั้นใบเช็คยังเป็นรายการเก่า
async function clReloadData(){
  if(clType==="pm"){ PM_CHECKLISTS={}; PM_MACHINES=[]; await ensurePmData(0); }
  try{ CHECKLISTS=await api("/api/checklists"); }catch(e){ loadFail("รายการตรวจเช็ค",e); }
}
async function clSave(){
  clCollect();
  const msg=$("clMsg");
  if(!$("clMachine").value)return;
  const empty=clItems.filter((x)=>!((clType==="pm"?x.name:x.item)||"").trim()).length;
  if(empty){ msg.textContent=`มี ${empty} ข้อที่ยังไม่ได้ใส่ชื่อ`; msg.style.color="#dc2626"; return; }
  if(!clItems.length){ msg.textContent="ต้องมีอย่างน้อย 1 ข้อ"; msg.style.color="#dc2626"; return; }
  const mc=$("clMachine").value, btn=$("clSave");
  btn.disabled=true; msg.textContent="กำลังบันทึก…"; msg.style.color="";
  try{
    const body={items:clItems};
    if(!clCustom)body.genForm=clGen;
    const r=await api(`/api/checklist-edit/${clType}/${mc}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    if(r&&r.ok){
      msg.textContent="✓ บันทึกแล้ว"+(r.moved?` · ย้ายเลขข้อในใบที่บันทึกไว้ ${r.moved} ใบ`:""); msg.style.color="#16a34a";
      await clReloadData();
      clLoad();
    }else{ msg.textContent=(r&&r.error)||"บันทึกไม่สำเร็จ"; msg.style.color="#dc2626"; }
  }catch(e){ msg.textContent=e.message; msg.style.color="#dc2626"; }
  finally{ btn.disabled=false; }
}
async function clReset(){
  const ok=await niceConfirm({icon:"↺",title:"คืนค่าเดิม",message:"กลับไปใช้รายการตั้งต้นที่มากับโปรแกรม (ทิ้งที่แก้ไว้ทั้งหมดของเครื่องนี้)",okText:"คืนค่าเดิม",cancelText:"ยกเลิก",danger:true});
  if(!ok)return;
  const mc=$("clMachine").value, msg=$("clMsg");
  try{
    const r=await api(`/api/checklist-edit/${clType}/${mc}/reset`,{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
    if(r&&r.ok){ msg.textContent="✓ คืนค่าเดิมแล้ว"; msg.style.color="#16a34a"; await clReloadData(); clLoad(); }
    else{ msg.textContent=(r&&r.error)||"ไม่สำเร็จ"; msg.style.color="#dc2626"; }
  }catch(e){ msg.textContent=e.message; msg.style.color="#dc2626"; }
}
/* ---------- สร้างเครื่องใหม่ ----------
 * ไลน์ = กลุ่มที่มีอยู่ของพื้นที่นี้ หรือพิมพ์ชื่อใหม่ · รหัสเว้นว่างได้ (server ตั้งให้) · ก๊อปรายการจากเครื่องอื่นได้ */
function clNewOpen(){
  const box=$("clNew"); if(!box)return;
  if(!box.hidden){ box.hidden=true; return; }
  // เฉพาะพื้นที่ที่บัญชีนี้แก้ได้ (server ก็กันด้วย canApproveZone) — admin/ทุกพื้นที่ เห็นหมด
  const mine=currentRole==="admin"||(user&&user.allZones);
  const zones=ZONES.filter((z)=>(!Array.isArray(z.systems)||z.systems.includes("daily"))&&(mine||myZones().includes(z.code)));
  const zSel=currentZone!=="ALL"?currentZone:((zones[0]||{}).code||"");
  const zoneOfCode=(zc)=>ZONES.find((z)=>z.code===zc)||{};
  // กลุ่มที่ประกาศไว้กับพื้นที่ (AUTOMATION 2 ยังไม่มีเครื่อง แต่มีชื่อไลน์รอไว้) + กลุ่มของเครื่องที่มีอยู่
  const groupsOf=(zc)=>[...new Set([...(zoneOfCode(zc).groups||[]),...MACHINES.filter((m)=>m.zone===zc).map((m)=>m.group)])];
  const optsOf=(zc)=>MACHINES.filter((m)=>m.zone===zc&&!m.hidden)
    .map((m)=>`<option value="${m.code}">${escapeHtml(m.name)} (${m.code})</option>`).join("");
  const drawGroups=(zc)=>{
    $("clNewGroupList").innerHTML=groupsOf(zc).map((g)=>`<option value="${escapeHtml(g)}">`).join("");
    /* ไลน์ที่ลอกแบบมาจากพื้นที่อื่น (`mirror` — AUTOMATION 2 ← AUTOMATION 1) ก๊อปรายการจากเครื่องของไลน์ต้นแบบได้
     * ไม่งั้นพื้นที่ใหม่ที่ยังว่างจะไม่มีอะไรให้ก๊อปเลย ทั้งที่ใบเหมือนไลน์ 1 ทุกอย่าง */
    const mz=zoneOfCode(zc).mirror, src=mz&&zoneOfCode(mz);
    $("clNewCopy").innerHTML=`<option value="">— ไม่ก๊อป เริ่มจากว่าง —</option>`
      +(src?`<optgroup label="${escapeHtml(zoneOfCode(zc).name||zc)}">${optsOf(zc)}</optgroup><optgroup label="${escapeHtml(src.name||mz)} (ไลน์ต้นแบบ)">${optsOf(mz)}</optgroup>`:optsOf(zc));
  };
  box.innerHTML=`<div class="cl-new-t">➕ สร้างเครื่องใหม่</div>
    <div class="cl-new-grid">
      <label>พื้นที่<select id="clNewZone" class="cl-in">${zones.map((z)=>`<option value="${z.code}"${z.code===zSel?" selected":""}>${escapeHtml(z.name)}</option>`).join("")}</select></label>
      <label>ไลน์ / กลุ่ม<input id="clNewGroup" class="cl-in" list="clNewGroupList" autocomplete="off" placeholder="เลือกที่มี หรือพิมพ์ชื่อใหม่" /><datalist id="clNewGroupList"></datalist></label>
      <label>ชื่อเครื่อง<input id="clNewName" class="cl-in" maxlength="60" autocomplete="off" placeholder="เช่น Screw Machine 3" /></label>
      <label>เริ่มจากรายการของเครื่อง<select id="clNewCopy" class="cl-in"></select></label>
      <label>ตำแหน่งในรายการ <small>(ย้ายทีหลังได้ที่ 🔀 เรียงลำดับเครื่อง)</small><select id="clNewAfter" class="cl-in"></select></label>
      <label class="cl-new-chk"><input type="checkbox" id="clNewPm" checked /> มีใบ PM ด้วย</label>
    </div>
    <div class="mail-btns"><button type="button" id="clNewGo" class="mini-btn mini-ok">สร้างเครื่อง</button>
      <button type="button" id="clNewCancel" class="mini-btn">ยกเลิก</button><span id="clNewMsg" class="mail-msg"></span></div>
    <p class="mail-hint">เครื่องใหม่ใช้ <b>ใบที่ระบบสร้างจากรายการ</b> เสมอ · ระบบ<b>สุ่มรหัสเครื่อง + ทำป้าย QR (ปกติ / 20×20 มม.)</b> ให้เอง ลงโฟลเดอร์ ALL_QR/machine/ได้รหัสเครื่อง + โทเคน QR ให้เอง (พิมพ์ป้ายได้ที่ /qr-print) · ใบ Daily มีเสมอlt;พื้นที่ได้รหัสเครื่อง + โทเคน QR ให้เอง (พิมพ์ป้ายได้ที่ /qr-print) · ใบ Daily มีเสมอgt;/ ภายในไม่กี่วินาที · ใบ Daily มีเสมอ</p>`;
  /* ตำแหน่ง (30 ก.ย. 2026 — เดิมเครื่องใหม่ไปท้ายสุดเสมอ) · เลือกได้เฉพาะเครื่องในไลน์เดียวกัน
   * ต่อจากเครื่องไลน์อื่นจะทำให้ไลน์แตกเป็นสองก้อน · ว่าง = ท้ายไลน์ · "^" = บนสุดของไลน์ (placeMachine() ใน server.js) */
  const drawAfter=()=>{
    const zc=$("clNewZone").value, g=$("clNewGroup").value.trim(), cur=$("clNewAfter").value;
    const same=MACHINES.filter((m)=>m.zone===zc&&!m.hidden&&m.group===g);
    $("clNewAfter").innerHTML=`<option value="">${same.length?"ท้ายไลน์ (ต่อจาก "+escapeHtml(same[same.length-1].name)+")":"ท้ายไลน์"}</option>`
      +(same.length?`<option value="^">บนสุดของไลน์ (ก่อน ${escapeHtml(same[0].name)})</option>`
        +same.slice(0,-1).map((m)=>`<option value="${m.code}">ต่อจาก ${escapeHtml(m.name)}</option>`).join(""):"");
    if([...$("clNewAfter").options].some((o)=>o.value===cur))$("clNewAfter").value=cur;
  };
  drawGroups(zSel); drawAfter();
  $("clNewZone").onchange=()=>{ drawGroups($("clNewZone").value); drawAfter(); };
  $("clNewGroup").oninput=drawAfter;
  // เลือกเครื่องต้นแบบแล้วช่องชื่อยังว่าง = ใส่ชื่อเครื่องต้นแบบให้ (แก้ต่อได้) — ไลน์ 2 ชื่อเครื่องชุดเดียวกับไลน์ 1
  $("clNewCopy").onchange=()=>{ const m=MACHINES.find((x)=>x.code===$("clNewCopy").value); if(m&&!$("clNewName").value.trim())$("clNewName").value=m.name; };
  $("clNewCancel").onclick=()=>{ box.hidden=true; };
  $("clNewGo").onclick=clNewCreate;
  box.hidden=false;
  $("clNewName").focus();
}
async function clNewCreate(){
  const msg=$("clNewMsg"), btn=$("clNewGo");
  const body={zone:$("clNewZone").value,group:$("clNewGroup").value.trim(),name:$("clNewName").value.trim(),
    pm:$("clNewPm").checked,copyFrom:$("clNewCopy").value,after:$("clNewAfter").value};
  if(!body.group||!body.name){ msg.textContent="ใส่ไลน์และชื่อเครื่องก่อน"; msg.style.color="#dc2626"; return; }
  btn.disabled=true; msg.textContent="กำลังสร้าง…"; msg.style.color="";
  try{
    const r=await api("/api/machines/create",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    if(!r||!r.ok){ msg.textContent=(r&&r.error)||"สร้างไม่สำเร็จ"; msg.style.color="#dc2626"; return; }
    await clReloadMachines();
    $("clNew").hidden=true;
    if(currentZone!=="ALL"&&currentZone!==body.zone)switchZone(body.zone);
    await clSwitch("daily",r.code);
    $("clMsg").textContent=`✓ สร้างเครื่อง ${r.code} แล้ว — ใส่ข้อ Daily แล้วกด 💾 บันทึก${body.pm?" · จากนั้นกดปุ่ม PM ใส่ข้อ PM แล้วกด 💾 อีกครั้ง":""}`; $("clMsg").style.color="#16a34a";
  }catch(e){ msg.textContent=e.message; msg.style.color="#dc2626"; }
  finally{ btn.disabled=false; }
}
/* ---------- เรียงลำดับเครื่องของพื้นที่ (30 ก.ย. 2026) ----------
 * หน้างาน: "ถ้าสร้างเครื่องใหม่ทำให้ย้ายตำแหน่งการจัดเรียงด้วยได้ไหม ไม่งั้นมันก็จะไปท้ายสุดตลอด"
 * ลำดับนี้คือลำดับของ MACHINES ที่ทุกหน้าวาดตาม · ย้ายได้ทั้งเครื่อง (▲▼ ในไลน์ของมัน) และทั้งไลน์ (▲▼ ที่หัวไลน์)
 * ข้ามไลน์ไม่ได้ — เครื่องอยู่ไลน์ไหนเป็นเรื่องของกลุ่ม ไม่ใช่ลำดับ · เครื่องที่ซ่อนไม่แสดง (server ต่อท้ายให้เอง) */
let coZone="", coGroups=[];
function clOrderOpen(){
  const box=$("clOrder"); if(!box)return;
  if(!box.hidden){ box.hidden=true; return; }
  if($("clNew"))$("clNew").hidden=true;
  const mine=currentRole==="admin"||(user&&user.allZones);
  const zones=ZONES.filter((z)=>MACHINES.some((m)=>m.zone===z.code&&!m.hidden)&&(mine||myZones().includes(z.code)));
  if(!zones.length){ box.innerHTML=`<div class="cl-new-t">🔀 เรียงลำดับเครื่อง</div><p class="mail-hint">ยังไม่มีเครื่องในพื้นที่ที่คุณดูแล</p>`; box.hidden=false; return; }
  coZone=zones.some((z)=>z.code===currentZone)?currentZone:zones[0].code;
  coLoad(); coRender(zones); box.hidden=false;
}
function coLoad(){
  coGroups=[];
  MACHINES.filter((m)=>m.zone===coZone&&!m.hidden).forEach((m)=>{
    let g=coGroups.find((x)=>x.g===(m.group||"อื่นๆ"));
    if(!g){ g={g:m.group||"อื่นๆ",codes:[]}; coGroups.push(g); }
    g.codes.push(m.code);
  });
}
function coRender(zones){
  const box=$("clOrder");
  const zsel=zones&&zones.length>1?`<select id="coZone" class="cl-in co-zone">${zones.map((z)=>`<option value="${z.code}"${z.code===coZone?" selected":""}>${escapeHtml(z.name)}</option>`).join("")}</select>`:"";
  const multi=coGroups.length>1;
  let n=0;
  box.innerHTML=`<div class="co-head"><div class="cl-new-t">🔀 เรียงลำดับเครื่อง${zsel?"":" · "+escapeHtml((zoneInfo(coZone).name)||coZone)}</div>${zsel}</div>
    <p class="mail-hint">ลำดับนี้ใช้ทุกหน้าที่แสดงรายชื่อเครื่องของพื้นที่นี้ (การ์ด · dropdown · ตาราง) · ▲▼ ย้ายในไลน์เดียวกัน${multi?" · ▲▼ ที่หัวไลน์ = ย้ายทั้งไลน์":""}</p>
    <div class="co-list">${coGroups.map((g,gi)=>`<div class="co-grp">
      <div class="co-gh"><b>${escapeHtml(g.g)}</b><span>${g.codes.length} เครื่อง</span>
        ${multi?`<span class="cl-mv"><button type="button" class="co-gup" data-g="${gi}" ${gi?"":"disabled"} title="ย้ายทั้งไลน์ขึ้น">▲</button><button type="button" class="co-gdn" data-g="${gi}" ${gi<coGroups.length-1?"":"disabled"} title="ย้ายทั้งไลน์ลง">▼</button></span>`:""}</div>
      ${g.codes.map((c,i)=>{ const m=machineMap[c]||{name:c}; n++; return `<div class="co-row"><span class="co-no">${n}</span>
        <span class="co-name">${escapeHtml(m.name)} <small>${escapeHtml(c)}</small></span>
        <span class="cl-mv"><button type="button" class="co-up" data-g="${gi}" data-i="${i}" ${i?"":"disabled"}>▲</button><button type="button" class="co-dn" data-g="${gi}" data-i="${i}" ${i<g.codes.length-1?"":"disabled"}>▼</button></span></div>`; }).join("")}
    </div>`).join("")}</div>
    <div class="mail-btns"><button type="button" id="coSave" class="mini-btn mini-ok">💾 บันทึกลำดับ</button>
      <button type="button" id="coCancel" class="mini-btn">ยกเลิก</button><span id="coMsg" class="mail-msg"></span></div>`;
  const sw=(a,i,j)=>{ [a[i],a[j]]=[a[j],a[i]]; };
  const keep=(fn)=>(e)=>{ const b=e.currentTarget, top=b.getBoundingClientRect().top; fn(b); coRender(zones);
    /* ปุ่มที่กดวาดใหม่แล้วเลื่อนตำแหน่ง — เลื่อนจอตามให้ปุ่มอยู่ที่เดิมใต้นิ้ว กดซ้ำต่อได้เลย */
    const cls=[...b.classList].find((x)=>x.startsWith("co-")), g=+b.dataset.g+(cls.endsWith("up")?-1:1)*(cls.startsWith("co-g")?1:0);
    const i=b.dataset.i===undefined?null:+b.dataset.i+(cls==="co-up"?-1:1);
    const nb=box.querySelector(i===null?`.${cls}[data-g="${g}"]`:`.${cls}[data-g="${b.dataset.g}"][data-i="${i}"]`);
    const sc=document.querySelector(".content"); if(nb&&sc)sc.scrollTop+=nb.getBoundingClientRect().top-top; };
  box.querySelectorAll(".co-up").forEach((b)=>b.onclick=keep((b)=>sw(coGroups[+b.dataset.g].codes,+b.dataset.i,+b.dataset.i-1)));
  box.querySelectorAll(".co-dn").forEach((b)=>b.onclick=keep((b)=>sw(coGroups[+b.dataset.g].codes,+b.dataset.i,+b.dataset.i+1)));
  box.querySelectorAll(".co-gup").forEach((b)=>b.onclick=keep((b)=>sw(coGroups,+b.dataset.g,+b.dataset.g-1)));
  box.querySelectorAll(".co-gdn").forEach((b)=>b.onclick=keep((b)=>sw(coGroups,+b.dataset.g,+b.dataset.g+1)));
  if($("coZone"))$("coZone").onchange=()=>{ coZone=$("coZone").value; coLoad(); coRender(zones); };
  $("coCancel").onclick=()=>{ box.hidden=true; };
  $("coSave").onclick=clOrderSave;
}
async function clOrderSave(){
  const msg=$("coMsg"), btn=$("coSave");
  btn.disabled=true; msg.textContent="กำลังบันทึก…"; msg.style.color="";
  try{
    const r=await api("/api/machines/order",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({zone:coZone,order:coGroups.flatMap((g)=>g.codes)})});
    if(!r||!r.ok){ msg.textContent=(r&&r.error)||"บันทึกไม่สำเร็จ"; msg.style.color="#dc2626"; return; }
    await clReloadMachines();
    msg.textContent="✓ บันทึกลำดับแล้ว — ทุกหน้าเรียงตามนี้ (เครื่องอื่นที่เปิดค้างไว้เห็นหลังโหลดหน้าใหม่)"; msg.style.color="#16a34a";
  }catch(e){ msg.textContent=e.message; msg.style.color="#dc2626"; }
  finally{ btn.disabled=false; }
}
// โหลดรายชื่อเครื่องใหม่ทั้งหน้า (หลังสร้าง/ลบ/ซ่อนเครื่อง) — dropdown ทุกตัวสร้างจาก MACHINES
async function clReloadMachines(){
  MACHINES=await api("/api/machines");
  machineMap=Object.fromEntries(MACHINES.map((m)=>[m.code,m]));
  try{ ZONES=await api("/api/zones")||[]; zoneMap=Object.fromEntries(ZONES.map((z)=>[z.code,z])); }catch(e){ loadFail("รายชื่อพื้นที่",e); }
  await clReloadData();
  await loadPasscodeStatus();
  pmInited=false;
  const keep={recYear:$("recYear").value,recMonth:$("recMonth").value,dashYear:$("dashYear").value,dashMonth:$("dashMonth").value};
  buildSelectors();
  Object.entries(keep).forEach(([id,v])=>{ if($(id))$(id).value=v; });
}
async function clRemoveMachine(){
  const mc=$("clMachine").value, m=machineMap[mc]||(PM_MACHINES||[]).find((x)=>x.code===mc)||{name:mc};
  const ok=await niceConfirm({icon:"🗑️",title:"ลบเครื่องนี้?",
    message:clCustom
      ?`${m.name} (${mc})\n\nยังไม่เคยมีใบเช็ค = ลบทิ้ง · มีใบแล้ว = ซ่อน (เลิกใช้) ข้อมูลเก่าอยู่ครบ`
      :`${m.name} (${mc})\n\nเครื่องนี้มาจากใบของโรงงาน — จะถูกซ่อน (เลิกใช้) ทั้ง Daily และ PM\nหายจากการ์ด ตาราง และป้าย QR · ใบเก่า ฟอร์ม Excel และรหัสเครื่องอยู่ครบ\nเอากลับมาได้ที่ปุ่ม 👁️ เครื่องที่ซ่อนไว้`,
    okText:"ลบ",cancelText:"ยกเลิก",danger:true});
  if(!ok)return;
  const msg=$("clMsg");
  try{
    const r=await api(`/api/machines/${encodeURIComponent(mc)}/remove`,{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
    if(!r||!r.ok){ msg.textContent=(r&&r.error)||"ไม่สำเร็จ"; msg.style.color="#dc2626"; return; }
    PM_CHECKLISTS={}; PM_MACHINES=[];   // ให้ ensurePmData โหลดรายชื่อ PM ใหม่ (เครื่องที่ซ่อนต้องหายจากแท็บ PM ด้วย)
    await clReloadMachines();
    await clSwitch(clType);
    msg.textContent=r.removed?`✓ ลบเครื่อง ${mc} แล้ว`:`✓ ซ่อนเครื่อง ${mc} แล้ว (ข้อมูลเก่าอยู่ครบ · เอากลับได้ที่ 👁️ เครื่องที่ซ่อนไว้)`; msg.style.color="#16a34a";
    if($("clHidden")&&!$("clHidden").hidden)clHiddenRender();
  }catch(e){ msg.textContent=e.message; msg.style.color="#dc2626"; }
}
/* 👁️ เครื่องที่ซ่อนไว้ของพื้นที่นี้ (8 ต.ค. 2026) — กด "เลิกซ่อน" แล้วกลับมาทุกหน้าเหมือนเดิม ใบเก่าอยู่ครบ */
function clHiddenOpen(){
  const box=$("clHidden"); if(!box)return;
  if(!box.hidden){ box.hidden=true; return; }
  if($("clNew"))$("clNew").hidden=true;
  if($("clOrder"))$("clOrder").hidden=true;
  box.hidden=false; clHiddenRender();
}
async function clHiddenRender(){
  const box=$("clHidden");
  box.innerHTML=`<div class="cl-new-t">👁️ เครื่องที่ซ่อนไว้</div><p class="mail-hint">กำลังโหลด…</p>`;
  let list=[];
  try{ list=await api(`/api/machines/hidden?zone=${encodeURIComponent(currentZone)}`)||[]; }
  catch(e){ box.querySelector(".mail-hint").textContent=e.message; return; }
  const when=(s)=>s?new Date(s).toLocaleString("th-TH",{dateStyle:"medium",timeStyle:"short"}):"";
  box.innerHTML=`<div class="cl-new-t">👁️ เครื่องที่ซ่อนไว้ (${list.length})</div>
    <p class="mail-hint">เครื่องที่กด 🗑️ ลบ แล้วมีใบเก่าอยู่ = ซ่อนไว้ตรงนี้ · กด "เลิกซ่อน" แล้วกลับมาทุกหน้าเหมือนเดิม ใบเก่าอยู่ครบ</p>
    ${list.length?`<div class="co-list">${list.map((m)=>`<div class="co-row">
      <span class="co-name">${escapeHtml(m.name||m.code)} <small>${escapeHtml(m.code)} · ${escapeHtml(m.group||"")}${m.by?` · ซ่อนโดย ${escapeHtml(m.by)} ${escapeHtml(when(m.at))}`:""}</small></span>
      <button type="button" class="mini-btn cl-unhide" data-c="${escapeHtml(m.code)}">↩ เลิกซ่อน</button></div>`).join("")}</div>`
      :`<p class="mail-hint">ไม่มีเครื่องที่ซ่อนไว้ในพื้นที่นี้</p>`}
    <div class="mail-btns"><button type="button" id="clHiddenClose" class="mini-btn">ปิด</button><span id="clHiddenMsg" class="mail-msg"></span></div>`;
  $("clHiddenClose").onclick=()=>{ box.hidden=true; };
  box.querySelectorAll(".cl-unhide").forEach((b)=>b.onclick=async()=>{
    const msg=$("clHiddenMsg"); b.disabled=true; msg.textContent="กำลังเลิกซ่อน…"; msg.style.color="";
    try{
      const r=await api(`/api/machines/${encodeURIComponent(b.dataset.c)}/remove`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({unhide:1})});
      if(!r||!r.ok){ msg.textContent=(r&&r.error)||"ไม่สำเร็จ"; msg.style.color="#dc2626"; b.disabled=false; return; }
      PM_CHECKLISTS={}; PM_MACHINES=[];
      await clReloadMachines();
      await clSwitch(clType,b.dataset.c);
      await clHiddenRender();
      $("clHiddenMsg").textContent=`✓ เลิกซ่อน ${b.dataset.c} แล้ว`; $("clHiddenMsg").style.color="#16a34a";
    }catch(e){ msg.textContent=e.message; msg.style.color="#dc2626"; b.disabled=false; }
  });
}

/* ย้ายไปหน้าตั้งค่าระบบแล้ว — ดู public/settings.js (เปิดที่ /settings) */
let bulkType="daily";   // แก้ข้อมูลของ Daily หรือ PM
function switchBulkType(t){
  bulkType=t;
  $("bulkTypeDaily").classList.toggle("active",t==="daily");
  $("bulkTypePm").classList.toggle("active",t==="pm");
  // PM = 1 รายการต่อ เครื่อง×เดือน จึงไม่มีช่วงวันที่/วันเดียว แต่มี "ทั้งปี" แทน
  const sc=$("bulkScope");
  const cur=sc.value;
  sc.innerHTML = t==="pm"
    ? `<option value="month">ทั้งเดือน</option><option value="year">ทั้งปี</option><option value="operator">เฉพาะคนทำคนนี้ (ทุกเดือน)</option>`
    : `<option value="month">ทั้งเดือน</option><option value="range">ช่วงวันที่</option><option value="day">วันเดียว</option><option value="operator">เฉพาะผู้ตรวจคนนี้ (ทุกวัน)</option>`;
  sc.value=[...sc.options].some((o)=>o.value===cur)?cur:"month";
  // ชื่อ action + เครื่องที่เลือกได้
  const act=$("bulkAction");
  act.options[0].textContent = t==="pm" ? "เปลี่ยนชื่อคนทำ PM" : "เปลี่ยนชื่อผู้ตรวจ";
  const bmc=$("bulkMachine");
  const keep=bmc.value;
  if(t==="pm"){
    const codes=Object.keys(PM_CHECKLISTS||{});
    bmc.innerHTML=`<option value="ALL">ทุกเครื่อง</option>`+
      zPmMachines(codes).map((m)=>`<option value="${m.code}">${escapeHtml(m.name)}</option>`).join("");
  }else{
    bmc.innerHTML=`<option value="ALL">ทุกเครื่อง</option>`+machineOptGroups();
  }
  bmc.value=[...bmc.options].some((o)=>o.value===keep)?keep:"ALL";
  const op=$("bulkScopeOp");
  if(op)op.querySelector("span").textContent = t==="pm" ? "ชื่อคนทำเดิม" : "ชื่อผู้ตรวจเดิม";
  updateBulkScope();
}
// สลับช่องกรอกตามช่วงที่เลือก + ซ่อนช่อง "ค่าใหม่" ถ้าไม่ต้องใช้
function updateBulkScope(){
  const sc=$("bulkScope")?$("bulkScope").value:"month";
  const map={month:"bulkScopeMonth",year:"bulkScopeYear",range:"bulkScopeRange",day:"bulkScopeDay",operator:"bulkScopeOp"};
  Object.values(map).forEach((id)=>{const el=$(id); if(el)el.style.display="none";});
  const show=$(map[sc]); if(show)show.style.display="";
  // action ที่ไม่ต้องใส่ค่าใหม่
  const act=$("bulkAction")?$("bulkAction").value:"operator";
  const vr=$("bulkValueRow");
  if(vr)vr.style.display=(act==="operator"||act==="note")?"":"none";
  const vi=$("bulkValue");
  if(vi)vi.placeholder=act==="operator"?(bulkType==="pm"?"ชื่อคนทำ PM ใหม่":"ชื่อผู้ตรวจใหม่"):"หมายเหตุใหม่";
}
// เติมตัวเลือกเดือน/ปี/เครื่อง ในกล่อง bulk
function fillBulkSelects(){
  const by=$("bulkYear"), bm=$("bulkMonth"), bmc=$("bulkMachine"), by2=$("bulkYear2");
  if(by&&!by.options.length){
    const y=new Date().getFullYear();
    by.innerHTML=[y-1,y,y+1].map((v)=>`<option value="${v}"${v===y?" selected":""}>${v+543}</option>`).join("");
  }
  if(by2&&!by2.options.length){
    const y=new Date().getFullYear();
    by2.innerHTML=[y-1,y,y+1].map((v)=>`<option value="${v}"${v===y?" selected":""}>${v+543}</option>`).join("");
  }
  if(bm&&!bm.options.length){
    const cur=new Date().getMonth()+1;
    bm.innerHTML=TH_MONTHS.map((n,i)=>`<option value="${i+1}"${i+1===cur?" selected":""}>${n}</option>`).join("");
  }
  if(bmc&&bmc.options.length<=1)bmc.innerHTML=`<option value="ALL">ทุกเครื่อง</option>`+machineOptGroups();
  updateBulkScope();
}
function bulkBody(preview){
  const act=$("bulkAction").value, sc=$("bulkScope").value;
  const b={action:act,scope:sc,machine:$("bulkMachine").value,value:$("bulkValue").value,preview:!!preview,
    zone:(typeof currentZone!=="undefined"&&currentZone)||"ALL"};
  if(sc==="month"){b.year=+$("bulkYear").value;b.month=+$("bulkMonth").value;}
  else if(sc==="year"){b.year=+$("bulkYear2").value;}
  else if(sc==="range"){b.from=$("bulkFrom").value;b.to=$("bulkTo").value;}
  else if(sc==="day"){b.day=$("bulkDay").value;}
  else if(sc==="operator"){b.oldOp=$("bulkOldOp").value;}
  return b;
}
async function bulkPreview(){
  const msg=$("bulkMsg"); if(msg){msg.style.color="";msg.textContent="กำลังตรวจสอบ…";}
  const btn=$("bulkPreview"); if(btn)btn.disabled=true;
  try{
    const ep=bulkType==="pm"?"/api/pm/bulk-edit":"/api/records/bulk-edit";
    const r=await api(ep,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify(bulkBody(true))});
    if(!r.ok){ if(msg){msg.style.color="#dc2626";msg.textContent=r.error||"ตรวจสอบไม่สำเร็จ";} return; }
    if(msg)msg.textContent="";
    if(!r.count){
      await niceConfirm({icon:"📭",title:"ไม่พบรายการ",message:"ไม่มีรายการตรงกับเงื่อนไขที่เลือก",okText:"ปิด",cancelText:null});
      return;
    }
    const ok=await showBulkPreview(r);
    if(!ok)return;
    // แก้จริง
    if(msg)msg.textContent="กำลังแก้ไข…";
    const r2=await api(ep,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify(bulkBody(false))});
    if(r2.ok){
      await niceConfirm({icon:"✓",title:"แก้ไขสำเร็จ",message:`แก้ไขแล้ว ${r2.changed} รายการ`,okText:"เยี่ยม",cancelText:null});
      if(msg)msg.textContent="";
      if(bulkType==="pm"){
        const sc=$("bulkScope").value;
        pmEditYear=+(sc==="year"?$("bulkYear2").value:$("bulkYear").value)||new Date().getFullYear();
        await refreshPmViews();
      }
      else await refreshAll();
    }else{
      await niceConfirm({icon:"❌",title:"ไม่สำเร็จ",message:r2.error||"แก้ไขไม่สำเร็จ",okText:"ปิด",cancelText:null});
    }
  }catch(e){
    if(msg){msg.style.color="#dc2626";msg.textContent="เกิดข้อผิดพลาด";}
  }finally{ if(btn)btn.disabled=false; }
}
// popup แสดงตัวอย่างก่อนแก้ -> คืน true ถ้ากดยืนยัน
function showBulkPreview(r){
 return new Promise((resolve)=>{
  const box=document.createElement("div");
  box.className="nice-modal";
  const rows=r.sample.map((s)=>{
    // PM ส่ง label (เช่น "ส.ค. 2569") มาแทนวันที่
    const when=s.label?escapeHtml(s.label):(()=>{const d=String(s.date||"").split("-");return `${(+d[2])}/${(+d[1])}`;})();
    return `<tr>
      <td class="bp-date">${when}</td>
      <td class="bp-mc">${escapeHtml(s.name)}</td>
      <td class="bp-old">${escapeHtml(String(s.before))}</td>
      <td class="bp-arrow">→</td>
      <td class="bp-new">${escapeHtml(String(s.after))}</td>
    </tr>`;
  }).join("");
  box.innerHTML=`<div class="nice-card apr-card">
    <div class="nice-head"><span class="nice-icon">🛠️</span>
      <span class="nice-title">ตรวจสอบก่อนแก้ไข</span></div>
    <div class="apr-stats">
      <div class="apr-stat miss"><b>${r.count}</b><span>รายการที่จะถูกแก้</span></div>
    </div>
    <div class="nice-msg">ตรวจสอบให้แน่ใจก่อนกดยืนยัน · แก้แล้วย้อนกลับไม่ได้${r.count>30?` (แสดง 30 จาก ${r.count} รายการ)`:""}</div>
    <div class="bp-wrap">
      <table class="bp-table">
        <thead><tr><th>${r.sample.some((s)=>s.label)?"เดือน":"วันที่"}</th><th>เครื่อง</th><th>เดิม</th><th></th><th>ใหม่</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="nice-btns">
      <button class="nice-cancel">ยกเลิก</button>
      <button class="nice-ok nice-danger">แก้ไข ${r.count} รายการ</button>
    </div>
  </div>`;
  document.body.appendChild(box);
  const done=(v)=>{box.remove();resolve(v);};
  box.querySelector(".nice-cancel").onclick=()=>done(false);
  box.querySelector(".nice-ok").onclick=()=>done(true);
  box.onclick=(e)=>{if(e.target===box)done(false);};
 });
}

// popup แสดงผลตรวจสอบก่อนอนุมัติ — จัดกลุ่ม AUTOMATION 1/2 + กดกางดูวันที่มีปัญหา
// คืนค่า: true = กดอนุมัติ, false = ยกเลิก
function showApproveResult(r,mLabel,year){
 return new Promise((resolve)=>{
  // รวมข้อมูลปัญหาต่อเครื่อง
  const byM={};
  const ensure=(code)=>{
    if(!byM[code]){
      const m=machineMap[code]||{};
      byM[code]={code,name:m.name||code,color:m.color||"#94a3b8",group:m.group||"อื่นๆ",missDays:[],partDays:[]};
    }
    return byM[code];
  };
  (r.missing||[]).forEach((m)=>{ensure(m.machine).missDays=m.days;});
  (r.incomplete||[]).forEach((x)=>{
    const d=+x.date.split("-")[2];
    ensure(x.machine).partDays.push({d,filled:x.filled,need:x.need,date:x.date});
  });
  const list=Object.values(byM).filter((m)=>m.missDays.length||m.partDays.length);
  const order=Object.fromEntries(MACHINES.map((m,i)=>[m.code,i]));
  list.sort((a,b)=>(order[a.code]??99)-(order[b.code]??99));

  const box=document.createElement("div");
  box.className="nice-modal";
  let inner="";
  if(!list.length){
    inner=`<div class="apr-none">✓ ตรวจเช็คครบทุกวัน ทุกเครื่อง</div>`;
  }else{
    const groups={};
    list.forEach((m)=>{(groups[m.group]=groups[m.group]||[]).push(m);});
    inner=`<div class="apr-scroll">`+Object.keys(groups).map((g)=>{
      const gm=groups[g];
      return `<div class="apr-group">
        <div class="apr-ghead">${escapeHtml(g)}
          <span class="apr-gcount">${gm.length} เครื่องมีปัญหา</span>
        </div>
        ${gm.map((m)=>`
          <div class="apr-row" data-code="${m.code}">
            <div class="apr-rhead">
              <span class="apr-dot" style="background:${m.color}"></span>
              <span class="apr-mname">${escapeHtml(m.name)}</span>
              <span class="apr-badges">
                ${m.missDays.length?`<span class="apr-badge miss">ไม่เช็ค ${m.missDays.length} วัน</span>`:""}
                ${m.partDays.length?`<span class="apr-badge part">ไม่ครบ ${m.partDays.length} วัน</span>`:""}
              </span>
              <span class="apr-caret">▶</span>
            </div>
            <div class="apr-body">
              ${m.missDays.length?`<div class="apr-sub">❌ วันที่ยังไม่ได้ตรวจเช็คเลย</div>
                <div class="apr-days">${m.missDays.map((d)=>`<span class="apr-day">${d}</span>`).join("")}</div>`:""}
              ${m.partDays.length?`<div class="apr-sub">⚠ วันที่กรอกไม่ครบ (คลิกเพื่อดู)</div>
                <div class="apr-days">${m.partDays.sort((a,b)=>a.d-b.d).map((p)=>
                  `<span class="apr-day part" data-date="${p.date}" title="กรอก ${p.filled}/${p.need} ข้อ">${p.d}</span>`).join("")}</div>`:""}
            </div>
          </div>`).join("")}
      </div>`;
    }).join("")+`</div>`;
  }
  box.innerHTML=`<div class="nice-card apr-card">
    <div class="nice-head">
      <span class="nice-icon">${list.length?"⚠":"✓"}</span>
      <span class="nice-title">ตรวจสอบก่อนอนุมัติ · ${escapeHtml(mLabel)} ${(+year)+543}</span>
    </div>
    <div class="apr-stats">
      <div class="apr-stat ok"><b>${r.daysChecked}</b><span>เช็คแล้ว (วัน)</span></div>
      <div class="apr-stat miss"><b>${r.daysNotChecked}</b><span>ยังไม่เช็ค (วัน)</span></div>
      <div class="apr-stat part"><b>${r.daysPartial}</b><span>กรอกไม่ครบ (วัน)</span></div>
    </div>
    <div class="nice-msg">เดือนนี้ผ่านไป ${r.daysTotal} วัน · จะอนุมัติ <b>${r.willApprove}</b> รายการ${r.nightApprove?` + ใบ Probe PIN กะดึก <b>${r.nightApprove}</b> ใบ`:""}${list.length?" · คลิกที่เครื่องเพื่อดูวันที่":""}</div>
    ${r.fillCount?`<label class="apr-fill"><input type="checkbox" id="aprFill" checked>
      <span>ใส่ <b>"-"</b> ทุกข้อให้วันที่ไม่ได้เช็ค <b>${r.fillCount}</b> ใบ แล้วอนุมัติไปด้วย
      <small>ไม่รวมวันนี้ · ช่างมากรอกใบจริงของวันนั้นทีหลังได้</small></span></label>`:""}
    ${inner}
    <div class="nice-btns">
      <button class="nice-cancel">ยกเลิก</button>
      <button class="nice-ok apr-confirm">✓ อนุมัติทั้งหมด</button>
    </div>
  </div>`;
  document.body.appendChild(box);
  const done=(v)=>{box.remove();resolve(v);};
  box.querySelectorAll(".apr-rhead").forEach((h)=>{
    h.onclick=()=>h.parentElement.classList.toggle("open");
  });
  box.querySelectorAll(".apr-day.part").forEach((d)=>{
    d.onclick=(e)=>{
      e.stopPropagation();
      const ymd=d.dataset.date;
      done(false);
      if(typeof openDayModal==="function")openDayModal(ymd);
    };
  });
  box.querySelector(".nice-cancel").onclick=()=>done(false);
  // คืน {fill} แทน true — ติ๊ก "ใส่ -" (ค่าตั้งต้น = ติ๊ก ตามที่หัวหน้าขอ 25 ก.ย. 2026)
  box.querySelector(".apr-confirm").onclick=()=>{ const f=box.querySelector("#aprFill"); done({fill:!!(f&&f.checked)}); };
  box.onclick=(e)=>{if(e.target===box)done(false);};
 });
}

// popup แสดงผลอนุมัติ (เดิม) — เก็บไว้เผื่อใช้
async function approveRecord(id,undo,ymd){
  try{
    const r=await api(`/api/records/${id}/approve`,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({leader_name:user.name,unapprove:!!undo})});
    if(r.ok){ await refreshAll(); openDayModal(ymd); }  // refresh การ์ด
    else niceAlert({title:"อนุมัติไม่สำเร็จ",message:r.error||"ลองใหม่อีกครั้ง"});
  }catch(e){ niceAlert({title:"อนุมัติไม่สำเร็จ",message:(e&&e.message)||"ลองใหม่อีกครั้ง"}); }
}

// อนุมัติทั้งหมดในเดือน/ปีที่เลือก (สำหรับ Leader/Admin) — ตรวจสอบก่อน แล้วให้ยืนยัน
async function approveAll(opts){
  opts=opts||{};
  if(recType==="pm"){ await approveAllPm(); return; }
  const year=$("recYear").value, month=$("recMonth").value;
  // machine = อนุมัติเฉพาะเครื่องเดียว — ปุ่มเดียวที่เรียกตัวนี้คือแถบอนุมัติในตารางรายเครื่อง (apprStrip)
  // ไม่ส่ง = ทุกเครื่องในพื้นที่ (ปุ่มบนแถบเครื่องมือเดิม เอาออกแล้ว 30 ก.ย. 2026 — ให้เข้าไปอนุมัติทีละเครื่อง)
  const machine=opts.machine||"ALL";
  if(!month){
    await niceConfirm({icon:"📅",title:"เลือกเดือนก่อน",message:"กรุณาเลือกเดือนที่ต้องการอนุมัติ (ไม่สามารถอนุมัติแบบทั้งปีได้)",okText:"เข้าใจแล้ว",cancelText:null});
    return;
  }
  const monthNames=["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน","กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];
  // อนุมัติเฉพาะโซนที่กำลังดูอยู่ — กันไปโดนโซนอื่นที่คนละทีมดูแล
  const zone=recZoneVal();
  const zLabel=(SHOW_ZONE_LAYER&&zone!=="ALL")?` · ${(zoneInfo(zone).name||zone).toUpperCase()}`:"";
  const mLabel=(monthNames[(+month)-1]||month)+zLabel+(machine!=="ALL"?` · ${(machineMap[machine]||{}).name||machine}`:"");
  const btn=opts.btn||$("approveAllBtn"); const btnTxt=btn?btn.textContent:"";
  if(btn){btn.disabled=true;btn.textContent="กำลังตรวจสอบ…";}
  try{
    // 1) ตรวจสอบก่อน (ยังไม่อนุมัติ)
    const r=await api("/api/records/approve-all",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({year:+year,month:+month,zone,machine,preview:true})});
    if(!r.ok){
      await niceConfirm({icon:"❌",title:"ไม่สำเร็จ",message:r.error||"ตรวจสอบไม่สำเร็จ",okText:"ปิด",cancelText:null});
      return;
    }
    if(!r.willApprove&&!r.fillCount&&!r.nightApprove){
      await niceConfirm({icon:"📭",title:"ไม่มีรายการ",message:`เดือน ${mLabel} ${(+year)+543} ยังไม่มีรายการตรวจเช็คให้อนุมัติ`,okText:"ปิด",cancelText:null});
      return;
    }
    // 2) แสดงผลตรวจสอบ + ให้เลือกอนุมัติ/ยกเลิก
    const confirmed=await showApproveResult(r,mLabel,year);
    if(!confirmed)return;
    // 3) อนุมัติจริง
    if(btn)btn.textContent="กำลังอนุมัติ…";
    const r2=await api("/api/records/approve-all",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({year:+year,month:+month,zone,machine,fillMissing:!!confirmed.fill})});
    if(r2.ok){
      await niceConfirm({icon:"✓",title:"อนุมัติสำเร็จ",message:`อนุมัติแล้ว ${r2.approved} รายการ${r2.nightApprove?` + กะดึก ${r2.nightApprove} ใบ`:""}${r2.filled?` · ใส่ "-" ให้วันที่ไม่ได้เช็ค ${r2.filled} ใบ`:""} · เดือน ${mLabel} ${(+year)+543}`,okText:"เยี่ยม",cancelText:null});
      nightCache={}; await refreshAll(); if(machine!=="ALL")renderRecords();
    }else{
      await niceConfirm({icon:"❌",title:"ไม่สำเร็จ",message:r2.error||"อนุมัติไม่สำเร็จ",okText:"ปิด",cancelText:null});
    }
  }catch(e){
    await niceConfirm({icon:"❌",title:"เกิดข้อผิดพลาด",message:"ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง",okText:"ปิด",cancelText:null});
  }finally{
    if(btn){btn.disabled=false;btn.textContent=btnTxt||"✓ อนุมัติทั้งหมด";}
  }
}

/* ============ เปลี่ยนฟอร์มใบเช็ค Daily จากหน้าเว็บ (อื่นๆ) ============
 * ฝาแฝดของ pmf* ข้างล่าง แต่เป็นใบเช็ครายวันและแยกตามพื้นที่
 * ใบเช็คเป็น .xls (BIFF) เปิด xml ตรง ๆ ไม่ได้เหมือนเล่ม PM ฝั่ง server จึงต้องให้ Excel
 * อ่านโครงให้ก่อน (xls_detect_excel.ps1) — ไฟล์ใหญ่ ๆ ใช้เวลาเป็นนาที ปุ่มจึงล็อกไว้ระหว่างอ่าน */
let dfJob=null, dfForms=[], dfNoForm=[], dfBound=false;
async function dfInit(){
  if(!$("dfAnalyze"))return;
  if(!dfBound){
    dfBound=true;
    $("dfAnalyze").onclick=dfAnalyze;
    $("dfSave").onclick=dfSave;
    $("dfCancel").onclick=dfReset;
    $("dfZone").onchange=()=>{ dfReset(); dfLoad(); };
    $("dfTpl").onchange=()=>{ dfReset(); dfShowNow(); };
  }
  await dfLoad(true);
}
async function dfLoad(first){
  const zsel=$("dfZone");
  // ครั้งแรกให้ตรงกับพื้นที่ที่เปิดอยู่ในแอป (currentZone) — ไม่งั้นเห็นฟอร์มของพื้นที่อื่นปนมา
  const zone=(!first&&zsel.value)?zsel.value:((typeof currentZone!=="undefined"&&currentZone)?currentZone:"ALL");
  try{
    const r=await api("/api/dailyform?zone="+encodeURIComponent(zone));
    if(r.error){ $("dfNow").textContent=r.error; return; }
    if(first){
      const cur=zsel.value;                     // เผื่อผู้ใช้ทันเลือกพื้นที่ก่อนโหลดเสร็จ
      const one=typeof currentZone!=="undefined"&&currentZone&&currentZone!=="ALL";
      zsel.innerHTML=(one?"":`<option value="ALL">ทุกพื้นที่</option>`)
        +(r.zones||[]).filter((z)=>!one||z.code===currentZone).map((z)=>`<option value="${escapeHtml(z.code)}">${escapeHtml(z.name||z.code)}</option>`).join("");
      if(zsel.parentElement)zsel.parentElement.hidden=!!one;
      zsel.value=cur||zone;
      if(zsel.value!==zone)return dfLoad();      // เลือกพื้นที่อื่นไว้ระหว่างรอ — โหลดของพื้นที่นั้นแทน
    }
    dfForms=r.forms||[]; dfNoForm=r.noForm||[];
    $("dfTpl").innerHTML=`<option value="">— ให้ระบบจับคู่จากไฟล์เอง —</option>`
      +dfForms.map((f)=>`<option value="${escapeHtml(f.tpl)}">${escapeHtml(f.tpl)} · ${escapeHtml(f.machines.map((m)=>m.code).join(", ")||"-")}</option>`).join("");
    if(!r.canDetect)$("dfMsg").textContent="เครื่องนี้ไม่มี Excel — ตรวจไฟล์ใบเช็คไม่ได้";
    dfShowNow();
  }catch{ $("dfNow").textContent="อ่านสถานะฟอร์มไม่ได้"; }
}
function dfShowNow(){
  const tpl=$("dfTpl").value, box=$("dfNow");
  const f=dfForms.find((x)=>x.tpl===tpl);
  if(f){
    box.innerHTML=`ฟอร์ม <b>${escapeHtml(f.tpl)}</b> ใช้ไฟล์ <b>${escapeHtml(f.file||"-")}</b>`
      +(f.exists?` (${f.sizeMB} MB · แก้ล่าสุด ${escapeHtml(fmtDateTime(f.at))})`:" (ยังไม่มีไฟล์ใน templates_xls)")
      +` · ${f.sheets.length} ชีต · ${escapeHtml(f.machines.map((m)=>m.code).join(", ")||"-")}`;
    return;
  }
  const mcs=dfForms.reduce((n,x)=>n+x.machines.length,0);
  box.innerHTML=`พื้นที่นี้มี <b>${dfForms.length}</b> ฟอร์ม ครอบคลุม <b>${mcs}</b> เครื่อง`
    +(dfNoForm.length?` · ยังไม่มีฟอร์ม: ${escapeHtml(dfNoForm.map((m)=>m.code).join(", "))}`:"");
}
function dfReset(){
  dfJob=null;
  $("dfResult").classList.add("hidden"); $("dfResult").innerHTML="";
  $("dfSaveBar").classList.add("hidden");
  if($("dfSyncWrap")){ $("dfSyncWrap").classList.add("hidden"); $("dfSyncItems").checked=false; }
  $("dfMsg").textContent=""; $("dfPw").value=admPwGet();
}
async function dfAnalyze(){
  const f=$("dfFile").files&&$("dfFile").files[0];
  const msg=$("dfMsg");
  if(!f){ msg.textContent="เลือกไฟล์ก่อน"; return; }
  dfReset();
  msg.textContent=`กำลังให้ Excel อ่านใบ… (${(f.size/1048576).toFixed(1)} MB — ใช้เวลาสักครู่)`;
  $("dfAnalyze").disabled=true;
  try{
    const r=await fetch("/api/dailyform/analyze",{
      method:"POST",
      headers:{"Content-Type":"application/octet-stream","x-file-name":encodeURIComponent(f.name),
               "x-zone":$("dfZone").value||"ALL","x-tpl":$("dfTpl").value||"","x-auth-token":authToken||""},
      body:f,
    });
    const j=await r.json();
    if(!j.ok){ msg.textContent=j.error||"อ่านไม่สำเร็จ"; return; }
    dfJob=j.job;
    msg.textContent=`ตรงกับฟอร์ม ${j.tpl} · อ่านได้ ${j.sheets} ชีต`;
    dfRender(j);
    if(!(j.missing||[]).length)$("dfSaveBar").classList.remove("hidden");
  }catch(e){ msg.textContent="อ่านไม่สำเร็จ: "+e.message; }
  finally{ $("dfAnalyze").disabled=false; }
}
function dfRender(j){
  const box=$("dfResult");
  const changed=(j.rows||[]).filter((r)=>r.changed);
  const newOnes=(j.rows||[]).filter((r)=>r.newItems&&r.newItems.length);
  const missing=(j.missing||[]).length
    ? `<div class="pmf-warn">⚠ ไฟล์ใหม่ไม่มีชีต ${escapeHtml(j.missing.join(", "))} ที่ฟอร์มนี้ใช้อยู่ — เปลี่ยนให้ไม่ได้ ต้องไปตั้งค่าใหม่ที่ ตั้งค่า → ฟอร์มใบเช็ค</div>`:"";
  const notes=(j.notes||[]).map((n)=>`<div class="pmf-note">ℹ ${escapeHtml(n)}</div>`).join("");
  const extra=(j.extraSheets||[]).length
    ? `<div class="pmf-note">ℹ ชีตอื่นในไฟล์ที่ระบบไม่ได้ใช้: ${escapeHtml(j.extraSheets.map((s)=>s.name).join(", "))}</div>`:"";
  const rows=changed.length
    ? changed.map((r)=>`<div class="pmf-row">
        <div class="pmf-code">ชีตที่ ${escapeHtml(String(r.sheet))}<span class="pmf-mc">${escapeHtml(r.code||"-")}</span></div>
        <div class="pmf-notes">${r.notes.map((n)=>`<span class="pmf-tag">${escapeHtml(n)}</span>`).join("")}</div>
      </div>`).join("")
    : `<div class="pmf-note">✓ โครงใบเหมือนฟอร์มที่ใช้อยู่ทุกชีต (เปลี่ยนไฟล์ได้ ไม่มีอะไรเลื่อน)</div>`;
  // ใบครึ่งเดือน 2 ชีตเป็นของเครื่องเดียวกัน ข้อใหม่จึงซ้ำกันสองรอบ — รวมให้เหลือเครื่องละแถว
  const byCode={};
  newOnes.forEach((r)=>{ const k=r.code||"-"; byCode[k]=byCode[k]||{};
    r.newItems.forEach((it)=>{ byCode[k][String(it.no)]=it.label||""; }); });
  const adds=newOnes.length?`<div class="pmf-sub">ข้อที่ใบมีช่องให้ แต่รายการตรวจเช็คในระบบยังไม่มี</div>`+
    Object.keys(byCode).map((code)=>`<div class="pmf-row">
      <div class="pmf-code">${escapeHtml(code)}</div>
      <div class="pmf-notes">${Object.keys(byCode[code]).sort((a,b)=>(+a)-(+b)).map((no)=>`<span class="pmf-tag pmf-new">ข้อ ${escapeHtml(no)} · ${escapeHtml(byCode[code][no]||"(ไม่มีชื่อ)")}</span>`).join("")}</div>
    </div>`).join(""):"";
  /* ข้อที่ใบใหม่ไม่มีช่องให้แล้ว — บอกด้วยว่ามีใบเช็คเก่าใช้ข้อนั้นอยู่กี่ใบ
   * ถ้าลบ ข้อมูลเก่าไม่ได้หายจากฐานข้อมูล แต่จะไม่มีแถวให้แสดงอีก จึงให้ตัดสินใจจากตัวเลขนี้ */
  const lost=(j.lost||[]).filter((x)=>x.items&&x.items.length);
  const lostHtml=lost.length?`<div class="pmf-sub">ข้อที่รายการตรวจเช็คมี แต่ใบใหม่ไม่มีช่องให้แล้ว</div>`+
    lost.map((r)=>`<div class="pmf-row">
      <div class="pmf-code">${escapeHtml(r.code)}</div>
      <div class="pmf-notes">${r.items.map((it)=>`<span class="pmf-tag pmf-old">ข้อ ${escapeHtml(it.no)} · ${escapeHtml(it.item||"(ไม่มีชื่อ)")}${it.records?` · มีข้อมูลเก่า ${it.records} ใบ`:" · ยังไม่มีข้อมูลเก่า"}</span>`).join("")}</div>
    </div>`).join(""):"";
  const sync=$("dfSyncWrap");
  if(sync){ sync.classList.toggle("hidden",!lost.length); if(!lost.length)$("dfSyncItems").checked=false; }
  box.innerHTML=`<div class="pmf-sum">ไฟล์ <b>${escapeHtml(j.orig)}</b> · ${j.sizeMB} MB · ตรงกับฟอร์ม <b>${escapeHtml(j.tpl)}</b> (${escapeHtml(j.file||"-")}) · อ่านได้ ${j.sheets} ชีต · เปลี่ยนแปลง ${changed.length} ชีต</div>`
    + missing + notes + extra + rows + adds + lostHtml;
  box.classList.remove("hidden");
}
async function dfSave(){
  if(!dfJob)return;
  const msg=$("dfMsg"), pw=$("dfPw").value;
  if(!pw){ msg.textContent="ใส่รหัสแอดมินก่อน"; return; }
  const drop=$("dfSyncItems")&&$("dfSyncItems").checked;
  const ok=await niceConfirm({icon:"📄",title:"ใช้ใบเช็คฟอร์มใหม่?",
    message:"ไฟล์เดิมจะถูกเปลี่ยนชื่อเก็บไว้ (.bak_) แล้วใช้ใบใหม่แทนทันที · การ Export ครั้งต่อไปจะลงในใบใหม่"
      +(drop?" · ข้อที่ใบใหม่ไม่มีจะถูกลบออกจากรายการตรวจเช็ค ใบเช็คเก่าจะไม่แสดงข้อพวกนั้นอีก":""),
    okText:"ใช้ใบใหม่",cancelText:"ยกเลิก",danger:!!drop});
  if(!ok)return;
  msg.textContent="กำลังบันทึก…"; $("dfSave").disabled=true;
  try{
    const r=await api("/api/dailyform/save",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({job:dfJob,password:pw,addItems:$("dfAddItems").checked,syncItems:!!drop})});
    if(r.error){ msg.textContent=r.error; return; }
    msg.textContent=`ใช้ใบใหม่แล้ว — ${escapeHtml(r.file)} (${r.sheets} ชีต`
      +(r.added&&r.added.length?` · เพิ่มข้อใหม่ ${r.added.length} ข้อ`:"")
      +(r.removed&&r.removed.length?` · ลบข้อ ${r.removed.length} ข้อ`:"")+")";
    dfReset(); $("dfFile").value="";
    await dfLoad();
    if(typeof clLoad==="function"&&$("clMachine"))clLoad();   // รายการตรวจเช็คอาจเพิ่งได้ข้อใหม่
  }catch(e){ msg.textContent="บันทึกไม่สำเร็จ: "+e.message; }
  finally{ $("dfSave").disabled=false; }
}

/* ============ เปลี่ยนเล่มฟอร์ม PM จากหน้าเว็บ (อื่นๆ) ============
 * โรงงานส่งเล่ม PM ใหม่มาเป็นระยะ — เดิมต้องเอาไฟล์ไปวางใน templates_low เอง
 * แล้วให้คนแก้แถวใน PM_XLS_MAP ตาม ตอนนี้อัปโหลดที่หน้านี้ได้เลย
 * ระบบอ่านโครงในใบเอง (ดู derivePmMap ใน pm_book.js) แล้วให้ดูสรุปก่อนยืนยัน */
let pmfJob=null, pmfBooks=[], pmfBound=false;
async function pmfInit(){
  if(!$("pmfAnalyze"))return;
  if(!pmfBound){
    pmfBound=true;
    $("pmfAnalyze").onclick=pmfAnalyze;
    $("pmfSave").onclick=pmfSave;
    $("pmfCancel").onclick=pmfReset;
    $("pmfBook").onchange=()=>{ pmfReset(); pmfShowNow(); };
  }
  try{
    const r=await api("/api/pmform");
    if(r.error){ $("pmfNow").textContent=r.error; return; }
    const one=currentZone&&currentZone!=="ALL";
    pmfBooks=(r.books||[]).filter((b)=>!one||!Array.isArray(b.zones)||b.zones.includes(currentZone));
    if($("pmfPanel")){ if(pmfBooks.length)delete $("pmfPanel").dataset.none; else $("pmfPanel").dataset.none="1"; othRenderTiles(); }
    $("pmfBook").innerHTML=pmfBooks.map((b)=>`<option value="${escapeHtml(b.book)}"${b.grid?" disabled":""}>${escapeHtml(b.book)}${b.grid?" (ใบทรงตาราง — ยังอ่านอัตโนมัติไม่ได้)":""}</option>`).join("");
    pmfShowNow();
  }catch{ $("pmfNow").textContent="อ่านสถานะฟอร์มไม่ได้"; }
}
function pmfShowNow(){
  const b=pmfBooks.find((x)=>x.book===$("pmfBook").value)||pmfBooks[0];
  if(!b){ $("pmfNow").textContent="—"; return; }
  const when=b.at?fmtDateTime(b.at):"-";
  $("pmfNow").innerHTML=b.file
    ? `ตอนนี้เล่ม <b>${escapeHtml(b.book)}</b> ใช้ไฟล์ <b>${escapeHtml(b.file)}</b> (${b.sizeMB} MB · แก้ล่าสุด ${escapeHtml(when)}) · ${b.machines} เครื่อง`
    : `ยังไม่มีไฟล์ของเล่ม <b>${escapeHtml(b.book)}</b> ใน templates_low`;
}
function pmfReset(){
  pmfJob=null;
  $("pmfResult").classList.add("hidden"); $("pmfResult").innerHTML="";
  $("pmfSaveBar").classList.add("hidden");
  $("pmfMsg").textContent=""; $("pmfPw").value=admPwGet();
}
async function pmfAnalyze(){
  const f=$("pmfFile").files&&$("pmfFile").files[0];
  const msg=$("pmfMsg");
  if(!f){ msg.textContent="เลือกไฟล์ก่อน"; return; }
  pmfReset();
  msg.textContent=`กำลังอ่านเล่ม… (${(f.size/1048576).toFixed(1)} MB — ไฟล์ใหญ่ใช้เวลาสักครู่)`;
  $("pmfAnalyze").disabled=true;
  try{
    const r=await fetch("/api/pmform/analyze",{
      method:"POST",
      headers:{"Content-Type":"application/octet-stream","x-file-name":encodeURIComponent(f.name),
               "x-book":$("pmfBook").value,"x-auth-token":authToken||""},
      body:f,
    });
    const j=await r.json();
    if(!j.ok){ msg.textContent=j.error||"อ่านไม่สำเร็จ"; return; }
    pmfJob=j.job;
    msg.textContent=`อ่านได้ ${j.machines} เครื่อง`;
    pmfRender(j);
    $("pmfSaveBar").classList.remove("hidden");
  }catch(e){ msg.textContent="อ่านไม่สำเร็จ: "+e.message; }
  finally{ $("pmfAnalyze").disabled=false; }
}
function pmfRender(j){
  const box=$("pmfResult");
  const changed=(j.rows||[]).filter((r)=>r.changed);
  const newOnes=(j.rows||[]).filter((r)=>r.newItems&&r.newItems.length);
  const warn=(j.problems||[]).map((p)=>`<div class="pmf-warn">⚠ ${escapeHtml(p)}</div>`).join("");
  const missing=(j.missing||[]).length?`<div class="pmf-warn">⚠ หาใบของเครื่องนี้ในเล่มใหม่ไม่เจอ: ${escapeHtml(j.missing.join(", "))} — เครื่องพวกนี้จะยังใช้แผนที่เดิม</div>`:"";
  const extra=(j.extraSheets||[]).length?`<div class="pmf-note">ℹ ชีตที่ยังไม่มีเครื่องจับคู่: ${escapeHtml(j.extraSheets.map((s)=>s.sheet+(s.name?` (${s.name})`:"")).join(", "))}</div>`:"";
  const rows=changed.length
    ? changed.map((r)=>`<div class="pmf-row">
        <div class="pmf-code">${escapeHtml(r.code)}<span class="pmf-mc">${escapeHtml(r.name||"")} · ชีต ${escapeHtml(String(r.sheet))}</span></div>
        <div class="pmf-notes">${r.notes.map((n)=>`<span class="pmf-tag">${escapeHtml(n)}</span>`).join("")}</div>
      </div>`).join("")
    : `<div class="pmf-note">✓ โครงใบเหมือนเล่มที่ใช้อยู่ทุกเครื่อง (เปลี่ยนไฟล์ได้ ไม่มีอะไรเลื่อน)</div>`;
  const adds=newOnes.length?`<div class="pmf-sub">ข้อที่ฟอร์มมี แต่รายการตรวจเช็ค PM ในระบบยังไม่มี</div>`+
    newOnes.map((r)=>`<div class="pmf-row">
      <div class="pmf-code">${escapeHtml(r.code)}</div>
      <div class="pmf-notes">${r.newItems.map((it)=>`<span class="pmf-tag pmf-new">ข้อ ${escapeHtml(it.no)} · ${escapeHtml(it.name||"(ไม่มีชื่อ)")}</span>`).join("")}</div>
    </div>`).join(""):"";
  box.innerHTML=`<div class="pmf-sum">ไฟล์ <b>${escapeHtml(j.orig)}</b> · ${j.sizeMB} MB · อ่านโครงได้ ${j.machines} เครื่อง · เปลี่ยนแปลง ${changed.length} เครื่อง</div>`
    + missing + warn + extra + rows + adds;
  box.classList.remove("hidden");
}
async function pmfSave(){
  if(!pmfJob)return;
  const msg=$("pmfMsg"), pw=$("pmfPw").value;
  if(!pw){ msg.textContent="ใส่รหัสแอดมินก่อน"; return; }
  const ok=await niceConfirm({icon:"📘",title:"ใช้เล่มฟอร์ม PM ใหม่?",
    message:"ไฟล์เดิมจะถูกเปลี่ยนชื่อเก็บไว้ (.bak_) แล้วใช้เล่มใหม่แทนทันที · การ Export ครั้งต่อไปจะลงในเล่มใหม่",
    okText:"ใช้เล่มใหม่",cancelText:"ยกเลิก"});
  if(!ok)return;
  msg.textContent="กำลังบันทึก…"; $("pmfSave").disabled=true;
  try{
    const r=await api("/api/pmform/save",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({job:pmfJob,password:pw,addItems:$("pmfAddItems").checked})});
    if(r.error){ msg.textContent=r.error; return; }
    msg.textContent=`ใช้เล่มใหม่แล้ว — ${escapeHtml(r.file)} (${r.machines} เครื่อง`
      +(r.added&&r.added.length?` · เพิ่มข้อใหม่ ${r.added.length} ข้อ`:"")+")";
    pmfReset(); $("pmfFile").value="";
    await pmfInit();
    if(typeof clLoad==="function"&&$("clMachine"))clLoad();   // รายการตรวจเช็คอาจเพิ่งได้ข้อใหม่
  }catch(e){ msg.textContent="บันทึกไม่สำเร็จ: "+e.message; }
  finally{ $("pmfSave").disabled=false; }
}

/* ===== ตั้งค่าพื้นที่ (เดิมชื่อ "อื่นๆ") — 30 ก.ย. 2026 =====
 * หน้างาน: "ในอื่นๆ เอาให้เห็นแค่ของ ZONE มัน · ทำไมเห็นตั้งค่าระบบ FIXTURE ในพื้นที่อื่น · ปรับให้ง่ายหน่อย"
 * - เดิม: 6 กล่องพับเรียงกัน (เปิดแค่กล่องแรก) + กล่อง FIXTURE ลิงก์ BOSCH/FIXTURE ตายตัว โผล่ทุกพื้นที่
 * - ตอนนี้: การ์ดด้านบน 1 ใบต่อ 1 เรื่อง กดแล้วเห็นกล่องนั้นกล่องเดียว (จำไว้ใน localStorage.dcm_oth)
 *   การ์ดสร้างจาก data-oth="ไอคอน|ชื่อ|คำอธิบาย" ของกล่อง — กล่องที่ใช้ไม่ได้ในพื้นที่/สิทธิ์นี้ ไม่มีการ์ด
 * - กล่อง FIXTURE โผล่เฉพาะพื้นที่ที่เปิดระบบ fixture (BOSCH / KOITO) และลิงก์ไปของพื้นที่นั้นเท่านั้น
 * - ช่องเลือกพื้นที่ในกล่อง (ฟอร์มใบเช็ค · สุ่มรหัส) ล็อกเป็นพื้นที่ที่เปิดอยู่ · เล่ม PM กรองเฉพาะเล่มของพื้นที่นี้ (pmfInit) */
function setupOtherAccordion(){
  const lead=["leader","admin"].includes(currentRole);
  const zi=zoneInfo(currentZone), one=currentZone&&currentZone!=="ALL";
  if($("othZoneName"))$("othZoneName").textContent=one?"· "+String(zi.name||currentZone).toUpperCase():"";
  const fxl=$("fxLinkPanel");
  if(fxl){
    const hasFx=one&&Array.isArray(zi.systems)&&zi.systems.includes("fixture");
    fxl.classList.toggle("hidden",!(lead&&hasFx));
    const a=$("fxLinkBtn");
    if(a&&hasFx){ a.href="/fixture?zone="+encodeURIComponent(currentZone)+"&other=1"; a.textContent="🧰 เปิดตั้งค่า FIXTURE ของ "+String(zi.name||currentZone).toUpperCase(); }
  }
  othRenderTiles();
}
// กล่องไหนใช้ได้ตอนนี้ (ไม่ถูกซ่อนด้วยสิทธิ์/พื้นที่)
function othPanels(){
  const noAdmin=document.body.classList.contains("role-noadmin");
  return [...document.querySelectorAll("#view-other .guide-panel[data-oth]")]
    .filter((p)=>!p.classList.contains("hidden")&&!p.dataset.none&&!(noAdmin&&p.classList.contains("bulk-panel")));
}
function othRenderTiles(){
  const box=$("othTiles"); if(!box)return;
  const list=othPanels();
  let pick=""; try{ pick=localStorage.getItem("dcm_oth")||""; }catch{}
  const keyOf=(p)=>p.dataset.oth.split("|")[1];
  if(!list.some((p)=>keyOf(p)===pick))pick=list.length?keyOf(list[0]):"";
  box.innerHTML=list.map((p)=>{
    const [ic,name,desc]=p.dataset.oth.split("|");
    return `<button type="button" class="oth-tile${name===pick?" on":""}" data-oth-key="${escapeHtml(name)}">
      <span class="oth-ic">${ic}</span><span class="oth-t"><b>${name}</b><small>${escapeHtml(desc||"")}</small></span></button>`;
  }).join("");
  document.querySelectorAll("#view-other .guide-panel[data-oth]").forEach((p)=>p.classList.toggle("oth-off",keyOf(p)!==pick));
  // dropdown ของมือถือ — ตัวเลือกชุดเดียวกับการ์ด
  const sel=$("othPick");
  if(sel){
    sel.innerHTML=list.map((p)=>{ const [ic,name]=p.dataset.oth.split("|"); return `<option value="${escapeHtml(name)}">${ic} ${name}</option>`; }).join("");
    sel.value=pick;
    sel.onchange=()=>{ try{ localStorage.setItem("dcm_oth",sel.value); }catch{} othRenderTiles(); };
  }
  box.querySelectorAll("[data-oth-key]").forEach((b)=>{ b.onclick=()=>{
    try{ localStorage.setItem("dcm_oth",b.dataset.othKey); }catch{}
    othRenderTiles();
  }; });
}

/* ย้ายไปหน้าตั้งค่าระบบแล้ว — ดู public/settings.js (เปิดที่ /settings) */
/* บรรทัด "ปัญหาที่พบ / การแก้ใข" ของข้อที่ผิดปกติ — โชว์ตอนเปิดดูใบ (ปฏิทิน/รายการ)
 * ถ้าไม่โชว์ตรงนี้ หัวหน้าที่มา Approve จะไม่มีทางรู้ว่าช่างเขียนอะไรไว้ (7 ก.ย. 2026) */
function dayProbLine(it,who){
  if(!it||!(it.problem||it.fix||it.done||(it.imagesAfter||[]).length))return "";
  const cap=`${who||""} · ข้อ ${it.no}. ${it.item||""} · หลังแก้ไข`;
  return `<div class="day-item-prob">`
    +(it.problem?`<span><b>ปัญหา</b> ${escapeHtml(it.problem)}</span>`:"")
    +(it.fix?`<span><b>แก้ไข</b> ${escapeHtml(it.fix)}</span>`:"")
    +(it.done?`<span class="day-item-fixed">✅ แก้เสร็จแล้ว</span>`:"")
    +dayShots(it.imagesAfter,cap)
    +`</div>`;
}
/* ---------- 📝 ป้ายบอกว่าใบนี้มี "บันทึกเพิ่มเติม" หรือ "ปัญหาที่พบ" (9 ก.ย. 2026) ----------
 * ยกมาจากใบ fixture ทั้งดุ้น (.fx-mx-note / .fx-rec-note ใน fixture.js + fixture.css)
 * หน้างานทัก: "เวลาบันทึกแล้วมีบันทึกเพิ่มเติมใน DAILY PM มันไม่มีกระดาษบอกเหมือน BOSCH FIXTURE"
 * เป็นปัญหาเดียวกับที่ fixture เจอเมื่อ 4 ก.ย. — เขียนไว้แล้วไม่มีใครรู้ว่ามี
 * ต้องไล่เปิดใบทีละวัน/ทีละเดือนถึงจะเจอ
 * ⚠ ทำเป็น <button> ไม่ใช่ <span> เพราะกดอ่านได้เลยโดยไม่ต้องเปิดใบ (ไม่ต้องผ่านด่านรหัสเครื่อง)
 * ⚠ ขึ้นเมื่อมี "หมายเหตุ **หรือ** ปัญหาที่พบ" อย่างใดอย่างหนึ่ง — บทเรียนจาก fixture 7 ก.ย.
 *   ใบที่มีปัญหา 4 ข้อแต่ไม่ได้เขียนหมายเหตุ ก็ต้องมี 📝 ให้กดเหมือนกัน */
const NOTE_FIELDS={daily:{prob:"problem",fix:"fix",done:"done"},pm:{prob:"ngNote",fix:"ngFix",done:"ngFixed"}};
function noteProbs(rec,kind){
  const f=NOTE_FIELDS[kind]||NOTE_FIELDS.daily;
  /* ชื่อข้อ: ใบ Daily เก็บติดมากับ item อยู่แล้ว · ใบ PM ไม่เก็บ ต้องไปหยิบจาก PM_CHECKLISTS */
  const cl=kind==="pm"?((typeof PM_CHECKLISTS!=="undefined"&&PM_CHECKLISTS[rec&&rec.machine])||[]):[];
  return ((rec&&rec.items)||[]).map((it)=>{
    const prob=String(it[f.prob]||"").trim(), fix=String(it[f.fix]||"").trim();
    const inote=String(it.note||"").trim();     // ฝั่ง PM มีช่อง "หมายเหตุ (ถ้ามี)" รายข้ออีกช่อง
    if(!prob&&!fix&&!it[f.done]&&!inote)return null;
    const name=String(it.item||(cl.find((x)=>String(x.no)===String(it.no))||{}).name||"").trim();
    return {no:it.no,name,prob:prob||inote,fix,done:!!it[f.done],plain:!prob&&!fix&&!!inote};
  }).filter(Boolean);
}
/* หัวบรรทัดของปัญหาแต่ละข้อ
 * ⚠ ข้อความ "ปัญหาที่พบ" ที่ระบบเติมให้อัตโนมัติ (prob.js) ขึ้นต้นด้วยชื่อข้อหรือเลขข้ออยู่แล้ว
 *   เติม "ข้อ N. ชื่อข้อ" ทับไปดื้อ ๆ จะได้ "ข้อ 2. 2. ตรวจสอบ Guide Lock Jig = 9..." อ่านแล้วสะดุด */
function noteHead(p){
  const nm=String(p.name||"").trim(), t=String(p.prob||"—");
  if(t.indexOf(String(p.no)+".")===0)return t;              // ขึ้นต้นด้วยเลขข้อเองแล้ว
  if(nm&&t.indexOf(nm)===0)return `ข้อ ${p.no}. ${t}`;      // ขึ้นต้นด้วยชื่อข้อ เติมแค่เลข
  return (nm?`ข้อ ${p.no}. ${nm}\n`:`ข้อ ${p.no}\n`)+t;      // เขียนเองล้วน ๆ ใส่หัวให้ครบ
}
const noteHas=(rec,kind)=>!!(rec&&(String(rec.note||"").trim()||noteProbs(rec,kind).length));
function noteTag(rec,kind){
  if(!noteHas(rec,kind))return"";
  const nP=noteProbs(rec,kind).length;
  return `<button type="button" class="mx-note" data-nid="${rec.id}" data-nkind="${kind}"
    title="${nP?`มีปัญหาที่พบ ${nP} ข้อ`:"มีบันทึกเพิ่มเติม"} — กดเพื่ออ่าน">📝</button>`;
}
/* รูปทั้งใบ (ก่อน + หลังแก้ไข) พร้อมป้ายรายรูป
 * ⚠ ใช้ shotsOfRec() ตรง ๆ ไม่ได้ — มันเอาแต่ images ไม่เอา imagesAfter
 *   กล่องนี้ต้องเห็นรูป "หลังแก้ไข" ด้วย ไม่งั้นกดอ่านปัญหาแล้วไม่เห็นหลักฐานว่าแก้ไปยังไง */
function noteShots(rec,who){
  const src=[],cap=[];
  ((rec&&rec.items)||[]).forEach((it)=>{
    (it.images||[]).forEach((f)=>{src.push(shotSrc(f));cap.push(shotCap(it,who));});
    (it.imagesAfter||[]).forEach((f)=>{src.push(shotSrc(f));cap.push(shotCap(it,who)+" · หลังแก้ไข");});
  });
  return {src,cap};
}
function openNoteBox(id,kind){
  const rec=(kind==="pm"?(PM_RECORDS||[]):allRecords).find((r)=>String(r.id)===String(id));
  if(!rec)return;
  const m=machineMap[rec.machine]||{name:rec.machine};
  const when=kind==="pm"?`${TH_MONTHS[(rec.month||1)-1]} ${(rec.year||0)+543}`:fmtDate(rec.date);
  const probs=noteProbs(rec,kind);
  const ph=noteShots(rec,m.name);
  /* ข้อความในกล่องนี้ต้องเป็นชุดเดียวกับที่ช่างกรอกไว้ในใบเป๊ะ — ไม่ย่อ ไม่เรียบเรียงใหม่
   * ใช้ items (การ์ดอำพันของ ui.js) ข้อละใบ ไม่ยัดรวมเป็นก้อนข้อความเดียว เหมือนฝั่ง fixture */
  niceAlert({
    icon:"📝",
    title:probs.length?`ปัญหาที่พบ ${probs.length} ข้อ · ${m.name} ${when}`
                      :`บันทึกเพิ่มเติม · ${m.name} ${when}`,
    message:rec.note?`หมายเหตุ: ${rec.note}`:"",
    items:probs.map((p)=>noteHead(p)
      +(p.plain?"":`\n➜ ${p.fix||"—"}${p.done?"   ✅ แก้เสร็จแล้ว":"   ⏳ ยังแก้ไม่เสร็จ"}`)),
    imgs:ph.src, imgsCap:ph.cap, imgsLabel:"ดูรูปทั้งใบ",
  });
}
function bindNoteTags(root){
  (root||document).querySelectorAll(".mx-note").forEach((b)=>{
    b.onclick=(e)=>{ e.stopPropagation(); openNoteBox(b.dataset.nid,b.dataset.nkind); };
  });
}

function showRecordDetail(id){
  const e=allRecords.find((r)=>r.id===id);
  if(!e)return;
  const m=machineMap[e.machine]||{name:e.machine,color:"#888"};
  const ng=countNG(e), done=countDone(e), total=(e.items||[]).length;
  $("dayTitle").textContent=`${m.name} · ${fmtDate(e.date)}`;
  const itemsHtml=(e.items||[]).map((it)=>{
    let badge;
    if(it.result==="X") badge=`<span class="res-ng">X</span>`;
    else if(it.result==="O") badge=`<span class="res-ok">O</span>`;
    else if(it.result) badge=`<span class="res-sym">${escapeHtml(it.result)}</span>`;
    else if(it.value) badge=`<span class="res-val">●</span>`;
    else badge=`<span class="res-none">·</span>`;
    return `<div class="day-item">${badge}<span class="day-item-name">${escapeHtml(it.item||"")}</span>${it.value?`<span class="day-item-val">${escapeHtml(it.value)}</span>`:""}${dayProbLine(it,m.name)}</div>`;
  }).join("");
  $("dayBody").innerHTML=`<div class="day-rec" style="border-left-color:${m.color}">
    <div class="day-rec-summary" style="margin-bottom:8px">ตรวจ ${done}/${total}${done<total?` · <b class="incomplete-tag">⚠ ไม่ครบ</b>`:""}${ng?` · <b style="color:#dc2626">ผิดปกติ ${ng}</b>`:""}</div>
    <div class="day-items">${itemsHtml}</div>
    ${e.note?`<div class="day-rec-note">หมายเหตุ: ${escapeHtml(e.note)}</div>`:""}
    <div class="day-rec-op">ผู้บันทึก: ${escapeHtml(e.operator||"-")}</div>
    <div class="day-rec-approve ${e.approved_by?"is-approved":""}">
      ${e.approved_by
        ? `<span class="appr-badge">✓ Approve แล้ว</span> <span class="appr-by">โดย ${escapeHtml(e.approved_by)} (${fmtDateTime(e.approved_at)})</span> <button class="appr-undo2" data-id="${e.id}">ยกเลิก</button>`
        : `<button class="appr-btn2" data-id="${e.id}">✓ Approve (หัวหน้า)</button>`}
    </div>
  </div>`;
  $("dayBody").querySelectorAll(".appr-btn2").forEach((b)=>{b.onclick=async()=>{await approveFromTable(+b.dataset.id,false);showRecordDetail(id);};});
  $("dayBody").querySelectorAll(".appr-undo2").forEach((b)=>{b.onclick=async()=>{await approveFromTable(+b.dataset.id,true);showRecordDetail(id);};});
  $("dayAdd").style.display="none";
  $("dayModal").classList.remove("hidden");
}

function openDayModal(ymd){
  const canEdit=!zoneReadOnly()&&(currentRole==="member"||currentRole==="leader"||currentRole==="admin");
  $("dayAdd").style.display=canEdit?"":"none";
  const d=new Date(ymd+"T00:00:00");
  $("dayTitle").textContent=`${d.getDate()} ${TH_MONTHS[d.getMonth()]} ${d.getFullYear()+543}`;
  const evs=zRecords().filter((r)=>r.date===ymd);   // เฉพาะพื้นที่ที่กำลังดูอยู่
  if(evs.length===0){
    $("dayBody").innerHTML=`<div class="day-empty">ไม่มีการตรวจเช็คในวันนี้</div>`;
  }else{
    $("dayBody").innerHTML=evs.map((e)=>{
      const m=machineMap[e.machine]||{name:e.machine,color:"#888"};
      const ng=countNG(e), done=countDone(e), total=(e.items||[]).length;
      const itemsHtml=(e.items||[]).map((it)=>{
        let badge;
        if(it.result==="X") badge=`<span class="res-ng">X</span>`;
        else if(it.result==="O") badge=`<span class="res-ok">O</span>`;
        else if(it.result) badge=`<span class="res-sym">${escapeHtml(it.result)}</span>`;
        else if(it.value) badge=`<span class="res-val">●</span>`;
        else badge=`<span class="res-none">·</span>`;
        // ป้ายบอกว่ารูปเป็นของข้อไหน — เปิดจากปฏิทินแล้วไม่งั้นแยกไม่ออก (หน้างานทัก 7 ก.ย. 2026)
        return `<div class="day-item">${badge}<span class="day-item-name">${escapeHtml(it.item||"")}</span>${it.value?`<span class="day-item-val">${escapeHtml(it.value)}</span>`:""}${dayShots(it.images,shotCap(it,m.name))}${dayProbLine(it,m.name)}</div>`;
      }).join("");
      const recCaps=shotsOfRec(e,m.name);   // รูปทั้งใบ + ป้ายรายรูป ไว้กดดูรวดเดียวจากหัวการ์ด
      const recShots=recCaps.src;
      /* เครื่องเดียวกันโผล่มากกว่า 1 ใบในวันนี้ = ใบซ้ำ ติดป้ายให้เห็นตั้งแต่หัวการ์ด
       * หน้าต่างนี้คือที่เดียวที่เห็นใบซ้ำครบทุกใบ (ตารางเครื่องโชว์ได้ใบเดียว) */
      const sameMc=evs.filter((x)=>x.machine===e.machine);
      const dupTag=sameMc.length>1
        ? `<span class="day-rec-dup" title="เครื่องนี้มี ${sameMc.length} ใบในวันเดียวกัน — ตอน Export จะเขียนทับกัน">⚠ ใบซ้ำ ${sameMc.indexOf(e)+1}/${sameMc.length}</span>` : "";
      return `<div class="day-rec collapsed${sameMc.length>1?" day-rec-isdup":""}" style="border-left-color:${m.color}" data-id="${e.id}">
        <div class="day-rec-top day-rec-toggle">
          <span class="day-rec-caret">▼</span>
          <span class="day-rec-machine" style="color:${m.color}">${m.name}</span>
          ${dupTag}
          ${noteTag(e,"daily")}
          <span class="day-rec-summary">ตรวจ ${done}/${total}${done<total?` · <b class="incomplete-tag">⚠ ไม่ครบ</b>`:""}${ng?` · <b style="color:#dc2626">ผิดปกติ ${ng}</b>`:""}</span>
          ${shotCountTag(recShots,"ดูรูปทั้งใบของเครื่องนี้",recCaps.cap)}
        </div>
        <div class="day-rec-collapse">
          <div class="day-items">${itemsHtml}</div>
          ${e.note?`<div class="day-rec-note">หมายเหตุ: ${escapeHtml(e.note)}</div>`:""}
          <div class="day-rec-op">ผู้บันทึก: ${escapeHtml(e.operator||"-")}${e.updated_by&&e.updated_at!==e.created_at?` · แก้ล่าสุด: ${escapeHtml(e.updated_by)} (${fmtDateTime(e.updated_at)})`:""}</div>
          <div class="day-rec-approve ${e.approved_by?"is-approved":""}">
            ${e.approved_by
              ? `<span class="appr-badge">✓ Approve แล้ว</span> <span class="appr-by">โดย ${escapeHtml(e.approved_by)} (${fmtDateTime(e.approved_at)})</span> <button class="appr-undo" data-id="${e.id}">ยกเลิก</button>`
              : `<button class="appr-btn" data-id="${e.id}">✓ Approve (หัวหน้า)</button>`}
          </div>
          <div class="day-rec-actions"><button class="row-edit" data-id="${e.id}">แก้ไข</button></div>
        </div>
      </div>`;
    }).join("");
    bindNoteTags($("dayBody"));   // ⚠ ต้องผูกก่อนตัวย่อ/ขยาย ไม่งั้นกด 📝 แล้วการ์ดพับแทน
    // กดหัวการ์ดเพื่อย่อ/ขยาย
    $("dayBody").querySelectorAll(".day-rec-toggle").forEach((h)=>{
      h.onclick=(ev)=>{ if(ev.target.closest(".row-edit"))return; h.closest(".day-rec").classList.toggle("collapsed"); };
    });
    $("dayBody").querySelectorAll(".row-edit").forEach((b)=>{b.onclick=(ev)=>{ev.stopPropagation();$("dayModal").classList.add("hidden");openModal(+b.dataset.id);};});
    $("dayBody").querySelectorAll(".appr-btn").forEach((b)=>{b.onclick=(ev)=>{ev.stopPropagation();approveRecord(+b.dataset.id,false,ymd);};});
    $("dayBody").querySelectorAll(".appr-undo").forEach((b)=>{b.onclick=(ev)=>{ev.stopPropagation();approveRecord(+b.dataset.id,true,ymd);};});
  }
  $("dayAdd").onclick=()=>{$("dayModal").classList.add("hidden");openModal(null,ymd);};
  $("dayModal").classList.remove("hidden");
}

/* ---------- Records table ---------- */
/* ===== PM รายเดือน ===== */
let PM_CHECKLISTS={}, PM_GUIDES={}, PM_RECORDS=[], PM_MACHINES=[], pmInited=false;
let pmDefDate=()=>"";   // วันที่ตั้งต้นของ popup ที่เปิดอยู่ (ตั้งค่าใน openPmModal)
const PM_MONTHS=["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
async function initPmView(){
  if(!pmInited){
    await ensurePmData(0);   // checklist + รายชื่อเครื่อง PM (รวมเครื่องที่มีเฉพาะ PM เช่น Flip) + รูปคู่มือ
    // เติม dropdown เครื่อง (เฉพาะเครื่องที่มี PM checklist)
    const codes=Object.keys(PM_CHECKLISTS);
    $("pmMachine").innerHTML=`<option value="ALL">ทุกเครื่อง (ตารางรวม)</option>`+
      zPmMachines(codes).map((m)=>`<option value="${m.code}">${escapeHtml(m.name)}</option>`).join("");
    const nowY=new Date().getFullYear();
    $("pmYear").innerHTML=[nowY-1,nowY,nowY+1].map((y)=>`<option value="${y}"${y===nowY?" selected":""}>${y+543}</option>`).join("");
    $("pmMachine").onchange=renderPm; $("pmYear").onchange=renderPm;
    if($("pmSave"))$("pmSave").onclick=savePmRecord;
    if($("pmExport"))$("pmExport").onclick=exportPm;
    if($("pmExportBook"))$("pmExportBook").onclick=()=>exportPmBook($("pmYear").value);
    pmInited=true;
  }
  renderPm();
}
// เตือนถ้าไฟล์ฟอร์ม PM ไม่ตรงกับที่ระบบรู้จัก (Export จะลงผิดช่อง)
async function checkPmForm(){
  const box=$("pmFormWarn"); if(!box)return;
  let s; try{ s=await api("/api/pm/form-check"); }catch{ return; }
  if(!s||s.state==="ok"||s.state==="pending"){ box.classList.add("hidden"); return; }
  const msg=s.state==="no-template"
    ? `ไม่พบไฟล์ฟอร์ม PM ในโฟลเดอร์ templates_low — ปุ่ม "ฟอร์มจริง" จะใช้ไม่ได้`
    : `ไฟล์ฟอร์ม PM ไม่ตรงกับที่ระบบรู้จัก ${(s.problems||[]).length} จุด — Export อาจลงผิดช่อง<br>
       <small>${(s.problems||[]).slice(0,5).map(escapeHtml).join("<br>")}</small>`;
  box.innerHTML=`⚠ ${msg}`;
  box.classList.remove("hidden");
}
/* ---------- การ์ดสรุป PM เดือนนี้ ---------- */
function renderPmSummary(year){
  const box=$("pmSummary"); if(!box)return;
  const now=new Date();
  // ถ้าดูปีปัจจุบัน = สรุปเดือนนี้ · ถ้าดูปีอื่น = สรุปเดือน ธ.ค. ของปีนั้น
  const mo=(now.getFullYear()===+year)?now.getMonth()+1:12;
  const codes=Object.keys(PM_CHECKLISTS||{});
  const rows=zPmMachines(codes).map((m)=>{
    const rec=PM_RECORDS.find((r)=>r.machine===m.code&&r.year===+year&&r.month===mo);
    const {done,total}=pmProgressOf(m.code,rec,mo);
    const full=total&&done>=total;
    return {...m,done,total,rec,full,approved:!!(rec&&rec.approved_by)};
  });
  const full=rows.filter((r)=>r.full);
  const none=rows.filter((r)=>!r.done);
  const part=rows.filter((r)=>r.done&&!r.full);
  const wait=rows.filter((r)=>r.done&&!r.approved);
  const card=(cls,num,label,sub,act)=>`<div class="pmsum-card ${cls}" ${act?`data-act="${act}"`:""}>
    <div class="pmsum-num">${num}</div><div class="pmsum-label">${label}</div>
    ${sub?`<div class="pmsum-sub">${sub}</div>`:""}</div>`;
  const names=(list)=>list.slice(0,4).map((r)=>escapeHtml(r.name)).join(", ")+(list.length>4?` +${list.length-4}`:"");
  box.innerHTML=`<div class="pmsum-head">สรุป PM ${PM_MONTHS[mo-1]} ${(+year)+543}</div>
    <div class="pmsum-grid">
      ${card("ok",`${full.length}/${rows.length}`,"เครื่องที่ทำครบ",full.length===rows.length?"ครบทุกเครื่อง 🎉":"")}
      ${card("bad",none.length,"ยังไม่ได้เริ่ม",none.length?names(none):"—","none")}
      ${card("warn",part.length,"ทำแล้วแต่ไม่ครบ",part.length?names(part):"—","part")}
      ${card("pend",wait.length,"รออนุมัติ",wait.length?names(wait):"—","wait")}
      ${card("ng",`<span id="pmNgCount">—</span>`,"สิ่งผิดปกติที่ยังไม่แก้","กดดูรายการ","ng")}
    </div>`;
  loadPmIssueCount();
  // คลิกการ์ด -> เปิดเครื่องแรกในกลุ่มนั้น (การ์ดผิดปกติ -> เปิดรายการ)
  box.querySelectorAll(".pmsum-card[data-act]").forEach((el)=>{
    el.onclick=()=>{
      if(el.dataset.act==="ng")return showPmIssues();
      const g={none,part,wait}[el.dataset.act]||[];
      if(!g.length)return;
      openPmModal(g[0].code,mo,+year);
    };
  });
}
/* ---------- รายการสิ่งผิดปกติที่เจอตอนทำ PM ---------- */
async function loadPmIssueCount(){
  const el=$("pmNgCount"); if(!el)return;
  try{ const list=await api("/api/pm/issues"); el.textContent=list.length; }catch{ el.textContent="—"; }
}
async function showPmIssues(){
  let list=[]; try{ list=await api("/api/pm/issues"); }catch(e){ loadFail("ปัญหาจากใบ PM",e); }
  const canEdit=(currentRole==="member"||currentRole==="leader"||currentRole==="admin");
  const box=document.createElement("div");
  box.className="nice-modal";
  const rows=list.length?list.map((x)=>`<div class="pmiss" data-mc="${x.machine}" data-y="${x.year}" data-m="${x.month}" data-no="${x.no}">
      <div class="pmiss-top">
        <span class="pmiss-mc">${escapeHtml(x.name)}</span>
        <span class="pmiss-when">${PM_MONTHS[x.month-1]} ${x.year+543}</span>
      </div>
      <div class="pmiss-item">${x.no}. ${escapeHtml(x.item)}</div>
      ${x.note?`<div class="pmiss-note">${escapeHtml(x.note)}</div>`:""}
      <div class="pmiss-foot">
        <span>โดย ${escapeHtml(x.by||"-")}${x.at?" · "+fmtDateTime(x.at):""}</span>
        ${canEdit?`<button class="pmiss-fix">✓ แก้แล้ว</button>`:""}
        <button class="pmiss-open">เปิดดู →</button>
      </div>
    </div>`).join(""):`<div class="rec-empty" style="padding:26px">ไม่มีสิ่งผิดปกติค้างอยู่ 🎉</div>`;
  box.innerHTML=`<div class="nice-card" style="max-width:560px">
    <div class="nice-head"><span class="nice-icon">⚠️</span><span class="nice-title">สิ่งผิดปกติที่ยังไม่แก้ (${list.length})</span></div>
    <div class="pmiss-wrap">${rows}</div>
    <div class="nice-btns"><button class="nice-cancel">ปิด</button></div>
  </div>`;
  document.body.appendChild(box);
  const close=()=>box.remove();
  box.querySelector(".nice-cancel").onclick=close;
  box.onclick=(e)=>{if(e.target===box)close();};
  box.querySelectorAll(".pmiss-open").forEach((b)=>{
    b.onclick=()=>{ const d=b.closest(".pmiss").dataset; close(); openPmModal(d.mc,+d.m,+d.y); };
  });
  box.querySelectorAll(".pmiss-fix").forEach((b)=>{
    b.onclick=async()=>{
      const d=b.closest(".pmiss").dataset;
      b.disabled=true; b.textContent="กำลังบันทึก…";
      const r=await api("/api/pm/issue-fixed",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({machine:d.mc,year:+d.y,month:+d.m,no:+d.no,fixed:true})});
      if(r&&r.ok){ b.closest(".pmiss").remove(); loadPmIssueCount(); }
      else { b.disabled=false; b.textContent="✓ แก้แล้ว"; niceAlert({title:"บันทึกไม่สำเร็จ",message:(r&&r.error)||"ลองใหม่อีกครั้ง"}); }
    };
  });
}
async function renderPm(){
  // โซนที่ยังไม่ได้ใส่เครื่อง PM — บอกให้ชัดแทนหน้าว่างเปล่า
  const pmWrap=document.querySelector("#view-pm .pm-wrap");
  if(!zPmMachines(Object.keys(PM_CHECKLISTS||{})).length){
    if($("pmSummary"))$("pmSummary").innerHTML="";
    if(pmWrap)pmWrap.innerHTML=`<div class="zone-empty">
      <div class="ze-ic">🏗️</div>
      <div class="ze-title">${escapeHtml((zoneInfo(currentZone).name||currentZone).toUpperCase())} ยังไม่มีเครื่อง PM</div>
      ${zoneEmptyAdd("pm")}
    </div>`;
    return;
  }
  checkPmForm();
  const year=$("pmYear").value;
  PM_RECORDS=await api("/api/pm/records?year="+year);
  const mc=$("pmMachine").value;
  const wrap=document.querySelector("#view-pm .pm-wrap");
  renderPmSummary(year);
  if(mc==="ALL"){ wrap.innerHTML=renderPmOverview(+year); bindPmOverview();
    const sc=wrap.querySelector(".pm-scroll"); scrollColIntoView(sc,sc&&sc.querySelector("th.pm-mo-cur"),"th.pm-mc-col"); }
  else { wrap.innerHTML=renderPmMachine(mc,+year); }
}
// ตารางรวม: แถว=เครื่อง, คอลัมน์=12 เดือน
function renderPmOverview(year){
  const codes=Object.keys(PM_CHECKLISTS);
  const mcList=zPmMachines(codes);
  const recOf=(code,mo)=>PM_RECORDS.find((r)=>r.machine===code&&r.year===year&&r.month===mo);
  const cell=(code,mo)=>{
    const rec=recOf(code,mo);
    if(!rec){ return `<td class="pm-cell pm-empty" data-mc="${code}" data-mo="${mo}" title="ยังไม่ได้ทำ">·</td>`; }
    const {done,total}=pmProgressOf(code,rec,mo);
    let cls="pm-cell",lbl;
    if(done>=total&&total){ cls+=" pm-full"; lbl=rec.approved_by?"✓✓":"✓"; }
    else if(done>0){ cls+=" pm-partial"; lbl=`${done}/${total}`; }
    else { cls+=" pm-empty"; lbl="·"; }
    return `<td class="${cls}" data-mc="${code}" data-mo="${mo}" title="${done}/${total} รายการ${rec.approved_by?" · อนุมัติแล้ว":""}">${lbl}</td>`;
  };
  let html=`<div class="pm-legend-bar"><span><b class="pm-full-t">✓</b> ครบ</span><span><b class="pm-partial-t">3/5</b> บางส่วน</span><span><b>·</b> ยังไม่ทำ</span><span><b class="pm-full-t">✓✓</b> อนุมัติแล้ว</span> · คลิกช่องเพื่อดูตารางที่เช็ค · บันทึก PM ที่ปุ่ม + บันทึกการตรวจเช็ค</div>`;
  html+=`<div class="pm-scroll"><table class="pm-table"><thead><tr><th class="pm-mc-col">เครื่องจักร</th>`;
  const nowY=new Date().getFullYear(), nowM=new Date().getMonth()+1;
  PM_MONTHS.forEach((m,i)=>html+=`<th class="pm-mo${year===nowY&&i+1===nowM?" pm-mo-cur":""}">${m}</th>`);
  html+=`</tr></thead><tbody>`;
  mcList.forEach((m)=>{
    html+=`<tr><td class="pm-mc-col" style="border-left:4px solid ${m.color}">${escapeHtml(m.name)}<span class="pm-mc-cnt">${(PM_CHECKLISTS[m.code]||[]).length} รายการ</span></td>`;
    for(let mo=1;mo<=12;mo++)html+=cell(m.code,mo);
    html+=`</tr>`;
  });
  /* แถว "อนุมัติทั้งเดือน" ของทุกเครื่อง (ใส่ไว้เช้า 30 ก.ย. 2026) เอาออกบ่ายวันเดียวกัน — หน้างานวางกติกาใหม่
   * "ต้องให้ leader and super เข้าไปที่เครื่องแล้วกด approve ในแต่ละเครื่อง" · อนุมัติ PM ได้ที่ปุ่ม ✓ Approve ทั้งปี
   * ของหน้าเครื่องเดียว (เลือกเครื่องด้านบน) และ Approve รายเดือนบนการ์ด ส่วน approveAllPm({machine:"ALL"}) ไม่มีใครเรียกแล้ว */
  html+=`</tbody></table></div>`;
  return html;
}
function bindPmOverview(){
  document.querySelectorAll(".pm-cell").forEach((c)=>{
    c.onclick=()=>gotoPmMatrix(c.dataset.mc,+c.dataset.mo,+$("pmYear").value);
  });
}
/* หน้า PM Preventive: กดช่อง/การ์ดเดือน = ไปดู "ตารางที่เช็คแล้ว" ของเครื่องนั้น (รายการทั้งหมด → PM) — 5 ต.ค. 2026
 * หน้างาน: "ไหนๆ ก็กด PM ได้จากการบันทึกการตรวจเช็ค ... เมื่อกดที่ช่องก็ให้ไปดูตารางที่เช็คแทน ดีกว่ามากดแล้วกรอกค่าใหม่"
 * บันทึกใบใหม่ = ปุ่ม "+ บันทึกการตรวจเช็ค" → PM (#pmAddBtn / #addBtn) · แก้ใบเดิม = กดช่องในตารางนั้น (ยังเปิดใบ PM ได้)
 * ⚠ ต้อง ensurePmData ก่อน syncRecMachineOpts — เครื่องเฉพาะ PM (FLIP) ไม่มี option จะตั้ง .value ไม่ติด (บั๊กเดิม 30 ก.ย.) */
async function gotoPmMatrix(code,mo,year){
  year=year||new Date().getFullYear();
  await ensurePmData(year);
  recType="pm";
  $("recTypeDaily").classList.remove("active");
  $("recTypePm").classList.add("active");
  if($("recMachineQ"))$("recMachineQ").value="";
  syncRecMachineOpts();
  $("recYear").value=String(year);
  $("recMachine").value=code;
  $("recMonth").value=mo?String(mo):"";
  const nav=document.querySelector('.nav-item[data-view="records"]');
  if(nav)nav.click(); else renderRecords();
  // ตารางวาดแบบ async — รอคอลัมน์เดือนที่เลือกโผล่ แล้วเลื่อนตารางไปให้เห็น (ธ.ค. อยู่ขวาสุด จอโน้ตบุ๊กมองไม่เห็น)
  if(mo)for(let i=0;i<30;i++){
    await new Promise((r)=>setTimeout(r,100));
    const th=document.querySelector("#view-records .mx-date-sel");
    if(th){ th.scrollIntoView({inline:"center",block:"nearest"}); break; }
  }
}
// มุมมองเครื่องเดียว: การ์ด 12 เดือน
function renderPmMachine(code,year){
  const m=machineMap[code]||{name:code,color:"#888"};
  const items=PM_CHECKLISTS[code]||[];
  const lead=canApproveUI();
  let html=`<div class="pm-mc-head"><span class="mx-title" style="color:${m.color}">${escapeHtml(m.name)}</span><span class="mx-sub">${items.length} รายการ PM</span>
    ${lead?`<button type="button" class="mini-btn mini-ok pm-appr-btn pm-dash pm-appr-year" data-mc="${escapeHtml(code)}" title="อนุมัติทุกเดือนที่ทำแล้วของเครื่องนี้ในปีนี้">✓ Approve ทั้งปี</button>`:""}</div>`;
  html+=`<div class="rec-cards">`;
  for(let mo=1;mo<=12;mo++){
    const rec=PM_RECORDS.find((r)=>r.machine===code&&r.year===year&&r.month===mo);
    const {done,total}=pmProgressOf(code,rec,mo);
    const pct=total?Math.round(done/total*100):0;
    html+=`<div class="pm-mo-card" data-mc="${code}" data-mo="${mo}">
      <div class="pm-mo-name">${PM_MONTHS[mo-1]}</div>
      <div class="pm-mo-bar"><div class="pm-mo-fill" style="width:${pct}%;background:${pct>=100?'#16a34a':pct>0?'#f59e0b':'#e2e8f0'}"></div></div>
      <div class="pm-mo-stat">${done}/${total} รายการ${rec&&rec.approved_by?' · <span class="pm-appr">✓ อนุมัติ</span>':''}</div>
      ${lead&&rec&&!pmNothingDoneUI(rec)?(rec.approved_by
        ?`<button type="button" class="pm-appr-btn pm-reject pm-card-btn" data-id="${rec.id}" title="ถอนอนุมัติ (โดย ${escapeHtml(rec.approved_by)})">REJECT</button>`
        :`<button type="button" class="pm-appr-btn pm-card-btn pm-card-ok" data-id="${rec.id}">Approve</button>`):""}
    </div>`;
  }
  html+=`</div>`;
  setTimeout(()=>{
    document.querySelectorAll(".pm-mo-card").forEach((c)=>c.onclick=()=>gotoPmMatrix(c.dataset.mc,+c.dataset.mo,year));
    // ปุ่มบนการ์ด — กันคลิกทะลุไปเปิดใบ
    document.querySelectorAll(".pm-card-btn").forEach((b)=>b.onclick=(e)=>{ e.stopPropagation(); approvePmRecord(+b.dataset.id,b.classList.contains("pm-reject"),year); });
    document.querySelectorAll(".pm-appr-year").forEach((b)=>b.onclick=()=>approveAllPm({year,month:0,machine:b.dataset.mc,btn:b}));
  },0);
  return html;
}
let pmEditMc="", pmEditMo=0, pmEditYear=0;
/* updated_at ของใบ PM ตอนที่ "เปิด" มา ("" = ยังไม่มีใบ) — server ใช้จับว่ามีคนบันทึกคั่นกลาง
 * ⚠ ต้องจำไว้ตอนเปิด ห้ามอ่านจาก PM_RECORDS ตอนกดบันทึก: SSE รีเฟรช PM_RECORDS ระหว่างกรอกได้
 *   ถ้าอ่านตอนบันทึกจะได้ของคนที่แก้คั่นกลางมา แล้วด่านกันทับกลายเป็นผ่านเสมอ */
let pmEditBase="";
// โหลดข้อมูล PM ที่จำเป็น (เผื่อเปิดจากปฏิทิน/รายการทั้งหมด ที่ยังไม่เคยเข้าแท็บ PM)
async function ensurePmData(year){
  if(!Object.keys(PM_CHECKLISTS||{}).length){ try{ PM_CHECKLISTS=await api("/api/pm/checklists"); }catch(e){ loadFail("รายการ PM",e); } }
  if(!PM_MACHINES.length){
    try{
      PM_MACHINES=await api("/api/pm/machines");
      // เครื่องที่มีเฉพาะใน PM (เช่น Flip) ไม่มีใน machineMap ของ Daily -> เติมเข้าไปให้ชื่อ/สีใช้ได้ทุกที่
      PM_MACHINES.forEach((m)=>{ if(!machineMap[m.code])machineMap[m.code]=m; });
    }catch{ PM_MACHINES=MACHINES.filter((m)=>PM_CHECKLISTS[m.code]); }
  }
  if(!Object.keys(PM_GUIDES||{}).length){ try{ PM_GUIDES=await api("/api/pm/guides"); }catch{ PM_GUIDES={}; } }
  if(year){ try{ PM_RECORDS=await api("/api/pm/records?year="+year); }catch(e){ loadFail("ใบ PM",e); } }
}
/* ---- กติกาการนับว่า "ทำครบ" ของ PM (ใช้ร่วมกันทุกหน้า) ----
 * · งานรายปีล้วน (เช่น Calibrate Loadcell) นับเฉพาะเดือนที่ฟอร์มเปิดให้กรอก
 * · 1 ข้อจะถือว่าเรียบร้อย ต้องทำงานหลักครบ + ข้อย่อยครบทุกอัน
 * · ใส่ "-" (เดือนนี้ไม่ได้เช็ค) ก็ถือว่าจัดการแล้ว */
/* ข้อที่ฟอร์ม "ถมสีทึบ" เดือนนี้ไว้ = เดือนนี้ไม่ต้องเช็ค (เช่น AOI UV ข้อ 6 ทำ มิ.ย./ธ.ค.)
 * ในใบเขียนความถี่ว่า Monthly เหมือนข้ออื่น ความจริงอยู่ที่ช่องที่ถมเท่านั้น
 * ถ้าไม่กันไว้ ระบบจะทวงให้เช็คทุกเดือนทั้งที่ฟอร์มไม่ได้เว้นช่องให้กรอก */
function pmMonthBlocked(def,month){
  return !!(def&&Array.isArray(def.months)&&def.months.length&&!def.months.includes(+month));
}
// ป้ายความถี่ที่อ่านออกจากเดือนที่ฟอร์มเปิดให้ — 2 เดือน = ทุก 6 เดือน, 4 เดือน = ทุก 3 เดือน
function pmMonthsLabel(months){
  const n=(months||[]).length;
  return n===1 ? "ปีละครั้ง" : n&&12%n===0 ? `ทุก ${12/n} เดือน` : "เฉพาะบางเดือน";
}
const pmMonthsText=(months)=>(months||[]).map((m)=>PM_MONTHS[m-1]).join(", ");
// งานหลักของข้อต้องทำเดือนนี้ไหม (รอบเดือน + งานรายปีล้วน) — คู่กับ pmMainDue() ใน server.js
function pmMainDue(def,month){
  if(pmMonthBlocked(def,month))return false;
  return !(def&&def.yearly&&def.yearly.only&&+def.yearly.month!==+month);
}
/* ข้อย่อยลำดับ i ต้องทำเดือนนี้ไหม (16 ต.ค. 2026) — ตั้งรอบของตัวเองในหน้าแก้รายการ (def.subMonths) ใช้ของตัวเอง
 * ไม่ได้ตั้ง = ตามข้อหลัก · คู่กับ pmSubDue() ใน server.js */
function pmSubDue(def,i,month){
  const m=def&&def.subMonths&&def.subMonths[i];
  return Array.isArray(m)&&m.length?m.includes(+month):pmMainDue(def,month);
}
// ข้อนี้มีอะไรต้องทำเดือนนี้ไหม (งานหลัก หรือข้อย่อยตัวใดตัวหนึ่ง)
function pmItemCounted(def,month){
  return pmMainDue(def,month)||(Array.isArray(def&&def.subs)?def.subs:[]).some((_,i)=>pmSubDue(def,i,month));
}
function pmItemOK(def,s,month){
  if(!s)return false;
  const mainOK=(month!=null&&!pmMainDue(def,month))||s.skip||(def.freq==="weekly"
    ?(Array.isArray(s.weeks)&&s.weeks.length&&s.weeks.every(Boolean))
    :!!s.done);
  if(!mainOK)return false;
  const subs=Array.isArray(def.subs)?def.subs:[];
  const ss=Array.isArray(s.subs)?s.subs:[];
  return subs.every((_,i)=>{ const x=ss[i]||{}; return (month!=null&&!pmSubDue(def,i,month))||!!(x.done||x.skip); });
}
// ความคืบหน้าของ 1 record -> {done,total}
function pmProgressOf(code,rec,month){
  const defs=(PM_CHECKLISTS[code]||[]).filter((d)=>pmItemCounted(d,month));
  const byNo={}; (((rec&&rec.items)||[])).forEach((i)=>{byNo[String(i.no)]=i;});
  let done=0;
  defs.forEach((d)=>{ if(pmItemOK(d,byNo[String(d.no)],month))done++; });
  return {done,total:defs.length};
}
// รูปคู่มือของข้อนั้นๆ (เหมือน Daily)
function pmImagesForItem(code,no){
  const imgs=((PM_GUIDES||{})[code]||[]).filter((g)=>String(g.itemNo)===String(no));
  if(!imgs.length)return "";
  return `<div class="pm-item-imgs">`+imgs.map((g)=>
    `<img src="/uploads/${escapeHtml(g.file)}?v=${g.v||0}" data-cap="${escapeHtml(g.caption||"")}" loading="lazy" title="คลิกดูรูปใหญ่" />`
  ).join("")+`</div>`;
}
async function openPmModal(code,mo,year){
  /* ⚠ ผูกปุ่มบันทึกทุกครั้งที่เปิดใบ (23 ก.ย. 2026) — เดิมผูกใน initPmView() ที่เดียว
   * เปิดใบ PM จากปฏิทินโหมด PM / รายการทั้งหมด / Dashboard ก่อนเคยเข้าหน้า PM = กดบันทึกแล้วเงียบ ไม่มีอะไรเกิดขึ้น */
  if($("pmSave"))$("pmSave").onclick=savePmRecord;
  const y=year||+($("pmYear")&&$("pmYear").value)||new Date().getFullYear();
  await ensurePmData(y);
  pmEditMc=code; pmEditMo=mo; pmEditYear=y;
  const m=machineMap[code]||{name:code};
  const items=PM_CHECKLISTS[code]||[];
  const rec=PM_RECORDS.find((r)=>r.machine===code&&r.year===y&&r.month===mo);
  pmEditBase=(rec&&rec.updated_at)||"";
  const saved={}; if(rec)(rec.items||[]).forEach((it)=>saved[it.no]=it);
  await loadPmCarry(code,y,mo);      // ต้องมาก่อน render ไม่งั้นป้ายเลขค้างไม่ขึ้นรอบแรก
  // รูป "หลังแก้ไข" เข้า SHOTS เป็นข้อปลอมคีย์ after:<เลขข้อ> — ท่าเดียวกับใบ fixture/Daily
  loadShots("pm",[
    ...((rec&&rec.items)||[]),
    ...((rec&&rec.items)||[]).filter((i)=>(i.imagesAfter||[]).length)
      .map((i)=>({no:probAfterKey(i.no),images:i.imagesAfter})),
  ]);
  $("pmTitle").textContent=`PM: ${m.name} — ${PM_MONTHS[mo-1]} ${y+543}`;
  /* 14 ต.ค. 2026: นอกพื้นที่ของบัญชี = อ่านอย่างเดียวเหมือนใบ Daily (เดิมดูแค่ยศ — กรอกได้ทั้งใบแล้วไปโดน 403 ตอนบันทึก) */
  const pmOtherZone=zoneReadOnly();
  const canEdit=!pmOtherZone&&(currentRole==="member"||currentRole==="leader"||currentRole==="admin");
  const WK=[["W1","1-7",1,7],["W2","8-14",8,14],["W3","15-21",15,21],["W4","22-31",22,31]];
  const last=new Date(y,mo,0).getDate();
  const pad=(n)=>String(n).padStart(2,"0");
  const dmin=`${y}-${pad(mo)}-01`, dmax=`${y}-${pad(mo)}-${pad(last)}`;
  pmDefDate=(wi)=>{
    // วันที่ตั้งต้นเวลาติ๊กใหม่: ถ้าเป็นเดือนปัจจุบันใช้วันนี้ ไม่งั้นใช้วันสุดท้ายของช่วงนั้น
    const t=new Date(), sameMonth=(t.getFullYear()===y&&t.getMonth()+1===mo);
    if(wi==null)return sameMonth?toLocalYMD(t):dmax;
    const [,,a,b]=WK[wi]; const end=Math.min(b,last);
    if(sameMonth&&t.getDate()>=a&&t.getDate()<=end)return toLocalYMD(t);
    return `${y}-${pad(mo)}-${pad(end)}`;
  };
  // ปุ่ม "-" = เดือนนี้ไม่ได้เช็ค / ไม่ต้องเช็ค (si = ลำดับข้อย่อย ถ้าเป็นของข้อย่อย)
  const skipBtn=(no,si,on)=>`<button type="button" class="pm-skip ${on?"on":""}" data-no="${no}"${si==null?"":` data-si="${si}"`}
    ${canEdit?"":"disabled"} title="กดเฉพาะเดือนที่ไม่ได้ทำจริง เช่น เครื่องไม่ได้ใช้">–</button>`;
  // ปุ่ม ⚠ = เจอสิ่งผิดปกติในข้อนี้ (กดแล้วมีช่องให้พิมพ์รายละเอียด)
  const ngBtn=(no,on)=>`<button type="button" class="pm-ng ${on?"on":""}" data-no="${no}"
    ${canEdit?"":"disabled"} title="เจอสิ่งผิดปกติในข้อนี้">⚠</button>`;
  const dateInput=(cls,no,wi,val)=>`<input type="date" class="pm-date ${cls}" data-no="${no}"${wi==null?"":` data-wk="${wi}"`}
    value="${escapeHtml(val||"")}" min="${dmin}" max="${dmax}" ${canEdit?"":"disabled"} title="วันที่ทำ (แก้ได้ ใส่ย้อนหลังได้)" />`;
  $("pmChecklist").innerHTML=items.map((it)=>{
    const s=saved[it.no]||{};
    const isWeekly=it.freq==="weekly";
    let checkHtml;
    if(isWeekly){
      const wk=Array.isArray(s.weeks)?s.weeks:[!!s.done,false,false,false];
      const wd=Array.isArray(s.wdates)?s.wdates:[];
      checkHtml=`<div class="pm-weeks">${WK.map((lb,wi)=>
        `<div class="pm-week-cell ${wk[wi]?"cell-on":""}">
          <label class="pm-tg ${wk[wi]?"on":""}">
            <input type="checkbox" class="pm-wk" data-no="${it.no}" data-wk="${wi}" ${wk[wi]?"checked":""} ${canEdit?"":"disabled"}/>
            <span class="pm-tg-box">✓</span><span class="pm-tg-lbl">${lb[0]}<small>${lb[1]}</small></span>
          </label>
          ${dateInput("pm-wdate",it.no,wi,wd[wi]||"")}
        </div>`
      ).join("")}</div>
      <div class="pm-tg-row pm-week-skip">${skipBtn(it.no,null,s.skip)}${ngBtn(it.no,s.ng)}<span class="pm-skip-note">กด – เฉพาะเดือนที่ไม่ได้ทำจริง เช่น เครื่องไม่ได้ใช้</span></div>`;
    }else{
      // ข้อที่ในฟอร์มมีแต่ช่องรายปี (เช่น Calibrate Loadcell) — ติ๊กได้เฉพาะเดือนที่ฟอร์มเปิดให้
      const yOnly=it.yearly&&it.yearly.only;
      const blockM=pmMonthBlocked(it,mo);      // ฟอร์มถมเดือนนี้ไว้ = เดือนนี้ไม่ต้องเช็ค
      const blockY=(yOnly&&(+it.yearly.month!==mo))||blockM;
      checkHtml=`<div class="pm-mon-cell ${s.done?"cell-on":""}">
        <div class="pm-tg-row">
          <label class="pm-tg pm-tg-main ${s.done?"on":""} ${blockY?"pm-tg-off":""}">
            <input type="checkbox" class="pm-cb" data-no="${it.no}" ${s.done?"checked":""} ${canEdit&&!blockY?"":"disabled"} />
            <span class="pm-tg-box">✓</span><span class="pm-tg-lbl">ทำแล้ว</span>
          </label>
          ${blockY?"":skipBtn(it.no,null,s.skip)}
          ${ngBtn(it.no,s.ng)}
        </div>
        ${blockM?`<span class="pm-year-hint">${it.monthsEdit?"ไม่ถึงรอบ":"ฟอร์มถมเดือนนี้ไว้"} — เดือนนี้ไม่ต้องเช็ค ·${pmMonthsLabel(it.months)} (${pmMonthsText(it.months)})</span>`
         :blockY?`<span class="pm-year-hint">งานรายปี · กรอกได้เฉพาะเดือน ${PM_MONTHS[it.yearly.month-1]}${s.done&&s.date?` · ทำแล้ว ${fmtDate(s.date)}`:""}</span>`
                :dateInput("pm-mdate",it.no,null,s.date||"")}
      </div>`;
    }
    // ข้อย่อย (เช่น "เปลี่ยนไส้กรอง Vacuum") — ติ๊ก/วันที่ แยกจากงานหลักของข้อนั้น
    const subs=Array.isArray(it.subs)?it.subs:[];
    const ss=Array.isArray(s.subs)?s.subs:[];
    const subHtml=subs.map((lb,si)=>{
      const sd=ss[si]||{};
      // ข้อย่อยที่ไม่ถึงรอบเดือนนี้ (ตั้งรอบเองในหน้าแก้รายการ / ตามข้อหลัก) — ไม่มีปุ่ม ไม่นับ (pmRowState ข้าม .pm-sub-off)
      if(!pmSubDue(it,si,mo)){
        const sm=(it.subMonths&&it.subMonths[si])||it.months||[];
        return `<div class="pm-sub pm-sub-off" data-si="${si}">
        <span class="pm-sub-tag">ข้อย่อย</span>
        <span class="pm-sub-name">${escapeHtml(lb)}</span>
        <span class="pm-year-hint">ไม่ถึงรอบ — เดือนนี้ไม่ต้องทำ${sm.length?` · ${pmMonthsLabel(sm)} (${pmMonthsText(sm)})`:""}${sd.done&&sd.date?` · ทำแล้ว ${fmtDate(sd.date)}`:""}</span>
      </div>`;
      }
      return `<div class="pm-sub${sd.skip?"pm-sub-skip":""} ${sd.done?"cell-on":""}" data-si="${si}">
        <span class="pm-sub-tag">ข้อย่อย</span>
        <span class="pm-sub-name">${escapeHtml(lb)}</span>
        <label class="pm-tg pm-tg-sub ${sd.done?"on":""}">
          <input type="checkbox" class="pm-sb" data-no="${it.no}" data-si="${si}" ${sd.done?"checked":""} ${canEdit?"":"disabled"} />
          <span class="pm-tg-box">✓</span><span class="pm-tg-lbl">ทำแล้ว</span>
        </label>
        ${skipBtn(it.no,si,sd.skip)}
        <input type="date" class="pm-date pm-sdate" data-no="${it.no}" data-si="${si}" value="${escapeHtml(sd.date||"")}"
          min="${dmin}" max="${dmax}" ${canEdit?"":"disabled"} />
      </div>`;
    }).join("");
    // งานรายปี (เช่น เปลี่ยนสายพาน) — ฟอร์มเปิดให้กรอกเดือนเดียว
    let yearHtml="";
    if(it.yearly&&!it.yearly.only){
      const canY=(+it.yearly.month===mo);
      yearHtml=`<div class="pm-year ${canY?"":"pm-year-off"} ${s.ydone?"cell-on":""}">
        <span class="pm-year-tag">รายปี</span>
        <span class="pm-year-name">${escapeHtml(it.yearly.label)}</span>
        ${canY?`<label class="pm-tg pm-tg-year ${s.ydone?"on":""}">
            <input type="checkbox" class="pm-yb" data-no="${it.no}" ${s.ydone?"checked":""} ${canEdit?"":"disabled"} />
            <span class="pm-tg-box">✓</span><span class="pm-tg-lbl">ทำแล้ว</span>
          </label>
          <input type="date" class="pm-date pm-ydate" data-no="${it.no}" value="${escapeHtml(s.ydate||"")}"
            min="${dmin}" max="${dmax}" ${canEdit?"":"disabled"} />`
          :`<span class="pm-year-hint">กรอกได้เฉพาะเดือน ${PM_MONTHS[it.yearly.month-1]}${s.ydone?` · ทำแล้ว ${s.ydate?fmtDate(s.ydate):""}`:""}</span>`}
      </div>`;
    }
    // ช่องกรอกค่า (เฉพาะข้อที่ฟอร์มจริงมีช่อง เช่น Guide Lock Jig ตัวที่ 1/2)
    const vals=Array.isArray(it.vals)?it.vals:[];
    const sv=Array.isArray(s.values)?s.values:[];
    /* เกณฑ์ของ PM อยู่ใน method ("ต้องอยู่ระหว่าง 9.50-10.00 mm.") ไม่ใช่ spec แบบ Daily
     * มีเกณฑ์เมื่อไร ค่าที่กรอกจะถูกตัดสินสด ๆ ตอนพิมพ์ (เขียว/แดง) เหมือนใบ fixture */
    const pmBand=probBand(it.name,it.method);
    /* ข้อที่ต้องตรงกับค่าของอีกข้อ (PM DISPENSE ข้อ 9 ↔ ข้อ 8 · prob.js probMatchRef) — เกณฑ์ = ค่าที่กรอกในข้อนั้น
     * อัปเดตสดตอนพิมพ์ข้อต้นทางด้วย pmMatchRefresh() */
    const pmMatch=pmBand?null:probMatchRef(it.method);
    const pmBandNow=pmBand||(pmMatch?probMatchBand(pmMatch,(((saved[pmMatch]||{}).values)||[])[0]):null);
    const pmBandAttr=(pmBandNow?` data-band="${escapeHtml(JSON.stringify(pmBandNow))}"`:"")+(pmMatch?` data-match="${escapeHtml(pmMatch)}"`:"");
    /* ข้อนับสะสม (Probe pin) — ป้ายเลขที่ค้างมาจากเดือนก่อน + ปุ่ม "เปลี่ยน PROBE PIN แล้ว"
     * ชุดเดียวกับใบ Daily/fixture · pmCarry มาจาก GET /api/pm/records/carry */
    const pmCount=pmBand&&pmBand.kind==="count";
    /* ค่าครั้งก่อนรายช่อง (7 ต.ค. 2026 — "ไม่เห็นค่าเก่า เช่น Guide Pin") ข้อวัดขนาดเดิมไม่มีป้ายเลย มีแต่ข้อนับสะสม
     * ดูอย่างเดียว ไม่มีกดเติม — ค่าวัดต้องวัดใหม่ทุกเดือน กดเติมได้ = ก๊อปเลขเดือนก่อนโดยไม่ได้วัด */
    const prevs=(pmCarry[String(it.no)]&&pmCarry[String(it.no)].vals)||[];
    /* ข้อนับหลายช่อง (SIS Probe pin / Connector Left-Right — 8 ต.ค. 2026) = ป้ายเลขค้างรายช่อง กดเติมลงช่องนั้นได้ (นับต่อ)
     * ข้อนับช่องเดียว = ป้ายเดิมบนหัวกล่อง · ข้อวัดขนาด = รายช่อง ดูอย่างเดียว */
    const cntMulti=pmCount&&vals.length>1;
    const prevChip=(p)=>cntMulti?probCarryChip(p,pmBand)
      :probCarryChip(p,pmBand,true).replace('class="prob-carry','class="pm-prev prob-carry').replace("ค่าครั้งก่อน","ครั้งก่อน").replace(' title="กดเพื่อเติมเลขนี้ลงช่อง"',"");
    const valHtml=vals.length?`<div class="pm-vals">
      ${pmBand?`<div class="pm-band-ref">เกณฑ์: ต้องอยู่ระหว่าง ${probRangeText(pmBand)}</div>`:""}
      ${pmMatch?`<div class="pm-band-ref">เกณฑ์: ต้องตรงกับค่าข้อ ${escapeHtml(pmMatch)}</div>`:""}
      ${pmCount&&!cntMulti?probCarryChip(pmCarry[String(it.no)],pmBand):""}
      ${vals.map((lb,i)=>
      `<label class="pm-val"><span>${escapeHtml(lb)}</span>
        <input type="text" class="pm-val-in" data-no="${it.no}" data-vi="${i}" value="${escapeHtml(sv[i]||"")}" placeholder="ค่าที่วัดได้" ${canEdit?"":"disabled"}${pmBandAttr} />
        ${prevs[i]&&(!pmCount||cntMulti)?prevChip(prevs[i]):""}
        <div class="prob-band-msg"></div>
      </label>`).join("")}
      ${pmCount?probReplBox(it.no,!!s.replaced,!canEdit):""}</div>`:"";
    /* 2 พ.ย. 2026 หน้างาน: "ตัวที่บอกว่าเดือนนี้ไม่ต้องเช็คจะให้กดทำไม" — ข้อที่ไม่ถึงรอบเลย (งานหลัก+ข้อย่อย) เหลือแค่ชื่อกับบรรทัดบอกรอบ ไม่มีอะไรให้กด
     * ⚠ ซ่อนด้วย CSS ไม่ตัด markup ออก — savePmRecord/probRead อ่านช่องพวกนี้ · ใบเดิมที่มีข้อมูลในข้อนี้อยู่แล้ว = โชว์ปกติ ของเดิมต้องไม่หายจากตา */
    const hasSaved=s.done||s.ng||s.note||s.skip||(s.images||[]).length||(s.weeks||[]).some(Boolean)||(s.values||[]).some(Boolean)||(s.subs||[]).some((x)=>x&&x.done)||s.ydone;
    const itemOff=!pmItemCounted(it,mo)&&!hasSaved;
    const offNote=!itemOff?"":pmMonthBlocked(it,mo)
      ?`${pmMonthsLabel(it.months)} (${pmMonthsText(it.months)})`
      :(it.yearly&&it.yearly.only)?`รายปี ทำเดือน ${PM_MONTHS[it.yearly.month-1]}`:"";
    return `<div class="pm-item2 ${isWeekly?"pm-item-weekly":""} ${s.done?"pm-item-done":""} ${itemOff?"pm-item-off":""}" data-no="${it.no}" data-freq="${it.freq}">
      <div class="pm-item2-head">
        <span class="pm-item2-name">${it.no}. ${escapeHtml(it.name)}</span>
        <span class="pm-freq pm-freq-${(it.yearly&&it.yearly.only)||(it.months&&it.months.length)?"year":it.freq}">${
          it.yearly&&it.yearly.only?"รายปี"
          :(it.months&&it.months.length)?escapeHtml(pmMonthsLabel(it.months))
          :(isWeekly?"รายสัปดาห์":"รายเดือน")}</span>
      </div>
      ${itemOff?`<div class="pm-off-note">ไม่ถึงรอบ เดือนนี้ไม่ต้องทำ${offNote?` · ${escapeHtml(offNote)}`:""}</div>`:""}
      ${it.method?`<div class="pm-item2-method">วิธี: ${escapeHtml(it.method)}</div>`:""}
      ${pmImagesForItem(code,it.no)}
      <div class="pm-item2-check">${checkHtml}</div>
      ${subHtml}
      ${yearHtml}
      ${valHtml}
      <input type="text" class="pm-item-note" data-no="${it.no}" value="${escapeHtml(s.note||"")}" placeholder="หมายเหตุ (ถ้ามี)" ${canEdit?"":"disabled"} />
      <!-- ⚠ ลำดับสำคัญ: กล้อง "ก่อนแก้ไข" (แถบรูปเดิมของข้อ) ต้องมาก่อนกล่องปัญหา ซึ่งมีกล้อง
           "หลังแก้ไข" อยู่ข้างใน — ไม่งั้นอ่านจากบนลงล่างจะเจอหลังแก้ก่อนก่อนแก้ (บทเรียนจากใบ fixture) -->
      ${PROB_BEFORE_LBL}
      ${vals.length?(PM_SHOT_PER_VAL_RE.test(it.name||"")&&vals.length>1?SHOT_HINT_PER_VAL(vals.length):SHOT_HINT):it.shot?SHOT_HINT:""}
      ${shotBar("pm",it.no,!canEdit,`ข้อ ${it.no}. ${it.name}`)}
      ${probBox("pm",it.no,{problem:s.ngNote,fix:s.ngFix,done:s.ngFixed},!canEdit,`ข้อ ${it.no}. ${it.name}`)}
    </div>`;
  }).join("");
  if(pmOtherZone)$("pmChecklist").insertAdjacentHTML("afterbegin",`<div class="zone-warn chk-ro-warn">${zoneWarnHtml()}</div>`);
  bindPmChecklist(canEdit);
  $("pmNote").value=rec?rec.note||"":"";
  $("pmErr").textContent="";
  $("pmSave").style.display=canEdit?"":"none";
  $("pmModal").classList.remove("hidden");
}
/* ---------- ข้อที่ผิดปกติของใบ PM (7 ก.ย. 2026) — กติกาเดียวกับใบ fixture ----------
 * "ผิดปกติ" = กดปุ่ม ⚠ ไว้ **หรือ** ค่าที่กรอกหลุดเกณฑ์ที่เขียนไว้ใน method
 * ผิดปกติเมื่อไร: การ์ดเป็นสีแดง + กางช่องปัญหา/วิธีแก้ที่ข้อนั้น + ป้าย "รูปก่อนแก้ไข" */
function pmItemName(it){
  const el=it.querySelector(".pm-item2-name");
  return el?el.textContent.replace(/\s+/g," ").trim():("ข้อ "+it.dataset.no);
}
function pmValSt(it){
  let worst="";
  [...it.querySelectorAll(".pm-val-in")].forEach((inp)=>{
    let b=null; try{ b=inp.dataset.band?JSON.parse(inp.dataset.band):null; }catch{ b=null; }
    const st=probJudge(b,inp.value);
    if(st==="ng")worst="ng"; else if(st==="warn"&&worst!=="ng")worst="warn";
  });
  return worst;
}
const pmValBad=(it)=>pmValSt(it)!=="";
const pmNgOn=(it)=>!!it.querySelector(".pm-ng.on");
const pmIsBad=(it)=>pmNgOn(it)||pmValBad(it)||!!it.querySelector(".prob-in-repl:checked");
function pmAutoProblem(it){
  const vs=pmValSt(it);
  if(!vs)return "";
  const inp=[...it.querySelectorAll(".pm-val-in")].find((i)=>{
    let b=null; try{ b=i.dataset.band?JSON.parse(i.dataset.band):null; }catch{ b=null; }
    return probJudge(b,i.value)===vs;
  });
  if(!inp)return "";
  let b=null; try{ b=JSON.parse(inp.dataset.band); }catch{}
  return `${pmItemName(it)} = ${inp.value.trim()} `
    +(vs==="warn"?`(ถึงคิวเปลี่ยน · เกณฑ์ ${probRangeText(b)})`:`(นอกเกณฑ์ · ${probRangeText(b)})`);
}
/* ข้อนี้มี "งานตามหลัง" ค้างอยู่ไหม (วิธีแก้ / ติ๊กแก้เสร็จ / รูปหลังแก้ไข)
 * มีอย่างใดอย่างหนึ่ง = มีคนลงมือกับข้อนี้จริง ห้ามล้างธงหรือข้อความให้เด็ดขาด */
function pmNoFollowUp(it){
  const fx=it.querySelector(".prob-fix"), dn=it.querySelector(".prob-done");
  return !(fx&&fx.value.trim())&&!(dn&&dn.checked)
    &&!(shotList("pm",probAfterKey(it.dataset.no))||[]).length;
}
function syncPmItem(it,initial){
  if(!it)return;
  const vs=pmValSt(it);
  /* ---------- ธง ⚠ ที่ "ระบบเป็นคนติดให้" ต้องปลดคืนได้ด้วย (หน้างานเจอ 9 ก.ย. 2026) ----------
   * ค่าหลุดเกณฑ์ = ติดธงให้เลย ไม่ต้องรอคนกด — ไม่งั้นบันทึกไปแล้วไม่มีใครรู้ว่าเคยหลุด
   * แต่เดิมเป็น "ติดแล้วติดเลย" พอแก้ค่าให้กลับเข้าเกณฑ์ (หรือปลดติ๊กเปลี่ยน Pin)
   * ข้อนั้นก็ยังแดงค้างทั้งใบ ทั้งที่หน้าจอบอกว่าค่าปกติแล้ว
   * จำไว้ที่ dataset.auto ว่าธงนี้ระบบเป็นคนติด — **ธงที่คนกดเองห้ามปลดให้**
   * และตอนเปิดใบเก่าที่บันทึกไว้ตอนบั๊ก (stale) ก็ปลดให้ ถ้าไม่มีงานตามหลังค้างอยู่เลย */
  const btn=it.querySelector(".pm-ng");
  const autoNg=pmValBad(it)||!!it.querySelector(".prob-in-repl:checked");
  const stale=!!(initial&&!autoNg&&probLooksAuto(pmItemName(it),probProbText(it))&&pmNoFollowUp(it));
  if(btn){
    if(!initial){
      if(autoNg){ if(!btn.classList.contains("on")){ btn.classList.add("on"); btn.dataset.auto="1"; } }
      else if(btn.dataset.auto==="1"){ btn.classList.remove("on"); delete btn.dataset.auto; }
    }else if(stale)btn.classList.remove("on");
  }
  const bad=pmIsBad(it);
  // แดง = ผิดปกติจริง · เหลือง = ถึงคิวเปลี่ยน (สองระดับเหมือนใบ fixture)
  it.classList.toggle("pm-item-ng",bad&&vs!=="warn");
  it.classList.toggle("pm-item-warn",vs==="warn"&&!pmNgOn(it));
  probSync(it,bad,pmAutoProblem(it),initial,stale);
  if(!initial)syncPmNoteSum();
}
const pmBandSeen=new Map();
/* ข้อต้นทาง refNo เปลี่ยนค่า → ข้อที่ต้องตรงกับมัน (data-match) ได้เกณฑ์ใหม่ + ทาสี/ธงใหม่ */
function pmMatchRefresh(box,refNo){
  box.querySelectorAll(`.pm-val-in[data-match="${refNo}"]`).forEach((inp)=>{
    const src=box.querySelector(`.pm-item2[data-no="${refNo}"] .pm-val-in`);
    const b=probMatchBand(refNo,src?src.value:"");
    if(b)inp.dataset.band=JSON.stringify(b); else delete inp.dataset.band;
    probPaint(inp); syncPmItem(inp.closest(".pm-item2"));
  });
}
async function pmBandPopup(inp){
  const it=inp.closest(".pm-item2"); if(!it)return;
  let b=null; try{ b=inp.dataset.band?JSON.parse(inp.dataset.band):null; }catch{ b=null; }
  if(!b)return;
  const st=probJudge(b,inp.value);
  const key=it.dataset.no+"/"+(inp.dataset.vi||"0");
  if(pmBandSeen.get(key)===st)return;
  pmBandSeen.set(key,st);
  if(st!=="ng"&&st!=="warn")return;
  await niceAlert({icon:st==="ng"?"🛑":"⚠️",
    title:b.kind==="count"
      ? (st==="ng"?"เลยเกณฑ์แล้ว — ต้องเปลี่ยน PROBE PIN":"ถึงเกณฑ์เปลี่ยน PROBE PIN แล้ว")
      : "ค่าที่กรอกหลุดเกณฑ์",
    message:`${pmItemName(it)}\nกรอกมา ${inp.value.trim()} — เกณฑ์คือ ${probRangeText(b)}\n\n`
      +`ระบบติดธง ⚠ และกางช่อง "ปัญหาที่พบ / การแก้ใข" ไว้ที่ข้อนี้ให้แล้ว · แก้เสร็จแล้วให้ติ๊กและถ่ายรูปหลังแก้ไขด้วย`,
    okText:"เข้าใจแล้ว"});
  const bx=it.querySelector(".prob-box");
  if(bx)bx.scrollIntoView({behavior:"smooth",block:"center"});
}
function syncPmNoteSum(){
  const box=$("pmNoteSum"); if(!box)return;
  const rows=[];
  ($("pmChecklist")?[...$("pmChecklist").querySelectorAll(".pm-item2")]:[]).forEach((it)=>{
    const p=probRead(it);
    const keep=pmIsBad(it)||p.problem||p.fix||p.done||(p.imagesAfter||[]).length;
    if(!keep)return;
    rows.push({ctx:"pm",no:it.dataset.no,name:pmItemName(it),
      problem:p.problem||"",fix:p.fix||"",done:!!p.done,
      images:shotList("pm",it.dataset.no),after:shotList("pm",probAfterKey(it.dataset.no))});
  });
  probRenderSum(box,rows,(no)=>{
    const it=$("pmChecklist").querySelector(`.pm-item2[data-no="${no}"]`);
    if(!it)return;
    it.scrollIntoView({behavior:"smooth",block:"center"});
    it.classList.remove("chk-focus"); void it.offsetWidth; it.classList.add("chk-focus");
  });
}

// ผูกปุ่มติ๊ก + รูป + แถบสรุปด้านบน
function bindPmChecklist(canEdit){
  const box=$("pmChecklist");
  box.querySelectorAll(".pm-item-imgs img").forEach((img)=>{img.onclick=()=>openLightbox(img.src,img.dataset.cap);});
  /* ปุ่ม ⚠ : เปิด/ปิดกล่อง "ปัญหาที่พบ / การแก้ใข" ของข้อนั้น
   * ตั้งแต่ 7 ก.ย. 2026 กล่องเป็นตัวเดียวกับใบ fixture (prob.js) — ช่องเดิม "เจออะไร"
   * กลายเป็นช่อง "ปัญหาที่พบ" และเก็บลง ngNote ตัวเดิม ใบเก่าจึงอ่านได้เหมือนเดิม */
  box.querySelectorAll(".pm-ng").forEach((btn)=>{
    btn.onclick=()=>{
      const on=!btn.classList.contains("on");
      btn.classList.toggle("on",on);
      const item=btn.closest(".pm-item2");
      syncPmItem(item);
      if(on){
        const inp=item.querySelector(".prob-prob");
        if(inp)setTimeout(()=>inp.focus(),50);
      }
    };
  });
  // ค่าที่กรอก: ตัดสินตามเกณฑ์ใน method ทันทีที่พิมพ์ (เหมือนใบ fixture)
  box.querySelectorAll(".pm-val-in").forEach((inp)=>{
    inp.oninput=()=>{ probPaint(inp); syncPmItem(inp.closest(".pm-item2")); pmMatchRefresh(box,inp.dataset.no); };
    inp.onchange=()=>{ probPaint(inp); pmBandPopup(inp); };
    probPaint(inp);
  });
  /* ปุ่ม "🔧 เปลี่ยน PROBE PIN แล้ว" ของ PM — ท่าเดียวกับ Daily */
  box.querySelectorAll(".prob-in-repl").forEach((c)=>{
    c.onchange=()=>{
      const it=c.closest(".pm-item2");
      c.closest(".prob-repl").classList.toggle("on",c.checked);
      const fx=it.querySelector(".prob-fix");
      if(c.checked){
        // ธง ⚠ ไม่ต้องติดเองตรงนี้ — syncPmItem() ข้างล่างติดให้พร้อมจำว่า "ระบบเป็นคนติด"
        // (ติดเองที่นี่แล้วปลดติ๊กทีหลัง ธงจะค้างแดงทั้งที่ไม่มีอะไรผิดแล้ว)
        if(fx&&!fx.value.trim()){ fx.value="เปลี่ยน PROBE PIN แล้ว"; fx.dataset.fromRepl="1"; }
      }else if(fx&&fx.dataset.fromRepl==="1"){ fx.value=""; delete fx.dataset.fromRepl; }
      syncPmItem(it);
      if(c.checked){ const bx=it.querySelector(".prob-box"); if(bx)bx.scrollIntoView({behavior:"smooth",block:"center"}); }
    };
  });
  box.querySelectorAll(".prob-carry:not(.pm-prev) .prob-carry-v").forEach((b)=>{   // .pm-prev = ค่าวัดครั้งก่อน ดูอย่างเดียว
    b.onclick=()=>{
      // ป้ายรายช่อง (อยู่ใน .pm-val) = เติมช่องของมันเอง · ป้ายบนหัวกล่อง = ช่องแรก
      const inp=(b.closest(".pm-val")||b.closest(".pm-item2")).querySelector(".pm-val-in");
      if(!inp)return;
      inp.value=b.dataset.v||"";
      inp.dispatchEvent(new Event("input"));
      inp.focus();
    };
  });
  probBind("#pmChecklist",".pm-item2",syncPmNoteSum);
  box.querySelectorAll(".pm-item2").forEach((it)=>syncPmItem(it,true));
  syncPmNoteSum();
  // ปุ่ม "-" : กดสลับ ติด/ไม่ติด · ติดแล้วจะล้างการติ๊ก+วันที่ของงานนั้น
  box.querySelectorAll(".pm-skip").forEach((btn)=>{
    btn.onclick=()=>{
      const on=!btn.classList.contains("on");
      btn.classList.toggle("on",on);
      const scope=btn.closest(".pm-sub")||btn.closest(".pm-item2");
      if(on){
        const sel=btn.closest(".pm-sub")?".pm-sb":".pm-cb,.pm-wk";
        scope.querySelectorAll(sel).forEach((cb)=>{
          if(cb.checked){ cb.checked=false; cb.dispatchEvent(new Event("change")); }
        });
        scope.querySelectorAll(btn.closest(".pm-sub")?".pm-sdate":".pm-mdate,.pm-wdate").forEach((d)=>{d.value="";});
      }
      if(btn.closest(".pm-sub"))btn.closest(".pm-sub").classList.toggle("pm-sub-skip",on);
      updatePmProgress();
    };
  });
  box.querySelectorAll(".pm-tg input").forEach((cb)=>{
    cb.onchange=()=>{
      cb.closest(".pm-tg").classList.toggle("on",cb.checked);
      // ติ๊กทำแล้ว = ยกเลิก "-" ของงานนั้น
      if(cb.checked&&!cb.classList.contains("pm-yb")){
        const scope=cb.closest(".pm-sub")||cb.closest(".pm-item2");
        const sk=cb.closest(".pm-sub")?scope.querySelector(".pm-skip"):scope.querySelector(".pm-item2-check .pm-skip,.pm-week-skip .pm-skip");
        if(sk){ sk.classList.remove("on"); scope.classList.remove("pm-sub-skip"); }
      }
      // ติ๊ก = เติมวันที่ให้อัตโนมัติ (แก้เองได้) · เอาติ๊กออก = ล้างวันที่
      const cell=cb.closest(".pm-week-cell")||cb.closest(".pm-mon-cell")||cb.closest(".pm-year")||cb.closest(".pm-sub");
      if(cell)cell.classList.toggle("cell-on",cb.checked);
      const di=cell?cell.querySelector(".pm-date"):null;
      if(di){
        if(cb.checked){ if(!di.value)di.value=pmDefDate(cb.dataset.wk==null?null:+cb.dataset.wk); }
        else di.value="";
      }
      updatePmProgress();
    };
  });
  const bar=$("pmQuickBar");
  if(bar){
    bar.style.display=canEdit?"":"none";
    const allBtn=$("pmAllDone"), clrBtn=$("pmAllClear");
    if(allBtn)allBtn.onclick=()=>setAllPmChecks(true);
    if(clrBtn)clrBtn.onclick=()=>setAllPmChecks(false);
    const ad=$("pmAllDate"), adBtn=$("pmAllDateBtn");
    if(ad){
      const any=box.querySelector(".pm-date");
      ad.min=any?any.min:""; ad.max=any?any.max:"";
      ad.value=pmDefDate(null);
    }
    if(adBtn)adBtn.onclick=()=>pmSetAllDates($("pmAllDate").value);
  }
  updatePmProgress();
}
function setAllPmChecks(v){
  // ไม่ยุ่งกับงานรายปี (.pm-yb) — ต้องติ๊กเองเมื่อทำจริง
  $("pmChecklist").querySelectorAll(".pm-tg input:not(.pm-yb):not(.pm-sb)").forEach((cb)=>{
    if(cb.disabled||cb.closest(".pm-item-off"))return;   // ข้อไม่ถึงรอบซ่อนอยู่ ห้ามถูกติ๊กตามไปด้วย
    cb.checked=v;
    cb.dispatchEvent(new Event("change"));   // ให้เติม/ล้างวันที่ตามไปด้วย
  });
}
// ใส่วันที่เดียวกันให้ทุกข้อที่ติ๊กไว้ (ไว้กรอกย้อนหลังทั้งเดือนรวดเดียว)
function pmSetAllDates(ymd){
  if(!ymd)return;
  // ไม่แตะวันที่ของงานรายปี (คนละงานกับงานประจำเดือน)
  $("pmChecklist").querySelectorAll(".pm-tg input:not(.pm-yb):not(.pm-sb)").forEach((cb)=>{
    if(cb.disabled||!cb.checked)return;
    const cell=cb.closest(".pm-week-cell")||cb.closest(".pm-mon-cell");
    const di=cell?cell.querySelector(".pm-date"):null;
    if(di)di.value=ymd;
  });
}
// อ่านสถานะของ 1 ข้อจากหน้าจอ -> {ok, missing}
// ok = งานหลักเรียบร้อย (ติ๊กครบ หรือใส่ "-") และข้อย่อยครบทุกอัน
function pmRowState(el){
  if(el.classList.contains("pm-item-off"))return { ok:true, mainOK:true, subsOK:true, disabled:true };   // ไม่ถึงรอบ ไม่นับ ไม่ทวง
  const isWk=el.dataset.freq==="weekly";
  const skipped=!!el.querySelector(".pm-item2-check .pm-skip.on,.pm-week-skip .pm-skip.on");
  const cbs=[...el.querySelectorAll(".pm-tg input.pm-cb,.pm-tg input.pm-wk")];
  const mainOK=skipped||(isWk?(cbs.length&&cbs.every((c)=>c.checked)):(cbs[0]&&cbs[0].checked));
  const subs=[...el.querySelectorAll(".pm-sub:not(.pm-sub-off)")];   // ข้อย่อยที่ไม่ถึงรอบไม่นับ
  const subsOK=subs.every((se)=>{
    const cb=se.querySelector(".pm-sb"), sk=se.querySelector(".pm-skip");
    return (cb&&cb.checked)||(sk&&sk.classList.contains("on"));
  });
  // งานหลักไม่ถึงรอบ (ปุ่มปิด) แต่มีข้อย่อยที่ถึงรอบ = นับจากข้อย่อยอย่างเดียว · ไม่มีอะไรถึงรอบเลย = ไม่นับทั้งข้อ
  const mainOff=!!el.querySelector(".pm-tg-main.pm-tg-off");
  return { ok:!!((mainOK||mainOff)&&subsOK), mainOK:!!(mainOK||mainOff), subsOK:!!subsOK, disabled:mainOff&&!subs.length };
}
// นับความคืบหน้า (รายปีล้วนที่ยังไม่ถึงเดือน ไม่นับ)
function updatePmProgress(){
  const items=[...$("pmChecklist").querySelectorAll(".pm-item2")];
  let done=0,total=0;
  items.forEach((el)=>{
    const st=pmRowState(el);
    el.classList.toggle("pm-item-done",st.ok);
    el.classList.toggle("pm-item-part",!st.ok&&st.mainOK);   // งานหลักเสร็จ แต่ข้อย่อยยังไม่ครบ
    if(st.disabled)return;   // งานรายปีที่ยังไม่ถึงเดือน ไม่นับ
    total++;
    if(st.ok)done++;
  });
  const lbl=$("pmProgress");
  if(lbl){
    const pct=total?Math.round(done/total*100):0;
    lbl.innerHTML=`<b>${done}/${total}</b> รายการ <span class="pm-prog-track"><span class="pm-prog-fill" style="width:${pct}%;background:${pct>=100?'#16a34a':pct>0?'#f59e0b':'#cbd5e1'}"></span></span>`;
  }
}
function pmShowGuides(files){
  let ov=document.getElementById("pmGuideGallery");
  if(!ov){
    ov=document.createElement("div"); ov.id="pmGuideGallery"; ov.className="pm-zoom-overlay";
    ov.onclick=(e)=>{ if(e.target===ov)ov.classList.add("hidden"); };
    document.body.appendChild(ov);
  }
  ov.innerHTML=`<div class="pm-gallery-box">
    <div class="pm-gallery-head">📖 รูปคู่มือการทำ (${files.length} รูป) <button class="pm-gallery-x" onclick="document.getElementById('pmGuideGallery').classList.add('hidden')">✕</button></div>
    <div class="pm-gallery-grid">${files.map((f)=>`<img src="/uploads/${escapeHtml(f)}" onclick="pmZoomImg('/uploads/${escapeHtml(f)}')" title="คลิกดูใหญ่"/>`).join("")}</div>
  </div>`;
  ov.classList.remove("hidden");
}
function pmZoomImg(src){
  let ov=document.getElementById("pmZoomOverlay");
  if(!ov){
    ov=document.createElement("div"); ov.id="pmZoomOverlay"; ov.className="pm-zoom-overlay";
    ov.onclick=()=>ov.classList.add("hidden");
    ov.innerHTML=`<img id="pmZoomImgEl"/>`;
    document.body.appendChild(ov);
  }
  ov.querySelector("#pmZoomImgEl").src=src;
  ov.classList.remove("hidden");
}
function exportPm(){
  const mc=$("pmMachine").value, year=$("pmYear").value;
  exportPmBook(year,$("pmExport"),mc==="ALL"?null:mc);
}
// Export ลงฟอร์มจริงของโรงงาน — ระบุเครื่อง = ได้ชีตของเครื่องนั้น, ไม่ระบุ = ทั้งเล่ม 19 เครื่อง
async function exportPmBook(year,btnEl,machine){
  const y=year||new Date().getFullYear();
  const btn=btnEl||$("pmExportBook");
  const old=btn?btn.textContent:"";
  if(btn){ btn.disabled=true; btn.textContent="กำลังสร้างไฟล์…"; }
  try{
    // ทั้งเล่ม: บอกพื้นที่ไปด้วย จะได้เล่มฟอร์มของพื้นที่นั้น ไม่ใช่เล่มรวมทุกพื้นที่
    const zq=currentZone&&currentZone!=="ALL"?`&zone=${encodeURIComponent(currentZone)}`:"";
    const url=machine?`/api/pm/export?machine=${encodeURIComponent(machine)}&year=${y}`
                     :`/api/pm/export-book?year=${y}${zq}`;
    const r=await fetch(url);
    if(!r.ok)throw new Error(await r.text());
    const blob=await r.blob();
    const a=document.createElement("a");
    a.href=URL.createObjectURL(blob);
    a.download=machine?`PM ${(machineMap[machine]||{}).name||machine} ${y}.xlsx`
                      :`01. PM machine automation line - Update ${y}.xlsx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  }catch(e){
    niceConfirm({icon:"❌",title:"Export ไม่สำเร็จ",message:String(e.message||e).slice(0,200),okText:"ปิด",cancelText:null});
  }finally{
    if(btn){ btn.disabled=false; btn.textContent=old; }
  }
}
/* force===true = ผู้ใช้ยืนยันแล้วว่าจะเขียนทับคนที่บันทึกคั่นกลาง
 * ⚠ เช็ค ===true ไม่ใช่ truthy — ปุ่มผูก onclick=savePmRecord ตรง ๆ จึงได้ MouseEvent มาเป็นอาร์กิวเมนต์ */
async function savePmRecord(force){
  const todayYmd=toLocalYMD(new Date());
  const year=pmEditYear||+($("pmYear")&&$("pmYear").value)||new Date().getFullYear();
  // หา record เดิม เพื่อคงวันที่ทำเดิม (ถ้าเคยติ๊กไว้แล้ว)
  const prevRec=PM_RECORDS.find((r)=>r.machine===pmEditMc&&r.year===year&&r.month===pmEditMo);
  const prevDate={}; if(prevRec)(prevRec.items||[]).forEach((it)=>{ if(it.date)prevDate[it.no]=it.date; });
  const items=[...document.querySelectorAll("#pmChecklist .pm-item2")].map((el)=>{
    const no=+el.dataset.no, freq=el.dataset.freq, note=el.querySelector(".pm-item-note");
    // ค่าที่วัดได้ (ถ้าข้อนั้นมีช่องกรอก)
    const vIn=[...el.querySelectorAll(".pm-val-in")];
    const values=vIn.length?vIn.map((i)=>i.value.trim()):undefined;
    // งานรายปีของข้อนั้น (ถ้าเดือนนี้เปิดให้กรอก)
    const yb=el.querySelector(".pm-yb"), yd=el.querySelector(".pm-ydate");
    const ydone=yb?yb.checked:undefined;
    const ydate=yb?((ydone&&yd&&yd.value)||""):undefined;
    // ข้อย่อย
    const subEls=[...el.querySelectorAll(".pm-sub")];
    const subs=subEls.length?subEls.map((se,si)=>{
      // ไม่ถึงรอบ (ไม่มีปุ่ม) = คงค่าเดิมในใบไว้ ไม่ล้างทิ้ง
      if(se.classList.contains("pm-sub-off")){
        const pi=prevRec&&(prevRec.items||[]).find((x)=>String(x.no)===String(no));
        const ps=pi&&Array.isArray(pi.subs)&&pi.subs[si];
        return ps?{ done:!!ps.done, skip:!!ps.skip, date:ps.date||"", ...(ps.by?{by:ps.by}:{}) }:{ done:false, skip:false, date:"" };
      }
      const cb=se.querySelector(".pm-sb"), d=se.querySelector(".pm-sdate"), sk=se.querySelector(".pm-skip");
      const done=cb?cb.checked:false;
      return { done, skip:!!(sk&&sk.classList.contains("on")), date:done?((d&&d.value)||""):"" };
    }):undefined;
    // "-" ของงานหลัก
    const mainSkip=!!el.querySelector(".pm-item2-check .pm-skip.on,.pm-week-skip .pm-skip.on");
    /* สิ่งผิดปกติ — ตั้งแต่ 7 ก.ย. 2026 ใช้กล่องเดียวกับใบ fixture (prob.js)
     * ปัญหาที่พบ -> ngNote (ช่องเดิม ใบเก่าอ่านได้เหมือนเดิม) · การแก้ใข -> ngFix
     * แก้เสร็จแล้ว -> ngFixed (เดิม server มีฟิลด์นี้อยู่แล้วแต่หน้าเว็บติ๊กไม่ได้) */
    const pf=probRead(el);
    const replaced=!!el.querySelector(".prob-in-repl:checked")||undefined;
    const ngOn=!!el.querySelector(".pm-ng.on")||!!(pf.problem||pf.fix||pf.done);
    const ng=ngOn||undefined;
    const ngNote=ngOn?(pf.problem||""):undefined;
    const ngFix=ngOn?(pf.fix||""):undefined;
    const ngFixed=ngOn?!!pf.done:undefined;
    const imagesAfter=ngOn?pf.imagesAfter:undefined;
    const images=shotsFor("pm",no);   // ไม่ได้ถ่าย = ไม่ส่ง field นี้ไปเลย
    if(freq==="weekly"){
      const weeks=[0,1,2,3].map((wi)=>{ const cb=el.querySelector(`.pm-wk[data-wk="${wi}"]`); return cb?cb.checked:false; });
      const wdates=[0,1,2,3].map((wi)=>{ const d=el.querySelector(`.pm-wdate[data-wk="${wi}"]`); return (weeks[wi]&&d&&d.value)?d.value:""; });
      const anyDone=weeks.some((w)=>w);
      return { no, freq:"weekly", weeks, wdates, values, ydone, ydate, subs, skip:mainSkip, ng, ngNote, ngFix, ngFixed, images, imagesAfter, replaced, done:weeks.every((w)=>w),
        date:anyDone?(wdates.find(Boolean)||prevDate[no]||todayYmd):"", note:note.value.trim() };
    }
    const cb=el.querySelector(".pm-cb");
    const done=cb?cb.checked:false;
    const di=el.querySelector(".pm-mdate");
    return { no, freq:"monthly", done, values, ydone, ydate, subs, skip:mainSkip, ng, ngNote, ngFix, ngFixed, images, imagesAfter, replaced,
      date:done?((di&&di.value)||prevDate[no]||todayYmd):"", note:note.value.trim() };
  });
  /* ข้อที่มีช่องกรอกค่า = บังคับทำ (20 ต.ค. 2026 "PM อันไหนมีให้กรอกค่าให้บังคับทำ")
   * ใบเดือนนี้/เดือนถัดไป: ยังไม่ทำ + ไม่ได้กด "–" = บันทึกไม่ได้ ("บันทึกเท่าที่มี" ข้ามข้อพวกนี้ไม่ได้แล้ว)
   * ใบเดือนก่อน ๆ ไม่บล็อก · ⚠ ต้องตรงกับ pmCheckMissing(..., due) ฝั่ง server */
  const nowD=new Date();
  if(currentRole!=="admin"&&year*12+(+pmEditMo)>=nowD.getFullYear()*12+nowD.getMonth()+1){
    const notDone=items.filter((it)=>{
      const def=(PM_CHECKLISTS[pmEditMc]||[]).find((d)=>String(d.no)===String(it.no))||{};
      if(!(def.vals||[]).length||it.skip||!pmMainDue(def,pmEditMo))return false;   // ไม่ถึงรอบ = ไม่ต้องทำ · ⚠ คู่กับ pmCheckMissing
      return !(it.done||(Array.isArray(it.weeks)&&it.weeks.some(Boolean))||(it.values||[]).some((v)=>String(v||"").trim()));
    });
    if(notDone.length){
      await niceConfirm({icon:"✏️",title:`ข้อกรอกค่าต้องทำก่อนบันทึก ${notDone.length} ข้อ`,
        message:"ข้อที่มีช่องกรอกค่า บังคับต้องทำ: ติ๊กทำ + กรอกค่าให้ครบทุกช่อง + ถ่ายรูป\nถ้าเดือนนี้ไม่ได้ทำจริง (เครื่องไม่ได้ใช้) ให้กด – ที่ข้อนั้น",
        items:notDone.map((it)=>`ข้อ ${it.no} ${((PM_CHECKLISTS[pmEditMc]||[]).find((d)=>String(d.no)===String(it.no))||{}).name||""}`.trim()),
        okText:"ไปกรอกค่า",cancelText:null});
      const el=$("pmChecklist").querySelector(`.pm-item2[data-no="${notDone[0].no}"]`);
      if(el){
        const w=el.querySelector(".pm-val-in");
        (w||el).scrollIntoView({behavior:"smooth",block:"center"});
        if(w)setTimeout(()=>w.focus(),350);
      }
      return;
    }
  }
  /* เตือนก่อนบันทึก ถ้ายังทำไม่ครบ — 2 พ.ย. 2026 หน้างาน: "ตัวที่บอกว่าเดือนนี้ไม่ต้องเช็คจะให้กดทำไม" (Dust removal)
   * เดิมต้นเดือนติ๊ก W1 แล้วโดนทวงสัปดาห์ที่ยังไม่ถึง + ข้อความสั่งให้กด "–" ช่างจึงกด "–" ทั้งข้อ = W1 ที่ทำจริงหาย แล้วนับว่าครบทั้งเดือน
   * → สัปดาห์ที่ยังไม่ถึงไม่ทวง · ข้อความไม่สั่งให้กด "–" แล้ว บันทึกไว้แล้วกลับมาติ๊กเพิ่มได้ */
  const wkNotYet=(el)=>{
    if(el.dataset.freq!=="weekly")return false;
    const left=[...el.querySelectorAll(".pm-wk:not(:checked)")];
    return !!left.length&&left.every((cb)=>new Date(year,pmEditMo-1,[1,8,15,22][+cb.dataset.wk])>new Date());
  };
  const rows=[...document.querySelectorAll("#pmChecklist .pm-item2")];
  const miss=rows.map((el)=>({el,st:pmRowState(el)})).filter((r)=>!r.st.disabled&&!r.st.ok&&!(r.st.subsOK&&wkNotYet(r.el)));
  if(miss.length){
    const names=miss.slice(0,8).map((r)=>{
      const nm=r.el.querySelector(".pm-item2-name").textContent.trim();
      return "• "+nm+(r.st.mainOK&&!r.st.subsOK?" (ยังไม่ครบข้อย่อย)":"");
    }).join("\n");
    const ok=await niceConfirm({icon:"⚠️",title:`ยังไม่ครบ ${miss.length} รายการ`,
      message:`รายการที่ยังไม่ได้ทำ:\n${names}${miss.length>8?`\n…และอีก ${miss.length-8} รายการ`:""}\n\nบันทึกไว้ก่อนได้ แล้วกลับมาติ๊กเพิ่มทีหลัง`,
      okText:"บันทึกเท่าที่มี",cancelText:"กลับไปแก้"});
    if(!ok)return;
  }
  /* ติ๊ก "แก้เสร็จแล้ว" ที่ข้อผิดปกติ = ต้องมีรูปหลังแก้ไข (กติกาเดียวกับ Daily/fixture)
   * server กันไว้อีกชั้น อันนี้แค่บอกก่อนกด จะได้ไม่เสียเที่ยว */
  const pmAfter=items.filter((it)=>it.ng&&it.ngFixed&&it.ngFix&&!((it.imagesAfter||[]).length));
  if(pmAfter.length&&currentRole!=="admin"){
    await niceConfirm({icon:"📷",title:`ต้องแนบรูปหลังแก้ไข ${pmAfter.length} ข้อ`,
      message:"ข้อที่ติ๊กว่าแก้เสร็จแล้ว ต้องถ่ายรูปผลงานหลังแก้ไขแนบไว้ด้วย:",
      items:pmAfter.map((it)=>"ข้อ "+it.no),okText:"ไปถ่ายรูป",cancelText:null});
    const el=$("pmChecklist").querySelector(`.pm-item2[data-no="${pmAfter[0].no}"]`);
    if(el){ const w=el.querySelector(".prob-after"); (w||el).scrollIntoView({behavior:"smooth",block:"center"}); }
    return;
  }
  /* ข้อกรอกค่า (ข้อที่มีช่อง "ค่าที่วัดได้") ทำแล้วต้องกรอกค่าครบทุกช่อง + มีรูป (23/24 ก.ย. 2026)
   * server กันอีกชั้น (pmCheckMissing) · ⚠ ใบเดิมที่ทำไว้แล้วแต่ขาดค่า/รูป ไม่บล็อก ต้องตรงกับฝั่ง server */
  const pmVals=(it)=>(Array.isArray(it&&it.values)?it.values:[]).map((v)=>String(v==null?"":v).trim());
  const pmFilled=(it)=>!!it&&!it.skip&&(!!it.done||(Array.isArray(it.weeks)&&it.weeks.some(Boolean))||pmVals(it).some(Boolean));
  const pmPrev={}; if(prevRec)(prevRec.items||[]).forEach((it)=>{ pmPrev[String(it.no)]=it; });
  const pmDefOf=(no)=>(PM_CHECKLISTS[pmEditMc]||[]).find((d)=>String(d.no)===String(no))||{};
  const pmNeed={value:[],shot:[]};
  items.forEach((it)=>{
    const def=pmDefOf(it.no), n=(def.vals||[]).length;
    if(!pmFilled(it))return;
    const p=pmPrev[String(it.no)];
    // 📷 บังคับรูป (หัวหน้าติ๊กในหน้าแก้รายการ — 16 ต.ค. 2026) · ใบเดิมที่ไม่มีรูปอยู่แล้วไม่บล็อก — ตรงกับ pmCheckMissing
    if(!n){ if(def.shot&&!(it.images||[]).length&&!(p&&pmFilled(p)&&!(p.images||[]).length))pmNeed.shot.push(it); return; }
    const short=(x)=>pmVals(x).slice(0,n).filter(Boolean).length<n;
    // Guide Lock Jig = รูปเท่าจำนวนค่าที่วัด (pmShotNeed) · ใบเดิมที่รูปไม่ครบมาก่อนแล้วไม่บล็อก — ตรงกับ server
    const fewShots=(x)=>(x.images||[]).length<pmShotNeed(def,pmVals(x),n);
    if(short(it)&&!(p&&pmFilled(p)&&short(p)))pmNeed.value.push(it);
    if(fewShots(it)&&!(p&&pmFilled(p)&&fewShots(p)))pmNeed.shot.push(it);
  });
  for(const [kind,list] of [["value",pmNeed.value],["shot",pmNeed.shot]]){
    if(!list.length||currentRole==="admin")continue;
    await niceConfirm(kind==="value"
      ?{icon:"✏️",title:`ต้องกรอกค่า ${list.length} ข้อ`,message:"ข้อที่ติ๊กทำแล้ว ต้องกรอกค่าที่วัดได้ให้ครบทุกช่อง (ช่องที่ไม่มีของจริงให้ใส่ -):",
        items:list.map((it)=>`ข้อ ${it.no} ${pmDefOf(it.no).name||""}`.trim()),okText:"ไปกรอกค่า",cancelText:null}
      :{icon:"📷",title:`ต้องแนบรูป ${list.length} ข้อ`,message:"ข้อพวกนี้ต้องถ่ายรูปแนบไว้ด้วย (ข้อกรอกค่า / ข้อที่หัวหน้าตั้งให้บังคับรูป) จะได้ย้อนตรวจได้:",
        items:list.map((it)=>{
          const def=pmDefOf(it.no), need=pmShotNeed(def,pmVals(it),(def.vals||[]).length);
          return `ข้อ ${it.no} ${def.name||""}`.trim()+(need>1?` — ต้องมี ${need} รูป (ค่าละ 1 รูป) มีแล้ว ${(it.images||[]).length}`:"");
        }),okText:"ไปถ่ายรูป",cancelText:null});
    const el=$("pmChecklist").querySelector(`.pm-item2[data-no="${list[0].no}"]`);
    if(el){
      const w=kind==="value"?[...el.querySelectorAll(".pm-val-in")].find((x)=>!x.value.trim()):el.querySelector(".shot-bar");
      (w||el).scrollIntoView({behavior:"smooth",block:"center"});
      if(kind==="value"&&w)setTimeout(()=>w.focus(),350);
    }
    return;
  }
  /* 2 พ.ย. 2026 หน้างาน: "ทำไม PM ถึงเช็คแล้วไม่ต้องสแกน" — ท่าเดียวกับ saveRecord() ของ Daily
   * เข้าด้วย QR (ภายใน 5 นาที) = ใช้ค่าที่สแกนมาแล้ว · ไม่มี = เด้งกล่องถ่าย QR · ⚠ server กันอีกชั้น */
  let passcode;
  if(passcodeStatus[pmEditMc]&&currentRole!=="admin"){
    passcode=getPasscode(pmEditMc);
    if(!passcode){ passcode=await askPasscode(pmEditMc); if(passcode===null)return; }
  }
  $("pmSave").disabled=true; $("pmSave").textContent="กำลังบันทึก…";
  let r;
  try{
    r=await api("/api/pm/records",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({machine:pmEditMc,year,month:pmEditMo,items,note:$("pmNote").value.trim(),passcode,
        baseUpdatedAt:pmEditBase, allowOverwrite:force===true?1:undefined})});
  }catch(e){
    $("pmErr").textContent=((e&&e.message)||"บันทึกไม่สำเร็จ")+" — ของที่กรอกไว้ยังอยู่ กดบันทึกอีกครั้งได้เลย";
    return;
  }finally{ $("pmSave").disabled=false; $("pmSave").textContent="บันทึก"; }
  if(r&&r.needPasscode){
    clearPasscode(pmEditMc);
    await niceAlert({icon:"\u{1F511}",title:"QR ไม่ถูกต้อง",message:(r.error||"")+"\nของที่กรอกไว้ยังอยู่ในจอนี้ กดบันทึกแล้วสแกนใหม่ได้เลย"});
    return;
  }
  /* มีคนบันทึกใบ PM นี้คั่นกลาง (409) — ถามก่อนทับ ใบยังเปิดค้าง ของที่ติ๊กไว้ไม่หาย */
  if(r&&r.conflict){
    const go=await niceConfirm({icon:"⚠️",title:"มีคนบันทึกใบ PM นี้ไปแล้ว",danger:true,
      message:`${r.by} บันทึกใบนี้เมื่อ ${r.at?fmtDateTime(r.at):"เมื่อสักครู่"} ระหว่างที่กำลังกรอก`,
      items:["บันทึกทับ = ข้อที่เขาเพิ่งติ๊ก/กรอกจะหายทั้งหมด",
             "ยกเลิก = ยังไม่บันทึก ของที่ติ๊กไว้ยังอยู่ในจอ (ปิดใบแล้วเปิดใหม่เพื่อดูของเขาก่อนได้)"],
      okText:"บันทึกทับเลย",cancelText:"ยกเลิก"});
    if(go)return savePmRecord(true);
    return;
  }
  if(r&&r.ok){ $("pmModal").classList.add("hidden"); await refreshPmViews(); }
  else $("pmErr").textContent=(r&&r.error)||"บันทึกไม่สำเร็จ";
}
// รีเฟรชหน้าที่กำลังเปิดอยู่ หลังบันทึก/อนุมัติ PM
async function refreshPmViews(){
  const year=pmEditYear||new Date().getFullYear();
  try{ PM_RECORDS=await api("/api/pm/records?year="+year); }catch(e){ loadFail("ใบ PM",e); }
  if(!$("view-pm").classList.contains("hidden")&&pmInited)renderPm();
  if(!$("view-calendar").classList.contains("hidden")&&calMode==="pm")renderCalendar();
  if(!$("view-records").classList.contains("hidden")&&recType==="pm")renderRecords();
}


/* ===== รายการทั้งหมด — โหมด PM (แสดงเหมือน Daily: การ์ดเดือน → การ์ดเครื่อง → ตาราง) ===== */
let recType="daily";  // "daily" หรือ "pm"
function switchRecType(t){
  recType=t;
  $("recTypeDaily").classList.toggle("active",t==="daily");
  $("recTypePm").classList.toggle("active",t==="pm");
  syncRecMachineOpts();      // Daily ↔ PM รายชื่อเครื่องไม่เหมือนกัน (PM มีเครื่องเฉพาะ PM)
  $("recMachine").value="ALL";
  if($("recZone"))$("recZone").value=SHOW_ZONE_LAYER?"ALL":currentZone;
  if(t==="daily")return recBackToMonths();   // เดิมอาจดูเดือนเดียวอยู่ ต้องโหลดทั้งปีก่อนวาดการ์ดเดือน
  $("recMonth").value="";
  renderRecords();
}
// นับรายการที่ "จัดการแล้ว" ใน 1 record (ทำครบ หรือใส่ "-") — ใช้ตอนรู้เครื่องอยู่แล้ว
function pmDoneCount(rec){ return rec?pmProgressOf(rec.machine,rec,rec.month).done:0; }
function pmRecOf(recs,code,mo){ return recs.find((r)=>r.machine===code&&r.month===mo); }
async function renderRecordsPm(){
  const wrap=document.querySelector("#view-records .table-wrap");
  const year=+$("recYear").value||new Date().getFullYear();
  const mc=$("recMachine").value, month=$("recMonth").value;
  wrap.innerHTML=`<div class="rec-empty">กำลังโหลดข้อมูล PM…</div>`;
  await ensurePmData(year);
  syncRecMachineOpts();      // รายชื่อ PM เพิ่งโหลดมา — ต้องมี option ก่อนการ์ดเครื่องตั้งค่า (FLIP)
  // กรองพื้นที่ตั้งแต่ต้นทาง เหมือนฝั่ง Daily ที่กรองด้วย inZone ในตัว renderRecords
  const recs=(PM_RECORDS||[]).filter((r)=>r.year===year&&inZone(r.machine,currentZone));
  const codes=Object.keys(PM_CHECKLISTS||{}).filter((c)=>inZone(c,currentZone));
  if(mc!=="ALL"){
    if(!codes.includes(mc)){
      wrap.innerHTML=`<div class="rec-empty"><button class="rec-back" onclick="document.getElementById('recMachine').value='ALL';renderRecords()">← กลับ</button><p>เครื่องนี้ไม่มีรายการ PM</p></div>`;
      return;
    }
    wrap.innerHTML=renderPmRecMatrix(mc,year,recs,month);
    bindPmRecMatrix();
    return;
  }
  if(!month){ wrap.innerHTML=renderPmRecMonthCards(year,recs,codes); bindPmRecMonthCards(); return; }
  // เลือกเดือนแล้ว แต่ยังไม่เลือกโซน → การ์ด ZONE (ปิดไว้ ดู SHOW_ZONE_LAYER)
  const zone=recZoneVal();
  if(SHOW_ZONE_LAYER&&zone==="ALL"){ wrap.innerHTML=renderPmRecZoneCards(year,+month,recs); bindZoneEvents(); return; }
  wrap.innerHTML=renderPmRecMachineCards(year,+month,recs);
  bindPmRecMachineCards();
}
// ชั้น ZONE ของ PM — นับตามรายการ PM ที่ทำไปแล้วในเดือนนั้น
function renderPmRecZoneCards(year,month,recs){
  const codes=Object.keys(PM_CHECKLISTS||{});
  const backBar=`<div class="mx-head-bar">
    <button class="rec-back" onclick="document.getElementById('recMonth').value='';renderRecords()">← กลับเลือกเดือน</button>
    <span class="mx-title">PM ${TH_MONTHS[month-1]} ${year+543}</span>
    <span class="mx-sub">เลือกพื้นที่ที่ต้องการดู</span>
  </div>`;
  const list=ZONES.length?ZONES:[{code:"AUTOMATION",name:"Automation",color:"#3b82f6",icon:"🤖"}];
  let html=backBar+`<div class="rec-cards zone-cards">`;
  list.forEach((z)=>{
    const zoneMcs=PM_MACHINES.filter((m)=>codes.includes(m.code)&&(m.zone||"AUTOMATION")===z.code&&!m.hidden);
    const list2=recs.filter((r)=>r.month===month&&pmDoneCount(r)>0&&zoneOfMachine(r.machine)===z.code);
    const doneItems=list2.reduce((a,r)=>a+pmDoneCount(r),0);
    const notApproved=list2.filter((r)=>!r.approved_by).length;
    html+=`<div class="zone-card${list2.length?"":" zone-card-empty"}" data-zone="${z.code}" style="--zone-color:${z.color||"#64748b"}">
      <div class="zn-bar" style="background:${z.color||"#64748b"}"></div>
      <div class="zn-body">
        <div class="zn-head">
          <span class="zn-icon">${z.icon||"🏭"}</span>
          <span class="zn-name">${escapeHtml((z.name||z.code).toUpperCase())}</span>
        </div>
        <div class="zn-desc">PM Preventive Maintenance</div>
        <div class="rc-stats">
          <span class="rc-stat"><b>${list2.length}</b>/${zoneMcs.length} เครื่อง</span>
          <span class="rc-stat"><b>${doneItems}</b> รายการที่ทำ</span>
          ${list2.length
            ? (notApproved?`<span class="rc-stat rc-pend">รออนุมัติ ${notApproved}</span>`:`<span class="rc-stat rc-ok">อนุมัติครบ</span>`)
            : `<span class="rc-stat rc-warn">ยังไม่ได้ทำ</span>`}
        </div>
      </div>
      <button class="zn-go" data-zone="${z.code}">ดูเครื่อง →</button>
    </div>`;
  });
  return html+`</div>`;
}
// ชั้น 1: การ์ด 12 เดือน
function renderPmRecMonthCards(year,recs,codes){
  // codes ส่งมาจาก renderRecordsPm (กรองพื้นที่แล้ว) — ตัวหารของ "x/y เครื่อง" ต้องเป็นของพื้นที่นี้
  codes=codes||Object.keys(PM_CHECKLISTS||{}).filter((c)=>inZone(c,currentZone));
  let html=`<div class="mo-hint">PM ปี ${year+543} · เลือกเดือนที่ต้องการดู</div><div class="rec-cards mo-cards">`;
  for(let mo=1;mo<=12;mo++){
    const list=recs.filter((r)=>r.month===mo&&pmDoneCount(r)>0);
    const doneItems=list.reduce((a,r)=>a+pmDoneCount(r),0);
    const notApproved=list.filter((r)=>!r.approved_by).length;
    html+=`<div class="mo-card ${list.length?"":"mo-card-empty"}" data-month="${mo}">
      <div class="mo-name">${TH_MONTHS[mo-1]}</div>
      <div class="mo-stats">
        <span class="mo-stat"><b>${list.length}</b>/${codes.length} เครื่อง</span>
        <span class="mo-stat"><b>${doneItems}</b> รายการที่ทำ</span>
        ${list.length?(notApproved?`<span class="mo-stat rc-pend">รออนุมัติ ${notApproved}</span>`:`<span class="mo-stat rc-ok">อนุมัติครบ</span>`)
                     :`<span class="mo-stat rc-warn">ยังไม่ได้ทำ</span>`}
      </div>
      <span class="mo-go">ดูเครื่อง →</span>
    </div>`;
  }
  return html+`</div>`;
}
function bindPmRecMonthCards(){
  document.querySelectorAll(".mo-card").forEach((el)=>{
    el.onclick=()=>{ $("recMonth").value=el.dataset.month; renderRecords(); };
  });
}
/* ---------- PM: "ซ้ำ" หน้าตาไม่เหมือน Daily (9 ก.ย. 2026) ----------
 * ใบ PM **ซ้ำไม่ได้เลย** — POST /api/pm/records เป็น upsert ด้วย machine+year+month
 * (ตรวจข้อมูลจริงแล้ว 162 ใบ ซ้ำ 0 คู่) จึงไม่มีป้าย "ใบซ้ำ" ให้ติดเหมือนใบ Daily
 * สิ่งที่เกิดจริงและมองไม่เห็นแทนคือ **มีคนกดบันทึกทับของคนอื่น** ในเดือนเดียวกัน
 * ใบเดิมไม่ได้หายไปไหน แต่ชื่อคนทำกับสิ่งที่ติ๊กไว้ถูกเขียนทับ โดยไม่มีใครรู้
 * -> ติดป้ายเมื่อ updated_by ไม่ใช่คนเดียวกับ created_by (เจอจริง 9 ใบจาก 162) */
const pmOverwritten = (rec) => !!(rec && rec.updated_by && rec.created_by && rec.updated_by !== rec.created_by);
// ชั้น 2: การ์ดเครื่อง (ในเดือนที่เลือก)
function renderPmRecMachineCards(year,month,recs){
  const codes=Object.keys(PM_CHECKLISTS||{});
  const zone=recZoneVal();
  const mcList=PM_MACHINES.filter((m)=>codes.includes(m.code)&&inZone(m.code,zone)&&!m.hidden);
  const zi=zoneInfo(zone);
  const back=(SHOW_ZONE_LAYER&&zone!=="ALL")
    ?`<button class="rec-back" onclick="document.getElementById('recZone').value='ALL';renderRecords()">← กลับเลือกพื้นที่</button>
      <span class="mx-title" style="color:${zi.color}">${zi.icon||"🏭"} ${escapeHtml((zi.name||zone).toUpperCase())}</span>
      <span class="mx-sub">PM ${TH_MONTHS[month-1]} ${year+543} · ${mcList.length} เครื่อง</span>`
    :`<button class="rec-back" onclick="document.getElementById('recMonth').value='';renderRecords()">← กลับเลือกเดือน</button>
      <span class="mx-title">PM ${TH_MONTHS[month-1]} ${year+543}</span>
      <span class="mx-sub">${mcList.length} เครื่อง</span>`;
  let html=`<div class="mx-head-bar">${back}</div><div class="rec-cards">`;
  mcList.forEach((m)=>{
    const rec=pmRecOf(recs,m.code,month);
    const {done,total}=pmProgressOf(m.code,rec,month);
    html+=`<div class="rec-card" data-mc="${m.code}">
      <div class="rc-bar" style="background:${m.color}"></div>
      <div class="rc-body">
        <div class="rc-name" style="color:${m.color}">${escapeHtml(m.name)}</div>
        <div class="rc-stats">
          <span class="rc-stat"><b>${done}/${total}</b> รายการ</span>
          ${done>=total&&total?`<span class="rc-stat rc-ok">✓ ครบ</span>`:done>0?`<span class="rc-stat rc-warn">ยังไม่ครบ</span>`:`<span class="rc-stat rc-pend">ยังไม่ได้ทำ</span>`}
          ${rec&&rec.approved_by?`<span class="rc-stat rc-ok">อนุมัติแล้ว</span>`:done>0?`<span class="rc-stat rc-pend">รออนุมัติ</span>`:""}
          ${pmOverwritten(rec)?`<span class="rc-stat rc-dup" title="${escapeHtml(rec.created_by)} เป็นคนเริ่มไว้ แล้ว ${escapeHtml(rec.updated_by)} มาบันทึกทับ (${fmtDateTime(rec.updated_at)})">⚠ บันทึกทับโดย ${escapeHtml(rec.updated_by)}</span>`:""}
        </div>
      </div>
      <button class="rc-view" data-mc="${m.code}">ดูตาราง →</button>
    </div>`;
  });
  return html+`</div>`;
}
function bindPmRecMachineCards(){
  document.querySelectorAll(".rec-card,.rc-view").forEach((el)=>{
    el.onclick=(e)=>{ e.stopPropagation(); $("recMachine").value=el.dataset.mc; renderRecords(); };
  });
}
// ชั้น 3: ตาราง Excel (แถว=รายการ PM, คอลัมน์=12 เดือน)
function renderPmRecMatrix(code,year,recs,selMonth){
  const m=machineMap[code]||{name:code,color:"#888"};
  const items=PM_CHECKLISTS[code]||[];
  const cell=(it,mo)=>{
    const rec=pmRecOf(recs,code,mo);
    const s=rec?(rec.items||[]).find((x)=>String(x.no)===String(it.no)):null;
    if(!s)return `<span class="mx-none">·</span>`;
    if(s.skip)return `<span class="mx-skip" title="เดือนนี้ไม่ได้เช็ค">–</span>`;
    // ข้อย่อยยังไม่ครบ = ยังไม่ถือว่าเสร็จ
    // นับเฉพาะข้อย่อยที่ถึงรอบเดือนนั้น (ตั้งรอบแยกได้ — pmSubDue)
    const dueIdx=(Array.isArray(it.subs)?it.subs:[]).map((_,i)=>i).filter((i)=>pmSubDue(it,i,mo));
    const subN=dueIdx.length;
    const subDone=subN?dueIdx.filter((i)=>{ const x=(Array.isArray(s.subs)?s.subs:[])[i]; return x&&(x.done||x.skip); }).length:0;
    const subTag=subN?`<span class="mx-subtag ${subDone>=subN?"ok":""}" title="ข้อย่อย ${subDone}/${subN}">${window.I18N&&I18N.lang==="en"?"sub ":"ย."}${subDone}/${subN}</span>`:"";
    let main;
    if(it.freq==="weekly"){
      const n=(s.weeks||[]).filter(Boolean).length;
      main=n>=4?`<span class="mx-ok">✓</span>`:n>0?`<span class="mx-val">${n}/4</span>`:`<span class="mx-none">·</span>`;
    }else main=s.done?`<span class="mx-ok">✓</span>`:`<span class="mx-none">·</span>`;
    const shot=(s.images&&s.images.length)?mxShotTag(s.images,`${m.name} · PM ${TH_MONTHS[mo-1]} ${year+543} · ข้อ ${it.no} ${it.name||""}`.split("|").join(" ")):"";
    return main+subTag+shot;
  };
  let html=`<div class="mx-head-bar">
    <button class="rec-back" onclick="document.getElementById('recMachine').value='ALL';renderRecords()">← กลับดูทุกเครื่อง</button>
    <span class="mx-title" style="color:${m.color}">${escapeHtml(m.name)}</span>
    <span class="mx-sub">PM ปี ${year+543} · ${items.length} รายการ</span>
    <button type="button" id="mxImgToggle" class="mx-img-toggle" title="ซ่อนรูปเพื่อให้แถวเตี้ยลง">${mxShowImgs?"ซ่อนรูป":"แสดงรูป"}</button>
  </div>`+apprStripPm(code,year,recs,selMonth);
  html+=`<div class="mx-scroll"><table class="mx-table"><thead><tr><th class="mx-item-col">รายการตรวจสอบและบำรุงรักษา</th>`;
  for(let mo=1;mo<=12;mo++){
    const rec=pmRecOf(recs,code,mo);
    const {done,total}=pmProgressOf(code,rec,mo);
    const ovw=pmOverwritten(rec);
    html+=`<th class="mx-date ${String(mo)===String(selMonth)?"mx-date-sel":""}${ovw?" mx-date-dup":""}${year===new Date().getFullYear()&&mo===new Date().getMonth()+1?" mx-date-now":""}"
      title="${PM_MONTHS[mo-1]} ${done}/${total}${ovw?` — ${rec.created_by} เริ่มไว้ แล้ว ${rec.updated_by} บันทึกทับ`:""}">
      <span class="mx-dnum">${PM_MONTHS[mo-1]}</span>
      ${done>=total&&total?`<span class="mx-dtag mx-dok">✓</span>`:done>0?`<span class="mx-dtag mx-dwarn">${done}/${total}</span>`:`<span class="mx-dtag">-</span>`}
      ${ovw?`<span class="mx-dtag mx-ddup" title="${escapeHtml(rec.created_by)} เริ่มไว้ แล้ว ${escapeHtml(rec.updated_by)} มาบันทึกทับ (${fmtDateTime(rec.updated_at)})">ทับ</span>`:""}
      ${rec&&rec.approved_by?`<span class="mx-appr" title="อนุมัติแล้ว">✓</span>`:""}
      ${noteTag(rec,"pm")}
    </th>`;
  }
  html+=`</tr></thead><tbody>`;
  items.forEach((it)=>{
    const yOnly=it.yearly&&it.yearly.only;
    const onlyMo=it.months&&it.months.length;   // ฟอร์มถมบางเดือนไว้ = ทำเฉพาะเดือนที่เปิด
    const freq=`<span class="pm-freq pm-freq-${yOnly||onlyMo?"year":it.freq}">${
      yOnly?`รายปี (${PM_MONTHS[it.yearly.month-1]})`
      :onlyMo?`${escapeHtml(pmMonthsLabel(it.months))} (${escapeHtml(pmMonthsText(it.months))})`
      :(it.freq==="weekly"?"รายสัปดาห์":"รายเดือน")}</span>`;
    const subs=(it.subs||[]).map((sb,si)=>{
      const sm=it.subMonths&&it.subMonths[si];   // รอบของข้อย่อยที่ตั้งแยกไว้
      const cyc=Array.isArray(sm)&&sm.length&&sm.length<12?` · ${pmMonthsLabel(sm)} (${pmMonthsText(sm)})`:"";
      return `<span class="mx-sub-name" title="${escapeHtml(sb+cyc)}">↳ ${escapeHtml(sb)}${cyc?`<b class="mx-sub-cyc">${escapeHtml(cyc)}</b>`:""}</span>`;
    }).join("");
    /* โครงเดียวกับตาราง Daily (mx-item-wrap): เลขข้อ+ป้ายความถี่บรรทัดบน ชื่อบรรทัดล่าง
     * รูปย่อชิดขวาในคอลัมน์กว้างคงที่ ทุกแถวจึงตรงกันและสูงเท่ากันไม่ว่าข้อไหนมีรูปหรือไม่ */
    html+=`<tr><td class="mx-item-col"><div class="mx-item-wrap">
      <div class="mx-item-txt">
        <span class="mx-item-head"><span class="mx-item-no">${escapeHtml(String(it.no))}</span>${freq}</span>
        <span class="mx-item-name" title="${escapeHtml(it.name)}">${escapeHtml(it.name)}</span>
        ${subs}
      </div>
      ${pmMatrixImgs(code,it.no)}
    </div></td>`;
    for(let mo=1;mo<=12;mo++)html+=`<td class="mx-cell pm-rec-cell" data-mc="${code}" data-mo="${mo}">${cell(it,mo)}</td>`;
    html+=`</tr>`;
  });
  // แถวล่าง: ผู้บันทึก + อนุมัติ + แก้ไข
  html+=`<tr class="mx-foot"><td class="mx-item-col">ผู้บันทึก / จัดการ</td>`;
  const nowD=new Date(), curIdx=nowD.getFullYear()*12+nowD.getMonth();
  for(let mo=1;mo<=12;mo++){
    const rec=pmRecOf(recs,code,mo);
    /* เดือนที่ยังไม่ได้ทำ (ไม่มีใบ/มีแต่ไม่ได้ติ๊กอะไร) ที่ผ่านมาแล้ว = ปุ่ม Approve − ใส่ "-" ทุกข้อ (25 ก.ย. 2026)
     * ⚠ ใส่คลาส pm-appr-btn ด้วย ให้ role-noapprove ซ่อน — ตัวผูก Approve ปกติต้องกัน .pm-dash ออก */
    const blankMo=(!rec||pmNothingDoneUI(rec))&&(year*12+mo-1)<=curIdx&&pmProgressOf(code,rec,mo).total>0;
    if(blankMo){
      html+=`<td class="mx-cell mx-actions mx-cell-blank"><span class="mx-op">—</span>
        ${canApproveUI()?`<button class="pm-appr-btn mx-dash pm-dash" data-mc="${escapeHtml(code)}" data-mo="${mo}" title="เดือนนี้ไม่ได้ทำ PM — ใส่ - ทุกข้อแล้วอนุมัติ">Approve −</button>`:""}
        <button class="pm-rec-edit" data-mc="${code}" data-mo="${mo}">แก้</button></td>`;
      continue;
    }
    html+=`<td class="mx-cell mx-actions">
      <span class="mx-op">${escapeHtml(((rec&&(rec.updated_by||rec.created_by))||"-").slice(0,10))}</span>
      ${rec?(rec.approved_by?`<span class="mx-appr-ok" title="โดย ${escapeHtml(rec.approved_by)}">✓ อนุมัติ</span>
                              <button class="pm-appr-btn pm-reject" data-id="${rec.id}" title="ถอนอนุมัติ (โดย ${escapeHtml(rec.approved_by)})">REJECT</button>`
                            :`<button class="pm-appr-btn" data-id="${rec.id}">Approve</button>`):""}
      <button class="pm-rec-edit" data-mc="${code}" data-mo="${mo}">แก้</button>
    </td>`;
  }
  html+=`</tr></tbody></table></div>`;
  html+=`<div class="mx-legend"><span><b class="mx-ok">✓</b> ทำแล้ว</span><span><b class="mx-val">n/4</b> รายสัปดาห์ทำบางสัปดาห์</span><span><b class="mx-none">·</b> ยังไม่ทำ</span></div>`;
  return html;
}
/* รูปย่อในตาราง PM — ให้เหมือนตาราง Daily (matrixImgs)
 * PM ไม่มีข้อย่อยที่มีเลข เลยไม่ต้องยืมรูปข้อแม่ และ PM_GUIDES โหลดไว้แล้วตอนเข้าหน้า
 * ใช้ปุ่ม "ซ่อนรูป/แสดงรูป" (mxShowImgs) ตัวเดียวกับฝั่ง Daily */
function pmMatrixImgs(code,no){
  if(!mxShowImgs)return"";
  const imgs=((PM_GUIDES||{})[code]||[]).filter((g)=>String(g.itemNo)===String(no));
  if(!imgs.length)return MX_IMG_GAP;
  return `<span class="mx-item-imgs">`+imgs.map((g)=>
    `<img src="/uploads/${escapeHtml(g.file)}?v=${g.v||0}" data-cap="${escapeHtml(g.caption||"")}" loading="lazy" title="คลิกดูรูปใหญ่" />`
  ).join("")+`</span>`;
}
function bindPmRecMatrix(){
  bindNoteTags();
  const year=+$("recYear").value||new Date().getFullYear();
  document.querySelectorAll(".mx-item-imgs img").forEach((img)=>{
    img.onclick=(e)=>{ e.stopPropagation(); openLightbox(img.src,img.dataset.cap); };
  });
  const tg=$("mxImgToggle"); if(tg)tg.onclick=toggleMatrixImgs;
  document.querySelectorAll(".as-go-pm").forEach((b)=>{ b.onclick=()=>approveAllPm({machine:b.dataset.mc,btn:b}); });
  /* 7 ต.ค. 2026 หน้างาน: "รายการทั้งหมดของ PM ทำไมกดตารางได้ ต้องกดไม่ได้เหมือน Daily" — ช่องในตารางดูอย่างเดียว
   * แก้ใบ = ปุ่ม "แก้" แถวล่าง (ตาราง Daily ก็แบบนี้) · จุด 📷 ในช่องยังกดดูรูปได้ (initMxShots ดัก capture) */
  document.querySelectorAll(".pm-rec-edit").forEach((b)=>{
    b.onclick=(e)=>{ e.stopPropagation(); openPmModal(b.dataset.mc,+b.dataset.mo,year); };
  });
  // ⚠ .pm-reject ก็เป็น .pm-appr-btn (ให้ role-noapprove ซ่อนได้) — กันออกจากตัวผูก Approve
  document.querySelectorAll(".pm-appr-btn:not(.pm-dash):not(.pm-card-btn)").forEach((b)=>{
    b.onclick=async(e)=>{ e.stopPropagation(); await approvePmRecord(+b.dataset.id,b.classList.contains("pm-reject"),year); };
  });
  document.querySelectorAll(".pm-dash:not(.pm-appr-month):not(.pm-appr-year)").forEach((b)=>{
    b.onclick=async(e)=>{ e.stopPropagation(); await approvePmBlank(b.dataset.mc,+b.dataset.mo,year,b); };
  });
}
// อนุมัติ PM ทั้งหมดตามที่กรองอยู่ (ปี + เดือน + เครื่อง)
async function approveAllPm(opts){
  /* opts = {year, month, machine} จากหน้า PM (แถว Approve ใต้ตาราง / การ์ดรายเครื่อง — 30 ก.ย. 2026)
   * ไม่ส่ง = อ่านจากหน้ารายการทั้งหมดเหมือนเดิม */
  opts=opts||{};
  const year=opts.year||+$("recYear").value||new Date().getFullYear();
  const month=opts.year?(+opts.month||0):($("recMonth").value?+$("recMonth").value:0);
  const mc=opts.machine||(opts.year?"ALL":$("recMachine").value);
  const zone=opts.year?currentZone:recZoneVal();
  await ensurePmData(year);
  const target=(PM_RECORDS||[]).filter((r)=>r.year===year&&(!month||r.month===month)
    &&(mc==="ALL"||r.machine===mc)&&inZone(r.machine,zone)&&!r.approved_by
    &&(r.items||[]).some((i)=>i.done||i.skip));
  const scope=`${month?TH_MONTHS[month-1]+" ":"ทั้งปี "}${year+543}`
    +((SHOW_ZONE_LAYER&&zone!=="ALL")?` · ${(zoneInfo(zone).name||zone).toUpperCase()}`:"")
    +(mc==="ALL"?"":" · "+((machineMap[mc]||{}).name||mc));
  // เดือนที่ไม่ได้ทำที่จะใส่ "-" ให้ — ถาม server (กติกาอยู่ที่ pmFillTargets() ที่เดียว)
  let pv=null;
  try{ pv=await api("/api/pm/approve-all",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({year,month,machine:mc,zone,preview:true})}); }catch{}
  const fillN=(pv&&pv.fillCount)||0;
  if(!target.length&&!fillN){
    await niceConfirm({icon:"📭",title:"ไม่มีรายการรออนุมัติ",message:`PM ${scope} ไม่มีรายการที่รออนุมัติ`,okText:"ปิด",cancelText:null});
    return;
  }
  const names=target.slice(0,10).map((r)=>{
    const {done,total}=pmProgressOf(r.machine,r,r.month);
    return `• ${PM_MONTHS[r.month-1]} ${(machineMap[r.machine]||{}).name||r.machine} (${done}/${total})`;
  }).join("\n");
  const pend=niceConfirm({icon:"✓",title:`อนุมัติ ${target.length} รายการ`,
    message:`PM ${scope}${names?`\n${names}`:""}${target.length>10?`\n…และอีก ${target.length-10} รายการ`:""}`,
    okText:"อนุมัติทั้งหมด",cancelText:"ยกเลิก"});
  /* ติ๊ก "ใส่ - ให้เดือนที่ไม่ได้ทำ" (ติ๊กไว้ให้แล้ว ตามที่หัวหน้าขอ 25 ก.ย. 2026) — เสียบเข้ากล่องของ niceConfirm
   * เก็บ element ไว้อ่านค่า เพราะพอกดปุ่มกล่องถูกลบออกจากหน้าไปแล้ว */
  let fillBox=null;
  if(fillN){
    const card=[...document.querySelectorAll(".nice-card")].pop();
    if(card){
      card.querySelector(".nice-btns").insertAdjacentHTML("beforebegin",
        `<label class="apr-fill"><input type="checkbox" checked><span>ใส่ <b>"-"</b> ทุกข้อให้เดือนที่ไม่ได้ทำ <b>${fillN}</b> ใบ แล้วอนุมัติไปด้วย
          <small>ไม่รวมเดือนนี้ · ช่างมาแก้ใบของเดือนนั้นทีหลังได้</small></span></label>`);
      fillBox=card.querySelector(".apr-fill input");
    }
  }
  const ok=await pend;
  if(!ok)return;
  const fillMissing=!!(fillBox&&fillBox.checked);
  const btn=opts.btn||$("approveAllBtn"); const old=btn?btn.textContent:"";
  if(btn){btn.disabled=true;btn.textContent="กำลังอนุมัติ…";}
  const r=await api("/api/pm/approve-all",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({year,month,machine:mc,zone,fillMissing})});
  if(btn){btn.disabled=false;btn.textContent=old;}
  if(r&&r.ok){
    pmEditYear=year; await refreshPmViews();
    await niceConfirm({icon:"✓",title:"อนุมัติเรียบร้อย",message:`อนุมัติแล้ว ${r.changed} รายการ${r.filled?` · ใส่ "-" ให้เดือนที่ไม่ได้ทำ ${r.filled} ใบ`:""}`,okText:"เยี่ยม",cancelText:null});
  }else{
    await niceConfirm({icon:"❌",title:"ไม่สำเร็จ",message:(r&&r.error)||"อนุมัติไม่สำเร็จ",okText:"ปิด",cancelText:null});
  }
}
// ต้องตรงกับ pmNothingDone() ใน server.js
const pmNothingDoneUI=(r)=>!(r.items||[]).some((i)=>i.done||i.skip||i.ydone||(Array.isArray(i.weeks)&&i.weeks.some(Boolean))
  ||(Array.isArray(i.subs)&&i.subs.some((x)=>x&&(x.done||x.skip))));
async function approvePmBlank(code,mo,year,btn){
  const m=machineMap[code]||{name:code};
  const ok=await niceConfirm({icon:"✓",title:"อนุมัติเดือนที่ไม่ได้ทำ PM",
    message:`${m.name} · PM ${TH_MONTHS[mo-1]} ${year+543} ยังไม่ได้ทำ\n\nระบบจะใส่ "-" (ไม่ได้ทำ/ยกเว้น) ทุกข้อที่ต้องทำเดือนนี้ แล้วอนุมัติในชื่อคุณ\nช่างมาแก้ใบทีหลังได้`,
    okText:'ใส่ "-" แล้วอนุมัติ',cancelText:"ยกเลิก"});
  if(!ok)return;
  if(btn){ btn.disabled=true; btn.textContent="…"; }
  try{
    const r=await api("/api/pm/fill-dash",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({machine:code,year,month:mo})});
    if(!r||!r.ok)throw new Error((r&&r.error)||"ลองใหม่อีกครั้ง");
    pmEditYear=year; await refreshPmViews();
  }catch(e){
    if(btn){ btn.disabled=false; btn.textContent="Approve −"; }
    niceAlert({title:"อนุมัติไม่สำเร็จ",message:(e&&e.message)||"ลองใหม่อีกครั้ง"});
  }
}
async function approvePmRecord(id,undo,year){
  const r=await api(`/api/pm/approve/${id}`,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({undo:!!undo})});
  if(r&&r.ok){ pmEditYear=year||pmEditYear; await refreshPmViews(); }
  else niceAlert({title:"อนุมัติไม่สำเร็จ",message:(r&&r.error)||"ลองใหม่อีกครั้ง"});
}
// Export ในหน้ารายการทั้งหมด (แยก Daily / PM)
function recExportClick(){
  if(recType!=="pm"){ exportExcel("records"); return; }
  const mc=$("recMachine").value, year=$("recYear").value;
  exportPmBook(year,$("recExport"),mc==="ALL"?null:mc);
}

/* ---------- ใบซ้ำ: เครื่องเดียวกัน + วันเดียวกัน มีมากกว่า 1 ใบ (9 ก.ย. 2026) ----------
 * หน้างานถาม: "แล้ว Leader จะรู้ได้ไงว่ามีการเช็คซ้ำ" — คำตอบเดิมคือ **ไม่รู้เลย**
 *   - ตารางเครื่องรายเดือนเก็บใบเดียวต่อวัน (r.id ใหม่สุดชนะ) ใบเก่าหายจากจอไปเฉย ๆ
 *   - ปุ่ม Approve ไม่มีคำเตือน กดอนุมัติทีละใบได้ปกติ (เจอจริง: SISINSCOV 2 ก.ย. อนุมัติไป 4 ใบ)
 *   - **ตอน export สองใบเขียนลงช่องเดียวกันของใบจริง ใบหลังทับใบแรกแบบเงียบ ๆ**
 *     ถ้าใบหนึ่งติ๊ก O อีกใบติ๊ก X ในฟอร์มที่ส่งออกจะเหลือค่าเดียวโดยไม่มีร่องรอย
 * ใบซ้ำเกิดได้ 2 ทาง: คนกรอกกดยืนยัน "บันทึกซ้ำ" เอง · หรือ 2 คนกรอกพร้อมกันคนละเครื่อง
 * (ฝั่ง server กันไว้ด้วย 409 อยู่แล้ว แต่ยอมให้ผ่านถ้าส่ง allowDup:1 มา)
 * ⚠ PM ซ้ำไม่ได้อยู่แล้ว — POST /api/pm/records เป็น upsert ด้วย machine+year+month */
function dupCount(rows){
  const n = {};
  (rows || []).forEach((r) => { const k = r.machine + "|" + r.date; n[k] = (n[k] || 0) + 1; });
  return n;
}
const dupKeys = (rows) => { const n = dupCount(rows); return Object.keys(n).filter((k) => n[k] > 1); };
// แถบเตือนบนหัวตาราง — กดที่ชิปแล้วเปิดดูใบทั้งหมดของวันนั้น
function dupBanner(rows){
  const n = dupCount(rows);
  const keys = Object.keys(n).filter((k) => n[k] > 1).sort();
  if(!keys.length) return "";
  const chip = (k) => {
    const i = k.lastIndexOf("|"), mc = k.slice(0, i), ymd = k.slice(i + 1);
    return `<button type="button" class="dup-chip" onclick="openDayModal('${ymd}')"
      title="กดดูใบทั้งหมดของวันนี้">${escapeHtml((machineMap[mc]||{}).name||mc)} · ${fmtDate(ymd)} <b>×${n[k]}</b></button>`;
  };
  return `<div class="dup-bar">
    <div class="dup-bar-h">⚠ ใบซ้ำ ${keys.length} รายการ</div>
    <div class="dup-bar-sub">เครื่องเดียวกัน วันเดียวกัน มีมากกว่า 1 ใบ — ตอน Export จะเขียนทับกันเหลือใบเดียว ควรลบใบที่เกินทิ้ง</div>
    <div class="dup-chips">${keys.slice(0,12).map(chip).join("")}${keys.length>12?`<span class="dup-more">…และอีก ${keys.length-12}</span>`:""}</div>
  </div>`;
}
/* กด Approve / Approve − / REJECT แล้วตารางวาดใหม่ทั้งก้อน -> ตำแหน่งเลื่อนเด้งกลับต้นตาราง
 * หัวหน้าต้องเลื่อนไปหาวันเดิมใหม่ทุกครั้ง (หน้างานทัก 25 ก.ย. 2026 "กดแล้วต้องเลื่อนไปใหม่")
 * จำ scroll ของ .content (แนวตั้ง) + .mx-scroll (ตารางแนวนอน) ไว้ แล้วคืนหลังวาดเสร็จ
 * คืนเฉพาะตอน "หน้าเดิม" (ประเภท/พื้นที่/เครื่อง/ปี/เดือนเดียวกัน) — เปลี่ยนเครื่อง/เดือนจริงต้องเริ่มบนสุด
 * SSE refresh ก็ผ่านตรงนี้ คนอื่นบันทึกใบแล้วจอเราไม่กระโดดด้วย */
let recScrollKey="";
/* ตารางรายเดือน/รายวันบนจอแคบ: เปิดแล้วเลื่อนไปที่ "ตอนนี้" เอง (23 ต.ค. 2026)
 * หน้างาน: "เช็คของ ZONE อื่นๆ ในโทรศัพท์แย่มาก" (ใบ PM · เช็ค FIXTURE) — มือถือเห็นแค่ ม.ค.–เม.ย. หรือวันที่ 1–2
 * ต้องเลื่อนขวาไปหาเดือน/วันปัจจุบันเองทุกครั้ง · คอลัมน์ที่เลือกไว้ (mx-date-sel) มาก่อน "วันนี้/เดือนนี้" (mx-date-now)
 * เลื่อนเฉพาะตอนเปิดหน้าใหม่ — วาดซ้ำหน้าเดิม (Approve / SSE) ยังคืนตำแหน่งเดิมตาม recScrollKey · จอกว้างที่เห็นครบแล้วไม่ขยับ */
function scrollColIntoView(sc,th,firstSel){
  if(!sc||!th||sc.scrollWidth<=sc.clientWidth+4)return;
  const first=sc.querySelector(firstSel), fw=first?first.offsetWidth:0;
  sc.scrollLeft=Math.max(0,th.offsetLeft-fw-Math.max(0,(sc.clientWidth-fw-th.offsetWidth)/2));
}
function mxScrollToNow(root){
  const sc=root&&root.querySelector(".mx-scroll"); if(!sc)return;
  scrollColIntoView(sc,sc.querySelector("th.mx-date-sel")||sc.querySelector("th.mx-date-now"),"th.mx-item-col");
}
/* ปุ่ม Approve All ข้างนอก (14 ต.ค. 2026) — เฉพาะตอนดู "ทุกเครื่อง" และมีสิทธิ์อนุมัติในพื้นที่นี้ · เข้าเครื่องแล้วใช้แถบอนุมัติรายเครื่องแทน */
function syncApproveAllBtn(){
  const b=$("approveAllBtn"); if(!b)return;
  b.hidden=!($("recMachine").value==="ALL"&&canApproveUI()&&!zoneReadOnly());
  if(!b.disabled)b.textContent=recType==="pm"?($("recMonth").value?"✓ Approve All (เดือนนี้)":"✓ Approve All (ทั้งปี)"):"✓ Approve All";
}
function renderRecords(){
  syncApproveAllBtn();
  // เปลี่ยนเดือน/พื้นที่แล้วยังไม่มีสถานะรับรองของเดือนนั้น → โหลดแล้ววาดซ้ำ (ครั้งแรกวาดไปก่อนไม่ต้องรอ)
  if(recType==="daily"&&$("recMonth").value&&supSignFor!==`${currentZone}|${$("recYear").value}|${$("recMonth").value}`)
    loadSupSigns().then(()=>{ if(!$("view-records").classList.contains("hidden"))renderRecordsNow(); });
  const key=[recType,currentZone,$("recMachine").value,$("recYear").value,$("recMonth").value].join("|");
  const content=document.querySelector(".content"), mx0=document.querySelector("#view-records .mx-scroll");
  const keep=key===recScrollKey?{top:content?content.scrollTop:0,
    mxL:mx0?mx0.scrollLeft:0, mxT:mx0?mx0.scrollTop:0}:null;
  recScrollKey=key;
  const done=renderRecordsNow();
  if(!keep){
    const go=()=>mxScrollToNow(document.getElementById("view-records"));
    if(done&&done.then)return done.then(go);
    go(); return done;
  }
  const restore=()=>{
    const mx=document.querySelector("#view-records .mx-scroll");
    if(mx){ mx.scrollLeft=keep.mxL; mx.scrollTop=keep.mxT; }
    if(content)content.scrollTop=keep.top;
  };
  if(done&&done.then)return done.then(restore); // PM วาดแบบ async (รอโหลดข้อมูลก่อน)
  restore();
}
function renderRecordsNow(){
  // #recZone คือแหล่งความจริงเดียวของโซน (ปุ่ม "กลับ" กับการ์ดเซ็ตค่าลงไปตรง ๆ)
  syncZoneFromSelect();
  if(recType==="pm")return renderRecordsPm();
  const mc=$("recMachine").value, year=$("recYear").value, month=$("recMonth").value;
  const zone=currentZone;
  let rows=allRecords.filter((r)=>{
    const d=new Date(r.date+"T00:00:00");
    if(mc!=="ALL"&&r.machine!==mc)return false;
    if(isHiddenMc(r.machine))return false;      // เครื่องที่ซ่อนไว้ ไม่ต้องขึ้นในรายการทั้งหมด
    if(!inZone(r.machine,zone))return false;
    if(year&&d.getFullYear()!==+year)return false;
    if(month&&d.getMonth()+1!==+month)return false;
    return true;
  });
  const wrap=document.querySelector("#view-records .table-wrap");
  if(!zMachines().length){
    wrap.innerHTML=`<div class="zone-empty">
      <div class="ze-ic">🏗️</div>
      <div class="ze-title">${escapeHtml((zoneInfo(currentZone).name||currentZone).toUpperCase())} ยังไม่มีเครื่อง</div>
      ${zoneEmptyAdd("daily")}
    </div>`;
    return;
  }
  /* แถบ "ใบซ้ำ" ขึ้นเหนือทุกชั้นของหน้านี้ — ชั้นเดือน / ชั้นเครื่อง / ตารางเครื่องเดียว
   * เพื่อให้ Leader เห็นตั้งแต่ยังไม่เจาะเข้าไป ไม่ต้องไปสะดุดเอาตอนอยู่ในตาราง */
  const dupBar=dupBanner(rows);
  if(mc!=="ALL"){
    // ===== โหมดเครื่องเดียว: ตาราง Excel (แถว=หัวข้อ, คอลัมน์=วันที่) =====
    wrap.innerHTML=dupBar+renderMachineMatrix(mc, rows);
    bindMatrixEvents();
    return;
  }
  // ===== ทุกเครื่อง + ทั้งปี (ไม่เลือกเดือน) → แสดงการ์ดเดือนก่อน =====
  if(!month){
    wrap.innerHTML=dupBar+renderMonthCards(rows, year);
    bindMonthEvents();
    return;
  }
  // ===== เลือกเดือนแล้ว แต่ยังไม่เลือกโซน → การ์ด ZONE (ปิดไว้ ดู SHOW_ZONE_LAYER) =====
  if(SHOW_ZONE_LAYER&&zone==="ALL"){
    wrap.innerHTML=dupBar+renderZoneCards(rows, month);
    bindZoneEvents();
    return;
  }
  // ===== การ์ดสรุปต่อเครื่อง =====
  wrap.innerHTML=dupBar+renderMachineCards(rows);
  bindCardEvents();
}

// ชั้น ZONE (หลังเลือกเดือน) — ตอนนี้มีโซนเดียวคือ AUTOMATION
// โซนที่ยังไม่มีข้อมูลก็แสดงด้วย (จาง ๆ) เพื่อให้เห็นว่ามีโซนอะไรบ้างในระบบ
function renderZoneCards(rows, month){
  const backBar=`<div class="mx-head-bar">
    <button class="rec-back" onclick="recBackToMonths()">← กลับเลือกเดือน</button>
    <span class="mx-title">${TH_MONTHS[(+month)-1]}</span>
    <span class="mx-sub">เลือกพื้นที่ที่ต้องการดู</span>
  </div>`;
  const list=ZONES.length?ZONES:[{code:"AUTOMATION",name:"Automation",color:"#3b82f6",icon:"🤖"}];
  let html=backBar+`<div class="rec-cards zone-cards">`;
  list.forEach((z)=>{
    const recs=rows.filter((r)=>zoneOfMachine(r.machine)===z.code);
    const machineSet=new Set(recs.map((r)=>r.machine));
    const totalMc=MACHINES.filter((m)=>m.zone===z.code&&!m.hidden).length;
    const totalNG=recs.reduce((a,r)=>a+countNG(r),0);
    const notApproved=recs.filter((r)=>!r.approved_by).length;
    html+=`<div class="zone-card${recs.length?"":" zone-card-empty"}" data-zone="${z.code}" style="--zone-color:${z.color||"#64748b"}">
      <div class="zn-bar" style="background:${z.color||"#64748b"}"></div>
      <div class="zn-body">
        <div class="zn-head">
          <span class="zn-icon">${z.icon||"🏭"}</span>
          <span class="zn-name">${escapeHtml((z.name||z.code).toUpperCase())}</span>
        </div>
        <div class="zn-desc">Daily Check Machine</div>
        <div class="rc-stats">
          <span class="rc-stat"><b>${machineSet.size}</b>/${totalMc} เครื่อง</span>
          <span class="rc-stat"><b>${recs.length}</b> รายการ</span>
          ${recs.length
            ? (totalNG?`<span class="rc-stat rc-ng">⚠ ผิดปกติ ${totalNG}</span>`:`<span class="rc-stat rc-ok">✓ ปกติ</span>`)
            +(notApproved?`<span class="rc-stat rc-pend">รออนุมัติ ${notApproved}</span>`:`<span class="rc-stat rc-ok">อนุมัติครบ</span>`)
            : `<span class="rc-stat rc-warn">ยังไม่มีข้อมูลเดือนนี้</span>`}
        </div>
      </div>
      <button class="zn-go" data-zone="${z.code}">ดูเครื่อง →</button>
    </div>`;
  });
  return html+`</div>`;
}
function bindZoneEvents(){
  document.querySelectorAll(".zone-card,.zn-go").forEach((el)=>{
    el.onclick=(e)=>{ e.stopPropagation();
      if($("recZone"))$("recZone").value=el.dataset.zone;
      $("recMachine").value="ALL"; renderRecords(); };
  });
}

/* กลับไปชั้นการ์ดเดือนของ Daily (3 พ.ย. 2026)
 * หน้างาน: Dashboard → กดเครื่อง → กลับดูทุกเครื่อง → กลับเลือกเดือน = ไม่มีข้อมูล
 * dashJump โหลด allRecords แค่เดือนที่ดูอยู่ พอปุ่มล้างเดือนแล้ววาดเลย การ์ดเดือนจึงเห็นแค่ของที่ค้างอยู่
 * ⚠ ต้องโหลดทั้งปีก่อนวาดเสมอ ไม่งั้น "ว่าง" จะแปลว่ายังไม่ได้โหลด · โหลดไม่สำเร็จ = คืนเดือนเดิม */
async function recBackToMonths(){
  const prev=$("recMonth").value;
  $("recMonth").value="";
  document.querySelector("#view-records .table-wrap").innerHTML=`<div class="rec-empty">กำลังโหลดข้อมูล…</div>`;
  try{ await loadRecords(); }
  catch(e){ $("recMonth").value=prev; loadFail("ใบเช็คทั้งปี",e); }
  renderRecords();
}
// การ์ดเดือน (ทุกเครื่อง + ทั้งปี)
function renderMonthCards(rows, year){
  if(!rows.length)return `<div class="rec-empty">ไม่มีข้อมูล${year?`ในปี ${(+year)+543}`:""}</div>`;
  // จัดกลุ่มตามเดือน
  const byMonth={};
  rows.forEach((r)=>{ const mo=new Date(r.date+"T00:00:00").getMonth()+1; (byMonth[mo]=byMonth[mo]||[]).push(r); });
  const months=Object.keys(byMonth).map(Number).sort((a,b)=>b-a); // เดือนใหม่ก่อน
  let html=`<div class="mo-hint">เลือกเดือนที่ต้องการดู</div><div class="rec-cards mo-cards">`;
  months.forEach((mo)=>{
    const recs=byMonth[mo];
    const machineSet=new Set(recs.map((r)=>r.machine));
    const totalNG=recs.reduce((a,r)=>a+countNG(r),0);
    const notApproved=recs.filter((r)=>!r.approved_by).length;
    const dupN=dupKeys(recs).length;
    html+=`<div class="mo-card" data-month="${mo}">
      <div class="mo-name">${TH_MONTHS[mo-1]}</div>
      <div class="mo-stats">
        <span class="mo-stat"><b>${machineSet.size}</b> เครื่อง</span>
        <span class="mo-stat"><b>${recs.length}</b> รายการ</span>
        ${totalNG?`<span class="mo-stat rc-ng">⚠ ผิดปกติ ${totalNG}</span>`:`<span class="mo-stat rc-ok">✓ ปกติ</span>`}
        ${notApproved?`<span class="mo-stat rc-pend">รออนุมัติ ${notApproved}</span>`:`<span class="mo-stat rc-ok">อนุมัติครบ</span>`}
        ${dupN?`<span class="mo-stat rc-dup">⚠ ใบซ้ำ ${dupN}</span>`:""}
      </div>
      <span class="mo-go">ดูเครื่อง →</span>
    </div>`;
  });
  html+=`</div>`;
  return html;
}
function bindMonthEvents(){
  document.querySelectorAll(".mo-card").forEach((el)=>{
    el.onclick=()=>{ $("recMonth").value=el.dataset.month; renderRecords(); };
  });
}

// การ์ดสรุปต่อเครื่อง (โหมดทุกเครื่อง)
function renderMachineCards(rows){
  const month=$("recMonth").value;
  const zone=recZoneVal();
  // เปิด SHOW_ZONE_LAYER เมื่อไหร่ ชั้นบนของการ์ดเครื่องจะเป็น ZONE แทนเดือน
  const backBar=(SHOW_ZONE_LAYER&&zone!=="ALL")
    ?`<div class="mx-head-bar"><button class="rec-back" onclick="document.getElementById('recZone').value='ALL';renderRecords()">← กลับเลือกพื้นที่</button><span class="mx-title" style="color:${zoneInfo(zone).color}">${zoneInfo(zone).icon||"🏭"} ${escapeHtml((zoneInfo(zone).name||zone).toUpperCase())}</span>${month?`<span class="mx-sub">${TH_MONTHS[(+month)-1]}</span>`:""}</div>`
    :(month?`<div class="mx-head-bar"><button class="rec-back" onclick="recBackToMonths()">← กลับเลือกเดือน</button><span class="mx-title">${TH_MONTHS[(+month)-1]}</span></div>`:"");
  if(!rows.length)return backBar+`<div class="rec-empty">ไม่มีข้อมูลในช่วงที่เลือก</div>`;
  // จัดกลุ่มตามเครื่อง
  const byMc={};
  rows.forEach((r)=>{ (byMc[r.machine]=byMc[r.machine]||[]).push(r); });
  // เรียงตามลำดับ MACHINES
  const order=MACHINES.map((m)=>m.code).filter((c)=>byMc[c]);
  let html=backBar+`<div class="rec-cards">`;
  order.forEach((code)=>{
    const recs=byMc[code].sort((a,b)=>a.date<b.date?1:-1);
    const m=machineMap[code]||{name:code,color:"#888"};
    const totalNG=recs.reduce((a,r)=>a+countNG(r),0);
    const days=recs.length;
    const notApproved=recs.filter((r)=>!r.approved_by).length;
    const incomplete=recs.filter((r)=>{const t=(r.items||[]).length;return countDone(r)<t;}).length;
    const dupDays=dupKeys(recs).length;     // วันที่มีใบซ้อนกันมากกว่า 1 ใบ
    html+=`<div class="rec-card" data-mc="${code}">
      <div class="rc-bar" style="background:${m.color}"></div>
      <div class="rc-body">
        <div class="rc-name" style="color:${m.color}">${escapeHtml(m.name)}</div>
        <div class="rc-stats">
          <span class="rc-stat"><b>${days}</b> วันที่เช็ค</span>
          ${totalNG?`<span class="rc-stat rc-ng">⚠ ผิดปกติ ${totalNG}</span>`:`<span class="rc-stat rc-ok">✓ ปกติ</span>`}
          ${incomplete?`<span class="rc-stat rc-warn">ไม่ครบ ${incomplete} วัน</span>`:""}
          ${dupDays?`<span class="rc-stat rc-dup">⚠ ใบซ้ำ ${dupDays} วัน</span>`:""}
          ${notApproved?`<span class="rc-stat rc-pend">รออนุมัติ ${notApproved}</span>`:`<span class="rc-stat rc-ok">อนุมัติครบ</span>`}
        </div>
      </div>
      <button class="rc-view" data-mc="${code}">ดูตาราง →</button>
    </div>`;
  });
  html+=`</div>`;
  return html;
}
function bindCardEvents(){
  document.querySelectorAll(".rec-card,.rc-view").forEach((el)=>{
    el.onclick=(e)=>{ e.stopPropagation(); const code=el.dataset.mc; $("recMachine").value=code; renderRecords(); };
  });
}

// ตาราง Excel เครื่องเดียว (แถว=หัวข้อเช็ค, คอลัมน์=วันที่)
// รูปประกอบของหัวข้อในตารางเครื่องเดียว
//   เก็บ cache ต่อเครื่องเพราะ renderMachineMatrix เป็น sync (ถูกเรียกจากหลายที่)
//   โหลดเสร็จแล้วค่อยสั่งวาดใหม่ทีเดียว
let matrixGuides={};
// จำไว้ว่าผู้ใช้เลือกแสดงรูปในตารางหรือไม่ (รูปทำให้แถวสูงขึ้น บางคนอยากได้แบบแน่น ๆ)
let mxShowImgs=(localStorage.getItem("mxShowImgs")!=="0");
function toggleMatrixImgs(){
  mxShowImgs=!mxShowImgs;
  localStorage.setItem("mxShowImgs",mxShowImgs?"1":"0");
  renderRecords();
}
const MX_IMG_GAP = `<span class="mx-item-imgs mx-img-gap"></span>`;  // ที่ว่างแทนรูป ให้คอลัมน์ตรงกัน
function matrixImgs(code,no,noInherit){
  if(!mxShowImgs)return"";
  const gs=matrixGuides[code];
  if(!gs||!gs.length)return MX_IMG_GAP;
  let imgs=gs.filter((g)=>String(g.itemNo)===String(no)), inherit=false;
  if(!imgs.length){
    // ข้อย่อยไม่มีรูปของตัวเอง -> ใช้รูปของหัวข้อแม่ (6.3 -> 6)
    //   ตารางนี้หัวข้อแม่ไม่มีแถวของตัวเอง ถ้าไม่ทำแบบนี้รูปของข้อหลักจะไม่โผล่เลย
    const p=String(no).split(".")[0];
    if(p!==String(no)&&!noInherit){ imgs=gs.filter((g)=>String(g.itemNo)===p); inherit=imgs.length>0; }
  }
  if(!imgs.length)return MX_IMG_GAP;
  const tip=inherit?"รูปของหัวข้อหลัก — คลิกดูใหญ่"
                    :"คลิกดูรูปใหญ่";
  return `<span class="mx-item-imgs${inherit?" mx-img-inherit":""}">`+imgs.map((g)=>
    `<img src="/uploads/${escapeHtml(g.file)}" data-cap="${escapeHtml(g.caption||"")}" loading="lazy" title="${tip}" />`
  ).join("")+`</span>`;
}
function ensureMatrixGuides(code){
  if(matrixGuides[code])return;
  matrixGuides[code]=[];  // จองไว้ก่อน กันยิงซ้ำระหว่างรอ
  api("/api/guides/"+code).then((g)=>{
    matrixGuides[code]=Array.isArray(g)?g:[];
    if(matrixGuides[code].length&&$("recMachine").value===code)renderRecords();
  }).catch(()=>{});
}
function renderMachineMatrix(code, rows){
  ensureMatrixGuides(code);
  const m=machineMap[code]||{name:code,color:"#888"};

  /* ---------- คอลัมน์ = "ทุกวันในช่วงที่เลือก" ไม่ใช่ "วันที่มีใบ" ----------
   * กฎกลางของทั้งระบบ: **วันที่ยังไม่ได้เช็คต้องเห็น** เป็นช่องว่าง ๆ ไม่ใช่หายไปเฉย ๆ
   * ไม่งั้นแยกไม่ออกว่า "วันนั้นไม่ได้เช็ค" กับ "ไม่มีวันนั้นในตาราง"
   * (ตาราง PM กับ Fixture ทำแบบนี้อยู่แล้ว — คอลัมน์เป็น ม.ค.-ธ.ค. ครบเสมอ
   *  ฝั่ง Daily เพิ่งมาตามทีหลัง 3 ก.ย. 2026 หน้างานเป็นคนทัก)
   *
   * ปลอดภัยเรื่องข้อมูล: rangesNeeded() โหลด "ทั้งเดือน" (หรือทั้งปีถ้าไม่เลือกเดือน) มาแล้ว
   * ช่องว่างจึงแปลว่าไม่มีใบจริง ๆ ไม่ใช่แค่ยังไม่ได้โหลด
   * **ตัดวันในอนาคตทิ้ง** — กติกาเดียวกับตอน Export ที่เว้นว่างให้วันที่ยังไม่ถึง */
  const yv=+($("recYear").value||new Date().getFullYear());
  const mv=+($("recMonth").value||0);
  const today=new Date(); today.setHours(0,0,0,0);
  const from=new Date(yv,mv?mv-1:0,1);
  let to=mv?new Date(yv,mv,0):new Date(yv,11,31);
  if(to>today)to=today;
  const days=[];
  for(let d=new Date(from); d<=to; d.setDate(d.getDate()+1))days.push(toLocalYMD(d));

  const byDate={};
  rows.forEach((r)=>{ if(!byDate[r.date]||r.id>byDate[r.date].id)byDate[r.date]=r; });
  /* ⚠ บรรทัดบนเก็บ "ใบใหม่สุด" ของวันนั้นใบเดียว ใบที่เหลือหายจากตารางไปเลย
   * เก็บจำนวนใบต่อวันไว้ด้วย เพื่อติดป้ายบอกว่าวันนี้มีใบซ้อนกันอยู่กี่ใบ (9 ก.ย. 2026) */
  const dupN=dupCount(rows);
  // เรียงวันที่เก่า→ใหม่ (คอลัมน์) — ทุกวัน ไม่ใช่เฉพาะวันที่มีใบ
  const recs=days.map((ymd)=>byDate[ymd]||{date:ymd,blank:true,items:[]});
  const doneDays=days.filter((ymd)=>byDate[ymd]).length;

  if(!days.length)return `<div class="rec-empty"><button class="rec-back" onclick="document.getElementById('recMachine').value='ALL';renderRecords()">← กลับ</button><p>ช่วงที่เลือกยังไม่ถึงวันนี้</p></div>`;
  if(!rows.length&&!(CHECKLISTS[code]||[]).length)return `<div class="rec-empty"><button class="rec-back" onclick="document.getElementById('recMachine').value='ALL';renderRecords()">← กลับ</button><p>ไม่มีข้อมูลของ ${escapeHtml(m.name)} ในช่วงที่เลือก</p></div>`;
  // หาหัวข้อเช็คทั้งหมด (แถว) จาก checklist หรือจาก items
  let headItems=[];
  const cl=CHECKLISTS[code];
  if(cl&&cl.length){
    cl.forEach((it)=>{
      /* ข้อที่มีข้อย่อย = แถวหัวข้อใหญ่ (ชื่อเต็ม ตัวหนา ไม่มีช่องค่า) แล้วตามด้วยข้อย่อย (6 ต.ค. 2026)
       * หน้างาน: "ทำไมมันไม่มีหัวข้อใหญ่ให้อ่าน" — เดิมชื่อข้อแม่เป็นตัวเล็กพ่วงหน้าข้อย่อย ชื่อยาว
       * ("ตรวจสอบจำนวนการใช้งานของ Probe pin" ของ SIS) โดนตัดเหลือ "…ของ Prob…" อ่านไม่ออก
       * ข้อย่อยเก็บชื่อไว้ใน s.label (ไม่ใช่ s.item) */
      const pname=it.item||it.name||"";
      if(it.subs&&it.subs.length){
        headItems.push({no:it.no,name:pname,group:true});
        it.subs.forEach((s)=>headItems.push({no:s.no,name:s.label||s.item||s.name||"",sub:true}));
      }
      else headItems.push({no:it.no,name:pname,parent:""});
    });
  }else{
    // ไม่มี checklist → ดึงจาก items ของ record แรกๆ
    const seen={};
    recs.forEach((r)=>(r.items||[]).forEach((it)=>{ if(!seen[it.no]){seen[it.no]=1;headItems.push({no:it.no,name:it.item||"",parent:""});} }));
  }
  // map ค่า: byDay[recId][no] = item
  const cell=(r,no)=>{
    const it=(r.items||[]).find((x)=>String(x.no)===String(no));
    if(!it)return `<span class="mx-none">·</span>`;
    // มีรูปที่ช่างถ่ายไว้ = ติดจุดกล้องมุมช่อง คลิกดูได้ (ป้าย: เครื่อง · วันที่ · ข้อ)
    const shot=(it.images&&it.images.length)?mxShotTag(it.images,shotCap(it,[(machineMap[code]||{}).name||code,r.date?fmtDate(r.date):""].filter(Boolean).join(" · "))):"";
    if(it.result==="X")return `<span class="mx-ng">✕</span>`+shot;
    if(it.result==="O")return `<span class="mx-ok">○</span>`+shot;
    if(it.result)return `<span class="mx-sym">${escapeHtml(it.result)}</span>`+shot;
    if(it.value)return `<span class="mx-val">${escapeHtml(it.value)}</span>`+shot;
    return `<span class="mx-none">·</span>`+shot;
  };
  let html=`<div class="mx-head-bar">
    <button class="rec-back" onclick="document.getElementById('recMachine').value='ALL';renderRecords()">← กลับดูทุกเครื่อง</button>
    <span class="mx-title" style="color:${m.color}">${escapeHtml(m.name)}</span>
    <span class="mx-sub">${mv?TH_MONTHS[mv-1]+" "+(yv+543)+" · ":""}เช็คแล้ว ${doneDays}/${days.length} วัน</span>
    <button type="button" id="mxImgToggle" class="mx-img-toggle" title="ซ่อนรูปเพื่อให้แถวเตี้ยลง">${mxShowImgs?"ซ่อนรูป":"แสดงรูป"}</button>
  </div>`+apprStripDaily(code,rows,mv,days.filter((ymd)=>!byDate[ymd]&&ymd!==toLocalYMD(today)).length);   // วันนี้ยังไม่จบวัน ไม่นับว่า "ไม่ได้เช็ค"
  html+=`<div class="mx-scroll"><table class="mx-table"><thead><tr>
    <th class="mx-item-col">หัวข้อตรวจเช็ค</th>`;
  recs.forEach((r)=>{
    const d=new Date(r.date+"T00:00:00");
    if(r.blank){
      html+=`<th class="mx-date mx-date-blank${r.date===toLocalYMD(new Date())?" mx-date-now":""}" title="${fmtDate(r.date)} — ยังไม่ได้เช็ค">
        <span class="mx-dnum">${d.getDate()}/${d.getMonth()+1}</span>
        <span class="mx-dtag mx-dmiss">ไม่ได้เช็ค</span>
      </th>`;
      return;
    }
    const ng=countNG(r), t=(r.items||[]).length, done=countDone(r);
    const nd=dupN[code+"|"+r.date]||1;      // วันนี้มีกี่ใบ (ปกติ 1)
    html+=`<th class="mx-date${ng?" mx-date-ng":""}${nd>1?" mx-date-dup":""}${r.date===toLocalYMD(new Date())?" mx-date-now":""}" title="${fmtDate(r.date)}${nd>1?` — มี ${nd} ใบในวันเดียวกัน`:""}">
      <span class="mx-dnum">${d.getDate()}/${d.getMonth()+1}</span>
      ${ng?`<span class="mx-dtag mx-dng">NG${ng}</span>`:done<t?`<span class="mx-dtag mx-dwarn">ไม่ครบ</span>`:`<span class="mx-dtag mx-dok">✓</span>`}
      ${nd>1?`<span class="mx-dtag mx-ddup" onclick="openDayModal('${r.date}')" title="วันนี้มี ${nd} ใบ — ตารางโชว์ได้ใบเดียว กดดูทั้งหมด">ซ้ำ ×${nd}</span>`:""}
      ${r.approved_by?`<span class="mx-appr" title="อนุมัติแล้ว">✓</span>`:""}
      ${noteTag(r,"daily")}
    </th>`;
  });
  html+=`</tr></thead><tbody>`;
  headItems.forEach((h)=>{
    if(h.group){
      // แถวหัวข้อใหญ่ — ไม่มีค่าของตัวเอง (ค่าอยู่ที่ข้อย่อย) · รูปคู่มือของข้อแม่อยู่แถวนี้
      html+=`<tr class="mx-grp-row"><td class="mx-item-col mx-grp-col"><div class="mx-item-wrap">
        <div class="mx-item-txt"><span class="mx-item-no">${escapeHtml(String(h.no))}</span><span class="mx-grp-name">${escapeHtml(h.name||("ข้อ "+h.no))}</span></div>
        ${matrixImgs(code,h.no)}
      </div></td>`;
      recs.forEach(()=>{ html+=`<td class="mx-cell mx-cell-grp"></td>`; });   // ถมทึบทุกวัน — ลายเฉียงของ "ไม่ได้เช็ค" ใช้กับแถวที่มีค่าเท่านั้น
      html+=`</tr>`;
      return;
    }
    // รูปวางซ้ายมือของข้อความ ไม่ใช่บรรทัดใหม่ ไม่งั้นแถวสูงขึ้นจนต้องเลื่อนบน-ล่าง
    html+=`<tr${h.sub?` class="mx-sub-row"`:""}><td class="mx-item-col"><div class="mx-item-wrap">
      <div class="mx-item-txt">
        <span class="mx-item-head"><span class="mx-item-no">${escapeHtml(String(h.no))}</span>${h.parent?`<span class="mx-item-parent">${escapeHtml(h.parent)}</span>`:""}</span>
        <span class="mx-item-name">${escapeHtml(h.name||("ข้อ "+h.no))}</span>
      </div>
      ${matrixImgs(code,h.no,h.sub)}
    </div></td>`;
    recs.forEach((r)=>{ html+=r.blank?`<td class="mx-cell mx-cell-blank"></td>`:`<td class="mx-cell">${cell(r,h.no)}</td>`; });
    html+=`</tr>`;
  });
  // แถวสรุปล่าง: ผู้บันทึก + approve + แก้ไข
  html+=`<tr class="mx-foot"><td class="mx-item-col">ผู้บันทึก / จัดการ</td>`;
  recs.forEach((r)=>{
    /* วันที่ไม่ได้เช็ค: หัวหน้ากด Approve = ใบ "-" ทุกข้อ + อนุมัติ (25 ก.ย. 2026 — POST /api/records/fill-dash)
     * ⚠ ใส่คลาส mx-appr-btn ด้วย ให้ role-noapprove ซ่อนให้ — ตัวผูก Approve ปกติต้องกัน .mx-dash ออก */
    if(r.blank){ html+=`<td class="mx-cell mx-actions mx-cell-blank"><span class="mx-op">—</span>
      ${canApproveUI()?`<button class="mx-appr-btn mx-dash" data-mc="${escapeHtml(code)}" data-date="${r.date}" title="วันนี้ไม่มีใบ — ใส่ - ทุกข้อแล้วอนุมัติ">Approve −</button>`:""}</td>`; return; }
    html+=`<td class="mx-cell mx-actions">
      <span class="mx-op">${escapeHtml((r.operator||"-").slice(0,10))}</span>
      ${r.approved_by?`<span class="mx-appr-ok" title="โดย ${escapeHtml(r.approved_by)}">✓ อนุมัติ</span>
             <button class="mx-appr-btn mx-reject" data-id="${r.id}" title="ถอนอนุมัติใบนี้ (โดย ${escapeHtml(r.approved_by)})">REJECT</button>`
        :`<button class="mx-appr-btn" data-id="${r.id}">Approve</button>`}
      <button class="mx-edit" data-id="${r.id}">แก้</button>
    </td>`;
  });
  html+=`</tr></tbody></table></div>`;
  // legend
  html+=`<div class="mx-legend"><span><b class="mx-ok">○</b> ปกติ</span><span><b class="mx-ng">✕</b> ผิดปกติ</span><span><b class="mx-val">ค่า</b> ค่าที่วัด</span><span><b class="mx-none">·</b> ไม่ได้กรอก</span><span><b class="mx-dmiss">ไม่ได้เช็ค</b> ทั้งวันไม่มีใบ</span></div>`;
  // ตาราง Probe PIN กะดึก (25 พ.ย. 2026) — โหลดแยกหลังวาด (nightBoxLoad) · ของที่โหลดไว้แล้วขึ้นทันที ไม่กระพริบ
  if(nightOK(code)&&days.length){
    const k=code+"|"+days[0]+"|"+days[days.length-1];
    html+=`<div class="nt-wrap" id="nightBox" data-key="${escapeHtml(k)}">${nightCache[k]?nightBoxHtml(code,days,nightCache[k]):`<div class="nt-load">🌙 กำลังโหลดใบ Probe PIN กะดึก…</div>`}</div>`;
    setTimeout(()=>nightBoxLoad(code,days),0);
  }
  return html;
}
/* ---------- ตาราง Probe PIN กะดึก ใต้ตารางรายเครื่อง (25 พ.ย. 2026) ----------
 * ตารางบน = ใบ Daily (ข้อ P ในใบ = กะเช้า) · ตารางนี้ = ข้อ P ของกะดึก · หัวหน้า Approve / REJECT / แก้ ได้ทีละคืน หรือทั้งเดือน
 * ปุ่มใช้คลาส nt-* ของตัวเอง (ไม่ใช่ mx-appr-btn — ตัวผูกของตารางบนจับคลาสนั้นทั้งหน้า) · ซ่อนเองด้วย canApproveUI() */
let nightCache={};
async function nightBoxLoad(code,days){
  const k=code+"|"+days[0]+"|"+days[days.length-1];
  let rows;
  try{ rows=await api(`/api/probe-night?machine=${encodeURIComponent(code)}&from=${days[0]}&to=${days[days.length-1]}`)||[]; }
  catch(e){ loadFail("ใบ Probe PIN กะดึก",e); return; }
  nightCache[k]=rows;
  const box=$("nightBox");
  if(!box||box.dataset.key!==k)return;
  box.innerHTML=nightBoxHtml(code,days,rows);
  nightBoxBind(box,code,days);
}
function nightBoxHtml(code,days,rows){
  const by={}; rows.forEach((r)=>{ by[r.day]=r; });
  const today=toLocalYMD(new Date());
  const heads=[];
  (CHECKLISTS[code]||[]).filter((it)=>isProbeNoFE(it.no)&&!it.linkTo).forEach((it)=>{
    if(it.subs&&it.subs.length){ heads.push({no:it.no,name:it.item,group:true}); it.subs.forEach((s)=>heads.push({no:s.no,name:s.label||"",sub:true})); }
    else heads.push({no:it.no,name:it.item});
  });
  const cell=(r,no)=>{
    const it=(r.items||[]).find((x)=>String(x.no)===String(no));
    if(!it)return `<span class="mx-none">·</span>`;
    const shot=(it.images&&it.images.length)?mxShotTag(it.images,shotCap(it,[(machineMap[code]||{}).name||code,"🌙 "+fmtDate(r.day)].join(" · "))):"";
    if(it.result==="X")return `<span class="mx-ng">✕</span>`+shot;
    if(it.result==="O")return `<span class="mx-ok">○</span>`+shot;
    if(it.result)return `<span class="mx-sym">${escapeHtml(it.result)}</span>`+shot;
    if(it.value)return `<span class="mx-val">${escapeHtml(it.value)}</span>`+shot;
    return `<span class="mx-none">·</span>`+shot;
  };
  const pend=rows.filter((r)=>!r.approved_by).length;
  const canA=canApproveUI()&&!zoneReadOnly();
  let h=`<div class="nt-head"><span class="nt-title">🌙 Probe PIN กะดึก (19:00–07:00)</span>
    <span class="nt-sub">เช็คแล้ว ${rows.length}/${days.length} คืน · ตารางบน = กะเช้า (ใบ Daily)</span>
    ${canA&&pend?`<button type="button" class="nt-all">✓ Approve กะดึก ${pend} ใบ</button>`:""}</div>
  <div class="mx-scroll"><table class="mx-table nt-table"><thead><tr><th class="mx-item-col">Probe PIN — กะดึก</th>`;
  days.forEach((ymd)=>{
    const d=new Date(ymd+"T00:00:00"), r=by[ymd];
    h+=`<th class="mx-date${r?"":" mx-date-blank"}${ymd===today?" mx-date-now":""}"><span class="mx-dnum">${d.getDate()}/${d.getMonth()+1}</span>
      ${r?(r.approved_by?`<span class="mx-appr" title="อนุมัติแล้ว">✓</span>`:""):`<span class="mx-dtag mx-dmiss">ไม่ได้เช็ค</span>`}</th>`;
  });
  h+=`</tr></thead><tbody>`;
  heads.forEach((x)=>{
    if(x.group){ h+=`<tr class="mx-grp-row"><td class="mx-item-col mx-grp-col"><div class="mx-item-txt"><span class="mx-item-no">${escapeHtml(String(x.no))}</span><span class="mx-grp-name">${escapeHtml(x.name||"")}</span></div></td>${days.map(()=>`<td class="mx-cell mx-cell-grp"></td>`).join("")}</tr>`; return; }
    h+=`<tr${x.sub?` class="mx-sub-row"`:""}><td class="mx-item-col"><div class="mx-item-txt"><span class="mx-item-head"><span class="mx-item-no">${escapeHtml(String(x.no))}</span></span><span class="mx-item-name">${escapeHtml(x.name||"")}</span></div></td>`;
    days.forEach((ymd)=>{ const r=by[ymd]; h+=r?`<td class="mx-cell">${cell(r,x.no)}</td>`:`<td class="mx-cell mx-cell-blank"></td>`; });
    h+=`</tr>`;
  });
  h+=`<tr class="mx-foot"><td class="mx-item-col">ผู้ตรวจ / จัดการ</td>`;
  days.forEach((ymd)=>{
    const r=by[ymd];
    if(!r){ h+=`<td class="mx-cell mx-actions mx-cell-blank"><span class="mx-op">—</span></td>`; return; }
    h+=`<td class="mx-cell mx-actions"><span class="mx-op">${escapeHtml((r.operator||"-").slice(0,10))}</span>
      ${r.approved_by?`<span class="mx-appr-ok" title="โดย ${escapeHtml(r.approved_by)}">✓ อนุมัติ</span>${canA?`<button type="button" class="nt-btn nt-reject" data-nid="${r.id}">REJECT</button>`:""}`
        :canA?`<button type="button" class="nt-btn nt-ok" data-nid="${r.id}">Approve</button>`:""}
      <button type="button" class="nt-btn nt-edit" data-day="${r.day}">แก้</button></td>`;
  });
  h+=`</tr></tbody></table></div>`;
  return h;
}
function nightBoxBind(box,code,days){
  const reload=()=>{ nightCache={}; nightBoxLoad(code,days); };
  const appr=async(id,undo,btn)=>{
    if(btn){ btn.disabled=true; btn.textContent="…"; }
    try{
      const r=await api(`/api/probe-night/${id}/approve`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({undo:!!undo})});
      if(r&&r.error)await niceAlert({icon:"⚠️",title:"ไม่สำเร็จ",message:r.error});
    }catch(e){ await niceAlert({icon:"⚠️",title:"ไม่สำเร็จ",message:e.message}); }
    reload();
  };
  box.querySelectorAll(".nt-ok").forEach((b)=>{ b.onclick=()=>appr(+b.dataset.nid,false,b); });
  box.querySelectorAll(".nt-reject").forEach((b)=>{ b.onclick=async()=>{
    if(await niceConfirm({icon:"↩️",title:"ถอนอนุมัติใบกะดึกนี้?",message:"ใบจะกลับไปรออนุมัติ",okText:"REJECT",cancelText:"ไม่",danger:true}))appr(+b.dataset.nid,true,b); }; });
  box.querySelectorAll(".nt-edit").forEach((b)=>{ b.onclick=()=>openNightEdit(code,b.dataset.day); });
  const all=box.querySelector(".nt-all");
  if(all)all.onclick=async()=>{
    const rows=(nightCache[code+"|"+days[0]+"|"+days[days.length-1]]||[]).filter((r)=>!r.approved_by);
    if(!rows.length)return;
    if(!(await niceConfirm({icon:"🌙",title:`Approve ใบกะดึก ${rows.length} ใบ?`,message:(machineMap[code]||{}).name||code,okText:"Approve",cancelText:"ไม่"})))return;
    all.disabled=true; all.textContent="กำลังอนุมัติ…";
    for(const r of rows){ try{ await api(`/api/probe-night/${r.id}/approve`,{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}); }catch{} }
    reload();
  };
}
async function openNightEdit(code,day){
  await openModal(null,null,"night");
  if($("modal").classList.contains("hidden"))return;
  const sel=$("fMachine");
  if(![...sel.options].some((o)=>o.value===code))return;
  sel.value=code; $("fDate").value=day;
  await renderNightSheet();
  gotoStep2();
}
function bindMatrixEvents(){
  bindNoteTags();
  document.querySelectorAll(".mx-edit").forEach((b)=>{b.onclick=()=>openModal(+b.dataset.id);});
  /* REJECT = ถอนอนุมัติ ปุ่มแดงคู่กับ Approve — ท่าเดียวกับตารางทั้งปีของ BOSCH/FIXTURE (.fx-mx-undo)
   * หน้างาน 18 ก.ย. 2026: "การเช็คโดย LEADER ใน Daily ไม่เหมือน BOSCH ที่สามารถ Reject ได้"
   * ⚠ ปุ่ม REJECT ก็มีคลาส .mx-appr-btn (ให้ role-noapprove ใน admin.css ซ่อนให้ด้วย) ต้องกันออกจากตัวผูก Approve */
  document.querySelectorAll(".mx-appr-btn:not(.mx-reject):not(.mx-dash)").forEach((b)=>{b.onclick=()=>approveFromTable(+b.dataset.id,false);});
  /* ปุ่ม Approve ทั้งเดือน / Supervisor รับรอง อยู่ในแถบอนุมัติ (.as-go-*) ไม่มีคลาส mx-dash แล้ว — :not(.mx-appr-month) เหลือไว้กันของเก่า */
  document.querySelectorAll(".mx-dash:not(.mx-appr-month)").forEach((b)=>{b.onclick=()=>approveBlankDay(b.dataset.mc,b.dataset.date,b);});
  document.querySelectorAll(".as-go-lead").forEach((b)=>{b.onclick=()=>approveAll({machine:b.dataset.mc,btn:b});});
  document.querySelectorAll(".as-go-sup").forEach((b)=>{b.onclick=()=>supSignFlow({machine:b.dataset.mc,btn:b});});
  document.querySelectorAll(".as-undo-sup").forEach((b)=>{b.onclick=()=>supSignFlow({machine:b.dataset.mc,undo:true,btn:b});});
  document.querySelectorAll(".mx-reject").forEach((b)=>{b.onclick=()=>approveFromTable(+b.dataset.id,true);});
  document.querySelectorAll(".mx-item-imgs img").forEach((img)=>{img.onclick=()=>openLightbox(img.src,img.dataset.cap);});
  const tg=$("mxImgToggle"); if(tg)tg.onclick=toggleMatrixImgs;
}
const canApproveUI=()=>currentRole==="leader"||currentRole==="admin";
/* ===== แถบอนุมัติในตารางรายเครื่อง (30 ก.ย. 2026) =====
 * หน้างาน: "เอาปุ่มอนุมัติทั้งหมด / Supervisor รับรองทั้งเดือนออก ให้เข้าไปที่แต่ละเครื่องค่อยขึ้นมา
 *  กดแล้ว approve ในเครื่องนั้นเครื่องเดียว" — ปุ่มบนแถบเครื่องมือเดิมกวาดทั้งพื้นที่ทีเดียว และดันแถบเครื่องมือจนล้นลงบรรทัดสอง
 * ตอนนี้อนุมัติได้เฉพาะหลังเจาะเข้าเครื่องแล้ว ปุ่มอยู่ใต้ชื่อเครื่องเหนือตาราง พร้อมบอกสถานะของแต่ละชั้น
 *   ① หัวหน้า Approve รายวัน (approveAll {machine}) · ② Supervisor รับรองทั้งเดือน (supSignFlow {machine})
 * ⚠ ปุ่มในนี้ห้ามติดคลาส mx-appr-btn / mx-dash / pm-dash — ตัวผูก Approve รายใบ/รายวันจับคลาสพวกนั้นทั้งหน้า */
const asStep=(cls,no,done,title,status,btn)=>`<div class="as-step ${cls}${done?" as-done":""}">
  <span class="as-no">${done?"✓":no}</span>
  <span class="as-txt"><b>${title}</b><span class="as-st">${status}</span></span>${btn||""}</div>`;
function apprStripDaily(code,rows,mv,missDays){
  const mc=escapeHtml(code);
  if(!mv)return (canApproveUI()||canSupUI())?`<div class="appr-strip as-hint">📅 เลือกเดือนก่อน แล้วจะ Approve / รับรองของเครื่องนี้ได้ทีละเดือน</div>`:"";
  const n=rows.length, ok=rows.filter((r)=>r.approved_by).length, wait=n-ok;
  const leadDone=n>0&&!wait&&!missDays;
  const leadSt=(n?`อนุมัติแล้ว ${ok}/${n} ใบ`:"ยังไม่มีใบ")
    +(missDays?` · <em>ไม่ได้เช็ค ${missDays} วัน</em>`:"");
  const leadBtn=canApproveUI()&&!leadDone&&(wait||missDays)
    ?`<button type="button" class="as-btn as-go-lead" data-mc="${mc}" title="ตรวจให้ดูก่อน แล้วค่อยอนุมัติ — เฉพาะเครื่องนี้">✓ Approve ทั้งเดือน</button>`:"";
  const sg=SUP_SIGNS[code];
  const supSt=sg?`${escapeHtml(sg.by)} · ${escapeHtml(fmtDateTime(sg.at))}`
    :wait?`รอ · หัวหน้ายังไม่ Approve ${wait} ใบ`:"ยังไม่รับรอง";
  const supBtn=!canSupUI()?"":sg
    ?`<button type="button" class="as-btn as-undo as-undo-sup" data-mc="${mc}" title="ถอนชื่อ Supervisor ออกจากเดือนนี้">ยกเลิก</button>`
    :n?`<button type="button" class="as-btn as-go-sup" data-mc="${mc}">✍️ รับรองเดือนนี้</button>`:"";
  return `<div class="appr-strip">${asStep("as-lead",1,leadDone,"หัวหน้า Approve รายวัน",leadSt,leadBtn)}${asStep("as-sup",2,!!sg,"Supervisor รับรองทั้งเดือน",supSt,supBtn)}</div>`;
}
/* PM มีชั้นเดียว — เลือกเดือนไว้ = อนุมัติเดือนนั้น ไม่เลือก = ทั้งปี (approveAllPm อ่าน recYear/recMonth เอง) */
function apprStripPm(code,year,recs,selMonth){
  const mo=+selMonth||0, now=new Date(), curIdx=now.getFullYear()*12+now.getMonth();
  /* เดือนปัจจุบันยังไม่ถึงกำหนด — นับเฉพาะเมื่อมีใบแล้ว (1 ต.ค. 2026: AOI ทำครบทุกเดือนแต่ขึ้น "ไม่ได้ทำ 1" เพราะนับ ต.ค. ที่เพิ่งเริ่มวันนี้) */
  const months=[]; for(let i=1;i<=12;i++){ const ix=year*12+i-1;
    if((mo?i===mo:true)&&ix<=curIdx&&pmProgressOf(code,null,i).total>0&&(ix<curIdx||pmRecOf(recs,code,i)))months.push(i); }
  if(!months.length)return "";
  let ok=0,wait=0,blank=0;
  months.forEach((i)=>{ const r=pmRecOf(recs,code,i);
    if(r&&r.approved_by)ok++; else if(r&&!pmNothingDoneUI(r))wait++; else blank++; });
  const done=!wait&&!blank, scope=mo?TH_MONTHS[mo-1]:`ทั้งปี ${year+543}`;
  const st=`${scope} · อนุมัติแล้ว ${ok}/${months.length} เดือน`+(wait?` · รอ ${wait}`:"")+(blank?` · <em>ไม่ได้ทำ ${blank}</em>`:"");
  const btn=canApproveUI()&&!done?`<button type="button" class="as-btn as-go-pm" data-mc="${escapeHtml(code)}" title="ตรวจให้ดูก่อน แล้วค่อยอนุมัติ — เฉพาะเครื่องนี้">✓ Approve ${mo?"ทั้งเดือน":"ทั้งปี"}</button>`:"";
  return `<div class="appr-strip as-one">${asStep("as-lead",1,done,"หัวหน้า Approve PM",st,btn)}</div>`;
}
async function approveBlankDay(code,ymd,btn){
  const m=machineMap[code]||{name:code};
  const ok=await niceConfirm({icon:"✓",title:"อนุมัติวันที่ไม่ได้เช็ค",
    message:`${m.name} · ${fmtDate(ymd)} ไม่มีใบเช็ค

ระบบจะสร้างใบที่ใส่ "-" (ไม่ได้ใช้งาน) ทุกข้อ แล้วอนุมัติในชื่อคุณ
ช่างมากรอกใบจริงของวันนั้นทีหลังได้`,
    okText:'ใส่ "-" แล้วอนุมัติ',cancelText:"ยกเลิก"});
  if(!ok)return;
  if(btn){ btn.disabled=true; btn.textContent="…"; }
  try{
    const r=await api("/api/records/fill-dash",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({machine:code,date:ymd})});
    if(!r||!r.ok)throw new Error((r&&r.error)||"ลองใหม่อีกครั้ง");
    await refreshAll(); renderRecords();
  }catch(e){
    if(btn){ btn.disabled=false; btn.textContent="Approve −"; }
    niceAlert({title:"อนุมัติไม่สำเร็จ",message:(e&&e.message)||"ลองใหม่อีกครั้ง"});
  }
}
async function approveFromTable(id,undo){
  try{
    const r=await api(`/api/records/${id}/approve`,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({leader_name:user.name,unapprove:!!undo})});
    if(r.ok){ await refreshAll(); renderRecords(); }
    else niceAlert({title:"อนุมัติไม่สำเร็จ",message:r.error||"ลองใหม่อีกครั้ง"});
  }catch(e){ niceAlert({title:"อนุมัติไม่สำเร็จ",message:(e&&e.message)||"ลองใหม่อีกครั้ง"}); }
}

/* ---------- รูปที่ช่างถ่ายตอนตรวจเช็ค ----------
 * ย้ายไป public/shots.js แล้ว (2 ก.ย. 2026) เพราะหน้า Fixture ต้องใช้ระบบเดียวกัน
 * index.html โหลด shots.js ก่อน app.js — ฟังก์ชัน shotBar/loadShots/shotsFor/initShots
 * ยังเรียกใช้ได้เหมือนเดิมทุกตัว ไม่ต้องแก้ที่เรียก */

/* ---------- Checklist modal ---------- */
function imagesForItem(no,inheritFromParent){
  let imgs=(currentGuides||[]).filter((g)=>String(g.itemNo)===String(no));
  if(!imgs.length&&inheritFromParent){
    // ข้อย่อยยังไม่มีรูปของตัวเอง -> ยืมรูปหัวข้อแม่มาแสดง
    const p=String(no).split(".")[0];
    if(p!==String(no))imgs=(currentGuides||[]).filter((g)=>String(g.itemNo)===p);
  }
  if(!imgs.length)return"";
  return `<div class="chk-item-imgs">`+imgs.map((g)=>`<img src="/uploads/${escapeHtml(g.file)}" data-cap="${escapeHtml(g.caption||"")}" loading="lazy" />`).join("")+`</div>`;
}
/* เกณฑ์แบบ "±" นับเป็นข้อกรอกค่าเฉพาะพื้นที่ใน TOL_ZONES (24 ก.ย. 2026 — "ROBOT SOLDERING อุณหภูมิต้องกรอกค่ากับถ่ายรูป")
 * ⚠ ต้องตรงกับ TOL_ZONES / isValueEntryFor() ใน server.js เสมอ */
const TOL_ZONES=["SIS","ROBOT_SOLDERING","FCT","MAKITA"];   // FCT + MAKITA (ใช้ใบชุด FCT) เปิด 25 ก.ย. 2026
function isValueEntry(spec,machine){
  // ถ้า Spec มีช่วงค่าตัวเลข เช่น "0.4-0.6 Mpa", "5,500-6,000" = ข้อกรอกค่า (ไม่ใช้ O/X)
  if(/\d[\d,\.]*\s*[-–]\s*\d/.test(spec||""))return true;
  return !!machine&&TOL_ZONES.includes(zoneOfMachine(machine))&&/±\s*\d/.test(spec||"");
}
/* ---------- ข้อ "ระบุตัวตนของ Jig / Fixture" — ช่องพิมพ์ ไม่ใช่ O/X และ **บังคับกรอก** ----------
 * 16 ก.ย. 2026 หน้างานสั่ง: *"Item 1 หมายเลข Jig / Fixture · 2 Fixture / Jig name · 3 Model name
 * ถ้าเจอแบบนี้ในเช็คชีทให้บังคับกรอกด้วยนะ ... หรือ - ถ้าไม่มีการใช้งาน"*
 * ข้อพวกนี้ไม่ได้ถามว่า "ปกติไหม" แต่ถามว่า **วันนั้นใช้ Jig ตัวไหน รุ่นอะไร**
 * ติ๊ก O ทิ้งไว้แล้วย้อนกลับไปหาตัว Jig ไม่ได้เลย -> บังคับให้พิมพ์ · "-" = วันนั้นไม่ได้ใช้
 * ⚠ จับจาก **ชื่อข้อทั้งข้อ** ไม่ใช่ "มีคำว่า Jig/Fixture" — ในระบบมีข้อที่ชื่อมีคำนั้นอยู่ร้อยกว่าข้อ
 *   ("ตรวจสอบความสะอาด Jig function checker") พวกนั้นเป็นข้อเช็คปกติ ห้ามโดนด้วย
 * ⚠ ต้องแก้คู่กับ isTextEntryItem() ใน server.js เสมอ (หน้าเว็บกันอย่างเดียวไม่พอ ยิง API ตรงก็ผ่าน)
 * ตอนนี้ครอบ 24 ข้อใน 7 ใบ (พื้นที่ KOITO) — ใบใหม่ที่เขียนหัวข้อแบบเดียวกันจะเข้าเงื่อนไขเอง */
const TEXT_ENTRY_RE=/^(หมายเลข )?(jig|fixture)( \/ (jig|fixture))?( no| name)?$|^model( no| name)?$/;
function isTextEntry(item){
  return TEXT_ENTRY_RE.test(String(item||"").toLowerCase().replace(/\s+/g," ").replace(/\.$/,"").trim());
}
const REQ_HINT=`<div class="chk-req-hint">✏️ ข้อนี้ต้องกรอก — ถ้าวันนี้ไม่ได้ใช้ ให้ใส่ "-"</div>`;
/* แถบช่วยกรอกของข้อระบุตัวตน Jig/Fixture (16 ก.ย. 2026 หน้างานขอ "ทำให้ใช้งานสะดวก"
 * หลังจากที่บังคับกรอกข้อพวกนี้แล้ว — ไม่งั้นต้องพิมพ์เลขทะเบียนยาว ๆ ใหม่ทุกวัน)
 *   [ ใบล่าสุด 15 ก.ย. 69: FJ-HD-1971 ]   แตะแล้วเติมลงช่อง
 *   [ — ไม่ได้ใช้ ]                        แตะเดียวจบ ไม่ต้องหาแป้นขีดกลางบนคีย์บอร์ดมือถือ
 *   + <datalist> ค่าที่เคยกรอกของเครื่องนี้ (server ส่งมาใน carry.hist) เลือกแทนพิมพ์
 * ⚠ ตั้งใจให้ "แตะเพื่อใช้" ไม่ใช่เติมค่าให้อัตโนมัติ — เติมเองเมื่อไหร่ ช่างจะกดบันทึกผ่าน
 *   โดยไม่ได้มอง ซึ่งคือปัญหาเดิมที่กติกาบังคับกรอกตั้งใจแก้ (เดิมติ๊ก O ทิ้งไว้ทุกวัน)
 *   วันที่เปลี่ยน Jig จริงจะได้ข้อมูลผิดแบบเนียน ๆ ซึ่งแย่กว่าช่องว่างเสียอีก
 * ⚠ ค่าที่เคยกรอกมีไว้ "กันพิมพ์ผิด" เป็นหลัก — FJ-HD-1971 กับ FJ-HD-197I ตาดูเหมือนกัน
 *   แต่ค้นย้อนหลังไม่เจอ ซึ่งทำให้ข้อนี้เสียความหมายไปทั้งข้อ */
/* 28 ก.ย. 2026 หน้างาน: "จำ หมายเลข jig / FIXTURE / Model name ของ KOITO ได้ไหม กรอกครั้งต่อไปให้มี dropdown ให้เลือก"
 * datalist เดิมมองไม่เห็น (โผล่ตอนพิมพ์เท่านั้น บนมือถือแทบไม่ขึ้น) -> เปลี่ยนเป็น <select> ที่เห็นชัดใต้ช่อง
 *   กลุ่ม "เครื่องนี้" (carry.hist) + "เครื่องอื่นในพื้นที่เดียวกัน" (carry.zhist — Jig ย้ายเครื่องได้)
 * ⚠ ยังเป็น "เลือกเอง" ไม่เติมให้อัตโนมัติ (กติกาเดิมข้างบน) · เลือกแล้วกลับไปที่หัวรายการ จะได้เลือกซ้ำได้ */
function textEntryExtras(no,carry){
  const esc=escapeHtml;
  const hist=(carry&&Array.isArray(carry.hist)?carry.hist:[]).slice(0,20);
  const zhist=(carry&&Array.isArray(carry.zhist)?carry.zhist:[]).slice(0,30);
  const last=carry&&carry.v?String(carry.v):"";
  const btn=(v,label,cls)=>`<button type="button" class="chk-fill${cls?" "+cls:""}" data-v="${esc(v)}">${label}</button>`;
  const bits=[];
  if(last)bits.push(btn(last,`⏳ ใบล่าสุด${carry.when?" "+esc(carry.when):""}: <b>${esc(last)}</b>`));
  bits.push(btn("-","— ไม่ได้ใช้","chk-fill-dash"));
  const opt=(v)=>`<option value="${esc(v)}">${esc(v)}</option>`;
  const pick=hist.length||zhist.length
    ? `<select class="chk-pick" aria-label="เลือกจากค่าที่เคยกรอก">
        <option value="">▾ เลือกจากที่เคยกรอก (${hist.length+zhist.length})</option>
        ${hist.length?`<optgroup label="เครื่องนี้">${hist.map(opt).join("")}</optgroup>`:""}
        ${zhist.length?`<optgroup label="เครื่องอื่นในพื้นที่นี้">${zhist.map(opt).join("")}</optgroup>`:""}
      </select>`
    : "";
  /* 24 พ.ย. 2026 หน้างาน: "ตอนพิมพ์ พวก MODEL FIXTURE ไม่มีการกรองมาให้ทำให้ใช้ยาก"
   * พิมพ์แล้วขึ้นค่าที่เคยกรอกที่ "มีคำที่พิมพ์อยู่" ใต้ช่อง (สูงสุด 8) แตะเพื่อใช้ — ยังไม่เติมให้เอง (กติกาเดิมข้างบน) · ผูกใน renderChecklist (.chk-sug) */
  const vals=[...new Set([...hist,...zhist].map(String))];
  const sug=vals.length?`<div class="chk-sug" data-vals="${esc(JSON.stringify(vals))}" hidden></div>`:"";
  return `${sug}<div class="chk-fill-bar">${bits.join("")}${pick}</div>`;
}
/* เลขข้อที่บังคับกรอกของเครื่องนี้ (ข้อที่มีข้อย่อยไม่นับ — ไม่มีใบไหนเขียนแบบนั้น
 * และถ้านับ ฝั่ง server กับหน้าเว็บจะต้องตรงกันเป๊ะ ๆ อีกชั้น) */
function textEntryNos(machineCode){
  return (CHECKLISTS[machineCode]||[])
    .filter((it)=>isTextEntry(it.item)&&!(Array.isArray(it.subs)&&it.subs.length))
    .map((it)=>String(it.no));
}
/* ข้อที่ต้อง "กรอกค่า" (เช่น จำนวนครั้ง Probe pin) **ต้อง** ถ่ายรูปแนบเสมอ
 * เพราะตัวเลขที่พิมพ์เองย้อนตรวจไม่ได้ ต่างจาก O/X ที่ดูจากใบก็รู้ว่าปกติหรือไม่
 * ⚠ **ไม่มีข้อยกเว้นแล้ว** — ข้อ "ลม" (แรงดันลม) เคยยกเว้นตั้งแต่ 3 ก.ย. 2026
 *   แต่ 11 ก.ย. 2026 หน้างานสั่งกลับมาบังคับ "ตรวจสอบลม ให้บังคับลงรูปด้วย"
 *   ถ้าจะเอายกเว้นกลับมา ต้องใส่คืนทั้งด่านฝั่ง server, ด่านตรงนี้ และป้าย SHOT_HINT
 * คืนเลขข้อทั้งหมดที่เป็นแบบกรอกค่า (ข้อย่อยของหัวข้อที่กรอกค่า ก็เป็นแบบกรอกค่าตามพ่อ) */
const SHOT_HINT=`<div class="chk-shot-hint">📷 ข้อนี้ต้องแนบรูปด้วย</div>`;
/* PM Guide Lock Jig วัด 2 ตัว = ต้องมี 2 รูป ค่าละรูป (5 ต.ค. 2026 หน้างาน: "มี 2 ค่าให้ใส่ 2 รูป")
 * ⚠ ต้องตรงกับ PM_SHOT_PER_VAL_RE / pmShotNeed() ใน server.js — ช่องที่ใส่ "-" ไม่นับ · อย่างน้อย 1 รูป */
const PM_SHOT_PER_VAL_RE=/guide\s*lock\s*jig/i;
function pmShotNeed(def,values,n){
  if(!def||!PM_SHOT_PER_VAL_RE.test(def.name||""))return 1;
  return Math.max(1,(values||[]).slice(0,n).filter((v)=>v&&v!=="-").length);
}
const SHOT_HINT_PER_VAL=(n)=>`<div class="chk-shot-hint">📷 ข้อนี้ต้องแนบรูป ${n} รูป — ค่าละ 1 รูป (ช่องที่ใส่ - ไม่ต้องถ่าย)</div>`;

/* รูปเดียวพอทั้งกลุ่ม (6 ต.ค. 2026 — SIS ข้อนับ Probe pin / Connector: หน้าจอโปรแกรม FCT ถ่ายทีเดียวเห็นครบ)
 * ข้อที่มี it.shotGroup เดียวกัน = ใช้รูปร่วมกัน · กล้องอยู่ที่ช่องแรกของกลุ่ม ช่องอื่นแค่กรอกเลข
 * คืน { "<เลขข้อ>": { key, first, last, nos } } · ⚠ ต้องตรงกับ valueShotMissing() ใน server.js */
function chkShotGroups(machineCode){
  const g={}, out={};
  (CHECKLISTS[machineCode]||[]).forEach((it)=>{
    if(!it.shotGroup)return;
    const subs=Array.isArray(it.subs)&&it.subs.length?it.subs.map((x)=>String(x.no)):[String(it.no)];
    (g[it.shotGroup]=g[it.shotGroup]||[]).push(...subs);
  });
  Object.entries(g).forEach(([key,nos])=>{ const v={key,first:nos[0],last:nos[nos.length-1],nos}; nos.forEach((no)=>{ out[no]=v; }); });
  return out;
}
const SHOT_GROUP_HINT=(g)=>`<div class="chk-shot-hint">📷 ถ่ายรูปหน้าจอ 1 รูป ใช้กับข้อ ${escapeHtml(g.first)}–${escapeHtml(g.last)} ทั้งหมด</div>`;
const SHOT_GROUP_REF=(g)=>`<div class="chk-shot-ref">📷 ใช้รูปเดียวกับข้อ ${escapeHtml(g.first)} — กรอกแค่ตัวเลข</div>`;
/* ข้อที่หัวหน้าติ๊ก "📷 บังคับรูป" ในหน้าแก้รายการ (16 ต.ค. 2026) — ไม่รวมข้อกรอกค่า (โดนกฎ valueEntryNos อยู่แล้ว)
 * ⚠ ต้องตรงกับ forcedShotMissing() ใน server.js */
function forcedShotNos(machineCode){
  const out=[];
  (CHECKLISTS[machineCode]||[]).forEach((it)=>{
    if(!it.shot||isValueEntry(it.spec,machineCode)||it.valSpec)return;
    const subs=Array.isArray(it.subs)?it.subs:[];
    if(subs.length)subs.forEach((s)=>out.push(String(s.no)));
    else out.push(String(it.no));
  });
  return out;
}
function valueEntryNos(machineCode){
  const out=[];
  (CHECKLISTS[machineCode]||[]).forEach((it)=>{
    if(!isValueEntry(it.spec,machineCode)&&!it.valSpec)return;   // valSpec = ข้อ O/X + กรอกค่า (SIS Probe pin)
    const subs=Array.isArray(it.subs)?it.subs:[];
    if(subs.length)subs.forEach((s)=>out.push(String(s.no)));
    else out.push(String(it.no));
  });
  return out;
}
function symBtns(res){
  return SYMBOLS.map((s)=>
    `<button type="button" class="chk-btn ${res===s.v?"active":""}" data-r="${escapeHtml(s.v)}" data-label="${escapeHtml(s.short||s.label)}" title="${escapeHtml(s.label)}">${escapeHtml(s.v)}</button>`
  ).join("");
}
/* เกณฑ์ของข้อกรอกค่า (Daily) — อยู่ใน spec เช่น "0.4-0.6 Mpa"
 * ข้อย่อยใช้เกณฑ์ของหัวข้อแม่ (ฟอร์มเขียน spec ไว้ที่หัวข้อเดียว วัดหลายจุด) */
function chkBandAttr(item,spec){
  const b=probBand(item,spec);
  return b?` data-band="${escapeHtml(JSON.stringify(b))}"`:"";
}
/* เลขนับสะสมที่ค้างมาจากใบก่อนหน้า — server คิดให้ตอนเปิดใบ (GET /api/records/carry)
 * คีย์เป็นเลขข้อ (ข้อย่อยก็แยกกันคนละ Probe pin) · ว่าง = ยังไม่เคยกรอก */
let chkCarry={}, pmCarry={};
async function loadPmCarry(machine,year,month){
  pmCarry={};
  if(!machine)return;
  try{ pmCarry=await api(`/api/pm/records/carry?machine=${encodeURIComponent(machine)}&year=${year}&month=${month}`)||{}; }
  catch{ pmCarry={}; }
}
async function loadChkCarry(machine,date){
  chkCarry={};
  if(!machine)return;
  try{ chkCarry=await api(`/api/records/carry?machine=${encodeURIComponent(machine)}&date=${encodeURIComponent(date||"")}`)||{}; }
  catch{ chkCarry={}; }
}
/* ป้าย "เครื่องไหน วันไหน" ของใบที่เปิดอยู่ — shots.js เอาไปต่อหน้าป้ายข้อ ตอนเปิดดูรูปใหญ่
 * (หน้างานขอ 18 ก.ย. 2026: ดูรูปแล้วไม่รู้ว่าเครื่องอะไร) */
function shotContextLabel(ctx){
  if(ctx==="pm"){
    if(!pmEditMc)return"";
    return [(machineMap[pmEditMc]||{}).name||pmEditMc, pmEditMo?`PM ${TH_MONTHS[pmEditMo-1]} ${(pmEditYear||0)+543}`:""].filter(Boolean).join(" · ");
  }
  const mc=$("fMachine")&&$("fMachine").value, d=$("fDate")&&$("fDate").value;
  if(!mc)return"";
  return [(machineMap[mc]||{}).name||mc, d?fmtDate(d):""].filter(Boolean).join(" · ");
}
/* ข้อ "Have / No have" (25 พ.ย. 2026 หน้างาน: "ใน ICT อ่ะ บางอันจะมี HAVE NO HAVE ทำให้เป็นเหมือน DROPDOWN ในการเช็คได้ไหม")
 * ใบจริงเป็นข้อย่อย 2 แถว (ICT TRI ข้อ 11 Part drop · ALMAX ข้อ 12) ต้องติ๊กแถวที่ใช่ — หน้าเว็บเลือกครั้งเดียวจาก dropdown
 * แถวที่เลือก = "O" · อีกแถว = "-" · "ไม่ได้ใช้" = "-" ทั้งคู่ → เก็บ/Export เหมือนติ๊กเองทุกอย่าง (ข้อย่อยยังอยู่ในใบ แค่ซ่อนแถว)
 * จับจากชื่อข้อย่อย 2 ตัวที่เป็น Have กับ No have เท่านั้น (ทุกพื้นที่) · ใบเก่าที่ติ๊ก X ไว้ = โชว์แถวเดิม ไม่ซ่อน (ไม่แปลงของที่บันทึกแล้ว) */
const HN_HAVE=/^have$/i, HN_NO=/^no\s*have$/i;
function hnPair(it){
  const s=Array.isArray(it.subs)?it.subs:[];
  if(s.length!==2)return null;
  const a=String(s[0].label||"").trim(), b=String(s[1].label||"").trim();
  if(HN_HAVE.test(a)&&HN_NO.test(b))return [String(s[0].no),String(s[1].no)];
  if(HN_NO.test(a)&&HN_HAVE.test(b))return [String(s[1].no),String(s[0].no)];
  return null;
}
// ค่าใน dropdown จากผลของ 2 แถว: "have" / "no" / "-" / "" (ยังไม่เลือก) / null (ค่าแปลก ๆ เช่น X = โชว์แถวเดิม)
function hnValue(rh,rn){
  if(!rh&&!rn)return"";
  if(rh==="-"&&rn==="-")return"-";
  if(rh==="O"&&(rn==="-"||!rn))return"have";
  if(rn==="O"&&(rh==="-"||!rh))return"no";
  return null;
}
function hnSync(){
  document.querySelectorAll("#checklistBox select.chk-hn").forEach((sel)=>{
    const [h,n]=sel.dataset.pair.split("|"), rh=chkRowOf(h), rn=chkRowOf(n);
    if(!rh||!rn)return;
    const v=hnValue(rh.dataset.result,rn.dataset.result);
    if(v===null){ rh.classList.remove("chk-hn-row"); rn.classList.remove("chk-hn-row"); sel.closest(".chk-hn-wrap").classList.add("hidden"); return; }
    if(sel.value!==v)sel.value=v;
    sel.classList.toggle("chk-hn-empty",!v);
  });
}
const chkRowOf=(no)=>document.querySelector(`#checklistBox .chk-row[data-no="${CSS.escape(String(no))}"]`);
function renderChecklist(machineCode, savedItems){
  const items=(CHECKLISTS[machineCode]||[]).filter((it)=>fType!=="night"||isProbeNoFE(it.no));   // กะดึก = ข้อ P อย่างเดียว
  const byNo={}; (savedItems||[]).forEach((it)=>{byNo[String(it.no)]=it;});
  /* รูป "หลังแก้ไข" เข้า SHOTS เป็นข้อปลอมคีย์ after:<เลขข้อ> — ท่าเดียวกับใบ fixture */
  loadShots("daily",[
    ...(savedItems||[]),
    ...(savedItems||[]).filter((i)=>(i.imagesAfter||[]).length)
      .map((i)=>({no:probAfterKey(i.no),images:i.imagesAfter})),
  ]);
  const shotRO=zoneReadOnly()||currentRole==="guest";   // ดูรูปได้ แต่ถ่ายเพิ่ม/ลบไม่ได้
  let html="";
  items.forEach((it)=>{
    /* หัวส่วนต่อท้าย (16 ต.ค. 2026 — ใบตรวจเช็ค PROBE PIN F-EN-004 ข้อ P1… ที่ server ติดต่อท้ายรายการ Daily · probe_form.js)
     * หน้างาน: "ใส่หลังจากเช็คพวกนี้เสร็จก็ให้ทำอันนี้ต่อเลย" */
    if(it.section)html+=`<div class="chk-section">${fType==="night"?"🌙 ตรวจเช็ค PROBE PIN — กะดึก (F-EN-004)":escapeHtml(it.section)}</div>`;
    /* ข้อ Counter ใบ Probe: ค่า+รูปตามข้อจำนวนครั้ง กรอกรอบเดียว (4 พ.ย. 2026) server ลอกให้ตอนบันทึก linkProbeCounter */
    if(it.linkTo){ html+=`<div class="chk-linked"><b>${escapeHtml(it.no)}</b> ${escapeHtml(it.item)} <small>ใช้ค่าและรูปจากข้อ ${escapeHtml(it.linkTo)} ให้เอง ไม่ต้องกรอกซ้ำ</small></div>`; return; }
    if(it.subs && it.subs.length){
      const hn=isValueEntry(it.spec,machineCode)?null:hnPair(it);
      const hnV=hn?hnValue((byNo[hn[0]]||{}).result||"",(byNo[hn[1]]||{}).result||""):null;
      const hnOn=!!hn&&hnV!==null;
      html+=`<div class="chk-parent${hnOn?" chk-hn-parent":""}">
        <div class="chk-no">${it.no}</div>
        <div class="chk-main">
          <div class="chk-item">${escapeHtml(it.item)} ${hnOn?"":`<span class="chk-subcount">(${it.subs.length} จุด)</span>`}</div>
          <div class="chk-spec">${it.spec?`<span class="chk-spec-label">Spec:</span> ${escapeHtml(it.spec)}`:""}${it.method?` <span class="chk-method">(${escapeHtml(it.method)})</span>`:""}</div>
          ${imagesForItem(it.no)}
          ${hnOn?`<label class="chk-hn-wrap" data-hn="${escapeHtml(String(it.no))}"><span>ผลการตรวจ</span>
            <select class="chk-hn${hnV?"":" chk-hn-empty"}" data-pair="${escapeHtml(hn[0]+"|"+hn[1])}"${shotRO?" disabled":""}>
              <option value=""${hnV===""?" selected":""}>— เลือก —</option>
              <option value="no"${hnV==="no"?" selected":""}>No have (ไม่มี)</option>
              <option value="have"${hnV==="have"?" selected":""}>Have (มี)</option>
              <option value="-"${hnV==="-"?" selected":""}>- ไม่ได้ใช้</option>
            </select></label>`:""}
        </div>
      </div>`;
      const parentValueMode=isValueEntry(it.spec,machineCode);
      /* คู่ "ค่าตั้ง / ค่าที่วัดได้" (ROBOT ข้อ 4: "อุณหภูมิที่ Setting ต้องใกล้เคียงกับเครื่องมือวัด ±10 °C")
       * เกณฑ์ไม่มีค่ากลางตายตัว — ข้อย่อยตัวที่ 2 ต้องห่างจากตัวที่ 1 ไม่เกิน ±N · ดู chkPairSync() (25 ก.ย. 2026) */
      const pairTol=parentValueMode&&it.subs.length===2&&!probRange(it.spec)?((/±\s*(\d+(?:\.\d+)?)/.exec(it.spec||"")||[])[1]||""):"";
      const shotGrp=chkShotGroups(machineCode);
      it.subs.forEach((sub,si)=>{
        const sv=byNo[String(sub.no)]||{};
        const sg=parentValueMode?shotGrp[String(sub.no)]:null;
        // ช่องที่ไม่ใช่ช่องแรกของกลุ่มรูป = ไม่มีกล้อง (ยกเว้นใบเก่าที่มีรูปติดอยู่ที่ช่องนี้แล้ว — ไม่ซ่อนของที่มี)
        const sgRef=!!(sg&&sg.first!==String(sub.no)&&!shotList("daily",String(sub.no)).length);
        const res=sv.result||"", val=sv.value||"";
        html+=`<div class="chk-row chk-sub ${res==='X'?'row-ng':''} ${parentValueMode?'chk-valuemode':''}${hnOn?" chk-hn-row":""}" data-no="${escapeHtml(sub.no)}" data-result="${escapeHtml(res)}"${hnOn?` data-hn-of="${escapeHtml(String(it.no))}"`:""}>
          <div class="chk-no chk-no-sub">${escapeHtml(sub.no)}</div>
          <div class="chk-main">
            <div class="chk-item chk-item-sub"><span class="chk-sub-parent">${escapeHtml(it.item)} ›</span> ${escapeHtml(sub.label)}</div>
            ${imagesForItem(sub.no,true)}
            <input class="chk-value" type="text" placeholder="${parentValueMode?'กรอกค่าที่วัดได้':'หมายเหตุ (ถ้ามี)'}" value="${escapeHtml(val)}"${parentValueMode?chkBandAttr(it.item,it.spec):""}${pairTol&&si===1?` data-pair-of="${escapeHtml(String(it.subs[0].no))}" data-pair-tol="${escapeHtml(pairTol)}"`:""} />
            ${parentValueMode?probCarryChip(chkCarry[String(sub.no)],probBand(it.item,it.spec)):""}
            <div class="prob-band-msg"></div>
            ${parentValueMode&&probIsCount(it.item)?probReplBox(sub.no,!!sv.replaced,shotRO,it.item):""}
            ${sgRef?SHOT_GROUP_REF(sg):sg?SHOT_GROUP_HINT(sg):parentValueMode||it.shot?SHOT_HINT:""}
            ${sgRef?"":PROB_BEFORE_LBL}
            ${sgRef?"":shotBar("daily",sub.no,shotRO,sg?`ข้อ ${sg.first}–${sg.last} หน้าจอโปรแกรม`:`ข้อ ${sub.no}. ${sub.label}`)}
            ${probBox("daily",sub.no,sv,shotRO,`ข้อ ${sub.no}. ${sub.label}`)}
          </div>
          ${parentValueMode?'':`<div class="chk-results">${symBtns(res)}</div>`}
        </div>`;
      });
    }else{
      const sv=byNo[String(it.no)]||{};
      const res=sv.result||"", val=sv.value||"";
      /* textOnly = ข้อระบุตัวตน Jig/Fixture (บังคับกรอก ไม่มี O/X ไม่บังคับรูป)
       * ใช้คลาส chk-valuemode ร่วมกับข้อกรอกค่า เพราะทั้งคู่แปลว่า "ข้อนี้ไม่มีปุ่ม O/X"
       * (setRowResult / ปุ่ม "ทั้งหมด O" เช็คคลาสนี้ตัวเดียว) */
      const textOnly=isTextEntry(it.item);
      const valueOnly=!textOnly&&isValueEntry(it.spec,machineCode);
      /* dual = ติ๊ก O/X **และ** กรอกค่า (25 ก.ย. 2026 — SIS "ตรวจสอบ Probe pin" เก็บจำนวนครั้งทุกวัน)
       * เกณฑ์ของตัวเลขมากับ it.valSpec ที่ server ติดให้ (DUAL_RULES) ไม่ได้อยู่ใน spec ของใบ */
      const dual=!textOnly&&!valueOnly&&!!it.valSpec;
      const vSpec=dual?it.valSpec:it.spec;
      const noBtns=valueOnly||textOnly;
      html+=`<div class="chk-row ${res==='X'?'row-ng':''} ${noBtns?'chk-valuemode':''} ${textOnly?'chk-textmode':''} ${dual?'chk-dual':''}" data-no="${escapeHtml(String(it.no))}" data-result="${escapeHtml(res)}">
        <div class="chk-no">${it.no}</div>
        <div class="chk-main">
          <div class="chk-item">${escapeHtml(it.item)}${textOnly?' <span class="chk-req-tag">ต้องกรอก</span>':''}${dual?' <span class="chk-req-tag">ติ๊ก + กรอกค่า</span>':''}</div>
          <div class="chk-spec">${it.spec?`<span class="chk-spec-label">Spec:</span> ${escapeHtml(it.spec)}`:""}${it.method?` <span class="chk-method">(${escapeHtml(it.method)})</span>`:""}</div>
          ${dual?`<div class="chk-spec chk-valspec"><span class="chk-spec-label">ค่า:</span> ${escapeHtml(it.valSpec)}</div>`:""}
          ${imagesForItem(it.no)}
          <input class="chk-value" type="text" inputmode="${dual?'numeric':'text'}" placeholder="${textOnly?'พิมพ์ที่นี่ — ไม่ได้ใช้ให้ใส่ -':valueOnly?'กรอกค่าที่วัดได้':dual?'จำนวนครั้งที่ใช้ (ต้องกรอก)':'หรือกรอกค่า เช่น 5,750 / 0.5 Mpa'}" value="${escapeHtml(val)}"${valueOnly||dual?chkBandAttr(it.item,vSpec):""} />
          ${textOnly?textEntryExtras(String(it.no),chkCarry[String(it.no)]):""}
          ${textOnly?REQ_HINT:""}
          ${valueOnly||dual?probCarryChip(chkCarry[String(it.no)],probBand(it.item,vSpec)):""}
          <div class="prob-band-msg"></div>
          ${(valueOnly||dual)&&probIsCount(it.item)?probReplBox(it.no,!!sv.replaced,shotRO,it.item):""}
          ${valueOnly||dual||it.shot?SHOT_HINT:""}
          ${PROB_BEFORE_LBL}
          ${shotBar("daily",it.no,shotRO,`ข้อ ${it.no}. ${it.item}`)}
          ${probBox("daily",it.no,sv,shotRO,`ข้อ ${it.no}. ${it.item}`)}
        </div>
        ${noBtns?'':`<div class="chk-results">${symBtns(res)}</div>`}
      </div>`;
    }
  });
  /* 14 ต.ค. 2026 หน้างาน: "robot soldering ข้อที่ให้ถ่ายรูปไม่มีกล้อง" — ต้นเหตุ: บัญชีช่างไม่ได้ติ๊กพื้นที่นั้น (zoneReadOnly)
   * shotRO ซ่อนกล้องถูกแล้ว แต่ใบยังกรอกได้ ป้าย "ต้องแนบรูป" ยังขึ้น ปุ่มบันทึกยังกดได้ (ไปโดน 403 ตอนจบ) — ไม่มีอะไรบอกเหตุผล
   * ตอนนี้: แถบเตือนที่หัวใบ (ข้อความเดียวกับแถบบนหน้าหลัก) + ปิดปุ่มบันทึกพร้อมบอกเหตุผล */
  const roWhy=currentRole==="guest"?`\u{1F441}️ <b>เข้าแบบผู้เยี่ยมชม</b> — ดูได้อย่างเดียว กรอก/ถ่ายรูป/บันทึกไม่ได้ ต้องเข้าสู่ระบบด้วยบัญชีช่างก่อน`
    :zoneReadOnly()?zoneWarnHtml():"";
  if(roWhy)html=`<div class="zone-warn chk-ro-warn">${roWhy}</div>`+html;
  const sb=$("modalSave");
  if(sb){ sb.disabled=!!roWhy; sb.title=roWhy?"บัญชีนี้บันทึกใบของพื้นที่นี้ไม่ได้ — ดูแถบเตือนหัวใบ":""; }
  $("checklistBox").innerHTML=html;
  $("checklistBox").querySelectorAll(".chk-item-imgs img").forEach((img)=>{img.onclick=()=>openLightbox(img.src,img.dataset.cap);});
  $("checklistBox").querySelectorAll("select.chk-hn").forEach((sel)=>{
    sel.onchange=()=>{
      const [h,n]=sel.dataset.pair.split("|"), rh=chkRowOf(h), rn=chkRowOf(n), v=sel.value;
      const set={have:["O","-"],no:["-","O"],"-":["-","-"],"":["",""]}[v]||["",""];
      [[rh,set[0]],[rn,set[1]]].forEach(([row,r])=>{ if(row){ setRowResult(row,r); syncChkRow(row); } });
      sel.classList.toggle("chk-hn-empty",!v);
      updateNGBadge(); updateProgress();
      if(v)setTimeout(()=>jumpToUnfilled(rn),250);
    };
  });
  $("checklistBox").querySelectorAll(".chk-value").forEach((inp)=>{
    inp.oninput=()=>{ chkPairSync(); probPaint(inp); syncChkRow(inp.closest(".chk-row")); updateProgress(); };
    /* popup เด้งตอน "ออกจากช่อง" ไม่ใช่ตอนพิมพ์ — ไม่งั้นพิมพ์ 5 ของ 5.5 ก็เด้งแล้ว
     * (กติกาเดียวกับ bandPopup ของใบ fixture) */
    inp.onchange=()=>{ probPaint(inp); chkBandPopup(inp); };
  });
  $("checklistBox").querySelectorAll(".chk-row").forEach((row)=>{
    row.querySelectorAll(".chk-btn").forEach((btn)=>{
      btn.onclick=()=>{
        const cur=row.dataset.result, r=btn.dataset.r;
        const set=cur!==r;                  // กดซ้ำตัวเดิม = ยกเลิก ไม่ต้องเลื่อนไปไหน
        setRowResult(row, set?r:"");
        syncChkRow(row);
        updateNGBadge();
        // หน่วงนิดนึงให้เห็นปุ่มที่กดเปลี่ยนสีก่อนค่อยเลื่อน
        // ⚠ ข้อที่ติ๊ก X มีช่องปัญหากางรออยู่ตรงนั้นแล้ว อย่าเด้งข้ามไปข้ออื่น
        // ข้อ O/X + กรอกค่า: ติ๊กแล้วยังไม่มีเลข = อยู่ที่ช่องเลขของข้อนี้ก่อน ไม่ข้ามไปข้ออื่น
        const dv=row.classList.contains("chk-dual")&&r!=="-"&&row.querySelector(".chk-value");
        if(set&&dv&&!dv.value.trim()){ setTimeout(()=>dv.focus(),150); return; }
        if(set&&r!=="X") setTimeout(()=>jumpToUnfilled(row),150);
      };
    });
  });
  /* ติ๊ก "🔧 เปลี่ยน PROBE PIN แล้ว" — เติมช่อง "การแก้ใข" ให้ครึ่งหนึ่งเหมือนใบ fixture
   * (autoFix ของ fixture เขียนว่า "เปลี่ยน PROBE PIN แล้ว" ใช้ประโยคเดียวกันเป๊ะ) */
  $("checklistBox").querySelectorAll(".prob-in-repl").forEach((c)=>{
    c.onchange=()=>{
      const row=c.closest(".chk-row");
      c.closest(".prob-repl").classList.toggle("on",c.checked);
      const fx=row.querySelector(".prob-fix");
      if(c.checked){
        // เติมข้อความให้ แต่ทำเครื่องหมายว่า "ระบบเติม" — จะได้ไม่ไปติ๊ก "แก้เสร็จแล้ว" ให้เอง
        if(fx&&!fx.value.trim()){ fx.value=`เปลี่ยน ${probPartOf(chkRowItemName(row))} แล้ว`; fx.dataset.fromRepl="1"; }
      }else if(fx&&fx.dataset.fromRepl==="1"){ fx.value=""; delete fx.dataset.fromRepl; }
      syncChkRow(row);
      if(c.checked){
        const box=row.querySelector(".prob-box");
        if(box)box.scrollIntoView({behavior:"smooth",block:"center"});
      }
    };
  });
  // กล่อง "ปัญหาที่พบ / การแก้ใข / แก้เสร็จแล้ว" ของทุกข้อ (กติกาเดียวกับใบ fixture)
  probBind("#checklistBox",".chk-row",syncChkNoteSum);
  $("checklistBox").querySelectorAll(".prob-carry-v").forEach((b)=>{
    b.onclick=()=>{
      const row=b.closest(".chk-row");
      const inp=row&&row.querySelector(".chk-value");
      if(!inp)return;
      inp.value=b.dataset.v||"";
      inp.dispatchEvent(new Event("input"));
      inp.focus();
    };
  });
  /* ปุ่มช่วยกรอกของข้อระบุตัวตน Jig/Fixture ("ใบล่าสุด: …" / "— ไม่ได้ใช้")
   * ยิง input event ต่อ เพื่อให้แถบความคืบหน้าและ syncChkRow ขยับตามเหมือนพิมพ์เอง */
  $("checklistBox").querySelectorAll(".chk-fill").forEach((b)=>{
    b.onclick=()=>{
      const row=b.closest(".chk-row");
      const inp=row&&row.querySelector(".chk-value");
      if(!inp)return;
      inp.value=b.dataset.v||"";
      inp.dispatchEvent(new Event("input"));
      inp.focus();
    };
  });
  // dropdown "เลือกจากที่เคยกรอก" — เลือกแล้วเติมลงช่อง ยิง input event เหมือนพิมพ์เอง แล้วคืนหัวรายการ
  $("checklistBox").querySelectorAll(".chk-pick").forEach((sel)=>{
    sel.onchange=()=>{
      const inp=sel.closest(".chk-row")&&sel.closest(".chk-row").querySelector(".chk-value");
      if(!inp||!sel.value)return;
      inp.value=sel.value;
      inp.dispatchEvent(new Event("input"));
      sel.value="";
    };
  });
  // พิมพ์แล้วกรองค่าที่เคยกรอก (Model / Fixture / Jig) — แตะรายการ = ใส่ลงช่อง
  $("checklistBox").querySelectorAll(".chk-sug").forEach((box)=>{
    const row=box.closest(".chk-row"), inp=row&&row.querySelector(".chk-value");
    if(!inp)return;
    let vals=[];try{vals=JSON.parse(box.dataset.vals||"[]");}catch{}
    const draw=()=>{
      const q=inp.value.trim().toLowerCase();
      const hit=q&&q!=="-"?vals.filter((v)=>v.toLowerCase().includes(q)&&v.toLowerCase()!==q).slice(0,8):[];
      box.hidden=!hit.length;
      box.innerHTML=hit.map((v)=>`<button type="button" class="chk-sug-i" data-v="${escapeHtml(v)}">${escapeHtml(v)}</button>`).join("");
    };
    inp.addEventListener("input",draw);
    inp.addEventListener("focus",draw);
    box.addEventListener("click",(ev)=>{
      const b=ev.target.closest(".chk-sug-i");if(!b)return;
      inp.value=b.dataset.v;inp.dispatchEvent(new Event("input"));box.hidden=true;
    });
  });
  chkPairSync(true);
  $("checklistBox").querySelectorAll(".chk-value").forEach(probPaint);
  $("checklistBox").querySelectorAll(".chk-row").forEach((row)=>syncChkRow(row,true));
  syncChkNoteSum();
  updateNGBadge();
}

/* ถ่าย/ลบรูปที่ไหนก็ได้ในใบ — สรุปเหนือ "บันทึกเพิ่มเติม" กับป้ายรูปก่อน/หลังต้องตามทันที
 * shots.js เรียกให้ทุกครั้งที่แถบรูปวาดใหม่ (ตะขอตัวเดียวกับที่หน้า fixture ใช้) */
window.onShotsChange=function(ctx,key){
  const bare=String(key).indexOf(PROB_AFTER)===0?String(key).slice(PROB_AFTER.length):String(key);
  if(ctx==="daily"){
    const row=$("checklistBox")&&$("checklistBox").querySelector(`.chk-row[data-no="${bare}"]`);
    if(row)probAfterSync(row);
    syncChkNoteSum();
  }else if(ctx==="pm"){
    const it=$("pmChecklist")&&$("pmChecklist").querySelector(`.pm-item2[data-no="${bare}"]`);
    if(it)probAfterSync(it);
    syncPmNoteSum();
  }
};

/* ---------- ข้อที่ผิดปกติของใบ Daily (7 ก.ย. 2026) — กติกาเดียวกับใบ fixture ----------
 * "ผิดปกติ" = ติ๊ก X **หรือ** ค่าที่กรอกหลุดเกณฑ์ใน spec
 * ผิดปกติเมื่อไร: การ์ดเป็นสีแดง + กางช่องปัญหา/วิธีแก้ที่ข้อนั้นเลย + ป้าย "รูปก่อนแก้ไข" */
function chkRowItemName(row){
  const el=row.querySelector(".chk-item");
  return el?el.textContent.replace(/\s+/g," ").trim():("ข้อ "+row.dataset.no);
}
/* ข้อย่อยคู่ "ค่าตั้ง / ค่าที่วัดได้" — เกณฑ์ของตัวที่ 2 = ค่าของตัวที่ 1 ± N (คำนวณใหม่ทุกครั้งที่พิมพ์)
 * ตัวที่ 1 ยังว่าง = ไม่ตัดสิน · ใช้ data-band ชุดเดียวกับเกณฑ์ปกติ ป้าย/สีแดง/กล่องปัญหาจึงทำงานเหมือนข้ออื่นทุกอย่าง */
function chkPairSync(initial){
  $("checklistBox").querySelectorAll(".chk-value[data-pair-of]").forEach((inp)=>{
    const ref=$("checklistBox").querySelector(`.chk-row[data-no="${inp.dataset.pairOf}"] .chk-value`);
    const rv=ref?parseFloat(String(ref.value).replace(/,/g,"")):NaN, t=parseFloat(inp.dataset.pairTol);
    if(ref&&String(ref.value).trim()&&isFinite(rv)&&isFinite(t)){
      const dp=Math.max(...[String(ref.value),inp.dataset.pairTol].map((x)=>(x.split(".")[1]||"").length));
      const lo=(rv-t).toFixed(dp), hi=(rv+t).toFixed(dp);
      inp.dataset.band=JSON.stringify({min:+lo,max:+hi,minT:lo,maxT:hi,kind:"spec"});
    }else delete inp.dataset.band;
    probPaint(inp);
    if(!initial)syncChkRow(inp.closest(".chk-row"));
  });
}
function chkBandOf(row){
  const inp=row.querySelector(".chk-value");
  if(!inp||!inp.dataset.band)return null;
  try{ return JSON.parse(inp.dataset.band); }catch{ return null; }
}
function chkIsBad(row){
  if(row.dataset.result==="X")return true;
  if(row.querySelector(".prob-in-repl:checked"))return true;   // ติ๊กเปลี่ยน Pin แล้ว = ต้องเขียนว่าทำอะไรไป
  const inp=row.querySelector(".chk-value");
  const st=inp?probJudge(chkBandOf(row),inp.value):"";
  return st==="ng"||st==="warn";     // ถึงคิวเปลี่ยน (เหลือง) ก็นับว่าต้องจัดการ เหมือนใบ fixture
}
/* ข้อความตั้งต้นของช่อง "ปัญหาที่พบ" — ⚠ ต้องตรงกับ autoProblem() ของ public/fixture.js
 * สองหน้าเขียนคนละสำนวนเมื่อไร ข้อความในใบกับที่คนเห็นบนจอจะไม่ตรงกัน */
function chkAutoProblem(row){
  const nm=chkRowItemName(row);
  if(row.dataset.result==="X")return `${nm}: ผิดปกติ`;
  const b=chkBandOf(row), inp=row.querySelector(".chk-value");
  const st=b&&inp?probJudge(b,inp.value):"";
  if(st==="ng"||st==="warn")
    return `${nm} = ${inp.value.trim()} `+(st==="warn"?`(ถึงคิวเปลี่ยน · เกณฑ์ ${probRangeText(b)})`
                                                     :`(นอกเกณฑ์ · ${probRangeText(b)})`);
  if(row.querySelector(".prob-in-repl:checked"))return `${nm}: ถึงกำหนดเปลี่ยน Probe Pin`;
  return "";
}
function syncChkRow(row,initial){
  if(!row)return;
  const bad=chkIsBad(row);
  const inp=row.querySelector(".chk-value");
  const st=inp?probJudge(chkBandOf(row),inp.value):"";
  /* แดง = ติ๊ก X หรือค่าหลุดเกณฑ์ · เหลือง = ถึงคิวเปลี่ยน (ยังไม่ผิด แต่ต้องจัดการ)
   * สองระดับนี้ยกมาจากใบ fixture ตรง ๆ (fx-item-ng / fx-item-bad) */
  row.classList.toggle("row-ng",bad&&st!=="warn");
  row.classList.toggle("row-warn",st==="warn"&&row.dataset.result!=="X");
  /* stale = ใบเก่าที่บันทึกไว้ตอนบั๊ก มีข้อความ "ปัญหาที่พบ" สำนวนของระบบค้างอยู่
   * ทั้งที่ข้อกลับเป็นปกติแล้ว — บอก probSync ให้ล้างทิ้งตอนเปิดใบ (ดู probLooksAuto) */
  probSync(row,bad,chkAutoProblem(row),initial,
    initial&&probLooksAuto(chkRowItemName(row),probProbText(row)));
  if(!initial)syncChkNoteSum();
}
/* เตือนครั้งเดียวต่อข้อต่อสถานะ — พิมพ์แก้ไปมาแล้วเด้งทุกครั้งคือรำคาญ */
const chkBandSeen=new Map();
async function chkBandPopup(inp){
  const row=inp.closest(".chk-row"); if(!row)return;
  const b=chkBandOf(row); if(!b)return;
  const st=probJudge(b,inp.value);
  const key=row.dataset.no;
  if(chkBandSeen.get(key)===st)return;
  chkBandSeen.set(key,st);
  if(st!=="ng"&&st!=="warn")return;
  /* ถ้อยคำต้องตรงกับ bandPopup() ของ public/fixture.js — count มี 2 ระดับ (ถึงคิว / เลยแล้ว) */
  if(b.kind==="count"){
    await niceAlert({icon:st==="ng"?"🛑":"⚠️",
      title:st==="ng"?`เลยเกณฑ์แล้ว — ต้องเปลี่ยน ${probPartOf(chkRowItemName(row))}`:`ถึงเกณฑ์เปลี่ยน ${probPartOf(chkRowItemName(row))} แล้ว`,
      message:`${chkRowItemName(row)}
กรอกไว้ ${inp.value.trim()} · เกณฑ์ ${probRangeText(b)}

`
        +`ถือว่าบังคับให้เปลี่ยนได้แล้ว — ติ๊ก "🔧 เปลี่ยน ${probPartOf(chkRowItemName(row))} แล้ว" ที่ข้อนี้ แล้วเขียนว่าทำอะไรไปพร้อมแนบรูป`,
      okText:"เข้าใจแล้ว"});
    const rp=row.querySelector(".prob-in-repl");
    if(rp){ rp.scrollIntoView({behavior:"smooth",block:"center"}); rp.focus({preventScroll:true}); }
    return;
  }
  await niceAlert({icon:"⚠️",title:"ค่าที่กรอกหลุดเกณฑ์",
    message:`${chkRowItemName(row)}\nกรอกมา ${inp.value.trim()} — เกณฑ์คือ ${probRangeText(b)}\n\n`
      +`ระบบกางช่อง "ปัญหาที่พบ / การแก้ใข" ไว้ที่ข้อนี้ให้แล้ว · แก้เสร็จแล้วให้ติ๊กและถ่ายรูปหลังแก้ไขด้วย`,
    okText:"เข้าใจแล้ว"});
  const box=row.querySelector(".prob-box");
  if(box)box.scrollIntoView({behavior:"smooth",block:"center"});
}
/* สรุปข้อที่ผิดปกติทั้งใบ ไปแปะเหนือ "บันทึกเพิ่มเติม" — อ่านอย่างเดียว ไม่ต้องพิมพ์ซ้ำ */
function syncChkNoteSum(){
  const box=$("chkNoteSum"); if(!box)return;
  const rows=[];
  chkRows().forEach((row)=>{
    const p=probRead(row);
    /* ขึ้นสรุปให้ทั้งข้อที่ผิดปกติตอนนี้ และข้อที่เคยกรอกปัญหา/แนบรูปหลังแก้ไว้แล้ว
     * (ใบเก่าที่แก้เสร็จไปแล้วยังต้องเห็นว่าเคยเกิดอะไร ไม่งั้นสรุปหายเงียบ) */
    const keep=chkIsBad(row)||p.problem||p.fix||p.done||(p.imagesAfter||[]).length;
    if(!keep)return;
    rows.push({ctx:"daily",no:row.dataset.no,name:chkRowItemName(row),
      problem:p.problem||"",fix:p.fix||"",done:!!p.done,
      images:shotList("daily",row.dataset.no),after:shotList("daily",probAfterKey(row.dataset.no))});
  });
  probRenderSum(box,rows,(no)=>{
    const row=$("checklistBox").querySelector(`.chk-row[data-no="${no}"]`);
    if(!row)return;
    row.scrollIntoView({behavior:"smooth",block:"center"});
    row.classList.remove("chk-focus"); void row.offsetWidth; row.classList.add("chk-focus");
  });
}
function setRowResult(row,r){
  if(row.classList.contains("chk-valuemode"))return; // ข้อกรอกค่า ไม่ต้องเซ็ต O/X
  row.dataset.result=r;
  row.querySelectorAll(".chk-btn").forEach((b)=>b.classList.toggle("active",b.dataset.r===r&&r!==""));
  row.classList.toggle("row-ng",r==="X");
}
/* ---------- ความคืบหน้าของการกรอก ----------
 * "กรอกแล้ว" = มีผล O/X/-/⊗ หรือมีค่าในช่อง (ข้อกรอกค่าไม่มีปุ่ม O/X)
 * เกณฑ์เดียวกับที่ saveRecord() ใช้เช็คก่อนบันทึก — เลขจึงตรงกันเสมอ */
function chkRows(){ return Array.prototype.slice.call(document.querySelectorAll("#checklistBox .chk-row")); }
function rowFilled(row){
  // ข้อ O/X + กรอกค่า = ต้องมีทั้งคู่ ("-" = ไม่ได้ใช้งานวันนั้น ไม่ต้องมีเลข) — ตรงกับ dualMissing() ฝั่ง server
  if(row.classList.contains("chk-dual")){
    const dv=row.querySelector(".chk-value");
    return row.dataset.result==="-"||(!!row.dataset.result&&!!(dv&&dv.value.trim()));
  }
  if(row.dataset.result) return true;
  const v=row.querySelector(".chk-value");
  return !!(v && v.value.trim());
}
function updateProgress(){
  hnSync();                                   // dropdown Have/No have ตามแถวที่ถูกตั้งค่าทางอื่น (ทั้งหมด - / ล้าง)
  const fill=$("cpFill"); if(!fill) return;   // หน้าอื่นที่ไม่มีแถบนี้
  const rows=chkRows(), total=rows.length, done=rows.filter(rowFilled).length;
  const full=total>0&&done===total;
  fill.style.transform="scaleX("+(total?done/total:0)+")";   // ใช้ transform ไม่ใช่ width (ดูคอมเมนต์ที่ .cp-fill)
  fill.classList.toggle("done",full);
  const txt=$("cpText");
  txt.classList.toggle("done",full);
  txt.innerHTML = !total ? "—"
    : full ? `กรอกครบทั้ง <b>${total}</b> ข้อ ✓`
           : `กรอกแล้ว <b>${done}</b> / ${total} ข้อ · เหลือ ${total-done}`;
  $("cpJump").classList.toggle("hidden",full||!total);
}
/* เลื่อนไปข้อที่ยังไม่ได้กรอก — afterRow มีค่า = หาข้อถัดจากแถวนั้นลงมา (ไม่วนกลับขึ้นข้างบน) */
function jumpToUnfilled(afterRow){
  const rows=chkRows();
  const from=afterRow?rows.indexOf(afterRow)+1:0;
  const next=rows.slice(from).filter((r)=>!rowFilled(r))[0];
  if(!next) return false;
  // แถวที่ซ่อนอยู่หลัง dropdown Have/No have = ไปที่ dropdown แทน
  const tgt=next.dataset.hnOf?(document.querySelector(`#checklistBox .chk-hn-wrap[data-hn="${CSS.escape(next.dataset.hnOf)}"]`)||next):next;
  tgt.scrollIntoView({behavior:"smooth",block:"center"});
  tgt.classList.remove("chk-focus"); void tgt.offsetWidth; tgt.classList.add("chk-focus");
  return true;
}
function updateNGBadge(){
  let ng=0;
  document.querySelectorAll(".chk-row").forEach((row)=>{if(row.dataset.result==="X")ng++;});
  const b=$("ngBadge");
  if(ng>0){b.classList.remove("hidden");b.textContent=`พบผิดปกติ (X) ${ng} รายการ`;}
  else b.classList.add("hidden");
  updateProgress();      // อัปเดตคู่กันเสมอ จะได้ไม่ตกหล่นตอนกด "ทั้งหมด O"/"ล้าง"
}
function collectItems(){
  const machineCode=$("fMachine").value;
  const defs=CHECKLISTS[machineCode]||[];
  const labelMap={};
  defs.forEach((d)=>{
    if(d.subs&&d.subs.length) d.subs.forEach((s)=>{labelMap[String(s.no)]=s.label;});
    else labelMap[String(d.no)]=d.item;
  });
  const out=[];
  document.querySelectorAll(".chk-row").forEach((row)=>{
    const no=row.dataset.no; // string ("6.1") or number-as-string
    const o={no, item:labelMap[no]||"", result:row.dataset.result||"", value:row.querySelector(".chk-value").value.trim()};
    const imgs=shotsFor("daily",no);   // ไม่ได้ถ่าย = ไม่ส่ง field นี้ไปเลย
    if(imgs)o.images=imgs;
    // ปัญหา/วิธีแก้/แก้เสร็จแล้ว/รูปหลังแก้ไข ของข้อที่ผิดปกติ (กติกาเดียวกับใบ fixture)
    Object.assign(o,probRead(row));
    // ติ๊ก "เปลี่ยน PROBE PIN แล้ว" — เก็บในใบด้วย เพราะเป็นตัวสั่งให้เลขนับสะสมเริ่มหนึ่งใหม่
    if(row.querySelector(".prob-in-repl:checked"))o.replaced=true;
    out.push(o);
  });
  return out;
}

/* ---------- ก๊อปข้อมูลตรวจเช็คทั้งวัน (admin) ปฏิทินเลือกวัน ---------- */
function countRecordsOfDay(ymd){ return zRecords().filter((r)=>r.date===ymd).length; }
let cdCalDate=new Date();
let cdPickStep="from";
function openCopyDay(){
  $("cdFrom").value=""; $("cdTo").value=""; $("cdOverwrite").checked=false;
  $("cdErr").textContent=""; $("cdFromLabel").textContent="— ยังไม่เลือก —"; $("cdToLabel").textContent="— ยังไม่เลือก —";
  cdCalDate=new Date(); cdPickStep="from"; updateCdStep(); renderCdCalendar();
  $("copyDayModal").classList.remove("hidden");
}
function updateCdStep(){
  $("cdStepText").innerHTML = cdPickStep==="from"
    ? "1️⃣ เลือก<b>วันต้นทาง</b> (วันที่มีข้อมูลอยู่แล้ว)"
    : "2️⃣ เลือก<b>วันปลายทาง</b> (วันที่จะเอาข้อมูลไปใส่)";
}
function renderCdCalendar(){
  const y=cdCalDate.getFullYear(), m0=cdCalDate.getMonth();
  $("cdCalTitle").textContent=`${TH_MONTHS[m0]} ${y+543}`;
  const start=new Date(y,m0,1-new Date(y,m0,1).getDay());
  const from=$("cdFrom").value, to=$("cdTo").value;
  const td=new Date(); td.setHours(0,0,0,0);
  const dows=["อา","จ","อ","พ","พฤ","ศ","ส"];
  let html=dows.map((d)=>`<div class="cd-dow">${d}</div>`).join("");
  for(let i=0;i<42;i++){
    const d=new Date(start); d.setDate(start.getDate()+i);
    const ymd=toLocalYMD(d);
    const n=countRecordsOfDay(ymd);
    let cls="cd-day";
    if(d.getMonth()!==m0)cls+=" other";
    if(n)cls+=" has";
    if(ymd===from)cls+=" from";
    if(ymd===to)cls+=" to";
    if(d.getTime()===td.getTime())cls+=" today";
    html+=`<div class="${cls}" data-date="${ymd}" title="${n?n+' เครื่อง':'ไม่มีข้อมูล'}">
      <span class="cd-daynum">${d.getDate()}</span>${n?`<span class="cd-daycount">${n}</span>`:""}</div>`;
  }
  $("cdCalGrid").innerHTML=html;
  $("cdCalGrid").querySelectorAll(".cd-day").forEach((c)=>{ c.onclick=()=>pickCdDay(c.dataset.date); });
}
function pickCdDay(ymd){
  if(cdPickStep==="from"){
    if(!countRecordsOfDay(ymd)){ $("cdErr").style.color="#dc2626"; $("cdErr").textContent="วันต้นทางต้องมีข้อมูลอยู่ก่อน เลือกวันที่มีตัวเลข"; return; }
    $("cdFrom").value=ymd; $("cdFromLabel").textContent=`${fmtDate(ymd)} (${countRecordsOfDay(ymd)} เครื่อง)`;
    $("cdErr").textContent=""; cdPickStep="to"; updateCdStep();
  }else{
    if(ymd===$("cdFrom").value){ $("cdErr").style.color="#dc2626"; $("cdErr").textContent="วันปลายทางต้องต่างจากวันต้นทาง"; return; }
    $("cdTo").value=ymd;
    const dn=countRecordsOfDay(ymd);
    $("cdToLabel").textContent=`${fmtDate(ymd)}${dn?` (มีอยู่แล้ว ${dn} เครื่อง)`:""}`;
    $("cdErr").textContent="";
  }
  renderCdCalendar();
}
function resetCdPick(){
  $("cdFrom").value=""; $("cdTo").value="";
  $("cdFromLabel").textContent="— ยังไม่เลือก —"; $("cdToLabel").textContent="— ยังไม่เลือก —";
  cdPickStep="from"; updateCdStep(); $("cdErr").textContent=""; renderCdCalendar();
}
async function doCopyDay(){
  const fromDate=$("cdFrom").value, toDate=$("cdTo").value, overwrite=$("cdOverwrite").checked;
  $("cdErr").style.color="#dc2626";
  if(!fromDate){ $("cdErr").textContent="กรุณาเลือกวันต้นทาง"; return; }
  if(!toDate){ $("cdErr").textContent="กรุณาเลือกวันปลายทาง"; return; }
  const srcN=countRecordsOfDay(fromDate), destN=countRecordsOfDay(toDate);
  const msg=`ก๊อปข้อมูล ${srcN} เครื่อง จากวันที่ ${fmtDate(fromDate)} ไปวันที่ ${fmtDate(toDate)}`+
    (destN?`\n\n⚠️ วันปลายทางมีข้อมูลอยู่แล้ว ${destN} เครื่อง`+(overwrite?" (จะถูกเขียนทับ)":" (จะข้ามเครื่องที่ซ้ำ)"):"");
  const ok=await niceConfirm({icon:"📋",title:"ยืนยันการก๊อป",message:msg,okText:"ก๊อปเลย",cancelText:"ยกเลิก"});
  if(!ok)return;
  $("cdSave").disabled=true; $("cdSave").textContent="กำลังก๊อป…";
  const r=await api("/api/records/copy-day",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({fromDate,toDate,overwrite,zone:currentZone})});
  $("cdSave").disabled=false; $("cdSave").textContent="ก๊อปข้อมูล";
  if(r&&r.ok){
    $("copyDayModal").classList.add("hidden");
    await loadRecords(); renderDashboard();
    let detail=`เพิ่มใหม่ ${r.copied} เครื่อง`;
    if(r.replaced)detail+=` · เขียนทับ ${r.replaced}`;
    if(r.skipped)detail+=` · ข้าม ${r.skipped} (มีอยู่แล้ว)`;
    await niceConfirm({icon:"✅",title:"ก๊อปเรียบร้อย",message:`ก๊อปข้อมูลไปวันที่ ${fmtDate(toDate)} แล้ว\n\n${detail}`,okText:"ปิด",cancelText:null});
  }else{ $("cdErr").textContent=(r&&r.error)||"ก๊อปไม่สำเร็จ"; }
}

/* updated_at ของใบตอนที่เปิดมาแก้ (undefined = ใบใหม่) — server ใช้จับว่ามีคนแก้คั่นกลาง
 * ⚠ จำไว้ตอนเปิด ห้ามอ่านจาก allRecords ตอนกดบันทึก — SSE รีเฟรช allRecords ระหว่างกรอกได้ */
let editBaseAt;
/* ---------- Daily / PM ในหน้าต่างบันทึก (5 ต.ค. 2026) ----------
 * หน้างาน: "อยากให้หน้าบันทึกการตรวจเช็คมีให้เลือกระหว่าง Daily / PM"
 * โหมด PM = dropdown เป็นรายชื่อเครื่อง PM (มีเครื่องเฉพาะ PM เช่น FLIP) แล้วกด "เปิดใบ PM →" ไป openPmModal()
 * ใบ PM เป็นรายเดือน — วันที่ในช่องใช้บอกแค่ "เดือน/ปีไหน" · หน้า PM Preventive จึงเลิกเปิดใบตอนกดช่อง (ไปดูตารางแทน)
 * ⚠ fMachine.onchange ต้องไม่วาดใบ Daily ตอนอยู่โหมด PM — รหัสเครื่องเฉพาะ PM ไม่มีใน CHECKLISTS */
let fType="daily", fDailyMc="", fPmYear=0;
/* ---------- Probe PIN กะดึก (25 พ.ย. 2026) ----------
 * หน้างาน: "กะดึก check daily อ่ะ อยากให้มีเช็คด้วยแต่เป็นแค่ PROBE PIN จากการสแกนไปที่เครื่อง เอาทุก ZONE ยกเว้น AUTOMATION
 *   และอันที่ไม่มีเช็ค PROBE PIN แล้วก็เอาไปใส่ใน APPROVE หัวหน้าจะได้ดูกะเช้าดึกแล้วเช็ค"
 * โหมดที่ 3 ของหน้าต่างบันทึก (fType="night") = ใบเดิมแต่เหลือเฉพาะข้อ P · บันทึกไป /api/probe-night (server.js เก็บแยกตาราง probe_night)
 * วันที่ = วันกะ (ตัด 07:00 — สแกนตี 2 = ใบของคืนวันก่อน) · ต้องตรงกับ nightProbeOK() ฝั่ง server */
const NIGHT_OFF_ZONES=["AUTOMATION"];
const isProbeNoFE=(no)=>/^P\d/.test(String(no==null?"":no));
function nightOK(code){ const m=machineMap[code]; return !!m&&!m.hidden&&!NIGHT_OFF_ZONES.includes(m.zone)&&(CHECKLISTS[code]||[]).some((it)=>isProbeNoFE(it.no)); }
const nightZMachines=()=>zMachines().filter((m)=>nightOK(m.code));
const shiftDayYmd=()=>toLocalYMD(new Date(Date.now()-7*36e5));
const isNightNow=()=>{ const h=new Date().getHours(); return h>=19||h<7; };
let nightRec=null;   // ใบกะดึกที่เปิดแก้อยู่ (null = ใบใหม่)
async function loadNightFor(mc,day){
  nightRec=null; editBaseAt=undefined;
  if(!mc||!day)return null;
  try{
    const rows=await api(`/api/probe-night?machine=${encodeURIComponent(mc)}&from=${day}&to=${day}`)||[];
    nightRec=rows.find((r)=>r.machine===mc&&r.day===day)||null;
  }catch(e){ loadFail("ใบ Probe PIN กะดึก",e); }
  if(nightRec)editBaseAt=nightRec.updated_at||"";
  return nightRec;
}
async function renderNightSheet(){
  const mc=$("fMachine").value, d=$("fDate").value;
  await loadGuides(mc);
  await loadChkCarry(mc,d);
  const r=await loadNightFor(mc,d);
  if($("fMachine").value!==mc||fType!=="night")return;
  renderChecklist(mc,r?r.items:null);
  $("fNote").value=r?r.note||"":"";
  $("recordedBy").textContent=r?(r.operator||"-"):(user.displayName||user.name)+" (อัตโนมัติ)";
  $("editInfo").innerHTML=r&&r.updated_by?`แก้ไขล่าสุดโดย <b>${escapeHtml(r.updated_by)}</b> เมื่อ ${fmtDateTime(r.updated_at)}${r.approved_by?" · อนุมัติแล้ว (แก้แล้วต้องอนุมัติใหม่)":""}`:"";
  $("editInfoWrap").classList.toggle("hidden",!r);
}
function fMachineOpts(q){
  return fType==="pm"?machineOptGroups(q,zPmMachines(Object.keys(PM_CHECKLISTS||{}))):fType==="night"?machineOptGroups(q,nightZMachines()):machineOptGroups(q);
}
function fTypeUI(t){
  fType=t;
  $("fTypeDaily").classList.toggle("active",t==="daily");
  $("fTypePm").classList.toggle("active",t==="pm");
  if($("fTypeNight"))$("fTypeNight").classList.toggle("active",t==="night");
  $("modal").querySelector(".modal-card").classList.toggle("fm-pm",t==="pm");
  $("modal").querySelector(".modal-card").classList.toggle("fm-night",t==="night");
  $("fDateLbl").textContent=t==="pm"?"เดือน (เลือกวันไหนในเดือนก็ได้) *":t==="night"?"วันกะ (คืนของวันที่ — หลังเที่ยงคืนยังเป็นวันเดิม) *":"วันที่ *";
  if(!$("fId").value)$("modalTitle").textContent=t==="pm"?"บันทึก PM":t==="night"?"🌙 Probe PIN กะดึก":"บันทึกการตรวจเช็ค";
}
async function setFormType(t){
  if(t===fType)return;
  const was=fType;
  const sel=$("fMachine"), cur=sel.value;
  if(t==="night"&&!$("fId").value)$("fDate").value=shiftDayYmd();   // กะดึก = วันกะ (ตี 2 ยังเป็นคืนของเมื่อวาน)
  if(t==="pm"){
    fDailyMc=cur;                       // จำไว้ — กลับมา Daily แล้วเครื่องยังเหมือนเดิม ไม่ต้องวาดใบใหม่ (ของที่กรอกไม่หาย)
    const d=$("fDate").value;
    fPmYear=+(d||"").slice(0,4)||new Date().getFullYear();
    await ensurePmData(fPmYear);
  }
  fTypeUI(t);
  sel.innerHTML=fMachineOpts($("fMachineQ").value);
  if([...sel.options].some((o)=>o.value===cur))sel.value=cur;
  else if(sel.options.length)sel.selectedIndex=0;
  if(t==="pm"){ fPmInfo(); return; }
  // เข้า/ออกโหมดกะดึก = ใบคนละชุด (ข้อ P อย่างเดียว / ทั้งใบ) วาดใหม่เสมอ
  if(sel.value&&(t==="night"||was==="night"||sel.value!==fDailyMc)&&sel.onchange)await sel.onchange();
}
// สถานะใบ PM ของเครื่อง/เดือนที่เลือก — บอกก่อนกดว่าจะเปิดใบใหม่หรือใบที่ทำค้างไว้
async function fPmInfo(){
  const box=$("fPmInfo"); if(!box||fType!=="pm")return;
  const code=$("fMachine").value, d=$("fDate").value;
  if(!code||!d){ box.textContent="เลือกเครื่องและวันที่ก่อน"; return; }
  const y=+d.slice(0,4), mo=+d.slice(5,7);
  if(y!==fPmYear){ fPmYear=y; await ensurePmData(y); }
  const rec=(PM_RECORDS||[]).find((r)=>r.machine===code&&r.year===y&&r.month===mo);
  const {done,total}=pmProgressOf(code,rec,mo);
  box.textContent=`ใบ PM ${PM_MONTHS[mo-1]} ${y+543} — `+(rec
    ?`ทำแล้ว ${done}/${total} รายการ${rec.approved_by?" · อนุมัติแล้ว":""}`
    :`ยังไม่ได้เริ่ม (${total} รายการ)`);
}
async function gotoPmFromModal(){
  const code=$("fMachine").value, d=$("fDate").value;
  if(!code){ niceAlert({icon:"\u{1F50D}",title:"ยังไม่ได้เลือกเครื่อง",message:"เลือกเครื่องที่จะทำ PM ก่อน"}); return; }
  if(!d){ niceAlert({icon:"\u{1F4C5}",title:"ยังไม่ได้เลือกเดือน",message:"เลือกวันที่ในเดือนที่จะทำ PM ก่อน"}); return; }
  // ใบ Daily ที่กรอกค้างอยู่ (ซ่อนอยู่ใต้โหมด PM) จะหายตอนปิดหน้าต่าง — ถามก่อน
  const dirty=[...document.querySelectorAll("#checklistBox .chk-row")].some(rowFilled);
  if(dirty&&!(await niceConfirm({icon:"⚠️",title:"ใบ Daily ที่กรอกไว้ยังไม่ได้บันทึก",
    message:"ถ้าเปิดใบ PM ตอนนี้ ของที่กรอกในใบ Daily จะหาย\nกลับไปกด Daily Check แล้วบันทึกก่อนก็ได้",
    okText:"เปิดใบ PM เลย",cancelText:"กลับไปก่อน"})))return;
  closeModal();
  await openPmModal(code,+d.slice(5,7),+d.slice(0,4));
}
async function openModal(id=null, presetDate=null, type="daily"){
  editBaseAt=undefined; nightRec=null;
  const wasPm=fType==="pm"||fType==="night";
  if($("fTypeNight"))$("fTypeNight").hidden=!nightZMachines().length;   // ปุ่มกะดึกเฉพาะพื้นที่ที่มีเครื่องใบ Probe PIN (ไม่ใช่ AUTOMATION)
  fTypeUI("daily");                   // เริ่มที่ Daily ทุกครั้ง (QR / ปฏิทิน / ย้อนกรอก เรียก openModal แล้วตั้งเครื่อง Daily ต่อ)
  if(wasPm)$("fMachine").innerHTML=fMachineOpts($("fMachineQ").value);   // รอบก่อนปิดไว้ตอนโหมด PM = dropdown ยังเป็นรายชื่อ PM
  $("fTypeSwitch").style.display=id?"none":"";
  $("modal").classList.remove("hidden");
  /* ล้างคำค้นทุกครั้งที่เปิดหน้าต่าง — ไม่งั้นคำค้นของรอบก่อนยังกรองอยู่
   * แล้ว $("fMachine").value=... ข้างล่างจะเซ็ตไม่ติดถ้าเครื่องนั้นไม่อยู่ในผลค้นหา */
  clearMachineSearch("fMachineQ");
  if(id){
    const r=allRecords.find((x)=>x.id===id);
    $("modalTitle").textContent="แก้ไขการตรวจเช็ค";
    $("fId").value=r.id;
    $("fMachine").value=r.machine;
    $("fDate").value=r.date;
    applyDateLimit();
    await loadGuides(r.machine);
    await loadChkCarry(r.machine,r.date);
    renderChecklist(r.machine, r.items);
    $("fNote").value=r.note||"";
    $("recordedBy").textContent=r.operator||"-";
    $("editInfo").innerHTML=r.updated_by?`แก้ไขล่าสุดโดย <b>${escapeHtml(r.updated_by)}</b> เมื่อ ${fmtDateTime(r.updated_at)}`:"";
    editBaseAt=r.updated_at||"";   // จำไว้เทียบตอนบันทึก (กันแก้ทับกัน ดู saveRecord)
    $("editInfoWrap").classList.remove("hidden");
    $("modalDelete").classList.remove("hidden");
  }else{
    $("modalTitle").textContent="บันทึกการตรวจเช็ค";
    $("fId").value="";
    // เครื่องตั้งต้นต้องเป็นเครื่อง "ในโซนที่ดูอยู่" ไม่ใช่เครื่องแรกของทั้งโรงงาน
    const first=(zMachines()[0]||{}).code;
    if(!first){
      // โซนนี้ยังไม่ได้ใส่เครื่อง — ปิด modal แล้วบอกไปตรง ๆ ดีกว่าเปิดฟอร์มเปล่า
      $("modal").classList.add("hidden");
      await niceConfirm({icon:"🏗️",title:"พื้นที่นี้ยังไม่มีเครื่อง",
        message:`${(zoneInfo(currentZone).name||currentZone).toUpperCase()} ยังไม่ได้เพิ่มเครื่องเข้าระบบ\nต้องเพิ่มเครื่องกับใบเช็คก่อนถึงจะบันทึกผลตรวจได้`,
        okText:"เข้าใจแล้ว",cancelText:null});
      return;
    }
    $("fMachine").value=first;
    $("fDate").value=presetDate||toLocalYMD(new Date());
    applyDateLimit();
    await loadGuides(first);
    await loadChkCarry(first,$("fDate").value);
    renderChecklist(first, null);
    $("fNote").value="";
    $("recordedBy").textContent=(user.displayName||user.name)+" (อัตโนมัติ)";
    $("editInfoWrap").classList.add("hidden");
    $("modalDelete").classList.add("hidden");
  }
  // สเต็ป: เพิ่มใหม่เริ่มสเต็ป 1, แก้ไขข้ามไปสเต็ป 2 เลย
  const card=$("modal").querySelector(".modal-card");
  if(id) card.classList.add("show-step2"); else card.classList.remove("show-step2");
  if(!id&&type==="pm")await setFormType("pm");
  if(!id&&type==="night")await setFormType("night");
  scrollModalTop(); // เลื่อนขึ้นบนสุดเสมอ (กันค้างตำแหน่งเดิมในมือถือ)
}
function scrollModalTop(){
  // เลื่อนขึ้นบนสุดทุก container ที่อาจ scroll (มือถือ)
  const reset=()=>{
    const sels=[".modal .modal-body",".modal .modal-card","#checklistBox",".modal .step2-body"];
    sels.forEach((s)=>{ const el=document.querySelector(s); if(el)el.scrollTop=0; });
    const openCard=$("modal")&&$("modal").querySelector(".modal-card");
    if(openCard)openCard.scrollTop=0;
    const body=$("modal")&&$("modal").querySelector(".modal-body");
    if(body)body.scrollTop=0;
    window.scrollTo(0,0);
  };
  reset();
  setTimeout(reset,60);  // เผื่อ layout มือถือ render ช้า
}
function gotoStep2(){
  const m=$("fMachine").value, d=$("fDate").value;
  // คำค้นที่ไม่เจอเครื่องเลย ทำให้ dropdown ว่าง — บอกให้ล้างคำค้นก่อน ดีกว่าปล่อยไปเจอ error ตอนบันทึก
  if(!m){ niceAlert({icon:"\u{1F50D}",title:"ยังไม่ได้เลือกเครื่อง",
    message:"ถ้าค้นหาแล้วไม่เจอเครื่องที่ต้องการ ให้ล้างช่องค้นหาก่อน แล้วเลือกจากรายการ"}); return; }
  if(!d){ niceAlert({icon:"\u{1F4C5}",title:"ยังไม่ได้เลือกวันที่",message:"เลือกวันที่ของใบเช็คก่อน"}); return; }
  $("step2Head").textContent=`${fType==="night"?"🌙 กะดึก · ":""}${machineMap[m]?.name||m} · ${d}`;
  $("modal").querySelector(".modal-card").classList.add("show-step2");
  scrollModalTop();
}
function backToStep1(){ $("modal").querySelector(".modal-card").classList.remove("show-step2"); scrollModalTop(); }
/* หน้า /monitor (2 พ.ย. 2026): ช่างเปิดใบ Daily/PM ของเครื่องไหนอยู่ ตัวละครก็เดินไปเครื่องนั้น ปิดใบ/บันทึกแล้วเดินกลับ
 * ดูจากหน้าต่างที่เปิดอยู่จริงทุก 4 วิ — ไม่เกาะกับปุ่มเปิด/ปิด (ใบเปิดได้จาก QR ปฏิทิน Dashboard หลายทาง)
 * ไม่ต้องรอเซิร์ฟเวอร์ ล้มก็ไม่เป็นไร ห้ามกระทบการกรอกใบ · ใบย้อนหลัง/ใบนอกพื้นที่ไม่นับ · ดู docs/monitor.md */
(function monitorBeat(){
  let sent="|", at=0;
  const open=(id)=>{ const e=$(id); return !!e&&!e.classList.contains("hidden"); };
  setInterval(()=>{
    let mc="", kind="";
    if(authToken&&currentRole!=="guest"&&!zoneReadOnly()){
      if(open("pmModal")&&pmEditMc){ mc=pmEditMc; kind="pm"; }
      else if(open("modal")&&(fType==="daily"||fType==="night")&&$("modal").querySelector(".modal-card").classList.contains("show-step2")){
        const d=new Date(Date.now()-7*36e5), ymd=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
        if($("fDate").value===ymd){ mc=$("fMachine").value; kind=fType; }
      }
      // 25 พ.ย. 2026: ส่งทุกพื้นที่ — หน้ารวม /hub บอกว่าใครกำลังเช็คเครื่องไหน (หน้า Monitor กรอง AUTOMATION เองที่ server)
    }
    const key=mc+"|"+kind;
    if(key===sent&&(!mc||Date.now()-at<45000))return;
    sent=key; at=Date.now();
    fetch("/api/monitor/working",{method:"POST",headers:{"Content-Type":"application/json","x-auth-token":authToken||""},body:JSON.stringify({machine:mc,kind})}).catch(()=>{});
  },4000);
})();

function closeModal(){
  $("modal").classList.add("hidden");
  // รีเซ็ตกลับสเต็ป 1 + ล้างฟอร์ม เพื่อครั้งหน้าเริ่มใหม่สะอาด
  const card=$("modal").querySelector(".modal-card");
  if(card)card.classList.remove("show-step2");
  $("fId").value=""; $("fNote").value="";
}

// เก็บรหัสเครื่องที่ผ่านการยืนยันแล้วในรอบนี้ (เช่น จาก QR หรือใส่ครั้งก่อน)
// เก็บเป็น {code, time} + หมดอายุใน 5 นาที
let sessionPasscodes = {};
const PASSCODE_TTL = 5*60*1000; // 5 นาที
function setPasscode(machine,code){ sessionPasscodes[machine]={code,time:Date.now()}; }
function getPasscode(machine){
  const p=sessionPasscodes[machine];
  if(!p)return null;
  if(Date.now()-p.time>PASSCODE_TTL){ delete sessionPasscodes[machine]; return null; } // หมดอายุ
  return p.code;
}
function clearPasscode(machine){ delete sessionPasscodes[machine]; }
// ดึงจาก URL ถ้าเข้าผ่าน QR (?m=ICT&k=1234)
(function readQRParams(){
  const p=new URLSearchParams(location.search);
  const m=p.get("m"), k=p.get("k");
  if(m&&k){ setPasscode(m,k); }
})();
let passcodeStatus={}; // {ICT:true,...} เครื่องไหนต้องใช้รหัส
async function loadPasscodeStatus(){ try{ passcodeStatus=await api("/api/passcodes"); }catch(e){ loadFail("สถานะรหัสเครื่อง",e); } }

// กล่องใส่รหัสแอดมินสวยๆ (แทน prompt) -> คืนค่ารหัส หรือ null ถ้ายกเลิก
function askAdminPw(title, desc){
  const cached=admPwGet();
  if(cached)return Promise.resolve(cached);      // พิมพ์ไปแล้วรอบนี้ ไม่ต้องถามซ้ำ
  return new Promise((resolve)=>{
    if(title)$("adminPwTitle").textContent=title;
    if(desc)$("adminPwDesc").textContent=desc;
    $("adminPwInput").value=""; $("adminPwErr").textContent="";
    $("adminPwModal").classList.remove("hidden");
    setTimeout(()=>$("adminPwInput").focus(),100);
    const done=(val)=>{ cleanup(); $("adminPwModal").classList.add("hidden"); resolve(val); };
    const ok=()=>{ const v=$("adminPwInput").value; if(!v){$("adminPwErr").textContent="กรุณาใส่รหัส";return;} done(v); };
    function cleanup(){ $("adminPwOk").onclick=null;$("adminPwCancel").onclick=null;$("adminPwX").onclick=null;$("adminPwInput").onkeydown=null; }
    $("adminPwOk").onclick=ok;
    $("adminPwCancel").onclick=()=>done(null);
    $("adminPwX").onclick=()=>done(null);
    $("adminPwInput").onkeydown=(e)=>{ if(e.key==="Enter")ok(); if(e.key==="Escape")done(null); };
  });
}

/* ---------- ด่านรหัสเครื่อง — ถ่ายรูป QR เป็นทางหลัก (10 ก.ย. 2026) ----------
 * หน้างานสั่ง: "เอาช่องกรอกรหัสออก เป็นแค่กดเปิดกล้องถ่าย QR CODE เพราะไม่มีใครรู้รหัสเลย
 * ทำกับทุกอัน" — รหัสเครื่องถูกสุ่มตั้งให้ 333 เครื่องเมื่อ 10 ก.ย. 2026 ไม่มีใครท่องไว้
 *
 * ⚠ **เลิกใช้กล่อง #passPromptModal ที่เขียนไว้เองแล้ว** ย้ายมาใช้ askCode() ของ ui.js
 *   ตัวเดียวกับหน้า Fixture — ของเดิมเป็นตัวสแกนอีกชุดที่ก๊อปกันไว้คนละไฟล์ แก้ทีต้องแก้สองที่
 *   (markup กับ startPassScan()/stopPassScan() ถูกลบทิ้งพร้อมกัน ไม่ได้ปล่อยค้างไว้)
 *
 * ⚠ กล้องสดในหน้าเว็บใช้ไม่ได้บน http — askCode() จึงใช้ "ถ่ายรูปแล้วถอดรหัสจากรูป"
 *   เป็นทางหลัก ดูเหตุผลเต็ม ๆ ที่ ui.js และ docs/https-camera.md
 *
 * QR ของเครื่องถือลิงก์ ...?m=<รหัสเครื่อง>&k=<โทเคน> — askCode ดึง k ออกมาส่งให้ verify เอง
 * สแกน QR ของเครื่องอื่นมา server จะตีกลับเอง (ไม่ต้องเทียบ m ฝั่งหน้าเว็บให้ซ้ำซ้อน) */
function askPasscode(machine){
  return askCode({
    icon:"\u{1F4F7}",
    title:"ถ่ายรูป QR ที่ติดเครื่อง",
    subject:machineMap[machine]?.name||machine,
    hint:"กดปุ่มแล้วถ่ายรูป QR ให้เต็มกรอบ ระบบอ่านรหัสจากรูปให้เอง",
    scan:true,
    qrFirst:true,
    verify:async(code)=>{
      const r=await api("/api/passcodes/verify",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({machine,code})});
      if(r&&r.ok){ setPasscode(machine,code); return true; }
      return false;
    },
  });
}

/* niceConfirm() / niceAlert() / askCode() ย้ายไป public/ui.js แล้ว (3 ก.ย. 2026)
 * หน้า Fixture ต้องใช้ชุดเดียวกัน — index.html โหลด ui.js ก่อน app.js ให้แล้ว
 * ห้ามเอา alert()/confirm() ดิบกลับมาใช้ ดูเหตุผลในหัวไฟล์ ui.js */

/* บันทึกใบกะดึก — ด่านเดียวกับใบ Daily แต่ดูเฉพาะข้อ P (server.js /api/probe-night ตรวจซ้ำ) */
async function saveNight(){
  const machine=$("fMachine").value, day=$("fDate").value;
  if(!machine){ await niceAlert({icon:"\u{1F50D}",title:"ยังไม่ได้เลือกเครื่อง",message:"เลือกเครื่องก่อน"}); return; }
  if(!day){ await niceAlert({icon:"\u{1F4C5}",title:"ยังไม่ได้เลือกวันที่",message:"เลือกวันกะก่อน"}); return; }
  const items=collectItems().filter((it)=>isProbeNoFE(it.no));
  const body={machine,day,items,note:$("fNote").value.trim(),user_name:user.displayName||user.name};
  if(nightRec)body.baseUpdatedAt=nightRec.updated_at||"";
  const labelOf=(no)=>{ const d=(CHECKLISTS[machine]||[]).find((x)=>String(x.no)===no)||{}; return `ข้อ ${no} ${d.item||""}`.trim(); };
  const needText=textEntryNos(machine).filter((no)=>isProbeNoFE(no)).filter((no)=>{ const it=items.find((x)=>String(x.no)===no); return !it||!String(it.value||"").trim(); });
  if(needText.length){
    await niceConfirm({icon:"✏️",title:`ต้องกรอก ${needText.length} ข้อ`,message:`ข้อที่บอกว่าใช้ Jig / Fixture ตัวไหน ต้องกรอกทุกครั้ง — ถ้าไม่ได้ใช้ ให้ใส่ "-"`,items:needText.map(labelOf),okText:"ไปกรอก",cancelText:null});
    const row=$("checklistBox").querySelector(`.chk-row[data-no="${needText[0]}"]`); if(row)row.scrollIntoView({behavior:"smooth",block:"center"});
    return;
  }
  const missing=items.filter((it)=>!it.result&&!it.value);
  if(missing.length&&!(await niceConfirm({icon:"⚠️",title:`ยังกรอกไม่ครบ ${missing.length} ข้อ`,message:"รายการที่ยังไม่ได้กรอก:",
    items:missing.map((m)=>`ข้อ ${m.no} ${m.item||""}`.trim()),okText:"บันทึกเลย",cancelText:"กลับไปกรอกต่อ"}))){ jumpToUnfilled(null); return; }
  const fsDone=(r)=>!!r&&((r.result&&r.result!=="-")||(!r.result&&!!String(r.value||"").trim()));
  const needShot=[...valueEntryNos(machine),...forcedShotNos(machine)].filter((no,i,a)=>isProbeNoFE(no)&&a.indexOf(no)===i).filter((no)=>{
    const it=items.find((x)=>String(x.no)===no);
    return fsDone(it)&&!shotList("daily",no).length;
  });
  if(needShot.length&&currentRole!=="admin"){
    await niceConfirm({icon:"📷",title:`ต้องแนบรูป ${needShot.length} ข้อ`,message:"ข้อพวกนี้ต้องถ่ายรูปแนบไว้ด้วย:",items:needShot.map(labelOf),okText:"ไปถ่ายรูป",cancelText:null});
    const row=$("checklistBox").querySelector(`.chk-row[data-no="${needShot[0]}"]`); if(row)row.scrollIntoView({behavior:"smooth",block:"center"});
    return;
  }
  if(passcodeStatus[machine]&&currentRole!=="admin"){
    let code=getPasscode(machine);
    if(!code){ code=await askPasscode(machine); if(code===null)return; }
    body.passcode=code;
  }
  const sbtn=$("modalSave"), sbtn0=sbtn?sbtn.textContent:"";
  if(sbtn){ sbtn.disabled=true; sbtn.textContent="กำลังบันทึก…"; }
  let r;
  try{ r=await api("/api/probe-night",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}); }
  catch(e){
    await niceConfirm({icon:"⚠️",title:"บันทึกไม่สำเร็จ",message:((e&&e.message)||"ไม่ทราบสาเหตุ")+"\n\nของที่กรอกไว้ยังอยู่ในจอนี้ — กดบันทึกอีกครั้งได้เลย",okText:"เข้าใจแล้ว",cancelText:null});
    return;
  }finally{ if(sbtn){ sbtn.disabled=false; sbtn.textContent=sbtn0; } }
  if(!r||r.error){
    if(r&&r.needPasscode)clearPasscode(machine);
    await niceAlert({icon:"⚠️",title:"บันทึกไม่สำเร็จ",message:(r&&r.error)||"ไม่ทราบสาเหตุ"});
    return;
  }
  closeModal();
  nightCache={};
  const rv=$("view-records"); if(rv&&!rv.classList.contains("hidden"))renderRecords();
  await niceConfirm({icon:"🌙",title:"บันทึก Probe PIN กะดึกแล้ว",message:`${(machineMap[machine]||{}).name||machine} · คืนวันที่ ${fmtDate(day)}`,okText:"ปิด",cancelText:null});
}
async function saveRecord(){
  if(fType==="night")return saveNight();   // ใบ Probe PIN กะดึก (25 พ.ย. 2026)
  // let ไม่ใช่ const — ถ้าเจอใบซ้ำแล้วผู้ใช้เลือก "เขียนทับ" จะสลับไปแก้ใบเดิมด้วย id ของใบนั้น
  let id=$("fId").value;
  const machine=$("fMachine").value;
  const items=collectItems();
  const body={
    machine,
    date:$("fDate").value,
    items,
    note:$("fNote").value.trim(),
    // ชื่อที่ลงในใบ = ชื่อที่แสดง (ชื่อจริงจากทะเบียนพนักงาน ถ้าจับคู่กับเลขพนักงานได้)
    // ไม่ใช่ username ดิบ ไม่งั้นใบเช็คจะขึ้นเป็นเลข 010917 แทนชื่อคน — ฝั่ง PM ทำแบบนี้อยู่แล้ว
    user_name:user.displayName||user.name,
    user_ip:user.ip,
  };
  if(id&&editBaseAt!==undefined)body.baseUpdatedAt=editBaseAt;   // กันแก้ทับกัน — server ตอบ 409 ถ้ามีคนแก้คั่นกลาง
  if(!machine){ await niceAlert({icon:"\u{1F50D}",title:"ยังไม่ได้เลือกเครื่อง",
    message:"ถ้าค้นหาแล้วไม่เจอเครื่องที่ต้องการ ให้ล้างช่องค้นหาก่อน แล้วเลือกจากรายการ"}); return; }
  if(!body.date){ await niceAlert({icon:"\u{1F4C5}",title:"ยังไม่ได้เลือกวันที่",message:"เลือกวันที่ของใบเช็คก่อน"}); return; }
  // วันที่ล่วงหน้ากรอกไม่ได้ ยกเว้นผู้ดูแลระบบ (server ปฏิเสธอยู่แล้ว อันนี้บอกให้รู้ก่อนกด)
  if(currentRole!=="admin" && body.date>toLocalYMD(new Date())){
    await niceConfirm({icon:"\u{1F4C5}",title:"เลือกวันที่ล่วงหน้าไม่ได้",
      message:`ใบเช็คลงวันที่ ${fmtDate(body.date)} ซึ่งยังมาไม่ถึง (วันนี้คือ ${fmtDate(toLocalYMD(new Date()))})\n\nถ้าจำเป็นต้องลงล่วงหน้าจริง ๆ ให้ผู้ดูแลระบบเป็นคนกรอก`,
      okText:"เข้าใจแล้ว",cancelText:null});
    return;
  }
  /* ---------- เครื่องเดียวกัน วันเดียวกัน มีใบอยู่แล้ว = เขียนทับใบเดิม ----------
   * หน้างานสั่ง 9 ก.ย. 2026: "ถ้ามีการเช็คซ้ำให้ลบข้อมูลเก่าออกแล้วเอาใหม่มาแทน
   * จะได้ไม่ต้องไปนั่งลบของเก่าทิ้ง"
   * ⚠ ทำเป็น "แก้ใบเดิม" (PUT) ไม่ใช่ "ลบทิ้งแล้วสร้างใหม่" — ได้ผลเหมือนกันแต่:
   *   - เลข id เดิมอยู่ครบ ลิงก์/QR ที่คนถืออยู่ยังเปิดเจอใบเดิม
   *   - รูปเก่าที่ไม่ได้ใช้แล้วถูกลบให้เองใน PUT (dropImages) ไม่ค้างสะสมในเครื่อง
   *   - ยังรู้ว่าใครเริ่มไว้ (created_by) และใครมาทับ (updated_by) ถ้าลบทิ้งประวัติหายหมด
   * ⚠ ถามก่อนเสมอ ไม่ทับเงียบ ๆ — กันเคสกรอกผิดเครื่อง/ผิดวันแล้วไปทับงานคนอื่น */
  if(!id){
    const dup=allRecords.find((r)=>r.machine===machine && r.date===body.date);
    if(dup){
      const mName=(machineMap[machine]||{}).name||machine;
      const ok=await niceConfirm({
        icon:"📅",
        title:"วันนี้มีใบอยู่แล้ว",
        message:`เครื่อง "${mName}" วันที่ ${fmtDate(body.date)} มีใบบันทึกไว้แล้ว${dup.operator?` (โดย ${dup.operator})`:""}\n\n`
          +`กด "เขียนทับใบเดิม" = ของที่กรอกในจอนี้จะแทนที่ใบเดิมทั้งใบ ใบเดิมจะไม่เหลืออยู่`
          +(dup.approved_by?`\n\n⚠ ใบเดิมหัวหน้าอนุมัติไปแล้ว (${dup.approved_by}) — เขียนทับแล้วจะถูกปลดอนุมัติ ให้หัวหน้าตรวจใหม่`:""),
        okText:"เขียนทับใบเดิม",
        cancelText:"ยกเลิก",
      });
      if(!ok)return;
      id=dup.id;          // สลับไปโหมดแก้ใบเดิม
      body.replacing=1;   // บอก server ว่านี่คือการเขียนทับ ไม่ใช่การแก้ปกติ -> ปลดอนุมัติ
    }
  }
  /* ข้อระบุตัวตน Jig / Fixture — **บล็อก ไม่ใช่แค่เตือน** (หน้างานสั่ง 16 ก.ย. 2026)
   * เช็คก่อนด่าน "กรอกไม่ครบ" ที่กดผ่านได้ ไม่งั้นช่างกด "บันทึกเลย" แล้วมาเจอบล็อกทีหลัง งง
   * ⚠ **ไม่ยกเว้นให้ admin** ต่างจากด่านรูป — ข้อนี้พิมพ์ "-" ก็ผ่านแล้ว ไม่ได้ต้องไปหากล้อง
   *   (ใบเก่าที่บันทึกไว้ก่อนวันนี้จะโดนด้วยตอนกดแก้ ซึ่งตั้งใจ — ให้เติมตอนที่ยังจำได้) */
  const needText=textEntryNos(machine).filter((no)=>{
    const it=items.find((x)=>String(x.no)===no);
    return !it||!String(it.value||"").trim();
  });
  if(needText.length){
    const labelOf=(no)=>{ const d=(CHECKLISTS[machine]||[]).find((x)=>String(x.no)===no)||{}; return `ข้อ ${no} ${d.item||""}`.trim(); };
    await niceConfirm({
      icon:"✏️",
      title:`ต้องกรอก ${needText.length} ข้อ`,
      message:`ข้อที่บอกว่าวันนี้ใช้ Jig / Fixture ตัวไหน ต้องกรอกทุกครั้ง — ถ้าไม่ได้ใช้ ให้ใส่ "-"`,
      items:needText.map(labelOf),
      okText:"ไปกรอก",
      cancelText:null,
    });
    const row=$("checklistBox").querySelector(`.chk-row[data-no="${needText[0]}"]`);
    if(row){
      row.scrollIntoView({behavior:"smooth",block:"center"});
      const v=row.querySelector(".chk-value"); if(v)v.focus({preventScroll:true});
    }
    return;
  }
  // แจ้งเตือนถ้ากรอกไม่ครบ (ข้อที่ไม่มีทั้งผล O/X และไม่มีค่าที่วัด)
  const missing=items.filter((it)=>!it.result && !it.value);
  if(missing.length){
    const ok=await niceConfirm({
      icon:"⚠️",
      title:`ยังกรอกไม่ครบ ${missing.length} ข้อ`,
      message:"รายการที่ยังไม่ได้กรอก:",
      items:missing.map((m)=>{
        const p=(CHECKLISTS[machine]||[]).find((d)=>(d.subs||[]).some((x)=>String(x.no)===String(m.no)));
        return `ข้อ ${m.no} ${p?p.item+" › ":""}${m.item||""}`.trim();
      }),
      okText:"บันทึกเลย",
      cancelText:"กลับไปกรอกต่อ",
    });
    if(!ok){ jumpToUnfilled(null); return; }   // พาไปข้อแรกที่ยังว่างเลย ไม่ต้องไล่หาเอง
  }
  /* ข้อที่กรอกค่าเป็นตัวเลข (Probe pin, แรงดันลม ฯลฯ) ถ้าไม่มีรูปแนบก็ย้อนตรวจไม่ได้เลย
   * เตือนอย่างเดียว ไม่บล็อก — บางทีกล้องมือถือใช้ไม่ได้ (เว็บยังไม่ใช่ HTTPS) ต้องให้บันทึกได้อยู่ */
  /* ข้อ O/X + กรอกค่า (SIS Probe pin — 25 ก.ย. 2026) ต้องมีทั้งผลและเลข · server กันอีกชั้น (dualMissing)
   * ⚠ ใบเดิมที่มีแต่ O (บันทึกก่อนมีกฎ) ไม่บล็อก — ต้องตรงกับฝั่ง server */
  const dualDefs=(CHECKLISTS[machine]||[]).filter((d)=>d.valSpec);
  const oldRec=id?allRecords.find((r)=>String(r.id)===String(id)):null;
  const needBoth=dualDefs.filter((d)=>{
    const it=items.find((x)=>String(x.no)===String(d.no));
    if(!it||!(it.result||it.value)||it.result==="-")return false;
    if(it.result&&String(it.value||"").trim())return false;
    const p=oldRec&&(oldRec.items||[]).find((x)=>String(x.no)===String(d.no));
    return !(p&&(p.result||p.value)&&!(p.result&&String(p.value||"").trim()));
  });
  if(needBoth.length&&currentRole!=="admin"){
    await niceConfirm({icon:"✏️",title:`ต้องติ๊กและกรอกค่า ${needBoth.length} ข้อ`,
      message:"ข้อนี้ต้องมีทั้งผลตรวจ (O / X) และจำนวนครั้งที่ใช้ — ถ้าวันนี้ไม่ได้ใช้เครื่องให้กด -",
      items:needBoth.map((d)=>`ข้อ ${d.no} ${d.item||""}`.trim()),okText:"ไปกรอก",cancelText:null});
    const row=$("checklistBox").querySelector(`.chk-row[data-no="${needBoth[0].no}"]`);
    if(row){ row.scrollIntoView({behavior:"smooth",block:"center"}); const v=row.querySelector(".chk-value"); if(v&&!v.value.trim())setTimeout(()=>v.focus(),350); }
    return;
  }
  const dualSet=new Set(dualDefs.map((d)=>String(d.no)));
  const shotGrp=chkShotGroups(machine), grpSeen={};
  const needShot=valueEntryNos(machine).filter((no)=>{
    const it=items.find((x)=>String(x.no)===no);
    // ข้อ dual: รูปคือหลักฐานของตัวเลข — ใบเก่าที่มีแต่ O ไม่โดน (ตรงกับ valueShotMissing ฝั่ง server)
    const has=it&&(dualSet.has(no)?String(it.value||"").trim():(it.value||it.result));
    return has && !shotList("daily",no).length;
  }).map((no)=>{
    // กลุ่มรูปเดียว: มีรูปที่ช่องไหนของกลุ่มก็ผ่าน · ขาด = เตือนครั้งเดียวที่ช่องแรก
    const g=shotGrp[no]; if(!g)return no;
    if(grpSeen[g.key]||g.nos.some((x)=>shotList("daily",x).length))return null;
    grpSeen[g.key]=1; return g.first;
  }).filter(Boolean);
  /* ข้อที่หัวหน้าติ๊ก 📷 บังคับรูป (16 ต.ค. 2026) — ทำแล้ว (ไม่ใช่ -) ต้องมีรูป · ใบเดิมที่ข้อนั้นไม่มีรูปอยู่แล้วไม่บล็อก (ตรงกับ server) */
  const fsDone=(r)=>!!r&&((r.result&&r.result!=="-")||(!r.result&&!!String(r.value||"").trim()));
  forcedShotNos(machine).forEach((no)=>{
    const it=items.find((x)=>String(x.no)===no);
    if(!fsDone(it)||shotList("daily",no).length||needShot.includes(no))return;
    const p=oldRec&&(oldRec.items||[]).find((x)=>String(x.no)===no);
    if(fsDone(p)&&!(p.images||[]).length)return;
    needShot.push(no);
  });
  /* ⚠ **บล็อก ไม่ใช่แค่เตือน** (หน้างานสั่ง 3 ก.ย. 2026) — เดิมมีปุ่ม "บันทึกโดยไม่มีรูป"
   * ให้กดผ่านได้ ซึ่งทำให้ตัวเลขที่กรอกเองย้อนตรวจไม่ได้เลย ผิดจุดประสงค์ของกติกา
   * ผู้ดูแลระบบข้ามได้ (ไว้แก้/ทดสอบ) กติกาเดียวกับฝั่ง fixture · ข้อ "ลม" ถูกยกเว้นตั้งแต่
   * valueEntryNos() แล้ว */
  if(needShot.length&&currentRole!=="admin"){
    const labelOf=(no)=>{ const it=items.find((x)=>String(x.no)===no)||{}; return `ข้อ ${no} ${it.item||""}`.trim(); };
    await niceConfirm({
      icon:"📷",
      title:`ต้องแนบรูป ${needShot.length} ข้อ`,
      message:"ข้อพวกนี้ต้องถ่ายรูปแนบไว้ด้วย (ข้อกรอกค่า / ข้อที่หัวหน้าตั้งให้บังคับรูป) จะได้ย้อนตรวจได้:",
      items:needShot.map(labelOf),
      okText:"ไปถ่ายรูป",
      cancelText:null,
    });
    const row=$("checklistBox").querySelector(`.chk-row[data-no="${needShot[0]}"]`);
    if(row)row.scrollIntoView({behavior:"smooth",block:"center"});
    return;
  }
  /* ติ๊ก "แก้เสร็จแล้ว" ที่ข้อผิดปกติ = ต้องมีรูปหลังแก้ไขเป็นหลักฐาน (กติกาเดียวกับใบ fixture)
   * ไม่งั้น "แก้แล้ว" เป็นแค่คำพูด · server กันไว้อีกชั้น อันนี้แค่บอกก่อนกด */
  const needAfter=items.filter((it)=>it.done&&!((it.imagesAfter||[]).length));
  if(needAfter.length&&currentRole!=="admin"){
    await niceConfirm({icon:"📷",title:`ต้องแนบรูปหลังแก้ไข ${needAfter.length} ข้อ`,
      message:"ข้อที่ติ๊กว่าแก้เสร็จแล้ว ต้องถ่ายรูปผลงานหลังแก้ไขแนบไว้ด้วย:",
      items:needAfter.map((it)=>`ข้อ ${it.no} ${it.item||""}`.trim()),
      okText:"ไปถ่ายรูป",cancelText:null});
    const row=$("checklistBox").querySelector(`.chk-row[data-no="${needAfter[0].no}"]`);
    if(row){ const w=row.querySelector(".prob-after"); (w||row).scrollIntoView({behavior:"smooth",block:"center"}); }
    return;
  }
  // ถ้าเครื่องนี้ต้องใช้รหัส -> หาจาก session/QR ก่อน ถ้าไม่มีให้ถาม
  // (ผู้ดูแลระบบ admin ไม่ต้องกรอกรหัส)
  if(passcodeStatus[machine] && currentRole!=="admin"){
    let code=getPasscode(machine);
    if(!code){ code=await askPasscode(machine); if(code===null)return; }
    body.passcode=code;
  }
  /* ปุ่มบันทึกต้องบอกว่ากำลังทำงานอยู่ และกดซ้ำไม่ได้
   * ตอนคนเยอะคิวยาว 3-6 วินาที เดิมกดแล้วจอนิ่งสนิท ช่างจึงกดซ้ำ -> ใบที่สองเด้ง 409
   * "มีคนบันทึกใบนี้ตัดหน้าไป (โดย <ชื่อตัวเอง>)" ซึ่งอ่านแล้วงงมาก (ทดสอบ 9 ก.ย. 2026) */
  const sbtn=$("modalSave"), sbtn0=sbtn?sbtn.textContent:"";
  const busy=(on)=>{ if(!sbtn)return; sbtn.disabled=on; sbtn.textContent=on?"กำลังบันทึก…":sbtn0; };
  /* คืน null = ส่งไม่สำเร็จ (บอกผู้ใช้ไปแล้ว) — ตัวเรียกต้องเช็คก่อนใช้ต่อทุกครั้ง
   * ⚠ ไม่ปิดใบ ไม่ล้างฟอร์ม ของที่กรอกยังอยู่ในจอ กดบันทึกซ้ำได้เลย */
  const send=async(rid)=>{
    busy(true);
    try{
      return await (rid
        ? api("/api/records/"+rid,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})
        : api("/api/records",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}));
    }catch(e){
      await niceConfirm({icon:"⚠️",title:"บันทึกไม่สำเร็จ",
        message:((e&&e.message)||"ไม่ทราบสาเหตุ")+"\n\nของที่กรอกไว้ยังอยู่ในจอนี้ ไม่ได้หายไปไหน — กดบันทึกอีกครั้งได้เลย",
        okText:"เข้าใจแล้ว",cancelText:null});
      return null;
    }finally{ busy(false); }
  };
  let r=await send(id);
  if(!r)return;
  if(r&&r.error){
    if(r.needPasscode){ clearPasscode(machine);
      await niceAlert({icon:"\u{1F511}",title:"รหัสเครื่องไม่ถูกต้อง",
        message:"ใส่รหัสใหม่อีกครั้ง — ของที่กรอกไว้ยังอยู่ในจอนี้ ไม่ได้หายไปไหน"});
      return; }
    /* server บอกว่ามีใบของเครื่อง+วันนี้อยู่แล้ว = **มีคนบันทึกตัดหน้าไประหว่างที่เรากำลังกรอก**
     * (ตอนเปิดใบยังไม่มี หน้าเราเลยไม่ได้ถามตอนกดบันทึก) ถามตรงนี้อีกรอบแล้วเขียนทับให้
     * ไม่ปล่อยให้เสียของที่กรอกมาทั้งใบเหมือนเดิม */
    /* มีคนแก้ใบนี้คั่นกลางระหว่างที่เรากำลังกรอก (409) — ท่าเดียวกับใบ fixture
     * ถามก่อนทับ ใบยังเปิดค้าง ของที่กรอกไว้ไม่หาย · ⚠ ต้องเป็น if/else if ต่อกัน
     * ไม่งั้นส่งซ้ำสำเร็จแล้วตกไป else ท้ายสุดที่ขึ้น "บันทึกไม่สำเร็จ" ทั้งที่บันทึกแล้ว */
    if(r.conflict){
      const ok=await niceConfirm({icon:"⚠️",title:"มีคนแก้ใบนี้ไปก่อน",danger:true,
        message:`${r.by} แก้ใบนี้เมื่อ ${r.at?fmtDateTime(r.at):"เมื่อสักครู่"} ระหว่างที่กำลังกรอก`,
        items:["บันทึกทับ = สิ่งที่เขาเพิ่งแก้จะหายทั้งหมด",
               "ยกเลิก = ยังไม่บันทึก ของที่กรอกยังอยู่ในจอ (ปิดใบแล้วเปิดใหม่เพื่อดูของเขาก่อนได้)"],
        okText:"บันทึกทับเลย",cancelText:"ยกเลิก"});
      if(!ok)return;
      body.allowOverwrite=1;
      r=await send(id);
      if(!r)return;
      if(r&&r.error){
        if(r.needPasscode){ clearPasscode(machine); await niceAlert({icon:"\u{1F511}",title:"รหัสเครื่องไม่ถูกต้อง",
          message:"ใส่รหัสใหม่อีกครั้ง — ของที่กรอกไว้ยังอยู่ในจอนี้ ไม่ได้หายไปไหน"}); return; }
        await niceAlert({title:"บันทึกไม่สำเร็จ",message:r.error}); return;
      }
    }
    else if(r.duplicate){
      await loadRecords();
      const old=allRecords.find((x)=>x.id===r.id)||{};
      const ok=await niceConfirm({
        icon:"📅",
        title:"มีคนบันทึกใบนี้ตัดหน้าไป",
        message:`ระหว่างที่กำลังกรอก มีคนบันทึกใบของเครื่องนี้วันเดียวกันไปแล้ว${old.operator?` (โดย ${old.operator})`:""}\n\n`
          +`กด "เขียนทับใบเดิม" = ของที่กรอกในจอนี้จะแทนที่ใบนั้น`
          +(old.approved_by?`\n\n⚠ ใบนั้นหัวหน้าอนุมัติไปแล้ว (${old.approved_by}) — เขียนทับแล้วจะถูกปลดอนุมัติ`:""),
        okText:"เขียนทับใบเดิม",
        cancelText:"ยกเลิก (เก็บใบของคนอื่นไว้)",
      });
      if(!ok)return;
      body.replacing=1;
      r=await send(r.id);
      if(!r)return;
      if(r&&r.error){ await niceAlert({title:"บันทึกไม่สำเร็จ",message:r.error}); return; }
    }
    else if(r.futureDate){ await niceAlert({icon:"\u{1F4C5}",title:"ลงวันที่ล่วงหน้าไม่ได้",message:r.error}); return; }
    else { await niceAlert({title:"บันทึกไม่สำเร็จ",message:r.error}); return; }
  }
  clearPasscode(machine); // ออกจากรหัสเครื่องหลังบันทึกเสร็จ (ครั้งหน้าต้องใส่ใหม่)
  closeModal();
  /* บันทึกเสร็จแล้วค่อยเตือนว่ายังมีวันไหนค้างอยู่ — จังหวะนี้ดีกว่าตอนเพิ่งเปิดใบ
   * เพราะตอนเปิดใบช่างยังไม่ได้ทำอะไร ป๊อปขึ้นมาก็กดปิดทิ้งอย่างเดียว
   * ทำงานทุกทางที่เข้ามา (กดจากในแอปบนคอม หรือสแกน QR บนมือถือ) ไม่ใช่เฉพาะทาง QR */
  warnMissedDays(machine,body.date);
}
async function deleteRecord(){
  const id=$("fId").value;if(!id)return;
  const ok=await niceConfirm({icon:"🗑",title:"ลบรายการ",message:"ยืนยันการลบรายการตรวจเช็คนี้?",okText:"ลบ",cancelText:"ยกเลิก",danger:true});
  if(!ok)return;
  /* 17 พ.ย. 2026: สมาชิกลบได้เฉพาะใบตัวเองที่ยังไม่อนุมัติ (ownsRecord ใน server.js) — ถูกปฏิเสธต้องบอก
   * เดิมไม่ดูผลเลย กดลบแล้วกล่องปิดเหมือนลบสำเร็จ ทั้งที่ใบยังอยู่ */
  let r;
  try{ r=await api("/api/records/"+id,{method:"DELETE"}); }
  catch(e){ niceAlert({icon:"⚠️",title:"ลบไม่สำเร็จ",message:e.message||"ลองใหม่อีกครั้ง"}); return; }
  if(!r||!r.ok){ niceAlert({icon:"🔒",title:"ลบไม่ได้",message:(r&&r.error)||"ลองใหม่อีกครั้ง"}); return; }
  closeModal();
}

/* ---------- Export Excel (paper-form style, one file per machine) ---------- */
/* ---------- Export Excel (server-side, with embedded images) ---------- */
async function exportExcel(source){
  let year, month0, machineFilter="ALL";
  const needMonth=()=>niceAlert({icon:"\u{1F4C5}",title:"ยังไม่ได้เลือกเดือน",
    message:"ฟอร์มใบเช็คเป็นรายเดือน เลือกเดือนที่ต้องการก่อนแล้วค่อยกด Export"});
  if(source==="calendar"){
    year=calDate.getFullYear(); month0=calDate.getMonth();
  }else if(source==="records"){
    year=+$("recYear").value;
    const mv=$("recMonth").value;
    if(!mv){ await needMonth(); return; }
    month0=+mv-1; machineFilter=$("recMachine").value;
  }else{
    year=+$("dashYear").value;
    const mv=$("dashMonth").value;
    if(!mv){ await needMonth(); return; }
    month0=+mv-1;
  }
  // "ทุกเครื่อง" = ทุกเครื่องในโซนที่กำลังดูอยู่ (ไม่ใช่ทั้งโรงงาน)
  const codes=(machineFilter==="ALL")?zMachines().map((m)=>m.code):[machineFilter];
  // เดือนนี้เครื่องไหนมีข้อมูลบ้าง — ถามเซิร์ฟเวอร์เฉพาะเดือนนั้น
  // (จะยิงจากแดชบอร์ดก็ได้ ซึ่งเดือนของมันอาจไม่ใช่ช่วงที่ allRecords โหลดไว้)
  let monthRows=[];
  try{ monthRows=await api(`/api/records?year=${year}&month=${month0+1}`)||[]; }
  catch(e){
    await niceAlert({title:"โหลดข้อมูลเดือนนี้ไม่สำเร็จ",
      message:((e&&e.message)||"ไม่ทราบสาเหตุ")+"\n\nยังไม่ได้ Export อะไรเลย กดใหม่ได้"});
    return;
  }
  const hasData=new Set(monthRows.map((r)=>r.machine));
  let withData=codes.filter((code)=>hasData.has(code));
  /* เดือนนี้ยังไม่มีใบเช็คสักใบ — เมื่อก่อนตันตรงนี้ ("ไม่มีข้อมูลในเดือนนี้สำหรับ Export")
   * แต่ไฟล์ที่ออกมา **ไม่ได้ว่างเปล่า**: server เติมค่าลงฟอร์มจริงของเครื่องนั้น
   * หัวฟอร์ม ชื่อเครื่อง เดือน/ปี และรายการที่ต้องเช็คมาครบ ขาดแค่ค่าที่ยังไม่มีใครกรอก
   * หน้างานสั่ง 10 ก.ย. 2026: ให้ Export ได้ เอาไปปรินต์เป็นใบเปล่าไว้กรอกมือ
   * ⚠ ต้องถามก่อนเสมอ — พื้นที่ FCT มี 287 เครื่อง เผลอกดทีเดียวได้ 287 ไฟล์ */
  if(!withData.length){
    const nf=codes.length;
    const ok=await niceConfirm({
      icon:"\u{1F4C4}", title:"เดือนนี้ยังไม่มีใบเช็คในระบบ",
      message:`${TH_MONTHS[month0]} ${year+543} ยังไม่มีใครบันทึกใบเช็คเลยสักใบ`
        +` แต่ยัง Export ได้ — ไฟล์ที่ได้เป็นฟอร์มจริงของเครื่อง มีหัวฟอร์ม เดือน/ปี`
        +` และรายการที่ต้องเช็คครบ`
        /* เดือนที่ผ่านมาแล้วจะขึ้นขีด "-" ทุกช่อง = "เดือนนั้นไม่มีใครเช็ค" (ตั้งใจให้เป็นแบบนั้น)
         * บอกไว้ตรงนี้ด้วย ไม่งั้นคนกดคิดว่าจะได้ใบเปล่าไว้ปรินต์กรอกมือ แล้วเจอขีดเต็มใบ */
        +(new Date(year,month0+1,0)<new Date()?` (วันที่ผ่านมาแล้วจะขึ้นขีด "-" ทุกช่อง)`:``)
        +"\n\n"+`จะได้ ${nf} ไฟล์ (เครื่องละไฟล์)`
        +(nf>5?` — ไฟล์ละราว 10 วินาที รอสักครู่`:""),
      okText:`Export เลย ${nf} ไฟล์`, cancelText:"ยกเลิก",
    });
    if(!ok)return;
    withData=codes;
  }
  // รวม EOL3 + EOL4 เป็นไฟล์เดียว (code "EOL")
  let exportCodes=[];
  const hasEOL3=withData.includes("EOL3"), hasEOL4=withData.includes("EOL4");
  withData.forEach((code)=>{ if(code!=="EOL3"&&code!=="EOL4")exportCodes.push(code); });
  if(hasEOL3||hasEOL4)exportCodes.push("EOL"); // ไฟล์รวม EOL
  /* ปุ่มต้องบอกว่ากำลังทำอะไรอยู่ — server เติมฟอร์มด้วย Excel จริง ไฟล์ละราว 10 วินาที
   * เดิมกดแล้วปุ่มนิ่งสนิท ไม่มีอะไรขึ้นเลยจนไฟล์แรกมา = คนกดซ้ำแล้วได้ไฟล์ซ้อนหลายชุด */
  const eb=$(source==="records"?"recExport":source==="calendar"?"calExport":"dashExport");
  exportDownload(exportCodes,year,month0,eb);
}
/* ยิงดาวน์โหลดเครื่องละไฟล์ แล้วคอยดูผลจาก server — สรุปท้ายงานถ้ามีไฟล์ไหนไม่มา (15 ก.ย. 2026 · todo ข้อ 46)
 * ⚠ ยังยิง <a download> ทีละ 800 ms เหมือนเดิม ห้ามเปลี่ยนเป็น fetch แล้วรอทีละไฟล์
 *   (ไฟล์ละราว 10 วิ 19 เครื่อง = รอ 3 นาทีกว่าจะได้ไฟล์แรก) — ผลรู้จาก /api/export-status แทน
 * ทุกไฟล์ติด job=<เลขรอบ> · server จดผลรายเครื่อง (ดู trackExport ใน server.js) */
/* ใบตรวจเช็ค PROBE PIN (F-EN-004 · 16 ต.ค. 2026) — เครื่องที่มีข้อ P ได้อีกไฟล์ต่อจากใบ Daily (รหัส "PROBE:<เครื่อง>" = /api/export-probe)
 * EOL = ไฟล์รวม EOL3+EOL4 ของใบ Daily แต่ใบ Probe pin แยกรายเครื่อง */
const hasProbeForm=(code)=>(CHECKLISTS[code]||[]).some((it)=>/^P\d/.test(String(it.no)));
/* ใบกะดึก (25 พ.ย. 2026) — "PROBEC:<เครื่อง>" = /api/export-probe?shift=C ลงชีตกะ C · เฉพาะเครื่องที่มีใบกะดึกในเดือนนั้น (nightSet) ไม่ทำฟอร์มเปล่า */
function withProbeCodes(codes,nightSet){
  const out=[];
  codes.forEach((c)=>{
    out.push(c);
    if(/^PROBEC?:/.test(String(c)))return;
    (c==="EOL"?["EOL3","EOL4"]:[c]).forEach((x)=>{ if(hasProbeForm(x))out.push("PROBE:"+x); if(nightSet&&nightSet.has(x))out.push("PROBEC:"+x); });
  });
  return [...new Set(out)];
}
async function nightSetOf(year,month0){
  const p=(n)=>String(n).padStart(2,"0");
  try{ const rows=await api(`/api/probe-night?zone=${encodeURIComponent(currentZone||"ALL")}&from=${year}-${p(month0+1)}-01&to=${year}-${p(month0+1)}-31`)||[]; return new Set(rows.map((r)=>r.machine)); }
  catch{ return new Set(); }
}
async function exportDownload(codes,year,month0,eb){
  codes=withProbeCodes(codes,await nightSetOf(year,month0));
  const job=Date.now().toString(36)+Math.random().toString(36).slice(2,8);
  const eb0=eb?eb.textContent:"";
  if(eb){ eb.disabled=true; eb.textContent=`\u{23F3} กำลังทำ ${codes.length} ไฟล์…`; }
  setTimeout(()=>{ if(eb){ eb.disabled=false; eb.textContent=eb0; } }, codes.length*800+1500);
  // one file per machine (server fills all sheets: 1-15 / 16-31 / EOL3 / EOL4 as needed)
  codes.forEach((code,i)=>{
    setTimeout(()=>{
      const pc=String(code).startsWith("PROBEC:"), pr=pc||String(code).startsWith("PROBE:");
      const url=`/api/export${pr?"-probe":""}?year=${year}&month=${month0+1}&machine=${encodeURIComponent(pr?code.slice(pc?7:6):code)}${pc?"&shift=C":""}&job=${job}`;
      const a=document.createElement("a");
      a.href=url; a.download="";
      document.body.appendChild(a); a.click(); a.remove();
    }, i*800); // stagger so browser allows multiple downloads
  });
  watchExportJob(job,codes,year,month0);
}
async function watchExportJob(job,codes,year,month0){
  const t0=Date.now(), fired=codes.length*800;
  /* คำขอที่ยังไม่ถึง server หลังยิงครบ + 30 วิ = ไม่มาแน่ (เบราว์เซอร์บล็อกดาวน์โหลดหลายไฟล์ ฯลฯ)
   * ตัวที่ถึงแล้วแต่ยังทำอยู่ รอได้นานกว่า — Excel ฝั่ง server หมดเวลาที่ 2 นาทีต่อรอบ ลองได้ 2 รอบ (runExcelJob) แล้วยังมีใบสำรองต่ออีก
   * เพดาน 60 นาที (FCT ทั้งพื้นที่ 287 ไฟล์) */
  const arriveBy=fired+30000, deadline=fired+Math.min(3600000,Math.max(300000,codes.length*20000));
  let rows={};
  for(;;){
    await new Promise((ok)=>setTimeout(ok,4000));
    try{ rows=((await api("/api/export-status?job="+job))||{}).rows||rows; }catch{ /* เน็ตกระตุก ถามรอบหน้า */ }
    const el=Date.now()-t0;
    const waiting=codes.filter((c)=>rows[c]?rows[c].state==="running":el<arriveBy);
    if(!waiting.length||el>deadline)break;
  }
  const nameOf=(c)=>c==="EOL"?"EOL3 + EOL4":String(c).startsWith("PROBEC:")?"🌙 ใบ Probe pin กะดึก — "+((machineMap[c.slice(7)]||{}).name||c.slice(7)):String(c).startsWith("PROBE:")?"🔩 ใบ Probe pin — "+((machineMap[c.slice(6)]||{}).name||c.slice(6)):((machineMap[c]||{}).name||c);
  const bad=codes.map((c)=>({c,r:rows[c]})).filter((x)=>!x.r||x.r.state!=="ok"||x.r.fallback);
  if(!bad.length)return;                       // มาครบ ไม่ต้องเด้งอะไร (เบราว์เซอร์โชว์ไฟล์ที่โหลดแล้วเอง)
  const why=(r)=>!r?"ไม่มา — คำขอไปไม่ถึงเซิร์ฟเวอร์ (เบราว์เซอร์อาจบล็อกการดาวน์โหลดหลายไฟล์)"
    :r.state==="running"?"ไม่มา — รอนานเกินไปแล้วยังไม่เสร็จ"
    :r.state==="fail"?("ไม่มา — "+(r.error||"สร้างไฟล์ไม่สำเร็จ"))
    :"ได้ไฟล์ .xlsx สำรอง หน้าตาไม่เหมือนฟอร์มจริง";
  const retry=bad.map((x)=>x.c);
  const blocked=bad.some((x)=>!x.r);
  const ok=await niceConfirm({icon:"⚠️",title:`Export ไม่ครบ ${bad.length} จาก ${codes.length} ไฟล์`,
    message:`${TH_MONTHS[month0]} ${year+543} — ไฟล์ที่เหลือโหลดมาครบแล้ว ส่วนนี้ต้องทำใหม่:`
      +(blocked?"\n\nถ้าเบราว์เซอร์ถามว่า \"อนุญาตให้ดาวน์โหลดหลายไฟล์\" ให้กดอนุญาตก่อน":""),
    items:bad.map((x)=>`${nameOf(x.c)} — ${why(x.r)}`),
    okText:`Export ใหม่เฉพาะ ${retry.length} ไฟล์นี้`,cancelText:"ปิด"});
  if(ok)exportDownload(retry,year,month0,null);
}

/* ---------- Guide images ---------- */
let currentGuides = [];
async function loadGuides(machineCode){
  // loads guides for the RECORD FORM (used to show images per checklist item)
  try{ currentGuides = await api("/api/guides/"+machineCode); }catch{ currentGuides=[]; }
}

let manageGuideMachine = null;
let guideType = "daily";  // "daily" หรือ "pm"
async function switchGuideType(t){
  guideType=t;
  $("guideTypeDaily").classList.toggle("active", t==="daily");
  $("guideTypePm").classList.toggle("active", t==="pm");
  $("guideAdminBtn").style.display="";   // เพิ่มรูปได้ทั้ง Daily และ PM
  const gms=$("guideMachineSel");
  if(t==="pm"){
    // เติม dropdown เฉพาะเครื่องที่มี PM
    await ensurePmData(0);
    try{ PM_GUIDES=await api("/api/pm/guides"); }catch{ PM_GUIDES=PM_GUIDES||{}; }
    fillPmGuideMachines();
    loadPmGuidesManage(gms.value);
  }else{
    // Daily: เติมเครื่องปกติ
    gms.innerHTML=machineOptGroups();   // เฉพาะเครื่องในพื้นที่นี้
    loadManageGuides(gms.value);
  }
}
function fillPmGuideMachines(){
  const gms=$("guideMachineSel");
  const codes=Object.keys(PM_CHECKLISTS||{});
  gms.innerHTML=zPmMachines(codes).map((m)=>`<option value="${m.code}">${escapeHtml(m.name)}</option>`).join("");
}
// แสดง/จัดการรูปคู่มือ PM ในหน้าอื่นๆ (แก้ไข-ลบ-เพิ่ม ได้เหมือน Daily)
function loadPmGuidesManage(code){
  manageGuideMachine=code;
  const box=$("guideImages");
  if(!box)return;
  const guides=((PM_GUIDES||{})[code]||[]).slice().sort((a,b)=>(+a.itemNo||0)-(+b.itemNo||0));
  guideCopyBtnSync(guides.length);
  if(!guides.length){ box.innerHTML=`<div class="guide-empty">ยังไม่มีรูปคู่มือ PM สำหรับเครื่องนี้</div>`; guideEmptyPull(box,code); return; }
  box.innerHTML=guides.map((g)=>`
    <div class="guide-thumb">
      <img src="/uploads/${escapeHtml(g.file)}?v=${g.v||0}" data-cap="${escapeHtml(g.caption||"")}" loading="lazy" />
      ${g.itemNo?`<div class="guide-tag">ข้อ ${escapeHtml(String(g.itemNo))}</div>`:""}
      ${g.caption?`<div class="guide-cap">${escapeHtml(g.caption)}</div>`:""}
      <button type="button" class="guide-edit" data-id="${g.id}" title="แก้ไขข้อมูล">✎</button>
      <button type="button" class="guide-del" data-id="${g.id}" title="ลบ (แอดมิน)">✕</button>
    </div>`).join("");
  box.querySelectorAll(".guide-thumb img").forEach((img)=>{img.onclick=()=>openLightbox(img.src,img.dataset.cap);});
  box.querySelectorAll(".guide-edit").forEach((b)=>{
    b.onclick=(e)=>{
      e.stopPropagation();
      const g=guides.find((x)=>x.id===+b.dataset.id);
      if(g)openGuideEdit(g);
    };
  });
  box.querySelectorAll(".guide-del").forEach((b)=>{
    b.onclick=async(e)=>{
      e.stopPropagation();
      const also=await pickGuideAlsoForDelete(+b.dataset.id);   // guideType==="pm" อยู่แล้ว ถาม route ของ PM
      if(also===null)return;
      const ok=await niceConfirm({icon:"🗑️",title:"ลบรูป PM",message:also.length?`ลบรูปนี้ (รวมอีก ${also.length} เครื่อง)?`:"ลบรูปนี้?",okText:"ลบ",cancelText:"ยกเลิก",danger:true});
      if(!ok)return;
      const r=await api(`/api/pm/guides/${manageGuideMachine}/${b.dataset.id}`,{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({also})});
      if(r.error){ await niceAlert({title:"ลบรูปไม่สำเร็จ",message:r.error}); return; }
      await reloadPmGuides();
    };
  });
}
async function reloadPmGuides(){
  try{ PM_GUIDES=await api("/api/pm/guides"); }catch(e){ loadFail("รูปคู่มือ PM",e); }
  loadPmGuidesManage(manageGuideMachine);
}
// ตัวเลือก "ผูกกับข้อเช็ค" ของ PM (ใช้ทั้งตอนเพิ่มและแก้ไข)
function pmItemOptions(code,selected){
  let opts=`<option value="">— ไม่ผูกกับข้อใด —</option>`;
  (PM_CHECKLISTS[code]||[]).forEach((it)=>{
    opts+=`<option value="${it.no}" ${String(selected)===String(it.no)?"selected":""}>ข้อ ${it.no} : ${escapeHtml(it.name)}</option>`;
  });
  return opts;
}
async function loadManageGuides(machineCode){
  // loads guides into the "อื่นๆ" management panel (below QR)
  manageGuideMachine = machineCode;
  let guides=[];
  try{ guides = await api("/api/guides/"+machineCode); }catch{ guides=[]; }
  const box=$("guideImages");
  if(!box)return;
  if(manageGuideMachine!==machineCode)return;   // เปลี่ยนเครื่องไประหว่างรอ — อย่าวาดรูปของเครื่องเก่าทับ
  guideCopyBtnSync(guides.length);
  if(!guides.length){
    box.innerHTML=`<div class="guide-empty">ยังไม่มีรูปคู่มือสำหรับเครื่องนี้</div>`;
    guideEmptyPull(box,machineCode);
    return;
  }
  box.innerHTML=guides.map((g)=>`
    <div class="guide-thumb">
      <img src="/uploads/${escapeHtml(g.file)}?v=${g.v||0}" data-cap="${escapeHtml(g.caption||"")}" loading="lazy" />
      ${g.itemNo?`<div class="guide-tag">ข้อ ${escapeHtml(g.itemNo)}</div>`:""}
      ${g.caption?`<div class="guide-cap">${escapeHtml(g.caption)}</div>`:""}
      <button type="button" class="guide-edit" data-id="${g.id}" title="แก้ไขข้อมูล">✎</button>
      <button type="button" class="guide-del" data-id="${g.id}" title="ลบ (แอดมิน)">✕</button>
    </div>`).join("");
  box.querySelectorAll(".guide-thumb img").forEach((img)=>{img.onclick=()=>openLightbox(img.src, img.dataset.cap);});
  box.querySelectorAll(".guide-edit").forEach((b)=>{
    b.onclick=(e)=>{
      e.stopPropagation();
      const g=guides.find((x)=>x.id===+b.dataset.id);
      if(g)openGuideEdit(g);
    };
  });
  box.querySelectorAll(".guide-del").forEach((b)=>{
    b.onclick=async(e)=>{
      e.stopPropagation();
      const also=await pickGuideAlsoForDelete(+b.dataset.id);
      if(also===null)return;
      const ok=await niceConfirm({icon:"🗑️",title:"ลบรูป",message:also.length?`ลบรูปนี้ (รวมอีก ${also.length} เครื่อง)?`:"ลบรูปนี้?",okText:"ลบ",cancelText:"ยกเลิก",danger:true});
      if(!ok)return;
      const r=await api(`/api/guides/${manageGuideMachine}/${b.dataset.id}`,{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({also})});
      if(r.error){ await niceAlert({title:"ลบรูปไม่สำเร็จ",message:r.error}); return; }
      loadManageGuides(manageGuideMachine);
    };
  });
}

/* ===== รูปคู่มือ: ใช้กับ "เครื่องที่ใบเช็คเหมือนกัน" พร้อมกัน (14 ก.ย. 2026) =====
 * หน้างานสั่ง: "ALL MACHINE มีเครื่องเหมือนกันหลายเครื่อง เปลี่ยนอันนึงแล้วอยากให้อันที่เลือกเปลี่ยนตาม"
 * ⚠ รายชื่อมาจาก server (sameFormMachines) = ข้อในใบเหมือนกันทุกข้อ ไม่ใช่กลุ่ม/ยี่ห้อเดียวกัน
 *   (FCT Alpha 35 เครื่อง มีใบ 19 แบบ — ติ๊กทั้งกลุ่มรูปจะไปติดผิดข้อ)
 * ⚠ **ไม่ติ๊กให้เอง** — "อันอื่นที่เลือก" = ผู้ใช้เป็นคนเลือก · มีปุ่มเลือกทั้งหมดให้กดเอง
 * ⚠ เครื่องที่ไม่มีเครื่องไหนใบเหมือน (AUTOMATION/SIS เกือบทั้งหมด) กล่องนี้ซ่อนไปเลย
 * ⚠ PM ใช้ route แยก (/api/pm/guides-same-form) — ใบ PM ของ ALL MACHINE ใช้ใบเดียวทั้งพื้นที่
 *   (ICT 39 / FCT 287 เครื่อง) รายชื่อจึงยาวมาก กล่องเลื่อนได้ + มีปุ่มเลือกทั้งหมด (14 ก.ย. 2026) */
async function renderGuideAlso(boxId,guideId,mode){
  const box=$(boxId); if(!box)return;
  box.innerHTML=""; box.hidden=true;
  const base=guideType==="pm"?"/api/pm/guides-same-form/":"/api/guides-same-form/";
  let list=null;
  try{ list=await api(`${base}${encodeURIComponent(manageGuideMachine)}${guideId?`?id=${guideId}`:""}`); }catch(e){ loadFail("รูปคู่มือ",e); }
  if(!Array.isArray(list)||!list.length)return;
  const hint=mode==="del"?"ลบรูปนี้ออกจากเครื่องที่ติ๊กด้วย (เลือกได้เฉพาะเครื่องที่มีรูปนี้อยู่)"
    :mode==="edit"?"เปลี่ยนรูปนี้ในเครื่องที่ติ๊กให้เหมือนกัน · เครื่องที่ยังไม่มีรูปข้อนี้ = ใส่ให้"
    :mode==="copy"?"ใส่รูปทั้งหมดของเครื่องนี้ให้เครื่องที่ติ๊ก · รูปเดิมของเครื่องนั้นยังอยู่ ไม่ทับ · รูปที่มีอยู่แล้วไม่ใส่ซ้ำ"
    :"ใส่รูปนี้ให้เครื่องที่ติ๊กด้วย";
  const head=mode==="copy"?"เครื่องที่ใบเช็คเหมือนกัน":"ใช้กับเครื่องที่ใบเช็คเหมือนกันด้วย";
  box.innerHTML=`<div class="ga-head"><span>${head} (${list.length})</span>
      <button type="button" class="ga-all">เลือกทั้งหมด</button></div>
    <div class="ga-sub">${hint}</div>
    <div class="ga-list">${list.map((m)=>{
      const off=mode==="del"&&!m.sameFile;
      const tag=mode==="add"?"":mode==="copy"?(m.n?`<i class="ga-other">มีอยู่ ${m.n} รูป</i>`:`<i>ยังไม่มีรูป</i>`)
        :m.sameFile?`<i>มีรูปนี้</i>`:m.sameItem?`<i class="ga-other">มีรูปอื่นข้อนี้</i>`:"";
      return `<label class="ga-chip${off?" off":""}"><input type="checkbox" value="${escapeHtml(m.code)}"${off?" disabled":""}>${escapeHtml(m.name)}${tag}</label>`;
    }).join("")}</div>`;
  box.hidden=false;
  box.querySelector(".ga-all").onclick=()=>{
    const cbs=[...box.querySelectorAll("input:not(:disabled)")];
    const on=cbs.some((c)=>!c.checked);
    cbs.forEach((c)=>{ c.checked=on; });
  };
}
const guideAlsoOf=(boxId)=>{ const b=$(boxId); return b&&!b.hidden?[...b.querySelectorAll("input:checked")].map((c)=>c.value):[]; };
/* ลบรูป: ถ้ามีเครื่องที่ใบเหมือนกันและมีรูปนี้อยู่ ถามก่อนว่าจะลบจากเครื่องไหนด้วย
 * คืน [] = ลบเฉพาะเครื่องนี้ · null = ยกเลิก */
function pickGuideAlsoForDelete(guideId){
  return new Promise(async(resolve)=>{
    const wrap=document.createElement("div");
    wrap.className="nice-modal";
    wrap.innerHTML=`<div class="nice-card"><div class="nice-head"><span class="nice-icon">🗑️</span><span class="nice-title">ลบรูปคู่มือ</span></div>
      <div class="nice-msg">${escapeHtml((machineMap[manageGuideMachine]||{}).name||manageGuideMachine)}</div>
      <div id="gDelAlso" class="guide-also" hidden></div>
      <div class="nice-btns"><button class="nice-cancel">ยกเลิก</button><button class="nice-ok">ลบ</button></div></div>`;
    document.body.appendChild(wrap);
    await renderGuideAlso("gDelAlso",guideId,"del");
    const box=$("gDelAlso");
    if(box.hidden||!box.querySelector("input:not(:disabled)")){ wrap.remove(); return resolve([]); }   // ไม่มีเครื่องอื่นให้เลือก ไม่ต้องถาม
    wrap.querySelector(".nice-cancel").onclick=()=>{ wrap.remove(); resolve(null); };
    wrap.querySelector(".nice-ok").onclick=()=>{ const v=guideAlsoOf("gDelAlso"); wrap.remove(); resolve(v); };
  });
}

/* ===== ก๊อปรูปคู่มือ "ทั้งเครื่อง" (20 พ.ย. 2026) =====
 * หน้างาน: "อยากให้ copy รูปทั้งหมดได้มาใส่ใบเช็ค เช่น Aurotek AUO4000 No.39 ไปใส่ 40 แล้วมันต้องใส่ทีละรูปมันช้า"
 * สองทาง ยิง route เดียวกัน (POST …/guides/<ต้นทาง>/copy-to {to:[…]}):
 *   ① เครื่องที่มีรูป → ปุ่ม #guideCopyBtn → ติ๊กเครื่องปลายทาง (รายชื่อ = ใบเหมือนกันทุกข้อ ตัวเดียวกับ "ใช้กับเครื่องที่ใบเหมือนกัน")
 *   ② เครื่องที่ยังไม่มีรูปเลย → ใต้ "ยังไม่มีรูปคู่มือ" มีช่องเลือกเครื่องต้นทาง + "ดึงรูปมา"
 * ⚠ server กรองปลายทางเอง (alsoTargets) · ใช้ไฟล์เดียวกัน เพิ่มอย่างเดียว ไม่ทับ/ไม่ลบรูปเดิม · กดซ้ำไม่ซ้อน */
function guideCopyBtnSync(n){
  const b=$("guideCopyBtn"); if(!b)return;
  b.style.display=n?"":"none";   // ⚠ .mini-btn ตั้ง display ชนะ [hidden]
  b.dataset.n=n||0;
}
async function guideCopyRun(from,to){
  const base=guideType==="pm"?"/api/pm/guides/":"/api/guides/";
  let r;
  try{ r=await api(`${base}${encodeURIComponent(from)}/copy-to`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({to})}); }
  catch(e){ r={error:e.message}; }
  if(r.error){ await niceAlert({icon:"⚠️",title:"ก๊อปรูปไม่สำเร็จ",message:r.error}); return false; }
  const notes=[];
  if(r.had)notes.push(`ข้าม ${r.had} รูป ที่เครื่องปลายทางมีอยู่แล้ว`);
  if(r.dup)notes.push(`เครื่องต้นทางมีรูปซ้ำกันเอง ${r.dup} รูป (ข้อเดียวกัน รูปเดียวกัน) ใส่ให้ครั้งเดียว`);
  await niceAlert({icon:"✅",title:`ก๊อปแล้ว ${r.added} รูป · ${r.machines} เครื่อง`,message:notes.join("\n")});
  if(guideType==="pm")await reloadPmGuides(); else await loadManageGuides(manageGuideMachine);
  return true;
}
async function guideCopyAll(){
  const code=manageGuideMachine; if(!code)return;
  const isPm=guideType==="pm";
  const n=+($("guideCopyBtn")||{dataset:{}}).dataset.n||0;
  const wrap=document.createElement("div");
  wrap.className="nice-modal";
  wrap.innerHTML=`<div class="nice-card"><div class="nice-head"><span class="nice-icon">📋</span><span class="nice-title">ก๊อปรูปคู่มือทั้งหมด${isPm?" (PM)":""}</span></div>
    <div class="nice-msg">${escapeHtml((machineMap[code]||{}).name||code)} · ${n} รูป</div>
    <div id="gCopyAlso" class="guide-also" hidden></div>
    <div class="nice-err" id="gCopyErr"></div>
    <div class="nice-btns"><button class="nice-cancel">ยกเลิก</button><button class="nice-ok">ก๊อปรูป</button></div></div>`;
  document.body.appendChild(wrap);
  await renderGuideAlso("gCopyAlso",null,"copy");
  if($("gCopyAlso").hidden){
    wrap.remove();
    await niceAlert({icon:"ℹ️",title:"ไม่มีเครื่องที่ใบเช็คเหมือนกัน",
      message:"รูปคู่มือผูกกับเลขข้อ จึงก๊อปได้เฉพาะเครื่องในพื้นที่เดียวกันที่ข้อในใบเหมือนกันทุกข้อ\nใบคนละแบบ ข้อเลขเดียวกันไม่ใช่จุดเดียวกัน รูปจะไปติดผิดข้อ"});
    return;
  }
  wrap.querySelector(".nice-cancel").onclick=()=>wrap.remove();
  const ok=wrap.querySelector(".nice-ok");
  ok.onclick=async()=>{
    const to=guideAlsoOf("gCopyAlso");
    if(!to.length){ $("gCopyErr").textContent="ติ๊กเครื่องที่จะใส่รูปก่อน"; return; }
    ok.disabled=true; ok.textContent="กำลังก๊อป…";
    wrap.remove();
    await guideCopyRun(code,to);
  };
}
/* เครื่องที่ยังไม่มีรูป: หาเครื่องใบเหมือนกันที่มีรูป แล้วให้ดึงมาได้ทีเดียว (ทาง ②) */
async function guideEmptyPull(box,code){
  const base=guideType==="pm"?"/api/pm/guides-same-form/":"/api/guides-same-form/";
  let list=[];
  try{ list=await api(base+encodeURIComponent(code)); }catch{ return; }   // ไม่ได้ก็แค่ไม่มีช่องดึงรูป
  if(manageGuideMachine!==code||!Array.isArray(list)||!box.querySelector(".guide-empty"))return;   // เปลี่ยนเครื่องไประหว่างรอ
  const src=list.filter((m)=>m.n>0).sort((a,b)=>b.n-a.n);   // เครื่องที่มีรูปมากสุดขึ้นก่อน
  if(!src.length)return;
  const empty=box.querySelector(".guide-empty");
  empty.insertAdjacentHTML("beforeend",`<div class="guide-pull"><span>ดึงรูปทั้งหมดจากเครื่องที่ใบเช็คเหมือนกัน</span>
    <select class="gpl-sel">${src.map((m)=>`<option value="${escapeHtml(m.code)}">${escapeHtml(m.name)} (${m.n} รูป)</option>`).join("")}</select>
    <button type="button" class="mini-btn gpl-go">📋 ดึงรูปมา</button></div>`);
  const go=empty.querySelector(".gpl-go");
  go.onclick=async()=>{
    go.disabled=true; go.textContent="กำลังก๊อป…";
    const ok=await guideCopyRun(empty.querySelector(".gpl-sel").value,[code]);
    if(!ok){ go.disabled=false; go.textContent="📋 ดึงรูปมา"; }
  };
}

// แก้ไขข้อมูลรูป (ข้อที่ผูก + คำอธิบาย)
function openGuideEdit(g){
  const isPm=(guideType==="pm");
  let opts;
  if(isPm){
    opts=pmItemOptions(manageGuideMachine,g.itemNo);
  }else{
    const defs=CHECKLISTS[manageGuideMachine]||[];
    opts=`<option value="">— ไม่ผูกกับข้อใด —</option>`;
    defs.forEach((d)=>{
      const mainLbl = (d.subs&&d.subs.length) ? `ข้อ ${d.no} ${escapeHtml(d.item||d.name||"")} (หัวข้อหลัก)` : `ข้อ ${d.no} ${escapeHtml(d.item||d.name||"")}`;
      opts+=`<option value="${d.no}" ${String(g.itemNo)===String(d.no)?"selected":""}>${mainLbl}</option>`;
      (d.subs||[]).forEach((s)=>{opts+=`<option value="${s.no}" ${String(g.itemNo)===String(s.no)?"selected":""}>　${escapeHtml(s.no)} ${escapeHtml(s.label||"")}</option>`;});
    });
  }
  $("gEditItem").innerHTML=opts;
  renderGuideAlso("gEditAlso",g.id,"edit");
  $("gEditCaption").value=g.caption||"";
  $("gEditErr").textContent="";
  // รีเซ็ตตัวเลือกรูปใหม่
  let newImageDataUrl=null;
  $("gEditPreview").innerHTML="";
  $("gEditDropText").classList.remove("hidden");
  const drop=$("gEditDrop");
  // สร้าง input file ใหม่ทุกครั้ง กันค้าง
  drop.onclick=()=>{
    const inp=document.createElement("input");
    inp.type="file"; inp.accept="image/*";
    inp.onchange=()=>{
      const f=inp.files&&inp.files[0];
      if(!f)return;
      const reader=new FileReader();
      reader.onload=()=>{
        newImageDataUrl=reader.result;
        $("gEditDropText").classList.add("hidden");
        $("gEditPreview").innerHTML=`<img src="${newImageDataUrl}" style="width:90px;height:90px;object-fit:cover;border-radius:8px"/>`;
      };
      reader.readAsDataURL(f);
    };
    inp.click();
  };
  $("guideEditModal").classList.remove("hidden");
  $("gEditSave").onclick=async()=>{
    // ไม่ใช้รหัสแอดมินแล้ว (16 ต.ค. 2026) — server เช็คว่าเป็นหัวหน้า/Supervisor ของพื้นที่ (guideDeny)
    const body={caption:$("gEditCaption").value,itemNo:$("gEditItem").value,also:guideAlsoOf("gEditAlso")};
    if(newImageDataUrl)body.dataUrl=newImageDataUrl;
    const base=isPm?"/api/pm/guides":"/api/guides";
    const r=await api(`${base}/${manageGuideMachine}/${g.id}`,{method:"PUT",headers:{"Content-Type":"application/json"},
      body:JSON.stringify(body)});
    if(r.error){$("gEditErr").textContent=r.error;return;}
    $("guideEditModal").classList.add("hidden");
    /* บอกให้รู้ถ้ามีเครื่องที่ติ๊กแล้วเปลี่ยนตามไม่ได้ — ข้อนั้นมีหลายรูปคนละไฟล์ ระบบไม่เดาว่าทับตัวไหน */
    if(r.skipped)niceAlert({icon:"⚠️",title:`เปลี่ยนตามได้ ${r.also||0} เครื่อง · ข้าม ${r.skipped} เครื่อง`,
      message:"เครื่องที่ข้าม มีรูปของข้อนี้หลายรูปที่เป็นคนละรูปกัน ระบบไม่เดาว่าจะทับรูปไหน — เปิดเครื่องนั้นแล้วแก้เองทีละรูป"});
    if(isPm)await reloadPmGuides(); else loadManageGuides(manageGuideMachine);
  };
}
let pendingGuideImages=[];
/* ---------- Machine passcode panel (in อื่นๆ) ---------- */
async function loadPasscodePanel(){
  await loadPasscodeStatus();
  const sel=$("passMachineSel"); if(!sel)return;
  showPasscodeFor(sel.value);
  passRndInit();
}

/* ---------- สุ่มรหัสเครื่องใหม่ทั้งพื้นที่ ----------
 * รหัสชุดเดิมตั้งตามชื่อเครื่อง (AOI1234 / HEAT1234) ใครเห็นอันเดียวก็เดาที่เหลือได้หมด
 * ตัวสุ่มให้รหัส 6 ตัวไม่มีตัวที่สับสน (0/O/1/I) — รหัสใหม่โชว์ครั้งเดียวตรงนี้ ต้องจดไปแจกก่อนปิด */
let passRndBound=false;
function passRndInit(){
  if(!$("passRandom"))return;
  const zs=$("passRndZone"), one=currentZone&&currentZone!=="ALL";
  zs.innerHTML=(one?"":`<option value="ALL">ทุกพื้นที่</option>`)
    +(ZONES||[]).filter((z)=>!one||z.code===currentZone).map((z)=>`<option value="${escapeHtml(z.code)}">${escapeHtml(z.name||z.code)}</option>`).join("");
  zs.hidden=!!one;                 // ล็อกพื้นที่นี้ — ไม่ต้องให้เลือก
  if(passRndBound)return;
  passRndBound=true;
  $("passRandom").onclick=passRandomize;
}
async function passRandomize(){
  const zone=$("passRndZone").value||"ALL", msg=$("passRndMsg"), out=$("passRndOut");
  const n=(zone==="ALL"?MACHINES:MACHINES.filter((m)=>m.zone===zone)).filter((m)=>!m.hidden).length;
  const ok=await niceConfirm({icon:"🎲",title:"สุ่มรหัสเครื่องใหม่?",
    message:`รหัสเครื่องของ ${n} เครื่องในพื้นที่ ${zone==="ALL"?"ทุกพื้นที่":String(zoneInfo(zone).name||zone).toUpperCase()} จะถูกเปลี่ยนใหม่ทันที คนที่จำรหัสเดิมไว้จะใช้ไม่ได้อีก · รหัสใหม่จะโชว์ครั้งเดียวตรงนี้ ต้องจดไปแจกช่างก่อนปิดหน้า · QR ที่แปะไว้ยังใช้ได้ตามเดิม`,
    okText:"สุ่มเลย",cancelText:"ยกเลิก",danger:true});
  if(!ok)return;
  const pw=await askAdminPw("🎲 สุ่มรหัสเครื่องใหม่","ใส่รหัสแอดมินเพื่อยืนยัน");
  if(pw===null)return;
  msg.textContent="กำลังสุ่ม…";
  try{
    const r=await api("/api/passcodes/randomize",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({password:pw,zone})});
    if(r.error){ msg.textContent=r.error; return; }
    msg.textContent=`เปลี่ยนแล้ว ${r.machines.length} เครื่อง — จดรหัสใหม่ก่อนปิดหน้านี้`;
    out.innerHTML=`<div class="pmf-sum">รหัสใหม่ (โชว์ครั้งเดียว) — พิมพ์หน้านี้เก็บไว้ได้เลย</div>`
      +r.machines.map((m)=>`<div class="pmf-row">
        <div class="pmf-code">${escapeHtml(m.code)}<span class="pmf-mc">${escapeHtml(m.name)}</span></div>
        <div class="pmf-notes"><span class="pmf-tag pmf-new" style="font-family:var(--mono,monospace);font-size:14px;letter-spacing:2px">${escapeHtml(m.passcode)}</span></div>
      </div>`).join("");
    out.classList.remove("hidden");
    await loadPasscodeStatus();
    showPasscodeFor($("passMachineSel").value);
  }catch(e){ msg.textContent="สุ่มไม่สำเร็จ: "+e.message; }
}
/* ---------- เปลี่ยน "ชื่อที่แสดง" ของเครื่อง (แอดมิน) ----------
 * เปลี่ยนแค่ชื่อบนจอ — รหัสเครื่อง (code) เท่าเดิม QR ที่แปะไว้ ข้อมูลเก่า และการจับคู่ฟอร์ม .xls
 * จึงไม่กระทบเลย (ทุกอย่างอ้าง code ไม่ใช่ชื่อ) ที่ต้องตามแก้มีอย่างเดียวคือ "ป้ายกระดาษ" ที่พิมพ์ไว้
 * ไม่เรียก buildSelectors() ใหม่ เพราะมันล้างค่าที่เลือกไว้ในทุก dropdown — แก้ข้อความ option ตรงๆ พอ */
async function saveMachineName(){
  const code=$("passMachineSel").value, msg=$("mNameMsg");
  if(!code)return;
  const name=($("mNameInput").value||"").trim();
  if(name===((machineMap[code]||{}).name||"")){ msg.style.color="#94a3b8"; msg.textContent="ชื่อเดิมอยู่แล้ว"; return; }
  const pw=await askAdminPw("🏷️ เปลี่ยนชื่อเครื่อง","ใส่รหัสแอดมินเพื่อยืนยัน");
  if(pw===null)return;
  msg.style.color="#94a3b8"; msg.textContent="กำลังบันทึก…";
  try{
    const r=await api(`/api/machines/${encodeURIComponent(code)}/name`,{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({password:pw,name})});
    if(r.error){ msg.style.color="#dc2626"; msg.textContent=r.error; return; }
    if(machineMap[code])machineMap[code].name=r.name;
    const mm=MACHINES.find((m)=>m.code===code); if(mm)mm.name=r.name;
    document.querySelectorAll(`select option[value="${code}"]`).forEach((o)=>{ o.textContent=r.name; });
    // การ์ด QR ด้านล่างพิมพ์ชื่อไว้ตอนกดแสดง — ไม่แก้ด้วยจะค้างชื่อเก่าจนกว่าจะเลือกเครื่องใหม่
    const qb=$("passQrLabel")?.querySelector("b"); if(qb)qb.textContent=r.name;
    $("mNameInput").value=r.name;
    msg.style.color="#16a34a";
    msg.textContent=`เปลี่ยนเป็น "${r.name}" แล้ว · เครื่องอื่นจะเห็นชื่อใหม่หลังรีเฟรชหน้า`;
    await refreshAll();
  }catch(e){ msg.style.color="#dc2626"; msg.textContent="บันทึกไม่สำเร็จ: "+e.message; }
}
function showPasscodeFor(machine){
  const has=passcodeStatus[machine];
  if($("mNameInput")){ $("mNameInput").value=(machineMap[machine]||{}).name||""; $("mNameMsg").textContent=""; }
  $("passCode").value="";
  // ยกเลิกรหัสไม่ได้แล้ว (2 ต.ค. 2026 — ทุกเครื่องต้องมีรหัส + QR) · เครื่องใหม่ได้รหัสสุ่มเองตอนสร้าง
  $("passCode").placeholder = has ? "ตั้งรหัสไว้แล้ว (พิมพ์รหัสใหม่เพื่อเปลี่ยน)" : "ยังไม่มีรหัส — ระบบสุ่มให้เองภายใน 2 นาที หรือพิมพ์ตั้งเอง";
  $("passMsg").textContent = has ? "🔒 เครื่องนี้ตั้งรหัสไว้แล้ว" : "🔓 เครื่องนี้ยังไม่ตั้งรหัส";
  $("passMsg").style.color = has ? "#16a34a" : "#94a3b8";
  if(has){
    // ถ้ามีรหัสในมือ (เพิ่งตั้ง) สร้าง QR เลย ไม่งั้นให้ปุ่มขอแสดง QR
    if(lastSavedCode[machine]) buildPasscodeQR(machine);
    else showRevealQRButton(machine);
  }else{
    $("passQrWrap").classList.add("hidden");
  }
}
function showRevealQRButton(machine){
  $("passQrWrap").classList.remove("hidden");
  $("passQrBox").innerHTML=`<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#94a3b8;font-size:40px">🔒</div>`;
  $("passQrLabel").innerHTML=`<b>${machineMap[machine]?.name||machine}</b>`;
  // แทนที่ปุ่มพิมพ์ด้วยปุ่มแสดง QR ชั่วคราว
  const info=$("passQrLabel").parentNode;
  let btn=document.getElementById("passRevealBtn");
  if(!btn){
    btn=document.createElement("button");
    btn.id="passRevealBtn"; btn.className="mini-btn mini-ok"; btn.type="button";
    btn.style.marginRight="8px";
    $("passQrPrint").parentNode.insertBefore(btn,$("passQrPrint"));
  }
  btn.textContent="🔓 แสดง QR";
  btn.style.display="";
  $("passQrPrint").style.display="none";
  btn.onclick=async()=>{
    const pw=await askAdminPw("🔓 แสดง QR","ใส่รหัสแอดมินเพื่อแสดง QR ของเครื่องนี้");
    if(pw===null)return;
    const r=await api("/api/passcodes/reveal",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({password:pw,machine})});
    if(r.error){ await niceAlert({title:"แสดง QR ไม่สำเร็จ",message:r.error}); return; }
    lastSavedCode[machine]=r.code;
    buildPasscodeQR(machine);
    btn.style.display="none";
    $("passQrPrint").style.display="";
  };
}
let LAN_BASE=null;
async function getLanBase(){
  if(LAN_BASE)return LAN_BASE;
  try{ const info=await api("/api/server-info"); LAN_BASE=(info.urls&&info.urls[0])||location.origin; }
  catch{ LAN_BASE=location.origin; }
  return LAN_BASE;
}
async function buildPasscodeQR(machine){
  const code=lastSavedCode[machine];
  if(!code){ showRevealQRButton(machine); return; }
  /* ลิงก์ใน QR ต้องเป็น "โทเคน" ของเครื่อง ไม่ใช่รหัสเครื่องตัวจริง
   * (ส่องด้วยกล้องมือถือแล้วลิงก์เด้งขึ้นมาให้เห็นเต็ม ๆ — ดู qrTokenOf ใน server.js) */
  const r=await api("/api/qr-links?machine="+encodeURIComponent(machine));
  const one=(r.machines||[])[0];
  if(!one){ $("passQrLabel").textContent=r.error||"สร้าง QR ไม่ได้"; return; }
  const url=one.url;
  $("passQrWrap").classList.remove("hidden");
  $("passQrBox").innerHTML="";
  new QRCode($("passQrBox"),{text:url,width:200,height:200,correctLevel:QRCode.CorrectLevel.M});
  $("passQrLabel").innerHTML=`<b>${machineMap[machine]?.name||machine}</b><br><span style="color:#94a3b8;font-size:12px;word-break:break-all">${escapeHtml(url)}</span>`;
  const rb=document.getElementById("passRevealBtn"); if(rb)rb.style.display="none";
  $("passQrPrint").style.display="";
}
let lastSavedCode={}; // เก็บรหัสที่แอดมินเพิ่งตั้ง (เพื่อสร้าง QR)
async function savePasscode(){
  const machine=$("passMachineSel").value;
  const code=$("passCode").value.trim();
  const pw=$("passAdminPw").value;
  const msg=$("passMsg");
  if(!pw){msg.style.color="#dc2626";msg.textContent="ใส่รหัสแอดมิน";return;}
  const r=await api("/api/passcodes",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({password:pw,machine,code})});
  if(r.error){msg.style.color="#dc2626";msg.textContent=r.error;return;}
  await loadPasscodeStatus();
  if(code){
    lastSavedCode[machine]=code;
    msg.style.color="#16a34a";msg.textContent="✓ ตั้งรหัสแล้ว — QR ด้านล่างพร้อมพิมพ์ไปติดเครื่อง";
    buildPasscodeQR(machine);
  }else{
    delete lastSavedCode[machine];
    msg.style.color="#16a34a";msg.textContent="✓ ยกเลิกรหัสแล้ว (เครื่องนี้ไม่ต้องใช้รหัส)";
    $("passQrWrap").classList.add("hidden");
  }
  $("passAdminPw").value=admPwGet();
}
function printPasscodeQR(){
  const box=$("passQrBox").innerHTML;
  const label=$("passQrLabel").textContent;
  const w=window.open("","_blank");
  w.document.write(`<html><head><title>QR รหัสเครื่อง</title></head><body style="text-align:center;font-family:sans-serif;padding:40px">
    <h2>${label}</h2><div style="display:inline-block">${box}</div>
    <p style="color:#555;margin-top:16px">สแกนเพื่อเข้าหน้าเช็คเครื่อง (ใส่รหัสอัตโนมัติ)</p>
    </body></html>`);
  w.document.close(); setTimeout(()=>w.print(),300);
}

/* ย้ายไปหน้าตั้งค่าระบบแล้ว — ดู public/settings.js (เปิดที่ /settings) */
function guideAdminUpload(){
  // open the upload popup
  $("guideCaption").value="";
  $("guideErr").textContent="";
  $("guidePreviewWrap").innerHTML="";
  $("guideDropText").classList.remove("hidden");
  pendingGuideImages=[];
  const isPm=(guideType==="pm");
  $("guideModalMachine").textContent=(machineMap[manageGuideMachine]?.name||manageGuideMachine)+(isPm?" (PM)":"");
  let opts;
  if(isPm){
    opts=pmItemOptions(manageGuideMachine,"");
  }else{
    const defs=CHECKLISTS[manageGuideMachine]||[];
    opts=`<option value="">— ไม่ผูกกับข้อใด —</option>`;
    defs.forEach((d)=>{
      if(d.subs&&d.subs.length){
        // หัวข้อหลัก (เลือกได้ เพื่อผูกรูปรวมของทั้งข้อ เช่น รูป Sensor ทุกจุด)
        opts+=`<option value="${escapeHtml(String(d.no))}">ข้อ ${d.no} : ${escapeHtml(d.item)} (หัวข้อหลัก)</option>`;
        d.subs.forEach((s)=>{opts+=`<option value="${escapeHtml(s.no)}">　${escapeHtml(s.no)} : ${escapeHtml(s.label)}</option>`;});
      }else{
        opts+=`<option value="${escapeHtml(String(d.no))}">ข้อ ${d.no} : ${escapeHtml(d.item)}</option>`;
      }
    });
  }
  $("guideItemSelect").innerHTML=opts;
  renderGuideAlso("guideAlso",null,"add");
  $("guideModal").classList.remove("hidden");
}
function bindGuideModal(){
  $("guideModalClose").onclick=$("guideModalCancel").onclick=()=>$("guideModal").classList.add("hidden");
  $("guideDrop").onclick=(e)=>{if(e.target.closest(".gp-item"))return;$("guideFileInput").value="";$("guideFileInput").click();};
  $("guideFileInput").onchange=handleGuideFile;
  $("guideModalSave").onclick=submitGuide;
}
async function handleGuideFile(e){
  const files=[...e.target.files].filter((f)=>f.type.startsWith("image/"));
  if(!files.length){$("guideErr").textContent="กรุณาเลือกไฟล์รูปภาพ";return;}
  $("guideErr").textContent="กำลังเตรียมรูป...";
  for(const file of files){
    const dataUrl=await new Promise((res)=>{const r=new FileReader();r.onload=()=>res(r.result);r.readAsDataURL(file);});
    const small=await downscaleImage(dataUrl,1280);
    pendingGuideImages.push(small);
  }
  renderGuidePreviews();
  $("guideErr").textContent="";
  $("guideDropText").classList.add("hidden");
}
function renderGuidePreviews(){
  const wrap=$("guidePreviewWrap");
  if(!pendingGuideImages.length){wrap.innerHTML="";$("guideDropText").classList.remove("hidden");return;}
  wrap.innerHTML=pendingGuideImages.map((src,i)=>`
    <div class="gp-item"><img src="${src}" /><button type="button" class="gp-del" data-i="${i}">✕</button></div>`).join("");
  wrap.querySelectorAll(".gp-del").forEach((b)=>{
    b.onclick=()=>{pendingGuideImages.splice(+b.dataset.i,1);renderGuidePreviews();};
  });
}
async function submitGuide(){
  if(!pendingGuideImages.length){$("guideErr").textContent="กรุณาเลือกรูปภาพ";return;}
  const itemNo=$("guideItemSelect").value;
  const caption=$("guideCaption").value.trim();
  $("guideModalSave").disabled=true;
  const total=pendingGuideImages.length;
  let err="";
  const isPm=(guideType==="pm");
  const base=isPm?"/api/pm/guides/":"/api/guides/";
  for(let i=0;i<total;i++){
    $("guideModalSave").textContent=`กำลังอัปโหลด ${i+1}/${total}...`;
    const r=await api(base+manageGuideMachine,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({dataUrl:pendingGuideImages[i],caption,itemNo,also:guideAlsoOf("guideAlso")})});
    if(r.error){err=r.error;break;}
  }
  $("guideModalSave").disabled=false;
  $("guideModalSave").textContent="อัปโหลด";
  if(err){$("guideErr").textContent=err;return;}
  $("guideModal").classList.add("hidden");
  if(isPm)await reloadPmGuides(); else await loadManageGuides(manageGuideMachine);
}
function downscaleImage(dataUrl, maxW){
  return new Promise((resolve)=>{
    const img=new Image();
    img.onload=()=>{
      let{width,height}=img;
      if(width<=maxW){resolve(dataUrl);return;}
      const scale=maxW/width;
      const canvas=document.createElement("canvas");
      canvas.width=maxW; canvas.height=Math.round(height*scale);
      canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
      resolve(canvas.toDataURL("image/jpeg",0.85));
    };
    img.onerror=()=>resolve(dataUrl);
    img.src=dataUrl;
  });
}
/* openLightbox / openGallery / showGalleryAt / initGallery ย้ายไป public/shots.js แล้ว
 * (3 ก.ย. 2026) — shots.js เป็นคนวาดจุด 📷 และดักคลิกอยู่แล้ว ตัวเปิดรูปควรอยู่ที่เดียวกัน
 * หน้า Fixture ที่ไม่ได้โหลด app.js เคยกดจุด 📷 แล้วเงียบสนิทเพราะเหตุนี้
 * index.html โหลด shots.js ก่อน app.js อยู่แล้ว เรียกใช้ได้เหมือนเดิมทุกที่ */

/* ---------- QR ---------- */
async function renderQR(){
  let info;
  try{ info=await api("/api/server-info"); }catch{ info={urls:[]}; }
  const urls=info.urls||[];
  const primary = urls[0] || (location.origin);
  $("qrBox").innerHTML="";
  try{
    new QRCode($("qrBox"),{text:primary,width:240,height:240,correctLevel:QRCode.CorrectLevel.M});
  }catch{ $("qrBox").textContent="(สร้าง QR ไม่ได้)"; }
  $("qrUrl").textContent=primary;
  if(urls.length>1){
    $("qrOther").innerHTML="ลิงก์อื่นๆ (ถ้าอันบนเข้าไม่ได้):<br>"+urls.slice(1).map((u)=>`<span class="qr-alt">${escapeHtml(u)}</span>`).join("");
  }else $("qrOther").innerHTML="";
  loadQrDl();
}
/* โหลดป้าย QR หน้าเครื่อง — หัวหน้าขึ้นไป (16 พ.ย. 2026) · หน้างาน: "ให้แค่โหลดเอาไปแปะ สุ่มรหัสหรือตั้งรหัสไม่ต้อง"
 * ไฟล์มาจาก ALL_QR/machine/ ที่ระบบวาดเอง (qrSync) — server กันพื้นที่ด้วย canApproveZone() · กล่องซ่อนด้วย body.role-noapprove
 * ⚠ ห้ามใส่ปุ่มสุ่ม/ออกรหัสใหม่ในกล่องนี้ — ของพวกนั้นยังเป็นของผู้ดูแลระบบ (/qr-print · อื่นๆ → รหัสเครื่อง) */
async function loadQrDl(){
  const sel=$("qrDlMc"); if(!sel||!canApproveRole())return;
  let r; try{ r=await api("/api/qr-files?zone="+encodeURIComponent(currentZone||"ALL")); }catch(e){ $("qrDlMsg").textContent=e.message; return; }
  const ms=(r&&r.machines)||[];
  sel.innerHTML=ms.length?ms.map((m)=>`<option value="${escapeHtml(m.code)}"${m.ready?"":" disabled"}>${escapeHtml(m.name)} (${escapeHtml(m.code)})${m.ready?"":" — ยังไม่มีรูป"}</option>`).join("")
                         :`<option value="">ไม่มีเครื่องในพื้นที่ที่บัญชีนี้ดูแล</option>`;
  $("qrDlZip").disabled=$("qrDlOne").disabled=!ms.length;
  $("qrDlMsg").textContent="";
}
function canApproveRole(){ return currentRole==="leader"||currentRole==="admin"; }
async function qrDlGet(url,btn,fallbackName){
  const old=btn.textContent; btn.disabled=true; btn.textContent="กำลังโหลด…"; $("qrDlMsg").textContent="";
  try{
    const r=await fetch(url,{headers:{"x-auth-token":authToken||""}});
    if(!r.ok){ let m=""; try{ m=(await r.json()).error; }catch{} throw new Error(m||("HTTP "+r.status)); }
    // ชื่อไทย = filename*=UTF-8''… · ชื่ออังกฤษล้วน express ส่งแค่ filename="…"
    const cd=r.headers.get("content-disposition")||"", m=/filename\*=UTF-8''([^;]+)/i.exec(cd), m2=/filename="([^"]+)"/i.exec(cd);
    const a=document.createElement("a");
    a.href=URL.createObjectURL(await r.blob());
    a.download=m?decodeURIComponent(m[1]):m2?m2[1]:fallbackName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  }catch(e){ $("qrDlMsg").textContent="โหลดไม่สำเร็จ: "+e.message; }
  finally{ btn.disabled=false; btn.textContent=old; }
}
function qrDlZip(){ qrDlGet("/api/qr-files/zip?zone="+encodeURIComponent(currentZone||"ALL"),$("qrDlZip"),"QR.zip"); }
function qrDlOne(){
  const code=$("qrDlMc").value; if(!code)return;
  qrDlGet("/api/qr-files/png?code="+encodeURIComponent(code),$("qrDlOne"),code+".png");
}

/* ---------- Theme (สว่าง/มืด) ---------- */
function applyTheme(dark){
  document.body.classList.toggle("dark",!!dark);
  const b=document.getElementById("themeToggle");
  if(b){ b.textContent=dark?"☀️":"🌙"; b.title=dark?"สลับเป็นธีมสว่าง":"สลับเป็นธีมมืด"; }
  try{ localStorage.setItem("dcm_theme",dark?"dark":"light"); }catch{}
}
function initTheme(){
  let dark=false;
  try{
    const saved=localStorage.getItem("dcm_theme");
    if(saved)dark=(saved==="dark");
    else dark=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;
  }catch{}
  applyTheme(dark);
  const b=document.getElementById("themeToggle");
  if(b)b.onclick=()=>applyTheme(!document.body.classList.contains("dark"));
}
initTheme();

initLogin();
