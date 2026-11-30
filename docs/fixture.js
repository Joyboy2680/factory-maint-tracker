/* หน้า Fixture Maintenance — ใช้ได้หลายพื้นที่ (FIXTURE, BOSCH)
 * พื้นที่มาจาก ?zone= บน URL เหมือนหน้าอื่น ๆ · ไม่ใส่ = FIXTURE (ของเดิม)
 * ทุก fetch ต้องผ่าน withZone() ไม่งั้นจะไปอ่าน/เขียนข้อมูลของอีกพื้นที่
 *
 * ⚠ หน้าตาต้องเหมือนหน้า PM ของ AUTOMATION ทุกจุด — ใช้คลาส pm-* ชุดเดียวกันจาก style.css
 *   (.pm-item2 / .pm-mon-cell / .pm-tg / .pm-vals / .pm-sub / .pm-year-hint / .pmsum-*)
 *   ห้ามประดิษฐ์หน้าตาของตัวเอง ของ PM ผ่านการปรับหน้างานมาแล้ว ใช้ตามนั้นเลย
 *
 * ต่างจาก PM แค่ 2 อย่าง:
 *   1. fixture มี 814 ตัว เลือกด้วย "ค้นหา" ไม่ใช่ dropdown (คลาส fx-* ใน fixture.css)
 *   2. ผลตรวจเป็น O / X / - (ตามใบจริง) ไม่ใช่ติ๊ก "ทำแล้ว" + วันที่แบบ PM
 */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// shots.js เรียก escapeHtml() เป็น global — app.js มีอยู่แล้ว หน้านี้ต้องประกาศเอง
window.escapeHtml = esc;
const MONTHS_TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

let token = "";
try { token = sessionStorage.getItem("dcm_token") || ""; } catch {}
let curFx = null;
/* คีย์พิเศษของรูป "บันทึกเพิ่มเติม" — ต้องตรงกับที่ server คาดไว้ใน b.noteImages
 * ใช้ชื่อที่ชนกับเลขข้อจริงไม่ได้ (เลขข้อเป็น "2" หรือ "2.1" เสมอ) */
const NOTE_KEY = "__note";
/* กล้องของบันทึกเพิ่มเติมแยกเป็น "รายข้อ" แล้ว (4 ก.ย. 2026) — คีย์คือ NOTE_PRE + เลขข้อ
 * ยืมกลไก SHOTS ของ shots.js ที่คีย์เป็นสตริงอะไรก็ได้ จึงไม่ต้องแก้ shots.js เลย
 * ตอนบันทึกแปลงกลับเป็น body.noteShots = [{key, images}] ให้ server ผูกข้อให้แต่ละรูป
 * NOTE_KEY เดิม = กองรูปที่ "ไม่เจาะจงข้อ" ยังอยู่เหมือนเดิม */
const NOTE_PRE = "__note:";
/* กล้อง "รูปหลังแก้ไข" ของข้อที่ผิดปกติ (7 ก.ย. 2026) — คีย์คือ AFTER_PRE + เลขข้อ
 * ท่าเดียวกับ NOTE_PRE เป๊ะ: ยืมกลไก SHOTS ของ shots.js ที่คีย์เป็นสตริงอะไรก็ได้
 * รูปเดิมของข้อ (คีย์ = เลขข้อล้วน) กลายเป็น "รูปก่อนแก้ไข" โดยไม่ต้องย้ายข้อมูลอะไรเลย
 * ตอนบันทึกส่งเป็น item.imagesAfter ไปคู่กับ item.images */
const AFTER_PRE = "after:";
const afterKey = (k) => AFTER_PRE + k;
/* ปัญหารายข้อของแต่ละใบในแท็บ "รายการทั้งหมด" — id ใบ -> [{date,prob,fix,done}]
 * เก็บไว้นอก DOM เพราะข้อความยาว วางใน data-attribute แล้วหน้าจะบวม */
let RECPROBS = {};

/* ---------- ตัดสินค่าที่วัดได้ตามเกณฑ์ (4 ก.ย. 2026) ----------
 * **เกณฑ์มาจาก server ที่เดียว** (l.band) หน้าเว็บไม่แกะ spec/ชื่อข้อเอง
 * แกะสองที่ = สองกติกา เดี๋ยวสีที่เห็นกับผลตอนกดบันทึกไม่ตรงกัน
 * ⚠ ใช้ค่าที่ใบบอกมาตรง ๆ **ไม่มีการคิดเป็น %** — fixture แต่ละตัวขนาดไม่เท่ากัน
 * คืน "" = ตัดสินไม่ได้ · ok · warn (ถึงคิวเปลี่ยน) · ng (ผิดปกติ) */
function judgeVal(band, value) {
  if (!band) return "";
  const v = parseFloat(String(value == null ? "" : value).replace(/,/g, ""));
  if (!isFinite(v)) return "";
  if (band.kind === "count") return v < band.min ? "ok" : (v <= band.max ? "warn" : "ng");
  return (v >= band.min && v <= band.max) ? "ok" : "ng";
}
const isProbe = (l) => /จำนวนครั้งที่ใช้\s*Probe\s*Pin/i.test(String((l && l.name) || ""));
const fmtNum = (n) => Number(n).toLocaleString("en-US");

/* ---------- เลขที่ "ค้างไว้" จากเดือนก่อน (7 ก.ย. 2026) ----------
 * Probe Pin นับสะสม เดือนใหม่เปิดใบมาช่องว่าง หน้างานไม่รู้ว่ารอบก่อนนับไว้เท่าไร
 * server ส่ง l.carry มาให้ = ค่าล่าสุด "ก่อน" เดือนนี้ + เดือนที่เปลี่ยน Pin ล่าสุด (ถ้ามี)
 * โชว์ค้างไว้ทุกเดือนจนกว่าจะติ๊กเปลี่ยน — เปลี่ยนแล้วเลขเก่าไม่เกี่ยว จึงขึ้นว่าเริ่มนับใหม่
 * กดที่ป้าย = เติมเลขนั้นลงช่อง (ส่วนใหญ่เดือนนี้ก็นับต่อจากเลขเดิม ไม่ต้องพิมพ์ใหม่ทั้งก้อน) */
function carryChip(l) {
  const c = l && l.carry; if (!c) return "";
  const mo = (o) => `${MONTHS_TH[o.month - 1]} ${o.year + 543}`;
  const what = isProbe(l) ? "นับสะสมล่าสุด" : "ค่าครั้งก่อน";
  const st = c.v ? judgeVal(l.band, c.v) : "";
  const parts = [];
  /* โชว์เลขแบบมีลูกน้ำคั่นหลัก (60,000) ให้ตรงรูปแบบเดียวกับเกณฑ์ในชื่อข้อ "(65,000-75,000)"
   * แต่ตอนกดเติมลงช่องใช้ค่าดิบที่บันทึกไว้ ไม่ใช่เลขที่จัดรูปแล้ว */
  const shown = c.v && isFinite(+String(c.v).replace(/,/g, "")) && String(c.v).trim() !== ""
    ? fmtNum(+String(c.v).replace(/,/g, "")) : c.v;
  if (c.v) parts.push(`<b class="fx-carry-v" data-v="${esc(c.v)}" title="กดเพื่อเติมเลขนี้ลงช่อง">${esc(shown)}</b>`
    + ` <span class="fx-carry-when">(${mo({ year: c.year, month: c.month })})</span>`);
  if (c.repl) parts.push(`<span class="fx-carry-repl">🔧 เปลี่ยนล่าสุด ${mo(c.repl)}`
    + (c.v ? "" : " — เริ่มนับใหม่") + `</span>`);
  return `<div class="fx-carry ${st ? "fx-carry-" + st : ""}">⏳ ${what}: ${parts.join(" · ")}</div>`;
}
const lineByKey = (key) => ((curFx && curFx.lines) || []).find((l) => l.key === String(key));

/* ---------- ข้อความตั้งต้นของ "ปัญหาที่พบ / การแก้ใข" (4 ก.ย. 2026) ----------
 * ⚠ ต้องตรงกับ autoProblemText()/autoFixText() ฝั่ง server เป๊ะ — สองที่คิดคนละแบบเมื่อไร
 *   ข้อความในใบ Excel กับที่คนเห็นบนจอจะไม่ตรงกัน แล้วไม่มีใครรู้ว่าอันไหนถูก
 * l.short = ชื่อข้อที่ตัดวงเล็บเกณฑ์ออกแล้ว server ส่งมาให้ (จะได้ไม่ต้องตัดเองสองที่)
 * คืน "" = ข้อนี้ไม่มีปัญหา ไม่ต้องกางช่องให้กรอก */
function autoProblem(l, it) {
  if (!l || !it) return "";
  const nm = l.short || l.name || "";
  if (it.result === "X") return `${nm}: ผิดปกติ`;
  const st = judgeVal(l.band, it.value);
  if (st === "ng" || st === "warn") {
    const ref = l.spec ? `มาตรฐาน ${l.spec}` : `เกณฑ์ ${fmtNum(l.band.min)}-${fmtNum(l.band.max)}`;
    return `${nm} = ${it.value} ` + (st === "warn" ? `(ถึงคิวเปลี่ยน · ${ref})` : `(นอกเกณฑ์ · ${ref})`);
  }
  if (it.replaced) return `${nm}: ถึงกำหนดเปลี่ยน ${isProbe(l) ? "Probe Pin" : "Guide Pin"}`;
  return "";
}
const autoFix = (l, it) => (it && it.replaced
  ? `เปลี่ยน ${isProbe(l) ? "PROBE PIN" : "GUIDE PIN"} แล้ว` : "");

/* "ข้อความนี้ระบบเป็นคนเติมไว้ใช่ไหม" — ใช้กับใบเก่าที่บันทึกไว้ตอนบั๊ก (ก่อน 9 ก.ย. 2026)
 * ใบพวกนั้นมีข้อความค้างอยู่ทั้งที่ข้อกลับเป็นปกติแล้ว และไม่มีธง dataset.auto ติดมาด้วย
 * ⚠ เทียบกับสำนวนของ autoProblem()/autoFix() เป๊ะ ๆ เท่านั้น — ของที่คนพิมพ์เองห้ามแตะ
 * ⚠ ไม่ใช้ RegExp เพราะชื่อ fixture จริงมีทั้งวงเล็บและจุด ต้อง escape แล้วพลาดง่าย */
function looksAutoProb(l, text) {
  const t = String(text || "").trim();
  const nm = (l && (l.short || l.name)) || "";
  if (!t || !nm) return false;
  if (t === `เปลี่ยน PROBE PIN แล้ว` || t === `เปลี่ยน GUIDE PIN แล้ว`) return true;
  if (t === `${nm}: ผิดปกติ`) return true;
  if (t === `${nm}: ถึงกำหนดเปลี่ยน Probe Pin`) return true;
  if (t === `${nm}: ถึงกำหนดเปลี่ยน Guide Pin`) return true;
  if (t.indexOf(`${nm} = `) !== 0) return false;
  const tail = t.slice(nm.length + 3);
  return tail.slice(-1) === ")"
    && (tail.indexOf("(นอกเกณฑ์ · ") > 0 || tail.indexOf("(ถึงคิวเปลี่ยน · ") > 0);
}

/* อ่านค่าที่กรอกอยู่ของแถวหนึ่ง (ไม่รวมรูป) — ใช้ตัดสินว่าข้อนั้นมีปัญหาไหม */
function rowItem(row) {
  const v = row.querySelector(".fx-in-val");
  const sym = row.querySelector(".fx-in-sym:checked");
  const rp = row.querySelector(".fx-in-repl");
  return { key: row.dataset.key, value: v ? v.value.trim() : "",
    result: sym ? sym.value : "", replaced: !!(rp && rp.checked) };
}

/* กาง/หุบช่อง "ปัญหาที่พบ + การแก้ใข" ของแถวหนึ่ง แล้วเติมข้อความตั้งต้นให้
 * ⚠ เติมทับได้เฉพาะตอนที่ช่องยังว่าง หรือยังเป็นข้อความที่ระบบเติมไว้รอบก่อน
 *   (จำไว้ที่ dataset.auto) — ถ้าคนพิมพ์แก้เองแล้ว ห้ามเขียนทับเด็ดขาด */
/* `initial` = กำลังวาดใบตอนเปิด ไม่ใช่คนกดอะไร
 * ⚠ ตอนเปิดใบ **ห้ามติ๊ก "แก้เสร็จแล้ว" ให้อัตโนมัติ** — ใบเก่าที่เปลี่ยน Pin ไปเมื่อเดือนที่แล้ว
 *   มี replaced:true ติดมาอยู่แล้ว ถ้าติ๊กให้ตอนเปิด คนที่แค่เข้ามาแก้คำผิดจะบันทึกไม่ได้
 *   เพราะโดนสั่งให้ถ่าย "รูปหลังแก้ไข" ของงานที่ทำเสร็จไปแล้วเป็นเดือน = ถ่ายไม่ได้จริง
 *   ติ๊กให้เฉพาะตอนที่คนกดติ๊ก "เปลี่ยน Pin แล้ว" เองในรอบนี้เท่านั้น */
function syncItemProblem(row, initial) {
  const box = row.querySelector(".fx-prob"); if (!box) return;
  const l = lineByKey(row.dataset.key) || {};
  const it = rowItem(row);
  const auto = autoProblem(l, it);
  row.classList.toggle("fx-item-bad", !!auto);
  /* ย้อมทั้งข้อให้เห็นตั้งแต่กวาดตา (หน้างานสั่ง 7 ก.ย. 2026) — เดิมข้อที่ติ๊ก X
   * เขียวเหมือนข้อปกติ เพราะ .pm-item-done ย้อมเขียวให้ทุกข้อที่ "กรอกแล้ว"
   * มีแค่ปุ่ม X ที่แดง เลื่อนผ่านเร็ว ๆ แยกไม่ออกว่าข้อไหนผิด
   * แดง = ติ๊ก X หรือค่าหลุดเกณฑ์ · เหลือง = ถึงคิวเปลี่ยน/เปลี่ยน Pin แล้ว
   * (ใช้ภาษาสีเดียวกับแถบเกณฑ์ค่าที่วัดได้ ไม่คิดสีใหม่) */
  row.classList.toggle("fx-item-ng",
    it.result === "X" || judgeVal(l.band, it.value) === "ng");
  const bl = row.querySelector(".fx-before-lbl");
  const p = box.querySelector(".fx-in-prob");
  const fx = box.querySelector(".fx-in-fix");
  /* ---------- ข้อกลับมาปกติแล้ว ข้อความที่ระบบเติมไว้ต้องหายตามไปด้วย (9 ก.ย. 2026) ----------
   * เดิมกล่องแค่ "หุบ" ไป แต่ข้อความยังนอนอยู่ในช่อง แล้ว collect() ส่งขึ้นไปทุกครั้งที่บันทึก
   * = ข้อที่ติ๊ก X แล้วติ๊กกลับเป็นปกติ ยังถูกบันทึกว่า "ผิดปกติ" ติดไปลงใบ Excel แบบไม่มีใครเห็น
   * (ใบ Daily/PM เจอบั๊กเดียวกันแต่แสดงผลออกมาเป็นกล่องแดงค้าง — หน้างานเห็นก่อน)
   * ลบได้เฉพาะข้อความที่ยัง **ตรงกับที่ระบบเติมไว้เป๊ะ** (จำที่ dataset.auto) หรือใบเก่าที่
   * บันทึกไว้ตอนบั๊กซึ่งข้อความเป็นสำนวนของระบบ (looksAutoProb) และต้องไม่มีงานตามหลังค้างเลย */
  if (!auto) {
    const dn0 = box.querySelector(".fx-in-done");
    const nAfter = (shotsFor("fixture", afterKey(row.dataset.key)) || []).length;
    const sysTxt = (el) => el && el.value.trim()
      && (el.value.trim() === String(el.dataset.auto || "").trim()
        || looksAutoProb(l, el.value));
    if (!(dn0 && dn0.checked) && !nAfter) {
      if (sysTxt(fx)) { fx.value = ""; delete fx.dataset.auto; }
      if (!(fx && fx.value.trim()) && sysTxt(p)) { p.value = ""; delete p.dataset.auto; }
    }
    autoTickDone(row, initial);
    /* เหลือของที่คนกรอกเองอยู่ = ยังต้องโชว์กล่อง ห้ามหุบทิ้ง
     * (เดิมหุบทุกกรณี ข้อความที่คนพิมพ์เลยหายไปจากจอ แต่ยังถูกส่งขึ้นไปตอนบันทึก
     *  = บนจอไม่มีอะไร แต่ในใบ Excel มี "ปัญหาที่พบ" โผล่มา ไม่มีใครรู้ว่ามาจากไหน)
     * กติกาเดียวกับใบ Daily/PM (probSync ของ prob.js) */
    const has = !!(p.value.trim() || fx.value.trim() || (dn0 && dn0.checked) || nAfter);
    box.classList.toggle("hidden", !has);
    if (bl) bl.classList.toggle("hidden", !has);
    syncAfterShot(row);
    return;
  }
  box.classList.remove("hidden");
  // ป้าย "รูปก่อนแก้ไข" บนกล้องเดิม — โผล่เฉพาะข้อที่ผิดปกติ ข้อปกติมีกล้องชุดเดียวไม่ต้องมีป้าย
  if (bl) bl.classList.remove("hidden");
  if (p && (!p.value.trim() || p.value === p.dataset.auto)) { p.value = auto; p.dataset.auto = auto; }
  const af = autoFix(l, it);
  if (fx && af && (!fx.value.trim() || fx.value === fx.dataset.auto)) { fx.value = af; fx.dataset.auto = af; }
  autoTickDone(row, initial);
  syncAfterShot(row);
}

/* ติ๊ก "✅ แก้เสร็จแล้ว" ให้อัตโนมัติเมื่อ (ก) ติ๊กเปลี่ยน Pin หรือ (ข) กรอก "การแก้ใข" แล้ว
 * หน้างานสั่ง 7 ก.ย. 2026: *"ข้ออื่นที่ผิดปกติจะรู้ได้ไงว่าแก้เสร็จ — ถ้าใส่การแก้ไข
 * ก็ให้เติมวันที่แก้อัตโนมัติเหมือน GUIDE PROBE ออกมาใน EXCEL"* — เดิมข้อที่ไม่ใช่ Pin
 * ต้องไล่ติ๊กเองทีละข้อ ลืมเมื่อไรคอลัมน์ "วันที่แก้ใขเสร็จ" ในใบก็ว่างทั้งที่ซ่อมไปแล้ว
 *
 * ⚠ ติ๊กให้ **ครั้งเดียว** (จำที่ dataset.auto) ปลดเองแล้วห้ามติ๊กกลับ —
 *   เคส "รออะไหล่" คือกรอกการแก้ใขไว้แต่ยังไม่เสร็จ ต้องปลดติ๊กได้และต้องอยู่ทน
 * ⚠ ตอนเปิดใบ (initial) **ห้ามติ๊กให้** แค่จำว่าเคยติ๊กแล้ว — ใบเก่ามี fix/replaced ติดมาอยู่แล้ว
 *   ถ้าติ๊กให้ตอนเปิด คนที่เข้ามาแก้คำผิดจะโดนสั่งถ่าย "รูปหลังแก้ไข" ของงานที่เสร็จไปเป็นเดือน */
function autoTickDone(row, initial) {
  const box = row.querySelector(".fx-prob"); if (!box) return;
  const dn = box.querySelector(".fx-in-done"); if (!dn) return;
  const fx = box.querySelector(".fx-in-fix");
  const want = !!(rowItem(row).replaced || (fx && fx.value.trim()));
  if (initial) { if (want) dn.dataset.auto = "1"; return; }
  if (want && dn.dataset.auto !== "1") { dn.checked = true; dn.dataset.auto = "1"; }
  if (!want) { dn.checked = false; delete dn.dataset.auto; }   // ลบข้อความทิ้ง = ยังไม่เสร็จ
}

/* กล้อง "รูปหลังแก้ไข" โผล่ต่อเมื่อติ๊ก "แก้เสร็จแล้ว" — ไม่ติ๊กก็ไม่ต้องมีอะไรให้รกใบ
 * ⚠ ถ้ามีรูปติดอยู่แล้วต้องโชว์เสมอ แม้จะปลดติ๊กไปแล้ว ไม่งั้นรูปหายเงียบทั้งบนจอ
 *   และตอนกดบันทึก (บทเรียนเดียวกับกลุ่มรูปในบันทึกเพิ่มเติม) */
function syncAfterShot(row) {
  const box = row.querySelector(".fx-after"); if (!box) return;
  const dn = row.querySelector(".fx-in-done");
  const has = (shotsFor("fixture", afterKey(row.dataset.key)) || []).length;
  box.classList.toggle("hidden", !((dn && dn.checked) || has));
  const need = !!(dn && dn.checked && !has);
  box.classList.toggle("fx-after-need", need);
  const lbl = box.querySelector(".fx-shot-lbl");
  if (lbl) lbl.textContent = need ? "📷 รูปหลังแก้ไข — ยังไม่ได้แนบ" : "📷 รูปหลังแก้ไข";
}
/* ⚠ ส่ง initial=true เสมอ — ตัวนี้เรียกตอน "เปิดใบ" อย่างเดียว (ดูหมายเหตุใน syncItemProblem)
 * forEach ส่ง index มาเป็น argument ที่ 2 ด้วย จึงต้องห่อ ไม่ใช่ส่งฟังก์ชันตรง ๆ */
const syncAllProblems = () =>
  $("fxChecklist").querySelectorAll(".pm-item2").forEach((row) => syncItemProblem(row, true));
let searchTimer = null;
let currentRole = "guest";
let me = { name: "", displayName: "" };
/* ชื่อที่ลงในใบเช็ค — **ต้องส่งขึ้น server ทุกครั้งที่บันทึก/อนุมัติ**
 * server เขียนไว้ว่า `who = b.user_name || u.username` ถ้าไม่ส่ง จะได้ username
 * ซึ่งคนหน้างานสมัครด้วยเลขพนักงาน ใบเลยขึ้นเป็นเลขล้วน (หน้างานทัก 10 ก.ย. 2026)
 * ⚠ อย่าใช้ me.name เฉย ๆ — displayName คือชื่อจริงจากทะเบียนพนักงาน (Name_List)
 *   หรือชื่อที่หัวหน้าตั้งให้ · ไม่มีทั้งคู่ค่อยตกมาเป็น username ตามเดิม */
const myName = () => me.displayName || me.name || "";
let myUser = null;                       // user เต็ม ๆ จาก pubUser() — ใช้ตัดสินว่าแก้พื้นที่นี้ได้ไหม

/* ---------- อ่านได้ทุกพื้นที่ แก้ได้เฉพาะพื้นที่ตัวเอง (4 ก.ย. 2026) ----------
 * ยกมาจาก myZones()/zoneReadOnly()/renderZoneWarn() ใน public/app.js ทั้งดุ้น — **ห้ามคิดกติกาใหม่**
 * ก่อนหน้านี้หน้า Fixture ไม่มีตัวนี้เลย: คน AUTOMATION/SIS/BOSCH และ guest เปิดใบได้
 * กรอกครบ 60 ช่อง ถ่ายรูป 22 ปุ่ม แล้วโดน server ตีกลับตอนกดบันทึก = เสียงานทั้งใบ
 * (พบตอนจำลอง 100 คน 4 ก.ย. 2026) · server ยังเป็นตัวตัดสินจริงเหมือนเดิม ตรงนี้แค่บอกล่วงหน้า */
function myZones() {
  return (myUser && myUser.zones && myUser.zones.length) ? myUser.zones
    : (myUser && myUser.zone ? [myUser.zone] : []);
}
function zoneReadOnly() {
  if (!myUser) return false;
  if (currentRole === "guest") return true;          // ผู้เยี่ยมชม = ดูได้อย่างเดียวทุกพื้นที่
  if (myUser.allZones) return false;                 // ผู้ดูแล / คนที่ติ๊ก "ทุกพื้นที่" (หัวหน้าไม่ได้อัตโนมัติแล้ว 28 ก.ย. 2026)
  if (!ZONE) return false;                           // ไม่ได้ระบุพื้นที่ = พื้นที่ตั้งต้น ปล่อยผ่าน
  return !myZones().includes(ZONE);
}
/* แถบเตือนหัวหน้าเช็ค — ใช้คลาส .zone-warn ชุดเดียวกับหน้า Daily (admin.css) */
function renderZoneWarn() {
  const ro = zoneReadOnly();
  document.body.classList.toggle("fx-readonly", ro);   // ซ่อนปุ่มบันทึก/กล้อง (fixture.css)
  let bar = $("zoneWarn");
  if (!ro) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement("div"); bar.id = "zoneWarn"; bar.className = "zone-warn";
    const host = $("fxApp") || document.querySelector("main");
    if (host) host.insertAdjacentElement("afterbegin", bar);
  }
  const zs = myZones();
  bar.innerHTML = currentRole === "guest"
    ? `👁️ <b>ดูได้อย่างเดียว</b> — บัญชีผู้เยี่ยมชมยังบันทึกผลการตรวจไม่ได้
       <span class="zw-hint">ถ้าต้องเช็คงานจริง ให้ผู้ดูแลระบบอนุมัติบัญชีเป็นสมาชิกก่อน</span>`
    : `👁️ <b>ดูได้อย่างเดียว</b> — บัญชีนี้เป็นสมาชิกของ <b>${esc(zs.join(" / ") || "-")}</b>
       จึงบันทึก/แก้ข้อมูลของ <b>${esc(ZONE)}</b> ไม่ได้
       <span class="zw-hint">ถ้าต้องทำงานที่นี่ด้วย ให้ผู้ดูแลระบบย้ายพื้นที่ให้ หรือเลื่อนเป็นหัวหน้า</span>`;
}

/* พื้นที่ของหน้านี้ — อ่านจาก ?zone= ครั้งเดียวตอนโหลด (หน้านี้ไม่มีตัวสลับพื้นที่ในตัว
 * เข้ามาจากการ์ดหน้าแรกซึ่งพ่วง ?zone= มาให้อยู่แล้ว) */
const ZONE = (new URLSearchParams(location.search).get("zone") || "").toUpperCase();
/* ต่อ zone ให้ทุก url ของ /api/fixture/* — แพตเทิร์นเดียวกับ withZone() ใน public/spare.js */
const withZone = (url) => (!ZONE ? url : url + (url.includes("?") ? "&" : "?") + "zone=" + encodeURIComponent(ZONE));

/* ---------- เข้ามาจากป้าย QR ที่ติดหน้า fixture ----------
 * ป้ายฝังลิงก์ /fixture?zone=<ZONE>&f=<เลข>&k=<โทเคน> — โครงเดียวกับ QR ของเครื่อง (?m=&k=)
 * ส่องด้วยกล้องมือถือแล้วเปิดใบตัวนั้นได้เลย ไม่ต้องพิมพ์รหัส และป้ายไม่ได้ประกาศรหัสจริง
 * ให้ใครเดินผ่านอ่าน (โทเคนเป็นคนละตัวกับรหัสที่คนพิมพ์)
 *
 * ⚠ กล้องในหน้าเว็บสแกนเองไม่ได้ตราบใดที่ยังเป็น http — getUserMedia ถูกบล็อก
 *   ทางที่ใช้จริงคือส่องด้วยแอปกล้องของเครื่องแล้วให้มันเปิดลิงก์นี้ (เหมือนฝั่ง Daily)
 *   ดู docs/https-camera.md */
const QR = (() => {
  const p = new URLSearchParams(location.search);
  return { fixture: p.get("f") || "", key: p.get("k") || "" };
})();

/* ⚠ ต้องอ่าน HTTP status ด้วย — ของเดิมคืนแต่ body ทำให้แยก "หมดเวลาเข้าใช้" (401)
 * ออกจาก "ไม่มีสิทธิ์" (403) ไม่ได้เลย คนที่ session หมดอายุกลางใบเลยเห็นข้อความผิดสาเหตุ
 * ติด _status ไว้บน object ที่คืน ผู้เรียกเดิมที่ไม่สนใจก็ใช้ได้เหมือนเดิมทุกอย่าง */
async function api(url, opt = {}) {
  const o = Object.assign({ headers: {} }, opt);
  if (token) o.headers["x-auth-token"] = token;
  const r = await fetch(url, o);
  let j = null;
  try { j = await r.json(); } catch { return null; }
  if (j && typeof j === "object") { try { j._status = r.status; } catch {} }
  return j;
}

/* ---------- ต่ออายุ session ระหว่างใบเปิดอยู่ (4 ก.ย. 2026) ----------
 * บัญชีที่ไม่ใช่ผู้ดูแลระบบหมดอายุเมื่อไม่ได้ยิงคำขอนาน 30 นาที และหน้านี้ไม่เคยยิงเองเลย
 * การเดินวัด Guide Pin 5 ตัว + ถ่ายรูปทีละข้อบนมือถือ ใช้เวลาเกิน 30 นาทีได้สบาย
 * แล้วพอกดบันทึกก็เสียใบทั้งใบ (พิสูจน์แล้วตอนจำลอง 4 ก.ย. 2026)
 * ⚠ ยิงเฉพาะตอน "ใบเปิดอยู่" เท่านั้น — ไม่ใช่ทั้งวัน ไม่งั้นจอที่เปิดค้างทิ้งไว้
 *   จะไม่มีวันหมดอายุเลย ซึ่งผิดเจตนาของกติกา auto-logout */
let keepAliveTimer = null;
function startKeepAlive() {
  stopKeepAlive();
  keepAliveTimer = setInterval(() => {
    if (!curFx || !token) return stopKeepAlive();
    api("/api/auth/me");            // แค่แตะให้ server เลื่อน lastSeen ไม่สนผลลัพธ์
  }, 5 * 60 * 1000);
}
function stopKeepAlive() { if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null; } }

/* ---------- ล็อกอินใหม่ "ในที่" โดยไม่ปิดใบทิ้ง (4 ก.ย. 2026) ----------
 * ⚠ ห้ามเรียก showLogin() ตอนที่ใบเปิดค้างอยู่ — มันซ่อน #fxApp ทั้งก้อน ใบและรูปที่
 *   กรอกมาทั้งชั่วโมงหายทันที ซึ่งคือปัญหาที่กำลังแก้อยู่พอดี
 * ยืมกล่อง askCode() มาถามชื่อ+รหัส แล้วเปลี่ยน token ในตัวแปรเฉย ๆ
 * คืน true = ล็อกอินใหม่สำเร็จ ผู้เรียกยิงงานเดิมซ้ำได้เลย */
async function reloginInPlace() {
  let ok = false;
  const code = await askCode({
    icon: "⏱️", title: "หมดเวลาเข้าใช้งาน",
    subject: me.name ? `บัญชี ${me.name}` : "",
    hint: "ใส่รหัสผ่านอีกครั้งเพื่อบันทึกต่อ — ใบที่กรอกไว้ยังอยู่ครบ ไม่ต้องกรอกใหม่",
    placeholder: "รหัสผ่าน", okText: "เข้าสู่ระบบแล้วบันทึกต่อ",
    errText: "ชื่อหรือรหัสไม่ถูกต้อง",
    verify: async (pw) => {
      const r = await api("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: me.name, password: pw }) });
      if (r && r.ok) { setSession(r.token, r.user); ok = true; return true; }
      return false;
    },
  });
  return ok && !!code;
}
const period = () => ({ year: +$("fxYear").value, month: +$("fxMonth").value });

/* ---------- รหัสเข้าใช้ (กติกาเดียวกับรหัสเครื่องของ Daily) ----------
 * จำไว้ 5 นาทีเท่ากับฝั่ง Daily (PASSCODE_TTL ใน app.js) — เดินเช็คหลายตัวติดกันจะได้ไม่ต้อง
 * พิมพ์ซ้ำทุกใบ แต่ถ้าวางเครื่องทิ้งไว้ก็หมดอายุเอง
 * เก็บแค่ในตัวแปร ไม่ลง localStorage — ปิดแท็บแล้วต้องใส่ใหม่ */
const PASS_TTL = 5 * 60 * 1000;
/* จำ "รหัสที่ผ่านแล้ว" แยกราย fixture — รหัสเป็นของใครของมัน (สุ่มรายตัวเหมือนเครื่อง
 * ใน AUTOMATION/SIS) จำรวมกันตัวเดียวไม่ได้ เดี๋ยวใส่รหัสตัวหนึ่งแล้วเปิดได้ทั้ง 814 ตัว
 * แพตเทิร์นเดียวกับ sessionPasscodes ใน app.js ที่คีย์ด้วยรหัสเครื่อง */
let passOK = {};                         // { <fixture id>: {code, time} }
let passRequired = false;                // เพิ่งถาม server มาว่าตัวที่กำลังเปิดต้องใส่ไหม
const passGet = (id) => {
  const p = passOK[id];
  if (!p) return null;
  if (Date.now() - p.time > PASS_TTL) { delete passOK[id]; return null; }
  return p.code;
};
const passSet = (id, code) => { passOK[id] = { code, time: Date.now() }; };
const passClear = () => { passOK = {}; };

/* คืน true เมื่อ "ผ่านด่านแล้ว" (ไม่ต้องใส่รหัส หรือใส่ถูกแล้ว) · false = ผู้ใช้กดยกเลิก */
async function ensurePass(fxNo) {
  /* ⚠ ต้องส่ง fixture ไปด้วยเสมอ — รหัสมีได้ 2 ระดับ (รายตัว FX:<id> ชนะ รายพื้นที่ FX:<ZONE>)
   * ถามลอย ๆ โดยไม่บอกว่า fixture ไหน server จะเห็นแค่รหัสระดับพื้นที่ ถ้าตั้งไว้แต่รหัสรายตัว
   * (ซึ่งเป็นกรณีปกติหลังกด "สุ่มรหัสรายตัว") จะได้ required=false แล้วปล่อยเข้าเลย = ด่านหลุด
   * และ **ถามใหม่ทุก fixture** ไม่แคชข้ามตัว เพราะคนละตัวคนละรหัส */
  const st = await api(withZone("/api/fixture/passcode" + (fxNo ? "?fixture=" + encodeURIComponent(fxNo) : "")));
  passRequired = !!(st && st.required);
  if (!passRequired) return true;
  if (passGet(fxNo)) return true;                 // ตัวนี้เพิ่งใส่รหัสผ่านไปไม่ถึง 5 นาที
  /* มาจาก QR — โทเคนในลิงก์ใช้แทนรหัสได้เลย ตรวจกับ server ก่อนค่อยผ่าน
   * (ตรวจครั้งเดียว ถ้าโทเคนใช้ไม่ได้ก็ตกไปถามรหัสตามปกติ) */
  if (QR.key) {
    const r = await api(withZone("/api/fixture/passcode/verify"), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fixture: fxNo || QR.fixture, code: QR.key }),
    });
    if (r && r.ok) { passSet(fxNo || QR.fixture, QR.key); return true; }
  }
  const code = await askCode({
    title: "ถ่ายรูป QR ที่ติดหน้า fixture",
    icon: "\u{1F4F7}",
    subject: fxNo ? "Fixture " + fxNo : "",
    hint: "กดปุ่มแล้วถ่ายรูป QR ให้เต็มกรอบ ระบบอ่านรหัสจากรูปให้เอง",
    scan: true,
    /* qrFirst = ซ่อนช่องกรอกรหัส (หน้างานสั่ง 10 ก.ย. 2026 "ไม่มีใครรู้รหัสเลย")
     * ป้าย QR ของ fixture ทุกตัวพิมพ์ได้จาก ALL_QR/fixture/html/*.html อยู่แล้ว */
    qrFirst: true,
    verify: async (c) => {
      const r = await api(withZone("/api/fixture/passcode/verify"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fixture: fxNo || "", code: c }),
      });
      return !!(r && r.ok);
    },
  });
  if (code === null) return false;
  passSet(fxNo, code);
  return true;
}
/* หน้าจอไม่แสดง "รอบ" แล้ว (หน้างานสั่งเอาออก 3 ก.ย. 2026) — คืนค่าว่างเสมอ = ไม่กรองรอบ
 * ตั้งใจไม่รื้อจุดที่เรียกใช้ทิ้ง: ฝั่ง server ยังรับ ?week= อยู่ครบทุก route และข้อมูล f.week
 * ยังอยู่ใน fixtures.json (ป้าย QR ยังพิมพ์ WEEK ติดไปด้วย) จะเปิดกลับมาก็แค่แก้บรรทัดนี้ */
const weekVal = () => "";
let fxStatus = "";                 // แถบกรองสถานะ: "" = ทั้งหมด · ok / part / none

/* ---------- หัวเรื่อง/ลิงก์กลับ ตามพื้นที่ ----------
 * ชื่อพื้นที่มาจาก /api/zones (แหล่งเดียวกับหน้าแรก) จะได้ไม่ต้องมีรายชื่อซ้ำในหน้านี้ */
async function applyZoneLabel() {
  if (!ZONE) return;
  $("fxBack").href = "/?zone=" + encodeURIComponent(ZONE);
  const zs = await api("/api/zones") || [];
  const z = (Array.isArray(zs) ? zs : zs.zones || []).find((x) => x.code === ZONE);
  const nm = (z && (z.nameTh || z.name)) || ZONE;
  // พื้นที่ที่ชื่อมีคำว่า Fixture อยู่แล้ว (พื้นที่ FIXTURE เอง) ไม่ต้องต่อท้ายซ้ำ
  //   -> "Bosch Fixture" แต่ "Fixture" เฉย ๆ ไม่ใช่ "Fixture Fixture"
  const head = /fixture/i.test(nm) ? nm : nm + " Fixture";
  $("fxHead").textContent = head;
  document.title = head + " Maintenance";
}

/* ---------- ตัวเลือก ปี / เดือน / รอบ ---------- */
async function buildFilters() {
  const now = new Date();
  for (let i = now.getFullYear(); i >= now.getFullYear() - 3; i--) {
    $("fxYear").insertAdjacentHTML("beforeend", `<option value="${i}">${i + 543}</option>`);
  }
  MONTHS_TH.forEach((nm, i) => $("fxMonth").insertAdjacentHTML("beforeend", `<option value="${i + 1}">${nm}</option>`));
  $("fxYear").value = String(now.getFullYear());
  $("fxMonth").value = String(now.getMonth() + 1);

  // ไม่มีตัวเลือก "รอบ" บนหน้าจอแล้ว จึงไม่ต้องเรียก /api/fixture/weeks (route ยังอยู่)
  const reload = () => { fxResetPage(); loadSummary(); if (fxView === "rec") loadRecords(); else search(); };
  $("fxYear").onchange = reload;
  $("fxMonth").onchange = reload;
}

/* ---------- แถบสรุป (คลาสเดียวกับ #pmSummary) ---------- */
async function loadSummary() {
  const p = period();
  const s = await api(withZone(`/api/fixture/summary?year=${p.year}&month=${p.month}` + (weekVal() ? `&week=${weekVal()}` : "")));
  if (!s) return;
  const card = (cls, num, label, sub) =>
    `<div class="pmsum-card ${cls}"><div class="pmsum-num">${num}</div>
      <div class="pmsum-label">${label}</div>${sub ? `<div class="pmsum-sub">${sub}</div>` : ""}</div>`;
  $("fxSummary").innerHTML =
    `<div class="pmsum-head">${MONTHS_TH[s.month - 1]} ${s.year + 543} — ทั้งหมด ${s.total} ตัว</div>
     <div class="pmsum-grid">
       ${card("ok", s.done, "เช็คครบแล้ว")}
       ${card("", s.partial, "ยังไม่ครบ", "เปิดใบไว้แต่ยังกรอกไม่หมด")}
       ${card("", s.none, "ยังไม่เริ่ม")}
       ${card("", s.waitApprove || 0, "รอหัวหน้าอนุมัติ", "เช็คครบแล้วแต่ยังไม่มีคนอนุมัติ")}
       ${card(s.ng ? "bad" : "", s.ng, "ข้อที่ผิดปกติ", s.ng ? "ต้องตามแก้" : "")}
     </div>`;
}

/* ---------- การ์ด: เช็คล่าสุดเมื่อไหร่ · ใครเช็ค · รอบหน้าเมื่อไหร่ ----------
 * fixture เช็คเดือนละครั้ง หน้างานจึงอยากเห็น "รอบหน้าประมาณวันไหน" ไม่ใช่แค่ครบ/ไม่ครบ
 * รอบหน้า = วันเดิมของเดือนถัดไป ถึง +7 วัน (เป็นช่วง ไม่ใช่วันเดียว เพราะเดินเช็คทั้งรอบ
 * ใช้เวลาหลายวัน) — ตรงกับที่หน้างานอธิบายมา "เช็ควันที่ 3/9 เช็ครอบหน้าวันที่ 3-10/10"
 * ⚠ ต้องบวกเดือนบนสำเนาของวันที่ ไม่ใช่ตัวเดิม และเผื่อเดือนหน้าที่ไม่มีวันที่ 31 ด้วย */
/* ตัวย่อเดือนอังกฤษ — หน้างานขอ "3-10 OCT" แทน "3-10/10"
 * เพราะ 3-10/10 อ่านแล้วงงว่าเลข 10 ตัวหลังคือวันที่หรือเดือน */
const MON_EN = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const dISO = (iso) => { const d = new Date(iso + "T00:00:00"); return isNaN(d) ? null : d; };
const dayMon = (d) => `${d.getDate()} ${MON_EN[d.getMonth()]}`;
/* ช่วงกำหนดเช็คครั้งหน้า — server ส่ง { from, to } มาให้แล้ว หน้าเว็บแค่จัดรูปแบบ
 *   เดือนเดียวกัน  -> "3-10 OCT"
 *   คร่อมเดือน     -> "28 OCT - 4 NOV" */
function dueText(due) {
  if (!due) return "";
  const a = dISO(due.from), b = dISO(due.to);
  if (!a || !b) return "";
  return a.getMonth() === b.getMonth()
    ? `${a.getDate()}-${b.getDate()} ${MON_EN[a.getMonth()]}`
    : `${dayMon(a)} - ${dayMon(b)}`;
}
/* บรรทัดกลางการ์ด — ใบล่าสุดค้างข้ามเดือนจนกว่าจะมีใบใหม่ (server หาให้แล้วใน f.last) */
/* ---------- บรรทัด PROBE PIN บนการ์ด (7 ก.ย. 2026) ----------
 * หน้างานสั่ง: "PROBE PIN ในการ์ดอ่ะ ใส่ให้หน่อย" — เดิมต้องเปิดใบทีละตัวถึงจะเห็นเลขนับสะสม
 * server ส่ง f.pin = { no, v, when, repl, st } มาให้ (ดู pinOf() ใน fixture.js)
 * สีตามเกณฑ์ของเลขนั้นเอง: เขียว = ยังไม่ถึงคิว · เหลือง = ถึงคิวเปลี่ยน · แดง = เลยเกณฑ์แล้ว
 * ไม่มีข้อ Probe Pin ในใบ หรือยังไม่เคยกรอกเลย = ไม่ต้องมีบรรทัดนี้ */
function pinLine(pin) {
  if (!pin || (!pin.v && !pin.repl)) return "";
  const p = period();
  const bits = [];
  if (pin.v) {
    const raw = String(pin.v).replace(/,/g, "");
    const shown = esc(isFinite(+raw) && raw !== "" ? fmtNum(+raw) : pin.v);
    /* ต่อท้ายด้วยเพดานของเกณฑ์ "50,000/100,000" (หน้างานสั่ง 10 ก.ย. 2026)
     * เลขนับสะสมลอย ๆ ไม่บอกอะไรถ้าไม่รู้ว่าเต็มที่เท่าไร — ต้องเปิดใบไปอ่านชื่อข้อเอง
     * เพดาน = band.max = ตัวบนของวงเล็บในชื่อข้อ เช่น "(95,000-100,000)" -> 100,000
     * ⚠ ใบที่พิมพ์เกณฑ์ไว้ไม่ครบ/ผิดรูปแบบ server จะไม่ส่ง band มา (21 ข้อ ณ 4 ก.ย. 2026)
     *   กรณีนั้น**โชว์เลขเปล่าเหมือนเดิม** ห้ามเดาเพดานเอง กติกาเดียวกับที่ไม่ตัดสินสี
     * ⚠ ต้องอยู่ใน bits ตัวเดียวกับเลข ไม่ใช่แยกเป็นอีกตัว — .fx-card-pin เป็น flex gap 4px
     *   แยกเมื่อไรจะกลายเป็น "50,000 / 100,000" มีช่องว่างคั่น อ่านเป็นคนละเลข */
    const bmax = pin.band && isFinite(+pin.band.max) ? +pin.band.max : null;
    bits.push(bmax === null ? `<b>${shown}</b>`
      : `<span class="fx-pin-val" title="เกณฑ์ ${fmtNum(+pin.band.min)}-${fmtNum(bmax)}">`
        + `<b>${shown}</b><i class="fx-pin-max">/${fmtNum(bmax)}</i></span>`);
    /* โชว์เดือนกำกับ **เฉพาะตอนเลขนี้ยกมาจากเดือนก่อน** — ถ้าเป็นเลขของเดือนที่กำลังดูอยู่
     * ก็ไม่ต้องบอกซ้ำ (การ์ดมีเดือนอยู่บนหัวหน้าอยู่แล้ว) เหลือแต่ตัวเลขล้วน อ่านง่ายกว่า
     * และพอมีเดือนโผล่มาเมื่อไร = สัญญาณว่า "เดือนนี้ยังไม่ได้จด" ซึ่งเป็นข้อมูลจริง ๆ */
    const old = pin.y !== p.year || pin.m !== p.month;
    if (old && pin.when) bits.push(`<i>${esc(pin.when)}</i>`);
  }
  /* ⚠ แยก "เดือน/ปี" ออกเป็น text node ของตัวเอง — ถ้าปนอยู่ในประโยคเดียวกัน ตัวแปลภาษา
   * จะตัดท่อนไทยแล้วแปลทีละท่อน ทำให้ "ก.ย. 2569" เพี้ยน (เจอจริงตอนไล่จอ EN 7 ก.ย. 2026) */
  if (pin.repl) bits.push(`<i>🔧 เปลี่ยน</i><i>${esc(pin.repl)}</i>`);
  return `<span class="fx-card-pin ${pin.st ? "pin-" + pin.st : ""}">PROBE PIN ${bits.join(" · ")}</span>`;
}
function lastLine(f) {
  if (!f.last || !f.last.date) return `<span class="fx-card-when fx-card-never">ยังไม่เคยเช็ค</span>`;
  const p = period();
  const old = f.last.year !== p.year || f.last.month !== p.month;   // เป็นใบของเดือนก่อน
  const d = dISO(f.last.date);
  const when = d ? dayMon(d) : f.last.date;
  const nx = dueText(f.due);
  const late = f.dueState === "late", soon = f.dueState === "soon";
  return `<span class="fx-card-when${old ? " old" : ""}">
    <span class="fx-when-row">🗓️ เช็ค ${esc(when)}${f.last.by ? " · " + esc(f.last.by) : ""}</span>
    ${nx ? `<span class="fx-when-row fx-when-next${late ? " late" : soon ? " soon" : ""}">${late ? "⚠ เลยกำหนด" : "↻ เช็คครั้งหน้า"} ${esc(nx)}</span>` : ""}
  </span>`;
}
/* ตัวเลขบนแถบกรอง — มาจาก server ทั้งหมด หน้าเว็บไม่นับเอง
 * (โหลดการ์ดมาแค่ 80 ตัวแรก ถ้านับจากที่โหลดมาตัวเลขจะผิดทันทีที่มีเกิน 80) */
function paintStatusBar(counts) {
  const c = counts || { ok: 0, part: 0, none: 0 };
  const all = c.ok + c.part + c.none;
  document.querySelectorAll("#fxStatus .fx-sbtn").forEach((b) => {
    b.classList.toggle("on", b.dataset.st === fxStatus);
    b.querySelector("b").textContent = b.dataset.st ? c[b.dataset.st] : all;
  });
}

/* ---------- รายชื่อ fixture ---------- */
/* จำนวนที่โชว์อยู่ตอนนี้ — เพิ่มทีละหน้าเมื่อกด "โหลดเพิ่ม" (4 ก.ย. 2026)
 * ของเดิมล็อกไว้ 80 ตัวตายตัว แล้วบอกให้ "พิมพ์ค้นให้แคบลง" ซึ่งใช้ไม่ได้กับคนที่
 * เดินเช็ครอบเดือนไล่ทีละตัวตามชั้นวาง — เขาไม่รู้เลขล่วงหน้า (พบตอนจำลอง 100 คน)
 * ⚠ ต้องรีเซ็ตกลับเป็น 80 ทุกครั้งที่เปลี่ยนคำค้น/เดือน/ตัวกรอง ไม่งั้นค้างค่าเดิมข้ามมุมมอง */
const FX_PAGE = 80;
let fxLimit = FX_PAGE;
const fxResetPage = () => { fxLimit = FX_PAGE; };
async function search() {
  const p = period();
  const q = $("fxQ").value.trim();
  const r = await api(withZone(`/api/fixture/list?year=${p.year}&month=${p.month}&limit=${fxLimit}`
    + (q ? `&q=${encodeURIComponent(q)}` : "") + (weekVal() ? `&week=${weekVal()}` : "")
    + (fxStatus ? `&status=${fxStatus}` : "")));
  if (!r) return;
  paintStatusBar(r.counts);
  if (!r.rows.length) {
    $("fxList").innerHTML = `<div class="rec-empty">${fxStatus ? "ไม่มี fixture ในสถานะนี้" : "ไม่พบ fixture ที่ค้น"}</div>`;
    $("fxMore").textContent = "";
    return;
  }
  $("fxList").innerHTML = r.rows.map((f) => {
    const st = f.st || (!f.done ? "none" : f.done < f.need ? "part" : "ok");
    const txt = !f.done ? "ยังไม่ตรวจ" : f.done < f.need ? `ยังไม่ครบ ${f.done}/${f.need}` : "ตรวจแล้ว";
    return `<button class="fx-card ${st} due-${f.dueState || "none"}" data-id="${esc(f.id)}">
      <span class="fx-card-no"><i class="fx-card-nolbl">FIXTURE No.</i>${esc(f.no)}</span>
      <span class="fx-card-name">${esc(f.name || "")}</span>
      ${pinLine(f.pin)}
      ${lastLine(f)}
      <span class="fx-card-foot">
        <span class="fx-st ${st}">${txt}</span>
        ${f.ng ? `<span class="pm-ng-tag">⚠ ${f.ng}</span>` : ""}
        ${f.approved ? `<span class="fx-appr-tag">✓ อนุมัติแล้ว</span>` : ""}
      </span>
    </button>`;
  }).join("");
  if (r.total > r.shown) {
    const left = r.total - r.shown;
    $("fxMore").innerHTML = `<button type="button" class="fx-more-btn" id="fxMoreBtn">
        ⬇ โหลดเพิ่มอีก ${Math.min(FX_PAGE, left)} ตัว</button>
      <span class="fx-more-txt">แสดง ${r.shown} จาก ${r.total} ตัว · เหลืออีก ${left}</span>`;
    $("fxMoreBtn").onclick = async () => {
      const b = $("fxMoreBtn");
      b.disabled = true; b.textContent = "⏳ กำลังโหลด…";
      fxLimit += FX_PAGE;
      await search();          // วาดรายการใหม่ทั้งชุด ปุ่มถูกสร้างใหม่พร้อมกัน
    };
  } else $("fxMore").innerHTML = `<span class="fx-more-txt">ทั้งหมด ${r.total} ตัว</span>`;
  /* กดการ์ด = "ดู" ไม่ใช่ "กรอก" — เปิดตารางทั้งปีให้ดูผลย้อนหลังกับรูปที่ช่างถ่ายไว้
   * ใครก็เปิดดูได้ ไม่ต้องใส่รหัสเข้าใช้ (หน้างานสั่ง 3 ก.ย. 2026)
   * จะกรอกจริงค่อยกดปุ่ม "🧰 เช็ค FIXTURE" ในตาราง ซึ่งเป็นตัวที่ไปเจอด่านรหัส */
  $("fxList").onclick = (e) => {
    const c = e.target.closest(".fx-card");
    if (c) openMatrix(c.dataset.id, "check");
  };
}

/* ---------- ตารางผลตรวจทั้งปี (แถว = ข้อ · คอลัมน์ = ม.ค.-ธ.ค.) ----------
 * โครงเดียวกับ renderPmMatrix() ใน app.js เป๊ะ — คลาส mx-* ทั้งหมดอยู่ใน style.css แล้ว
 * ตรงนี้เป็นรูปแบบที่ "ตรงกับใบจริง" ที่สุด เพราะใบ fixture คอลัมน์เป็น Jan..Dec อยู่แล้ว
 *
 * ต่างจาก PM แค่จุดเดียว: fixture มีช่องที่ฟอร์ม "ถม" ไว้ (เดือนนั้นไม่ต้องเช็ค)
 * ช่องพวกนั้นวาดเป็น .mx-off ไม่ใช่ "ยังไม่ทำ" และกดไม่ได้ */
let mxFx = null;
/* เปิดตารางทั้งปีมาจากไหน: "check" = การ์ดหน้าเช็คงาน · "rec" = แท็บรายการทั้งหมด
 * ใช้ตัดสินว่าปุ่มย้อนกลับพาไปไหน — เดิมพากลับ "รายการทั้งหมด" อย่างเดียว
 * พอกดมาจากการ์ดแล้วกดกลับ จะเด้งไปคนละแท็บกับที่มา */
let mxFrom = "rec";
async function openMatrix(id, from) {
  if (from) mxFrom = from;
  const p = period();
  const d = await api(withZone(`/api/fixture/year/${encodeURIComponent(id)}?year=${p.year}`));
  if (!d || d.error) return niceAlert({ message: (d && d.error) || "เปิดตารางไม่สำเร็จ" });
  mxFx = d;

  /* เดือนที่ยังมาไม่ถึง = ปล่อยว่าง ไม่ใช่ "-"
   * "-" แปลว่า "ถึงคิวแล้วแต่ไม่ได้เช็ค" ซึ่งเป็นความผิดปกติ ส่วนเดือนอนาคตยังไม่ถึงคิว
   * จะเอาไปปนกันไม่ได้ — กติกาเดียวกับ Daily/Export ที่ "ตัดอนาคตทิ้ง" */
  const _now = new Date();
  const isFutureMonth = (i) => d.year > _now.getFullYear()
    || (d.year === _now.getFullYear() && i + 1 > _now.getMonth() + 1);

  const cell = (it, i) => {
    const c = it.cells[i];
    if (c === null) return `<span class="mx-off" title="ฟอร์มถมช่องนี้ไว้ — เดือนนี้ไม่ต้องเช็ค">▩</span>`;
    // จุด 📷 ที่กดดูรูปได้เลย — ตัวเดียวกับตาราง Daily/PM (mxShotTag + initMxShots ใน shots.js)
    // ป้ายบอกว่ารูปชุดนี้เป็นของข้อไหน/เดือนไหน — เปิดจากตารางแล้วไม่งั้นแยกไม่ออก
    const shot = mxShotTag(c.images, `ข้อ ${it.key}. ${it.name} · ${MONTHS_TH[i]} ${d.year + 543}`);
    if (c.result === "X") return `<span class="mx-ng">X</span>` + shot;
    if (c.result === "O") return `<span class="mx-ok">O</span>` + shot;
    if (c.result) return `<span class="mx-sym">${esc(c.result)}</span>` + shot;
    if (c.value) return `<span class="mx-val">${esc(c.value)}</span>` + shot;
    /* เดือนที่ถึงคิวแล้วแต่ไม่ได้เช็คใช้ "-" ให้ตรงกับใบ/เมลของ Daily (หน้างานสั่ง 4 ก.ย. 2026)
     * ของเดิมเป็นจุดกลาง · ซึ่งดูเผิน ๆ เหมือนช่องว่าง แยกไม่ออกว่า "ไม่ได้เช็ค" หรือ "ไม่มีข้อมูล"
     * ⚠ เดือนอนาคตต้อง **ว่าง** ไม่ใช่ "-" ไม่งั้นทั้งแถวเป็น - หมดตั้งแต่ ต.ค.-ธ.ค. */
    if (isFutureMonth(i)) return shot;
    return `<span class="mx-none">-</span>` + shot;
  };

  let html = `<div class="mx-head-bar">
    <button class="rec-back" id="mxBack">← ${mxFrom === "check" ? "กลับหน้าเช็คงาน" : "กลับรายการทั้งหมด"}</button>
    <span class="mx-title">Fixture ${esc(d.no)}</span>
    <span class="mx-sub">${esc(d.name || "")} · ปี ${d.year + 543} · ${d.items.length} รายการ · กดจุด 📷 เพื่อดูรูปที่ถ่ายไว้</span>
    <button class="btn-check-fx" id="mxCheck">🧰 เช็ค FIXTURE</button>
  </div>`;
  html += `<div class="mx-scroll"><table class="mx-table"><thead><tr><th class="mx-item-col">หัวข้อการตรวจสอบและซ่อมบำรุง</th>`;
  d.months.forEach((m) => {
    const isNow = d.year === _now.getFullYear() && m.month === _now.getMonth() + 1;
    html += `<th class="mx-date ${m.ng ? "mx-date-ng" : ""}${isNow ? " mx-date-now" : ""}" title="${MONTHS_TH[m.month - 1]} ${m.done}/${m.need}">
      <span class="mx-dnum">${MONTHS_TH[m.month - 1]}</span>
      ${m.need && m.done >= m.need ? `<span class="mx-dtag mx-dok">✓</span>`
        : m.done ? `<span class="mx-dtag mx-dwarn">${m.done}/${m.need}</span>`
        : `<span class="mx-dtag">-</span>`}
      ${m.approved_by ? `<span class="mx-appr" title="อนุมัติโดย ${esc(m.approved_by)}">✓</span>` : ""}
      ${m.note || (m.probs || []).length ? `<button type="button" class="fx-mx-note" data-mo="${m.month}"
         title="${(m.probs || []).length ? `มีปัญหา ${(m.probs || []).length} รายการ` : "มีหมายเหตุ"} — กดเพื่ออ่าน">📝</button>` : ""}
    </th>`;
  });
  html += `</tr></thead><tbody>`;
  d.items.forEach((it) => {
    const sub = it.key.includes(".");
    const tag = it.value ? `<span class="pm-freq pm-freq-monthly">กรอกค่า</span>`
      : it.shot ? `<span class="pm-freq fx-freq-shot">📷 ต้องมีรูป</span>` : "";
    html += `<tr><td class="mx-item-col"><div class="mx-item-wrap"><div class="mx-item-txt">
      <span class="mx-item-head"><span class="mx-item-no">${esc(it.key)}</span>${tag}</span>
      <span class="mx-item-name${sub ? " fx-mx-sub" : ""}" title="${esc(it.name)}">${esc(it.name)}</span>
      ${it.spec ? `<span class="mx-sub-name">มาตรฐาน ${esc(it.spec)}</span>` : ""}
    </div></div></td>`;
    d.months.forEach((m, i) => {
      const off = it.cells[i] === null;
      html += `<td class="mx-cell ${off ? "" : "fx-mx-cell"}" ${off ? "" : `data-mo="${m.month}"`}>${cell(it, i)}</td>`;
    });
    html += `</tr>`;
  });
  // แถวล่าง: ผู้ปฏิบัติงาน + อนุมัติ + แก้ — ตำแหน่งเดียวกับ mx-foot ของ PM
  html += `<tr class="mx-foot"><td class="mx-item-col">ผู้ปฏิบัติงาน / จัดการ</td>`;
  d.months.forEach((m) => {
    html += `<td class="mx-cell mx-actions">
      <span class="mx-op" title="${esc(m.operator || "")}">${esc((m.operator || "-").slice(0, 10))}</span>
      ${m.id && (m.done || m.approved_by) ? (m.approved_by
          ? `<span class="mx-appr-ok" title="โดย ${esc(m.approved_by)}">✓ อนุมัติ</span>
             <button class="mx-appr-btn fx-mx-undo" data-id="${m.id}">REJECT</button>`
          : `<button class="mx-appr-btn fx-mx-ap" data-id="${m.id}">Approve</button>`)
        /* ถึงเดือนนั้นแล้ว + ต้องเช็ค + ยังไม่ได้กรอกอะไรเลย = Approve − (ใบ "-" ทุกข้อ + อนุมัติในตัว · 28 ก.ย. 2026)
         * หน้าตา/คลาสเดียวกับตาราง Daily (.mx-dash) · body.role-noapprove ซ่อนให้เพราะเป็น .mx-appr-btn */
        : (m.need && !isFutureMonth(m.month - 1)
          ? `<button class="mx-appr-btn mx-dash fx-mx-dash" data-mo="${m.month}" title="ไม่ได้เช็คเดือนนี้ — ใส่ - ทุกข้อแล้วอนุมัติ">Approve −</button>` : "")}
      <button class="mx-edit fx-mx-edit" data-mo="${m.month}">แก้</button>
    </td>`;
  });
  html += `</tr></tbody></table></div>`;
  html += `<div class="mx-legend">
    <span><b class="mx-ok">O</b> ปกติ</span><span><b class="mx-ng">X</b> ผิดปกติ</span>
    <span><b class="mx-sym">-</b> ยกเว้น</span><span><b class="mx-val">123</b> ค่าที่วัดได้</span>
    <span><b class="mx-none">-</b> ยังไม่ได้เช็ค</span><span><b class="mx-off">▩</b> ฟอร์มถมไว้ ไม่ต้องเช็ค</span>
  </div>`;

  $("fxMatrix").innerHTML = html;
  /* ซ่อนทั้งสองมุมมองไว้ ไม่ใช่แค่ตารางรายการ — เปิดตารางจากการ์ดแล้วการ์ด 80 ใบ
   * จะยังค้างอยู่ข้างล่าง เลื่อนแล้วงงว่ากำลังดูอะไรอยู่ */
  $("fxRecView").classList.add("hidden");
  ["fxList", "fxMore", "fxStatus"].forEach((k) => $(k) && $(k).classList.add("hidden"));
  $("fxMatrix").classList.remove("hidden");
  bindMatrix();
  /* มือถือ (23 ต.ค. 2026 — "เช็ค FIXTURE ในโทรศัพท์แย่มาก"): เดิมเลื่อนขึ้นบนสุด ตารางจมอยู่ใต้การ์ดสรุป+แถบค้นหา
   * ต้องเลื่อนลงหาเอง แล้วเห็นแค่ ม.ค. ก.พ. → เลื่อนให้หัวตารางอยู่ใต้แถบหัวที่ค้างอยู่ + เลื่อนตารางไปเดือนปัจจุบัน */
  const sc = $("fxMatrix").querySelector(".mx-scroll"), nowTh = sc && sc.querySelector("th.mx-date-now");
  if (sc && nowTh && sc.scrollWidth > sc.clientWidth + 4) {
    const first = sc.querySelector("th.mx-item-col"), fw = first ? first.offsetWidth : 0;
    sc.scrollLeft = Math.max(0, nowTh.offsetLeft - fw - Math.max(0, (sc.clientWidth - fw - nowTh.offsetWidth) / 2));
  }
  if (matchMedia("(max-width:640px)").matches) {
    const head = document.querySelector(".fx-page>.page-head");
    const y = $("fxMatrix").getBoundingClientRect().top + window.scrollY - (head ? head.offsetHeight : 0) - 6;
    window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
  } else window.scrollTo({ top: 0, behavior: "smooth" });
}

function bindMatrix() {
  $("mxBack").onclick = closeMatrix;
  const open = (mo) => {
    // เปิดใบของเดือนนั้น — ต้องสลับตัวเลือกเดือนด้วย ไม่งั้นใบจะเป็นของเดือนที่กรองอยู่
    $("fxMonth").value = String(mo);
    openSheet(mxFx.id);
  };
  /* ⚠ กดที่ "ช่อง" ในตารางไม่เปิดใบให้กรอกแล้ว — ตารางนี้ทุกคนเข้าดูได้ (ไม่ต้องใส่รหัส)
   * คนที่แค่อยากดูรูปจะได้ไม่เด้งไปเจอด่านรหัสทั้งที่ไม่ได้จะแก้อะไร
   * จะกรอก/แก้ต้องกดปุ่มให้ชัด: "🧰 เช็ค FIXTURE" (เดือนที่เลือกอยู่) หรือ "แก้" ของเดือนนั้น ๆ
   * จุด 📷 ในช่องเปิดรูปได้เลยด้วย initMxShots() เหมือนตาราง Daily/PM */
  $("fxMatrix").querySelectorAll(".fx-mx-edit").forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); open(+b.dataset.mo); };
  });
  $("mxCheck").onclick = () => open(+$("fxMonth").value || period().month);
  const ap = async (id, undo) => {
    const r = await api(withZone(`/api/fixture/records/${id}/approve`), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ undo: !!undo, leader_name: myName() }),
    });
    if (!r || r.error) return niceAlert({ message: (r && r.error) || "ทำรายการไม่สำเร็จ" });
    openMatrix(mxFx.id); loadSummary();
  };
  $("fxMatrix").querySelectorAll(".fx-mx-ap").forEach((b) => { b.onclick = () => ap(+b.dataset.id, false); });
  $("fxMatrix").querySelectorAll(".fx-mx-undo").forEach((b) => { b.onclick = () => ap(+b.dataset.id, true); });
  // Approve − ของเดือนที่ไม่ได้เช็ค (กติกาเดียวกับ approvePmBlank ในหน้า PM)
  $("fxMatrix").querySelectorAll(".fx-mx-dash").forEach((b) => {
    b.onclick = async () => {
      const mo = +b.dataset.mo, y = mxFx.year;
      const ok = await niceConfirm({ icon: "✓", title: "อนุมัติเดือนที่ไม่ได้เช็ค",
        message: `Fixture ${mxFx.no} · ${MONTHS_TH[mo - 1]} ${y + 543} ยังไม่ได้เช็ค\n\n`
          + `ระบบจะใส่ "-" (ไม่ได้ใช้งาน/ยกเว้น) ทุกข้อที่ต้องเช็คเดือนนี้ แล้วอนุมัติในชื่อคุณ\nช่างมากรอกใบจริงทีหลังได้`,
        okText: 'ใส่ "-" แล้วอนุมัติ', cancelText: "ยกเลิก" });
      if (!ok) return;
      b.disabled = true; b.textContent = "…";
      const r = await api(withZone("/api/fixture/fill-dash"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fixture: mxFx.id, year: y, month: mo, leader_name: myName() }),
      });
      if (!r || r.error) { b.disabled = false; b.textContent = "Approve −"; return niceAlert({ message: (r && r.error) || "ทำรายการไม่สำเร็จ" }); }
      openMatrix(mxFx.id); loadSummary();
    };
  });
  /* 📝 บนหัวคอลัมน์ = เดือนนั้นมีปัญหาหรือมีหมายเหตุ กดแล้วอ่านได้เลย ไม่ต้องเปิดใบ
   * (เปิดใบต้องผ่านด่านรหัส คนที่แค่อยากอ่านไม่ควรต้องมีรหัส)
   * ⚠ เดิมขึ้นเฉพาะเดือนที่ "มีข้อความหมายเหตุ" — พอบันทึกเพิ่มเติมไม่บังคับแล้ว (4 ก.ย. 2026)
   *   ใบที่มีปัญหา 4 ข้อแต่ไม่ได้เขียนหมายเหตุก็เลยไม่มี 📝 ให้กดเลย หน้างานทักมา 7 ก.ย. 2026
   *   ตอนนี้ขึ้นเมื่อมีอย่างใดอย่างหนึ่ง และในกล่องโชว์ปัญหารายข้อก่อน หมายเหตุตามหลัง */
  $("fxMatrix").querySelectorAll(".fx-mx-note").forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const m = (mxFx.months || []).find((x) => x.month === +b.dataset.mo);
      if (!m) return;
      const probs = (m.probs || []).filter((p) => p.prob.indexOf("หมายเหตุ:") !== 0);
      if (!probs.length && !m.note) return;
      /* รูปที่ให้ดู = **ทั้งใบ** ไม่ใช่แค่รูปของหมายเหตุ พร้อมป้ายชื่อข้อทีละรูป
       * หน้างานทัก 4 ก.ย. 2026: เปิดรูปจากกล่องนี้แล้วไม่รู้ว่ารูปไหนพูดถึงข้อไหน
       * เพราะ noteImages ไม่ได้ผูกกับข้อใดข้อหนึ่งเลยตามโครงข้อมูล — server จึงส่ง m.photos
       * (รูปทุกข้อ + ป้าย "ก่อนแก้ไข/หลังแก้ไข") มาให้ ดู sheetPhotos() ใน fixture.js */
      const ph = m.photos || (m.noteImages || []).map((f) => ({ file: f, cap: "บันทึกเพิ่มเติม" }));
      const mo = `${MONTHS_TH[m.month - 1]} ${mxFx.year + 543}`;
      /* ข้อความในกล่องนี้ต้อง**ชุดเดียวกับที่ลงใบจริง** เป๊ะ (server ส่ง m.probs มาจาก
       * problemRowsOf ตัวเดียวกับตอน Export) — ไม่งั้นอ่านบนเว็บกับอ่านในใบไม่ตรงกัน
       * ใช้ items (การ์ดอำพันของ ui.js) ข้อละใบ ไม่ยัดรวมเป็นก้อนข้อความเดียว */
      niceAlert({
        icon: "📝",
        title: probs.length ? `ปัญหาที่พบ ${probs.length} ข้อ · ${mo}` : `หมายเหตุ · ${mo}`,
        message: m.note ? `หมายเหตุ: ${m.note}` : "",
        items: probs.map((p) =>
          `${p.prob}\n➜ ${p.fix || "—"}${p.done ? `   ✅ แก้เสร็จ ${p.done}` : "   ⏳ ยังแก้ไม่เสร็จ"}`),
        imgs: ph.map((p) => shotSrc(p.file)),
        imgsCap: ph.map((p) => `${p.cap} · ${mo}`),
        imgsLabel: "ดูรูปทั้งใบ",
      });
    };
  });
}

function closeMatrix() {
  mxFx = null;
  $("fxMatrix").classList.add("hidden");
  if (mxFrom === "check") { switchView("check"); return; }   // มาจากการ์ด -> กลับหน้าเช็คงาน
  $("fxRecView").classList.remove("hidden");
  loadRecords();
}

/* ---------- ใบเช็ค — วางโครงเหมือน openPmModal() ทุกจุด ---------- */
async function openSheet(id) {
  // ด่านรหัสอยู่ตรงนี้ ไม่ใช่ตอนกดบันทึก — กรอกจนเสร็จแล้วค่อยบอกว่าเข้าไม่ได้คือแย่ที่สุด
  if (!(await ensurePass(id))) return;
  const p = period();
  const d = await api(withZone(`/api/fixture/item/${encodeURIComponent(id)}?year=${p.year}&month=${p.month}`));
  if (!d || d.error) return niceAlert({ message: (d && d.error) || "เปิดใบไม่สำเร็จ" });
  curFx = d;
  $("fxTitle").textContent = `Fixture ${d.no}${d.name ? " — " + d.name : ""} · ${MONTHS_TH[d.month - 1]} ${d.year + 543}`;
  /* ลบได้เฉพาะใบที่บันทึกไว้แล้ว · ใบที่อนุมัติแล้วให้หัวหน้าเท่านั้น (server กันซ้ำอีกชั้น) */
  const rid = d.record && d.record.id;
  $("fxDelete").classList.toggle("hidden",
    !rid || (d.record.approved_by && !["leader", "admin"].includes(currentRole)));
  const saved = {};
  ((d.record && d.record.items) || []).forEach((i) => { saved[i.key] = i; });
  /* รูปของ "บันทึกเพิ่มเติม" ยืมกลไกของ shots.js มาใช้ด้วยคีย์พิเศษ NOTE_KEY
   * ส่งเข้า loadShots เป็นข้อปลอมหนึ่งข้อ จะได้ไม่ต้องไปยุ่งกับตัวแปรภายในของ shots.js */
  /* รูปหมายเหตุแตกกลับเป็นกลุ่มตาม noteKeys (ใบเก่าไม่มี field นี้ -> เข้ากอง "ไม่เจาะจงข้อ") */
  const nImgs = (d.record && d.record.noteImages) || [];
  const nKeys = (d.record && d.record.noteKeys) || [];
  const nGrp = {};
  nImgs.forEach((file, i) => {
    const k = nKeys[i] || "";
    const sk = k ? NOTE_PRE + k : NOTE_KEY;
    (nGrp[sk] = nGrp[sk] || []).push(file);
  });
  loadShots("fixture", [
    ...((d.record && d.record.items) || []),
    // รูปหลังแก้ไขเข้า SHOTS เป็น "ข้อปลอม" คีย์ after:<เลขข้อ> — ท่าเดียวกับรูปหมายเหตุ
    ...((d.record && d.record.items) || [])
      .filter((i) => (i.imagesAfter || []).length)
      .map((i) => ({ key: afterKey(i.key), images: i.imagesAfter })),
    ...Object.keys(nGrp).map((k) => ({ key: k, images: nGrp[k] })),
  ]);   // ต้องมาก่อน render เสมอ

  $("fxChecklist").innerHTML = d.lines.map((l) => {
    const s = saved[l.key] || {};
    const sub = l.key.includes(".");
    const off = !l.on;                       // ฟอร์มถมเดือนนี้ไว้
    const done = !!(s.result || s.value);

    // ป้ายความถี่ มุมขวาบน — แบบเดียวกับ .pm-freq ของ PM
    // ข้อ Probe Pin บังคับแนบรูป (server ตีกลับถ้าไม่มี) จึงติดป้ายให้เห็นตั้งแต่แรก
    const freq = (l.shot ? `<span class="pm-freq fx-freq-shot">📷 ต้องมีรูป</span>` : "")
      + (off ? `<span class="pm-freq pm-freq-year">ไม่ต้องเช็ค</span>`
             : `<span class="pm-freq pm-freq-monthly">ทุกเดือน</span>`);

    let checkHtml;
    if (off) {
      checkHtml = `<div class="pm-mon-cell">
        <span class="pm-year-hint">ฟอร์มถมช่องนี้ไว้ — fixture ตัวนี้ไม่ต้องเช็คข้อนี้</span>
      </div>`;
    } else if (l.value) {
      /* ข้อวัดขนาด (Guide Pin ฯลฯ) — กรอก "ค่าที่วัดได้" แบบเดียวกับใบ Daily
       * โชว์มาตรฐานของ fixture ตัวนี้ไว้ข้างช่อง (แต่ละตัวคนละพิกัด)
       * ข้อไหนบังคับแนบรูปจะมีป้าย "📷 ต้องมีรูป" ที่หัวข้อ + บรรทัดเตือนใต้ช่องอยู่แล้ว
       * **อย่าเพิ่มบรรทัดเตือนรูปซ้ำอีก** — หน้างานทักมาว่าข้อความรูปโผล่ 3 ที่ในข้อเดียว */
      /* เกณฑ์ของ Probe Pin ฝังอยู่ในชื่อข้อ ไม่ได้อยู่ใน spec จึงต้องพิมพ์ให้เห็นเองข้างช่อง
       * ไม่งั้นคนกรอกไม่รู้ว่าเลขเท่าไรถึงเรียกว่าถึงคิวเปลี่ยน */
      const bandTxt = l.band && !l.spec
        ? ` <b class="fx-spec">(เกณฑ์ ${fmtNum(l.band.min)} - ${fmtNum(l.band.max)})</b>` : "";
      checkHtml = `<div class="pm-mon-cell ${done ? "cell-on" : ""}">
        <div class="pm-vals">
          <label class="pm-val fx-val-wide">
            <span>ค่าที่วัดได้${l.spec ? ` <b class="fx-spec">(มาตรฐาน ${esc(l.spec)})</b>` : bandTxt}</span>
            <input type="text" class="pm-val-in fx-in-val" data-key="${esc(l.key)}" inputmode="decimal"
              value="${esc(s.value || "")}" placeholder="${esc(l.spec || "ค่าที่วัดได้")}" />
          </label>
        </div>
        ${carryChip(l)}
        <div class="fx-band-msg" data-key="${esc(l.key)}"></div>
        ${l.canReplace ? `<label class="fx-repl">
          <input type="checkbox" class="fx-in-repl" data-key="${esc(l.key)}" ${s.replaced ? "checked" : ""} />
          <span>🔧 เปลี่ยน ${isProbe(l) ? "PROBE PIN" : "GUIDE PIN"} แล้ว</span>
        </label>` : ""}
      </div>`;
    } else {
      const btn = (sym, cls, label) =>
        `<label class="pm-tg ${cls} ${s.result === sym ? "on" : ""}">
          <input type="radio" name="fx_${esc(l.key)}" class="fx-in-sym" data-key="${esc(l.key)}"
            value="${sym}" ${s.result === sym ? "checked" : ""} />
          <span class="pm-tg-box">${sym}</span><span class="pm-tg-lbl">${label}</span>
        </label>`;
      checkHtml = `<div class="pm-mon-cell ${done ? "cell-on" : ""}">
        <div class="pm-tg-row">
          ${btn("O", "fx-ok", "ปกติ")}
          ${btn("X", "fx-ng", "ผิดปกติ")}
          ${btn("-", "fx-na", "ยกเว้น")}
        </div>
      </div>`;
    }

    /* รูปคู่มือ (ตัวอย่างวิธีตรวจ) — คนละอย่างกับรูปที่ช่างถ่าย (shotBar)
     * ใช้คลาส .chk-item-imgs ชุดเดียวกับ Daily · กดดูรูปใหญ่ได้ผ่าน data-imgs (initMxShots) */
    const guides = (l.guides || []).map((g) => `/uploads/${esc(g.file)}?v=${g.v || 0}`);
    const guideHtml = guides.length
      ? `<div class="chk-item-imgs fx-guide-imgs" data-imgs="${esc(guides.join("|"))}"
           data-cap="ตัวอย่างวิธีตรวจ · ข้อ ${esc(l.key)}. ${esc(l.name)}" title="ตัวอย่างวิธีตรวจ — กดดูรูปใหญ่">`
        + (l.guides || []).map((g) => `<img src="/uploads/${esc(g.file)}?v=${g.v || 0}" alt="" loading="lazy" />`).join("")
        + `</div>`
      : "";
    return `<div class="pm-item2 ${off ? "fx-item-off" : ""} ${done ? "pm-item-done" : ""} ${sub ? "fx-item-sub" : ""} ${s.replaced ? "fx-replaced" : ""}" data-key="${esc(l.key)}">
      <div class="pm-item2-head">
        <span class="pm-item2-name">${sub ? `<span class="pm-sub-tag">ข้อย่อย</span> ` : ""}${esc(l.key)}. ${esc(l.name)}</span>
        ${freq}
      </div>
      ${guideHtml}
      <div class="pm-item2-check">${checkHtml}</div>
      ${off || !l.shot ? "" : `<div class="chk-shot-hint fx-shot-must">📷 ข้อนี้ต้องแนบรูปด้วย</div>`}
      ${off || l.shot ? "" : `<div class="chk-shot-hint fx-shot-must fx-ng-hint${s.result === "X" ? "" : " hidden"}">📷 ติ๊ก X (ผิดปกติ) แล้วต้องแนบรูปของข้อนี้ด้วย</div>`}
      <!-- ⚠ ลำดับสำคัญ: กล้อง "ก่อนแก้ไข" ต้องมาก่อนกล่องปัญหา ซึ่งมีกล้อง "หลังแก้ไข" อยู่ข้างใน
           ไม่งั้นบนจอจะอ่านเจอ "หลังแก้ไข" ก่อน "ก่อนแก้ไข" ซึ่งกลับหัวกลับหาง (เห็นตอนดูจอจริง)
           อ่านจากบนลงล่างแล้วต้องได้: ค่า/ติ๊ก → ถ่ายรูปที่เจอ → เขียนปัญหา+วิธีแก้ → ติ๊กเสร็จ → ถ่ายรูปผลงาน -->
      ${off ? "" : `<div class="fx-shot-lbl fx-before-lbl hidden">📷 รูปก่อนแก้ไข</div>`}
      ${off ? "" : shotBar("fixture", l.key, false, `ข้อ ${l.key}. ${l.name}`)}
      ${off ? "" : `<div class="fx-prob hidden">
        <div class="fx-prob-row">
          <label class="fx-prob-f"><span>ปัญหาที่พบ</span>
            <input type="text" class="fx-in-prob" maxlength="200" value="${esc(s.problem || "")}"
              placeholder="เจออะไร" /></label>
          <label class="fx-prob-f"><span>การแก้ใข</span>
            <input type="text" class="fx-in-fix" maxlength="200" value="${esc(s.fix || "")}"
              placeholder="ทำอะไรไป" /></label>
        </div>
        <!-- ติ๊ก "แก้เสร็จแล้ว" = ลงวันที่ในคอลัมน์ "วันที่แก้ใขเสร็จ" ของใบจริง
             และเป็นตัวบังคับว่าต้องมีรูปหลังแก้ไข (ดู needAfterShot ฝั่ง server) -->
        <label class="fx-done-tg">
          <input type="checkbox" class="fx-in-done" data-key="${esc(l.key)}" ${s.done ? "checked" : ""} />
          <span>✅ แก้เสร็จแล้ว</span>
          <em class="fx-done-hint">กรอก "การแก้ใข" แล้วระบบติ๊กให้เอง → ลงวันที่แก้เสร็จในใบให้ด้วย ·
            ถ้ายังไม่เสร็จ (เช่น รออะไหล่) ปลดติ๊กออกได้ บันทึกใบได้ปกติ · ติ๊กไว้ = ต้องแนบรูปหลังแก้ไข</em>
        </label>
        <div class="fx-after hidden">
          <div class="fx-shot-lbl">📷 รูปหลังแก้ไข</div>
          ${shotBar("fixture", afterKey(l.key), false, `ข้อ ${l.key}. ${l.name} · หลังแก้ไข`)}
        </div>
      </div>`}
    </div>`;
  }).join("");

  // วันที่ตรวจ — ใบจริงมีช่องนี้ (แถว "วันที่ตรวจสอบซ่อมบำรุง")
  const pad = (n) => String(n).padStart(2, "0");
  const last = new Date(d.year, d.month, 0).getDate();
  const dEl = $("fxDate");
  dEl.min = `${d.year}-${pad(d.month)}-01`;
  dEl.max = `${d.year}-${pad(d.month)}-${pad(last)}`;
  dEl.value = (d.record && d.record.date) || (() => {
    const t = new Date();
    return (t.getFullYear() === d.year && t.getMonth() + 1 === d.month) ? `${d.year}-${pad(d.month)}-${pad(t.getDate())}` : "";
  })();
  renderApprove(d.record);
  $("fxNote").value = (d.record && d.record.note) || "";
  // ขึ้น/ซ่อนกล้องตามว่ามีข้อความไหม — ผูกทุกครั้งที่เปิดใบ (onXXX ทับของเดิมเอง ไม่ซ้อน)
  $("fxNote").oninput = syncNoteShot;
  $("fxErr").textContent = "";
  bindSheet();
  syncAllProblems();   // กางช่อง "ปัญหาที่พบ" ของข้อที่ผิดอยู่แล้วตั้งแต่เปิดใบ
  syncNoteShot();   // ต้องหลัง bindSheet — สี/คลาส "เปลี่ยนแล้ว" ต้องถูกตั้งก่อนถึงจะสรุปเหตุได้ถูก
  updateProgress();
  applySheetReadOnly();
  startKeepAlive();                 // ใบเปิดแล้ว = ต่ออายุ session ไว้จนกว่าจะปิด
  fxDirty = false;                  // เพิ่งเปิดมา ยังไม่ได้แตะอะไร
  $("fxModal").classList.remove("hidden");
  /* ⚠ ต้องเลื่อนขึ้นบนสุด **หลัง** เอา .hidden ออก — ตอนยังซ่อนอยู่กล่องไม่มีความสูง
   * สั่ง scrollTop ไปก็ไม่มีผล (เจอจริง 10 ก.ย. 2026: หน้างานทักว่า "เวลากรอกใหม่
   * มันยังไม่กลับไปด้านบน ยังค้างด้านล่างอยู่")
   * ตัวที่เลื่อนคือ .modal-body (style.css ตั้ง overflow:auto ไว้ที่นั่น) ไม่ใช่ .modal
   * ใบก่อนหน้าเลื่อนค้างไว้ตรงไหน กล่องก็ค้างตรงนั้นเพราะเป็น element ตัวเดิมทุกใบ */
  const mb = $("fxModal").querySelector(".modal-body");
  if (mb) mb.scrollTop = 0;
}

/* ใบที่เปิดมาแบบ "ดูได้อย่างเดียว" — ปิดช่องกรอกจริง ๆ ไม่ใช่แค่ซ่อนปุ่มด้วย CSS
 * เหตุผล: คนพิมพ์ค่าลงไปได้ทั้งใบแล้วค่อยรู้ว่าบันทึกไม่ได้ = เสียเวลาเปล่าเหมือนเดิม
 * server ยังเป็นตัวตัดสินจริง ตรงนี้แค่กันไม่ให้เสียแรงกรอก */
function applySheetReadOnly() {
  if (!zoneReadOnly()) return;
  $("fxChecklist").querySelectorAll("input, textarea, select").forEach((el) => { el.disabled = true; });
  const n = $("fxNote"); if (n) n.disabled = true;
  const d = $("fxDate"); if (d) d.disabled = true;
  ["fxSave", "fxDelete", "fxAllOk", "fxAllClear"].forEach((id) => {
    const el = $(id); if (el) el.classList.add("hidden");
  });
  const err = $("fxErr");
  if (err) err.textContent = "👁️ ใบนี้เปิดมาดูอย่างเดียว — บัญชีนี้บันทึกในพื้นที่ " + (ZONE || "-") + " ไม่ได้";
}

function bindSheet() {
  $("fxChecklist").querySelectorAll(".fx-in-sym").forEach((r) => {
    r.onchange = () => {
      const row = r.closest(".pm-item2");
      row.querySelectorAll(".pm-tg").forEach((t) => t.classList.toggle("on", t.contains(r)));
      row.querySelector(".pm-mon-cell").classList.add("cell-on");
      row.classList.add("pm-item-done");
      // ติ๊ก X = ข้อนี้บังคับแนบรูป — กางบรรทัดเตือนทันที ไม่ต้องรอโดนตีกลับตอนกดบันทึก
      const ngHint = row.querySelector(".fx-ng-hint");
      if (ngHint) ngHint.classList.toggle("hidden", r.value !== "X");
      syncItemProblem(row);
      updateProgress();
      syncNoteShot();      // ติ๊ก X = ต้องเขียนบันทึก+แนบรูป กางกล้องรอไว้ตั้งแต่ตอนนี้
    };
  });
  $("fxChecklist").querySelectorAll(".fx-in-val").forEach((i) => {
    i.oninput = () => {
      const row = i.closest(".pm-item2");
      const has = !!i.value.trim();
      row.querySelector(".pm-mon-cell").classList.toggle("cell-on", has);
      row.classList.toggle("pm-item-done", has);
      paintBand(i);          // ทาสีตามเกณฑ์ทันทีที่พิมพ์ (ยังไม่เด้ง popup)
      syncItemProblem(row);  // ค่าหลุดเกณฑ์เมื่อไร ช่อง "ปัญหาที่พบ" กางพร้อมข้อความตั้งต้นทันที
      updateProgress();
      syncNoteShot();
    };
    /* popup เด้งตอน "ออกจากช่อง" ไม่ใช่ตอนพิมพ์ — ไม่งั้นพิมพ์ 9 ของ 95000 ก็เด้งแล้ว
     * ตัวเดียวกันนี้จับ Enter ด้วย เพราะ change ยิงตอนกด Enter ในช่อง text */
    i.onchange = () => { paintBand(i); bandPopup(i); syncNoteShot(); };
    paintBand(i);            // ใบที่บันทึกไว้แล้ว เปิดมาต้องเห็นสีเลย
  });
  /* กดเลขที่ค้างมาจากเดือนก่อน = เติมลงช่องเลย (Probe Pin นับต่อจากเลขเดิม ไม่ได้เริ่มใหม่)
   * ยังพิมพ์ทับได้ตามปกติ — แค่ช่วยไม่ให้ต้องพิมพ์เลขหกหลักใหม่ทั้งก้อนแล้วพิมพ์ผิด */
  $("fxChecklist").querySelectorAll(".fx-carry-v").forEach((b) => {
    b.onclick = () => {
      const row = b.closest(".pm-item2");
      const inp = row && row.querySelector(".fx-in-val");
      if (!inp) return;
      inp.value = b.dataset.v || "";
      inp.dispatchEvent(new Event("input"));
      inp.focus();
    };
  });
  $("fxChecklist").querySelectorAll(".fx-in-repl").forEach((c) => {
    c.onchange = async () => {
      const row = c.closest(".pm-item2");
      row.classList.toggle("fx-replaced", c.checked);
      syncItemProblem(row);            // ระบบเติม "เปลี่ยน … PIN แล้ว" ลงช่องการแก้ใขให้เลย
      syncNoteShot();
      if (!c.checked) return;
      /* ⚠ ไม่ไล่ไปเขียนบันทึกเพิ่มเติมอีกแล้ว — ช่องอยู่ที่ข้อนี้เลย และเติมให้ครึ่งหนึ่งแล้ว
       * หน้างานทัก 4 ก.ย. 2026: เขียนรวมกันข้างล่างแล้วไม่รู้ว่าเป็นของข้อไหน */
      const box = row.querySelector(".fx-prob");
      if (box) {
        box.scrollIntoView({ behavior: "smooth", block: "center" });
        const p = box.querySelector(".fx-in-prob");
        if (p) setTimeout(() => p.focus({ preventScroll: true }), 400);
      }
    };
  });
  /* พิมพ์แก้ข้อความที่ข้อไหน สรุปใต้บันทึกเพิ่มเติมต้องเปลี่ยนตามทันที
   * ไม่งั้นคนอ่านสรุปแล้วเห็นข้อความเก่า = เชื่อไม่ได้ ซึ่งแย่กว่าไม่มีสรุปเลย */
  $("fxChecklist").querySelectorAll(".fx-in-prob, .fx-in-fix").forEach((i) => {
    i.oninput = syncNoteSum;
  });
  /* กรอก "การแก้ใข" เสร็จ = ติ๊ก "แก้เสร็จแล้ว" ให้เลย -> ได้วันที่ลงใบอัตโนมัติ
   * ⚠ ผูกที่ onchange (ออกจากช่อง) ไม่ใช่ oninput — ไม่งั้นกล้อง "รูปหลังแก้ไข"
   *   จะกางแทรกขึ้นมาตั้งแต่พิมพ์ตัวแรก แล้วบรรทัดที่กำลังพิมพ์อยู่กระโดดหนี */
  $("fxChecklist").querySelectorAll(".fx-in-fix").forEach((i) => {
    i.onchange = () => {
      const row = i.closest(".pm-item2");
      autoTickDone(row);
      syncAfterShot(row);
      syncNoteSum();
    };
  });
  $("fxChecklist").querySelectorAll(".fx-in-done").forEach((c) => {
    c.onchange = () => {
      const row = c.closest(".pm-item2");
      syncAfterShot(row);
      syncNoteSum();
      // ติ๊กแล้วยังไม่มีรูป = พาไปที่กล้องเลย ไม่ต้องรอโดนตีกลับตอนกดบันทึก
      if (c.checked && !(shotsFor("fixture", afterKey(row.dataset.key)) || []).length) {
        row.querySelector(".fx-after").scrollIntoView({ behavior: "smooth", block: "center" });
      }
    };
  });
}

/* เพิ่ม/ลบรูปที่ข้อไหนก็ตาม = วาดสรุปใหม่ (ตะขอจาก redrawShotBar ใน shots.js)
 * ตั้งครั้งเดียวพอ ไม่ต้องผูกใหม่ทุกครั้งที่เปิดใบ — syncNoteSum กัน curFx ว่างไว้แล้ว */
window.onShotsChange = (ctx, key) => {
  if (ctx !== "fixture") return;
  /* ⚠ ช่องเลือกไฟล์รูป (#shotFile/#shotCam) อยู่ **นอก** #fxModal event จึงไม่ลอยเข้าไป
   * ให้ตัวจับ fxDirty เห็น — ถ่ายรูปแล้วปิดใบทิ้งต้องถามด้วย รูปก็คือของที่ยังไม่ได้บันทึก */
  fxDirty = true;
  // ถ่ายรูปหลังแก้เสร็จ ป้าย "ยังไม่ได้แนบ" ต้องหายทันที
  const k = String(key || "");
  if (k.indexOf(AFTER_PRE) === 0) {
    const row = rowOfKey(k.slice(AFTER_PRE.length));
    if (row) syncAfterShot(row);
  }
  syncNoteSum();
};

/* ทาสีช่องกรอกค่า + ข้อความใต้ช่อง ตามผลตัดสิน — เรียกทุกครั้งที่ค่าเปลี่ยน */
function paintBand(inp) {
  const row = inp.closest(".pm-item2");
  const l = lineByKey(inp.dataset.key);
  const st = judgeVal(l && l.band, inp.value);
  row.classList.remove("fx-band-ok", "fx-band-warn", "fx-band-ng");
  if (st) row.classList.add("fx-band-" + st);
  const msg = row.querySelector(".fx-band-msg");
  if (!msg) return;
  const b = l && l.band;
  msg.className = "fx-band-msg" + (st ? " fx-band-msg-" + st : "");
  // ช่วงของ Guide Pin โชว์ตามที่ใบเขียนไว้เป๊ะ ๆ ("2.60 - 2.90 mm.") ไม่ใช่เลขที่แปลงแล้ว
  const rng = b && (b.kind === "spec" && l.spec ? l.spec : `${fmtNum(b.min)} - ${fmtNum(b.max)}`);
  msg.textContent = !st ? ""
    : st === "ok" ? (b.kind === "count" ? `✓ ยังไม่ถึงเกณฑ์เปลี่ยน (เกณฑ์ ${rng})` : "✓ อยู่ในเกณฑ์")
    : st === "warn" ? `⚠ ถึงเกณฑ์เปลี่ยนแล้ว (${rng})`
    : b.kind === "count" ? `✕ เลยเกณฑ์ ต้องเปลี่ยน (เกิน ${fmtNum(b.max)})`
    : `✕ หลุดเกณฑ์ ${rng}`;
}

/* popup แจ้งเมื่อค่าหลุดเกณฑ์/ถึงคิวเปลี่ยน แล้วพาไปช่องบันทึกเพิ่มเติม
 * เด้งเฉพาะตอนสถานะ "เปลี่ยน" เท่านั้น — แก้เลขไปมาในช่วงเดิมจะได้ไม่โดนรบกวนซ้ำ ๆ */
const bandSeen = new Map();
async function bandPopup(inp) {
  const key = inp.dataset.key;
  const l = lineByKey(key);
  const st = judgeVal(l && l.band, inp.value);
  if (bandSeen.get(key) === st) return;
  bandSeen.set(key, st);
  if (st !== "warn" && st !== "ng") return;
  const b = l.band;
  const probe = isProbe(l);
  await niceAlert({
    icon: st === "ng" ? "🛑" : "⚠️",
    title: st === "ng"
      ? (probe ? "เลยเกณฑ์แล้ว — ต้องเปลี่ยน PROBE PIN" : "ค่าหลุดเกณฑ์ — ต้องเปลี่ยน GUIDE PIN")
      : "ถึงเกณฑ์เปลี่ยน PROBE PIN แล้ว",
    message: `ข้อ ${key} · กรอกไว้ ${inp.value.trim()} · เกณฑ์ ${fmtNum(b.min)} - ${fmtNum(b.max)}\n`
      + `ถือว่าบังคับให้เปลี่ยนได้แล้ว — ติ๊ก "🔧 เปลี่ยนแล้ว" ที่ข้อนี้ และเขียนใน "บันทึกเพิ่มเติม" พร้อมแนบรูป`,
    okText: "เข้าใจแล้ว",
  });
  const row = inp.closest(".pm-item2");
  const rp = row.querySelector(".fx-in-repl");
  if (rp) { row.scrollIntoView({ behavior: "smooth", block: "center" }); rp.focus({ preventScroll: true }); }
}
function collect() {
  const items = [];
  $("fxChecklist").querySelectorAll(".pm-item2:not(.fx-item-off)").forEach((row) => {
    const key = row.dataset.key;
    const imgs = shotsFor("fixture", key);          // ไม่ได้ถ่าย = ไม่ส่ง field นี้
    const rp = row.querySelector(".fx-in-repl");
    const repl = rp && rp.checked ? { replaced: true } : null;
    /* "ปัญหาที่พบ / การแก้ใข" ของข้อนั้น — ส่งไปเสมอถ้ามีข้อความ ไม่ต้องสนว่าตอนนี้ยังผิดอยู่ไหม
     * (คนอาจแก้ค่าให้เข้าเกณฑ์แล้วแต่ยังอยากคงบันทึกว่าเคยเจออะไรไว้) */
    const pv = row.querySelector(".fx-in-prob");
    const fv = row.querySelector(".fx-in-fix");
    const dv = row.querySelector(".fx-in-done");
    const pf = {};
    if (pv && pv.value.trim()) pf.problem = pv.value.trim();
    if (fv && fv.value.trim()) pf.fix = fv.value.trim();
    if (dv && dv.checked) pf.done = true;
    /* รูปหลังแก้ไข — ส่งไปเสมอถ้ามี ไม่ต้องสนว่ายังติ๊ก "แก้เสร็จแล้ว" อยู่ไหม
     * ถ้าตั้งเงื่อนไขว่า "ต้องติ๊กอยู่ถึงจะส่ง" รูปจะหายเงียบทันทีที่ปลดติ๊ก */
    const aImgs = shotsFor("fixture", afterKey(key));
    if (aImgs) pf.imagesAfter = aImgs;
    const v = row.querySelector(".fx-in-val");
    const any = imgs || aImgs;   // "มีของติดอยู่" ต้องนับรูปหลังแก้ด้วย ไม่งั้นรูปหายเงียบ
    if (v) {
      // ติ๊ก "เปลี่ยนแล้ว" ไว้แต่ยังไม่กรอกค่า ก็ต้องเก็บ ไม่งั้นติ๊กแล้วหายตอนบันทึก
      if (v.value.trim() || any || repl) items.push({ key, value: v.value.trim(), images: imgs, ...repl, ...pf });
      return;
    }
    const sym = row.querySelector(".fx-in-sym:checked");
    if (sym) items.push({ key, result: sym.value, images: imgs, ...pf });
    else if (any) items.push({ key, images: imgs, ...pf });   // ถ่ายรูปไว้แต่ยังไม่ติ๊ก ก็ต้องเก็บรูป
  });
  return items;
}
function updateProgress() {
  const need = $("fxChecklist").querySelectorAll(".pm-item2:not(.fx-item-off)").length;
  const done = collect().length;
  $("fxProgress").textContent = `กรอกแล้ว ${done}/${need} ข้อ`;
  $("fxProgress").className = "pm-progress" + (done >= need && need ? " pm-progress-done" : "");
}
/* หัวหน้าอนุมัติ — ใบจริงมีช่อง "ผู้อนุมัติ" แยกจาก "ผู้ปฏิบัติงาน"
 * ปุ่มโผล่เฉพาะคนที่มีสิทธิ์ และเฉพาะใบที่บันทึกไว้แล้ว (ยังไม่มีใบก็ยังไม่มีอะไรให้อนุมัติ) */
function renderApprove(rec) {
  const box = $("fxApprove");
  if (!rec) { box.innerHTML = '<span class="fx-appr-none">ยังไม่ได้บันทึกใบนี้</span>'; return; }
  const who = rec.operator || rec.created_by || "-";
  const when = rec.updated_at ? new Date(rec.updated_at).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }) : "";
  let html = `<span class="fx-appr-by">ผู้ปฏิบัติงาน: <b>${esc(who)}</b>${when ? ` · บันทึก ${esc(when)}` : ""}</span>`;
  if (rec.approved_by) {
    const at = rec.approved_at ? new Date(rec.approved_at).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }) : "";
    html += `<span class="fx-appr-ok">✓ อนุมัติโดย <b>${esc(rec.approved_by)}</b>${at ? " · " + esc(at) : ""}</span>
             <button type="button" class="mini-btn" id="fxUnapprove">ถอนอนุมัติ</button>`;
  } else {
    html += `<span class="fx-appr-wait">รอหัวหน้าอนุมัติ</span>
             <button type="button" class="mini-btn mini-ok" id="fxApproveBtn">✓ อนุมัติ</button>`;
  }
  box.innerHTML = html;
  const go = async (undo) => {
    const r = await api(withZone(`/api/fixture/records/${rec.id}/approve`), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ undo: !!undo, leader_name: myName() }),
    });
    if (!r || r.error) { $("fxErr").textContent = (r && r.error) || "ทำรายการไม่สำเร็จ"; return; }
    rec.approved_by = r.approved_by; rec.approved_at = r.approved_at;
    renderApprove(rec); search(); loadSummary();
  };
  if ($("fxApproveBtn")) $("fxApproveBtn").onclick = () => go(false);
  if ($("fxUnapprove")) $("fxUnapprove").onclick = () => go(true);
}
/* พาไปข้อที่ยังกรอกไม่ครบ + กะพริบให้เห็นว่าอยู่ข้อไหน
 * ลอกจาก jumpToUnfilled() ของใบ Daily (public/app.js) ตามที่หน้างานสั่ง 4 ก.ย. 2026
 * ใช้คลาส .chk-focus ตัวเดียวกันใน style.css — ลบแล้วอ่าน offsetWidth ก่อนใส่ใหม่
 * เพื่อรีสตาร์ต animation ให้กะพริบซ้ำได้ตอนกดบันทึกรอบสอง */
const rowOfKey = (key) =>
  $("fxChecklist").querySelector(`.pm-item2[data-key="${CSS.escape(String(key))}"]`);

function jumpToLine(key) {
  const row = rowOfKey(key);
  if (!row) return false;
  row.scrollIntoView({ behavior: "smooth", block: "center" });
  row.classList.remove("chk-focus"); void row.offsetWidth; row.classList.add("chk-focus");
  const box = row.querySelector(".fx-in-val");
  if (box) setTimeout(() => box.focus({ preventScroll: true }), 400);   // เคอร์เซอร์รออยู่ในช่องเลย
  return true;
}

/* ---------- สรุปข้อที่ผิดปกติ เอามาแปะไว้เหนือ "บันทึกเพิ่มเติม" (7 ก.ย. 2026) ----------
 * หน้างานสั่ง: ข้อที่เปลี่ยน Pin / หลุดเกณฑ์ / ติ๊ก X กรอกปัญหา+วิธีแก้ และถ่ายรูปไว้ที่ข้อนั้นแล้ว
 * เดิมกล่องบันทึกเพิ่มเติมยังกางกล้อง "รายข้อ" ซ้ำอีกชุด = ถ่ายรูปเดิมสองรอบ และพิมพ์ซ้ำอีกที
 * ตอนนี้ตรงนี้ **ดึงของที่กรอกไว้แล้วมาโชว์เป็นข้อ ๆ อย่างเดียว** ไม่ต้องกรอกอะไรซ้ำ
 * กดที่รายการ = เด้งไปที่ข้อนั้น (แก้ที่ต้นทางที่เดียว ข้อมูลจึงไม่มีทางขัดกันเอง) */
function noteSummary() {
  return collect().map((it) => {
    const l = lineByKey(it.key) || {};
    if (!autoProblem(l, it)) return null;          // ไม่ผิดปกติ = ไม่ต้องสรุป
    return { key: it.key, name: l.name || "",
      prob: it.problem || "", fix: it.fix || "", done: !!it.done,
      imgs: it.images || [], after: it.imagesAfter || [] };
  }).filter(Boolean);
}

/* รูปย่อหนึ่งชุดในสรุป (ก่อนแก้ / หลังแก้) — `shotKey` คือคีย์ใน SHOTS ที่จะอ่านตอนคลิก
 * ไม่มีรูป = ขึ้นบรรทัดสีส้มบอกว่ายังขาด แทนที่จะเงียบไปเฉย ๆ */
function sumShots(shotKey, label, imgs, missText) {
  const k = String(shotKey);
  const bare = k.indexOf(AFTER_PRE) === 0 ? k.slice(AFTER_PRE.length) : k;
  const cap = `ข้อ ${bare}. ${(lineByKey(bare) || {}).name || ""} · ${label}`;
  return `<div class="fx-sum-side">
    <div class="fx-sum-side-h">📷 ${esc(label)}</div>
    ${imgs.length
      ? `<div class="fx-sum-imgs" data-shotkey="${esc(k)}" data-cap="${esc(cap)}"
           title="${esc(cap)} — กดดูรูปใหญ่">`
        + imgs.map((f) => `<img src="${esc(shotSrc(f))}" alt="" loading="lazy" />`).join("") + `</div>`
      : `<i class="fx-sum-miss">${esc(missText)}</i>`}
  </div>`;
}

function syncNoteSum() {
  const box = $("fxNoteSum"); if (!box) return;
  const rows = curFx ? noteSummary() : [];
  box.classList.toggle("hidden", !rows.length);
  if (!rows.length) return;
  const miss = (t) => `<i class="fx-sum-miss">${t}</i>`;
  box.innerHTML = `<div class="fx-sum-h">📋 ข้อที่ผิดปกติเดือนนี้ ${rows.length} ข้อ`
    + ` <span>— ดึงจากที่กรอกไว้ที่แต่ละข้อแล้ว ไม่ต้องพิมพ์หรือถ่ายรูปซ้ำตรงนี้ · กดเพื่อไปแก้ที่ข้อนั้น</span></div>`
    + rows.map((r) => `<div class="fx-sum-it" data-key="${esc(r.key)}" role="button" tabindex="0">
        <div class="fx-sum-k">ข้อ ${esc(r.key)}. ${esc(r.name)}</div>
        <div class="fx-sum-l"><b>ปัญหาที่พบ</b> ${r.prob ? esc(r.prob) : miss("ยังไม่ได้กรอก")}</div>
        <div class="fx-sum-l"><b>การแก้ใข</b> ${r.fix ? esc(r.fix) : miss("ยังไม่ได้กรอก")}
          ${r.done ? `<span class="fx-sum-done">✅ แก้เสร็จแล้ว</span>` : ""}</div>
        <div class="fx-sum-pair">
          ${sumShots(r.key, "ก่อนแก้ไข", r.imgs, "ยังไม่ได้แนบรูปก่อนแก้")}
          ${r.done || r.after.length
            ? sumShots(afterKey(r.key), "หลังแก้ไข", r.after, "ยังไม่ได้แนบรูปหลังแก้") : ""}
        </div>
      </div>`).join("");
  /* รูปย่อ: เปิดดูรูปใหญ่ตรงนี้ได้เลย — ไม่ใช้ data-imgs เพราะรูปที่เพิ่งถ่ายเป็น data URL
   * ยัดลง attribute ซ้ำอีกชุดคือกินหน่วยความจำเป็นเมกะ ๆ ต่อใบ (6 รูป × หลายข้อ)
   * อ่านจาก SHOTS ตอนคลิกแทน — ได้ของสดเสมอ ไม่ต้องกลัวรูปที่เพิ่งลบยังค้างในลิสต์ */
  box.querySelectorAll(".fx-sum-imgs").forEach((gal) => {
    gal.onclick = (e) => {
      e.stopPropagation();
      const list = (shotsFor("fixture", gal.dataset.shotkey) || []).map(shotSrc);
      if (!list.length) return;
      const at = [...gal.querySelectorAll("img")].indexOf(e.target);
      openGallery(list, at < 0 ? 0 : at, gal.dataset.cap || "");
    };
  });
  box.querySelectorAll(".fx-sum-it").forEach((el) => {
    const k = el.dataset.key;
    el.onclick = () => jumpToLine(k);
    el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); jumpToLine(k); } };
  });
}

/* กลุ่มรูป "รายข้อ" ในบันทึกเพิ่มเติม — **ไม่สร้างกลุ่มใหม่แล้ว** (7 ก.ย. 2026)
 * ข้อที่ผิดปกติมีกล้องของตัวเองอยู่ที่ข้อนั้นแล้ว กล้องซ้ำตรงนี้ทำให้ถ่ายรูปเดิมสองรอบ
 * ⚠ ที่ยังเหลือไว้คือกลุ่มที่ "มีรูปติดอยู่แล้ว" (ใบเก่าที่แนบไว้ก่อนหน้านี้) — ถ้าตัดทิ้งดื้อ ๆ
 *   รูปจะหายเงียบทั้งบนจอและตอนบันทึก ซึ่งเคยเกิดมาแล้วรอบหนึ่ง */
function noteAllGroups() {
  const out = [];
  Object.keys((typeof SHOTS !== "undefined" && SHOTS.fixture) || {}).forEach((k) => {
    if (k.indexOf(NOTE_PRE) !== 0) return;
    const key = k.slice(NOTE_PRE.length);
    if (!(SHOTS.fixture[k] || []).length) return;
    out.push({ key, name: (lineByKey(key) || {}).name || "", old: true,
      why: "รูปเก่าที่เคยแนบตรงนี้ — ตอนนี้ถ่ายที่ข้อนั้นได้เลย ลบทิ้งได้" });
  });
  return out;
}

/* รูปของบันทึกเพิ่มเติม แยกเป็นกลุ่มตามข้อ + กองที่ไม่เจาะจงข้อ (เฉพาะกลุ่มที่มีรูปจริง) */
function noteShotGroups() {
  return [
    ...noteAllGroups().map((g) => ({ key: g.key, images: shotsFor("fixture", NOTE_PRE + g.key) || [] })),
    { key: "", images: shotsFor("fixture", NOTE_KEY) || [] },
  ].filter((g) => g.images.length);
}

function syncNoteShot() {
  syncNoteSum();                                  // สรุปรายข้อโชว์เสมอ ไม่ขึ้นกับว่าเขียนหมายเหตุไหม
  const box = $("fxNoteShot"); if (!box) return;
  const hasTxt = !!$("fxNote").value.trim();
  const grps = curFx ? noteAllGroups() : [];      // เหลือแค่รูปเก่าของใบที่เคยแนบไว้ตรงนี้
  box.classList.toggle("hidden", !(hasTxt || grps.length));
  $("fxNote").classList.remove("fx-note-need");   // ไม่บังคับแล้ว จึงไม่ต้องย้อมขอบแดง
  const hint = $("fxNoteHint");
  /* ⚠ ไม่บังคับให้เขียนบันทึกเพิ่มเติมแล้ว (4 ก.ย. 2026) — ปัญหารายข้อกรอกที่ข้อนั้นเอง
   * ⚠ และไม่กางกล้องรายข้อตรงนี้แล้ว (7 ก.ย. 2026) — กล้องอยู่ที่ข้อนั้น ถ่ายซ้ำไม่ได้เรื่อง
   * ช่องนี้เหลือไว้เขียนเรื่องทั่ว ๆ ไปของทั้งใบ · เขียนแล้วยังต้องแนบรูปเหมือนเดิม */
  if (hint) hint.textContent = "📷 เขียนบันทึกแล้วต้องแนบรูปด้วย (เรื่องของข้อไหน ถ่ายที่ข้อนั้นได้เลย)";
  if (!(hasTxt || grps.length)) return;
  const anyBar = shotBar("fixture", NOTE_KEY, false,
    grps.length ? "บันทึกเพิ่มเติม (ไม่ได้ระบุข้อ)" : "บันทึกเพิ่มเติม");
  $("fxNoteBar").innerHTML = grps.length
    ? grps.map((g) => `<div class="fx-note-grp fx-note-grp-gone">
        <div class="fx-note-grp-h">ข้อ ${esc(g.key)}. ${esc(g.name)}
          <span class="fx-note-why">${esc(g.why)}</span></div>
        ${shotBar("fixture", NOTE_PRE + g.key, false, `บันทึกเพิ่มเติม · ข้อ ${g.key}. ${g.name}`)}
      </div>`).join("")
      + `<div class="fx-note-grp fx-note-grp-any">
          <div class="fx-note-grp-h">รูปอื่น ๆ ที่ไม่เจาะจงข้อ</div>${anyBar}</div>`
    : anyBar;
}
/* ---------- กันใบหายเพราะปิดโดยไม่ตั้งใจ (หน้างานทัก 10 ก.ย. 2026) ----------
 * "มือพลาดๆ กดด้านหลังจอ มันปิดแล้วพอเปิดต้องกรอกใหม่หมดเลย โครตเศร้า"
 * ของเดิม: กดพื้นหลังทีเดียว = ใบหายทั้งใบ ไม่ถามอะไรสักคำ · ใบหนึ่งมี 20 กว่าข้อ
 * บนมือถือขอบจอแคบ นิ้วโดนพื้นหลังง่ายมากตอนเลื่อนใบ
 *
 * fxDirty = แตะอะไรในใบไปแล้วหรือยัง (ไม่ใช่ "ต่างจากที่บันทึกไว้ไหม" — แค่นี้พอ
 *   และไม่พลาดฝั่งที่ควรถาม ซึ่งสำคัญกว่าการถามเกินไปหนึ่งครั้ง)
 * ⚠ ห้ามกลับไปให้กดพื้นหลังแล้วปิดทันทีอีก — ตัวปิดพื้นหลังถูกตัดออกทั้งอันแล้ว
 *   เหลือ ✕ / ยกเลิก / Esc ซึ่งเป็นการ "ตั้งใจกด" และยังถามซ้ำก่อนอยู่ดี
 * closeSheet(true) = ปิดเงียบ ๆ ใช้ตอนบันทึก/ลบสำเร็จแล้ว (ไม่มีอะไรให้เสีย) */
let fxDirty = false;
async function closeSheet(force) {
  if (force !== true && fxDirty) {
    const ok = await niceConfirm({
      icon: "\u{26A0}\u{FE0F}", title: "ยังไม่ได้บันทึกใบนี้", danger: true,
      message: "ปิดตอนนี้ผลที่กรอกไว้ทั้งใบจะหาย ต้องกรอกใหม่ทั้งหมด",
      okText: "ปิดทิ้ง", cancelText: "กรอกต่อ",
    });
    if (!ok) return;
  }
  $("fxModal").classList.add("hidden"); curFx = null; fxDirty = false; stopKeepAlive();
}

/* ลบใบทั้งใบ — ยืนยันด้วยกล่องของเว็บเอง (niceConfirm) แบบเดียวกับ deleteRecord() ของ Daily
 * ปุ่มโผล่เฉพาะใบที่บันทึกไว้แล้ว · ใบที่อนุมัติแล้วต้องเป็นหัวหน้า — server กันซ้ำอีกชั้น */
async function deleteSheet() {
  if (!curFx || !curFx.record || !curFx.record.id) return;
  const ok = await niceConfirm({
    icon: "🗑️", title: "ลบใบตรวจเช็ค", danger: true, okText: "ลบ", cancelText: "ยกเลิก",
    message: `Fixture ${curFx.no} · ${MONTHS_TH[curFx.month - 1]} ${curFx.year + 543}`
      + " — ผลที่กรอกไว้ทั้งใบและรูปที่ถ่ายไว้จะถูกลบถาวร",
  });
  if (!ok) return;
  const r = await api(withZone(`/api/fixture/records/${curFx.record.id}`), { method: "DELETE" });
  if (!r || r.error) return niceAlert({ message: (r && r.error) || "ลบไม่สำเร็จ" });
  closeSheet(true);                       // ลบไปแล้ว ไม่ต้องถามว่าจะเสียของที่กรอก
  loadSummary();
  /* ⚠ ต้องวาด "หน้าที่กำลังดูอยู่" ใหม่ ไม่ใช่ยิงทุกตัวรวด — ของเดิมเรียก search() กับ
   * loadRecords() แต่ลืมตาราง 12 เดือน คนที่ลบจากในตารางเลยเห็นค่าเดิมค้างจนกดรีเฟรชเอง
   * (หน้างานทัก 4 ก.ย. 2026) · ลำดับเดียวกับ saveSheet() เป๊ะ — แก้ที่ไหนต้องแก้ทั้งคู่ */
  if (mxFx) openMatrix(mxFx.id);
  else if (fxView === "rec") loadRecords();
  else search();
}

/* opt.allowOverwrite = ผู้ใช้ยืนยันแล้วว่าจะเขียนทับงานของคนที่บันทึกคั่นกลาง (ดู 409 ด้านล่าง) */
async function saveSheet(opt = {}) {
  if (!curFx) return;
  if (zoneReadOnly()) return;        // ใบเปิดมาดูอย่างเดียว ปุ่มถูกซ่อนแล้วแต่กันซ้ำอีกชั้น
  const items = collect();
  /* ข้อ Probe Pin ที่กรอกผลไว้แต่ไม่มีรูป — บอกตรงนี้ก่อนยิงไปเสียเที่ยว
   * (server เช็คซ้ำอีกชั้นและเป็นตัวตัดสินจริง ที่นี่แค่บอกให้ไวและชี้ว่าข้อไหน)
   * shotExempt = ผู้ดูแลระบบ ข้ามได้ทั้งดุ้น จะได้กรอกใบทดสอบโดยไม่ต้องหารูปจริง */
  /* ข้อที่กรอกค่า ต้องมีรูป "ของบรรทัดนั้นเอง" (ยกเว้นข้อลม — server เป็นคนตัดออกให้แล้ว
   * ผ่าน l.shot) ตัวตัดสินจริงอยู่ที่ server ตรงนี้แค่บอกให้ไวและชี้ว่าข้อไหน */
  const mustShot = new Set(curFx.shotExempt ? [] : (curFx.lines || []).filter((l) => l.shot).map((l) => l.key));
  /* ⚠ ข้อที่ติ๊ก X (ผิดปกติ) บังคับรูปด้วย แม้ไม่ใช่ข้อวัดค่า — ต้องตรงกับ noShot ฝั่ง server เป๊ะ */
  const missShot = curFx.shotExempt ? [] : items.filter((i) => !(i.images || []).length
    && (i.result === "X" || (mustShot.has(i.key) && (i.result || i.value))));
  if (missShot.length) {
    $("fxErr").textContent = "ข้อที่กรอกค่า/ติ๊ก X ต้องแนบรูปของข้อนั้นด้วย — ยังไม่มีรูป: "
      + missShot.map((i) => "ข้อ " + i.key).join(", ");
    await niceAlert({
      icon: "📷", title: `ต้องแนบรูปก่อน (ยังไม่มีรูป ${missShot.length} ข้อ)`,
      message: "ข้อที่กรอกค่า หรือติ๊ก X (ผิดปกติ) ต้องมีรูปของข้อนั้นด้วย:",
      items: missShot.map((i) => `${i.key}. ${(lineByKey(i.key) || {}).name || ""}`),
      okText: "ไปถ่ายรูป",
    });
    jumpToLine(missShot[0].key);      // ท่าเดียวกับข้อที่ยังไม่ได้กรอกค่า — กะพริบให้เห็นด้วย
    return;
  }
  /* เขียนบันทึกเพิ่มเติมแล้วต้องแนบรูป — บล็อกเลย ไม่ใช่แค่เตือน (หน้างานสั่ง 4 ก.ย. 2026)
   * server เป็นตัวตัดสินจริง ตรงนี้บอกให้ไวและไม่เสียเที่ยวยิง */
  const noteTxt = $("fxNote").value.trim();
  // รูปหมายเหตุแยกตามข้อแล้ว — noteImgs ใช้แค่ตอนนับว่า "มีรูปไหม" ส่วนที่ส่งจริงคือ noteShots
  const noteShots = noteShotGroups();
  const noteImgs = noteShots.reduce((a, g) => a.concat(g.images), []);
  /* 3 เหตุที่บังคับให้เขียนบันทึกเพิ่มเติม — ต้องตรงกับฝั่ง server เป๊ะ (ดู why ใน fixture.js)
   * 1) ติ๊ก X  2) ค่าหลุดเกณฑ์/ถึงคิวเปลี่ยน  3) ติ๊ก "เปลี่ยน Probe/Guide Pin แล้ว" */
  /* ---- ข้อที่มีปัญหา ต้องกรอก "ปัญหาที่พบ + การแก้ใข" ของข้อนั้น (4 ก.ย. 2026) ----
   * แทนกฎเดิมที่บังคับให้ไปเขียนรวมกันในบันทึกเพิ่มเติม ซึ่งข้อความไม่ผูกกับข้อ
   * ตัวตัดสินจริงอยู่ที่ server (needProblem) ตรงนี้บอกให้ไวและพาไปข้อแรกที่ยังไม่ครบ */
  const missProb = curFx.shotExempt ? [] : items.filter((i) => {
    const l = lineByKey(i.key) || {};
    return autoProblem(l, i) && (!i.problem || !i.fix);
  });
  if (missProb.length) {
    $("fxErr").textContent = "ข้อที่ผิดปกติต้องกรอก ปัญหาที่พบ + การแก้ใข ของข้อนั้นด้วย";
    await niceAlert({
      icon: "📝", title: `ยังกรอกไม่ครบ (${missProb.length} ข้อ)`,
      message: "ข้อที่ผิดปกติต้องกรอกทั้ง “ปัญหาที่พบ” และ “การแก้ใข”:",
      items: missProb.map((i) => `${i.key}. ${(lineByKey(i.key) || {}).name || ""}`),
      okText: "ไปกรอก",
    });
    jumpToLine(missProb[0].key);
    return;
  }
  /* ---- ติ๊ก "แก้เสร็จแล้ว" แต่ยังไม่มีรูปหลังแก้ (7 ก.ย. 2026) ----
   * ตัวตัดสินจริงอยู่ที่ server (needAfterShot) ตรงนี้แค่บอกให้ไวและพาไปข้อแรก */
  const missAfter = curFx.shotExempt ? [] : items.filter((i) => i.done && !(i.imagesAfter || []).length);
  if (missAfter.length) {
    $("fxErr").textContent = "ข้อที่ติ๊ก แก้เสร็จแล้ว ต้องแนบรูปหลังแก้ไขด้วย";
    await niceAlert({
      icon: "📷", title: `ยังขาดรูปหลังแก้ไข (${missAfter.length} ข้อ)`,
      message: "ข้อที่ติ๊ก “✅ แก้เสร็จแล้ว” ต้องมีรูปหลังแก้ไขอย่างน้อย 1 รูป"
        + " — ถ้ายังแก้ไม่เสร็จ ปลดติ๊กออกก็บันทึกใบได้ตามปกติ:",
      items: missAfter.map((i) => `${i.key}. ${(lineByKey(i.key) || {}).name || ""}`),
      okText: "ไปถ่ายรูป",
    });
    jumpToLine(missAfter[0].key);
    return;
  }
  if (noteTxt && !noteImgs.length && !curFx.shotExempt) {
    $("fxErr").textContent = "เขียนบันทึกเพิ่มเติมแล้วต้องแนบรูปด้วยอย่างน้อย 1 รูป";
    $("fxNoteShot").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  /* ข้อที่ต้อง "กรอกค่า" (PIN / Probe / วัดขนาด) แต่ปล่อยว่างไว้ — เตือนพร้อมบอกว่าข้อไหน
   * แล้วให้ยืนยันเอง ไม่บล็อก เพราะระบบตั้งใจให้เก็บใบที่ยังกรอกไม่ครบไว้ทำต่อได้
   * (การ์ด "ยังไม่ครบ" กับตัวกรองพึ่งพฤติกรรมนี้อยู่) — หน้างานเลือกแบบนี้เอง 4 ก.ย. 2026 */
  /* ข้อที่บังคับแนบรูป = ข้อที่ต้องกรอกค่า **ห้ามปล่อยว่าง** (หน้างานยืนยัน 4 ก.ย. 2026)
   * เดิมเป็นแค่กล่องเตือนให้ยืนยัน ซึ่งกันไม่ได้จริง — แท็บที่เปิดค้างยังใช้ JS เก่ายิงผ่านได้
   * ตอนนี้ server เป็นตัวตัดสิน ตรงนี้แค่บอกให้ไวและชี้ว่าข้อไหน (ท่าเดียวกับกฎรูป) */
  const filled = new Map(items.map((i) => [i.key, i]));
  const missVal = curFx.shotExempt ? []
    : (curFx.lines || []).filter((l) => l.on && l.shot && !String((filled.get(l.key) || {}).value || "").trim());
  if (missVal.length) {
    await niceAlert({
      icon: "⚠️", title: `ต้องกรอกค่าให้ครบก่อน (ยังว่าง ${missVal.length} ข้อ)`,
      message: "ข้อที่ต้องวัดค่าแต่ยังว่างอยู่:",
      items: missVal.map((l) => `${l.key}. ${l.name}`),
      okText: "ไปกรอก",
    });
    jumpToLine(missVal[0].key);        // พาไปข้อแรกที่ยังว่างเลย ไม่ต้องไล่หาเอง
    return;
  }
  const need = $("fxChecklist").querySelectorAll(".pm-item2:not(.fx-item-off)").length;
  /* ถามซ้ำเรื่อง "ยังไม่ครบ" เฉพาะตอนที่ยังไม่ได้ถามไปแล้วจากข้อกรอกค่า
   * ไม่งั้นกดบันทึกทีเดียวเด้ง 2 กล่องติดกัน น่ารำคาญและคนจะกดผ่านโดยไม่อ่าน */
  if (!missVal.length && items.length < need) {
    const go = await niceConfirm({
      icon: "📝", title: "ยังกรอกไม่ครบ",
      message: `กรอกไปแล้ว ${items.length} จาก ${need} ข้อ · บันทึกเท่านี้ก่อนไหม? (กลับมากรอกต่อได้)`,
      okText: "บันทึกเลย", cancelText: "กลับไปกรอกต่อ",
    });
    if (!go) return;
  }
  /* ⚠ ต้องบอกว่า "กำลังบันทึก" — ใบที่ถ่ายรูปครบทุกข้อมีขนาด 2-3 MB อัปจากมือถือผ่าน WiFi
   * ใช้เวลาหลายวินาที (ฝั่ง server เองใช้ 0.24 วิ วัดแล้ว) ถ้าปุ่มเงียบ ๆ คนจะนึกว่ากดไม่ติด
   * แล้วกดซ้ำ (หน้างานทัก 4 ก.ย. 2026 ว่า "บันทึกไม่ได้" กับ "ใช้เวลานานมาก")
   * ปิดปุ่มด้วย กันกดซ้ำแล้วได้ใบซ้อน */
  const btn = $("fxSave");
  const btnTxt = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = "⏳ กำลังบันทึก…"; }
  const unbusy = () => { if (btn) { btn.disabled = false; btn.textContent = btnTxt; } };
  const r = await api(withZone("/api/fixture/records"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ zone: ZONE || undefined, fixture: curFx.id, year: curFx.year, month: curFx.month, items,
      date: $("fxDate").value, note: noteTxt, noteShots,
      user_name: myName(),          // ชื่อผู้ปฏิบัติงานที่จะลงในใบ (ดู myName())
      /* ใบที่เปิดมาเป็นเวอร์ชันไหน — server ใช้เทียบว่ามีคนแก้คั่นกลางไหม (กันบันทึกทับ)
       * ใบใหม่ที่ยังไม่เคยบันทึกจะไม่มีค่านี้ ก็ไม่ต้องเทียบ */
      baseUpdatedAt: (curFx.record && curFx.record.updated_at) || undefined,
      allowOverwrite: opt.allowOverwrite ? 1 : undefined,
      passcode: passGet(curFx.id) || "" }),
  });
  /* รหัสหมดอายุ/ถูกเปลี่ยนระหว่างกรอก — ลืมตัวเก่าแล้วถามใหม่ ไม่ให้เสียใบที่กรอกไว้
   * (ใบยังเปิดค้างอยู่ กด "บันทึก" ซ้ำได้เลย) */
  /* ---- มีคนบันทึกใบนี้คั่นกลาง (409) ----
   * ถามก่อนเขียนทับ ท่าเดียวกับกล่องยืนยันใบซ้ำของ Daily (allowDup)
   * ใบยังเปิดค้างอยู่ ผลที่กรอกไว้ไม่หาย ไม่ว่าจะเลือกทางไหน */
  if (r && r.conflict) {
    unbusy();
    const when = r.at ? new Date(r.at).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }) : "";
    const go = await niceConfirm({
      icon: "⚠️", title: "มีคนบันทึกใบนี้ไปแล้ว", danger: true,
      message: `${r.by} บันทึกใบนี้เมื่อ ${when}`,
      items: ["บันทึกทับ = ผลและรูปที่เขาเพิ่งกรอกจะหายทั้งหมด",
              "ยกเลิก = ปิดใบแล้วเปิดใหม่เพื่อดูของเขาก่อน (ของที่กรอกไว้จะหาย)"],
      okText: "บันทึกทับเลย", cancelText: "ยกเลิก",
    });
    if (go) return saveSheet({ allowOverwrite: true });
    return;
  }
  /* ---- หมดเวลาเข้าใช้ระหว่างกรอก (401) ----
   * ห้ามเด้งกลับหน้า login เพราะใบที่กรอกไว้จะหายทั้งใบ — ให้ล็อกอินในกล่องซ้อนแทน
   * แล้วกดบันทึกต่อได้เลย (พบตอนจำลอง 4 ก.ย. 2026: กรอกเกิน 30 นาทีแล้วเสียใบ) */
  if (r && (r.sessionExpired || r._status === 401)) {
    unbusy();
    $("fxErr").textContent = r.error || "หมดเวลาเข้าใช้งาน";
    if (await reloginInPlace()) return saveSheet(opt);
    return;
  }
  if (r && r.needPasscode) {
    unbusy();
    passClear();
    $("fxErr").textContent = "";
    if (await ensurePass(curFx.no)) return saveSheet();
    return;
  }
  /* ⚠ server ตีกลับต้องขึ้น **popup** ไม่ใช่บรรทัดเล็ก ๆ ท้ายใบอย่างเดียว
   * ใบมี 20 กว่าข้อ ถ้าคนกำลังเลื่อนอยู่กลางใบแล้วกดบันทึก จะเห็นแค่ "ไม่มีอะไรเกิดขึ้น"
   * แล้วนึกว่าปุ่มเสีย (หน้างานทัก 4 ก.ย. 2026 ว่า "บันทึกไม่ได้" โดยไม่รู้ว่าติดอะไร)
   * needValue = server บอกมาว่าข้อไหนยังว่าง -> พาไปข้อแรกให้เลย */
  if (!r || r.error) {
    unbusy();
    const msg = (r && r.error) || "บันทึกไม่สำเร็จ";
    $("fxErr").textContent = msg;
    const keys = (r && (r.needValue || r.needShot || r.needProblem || r.needAfterShot)) || [];
    await niceAlert({
      icon: "⚠️", title: "บันทึกไม่ได้",
      message: msg,
      items: keys.map((k) => {
        const l = lineByKey(k);
        return l ? `${k}. ${l.name}` : `ข้อ ${k}`;
      }),
      okText: keys.length ? "ไปกรอก" : "เข้าใจแล้ว",
    });
    if (keys.length) jumpToLine(keys[0]);
    return;
  }
  unbusy();       // ปุ่มเป็น element เดิมตลอด ไม่คืนข้อความ เปิดใบครั้งหน้าจะค้างเป็น "กำลังบันทึก…"
  closeSheet(true);                       // บันทึกแล้ว ไม่มีอะไรให้เสีย ปิดเงียบได้
  loadSummary();
  /* ⚠ บันทึกเสร็จ **กลับหน้าเช็คงานเสมอ** (หน้างานสั่ง 10 ก.ย. 2026)
   * ของเดิมเด้งกลับไปที่เดิมที่เปิดใบมา (ตาราง 12 เดือน / รายการทั้งหมด) ซึ่งเป็นหน้า
   * ของหัวหน้าไว้ไล่ดู ไม่ใช่หน้าที่คนเดินเช็คต้องใช้ต่อ — เช็คเสร็จตัวหนึ่งก็ต้องไปตัวถัดไป
   * switchView("check") ล้าง mxFx + ซ่อนตารางให้เอง แล้วเรียก search() ต่อ ไม่ต้องเรียกซ้ำ */
  switchView("check");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------- รายการทั้งหมด (ตาราง) ----------
 * ไว้ให้หัวหน้าไล่ดูว่าใครเช็คอะไร แล้วกดอนุมัติ — ระบบเดียวกับหน้า PM ของ AUTOMATION/SIS
 * ช่องค้นหาอันเดียวกับแท็บเช็คงาน แต่ในโหมดนี้ค้น "ชื่อคนเช็ค" ได้ด้วย */
let fxView = "check";
function switchView(v) {
  fxView = v;
  if (mxFx) { mxFx = null; $("fxMatrix").classList.add("hidden"); }
  $("fxTabCheck").classList.toggle("on", v === "check");
  $("fxTabRec").classList.toggle("on", v === "rec");
  $("fxTabEdit").classList.toggle("on", v === "edit");
  $("fxList").classList.toggle("hidden", v !== "check");
  $("fxMore").classList.toggle("hidden", v !== "check");
  if ($("fxStatus")) $("fxStatus").classList.toggle("hidden", v !== "check");
  $("fxRecView").classList.toggle("hidden", v !== "rec");
  $("fxEditView").classList.toggle("hidden", v !== "edit");
  document.querySelector(".fx-find").classList.toggle("hidden", v === "edit");
  $("fxSummary").classList.toggle("hidden", v === "edit");
  if (v === "edit") { feInit(); return; }
  $("fxQ").placeholder = v === "rec"
    ? "🔍 พิมพ์เลข fixture, ชื่อรุ่น หรือ ชื่อคนเช็ค"
    : "🔍 พิมพ์เลข fixture หรือชื่อรุ่น  เช่น 0090 หรือ KW-8H";
  if (v === "rec") loadRecords(); else search();
}

/* ---------- 🛠️ เพิ่ม Fixture + แก้รายการเช็ค (5 พ.ย. 2026) ----------
 * หน้างาน: "ทำเหมือนเพิ่มเครื่อง หรือเปลี่ยนฟอร์มเหมือน Daily" — โครงลอกจาก clRender / clNewOpen ใน app.js
 * ข้อของฟอร์มลบไม่ได้ (ผูกแถวในใบจริงและผลเก่า) ใช้ปิดแทน · ข้อที่เพิ่มเองลบได้ · server: /api/fixture/items/:id/save */
let feCur = null, feItems = [], feBase = "", feBound = false;
const feJson = (url, body) => api(withZone(url), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
const feMsg = (t, ok) => { const m = $("feMsg"); m.textContent = t; m.style.color = ok ? "#16a34a" : (t ? "#dc2626" : ""); };
const feSnap = () => JSON.stringify([$("feName") ? $("feName").value : "", feItems]);
const feDirty = () => !!feCur && feSnap() !== feBase;
async function feLeave() {
  if (!feDirty()) return true;
  return niceConfirm({ icon: "⚠️", title: "ยังไม่ได้บันทึก", message: `Fixture ${feCur.no} มีที่แก้ค้างอยู่ — ทิ้งการแก้นี้?`, okText: "ทิ้ง", cancelText: "กลับไปแก้ต่อ", danger: true });
}
function feInit() {
  if (feBound) return;
  feBound = true;
  let t = 0;
  $("feQ").oninput = () => { clearTimeout(t); t = setTimeout(feSearch, 250); };
  $("fePick").onclick = async (e) => {
    const r = e.target.closest("[data-fx]");
    if (r && await feLeave()) feOpen(r.dataset.fx);
  };
  $("feNewBtn").onclick = feNewOpen;
  $("feHiddenBtn").onclick = feHiddenOpen;
  $("feAdd").onclick = () => {
    feItems.push({ _new: 1, key: "", name: "", spec: "", value: false, on: true, extra: true });
    feRender();
    const rows = $("feEditor").querySelectorAll(".cl-name");
    if (rows.length) rows[rows.length - 1].focus();
  };
  $("feSave").onclick = feSave;
  $("feExport").onclick = () => {
    const p = period();
    location.href = withZone(`/api/fixture/export?year=${p.year}&month=${p.month}&file=${encodeURIComponent(feCur.file)}`);
  };
  $("feHide").onclick = feHide;
  $("feEditor").addEventListener("input", (e) => {
    const i = +e.target.dataset.i;
    if (e.target.classList.contains("cl-name")) feItems[i].name = e.target.value;
    if (e.target.classList.contains("cl-spec")) feItems[i].spec = e.target.value;
  });
  $("feEditor").addEventListener("change", (e) => {
    const i = +e.target.dataset.i;
    if (e.target.classList.contains("fe-on")) { feItems[i].on = e.target.checked; feRender(); }
    if (e.target.classList.contains("fe-val")) { feItems[i].value = e.target.checked; feRender(); }
  });
  $("feEditor").addEventListener("click", (e) => {
    const b = e.target.closest(".cl-del");
    if (b) { feItems.splice(+b.dataset.i, 1); feRender(); }
  });
  feSearch();
}
async function feSearch() {
  const q = $("feQ").value.trim();
  try {
    const r = await api(withZone(`/api/fixture/list?limit=20${q ? "&q=" + encodeURIComponent(q) : ""}`));
    const rows = (r && r.rows) || [];
    $("fePick").innerHTML = rows.length
      ? rows.map((f) => `<button type="button" class="fe-pick-b${feCur && feCur.fixture === f.id ? " on" : ""}" data-fx="${esc(f.id)}"><b>${esc(f.no)}</b> ${esc(f.name || "")}</button>`).join("")
      : `<div class="fx-gempty">ไม่พบ fixture ที่ตรงกับที่ค้น</div>`;
  } catch (e) { $("fePick").innerHTML = `<div class="fx-ferr">${esc(e.message)}</div>`; }
}
async function feOpen(id, okText) {
  try {
    const d = await api(withZone(`/api/fixture/items/${encodeURIComponent(id)}?month=${period().month}`));
    if (!d || d.error) return niceAlert({ message: (d && d.error) || "เปิดไม่สำเร็จ" });
    feCur = d;
    feItems = d.rows.map((r) => ({ key: r.key, name: r.name, spec: r.spec || "", value: !!r.value,
      on: !r.off && !r.never, never: !!r.never, extra: !!r.extra }));
    $("feBody").classList.remove("hidden");
    feRender();
    feBase = feSnap();
    feMsg(okText || "", !!okText);
    feSearch();
  } catch (e) { niceAlert({ message: e.message }); }
}
function feRender() {
  const d = feCur;
  const nameNow = $("feName") ? $("feName").value : d.name;
  const last = d.at ? ` · แก้ล่าสุด ${esc(d.by)} · ${esc(new Date(d.at).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }))}` : "";
  $("feHead").innerHTML = `<div class="cl-new-t">Fixture ${esc(d.no)}<small class="fe-sub">${feItems.length} ข้อ${last}</small></div>
    <label class="fe-name-l">ชื่อรุ่น<input id="feName" class="cl-in" maxlength="120" value="${esc(nameNow || "")}" placeholder="${esc(d.formName || "")}" /></label>
    <div class="cl-gen on"><span>📄 Export ลงไฟล์ <b>${esc(String(d.file).split("/").pop())}</b> ชีต <b>${esc(d.sheetName)}</b> — ชื่อรุ่น ชื่อข้อ ค่าพิกัด และข้อที่เพิ่ม ลงไฟล์ตามที่แก้</span></div>`;
  $("feEditor").innerHTML = feItems.map((it, i) => `<div class="cl-row${it._new ? " cl-new" : ""}${it.on ? "" : " fe-off"}">
      <div class="cl-row-top">
        <span class="cl-no">${it._new ? "ข้อใหม่" : "ข้อ " + esc(it.key)}</span>
        ${it.extra && !it._new ? `<span class="fx-gtag fx-gtag-extra">เพิ่มเอง</span>` : ""}
        ${it.never ? `<span class="fx-gtag fx-gtag-none">ฟอร์มถมไว้ทั้งปี</span>` : ""}
        <label class="cl-shot${it.on ? " on" : ""}"><input type="checkbox" class="fe-on" data-i="${i}"${it.on ? " checked" : ""} /> ต้องเช็ค</label>
        <label class="cl-shot${it.value ? " on" : ""}" title="ติ๊กแล้ว: ข้อนี้พิมพ์ค่าที่วัดได้ และต้องแนบรูป · ไม่ติ๊ก: ปุ่ม O / X"><input type="checkbox" class="fe-val" data-i="${i}"${it.value ? " checked" : ""} /> กรอกค่า (ต้องแนบรูป)</label>
        ${it.extra ? `<button type="button" class="cl-del" data-i="${i}">ลบข้อนี้</button>` : ""}
      </div>
      <input type="text" class="cl-in cl-name" data-i="${i}" maxlength="200" value="${esc(it.name)}" placeholder="ชื่อรายการตรวจ" />
      ${it.value ? `<input type="text" class="cl-in cl-spec" data-i="${i}" maxlength="60" value="${esc(it.spec)}" placeholder="ค่าพิกัด เช่น 2.25 - 2.55 mm." />` : ""}
    </div>`).join("");
}
async function feSave() {
  const miss = feItems.findIndex((x) => !x.name.trim());
  if (miss >= 0) { feMsg("ยังมีข้อที่ไม่มีชื่อ"); $("feEditor").querySelectorAll(".cl-name")[miss].focus(); return; }
  const btn = $("feSave");
  btn.disabled = true; feMsg("กำลังบันทึก…", true);
  try {
    const r = await feJson(`/api/fixture/items/${encodeURIComponent(feCur.fixture)}/save`, {
      name: $("feName").value, baseAt: feCur.at || "",
      items: feItems.map(({ key, name, spec, value, on, _new }) => ({ key, name, spec, value, on, _new })),
    });
    if (!r || r.error) return feMsg((r && r.error) || "บันทึกไม่สำเร็จ");
    await feOpen(feCur.fixture, "✓ บันทึกแล้ว");
  } catch (e) { feMsg(e.message); }
  finally { btn.disabled = false; }
}
function feNewOpen() {
  const box = $("feNew");
  if (!box.hidden) { box.hidden = true; return; }
  box.innerHTML = `<div class="cl-new-t">➕ เพิ่ม Fixture ใหม่</div>
    <div class="cl-new-grid">
      <label>เลข Fixture<input id="feNewNo" class="cl-in" maxlength="20" autocomplete="off" placeholder="เช่น 1301" /></label>
      <label>ชื่อรุ่น<input id="feNewName" class="cl-in" maxlength="120" autocomplete="off" placeholder="เช่น KW-8HART" /></label>
      <label>เริ่มจากใบของ Fixture เลข<input id="feNewFrom" class="cl-in" maxlength="20" autocomplete="off" placeholder="เลขของตัวที่ใบเหมือนกัน เช่น 0090" /></label>
      <label>รอบเดินเช็ค<select id="feNewWeek" class="cl-in"><option value="1">Week 1</option><option value="2">Week 2</option><option value="3">Week 3</option><option value="4">Week 4</option></select></label>
    </div>
    <div class="mail-btns"><button type="button" id="feNewGo" class="mini-btn mini-ok">สร้าง Fixture</button>
      <button type="button" id="feNewCancel" class="mini-btn">ยกเลิก</button><span id="feNewMsg" class="mail-msg"></span></div>
    <p class="mail-hint">ระบบสร้างไฟล์ใบจริงให้จากฟอร์มของตัวต้นแบบ ไฟล์เดิมไม่ถูกแตะ · ค่าพิกัดเริ่มว่าง กรอกต่อได้ทันที · เลข Fixture เปลี่ยนภายหลังไม่ได้ · พิมพ์ป้าย QR ได้ที่ /qr-print${ZONE && ZONE !== "FIXTURE" ? " · ขึ้นในพื้นที่ FIXTURE ด้วย เพราะใบเชื่อมกัน" : ""}</p>`;
  $("feNewCancel").onclick = () => { box.hidden = true; };
  $("feNewGo").onclick = feNewCreate;
  box.hidden = false;
  $("feNewNo").focus();
}
async function feNewCreate() {
  const msg = $("feNewMsg"), btn = $("feNewGo");
  const body = { no: $("feNewNo").value.trim(), name: $("feNewName").value.trim(), copyFrom: $("feNewFrom").value.trim(), week: $("feNewWeek").value };
  const fail = (t) => { msg.textContent = t; msg.style.color = "#dc2626"; };
  if (!body.no || !body.name || !body.copyFrom) return fail("ใส่เลข ชื่อรุ่น และเลขต้นแบบให้ครบ");
  if (!await feLeave()) return;
  btn.disabled = true; msg.textContent = "กำลังสร้างไฟล์และอ่านใบใหม่ อาจใช้เวลา 1-2 นาที…"; msg.style.color = "";
  try {
    const r = await feJson("/api/fixture/create", body);
    if (!r || r.error) return fail((r && r.error) || "สร้างไม่สำเร็จ");
    $("feNew").hidden = true;
    await feOpen(r.id, `✓ เพิ่ม Fixture ${r.no} แล้ว — ตรวจรายการ ใส่ค่าพิกัด แล้วกด 💾 บันทึก`);
    fxResetPage(); loadSummary();
  } catch (e) { fail(e.message); }
  finally { btn.disabled = false; }
}
async function feHide() {
  if (!await niceConfirm({ icon: "🗑️", title: `ซ่อน Fixture ${feCur.no}`, message: "หายจากการ์ด รายการ และไฟล์ Export ของตัวนี้ไม่ถูกเขียนผล · ใบและผลตรวจเดิมอยู่ครบ เลิกซ่อนได้ที่ 👁️ Fixture ที่ซ่อนไว้", okText: "ซ่อน", cancelText: "ยกเลิก", danger: true })) return;
  try {
    const r = await feJson(`/api/fixture/items/${encodeURIComponent(feCur.fixture)}/hide`, { hidden: true });
    if (!r || r.error) return feMsg((r && r.error) || "ซ่อนไม่สำเร็จ");
    feCur = null; feItems = [];
    $("feBody").classList.add("hidden");
    feSearch(); fxResetPage(); loadSummary();
    if (!$("feHidden").hidden) feHiddenDraw();
  } catch (e) { feMsg(e.message); }
}
function feHiddenOpen() {
  const box = $("feHidden");
  box.hidden = !box.hidden;
  if (!box.hidden) feHiddenDraw();
}
async function feHiddenDraw() {
  const box = $("feHidden");
  try {
    const r = await api(withZone("/api/fixture/hidden"));
    const rows = (r && r.rows) || [];
    box.innerHTML = `<div class="cl-new-t">👁️ Fixture ที่ซ่อนไว้ (${rows.length})</div>` + (rows.length
      ? rows.map((f) => `<div class="fx-frow"><span><b>${esc(f.no)}</b> ${esc(f.name || "")} <span class="fx-gcount">${esc(f.by || "")}</span></span><button type="button" class="mini-btn" data-show="${esc(f.id)}">↩ เลิกซ่อน</button></div>`).join("")
      : `<div class="fx-gempty">ไม่มี Fixture ที่ซ่อนไว้</div>`);
    box.querySelectorAll("[data-show]").forEach((b) => {
      b.onclick = async () => {
        const x = await feJson(`/api/fixture/items/${encodeURIComponent(b.dataset.show)}/hide`, { hidden: false });
        if (x && x.ok) { feHiddenDraw(); feSearch(); fxResetPage(); loadSummary(); }
        else niceAlert({ message: (x && x.error) || "เลิกซ่อนไม่สำเร็จ" });
      };
    });
  } catch (e) { box.innerHTML = `<div class="fx-ferr">${esc(e.message)}</div>`; }
}

async function loadRecords() {
  const p = period();
  const q = $("fxQ").value.trim();
  const st = $("fxRecStatus").value;
  const r = await api(withZone(`/api/fixture/records?year=${p.year}&month=${p.month}`
    + (weekVal() ? `&week=${weekVal()}` : "") + (q ? `&q=${encodeURIComponent(q)}` : "")
    + (st ? `&status=${st}` : "")));
  if (!r) return;
  $("fxRecCount").textContent = r.total
    ? `${r.total} ใบ · ยังไม่อนุมัติ ${r.waitApprove} ใบ`
    : "ยังไม่มีใบที่บันทึกในช่วงนี้";
  if (!r.rows.length) {
    $("fxRecBody").innerHTML = `<tr><td colspan="8" class="rec-empty">ไม่มีใบที่ตรงกับที่ค้น</td></tr>`;
    return;
  }
  /* ปัญหารายข้อของแต่ละใบ เก็บไว้นอก DOM แล้วค้นด้วย data-id ตอนกด 📝
   * ไม่ยัดลง attribute เพราะข้อความปัญหายาวได้ 200 ตัว × หลายข้อ × ทั้งหน้า */
  RECPROBS = {};
  r.rows.forEach((x) => { RECPROBS[x.id] = x.probs || []; });
  $("fxRecBody").innerHTML = r.rows.map((x) => {
    const full = x.done >= x.need && x.need > 0;
    return `<tr data-id="${x.id}" data-fx="${esc(x.fixture)}">
      <td><b>${esc(x.no)}</b></td>
      <td class="fx-rec-name">${esc(x.name || "")}</td>
      <td>${esc(MONTHS_TH[x.month - 1])}</td>
      <td>${x.date ? esc(x.date.slice(8, 10) + "/" + x.date.slice(5, 7)) : "-"}</td>
      <td>${esc(x.operator || "-")}${x.note || (x.probs || []).length
        ? ` <button type="button" class="fx-rec-note" data-note="${esc(x.note)}"
             data-note-imgs="${esc((x.photos || []).map((p) => shotSrc(p.file)).join("|"))}"
             data-note-caps="${esc((x.photos || []).map((p) => p.cap).join("|"))}"
             title="${(x.probs || []).length ? `มีปัญหา ${(x.probs || []).length} รายการ` : "มีหมายเหตุ"} — กดเพื่ออ่าน">📝</button>` : ""}</td>
      <td class="fx-rec-result" title="กดดูตารางผลตรวจทั้งปีของ fixture ตัวนี้">
        <span class="fx-st ${full ? "ok" : "part"}">${x.done}/${x.need}</span>
        ${x.ng ? `<span class="pm-ng-tag">⚠ ${x.ng}</span>` : ""}
        ${x.shots ? `<span class="fx-rec-shot">📷 ${x.shots}</span>` : ""}
      </td>
      <td>${x.approved_by ? `<span class="fx-appr-ok">✓ ${esc(x.approved_by)}</span>` : `<span class="fx-appr-wait">รออนุมัติ</span>`}</td>
      <td class="fx-rec-act">
        <button type="button" class="mini-btn fx-matrix">ดูตารางทั้งปี</button>
        <button type="button" class="mini-btn fx-open">เปิดใบ</button>
        <button type="button" class="mini-btn ${x.approved_by ? "" : "mini-ok"} fx-ap" data-undo="${x.approved_by ? "1" : ""}">${x.approved_by ? "ยกเลิก" : "✓ อนุมัติ"}</button>
      </td>
    </tr>`;
  }).join("");
  $("fxRecBody").onclick = async (e) => {
    const tr = e.target.closest("tr"); if (!tr) return;
    // 📝 อ่านหมายเหตุ — ต้องดักก่อนตัวอื่น ไม่งั้นโดนกฎ "กดแถวไหนก็เปิดตาราง" กินไปก่อน
    const nb = e.target.closest(".fx-rec-note");
    if (nb) {
      const bcell = tr.querySelector("td b");
      // รูปทั้งใบ + ป้ายชื่อข้อทีละรูป (เหตุผลเดียวกับกล่องในตาราง 12 เดือน)
      const imgs = (nb.dataset.noteImgs || "").split("|").filter(Boolean);
      const caps = (nb.dataset.noteCaps || "").split("|");
      const fxNo = bcell ? bcell.textContent : "";
      // แถว "หมายเหตุ:" ถูกโชว์เป็น message อยู่แล้ว ตัดออกจากลิสต์ปัญหาไม่ให้ซ้ำ
      const probs = (RECPROBS[tr.dataset.id] || []).filter((p) => p.prob.indexOf("หมายเหตุ:") !== 0);
      return niceAlert({
        icon: "📝",
        title: probs.length ? `ปัญหาที่พบ ${probs.length} ข้อ · Fixture ${fxNo}` : `หมายเหตุ · Fixture ${fxNo}`,
        message: nb.dataset.note ? `หมายเหตุ: ${nb.dataset.note}` : "",
        items: probs.map((p) =>
          `${p.prob}\n➜ ${p.fix || "—"}${p.done ? `   ✅ แก้เสร็จ ${p.done}` : "   ⏳ ยังแก้ไม่เสร็จ"}`),
        imgs,
        imgsCap: caps.length === imgs.length ? caps : "บันทึกเพิ่มเติม",
        imgsLabel: "ดูรูปทั้งใบ",
      });
    }
    // กดที่ช่อง "ผลตรวจ" หรือปุ่ม "ดูตารางทั้งปี" -> ตาราง 12 เดือนแบบ PM
    if (e.target.closest(".fx-rec-result") || e.target.closest(".fx-matrix")) return openMatrix(tr.dataset.fx, "rec");
    if (e.target.closest(".fx-open")) return openSheet(tr.dataset.fx);
    const ap = e.target.closest(".fx-ap");
    if (!ap) return;
    const res = await api(withZone(`/api/fixture/records/${tr.dataset.id}/approve`), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ undo: ap.dataset.undo === "1", leader_name: myName() }),
    });
    if (!res || res.error) return niceAlert({ message: (res && res.error) || "ทำรายการไม่สำเร็จ" });
    loadRecords(); loadSummary();
  };
}

async function approveAll(undo) {
  const p = period();

  const msg = undo
    ? `ถอนอนุมัติใบของ ${MONTHS_TH[p.month - 1]} ${p.year + 543} ทั้งหมด`
    : `อนุมัติใบของ ${MONTHS_TH[p.month - 1]} ${p.year + 543} ที่ยังไม่อนุมัติทั้งหมด`;
  /* เดือนที่ไม่ได้เช็คที่จะใส่ "-" ให้ — ถาม server ก่อน (กติกาอยู่ที่ fxFillTargets() ที่เดียว · 28 ก.ย. 2026)
   * ไม่รวมเดือนนี้ และ fixture ที่ยังไม่เคยมีใบจริงเลย — ไม่งั้นกดทีเดียวได้ใบ "-" เป็นร้อยใบ */
  let fillN = 0;
  if (!undo) {
    try {
      const pv = await api(withZone("/api/fixture/approve-all"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year: p.year, month: p.month, week: weekVal(), preview: true }),
      });
      fillN = (pv && pv.fillCount) || 0;
    } catch {}
  }
  const pend = niceConfirm({
    icon: undo ? "↺" : "✓", title: undo ? "ถอนอนุมัติทั้งหมด" : "อนุมัติทั้งหมด",
    message: msg, danger: !!undo,
    okText: undo ? "ถอนทั้งหมด" : "อนุมัติทั้งหมด", cancelText: "ยกเลิก",
  });
  // ติ๊ก "ใส่ - ให้เดือนที่ไม่ได้เช็ค" (ติ๊กไว้ให้) เสียบเข้ากล่อง — ท่าเดียวกับหน้า PM · เก็บ element ไว้อ่านหลังกล่องปิด
  let fillBox = null;
  if (fillN) {
    const card = [...document.querySelectorAll(".nice-card")].pop();
    if (card) {
      card.querySelector(".nice-btns").insertAdjacentHTML("beforebegin",
        `<label class="apr-fill"><input type="checkbox" checked><span>ใส่ <b>"-"</b> ทุกข้อให้ fixture ที่ไม่ได้เช็ค <b>${fillN}</b> ใบ แล้วอนุมัติไปด้วย
          <small>ไม่รวมเดือนนี้ · ไม่รวมตัวที่ยังไม่เคยมีใบ · ช่างมาแก้ใบทีหลังได้</small></span></label>`);
      fillBox = card.querySelector(".apr-fill input");
    }
  }
  const go = await pend;
  if (!go) return;
  const r = await api(withZone("/api/fixture/approve-all"), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ year: p.year, month: p.month, week: weekVal(), undo: !!undo, leader_name: myName(),
      fillMissing: !!(fillBox && fillBox.checked) }),
  });
  if (!r || r.error) return niceAlert({ message: (r && r.error) || "ทำรายการไม่สำเร็จ" });
  await niceConfirm({
    icon: "✓", title: undo ? "ถอนอนุมัติแล้ว" : "อนุมัติแล้ว",
    message: `${r.changed} ใบ${r.filled ? ` · ใส่ "-" ให้เดือนที่ไม่ได้เช็ค ${r.filled} ใบ` : ""}`, okText: "เยี่ยม", cancelText: null,
  });
  loadRecords(); loadSummary();
}

/* ---------- ตั้งรหัสเข้าใช้ (ผู้ดูแลระบบ) ----------
 * ปุ่มโผล่เฉพาะ admin · รหัสเป็นของ "ทั้งพื้นที่" ไม่ใช่รายตัว เพราะ fixture มี 814 ตัว
 * และยังไม่มีป้าย QR ติดหน้า fixture (ฝั่ง server รองรับรหัสรายตัวไว้แล้วถ้าวันหน้าทำป้าย) */
async function initPassAdmin() {
  /* ⚠ ปุ่มจัดการโผล่เฉพาะ **หัวหน้าขึ้นไป** (หน้างานสั่ง 3 ก.ย. 2026)
   * แต่ทุกปุ่มบันทึกข้างในยังต้องใส่ "รหัสแอดมิน" อีกชั้น — กติกาเดียวกับ Daily → อื่นๆ
   * (หัวหน้าเข้าดูได้ แต่จะแก้อะไรต้องมีรหัสแอดมิน · server กันด้วย adminPwOK ทุกเส้น)
   * ปุ่ม 🔑 รหัสเข้าใช้ ยังเป็นของ admin อย่างเดียวเหมือนเดิม เพราะมันคือกุญแจของหน้างาน */
  if (["leader", "admin"].includes(currentRole)) {
    const o = $("fxOtherBtn");
    o.classList.remove("hidden");
    o.onclick = openOtherPanel;
    $("fxTabEdit").classList.remove("hidden");
    /* ?other=1 = เข้ามาจากปุ่มลัดในหน้า "อื่นๆ" ของแอปหลัก — กางแผงตั้งค่าให้เลย
     * (ขอมา 8 ก.ย. 2026 "จะได้เปิดที่เดียว") ล้าง param ทิ้งหลังเปิด กด F5 จะได้ไม่เด้งซ้ำ */
    try {
      const u = new URL(location.href);
      if (u.searchParams.get("other") === "1") {
        u.searchParams.delete("other");
        history.replaceState(null, "", u.pathname + u.search);
        setTimeout(openOtherPanel, 300);
      }
    } catch {}
  }
  if (currentRole !== "admin") return;
  const btn = $("fxPassBtn");
  btn.classList.remove("hidden");
  btn.onclick = openPassPanel;
}

/* ---------- แผง "อื่นๆ" (หัวหน้าขึ้นไป) ----------
 * 3 แท็บ:
 *   📷 รูปคู่มือ      — รูปตัวอย่างรายข้อของ fixture ตัวนั้น (แก้ข้อย้ายไปแท็บ 🛠️ Fixture & รายการเช็ค ของหน้าหลัก 5 พ.ย. 2026)
 *   📄 เปลี่ยนฟอร์ม   — อัป .xlsx ทับใบเดิม หรือเพิ่มใบใหม่ แล้วถอดข้อมูลใหม่
 *   📤 Export / เมล   — เปิด-ปิด Auto-Export รายพื้นที่ · ผู้รับเมล · ส่งสรุปเดี๋ยวนี้
 *
 * ⚠ รูปคู่มือและการแก้ข้อ **ผูกกับ fixture ตัวนั้น** ไม่ใช่กับชื่อข้อหรือใบเช็ค
 *   fixture แต่ละตัวคนละชิ้นงาน โรงงานแยกใบไว้อยู่แล้ว (เคยยุบรวมแล้วโดนตีกลับ)
 * รูปคู่มือไม่ใช้รหัสแอดมินแล้ว (5 พ.ย. 2026) · เปลี่ยนฟอร์มและตั้งค่ายังใส่รหัสแอดมินอีกชั้น — server กันเอง ไม่ได้พึ่งหน้าเว็บ */
let gFx = null;                       // fixture ที่กำลังจัดการอยู่

async function openOtherPanel() {
  const zone = ZONE || "FIXTURE";
  const box = document.createElement("div");
  box.className = "nice-modal";
  box.innerHTML = `<div class="nice-card fx-other-card">
    <div class="nice-head"><span class="nice-icon">⚙️</span><span class="nice-title">อื่นๆ · ${esc(zone)}</span></div>
    <div class="fx-tabs2">
      <button class="fx-tab2 on" data-t="fx">📷 รูปคู่มือ</button>
      <button class="fx-tab2" data-t="form">📄 เปลี่ยนฟอร์ม</button>
      <button class="fx-tab2" data-t="set">📤 Export / เมล</button>
    </div>
    <div id="fxOBody" class="fx-obody"></div>
    <div class="nice-btns"><button class="nice-ok">ปิด</button></div>
  </div>`;
  document.body.appendChild(box);
  const close = () => { gFx = null; box.remove(); };
  box.querySelector(".nice-ok").onclick = close;
  box.onclick = (e) => { if (e.target === box) close(); };
  const body = box.querySelector("#fxOBody");
  const TABS = { fx: tabFixture, form: tabForm, set: tabSettings };
  box.querySelectorAll(".fx-tab2").forEach((t) => {
    t.onclick = () => {
      box.querySelectorAll(".fx-tab2").forEach((x) => x.classList.toggle("on", x === t));
      TABS[t.dataset.t](body, zone);
    };
  });
  tabFixture(body, zone);
}

/* ขอรหัสแอดมินแล้วยิงงาน — กล่องเดียวจบ พิมพ์ผิดก็แก้ในกล่องเดิม ไม่ต้องเริ่มใหม่ */
async function adminDo(run, okText, subject) {
  let done = false;
  await askCode({
    title: "ยืนยันด้วยรหัสแอดมิน", subject, okText: okText || "ยืนยัน",
    verify: async (pw) => { const r = await run(pw); if (r && r.ok) { done = r; return true; } return false; },
  });
  return done;
}

/* ===== แท็บ 1: รูปคู่มือรายตัว ===== */
async function tabFixture(body) {
  gFx = null;
  body.innerHTML = `<div class="nice-msg nice-hint" id="fxGHint">เลือก fixture — รูปคู่มือเป็นของตัวนั้นตัวเดียว · แก้รายการข้อที่แท็บ 🛠️ Fixture &amp; รายการเช็ค</div>
    <input id="fxGQ" class="nice-input fx-gq" type="search" placeholder="🔍 พิมพ์เลข fixture หรือชื่อรุ่น" />
    <div id="fxGList" class="fx-glist"></div>`;
  const listEl = body.querySelector("#fxGList");
  const qEl = body.querySelector("#fxGQ");
  const hintEl = body.querySelector("#fxGHint");
  const pickMode = (on) => { qEl.style.display = on ? "" : "none"; hintEl.style.display = on ? "" : "none"; };

  const showPick = async () => {
    gFx = null;
    pickMode(true);
    const q = qEl.value.trim();
    const r = await api(withZone(`/api/fixture/list?limit=40${q ? "&q=" + encodeURIComponent(q) : ""}`));
    const rows = (r && r.rows) || [];
    listEl.innerHTML = rows.length
      ? rows.map((f) => `<div class="fx-grow fx-gpick" data-fx="${esc(f.id)}">
          <div class="fx-gname">${esc(f.no)}<span class="fx-gcount">${esc(f.name || "")}</span></div></div>`).join("")
      : `<div class="fx-gempty">ไม่พบ fixture ที่ตรงกับที่ค้น</div>`;
  };

  const showItems = async (fxId) => {
    const p = period();
    const d = await api(withZone(`/api/fixture/items/${encodeURIComponent(fxId)}?month=${p.month}`));
    if (!d || d.error) return niceAlert({ message: (d && d.error) || "เปิดไม่สำเร็จ" });
    gFx = d;
    pickMode(false);
    listEl.innerHTML = `<div class="fx-ghead">
        <button class="mini-btn" id="fxGBack">← เลือกตัวอื่น</button>
        <b>Fixture ${esc(d.no)}</b><span class="fx-gcount">${esc(d.name || "")}</span>
      </div>`
      + d.rows.map((it) => `<div class="fx-grow${it.on ? "" : " fx-grow-off"}" data-item="${esc(it.key)}">
        <div class="fx-gname">${esc(it.key)}. ${esc(it.name)}
          ${it.extra ? `<span class="fx-gtag fx-gtag-extra">เพิ่มเอง</span>` : ""}
          ${it.off ? `<span class="fx-gtag">ปิดไว้</span>`
            : (it.on ? ""
            /* ⚠ ถมทุกเดือนในใบจริง = fixture ตัวนี้ไม่มีชิ้นส่วนนี้ ไม่ใช่ "เดือนหน้าค่อยเช็ค"
             * เดิมใช้ป้ายเดียวกันทั้งคู่ หน้างานอ่านแล้วเข้าใจผิดมาแล้ว 2 รอบ (1113, 0945) */
            : (it.never ? `<span class="fx-gtag fx-gtag-none">ไม่มีข้อนี้ในใบ</span>`
                        : `<span class="fx-gtag">เดือนนี้ไม่ถึงรอบ</span>`))}</div>
        <div class="fx-gimgs">
          ${it.images.map((g) => `<span class="fx-gimg"><img src="/uploads/${esc(g.file)}?v=${g.v}" alt="" loading="lazy" /><button class="fx-gdel" data-id="${g.id}" title="ลบรูปนี้">✕</button></span>`).join("")}
          <button class="fx-gadd">＋ รูป</button>
        </div>
      </div>`).join("");
    listEl.querySelector("#fxGBack").onclick = showPick;
  };

  qEl.oninput = () => { if (!gFx) showPick(); };
  listEl.onclick = async (e) => {
    const pick = e.target.closest(".fx-gpick");
    if (pick) return showItems(pick.dataset.fx);
    const row = e.target.closest(".fx-grow");
    if (!row || !gFx) return;
    const item = row.dataset.item;

    const del = e.target.closest(".fx-gdel");
    if (del) {
      if (!await niceConfirm({ icon: "🗑️", title: "ลบรูปคู่มือ", message: `Fixture ${gFx.no} ข้อ ${item}`, okText: "ลบ", cancelText: "ยกเลิก", danger: true })) return;
      const r = await api(withZone(`/api/fixture/guides/${del.dataset.id}`), { method: "DELETE" });
      if (r && r.ok) showItems(gFx.fixture);
      else niceAlert({ message: (r && r.error) || "ลบรูปไม่สำเร็จ" });
      return;
    }
    if (!e.target.closest(".fx-gadd")) return;
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = "image/*";
    inp.onchange = async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      const dataUrl = await shrinkShot(f);
      const r = await api(withZone("/api/fixture/guides"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fixture: gFx.fixture, item, dataUrl }) });
      if (r && r.ok) showItems(gFx.fixture);
      else niceAlert({ message: (r && r.error) || "อัปรูปไม่สำเร็จ" });
    };
    inp.click();
  };
  showPick();
}

/* ===== แท็บ 2: เปลี่ยนฟอร์ม =====
 * โชว์รายชื่อใบที่ใช้อยู่ก่อน เพราะ "ชื่อไฟล์" คือกุญแจที่บอกว่าจะทับใบไหน
 * ชื่อตรงใบเดิม = ทับใบนั้น · ชื่อไม่ตรง = เพิ่มเป็นใบใหม่ (fixture ใหม่ทุกชีต) */
async function tabForm(body) {
  body.innerHTML = `<div class="nice-msg nice-hint">อัปไฟล์ .xlsx ที่โรงงานส่งมา —
    <b>ชื่อตรงกับใบเดิม = ทับใบนั้น</b> ระบบสำรองใบเก่าไว้ให้ · <b>ชื่อใหม่ = เพิ่มเป็นใบใหม่</b> ทุกชีตในไฟล์เป็น fixture ใหม่ · แล้วถอดข้อมูลใหม่ทั้งพื้นที่</div>
    <div id="fxFForms" class="fx-fout"></div>
    <button class="nice-scan" id="fxFPick">📄 เลือกไฟล์ .xlsx</button>
    <div id="fxFOut" class="fx-fout"></div>`;
  const out = body.querySelector("#fxFOut");
  const st = await api(withZone("/api/fixture/settings"));
  const forms = (st && st.forms) || [];
  const wrap = body.querySelector("#fxFForms");
  if (!forms.length) wrap.innerHTML = `<div class="fx-ferr">พื้นที่นี้ยังไม่มีใบเช็ค</div>`;
  else {
    /* FIXTURE มี 105 ใบ — ใส่ช่องกรองไว้ ไม่งั้นต้องเลื่อนหาชื่อเอง (BOSCH มี 3 ใบ ไม่ต้องกรอง) */
    wrap.innerHTML = `<div class="fx-fdiff">
      <div class="fx-setlab">ใบที่ใช้อยู่ตอนนี้ ${forms.length} ใบ</div>
      ${forms.length > 8 ? `<input id="fxFQ" class="nice-input fx-gq" type="search" placeholder="🔍 กรองชื่อใบ" />` : ""}
      <div id="fxFList" class="fx-flist"></div></div>`;
    const listEl = wrap.querySelector("#fxFList");
    const draw = (q) => {
      const hit = q ? forms.filter((f) => f.base.toLowerCase().includes(q.toLowerCase())) : forms;
      listEl.innerHTML = hit.length
        ? hit.map((f) => `<div class="fx-frow"><code>${esc(f.base)}</code><span class="fx-gcount">${f.count} ตัว</span></div>`).join("")
        : `<div class="fx-gempty">ไม่พบใบที่ชื่อตรงกับที่ค้น</div>`;
    };
    draw("");
    const qEl = wrap.querySelector("#fxFQ");
    if (qEl) qEl.oninput = () => draw(qEl.value.trim());
  }
  body.querySelector("#fxFPick").onclick = () => {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = ".xlsx";
    inp.onchange = async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      out.textContent = "กำลังอ่านไฟล์…";
      const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
      const a = await api(withZone("/api/fixture/form/analyze"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: f.name, dataUrl }),
      });
      if (!a || a.error) { out.innerHTML = `<div class="fx-ferr">${esc((a && a.error) || "อ่านไฟล์ไม่สำเร็จ")}</div>`; return; }
      if (a.isNew) {
        out.innerHTML = `<div class="fx-fdiff">
          <div>ใบใหม่: <b>${esc(a.dest)}</b></div>
          <div class="fx-fok">+ Fixture ใหม่ ${a.found.length} ตัว: ${esc(a.found.join(", "))}</div>
          ${a.skipped ? `<div>ข้าม ${a.skipped} ชีตที่ไม่ใช่ใบ maintenance</div>` : ""}
          ${a.needWeek ? `<label class="fx-setlab2">รอบเดินเช็ค<select id="fxFWeek" class="nice-input fx-setin"><option value="1">Week 1</option><option value="2">Week 2</option><option value="3">Week 3</option><option value="4">Week 4</option></select></label>` : ""}
          <button class="btn-approve-all" id="fxFGo">ยืนยันเพิ่มใบใหม่</button></div>`;
        out.querySelector("#fxFGo").onclick = async () => {
          const wk = out.querySelector("#fxFWeek");
          const r = await adminDo((pw) => api(withZone("/api/fixture/form/save"), {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: pw, job: a.job, week: wk ? wk.value : "" }) }), "เพิ่มใบใหม่", a.dest);
          if (!r) { out.innerHTML = `<div class="fx-ferr">ยกเลิก หรือรหัสแอดมินไม่ถูกต้อง</div>`; return; }
          out.innerHTML = `<div class="fx-fok">เพิ่มใบใหม่แล้ว · fixture ${r.before} → ${r.after} ตัว${r.reloaded ? "" : "<br>⚠ โหลดข้อมูลใหม่ไม่สำเร็จ ให้รีสตาร์ทเซิร์ฟเวอร์"}</div>`;
          search(); loadSummary();
        };
        return;
      }
      out.innerHTML = `<div class="fx-fdiff">
        <div>ใบที่จะทับ: <b>${esc(a.dest)}</b></div>
        <div>ของเดิม ${a.before.fixtures} ชีต → ของใหม่ ${a.after.sheets.length} ชีต</div>
        ${a.missing.length ? `<div class="fx-ferr">⚠ ${esc(a.warn)}</div>` : ""}
        ${a.added.length ? `<div class="fx-fok">+ ชีตใหม่: ${esc(a.added.join(", "))}</div>` : ""}
        <button class="btn-approve-all" id="fxFGo">ยืนยันเปลี่ยนฟอร์ม</button></div>`;
      out.querySelector("#fxFGo").onclick = async () => {
        const r = await adminDo((pw) => api(withZone("/api/fixture/form/save"), {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: pw, job: a.job }) }), "เปลี่ยนฟอร์ม", a.dest);
        if (!r) { out.innerHTML = `<div class="fx-ferr">ยกเลิก หรือรหัสแอดมินไม่ถูกต้อง</div>`; return; }
        out.innerHTML = `<div class="fx-fok">เปลี่ยนฟอร์มแล้ว · fixture ${r.before} → ${r.after} ตัว${r.reloaded ? "" : "<br>⚠ โหลดข้อมูลใหม่ไม่สำเร็จ ให้รีสตาร์ทเซิร์ฟเวอร์"}</div>`;
        search(); loadSummary();
      };
    };
    inp.click();
  };
}

/* ===== แท็บ 3: Auto-Export / เมล ===== */
async function tabSettings(body) {
  body.innerHTML = `<div class="fx-set">กำลังโหลด…</div>`;
  const st = await api(withZone("/api/fixture/settings"));
  if (!st || st.error) { body.innerHTML = `<div class="fx-ferr">${esc((st && st.error) || "โหลดไม่สำเร็จ")}</div>`; return; }
  body.innerHTML = `<div class="fx-set">
    <div class="fx-setrow">
      <div class="fx-setlab">Auto-Export สิ้นเดือน</div>
      <label class="fx-sw"><input type="checkbox" id="fxSAuto" ${st.autoExport ? "checked" : ""} /> <span>เปิดใช้กับพื้นที่นี้</span></label>
      <div class="fx-sethint">ปลายทาง: ${st.netPath ? esc(st.netPath) : "<i>ยังไม่ได้ตั้ง — ตั้งที่หน้าตั้งค่าระบบ</i>"}
        ${st.netOn ? "" : "<br>⚠ Auto-Export ปิดอยู่ <b>ทั้งระบบ</b> — เปิดที่หน้าตั้งค่าระบบก่อน สวิตช์นี้ถึงจะมีผล"}</div>
    </div>
    <div class="fx-setrow">
      <div class="fx-setlab">เมลสรุปประจำเดือน</div>
      <label class="fx-sw"><input type="checkbox" id="fxSMailAuto" ${st.autoMail ? "checked" : ""} /> <span>ส่งอัตโนมัติ วันสุดท้ายของเดือน (เช้า)</span></label>
      <div class="fx-sethint">ในเมลมีลิงก์เข้าหน้า ${esc(st.zone)} ให้กดเช็ค/อนุมัติได้เลย · ไม่แนบไฟล์ (รอบหนึ่ง 100+ ไฟล์)</div>
      <label class="fx-setlab2">ผู้รับ (To)</label>
      <input id="fxSTo" class="nice-input fx-setin" type="text" value="${esc(st.mailTo)}" placeholder="${esc(st.mailFallback || "name@company.com")}" />
      <label class="fx-setlab2">สำเนา (Cc)</label>
      <input id="fxSCc" class="nice-input fx-setin" type="text" value="${esc(st.mailCc)}" placeholder="เว้นว่างได้" />
      <div class="fx-sethint">${st.mailReady ? "" : "⚠ ยังไม่ได้ตั้งค่า SMTP ที่หน้าตั้งค่าระบบ — ส่งเมลไม่ได้ "}${!st.mailTo && st.mailFallback ? "ไม่ใส่ = ใช้ที่อยู่กลาง " + esc(st.mailFallback) : ""}</div>
    </div>
    <div class="fx-setbtns">
      <button class="btn-approve-all" id="fxSSave">บันทึกการตั้งค่า</button>
      <button class="mini-btn" id="fxSMail">📧 ส่งสรุปเดี๋ยวนี้</button>
    </div>
    <div id="fxSOut" class="fx-fout"></div>
  </div>`;
  const out = body.querySelector("#fxSOut");
  body.querySelector("#fxSSave").onclick = async () => {
    const r = await adminDo((pw) => api(withZone("/api/fixture/settings"), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pw, autoExport: body.querySelector("#fxSAuto").checked,
        autoMail: body.querySelector("#fxSMailAuto").checked,
        mailTo: body.querySelector("#fxSTo").value.trim(), mailCc: body.querySelector("#fxSCc").value.trim() }) }), "บันทึก");
    out.innerHTML = r ? `<div class="fx-fok">บันทึกแล้ว</div>` : `<div class="fx-ferr">ไม่สำเร็จ</div>`;
  };
  body.querySelector("#fxSMail").onclick = async () => {
    const p = period();
    const r = await adminDo((pw) => api(withZone("/api/fixture/mail-now"), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pw, year: p.year, month: p.month }) }), "ส่งเมล");
    out.innerHTML = r
      ? `<div class="fx-fok">ส่งไปที่ ${esc(r.to)} แล้ว · ครบ ${r.done} · ไม่ครบ ${r.partial} · ยังไม่เริ่ม ${r.none}</div>`
      : `<div class="fx-ferr">ส่งไม่สำเร็จ — ตรวจรหัสแอดมิน / ผู้รับ / การตั้งค่า SMTP</div>`;
  };
}

/* แผงรหัสเข้าใช้ + QR (ผู้ดูแลระบบเท่านั้น) — รวมทุกอย่างที่ต้องใช้ตอนติดตั้งหน้างานไว้ที่เดียว
 * ให้เหมือนแผง "รหัสเครื่อง" ของ Daily → อื่นๆ: ตั้งรหัส / สุ่มรหัส / พิมพ์ป้าย QR */
async function openPassPanel() {
  const zone = ZONE || "FIXTURE";
  const st = await api(withZone("/api/fixture/passcode"));
  const box = document.createElement("div");
  box.className = "nice-modal";
  box.innerHTML = `<div class="nice-card">
    <div class="nice-head"><span class="nice-icon">🔑</span><span class="nice-title">รหัสเข้าใช้ · ${esc(zone)}</span></div>
    <div class="nice-msg">ตอนนี้: <b>${st && st.required ? "ต้องใส่รหัสก่อนเปิดใบ" : "ยังไม่ได้ตั้งรหัส — เปิดใบได้เลย"}</b></div>
    <div class="fx-pass-btns">
      <button class="mini-btn" id="ppRandom">🎲 สุ่มรหัสรายตัวทั้งพื้นที่</button>
      <button class="mini-btn" id="ppSet">✏️ ตั้งรหัสรวมของพื้นที่</button>
      <button class="mini-btn" id="ppQr">🏷️ พิมพ์ป้าย QR</button>
      <button class="mini-btn" id="ppOff">ล้างรหัสรวม</button>
    </div>
    <div class="nice-msg nice-hint">🎲 สุ่มรายตัว = แต่ละ fixture มีรหัสของตัวเอง แบบเดียวกับเครื่องใน AUTOMATION/SIS
      · ไม่กระทบป้าย QR ที่พิมพ์ไปแล้ว ไม่ต้องพิมพ์ใหม่</div>
    <div class="nice-btns"><button class="nice-ok">ปิด</button></div>
  </div>`;
  document.body.appendChild(box);
  const close = () => box.remove();
  const qrPage = () => window.open("/qr-print?zone=" + encodeURIComponent(zone), "_blank");
  box.querySelector(".nice-ok").onclick = close;
  box.onclick = (e) => { if (e.target === box) close(); };
  box.querySelector("#ppQr").onclick = () => { close(); qrPage(); };

  box.querySelector("#ppRandom").onclick = async () => {
    close();
    let done = null;
    await askCode({
      title: "สุ่มรหัสรายตัวทั้งพื้นที่",
      subject: "พื้นที่ " + zone,
      hint: "ยืนยันด้วยรหัสแอดมิน · รหัสเดิมของทุกตัวจะถูกแทนที่",
      okText: "สุ่มเลย",
      verify: async (pw) => {
        const r = await api(withZone("/api/fixture/passcode/randomize"), {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: pw }),
        });
        if (r && r.ok) { done = r; return true; }
        return false;
      },
    });
    if (!done) return;
    passRequired = true; passClear();
    const go = await niceConfirm({
      icon: "🎲", title: "สุ่มรหัสแล้ว",
      message: `${done.fixtures.length} ตัว — ดูรหัสของแต่ละตัวได้ที่หน้าพิมพ์ป้าย QR`,
      okText: "เปิดหน้าพิมพ์ป้าย", cancelText: "ปิด",
    });
    if (go) qrPage();
  };

  box.querySelector("#ppOff").onclick = () => { close(); setZoneCode(""); };
  box.querySelector("#ppSet").onclick = async () => {
    close();
    const nw = await askCode({
      title: "ตั้งรหัสรวมของพื้นที่",
      subject: "พื้นที่ " + zone,
      hint: "ใช้รหัสเดียวกันทั้งพื้นที่ (ถ้ามีรหัสรายตัวที่สุ่มไว้ ตัวนั้นจะชนะรหัสนี้)",
      okText: "ถัดไป", reveal: true,
      verify: async () => true,          // ยังไม่ต้องตรวจ ตัวจริงตรวจตอนบันทึก
    });
    if (nw !== null) setZoneCode(nw);
  };
}

/* ตั้ง/ล้างรหัสรวมของพื้นที่ — กล่องยืนยันยิง API จริงใน verify
 * รหัสแอดมินผิด server ตอบ 403 แล้วกล่องบอก "รหัสไม่ถูกต้อง" พิมพ์ใหม่ได้ในกล่องเดิม */
async function setZoneCode(wanted) {
  const zone = ZONE || "FIXTURE";
  let saved = null;
  await askCode({
    title: "ยืนยันด้วยรหัสแอดมิน",
    subject: wanted ? "จะตั้งรหัสเป็น: " + wanted : "จะล้างรหัสรวมของพื้นที่นี้",
    hint: "รหัสแอดมินของระบบ (คนละตัวกับรหัสเข้าใช้)",
    okText: "บันทึก",
    verify: async (adminPw) => {
      const r = await api(withZone("/api/fixture/passcode"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: adminPw, code: wanted }),
      });
      if (r && r.ok) { saved = r; return true; }
      return false;
    },
  });
  if (!saved) return;
  passRequired = !!saved.required;
  passClear();                           // รหัสเปลี่ยนแล้ว ตัวที่จำไว้ใช้ไม่ได้
  await niceConfirm({
    icon: "🔑", title: saved.required ? "ตั้งรหัสแล้ว" : "ล้างรหัสรวมแล้ว",
    message: saved.required
      ? "ช่างต้องใส่รหัสนี้ก่อนเปิดใบเช็คของพื้นที่นี้ (ผู้ดูแลระบบไม่ต้องใส่)"
      : "ถ้าไม่มีรหัสรายตัวเหลืออยู่ ก็เปิดใบได้เลยโดยไม่ต้องใส่รหัส",
    okText: "เรียบร้อย", cancelText: null,
  });
}

/* ---------- เข้าสู่ระบบ (โครงเดียวกับ spare.js / app.js ทุกจุด) ----------
 * เดิมหน้านี้ไม่มีหน้า login เลย — ไปหยิบ token จาก sessionStorage ที่หน้าอื่นทิ้งไว้
 * ใครเปิด /fixture ตรง ๆ โดยไม่ผ่านหน้าอื่นก่อน จะกลายเป็น "ไม่มีตัวตน" กรอกอะไรไม่ได้
 * และไม่มีอะไรบอกว่าต้องล็อกอิน */
function showApp() { $("loginScreen").classList.add("hidden"); $("fxApp").classList.remove("hidden"); }
function showLogin() { $("loginScreen").classList.remove("hidden"); $("fxApp").classList.add("hidden"); }
function toggleRegister(show) {
  $("regBox").style.display = show ? "block" : "none";
  $("loginBox").style.display = show ? "none" : "block";
}
function setSession(tk, u) {
  token = tk;
  try { sessionStorage.setItem("dcm_token", tk); } catch {}
  me = { name: u.username, displayName: u.displayName || "" };
  /* ⚠ ต้องเก็บ user เต็ม ๆ ไว้ ไม่ใช่แค่ชื่อกับ role — zoneReadOnly() ต้องใช้ u.zones
   * (pubUser() ฝั่ง server ส่ง zone/zones/allZones มาให้อยู่แล้ว) */
  myUser = u;
  currentRole = u.role || "guest";
  // ซ่อนปุ่มตามสิทธิ์ — คลาสเดียวกับหน้าอื่น (admin.css เป็นคนซ่อน)
  document.body.classList.toggle("role-noedit", !["member", "leader", "admin"].includes(currentRole));
  document.body.classList.toggle("role-noapprove", !["leader", "admin"].includes(currentRole));
  document.body.classList.toggle("role-noadmin", currentRole !== "admin");
  /* โชว์ชื่อคนที่ล็อกอินอยู่บนปุ่มออกจากระบบ — เครื่องหน้างานใช้ร่วมกันหลายคน
   * ต้องเห็นได้ทันทีว่าตอนนี้กำลังกรอกในนามใคร ไม่งั้นเซ็นผิดคนแล้วไม่รู้ตัว */
  const lo = $("fxLogout"), meEl = $("fxMe");
  if (meEl) meEl.textContent = myName() ? myName() + " · " : "";
  if (lo) lo.classList.remove("hidden");
}
/* ⚠ ต้องเรียก closeSheet() ก่อนเสมอ — ถ้ากำลังกรอกใบค้างอยู่จะถามก่อนว่าจะทิ้งไหม
 *   ไม่งั้นกดพลาดแล้วผลทั้งใบหาย (หน้างานเคยเจอตอนกดพื้นหลัง 10 ก.ย. 2026) */
async function doLogout() {
  if (!$("fxModal").classList.contains("hidden")) {
    await closeSheet();
    if (!$("fxModal").classList.contains("hidden")) return;   // ผู้ใช้เลือก "กรอกต่อ"
  }
  if (!await niceConfirm({ icon: "⏏", title: "ออกจากระบบ",
    message: myName() ? `ออกจากบัญชีของ ${myName()} ใช่ไหม` : "ออกจากระบบใช่ไหม",
    okText: "ออกจากระบบ", cancelText: "ยกเลิก" })) return;
  try { await api("/api/auth/logout", { method: "POST" }); } catch {}
  token = ""; try { sessionStorage.removeItem("dcm_token"); } catch {}
  location.href = "/?zone=" + (ZONE || "FIXTURE");   // กลับหน้าแรกของพื้นที่เดิม ไม่ใช่หน้ารวม
}
async function doLogin() {
  const username = $("loginName").value.trim(), password = $("loginPass").value;
  if (!username) { $("loginErr").textContent = "กรุณากรอกชื่อผู้ใช้"; return; }
  const r = await api("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }) });
  if (r && r.ok) { setSession(r.token, r.user); startApp(); }
  else $("loginErr").textContent = (r && r.error) || "เข้าสู่ระบบไม่สำเร็จ";
}
async function doGuest() {
  const r = await api("/api/auth/guest", { method: "POST" });
  if (r && r.ok) { setSession(r.token, r.user); startApp(); }
}
async function doRegister() {
  const username = $("regName").value.trim(), password = $("regPass").value;
  /* ชื่อจริง — server บังคับ (ยกเว้นเลขพนักงานที่มีในทะเบียน Name_List)
   * ไม่เช็คซ้ำที่นี่ ปล่อยให้ server ตอบ จะได้ไม่บล็อกคนที่ระบบรู้ชื่ออยู่แล้ว */
  const name = ($("regReal") ? $("regReal").value : "").trim();
  if (username.length < 2 || password.length < 3) { $("regErr").textContent = "ชื่อ ≥ 2 ตัว, รหัส ≥ 3 ตัว"; return; }
  // สมัครจากหน้าไหน = เป็นสมาชิกของพื้นที่นั้น (กติกาเดียวกับ spare.js)
  const r = await api("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password, name, zone: ZONE || "FIXTURE" }) });
  if (r && r.ok) { $("regErr").style.color = "#16a34a"; $("regErr").textContent = r.message || "สมัครแล้ว รออนุมัติ"; setTimeout(() => toggleRegister(false), 2000); }
  else { $("regErr").style.color = "#dc2626"; $("regErr").textContent = (r && r.error) || "สมัครไม่สำเร็จ"; }
}
function bindLogin() {
  $("loginBtn").onclick = doLogin;
  $("guestBtn").onclick = doGuest;
  $("registerBtn").onclick = doRegister;
  $("showRegister").onclick = () => toggleRegister(true);
  $("showLogin").onclick = () => toggleRegister(false);
  $("loginName").addEventListener("keydown", (e) => { if (e.key === "Enter") $("loginPass").focus(); });
  $("loginPass").addEventListener("keydown", (e) => { if (e.key === "Enter") doLogin(); });
}

/* ---------- ธีม (ตัวเดียวกับหน้าอื่น) ---------- */
function initTheme() {
  let dark = false;
  try {
    const s = localStorage.getItem("dcm_theme");
    dark = s ? s === "dark" : (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  } catch {}
  const apply = (d) => {
    document.body.classList.toggle("dark", !!d);
    $("themeToggle").textContent = d ? "☀️" : "🌙";
    try { localStorage.setItem("dcm_theme", d ? "dark" : "light"); } catch {}
  };
  apply(dark);
  $("themeToggle").onclick = () => apply(!document.body.classList.contains("dark"));
}

/* เริ่มแอปจริง — เรียกหลังผ่านหน้า login แล้วเท่านั้น */
/* กระดิ่งขอ Setup (18 พ.ย. 2026) — ช่าง fixture เปิดหน้านี้ค้างทั้งกะ ตัวเดียวกับหน้า Daily (setupbell.js) ถามใหม่ทุกครั้งที่ SSE บอกว่ามีของใหม่ */
function fxBell() {
  const zone = ZONE || "FIXTURE", pill = $("setupAlertPill");
  pill.href = "/setup?zone=" + encodeURIComponent(zone);
  window.setupBell.refresh(zone, token, currentRole);
}
async function startApp() {
  showApp();
  initPassAdmin();       // ปุ่ม 🔑 โผล่เฉพาะ admin — ต้องรู้ว่าเป็นใครก่อน จึงอยู่ตรงนี้
  renderZoneWarn();      // แถบ "ดูได้อย่างเดียว" ถ้าบัญชีนี้ไม่ได้อยู่พื้นที่นี้
  applyZoneLabel();
  fxBell();
  await buildFilters();
  loadSummary();
  await search();
  /* มาจากป้าย QR (?f=1171) — เปิดใบตัวนั้นให้เลย ไม่ต้องให้ช่างมาค้นเองอีกรอบ
   * (openSheet จะไปเรียก ensurePass ซึ่งใช้โทเคน ?k= ที่ติดมากับลิงก์ผ่านด่านให้เอง)
   * ทำครั้งเดียวต่อการโหลดหน้า กด "ปิด" แล้วไม่เด้งซ้ำ */
  if (QR.fixture && !window.__fxQrDone) {
    window.__fxQrDone = true;
    $("fxQ").value = QR.fixture;
    await search();
    openSheet(QR.fixture);
  }
}

(async function init() {
  initTheme();
  initShots();      // ปุ่มกล้องของใบเช็ค (ผูก event แบบ delegate ครั้งเดียว)
  initMxShots();    // กดจุด 📷 ในตารางทั้งปีแล้วเปิดรูปเลย (เหมือนตาราง Daily)
  initGallery();    // กล่องดูรูป (ลูกศรซ้าย-ขวา / Esc) — markup #lightbox อยู่ใน fixture.html
  bindLogin();
  $("fxQ").oninput = () => { clearTimeout(searchTimer); fxResetPage(); searchTimer = setTimeout(() => (fxView === "rec" ? loadRecords() : search()), 250); };
  $("fxClear").onclick = () => { $("fxQ").value = ""; fxResetPage(); (fxView === "rec" ? loadRecords() : search()); $("fxQ").focus(); };
  $("fxTabCheck").onclick = () => switchView("check");
  $("fxTabRec").onclick = () => switchView("rec");
  $("fxTabEdit").onclick = () => switchView("edit");
  $("fxRecStatus").onchange = loadRecords;
  $("fxApproveAll").onclick = () => approveAll(false);
  $("fxUnapproveAll").onclick = () => approveAll(true);
  /* ⚠ ห่อด้วย arrow — ผูก closeSheet ตรง ๆ จะได้ event object เป็นอาร์กิวเมนต์แรก
   * ซึ่ง truthy แปลว่า force=true = ปิดเงียบโดยไม่ถาม (ย้อนกลับไปเป็นบั๊กเดิมพอดี) */
  $("fxClose").onclick = () => closeSheet();
  $("fxCancel").onclick = () => closeSheet();
  $("fxDelete").onclick = deleteSheet;
  /* แถบกรองสถานะ — ปุ่มมากับ HTML อยู่แล้ว ผูกตรง ๆ ได้ ไม่ต้อง delegate */
  document.querySelectorAll("#fxStatus .fx-sbtn").forEach((b) => {
    b.onclick = () => { fxStatus = b.dataset.st; fxResetPage(); search(); };
  });
  $("fxSave").onclick = saveSheet;
  /* แตะอะไรในใบก็ถือว่ามีของที่ยังไม่ได้บันทึก — ใช้ capture เพื่อให้ได้ทุกช่อง
   * ทั้งติ๊ก O/X (change), พิมพ์ค่า/หมายเหตุ (input) และช่องเลือกไฟล์รูปของ shots.js
   * ผูกครั้งเดียวตอนเปิดหน้า ไม่ใช่ทุกครั้งที่เปิดใบ (จะซ้อนกันเรื่อย ๆ) */
  ["input", "change"].forEach((ev) =>
    $("fxModal").addEventListener(ev, () => { fxDirty = true; }, true));
  /* ---- ด่านล็อกอิน (ท้ายสุด หลังผูกปุ่มครบแล้ว) ----
   * มี token เดิมก็เช็คว่ายังใช้ได้ไหม ใช้ไม่ได้/ไม่มี = โชว์หน้า login
   * แพตเทิร์นเดียวกับ initLogin() ใน spare.js */
  if (token) {
    const r = await api("/api/auth/me");
    if (r && r.user) { setSession(token, r.user); await startApp(); }
    else { token = ""; try { sessionStorage.removeItem("dcm_token"); } catch {} showLogin(); }
  } else showLogin();
  /* ⚠ ข้ามข้อที่บังคับแนบรูป (Probe Pin) — จุดประสงค์ของกติกานั้นคือ "ต้องเดินไปดูของจริง"
   * ถ้าปุ่มนี้ติ๊กให้ด้วย จะได้ใบที่กดบันทึกไม่ผ่านทุกครั้ง แล้วคนก็จะงงว่าติดตรงไหน */
  $("fxAllOk").onclick = () => {
    const mustShot = new Set(curFx && curFx.shotExempt ? []
      : ((curFx && curFx.lines) || []).filter((l) => l.shot).map((l) => l.key));
    $("fxChecklist").querySelectorAll(".pm-item2:not(.fx-item-off)").forEach((row) => {
      if (mustShot.has(row.dataset.key)) return;
      const o = row.querySelector('.fx-in-sym[value="O"]');
      if (!o) return;
      o.checked = true;
      row.querySelectorAll(".pm-tg").forEach((t) => t.classList.toggle("on", t.contains(o)));
      row.querySelector(".pm-mon-cell").classList.add("cell-on");
      row.classList.add("pm-item-done");
    });
    updateProgress(); syncNoteShot();
  };
  $("fxAllClear").onclick = () => {
    $("fxChecklist").querySelectorAll(".fx-in-sym").forEach((r) => { r.checked = false; });
    $("fxChecklist").querySelectorAll(".fx-in-val").forEach((i) => { i.value = ""; });
    $("fxChecklist").querySelectorAll(".pm-tg").forEach((t) => t.classList.remove("on"));
    $("fxChecklist").querySelectorAll(".pm-mon-cell").forEach((c) => c.classList.remove("cell-on"));
    $("fxChecklist").querySelectorAll(".pm-item2").forEach((r) => r.classList.remove("pm-item-done"));
    updateProgress(); syncNoteShot();
  };
  $("fxLogout").onclick = doLogout;
  $("fxExport").onclick = () => {
    const p = period();
    location.href = withZone(`/api/fixture/export?year=${p.year}&month=${p.month}` + (weekVal() ? `&week=${weekVal()}` : ""));
  };
  /* ⚠ **ไม่ผูกการกดพื้นหลังให้ปิดใบ** — ดูเหตุผลที่ closeSheet()
   * (กล่องเล็ก ๆ ของ ui.js ยังกดพื้นหลังปิดได้ตามเดิม เพราะไม่มีอะไรให้เสีย) */
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("fxModal").classList.contains("hidden")) closeSheet();
  });
  // มีคนอื่นบันทึก -> อัปเดตตัวเลข (หน่วงรวบรอบเหมือนหน้า Daily)
  let t = null;
  try {
    const es = new EventSource("/api/events");
    es.onmessage = (ev) => {
      let d; try { d = JSON.parse(ev.data); } catch { return; }
      // server รีสตาร์ต = SSE ต่อใหม่ = ได้ป้ายเวอร์ชันใหม่ -> เตือนว่าหน้านี้เป็นของเก่า
      if (d.type === "connected") { checkAppVersion(d.ver); return; }
      if (d.type !== "update") return;
      clearTimeout(t); t = setTimeout(() => { fxBell(); loadSummary(); if (fxView === "rec") loadRecords(); else search(); }, 1200);
    };
  } catch {}
})();
