/* สร้างไฟล์ HTML ป้าย QR ไว้เปิด/สั่งพิมพ์ตรง ๆ
 *
 *   node make_qr_html.js                 ป้าย fixture ทุกพื้นที่ที่ใช้ระบบ fixture
 *   node make_qr_html.js FIXTURE         เฉพาะพื้นที่นั้น
 *   node make_qr_html.js KOITO           ป้าย "เครื่อง" ของพื้นที่นั้น
 *   node make_qr_html.js AUTOMATION 20   ป้ายเล็กขนาดจริง 20x20 มม. (2x2 ซม.) ไฟล์เดียวจบ
 *
 * ทำไมต้องมีไฟล์นี้ ทั้งที่มีหน้า /qr-print อยู่แล้ว:
 *   หน้า /qr-print วาด QR ด้วย JavaScript ในเบราว์เซอร์ ซึ่งไหวกับเครื่อง 19 ตัว
 *   แต่ FIXTURE มี 814 ตัว — วาดทีเดียว 814 อันเบราว์เซอร์ค้าง
 *   ตัวนี้วาดเป็น SVG ฝังในไฟล์ตั้งแต่ตอนสร้าง เปิดแล้วขึ้นทันที ไม่ต้องรันอะไรเลย
 *   และ **แยกไฟล์ตามช่วงเลข fixture** ไฟล์ละ 200 ใบ — เปิดเร็ว และเปิดหาป้ายที่ต้องการเจอง่าย
 *   (เดิมแยกตาม WEEK แต่หน้างานสั่งเอา "รอบ" ออกจากทุกที่ที่แสดง จึงไม่ควรใช้เป็นชื่อไฟล์แล้ว)
 *
 * ผลลัพธ์ทุกอย่างลงที่ **ALL_QR/** (16 ก.ย. 2026 รวมป้าย QR ที่เคยกระจายอยู่ 3-4 ที่มาไว้ที่เดียว)
 *   ALL_QR/fixture/html/   ป้าย fixture   ·   ALL_QR/machine/html/   ป้ายเครื่อง
 *   ALL_QR/machine/png/    รูปที่หน้า /qr-print เซฟลงมา (server.js เป็นคนเขียน)
 * โฟลเดอร์นี้ไม่เข้า git/docker
 *
 * ⚠ ลิงก์ใน QR ฝัง **โทเคน** ไม่ใช่รหัสที่ช่างพิมพ์ (ดู qrTokenOf ใน server.js)
 *   ไฟล์ที่ได้จึงแจกจ่าย/สั่งพิมพ์ได้โดยไม่ประกาศรหัสจริง
 *   แต่ **ลิงก์คือกุญแจ** — อย่าเอาไฟล์นี้ไปวางที่คนนอกเข้าถึงได้
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = __dirname;
const QR_ROOT = path.join(ROOT, "ALL_QR");
const OUT_DIR = path.join(QR_ROOT, "fixture", "html");
const MC_DIR = path.join(QR_ROOT, "machine", "html");

/* ---------- โหลด public/qrcode.min.js มาใช้ใน Node ----------
 * ตัวมันเขียนไว้สำหรับเบราว์เซอร์ ตอนโหลดจะแตะ document.documentElement.tagName
 * และเลือก "ตัววาด" จากความสามารถของเบราว์เซอร์ — ให้ DOM ปลอมพอผ่านตรงนั้นไปได้
 * แล้วเราไม่ใช้ตัววาดของมันเลย ขอแค่ "ตารางจุดดำ" (getModuleCount/isDark) ไปวาด SVG เอง */
function loadQrLib() {
  const stub = () => ({
    style: {}, childNodes: [], innerHTML: "", title: "",
    appendChild() {}, removeChild() {}, setAttribute() {}, getAttribute: () => null,
  });
  const sandbox = {
    console,
    navigator: { userAgent: "node" },
    document: {
      documentElement: { tagName: "HTML", style: {} },
      createElement: stub, createElementNS: stub,
      getElementsByTagName: () => [stub()],
      getElementById: () => stub(),
      body: stub(),
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "public", "qrcode.min.js"), "utf8"), sandbox);
  return sandbox.QRCode;
}
const QRCode = loadQrLib();

/* คืนตาราง true/false ของ QR
 * ข้ามคอนสตรัคเตอร์ (ซึ่งจะไปสร้าง "ตัววาด" ที่ต้องใช้ DOM จริง) แล้วเรียก makeCode เองบนอ็อบเจกต์
 * ที่ยัด _oDrawing เป็นตัวเปล่าไว้ — makeCode สร้าง model เสร็จ *ก่อน* จะเรียก draw อยู่แล้ว */
function qrMatrix(text, correctLevel) {
  const q = Object.create(QRCode.prototype);
  q._htOption = { width: 256, height: 256, typeNumber: 4, colorDark: "#000", colorLight: "#fff", correctLevel };
  q._el = { title: "", innerHTML: "" };
  q._android = false;
  q._oDrawing = { draw() {}, clear() {}, makeImage() {} };
  q.makeCode(text);
  const m = q._oQRCode;
  const n = m.getModuleCount();
  const rows = [];
  for (let r = 0; r < n; r++) {
    const row = [];
    for (let c = 0; c < n; c++) row.push(!!m.isDark(r, c));
    rows.push(row);
  }
  return rows;
}

/* วาด QR เป็น SVG — รวมจุดที่ติดกันในแนวนอนเป็นสี่เหลี่ยมอันเดียว ไฟล์จะได้ไม่บวม
 * (ถ้าวาดทีละจุด 41x41 = 1,681 <rect> ต่อใบ คูณ 350 ใบ = ไฟล์ 50 MB เปิดไม่ไหว) */
function qrSvg(text, px, correctLevel) {
  const m = qrMatrix(text, correctLevel);
  const n = m.length;
  const quiet = 2;                       // ขอบขาวรอบ QR (ตามสเปกควรมี 4 แต่ 2 ก็สแกนติดและประหยัดที่)
  const size = n + quiet * 2;
  let rects = "";
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!m[r][c]) { c++; continue; }
      let w = 1;
      while (c + w < n && m[r][c + w]) w++;
      rects += `<rect x="${c + quiet}" y="${r + quiet}" width="${w}" height="1"/>`;
      c += w;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${px}" height="${px}" shape-rendering="crispEdges">`
    + `<rect width="${size}" height="${size}" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
}

/* ป้ายขนาดจริง — ขอ "พื้นที่จุดดำ" เป็นมิลลิเมตรเป๊ะ ๆ ไม่นับขอบขาว
 * (ขอบขาว 2 ช่องยังต้องมี ไม่งั้นกล้องหาขอบ QR ไม่เจอ จึงบวกเพิ่มออกไปด้านนอก)
 * ⚠ ต้องสั่งพิมพ์ที่ 100% ห้ามให้ไดรเวอร์ "ย่อให้พอดีหน้า" ไม่งั้นขนาดเพี้ยน */
function qrSvgMm(text, mmDark, correctLevel) {
  const n = qrMatrix(text, correctLevel).length;
  const all = +(mmDark * (n + 4) / n).toFixed(2);
  return qrSvg(text, all, correctLevel)
    .replace(`width="${all}" height="${all}"`, `width="${all}mm" height="${all}mm"`);
}

const esc = (s) => String(s == null ? "" : s)
  .replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function page(title, hint, cards) {
  return `<!doctype html>
<html lang="th"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<style>
  *{box-sizing:border-box}
  body{font-family:"Sarabun","Segoe UI",Tahoma,sans-serif;margin:0;padding:14px;background:#f1f5f9;color:#0f172a}
  h1{font-size:19px;margin:0 0 4px}
  .sub{font-size:13px;color:#64748b;margin-bottom:12px}
  .tools{margin-bottom:12px}
  button{font-family:inherit;font-size:14px;font-weight:700;padding:9px 16px;border:none;border-radius:9px;
    background:#2563eb;color:#fff;cursor:pointer}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px}
  .card{background:#fff;border:1px dashed #94a3b8;border-radius:10px;padding:10px;text-align:center;break-inside:avoid}
  .nm{font-size:15px;font-weight:800;line-height:1.25;min-height:2.5em;display:flex;align-items:center;justify-content:center}
  .cd{font-size:12px;color:#64748b;margin-bottom:6px}
  .card svg{width:100%;height:auto;max-width:180px}
  .ft{font-size:11px;color:#64748b;margin-top:6px}
  @media print{
    body{background:#fff;padding:0}
    .tools,.sub{display:none}
    h1{display:none}
    .grid{grid-template-columns:repeat(4,1fr);gap:6px}
    .card{border:1px dashed #999;padding:6px}
    .card svg{max-width:150px}
  }
</style></head><body>
<h1>${esc(title)}</h1>
<div class="sub">${esc(hint)}</div>
<div class="tools"><button onclick="window.print()">🖨️ พิมพ์</button></div>
<div class="grid">${cards}</div>
</body></html>`;
}

/* หน้าป้ายเล็กขนาดจริง — ใช้หน่วย mm ล้วน ไม่มีอะไรยืดตามจอ
 * ช่องละ: QR (จุดดำ = mm ที่สั่ง) + ขอบขาว + ชื่อเครื่อง + รหัสเครื่องตัวเล็กใต้ QR
 * 8 ต.ค. 2026 หน้างาน: "QR ขนาด 20*20 mm ข้างล่าง QR ใส่ชื่อเครื่องทุกอัน" — เดิมมีแค่รหัส (กลัวชื่อยาวอ่านไม่ออก)
 *   ชื่อตัดบรรทัดได้ไม่เกิน 2 บรรทัด (ยาวกว่านั้น … ) ความกว้างป้ายเท่าเดิม ไม่ให้ป้ายล้นสติกเกอร์ */
const smallLabel = (svg, m) => `<div class="lb">${svg}<div class="nm2">${esc(m.name || m.code)}</div><div class="cd">${esc(m.code)}</div></div>`;
function pageSmall(title, hint, cards, mm) {
  return `<!doctype html>
<html lang="th"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<style>
  *{box-sizing:border-box}
  body{font-family:"Sarabun","Segoe UI",Tahoma,sans-serif;margin:0;padding:10mm;background:#f1f5f9;color:#0f172a}
  h1{font-size:18px;margin:0 0 4px}
  .sub{font-size:13px;color:#64748b;margin-bottom:10px;line-height:1.6}
  .tools{margin-bottom:10px}
  button{font-family:inherit;font-size:14px;font-weight:700;padding:9px 16px;border:none;border-radius:9px;
    background:#2563eb;color:#fff;cursor:pointer}
  .grid{display:flex;flex-wrap:wrap;gap:3mm}
  .lb{width:${mm + 6}mm;padding:1mm;text-align:center;background:#fff;
      border:0.2mm dashed #94a3b8;break-inside:avoid}
  .lb svg{display:block;margin:0 auto}
  .nm2{font-size:2.5mm;font-weight:800;line-height:1.15;margin-top:0.6mm;word-break:break-word;
       display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .cd{font-size:2mm;font-weight:600;color:#475569;letter-spacing:0.1mm;margin-top:0.3mm;line-height:1.1}
  @page{size:A4;margin:8mm}
  @media print{
    body{background:#fff;padding:0}
    h1,.sub,.tools{display:none}
    .lb{border:0.2mm dashed #bbb}
  }
</style></head><body>
<h1>${esc(title)}</h1>
<div class="sub">${esc(hint)}</div>
<div class="tools"><button onclick="window.print()">🖨️ พิมพ์</button></div>
<div class="grid">${cards}</div>
</body></html>`;
}

/* ---------- โหมด --sync: server.js สั่งทำป้ายเครื่องให้ครบทุกพื้นที่เอง (2 ต.ค. 2026) ----------
 * หน้างาน: "QR ยังทำไม่ครบทุก ZONE … ทำให้ครบทั้งหมด … ทั้งปกติและ 20*20 mm · ต่อไปนี้ต้องมี QR และรหัสเครื่อง
 *          แล้วเก็บ QR ใส่ใน FOLDER เองถ้ามีเครื่องใหม่"
 * server รู้ความจริงทั้งหมด (เครื่องในโค้ด + เครื่องที่สร้างจากเว็บ + ชื่อที่แอดมินเปลี่ยน + โทเคน + ที่ซ่อน)
 * จึงส่งรายการมาทาง stdin แล้วให้ไฟล์นี้วาดใน process แยก — วาด PNG หลายร้อยใบใน thread หลักของ server = ค้างทุกคน
 *   stdin: { base, machines:[{ code, name, group, dir, title, url }] }   (เรียงตามลำดับที่หน้าเว็บโชว์)
 *   ออก : ALL_QR/machine/<dir>/<title>.html            ป้ายปกติ (มีชื่อเครื่อง)
 *         ALL_QR/machine/<dir>/<title> 20x20mm.html    ป้าย 2x2 ซม. (ชื่อเครื่อง + รหัส ใต้ QR — 8 ต.ค. 2026)
 *         ALL_QR/machine/<dir>/png/<รหัส> - <ชื่อ>.png  รูปรายเครื่อง 600 px
 * ALL_QR/machine/_auto.json จำว่าอะไรวาดไปแล้ว — เครื่องที่ลิงก์/ชื่อไม่เปลี่ยนไม่วาดซ้ำ (รอบปกติไม่แตะไฟล์เลย)
 * ⚠ ลบเฉพาะไฟล์ที่ตัวเองเคยเขียนและจดชื่อไว้ใน _auto.json (ชื่อเครื่องเปลี่ยน -> รูปชื่อเก่า) ไม่ไล่ลบตามแพทเทิร์น */
if (process.argv[2] === "--sync") {
  const crypto = require("crypto");
  const MROOT = path.join(ROOT, "ALL_QR", "machine");
  const MAN = path.join(MROOT, "_auto.json");
  const PER_FILE_SYNC = 200;                // ป้ายปกติต่อไฟล์ (FCT 260 เครื่อง = 2 ไฟล์) — เท่ากับ PER_FILE ของโหมดอื่น
  const safe = (s) => String(s).replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").trim();
  const sig = (o) => crypto.createHash("sha1").update(JSON.stringify(o)).digest("hex").slice(0, 16);
  const inside = (p) => path.resolve(p).startsWith(path.resolve(MROOT) + path.sep);
  const unlinkKnown = (rel) => { const p = path.join(MROOT, rel); if (inside(p)) try { fs.unlinkSync(p); } catch {} };
  (async () => {
    const input = JSON.parse(fs.readFileSync(0, "utf8"));
    let man = { zones: {}, png: {} };
    try { man = { zones: {}, png: {}, ...JSON.parse(fs.readFileSync(MAN, "utf8")) }; } catch {}
    const Jimp = require("jimp");
    const byDir = new Map();
    input.machines.forEach((m) => { if (!byDir.has(m.dir)) byDir.set(m.dir, []); byDir.get(m.dir).push(m); });
    let nPng = 0, nZone = 0;
    for (const [dir, list] of byDir) {
      const zdir = path.join(MROOT, ...dir.split("/").map(safe));
      if (!inside(path.join(zdir, "x"))) continue;
      fs.mkdirSync(path.join(zdir, "png"), { recursive: true });
      const title = list[0].title;
      // ---- PNG รายเครื่อง ----
      for (const m of list) {
        const file = `${safe(m.code)} - ${safe(m.name)}.png`;
        const rel = path.relative(MROOT, path.join(zdir, "png", file));
        const s = sig([m.url, rel]);
        const old = man.png[m.code];
        if (old && old.sig === s && fs.existsSync(path.join(MROOT, rel))) continue;
        const mx = qrMatrix(m.url, QRCode.CorrectLevel.M);
        const n = mx.length, quiet = 4, sc = Math.max(4, Math.floor(600 / (n + quiet * 2)));
        const size = (n + quiet * 2) * sc;
        const img = new Jimp(size, size, 0xffffffff);
        const black = Jimp.rgbaToInt(0, 0, 0, 255);
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
          if (!mx[r][c]) continue;
          for (let y = 0; y < sc; y++) for (let x = 0; x < sc; x++) img.setPixelColor(black, (c + quiet) * sc + x, (r + quiet) * sc + y);
        }
        fs.writeFileSync(path.join(MROOT, rel), await img.getBufferAsync(Jimp.MIME_PNG));
        if (old && old.file && old.file !== rel) unlinkKnown(old.file);   // ชื่อเครื่อง/พื้นที่เปลี่ยน — รูปชื่อเก่าของรหัสเดียวกัน
        man.png[m.code] = { file: rel, sig: s };
        nPng++;
      }
      // ---- แผ่น HTML ปกติ + 20x20 มม. ของทั้งพื้นที่ ----
      // "small-name-2" = รุ่นหน้าตาแผ่น — เปลี่ยนหน้าตาเมื่อไหร่ให้เปลี่ยนป้ายนี้ ทุกพื้นที่จะถูกวาดใหม่รอบหน้าเอง
      const zs = sig(["small-name-2", input.base, list.map((m) => [m.code, m.name, m.group, m.url])]);
      const prev = man.zones[dir] || {};
      const want = [];
      const hint = (k) => `${list.length} เครื่อง · ลิงก์ชี้ไป ${input.base} · ระบบสร้างให้เองเมื่อมีเครื่องใหม่/เปลี่ยนชื่อ`
        + (k ? ` — สั่งพิมพ์ที่ 100% เท่านั้น ถ้าให้ไดรเวอร์ "ย่อให้พอดีหน้า" ขนาดจะไม่ใช่ 20 มม.` : " — ถ้า IP เซิร์ฟเวอร์เปลี่ยน ระบบสร้างใหม่ให้เอง");
      const files = [];
      for (let i = 0; i < list.length; i += PER_FILE_SYNC) {
        const rows = list.slice(i, i + PER_FILE_SYNC);
        const span = list.length > PER_FILE_SYNC ? ` ${i + 1}-${i + rows.length}` : "";
        const cards = rows.map((m) => `<div class="card">
        <div class="nm">${esc(m.name || m.code)}</div>
        <div class="cd">${esc(m.code)} · ${esc(m.group)}</div>
        ${qrSvg(m.url, 180, QRCode.CorrectLevel.M)}
        <div class="ft">สแกนเพื่อเปิดใบเช็ค</div>
      </div>`).join("\n");
        files.push([`${safe(title)}${span}.html`, page(`ป้าย QR เครื่อง · ${title}${span}`, hint(false), cards)]);
      }
      const small = list.map((m) => smallLabel(qrSvgMm(m.url, 20, QRCode.CorrectLevel.M), m)).join("\n");
      files.push([`${safe(title)} 20x20mm.html`, pageSmall(`ป้าย QR 20x20 มม. · ${title}`, hint(true), small, 20)]);
      files.forEach(([f]) => want.push(path.relative(MROOT, path.join(zdir, f))));
      if (prev.sig === zs && want.every((rel) => fs.existsSync(path.join(MROOT, rel)))) continue;
      files.forEach(([f, html]) => fs.writeFileSync(path.join(zdir, f), html, "utf8"));
      (prev.files || []).filter((rel) => !want.includes(rel)).forEach(unlinkKnown);   // FCT เกิน 200 แล้วแยกไฟล์ใหม่ ฯลฯ
      man.zones[dir] = { sig: zs, files: want, n: list.length };
      nZone++;
    }
    fs.writeFileSync(MAN, JSON.stringify(man, null, 1), "utf8");
    console.log(JSON.stringify({ ok: true, png: nPng, zones: nZone, machines: input.machines.length }));
  })().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
  return;   // ⚠ ไม่ทำป้าย fixture/โหมดอื่นต่อ (CommonJS อนุญาต return ระดับบนสุด)
}

/* เครื่องของ AUTOMATION/SIS ประกาศไว้ใน server.js ไม่ได้มาจาก zones/ALLMACHINE
 * สคริปต์นี้ตั้งใจให้รันได้ตอนเซิร์ฟเวอร์ปิดอยู่ จึงไม่ require server.js ทั้งไฟล์ (มันเปิดพอร์ต/DB)
 * — ตัดเฉพาะ "const MACHINES = [ … ];" กับ "const ZONES = [ … ];" ออกมารันใน vm แทน
 * ⚠ ถ้าวันหน้าเปลี่ยนรูปแบบประกาศ ตรงนี้จะหาไม่เจอแล้วคืนลิสต์ว่าง — ไม่พัง แต่ไม่ได้ป้าย */
function litFromServerJs(name, sandbox) {
  try {
    const src = fs.readFileSync(path.join(ROOT, "server.js"), "utf8");
    const i = src.indexOf(`\nconst ${name} = [`);
    if (i < 0) return [];
    const j = src.indexOf("\n];", i);
    if (j < 0) return [];
    return vm.runInNewContext(src.slice(i + 1, j + 3) + `\n${name}`, sandbox || {}) || [];
  } catch (e) { console.log(`  ⚠ อ่าน ${name} จาก server.js ไม่ได้: ${e.message}`); return []; }
}

/* เครื่องของพื้นที่หนึ่ง ๆ ไม่ว่าจะมาจากไฟล์ไหน
 *   ICT / FCT / CUTTING / KOITO  -> zones/ALLMACHINE (อ่านจาก .json ตรง ๆ)
 *   AUTOMATION / SIS / BOSCH     -> ประกาศไว้ใน server.js
 * ⚠ ตัดเครื่องที่ hidden ออก — ปลดระวางแล้ว ไม่ต้องมีป้ายให้พิมพ์ (เหมือน /api/qr-links)
 * ⚠ ชื่อที่แอดมินเปลี่ยนจากหน้าเว็บ (store.machineNames) ต้องทับชื่อในโค้ด ไม่งั้นป้ายเป็นชื่อเก่า */
function zoneMachines(zone) {
  let list = [];
  try {
    const allMachine = require("./zones/ALLMACHINE/index.js");
    const groups = new Set(allMachine.ZONE_GROUPS[zone] || []);
    if (groups.size) list = allMachine.MACHINES.filter((m) => groups.has(m.group));
    if (!list.length) {
      // ⚠ ค่าคงที่ที่ ZONES อ้างถึงต้องใส่ให้ครบ — AUTOMATION_LINES (กลุ่ม AUTOMATION 1/2, 30 ก.ย. 2026) ขาดไป = อ่าน ZONES ไม่ได้ทั้งก้อน
      const zones = litFromServerJs("ZONES", { allMachine, ALL_MACHINE: {}, AUTOMATION_LINES: {} });
      const z = zones.find((x) => x.code === zone);
      const g = new Set((z && z.groups) || []);
      if (g.size) list = litFromServerJs("MACHINES").filter((m) => g.has(m.group));
    }
  } catch { return []; }
  const names = readKv("machineNames");
  return list.filter((m) => !m.hidden).map((m) => ({ ...m, name: names[m.code] || m.name }));
}

/* ---------- ประกอบไฟล์ ---------- */
const FX_ZONES = require("./zones/fixture_zones.js");
const onlyZone = (process.argv[2] || "").toUpperCase();
const MM = Math.round(+process.argv[3] || 0);   // >0 = โหมดป้ายเล็กขนาดจริง (มม.)
const PER_FILE = 200;                    // ป้ายต่อไฟล์ — 200 ใบ ≈ 3 MB เปิดเร็ว สั่งพิมพ์ไหว

/* base URL ของเซิร์ฟเวอร์ — เอาจาก IP ของเครื่องนี้ ให้ตรงกับที่หน้าเว็บใช้จริง
 * เปลี่ยนได้ด้วย env BASE (เช่น ตอนย้ายเครื่อง)  */
const os = require("os");
const lanIP = () => {
  for (const list of Object.values(os.networkInterfaces()))
    for (const net of list) if (net.family === "IPv4" && !net.internal) return net.address;
  return "localhost";
};
const PORT = +process.env.PORT || 3000;
const BASE = (process.env.BASE || `http://${lanIP()}:${PORT}`).replace(/\/+$/, "");

/* ค่าใน DB ที่สคริปต์นี้ต้องใช้ (โทเคน QR, ชื่อเครื่องที่แอดมินเปลี่ยนเอง) — อ่านตรงจากไฟล์ DB
 * ไม่ยิงผ่าน API เพื่อให้รันได้แม้เซิร์ฟเวอร์ปิดอยู่ · อ่านอย่างเดียว ไม่เคยเขียนกลับ */
function readKv(key) {
  let DatabaseSync;
  try { ({ DatabaseSync } = require("node:sqlite")); }
  catch { DatabaseSync = require("better-sqlite3"); }
  const db = new DatabaseSync(path.join(ROOT, "db", "data.db"));
  const row = db.prepare("SELECT v FROM kv WHERE k=?").get(key);
  db.close();
  try { return JSON.parse(row.v); } catch { return {}; }
}
// โทเคนถูกเข้ารหัสใน DB (secrets.js · 30 ก.ย. 2026) — กุญแจอยู่ใน config.local.json
const secrets = require("./secrets");
secrets.initKey(path.join(ROOT, "config.local.json"));
const TOKENS = secrets.openMap(readKv("qrTokens"));

fs.mkdirSync(OUT_DIR, { recursive: true });
const made = [];
let missing = 0;

for (const zone of Object.keys(FX_ZONES)) {
  if (onlyZone && zone !== onlyZone) continue;
  let list;
  try { list = require(path.join(ROOT, "zones", zone, "fixtures.json")); }
  catch { console.log(`[${zone}] ยังไม่มีข้อมูล — ข้าม`); continue; }

  // เรียงตามเลข fixture แล้วหั่นเป็นก้อนละ PER_FILE — ชื่อไฟล์บอกช่วงเลขที่อยู่ข้างใน
  const rows0 = list.slice().sort((a, b) => String(a.no).localeCompare(String(b.no), undefined, { numeric: true }));
  for (let i = 0; i < rows0.length; i += PER_FILE) {
    const rows = rows0.slice(i, i + PER_FILE);
    const cards = rows.map((f) => {
      const tok = TOKENS["FX:" + f.id];
      if (!tok) missing++;
      const url = `${BASE}/fixture?zone=${encodeURIComponent(zone)}&f=${encodeURIComponent(f.id)}&k=${encodeURIComponent(tok || "")}`;
      return `<div class="card">
        <div class="nm">${esc(f.name || f.no)}</div>
        <div class="cd">${esc(f.no)}</div>
        ${qrSvg(url, 180, QRCode.CorrectLevel.M)}
        <div class="ft">สแกนเพื่อเปิดใบเช็ค</div>
      </div>`;
    }).join("\n");

    const span = rows.length > 1 ? `${rows[0].no} - ${rows[rows.length - 1].no}` : String(rows[0].no);
    const title = `ป้าย QR fixture · ${FX_ZONES[zone].label} · ${span}`;
    const hint = `${rows.length} ตัว · ลิงก์ชี้ไป ${BASE} — ถ้า IP เซิร์ฟเวอร์เปลี่ยน ต้องสร้างไฟล์ใหม่`;
    const file = path.join(OUT_DIR, `${zone} ${span}.html`);
    fs.writeFileSync(file, page(title, hint, cards), "utf8");
    made.push({ file: path.basename(file), n: rows.length, kb: Math.round(fs.statSync(file).size / 1024) });
  }
}

// พื้นที่ที่ไม่ใช่ fixture (เช่น KOITO) ไม่ต้องขึ้นหัวข้อของโฟลเดอร์ fixture ให้สับสน
if (made.length || !onlyZone) {
  console.log(`\nเขียนลง "${path.relative(ROOT, OUT_DIR)}/"`);
  made.forEach((m) => console.log(`  ${m.file.padEnd(30)} ${String(m.n).padStart(4)} ตัว  ${String(m.kb).padStart(5)} KB`));
  if (!made.length) console.log("  (ไม่มีอะไรให้สร้าง)");
}

/* ---------- ป้าย QR ของ "เครื่อง" (ไม่ใช่ fixture) ----------
 * ทำเฉพาะตอนระบุชื่อพื้นที่มา — รันเปล่า ๆ ยังได้ป้าย fixture เหมือนเดิมทุกอย่าง
 * ได้ทุกพื้นที่แล้ว (16 ก.ย. 2026) — zoneMachines() หาเครื่องให้ทั้งฝั่ง zones/ALLMACHINE
 *   และฝั่งที่ประกาศไว้ใน server.js (AUTOMATION / SIS / BOSCH) โดยไม่ require server.js
 *   เพราะสคริปต์นี้ตั้งใจให้รันได้ตอนเซิร์ฟเวอร์ปิดอยู่
 * ⚠ อ่านโทเคนอย่างเดียว ไม่ออกโทเคนใหม่ — เครื่องที่ยังไม่มีโทเคน (ไม่เคยเปิดหน้า QR เลย)
 *   จะขึ้นเตือนให้ไปกด "แสดง QR" ในหน้า อื่นๆ → รหัสเครื่อง ก่อน ไม่ใช่ปั๊มโทเคนจากสคริปต์
 *   (เขียน DB ตอนเซิร์ฟเวอร์รันอยู่ = ทับกันเอง) */
if (onlyZone) {
  const mcs = zoneMachines(onlyZone);
  if (!mcs.length && !made.length) {
    console.log(`\n[${onlyZone}] ไม่ใช่พื้นที่ fixture และหาเครื่องของพื้นที่นี้ไม่เจอ — ไม่มีอะไรให้สร้าง`);
  } else if (mcs.length) {
    fs.mkdirSync(MC_DIR, { recursive: true });
    const rows0 = mcs.slice().sort((a, b) =>
      String(a.group).localeCompare(String(b.group)) ||
      String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
    let noTok = 0;
    const urlOf = (m) => {
      const tok = TOKENS[m.code];
      if (!tok) noTok++;
      return `${BASE}/automation?m=${encodeURIComponent(m.code)}&k=${encodeURIComponent(tok || "")}`;
    };
    const mMade = [];

    if (MM > 0) {
      /* โหมดป้ายเล็กขนาดจริง — ไฟล์เดียวจบ ไม่ต้องแยกเป็นชุด เพราะ SVG ต่อใบเล็กมาก */
      const cards = rows0.map((m) => smallLabel(qrSvgMm(urlOf(m), MM, QRCode.CorrectLevel.M), m)).join("\n");
      const title = `ป้าย QR ${MM}x${MM} มม. · ${onlyZone}`;
      const hint = `${rows0.length} เครื่อง · ลิงก์ชี้ไป ${BASE}`
        + ` — สั่งพิมพ์ที่ 100% เท่านั้น ถ้าให้ไดรเวอร์ "ย่อให้พอดีหน้า" ขนาดจะไม่ใช่ ${MM} มม.`;
      const file = path.join(MC_DIR, `${onlyZone} ${MM}x${MM}mm.html`);
      fs.writeFileSync(file, pageSmall(title, hint, cards, MM), "utf8");
      mMade.push({ file: path.basename(file), n: rows0.length, kb: Math.round(fs.statSync(file).size / 1024) });
    } else {
      for (let i = 0; i < rows0.length; i += PER_FILE) {
        const rows = rows0.slice(i, i + PER_FILE);
        const cards = rows.map((m) => `<div class="card">
        <div class="nm">${esc(m.name || m.code)}</div>
        <div class="cd">${esc(m.code)} · ${esc(m.group)}</div>
        ${qrSvg(urlOf(m), 180, QRCode.CorrectLevel.M)}
        <div class="ft">สแกนเพื่อเปิดใบเช็ค</div>
      </div>`).join("\n");
        const span = rows0.length > PER_FILE ? ` ${i + 1}-${i + rows.length}` : "";
        const title = `ป้าย QR เครื่อง · ${onlyZone}${span}`;
        const hint = `${rows.length} เครื่อง · ลิงก์ชี้ไป ${BASE} — ถ้า IP เซิร์ฟเวอร์เปลี่ยน ต้องสร้างไฟล์ใหม่`;
        const file = path.join(MC_DIR, `${onlyZone}${span}.html`);
        fs.writeFileSync(file, page(title, hint, cards), "utf8");
        mMade.push({ file: path.basename(file), n: rows.length, kb: Math.round(fs.statSync(file).size / 1024) });
      }
    }
    console.log(`\nเขียนลง "${path.relative(ROOT, MC_DIR)}/"`);
    mMade.forEach((m) => console.log(`  ${m.file.padEnd(30)} ${String(m.n).padStart(4)} เครื่อง  ${String(m.kb).padStart(5)} KB`));
    if (noTok) console.log(`  ⚠ ${noTok} เครื่องยังไม่มีโทเคน QR — ป้ายของมันจะสแกนไม่ผ่าน`);
  }
}
if (missing) console.log(`\n⚠ ${missing} ตัวยังไม่มีโทเคน QR — เปิดหน้า /qr-print ของพื้นที่นั้นหนึ่งครั้ง`
  + " (เซิร์ฟเวอร์จะออกโทเคนให้ตอนถูกเรียก) แล้วรันไฟล์นี้ใหม่");
