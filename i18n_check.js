/* ตรวจคำแปลอังกฤษที่ขาดใน public/i18n-dict.js (อ่านอย่างเดียว ไม่เขียนไฟล์) — node i18n_check.js
 * 20 ต.ค. 2026 หน้างาน: "ปรับภาษาอังกฤษทั้งหมดที่มาใหม่ไม่ได้ปรับเลย" — หน้าใหม่ (Line Stop · Setup · OEE Dashboard …)
 *   ทำเสร็จโดยไม่ได้เติมคำแปล ตอนนั้นขาดไป 1,600 กว่าช่วง
 * ไล่ข้อความไทยใน public/*.html|js + ข้อความ error ของ server แล้วเทียบแบบเดียวกับ I18N.auto() (ทั้งประโยค -> ทีละช่วงอักษรไทย)
 * ⚠ จับไม่ได้: ไทยที่ต่อติดตัวแปร ${...} ไม่มีช่องว่าง (เช่น `ยังไม่มีการบันทึกหยุดของ${กะ}`) — ตอนรันกลายเป็นช่วงเดียวยาว
 *   ต้องเติมคีย์ทุกแบบที่ต่อได้เอง · ข้อความที่มาจากข้อมูล (ชื่อคน ชื่อเครื่อง สถานะจาก server) ต้องเปิดหน้าจริงดู ?lang=en */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = __dirname;
const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "public/i18n-dict.js"), "utf8"), ctx);
const D = ctx.window.I18N_DICT;
const THAI = /[฀-๿]/;
const THAI_RUN = /[฀-๿]+(?:\.[฀-๿]+)+\.?|[฀-๿][฀-๿ ]*/g;
const norm = (s) => s.replace(/\s+/g, " ").trim();

// JS tokenizer: คืน string literal ทั้งหมด (ข้ามคอมเมนต์) · template แยกเป็นชิ้นตาม ${}
function jsStrings(src) {
  const out = []; let i = 0; const n = src.length;
  let prevSig = "";
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === "/" && d === "/") { while (i < n && src[i] !== "\n") i++; continue; }
    if (c === "/" && d === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1, s = "";
      while (j < n && src[j] !== c && src[j] !== "\n") { if (src[j] === "\\") { s += src[j + 1]; j += 2; continue; } s += src[j++]; }
      out.push([s]); i = j + 1; prevSig = "s"; continue;
    }
    if (c === "`") {
      let j = i + 1, s = "", parts = [];
      while (j < n && src[j] !== "`") {
        if (src[j] === "\\") { s += src[j + 1]; j += 2; continue; }
        if (src[j] === "$" && src[j + 1] === "{") {
          parts.push(s); s = ""; let depth = 1, k = j + 2, inner = "";
          while (k < n && depth) { if (src[k] === "{") depth++; else if (src[k] === "}") depth--; if (depth) inner += src[k]; k++; }
          for (const p of jsStrings(inner)) out.push(p);
          j = k; continue;
        }
        s += src[j++];
      }
      parts.push(s); out.push(parts); i = j + 1; prevSig = "s"; continue;
    }
    // regex literal (กันเครื่องหมายคำพูดใน regex ทำ tokenizer เพี้ยน)
    if (c === "/" && /[(,=:[!&|?{};]|^$/.test(prevSig)) {
      let j = i + 1, cls = false;
      while (j < n && src[j] !== "\n") { if (src[j] === "\\") { j += 2; continue; } if (src[j] === "[") cls = true; else if (src[j] === "]") cls = false; else if (src[j] === "/" && !cls) break; j++; }
      i = j + 1; prevSig = "r"; continue;
    }
    if (!/\s/.test(c)) prevSig = /[A-Za-z0-9_$)\]]/.test(c) ? "w" : c;
    i++;
  }
  return out;
}
function htmlStrings(src) {
  const out = [];
  src = src.replace(/<!--[\s\S]*?-->/g, "").replace(/<style[\s\S]*?<\/style>/gi, "");
  src = src.replace(/<script[^>]*>([\s\S]*?)<\/script>/gi, (m, js) => { for (const p of jsStrings(js)) out.push(p); return ""; });
  for (const m of src.matchAll(/>([^<]+)</g)) out.push([m[1]]);
  for (const m of src.matchAll(/\b(?:placeholder|title|aria-label|alt|data-tip)="([^"]*)"/g)) out.push([m[1]]);
  return out;
}
const missing = new Map();   // run -> {n, files:Set, ex}
let total = 0;
function check(parts, file) {
  const whole = norm(parts.join(" "));
  if (!THAI.test(whole)) return;
  total++;
  if (D[whole] != null) return;
  // ข้อความที่มี HTML ปน: runtime แปลทีละ text node / ค่าแอตทริบิวต์ -> แยกเป็นชิ้นแบบเดียวกัน
  const segs = [];
  for (const p of parts) {
    for (const a of p.matchAll(/\b(?:placeholder|title|aria-label|alt|data-tip)="([^"]*)"/g)) segs.push(a[1]);
    for (const t of p.replace(/<[^>]*>?/g, "\u0001").replace(/^[^<]*>/, "").split("\u0001")) segs.push(t);
  }
  for (const p of segs) {
    const np = norm(p);
    if (!THAI.test(np) || D[np] != null) continue;
    // runtime ไม่ยุบขึ้นบรรทัดใหม่ก่อนตัดเป็นช่วง — ข้อความที่ขึ้นบรรทัดใน HTML แยกเป็นคนละช่วง
    const ps = p.split(/\s*\n\s*/).join("\u0002").replace(/[ \t]+/g, " ");
    for (const m of ps.matchAll(THAI_RUN)) {
      const r = m[0].trim();
      if (!r || D[r] != null) continue;
      // "น." ท้ายเวลา/นาที — tr() ใน i18n.js ตัด/แปลให้เองตอนรัน (25 พ.ย. 2026) ไม่ใช่คำที่ขาด
      if (r === "น" && ps[m.index + m[0].length] === ".") continue;
      // "ย." ป้ายข้อย่อยในตาราง Daily — app.js เลือก "sub " เองตอนเป็น EN (คีย์ "ย" ใน dictionary ชนคำอื่น ห้ามใส่)
      if (r === "ย" && file === "public/app.js" && ps === "ย.") continue;
      const e = missing.get(r) || { n: 0, files: new Set(), ex: np.slice(0, 160) };
      e.n++; e.files.add(file); missing.set(r, e);
    }
  }
}
const files = [];
for (const f of fs.readdirSync(path.join(ROOT, "public"))) {
  if (/^i18n-dict\.js$/.test(f)) continue;
  if (/\.(js|html)$/.test(f)) files.push("public/" + f);
}
for (const f of files) {
  const src = fs.readFileSync(path.join(ROOT, f), "utf8");
  for (const p of (f.endsWith(".html") ? htmlStrings(src) : jsStrings(src))) check(p, f);
}
// server: เฉพาะข้อความ error / note ที่ส่งไปหน้าเว็บ
const SERVER = fs.readdirSync(ROOT).filter((f) => /\.js$/.test(f) && !/^make_|_content\.js$|worker/.test(f));
for (const f of SERVER) {
  const src = fs.readFileSync(path.join(ROOT, f), "utf8");
  for (const m of src.matchAll(/\b(?:error|note|msg|message|warn|label|th|name|title)\s*:\s*(["'`])((?:\\.|(?!\1).)*)\1/g)) check(m[2].split(/\$\{[^}]*\}/), "srv/" + f);
}
const rows = [...missing.entries()].map(([k, v]) => ({ k, n: v.n, files: [...v.files].join(","), ex: v.ex })).sort((a, b) => a.files.localeCompare(b.files) || b.n - a.n);
for (const r of rows) console.log(r.k + "\t[" + r.files + "]\t" + r.ex);
const byFile = {};
for (const r of rows) for (const f of r.files.split(",")) byFile[f] = (byFile[f] || 0) + 1;
console.log("strings with Thai:", total, "· missing runs:", rows.length);
console.log(Object.entries(byFile).sort((a, b) => b[1] - a[1]).map(([f, c]) => c + "  " + f).join("\n"));
