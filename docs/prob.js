/* ===== กล่อง "ข้อที่ผิดปกติ" ของใบ Daily + PM — ยกกติกามาจากใบ fixture (BOSCH) =====
 * ขอมา 7 ก.ย. 2026: "การเช็คแบบใส่ค่าและผิดปกติของใน AUTO และ SIS ตั้งให้เหมือน BOSCH
 *                    ส่วนในบันทึกเพิ่มเติมจัดการให้หน่อย ทั้ง PM และ DAILY ทั้ง 3 ZONE"
 *
 * ของที่ยกมาจาก public/fixture.js มี 4 อย่าง — เหมือนกันทุกอย่างเท่าที่ทำได้:
 *   1. ค่าที่กรอกถูกตัดสินด้วยเกณฑ์สด ๆ ตอนพิมพ์ (เขียว = ในเกณฑ์ · แดง = หลุดเกณฑ์)
 *   2. ข้อที่ผิดปกติ (ติ๊ก X หรือค่าหลุดเกณฑ์) กางช่อง "ปัญหาที่พบ / การแก้ใข" ให้ที่ข้อนั้นเลย
 *   3. ติ๊ก "แก้เสร็จแล้ว" -> บังคับรูป "หลังแก้ไข" (รูปที่ถ่ายตอนเจอ = รูปก่อนแก้ไข)
 *   4. สรุปข้อที่ผิดปกติทั้งใบไปแปะเหนือ "บันทึกเพิ่มเติม" — **อ่านอย่างเดียว ไม่ต้องพิมพ์ซ้ำ**
 *
 * ⚠ ไฟล์นี้ไม่รู้จัก Daily/PM — คนเรียก (app.js) เป็นคนบอกว่าข้อไหนผิดปกติและชื่อข้อคืออะไร
 *   เพราะสองใบตัดสิน "ผิดปกติ" คนละแบบ (Daily = ติ๊ก X · PM = กดปุ่ม ⚠) แต่กล่องเหมือนกัน
 * ⚠ เกณฑ์ของ Daily อยู่ใน spec ("0.4-0.6 Mpa") ส่วน PM อยู่ใน method ("ต้องอยู่ระหว่าง 9.50-10.00 mm.")
 *   ทั้งคู่อ่านด้วย probRange() ตัวเดียวกัน — อ่านไม่ได้ = ไม่ตัดสินเลย (กติกาเดียวกับ bandOf() ของ fixture)
 * ⚠ **เกณฑ์มี 2 แบบ อย่าเอาไปปนกัน** (ยกมาจาก bandOf() ของ fixture ทั้งดุ้น 7 ก.ย. 2026):
 *     spec  = ค่าที่วัดใหม่ทุกครั้ง (Guide Lock Jig 9.50-10.00 mm.)
 *             อยู่ในช่วง = ปกติ · นอกช่วง = ผิดปกติ
 *     count = **เลขนับสะสม** (จำนวนครั้งการใช้ Probe pin 5,500-6,000 Short)
 *             น้อยกว่าช่วง = ปกติ · **อยู่ในช่วง = ถึงคิวเปลี่ยน (เหลือง)** · เกินช่วง = ต้องเปลี่ยนแล้ว (แดง)
 *   ถ้าตัดสิน count ด้วยกติกา spec จะกลายเป็น "5,750 อยู่ในเกณฑ์ ✓ เขียว" ทั้งที่แปลว่าถึงคิวเปลี่ยน
 *   — ซึ่งกลับหัวกลับหางกับใบ fixture ที่หน้างานใช้อยู่
 * ⚠ คีย์รูป "หลังแก้ไข" ต้องเป็น after:<เลขข้อ> ให้ตรงกับ AFTER_PRE ของ public/fixture.js
 *   และตรงกับที่ server อ่านไปเก็บเป็น item.imagesAfter
 */

const PROB_AFTER = "after:";
function probAfterKey(no) { return PROB_AFTER + no; }

/* "9.50-10.00 mm." / "0.4-0.6 Mpa" / "ต้องอยู่ระหว่าง 3015-3685 mJ" -> {min,max}
 * ⚠ ต้องเอา "เลขสองตัวที่คร่อมขีด" เท่านั้น ห้ามกวาดเลขทั้งประโยคมาใช้สองตัวแรก
 *   "วัดขนาด FCT 1 ตัวที่ 1-2 และ FCT 2 ตัวที่ 1-2" เคยกลายเป็นเกณฑ์ 1-1 (เจอ 8 ก.ย. 2026
 *   ที่ PM SIS ข้อ 8) ผลคือค่าที่วัดได้ทุกค่าถูกตีว่า "หลุดเกณฑ์" หมด
 * กติกา 2 ชั้น:
 *   1. ช่วงที่มีคำบอกลำดับนำหน้า ("ตัวที่ 1-2", "จุดที่ 1-4") = เลขลำดับ ไม่ใช่เกณฑ์ ข้ามไป
 *   2. ถ้าประโยคมีคำว่า "ระหว่าง" ให้เอาช่วงที่อยู่ **หลัง** คำนั้นเท่านั้น
 * อ่านไม่ได้ = คืน null = ไม่ตัดสินอะไรเลย ปล่อยผ่านเหมือนเดิม (กติกาเดียวกับ bandOf() ของ fixture) */
const PROB_ORDINAL = /(ตัวที่|จุดที่|ข้อที่|อันที่|แถวที่|ชุดที่|ช่องที่|no\.?|#)\s*$/i;
function probRange(text) {
  const s = String(text || "");
  const RANGE = /(\d[\d,]*(?:\.\d+)?)\s*[-–]\s*(\d[\d,]*(?:\.\d+)?)/g;
  const at = s.indexOf("ระหว่าง");
  let m, hit = null;
  while ((m = RANGE.exec(s))) {
    if (at >= 0 && m.index < at) continue;                  // มี "ระหว่าง" แต่ช่วงนี้อยู่ก่อนคำนั้น
    if (PROB_ORDINAL.test(s.slice(0, m.index))) continue;   // "ตัวที่ 1-2" = ลำดับ ไม่ใช่เกณฑ์
    hit = m; break;
  }
  if (!hit) return probTolRange(s);
  const a = +String(hit[1]).replace(/,/g, ""), b = +String(hit[2]).replace(/,/g, "");
  if (!isFinite(a) || !isFinite(b)) return null;
  const flip = a > b;
  /* เก็บ "ข้อความดิบ" ของเลขไว้ด้วย — ในฟอร์มจริงเขียน 9.50-10.00 แต่ toLocaleString
   * จะตัดศูนย์ท้ายเหลือ 9.5-10 ซึ่งอ่านแล้วเหมือนคนละเกณฑ์กับใบกระดาษ */
  return { min: Math.min(a, b), max: Math.max(a, b),
    minT: String(flip ? hit[2] : hit[1]), maxT: String(flip ? hit[1] : hit[2]) };
}
/* เกณฑ์แบบ "ค่ากลาง ± ระยะ" (24 ก.ย. 2026) — "90 ± 10°C" = 80-100 · "12 ± 0.5 Volt" = 11.5-12.5
 * ใช้เฉพาะตอนไม่มีช่วง A-B ในข้อความ · ไม่มีค่ากลาง ("ใกล้เคียงกับเครื่องมือวัด ±10 °C") หรือเป็น % = ไม่ตัดสิน
 * ⚠ เลขทศนิยมต้องไม่ยาวเกินเลขในใบ (0.1+0.2) — ปัดตามจำนวนหลักของตัวเลขที่เขียนไว้ */
function probTolRange(s) {
  /* ⚠ ห้ามมีหน่วยคั่นระหว่างค่ากลางกับ ± ("0.1 Ω / 100 w ± 0.1" ของ FCT1982 — ตัวที่วัดคือ 0.1 Ω ไม่ใช่ 100)
   *   อนุญาตแค่ ° ("100° ± 10°") · มีหน่วยคั่น = อ่านไม่ออก = ไม่ตัดสิน (ยังกรอกค่า + ถ่ายรูปได้ตามปกติ) */
  const m = /(\d[\d,]*(?:\.\d+)?)\s*°?\s*±\s*(\d[\d,]*(?:\.\d+)?)(\s*%)?/.exec(s);
  if (!m || m[3]) return null;
  const c = +m[1].replace(/,/g, ""), t = +m[2].replace(/,/g, "");
  if (!isFinite(c) || !isFinite(t) || !t) return null;
  const dp = Math.max(...[m[1], m[2]].map((x) => (x.split(".")[1] || "").length));
  const f = (n) => n.toFixed(dp);
  return { min: +f(c - t), max: +f(c + t), minT: f(c - t), maxT: f(c + t) };
}
// ข้อความเกณฑ์ที่เอาไปโชว์ — ใช้เลขดิบจากฟอร์มถ้ามี · เกณฑ์ "เทียบกับข้ออื่น" (b.match) = ค่าของข้อนั้นค่าเดียว
const probRangeText = (b) => (!b ? "" : b.match ? `${b.minT} (ค่าข้อ ${b.match})`
  : `${b.minT || probNum(b.min)} - ${b.maxT || probNum(b.max)}`);
/* ---------- ข้อที่ "ต้องตรงกับค่าของอีกข้อ" (22 ต.ค. 2026 — PM DISPENSE ข้อ 9 ค่าตาชั่ง เทียบค่า Shot ข้อ 8) ----------
 * หน้างาน: "ข้อ 9 อยากให้เป็นว่าค่าข้อ 8 เท่ากับค่าข้อ 9 ไหม เป็นเหมือนการเทียบว่าตรงกัน"
 * ดูจากวิธีการ: "...ตรงกับค่า Shot ข้อ 8" → ref "8" · เกณฑ์ = ค่าที่กรอกในข้อ ref (min = max = ค่านั้น เท่ากันพอดี)
 * ใช้ probJudge/probPaint/ธง ⚠ ชุดเดิมได้ทั้งหมด · ข้อ ref ยังไม่กรอก = ไม่มีเกณฑ์ = ยังไม่ตัดสิน */
const probMatchRef = (text) => { const m = /ตรงกับ.{0,25}?ข้อ\s*(\d+)/.exec(String(text || "")); return m ? m[1] : null; };
function probMatchBand(ref, raw) {
  const s = String(raw == null ? "" : raw).trim(), v = parseFloat(s.replace(/,/g, ""));
  if (!ref || !isFinite(v)) return null;
  return { min: v, max: v, minT: s, maxT: s, kind: "spec", match: String(ref) };
}
/* ---------- ข้อ "นับสะสม" (Probe Pin) ----------
 * ใบ fixture ดูจากชื่อข้อ (`จำนวนครั้งที่ใช้ Probe Pin`) เพราะเกณฑ์ฝังในชื่อ
 * แต่ใบ Daily/PM เขียนคนละสำนวน ("จำนวนครั้งการใช้", "ตรวจสอบ Probe pin") และเกณฑ์อยู่ใน spec
 * จึงจับที่ **ชื่อข้อมีคำว่า Probe Pin** พอ — ข้อที่ไม่มีช่วงตัวเลขก็ไม่ถูกตัดสินอยู่แล้ว
 * (เช่น "ตรวจสอบ Probe pin — ต้องไม่หัก ไม่งอ" ของ SIS ยังเป็น O/X ตามเดิม)
 * ⚠ ตั้งใจ **ไม่** เหมาว่าเลขหลักพันทุกข้อคือเลขนับ — จะเปิดเพิ่มก็แก้ที่ probIsCount() ที่เดียว
 * 6 ต.ค. 2026: ใบ SIS ฉบับใหม่มี "ตรวจสอบจำนวนการใช้งานของ Connector" (ถึง 55,000 แจ้ง · ไม่เกิน 60,000)
 *   เป็นเลขนับแบบเดียวกัน -> นับเป็น count ด้วย (จับ "จำนวน…Connector" ไม่ใช่ทุกข้อที่มีคำว่า Connector) */
const PROB_COUNT_RE = /probe\s*pin|จำนวน.*connector/i;
const probIsCount = (name) => PROB_COUNT_RE.test(String(name || ""));
// ชื่อของที่เปลี่ยน — ใช้บนปุ่ม "เปลี่ยน … แล้ว"
const probPartOf = (name) => (/connector/i.test(String(name || "")) && !/probe\s*pin/i.test(String(name || "")) ? "Connector" : "PROBE PIN");
/* เกณฑ์พร้อมชนิด — คนเรียกส่ง "ชื่อข้อ" มาด้วยเสมอ (ข้อย่อยส่งชื่อข้อแม่) */
function probBand(name, text) {
  const r = probRange(text);
  if (!r) return null;
  r.kind = probIsCount(name) ? "count" : "spec";
  return r;
}

/* คืน "" = ตัดสินไม่ได้ (ไม่มีเกณฑ์ / ยังไม่ได้กรอก)
 *   spec : ok = ในเกณฑ์ · ng = หลุดเกณฑ์
 *   count: ok = ยังไม่ถึงคิว · warn = ถึงคิวเปลี่ยน · ng = เลยเกณฑ์ ต้องเปลี่ยนแล้ว */
function probJudge(band, value) {
  if (!band) return "";
  const v = parseFloat(String(value == null ? "" : value).replace(/,/g, ""));
  if (!isFinite(v)) return "";
  if (band.kind === "count") return v < band.min ? "ok" : (v <= band.max ? "warn" : "ng");
  return (v >= band.min && v <= band.max) ? "ok" : "ng";
}
const probNum = (n) => Number(n).toLocaleString("en-US");
/* ข้อความใต้ช่อง — ถ้อยคำต้องตรงกับ paintBand() ของ public/fixture.js
 * คนที่เช็ค BOSCH แล้วมาเช็ค AUTOMATION ต่อจะได้อ่านเจอประโยคเดิม */
function probBandText(band, st) {
  if (!band || !st) return "";
  const rng = probRangeText(band);
  if (band.kind === "count") {
    return st === "ok" ? `✓ ยังไม่ถึงเกณฑ์เปลี่ยน (เกณฑ์ ${rng})`
      : st === "warn" ? `⚠ ถึงเกณฑ์เปลี่ยนแล้ว (${rng})`
      : `✕ เลยเกณฑ์ ต้องเปลี่ยน (เกิน ${band.maxT || probNum(band.max)})`;
  }
  if (band.match) return st === "ok" ? `✓ ตรงกับค่าข้อ ${band.match} (${band.minT})` : `✕ ไม่ตรงกับค่าข้อ ${band.match} (${band.minT})`;
  return st === "ok" ? `✓ อยู่ในเกณฑ์ ${rng}`
                     : `✕ หลุดเกณฑ์ — ต้องอยู่ระหว่าง ${rng}`;
}
/* ทาสีช่องกรอกค่าตามเกณฑ์ + เขียนบรรทัดบอกใต้ช่อง
 * host = การ์ดของข้อนั้น (.chk-row ของ Daily / .pm-item2 ของ PM) · inp = ช่องที่พิมพ์
 * band เก็บไว้ที่ inp.dataset.band เป็น JSON ตั้งแต่ตอนวาด (คนเรียกเป็นคนใส่ให้) */
function probPaint(inp) {
  let band = null;
  try { band = inp.dataset.band ? JSON.parse(inp.dataset.band) : null; } catch { band = null; }
  const st = probJudge(band, inp.value);
  inp.classList.remove("prob-val-ok", "prob-val-warn", "prob-val-ng");
  if (st) inp.classList.add("prob-val-" + st);
  // บรรทัดบอกเกณฑ์วางไว้ "ถัดจากช่อง" เสมอ (พ่อเดียวกัน) — Daily อยู่ใน .chk-main · PM อยู่ใน label
  const line = inp.parentElement ? inp.parentElement.querySelector(".prob-band-msg") : null;
  if (line) {
    line.textContent = probBandText(band, st);
    line.className = "prob-band-msg" + (st ? " prob-band-msg-" + st : "");
  }
  return st;
}

/* ---------- กล่องปัญหา (HTML) ----------
 * ctx  = "daily" | "pm"  (คีย์ของ SHOTS ใน shots.js)
 * no   = เลขข้อ · s = ของที่บันทึกไว้ {problem,fix,done} · ro = อ่านอย่างเดียว
 * cap  = ป้ายชื่อข้อของรูป (ไว้โชว์ตอนกดดูรูปใหญ่)
 * ⚠ ลำดับสำคัญ: กล้อง "ก่อนแก้ไข" (แถบรูปเดิมของข้อ) ต้องอยู่ **เหนือ** กล่องนี้เสมอ
 *   ไม่งั้นอ่านจากบนลงล่างจะเจอ "หลังแก้ไข" ก่อน "ก่อนแก้ไข" — บทเรียนจากใบ fixture */
function probBox(ctx, no, s, ro, cap) {
  s = s || {};
  const k = String(no);
  const dis = ro ? " disabled" : "";
  return `<div class="prob-box hidden" data-ctx="${escapeHtml(ctx)}" data-no="${escapeHtml(k)}">
    <div class="prob-row">
      <label class="prob-f"><span>ปัญหาที่พบ</span>
        <input type="text" class="prob-in prob-prob" maxlength="200" placeholder="เจออะไร"
          value="${escapeHtml(s.problem || "")}"${dis} /></label>
      <label class="prob-f"><span>การแก้ใข</span>
        <input type="text" class="prob-in prob-fix" maxlength="200" placeholder="ทำอะไรไป"
          value="${escapeHtml(s.fix || "")}"${dis} /></label>
    </div>
    <label class="prob-done-tg ${s.done ? "on" : ""}">
      <input type="checkbox" class="prob-done" ${s.done ? "checked" : ""}${dis} />
      <span class="prob-done-box">✓</span><span class="prob-done-lbl">แก้เสร็จแล้ว</span>
    </label>
    <div class="prob-after hidden">
      <div class="prob-shot-lbl">📷 รูปหลังแก้ไข</div>
      ${shotBar(ctx, probAfterKey(k), ro, (cap || `ข้อ ${k}`) + " · หลังแก้ไข")}
    </div>
  </div>`;
}
/* ---------- ปุ่ม "🔧 เปลี่ยน PROBE PIN แล้ว" ----------
 * โผล่เฉพาะข้อนับสะสม (kind === "count") — ท่าเดียวกับ .fx-repl ของใบ fixture
 * ติ๊กแล้ว = เริ่มนับหนึ่งใหม่ เลขสะสมที่ค้างไว้จะไม่ถูกยกมาให้เดือน/วันถัดไปอีก */
function probReplBox(no, checked, ro, name) {
  return `<label class="prob-repl ${checked ? "on" : ""}">
    <input type="checkbox" class="prob-in-repl" data-no="${escapeHtml(String(no))}"
      ${checked ? "checked" : ""}${ro ? " disabled" : ""} />
    <span class="prob-repl-box">✓</span><span>🔧 เปลี่ยน ${escapeHtml(probPartOf(name))} แล้ว</span>
  </label>`;
}

/* ---------- ป้ายเลขที่ "ค้างไว้" จากใบก่อน ----------
 * เหมือน carryChip() ของ public/fixture.js ทุกอย่าง — Probe Pin เป็นเลขสะสม
 * เปิดใบใหม่มาช่องว่างเปล่า คนกรอกต้องเห็นว่ารอบก่อนนับไว้เท่าไร
 * carry = { v, when, repl:{when} } — server เป็นคนคิดให้ (ดู GET /api/records/carry)
 * กดที่เลข = เติมลงช่อง (ส่วนใหญ่นับต่อจากเลขเดิม ไม่ต้องพิมพ์ใหม่ทั้งก้อน) */
/* asTyped = โชว์เลขตามที่กรอก (ค่าวัดของใบ PM: 9.90 ต้องไม่กลายเป็น 9.9) — ไม่ส่ง = จัดรูปแบบเลขนับสะสมเหมือนเดิม */
function probCarryChip(carry, band, asTyped) {
  if (!carry) return "";
  const isCount = band && band.kind === "count";
  const what = isCount ? "นับสะสมล่าสุด" : "ค่าครั้งก่อน";
  const st = carry.v ? probJudge(band, carry.v) : "";
  const raw = String(carry.v == null ? "" : carry.v).replace(/,/g, "");
  const shown = !asTyped && carry.v && raw !== "" && isFinite(+raw) ? probNum(+raw) : carry.v;
  const parts = [];
  if (carry.v) parts.push(`<b class="prob-carry-v" data-v="${escapeHtml(String(carry.v))}"`
    + ` title="กดเพื่อเติมเลขนี้ลงช่อง">${escapeHtml(String(shown))}</b>`
    + (carry.when ? ` <span class="prob-carry-when">(${escapeHtml(carry.when)})</span>` : ""));
  if (carry.repl) parts.push(`<span class="prob-carry-repl">🔧 เปลี่ยนล่าสุด ${escapeHtml(carry.repl.when || "")}`
    + (carry.v ? "" : " — เริ่มนับใหม่") + `</span>`);
  if (!parts.length) return "";
  return `<div class="prob-carry ${st ? "prob-carry-" + st : ""}">⏳ ${what}: ${parts.join(" · ")}</div>`;
}

// ป้าย "รูปก่อนแก้ไข" ที่ไปแปะเหนือแถบรูปเดิมของข้อ — โผล่เฉพาะตอนข้อนั้นผิดปกติ
const PROB_BEFORE_LBL = `<div class="prob-shot-lbl prob-before-lbl hidden">📷 รูปก่อนแก้ไข</div>`;

// อ่านค่าที่กรอกในกล่องของข้อหนึ่ง — ไม่มีกล่อง (ข้อปกติ) = คืน {} เปล่า
function probRead(host) {
  const box = host && host.querySelector(".prob-box");
  if (!box) return {};
  const g = (sel) => { const e = box.querySelector(sel); return e ? e.value.trim() : ""; };
  const dn = box.querySelector(".prob-done");
  const out = {};
  const p = g(".prob-prob"), f = g(".prob-fix");
  if (p) out.problem = p;
  if (f) out.fix = f;
  if (dn && dn.checked) out.done = true;
  const after = shotsFor(box.dataset.ctx, probAfterKey(box.dataset.no));
  if (after) out.imagesAfter = after;
  return out;
}

/* ---------- "ข้อความนี้ระบบเป็นคนเติมไว้ใช่ไหม" — ใช้ตอนเปิดใบเก่า ----------
 * ใบที่บันทึกไว้ก่อน 9 ก.ย. 2026 อาจมี "ปัญหาที่พบ" ค้างอยู่ทั้งที่ข้อนั้นกลับเป็นปกติแล้ว
 * (บั๊กเดิม: ติ๊ก X แล้วติ๊กกลับ ข้อความที่ระบบเติมไม่ถูกลบ เลยถูกบันทึกติดไปด้วย)
 * เปิดใบพวกนั้นขึ้นมาข้อจะยังแดงค้าง — ต้องแยกให้ออกว่าข้อความนั้นเป็นของระบบ ไม่ใช่ของคน
 * ⚠ เทียบกับ **สำนวนของระบบเป๊ะ ๆ** เท่านั้น (3 แบบ ตาม chkAutoProblem/pmAutoProblem)
 *   ข้อความที่คนพิมพ์เองแทบไม่มีทางตรงรูปนี้ และต่อให้ตรงก็ยังไม่ถูกลบ เพราะเงื่อนไขใน
 *   probSync บังคับว่าต้องไม่มีวิธีแก้ / ติ๊กแก้เสร็จ / รูปหลังแก้ไข ค้างอยู่เลยสักอย่าง
 * ⚠ ตั้งใจไม่ใช้ RegExp — ชื่อข้อในฟอร์มจริงมีทั้ง ( ) . + ซึ่งต้อง escape แล้วพลาดง่าย */
function probLooksAuto(name, text) {
  const t = String(text || "").trim(), nm = String(name || "").trim();
  if (!t || !nm) return false;
  if (t === nm + ": ผิดปกติ") return true;                      // ติ๊ก X
  if (t === nm + ": ถึงกำหนดเปลี่ยน Probe Pin") return true;     // ติ๊กเปลี่ยน Pin
  if (t.indexOf(nm + " = ") !== 0) return false;                // ค่าหลุดเกณฑ์
  const tail = t.slice(nm.length + 3);
  return tail.slice(-1) === ")"
    && (tail.indexOf("(นอกเกณฑ์ · ") > 0 || tail.indexOf("(ถึงคิวเปลี่ยน · ") > 0);
}
// ข้อความที่กรอกอยู่ในช่อง "ปัญหาที่พบ" ของข้อนั้น (ข้อที่ไม่มีกล่อง = "")
function probProbText(host) {
  const box = host && host.querySelector(".prob-box");
  const p = box && box.querySelector(".prob-prob");
  return p ? p.value.trim() : "";
}

/* กาง/พับกล่องตามสถานะข้อ + เติมข้อความตั้งต้นให้ครึ่งหนึ่ง
 * bad  = ข้อนี้ผิดปกติไหม (คนเรียกตัดสินเอง) · autoText = ข้อความตั้งต้นของ "ปัญหาที่พบ"
 * initial = กำลังเปิดใบขึ้นมา (ห้ามแตะของที่คนกรอกไว้ ห้ามติ๊กอะไรให้) */
function probSync(host, bad, autoText, initial, stale) {
  const box = host && host.querySelector(".prob-box");
  if (!box) return;
  const p0 = box.querySelector(".prob-prob");
  const fx0 = box.querySelector(".prob-fix");
  const dn0 = box.querySelector(".prob-done");
  const nAfter = (shotsFor(box.dataset.ctx, probAfterKey(box.dataset.no)) || []).length;
  /* ---------- ข้อกลับมา "ปกติ" แล้ว ต้องหายแดงจริง ๆ (หน้างานเจอ 9 ก.ย. 2026) ----------
   * เดิม: ติ๊ก X -> ระบบเติม "ปัญหาที่พบ" ให้ -> ติ๊กกลับเป็น O (หรือกดซ้ำเพื่อยกเลิก)
   *       -> ข้อความที่ระบบเติมยังค้าง -> กล่องแดงยังกางอยู่ + สรุปหัวใบยังนับว่าเป็นข้อผิดปกติ
   *       + ตอนบันทึกยังส่ง problem ติดไปลงใบ Excel ทั้งที่ข้อนั้นปกติแล้ว
   * กติกาการลบ (ระวังมาก ห้ามลบของที่คนพิมพ์เอง):
   *   - ลบเฉพาะข้อความที่ธง auto ยังติดอยู่ = ระบบเป็นคนเติม คนยังไม่ได้พิมพ์ทับ
   *   - ต้องไม่มีอะไรอื่นค้างอยู่เลย (ไม่มีวิธีแก้ ไม่ติ๊กแก้เสร็จ ไม่มีรูปหลังแก้ไข)
   *   - ตอนเปิดใบ (initial) ธง auto ไม่ได้ติดมากับใบ จึงให้คนเรียกบอกมาเองว่าข้อความที่
   *     บันทึกไว้ "เป็นสำนวนของระบบเป๊ะ" ไหม (stale = probLooksAuto) — ใช้กับใบเก่าที่บันทึกตอนบั๊ก */
  if (!bad && !initial && fx0.dataset.fromRepl === "1") { fx0.value = ""; delete fx0.dataset.fromRepl; }
  if (!bad && !fx0.value.trim() && !dn0.checked && !nAfter
      && (initial ? stale : p0.dataset.auto === "1")) { p0.value = ""; delete p0.dataset.auto; }
  const has = !!(p0.value.trim() || fx0.value.trim() || dn0.checked || nAfter);
  box.classList.toggle("hidden", !(bad || has));
  const bl = host.querySelector(".prob-before-lbl");
  if (bl) bl.classList.toggle("hidden", !(bad || has));
  /* เติม "ปัญหาที่พบ" ให้ตอนยังว่าง และ **อัปเดตตามค่าที่กรอกใหม่** ตราบใดที่คนยังไม่พิมพ์ทับ
   * (จำด้วย dataset.auto) ไม่งั้นกรอก 5,750 แล้วแก้เป็น 7,000 ข้อความจะค้างที่เลขเก่า
   * = ใบบันทึกว่าเจอ 5,750 แต่ค่าจริงในใบคือ 7,000 ซึ่งเป็นข้อมูลที่ขัดกันเอง
   * คนพิมพ์ทับเมื่อไร ธงหลุด แล้วระบบจะไม่แตะข้อความนั้นอีกเลย */
  const p = box.querySelector(".prob-prob");
  if (bad && autoText && !initial && (!p.value.trim() || p.dataset.auto === "1")) {
    p.value = autoText; p.dataset.auto = "1";
  }
  probAutoDone(host, initial);
  probAfterSync(host);
}

/* ติ๊ก "แก้เสร็จแล้ว" ให้อัตโนมัติเมื่อกรอกวิธีแก้ — ปลดเองได้ (กติกาเดียวกับใบ fixture)
 * ⚠ ตอนเปิดใบ (initial) ห้ามติ๊กให้ — ใบเก่ามีวิธีแก้กรอกไว้อยู่แล้ว ถ้าติ๊กให้
 *   คนที่แค่เข้ามาแก้คำผิดจะโดนบังคับหารูป "หลังแก้ไข" ของงานเมื่อเดือนที่แล้วมาแนบ */
function probAutoDone(host, initial) {
  const box = host.querySelector(".prob-box"); if (!box) return;
  const dn = box.querySelector(".prob-done"); if (!dn) return;
  const fx = box.querySelector(".prob-fix");
  const want = !!(fx && fx.value.trim());
  /* ⚠ ข้อความที่ระบบเติมให้เองตอนติ๊ก "เปลี่ยน PROBE PIN แล้ว" **ห้ามนับว่าเป็นการบอกว่าแก้เสร็จ**
   * ไม่งั้นจะกลายเป็นกับดัก: ติ๊กเปลี่ยน Pin -> ระบบเติมวิธีแก้ -> ระบบติ๊กแก้เสร็จให้ ->
   * ระบบบังคับรูปหลังแก้ไข -> **บันทึกไม่ได้เลย** ทั้งที่คนแค่จะบอกว่าเปลี่ยน Pin
   * (หน้างานเจอจริง 8 ก.ย. 2026) · คนพิมพ์ทับเมื่อไร ธงหลุด แล้วกลับมาทำงานตามปกติ */
  if (fx && fx.dataset.fromRepl === "1") return;
  if (initial) { if (want) dn.dataset.auto = "1"; return; }
  if (want && dn.dataset.auto !== "1") { dn.checked = true; dn.dataset.auto = "1"; }
  if (!want) { dn.checked = false; delete dn.dataset.auto; }
  const tg = box.querySelector(".prob-done-tg");
  if (tg) tg.classList.toggle("on", dn.checked);
}
// กล้อง "หลังแก้ไข" โผล่เมื่อติ๊กแก้เสร็จ หรือมีรูปติดอยู่แล้ว (ใบเก่า)
function probAfterSync(host) {
  const box = host.querySelector(".prob-box"); if (!box) return;
  const dn = box.querySelector(".prob-done");
  const has = (shotsFor(box.dataset.ctx, probAfterKey(box.dataset.no)) || []).length;
  const wrap = box.querySelector(".prob-after");
  if (wrap) wrap.classList.toggle("hidden", !((dn && dn.checked) || has));
}

/* ---------- สรุปข้อที่ผิดปกติ ไปแปะเหนือ "บันทึกเพิ่มเติม" ----------
 * rows = [{no,name,problem,fix,done,images,after,ctx}] — คนเรียกรวบรวมมาให้
 * **อ่านอย่างเดียว** ทั้งข้อความและรูปดึงจากที่กรอกไว้ที่ข้อนั้นแล้ว ไม่ต้องพิมพ์/ถ่ายซ้ำ
 * กดที่รายการ = เด้งไปที่ข้อนั้น (แก้ที่ต้นทางที่เดียว ข้อมูลจึงไม่มีทางขัดกันเอง) */
function probSumShots(ctx, key, label, imgs, missText, cap) {
  return `<div class="prob-sum-side">
    <div class="prob-sum-side-h">📷 ${escapeHtml(label)}</div>
    ${imgs.length
      ? `<div class="prob-sum-imgs" data-ctx="${escapeHtml(ctx)}" data-shotkey="${escapeHtml(String(key))}"
           data-cap="${escapeHtml(cap)}" title="${escapeHtml(cap)} — กดดูรูปใหญ่">`
        + imgs.map((f) => `<img src="${escapeHtml(shotSrc(f))}" alt="" loading="lazy" />`).join("") + `</div>`
      : `<i class="prob-sum-miss">${escapeHtml(missText)}</i>`}
  </div>`;
}
function probRenderSum(box, rows, onJump) {
  if (!box) return;
  box.classList.toggle("hidden", !rows.length);
  if (!rows.length) { box.innerHTML = ""; return; }
  const miss = (t) => `<i class="prob-sum-miss">${t}</i>`;
  box.innerHTML = `<div class="prob-sum-h">📋 ข้อที่ผิดปกติในใบนี้ ${rows.length} ข้อ`
    + ` <span>— ดึงจากที่กรอกไว้ที่แต่ละข้อแล้ว ไม่ต้องพิมพ์หรือถ่ายรูปซ้ำตรงนี้ · กดเพื่อไปแก้ที่ข้อนั้น</span></div>`
    + rows.map((r) => {
      const cap = `ข้อ ${r.no}. ${r.name || ""}`;
      return `<div class="prob-sum-it" data-no="${escapeHtml(String(r.no))}" role="button" tabindex="0">
        <div class="prob-sum-k">ข้อ ${escapeHtml(String(r.no))}. ${escapeHtml(r.name || "")}</div>
        <div class="prob-sum-l"><b>ปัญหาที่พบ</b> ${r.problem ? escapeHtml(r.problem) : miss("ยังไม่ได้กรอก")}</div>
        <div class="prob-sum-l"><b>การแก้ใข</b> ${r.fix ? escapeHtml(r.fix) : miss("ยังไม่ได้กรอก")}
          ${r.done ? `<span class="prob-sum-done">✅ แก้เสร็จแล้ว</span>` : ""}</div>
        <div class="prob-sum-pair">
          ${probSumShots(r.ctx, r.no, "ก่อนแก้ไข", r.images || [], "ยังไม่ได้แนบรูปก่อนแก้", cap + " · ก่อนแก้ไข")}
          ${r.done || (r.after || []).length
            ? probSumShots(r.ctx, probAfterKey(r.no), "หลังแก้ไข", r.after || [],
                "ยังไม่ได้แนบรูปหลังแก้", cap + " · หลังแก้ไข") : ""}
        </div>
      </div>`;
    }).join("");
  /* อ่านรายชื่อรูปจาก SHOTS ตอนคลิก ไม่ยัดลง attribute — รูปที่เพิ่งถ่ายเป็น data URL
   * ยัดซ้ำอีกชุดคือกินหน่วยความจำเป็นเมกะ ๆ ต่อใบ (บทเรียนจากใบ fixture) */
  box.querySelectorAll(".prob-sum-imgs").forEach((gal) => {
    gal.onclick = (e) => {
      e.stopPropagation();
      const list = (shotsFor(gal.dataset.ctx, gal.dataset.shotkey) || []).map(shotSrc);
      if (!list.length) return;
      const at = [...gal.querySelectorAll("img")].indexOf(e.target);
      openGallery(list, at < 0 ? 0 : at, gal.dataset.cap || "");
    };
  });
  box.querySelectorAll(".prob-sum-it").forEach((el) => {
    const no = el.dataset.no;
    el.onclick = () => onJump(no);
    el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onJump(no); } };
  });
}

/* ผูกปุ่ม/ช่องในกล่องปัญหาของทั้งใบทีเดียว
 * hostSel = ตัวเลือกของ "การ์ดหนึ่งข้อ" · onChange = ให้คนเรียกไปวาดสรุปใหม่ */
function probBind(rootSel, hostSel, onChange) {
  const root = document.querySelector(rootSel); if (!root) return;
  root.querySelectorAll(".prob-box").forEach((box) => {
    const host = box.closest(hostSel);
    box.querySelectorAll(".prob-in").forEach((inp) => {
      inp.oninput = () => {
        delete inp.dataset.auto;          // พิมพ์เองแล้ว = ระบบห้ามเขียนทับอีก
        delete inp.dataset.fromRepl;      // แก้ข้อความเอง = ถือว่าเป็นวิธีแก้ของคน ไม่ใช่ของระบบ
        probAutoDone(host); probAfterSync(host); onChange();
      };
    });
    const dn = box.querySelector(".prob-done");
    if (dn) dn.onchange = async () => {
      delete dn.dataset.auto;                       // ติ๊ก/ปลดเอง = ไม่ใช่ของอัตโนมัติแล้ว
      const tg = box.querySelector(".prob-done-tg");
      if (tg) tg.classList.toggle("on", dn.checked);
      probAfterSync(host);
      onChange();
      // ติ๊กว่าแก้เสร็จ = ต้องมีรูปผลงาน — พาไปที่ปุ่มกล้องเลย ไม่ต้องให้ไปหาเอง
      if (dn.checked && !(shotsFor(box.dataset.ctx, probAfterKey(box.dataset.no)) || []).length) {
        const wrap = box.querySelector(".prob-after");
        if (wrap) wrap.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    };
  });
}
