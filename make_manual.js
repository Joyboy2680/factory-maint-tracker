/* สร้างคู่มือการใช้งานทุกพื้นที่ ออกมาเป็น .docx และ .xlsx
 *   node make_manual.js            สร้างครบทุกเล่ม
 *   node make_manual.js sis        สร้างเฉพาะเล่มเดียว (ใช้ key ใน MANUALS)
 * แล้วแปลงเป็น PDF ด้วย  powershell -File make_manual_pdf.ps1  (ใช้ Word COM)
 *
 * รูปประกอบอยู่ใน man/ ถ่ายจากหน้าเว็บจริง — ถ่ายใหม่ได้ตลอด แล้วรันไฟล์นี้ซ้ำ
 * ⚠ ไฟล์นี้เป็น "ตัวประกอบไฟล์" อย่างเดียว **เนื้อหาคู่มืออยู่ใน manual_content.js**
 *   ทั้ง Word และ Excel อ่านจากก้อนเดียวกัน แก้ที่เดียวได้ครบทั้งสองไฟล์ (และ PDF)
 */
const fs = require("fs");
const path = require("path");
const JSZip = require("jszip");
const ExcelJS = require("exceljs");
const { MANUALS } = require("./manual_content.js");

const DIR = __dirname;
const IMG = path.join(DIR, "man");
const OUT = path.join(DIR, "man");

/* ---------- ตัวช่วย ---------- */
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/* ขนาดรูป PNG อ่านจาก IHDR ตรง ๆ ไม่ต้องพึ่งไลบรารี (PNG ทุกไฟล์มี IHDR เป็นชังก์แรกเสมอ) */
function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(12) !== 0x49484452) return { w: 1100, h: 900 };
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
const EMU = 9525;                       // 1 พิกเซล (96 dpi) = 9525 EMU
const MAXW = 6.0 * 914400;              // กว้างสุด 6 นิ้ว ให้พอดีหน้ากระดาษ A4 ที่ขอบ 1 นิ้ว

/* ---------- Word (.docx) ----------
 * .docx คือ zip ที่ข้างในเป็น XML — ประกอบเองได้ ไม่ต้องลงไลบรารีเพิ่ม
 * ฟอนต์ใช้ Tahoma เพราะมีอยู่ในทุกเครื่อง Windows และแสดงภาษาไทยได้ครบ
 * (w:cs = complex script ต้องตั้งด้วย ไม่งั้นไทยจะไปใช้ฟอนต์อื่น) */
function runProps({ b, sz, color }) {
  return `<w:rPr><w:rFonts w:ascii="Tahoma" w:hAnsi="Tahoma" w:cs="Tahoma"/>`
    + (b ? `<w:b/><w:bCs/>` : "")
    + (color ? `<w:color w:val="${color}"/>` : "")
    + `<w:sz w:val="${sz || 22}"/><w:szCs w:val="${sz || 22}"/></w:rPr>`;
}
function para(text, o = {}) {
  const ind = o.indent ? `<w:ind w:left="${o.indent}"/>` : "";
  const spc = `<w:spacing w:before="${o.before || 0}" w:after="${o.after == null ? 80 : o.after}" w:line="276" w:lineRule="auto"/>`;
  const shd = o.shade ? `<w:shd w:val="clear" w:fill="${o.shade}"/>` : "";
  const bdr = o.rule ? `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="D0D7E2"/></w:pBdr>` : "";
  return `<w:p><w:pPr>${spc}${ind}${shd}${bdr}${o.center ? "<w:jc w:val=\"center\"/>" : ""}</w:pPr>`
    + `<w:r>${runProps(o)}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
}
function imgPara(rid, w, h) {
  const sc = Math.min(1, MAXW / (w * EMU));
  const cx = Math.round(w * EMU * sc), cy = Math.round(h * EMU * sc);
  return `<w:p><w:pPr><w:spacing w:before="60" w:after="200"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing>`
    + `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>`
    + `<wp:docPr id="${rid.replace(/\D/g, "")}" name="pic${rid}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">`
    + `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">`
    + `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">`
    + `<pic:nvPicPr><pic:cNvPr id="${rid.replace(/\D/g, "")}" name="pic${rid}"/><pic:cNvPicPr/></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`
    + `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:ln w="9525"><a:solidFill><a:srgbClr val="C8D0DC"/></a:solidFill></a:ln></pic:spPr>`
    + `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}
const pageBreak = () => `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;

async function buildDocx(M) {
  const { title: TITLE, sub: SUB, steps: STEPS, faq: FAQ } = M;
  const zip = new JSZip();
  const rels = [];
  const media = {};
  let body = "";

  body += para(TITLE, { b: true, sz: 40, center: true, after: 60 });
  body += para(SUB, { sz: 20, center: true, color: "667085", after: 240 });
  body += para("สารบัญ", { b: true, sz: 26, after: 100, rule: true });
  STEPS.forEach((s, i) => { body += para(`${i + 1}. ${s.t}`, { sz: 22, indent: 240, after: 40 }); });
  body += para(`${STEPS.length + 1}. ปัญหาที่เจอบ่อย`, { sz: 22, indent: 240, after: 40 });
  body += pageBreak();

  let n = 0;
  for (const [i, s] of STEPS.entries()) {
    body += para(`${i + 1}. ${s.t}`, { b: true, sz: 28, after: 120, rule: true, before: i ? 120 : 0 });
    s.b.forEach((line) => { body += para("•  " + line, { sz: 22, indent: 200, after: 60 }); });
    if (s.n) body += para("⚠  " + s.n, { sz: 20, indent: 200, color: "9A3412", shade: "FEF6E7", after: 120 });
    const p = path.join(IMG, s.img);
    if (fs.existsSync(p)) {
      const buf = fs.readFileSync(p);
      const rid = `rId${100 + (++n)}`;
      const name = `image${n}.png`;
      media[name] = buf;
      rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/>`);
      const { w, h } = pngSize(buf);
      body += imgPara(rid, w, h);
    }
    if (i < STEPS.length - 1) body += pageBreak();
  }

  body += pageBreak();
  body += para(`${STEPS.length + 1}. ปัญหาที่เจอบ่อย`, { b: true, sz: 28, after: 140, rule: true });
  FAQ.forEach(([q, a]) => {
    body += para("ถาม:  " + q, { b: true, sz: 22, after: 30 });
    body += para("ตอบ:  " + a, { sz: 22, indent: 200, after: 140 });
  });

  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
 xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
 xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
 xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<w:body>${body}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>
</w:body></w:document>`;

  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/>
</Types>`);
  zip.folder("_rels").file(".rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`);
  const w = zip.folder("word");
  w.file("document.xml", doc);
  /* ⚠ ต้องมี styles.xml + settings.xml + fontTable.xml ด้วย
   * ขาดไปแล้ว Word จะเข้าโหมด "ซ่อมไฟล์" ซึ่งตอนเปิดผ่าน COM แบบไม่โชว์หน้าต่าง
   * จะค้างรอคำตอบเงียบ ๆ จนแปลง PDF ไม่จบ (เจอมาแล้ว 3 ก.ย. 2026)
   * ตั้ง docDefaults เป็น Tahoma ไว้ด้วย ภาษาไทยจะได้ไม่ตกไปใช้ฟอนต์ที่แสดงสระลอย */
  w.file("styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr>
<w:rFonts w:ascii="Tahoma" w:hAnsi="Tahoma" w:cs="Tahoma"/>
<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="th-TH" w:bidi="th-TH"/>
</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
</w:styles>`);
  w.file("settings.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/><w:compat/>
<w:themeFontLang w:val="th-TH" w:bidi="th-TH"/>
</w:settings>`);
  w.file("fontTable.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:font w:name="Tahoma"><w:charset w:val="00"/><w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font>
</w:fonts>`);
  const baseRels = [
    `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    `<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>`,
    `<Relationship Id="rIdFonts" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable" Target="fontTable.xml"/>`,
  ];
  w.folder("_rels").file("document.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${baseRels.join("")}${rels.join("")}</Relationships>`);
  const m = w.folder("media");
  Object.entries(media).forEach(([k, v]) => m.file(k, v));

  const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  const out = path.join(OUT, M.file + ".docx");
  fs.writeFileSync(out, buf);
  return out;
}

/* ---------- Excel (.xlsx) ----------
 * หนึ่งขั้นตอน = หนึ่งชีต จะได้ไม่ต้องเลื่อนยาว และรูปไม่ทับข้อความ
 * exceljs วางรูปด้วย addImage + ext เป็นพิกเซล ไม่ได้อิงความกว้างคอลัมน์ */
async function buildXlsx(M) {
  const { title: TITLE, sub: SUB, steps: STEPS, faq: FAQ } = M;
  const wb = new ExcelJS.Workbook();
  wb.creator = M.title;

  const idx = wb.addWorksheet("สารบัญ", { views: [{ showGridLines: false }] });
  idx.getColumn(1).width = 6;
  idx.getColumn(2).width = 92;
  idx.getCell("B2").value = TITLE;
  idx.getCell("B2").font = { name: "Tahoma", size: 16, bold: true };
  idx.getCell("B3").value = SUB;
  idx.getCell("B3").font = { name: "Tahoma", size: 10, color: { argb: "FF667085" } };
  STEPS.forEach((s, i) => {
    const r = 5 + i;
    idx.getCell(`A${r}`).value = i + 1;
    idx.getCell(`A${r}`).font = { name: "Tahoma", size: 11, bold: true };
    idx.getCell(`B${r}`).value = s.t;
    idx.getCell(`B${r}`).font = { name: "Tahoma", size: 11 };
    idx.getRow(r).height = 20;
  });
  const fr = 5 + STEPS.length;
  idx.getCell(`A${fr}`).value = STEPS.length + 1;
  idx.getCell(`A${fr}`).font = { name: "Tahoma", size: 11, bold: true };
  idx.getCell(`B${fr}`).value = "ปัญหาที่เจอบ่อย";
  idx.getCell(`B${fr}`).font = { name: "Tahoma", size: 11 };

  STEPS.forEach((s, i) => {
    const name = `${i + 1}. ${s.t}`.slice(0, 31).replace(/[\\/*?:[\]]/g, "");
    const ws = wb.addWorksheet(name, { views: [{ showGridLines: false }] });
    ws.getColumn(1).width = 4;
    ws.getColumn(2).width = 100;
    ws.getCell("B2").value = `${i + 1}. ${s.t}`;
    ws.getCell("B2").font = { name: "Tahoma", size: 14, bold: true };
    let r = 4;
    s.b.forEach((line) => {
      ws.getCell(`B${r}`).value = "•  " + line;
      ws.getCell(`B${r}`).font = { name: "Tahoma", size: 11 };
      ws.getCell(`B${r}`).alignment = { wrapText: true, vertical: "top" };
      ws.getRow(r).height = 30;
      r++;
    });
    if (s.n) {
      ws.getCell(`B${r}`).value = "⚠  " + s.n;
      ws.getCell(`B${r}`).font = { name: "Tahoma", size: 10, color: { argb: "FF9A3412" } };
      ws.getCell(`B${r}`).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF6E7" } };
      ws.getCell(`B${r}`).alignment = { wrapText: true, vertical: "top" };
      ws.getRow(r).height = 32;
      r += 2;
    } else r++;
    const p = path.join(IMG, s.img);
    if (fs.existsSync(p)) {
      const buf = fs.readFileSync(p);
      const { w, h } = pngSize(buf);
      const id = wb.addImage({ buffer: buf, extension: "png" });
      const sc = Math.min(1, 720 / w);
      ws.addImage(id, { tl: { col: 1, row: r - 1 }, ext: { width: Math.round(w * sc), height: Math.round(h * sc) } });
    }
  });

  const f = wb.addWorksheet("ปัญหาที่เจอบ่อย", { views: [{ showGridLines: false }] });
  f.getColumn(1).width = 4;
  f.getColumn(2).width = 46;
  f.getColumn(3).width = 78;
  f.getCell("B2").value = "ปัญหาที่เจอบ่อย";
  f.getCell("B2").font = { name: "Tahoma", size: 14, bold: true };
  f.getCell("B4").value = "อาการ";
  f.getCell("C4").value = "ทำยังไง";
  ["B4", "C4"].forEach((c) => {
    f.getCell(c).font = { name: "Tahoma", size: 11, bold: true };
    f.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF3F8" } };
  });
  FAQ.forEach(([q, a], i) => {
    const r = 5 + i;
    f.getCell(`B${r}`).value = q;
    f.getCell(`C${r}`).value = a;
    ["B", "C"].forEach((c) => {
      f.getCell(`${c}${r}`).font = { name: "Tahoma", size: 11 };
      f.getCell(`${c}${r}`).alignment = { wrapText: true, vertical: "top" };
      f.getCell(`${c}${r}`).border = { bottom: { style: "hair", color: { argb: "FFD0D7E2" } } };
    });
    f.getRow(r).height = 42;
  });

  const out = path.join(OUT, M.file + ".xlsx");
  await wb.xlsx.writeFile(out);
  return out;
}

(async () => {
  // รับ key ทางบรรทัดคำสั่งได้ เช่น  node make_manual.js sis  -> สร้างเฉพาะเล่ม SIS
  const want = process.argv.slice(2).map((x) => x.toLowerCase());
  const list = want.length ? MANUALS.filter((m) => want.includes(m.key)) : MANUALS;
  if (!list.length) {
    console.log("ไม่รู้จักเล่มที่ขอ · เล่มที่มี: " + MANUALS.map((m) => m.key).join(", "));
    process.exit(1);
  }
  for (const M of list) {
    const missing = M.steps.map((s) => s.img).filter((f, i, a) => a.indexOf(f) === i)
      .filter((f) => !fs.existsSync(path.join(IMG, f)));
    if (missing.length) console.log(`⚠ [${M.key}] ไม่พบรูป: ${missing.join(", ")} (จะข้ามรูปนั้นไป)`);
    console.log(`\n=== ${M.file} (${M.steps.length} ขั้นตอน) ===`);
    console.log("Word : " + await buildDocx(M));
    console.log("Excel: " + await buildXlsx(M));
  }
  console.log("\nแปลงเป็น PDF ต่อด้วย:  powershell -ExecutionPolicy Bypass -File make_manual_pdf.ps1");
})();
