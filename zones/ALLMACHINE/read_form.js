/* ===== ตัวอ่าน "ใบตรวจสอบเครื่อง" ของโรงงาน (F-EN-005 และญาติ ๆ) =====
 * ใช้ร่วมกันทั้ง FCT / CUTTING — ใบพวกนี้หน้าตาเหมือนกันแต่ **คอลัมน์ไม่ตรงกันสักใบ**
 *
 * ⚠ 9 ก.ย. 2026 — เขียนใหม่ทั้งตัว หน้างานทัก: "ไฟล์ที่ผมให้ไปกับจำนวนการเช็คไม่เท่ากัน"
 *   ตัวอ่านเดิมตั้งสมมติฐานตายตัว 3 ข้อ แล้วใบไหนไม่เข้าเงื่อนไขก็ **ถูกข้ามเงียบ ๆ**:
 *     1. เลขข้ออยู่คอลัมน์ B เสมอ -> ผิด ใบที่มีคอลัมน์ "Daily/Weekly" นำหน้า เลขข้ออยู่ C
 *        (Sinfonia, Transtron ... หายไปทั้งไฟล์ ไฟล์ละ 10-25 เครื่อง)
 *     2. หัวช่องวันต้องเป็น 1,2,3 ติดกัน -> ผิด ชีตครึ่งหลังเดือนขึ้นต้นที่ 16
 *        (ชีต 1595-2, 1708-2 ... ถูกข้าม = export วันที่ 16-31 ไม่มีที่ลง)
 *     3. ต้องมี "Register No" -> ผิด บางใบใช้ "Machine Name" / "Jig Name" / "Checker Name"
 *        (LadyBird AOI, Dipstar, auto screw, jig G-Printec ... หายทั้งไฟล์)
 *
 * ตัวใหม่ **ไม่เดาตำแหน่งอะไรเลย** อ่านจากป้ายหัวตารางในใบจริงทุกครั้ง:
 *   - แถวหัวช่องวัน = แถวที่มี "เลขเรียงติดกัน" ยาวที่สุดในใบ (อย่างน้อย MIN_DAYS ช่อง)
 *   - คอลัมน์ "มาตรฐาน / การตรวจสอบ" กับ "การแก้ใข / เมื่อผิดปกติ" หาจากป้ายหัวตาราง
 *     (ของเดิมเดาว่าค่าสุดท้ายก่อนช่องวัน = มาตรฐาน ใบที่มีคอลัมน์การแก้ใข เลยได้วิธีแก้มาเป็นสเปก)
 *   - คอลัมน์เลขข้อ = คอลัมน์แรกก่อน "มาตรฐาน" ที่ข้างล่างเป็นตัวเลขหลายแถว
 * อ่านไม่ออก = คืน { ok:false, why } เพื่อเอาไปพิมพ์รายงาน **ห้ามข้ามเงียบ ๆ อีก**
 */
const MIN_DAYS = 10;          // ใบจริงมีช่องวัน 15-16 ช่อง ตั้ง 10 กันแถวที่บังเอิญมี 1,2,3

const txt = (v) => {
  if (v == null) return "";
  if (typeof v === "object") v = v.richText ? v.richText.map((t) => t.text).join("") : (v.text || v.result || "");
  return String(v).replace(/\s+/g, " ").trim();
};
const isNum = (s) => /^\d{1,2}$/.test(s);

function readForm(ws) {
  const cell = (r, c) => txt(ws.getRow(r).getCell(c).value);
  const nCols = Math.min(Math.max(ws.columnCount || 0, 20), 60);
  const nRows = Math.min(ws.rowCount || 0, 200);

  // ---------- 1. แถวหัวช่องวันที่ ----------
  /* ⚠ ค่าซ้ำติดกัน = ช่องวันเดียวกันถูก merge ข้ามไป **ไม่ใช่จุดจบของแถว**
   *   (ใบ Panasonic zero point ชีตครึ่งหลัง คอลัมน์สุดท้ายเขียน 31 ซ้ำสองช่อง)
   * ระยะห่างระหว่างวัน (step) ต้องคงที่ และต้องเป็น 1 เท่านั้น เพราะฝั่ง export
   * คำนวณคอลัมน์เป็น day1col + (วัน - dayStart) ตรง ๆ — step 2 ต้องแจ้งว่ายังไม่รองรับ */
  let hr = 0, d1 = 0, dayStart = 0, dayEnd = 0, best = 0, bestStep = 1;
  for (let r = 1; r <= 20; r++) {
    let c = 1;
    while (c <= nCols) {
      if (!isNum(cell(r, c))) { c++; continue; }
      let prev = +cell(r, c), lastC = c, len = 1, cc = c + 1, step = 0;
      while (cc <= nCols) {
        const t = cell(r, cc);
        if (!isNum(t)) break;
        const v = +t;
        if (v === prev) { cc++; continue; }        // ช่องเดิม merge กินหลายคอลัมน์
        if (v !== prev + 1) break;
        const s = cc - lastC;
        if (!step) step = s; else if (s !== step) break;
        prev = v; lastC = cc; len++; cc++;
      }
      if (len > best) { best = len; hr = r; d1 = c; dayStart = +cell(r, c); dayEnd = prev; bestStep = step || 1; }
      c = cc > c ? cc : c + 1;
    }
  }
  if (best < MIN_DAYS) return { ok: false, why: "ไม่เจอแถวหัวช่องวันที่ (ไม่ใช่ใบเช็คแบบตารางวัน)" };
  if (bestStep !== 1) return { ok: false, why: `ช่องวันที่กว้าง ${bestStep} คอลัมน์ ยังไม่รองรับ` };

  // ---------- 2. ป้ายหัวตาราง -> คอลัมน์สเปก / วิธีแก้ / รูปประกอบ ----------
  const lab = (c) => [cell(hr, c), cell(hr - 1, c), cell(hr - 2, c)].filter(Boolean).join(" ");
  let specCol = 0, fixCol = 0, picCol = 0;
  for (let c = 1; c < d1; c++) {
    const L = lab(c);
    if (!L) continue;
    if (/หัวข้อ/.test(L)) continue;               // "หัวข้อในการตรวจสอบ" มีคำว่า "การตรวจสอบ" อยู่ในตัว
    if (!specCol && /มาตรฐาน|การตรวจสอบ/.test(L)) specCol = c;
    if (!fixCol && /การแก้|เมื่อผิดปกติ/.test(L)) fixCol = c;
    if (!picCol && /รูปภาพ/.test(L)) picCol = c;
  }

  // ---------- 3. คอลัมน์เลขข้อ ----------
  const scanTo = Math.min(nRows, hr + 70);
  const lim = specCol || d1;
  /* คอลัมน์เลขข้อ = คอลัมน์ที่ **เริ่มนับที่ 1** แล้วมีเลขอย่างน้อย 2 ตัว
   * (เดิมใช้ "มีเลข >= 3 ตัว" เฉย ๆ ใบที่มีแค่ 2 ข้อ เช่น burn-in Transtron เลยหลุดทั้งไฟล์
   *  ส่วนคอลัมน์ "Daily/Weekly" ไม่ใช่เลข จึงไม่ชนกันอยู่แล้ว) */
  let noCol = 0;
  for (let c = 1; c < lim; c++) {
    const seq = [];
    for (let r = hr + 1; r <= scanTo; r++) { const t = cell(r, c); if (isNum(t)) seq.push(+t); }
    /* ยอมให้เริ่มที่ 2 ได้ด้วย — ใบ cutting no.26 **ลืมพิมพ์เลข 1 ของข้อแรกในฟอร์มจริง**
     * (ตัวอ่านเดิมเลยได้ 4 ข้อมาแค่ 3) เดี๋ยวไปเติมเลข 1 ให้ตอนอ่านรายการข้างล่าง */
    if (seq.length >= 2 && seq[0] <= 2) { noCol = c; break; }
  }
  if (!noCol) return { ok: false, why: "ไม่เจอคอลัมน์เลขข้อ" };
  const itemCols = [];
  for (let c = noCol + 1; c < (specCol || d1); c++) if (c !== picCol) itemCols.push(c);
  if (!itemCols.length) return { ok: false, why: "ไม่เจอคอลัมน์ชื่อข้อ" };

  // ---------- 4. หัวใบ: ตัวตนของเครื่อง ----------
  const strip = (t, re) => t.replace(re, "").replace(/^[\s:.]+/, "").replace(/\s*Year\s*[:.].*$/i, "").trim();
  /* ฟอร์มตระกูล MACHINE (Data IO, Cutting) ไม่ได้เขียน "ป้าย : ค่า" ในช่องเดียว
   * แต่เป็น **หัวคอลัมน์** แล้วค่าอยู่ในช่องถัดลงมา — ต้องอ่านลงล่างให้ด้วย */
  const below = (r, c) => {
    for (let k = 1; k <= 3 && r + k < hr; k++) { const v = cell(r + k, c); if (v && v !== cell(r, c)) return v; }
    return "";
  };
  let reg = "", mach = "", checker = "", cust = "", noText = "", custRow = 0, custCol = 0;
  for (let r = 1; r < hr; r++) {
    for (let c = 1; c <= Math.min(nCols, 20); c++) {
      const t = cell(r, c);
      if (!t) continue;
      if (!reg && /Register\s*No/i.test(t)) reg = strip(t, /^.*Register\s*No\.?/i);
      if (!mach && /(Machine|Jig)\s*Name/i.test(t)) mach = strip(t, /^.*(Machine|Jig)\s*Name/i);
      if (!checker && /Che?cker\s*Name/i.test(t)) checker = strip(t, /^.*Che?cker\s*Name/i);
      if (!cust && /Customer\s*Name/i.test(t)) { cust = strip(t, /^.*Customer\s*Name/i); custRow = r; custCol = c; }
      if (!mach && /^Equipment\s*name/i.test(t)) mach = below(r, c);
      if (!noText && /^No\.?$/i.test(t)) noText = below(r, c);
    }
  }

  // ---------- 5. แถวลายเซ็น ----------
  let cbRow = 0, leaderRow = 0, supRow = 0;
  for (let r = hr + 1; r <= Math.min(nRows, hr + 60); r++) {
    let line = "";
    for (let c = 1; c < d1; c++) line += " " + cell(r, c);
    /* ใบ KOITO Air cooler (23 ต.ค. 2026): "Operator inspecter ( Daily )" / "Senier check ( Weekly )" / "Leader approved ( Monthly )"
     * เดิมไม่เข้าคำไหนเลย cbRow ไม่เจอ → แถวลายเซ็น + หมายเหตุท้ายใบหลุดมาเป็นข้อย่อย 3.2–3.5 ของข้อ 3
     * และ "Leader approved ( Monthly )" คือชั้นรายเดือน ไม่ใช่ชั้นรายสัปดาห์ — แถวที่มี "( Month" จึงไม่ใช่ leaderRow */
    if (!cbRow && /Technician\s*Inspect|Check\s*by|ผู้ตรวจ|Operator\s*inspect/i.test(line)) cbRow = r;
    if (!leaderRow && /Engineer\s*[Cc]hecker|Leader|หัวหน้า|Senier\s*check/i.test(line) && !/\(\s*Month/i.test(line)) leaderRow = r;
    // แถวลายเซ็นรายเดือน "Supervisor ( Monthy )" / "Approve By ( Monthly )" — ชื่อ Supervisor ที่ approve ลงแถวนี้ (28 ก.ย. 2026)
    // (fct/cutting/robot.json ที่มีอยู่แล้วเติม supRow ให้ด้วยสคริปต์ครั้งเดียว — ไม่ได้ extract ใหม่ทั้งก้อน)
    else if (!supRow && r !== cbRow && /Supervisor|Appe?o?ved?\s*by|Approve\s*by|\(\s*Month/i.test(line)) supRow = r;
  }
  const lastItemRow = (cbRow || hr + 30) - 1;

  /* ---------- 6. รายการเช็ค ----------
   * แถวที่เลขข้อซ้ำกับแถวบนมี 2 ความหมาย แยกด้วย **เส้นขอบของช่องวันที่**:
   *   แถวบนไม่มีเส้นล่าง = กล่องติ๊กเดียวกินสองแถว = สเปกยาวตัดบรรทัด -> ต่อข้อความ
   *   ต่างกล่องกัน = ข้อย่อยจริง ติ๊กแยกได้ -> เป็น subs
   * (ตรวจแล้ว: Alpha ข้อ 4 = t1b0/t0b1 · ICT FOCUS ข้อ 3.1/3.2 = t1b1 ทุกแถว) */
  const wrapped = (r) => {
    const above = ws.getRow(r - 1).getCell(d1).border || {};
    const here = ws.getRow(r).getCell(d1).border || {};
    return !above.bottom && !here.top;
  };
  const joinCols = (r) => {
    const seen = [];
    itemCols.forEach((c) => { const v = cell(r, c); if (v && v !== seen[seen.length - 1]) seen.push(v); });
    return seen.join(" ");
  };
  // เก็บแถวดิบก่อน เพื่อจะได้เติมเลขข้อแรกที่ฟอร์มลืมพิมพ์ให้ได้
  const raw = [];
  for (let r = hr + 1; r <= lastItemRow; r++) {
    const item = joinCols(r);
    const spec = specCol ? cell(r, specCol) : "";
    const method = fixCol ? cell(r, fixCol) : "";
    if (!item && !spec) continue;
    raw.push({ row: r, noRaw: cell(r, noCol), item, spec, method });
  }
  /* ⚠ ฟอร์มจริงบางใบ **ลืมพิมพ์เลข "1" ของข้อแรก** (ใบ cutting SAM-CT23V no.26)
   * เติมให้เฉพาะตอนที่แถวถัดไปเป็นข้อ 2 พอดี — ไม่ใช่เดา แต่อ่านจากลำดับในใบ */
  if (raw.length > 1 && !isNum(raw[0].noRaw) && raw[1].noRaw === "2") raw[0].noRaw = "1";

  const rows = [];
  let lastNo = "";
  for (const cur of raw) {
    const r = cur.row, noRaw = cur.noRaw, item = cur.item, spec = cur.spec, method = cur.method;
    const no = isNum(noRaw) ? noRaw : lastNo;
    if (!isNum(no)) continue;
    if (isNum(noRaw)) lastNo = noRaw;
    const prev = rows[rows.length - 1];
    if (prev && prev.no === +no && wrapped(r)) {           // บรรทัดต่อของข้อเดิม
      if (item && !prev.item.includes(item)) prev.item += " " + item;
      if (spec && !prev.spec.includes(spec)) prev.spec += " " + spec;
      if (method && !prev.method.includes(method)) prev.method += " " + method;
      continue;
    }
    rows.push({ row: r, no: +no, item, spec, method });
  }
  if (rows.length < 2) return { ok: false, why: "ไม่เจอรายการเช็คในตาราง" };

  // ข้อเดียวหลายแถวที่ไม่ได้ต่อบรรทัด = ข้อย่อยจริง
  const byNo = new Map();
  rows.forEach((x) => { if (!byNo.has(x.no)) byNo.set(x.no, []); byNo.get(x.no).push(x); });
  const items = [], itemRow = {}, subRows = {};
  [...byNo.keys()].sort((a, b) => a - b).forEach((no) => {
    const list = byNo.get(no);
    const first = list.find((x) => x.item) || list[0];
    const it = { no, item: first.item, spec: first.spec, method: first.method || "" };
    if (list.length > 1) {
      it.subs = list.map((x, i) => ({ no: `${no}.${i + 1}`, label: x.spec || x.item || `จุดที่ ${i + 1}` }));
      it.spec = list.map((x) => x.spec).filter(Boolean).join(" / ");
      list.forEach((x, i) => { subRows[`${no}.${i + 1}`] = x.row - 1; });
    }
    itemRow[String(no)] = list[0].row - 1;
    items.push(it);
  });

  /* กล่องลายเซ็นรายสัปดาห์ — เอาคอลัมน์ที่มีเส้นซ้ายบนแถวหัวหน้าเป็นจุดเริ่มกล่อง */
  let leaderCols = null;
  if (leaderRow) {
    leaderCols = [];
    for (let c = d1; c <= d1 + (dayEnd - dayStart); c++) {
      const b = ws.getRow(leaderRow).getCell(c).border || {};
      if (b.left) leaderCols.push(c - 1);
    }
    if (leaderCols.length < 2) leaderCols = null;
  }

  // แถวของแต่ละข้อแบบ "เลขแถว Excel" (เริ่ม 1) — ใช้จับคู่รูปที่ฝังในใบกับข้อ
  const itemRowsExcel = {};
  Object.entries(itemRow).forEach(([k, v]) => { itemRowsExcel[k] = v + 1; });
  Object.entries(subRows).forEach(([k, v]) => { itemRowsExcel[k] = v + 1; });

  return {
    ok: true, reg, mach, checker, cust, noText, items, dayStart, dayEnd, itemRowsExcel,
    map: {
      name: ws.name, hr: hr - 1, day1col: d1 - 1, dayStart, dayEnd,
      itemRow, subRows,
      cbRow: cbRow ? cbRow - 1 : null,
      leaderRow: leaderRow ? leaderRow - 1 : null,
      supRow: supRow ? supRow - 1 : null,
      leaderCols,
      yearCell: custRow ? { row: custRow - 1, col: custCol + 1 } : null,
    },
  };
}

module.exports = { readForm, txt, MIN_DAYS };
