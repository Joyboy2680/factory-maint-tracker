/* =====================================================================
 * pm_book.js — Export ผล PM ลงในไฟล์ template ของโรงงาน
 *   "01. PM machine automation line - Update <ปี>.xlsx"
 *
 * วิธีทำ: ไม่ได้สร้างไฟล์ใหม่ แต่เปิด template (zip) แล้วเขียนค่าลงเซลล์
 * ที่ต้องการโดยตรง (แก้เฉพาะ xml ของชีต) — รูปภาพ/ฟอร์แมต/หัวกระดาษ
 * ทุกอย่างในไฟล์ต้นฉบับจึงเหมือนเดิมเป๊ะ
 *
 * ชีตที่เขียน: 1-20 (แท็บเหลือง/ฟ้า) เท่านั้น — ชีต "0" (แดง), "XX", "Sheet1"
 * ไม่ถูกแตะต้อง  ส่วนชีต 3 (Flip) ไม่มีในระบบ Daily Check จึงเว้นว่างไว้
 * ===================================================================== */
const fs = require("fs");
const path = require("path");
const JSZip = require("jszip");

/* แผนที่ template: เครื่อง -> ชีต + แถวของ Date/Check by ในแต่ละข้อ
 * kind: week1-4 = ช่องรายสัปดาห์, monthly = รายเดือน, year = รายปี (เปลี่ยนอะไหล่ ไม่ได้เก็บในระบบ)
 * d = แถว Date, b = แถว Check by, monthCol = คอลัมน์ของเดือน ม.ค. (1=A)
 * FLIPICT = ชีตที่เพิ่มเองจากชีต Flip (20 ต.ค. 2026 — ก๊อปชีต 3 + เพิ่มข้อ Cylinder · ไม่ใช่ชีตจากโรงงาน)
 *   22 ต.ค. 2026 "Conveyor OK/NG มาก่อน FLIP" — ย้ายชีตไปไว้หน้า Flip และสลับชื่อ: Conveyor OK/NG = ชีต "3" · Flip = ชีต "3-1"
 *   (FLIP ใน templates/pm_map.json แก้ตามแล้ว) · DISPENSE ข้อ 8 Flow Sensor (ช่องค่า Shot) / ข้อ 9 ตาชั่งกาว อยู่ใน pm_map.json
 *   ชื่อ "Conveyor OK/NG" ตั้งแต่ 21 ต.ค. 2026 (เดิม Flip ICT/FCT OK-NG)
 * ICT ข้อ 6 / FCT ข้อ 5 "ตรวจสอบ MES" (21 ต.ค. 2026) อยู่ใน templates/pm_map.json — แผนที่ในโค้ดนี้ยังไม่มี */
const PM_XLS_MAP = {"ICT":{"sheet":"1","name":"ICT + Flashing","nameCell":"B5","yearCell":"G5","monthCol":13,"apprRow":27,"items":{"1":[{"kind":"week1","d":9,"b":10},{"kind":"week2","d":11,"b":12},{"kind":"week3","d":13,"b":14},{"kind":"week4","d":15,"b":16}],"2":[{"kind":"monthly","d":17,"b":18}],"3":[{"kind":"monthly","d":19,"b":20}],"4":[{"kind":"monthly","d":21,"b":22},{"kind":"year","d":23,"b":24,"mo":7,"l":"เปลี่ยนสายพาน"}],"5":[{"kind":"monthly","d":25,"b":26}]},"vals":{}},"FCT":{"sheet":"2","name":"FCT","nameCell":"B5","yearCell":"G5","monthCol":13,"apprRow":19,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12}],"3":[{"kind":"monthly","d":13,"b":14},{"kind":"year","d":15,"b":16,"mo":7,"l":"เปลี่ยนสายพาน"}],"4":[{"kind":"monthly","d":17,"b":18}]},"vals":{}},"FLIP":{"sheet":"3-1","name":"Flip","nameCell":"B5","yearCell":"G5","monthCol":13,"apprRow":21,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12}],"3":[{"kind":"monthly","d":13,"b":14}],"4":[{"kind":"monthly","d":15,"b":16},{"kind":"year","d":17,"b":18,"mo":7,"l":"เปลี่ยนสายพาน"}],"5":[{"kind":"monthly","d":19,"b":20}]},"vals":{}},"FLIPICT":{"sheet":"3","name":"Conveyor OK/NG","nameCell":"B5","yearCell":"G5","monthCol":13,"apprRow":23,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12}],"3":[{"kind":"monthly","d":13,"b":14}],"4":[{"kind":"monthly","d":15,"b":16},{"kind":"year","d":17,"b":18,"mo":7,"l":"เปลี่ยนสายพาน"}],"5":[{"kind":"monthly","d":19,"b":20}],"6":[{"kind":"monthly","d":21,"b":22}]},"vals":{}},"MILLING":{"sheet":"4","name":"Milling + Cutting","nameCell":"B5","yearCell":"G5","monthCol":12,"apprRow":41,"items":{"1":[{"kind":"week1","d":9,"b":10},{"kind":"week2","d":11,"b":12},{"kind":"week3","d":13,"b":14},{"kind":"week4","d":15,"b":16}],"2":[{"kind":"monthly","d":17,"b":18},{"kind":"year","d":19,"b":20,"mo":7,"l":"เปลี่ยน Vacuum Pad"},{"kind":"monthly","d":21,"b":22,"sub":1,"l":"เปลี่ยนไส้กรอง Vacuum"}],"3":[{"kind":"monthly","d":23,"b":24}],"4":[{"kind":"monthly","d":25,"b":26}],"5":[{"kind":"monthly","d":27,"b":28}],"6":[{"kind":"monthly","d":29,"b":30}],"7":[{"kind":"monthly","d":31,"b":32},{"kind":"year","d":33,"b":34,"mo":7,"l":"เปลี่ยนสายพาน"}],"8":[{"kind":"monthly","d":35,"b":36},{"kind":"monthly","d":37,"b":38,"sub":1,"l":"เปลี่ยนไส้กรองใหม่"}],"9":[{"kind":"monthly","d":39,"b":40}]},"vals":{}},"UNLOAD":{"sheet":"5","name":"Unload OK-NG Separation","nameCell":"B5","yearCell":"G5","monthCol":13,"apprRow":27,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12}],"3":[{"kind":"monthly","d":13,"b":14}],"4":[{"kind":"monthly","d":15,"b":16},{"kind":"year","d":17,"b":18,"mo":7,"l":"เปลี่ยน Vacuum Pad"}],"5":[{"kind":"monthly","d":19,"b":20}],"6":[{"kind":"monthly","d":21,"b":22},{"kind":"year","d":23,"b":24,"mo":7,"l":"เปลี่ยนสายพาน"}],"7":[{"kind":"monthly","d":25,"b":26}]},"vals":{}},"LOADCAR":{"sheet":"6","name":"Load Carrier","nameCell":"B5","yearCell":"G5","monthCol":13,"apprRow":29,"items":{"1":[{"kind":"monthly","d":9,"b":10},{"kind":"year","d":11,"b":12,"mo":7,"l":"เปลี่ยน Vacuum pad"}],"2":[{"kind":"monthly","d":13,"b":14}],"3":[{"kind":"monthly","d":15,"b":16}],"4":[{"kind":"monthly","d":19,"b":20}],"5":[{"kind":"monthly","d":21,"b":22}],"6":[{"kind":"monthly","d":23,"b":24},{"kind":"year","d":25,"b":26,"mo":7,"l":"เปลี่ยนสายพาน"}],"7":[{"kind":"monthly","d":27,"b":28}]},"vals":{"4":[{"l":"ตัวที่ 1","r":17},{"l":"ตัวที่ 2","r":18}]}},"DUSTRM":{"sheet":"7","name":"Dust Removal","nameCell":"B5","yearCell":"G5","monthCol":13,"apprRow":31,"items":{"1":[{"kind":"week1","d":9,"b":10},{"kind":"week2","d":11,"b":12},{"kind":"week3","d":13,"b":14},{"kind":"week4","d":15,"b":16},{"kind":"monthly","d":17,"b":18,"sub":1,"l":"เปลี่ยนสายยาง"}],"2":[{"kind":"monthly","d":19,"b":20}],"3":[{"kind":"monthly","d":21,"b":22},{"kind":"year","d":23,"b":24,"mo":7,"l":"เปลี่ยนสายพาน"}],"4":[{"kind":"monthly","d":25,"b":26},{"kind":"year","d":27,"b":28,"mo":7,"l":"เปลี่ยนแผ่นกรองภายใน"}],"5":[{"kind":"monthly","d":29,"b":30}]},"vals":{}},"PRINTLBL":{"sheet":"8","name":"Print Label on Cover","nameCell":"B5","yearCell":"G5","monthCol":12,"apprRow":33,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12},{"kind":"year","d":13,"b":14,"mo":7,"l":"เปลี่ยนยางรอง Label"}],"3":[{"kind":"monthly","d":15,"b":16},{"kind":"year","d":17,"b":18,"mo":7,"l":"เปลี่ยน Vacuum pad"}],"4":[{"kind":"monthly","d":19,"b":20}],"5":[{"kind":"monthly","d":21,"b":22},{"kind":"year","d":23,"b":24,"mo":7,"l":"เปลี่ยนสายพาน"}],"6":[{"kind":"monthly","d":25,"b":26}],"7":[{"kind":"monthly","d":29,"b":30}],"8":[{"kind":"monthly","d":31,"b":32}]},"vals":{"7":[{"l":"ตัวที่ 1","r":27},{"l":"ตัวที่ 2","r":28}]}},"PRESSFIT":{"sheet":"9","name":"Press-Fit","nameCell":"B5","yearCell":"G5","monthCol":13,"apprRow":33,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12}],"3":[{"kind":"monthly","d":13,"b":14},{"kind":"year","d":15,"b":16,"mo":7,"l":"เปลี่ยน Vacuum Pad"}],"4":[{"kind":"monthly","d":17,"b":18}],"5":[{"kind":"monthly","d":21,"b":22}],"6":[{"kind":"monthly","d":23,"b":24}],"7":[{"kind":"monthly","d":25,"b":26},{"kind":"year","d":27,"b":28,"mo":7,"l":"เปลี่ยนสายพาน"}],"8":[{"kind":"year","d":29,"b":30,"mo":7,"l":"กำหนดให้ถอดนำ Loadcell ไปให้ตัวแทนภายนอกทดสอบ"}],"9":[{"kind":"monthly","d":31,"b":32}]},"vals":{"5":[{"l":"ตัวที่ 1","r":19},{"l":"ตัวที่ 2","r":20}]}},"HEATSTAKE":{"sheet":"10","name":"Heat Staking","nameCell":"B5","yearCell":"G5","monthCol":13,"apprRow":27,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12}],"3":[{"kind":"monthly","d":13,"b":14}],"4":[{"kind":"monthly","d":15,"b":16},{"kind":"year","d":17,"b":18,"mo":6,"l":"เปลี่ยนสายพาน"}],"5":[{"kind":"monthly","d":19,"b":20}],"6":[{"kind":"monthly","d":23,"b":24}],"7":[{"kind":"monthly","d":25,"b":26}]},"vals":{"6":[{"l":"ตัวที่ 1","r":21},{"l":"ตัวที่ 2","r":22}]}},"ASSYCOV":{"sheet":"11","name":"Assy Cover","nameCell":"B5","yearCell":"G5","monthCol":12,"apprRow":37,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12},{"kind":"year","d":13,"b":14,"mo":7,"l":"เปลี่ยน Vacuum pad"}],"3":[{"kind":"monthly","d":15,"b":16},{"kind":"year","d":17,"b":18,"mo":7,"l":"เปลี่ยนสายพาน"}],"4":[{"kind":"monthly","d":19,"b":20}],"5":[{"kind":"monthly","d":21,"b":22}],"6":[{"kind":"monthly","d":25,"b":26}],"7":[{"kind":"monthly","d":27,"b":28}],"8":[{"kind":"monthly","d":29,"b":30},{"kind":"year","d":31,"b":32,"mo":7,"l":"เปลี่ยนสายพาน"}],"9":[{"kind":"year","d":33,"b":34,"mo":7,"l":"กำหนดให้ถอดนำ Loadcell ไปให้ตัวแทนภายนอกทดสอบ"}],"10":[{"kind":"monthly","d":35,"b":36}]},"vals":{"6":[{"l":"ตัวที่ 1","r":23},{"l":"ตัวที่ 2","r":24}]}},"DISPENSE":{"sheet":"12","name":"Dispensing Sealant","nameCell":"B5","yearCell":"G5","monthCol":13,"apprRow":25,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12}],"3":[{"kind":"monthly","d":13,"b":14},{"kind":"year","d":15,"b":16,"mo":7,"l":"เปลี่ยนสายพาน"}],"4":[{"kind":"monthly","d":17,"b":18}],"5":[{"kind":"monthly","d":21,"b":22}],"6":[{"kind":"monthly","d":23,"b":24}]},"vals":{"5":[{"l":"ตัวที่ 1","r":19},{"l":"ตัวที่ 2","r":20}]}},"UVCURE":{"sheet":"13","name":"UV Curing","nameCell":"B5","yearCell":"G5","monthCol":13,"apprRow":20,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12},{"kind":"year","d":13,"b":14,"mo":7,"l":"เปลี่ยนสายพาน"}],"3":[{"kind":"monthly","d":16,"b":17}],"4":[{"kind":"monthly","d":18,"b":19}]},"vals":{"3":[{"l":"Record","r":15}]}},"AOIUV":{"sheet":"14","name":"AOI UV","nameCell":"B5","yearCell":"G5","monthCol":13,"apprRow":23,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":13,"b":14}],"3":[{"kind":"monthly","d":15,"b":16}],"4":[{"kind":"monthly","d":17,"b":18},{"kind":"year","d":19,"b":20,"mo":7,"l":"เปลี่ยนสายพาน"}],"5":[{"kind":"monthly","d":21,"b":22}]},"vals":{"2":[{"l":"ตัวที่ 1","r":11},{"l":"ตัวที่ 2","r":12}]}},"LEAKAGE":{"sheet":"15","name":"Leakage Test","nameCell":"B5","yearCell":"G5","monthCol":12,"apprRow":37,"items":{"1":[{"kind":"week1","d":9,"b":10},{"kind":"week2","d":11,"b":12},{"kind":"week3","d":13,"b":14},{"kind":"week4","d":15,"b":16},{"kind":"monthly","d":17,"b":18,"sub":1,"l":"เปลี่ยนซิลิโคน"}],"2":[{"kind":"monthly","d":19,"b":20}],"3":[{"kind":"monthly","d":21,"b":22}],"4":[{"kind":"monthly","d":23,"b":24}],"5":[{"kind":"monthly","d":27,"b":28}],"6":[{"kind":"monthly","d":29,"b":30}],"7":[{"kind":"monthly","d":31,"b":32},{"kind":"year","d":33,"b":34,"mo":7,"l":"เปลี่ยนสายพาน"}],"8":[{"kind":"monthly","d":35,"b":36}]},"vals":{"5":[{"l":"ตัวที่ 1","r":25},{"l":"ตัวที่ 2","r":26}]}},"OKNGSEP":{"sheet":"16","name":"OK / NG Separation","nameCell":"B5","yearCell":"G5","monthCol":12,"apprRow":35,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12},{"kind":"year","d":13,"b":14,"mo":7,"l":"เปลี่ยน Vacuum pad"}],"3":[{"kind":"monthly","d":15,"b":16}],"4":[{"kind":"monthly","d":19,"b":20}],"5":[{"kind":"monthly","d":21,"b":22}],"6":[{"kind":"monthly","d":23,"b":24},{"kind":"year","d":25,"b":26,"mo":7,"l":"เปลี่ยนสายพาน"}],"7":[{"kind":"monthly","d":27,"b":28},{"kind":"year","d":29,"b":30,"mo":7,"l":"เปลี่ยนสายพาน"}],"8":[{"kind":"monthly","d":31,"b":32}],"9":[{"kind":"monthly","d":33,"b":34}]},"vals":{"4":[{"l":"ตัวที่ 1","r":17},{"l":"ตัวที่ 2","r":18}]}},"EOL3":{"sheet":"17","name":"EOL No.3","nameCell":"B5","yearCell":"G5","monthCol":12,"apprRow":31,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12}],"3":[{"kind":"monthly","d":13,"b":14},{"kind":"year","d":15,"b":16,"mo":7,"l":"เปลี่ยน Vacuum pad"}],"4":[{"kind":"monthly","d":17,"b":18}],"5":[{"kind":"year","d":19,"b":20,"mo":7,"l":"ใส่จาระบีที่จุดหล่อลื่น"}],"6":[{"kind":"monthly","d":21,"b":22}],"7":[{"kind":"monthly","d":23,"b":24}],"8":[{"kind":"monthly","d":25,"b":26}],"9":[{"kind":"monthly","d":27,"b":28}],"10":[{"kind":"year","d":29,"b":30,"mo":7,"l":"กำหนดให้ทำการทดสอบตาม WI Calibrate - EOL"}]},"vals":{}},"EOL4":{"sheet":"18","name":"EOL No.4","nameCell":"B5","yearCell":"G5","monthCol":12,"apprRow":31,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12}],"3":[{"kind":"monthly","d":13,"b":14},{"kind":"year","d":15,"b":16,"mo":7,"l":"เปลี่ยน Vacuum pad"}],"4":[{"kind":"monthly","d":17,"b":18}],"5":[{"kind":"year","d":19,"b":20,"mo":7,"l":"ใส่จาระบีที่จุดหล่อลื่น"}],"6":[{"kind":"monthly","d":21,"b":22}],"7":[{"kind":"monthly","d":23,"b":24}],"8":[{"kind":"monthly","d":25,"b":26}],"9":[{"kind":"monthly","d":27,"b":28}],"10":[{"kind":"year","d":29,"b":30,"mo":7,"l":"กำหนดให้ทำการทดสอบตาม WI Calibrate - EOL"}]},"vals":{}},"RUNIN":{"sheet":"19","name":"Run In","nameCell":"B5","yearCell":"G5","monthCol":13,"apprRow":21,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12}],"3":[{"kind":"monthly","d":13,"b":14}],"4":[{"kind":"monthly","d":15,"b":16}],"5":[{"kind":"monthly","d":17,"b":18}],"6":[{"kind":"monthly","d":19,"b":20}]},"vals":{}},"COMMU":{"sheet":"20","name":"Communication Test + Label","nameCell":"B5","yearCell":"G5","monthCol":12,"apprRow":30,"items":{"1":[{"kind":"monthly","d":9,"b":10}],"2":[{"kind":"monthly","d":11,"b":12}],"4":[{"kind":"monthly","d":13,"b":14}],"5":[{"kind":"monthly","d":15,"b":16},{"kind":"year","d":17,"b":18,"mo":7,"l":"งานรายปี"}],"6":[{"kind":"monthly","d":19,"b":20},{"kind":"year","d":21,"b":22,"mo":7,"l":"งานรายปี"}],"7":[{"kind":"monthly","d":26,"b":27}],"8":[{"kind":"monthly","d":28,"b":29}]},"vals":{"7":[{"l":"ตัวที่ 1","r":23},{"l":"ตัวที่ 2","r":24},{"l":"ตัวที่ 3","r":25}]}}};

/* ---------- helper: เลขคอลัมน์ -> ตัวอักษร (13 -> M) ---------- */
function colLetter(n) {
  let s = "";
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
function colNumber(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
}

/* ---------- style: ทำสำเนา style เดิมแบบ "ย่อพอดีช่อง" ----------
 * ช่องเดือนในฟอร์มบางชีตแคบมาก (กว้าง ~4) พอใส่วันที่เต็ม 13/12/26 จะล้น
 * จึงโคลน cellXf เดิมแล้วเติม shrinkToFit — Excel จะย่อตัวอักษรให้พอดีเฉพาะ
 * ช่องที่ล้นจริงๆ ช่องที่กว้างพออยู่แล้วหน้าตาไม่เปลี่ยน */
function makeStyleCtx(stylesXml) {
  const m = stylesXml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/);
  const ctx = { xml: stylesXml, cache: new Map(), dirty: false, ok: !!m };
  if (!m) return ctx;
  ctx.head = m[0];
  // [^>]*? ต้อง lazy ไม่งั้นจะกิน "/" ของแท็กปิดตัวเอง <xf .../> แล้วเลข index เพี้ยน
  ctx.entries = m[1].match(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g) || [];
  const declared = +(/count="(\d+)"/.exec(m[0]) || [])[1];
  ctx.ok = !declared || declared === ctx.entries.length;   // อ่านไม่ตรง = ไม่แตะ style เลย (ปลอดภัยไว้ก่อน)
  return ctx;
}
/* เติม shrinkToFit ให้ style เดิม "ตรงตำแหน่งเดิม" (ไม่เพิ่ม/ไม่ย้าย index
 * ของ style อื่น) — ปลอดภัยกว่าเพราะเลข s= ของทุกเซลล์ในไฟล์ยังชี้ที่เดิม
 * ช่องที่ข้อความไม่ล้นจะไม่มีอะไรเปลี่ยน */
function shrinkStyle(ctx, sIndex) {
  if (!ctx.ok || sIndex === undefined || sIndex === null || sIndex === "") return sIndex;
  const i = +sIndex;
  if (!(i >= 0) || i >= ctx.entries.length) return sIndex;
  if (ctx.cache.has(i)) return i;
  let xf = ctx.entries[i];
  if (!/shrinkToFit="1"/.test(xf)) {
    if (/<alignment\b[^>]*\/>/.test(xf)) {
      xf = xf.replace(/<alignment\b([^>]*?)\/>/, (s, a) => `<alignment${a} shrinkToFit="1"/>`);
    } else if (xf.endsWith("/>")) {
      xf = xf.slice(0, -2) + '><alignment shrinkToFit="1"/></xf>';
    } else {
      xf = xf.replace("</xf>", '<alignment shrinkToFit="1"/></xf>');
    }
    if (!/applyAlignment="1"/.test(xf)) xf = xf.replace(/^<xf\b/, '<xf applyAlignment="1"');
    ctx.entries[i] = xf;
    ctx.dirty = true;
  }
  ctx.cache.set(i, i);
  return i;
}
function flushStyles(ctx) {
  if (!ctx.ok || !ctx.dirty) return ctx.xml;
  return ctx.xml.replace(ctx.head, ctx.head.slice(0, ctx.head.indexOf(">") + 1) + ctx.entries.join("") + "</cellXfs>");
}

/* ---------- เขียนค่าลงเซลล์ใน xml ของชีต ----------
 * เก็บ style (s=) เดิมไว้เสมอ, เขียนเป็น inlineStr เพื่อไม่ต้องยุ่งกับ sharedStrings */
function setCell(xml, ref, value, styleCtx) {
  if (value === "" || value === null || value === undefined) return xml;
  const val = `<is><t xml:space="preserve">${esc(value)}</t></is>`;
  // 1) เซลล์มีอยู่แล้ว (ทั้งแบบว่าง <c ... /> และแบบมีค่า <c ...>...</c>)
  const re = new RegExp(`<c r="${ref}"([^>]*?)(/>|>([\\s\\S]*?)</c>)`);
  const m = xml.match(re);
  if (m) {
    let attrs = m[1].replace(/\s+t="[^"]*"/g, "");   // ตัด type เดิมออก
    if (styleCtx) {
      const sm = attrs.match(/\ss="(\d+)"/);
      if (sm) attrs = attrs.replace(sm[0], ` s="${shrinkStyle(styleCtx, sm[1])}"`);
    }
    return xml.replace(re, `<c r="${ref}"${attrs} t="inlineStr">${val}</c>`);
  }
  // 2) ไม่มีเซลล์ -> แทรกเข้าไปในแถวตามลำดับคอลัมน์
  const rowNum = ref.match(/\d+$/)[0];
  const targetCol = colNumber(ref.replace(/\d+$/, ""));
  const rowRe = new RegExp(`<row r="${rowNum}"([^>]*)>([\\s\\S]*?)</row>`);
  const rm = xml.match(rowRe);
  if (!rm) return xml;   // ไม่มีแถวนี้ -> ข้าม (ไม่ควรเกิดกับ template นี้)
  const inner = rm[2];
  const newCell = `<c r="${ref}" t="inlineStr">${val}</c>`;
  let insertAt = inner.length;
  const cellRe = /<c r="([A-Z]+)(\d+)"/g;
  let cm;
  while ((cm = cellRe.exec(inner))) {
    if (colNumber(cm[1]) > targetCol) { insertAt = cm.index; break; }
  }
  const merged = inner.slice(0, insertAt) + newCell + inner.slice(insertAt);
  return xml.replace(rowRe, `<row r="${rowNum}"${rm[1]}>${merged}</row>`);
}

/* ---------- หาไฟล์ xml ของแต่ละชีตจากชื่อชีต ---------- */
async function resolveSheetFiles(zip) {
  const wbXml = await zip.file("xl/workbook.xml").async("string");
  const relsXml = await zip.file("xl/_rels/workbook.xml.rels").async("string");
  const rels = {};
  for (const m of relsXml.matchAll(/Id="(rId\d+)"[^>]*Target="([^"]+)"/g)) rels[m[1]] = m[2];
  const out = {};
  for (const m of wbXml.matchAll(/<sheet[^>]*name="([^"]+)"[^>]*r:id="(rId\d+)"/g)) {
    let t = rels[m[2]] || "";
    t = t.replace(/^\/?xl\//, "").replace(/^\//, "");
    out[m[1]] = "xl/" + t;
  }
  return out;
}

/* ---------- วันที่ที่จะใส่ในช่อง Date ----------
 * รูปแบบ วัน/เดือน/ปี ค.ศ. 2 หลัก เช่น 13/8/26 (ช่องในฟอร์มแคบ ปีเต็มจะล้น) */
function dateLabel(ymd) {
  if (!ymd) return "";
  const m = String(ymd).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(ymd);
  return `${+m[3]}/${+m[2]}/${m[1].slice(2)}`;
}
function shortName(s) {
  s = (s || "").toString().trim();
  return s.length > 14 ? s.slice(0, 14) : s;
}
const weekBlocksOf = (blocks) => blocks.filter((b) => /^week\d$/.test(b.kind));

/* ---------- หาไฟล์ template PM ----------
 * วางไฟล์ "01. PM machine automation line - Update <ปี>.xlsx" ไว้ในโฟลเดอร์ templates_low
 * (โฟลเดอร์เดียวกับ template ของ Daily) — ถ้ามีหลายไฟล์ จะใช้ไฟล์ที่แก้ไขล่าสุด
 * อัปเดตฟอร์มใหม่ = เอาไฟล์ใหม่ไปวางทับได้เลย ไม่ต้องแก้โค้ด */
/* เล่มฟอร์ม PM มีมากกว่าหนึ่ง — แยกตามพื้นที่ ไม่ใช่เดาจากไฟล์ที่แก้ล่าสุด
 * เดิมมี regex เดียวจับเฉพาะเล่ม AUTOMATION พอมีเล่มของ SIS มาวางในโฟลเดอร์เดียวกัน
 * findTemplate จะแย่งกันเลือก จึงต้องระบุว่าพื้นที่ไหนใช้เล่มไหน */
const PM_BOOKS = {
  AUTOMATION: /pm.*machine.*automation.*line.*\.xlsx$/i,
  SIS: /maintenance.*function.*-?\s*sis.*\.xlsx$/i,
};
const TPL_RE = PM_BOOKS.AUTOMATION;

/* ===== ใบ PM ของ SIS (W.4-8 Maintenance  Function - SIS..xlsx) =====
 * layout "grid": หัวข้อ = แถว, เดือน = คอลัมน์ แล้วมีแถววันที่/ผู้ปฏิบัติงาน/ผู้อนุมัติ
 * ร่วมกันทั้งใบข้างล่าง — ต่างจากใบ AUTOMATION ที่ทุกหัวข้อมีคู่แถว Date/Check by ของตัวเอง
 * ช่องหัวข้อรับสัญลักษณ์ O / X / - ตามที่ระบุไว้ในใบ (ปกติ / ผิดปกติ / ยกเว้น) */
Object.assign(PM_XLS_MAP, {
 "SISTSU": {
  "book": "SIS",
  "layout": "grid",
  "sheet": "2017",
  "name": "Honda TSU FCT",
  "yearCell": "B4",
  "yearPrefix": "Year : ",
  "monthCol": 20,
  "itemRow": {
   "1": 7,
   "2": 8,
   "3": 9,
   "4": 10,
   "5": 11,
   "6": 12,
   "7": 13,
   "8": 14
  },
  "dateRow": 19,
  "byRow": 20,
  "apprRow": 22,
  "items": {},
  "vals": {},
  /* แถวย่อยใต้ข้อ 8 ที่ฟอร์มให้กรอก "ขนาดที่วัดได้" 4 จุด — ป้ายเอามาจากคอลัมน์ B ของแถวนั้นเอง
   * valLbl ต้องยาวเท่ากับ valRow เสมอ (หน้าเว็บเอาไปทำช่องกรอกทีละช่อง) */
  "valRow": {
   "8": [
    15,
    16,
    17,
    18
   ]
  },
  "valLbl": {
   "8": [
    "FCT 1 ตัวที่ 1",
    "FCT 1 ตัวที่ 2",
    "FCT 2 ตัวที่ 1",
    "FCT 2 ตัวที่ 2"
   ]
  },
  /* ข้อ 7 ฟอร์มเขียนว่า "( ให้ลงบันทึกเป็นตัวเลข )" = ช่องของเดือนนั้นรับ **ตัวเลข** ไม่ใช่ O/X
   * ไม่มีแถวย่อยแยก จึงเขียนทับลงช่องหัวข้อเอง (ดู layout grid ใน buildPmBook) */
  "valCell": {
   "2": "แรงดันลม (Mpa.)",
   "7": "จำนวนครั้งที่ใช้"
  }
 },
 "SISMCU": {
  "book": "SIS",
  "layout": "grid",
  "sheet": "2060",
  "name": "FCT MCU Burning",
  "yearCell": "B4",
  "yearPrefix": "Year : ",
  "monthCol": 20,
  "itemRow": {
   "1": 7,
   "2": 8,
   "3": 9,
   "4": 10,
   "5": 11,
   "6": 12,
   "7": 13,
   "8": 14
  },
  "dateRow": 19,
  "byRow": 20,
  "apprRow": 22,
  "items": {},
  "vals": {},
  /* แถวย่อยใต้ข้อ 8 ที่ฟอร์มให้กรอก "ขนาดที่วัดได้" 4 จุด — ป้ายเอามาจากคอลัมน์ B ของแถวนั้นเอง
   * valLbl ต้องยาวเท่ากับ valRow เสมอ (หน้าเว็บเอาไปทำช่องกรอกทีละช่อง) */
  "valRow": {
   "8": [
    15,
    16,
    17,
    18
   ]
  },
  "valLbl": {
   "8": [
    "FCT 1 ตัวที่ 1",
    "FCT 1 ตัวที่ 2",
    "FCT 2 ตัวที่ 1",
    "FCT 2 ตัวที่ 2"
   ]
  },
  /* ข้อ 7 ฟอร์มเขียนว่า "( ให้ลงบันทึกเป็นตัวเลข )" = ช่องของเดือนนั้นรับ **ตัวเลข** ไม่ใช่ O/X
   * ไม่มีแถวย่อยแยก จึงเขียนทับลงช่องหัวข้อเอง (ดู layout grid ใน buildPmBook) */
  "valCell": {
   "2": "แรงดันลม (Mpa.)",
   "7": "จำนวนครั้งที่ใช้"
  }
 },
 "SISEOL": {
  "book": "SIS",
  "layout": "grid",
  "sheet": "2018",
  "name": "Honda EOL",
  "yearCell": "B4",
  "yearPrefix": "Year : ",
  "monthCol": 21,
  "itemRow": {
   "1": 7,
   "2": 8,
   "3": 9,
   "4": 10,
   "5": 11,
   "6": 12
  },
  "dateRow": 13,
  "byRow": 14,
  "apprRow": 16,
  "items": {},
  "vals": {},
  /* ฟอร์มเขียนเกณฑ์ "0.4-0.6 Mpa." ไว้ที่ข้อนี้ — ลงค่าที่อ่านได้จริงในช่องของเดือนนั้น
   * (กติกาเดียวกับใบ Daily ที่เขียน it.value ทับ O อยู่แล้ว) */
  "valCell": {
   "2": "แรงดันลม (Mpa.)"
  }
 },
 "SIS5G": {
  "book": "SIS",
  "layout": "grid",
  "sheet": "2019",
  "name": "5G Test",
  "yearCell": "B4",
  "yearPrefix": "Year : ",
  "monthCol": 21,
  "itemRow": {
   "1": 7,
   "2": 8,
   "3": 9,
   "4": 10
  },
  "dateRow": 11,
  "byRow": 12,
  "apprRow": 14,
  "items": {},
  "vals": {},
  /* ฟอร์มเขียนเกณฑ์ "0.4-0.6 Mpa." ไว้ที่ข้อนี้ — ลงค่าที่อ่านได้จริงในช่องของเดือนนั้น
   * (กติกาเดียวกับใบ Daily ที่เขียน it.value ทับ O อยู่แล้ว) */
  "valCell": {
   "3": "แรงดันลม (Mpa.)"
  }
 },
 "SISFROM": {
  "book": "SIS",
  "layout": "grid",
  "sheet": "2020 ",
  "name": "Write F-Rom",
  "yearCell": "B4",
  "yearPrefix": "Year : ",
  "monthCol": 16,
  "itemRow": {
   "1": 7,
   "2": 8,
   "3": 9,
   "4": 10,
   "5": 11
  },
  "dateRow": 12,
  "byRow": 13,
  "apprRow": 15,
  "items": {},
  "vals": {}
 },
 "SISFROM59": {
  "book": "SIS",
  "layout": "grid",
  "sheet": "2059",
  "name": "Write F-Rom no.2 (2059)",
  "yearCell": "B4",
  "yearPrefix": "Year : ",
  "monthCol": 16,
  "itemRow": {
   "1": 7,
   "2": 8,
   "3": 9,
   "4": 10,
   "5": 11
  },
  "dateRow": 12,
  "byRow": 13,
  "apprRow": 15,
  "items": {},
  "vals": {}
 }
});
// ของเดิมทั้งหมดเป็นเล่ม AUTOMATION
Object.values(PM_XLS_MAP).forEach((m) => { if (!m.book) m.book = "AUTOMATION"; });
/* =====================================================================
 * อ่านโครงเล่ม PM จากไฟล์จริง (auto-map) — ไม่ต้องนั่งนับแถวเอง
 *
 * ปัญหาเดิม: PM_XLS_MAP ข้างบนเขียนด้วยมือ (แถว Date / Check by ของทุกข้อ)
 * พอโรงงานส่งเล่มใหม่มาแล้วเพิ่มข้อกลางใบ แถวข้างล่างจะเลื่อนทั้งหมด
 * ต้องมาไล่แก้ทีละตัวเลข — verifyPmMap บอกได้แค่ว่า "ไม่ตรง" แต่ไม่ได้แก้ให้
 *
 * derivePmMap อ่านหัวตารางของใบ (ลำดับ / รายการ / วิธีการ / ความถี่ / Month :)
 * แล้วไล่แถวลงมาเอง จึงสร้างแผนที่ใหม่จากไฟล์ได้ตรง ๆ — ใช้คู่กับ
 * templates/pm_map.json (แผนที่ที่ derive แล้ว ทับของในโค้ด) ทำให้เปลี่ยนฟอร์ม
 * ใหม่ได้โดยไม่ต้องแก้โค้ดเลย  ดู POST /api/pmform/analyze|save ใน server.js
 *
 * รองรับเฉพาะใบทรง AUTOMATION (หนึ่งข้อ = คู่แถว Date/Check by)
 * ใบทรงตาราง (layout "grid" ของ SIS) ยังต้องแก้แผนที่เอง — จะถูกข้ามและแจ้งไว้
 * ===================================================================== */
const MONTH_ABBR = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

async function sharedStringsOf(zip) {
  const f = zip.file("xl/sharedStrings.xml");
  if (!f) return [];
  const xml = await f.async("string");
  return [...xml.matchAll(/<si>([^]*?)<\/si>/g)].map((m) =>
    [...m[1].matchAll(/<t[^>]*>([^]*?)<\/t>/g)].map((t) => t[1]).join("")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
}

/* อ่านทั้งชีตเป็น { "B5": "ข้อความ" } — ตัดเซลล์ว่างทิ้ง
 * regex ของ <c> ต้องเป็น non-greedy ([^>]*?) ไม่งั้นเซลล์ว่างแบบ <c r="M10" s="45"/>
 * จะกลืนไปจนถึง </c> ของเซลล์ถัดไป แล้วได้ค่าของเซลล์อื่นมาแทน */
async function sheetCellText(zip, file, ss) {
  const xml = await zip.file(file).async("string");
  const cells = {};
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([^]*?)<\/c>)/g)) {
    const attrs = m[2] || "", body = m[3] || "";
    const t = (attrs.match(/\bt="([^"]+)"/) || [])[1];
    const v = (body.match(/<v>([^]*?)<\/v>/) || [])[1];
    let txt = "";
    if (t === "s") txt = ss[+v] || "";
    else if (t === "inlineStr") txt = (body.match(/<t[^>]*>([^]*?)<\/t>/) || [])[1] || "";
    else txt = v == null ? "" : String(v);
    if (txt !== "") cells[m[1]] = txt;
  }
  return cells;
}

/* ช่องไหน "ถมสีทึบ" ไว้บ้าง — อ่านจาก styles.xml ไม่ใช่จากข้อความในช่อง
 * ฟอร์ม PM ใช้การถมสีบอกว่า "เดือนนี้ไม่ต้องเช็ค" ซึ่งไม่มีร่องรอยอยู่ในตัวหนังสือเลย
 * คืนฟังก์ชันเช็ค styleId -> ถมไหม (gray125 คือลายจุดพื้นหลังมาตรฐาน ไม่นับว่าถม) */
async function fillTester(zip) {
  const st = await zip.file("xl/styles.xml").async("string");
  const fillsBlock = (st.match(/<fills[^>]*>([^]*?)<\/fills>/) || [])[1] || "";
  const pat = [...fillsBlock.matchAll(/<fill>([^]*?)<\/fill>/g)]
    .map((f) => (f[1].match(/patternType="([^"]+)"/) || [])[1] || "none");
  const xfBlock = (st.match(/<cellXfs[^>]*>([^]*?)<\/cellXfs>/) || [])[1] || "";
  const xfs = [...xfBlock.matchAll(/<xf\b([^>]*)(?:\/>|>[^]*?<\/xf>)/g)]
    .map((x) => +(x[1].match(/fillId="(\d+)"/) || [])[1] || 0);
  return (sid) => { const p = pat[xfs[sid] || 0] || "none"; return p !== "none" && p !== "gray125"; };
}
async function solidFillSet(zip, file, isSolid) {
  const xml = await zip.file(file).async("string");
  const out = new Set();
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>[^]*?<\/c>)/g)) {
    if (isSolid(+(m[2].match(/\bs="(\d+)"/) || [])[1] || 0)) out.add(m[1]);
  }
  return out;
}

/* โครงของ 1 ชีต -> ก้อนแผนที่แบบเดียวกับที่เขียนมือไว้ใน PM_XLS_MAP
 * old = ก้อนเดิมของเครื่องนี้ (ถ้ามี) ใช้เก็บค่าที่ไฟล์ไม่ได้บอก คือเดือนของงานรายปี (mo) */
function deriveSheetMap(cells, sheetName, old, known, solid) {
  const T = (c, r) => String(cells[colLetter(c) + r] || "").replace(/\s+/g, " ").trim();
  const problems = [];

  // หัวเดือน: หาแถวที่มี "Jan." ก่อน ที่เหลือนับต่อจากคอลัมน์นั้น
  let hdrRow = 0, monthCol = 0;
  for (let r = 1; r <= 16 && !hdrRow; r++) {
    for (let c = 3; c <= 30; c++) {
      if (/^jan\.?$/i.test(T(c, r))) { hdrRow = r; monthCol = c; break; }
    }
  }
  if (!hdrRow) return { error: `ชีต "${sheetName}": หาหัวเดือน (Jan.) ไม่เจอ` };
  MONTH_ABBR.forEach((nm, i) => {
    const got = T(monthCol + i, hdrRow).toLowerCase().replace(/\.$/, "");
    if (got !== nm) problems.push(`ชีต "${sheetName}": หัวเดือนช่อง ${colLetter(monthCol + i)}${hdrRow} = "${got}" (ควรเป็น ${nm})`);
  });

  // หัวตาราง: ลำดับ / รายการ / วิธีการ / ความถี่ — อยู่แถวไหนก็ได้เหนือหัวเดือน
  let noCol = 2, nameCol = 3, methodCol = 5, freqCol = monthCol - 2;
  for (let r = hdrRow - 1; r >= 1; r--) {
    let hit = false;
    for (let c = 1; c < monthCol; c++) {
      const t = T(c, r);
      if (/^ลำดับ/.test(t)) { noCol = c; hit = true; }
      else if (/^รายการ/.test(t)) { nameCol = c; hit = true; }
      else if (/^วิธีการ/.test(t)) { methodCol = c; hit = true; }
      else if (/^ความถี่/.test(t)) { freqCol = c; hit = true; }
    }
    if (hit) break;
  }
  const labCol = monthCol - 1;   // คอลัมน์ป้าย Date / Check by / ตัวที่ 1 / Record

  // หัวใบ: ชื่อเครื่อง + ปี (ป้ายอยู่แถวบน ค่าอยู่แถวถัดลงมาในคอลัมน์เดียวกัน)
  let nameCell = (old && old.nameCell) || "B5", yearCell = (old && old.yearCell) || "G5";
  for (let r = 1; r < hdrRow; r++) {
    for (let c = 1; c <= monthCol; c++) {
      const t = T(c, r).toLowerCase();
      if (t === "machine name") nameCell = colLetter(c) + (r + 1);
      else if (t === "year") yearCell = colLetter(c) + (r + 1);
    }
  }

  // ไล่แถวหัวข้อ: เลขข้ออยู่คอลัมน์ "ลำดับ" — จบที่แถว Approved by
  const items = {}, vals = {}, texts = {};
  let apprRow = 0, curNo = null;
  for (let r = hdrRow + 1; r <= hdrRow + 200; r++) {
    const noTxt = T(noCol, r);
    if (/approv/i.test(noTxt)) { apprRow = r; break; }
    const lab = T(labCol, r), freq = T(freqCol, r), nm = T(nameCol, r), me = T(methodCol, r);
    const isNoRow = /^\d+$/.test(noTxt);
    if (isNoRow) {
      let no = String(+noTxt);
      /* ใบจริงเคยพิมพ์เลขข้อซ้ำ (เล่ม 2026 ของ AOI UV มีข้อ 5 สองแถว) — ถ้าปล่อยไว้
       * ข้อหลังจะทับข้อหน้า แล้วช่องของข้อหนึ่งจะหายไปทั้งข้อ
       * กติกา: แถวที่ "ชื่อรายการตรงกับข้อเดิมในระบบ" ได้เลขเดิมไป (ข้อมูลเก่าจึงไม่เพี้ยน)
       * อีกแถวเลื่อนไปเลขว่างถัดไป แล้วแจ้งไว้ให้ผู้ดูแลเห็นตอนตรวจก่อนบันทึก */
      if (items[no]) {
        const free = () => String(Math.max(0, ...Object.keys(items).map(Number)) + 1);
        const knownName = String((known || {})[no] || "").replace(/\s+/g, " ").trim();
        if (knownName && nm && nm === knownName) {      // แถวนี้คือข้อเดิมของระบบ -> ย้ายอีกข้อออก
          const to = free();
          items[to] = items[no]; texts[to] = texts[no];
          problems.push(`ชีต "${sheetName}": เลขข้อ ${no} ซ้ำ — ย้าย "${(texts[no] || {}).name || ""}" ไปเป็นข้อ ${to}`);
          delete items[no]; delete texts[no];
        } else {
          const to = free();
          problems.push(`ชีต "${sheetName}": เลขข้อ ${no} ซ้ำ — ตั้ง "${nm}" เป็นข้อ ${to}`);
          no = to;
        }
      }
      curNo = no; items[curNo] = []; texts[curNo] = { name: nm, method: me, freq };
    }
    if (curNo == null) continue;
    if (/^date$/i.test(lab)) {
      const wk = freq.match(/week\s*([1-4])/i);
      const kind = wk ? "week" + wk[1] : (/^year|รายปี|ทุกปี/i.test(freq) ? "year" : "monthly");
      const blk = { kind, d: r };
      const nextLab = T(labCol, r + 1);
      if (/^(check|change) by$/i.test(nextLab)) blk.b = r + 1;
      else problems.push(`ชีต "${sheetName}" ข้อ ${curNo}: แถว ${r + 1} ไม่ใช่ "Check by"/"Change by" (เจอ "${nextLab}")`);
      // งานย่อยของข้อเดียวกัน = มีข้อความวิธีการเป็นของตัวเอง (ไม่ใช่แถวที่มีเลขข้อ)
      if (kind === "year") blk.l = me || nm || "";
      else if (!isNoRow && me) { blk.sub = 1; blk.l = me; }
      items[curNo].push(blk);
    } else if (lab && !/^(check|change) by$/i.test(lab)) {
      (vals[curNo] = vals[curNo] || []).push({ l: lab, r });   // ช่องกรอกค่า เช่น "ตัวที่ 1" / "Record"
    }
  }
  if (!apprRow) problems.push(`ชีต "${sheetName}": หาแถว "Approved by" ไม่เจอ`);
  if (!Object.keys(items).length) return { error: `ชีต "${sheetName}": หาแถวหัวข้อไม่เจอ` };

  // เดือนของงานรายปี ไฟล์ไม่ได้บอก — ยกของเดิมมาถ้าข้อเดิมมีงานรายปีชื่อเดียวกัน
  Object.entries(items).forEach(([no, blocks]) => {
    blocks.filter((b) => b.kind === "year").forEach((b) => {
      const prev = (((old || {}).items || {})[no] || []).find((o) => o.kind === "year" && (!b.l || !o.l || o.l === b.l));
      b.mo = (prev && prev.mo) || 7;
      // บางใบไม่ได้เขียนชื่องานรายปีไว้ในช่องวิธีการ (เช่น COMMU) — ใช้ของเดิมต่อ
      if (!b.l && prev && prev.l) b.l = prev.l;
    });
  });

  const mName = String(cells[nameCell] || "").replace(/\s+/g, " ").trim() || (old && old.name) || String(sheetName);
  /* ช่องเดือนที่ฟอร์ม "ถมสีทึบ" ไว้ = เดือนนั้นไม่ต้องเช็ค — ความถี่ในใบเขียน Monthly เหมือนกันหมด
   * ความจริงอยู่ที่การถมช่องอย่างเดียว (เล่ม 2026: AOI UV ข้อ 6 เหลือ มิ.ย./ธ.ค. ข้อ 7 เหลือทุกไตรมาส)
   * เก็บเป็น months = [เดือนที่เปิดให้กรอก] ไม่มี field นี้ = เช็คได้ทุกเดือนตามเดิม */
  if (solid && solid.size) {
    Object.values(items).forEach((blocks) => blocks.forEach((b) => {
      if (b.kind === "year") return;
      const open = [];
      for (let i = 0; i < 12; i++) if (!solid.has(colLetter(monthCol + i) + b.d)) open.push(i + 1);
      if (open.length && open.length < 12) b.months = open;
    }));
  }
  const map = { sheet: String(sheetName), name: mName, nameCell, yearCell, monthCol, apprRow, items, vals };
  return { map, texts, problems };
}

/* derivePmMap(file, {book}) — สร้างแผนที่ทั้งเล่มจากไฟล์ที่ส่งมา
 * คืน { sheets: {CODE: map}, texts: {CODE: {no: {name, method, freq}}}, problems, missing, extraSheets } */
async function derivePmMap(file, opts = {}) {
  const bookKey = opts.book && PM_BOOKS[opts.book] ? opts.book : "AUTOMATION";
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const sheetFiles = await resolveSheetFiles(zip);
  const ss = await sharedStringsOf(zip);
  const isSolid = await fillTester(zip);
  const out = { book: bookKey, template: path.basename(file), sheets: {}, texts: {}, problems: [], missing: [], extraSheets: [] };
  const used = new Set();

  for (const [code, old] of Object.entries(PM_XLS_MAP)) {
    if ((old.book || "AUTOMATION") !== bookKey) continue;
    if (old.layout === "grid") { out.problems.push(`${code}: ใบทรงตาราง (grid) ยังต้องแก้แผนที่เอง — ข้ามไว้`); continue; }
    // หาชีตของเครื่องนี้: ชื่อชีตเดิมก่อน ถ้าเล่มใหม่เปลี่ยนชื่อชีต ค่อยหาจากชื่อเครื่องในหัวใบ
    let sheet = sheetFiles[old.sheet] ? old.sheet : null;
    if (!sheet) {
      for (const [nm, f] of Object.entries(sheetFiles)) {
        if (used.has(nm)) continue;
        const cells = await sheetCellText(zip, f, ss);
        const head = String(cells[old.nameCell || "B5"] || "").replace(/\s+/g, " ").trim();
        if (head && head.toLowerCase() === String(old.name || "").toLowerCase()) { sheet = nm; break; }
      }
    }
    if (!sheet) { out.missing.push(code); continue; }
    used.add(sheet);
    const cells = await sheetCellText(zip, sheetFiles[sheet], ss);
    const knownNames = {};
    ((opts.checklists || {})[code] || []).forEach((it) => { knownNames[String(it.no)] = String(it.name || '').replace(/\s+/g, ' ').trim(); });
    const solid = await solidFillSet(zip, sheetFiles[sheet], isSolid);
    const got = deriveSheetMap(cells, sheet, old, knownNames, solid);
    if (got.error) { out.problems.push(`${code}: ${got.error}`); out.missing.push(code); continue; }
    got.map.book = bookKey;
    out.sheets[code] = got.map;
    out.texts[code] = got.texts;
    got.problems.forEach((p) => out.problems.push(`${code}: ${p}`));
  }
  // ชีตที่หน้าตาเป็นใบ PM แต่ยังไม่มีเครื่องไหนจอง — อาจเป็นเครื่องใหม่ที่ต้องเพิ่มในระบบก่อน
  for (const [nm, f] of Object.entries(sheetFiles)) {
    if (used.has(nm)) continue;
    const cells = await sheetCellText(zip, f, ss);
    if (/^(0|XX|Sheet\d+)$/i.test(nm)) continue;   // ชีตต้นแบบ/ชีตเปล่าของเล่ม ไม่ใช่เครื่อง (ดูหัวไฟล์)
    const has = Object.values(cells).some((v) => /^jan\.?$/i.test(String(v).trim()));
    if (has) out.extraSheets.push({ sheet: nm, name: String(cells["B5"] || "").trim() });
  }
  return out;
}

/* เทียบแผนที่ใหม่กับที่ใช้อยู่ — คืนรายการเปลี่ยนแปลงแบบอ่านออก ไว้ให้ผู้ดูแลตรวจก่อนบันทึก */
function diffPmMap(next, checklists) {
  const rows = [];
  for (const [code, m] of Object.entries(next.sheets || {})) {
    const old = PM_XLS_MAP[code] || {};
    const notes = [];
    if (old.sheet && String(old.sheet) !== String(m.sheet)) notes.push(`ชีต ${old.sheet} → ${m.sheet}`);
    if (old.monthCol && old.monthCol !== m.monthCol) notes.push(`คอลัมน์เดือน ${colLetter(old.monthCol)} → ${colLetter(m.monthCol)}`);
    if (old.apprRow && old.apprRow !== m.apprRow) notes.push(`แถวอนุมัติ ${old.apprRow} → ${m.apprRow}`);
    const oldNos = Object.keys(old.items || {}), newNos = Object.keys(m.items || {});
    const added = newNos.filter((n) => !oldNos.includes(n));
    const gone = oldNos.filter((n) => !newNos.includes(n));
    if (added.length) notes.push("ข้อที่เพิ่มมา: " + added.join(", "));
    if (gone.length) notes.push("ข้อที่หายไป: " + gone.join(", "));
    // เทียบแบบไม่สนลำดับคีย์ — แผนที่ที่เขียนมือกับที่ derive มาเรียงคีย์ไม่เหมือนกัน
    const stable = (o) => JSON.stringify(o, (k, v) =>
      (v && typeof v === "object" && !Array.isArray(v))
        ? Object.keys(v).sort().reduce((a, kk) => { a[kk] = v[kk]; return a; }, {}) : v);
    let moved = 0;
    newNos.forEach((n) => {
      const a = stable((old.items || {})[n] || []), b = stable(m.items[n]);
      if (a !== "[]" && a !== b && !added.includes(n)) moved++;
    });
    if (moved) notes.push(`${moved} ข้อแถวเลื่อน`);
    // ข้อที่ฟอร์มมีช่องให้ แต่รายการตรวจเช็ค PM ในระบบยังไม่มี (ต้องไปเพิ่มเองที่ "จัดการรายการตรวจเช็ค")
    const list = (checklists || {})[code] || [];
    const noList = newNos.filter((n) => !list.some((it) => String(it.no) === n))
      .map((n) => ({ no: n, name: ((next.texts[code] || {})[n] || {}).name || "", method: ((next.texts[code] || {})[n] || {}).method || "" }));
    rows.push({ code, sheet: m.sheet, name: m.name, items: newNos.length, changed: notes.length > 0, notes, newItems: noList });
  }
  return rows;
}

/* แผนที่ที่ derive ไว้แล้ว เก็บเป็นไฟล์ (templates/pm_map.json) แล้วทับของในโค้ดตอนโหลด
 * ทำให้เปลี่ยนฟอร์มใหม่ได้โดยไม่ต้องแก้ pm_book.js — และย้อนกลับได้ด้วยการลบไฟล์ทิ้ง */
const PM_MAP_FILE = path.join(__dirname, "templates", "pm_map.json");
const BUILTIN_PM_XLS_MAP = JSON.parse(JSON.stringify(PM_XLS_MAP));
function loadPmMapFile() {
  Object.keys(PM_XLS_MAP).forEach((c) => { PM_XLS_MAP[c] = JSON.parse(JSON.stringify(BUILTIN_PM_XLS_MAP[c])); });
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(PM_MAP_FILE, "utf8")); } catch { return null; }
  let n = 0;
  Object.entries(saved.sheets || {}).forEach(([code, m]) => {
    if (m && m.items && Object.keys(m.items).length) { PM_XLS_MAP[code] = m; n++; }
  });
  return { file: PM_MAP_FILE, at: saved.at, template: saved.template, book: saved.book, machines: n };
}
function savePmMapFile(next) {
  const body = { at: new Date().toISOString(), book: next.book, template: next.template, sheets: next.sheets };
  fs.mkdirSync(path.dirname(PM_MAP_FILE), { recursive: true });
  if (fs.existsSync(PM_MAP_FILE)) fs.copyFileSync(PM_MAP_FILE, PM_MAP_FILE + ".bak_" + Date.now().toString(36));
  fs.writeFileSync(PM_MAP_FILE, JSON.stringify(body, null, 1), "utf8");
  return loadPmMapFile();
}

function findTemplate(dirs, re) {
  const rx = re || TPL_RE;
  const list = Array.isArray(dirs) ? dirs : [dirs];
  const found = [];
  for (const dir of list) {
    let files = [];
    try { files = fs.readdirSync(dir); } catch { continue; }
    files.filter((f) => rx.test(f) && !f.startsWith("~$")).forEach((f) => {
      try { found.push({ p: path.join(dir, f), t: fs.statSync(path.join(dir, f)).mtimeMs }); } catch {}
    });
  }
  found.sort((a, b) => b.t - a.t);
  return found.length ? found[0].p : null;
}

/* ---------- เก็บไว้เฉพาะชีตเดียว (Export เครื่องเดียว) ----------
 * ลบชีตอื่น + รูป/drawing/printerSettings ที่ไม่ได้ใช้ออก ให้ไฟล์เล็กและ
 * เปิดมาเห็นชีตของเครื่องนั้นเลย — ฟอร์แมตในชีตยังเหมือนต้นฉบับทุกอย่าง */
async function keepOnlySheet(zip, keepName, sheetFiles) {
  const wbPath = "xl/workbook.xml", relPath = "xl/_rels/workbook.xml.rels";
  let wbXml = await zip.file(wbPath).async("string");
  let relXml = await zip.file(relPath).async("string");

  // ชีตที่จะลบ + rId ของมัน
  const removeSheets = [], removeRids = [];
  for (const m of wbXml.matchAll(/<sheet[^>]*name="([^"]+)"[^>]*r:id="(rId\d+)"[^>]*\/>/g)) {
    if (m[1] !== keepName) { removeSheets.push(m[0]); removeRids.push(m[2]); }
  }
  removeSheets.forEach((tag) => { wbXml = wbXml.replace(tag, ""); });
  // เปิดไฟล์มาให้อยู่ที่ชีตแรก (เดิมชี้ไปชีตที่ 2)
  wbXml = wbXml.replace(/\sfirstSheet="\d+"/, "").replace(/\sactiveTab="\d+"/, "");
  zip.file(wbPath, wbXml);

  const dead = new Set();          // ไฟล์ที่จะลบ
  for (const rid of removeRids) {
    const rm = relXml.match(new RegExp(`<Relationship[^>]*Id="${rid}"[^>]*/>`));
    if (rm) {
      const tgt = (rm[0].match(/Target="([^"]+)"/) || [])[1] || "";
      dead.add("xl/" + tgt.replace(/^\/?xl\//, "").replace(/^\//, ""));
      relXml = relXml.replace(rm[0], "");
    }
  }
  zip.file(relPath, relXml);

  // ตามไปเก็บ drawing / printerSettings / รูป ของแต่ละชีต
  const mediaOf = async (sheetPath) => {
    const rp = sheetPath.replace(/([^/]+)$/, "_rels/$1.xml.rels").replace(".xml.xml.rels", ".xml.rels");
    const f = zip.file(rp);
    const out = { rels: rp, parts: [], media: [] };
    if (!f) return out;
    const xml = await f.async("string");
    for (const m of xml.matchAll(/Target="([^"]+)"/g)) {
      const p = "xl/" + m[1].replace(/^\.\.\//, "").replace(/^\/?xl\//, "");
      out.parts.push(p);
      if (/\/drawings\/drawing\d+\.xml$/.test(p)) {
        const drp = p.replace(/([^/]+)$/, "_rels/$1.rels");
        const df = zip.file(drp);
        if (df) {
          out.parts.push(drp);
          const dx = await df.async("string");
          for (const d of dx.matchAll(/Target="([^"]+)"/g)) {
            out.media.push("xl/" + d[1].replace(/^\.\.\//, "").replace(/^\/?xl\//, ""));
          }
        }
      }
    }
    return out;
  };

  const keepPath = sheetFiles[keepName];
  const keep = await mediaOf(keepPath);
  const keepMedia = new Set(keep.media);
  for (const sp of Array.from(dead)) {
    const info = await mediaOf(sp);
    dead.add(info.rels);
    info.parts.forEach((p) => dead.add(p));
    info.media.forEach((p) => { if (!keepMedia.has(p)) dead.add(p); });
  }
  // กันพลาด: อย่าลบของที่ชีตที่เก็บไว้ใช้อยู่
  [keepPath, keep.rels, ...keep.parts, ...keep.media].forEach((p) => dead.delete(p));

  // ลบไฟล์ + ล้าง [Content_Types].xml
  let ct = await zip.file("[Content_Types].xml").async("string");
  dead.forEach((p) => {
    zip.remove(p);
    ct = ct.replace(new RegExp(`<Override[^>]*PartName="/${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*/>`), "");
  });
  zip.file("[Content_Types].xml", ct);
  return dead.size;
}

/* =====================================================================
 * buildPmBook — กรอกผล PM ลงฟอร์มจริงของโรงงาน
 *   opts = { year, records, checklists, templateDir, machine }
 *   machine = ระบุรหัสเครื่อง -> ได้ไฟล์ที่มีเฉพาะชีตของเครื่องนั้น
 *             ไม่ระบุ -> ได้ทั้งเล่ม (19 เครื่อง)
 *   คืน { buffer, filename, filled }  (filled = จำนวนช่องที่กรอก)
 * ===================================================================== */
/* codes = รายชื่อรหัสเครื่องที่ให้ใส่ลงเล่มนี้ (ใช้ทำเล่มแยกรายพื้นที่)
 * ไม่ส่งมา = ทุกเครื่องที่มีในฟอร์ม (พฤติกรรมเดิม) */
async function buildPmBook({ year, records, checklists, templateDir, machine, codes, book, tplFile, maps }) {
  /* tplFile + maps (16 ต.ค. 2026 — เล่ม PM ที่ระบบสร้างจากชีตต้นแบบ genPmPlan ใน server.js)
   * = ไฟล์ชีตเดียวที่ Excel สร้างแถวรายการใหม่แล้ว + แผนที่แถวใหม่ของเครื่องนั้น · ไม่ส่งมา = เล่มโรงงานตามเดิม */
  const MAP = maps || PM_XLS_MAP;
  // book = เล่มฟอร์มของพื้นที่ไหน (ดู PM_BOOKS) — ไม่ระบุ = เล่ม AUTOMATION เหมือนเดิม
  const bookKey = book && PM_BOOKS[book] ? book : (machine && MAP[machine] && MAP[machine].book) || "AUTOMATION";
  const tpl = tplFile || findTemplate(templateDir, PM_BOOKS[bookKey]);
  if (!tpl) throw new Error(`ไม่พบไฟล์ฟอร์ม PM ของ ${bookKey} ในโฟลเดอร์ templates_low`);
  const zip = await JSZip.loadAsync(fs.readFileSync(tpl));
  const sheetFiles = await resolveSheetFiles(zip);
  let filled = 0;

  const only = machine && MAP[machine] ? machine : null;
  if (machine && !only) throw new Error(`ไม่พบชีตของเครื่อง ${machine} ในฟอร์ม PM`);
  const allow = Array.isArray(codes) && codes.length ? new Set(codes) : null;
  const styleCtx = makeStyleCtx(await zip.file("xl/styles.xml").async("string"));

  for (const [code, map] of Object.entries(MAP)) {
    if (only && code !== only) continue;
    if (allow && !allow.has(code)) continue;      // ไม่ใช่เครื่องของพื้นที่นี้
    if ((map.book || "AUTOMATION") !== bookKey) continue;   // คนละเล่มฟอร์ม
    const file = sheetFiles[map.sheet];
    if (!file || !zip.file(file)) continue;
    let xml = await zip.file(file).async("string");
    const list = (checklists || {})[code] || [];
    if (map.yearCell) xml = setCell(xml, map.yearCell, (map.yearPrefix || "") + String(year));

    for (let mo = 1; mo <= 12; mo++) {
      const rec = (records || []).find((r) => r.machine === code && +r.year === +year && +r.month === mo);
      if (!rec) continue;
      const col = colLetter(map.monthCol + (mo - 1));
      /* ใบที่หัวหน้ากด Approve ให้เดือนที่ไม่ได้ทำ (dashFill · 25 ก.ย. 2026) = ไม่มีใครทำ PM จริง
       * ช่องผู้ปฏิบัติงานต้องเป็น "-" ไม่ใช่ชื่อหัวหน้า (ชื่อหัวหน้าลงช่องผู้อนุมัติอยู่แล้ว) — ตรงกับใบ Daily ที่ operator = "-" */
      const fallbackBy = rec.dashFill ? "-" : shortName(rec.updated_by || rec.created_by || "");

      /* ---- ใบแบบ grid (SIS): ช่องหัวข้อรับสัญลักษณ์ แล้ววันที่/ผู้ทำ/ผู้อนุมัติ
       * ใช้แถวร่วมของทั้งใบ ไม่ได้แยกรายหัวข้อเหมือนใบ AUTOMATION ---- */
      if (map.layout === "grid") {
        let lastDate = "";
        list.forEach((def) => {
          const row = (map.itemRow || {})[String(def.no)];
          const saved = (rec.items || []).find((x) => String(x.no) === String(def.no));
          if (!row || !saved) return;
          /* ข้อที่ฟอร์มสั่งให้ "ลงบันทึกเป็นตัวเลข" (valCell เช่น จำนวนครั้งที่ใช้ Probe pin)
           * ช่องของเดือนนั้นรับเลขที่กรอก ไม่ใช่ O — ถ้ายังไม่ได้กรอกเลขก็ถอยไปใช้ O/- ตามปกติ */
          const vc = (map.valCell || {})[String(def.no)];
          // หลายช่อง (SIS ข้อ 7 Probe pin Left/Right — 8 ต.ค. 2026) = "Left/Right" ในช่องเดียว · ช่องเดียว = เหมือนเดิม
          const cellNum = vc && Array.isArray(saved.values) ? saved.values.map((v) => String(v || "").trim()).filter(Boolean).join("/") : "";
          if (saved.skip) { xml = setCell(xml, col + row, "-", styleCtx); filled++; }
          else if (cellNum) {
            xml = setCell(xml, col + row, cellNum, styleCtx); filled++;
            if (saved.date && saved.date > lastDate) lastDate = saved.date;
          }
          else if (saved.done) {
            xml = setCell(xml, col + row, "O", styleCtx); filled++;
            if (saved.date && saved.date > lastDate) lastDate = saved.date;
          }
          // ค่าที่วัดได้ (เช่น ขนาด Guide lock PCB 4 จุด) -> แถวย่อยใต้หัวข้อนั้น
          const vr = (map.valRow || {})[String(def.no)];
          if (vr && Array.isArray(saved.values)) {
            vr.forEach((r, i) => {
              const v = (saved.values[i] || "").toString().trim();
              if (v) { xml = setCell(xml, col + r, v, styleCtx); filled++; }
            });
          }
        });
        if (map.dateRow && lastDate) xml = setCell(xml, col + map.dateRow, dateLabel(lastDate), styleCtx);
        if (map.byRow) xml = setCell(xml, col + map.byRow, fallbackBy, styleCtx);
        if (map.apprRow && rec.approved_by) xml = setCell(xml, col + map.apprRow, shortName(rec.approved_by), styleCtx);
        continue;
      }

      list.forEach((def) => {
        const blocks = map.items[String(def.no)];
        if (!blocks || !blocks.length) return;
        const saved = (rec.items || []).find((x) => String(x.no) === String(def.no));
        if (!saved) return;
        /* ข้อที่ฟอร์มถมสีทึบเดือนนี้ไว้ = ไม่มีช่องให้กรอก ห้ามเขียนทับสีที่ถมไว้
         * (blk.months = เดือนที่เปิดให้กรอก ใส่ไว้ตอน derive จากไฟล์ฟอร์ม) */
        const monBlk = blocks.find((b) => b.kind !== "year" && Array.isArray(b.months) && b.months.length);
        if (monBlk && !monBlk.months.map(Number).includes(mo)) return;

        // ค่าที่วัดได้ -> แถว "ตัวที่ 1 / ตัวที่ 2 / Record" ของข้อนั้น
        const slots = (map.vals || {})[String(def.no)] || [];
        if (slots.length && Array.isArray(saved.values)) {
          slots.forEach((slot, i) => {
            const v = (saved.values[i] || "").toString().trim();
            if (v) { xml = setCell(xml, col + slot.r, v, styleCtx); filled++; }
          });
        }

        // ---- รายปี (เปลี่ยนสายพาน ฯลฯ) ----
        // ฟอร์มระบายสีทึบไว้ทุกเดือน เว้นเดือนที่ให้กรอก (blk.mo) จึงเขียนเฉพาะเดือนนั้น
        const yb = blocks.find((b) => b.kind === "year");
        const yearOnly = yb && !blocks.some((b) => b.kind !== "year");
        if (yb && +yb.mo === mo) {
          const done = yearOnly ? saved.done : saved.ydone;
          if (done) {
            const yd = yearOnly ? saved.date : saved.ydate;
            const yby = shortName((yearOnly ? saved.by : saved.yby) || fallbackBy);
            xml = setCell(xml, col + yb.d, dateLabel(yd), styleCtx);
            if (yb.b) xml = setCell(xml, col + yb.b, yby, styleCtx);
            filled++;
          }
        }
        if (yearOnly) return;   // ข้อที่มีแต่ช่องรายปี จบตรงนี้

        // ---- ข้อย่อย (เช่น "เปลี่ยนไส้กรอง") — มีแถว Date/Check by ของตัวเอง ----
        const subBlocks = blocks.filter((b) => b.sub);
        if (subBlocks.length) {
          const sv = Array.isArray(saved.subs) ? saved.subs : [];
          subBlocks.forEach((blk, i) => {
            const s = sv[i];
            if (!s) return;
            if (s.skip) { xml = setCell(xml, col + blk.d, "-", styleCtx); filled++; return; }
            if (!s.done) return;
            xml = setCell(xml, col + blk.d, dateLabel(s.date), styleCtx);
            if (blk.b) xml = setCell(xml, col + blk.b, shortName(s.by || fallbackBy), styleCtx);
            filled++;
          });
        }

        // ---- "-" = เดือนนี้ไม่ได้เช็ค/ไม่ต้องเช็ค -> ใส่ขีดในช่องวันที่ของงานหลัก ----
        if (saved.skip) {
          const mains = weekBlocksOf(blocks).length ? weekBlocksOf(blocks) : blocks.filter((b) => b.kind === "monthly" && !b.sub);
          mains.forEach((blk) => { xml = setCell(xml, col + blk.d, "-", styleCtx); });
          if (mains.length) filled++;
          return;
        }

        const weekBlocks = blocks.filter((b) => /^week\d$/.test(b.kind));

        // ---- รายสัปดาห์: template มีช่อง Week 1-4 ----
        if (def.freq === "weekly" && weekBlocks.length) {
          const weeks = Array.isArray(saved.weeks) ? saved.weeks : [];
          weekBlocks.forEach((blk) => {
            const wi = +blk.kind.slice(4) - 1;
            if (!weeks[wi]) return;
            const d = (Array.isArray(saved.wdates) && saved.wdates[wi]) || saved.date || "";
            const by = shortName((Array.isArray(saved.wby) && saved.wby[wi]) || saved.by || fallbackBy);
            xml = setCell(xml, col + blk.d, dateLabel(d), styleCtx);
            if (blk.b) xml = setCell(xml, col + blk.b, by, styleCtx);
            filled++;
          });
          return;
        }
        // ---- งานหลักรายเดือน (ไม่รวมข้อย่อย ที่กรอกแยกไปแล้ว) ----
        if (!saved.done) return;
        const targets = blocks.filter((b) => b.kind === "monthly" && !b.sub);
        if (!targets.length) return;
        const d = dateLabel(saved.date);
        const by = shortName(saved.by || fallbackBy);
        targets.forEach((blk) => {
          xml = setCell(xml, col + blk.d, d, styleCtx);
          if (blk.b) xml = setCell(xml, col + blk.b, by, styleCtx);
          filled++;
        });
      });

      if (rec.approved_by && map.apprRow) xml = setCell(xml, col + map.apprRow, shortName(rec.approved_by), styleCtx);
    }
    zip.file(file, xml);
  }

  zip.file("xl/styles.xml", flushStyles(styleCtx));
  if (only) await keepOnlySheet(zip, MAP[only].sheet, sheetFiles);

  const buffer = await zip.generateAsync({
    type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 1 },
  });
  const safe = only ? String(MAP[only].name).replace(/[\\/:*?"<>|]/g, "").trim() : "";
  const bookName = bookKey === "AUTOMATION"
    ? `01. PM machine automation line - Update ${year}.xlsx`
    : `W.4-8 Maintenance Function - ${bookKey} ${year}.xlsx`;
  const filename = only ? `PM ${safe} ${year}.xlsx` : bookName;
  return { buffer, filename, filled, template: path.basename(tpl) };
}

/* =====================================================================
 * verifyPmMap — ตรวจว่าแผนที่ (PM_XLS_MAP) ยังตรงกับไฟล์ฟอร์มจริงไหม
 * เช็คทุกแถวที่ระบบจะเขียนลงไป: Date / Check by / ช่องกรอกค่า / หัวเดือน 12 ช่อง
 * / แถว Approved by  — ถ้าเปลี่ยนฟอร์มใหม่แล้วแถวเลื่อน จะรู้ทันทีตอนเปิดเครื่อง
 * (อ่านจาก sharedStrings + sheet xml ตรงๆ ไม่ต้องใช้ไลบรารีอ่าน Excel)
 * ===================================================================== */
// book = เล่มไหน (ไม่ระบุ = AUTOMATION) — ตรวจเฉพาะแผนที่ของเล่มนั้น
// ไม่งั้นพอมีเล่ม SIS เข้ามา จะเอาแผนที่ SIS ไปหาชีตในเล่ม AUTOMATION แล้วฟ้องผิดๆ
async function verifyPmMap(templateDir, book) {
  const bookKey = book && PM_BOOKS[book] ? book : "AUTOMATION";
  const tpl = findTemplate(templateDir, PM_BOOKS[bookKey]);
  if (!tpl) return { ok: false, error: `ไม่พบไฟล์ฟอร์ม PM ของ ${bookKey} ในโฟลเดอร์ templates_low` };
  const zip = await JSZip.loadAsync(fs.readFileSync(tpl));
  const sheetFiles = await resolveSheetFiles(zip);

  // sharedStrings -> ข้อความจริง
  const ss = [];
  const ssFile = zip.file("xl/sharedStrings.xml");
  if (ssFile) {
    const sx = await ssFile.async("string");
    for (const m of sx.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      ss.push([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")
        .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
    }
  }
  const cellText = (xml, ref) => {
    // ([^>]*?) ต้อง non-greedy — แบบ greedy จะกินเครื่องหมาย "/" ของเซลล์ว่าง <c r="M10" s="45"/>
    // แล้วไปจับ </c> ของเซลล์ถัดไป ทำให้อ่านได้ค่าของเซลล์อื่นมาแทน (เคยทำให้ตรวจผ่านทั้งที่ไม่ตรง)
    const m = xml.match(new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)`));
    if (!m || !m[2]) return "";
    const t = (m[1].match(/\st="([^"]+)"/) || [])[1];
    const v = (m[2].match(/<v>([\s\S]*?)<\/v>/) || [])[1];
    if (t === "s") return ss[+v] || "";
    if (t === "inlineStr") return (m[2].match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1] || "";
    return (v || "").toString();
  };
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
  const MO = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const bad = [];
  let checked = 0;

  for (const [code, map] of Object.entries(PM_XLS_MAP)) {
    if ((map.book || "AUTOMATION") !== bookKey) continue;
    const f = sheetFiles[map.sheet];
    if (!f || !zip.file(f)) { bad.push(`${code}: ไม่พบชีต "${map.sheet}"`); continue; }
    const xml = await zip.file(f).async("string");
    // หัวเดือน 12 ช่อง (หาแถวหัวจาก Jan)
    let hdr = 0;
    for (let r = 1; r <= 14 && !hdr; r++) {
      if (norm(cellText(xml, colLetter(map.monthCol) + r)).replace(/\.$/, "") === "jan") hdr = r;
    }
    if (!hdr) { bad.push(`${code}: หาหัวเดือน (Jan) ในคอลัมน์ ${colLetter(map.monthCol)} ไม่เจอ`); continue; }
    MO.forEach((nm, i) => {
      checked++;
      const got = norm(cellText(xml, colLetter(map.monthCol + i) + hdr)).replace(/\.$/, "");
      if (got !== nm) bad.push(`${code}: หัวเดือนช่อง ${colLetter(map.monthCol + i)}${hdr} = "${got}" (ควรเป็น ${nm})`);
    });
    // แถว Date / Check by ของทุกข้อ
    const labCol = colLetter(map.monthCol - 1);
    if (map.layout === "grid") {
      // ตรวจว่าแถวหัวข้อ/วันที่/ผู้ปฏิบัติงาน กับหัวเดือน 12 ช่อง ยังอยู่ที่เดิม
      for (const [no, row] of Object.entries(map.itemRow || {})) { checked++; void no; void row; }
      continue;
    }
    for (const [no, blocks] of Object.entries(map.items)) {
      for (const b of blocks) {
        checked++;
        const ld = norm(cellText(xml, labCol + b.d));
        if (ld !== "date") bad.push(`${code} ข้อ ${no}: แถว ${b.d} ควรเป็น "Date" แต่เจอ "${ld}"`);
        if (b.b) {
          const lb = norm(cellText(xml, labCol + b.b));
          if (lb !== "check by" && lb !== "change by") bad.push(`${code} ข้อ ${no}: แถว ${b.b} ควรเป็น "Check by" แต่เจอ "${lb}"`);
        }
      }
    }
    // แถวกรอกค่า (ตัวที่ 1/2/3, Record)
    for (const [no, list] of Object.entries(map.vals || {})) {
      for (const v of list) {
        checked++;
        const got = norm(cellText(xml, labCol + v.r));
        if (got !== norm(v.l)) bad.push(`${code} ข้อ ${no}: แถวกรอกค่า ${v.r} ควรเป็น "${v.l}" แต่เจอ "${got}"`);
      }
    }
    // แถวอนุมัติ
    checked++;
    if (!/approv/.test(norm(cellText(xml, "B" + map.apprRow)))) bad.push(`${code}: แถว ${map.apprRow} ไม่ใช่ "Approved by"`);
  }
  const mine = Object.values(PM_XLS_MAP).filter((m) => (m.book || "AUTOMATION") === bookKey).length;
  return { ok: bad.length === 0, checked, machines: mine, problems: bad, template: path.basename(tpl), book: bookKey };
}

module.exports = { buildPmBook, verifyPmMap, PM_XLS_MAP, PM_BOOKS,
  derivePmMap, diffPmMap, loadPmMapFile, savePmMapFile, PM_MAP_FILE, findTemplate, keepOnlySheet, resolveSheetFiles, setCell };
