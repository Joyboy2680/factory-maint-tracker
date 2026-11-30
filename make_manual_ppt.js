/* สร้างคู่มือการใช้งานเป็นสไลด์ PowerPoint (.pptx)
 *   node make_manual_ppt.js            สร้างครบทุกเล่ม
 *   node make_manual_ppt.js bosch      สร้างเฉพาะเล่มเดียว (ใช้ key ใน MANUALS)
 *
 * ⚠ **เนื้อหาคู่มืออยู่ใน manual_content.js ที่เดียว** ไฟล์นี้เป็นแค่ตัวประกอบไฟล์
 *   เหมือน make_manual.js (Word/Excel) เป๊ะ — แก้ข้อความที่ manual_content.js
 *   แล้วได้ครบทั้ง .docx .xlsx .pdf และ .pptx ห้ามก๊อปข้อความมาไว้ในไฟล์นี้
 *
 * .pptx คือ zip ที่ข้างในเป็น XML ประกอบเองได้ด้วย jszip ที่มีอยู่แล้ว ไม่ต้องลงไลบรารีเพิ่ม
 * ⚠ ต้องมีครบทั้ง presentation + slideMaster + slideLayout + theme
 *   ขาดชิ้นไหนไป PowerPoint จะขึ้น "ต้องซ่อมแฟ้ม" แล้วเปิดไม่ได้ (บทเรียนเดียวกับ .docx
 *   ที่ต้องมี styles.xml + settings.xml + fontTable.xml ครบ — ดู docs/manual.md)
 * ⚠ ฟอนต์ต้องตั้ง <a:cs> (complex script) ด้วย ไม่ใช่แค่ <a:latin>
 *   ไม่งั้นภาษาไทยตกไปใช้ฟอนต์ที่สระลอย · ใช้ Tahoma เพราะมีในทุกเครื่อง Windows
 */
const fs = require("fs");
const path = require("path");
const JSZip = require("jszip");
const { MANUALS } = require("./manual_content.js");

const DIR = __dirname;
const IMG = path.join(DIR, "man");
const OUT = path.join(DIR, "man");

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/* ขนาด PNG อ่านจาก IHDR ตรง ๆ (ชังก์แรกของ PNG เสมอ) — ท่าเดียวกับ make_manual.js */
function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(12) !== 0x49484452) return { w: 1280, h: 900 };
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/* ---------- ผังสไลด์ 16:9 ---------- */
const SW = 12192000, SH = 6858000;      // ขนาดสไลด์มาตรฐาน (EMU)
const PAD = 502920;                      // ขอบซ้าย/ขวา 0.55 นิ้ว
const TITLE_Y = 300000, TITLE_H = 900000;
const BODY_Y = 1330000;                  // ใต้แถบหัวเรื่อง
const BODY_H = SH - BODY_Y - 420000;
const COL_GAP = 300000;
const TXT_W = 4850000;                   // คอลัมน์ซ้าย = ข้อความ
const IMG_X = PAD + TXT_W + COL_GAP;     // คอลัมน์ขวา = ภาพหน้าจอ
const IMG_W = SW - IMG_X - PAD;

const C_INK = "1F2937", C_MUTE = "6B7280", C_BRAND = "1D4ED8";
const C_WARN_BG = "FEF6E7", C_WARN_TX = "9A3412";

/* กล่องข้อความหนึ่งกล่อง — `paras` คือ XML ของ <a:p> ที่ประกอบไว้แล้ว */
function txBox(id, name, x, y, w, h, paras, opt = {}) {
  const fill = opt.fill
    ? `<a:solidFill><a:srgbClr val="${opt.fill}"/></a:solidFill>`
    : `<a:noFill/>`;
  const line = opt.line
    ? `<a:ln w="12700"><a:solidFill><a:srgbClr val="${opt.line}"/></a:solidFill></a:ln>`
    : `<a:ln><a:noFill/></a:ln>`;
  const ins = opt.pad == null ? 91440 : opt.pad;
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(name)}"/>`
    + `<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>`
    + `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`
    + `<a:prstGeom prst="${opt.round ? "roundRect" : "rect"}"><a:avLst/></a:prstGeom>${fill}${line}</p:spPr>`
    + `<p:txBody><a:bodyPr wrap="square" lIns="${ins}" tIns="${ins}" rIns="${ins}" bIns="${ins}"`
    + ` anchor="${opt.anchor || "t"}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paras}</p:txBody></p:sp>`;
}

/* ย่อหน้าหนึ่งบรรทัด — sz เป็น 1/100 pt (2400 = 24pt) */
function p(text, o = {}) {
  const rPr = `<a:rPr lang="th-TH" sz="${o.sz || 1600}"${o.b ? ' b="1"' : ""} dirty="0">`
    + `<a:solidFill><a:srgbClr val="${o.color || C_INK}"/></a:solidFill>`
    + `<a:latin typeface="Tahoma"/><a:ea typeface="Tahoma"/><a:cs typeface="Tahoma"/></a:rPr>`;
  const pPr = `<a:pPr${o.align ? ` algn="${o.align}"` : ""}`
    + ` marL="${o.marL || 0}" indent="${o.indent || 0}">`
    + `<a:lnSpc><a:spcPct val="${o.line || 100000}"/></a:lnSpc>`
    + `<a:spcBef><a:spcPts val="${o.before || 0}"/></a:spcBef>`
    + `<a:spcAft><a:spcPts val="${o.after == null ? 400 : o.after}"/></a:spcAft>`
    + `<a:buNone/></a:pPr>`;
  return `<a:p>${pPr}<a:r>${rPr}<a:t>${esc(text)}</a:t></a:r></a:p>`;
}

/* รูปหนึ่งรูป จัดให้อยู่กลางกรอบที่ให้มา และคงสัดส่วนเดิมเสมอ */
function picture(id, rid, buf, bx, by, bw, bh) {
  const { w, h } = pngSize(buf);
  const sc = Math.min(bw / w, bh / h);
  const cx = Math.round(w * sc), cy = Math.round(h * sc);
  const x = Math.round(bx + (bw - cx) / 2), y = Math.round(by + (bh - cy) / 2);
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="pic${id}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>`
    + `<p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>`
    + `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`
    + `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
    + `<a:ln w="9525"><a:solidFill><a:srgbClr val="C8D0DC"/></a:solidFill></a:ln></p:spPr></p:pic>`;
}

const slideXml = (shapes) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
 xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>
<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:overrideClrMapping bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2"
 accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5"
 accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:clrMapOvr></p:sld>`;

/* แถบหัวเรื่องของสไลด์เนื้อหา — เลขข้อในวงกลมสีแบรนด์ + ชื่อขั้นตอน */
function header(idBase, no, title) {
  const numW = 620000;
  let s = `<p:sp><p:nvSpPr><p:cNvPr id="${idBase}" name="num"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`
    + `<p:spPr><a:xfrm><a:off x="${PAD}" y="${TITLE_Y}"/><a:ext cx="${numW}" cy="${numW}"/></a:xfrm>`
    + `<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>`
    + `<a:solidFill><a:srgbClr val="${C_BRAND}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr>`
    /* ⚠ เลข 2 หลักต้องเล็กลง ไม่งั้นตกบรรทัดเป็น "1" ทับ "5" ในวงกลม (เจอที่สไลด์ FAQ)
     *   และต้องบีบขอบใน (lIns/rIns) ด้วย ไม่งั้นความกว้างที่เหลือไม่พอสองหลักอยู่ดี */
    + `<p:txBody><a:bodyPr anchor="ctr" lIns="0" rIns="0" tIns="0" bIns="0"/><a:lstStyle/>`
    + p(String(no), {
      sz: String(no).length > 1 ? 1600 : 2000,
      b: true, color: "FFFFFF", align: "ctr", after: 0,
    })
    + `</p:txBody></p:sp>`;
  s += txBox(idBase + 1, "title", PAD + numW + 160000, TITLE_Y + 40000,
    SW - PAD * 2 - numW - 160000, TITLE_H - 40000,
    p(title, { sz: 2600, b: true, after: 0 }), { anchor: "ctr", pad: 0 });
  // เส้นคั่นใต้หัวเรื่อง
  s += `<p:sp><p:nvSpPr><p:cNvPr id="${idBase + 2}" name="rule"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`
    + `<p:spPr><a:xfrm><a:off x="${PAD}" y="${TITLE_Y + TITLE_H + 60000}"/>`
    + `<a:ext cx="${SW - PAD * 2}" cy="12700"/></a:xfrm>`
    + `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
    + `<a:solidFill><a:srgbClr val="D0D7E2"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr>`
    + `<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>`;
  return s;
}

/* เลขหน้ามุมขวาล่าง — เอาไว้อ้างอิงตอนสอนงานว่า "เปิดสไลด์ที่ 7"
 * ⚠ ต้องสั้นพอให้อยู่บรรทัดเดียว ใส่ชื่อเล่มเต็มแล้วมันตัดขึ้นสองบรรทัดทับขอบล่าง */
const footer = (id, txt) =>
  txBox(id, "foot", SW - PAD - 3400000, SH - 400000, 3400000, 280000,
    p(txt, { sz: 1000, color: C_MUTE, align: "r", after: 0 }), { pad: 0 });

/* ---------- กะความสูงของข้อความ เพื่อวางกล่อง ⚠ ให้ชิดบูลเลตพอดี ----------
 * PowerPoint ไม่มีกล่องที่สูงตามเนื้อหาแบบ HTML ต้องกะเอง ไม่งั้นต้องตรึงกล่อง ⚠
 * ไว้ก้นสไลด์ แล้วสไลด์ที่บูลเลตน้อยจะเหลือช่องว่างกลางสไลด์เป็นรูโหว่ (เห็นตอนส่งออกดู)
 * ค่าที่ใช้กะมาจากการวัดจริง: Tahoma ที่ความกว้าง 1 คอลัมน์ ตกราว 49 ตัวอักษร/บรรทัด */
const PT = 12700;                                  // 1 pt = 12700 EMU
function textH(lines, sz, after, wEmu) {
  const cpl = Math.max(20, Math.floor((wEmu / PT) / (sz / 100 * 0.5)));
  const lh = (sz / 100) * 1.26 * PT;               // lnSpc 105% + ระยะบรรทัดของฟอนต์
  return lines.reduce((h, t) =>
    h + Math.max(1, Math.ceil(String(t).length / cpl)) * lh + (after / 100) * PT, 0);
}

async function buildPptx(M) {
  const { title: TITLE, sub: SUB, steps: STEPS, faq: FAQ } = M;
  const SHORT = String(M.file).replace(/^คู่มือการใช้งาน\s*/, "");
  const zip = new JSZip();
  const slides = [];        // { xml, rels:[{rid,target}], media:[{name,buf}] }

  /* ---- สไลด์ 1: ปก ---- */
  {
    let sh = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="band"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`
      + `<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${SW}" cy="${SH}"/></a:xfrm>`
      + `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
      + `<a:solidFill><a:srgbClr val="0F172A"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr>`
      + `<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>`;
    sh += txBox(3, "t", PAD, 2250000, SW - PAD * 2, 1500000,
      p(TITLE, { sz: 4000, b: true, color: "FFFFFF", align: "ctr", after: 900, line: 100000 })
      + p(SUB, { sz: 1400, color: "94A3B8", align: "ctr", after: 0 }), { pad: 0 });
    sh += txBox(4, "hint", PAD, 4400000, SW - PAD * 2, 500000,
      p("กด → เพื่อไปสไลด์ถัดไป", { sz: 1100, color: "64748B", align: "ctr", after: 0 }), { pad: 0 });
    slides.push({ xml: slideXml(sh), rels: [], media: [] });
  }

  /* ---- สไลด์ 2: สารบัญ (แบ่ง 2 คอลัมน์ ถ้าข้อเยอะ) ---- */
  {
    let sh = header(2, "", "สารบัญ").replace(/<p:sp><p:nvSpPr><p:cNvPr id="2" name="num"[\s\S]*?<\/p:sp>/, "");
    const all = STEPS.map((s, i) => `${i + 1}.  ${s.t}`)
      .concat([`${STEPS.length + 1}.  ปัญหาที่เจอบ่อย`]);
    const half = Math.ceil(all.length / 2);
    const colW = (SW - PAD * 2 - COL_GAP) / 2;
    sh += txBox(10, "toc1", PAD, BODY_Y, colW, BODY_H,
      all.slice(0, half).map((t) => p(t, { sz: 1500, after: 500 })).join(""), { pad: 0 });
    sh += txBox(11, "toc2", PAD + colW + COL_GAP, BODY_Y, colW, BODY_H,
      all.slice(half).map((t) => p(t, { sz: 1500, after: 500 })).join(""), { pad: 0 });
    sh += footer(12, SHORT);
    slides.push({ xml: slideXml(sh), rels: [], media: [] });
  }

  /* ---- สไลด์ของแต่ละขั้นตอน ---- */
  STEPS.forEach((s, i) => {
    const rels = [], media = [];
    let sh = header(2, i + 1, s.t);

    /* ตัวอักษรเล็กลงเมื่อบูลเลตเยอะ — กันข้อความล้นออกนอกสไลด์
     * (normAutofit ของ PowerPoint ย่อให้ตอนเปิดก็จริง แต่บางเครื่องไม่ย่อจนกว่าจะแก้กล่อง) */
    const nb = s.b.length + (s.n ? 2 : 0);
    const sz = nb >= 7 ? 1250 : nb >= 5 ? 1400 : 1550;
    let paras = s.b.map((line) =>
      p("•   " + line, { sz, marL: 200000, indent: -200000, line: 105000, after: 450 })).join("");
    sh += txBox(10, "body", PAD, BODY_Y, TXT_W, BODY_H, paras, { pad: 0 });

    if (s.n) {
      // วางกล่อง ⚠ ต่อจากบูลเลตทันที ไม่ตรึงไว้ก้นสไลด์ (ดูหมายเหตุที่ textH)
      const nh = Math.max(620000, textH(["⚠  " + s.n], sz - 150, 0, TXT_W - 260000) + 300000);
      const y = Math.min(
        BODY_Y + textH(s.b.map((t) => "•   " + t), sz, 450, TXT_W) + 160000,
        SH - 520000 - nh);
      sh += txBox(11, "note", PAD, Math.round(y), TXT_W, Math.round(nh),
        p("⚠  " + s.n, { sz: sz - 150, color: C_WARN_TX, line: 105000, after: 0 }),
        { fill: C_WARN_BG, line: "F5D9A8", round: true, anchor: "ctr" });
    }

    const ip = path.join(IMG, s.img);
    if (fs.existsSync(ip)) {
      const buf = fs.readFileSync(ip);
      const name = `image${i + 1}.png`;
      media.push({ name, buf });
      rels.push({ rid: "rId2", target: `../media/${name}` });
      sh += picture(20, "rId2", buf, IMG_X, BODY_Y, IMG_W, BODY_H);
    }
    sh += footer(30, `${i + 1} / ${STEPS.length}  ·  ${SHORT}`);
    slides.push({ xml: slideXml(sh), rels, media });
  });

  /* ---- สไลด์ FAQ: 3 ข้อต่อสไลด์ ---- */
  const perPage = 3;
  for (let i = 0; i < FAQ.length; i += perPage) {
    const chunk = FAQ.slice(i, i + perPage);
    const nPage = Math.floor(i / perPage) + 1, nAll = Math.ceil(FAQ.length / perPage);
    let sh = header(2, STEPS.length + 1, "ปัญหาที่เจอบ่อย" + (nAll > 1 ? ` (${nPage}/${nAll})` : ""));
    const paras = chunk.map(([q, a]) =>
      p("ถาม:  " + q, { sz: 1500, b: true, after: 200, line: 105000 })
      + p("ตอบ:  " + a, { sz: 1400, color: "374151", marL: 350000, after: 900, line: 105000 })).join("");
    sh += txBox(10, "faq", PAD, BODY_Y, SW - PAD * 2, BODY_H, paras, { pad: 0 });
    sh += footer(30, SHORT);
    slides.push({ xml: slideXml(sh), rels: [], media: [] });
  }

  /* ---- ประกอบไฟล์ ---- */
  const sldIds = slides.map((_, i) =>
    `<p:sldId id="${256 + i}" r:id="rId${10 + i}"/>`).join("");
  const sldRels = slides.map((_, i) =>
    `<Relationship Id="rId${10 + i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join("");

  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
${slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("\n")}
</Types>`);

  zip.folder("_rels").file(".rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`);

  const ppt = zip.folder("ppt");
  ppt.file("presentation.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
 xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1">
<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
<p:sldIdLst>${sldIds}</p:sldIdLst>
<p:sldSz cx="${SW}" cy="${SH}"/><p:notesSz cx="${SH}" cy="${SW}"/>
<p:defaultTextStyle><a:defPPr><a:defRPr lang="th-TH"/></a:defPPr></p:defaultTextStyle>
</p:presentation>`);
  ppt.folder("_rels").file("presentation.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>
${sldRels}
</Relationships>`);

  /* slideMaster + slideLayout: ไม่ได้ใช้วาดอะไร (ทุกอย่างวาดตรงในสไลด์)
   * แต่ **ต้องมี** ไม่งั้น PowerPoint ขึ้น "ต้องซ่อมแฟ้ม" */
  const emptyTree = `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>`
    + `<a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/>`
    + `<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/>`
    + `<a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`
    + `</p:spTree></p:cSld>`;
  const clrMap = `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1"`
    + ` accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5"`
    + ` accent6="accent6" hlink="hlink" folHlink="folHlink"/>`;
  ppt.folder("slideMasters").file("slideMaster1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
 xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
${emptyTree}${clrMap}
<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`);
  ppt.folder("slideMasters").folder("_rels").file("slideMaster1.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`);
  ppt.folder("slideLayouts").file("slideLayout1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
 xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
${emptyTree}</p:sldLayout>`);
  ppt.folder("slideLayouts").folder("_rels").file("slideLayout1.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`);

  const dk = (n, v) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`;
  ppt.folder("theme").file("theme1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Manual">
<a:themeElements>
<a:clrScheme name="Manual"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>
<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>
${dk("dk2", "1F2937")}${dk("lt2", "F1F5F9")}${dk("accent1", "1D4ED8")}${dk("accent2", "16A34A")}
${dk("accent3", "DC2626")}${dk("accent4", "F59E0B")}${dk("accent5", "0EA5E9")}${dk("accent6", "8B5CF6")}
${dk("hlink", "1D4ED8")}${dk("folHlink", "7C3AED")}</a:clrScheme>
<a:fontScheme name="Manual">
<a:majorFont><a:latin typeface="Tahoma"/><a:ea typeface="Tahoma"/><a:cs typeface="Tahoma"/></a:majorFont>
<a:minorFont><a:latin typeface="Tahoma"/><a:ea typeface="Tahoma"/><a:cs typeface="Tahoma"/></a:minorFont>
</a:fontScheme>
<a:fmtScheme name="Manual">
<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
<a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle>
<a:effectStyle><a:effectLst/></a:effectStyle>
<a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
<a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
</a:fmtScheme></a:themeElements></a:theme>`);

  const sf = ppt.folder("slides"), sr = sf.folder("_rels"), mf = ppt.folder("media");
  slides.forEach((s, i) => {
    sf.file(`slide${i + 1}.xml`, s.xml);
    sr.file(`slide${i + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
${s.rels.map((r) => `<Relationship Id="${r.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${r.target}"/>`).join("\n")}
</Relationships>`);
    s.media.forEach((m) => mf.file(m.name, m.buf));
  });

  const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  const out = path.join(OUT, `${M.file}.pptx`);
  fs.writeFileSync(out, buf);
  return { out, slides: slides.length };
}

(async () => {
  const key = (process.argv[2] || "").toLowerCase();
  const list = key ? MANUALS.filter((m) => m.key === key) : MANUALS;
  if (!list.length) {
    console.log(`ไม่พบเล่ม "${key}" — มีให้เลือก: ` + MANUALS.map((m) => m.key).join(", "));
    process.exit(1);
  }
  for (const M of list) {
    const r = await buildPptx(M);
    console.log(`✔ ${path.basename(r.out)}  (${r.slides} สไลด์)`);
  }
})();
