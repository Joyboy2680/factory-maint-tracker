/* ============ อ่านโครงฟอร์มใบเช็ค Daily (.xls) แล้วทำเป็นแผนที่ ============
 * คู่กับ derivePmMap ใน pm_book.js — ฝั่งนี้เป็นใบเช็ครายวัน
 *
 * ไฟล์ใบเช็คเป็น .xls (BIFF) เปิด xml ตรง ๆ ไม่ได้เหมือนเล่ม PM จึงต้องให้ Excel อ่านให้ก่อน
 * (xls_detect_excel.ps1 → JSON เลขแบบ Excel เริ่ม 1) แล้วโมดูลนี้แปลงเป็นแผนที่ของ
 * templates/xls_map.json (เลขเริ่ม 0) + เทียบกับแผนที่เดิมว่ามีอะไรเลื่อนบ้าง
 *
 * โมดูลนี้ไม่ยุ่งกับไฟล์/Excel เลย รับแต่ข้อมูลที่อ่านมาแล้ว เพื่อให้ทดสอบง่าย
 * (server.js เป็นคนเรียก xls_detect_excel.ps1 เหมือนที่ /api/xlsform/analyze ทำอยู่)
 *
 * สิ่งที่ "ไฟล์ไม่ได้บอก" จึงต้องยกของเดิมมา — เหมือน mo/l ของฝั่ง PM:
 *   1. subRows  ใบไม่ได้พิมพ์เลขข้อย่อย (6.1, 6.2) เอาไว้ รู้ได้จากช่องว่างใต้ข้อแม่
 *              เทียบกับจำนวน subs ในรายการตรวจเช็คของเครื่องนั้น
 *   2. leaderCols ใบ AUTOMATION ก็ตีกล่องบนแถว Leader เหมือนใบ SIS แต่แผนที่ที่ทำมือ
 *              ตั้งใจไม่ใช้กล่องของใบ AUTOMATION (ไปเซ็นกลางสัปดาห์ปฏิทินแทน)
 *              ถ้าเปลี่ยนฟอร์มแล้วอยู่ ๆ ใส่ leaderCols ให้ ตำแหน่งลายเซ็นจะย้ายทั้งโรงงาน
 *              กติกาคือ "ของเดิมมี ค่อยอ่านใหม่ / ของเดิมไม่มี ก็ไม่ใส่" แล้วบอกไว้ในหมายเหตุ
 */

// ชีตเปล่า/ชีตต้นแบบที่ติดมากับไฟล์ ไม่ใช่ใบเช็ค
const SKIP_SHEET = /^(Sheet\d+|แผ่น\d+|0|XX)$/i;

const nz = (v) => (v == null ? null : v);

/* ---------- แปลงชีตที่ตรวจได้ 1 ชีต เป็นก้อนแผนที่ (เลขเริ่ม 0) ---------- */
function deriveOneSheet(d, opts) {
  const { prev, ownerCode, checklists, notes } = opts;
  const items = (d.items || []).filter((it) => +it.row > 0);
  const say = (t) => notes.push(`${d.name}: ${t}`);

  const one = {};
  if (+d.dayRow > 0) one.hr = d.dayRow - 1;
  one.day1col = d.day1col - 1;
  one.dayStart = +d.dayStart || 1;
  one.dayEnd = +d.dayEnd || 31;

  one.itemRow = {};
  items.forEach((it) => { one.itemRow[String(it.no)] = it.row - 1; });

  const cbRow = +d.cbRow > 0 ? d.cbRow - 1 : null;
  const leaderRow = +d.leaderRow > 0 ? d.leaderRow - 1 : null;
  // แถวลายเซ็นรายเดือน (Supervisor / Approve By ( Monthly )) — ชื่อ Supervisor ที่ approve ลงแถวนี้ (28 ก.ย. 2026)
  const supRow = +d.monthlyRow > 0 ? d.monthlyRow - 1 : null;

  /* ข้อย่อย: ใบไม่ได้พิมพ์เลข 6.1/6.2 ไว้ ดูจาก "ช่องว่างใต้ข้อแม่" เทียบกับจำนวน subs
   * ในรายการตรวจเช็คของเครื่องที่ใช้ชีตนี้ — ข้อย่อยข้อแรกอยู่แถวเดียวกับข้อแม่ */
  const rowsSorted = items.map((it) => it.row - 1).sort((a, b) => a - b);
  const subRows = {};
  const defList = checklists[ownerCode];
  if (!defList) {
    // ไม่รู้ว่าชีตนี้เป็นของเครื่องไหน (หรือเครื่องนั้นไม่มีรายการตรวจเช็คแล้ว เช่น CUTTING
    // ที่เปลี่ยนชื่อเป็น MILLING) — เดาข้อย่อยไม่ได้ ยกของเดิมมาทั้งก้อน
    if (prev && prev.subRows) { one.subRows = prev.subRows; say("ไม่รู้จักเครื่องของชีตนี้ — ใช้แถวข้อย่อยของเดิม"); }
  }
  for (const def of defList || []) {
    if (!def.subs || !def.subs.length) continue;
    const r = one.itemRow[String(def.no)];
    if (r == null) continue;
    const after = rowsSorted.find((x) => x > r);
    const limit = after != null ? after : (cbRow != null ? cbRow : r + def.subs.length);
    const room = Math.max(0, limit - r);
    const n = def.subs.length;
    /* ช่องว่างใต้ข้อแม่มักกว้างกว่าจำนวนข้อย่อย เพราะบางใบให้ข้อย่อยละ 2 แถว
     * (ใบ Dust Removal / UV Cure = Sensor 2 จุด กินจุดละ 2 แถว) จึงหารช่องว่างให้เท่า ๆ กัน
     * ไม่ใช่ไล่ทีละแถวจากบนลงมา ไม่งั้นข้อย่อยข้อหลังจะไปอยู่ผิดแถว */
    const stride = room >= n && n > 0 ? Math.floor(room / n) : 1;
    let placed = 0;
    for (let k = 0; k < n; k++) {
      const row = r + k * stride;
      if (row >= limit) break;
      subRows[String(def.subs[k].no)] = row;
      placed++;
    }
    if (placed < n) say(`ข้อ ${def.no} มีข้อย่อย ${n} ข้อ แต่ในใบเหลือที่แค่ ${room} แถว`);
  }
  if (Object.keys(subRows).length) one.subRows = subRows;

  if (cbRow != null) one.cbRow = cbRow;
  one.sheetIndex = +d.sheetIndex || 0;
  one.name = String(d.name || "");
  if (leaderRow != null) one.leaderRow = leaderRow;
  if (supRow != null && supRow !== cbRow && supRow !== leaderRow) one.supRow = supRow;

  /* กล่องสัปดาห์บนแถว Leader — ดูหัวไฟล์ว่าทำไมต้องยกของเดิม */
  const boxes = (d.leaderCols || []).map((c) => parseInt(c, 10)).filter((c) => c > 0).map((c) => c - 1);
  const nDays = one.dayEnd - one.dayStart + 1;
  const boxOK = boxes.length > 1 && boxes.length < nDays;
  if (prev && Array.isArray(prev.leaderCols) && prev.leaderCols.length) {
    one.leaderCols = boxOK ? boxes : prev.leaderCols.slice();
    if (!boxOK) say("อ่านกล่องสัปดาห์จากใบใหม่ไม่ได้ — ใช้ของเดิมไปก่อน");
  } else if (!prev && boxOK) {
    one.leaderCols = boxes;               // ฟอร์มใหม่ล้วน ๆ ไม่มีของเดิมให้ยึด
  } else if (prev && boxOK) {
    say(`ใบนี้ตีกล่องสัปดาห์ไว้ ${boxes.length} กล่อง แต่ของเดิมเซ็นแบบกลางสัปดาห์ปฏิทิน — คงไว้แบบเดิม`);
  }
  return one;
}

/* ---------- แปลงทั้งไฟล์ ----------
 * det        = ผลจาก xls_detect_excel.ps1 (array ของชีต)
 * prevSheets = ชีตในแผนที่เดิมของฟอร์มนี้ (null ถ้าเป็นฟอร์มใหม่)
 * ownerOf    = (ชื่อชีต) -> รหัสเครื่องที่ใช้ชีตนั้น (ไว้หาข้อย่อย)
 * คืน { sheets, notes, extraSheets, missing }
 *   - ฟอร์มเดิม: เอาเฉพาะชีตที่แผนที่เดิมมี (ไฟล์จริงมีชีตแถมมาด้วย เช่น "1 (2)"/"Sheet1"
 *     ถ้าเผลอใส่เข้าไป เครื่องที่ routing.sheets = null จะเขียนซ้ำสองชีต)
 *   - ฟอร์มใหม่: เอาทุกชีตที่อ่านได้ */
function deriveXlsSheets(det, { prevSheets, ownerOf, checklists }) {
  const notes = [];
  const byName = new Map();
  (det || []).forEach((d) => { if (d && d.name != null && !byName.has(String(d.name))) byName.set(String(d.name), d); });

  const usable = (d) => +d.dayRow > 0 && (d.items || []).length > 0;
  const wanted = prevSheets && prevSheets.length ? prevSheets.map((s) => s.name) : null;

  const sheets = [];
  const missing = [];
  if (wanted) {
    for (const s of prevSheets) {
      const d = byName.get(String(s.name));
      if (!d) { missing.push(s.name); continue; }
      if (!usable(d)) { missing.push(s.name); notes.push(`${s.name}: อ่านโครงในใบไม่ได้ (ไม่เจอแถววันที่/เลขข้อ)`); continue; }
      sheets.push(deriveOneSheet(d, { prev: s, ownerCode: ownerOf(s.name), checklists, notes }));
    }
  } else {
    for (const d of byName.values()) {
      if (SKIP_SHEET.test(String(d.name)) || !usable(d)) continue;
      sheets.push(deriveOneSheet(d, { prev: null, ownerCode: ownerOf(d.name), checklists, notes }));
    }
  }

  const used = new Set(sheets.map((s) => s.name));
  const extraSheets = [...byName.values()]
    .filter((d) => !used.has(String(d.name)) && usable(d) && !SKIP_SHEET.test(String(d.name)))
    .map((d) => ({ name: String(d.name), sheetIndex: d.sheetIndex, dayStart: d.dayStart, dayEnd: d.dayEnd, items: (d.items || []).length }));

  return { sheets, notes, extraSheets, missing };
}

/* ---------- เทียบแผนที่ใหม่กับของเดิม ----------
 * คืน 1 แถวต่อ 1 ชีต: บอกว่าอะไรเลื่อน ข้อไหนเพิ่ม/หาย และข้อไหนที่ใบมีแต่ระบบยังไม่มี
 * เลขแถวที่ส่งออกเป็นเลขแบบ Excel (เริ่ม 1) เพราะคนอ่านเทียบกับไฟล์จริง */
function diffXlsSheets(next, prevSheets, { checklists, ownerOf, labelOf }) {
  const x = (n) => (n == null ? "-" : n + 1);
  const prevByName = new Map((prevSheets || []).map((s) => [String(s.name), s]));
  const rows = [];

  for (const s of next.sheets) {
    const p = prevByName.get(String(s.name));
    const code = ownerOf(s.name);
    const notes = [];
    if (!p) notes.push("ชีตใหม่ (แผนที่เดิมไม่มี)");
    else {
      if (p.sheetIndex !== s.sheetIndex) notes.push(`ลำดับชีต ${p.sheetIndex + 1} → ${s.sheetIndex + 1}`);
      if (p.day1col !== s.day1col) notes.push(`คอลัมน์วันที่ 1 ย้าย ${x(p.day1col)} → ${x(s.day1col)}`);
      if (p.dayStart !== s.dayStart || p.dayEnd !== s.dayEnd)
        notes.push(`ช่วงวันที่ ${p.dayStart}-${p.dayEnd} → ${s.dayStart}-${s.dayEnd}`);
      if (nz(p.cbRow) !== nz(s.cbRow)) notes.push(`แถวผู้ตรวจ (Check by) ${x(p.cbRow)} → ${x(s.cbRow)}`);
      if (nz(p.supRow) !== nz(s.supRow)) notes.push(`แถว Supervisor (Monthly) ${x(p.supRow)} → ${x(s.supRow)}`);
      if (nz(p.leaderRow) !== nz(s.leaderRow)) notes.push(`แถวหัวหน้า (Weekly) ${x(p.leaderRow)} → ${x(s.leaderRow)}`);
      const pi = p.itemRow || {}, ni = s.itemRow || {};
      Object.keys(ni).forEach((no) => {
        if (pi[no] == null) notes.push(`ข้อใหม่ ${no} ที่แถว ${x(ni[no])}`);
        else if (pi[no] !== ni[no]) notes.push(`ข้อ ${no} แถว ${x(pi[no])} → ${x(ni[no])}`);
      });
      Object.keys(pi).forEach((no) => { if (ni[no] == null) notes.push(`ใบใหม่ไม่มีข้อ ${no} (เดิมแถว ${x(pi[no])})`); });
      const ps = p.subRows, ns = s.subRows || {};
      const pMap = ps && !Array.isArray(ps) ? ps : null;
      if (pMap) {
        Object.keys(ns).forEach((no) => { if (pMap[no] != null && pMap[no] !== ns[no]) notes.push(`ข้อย่อย ${no} แถว ${x(pMap[no])} → ${x(ns[no])}`); });
        const lostSub = Object.keys(pMap).filter((no) => ns[no] == null);
        if (lostSub.length) notes.push(`ใบใหม่ไม่มีข้อย่อย ${lostSub.join(", ")}`);
      } else if (Array.isArray(ps)) {
        const nsRows = Object.keys(ns).map((k) => ns[k]);
        if (ps.length !== nsRows.length || ps.some((v, i) => v !== nsRows[i])) notes.push("แถวข้อย่อยเปลี่ยน");
      } else if (Object.keys(ns).length) notes.push(`ใบนี้มีข้อย่อย ${Object.keys(ns).length} ข้อ (แผนที่เดิมไม่มี)`);
      const pc = (p.leaderCols || []).join(","), nc = (s.leaderCols || []).join(",");
      if (pc !== nc) notes.push(`กล่องสัปดาห์ ${pc || "ไม่มี"} → ${nc || "ไม่มี"}`);
    }

    // ข้อที่ใบมีช่องให้ แต่รายการตรวจเช็คของเครื่องยังไม่มี
    const have = new Set(((checklists || {})[code] || []).map((it) => String(it.no)));
    const newItems = Object.keys(s.itemRow || {})
      .filter((no) => !have.has(String(no)))
      .map((no) => ({ no, label: (labelOf && labelOf(s.name, no)) || "" }));

    rows.push({ sheet: s.name, code: code || "", changed: notes.length > 0, notes, newItems });
  }

  for (const name of next.missing || []) rows.push({ sheet: name, code: ownerOf(name) || "", changed: true, missing: true, notes: ["ไม่พบชีตนี้ในไฟล์ใหม่"], newItems: [] });
  return rows;
}

/* ---------- เดาว่าไฟล์ที่อัปโหลดมาคือฟอร์มไหน ----------
 * ชื่อชีตอย่างเดียวไม่พอ! ใบ AUTOMATION แทบทุกใบตั้งชื่อชีตว่า "1"/"2" เหมือนกันหมด
 * ตัวชี้ขาดจึงเป็น "ชื่อรายการในใบ" เทียบกับรายการตรวจเช็คของเครื่องที่ใช้ฟอร์มนั้น
 * ถ้าคะแนนที่ 1 กับที่ 2 ใกล้กันเกินไป ถือว่าเดาไม่ได้ (ambiguous) ให้คนเลือกฟอร์มเอง */
const normLabel = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function matchTpl(det, cfg, { fileName, only, checklists } = {}) {
  const detByName = new Map((det || []).map((d) => [String(d.name), d]));
  const stem = String(fileName || "").replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const scored = [];
  for (const tpl of Object.keys(cfg || {})) {
    if (tpl === "_routing") continue;
    if (only && !only.includes(tpl)) continue;
    const sheets = (cfg[tpl].sheets || []).map((s) => String(s.name));
    if (!sheets.length) continue;
    const sheetHit = sheets.filter((n) => detByName.has(n)).length;
    if (!sheetHit) continue;
    const sheetScore = sheetHit / sheets.length;

    // ชื่อรายการในใบ ตรงกับรายการตรวจเช็คของเครื่องนั้นกี่ข้อ
    const owners = sheetOwners(cfg, tpl);
    let hit = 0, tot = 0;
    for (const n of sheets) {
      const d = detByName.get(n);
      if (!d) continue;
      const list = ((checklists || {})[owners[n]] || []).map((it) => normLabel(it.item || it.name));
      if (!list.length) continue;
      for (const it of d.items || []) {
        const L = normLabel(it.label);
        if (!L) continue;
        tot++;
        if (list.some((w) => w && (w === L || w.includes(L) || L.includes(w)))) hit++;
      }
    }
    const labelScore = tot ? hit / tot : 0;
    let score = sheetScore + 2 * labelScore;
    const fstem = String(cfg[tpl].file || "").replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (stem && (stem === tpl || stem === fstem || stem.includes(tpl) || tpl.includes(stem))) score += 0.5;
    scored.push({ tpl, score, sheetScore, labelScore, sheetHit, of: sheets.length });
  }
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0], second = scored[1];
  if (!best || best.sheetScore < 0.6 || best.score < 1) return null;
  if (second && best.score - second.score < 0.2)
    return { ambiguous: true, candidates: scored.slice(0, 4).map((s) => s.tpl) };
  return best;
}

/* ---------- ชีตไหนเป็นของเครื่องไหน ----------
 * ดูจาก _routing: routing.sheets ระบุชื่อชีตไว้ / sheetMachine ของรหัสรวมเล่ม /
 * ถ้า sheets = null แปลว่าเครื่องนั้นใช้ทุกชีตของฟอร์ม
 * รหัสรวมเล่ม (EOL, SISSCREWALL) ไม่ใช่เครื่องจริง จึงเอาไว้ท้ายสุด ให้เครื่องจริงชนะก่อน */
function sheetOwners(cfg, tpl) {
  const out = {};
  const routing = (cfg && cfg._routing) || {};
  const all = ((cfg[tpl] || {}).sheets || []).map((s) => String(s.name));
  const put = (name, code) => { if (name != null && out[name] == null) out[String(name)] = code; };
  for (const [code, r] of Object.entries(routing)) {
    if (!r || r.tpl !== tpl || r.sheetMachine) continue;
    (r.sheets && r.sheets.length ? r.sheets : all).forEach((n) => put(n, code));
  }
  for (const [, r] of Object.entries(routing)) {
    if (!r || r.tpl !== tpl || !r.sheetMachine) continue;
    Object.entries(r.sheetMachine).forEach(([n, code]) => put(n, code));
  }
  return out;
}

module.exports = { deriveXlsSheets, diffXlsSheets, matchTpl, sheetOwners, SKIP_SHEET };
