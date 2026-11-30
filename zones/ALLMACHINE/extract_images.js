#!/usr/bin/env node
/* ดึง "รูปภาพประกอบ" ที่ฝังอยู่ในใบเช็คจริง ออกมาเป็นรูปคู่มือรายข้อ
 *   node zones/ALLMACHINE/extract_images.js
 * -> ย่อรูปเก็บไว้ที่ uploads/  +  เขียนแผนที่ zones/ALLMACHINE/guides.json
 *    { "FCT1595": { "1": ["guide_am_...jpg"], "3": [...] }, ... }
 * server.js เอาไปเติมให้เครื่องที่ยังไม่มีรูปเลย (seedAllMachineGuides) — ท่าเดียวกับ SIS
 *
 * หน้างานขอ 9 ก.ย. 2026: "เอารูปใส่ในการเช็คด้วยได้ไหม"
 * ใบจริงหลายใบมีคอลัมน์ "รูปภาพประกอบ" อยู่แล้ว รูปจึงมีของมันเองในไฟล์ ไม่ต้องไปถ่ายใหม่
 *
 * ⚠ รูปในไฟล์ใหญ่มาก (รวมกัน 1.7 GB · บางรูป 27 MB) ต้องย่อก่อนเก็บเสมอ
 *   ไม่งั้นหน้าเช็คบนมือถือโหลดรูปเดียวก็หมดเน็ตแล้ว
 * ⚠ รูปเดียวกันถูกใช้ซ้ำหลายชีต -> ทำ hash กันไว้ ไฟล์ซ้ำจะได้ไม่ถูกเขียนสองรอบ
 * ⚠ .wdp (HD Photo) อ่านไม่ได้ ข้ามไป — Excel ฝังไว้เป็นตัวสำรองของรูปปกติอยู่แล้ว
 */
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const JSZip = require("jszip");
const Jimp = require("jimp");

const ROOT = path.join(__dirname, "..", "..");
const UPLOAD_DIR = path.join(ROOT, "uploads");
const MAX_W = 900;          // กว้างพอให้เห็นรายละเอียด แต่ไม่หนักบนมือถือ
const QUALITY = 72;

const ZONE_FILES = { ICT: "ict.json", FCT: "fct.json", CUTTING: "cutting.json" };

const rx = (s, re) => { const m = s.match(re); return m ? m[1] : null; };
const all = (s, re) => { const out = []; let m; const r = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"); while ((m = r.exec(s))) out.push(m); return out; };

async function sheetTarget(zip, sheetName) {
  const wbXml = await zip.file("xl/workbook.xml").async("string");
  const relsXml = await zip.file("xl/_rels/workbook.xml.rels").async("string");
  const hit = all(wbXml, /<sheet\b[^>]*\/?>/g).map((m) => m[0]).find((t) => rx(t, /name="([^"]*)"/) === sheetName);
  if (!hit) return null;
  const rid = rx(hit, /r:id="([^"]+)"/);
  const rel = all(relsXml, /<Relationship\b[^>]*\/?>/g).map((m) => m[0]).find((t) => rx(t, /Id="([^"]+)"/) === rid);
  if (!rel) return null;
  return "xl/" + (rx(rel, /Target="([^"]+)"/) || "").replace(/^\/?xl\//, "").replace(/^\.\//, "");
}
async function drawingTarget(zip, wsPath) {
  const wsXml = await zip.file(wsPath).async("string");
  const rid = rx(wsXml, /<drawing[^>]*r:id="([^"]+)"/);
  if (!rid) return null;
  const relsFile = zip.file(wsPath.replace(/([^/]+)$/, "_rels/$1.rels"));
  if (!relsFile) return null;
  const relsXml = await relsFile.async("string");
  const rel = all(relsXml, /<Relationship\b[^>]*\/?>/g).map((m) => m[0]).find((t) => rx(t, /Id="([^"]+)"/) === rid);
  if (!rel) return null;
  return "xl/" + (rx(rel, /Target="([^"]+)"/) || "").replace(/^\.\.\//, "").replace(/^\/?xl\//, "");
}

/* รูปที่ฝังในชีตหนึ่ง -> [{ itemNo, file }] (เขียนไฟล์ที่ย่อแล้วลง uploads/) */
async function imagesOfSheet(zip, sheetName, itemRows, prefix, seen, stat) {
  const wsPath = await sheetTarget(zip, sheetName);
  if (!wsPath) return [];
  const drPath = await drawingTarget(zip, wsPath);
  if (!drPath || !zip.file(drPath)) return [];
  const drXml = await zip.file(drPath).async("string");
  const drRels = zip.file(drPath.replace(/([^/]+)$/, "_rels/$1.rels"));
  const relMap = {};
  if (drRels) {
    const relsXml = await drRels.async("string");
    all(relsXml, /<Relationship\b[^>]*\/?>/g).map((m) => m[0]).forEach((t) => {
      const id = rx(t, /Id="([^"]+)"/);
      const tg = (rx(t, /Target="([^"]+)"/) || "").replace(/^\.\.\//, "").replace(/^\/?xl\//, "");
      if (id) relMap[id] = "xl/" + tg;
    });
  }
  // แถวหัวข้อเรียงมากไปน้อย เพื่อหา "ข้อที่ใกล้ที่สุดเหนือรูป"
  const depth = (no) => String(no).split(".").length;
  const rows = Object.entries(itemRows || {}).map(([no, r]) => ({ no: String(no), row: +r }))
    .filter((x) => x.row > 0).sort((a, b) => b.row - a.row || depth(a.no) - depth(b.no));
  const itemOf = (r) => (rows.find((x) => x.row <= r) || {}).no || null;

  const out = [];
  let n = 0;
  for (const a of all(drXml, /<xdr:(twoCellAnchor|oneCellAnchor)[\s\S]*?<\/xdr:\1>/g).map((m) => m[0])) {
    const embed = rx(a, /<a:blip[^>]*r:embed="([^"]+)"/);
    if (!embed) continue;
    const media = relMap[embed];
    if (!media || !zip.file(media)) continue;
    if (/\.wdp$/i.test(media)) continue;                       // HD Photo อ่านไม่ได้
    const row0 = rx(a, /<xdr:from>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>/);
    if (row0 == null) continue;
    const itemNo = itemOf(+row0 + 1);
    if (!itemNo) continue;                                     // รูปนอกโซนหัวข้อ (โลโก้/หัวกระดาษ)

    const buf = await zip.file(media).async("nodebuffer");
    const h = crypto.createHash("sha1").update(buf).digest("hex");
    let file = seen.get(h);
    if (!file) {
      file = `guide_am_${prefix}_${++n}.jpg`;
      try {
        const im = await Jimp.read(buf);
        if (im.bitmap.width > MAX_W) im.resize(MAX_W, Jimp.AUTO);
        im.quality(QUALITY);
        await im.writeAsync(path.join(UPLOAD_DIR, file));
        stat.written++; stat.bytesIn += buf.length;
        stat.bytesOut += fs.statSync(path.join(UPLOAD_DIR, file)).size;
      } catch (e) { stat.failed++; continue; }                 // รูปแปลก ๆ ข้ามไป
      seen.set(h, file);
    } else stat.reused++;
    out.push({ itemNo, file, row: +row0 + 1 });
  }
  out.sort((a, b) => (parseFloat(a.itemNo) - parseFloat(b.itemNo)) || (a.row - b.row));
  return out;
}

(async () => {
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  /* รับชื่อพื้นที่เป็น argument ได้ (`node extract_images.js ICT`) แล้วรวมกับของเดิม
   * — ย่อรูปทั้งชุดใช้เวลาหลายสิบนาที ไม่ต้องทำใหม่ทั้งหมดทุกครั้งที่แก้พื้นที่เดียว */
  const only = (process.argv[2] || "").toUpperCase();
  let guides = {};
  if (only) { try { guides = JSON.parse(fs.readFileSync(path.join(__dirname, "guides.json"), "utf8")); } catch { guides = {}; } }
  const seen = new Map();                    // hash -> ชื่อไฟล์ (รูปซ้ำใช้ไฟล์เดิม)
  const stat = { written: 0, reused: 0, failed: 0, bytesIn: 0, bytesOut: 0 };
  let tplIdx = 0;

  for (const [zone, jf] of Object.entries(ZONE_FILES)) {
    if (only && zone !== only) continue;
    let data;
    try { data = JSON.parse(fs.readFileSync(path.join(__dirname, jf), "utf8")); } catch { continue; }
    // เครื่องที่ใช้ "ชีตต้นทางเดียวกัน" ใช้รูปชุดเดียวกัน — ดึงครั้งเดียวพอ
    const byKey = new Map();
    data.machines.forEach((m) => {
      /* ICT ไม่ได้ระบุชีตรายเครื่อง (เครื่องทั้งยี่ห้อใช้ฟอร์มเดียวกัน sheets = null)
       * -> ใช้ชีตแรกของฟอร์มนั้นเป็นต้นทางรูป */
      const sheet = m.headSheet || (m.sheets || [])[0]
        || (((data.tpls[m.tpl] || {}).sheets || [])[0] || {}).name;
      if (!sheet) return;
      const k = m.tpl + "|" + sheet;
      if (!byKey.has(k)) byKey.set(k, { tpl: m.tpl, sheet, codes: [] });
      byKey.get(k).codes.push(m.code);
    });

    let zoneImgs = 0;
    for (const { tpl, sheet, codes } of byKey.values()) {
      const t = data.tpls[tpl];
      if (!t) continue;
      const file = path.join(ROOT, "templates_xls", t.file);
      if (!fs.existsSync(file)) continue;
      const sh = (t.sheets || []).find((s) => s.name === sheet);
      if (!sh) continue;
      // itemRow/subRows ในไฟล์ map เป็น 0-based -> เลขแถว Excel ต้อง +1
      const itemRows = {};
      Object.entries(sh.itemRow || {}).forEach(([k, v]) => { itemRows[k] = +v + 1; });
      Object.entries(sh.subRows || {}).forEach(([k, v]) => { itemRows[k] = +v + 1; });

      let zip;
      try { zip = await JSZip.loadAsync(fs.readFileSync(file)); } catch { continue; }
      const imgs = await imagesOfSheet(zip, sheet, itemRows, zone.toLowerCase() + (++tplIdx), seen, stat);
      if (!imgs.length) continue;
      const byNo = {};
      imgs.forEach((x) => { (byNo[x.itemNo] = byNo[x.itemNo] || []).push(x.file); });
      codes.forEach((c) => { guides[c] = byNo; });
      zoneImgs += imgs.length;
      process.stdout.write(`\r  ${zone}: ${zoneImgs} รูป · เครื่อง ${Object.keys(guides).length} ตัว   `);
    }
    console.log(`\n${zone}: รูป ${zoneImgs} · เครื่องที่มีรูป ${Object.values(guides).length}`);
  }

  fs.writeFileSync(path.join(__dirname, "guides.json"), JSON.stringify(guides, null, 1), "utf8");
  const nImg = Object.values(guides).reduce((a, b) => a + Object.values(b).reduce((x, y) => x + y.length, 0), 0);
  console.log(`\nเครื่องที่มีรูปคู่มือ ${Object.keys(guides).length} ตัว · อ้างถึงรูป ${nImg} ครั้ง`);
  console.log(`ไฟล์ที่เขียนใหม่ ${stat.written} · ใช้ซ้ำ ${stat.reused} · อ่านไม่ได้ ${stat.failed}`);
  console.log(`ย่อจาก ${(stat.bytesIn / 1048576).toFixed(0)} MB เหลือ ${(stat.bytesOut / 1048576).toFixed(1)} MB`);
})().catch((e) => { console.error("ล้มเหลว:", e.message, e.stack); process.exit(1); });
