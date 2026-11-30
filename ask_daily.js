// ============ ถามเรื่อง Daily Check / PM ของแต่ละพื้นที่ — ส่วนหนึ่งของวงกลม "ถามข้อมูล" (23 ต.ค. 2026) ============
// หน้างาน: "อันนี้ถามเกี่ยวกับ Daily Check ได้ไหม พวก DATA ที่ถามได้ให้แบ่งเป็น ZONE ZONE ไปนะ"
// ข้อมูลของเว็บเอง (store.records / ใบ PM) — ไม่ใช่ V7 · เรียกจาก ask_v7.js ไม่มี route ของตัวเอง · ดู docs/ask-v7.md
//
// กติกา "ขาดเช็ค" = ตัวเดียวกับ Dashboard (GET /api/dashboard/board · public/CLAUDE.md "ตาราง วันที่ยังไม่ได้เช็ค"):
//   ⚠ วันนี้ไม่นับว่าขาด (ยังเช็คทัน) · ⚠ ไม่นับก่อนใบแรกของเครื่องนั้น (เครื่องเพิ่งเข้าระบบ) · เครื่องที่ซ่อนไม่นับ
//   ใบ "-" ทุกข้อที่หัวหน้า Approve − (dashFill) นับว่าเช็คแล้ว เหมือน Dashboard
// วันที่ของใบ Daily = วันตามปฏิทินที่ช่างเลือก (ไม่ใช่วันกะ 07:00 แบบ V7)

const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const calDay = (back = 0) => { const d = new Date(); d.setDate(d.getDate() - back); return ymd(d); };
const showDate = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ""); return m ? `${+m[3]}/${+m[2]}` : s; };
const monLabel = (y, m) => `${TH_MON[m - 1]} ${y + 543}`;
const chip = (label, act) => ({ label, act });
const DAILY_INTENTS = ["dmiss", "dng", "dappr", "pmmiss"];

module.exports = function makeDaily(D, parseDate) {
  // D = { machines(zone), records(), pmMachines(zone), pmRecords(), zones(), zoneName(code), hasNG(r) }

  /* ---------- อ่านคำถาม ---------- */
  function parseMonth(t) {
    const now = new Date();
    if (/เดือนนี้|this month/i.test(t)) return { y: now.getFullYear(), m: now.getMonth() + 1 };
    if (/เดือนที่แล้ว|เดือนก่อน|last month/i.test(t)) { const d = new Date(now.getFullYear(), now.getMonth() - 1, 1); return { y: d.getFullYear(), m: d.getMonth() + 1 }; }
    // ชื่อเดือนไทยที่ไม่มีเลขวันนำหน้า = ทั้งเดือน ("ต.ค." / "ตุลาคม")
    const full = ["มกรา", "กุมภา", "มีนา", "เมษา", "พฤษภา", "มิถุนา", "กรกฎา", "สิงหา", "กันยา", "ตุลา", "พฤศจิกา", "ธันวา"];
    for (let i = 0; i < 12; i++) {
      const re = new RegExp(`(?<!\\d\\s*)(?:${TH_MON[i].replace(/\./g, "\\.?")}|${full[i]}\\S*)`);
      if (re.test(t)) { let y = now.getFullYear(); if (i + 1 > now.getMonth() + 1) y--; return { y, m: i + 1 }; }
    }
    return null;
  }
  function findMachine(t, zone) {
    const low = String(t || "").toLowerCase();
    let best = null;
    for (const m of D.machines(zone)) {
      for (const k of [m.name, m.code]) {
        const s = String(k || "").toLowerCase().trim();
        if (s.length >= 3 && low.includes(s) && (!best || s.length > best.len)) best = { code: m.code, name: m.name, len: s.length };
      }
    }
    return best;
  }
  function parse(text, zone) {
    const t = String(text || "").slice(0, 300);
    let intent = null;
    // "ใบเช็คประจำเดือนเช็คยัง" (หน้างานถามมาแบบนี้ 23 ต.ค. 2026) = ใบ PM ประจำเดือน · "เข็ค" = พิมพ์ผิดที่เจอจริง
    if (/\bpm\b|ประจำเดือน|รายเดือน|monthly/i.test(t) && /ค้าง|ยัง|ไม่ได้ทำ|ครบ|เหลือ|เสร็จ|เช็ค|เข็ค/.test(t)) intent = "pmmiss";
    else if (/รออนุมัติ|ยังไม่อนุมัติ|ยังไม่ได้อนุมัติ|ยังไม่ approve|รอ approve/i.test(t)) intent = "dappr";
    else if (/ไม่(ได้)?เช็ค|ขาดเช็ค|ยังไม่เช็ค|ลืมเช็ค|เช็คครบ|ขาดกี่วัน|daily.*(ขาด|ครบ)|(ขาด|ครบ).*daily/i.test(t)) intent = "dmiss";
    else if (/(ใบ|เช็ค|daily|ข้อ).*(\bng\b|\bx\b|ผิดปกติ)|(\bng\b|\bx\b|ผิดปกติ).*(ใบ|เช็ค|daily)/i.test(t)) intent = "dng";
    if (!intent) return null;
    const day = parseDate(t, calDay);
    const mo = day ? null : parseMonth(t);
    const mc = findMachine(t, zone);
    return { intent, date: day, y: mo && mo.y, m: mo && mo.m, machine: mc && mc.code };
  }

  /* ---------- ข้อมูล ---------- */
  function scope(zone) {
    const mcs = D.machines(zone);
    const codes = new Set(mcs.map((m) => m.code));
    const recs = D.records().filter((r) => codes.has(r.machine));
    const first = {}, byDay = {};
    recs.forEach((r) => {
      if (!first[r.machine] || r.date < first[r.machine]) first[r.machine] = r.date;
      (byDay[r.machine] = byDay[r.machine] || new Set()).add(r.date);
    });
    return { mcs, recs, first, byDay };
  }
  const daysOf = (y, m) => { const n = new Date(y, m, 0).getDate(); return Array.from({ length: n }, (_, i) => `${y}-${pad(m)}-${pad(i + 1)}`); };

  function zoneAsk(p) {
    return { title: "พื้นที่ไหนครับ?", chips: D.zones().map((z) => chip(z.name, { ...p, zone: z.code })), pending: { ...p } };
  }

  function dmiss(p, zone) {
    const zn = D.zoneName(zone), today = calDay(0);
    const { mcs, first, byDay } = scope(zone);
    if (!mcs.length) return { title: `${zn} ยังไม่มีเครื่องที่เช็ค Daily` };
    if (!mcs.some((m) => first[m.code])) return { title: `${zn} ยังไม่มีเครื่องไหนเคยบันทึกใบ Daily เลย (${mcs.length} เครื่อง)`,
      lines: ["นับขาดเช็คตั้งแต่ใบแรกของแต่ละเครื่อง — ยังไม่มีใบ = ยังไม่เริ่มนับ (กติกาเดียวกับ Dashboard)"] };
    // วันเดียว
    if (p.date) {
      const list = mcs.filter((m) => first[m.code] && first[m.code] <= p.date && !(byDay[m.code] || new Set()).has(p.date));
      const never = mcs.filter((m) => !first[m.code]).length;
      const isToday = p.date === today;
      return {
        title: `${zn} วันที่ ${showDate(p.date)} — ${isToday ? "ยังไม่เช็ค" : "ไม่ได้เช็ค"} ${list.length} จาก ${mcs.length - never} เครื่อง`,
        lines: [isToday ? "วันนี้ยังเช็คทัน — ยังไม่นับว่าขาด" : "", never ? `ไม่นับ ${never} เครื่องที่ยังไม่เคยมีใบเลย` : ""].filter(Boolean),
        tables: list.length ? [{ head: ["เครื่อง", "เช็คล่าสุด"], rows: list.slice(0, 60).map((m) => {
          const last = [...(byDay[m.code] || [])].filter((d) => d < p.date).sort().pop();
          return [m.name, last ? showDate(last) : "-"];
        }) }] : [],
        notes: list.length > 60 ? [`แสดง 60 จาก ${list.length} เครื่อง`] : [],
        chips: [chip("ขาดเช็คเดือนนี้", { intent: "dmiss", zone }), chip("ใบที่มี NG เดือนนี้", { intent: "dng", zone })],
      };
    }
    const now = new Date(), y = p.y || now.getFullYear(), m = p.m || now.getMonth() + 1;
    const days = daysOf(y, m).filter((d) => d < today);     // นับถึงเมื่อวาน
    const missOf = (code) => days.filter((d) => first[code] && d >= first[code] && !(byDay[code] || new Set()).has(d));
    // เครื่องเดียว
    if (p.machine) {
      const mc = mcs.find((x) => x.code === p.machine);
      if (!mc) return { title: "ไม่พบเครื่องนี้ในพื้นที่ " + zn };
      if (!first[mc.code]) return { title: `${mc.name} ยังไม่เคยมีใบ Daily เลย` };
      const miss = missOf(mc.code);
      const todayDone = (byDay[mc.code] || new Set()).has(today);
      return {
        title: `${mc.name} — ${monLabel(y, m)} ขาดเช็ค ${miss.length} วัน`,
        lines: [miss.length ? "วันที่ขาด: " + miss.map(showDate).join(", ") : "ไม่ขาดเลย ✓",
          y === now.getFullYear() && m === now.getMonth() + 1 ? (todayDone ? "วันนี้เช็คแล้ว ✓" : "วันนี้ยังไม่เช็ค (ยังเช็คทัน)") : ""].filter(Boolean),
      };
    }
    // ทั้งพื้นที่
    const rows = mcs.filter((x) => first[x.code]).map((x) => ({ x, miss: missOf(x.code) })).filter((r) => r.miss.length)
      .sort((a, b) => b.miss.length - a.miss.length);
    const never = mcs.filter((x) => !first[x.code]);
    const isCur = y === now.getFullYear() && m === now.getMonth() + 1;
    const notToday = isCur ? mcs.filter((x) => first[x.code] && !(byDay[x.code] || new Set()).has(today)).length : 0;
    const total = rows.reduce((a, r) => a + r.miss.length, 0);
    const fmtDays = (arr) => (arr.length > 8 ? arr.slice(0, 8).map(showDate).join(", ") + ` … (+${arr.length - 8})` : arr.map(showDate).join(", "));
    return {
      title: `${zn} — ${monLabel(y, m)} ขาดเช็ค Daily ${rows.length} เครื่อง (รวม ${total} วัน)`,
      lines: [rows.length ? "" : "ทุกเครื่องเช็คครบ ✓", isCur ? `วันนี้ยังไม่เช็ค ${notToday} เครื่อง (ยังเช็คทัน ไม่นับว่าขาด)` : ""].filter(Boolean),
      tables: rows.length ? [{ head: ["เครื่อง", "ขาด (วัน)", "วันที่ขาด"], num: [1], rows: rows.slice(0, 40).map((r) => [
        { text: r.x.name, act: { intent: "dmiss", zone, machine: r.x.code, y, m } }, String(r.miss.length), fmtDays(r.miss)]) }] : [],
      notes: [rows.length > 40 ? `แสดง 40 จาก ${rows.length} เครื่อง` : "",
        "นับถึงเมื่อวาน · ไม่นับก่อนใบแรกของเครื่อง · กติกาเดียวกับ Dashboard · กดชื่อเครื่องเพื่อดูวันที่ขาดทั้งหมด",
        never.length ? `ยังไม่เคยมีใบเลย ${never.length} เครื่อง: ${never.slice(0, 6).map((x) => x.name).join(", ")}${never.length > 6 ? " …" : ""}` : ""].filter(Boolean),
      chips: [chip("วันนี้เครื่องไหนยังไม่เช็ค", { intent: "dmiss", zone, date: today }), chip("ใบที่มี NG เดือนนี้", { intent: "dng", zone }),
        chip("PM เดือนนี้ค้าง", { intent: "pmmiss", zone })],
    };
  }

  function dng(p, zone) {
    const zn = D.zoneName(zone), now = new Date();
    const { mcs, recs } = scope(zone);
    const name = Object.fromEntries(mcs.map((m) => [m.code, m.name]));
    let from, to, label;
    if (p.date) { from = to = p.date; label = `วันที่ ${showDate(p.date)}`; }
    else { const y = p.y || now.getFullYear(), m = p.m || now.getMonth() + 1; from = `${y}-${pad(m)}-01`; to = `${y}-${pad(m)}-31`; label = monLabel(y, m); }
    const list = recs.filter((r) => r.date >= from && r.date <= to && D.hasNG(r) && (!p.machine || r.machine === p.machine))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return {
      title: `${zn} — ${label} ใบ Daily ที่มี NG ${list.length} ใบ`,
      tables: list.length ? [{ head: ["วันที่", "เครื่อง", "ข้อที่ NG", "ผู้ตรวจ"], rows: list.slice(0, 40).map((r) => [
        showDate(r.date), name[r.machine] || r.machine,
        (r.items || []).filter((i) => i.result === "X").map((i) => `ข้อ ${i.no}${i.item ? " " + String(i.item).slice(0, 40) : ""}`).join(" · "),
        r.operator || r.created_by || "-"]) }] : [],
      notes: list.length > 40 ? [`แสดง 40 ใบล่าสุดจาก ${list.length}`] : [],
      chips: [chip("ขาดเช็คเดือนนี้", { intent: "dmiss", zone })],
    };
  }

  function dappr(p, zone) {
    const zn = D.zoneName(zone), now = new Date();
    const { mcs, recs } = scope(zone);
    const y = p.y || now.getFullYear(), m = p.m || now.getMonth() + 1, from = `${y}-${pad(m)}-01`, to = `${y}-${pad(m)}-31`;
    const by = {};
    recs.filter((r) => r.date >= from && r.date <= to && !r.approved_by).forEach((r) => { (by[r.machine] = by[r.machine] || []).push(r.date); });
    const rows = mcs.filter((x) => by[x.code]).map((x) => [x.name, String(by[x.code].length), showDate(by[x.code].sort()[0])])
      .sort((a, b) => +b[1] - +a[1]);
    const total = rows.reduce((a, r) => a + +r[1], 0);
    return {
      title: `${zn} — ${monLabel(y, m)} ใบ Daily รอหัวหน้าอนุมัติ ${total} ใบ`,
      tables: rows.length ? [{ head: ["เครื่อง", "รออนุมัติ (ใบ)", "เก่าสุด"], num: [1], rows: rows.slice(0, 40) }] : [],
      lines: rows.length ? [] : ["อนุมัติครบแล้ว ✓"],
    };
  }

  function pmmiss(p, zone) {
    const zn = D.zoneName(zone), now = new Date();
    const y = p.y || now.getFullYear(), m = p.m || now.getMonth() + 1;
    const mcs = D.pmMachines(zone);
    if (!mcs.length) return { title: `${zn} ยังไม่มีเครื่อง PM` };
    const recs = D.pmRecords().filter((r) => +r.year === y && +r.month === m);
    const recOf = (code) => recs.find((r) => r.machine === code);
    const none = [], wait = [];
    let done = 0;
    mcs.forEach((x) => { const r = recOf(x.code); if (!r) none.push(x.name); else if (!r.approved_by) wait.push(x.name); else done++; });
    return {
      title: `${zn} — PM ${monLabel(y, m)}: ยังไม่ทำ ${none.length} · รออนุมัติ ${wait.length} · อนุมัติแล้ว ${done} (จาก ${mcs.length})`,
      tables: [none.length ? { caption: "ยังไม่ทำ", head: ["เครื่อง"], rows: none.slice(0, 40).map((n) => [n]) } : null,
        wait.length ? { caption: "ทำแล้ว รออนุมัติ", head: ["เครื่อง"], rows: wait.slice(0, 40).map((n) => [n]) } : null].filter(Boolean),
      notes: ["\"ทำแล้ว\" = มีใบ PM ของเดือนนั้นแล้ว — ทำครบทุกข้อหรือยังดูได้ที่หน้า PM"],
    };
  }

  function answer(p, zone) {
    if (!zone || !D.zoneName(zone, true)) return zoneAsk(p);
    if (p.intent === "dmiss") return dmiss(p, zone);
    if (p.intent === "dng") return dng(p, zone);
    if (p.intent === "dappr") return dappr(p, zone);
    if (p.intent === "pmmiss") return pmmiss(p, zone);
    return null;
  }
  const examples = (zone) => [chip("ขาดเช็คเดือนนี้", { intent: "dmiss", zone }), chip("วันนี้เครื่องไหนยังไม่เช็ค", { intent: "dmiss", zone, date: calDay(0) }),
    chip("PM เดือนนี้ค้าง", { intent: "pmmiss", zone })];
  return { parse, answer, examples, INTENTS: DAILY_INTENTS };
};
module.exports.DAILY_INTENTS = DAILY_INTENTS;
