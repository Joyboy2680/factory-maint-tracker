// ============ ถามข้อมูล (วงกลม Jarvis) — กล่องถาม-ตอบ ไม่ใช้ AI ไม่ใช้ Token (23 ต.ค. 2026) ============
// หน้างาน: "แบบถาม Serial นี้เป็นอะไร อาการอะไร · Yield เท่าไหร่ NG เท่าไหร่ · เมื่อวาน NG อะไรบ้าง Process ที่มีในโปรแกรม"
//          "อ่านตัวจริงได้ ทุกคนที่ล็อกอินถามได้ ทำเลยแต่ไม่ต้องส่งไฟล์ออก" · "มันจะไม่ทำให้ค้างใช่ไหม"
//          "แล้วถ้าเจอคำถามที่ไม่รู้จักจะเรียนรู้เองได้ไหม" → เรียนจากที่คนกดเลือก (ตาราง ask_phrase) + จดคำถามที่ไม่รู้จัก (ask_unknown)
//          "อันนี้ถามเกี่ยวกับ Daily Check ได้ไหม พวก DATA ที่ถามได้ให้แบ่งเป็น ZONE ZONE ไปนะ … ZONE SIS"
//          "แล้ว AUTOMATION เอารอบ Retest มาด้วยนะ" · "ถ้ามี USER อะไรเข้ามาให้ทักทายว่า HI (USER) WELCOME TO (ZONE)"
//
// ข้อมูลแยกตามพื้นที่ (ZONE_SOURCE):
//   AUTOMATION / AUTOMATION2 → traceability.db ของ V7   ·   SIS → sis_traceability.db ของ SIS_Traceability
//   ทุกพื้นที่ → ใบ Daily / PM ของเว็บเอง (ask_daily.js)   ·   พื้นที่อื่นถามผลทดสอบ = บอกว่าไม่มีข้อมูล
// ⚠ ฐานข้อมูลของโปรแกรมทดสอบ **อ่านอย่างเดียว ไม่เขียน ไม่แก้โค้ดโปรแกรมเหล่านั้น** (V7 เลิกอ่านไป 14 ต.ค. 2026 — หน้างานสั่งให้กลับมาอ่านเฉพาะตัวนี้)
// หน้าเว็บ: วงกลมแบบ Jarvis มุมขวาล่างของทุกหน้าที่ล็อกอิน (public/askbot.js) กดแล้วกล่องแชทเด้งขึ้น
// ⚠ ไม่ค้าง: ทุกคำค้นวิ่งใน worker (ask_v7_worker.js) ทีละงาน · เกิน JOB_MS ตัดทิ้งแล้วเปิด worker ใหม่ · คิวเต็ม = บอกให้ลองใหม่
//   คำค้นทุกตัววิ่งตาม index (วัดได้หลัก ms) · V7 Yield/NG อ่านจาก daily_summary ที่ V7 สรุปไว้ ไม่นับสดจากตาราง 15 ล้านแถว
// ⚠ ไม่มีปุ่มส่งออกไฟล์ — ตอบเป็นข้อความ/ตารางบนจอเท่านั้น
// ⚠ ตัวเลขต้องตรงกับโปรแกรมเจ้าของข้อมูล: ไม่บวกข้ามสถานี · V7 ออกของ = ผ่าน COMMU · Not process ไม่ใช่ของเสีย (v7/CLAUDE.md)
//   SIS = นิยามของ SIS_Traceability/core/repo.py (latest-wins ณ ตัดรอบ 07:00 · FPY · Retest)
// เรียกใช้จาก server.js: require("./ask_v7.js")(app, deps)   ดู docs/ask-v7.md
const fs = require("fs");
const path = require("path");

const SHIFT_H = 7;              // วันกะของ V7 / SIS ตัด 07:00 (test_date / summary_date / prod_date)
const WEEK_DAY = 3;             // สัปดาห์ = พุธ 07:00 → พุธ 06:59 (หน้างาน 27 ต.ค. 2026 · ตรงกับวันตัดรอบรายงานสัปดาห์ของ V7)
const MAX_DAYS = 7;             // ถามเป็นช่วงได้ไม่เกิน 7 วัน
const JOB_MS = 15000;           // งานเดียวเกินนี้ = ตัดทิ้ง
const IDLE_MS = 3 * 60e3;       // ไม่มีคนถาม 3 นาที = ปิด worker คืนแรม
const QUEUE_MAX = 12;
const CACHE_MS = 60e3;
const LEARN_VOTES = 2;          // คำใหม่ใช้จริงเมื่อมีคนเลือกความหมายเดียวกัน ≥ 2 คน (หรือแอดมินยืนยัน) — กันคนกดผิดครั้งเดียวแล้วจำผิดตลอด
const ST = { v7: ["ICT", "FCT", "EOL", "COMMU", "PROCESS"], sis: ["MCU", "FCT", "5G", "EOL"] };
const ZONE_SOURCE = { AUTOMATION: "v7", AUTOMATION2: "v7", SIS: "sis" };
const SRC_NAME = { v7: "V7", sis: "SIS Traceability" };
const INTENT_NAME = { yield: "Yield / จำนวนผ่าน-NG", ng: "อาการ NG", retest: "Retest อาการอะไร", serial: "ค้น Serial", help: "วิธีใช้",
  dmiss: "ขาดเช็ค Daily", dng: "ใบ Daily ที่มี NG", dappr: "ใบรออนุมัติ", pmmiss: "PM ค้าง", howto: "วิธีใช้งาน" };

/* ที่อยู่ฐานข้อมูล: V7 = TRACE_DB → v7/config/db_location.txt (ที่ V7 ใช้จริง) → v7/data/traceability.db
 *                  SIS = SIS_DB → SIS/SIS_Traceability/data/sis_traceability.db (data/ อยู่ข้าง exe — SIS CLAUDE.md) */
const isFile = (c) => { try { return !!c && fs.statSync(c).isFile(); } catch { return false; } };
/* โฟลเดอร์ข้าง ๆ (v7, SIS): เครื่องเดิม maint อยู่ใน maintenance-tracker\ (ขึ้น 2 ชั้น) · เครื่องใหม่ 23 พ.ย. 2026 อยู่ใต้ Program_Analysis\ ตรง ๆ (ขึ้น 1 ชั้น) */
const sibling = (name) => [path.join(__dirname, "..", name), path.join(__dirname, "..", "..", name)].find((d) => fs.existsSync(d)) || path.join(__dirname, "..", name);
function dbPath() {
  const v7 = sibling("v7");
  const cands = [process.env.TRACE_DB];
  try { cands.push(fs.readFileSync(path.join(v7, "config", "db_location.txt"), "utf8").trim()); } catch {}
  cands.push(path.join(v7, "data", "traceability.db"));
  return cands.find(isFile) || null;
}
function sisPath() {
  return [process.env.SIS_DB, path.join(sibling("SIS"), "SIS_Traceability", "data", "sis_traceability.db")].find(isFile) || null;
}

/* ---------- worker: ทีละงาน · ตัดงานที่นานเกิน · ปิดเองตอนว่าง ---------- */
let worker = null, seq = 0, idleT = null, busy = false;
const pending = new Map();   // id → {resolve, reject, timer}
const queue = [];
function spawn() {
  const { Worker } = require("worker_threads");
  const w = new Worker(path.join(__dirname, "ask_v7_worker.js"), { workerData: { paths: { v7: dbPath(), sis: sisPath() } } });
  w.on("message", (m) => {
    const j = pending.get(m.id); if (!j) return;
    pending.delete(m.id); clearTimeout(j.timer);
    m.ok ? j.resolve(m.r) : j.reject(new Error(m.error));
    busy = false; pump();
  });
  w.on("error", (e) => { console.log("[ask-v7] worker error:", e.message); dropWorker(w, e.message); });
  w.on("exit", () => dropWorker(w, "ตัวค้นปิดไปกลางทาง ลองใหม่อีกครั้ง"));
  return w;
}
function dropWorker(w, why) {
  if (worker !== w) return;
  worker = null;
  for (const [id, j] of pending) { clearTimeout(j.timer); j.reject(new Error(why)); pending.delete(id); }
  busy = false; pump();
}
function pump() {
  if (busy) return;
  if (!queue.length) {
    clearTimeout(idleT);
    if (worker) idleT = setTimeout(() => {
      const w = worker; if (!w || busy) return;
      worker = null; w.postMessage({ close: true }); setTimeout(() => w.terminate().catch(() => {}), 500);
    }, IDLE_MS);
    return;
  }
  clearTimeout(idleT);
  const job = queue.shift();
  try { if (!worker) worker = spawn(); } catch (e) { job.reject(e); return pump(); }
  busy = true;
  const id = ++seq, w = worker;
  const timer = setTimeout(() => {
    // คำค้นวิ่งนานผิดปกติ — ตัดทิ้งทั้ง worker (server หลักไม่ได้รออยู่แล้ว) งานถัดไปได้ worker ใหม่
    pending.delete(id);
    job.reject(new Error("ค้นนานเกิน " + JOB_MS / 1000 + " วินาที ตัดทิ้งแล้ว ลองถามให้แคบลง"));
    console.log("[ask-v7] timeout:", job.fn, JSON.stringify(job.args));
    if (worker === w) worker = null;
    w.terminate().catch(() => {});
    busy = false; pump();
  }, JOB_MS);
  pending.set(id, { resolve: job.resolve, reject: job.reject, timer });
  w.postMessage({ id, fn: job.fn, args: job.args });
}
const cache = new Map();
function run(fn, ...args) {
  const key = fn + JSON.stringify(args), hit = cache.get(key);
  if (hit && Date.now() - hit.t < CACHE_MS) return Promise.resolve(hit.r);
  if (queue.length >= QUEUE_MAX) return Promise.reject(new Error("มีคนถามอยู่หลายคำถาม ลองใหม่อีกครู่"));
  return new Promise((resolve, reject) => {
    queue.push({ fn, args, reject, resolve: (r) => {
      cache.set(key, { t: Date.now(), r });
      if (cache.size > 200) cache.delete(cache.keys().next().value);
      resolve(r);
    } });
    pump();
  });
}

/* ---------- วันที่ ---------- */
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// วันกะ 07:00 (ผลทดสอบ V7/SIS) — ใบ Daily ใช้วันตามปฏิทิน (calDay ใน ask_daily.js ส่งเข้ามาแทน)
function shiftDay(back = 0) { const d = new Date(Date.now() - SHIFT_H * 3600e3); d.setDate(d.getDate() - back); return ymd(d); }
const showDate = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ""); return m ? `${m[3]}/${m[2]}/${m[1]}` : s; };
const TH_MON = [["ม.ค", "มกรา"], ["ก.พ", "กุมภา"], ["มี.ค", "มีนา"], ["เม.ย", "เมษา"], ["พ.ค", "พฤษภา"], ["มิ.ย", "มิถุนา"],
  ["ก.ค", "กรกฎา"], ["ส.ค", "สิงหา"], ["ก.ย", "กันยา"], ["ต.ค", "ตุลา"], ["พ.ย", "พฤศจิกา"], ["ธ.ค", "ธันวา"]];
function mkDate(y, m, d) {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const now = new Date();
  if (!y) { y = now.getFullYear(); if (new Date(y, m - 1, d) > now) y--; }   // ไม่บอกปี = ครั้งล่าสุดที่ผ่านมา
  else if (y > 2400) y -= 543;                                              // พ.ศ.
  else if (y < 100) y = y >= 50 ? 2500 + y - 543 : 2000 + y;                // 69 = พ.ศ. 2569 · 26 = ค.ศ. 2026
  return `${y}-${pad(m)}-${pad(d)}`;
}
const RE_DAYS = /เมื่อวานซืน|เมื่อวา[นร]|yesterday|วันนี้|today/gi;
function parseDate(t, dayFn = shiftDay) {
  if (/เมื่อวานซืน/.test(t)) return dayFn(2);
  if (/เมื่อวา[นร]|yesterday/i.test(t)) return dayFn(1);
  if (/วันนี้|today/i.test(t)) return dayFn(0);
  let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return mkDate(+m[1], +m[2], +m[3]);
  m = /(?<!\d)(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?(?!\d)/.exec(t);
  if (m) return mkDate(m[3] ? +m[3] : 0, +m[2], +m[1]);
  for (let i = 0; i < 12; i++) {
    const [ab, full] = TH_MON[i];
    m = new RegExp(`(?<!\\d)(\\d{1,2})\\s*(?:${ab.replace(".", "\\.?")}\\.?|${full}\\S*)\\s*(\\d{2,4})?`).exec(t);
    if (m) return mkDate(m[2] ? +m[2] : 0, i + 1, +m[1]);
  }
  return null;
}

/* ---------- ช่วงวัน (ถามเป็นสัปดาห์ — 27 ต.ค. 2026 หน้างาน "ถ้าถามเป็นอาทิตย์นี่ได้ไหม") ----------
 * "7 วัน" / "7 วันย้อนหลัง" = 7 วันกะถึงวันนี้ · "อาทิตย์นี้" = ตั้งแต่พุธล่าสุดถึงวันนี้ · "อาทิตย์ที่แล้ว" = พุธ → อังคาร ที่จบแล้ว
 * นับแบบรายงานสัปดาห์ของโปรแกรม (Serial ไม่ซ้ำทั้งช่วง) — ดู stDay / sisSummary ใน worker · ⚠ "วันอาทิตย์" = วัน ไม่ใช่สัปดาห์ */
const addDays = (s, n) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
const RE_WEEK = /(?<!วัน\s*)(?:อาทิตย์|สัปดาห์|สัปดาห|week\b|wk\b)\s*(นี้|ที่แล้ว|ก่อน|ที่ผ่านมา|ล่าสุด)?|(this|last|previous)\s+week/i;
const RE_NDAYS = /(?<!\d)(\d{1,2})\s*(?:วัน(?!ที่)|days?\b)(?:\s*(?:ย้อนหลัง|ที่ผ่านมา|ล่าสุด|หลังสุด))?/i;
function parseRange(t) {
  const today = shiftDay(0);
  const w = RE_WEEK.exec(t);
  if (w) {
    const start = addDays(today, -((new Date(today + "T00:00:00").getDay() - WEEK_DAY + 7) % 7));   // พุธล่าสุด (วันนี้เป็นพุธ = วันนี้)
    const prev = /ที่แล้ว|ก่อน|ที่ผ่านมา|ล่าสุด/.test(w[1] || "") || /last|previous/i.test(w[2] || "");
    return prev ? { date: addDays(start, -7), to: addDays(start, -1) } : { date: start, to: today };
  }
  const n = RE_NDAYS.exec(t);
  if (n && +n[1] >= 2) return { date: shiftDay(Math.min(+n[1], MAX_DAYS) - 1), to: today, cut: +n[1] > MAX_DAYS };
  return null;
}
// วันที่ในหัวข้อ: วันเดียว "วันที่ 22/10/2026" · ช่วง "21/10/2026 – 27/10/2026 (7 วัน)"
const isRange = (date, to) => !!to && to !== date;
const when = (date, to) => (isRange(date, to)
  ? `${showDate(date)} – ${showDate(to)} (${Math.round((new Date(to) - new Date(date)) / 864e5) + 1} วัน)` : `วันที่ ${showDate(date)}`);
const whenShort = (date, to) => (isRange(date, to) ? `${showDate(date).slice(0, 5)}–${showDate(to).slice(0, 5)}` : showDate(date));
const RANGE_NOTE = "ช่วงหลายวัน = นับ Serial ไม่ซ้ำทั้งช่วง แบบรายงานรายสัปดาห์ของโปรแกรม (ชิ้นที่ทดสอบหลายวันนับครั้งเดียว) · ไม่ใช่เอายอดรายวันมาบวกกัน";

/* ---------- อ่านคำถาม → intent + ช่องข้อมูล ---------- */
const RE_ST = /\b(ict|fct|eol|aoi|mes|mcu|5g)\b|commu|คอมมู|process|โปรเซส|heat|sealant|staking|ทั้งหมด|ทุกสถานี|ทุก\s*process|ทุกโปรเซส|\ball\b/gi;
function parseStation(t, src) {
  if (/ทั้งหมด|ทุกสถานี|ทุก\s*process|ทุกโปรเซส|\ball\b/i.test(t)) return "ALL";
  const hit = [];
  if (src === "sis") {
    if (/\bmcu\b/i.test(t)) hit.push("MCU");
    if (/\bfct\b/i.test(t)) hit.push("FCT");
    if (/\b5g\b/i.test(t)) hit.push("5G");
    if (/\beol\b/i.test(t)) hit.push("EOL");
  } else {
    if (/\bict\b/i.test(t)) hit.push("ICT");
    if (/\bfct\b/i.test(t)) hit.push("FCT");
    if (/\beol\b/i.test(t)) hit.push("EOL");
    if (/commu|คอมมู/i.test(t)) hit.push("COMMU");
    if (/process|โปรเซส|\baoi\b|heat|sealant|staking|\bmes\b/i.test(t)) hit.push("PROCESS");
  }
  return hit.length === 1 ? hit[0] : hit.length ? "ALL" : null;
}
/* คีย์ของ "วลี" ที่ใช้เรียน — ตัดวันที่ สถานี ตัวเลข คำลงท้าย ออก เหลือแต่ "ท่าถาม"
 * "งานพังเยอะสุดเมื่อวาน FCT ครับ" → "งานพังเยอะสุด" */
function phraseKey(text) {
  return String(text || "").toLowerCase()
    .replace(/[a-z0-9]*\d[a-z0-9]*/gi, (w) => (w.length >= 8 ? " " : w))
    .replace(RE_DAYS, " ").replace(new RegExp(RE_WEEK.source, "gi"), " ").replace(new RegExp(RE_NDAYS.source, "gi"), " ").replace(RE_ST, " ")
    .replace(/\d+[/.:-]\d+([/.:-]\d+)?/g, " ").replace(/\d+/g, " ")
    .replace(new RegExp(TH_MON.map(([a, f]) => a.replace(".", "\\.?") + "\\.?|" + f + "\\S*").join("|"), "g"), " ")
    .replace(/ครับ|ค่ะ|คะ|นะ|หน่อย|ที|จ้า|จ้ะ|วันที่|ของ|ที่/g, " ")
    .replace(/[^\p{L}\p{M}%]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}
// serial: V7 = เลขล้วน 10–26 หลัก · SIS = Board SN ตัวอักษร+ตัวเลข (GCABH61022B02092) หรือ IMEI 15 หลัก
function findSerial(raw) {
  for (const w of String(raw || "").match(/[A-Za-z0-9]{10,30}/g) || []) if ((w.match(/\d/g) || []).length >= 6) return w;
  return null;
}
function parseRules(text, src) {
  const raw = String(text || "").slice(0, 300);
  const sn = findSerial(raw);
  const t = sn ? raw.replace(sn, " ") : raw;
  const rg = parseRange(t);
  const p = { date: rg ? rg.date : parseDate(t), to: rg ? rg.to : null, cut: !!(rg && rg.cut), station: parseStation(t, src), intent: null };
  if (sn) { p.intent = "serial"; p.sn = sn; return p; }
  // พิมพ์ผิดที่เจอบ่อยรวมไว้ในคำเดียวกัน (yeild / yiled / ยีลด์)
  const ngW = /\bng\b|n\.g|เสีย|\bfail|ฟ้อง|อาการ|ปัญหา|\bnok\b|error|pareto|\btop\b/i.test(t);
  const listW = /อะไร|อาการ|ไหน|บ้าง|\btop\b|pareto|เยอะ|มากสุด|บ่อย/i.test(t);
  const yW = /yield|yeild|yiled|ยิลด์|ยีลด์|ยีลด|ผ่าน|output|ออกของ|ผลิตได้|กี่ชิ้น|เท่าไ(หร่|ร)|%|สรุป|retest|รีเทส|fpy/i.test(t);
  // "retest อาการอะไร" / "รีเทสผ่านเพราะอะไร" = อาการของตัวที่ NG แล้วทดสอบซ้ำผ่าน (หน้างาน 23 ต.ค. 2026)
  if (/retest|re-test|รีเทส|เทสซ้ำ|เทสใหม่/i.test(t) && (ngW || listW)) p.intent = "retest";
  else if (ngW && listW) p.intent = "ng";
  else if (yW || ngW) p.intent = "yield";
  else if (/ช่วย|ถามอะไรได้|help|ทำอะไรได้|^\s*(สวัสดี|hello|hi)\b/i.test(t)) p.intent = "help";   // "วิธีใช้…" = howto (ask_howto.js)
  return p;
}

/* ---------- ที่จำไว้จากการกดเลือก (data.db ของเว็บ ไม่ใช่ของ V7) ---------- */
let mem = null;   // { db } — ไม่มี SQLite = ไม่เรียน แต่ยังตอบได้
function learnedFor(key) {
  if (!mem || !key) return null;
  const rows = mem.db.prepare("SELECT phrase, intent, voters, approved FROM ask_phrase WHERE intent != ''").all();
  let best = null;
  for (const r of rows) {
    const votes = JSON.parse(r.voters || "[]").length;
    const active = r.approved === 1 || votes >= LEARN_VOTES;
    // ตรงทั้งวลี หรือวลีที่เรียนไว้ (≥ 4 ตัว) อยู่ในคำถาม — วลียาวกว่าชนะ
    const hit = r.phrase === key || (r.phrase.length >= 4 && key.includes(r.phrase));
    if (hit && (!best || r.phrase.length > best.phrase.length)) best = { ...r, votes, active };
  }
  return best;
}
function vote(key, intent, u) {
  if (!mem || !key) return;
  const who = (u && u.username) || "?";
  const row = mem.db.prepare("SELECT voters, intent FROM ask_phrase WHERE phrase = ?").get(key);
  if (!row) {
    mem.db.prepare("INSERT INTO ask_phrase (phrase, intent, voters, approved, at) VALUES (?, ?, ?, 0, datetime('now','localtime'))")
      .run(key, intent, JSON.stringify([who]));
    return;
  }
  // เลือกความหมายใหม่ที่ไม่ตรงของเดิม = เริ่มนับใหม่ (ความหมายเดิมยังไม่ถึงเกณฑ์ หรือแอดมินจะเห็นในรายการแล้วตัดสินเอง)
  let voters = row.intent === intent ? JSON.parse(row.voters || "[]") : [];
  if (!voters.includes(who)) voters.push(who);
  mem.db.prepare("UPDATE ask_phrase SET intent = ?, voters = ?, at = datetime('now','localtime') WHERE phrase = ?")
    .run(intent, JSON.stringify(voters.slice(-20)), key);
}
function logUnknown(q, key, u, picked) {
  if (!mem) return;
  mem.db.prepare("INSERT INTO ask_unknown (at, username, q, phrase, picked) VALUES (datetime('now','localtime'), ?, ?, ?, ?)")
    .run((u && u.username) || "", String(q || "").slice(0, 300), key || "", picked || "");
  mem.db.prepare("DELETE FROM ask_unknown WHERE id <= (SELECT MAX(id) - 500 FROM ask_unknown)").run();   // เก็บ 500 รายการล่าสุด
}

/* ---------- ประกอบคำตอบ ---------- */
const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const pct = (n) => (n == null ? "-" : Number(n).toFixed(2) + "%");
const pctOf = (a, b) => (b ? pct((a / b) * 100) : "-");
const okRes = { ICT: /^(P|PASS)$/i, FCT: /^PASS$/i, EOL: /^OK$/i, COMMU: /^(P|PASS|OK)$/i };
const isSkip = (r) => /^(S|SKIP)$/i.test(r || "");
const short = (s, n = 4) => {
  const u = [...new Set(String(s || "").split(" · ").filter(Boolean))];
  return u.length > n ? u.slice(0, n).join(" · ") + ` · (+${u.length - n})` : u.join(" · ");
};
const timeOf = (s) => String(s || "").replace(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d:\d\d).*$/, "$3/$2 $4");
const chip = (label, act) => ({ label, act });
const stationChips = (src, date, intent, zone, to) => [...ST[src], "ALL"].map((s) => chip(s === "ALL" ? "ทั้งหมด" : s, { intent, date, to, station: s, zone }));
// วันสุดท้ายของช่วงที่ส่งมา (ปุ่ม / ถามกลับ) — ต้องเป็นวันที่ หลังวันเริ่ม และไม่เกิน MAX_DAYS วัน · อย่างอื่น = วันเดียว
const rangeTo = (date, to) => (/^\d{4}-\d\d-\d\d$/.test(to || "") && to > date && to <= addDays(date, MAX_DAYS - 1) ? to : date);
function dateChips(intent, station, latest, zone) {
  const out = [chip("วันนี้", { intent, station, zone, date: shiftDay(0) }), chip("เมื่อวาน", { intent, station, zone, date: shiftDay(1) }),
    chip("เมื่อวานซืน", { intent, station, zone, date: shiftDay(2) })];
  if (latest && ![0, 1, 2].some((b) => shiftDay(b) === latest)) out.push(chip(showDate(latest), { intent, station, zone, date: latest }));
  for (const [label, q] of [["อาทิตย์นี้", "อาทิตย์นี้"], ["อาทิตย์ที่แล้ว", "อาทิตย์ที่แล้ว"], ["7 วันย้อนหลัง", "7 วัน"]])
    { const { date, to } = parseRange(q); out.push(chip(label, { intent, station, zone, date, to })); }
  return out;
}

let DAILY = null, ZONES = null, HOWTO = null, IS_ADMIN = () => false;   // ตั้งตอน register (ข้อมูลของ server)
const zoneName = (z) => (ZONES && ZONES.zoneName(z)) || z;
function helloTitle(name, zone) {
  // หน้างาน: "ถ้ามี USER อะไรเข้ามาให้ทักทายว่า HI (USER) WELCOME TO (ZONE)"
  return `HI ${String(name || "").toUpperCase()} WELCOME TO ${String(zoneName(zone) || "").toUpperCase()}`.replace(/\s+/g, " ").trim();
}
function helpReply(name, zone) {
  const src = ZONE_SOURCE[zone];
  const lines = [];
  if (src === "v7") lines.push("• พิมพ์เลข Serial (18 หลัก หรือ Serial Assembly 24 หลัก) — ผ่านสถานีไหน รอบที่เท่าไหร่ NG อาการอะไร",
    "• \"Yield เมื่อวาน\" / \"FCT วันนี้ผ่านกี่ชิ้น\" — Yield · ผ่านรอบแรก · ผ่านหลัง Retest · NG ของแต่ละสถานี",
    "• \"เมื่อวาน NG อะไรบ้าง\" — อาการ NG ที่เจอมากสุด กดชื่ออาการเพื่อดู Serial",
    "• \"Retest เมื่อวานอาการอะไร\" — ตัวที่ NG แล้วทดสอบซ้ำจนผ่าน ตอนรอบที่ NG เป็นอาการอะไร");
  if (src) lines.push("• \"Yield อาทิตย์นี้\" / \"NG อาทิตย์ที่แล้ว\" / \"FCT 7 วัน\" — ถามเป็นช่วงได้ (สัปดาห์ = พุธ 07:00 → พุธ 06:59)");
  if (src === "sis") lines.push("• พิมพ์ Board SN หรือ IMEI — ผ่าน MCU / FCT / 5G / EOL รอบที่เท่าไหร่ fail ที่ step ไหน",
    "• \"Yield เมื่อวาน\" — Yield · FPY · Retest ของแต่ละสถานี (ข้อมูลจาก SIS Traceability)",
    "• \"เมื่อวาน NG อะไรบ้าง\" — step ที่ fail มากสุด กดเพื่อดู Serial",
    "• \"Retest เมื่อวานอาการอะไร\" — ตัวที่ Fail แล้วทดสอบซ้ำจนผ่าน fail ที่ step ไหน");
  lines.push("• \"ขาดเช็คเดือนนี้\" / \"วันนี้เครื่องไหนยังไม่เช็ค\" / \"PM เดือนนี้ค้าง\" / \"ใบรออนุมัติ\" — Daily Check ของพื้นที่นี้");
  if (HOWTO) lines.push("• \"บันทึก Daily ยังไง\" / \"วิธีเบิกอะไหล่\" / \"อนุมัติยังไง\" — วิธีใช้งานของพื้นที่นี้ (จากคู่มือ WI)");
  lines.push(src ? "• วันที่พิมพ์ได้: วันนี้ · เมื่อวาน · 22/10 · 22 ต.ค. · 2026-10-22 (ผลทดสอบนับวันกะ 07:00 → 07:00)" : "• พื้นที่นี้ไม่มีโปรแกรมผลทดสอบ — ถามได้เรื่อง Daily Check / PM");
  return {
    title: name ? helloTitle(name, zone) : `ถามข้อมูลของ ${zoneName(zone)} ได้แบบนี้`,
    lines,
    chips: [...(HOWTO ? [HOWTO.zoneChip(zone)] : []), ...(src ? [chip("Yield เมื่อวาน", { intent: "yield", date: shiftDay(1), station: "ALL", zone }),
      chip("เมื่อวาน NG อะไรบ้าง", { intent: "ng", date: shiftDay(1), station: "ALL", zone })] : []),
    ...(DAILY ? DAILY.examples(zone) : [])],
  };
}
// ไม่เข้าใจ — ถามกลับพร้อมตัวเลือก · กดแล้ว = สอนระบบ (act.learn) · วลีที่เคยมีคนเลือกไว้ (ยังไม่ถึงเกณฑ์) ขึ้นเป็นตัวแรก
function unsureReply(q, key, p, guess, zone) {
  const base = { date: p.date, station: p.station, learn: key, q: String(q || "").slice(0, 300), zone };
  const opts = [...(ZONE_SOURCE[zone] ? [["ng", "อาการ NG ที่เจอ"], ["yield", "Yield / จำนวนผ่าน-NG"], ["retest", "Retest อาการอะไร"]] : []), ["dmiss", "ขาดเช็ค Daily"], ["pmmiss", "PM ค้าง"], ...(HOWTO ? [["howto", "วิธีใช้งาน"]] : [])];
  if (guess) opts.sort((a, b) => (b[0] === guess) - (a[0] === guess));
  return {
    title: "ยังไม่แน่ใจครับ — หมายถึงข้อไหน?",
    lines: [`"${String(q || "").slice(0, 80)}"`, "กดเลือกแล้วระบบจะจำคำนี้ไว้ (ใช้จริงเมื่อมีคนเลือกแบบเดียวกัน " + LEARN_VOTES + " คน)",
      "ถ้าจะค้น Serial พิมพ์เลข Serial มาได้เลย"],
    chips: [...opts.map(([i, l]) => chip(l, { ...base, intent: i })), chip("ไม่ใช่ทั้งหมด", { ...base, intent: "none" })],
  };
}
function noSource(zone) {
  return { title: `${zoneName(zone)} ไม่มีข้อมูลผลทดสอบ (Serial / Yield / NG)`,
    lines: ["ผลทดสอบมีของ AUTOMATION (โปรแกรม V7) กับ SIS (SIS Traceability) — ที่พื้นที่นี้ถามเรื่อง Daily Check / PM ได้"],
    chips: DAILY ? DAILY.examples(zone) : [] };
}

/* ================= V7 ================= */
// ไม่มีไฟล์ทดสอบของวันนั้นเลย — บอกวันล่าสุดที่มี (อ่านจาก daily_summary ของ V7 ซึ่งเร็ว)
async function noData(date, intent, station, zone, to) {
  const { latest } = await run("summary", date);
  const today = (to || date) === shiftDay(0);
  return {
    title: `ยังไม่มีผลทดสอบของ${isRange(date, to) ? "ช่วง " : ""}${when(date, to)} ใน V7`,
    lines: [today ? "กะนี้อาจยังไม่เริ่มผลิต หรือ V7 ยังไม่ได้ดึงไฟล์เข้ามา" : isRange(date, to) ? "ช่วงนั้นอาจไม่มีการผลิต" : "วันนั้นอาจไม่มีการผลิต",
      latest && latest !== date ? `วันล่าสุดที่ V7 สรุปไว้คือ ${showDate(latest)}` : ""].filter(Boolean),
    chips: latest && latest !== date ? [chip(`ดูวันที่ ${showDate(latest)}`, { intent, station, date: latest, zone })] : [],
  };
}
/* นับสดทีละสถานี (ask_v7_worker.stDay) — ไม่ใช้ daily_summary แล้ว เพราะ V7 สรุปตอนตี 1 ระหว่างที่กะของเมื่อวานยังไม่จบ
 * (เช้า 23 ต.ค. 2026: FCT 22 ต.ค. ในสรุปมี 937 ชิ้น ไฟล์จริง 2,309) · กติกานับเดียวกับ V7 · ทีละสถานี ~0.05–1 วิ */
async function dayOf(date, station, to) {
  const list = station === "ALL" ? ST.v7 : [station], by = {};
  for (const s of list) by[s] = await run("stDay", s, date, to || date);
  return { list, by, any: list.some((s) => by[s] && by[s].total) };
}
const TESTED = ["ICT", "FCT", "EOL"];   // สถานีที่มีอาการเก็บไว้ (COMMU ไม่มี · PROCESS = ชื่อ process)
// ตาราง "ผ่านหลัง Retest — เคย NG อาการอะไร" (หน้างาน 23 ต.ค. 2026 "retest บอกหน้าอาการได้ไหม")
function rtTable(d, date, zone, max = 10, to) {
  if (!d || !d.rt || !d.rt.length) return null;
  return {
    caption: `${d.station} — Retest ผ่าน ${fmt(d.retestOk)} ชิ้น · เคย NG อาการ`,
    head: ["อาการตอนรอบที่ NG", "ชิ้น"], num: [1],
    rows: d.rt.slice(0, max).map((x) => [{ text: x.name, act: { intent: "ngserials", station: d.station, date, to, name: x.name, zone } }, fmt(x.count)]),
  };
}
async function yieldReply(date, station, zone, to) {
  const { list, by, any } = await dayOf(date, station, to);
  if (!any) return noData(date, "yield", station, zone, to);
  const body = [];
  for (const s of list) {
    const r = by[s];
    if (!r || !r.total) { body.push([s, "-", "-", "-", "-", "-", "-", isRange(date, to) ? "ไม่มีข้อมูลในช่วงนั้น" : "ไม่มีข้อมูลของวันนั้น"]); continue; }
    if (s === "PROCESS") {
      body.push([s, fmt(r.total), fmt(r.pass), fmt(r.ng), pctOf(r.run - r.ng, r.run), "-", "-", `Not process ${fmt(r.np)} (ยังไม่ถึงคิว ไม่ใช่ของเสีย)`]);
      continue;
    }
    const note = s === "ICT" && r.panel ? `เสียทั้งแผง ${fmt(r.panel)} (ไม่นับ)`
      : s === "EOL" ? `NG ≥3 ครั้ง ${fmt(r.err)} · รอ Retest ${fmt(r.ng - r.err)}`
      : s === "COMMU" ? "ผ่าน COMMU = ออกของ" : "";
    const first = r.total - r.failAll;
    body.push([s, fmt(r.total), fmt(r.total - r.ng), fmt(r.ng), pctOf(r.total - r.ng, r.total),
      `${fmt(first)} (${pctOf(first, r.total)})`, fmt(r.retestOk), note]);
  }
  const tables = [{ head: ["สถานี", "ทดสอบ (ชิ้น)", "ผ่าน", "NG", "Yield", "ผ่านรอบแรก", "ผ่านหลัง Retest", "หมายเหตุ"], rows: body, num: [1, 2, 3, 4, 6] }];
  // อาการของตัวที่ Retest ผ่าน — 5 อันดับต่อสถานี (ดูครบที่ปุ่ม "Retest อาการอะไร")
  for (const s of list) if (TESTED.includes(s)) { const t = rtTable(by[s], date, zone, 5, to); if (t) tables.push(t); }
  const lines = [];
  if (by.COMMU && by.COMMU.total && station === "ALL") lines.push(`ออกของ (ผ่าน COMMU) = ${fmt(by.COMMU.total - by.COMMU.ng)} ชิ้น`);
  return {
    title: `Yield ${when(date, to)}${station === "ALL" ? "" : " — " + station} (กะ 07:00 → 07:00)`,
    tables, lines,
    notes: ["ห้ามบวกจำนวนข้ามสถานี — ชิ้นเดียววิ่งผ่านหลายสถานี · NG = Serial ที่ไฟล์ล่าสุดยังไม่ผ่าน (แบบเดียวกับรายงาน V7)",
      `ผ่านรอบแรก = ไม่เคย NG เลยใน${isRange(date, to) ? "ช่วงนั้น" : "วันนั้น"} · ผ่านหลัง Retest = เคย NG แล้วทดสอบซ้ำจนผ่าน · กดชื่ออาการเพื่อดู Serial`,
      isRange(date, to) ? RANGE_NOTE : "",
      "นับสดจากไฟล์ทดสอบตอนที่ถาม — วันที่ยังไม่จบกะ (ก่อน 07:00) ตัวเลขยังขยับได้"].filter(Boolean),
    chips: [chip(`NG ${whenShort(date, to)} อาการอะไรบ้าง`, { intent: "ng", date, to, station, zone }),
      chip(`Retest ${whenShort(date, to)} อาการอะไร`, { intent: "retest", date, to, station, zone })],
  };
}
async function ngReply(date, station, zone, to) {
  const { list, by, any } = await dayOf(date, station, to);
  if (!any) return noData(date, "ng", station, zone, to);
  const tables = [];
  for (const s of list) {
    const r = by[s];
    if (!r || !r.total) continue;
    if (s === "COMMU") { tables.push({ caption: `COMMU — NG ${fmt(r.ng)} ชิ้น (V7 ไม่ได้เก็บอาการของ COMMU)`, head: [], rows: [] }); continue; }
    const cap = s === "EOL" ? `EOL — NG ${fmt(r.ng)} ชิ้น (NG ≥3 ครั้ง ${fmt(r.err)})`
      : s === "PROCESS" ? `PROCESS — Fail ${fmt(r.ng)} ชิ้น` : `${s} — NG ${fmt(r.ng)} ชิ้น`;
    if (!r.top.length) tables.push({ caption: cap + " · ไม่มีอาการ NG ค้าง", head: [], rows: [] });
    else tables.push({
      caption: cap, head: [s === "PROCESS" ? "Process ที่ Fail" : "อาการ / Step", "Serial"], num: [1],
      rows: r.top.map((x) => [{ text: x.name, act: { intent: "ngserials", station: s, date, to, name: x.name, zone } }, fmt(x.count)]),
    });
    const t = rtTable(r, date, zone, 5, to);
    if (t) tables.push(t);
  }
  return {
    title: `NG ${when(date, to)}${station === "ALL" ? "" : " — " + station} — อาการที่เจอมากสุด`,
    tables,
    notes: ["ตัวเลข = จำนวน Serial · ชิ้นเดียวเสียได้หลายอาการ รวมกันจึงเกินจำนวน NG", "ตาราง Retest ผ่าน = ตัวที่เคย NG อาการนั้นแล้วทดสอบซ้ำจนผ่าน", "กดชื่ออาการเพื่อดู Serial",
      isRange(date, to) ? RANGE_NOTE : ""].filter(Boolean),
    chips: [chip(`Yield ${whenShort(date, to)}`, { intent: "yield", date, to, station, zone })],
  };
}
async function retestReply(date, station, zone, to) {
  const st = station === "ALL" || TESTED.includes(station) ? station : "ALL";
  const { list, by, any } = await dayOf(date, st === "ALL" ? "ALL" : st, to);
  if (!any) return noData(date, "retest", st, zone, to);
  const tables = [];
  for (const s of list) {
    if (!TESTED.includes(s)) continue;
    const r = by[s];
    if (!r || !r.total) continue;
    tables.push(rtTable(r, date, zone, 15, to) || { caption: `${s} — ไม่มีชิ้นที่ Retest ผ่าน${r.failAll ? ` (เคย NG ${fmt(r.failAll)} ชิ้น ยัง NG ทั้งหมด)` : ""}`, head: [], rows: [] });
  }
  return {
    title: `Retest ${when(date, to)}${st === "ALL" ? "" : " — " + st} — NG รอบแรกด้วยอาการอะไร แล้วผ่าน`,
    tables,
    notes: [`นับ Serial ที่เคย NG อาการนั้นใน${isRange(date, to) ? "ช่วงนั้น" : "วันนั้น"} แล้วไฟล์ล่าสุดผ่าน · ชิ้นเดียว NG ได้หลายอาการ`,
      "กดชื่ออาการเพื่อดู Serial และจำนวนรอบที่ทดสอบ", isRange(date, to) ? RANGE_NOTE : ""].filter(Boolean),
    chips: [chip(`Yield ${whenShort(date, to)}`, { intent: "yield", date, to, station: st, zone }),
      chip(`NG ${whenShort(date, to)} อาการอะไรบ้าง`, { intent: "ng", date, to, station: st, zone })],
  };
}
async function ngSerialsReply(a, zone) {
  if (!["ICT", "FCT", "EOL", "PROCESS"].includes(a.station) || !/^\d{4}-\d\d-\d\d$/.test(a.date || "") || !a.name) return helpReply("", zone);
  const to = rangeTo(a.date, a.to);
  const { rows, total } = await run("ngSerials", a.station, a.date, String(a.name).slice(0, 200), to);
  const proc = a.station === "PROCESS";
  const inR = isRange(a.date, to) ? "ช่วงนั้น" : "วันนั้น";
  return {
    title: `${a.station} ${whenShort(a.date, to)} — ${a.name}`,
    lines: [rows.length < total ? `เจอ ${fmt(total)} Serial · แสดง ${rows.length} ตัวล่าสุด` : `เจอ ${fmt(total)} Serial`],
    notes: [proc ? "" : `นับทุกตัวที่เคย NG อาการนี้ใน${inR} รวมตัวที่ Retest ผ่านแล้ว (ดูช่อง "ตอนนี้") · "ทดสอบ" = จำนวนรอบที่เข้าสถานีนี้ใน${inR}`,
      "กด Serial เพื่อดูประวัติทุกสถานี"].filter(Boolean),
    tables: [{
      head: proc ? ["Serial", "เวลา MES"] : ["Serial", "NG ล่าสุด" + inR, "ทดสอบ (รอบ)", "ตอนนี้"], num: proc ? [] : [2],
      rows: rows.map((r) => proc
        ? [{ text: r.sn, act: { intent: "serial", sn: r.sn, zone } }, r.t || ""]
        : [{ text: r.sn, act: { intent: "serial", sn: r.sn, zone } }, timeOf(r.t), String(r.tests || "-"),
          { text: r.ok ? "✓ ผ่านแล้ว" : "✕ ยัง NG", cls: r.ok ? "ok" : "bad" }]),
    }],
  };
}
async function serialReply(sn, zone) {
  if (sn.length < 8) return { title: "Serial สั้นเกินไป", lines: ["พิมพ์อย่างน้อย 8 หลัก — Serial เต็มคือ 18 หลัก (SSN) หรือ 24 หลัก (Serial Assembly)"] };
  const d = await run("serial", sn);
  const found = d.ict.length + d.fct.length + d.eol.length + d.commu.length + d.proc.length;
  if (!found) {
    return d.cands.length
      ? { title: `ไม่เจอ Serial ${sn} ตรงตัว — หมายถึงตัวไหนครับ?`, chips: d.cands.map((c) => chip(c, { intent: "serial", sn: c, zone })) }
      : { title: `ไม่เจอ Serial ${sn} ในข้อมูลของ V7`, lines: ["ลองเช็คเลขอีกครั้ง — ต้องเป็น Serial 18 หลัก (SSN) หรือ Serial Assembly 24 หลัก", "พิมพ์แค่ส่วนต้นก็ได้ ระบบจะเสนอตัวที่ขึ้นต้นแบบนั้นให้เลือก"] };
  }
  const lines = [];
  const pr = d.proc.find((r) => r.model) || {};
  if (pr.model || pr.tracking) lines.push(`Model ${pr.model || "-"} · Tracking ${pr.tracking || "-"}`);
  else if (!d.assy) lines.push("ไม่มีข้อมูล Model ใน MES (ชิ้นนี้ไม่ได้ผ่าน Automation 2)");
  if (d.tm) lines.push("⚠ เป็น Serial ทดลอง (Test master) — V7 ไม่นับในรายงาน");
  // ผลของแต่ละสถานี = ไฟล์ล่าสุด (latest-wins) · ICT ข้าม SKIP · บอกจำนวนรอบที่เข้าสถานี (Retest)
  const status = [];
  const sum = (name, rows, resKey = "r") => {
    if (!rows.length) return;
    const valid = name === "ICT" ? rows.filter((r) => !isSkip(r[resKey])) : rows;
    if (!valid.length) { status.push({ text: `${name} SKIP`, cls: "warn" }); return; }
    const ok = okRes[name].test(valid[0][resKey] || "");
    const failed = valid.some((r) => !okRes[name].test(r[resKey] || ""));
    const rounds = valid.length > 1 ? ` · ${valid.length} รอบ` : "";
    status.push({ text: `${name} ${ok ? "✓" : "✕"} ${valid[0][resKey]}${ok && failed ? " (ผ่านหลัง Retest)" : ""}${rounds}`, cls: ok ? "ok" : "bad" });
  };
  sum("ICT", d.ict); sum("FCT", d.fct); sum("EOL", d.eol); sum("COMMU", d.commu, "result");
  // ไทม์ไลน์รวมทุกสถานี (ใหม่ → เก่า) + รอบที่ของสถานีนั้น (นับจากเก่า → ใหม่)
  const tl = [];
  d.ict.forEach((r) => tl.push([r.t, "ICT", r.r, r.nf ? short(r.f) + (r.nf > 18 ? ` (ไม่ผ่าน ${r.nf} step — เสียทั้งแผง)` : "") : ""]));
  d.fct.forEach((r) => tl.push([r.t, "FCT", r.r, r.nf ? short(r.f) : ""]));
  d.eol.forEach((r) => tl.push([r.t, "EOL", r.r, [r.f, r.m ? "เครื่อง EOL" + r.m : ""].filter(Boolean).join(" · ")]));
  d.commu.forEach((r) => tl.push([r.test_time || r.test_date, "COMMU", r.result, [r.sw_version ? "SW " + r.sw_version : "", d.assy ? "" : r.serial_no].filter(Boolean).join(" · ")]));
  tl.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const cnt = {}, tot = {};
  tl.forEach((r) => { tot[r[1]] = (tot[r[1]] || 0) + 1; });
  tl.forEach((r) => { cnt[r[1]] = (cnt[r[1]] || 0) + 1; r.push(`${cnt[r[1]]}/${tot[r[1]]}`); });
  tl.reverse();
  const lastNg = tl.find((r) => r[3] && !okRes[r[1]].test(r[2] || "") && !isSkip(r[2]));
  if (lastNg) lines.push(`อาการ NG ล่าสุด: ${lastNg[1]} ${timeOf(lastNg[0])} — ${lastNg[3]}`);
  if (d.assy) lines.push("นี่คือ Serial Assembly (24 หลัก) — เห็นเฉพาะ COMMU · ประวัติ ICT/FCT/EOL ต้องค้นด้วย Serial 18 หลัก");
  const tables = [{
    caption: "ประวัติการทดสอบ (ใหม่ → เก่า) · รอบ = รอบที่เท่าไหร่ของสถานีนั้น", head: ["เวลา", "สถานี", "รอบ", "ผล", "อาการ / Step ที่ไม่ผ่าน"],
    rows: tl.map((r) => [timeOf(r[0]), r[1], r[4], { text: r[2] || "-", cls: okRes[r[1]].test(r[2] || "") ? "ok" : isSkip(r[2]) ? "warn" : "bad" }, r[3]]),
  }];
  if (d.proc.length) tables.push({
    caption: "Process (MES)", head: ["Process", "สถานะ", "เวลา MES"],
    rows: d.proc.map((r) => [r.p, { text: r.r || "-", cls: /^pass$/i.test(r.r) ? "ok" : /^fail$/i.test(r.r) ? "bad" : "" }, r.u || r.d || ""]),
  });
  return { title: `Serial ${sn}`, status, lines, tables };
}

/* ================= SIS ================= */
// ตาราง "Retest ผ่าน — เคย Fail ที่ step ไหน" (หน้างาน 23 ต.ค. 2026 "retest บอกหน้าอาการได้ไหม")
function sisRtTable(r, date, zone, max = 10, to) {
  if (!r.topRt || !r.topRt.length) return null;
  return {
    caption: `${r.code} — Retest ผ่าน ${fmt(r.fail_all - r.ng)} ชิ้น · เคย Fail ที่`,
    head: ["Step แรกที่ Fail ตอนรอบที่ NG", "ชิ้น"], num: [1],
    rows: r.topRt.slice(0, max).map((x) => [{ text: x.name, act: { intent: "ngserials", station: r.code, date, to, name: x.name, zone } }, fmt(x.count)]),
  };
}
async function sisYieldReply(date, station, zone, to) {
  const { rows, latest } = await run("sisSummary", date, to || date);
  const list = rows.filter((r) => station === "ALL" || r.code === station);
  if (!list.some((r) => r.total)) return { title: `SIS ยังไม่มีผลทดสอบของ${isRange(date, to) ? "ช่วง " : ""}${when(date, to)}`,
    lines: latest ? [`วันล่าสุดที่มีข้อมูลคือ ${showDate(latest)}`] : [], chips: latest ? [chip(`ดูวันที่ ${showDate(latest)}`, { intent: "yield", station, date: latest, zone })] : [] };
  const tables = [{ head: ["สถานี", "ทดสอบ (ชิ้น)", "ผ่าน", "NG", "Yield", "FPY", "Retest (ชิ้น)", "ผ่านหลัง Retest"], num: [1, 2, 3, 4, 5, 6, 7],
    rows: list.map((r) => [r.code, fmt(r.total), fmt(r.total - r.ng), fmt(r.ng), pctOf(r.total - r.ng, r.total), pctOf(r.first_pass, r.first_n), fmt(r.retest), fmt((r.fail_all || 0) - (r.ng || 0))]) }];
  for (const r of list) { const t = sisRtTable(r, date, zone, 5, to); if (t) tables.push(t); }
  return {
    title: `SIS Yield ${when(date, to)}${station === "ALL" ? "" : " — " + station} (กะ 07:00 → 07:00)`,
    tables,
    notes: ["ข้อมูลจาก SIS Traceability (อ่านอย่างเดียว) · NG = ผลครั้งล่าสุดก่อนตัดรอบ 07:00 วันถัดไปยัง FAIL · FPY = ทดสอบครั้งแรกแล้วผ่าน",
      `Retest = ชิ้นที่ทดสอบมากกว่า 1 รอบใน${isRange(date, to) ? "ช่วงนั้น" : "วันนั้น"} · ผ่านหลัง Retest = เคย Fail แล้วผลล่าสุดผ่าน · ห้ามบวกจำนวนข้ามสถานี`,
      isRange(date, to) ? RANGE_NOTE : ""].filter(Boolean),
    chips: [chip(`NG ${whenShort(date, to)} อาการอะไรบ้าง`, { intent: "ng", date, to, station, zone }),
      chip(`Retest ${whenShort(date, to)} อาการอะไร`, { intent: "retest", date, to, station, zone })],
  };
}
async function sisNgReply(date, station, zone, to) {
  const { rows } = await run("sisSummary", date, to || date);
  const list = rows.filter((r) => (station === "ALL" || r.code === station) && r.total);
  if (!list.length) return sisYieldReply(date, station, zone, to);
  const tables = [];
  for (const r of list) {
    const cap = `${r.code} — NG ${fmt(r.ng)} ชิ้น · เคย Fail ${fmt(r.fail_all)} ชิ้น`;
    tables.push(r.topNg.length ? { caption: cap, head: ["Step แรกที่ Fail", "Serial"], num: [1],
      rows: r.topNg.map((x) => [{ text: x.name, act: { intent: "ngserials", station: r.code, date, to, name: x.name, zone } }, fmt(x.count)]) }
      : { caption: cap + (r.fail_all ? " · ไม่มี NG ค้าง" : " · ไม่มี Fail"), head: [], rows: [] });
    const t = sisRtTable(r, date, zone, 5, to);
    if (t) tables.push(t);
  }
  return {
    title: `SIS NG ${when(date, to)}${station === "ALL" ? "" : " — " + station}`,
    tables, notes: ["อาการ = step แรกที่ Fail (แบบเดียวกับ Pareto ของ SIS Traceability) · กดชื่อ step เพื่อดู Serial", isRange(date, to) ? RANGE_NOTE : ""].filter(Boolean),
    chips: [chip(`Yield ${whenShort(date, to)}`, { intent: "yield", date, to, station, zone })],
  };
}
async function sisRetestReply(date, station, zone, to) {
  const { rows } = await run("sisSummary", date, to || date);
  const list = rows.filter((r) => (station === "ALL" || r.code === station) && r.total);
  if (!list.length) return sisYieldReply(date, station, zone, to);
  return {
    title: `SIS Retest ${when(date, to)}${station === "ALL" ? "" : " — " + station} — Fail รอบแรกที่ step ไหน แล้วผ่าน`,
    tables: list.map((r) => sisRtTable(r, date, zone, 10, to) || { caption: `${r.code} — ไม่มีชิ้นที่ Retest ผ่าน`, head: [], rows: [] }),
    notes: [`นับ Serial ที่เคย Fail step นั้นใน${isRange(date, to) ? "ช่วงนั้น" : "วันนั้น"} แล้วผลล่าสุดก่อนตัดรอบ 07:00 ผ่าน · กดชื่อ step เพื่อดู Serial และจำนวนรอบ`,
      isRange(date, to) ? RANGE_NOTE : ""].filter(Boolean),
    chips: [chip(`Yield ${whenShort(date, to)}`, { intent: "yield", date, to, station, zone }),
      chip(`NG ${whenShort(date, to)} อาการอะไรบ้าง`, { intent: "ng", date, to, station, zone })],
  };
}
async function sisNgSerialsReply(a, zone) {
  if (!ST.sis.includes(a.station) || !/^\d{4}-\d\d-\d\d$/.test(a.date || "") || !a.name) return helpReply("", zone);
  const to = rangeTo(a.date, a.to);
  const { rows, total } = await run("sisNgSerials", a.station, a.date, String(a.name).slice(0, 200), to);
  return {
    title: `SIS ${a.station} ${whenShort(a.date, to)} — ${a.name}`,
    lines: [rows.length < total ? `เจอ ${fmt(total)} Serial · แสดง ${rows.length} ตัวล่าสุด` : `เจอ ${fmt(total)} Serial`],
    notes: ["\"ทดสอบ\" = จำนวนรอบที่เข้าสถานีนี้ทั้งหมด · \"ตอนนี้\" = ผลล่าสุดก่อนตัดรอบของวันนั้น", "กด Serial เพื่อดูประวัติทุกสถานี"],
    tables: [{ head: ["Serial", "Fail ล่าสุด", "ทดสอบ (รอบ)", "ตอนนี้"], num: [2],
      rows: rows.map((r) => [{ text: r.sn, act: { intent: "serial", sn: r.sn, zone } }, timeOf(r.t), String(r.tests || "-"),
        { text: r.ok ? "✓ ผ่านแล้ว" : "✕ ยัง NG", cls: r.ok ? "ok" : "bad" }]) }],
  };
}
async function sisSerialReply(q, zone) {
  const d = await run("sisSerial", q);
  if (!d.runs.length) return d.cands.length
    ? { title: `ไม่เจอ ${q} ตรงตัว — หมายถึงตัวไหนครับ?`, chips: d.cands.map((c) => chip(c, { intent: "serial", sn: c, zone })) }
    : { title: `ไม่เจอ ${q} ในข้อมูลของ SIS`, lines: ["พิมพ์ Board SN (เช่น GCABH61022B02092) หรือ IMEI 15 หลัก"] };
  const lines = [];
  if (d.ident) lines.push([d.ident.serial_no && `Board SN ${d.ident.serial_no}`, d.ident.imei && `IMEI ${d.ident.imei}`, d.ident.part_no && `Model ${d.ident.part_no}`]
    .filter(Boolean).join(" · "));
  if (d.excluded) lines.push("⚠ Serial นี้อยู่ในรายการยกเว้น — SIS ไม่นับในรายงาน");
  const status = d.order.map((code) => {
    const rs = d.runs.filter((r) => r.st === code);
    if (!rs.length) return null;
    const last = rs[0], ok = last.result === "PASS", failed = rs.some((r) => r.result === "FAIL");
    return { text: `${code} ${ok ? "✓" : "✕"} ${last.result}${ok && failed ? " (ผ่านหลัง Retest)" : ""}${last.attempt_total > 1 ? ` · ${last.attempt_total} รอบ` : ""}`, cls: ok ? "ok" : "bad" };
  }).filter(Boolean);
  const lastNg = d.runs.find((r) => r.result === "FAIL");
  if (lastNg) lines.push(`Fail ล่าสุด: ${lastNg.st} ${timeOf(lastNg.t)} — ${lastNg.fail_item || "(unknown step)"}${lastNg.fail_value ? ` (${lastNg.fail_value})` : ""}`);
  return {
    title: `SIS ${q}`, status, lines,
    tables: [{ caption: "ประวัติการทดสอบ (ใหม่ → เก่า) · รอบ = รอบที่เท่าไหร่ของสถานีนั้น", head: ["เวลา", "สถานี", "รอบ", "ผล", "Step ที่ Fail"],
      rows: d.runs.map((r) => [timeOf(r.t), r.st + (r.station_no ? ` #${r.station_no}` : ""), `${r.attempt_no}/${r.attempt_total}`,
        { text: r.result, cls: r.result === "PASS" ? "ok" : "bad" }, r.result === "FAIL" ? `${r.fail_item || "(unknown step)"}${r.fail_value ? ` = ${r.fail_value}` : ""}` : ""]) }],
  };
}

/* ---------- ตอบ 1 ข้อความ ---------- */
const validZone = (z) => (ZONES && ZONES.zoneName(z, true) ? z : null);
async function answer(body, u, name) {
  const ctx = body.ctx || {};
  // พื้นที่ = ที่หน้าเว็บส่งมา (หน้าที่เปิดอยู่) → พื้นที่หลักของบัญชี · ปุ่มที่กดพก zone ของตัวเองมา
  let zone = validZone(String((body.act && body.act.zone) || body.zone || "").toUpperCase()) || validZone(u && u.zone) || null;
  const src = ZONE_SOURCE[zone];
  let p;
  if (body.act && typeof body.act === "object") {
    p = { ...body.act };
    if (p.zone && validZone(p.zone)) zone = p.zone;
    // กดตัวเลือกจาก "ยังไม่แน่ใจ" = สอนระบบ
    if (p.learn) {
      const key = String(p.learn).slice(0, 60);
      if (p.intent === "none") {
        logUnknown(p.q, key, u, "ไม่ใช่ทั้งหมด");
        return { title: "รับทราบครับ — จดคำถามนี้ไว้ให้ทีมดูแลแล้ว", lines: ["คำถามแบบนี้ยังไม่มีตัวค้นรองรับ ถ้าถามกันบ่อยจะเพิ่มให้ทีหลัง"] };
      }
      if (INTENT_NAME[p.intent]) { vote(key, p.intent, u); logUnknown(p.q, key, u, p.intent); }
      if (DAILY && DAILY.INTENTS.includes(p.intent) && p.q) Object.assign(p, DAILY.parse(p.q + " " + (p.intent === "pmmiss" ? "pm ค้าง" : ""), zone) || {}, { intent: p.intent });
    }
  } else {
    const q = String(body.q || "");
    const dp = DAILY && DAILY.parse(q, zone);
    // "…ยังไง / วิธี… / คู่มือ" = วิธีใช้งาน (30 ต.ค. 2026) — เว้นแต่ไม่ตรงหัวข้อคู่มือไหนเลย แต่เป็นคำถามข้อมูล ("ขาดเช็คยังไง")
    const hp = HOWTO && !findSerial(q) && HOWTO.parse(q);
    if (hp && (HOWTO.matches(q, zone, IS_ADMIN(u)) || (!dp && !parseRules(q, src).intent))) p = hp;
    else if (dp) p = dp;
    else {
      p = parseRules(q, src);
      const key = phraseKey(q);
      if (!p.intent && key) {
        const l = learnedFor(key);
        if (l && l.active) {
          p.intent = l.intent;
          if (l.intent === "howto") p.q = q;
          if (DAILY && DAILY.INTENTS.includes(l.intent)) p = { ...(DAILY.parse(q + (l.intent === "pmmiss" ? " pm ค้าง" : " ขาดเช็ค"), zone) || {}), intent: l.intent };
        } else {
          // ตอบคำถามที่ระบบถามกลับ ("สถานีไหน?" / "วันไหน?") — ไม่ต้องเรียน
          const pend = ctx.pending;
          if (!(pend && pend.intent && (p.date || p.station))) { logUnknown(q, key, u, ""); return unsureReply(q, key, p, l && l.intent, zone); }
        }
      }
      const pend = ctx.pending;
      if (pend && pend.intent && (!p.intent || p.intent === pend.intent)) {
        p.intent = pend.intent;
        if (!p.date) { p.date = pend.date || null; p.to = pend.to || null; }
        p.station = p.station || pend.station || null;
        if (pend.zone && validZone(pend.zone)) zone = pend.zone;
      }
    }
  }
  if (p.intent === "howto" && HOWTO) return HOWTO.answer(p, zone, IS_ADMIN(u));
  if (DAILY && DAILY.INTENTS.includes(p.intent)) return DAILY.answer(p, p.zone && validZone(p.zone) ? p.zone : zone);
  if (p.intent === "help" || !p.intent) return helpReply(name, zone);
  const s = ZONE_SOURCE[zone];
  if (!s) return noSource(zone);
  if (p.intent === "serial") return s === "sis" ? sisSerialReply(String(p.sn || "").trim().slice(0, 30), zone)
    : serialReply(String(p.sn || "").replace(/\D/g, "").slice(0, 26), zone);
  if (p.intent === "ngserials") return s === "sis" ? sisNgSerialsReply(p, zone) : ngSerialsReply(p, zone);
  if ((p.intent === "yield" || p.intent === "ng" || p.intent === "retest") && p.cut && p.date) {
    // ถามเกิน 7 วัน — ตอบ 7 วันล่าสุดแล้วบอกไว้ (ทีละสถานีทั้งช่วง ถ้ายาวกว่านี้ค้นนานเกิน)
    const out = await answer({ ...body, q: undefined, act: { intent: p.intent, date: p.date, to: p.to, station: p.station, zone } }, u, name);
    return { ...out, lines: [`ถามเป็นช่วงได้สูงสุด ${MAX_DAYS} วัน — แสดง ${MAX_DAYS} วันล่าสุด`, ...(out.lines || [])] };
  }
  if (p.intent === "yield" || p.intent === "ng" || p.intent === "retest") {
    const date = /^\d{4}-\d\d-\d\d$/.test(p.date || "") ? p.date : null;
    const to = date ? rangeTo(date, p.to) : null;
    // Retest ไม่ต้องถามสถานี — ไม่ระบุ = ทุกสถานี
    const station = [...ST[s], "ALL"].includes(p.station) ? p.station : p.intent === "retest" ? "ALL" : null;
    if (!station) return { title: p.intent === "ng" ? "ดู NG ของสถานีไหนครับ?" : "ดู Yield ของสถานีไหนครับ?", chips: stationChips(s, date, p.intent, zone, to), pending: { intent: p.intent, date, to, zone } };
    if (!date) {
      const { latest } = await run(s === "sis" ? "sisSummary" : "summary", s === "sis" ? shiftDay(0) : "0000-00-00");
      return { title: "วันไหนครับ?", lines: ["พิมพ์วันที่ได้เลย เช่น 22/10 หรือ 22 ต.ค."], chips: dateChips(p.intent, station, latest, zone), pending: { intent: p.intent, station, zone } };
    }
    if (s === "sis") return p.intent === "ng" ? sisNgReply(date, station, zone, to) : p.intent === "retest" ? sisRetestReply(date, station, zone, to) : sisYieldReply(date, station, zone, to);
    return p.intent === "ng" ? ngReply(date, station, zone, to) : p.intent === "retest" ? retestReply(date, station, zone, to) : yieldReply(date, station, zone, to);
  }
  return helpReply(name, zone);
}

module.exports = function registerAskV7(app, deps) {
  const { db, USE_SQLITE, reqUser, isAdmin, signName } = deps;
  const canAsk = deps.canAsk || deps.canEdit;
  if (USE_SQLITE && db) {
    db.exec(`CREATE TABLE IF NOT EXISTS ask_phrase (
      phrase TEXT PRIMARY KEY, intent TEXT NOT NULL, voters TEXT NOT NULL DEFAULT '[]',
      approved INTEGER NOT NULL DEFAULT 0, at TEXT)`);
    db.exec(`CREATE TABLE IF NOT EXISTS ask_unknown (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, username TEXT, q TEXT, phrase TEXT, picked TEXT)`);
    mem = { db };
  } else console.log("[ask-v7] ไม่มี SQLite — ตอบได้ แต่ไม่จำคำใหม่");
  if (deps.daily) {
    ZONES = deps.daily;
    DAILY = require("./ask_daily.js")(deps.daily, parseDate);
    // วิธีใช้งานของแต่ละพื้นที่ — อ่านจากคู่มือ WI / Fixture (ask_howto.js · 30 ต.ค. 2026)
    if (deps.daily.zoneSystems) HOWTO = require("./ask_howto.js")(deps.daily);
  }
  IS_ADMIN = (u) => !!(u && isAdmin(u));

  // หน้าเว็บ = วงกลมมุมขวาล่าง (public/askbot.js) ที่ทุกหน้าที่ล็อกอินโหลด — ไม่มีหน้าแยก
  //   หน้างาน: "ให้เป็นเหมือนวงกลม Javis ทางขวาแล้วขึ้นมาให้แชทได้ไหม"
  // ทุกคนที่ล็อกอินด้วยบัญชีจริง (member ขึ้นไป + บัญชี Production) — ผู้เยี่ยมชมไม่ได้ (หน้างาน: "ทุกคนที่ล็อกอินถามได้")
  const gate = (req, res) => {
    const u = reqUser(req);
    if (!u) { res.status(401).json({ error: "กรุณาเข้าสู่ระบบก่อน" }); return null; }
    if (!canAsk(u)) { res.status(403).json({ error: "ผู้เยี่ยมชมถามไม่ได้ — เข้าสู่ระบบด้วยบัญชีของตัวเองก่อน" }); return null; }
    return u;
  };
  // ทักทาย "HI (USER) WELCOME TO (ZONE)" + ตัวอย่างคำถามของพื้นที่นั้น — วงกลมเรียกตอนเข้าหน้า / เปิดแชท
  app.get("/api/ask/hello", (req, res) => {
    const u = gate(req, res); if (!u) return;
    const zone = validZone(String(req.query.zone || "").toUpperCase()) || validZone(u.zone) || "";
    const r = helpReply(signName(u), zone);
    res.json({ ok: true, zone, zoneName: zoneName(zone), source: SRC_NAME[ZONE_SOURCE[zone]] || "", hello: helloTitle(signName(u), zone), ...r });
  });
  app.post("/api/ask", async (req, res) => {
    const u = gate(req, res); if (!u) return;
    const t0 = Date.now();
    try {
      const r = await answer(req.body || {}, u, signName(u));
      res.json({ ok: true, ms: Date.now() - t0, ...r });
    } catch (e) {
      res.json({ ok: false, title: "ค้นไม่สำเร็จ", lines: [e.message], ms: Date.now() - t0 });
    }
  });

  /* ---------- แอดมิน: ดู/ยืนยัน/ลบ คำที่ระบบกำลังเรียน ---------- */
  const adminGate = (req, res) => {
    const u = gate(req, res); if (!u) return null;
    if (!isAdmin(u)) { res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" }); return null; }
    if (!mem) { res.status(503).json({ error: "ไม่มี SQLite — ระบบไม่ได้จำคำใหม่" }); return null; }
    return u;
  };
  app.get("/api/ask/learn", (req, res) => {
    if (!adminGate(req, res)) return;
    const phrases = mem.db.prepare("SELECT phrase, intent, voters, approved, at FROM ask_phrase ORDER BY at DESC LIMIT 200").all()
      .map((r) => { const v = JSON.parse(r.voters || "[]"); return { phrase: r.phrase, intent: r.intent, votes: v.length, approved: r.approved === 1, active: r.approved === 1 || v.length >= LEARN_VOTES, at: r.at }; });
    const unknown = mem.db.prepare("SELECT at, username, q, phrase, picked FROM ask_unknown ORDER BY id DESC LIMIT 100").all();
    res.json({ ok: true, need: LEARN_VOTES, intents: INTENT_NAME, phrases, unknown });
  });
  app.post("/api/ask/learn", (req, res) => {
    if (!adminGate(req, res)) return;
    const { phrase, op, intent } = req.body || {};
    const row = mem.db.prepare("SELECT phrase FROM ask_phrase WHERE phrase = ?").get(String(phrase || ""));
    if (!row) return res.status(404).json({ error: "ไม่พบคำนี้" });
    if (op === "delete") mem.db.prepare("DELETE FROM ask_phrase WHERE phrase = ?").run(row.phrase);
    else if (op === "approve") {
      if (intent && !INTENT_NAME[intent]) return res.status(400).json({ error: "ความหมายไม่ถูกต้อง" });
      if (intent) mem.db.prepare("UPDATE ask_phrase SET intent = ? WHERE phrase = ?").run(intent, row.phrase);
      mem.db.prepare("UPDATE ask_phrase SET approved = 1, at = datetime('now','localtime') WHERE phrase = ?").run(row.phrase);
    } else if (op === "unapprove") mem.db.prepare("UPDATE ask_phrase SET approved = 0 WHERE phrase = ?").run(row.phrase);
    else return res.status(400).json({ error: "ไม่รู้จักคำสั่ง" });
    res.json({ ok: true });
  });
};
module.exports._test = {
  parseRules, parseDate, parseRange, phraseKey, shiftDay, answer, dbPath, sisPath, run,
  setDaily: (d) => { ZONES = d; DAILY = require("./ask_daily.js")(d, parseDate); },
};
