// ตัวอ่าน log เครื่อง Automation 2 / EOL / COMMU ที่รันใน worker thread (14 ต.ค. 2026)
// ย้ายมาจาก V7 (v7/processors/machine_log_processor.py — ตัวต้นฉบับก่อนแก้ 14 ต.ค.) ให้เว็บอ่านเองแบบ Automation 1
//   หน้างาน: "อ่านแบบเดียวกับ A1 แล้วเอา Traceability ออก จะได้ไม่ต้องไปยุ่งกับ V7 … V7 มันโปรแกรมไว้สำหรับแยกประเภทของ NG"
// งาน fs ล้วน (list/อ่านไฟล์ข้ามเครือข่าย) — ไม่แตะ DB · thread หลัก (machine_logs.js) เป็นคนเขียน
// รับ {id, src, base, known} -> ต่อโฟลเดอร์: {part:{k, rows}} ทีละ PART แถว แล้ว {folder, sig, n} · ปิดท้าย {done:true}
//   ⚠ ส่งเป็นก้อนเล็ก — ก้อนประวัติ A2/EOL มีหลายแสนแถว ส่งทีเดียว thread หลักต้องถอดข้อความรวดเดียว = เว็บค้าง 2.5 วิ (วัดจริง)
//   known = { "<folder>": {sig, settled} } จาก DB — โฟลเดอร์ที่ดูดแล้วและเก่าเกิน SETTLED_DAYS ข้ามโดยไม่ list
// ⚠ ตัวเลขต้องออกมาเท่ากับของ V7 เดิม (หน้า OEE/Line Stop ใช้ต่อ) — กติกา _summarize / median / ตัดซ้ำ LOAD_CARRIER ยกมาเป๊ะ
const { parentPort } = require("worker_threads");
const fs = require("fs");
const path = require("path");

const GAP_KEEP_SEC = 60;
const SETTLED_DAYS = 3;
const PART = 5000;
/* ชื่อโฟลเดอร์ log -> สถานี (ResultLog + PermissionLog = เครื่องเดียวกัน LOAD_CARRIER) — ลำดับเดียวกับ V7 */
const A2_LOGS = [
  ["PermissionLog", "LOAD_CARRIER"], ["ResultLog", "LOAD_CARRIER"], ["Clean_log", "DUST_REMOVAL"],
  ["PRESS_FIT_log", "PRESS_FIT"], ["HEAT_STAKING_log", "HEAT_STAKING"], ["CLOSE_HOUSING_log", "CLOSE_HOUSING"],
  ["DISPENSING_log", "DISPENSING"], ["UV_log", "UV"], ["AOI_log", "AOI"], ["LeakageLog", "LEAKAGE_TEST"], ["SepartLog", "SEPARATE"],
];
const RE_DAYDIR = /^(\d{1,2})-(\d{1,2})-(\d{4})/;
const RE_EOL = /^(\d{14})_(\d+)\.xml$/i;
const RE_COMMU = /^([^-]*)-Slot(\d+)-(\d{8})-(\d{6})-([A-Z]+)\.csv$/i;
const pad = (n) => String(n).padStart(2, "0");

/* '08-21-2026' หรือ '08-21-2026 🌻' -> '2026-08-21' */
function dayOfDir(name) {
  const m = RE_DAYDIR.exec(String(name).trim());
  if (!m) return "";
  const mo = +m[1], dd = +m[2];
  if (mo < 1 || mo > 12 || dd < 1 || dd > 31) return "";
  return `${m[3]}-${pad(mo)}-${pad(dd)}`;
}
const settled = (day) => (Date.now() - Date.parse(day + "T00:00:00")) / 864e5 > SETTLED_DAYS + 1;

/* เวลาเป็น "ตัวเลขนาที/วินาทีแบบไม่มีเขตเวลา" (Date.UTC) — คำนวณช่วงห่างได้ตรง ไม่โดนเขตเวลาของเครื่อง
 * รูปแบบเดียวกับ _parse_ts ของ V7: '26-08-21 01-05-42' · '26-08-21 010542' · '2026-08-21 01-05-42' · '2026-08-21 01:05:42' · '20260821010542'
 * ปีนอก 2020–2100 = ทิ้ง */
function parseTs(s) {
  s = String(s == null ? "" : s).trim();
  let m = /^(\d{2}|\d{4})-(\d{2})-(\d{2}) (\d{2})[-:]?(\d{2})[-:]?(\d{2})$/.exec(s) || /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(s);
  if (!m) return null;
  let y = +m[1]; if (m[1].length === 2) y += 2000;
  const mo = +m[2], d = +m[3], h = +m[4], mi = +m[5], se = +m[6];
  if (y < 2020 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return null;
  const t = Date.UTC(y, mo - 1, d, h, mi, se);
  const c = new Date(t);
  if (c.getUTCDate() !== d) return null;                  // 31 ก.พ. ฯลฯ
  return t;
}
const fmtDay = (t) => new Date(t).toISOString().slice(0, 10);
const fmtTs = (t) => new Date(t).toISOString().slice(0, 19).replace("T", " ");
const fmtHms = (t) => new Date(t).toISOString().slice(11, 19);
/* statistics.median ของ Python — จำนวนคู่ = เฉลี่ยสองตัวกลาง */
function median(a) {
  const s = a.slice().sort((x, y) => x - y), n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
const r1 = (x) => Math.round(x * 10) / 10;

/* events = [[t, isNg, serial, tool, detail]] ของสถานีหนึ่ง -> แถว hourly / gap / defect (กติกาเดียวกับ _summarize ของ V7)
 * วันมาจากเวลาจริงของแต่ละชิ้น ไม่ใช่ชื่อโฟลเดอร์ (โฟลเดอร์แรกเป็นก้อนประวัติหลายเดือน) · ช่วงห่างข้ามเที่ยงคืนไม่นับ */
function summarize(events, station, machine, out) {
  if (!events.length) return;
  events.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < events.length; i++) {
    const t0 = events[i - 1][0], t1 = events[i][0];
    if (fmtDay(t0) !== fmtDay(t1)) continue;
    const gap = (t1 - t0) / 1000;
    if (gap >= GAP_KEEP_SEC) out.gap.push([station, machine, fmtTs(t0), fmtTs(t1), Math.round(gap), fmtDay(t0)]);
  }
  const byDh = new Map();
  for (const e of events) {
    const k = fmtDay(e[0]) + "|" + new Date(e[0]).getUTCHours();
    if (!byDh.has(k)) byDh.set(k, []);
    byDh.get(k).push(e);
  }
  for (const [k, evs] of byDh) {
    const [day, hr] = k.split("|");
    const gaps = [];
    for (let i = 1; i < evs.length; i++) { const g = (evs[i][0] - evs[i - 1][0]) / 1000; if (g > 0 && g < 300) gaps.push(g); }
    out.hourly.push([day, +hr, station, machine, evs.length, evs.filter((e) => e[1]).length,
      gaps.length ? r1(median(gaps)) : 0, fmtHms(evs[0][0]), fmtHms(evs[evs.length - 1][0])]);
  }
  for (const e of events) if (e[1]) out.defect.push([station, machine, fmtTs(e[0]), e[2] || "", e[3] || "", e[4] || "", fmtDay(e[0])]);
}

/* CSV ที่มีเครื่องหมายคำพูด (แบบ csv.reader ของ Python) */
function parseCsv(t) {
  const rows = []; let r = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { r.push(f); f = ""; }
    else if (c === "\n") { r.push(f.replace(/\r$/, "")); rows.push(r); r = []; f = ""; }
    else f += c;
  }
  if (f || r.length) { r.push(f.replace(/\r$/, "")); rows.push(r); }
  return rows;
}
const ls = (p) => fs.readdirSync(p, { withFileTypes: true });

/* ---------- Automation 2: <วัน>/<STATION>_log/<YY-MM-DD>.csv ---------- */
function scanA2Folder(dir) {
  const by = new Map();
  for (const [logdir, station] of A2_LOGS) {
    const p = path.join(dir, logdir);
    let names;
    try { names = ls(p).filter((d) => d.isFile() && /\.csv$/i.test(d.name)).map((d) => d.name).sort(); } catch { continue; }
    if (!by.has(station)) by.set(station, []);
    const events = by.get(station);
    for (const fn of names) {
      let rows;
      try { rows = parseCsv(fs.readFileSync(path.join(p, fn), "utf8").replace(/^﻿/, "")); } catch { continue; }
      const head = rows.shift();
      if (!head || !head.length || (head.length === 1 && head[0] === "")) continue;   // บรรทัดแรกว่าง = V7 ข้ามทั้งไฟล์ (csv.reader ได้ [])
      let cols;
      const t0 = parseTs(head[0]);
      if (t0) {   // log กราฟแรง (ไม่มีหัวตาราง) — บรรทัดแรกเป็น record เลย ที่เหลือเป็นเส้นกราฟ (ข้ามเพราะช่องแรกไม่ใช่เวลา)
        cols = ["date", "sn"];
        events.push([t0, false, String(head[1] || "").trim(), "", ""]);
      } else cols = head.map((c) => String(c).trim().toLowerCase());
      const idx = (...n) => { for (const x of n) { const i = cols.indexOf(x); if (i >= 0) return i; } return -1; };
      const iSn = idx("pcb serial number", "sn", "serial"), iRes = idx("result"), iTool = idx("toolid", "tool id", "fixture code"), iMes = idx("mes");
      for (const row of rows) {
        if (!row.length) continue;
        const t = parseTs(row[0]);
        if (!t) continue;
        const res = iRes >= 0 && iRes < row.length ? String(row[iRes]).trim() : "";
        const mes = iMes >= 0 && iMes < row.length ? String(row[iMes]).trim().toLowerCase() : "";
        // result 1 = ผ่าน 0 = เสีย · บาง log ไม่มี result ใช้ Mes แทน
        const ng = res !== "" ? res === "0" : mes.includes("fail");
        events.push([t, ng, iSn >= 0 && iSn < row.length ? String(row[iSn]).trim() : "",
          iTool >= 0 && iTool < row.length ? String(row[iTool]).trim() : "", mes.slice(0, 40)]);
      }
    }
  }
  const out = { hourly: [], gap: [], defect: [] };
  let n = 0;
  for (const [station, evs0] of by) {
    let evs = evs0;
    if (station === "LOAD_CARRIER") {
      // Permission + Result บันทึกชิ้นเดียวกันห่าง ~1 วิ — เก็บครั้งแรกของ serial ในวันนั้น (serial ว่าง = เก็บทั้งหมด)
      evs.sort((a, b) => a[0] - b[0]);
      const seen = new Set();
      evs = evs.filter((e) => { const sn = (e[2] || "").trim(); if (!sn) return true; const k = sn + "|" + fmtDay(e[0]); if (seen.has(k)) return false; seen.add(k); return true; });
    }
    summarize(evs, station, "", out);
    n += evs.length;
  }
  return { ...out, n };
}
/* ลายเซ็น A2: log เขียนต่อท้ายไฟล์เดิม mtime ของโฟลเดอร์ไม่ขยับ -> รวม size ของไฟล์ (ไม่เกิน 50 ไฟล์ต่อโฟลเดอร์ย่อย เหมือน V7) */
function sigA2(dir) {
  const names = ls(dir).map((d) => d.name).sort();
  let total = 0, newest = 0;
  for (const nm of names) {
    const sub = path.join(dir, nm);
    try {
      const st = fs.statSync(sub);
      if (st.isDirectory()) {
        for (const f of fs.readdirSync(sub).sort().slice(0, 50)) {
          try { const s2 = fs.statSync(path.join(sub, f)); total += s2.size; newest = Math.max(newest, s2.mtimeMs); } catch {}
        }
      } else { total += st.size; newest = Math.max(newest, st.mtimeMs); }
    } catch {}
  }
  return `${names.length}|${total}|${Math.round(newest / 1000)}`;
}

/* ---------- EOL: EOL0x/<วัน>/[<YYYYMMDD>/OK|NOK/]<YYYYMMDDHHMMSS>_<serial>.xml ----------
 * 26 ก.ย. 2026 เครื่องย้ายไฟล์ลงโฟลเดอร์ย่อย OK/NOK — อ่านทุกชั้น · อยู่ใน NOK = ชิ้นเสีย */
function walk(dir, fn) {
  for (const d of ls(dir)) {
    if (d.isDirectory()) walk(path.join(dir, d.name), fn);
    else fn(dir, d.name);
  }
}
function scanEolFolder(dir, machine) {
  const evs = [];
  walk(dir, (dp, fn) => {
    const m = RE_EOL.exec(fn);
    if (!m) return;
    const t = parseTs(m[1]);
    if (t) evs.push([t, path.basename(dp).toUpperCase() === "NOK", m[2], "", ""]);
  });
  const out = { hourly: [], gap: [], defect: [] };
  summarize(evs, "EOL", machine, out);
  return { ...out, n: evs.length };
}
/* ---------- COMMU: Commu/<วัน>/<YYYYMMDD>/<serial>-Slot<N>-<date>-<time>-<OK|NOK>.csv · แยก slot เป็นคนละเครื่อง ---------- */
function scanCommuFolder(dir) {
  const by = new Map();
  let n = 0;
  walk(dir, (dp, fn) => {
    const m = RE_COMMU.exec(fn);
    if (!m) return;
    const t = parseTs(m[3] + m[4]);
    if (!t) return;
    const slot = "Slot" + m[2];
    if (!by.has(slot)) by.set(slot, []);
    by.get(slot).push([t, m[5].toUpperCase() !== "OK", m[1], "", m[5].toUpperCase()]);
    n++;
  });
  const out = { hourly: [], gap: [], defect: [] };
  for (const [slot, evs] of by) summarize(evs, "COMMU", slot, out);
  return { ...out, n };
}
/* ลายเซ็นโฟลเดอร์หลายชั้น (EOL/COMMU): จำนวนไฟล์ทุกชั้น + mtime ล่าสุดของโฟลเดอร์ (ไฟล์ใหม่ทำให้ mtime ของโฟลเดอร์ที่มันอยู่ขยับ)
 * ไม่ stat ทีละไฟล์ — ก้อนประวัติมีเป็นแสนไฟล์ */
function sigTree(dir) {
  let n = 0, newest = 0;
  const go = (d) => {
    try { newest = Math.max(newest, fs.statSync(d).mtimeMs); } catch {}
    for (const e of ls(d)) { if (e.isDirectory()) go(path.join(d, e.name)); else n++; }
  };
  go(dir);
  return `t|${n}|${Math.round(newest / 1000)}`;
}

/* ---------- งานหนึ่งแหล่ง: list โฟลเดอร์วัน -> ข้ามที่ดูดแล้ว -> ดูดทีละโฟลเดอร์ ส่งผลกลับทีละก้อน ---------- */
function folders(base, src) {
  // EOL มีชั้นเครื่องก่อน (EOL03/EOL04) · A2/COMMU เป็นโฟลเดอร์วันตรง ๆ
  if (src === "EOL") {
    const out = [];
    for (const mc of ls(base).filter((d) => d.isDirectory() && /^EOL/i.test(d.name)).map((d) => d.name).sort()) {
      for (const d of ls(path.join(base, mc)).filter((x) => x.isDirectory()).map((x) => x.name).sort()) {
        const day = dayOfDir(d);
        if (day) out.push({ key: mc + "/" + d, dir: path.join(base, mc, d), day, machine: mc });
      }
    }
    return out;
  }
  return ls(base).filter((d) => d.isDirectory()).map((d) => d.name).sort()
    .map((d) => ({ key: d, dir: path.join(base, d), day: dayOfDir(d) })).filter((x) => x.day);
}
parentPort.on("message", ({ id, src, base, known }) => {
  try {
    // เข้าโฟลเดอร์ไม่ได้ (เน็ตหลุด) = ล้มทั้งงาน ห้ามได้ "0 ชิ้น" ไปบันทึกว่าดูดแล้ว
    if (!fs.existsSync(base)) throw new Error("เข้าโฟลเดอร์ไม่ได้: " + base);
    for (const f of folders(base, src)) {
      const k = known[f.key];
      if (k && settled(f.day)) continue;
      let sig;
      try { sig = src === "A2" ? sigA2(f.dir) : sigTree(f.dir); } catch { continue; }
      if (k && k.sig === sig) continue;
      let rows;
      try { rows = src === "A2" ? scanA2Folder(f.dir) : src === "EOL" ? scanEolFolder(f.dir, f.machine) : scanCommuFolder(f.dir); }
      catch (e) { parentPort.postMessage({ id, warn: `อ่าน ${src} ${f.key} ไม่ได้: ${e.message}` }); continue; }
      for (const k of ["hourly", "gap", "defect"]) {
        for (let i = 0; i < rows[k].length; i += PART) parentPort.postMessage({ id, part: { k, rows: rows[k].slice(i, i + PART) } });
      }
      parentPort.postMessage({ id, folder: f.key, sig, n: rows.n });
    }
    parentPort.postMessage({ id, done: true });
  } catch (e) {
    parentPort.postMessage({ id, done: true, error: String((e && e.message) || e) });
  }
});
