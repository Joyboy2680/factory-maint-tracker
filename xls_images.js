// ============ ดึงรูปที่ฝังในใบเช็ค -> รูปคู่มือ (store.guides) ============
// ใช้คู่กับ xls_to_xlsx.ps1: แปลง .xls เป็น .xlsx ก่อน แล้วอ่านรูปจาก zip
//
//   const { extractGuideImages } = require("./xls_images");
//   await extractGuideImages({ xlsxPath, sheetName, itemRows, outDir, prefix })
//
// .xlsx เก็บรูปไว้ที่ xl/media/ และเก็บตำแหน่ง (แถว/คอลัมน์) ไว้ที่ xl/drawings/drawingN.xml
// จับคู่รูปกับ "ข้อ" โดยดูว่ารูปเริ่มที่แถวไหน แล้วเทียบกับแถวหัวข้อที่ส่งเข้ามา
// หมายเหตุ: แถว/คอลัมน์ใน drawing XML เป็น 0-based ส่วน itemRows ที่รับมาเป็นเลขแบบ Excel (เริ่ม 1)
const fs = require("fs");
const path = require("path");
const JSZip = require("jszip");

const rx = (s, re) => { const m = s.match(re); return m ? m[1] : null; };
const all = (s, re) => { const out = []; let m; const r = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"); while ((m = r.exec(s))) out.push(m); return out; };

// ชื่อชีต -> ไฟล์ worksheet ใน zip (ผ่าน workbook.xml + rels)
async function sheetTarget(zip, sheetName) {
  const wbXml = await zip.file("xl/workbook.xml").async("string");
  const relsXml = await zip.file("xl/_rels/workbook.xml.rels").async("string");
  const sheets = all(wbXml, /<sheet\b[^>]*\/?>/g).map((m) => m[0]);
  const hit = sheets.find((t) => {
    const n = rx(t, /name="([^"]*)"/);
    return n != null && n === sheetName;
  });
  if (!hit) return null;
  const rid = rx(hit, /r:id="([^"]+)"/);
  if (!rid) return null;
  const rel = all(relsXml, /<Relationship\b[^>]*\/?>/g)
    .map((m) => m[0])
    .find((t) => rx(t, /Id="([^"]+)"/) === rid);
  if (!rel) return null;
  let target = rx(rel, /Target="([^"]+)"/) || "";
  target = target.replace(/^\/?xl\//, "").replace(/^\.\//, "");
  return "xl/" + target;
}

// worksheet -> ไฟล์ drawing ของชีตนั้น
async function drawingTarget(zip, wsPath) {
  const wsXml = await zip.file(wsPath).async("string");
  const rid = rx(wsXml, /<drawing[^>]*r:id="([^"]+)"/);
  if (!rid) return null;
  const relsPath = wsPath.replace(/([^/]+)$/, "_rels/$1.rels");
  const relsFile = zip.file(relsPath);
  if (!relsFile) return null;
  const relsXml = await relsFile.async("string");
  const rel = all(relsXml, /<Relationship\b[^>]*\/?>/g)
    .map((m) => m[0])
    .find((t) => rx(t, /Id="([^"]+)"/) === rid);
  if (!rel) return null;
  let target = rx(rel, /Target="([^"]+)"/) || "";
  target = target.replace(/^\.\.\//, "").replace(/^\/?xl\//, "");
  return "xl/" + target;
}

/* คืน [{ file, itemNo, row }] และเขียนไฟล์รูปลง outDir
 * itemRows = { "1": 8, "2": 9, ... } เลขแถวแบบ Excel (เริ่ม 1) ของแต่ละข้อ */
async function extractGuideImages({ xlsxPath, sheetName, itemRows, outDir, prefix, max = 40 }) {
  const zip = await JSZip.loadAsync(fs.readFileSync(xlsxPath));
  const wsPath = await sheetTarget(zip, sheetName);
  if (!wsPath) return { ok: false, error: `ไม่พบชีต "${sheetName}" ในไฟล์` };
  const drPath = await drawingTarget(zip, wsPath);
  if (!drPath) return { ok: true, images: [] };            // ชีตนี้ไม่มีรูป

  const drXml = await zip.file(drPath).async("string");
  const drRelsFile = zip.file(drPath.replace(/([^/]+)$/, "_rels/$1.rels"));
  const relMap = {};
  if (drRelsFile) {
    const relsXml = await drRelsFile.async("string");
    all(relsXml, /<Relationship\b[^>]*\/?>/g).map((m) => m[0]).forEach((t) => {
      const id = rx(t, /Id="([^"]+)"/);
      let tg = rx(t, /Target="([^"]+)"/) || "";
      tg = tg.replace(/^\.\.\//, "").replace(/^\/?xl\//, "");
      if (id) relMap[id] = "xl/" + tg;
    });
  }

  /* แถวหัวข้อเรียงจากมากไปน้อย ใช้หา "ข้อที่ใกล้ที่สุดเหนือรูป"
   * itemRows รับทั้งข้อหลัก ("6") และข้อย่อย ("6.3") ปนกันได้
   * บางฟอร์มวางข้อหลักกับข้อย่อยแรกไว้แถวเดียวกัน (เช่น UVCURE ข้อ 2 กับ 2.1)
   * กรณีนั้นให้ผูกกับข้อหลัก — ข้อย่อยยืมรูปแม่ไปแสดงเองอยู่แล้ว (imagesForItem ใน app.js) */
  const depth = (no) => String(no).split(".").length;
  const rows = Object.entries(itemRows || {})
    .map(([no, r]) => ({ no: String(no), row: +r }))
    .filter((x) => x.row > 0)
    .sort((a, b) => b.row - a.row || depth(a.no) - depth(b.no));
  const itemOf = (excelRow) => (rows.find((x) => x.row <= excelRow) || {}).no || null;

  // แต่ละ anchor: <xdr:from><xdr:row>N</xdr:row> ... <a:blip r:embed="rIdX"/>
  const anchors = all(drXml, /<xdr:(twoCellAnchor|oneCellAnchor)[\s\S]*?<\/xdr:\1>/g).map((m) => m[0]);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const images = [];
  let n = 0;
  for (const a of anchors) {
    const embed = rx(a, /<a:blip[^>]*r:embed="([^"]+)"/);
    if (!embed) continue;                                   // ไม่ใช่รูป (เป็นกล่องข้อความ/เส้น)
    const media = relMap[embed];
    if (!media || !zip.file(media)) continue;
    const row0 = rx(a, /<xdr:from>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>/);
    if (row0 == null) continue;
    const excelRow = +row0 + 1;                             // drawing เป็น 0-based
    const itemNo = itemOf(excelRow);
    if (!itemNo) continue;                                  // รูปอยู่นอกโซนหัวข้อ (โลโก้/หัวกระดาษ)
    if (images.length >= max) break;

    const ext = (path.extname(media) || ".png").toLowerCase();
    const file = `${prefix}_${++n}${ext}`;
    fs.writeFileSync(path.join(outDir, file), await zip.file(media).async("nodebuffer"));
    images.push({ file, itemNo, row: excelRow });
  }
  // เรียงตามข้อ แล้วตามแถว เพื่อให้ลำดับในหน้าเว็บตรงกับในฟอร์ม
  images.sort((a, b) => (+a.itemNo - +b.itemNo) || (a.row - b.row));
  return { ok: true, images };
}

module.exports = { extractGuideImages };
