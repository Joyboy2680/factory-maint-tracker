/* split_probe.js — แยกใบ "ตรวจเช็ค PROBE PIN ประจำวัน" (F-EN-004) เป็นฟอร์มเปล่าชีตเดียวต่อยี่ห้อ (16 ต.ค. 2026)
 * หน้างาน: "อันนี้ใส่ในเครื่องต่างๆให้หน่อย เอาแค่ลงท้าย A · ส่วน AUTO เอา TRI A มา แต่เปลี่ยนค่า ProbePin"
 *   ต้นฉบับ: Check sheet/02. Check probe pin all machine all machine  ( F-EN-004 ).xlsx (ชีต <ยี่ห้อ>-A = กะ A, -C = กะ C)
 *   ผลลัพธ์: templates_xls/am_probe/<key>.xlsx — เครื่องที่ใช้ + แผนที่ช่องอยู่ใน probe_form.js
 * ทำด้วย JSZip ล้วน (ลอง Excel COM แล้วค้างตอนก๊อปชีต) — ฟอร์แมตในชีตเหมือนต้นฉบับทุกอย่าง
 * ใช้:  node zones/ALLMACHINE/split_probe.js [--force]   (ไฟล์ที่มีอยู่แล้วไม่ทับ ถ้าไม่ใส่ --force)
 */
const fs = require("fs"), path = require("path");
const JSZip = require("jszip");
const { keepOnlySheet, resolveSheetFiles, setCell } = require("../../pm_book");
const ROOT = path.join(__dirname, "..", "..");
const SRC = path.join(ROOT, "Check sheet", "02. Check probe pin all machine all machine  ( F-EN-004 ).xlsx");
const OUT = path.join(ROOT, "templates_xls", "am_probe");
const force = process.argv.includes("--force");

// key = ไฟล์ปลายทาง · sheet = ชีตต้นฉบับ (เฉพาะกะ A) · cells = ช่องที่เขียนทับ (ไม่ส่ง = ตามใบ)
const JOBS = [
  { key: "tri", sheet: "TRI-A" },
  { key: "willtech", sheet: "willtech-A" },
  { key: "focus", sheet: "Focus3000-A" },
  { key: "focus250", sheet: "Focus250-A" },
  { key: "okano", sheet: "Okano-A" },
  { key: "almax", sheet: "Almax-A" },
  // AUTOMATION (ICT / FCT / EOL / COMMU) — หน้าตาใบ TRI แต่เกณฑ์ Probe pin ของเครื่อง AUTOMATION (5,500-6,000 จากใบ Daily)
  { key: "auto", sheet: "TRI-A", cells: { C11: "ต้องอยู่ระหว่าง 5,500-6,000 ( ให้ลงบันทึกเป็นตัวเลข )", A3: "Machine name : ……………………" } },
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const buf = fs.readFileSync(SRC);
  for (const j of JOBS) {
    const dest = path.join(OUT, j.key + ".xlsx");
    if (fs.existsSync(dest) && !force) { console.log("skip (มีแล้ว):", dest); continue; }
    const zip = await JSZip.loadAsync(buf);
    const files = await resolveSheetFiles(zip);
    if (!files[j.sheet]) throw new Error("ไม่พบชีต " + j.sheet);
    await keepOnlySheet(zip, j.sheet, files);
    if (j.cells) {
      let xml = await zip.file(files[j.sheet]).async("string");
      for (const [ref, v] of Object.entries(j.cells)) xml = setCell(xml, ref, v);
      zip.file(files[j.sheet], xml);
    }
    fs.writeFileSync(dest, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
    console.log("ok:", dest);
  }
})().catch((e) => { console.error("ไม่สำเร็จ:", e.message); process.exit(1); });
