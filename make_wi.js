/* สร้าง WI (Work Instruction) ตามฟอร์มโรงงาน WI/AOI.xlsx — เนื้อหาอยู่ที่ wi_content.js
 *   node make_wi.js            ทุกเล่ม  → WI/<ชื่อเล่ม>.xlsx + .pdf
 *   node make_wi.js srv adm    เฉพาะเล่ม (ใช้ key)
 * ไฟล์นี้แค่จัดหน้า (ขั้นไหนลงหน้าไหน แถวไหน ภาพใหญ่เท่าไร) แล้วส่ง JSON ให้ make_wi.ps1 เติมลงฟอร์มผ่าน Excel COM
 * ภาพหน้าจออยู่ WI/img/<ชื่อ>.png คู่กับ <ชื่อ>.json ({w,h,marks}) — marks = กรอบแดงชี้ปุ่ม แบบใบ AOI
 * รายละเอียด / กติกา: docs/manual.md หัวข้อ "WI"
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { BOOKS } = require("./wi_content.js");

const ROOT = __dirname;
const WI = path.join(ROOT, "WI");
const TEMPLATE = path.join(WI, "AOI.xlsx");
const IMG = path.join(WI, "img");

// ขนาดฟอร์มหน้า step (pt) — วัดจากชีต "2" ของ AOI.xlsx
const ROW = 19.8;          // แถว 5..39 ของตัวใบ
const BODY_ROWS = 35;      // แถว 5..39
const IMG_W = 376;         // คอลัมน์ C:L กว้าง 386 pt เว้นขอบ
const IMG_MAX_H = 300;     // ภาพเดียวสูงไม่เกินนี้ ให้หน้าหนึ่งได้ 2-3 ขั้นแบบใบ AOI
const LINE_H = 14;         // ตัวอักษร 10 pt + สระไทย
// ตัวอักษรต่อบรรทัดของแต่ละช่อง (นับเฉพาะตัวที่กินที่ ไม่นับสระบน/ล่าง วรรณยุกต์)
const CPL = { text: 68, part: 9, tools: 13, check: 28, caution: 24, risk: 23 };
const SYM_H = { IS: 32, CTA: 25 };

const width = (s) => String(s).replace(/[ัิ-ฺ็-๎]/g, "").length;
const linesOf = (s, cpl) => String(s || "").split("\n").reduce((n, ln) => n + Math.max(1, Math.ceil(width(ln) / cpl)), 0);
const rowsFor = (lines) => Math.ceil((lines * LINE_H + 4) / ROW);

function imgInfo(name) {
  const png = path.join(IMG, name + ".png"), meta = path.join(IMG, name + ".json");
  if (!fs.existsSync(png) || !fs.existsSync(meta)) throw new Error("ไม่มีภาพ " + png);
  return { path: png, ...JSON.parse(fs.readFileSync(meta, "utf8")) };
}

/* วางภาพของขั้นหนึ่งในกรอบกว้าง IMG_W สูงไม่เกิน maxH — คืน {h, imgs:[{path,x,y,w,h,marks}]} */
function placeImages(names, stack, maxH) {
  const infos = names.map(imgInfo);
  const gap = 8;
  let items;
  if (infos.length === 1 || stack) {
    // ซ้อนบน-ล่าง เต็มความกว้าง
    const nat = infos.map((m) => IMG_W * m.h / m.w);
    const total = nat.reduce((a, b) => a + b, 0) + gap * (infos.length - 1);
    const k = Math.min(1, maxH / total);
    let y = 0;
    items = infos.map((m, i) => { const w = IMG_W * k, h = nat[i] * k, it = { m, x: 0, y, w, h }; y += h + gap; return it; });
  } else {
    // เรียงข้างกัน ความสูงเท่ากัน
    const ratios = infos.map((m) => m.w / m.h);
    let h = (IMG_W - gap * (infos.length - 1)) / ratios.reduce((a, b) => a + b, 0);
    h = Math.min(h, maxH);
    let x = 0;
    items = infos.map((m, i) => { const w = h * ratios[i], it = { m, x, y: 0, w, h }; x += w + gap; return it; });
  }
  const h = Math.max(...items.map((it) => it.y + it.h));
  return {
    h,
    imgs: items.map(({ m, x, y, w, h }) => {
      const s = w / m.w;
      return { path: m.path, x: +x.toFixed(1), y: +y.toFixed(1), w: +w.toFixed(1), h: +h.toFixed(1),
        marks: (m.marks || []).map((k) => ({ l: +(k.x * s).toFixed(1), t: +(k.y * s).toFixed(1), w: +(k.w * s).toFixed(1), h: +(k.h * s).toFixed(1) })) };
    }),
  };
}

/* อีโมจิไม่มีในฟอนต์ของฟอร์ม (Cambria) — ใน PDF / ตอนพิมพ์กลายเป็นกล่อง · เขียนเป็นคำแทน (เช่น "ปุ่มรูปกุญแจ") */
function noEmoji(book) {
  const bad = JSON.stringify(book).match(/[\u{1F000}-\u{1FFFF}️]/gu);
  if (bad) throw new Error(`${book.key}: มีอีโมจิ ${[...new Set(bad)].join(" ")} — เปลี่ยนเป็นคำ`);
}

function layoutBook(book) {
  noEmoji(book);
  const steps = [];
  const sections = [];
  let n = 0;
  for (const sec of book.sections) {
    const first = n + 1;
    for (const st of sec.steps) steps.push({ ...st, no: "4." + ++n });
    sections.push({ t: sec.t, from: first, to: n });
  }
  const pages = [];
  let page = [], used = 0;
  const measure = (st, maxImgH) => {
    const text = (st.head ? [st.head] : []).concat(st.t).join("\n");
    const tr = rowsFor(linesOf(text, CPL.text));
    const side = Math.max(...["part", "tools", "check", "caution", "risk"].map((k) => rowsFor(linesOf(st[k] || "-", CPL[k]))));
    const symH = (st.sym || []).reduce((a, s) => a + SYM_H[s] + 6, 0);
    const names = st.img ? [].concat(st.img) : [];
    const im = names.length ? placeImages(names, st.stack, maxImgH) : { h: 0, imgs: [] };
    const ir = names.length ? Math.ceil((im.h + 8) / ROW) : 0;
    const rows = Math.max(tr + ir, side, Math.ceil((symH + 8) / ROW)) + 1;
    return { text, tr, im, rows, names };
  };
  for (const st of steps) {
    if (st.newPage && page.length) { pages.push(page); page = []; used = 0; }
    let m = measure(st, IMG_MAX_H);
    const left = BODY_ROWS - used;
    if (m.rows > left) {
      // ย่อภาพให้พอที่เหลือได้ ถ้าย่อแล้วยังเห็นชัด (≥ 60 % ของขนาดเดิม) — ไม่งั้นขึ้นหน้าใหม่
      const room = (left - 1 - m.tr) * ROW - 8;
      const fits = m.names.length && room >= m.im.h * 0.6 && room > 80;
      if (fits) m = measure(st, room);
      if (!fits || m.rows > left) {
        if (page.length) pages.push(page);
        page = []; used = 0;
        if (m.rows > BODY_ROWS) m = measure(st, (BODY_ROWS - 1 - m.tr) * ROW - 8);
      }
    }
    page.push({ no: st.no, r1: 5 + used, r2: 5 + used + m.rows - 1, textRows: m.tr, text: m.text, headLen: st.head ? st.head.length : 0,
      part: st.part || "-", tools: st.tools || "-", check: st.check || "-", caution: st.caution || "-", risk: st.risk || "-",
      sym: st.sym || [], imgs: m.im.imgs });
    used += m.rows;
  }
  if (page.length) pages.push(page);
  // ขั้นสุดท้ายของหน้าไม่ต้องขีดเส้นใต้ (ขอบใบมีอยู่แล้ว) และยืดให้ถึงก้นใบ ช่องขวาจะได้ไม่ตัดกลางทาง
  for (const pg of pages) { const last = pg[pg.length - 1]; last.last = true; last.r2 = 4 + BODY_ROWS; }
  return { pages: pages.map((steps) => ({ steps })), sections };
}

/* เล่มรวม WI-00 — ทุกเล่มต่อกันในเล่มเดียว (หน้าปกเดียว เลขข้อ 4.n วิ่งต่อกันทั้งเล่ม) · แต่ละเล่มเดิม = "ส่วนที่ n"
 * ขึ้นหน้าใหม่ หัวข้อตัวหนาที่ขั้นแรก · "ข้อ 4.5" ในข้อความถูกเลื่อนเลขตามตำแหน่งใหม่ ("WI ดูแลเซิร์ฟเวอร์ ข้อ 4.8" ด้วย) */
const ALL_READERS = [
  ["Production", ["ls", "oee", "setup", "hub"]],
  ["ช่าง", ["daily", "ls", "setup", "spare", "esp"]],
  ["หัวหน้า", ["daily", "ls", "oee", "setup", "spare", "hub"]],
  ["Engineer", ["srv", "oee", "esp", "hub"]],
  ["ผู้ดูแล / Supervisor", ["adm"]],
  ["คนดูแลเครื่องเซิร์ฟเวอร์แทน", ["srv"]],
];
/* standalone: true = เล่มแยก (WI-09 EA8 — โปรแกรมคนละตัวกับเว็บ) ไม่เอาเข้าเล่มรวม */
const PARTS = BOOKS.filter((b) => !b.standalone);
function combinedBook() {
  const name = (b) => b.file.replace(/^WI-\d+\s*/, "");
  const off = {};
  let n = 0;
  for (const b of PARTS) { off[b.key] = n; n += b.sections.reduce((a, s) => a + s.steps.length, 0); }
  const byName = PARTS.map((b, i) => [`WI ${name(b)} ข้อ 4.`, off[b.key], i + 1]);
  const renum = (s, own) => {
    if (typeof s !== "string") return s;
    for (const [pre, o, k] of byName) s = s.split(pre).join("ข้อ \0").replace(/\0(\d+)/g, (_, d) => `\u0001${+d + o} ในส่วนที่ ${k}`);
    return s.replace(/(?<![\d.\u0001])4\.(\d+)/g, (_, d) => "4." + (+d + own)).replace(/\u0001/g, "4.");
  };
  const part = (k) => PARTS.findIndex((b) => b.key === k) + 1;
  return {
    key: "all", file: "WI-00 รวมทุกเรื่อง",
    manual: "คู่มือการใช้งานระบบ Maintenance Tracker (รวมทุกเรื่อง)",
    scope: "การใช้งานและดูแลระบบ Maintenance Tracker ทุกเรื่อง",
    forWho: "ทุกคน — ดูส่วนของตัวเองในกล่อง \"ใครอ่านส่วนไหน\"",
    box1: { title: "ใครอ่านส่วนไหน", lines: ALL_READERS.map(([who, ks]) => `${who} : ส่วนที่ ${ks.map(part).join(" · ")}`) },
    sections: PARTS.map((b, i) => ({
      t: `ส่วนที่ ${i + 1} ${name(b)}`,
      steps: b.sections.flatMap((s) => s.steps).map((st, j) => {
        const o = { ...st };
        for (const k of ["tools", "check", "caution", "risk"]) o[k] = renum(st[k], off[b.key]);
        o.t = st.t.map((x) => renum(x, off[b.key]));
        if (j === 0) { o.newPage = true; o.head = `ส่วนที่ ${i + 1} : ${name(b)} — สำหรับ ${b.forWho}`; }
        return o;
      }),
    })),
  };
}

function buildBook(book) {
  const { pages, sections } = layoutBook(book);
  const total = pages.length + 2;
  const d = new Date(), dd = String(d.getDate()).padStart(2, "0"), mm = String(d.getMonth() + 1).padStart(2, "0");
  const range = (s) => (s.from === s.to ? `4.${s.from}` : `4.${s.from}–4.${s.to}`);
  const work = path.join(os.tmpdir(), `wi_build_${book.key}_${process.pid}.xlsx`);
  const out = path.join(WI, book.file + ".xlsx"), pdf = path.join(WI, book.file + ".pdf");
  fs.copyFileSync(TEMPLATE, work);
  const spec = {
    work, pdf,
    cover: {
      pcb: "-", pcb2: "( - )", model: "ALL MODEL", manual: book.manual, customer: "-",
      docNo: "IEE-WI-xxx-xxx-xxxx", rev: "00",
      purpose: ":  เพื่อใช้เป็นหลักเกณฑ์ในการปฏิบัติงานได้อย่างถูกต้อง",
      scope: ":  คู่มือฉบับนี้จัดทำขึ้นเพื่อใช้เป็นแนวทางใน" + book.scope,
      models: "   3.   ชื่อรุ่นที่ผลิตดังนี้  :  ALL MODEL (ไม่ขึ้นกับรุ่นงาน)",
      forWho: "   4.   ขั้นตอนการปฏิบัติงาน  : สำหรับ " + book.forWho,
      box1: book.box1,
      box2: { title: "หัวข้อในคู่มือ", lines: sections.map((s) => `${range(s)}  ${s.t}`) },
    },
    his: { detail: "FIRST REV.", pages: `1~${total}/${total}`, date: `${dd}-${mm}-${String(d.getFullYear()).slice(2)}` },
    pages,
  };
  const specPath = work.replace(/\.xlsx$/, ".json");
  fs.writeFileSync(specPath, JSON.stringify(spec, null, 1), "utf8");
  let r;
  try {
    r = execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, "make_wi.ps1"), specPath],
      { encoding: "utf8", timeout: 600000 });
    fs.copyFileSync(work, out);
  } finally {
    // สำเนาฟอร์ม 34 MB ใน %TEMP% ที่ตัวนี้สร้างเอง — ลบแม้ล้ม ไม่งั้นค้างทุกรอบ
    for (const f of [work, specPath]) if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  console.log(`${book.file}: ${r.trim()} · ${pages.map((p) => p.steps.length).join("+")} ขั้นต่อหน้า`);
}

if (require.main === module) {
  if (!fs.existsSync(TEMPLATE)) { console.error("ไม่มีฟอร์มต้นแบบ " + TEMPLATE); process.exit(1); }
  const want = process.argv.slice(2);
  for (const b of [...BOOKS, combinedBook()].filter((b) => !want.length || want.includes(b.key))) buildBook(b);
}
module.exports = { layoutBook, combinedBook };
