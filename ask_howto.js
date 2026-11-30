// ============ ถาม "วิธีใช้งาน" ของแต่ละพื้นที่ — ส่วนหนึ่งของวงกลม Jarvis (30 ต.ค. 2026) ============
// หน้างาน: "ทำให้ Javis สามารถบอกวิธีใช้ในแต่ละ ZONE ของทุก ZONE เลยจะได้รู้วิธีการใช้งาน"
// เนื้อหามาจากคู่มือที่มีอยู่แล้ว **ไม่เขียนซ้ำที่นี่** — แก้ข้อความที่ต้นทางที่เดียว Jarvis ได้ตามทันที (หลังรีสตาร์ท):
//   wi_content.js     = WI ตามฟอร์มโรงงาน (Daily/PM · Line Stop · OEE · Setup · Spare · ESP32 · EA8 · แอดมิน · เซิร์ฟเวอร์)
//   manual_content.js = คู่มือ Fixture (FIXTURE / BOSCH — KOITO ใช้หน้าเดียวกับ FIXTURE)
// ระบบไหนมีในพื้นที่ไหน = z.systems ของ ZONES ใน server.js (ตัวเดียวกับการ์ดหน้าแรกของพื้นที่)
// เรียกจาก ask_v7.js ไม่มี route ของตัวเอง · ดู docs/ask-v7.md หัวข้อ "วิธีใช้งาน"
const { BOOKS } = require("./wi_content.js");
const { MANUALS } = require("./manual_content.js");

const chip = (label, act) => ({ label, act });
// ป้ายสั้นของแต่ละเล่ม + คำที่บอกว่าถามเรื่องเล่มนั้น
const BOOK = {
  daily: { label: "Daily Check · PM", kw: /daily|เดลี่|ใบเช็ค|เช็คเครื่อง|ตรวจเช็ค|\bpm\b|พีเอ็ม|approve|อนุมัติ|ปฏิทิน|export|ส่งออก|\bqr\b|คิวอาร์|บันทึกการตรวจ/i },
  ls: { label: "Line Stop หยุดไลน์", kw: /line ?stop|ไลน์สต็อป|หยุดไลน์|ไลน์หยุด|เครื่องหยุด|สาเหตุ|plan ?st|downtime/i },
  oee: { label: "OEE", kw: /oee|โออีอี/i },
  setup: { label: "ใบขอ Setup", kw: /set ?up|เซ็ตอัพ|เซ็ทอัพ|เซตอัพ|เปลี่ยนรุ่น|change ?model|master|มาสเตอร์|รับงาน|ตรวจรับ|หลังใช้/i },
  esp: { label: "ปุ่มสถานะช่าง · Buzzer", kw: /buzzer|บัซเซอร์|บัสเซอร์|ปุ่มสถานะ|esp ?32|ไฟสถานะ|ปุ่มที่โต๊ะ/i },
  spare: { label: "อะไหล่ Spare Part", kw: /spare|สแปร์|อะไหล่|เบิก|สั่งซื้อ|รับเข้า|คลัง|สต็อก|stock/i },
  fixture: { label: "ตรวจเช็ค Fixture", kw: /fixture|ฟิกเจอร์|ฟิกซ์เจอร์|jig|จิ๊ก/i },
  ea8: { label: "EA8 Config Tool", kw: /ea8|อีเอ8/i },
  adm: { label: "บัญชีผู้ใช้ · สิทธิ์", kw: /สมัคร|บัญชี|ผู้ใช้|\buser|สิทธิ์|รหัสผ่าน|password|ลืมรหัส|รีเซ็ต|supervisor|แอดมิน|admin/i },
  srv: { label: "ดูแลเซิร์ฟเวอร์", kw: /เซิร์ฟเวอร์|เซิฟเวอร์|server|รีสตาร์ท|restart|เว็บล่ม|เข้าเว็บไม่ได้|เว็บเข้าไม่ได้|สำรองข้อมูล|backup|กู้ข้อมูล/i },
  rs: { label: "Line Stop ROBOT SOLDERING", kw: /line ?stop|ไลน์สต็อป|หยุดไลน์|เครื่องหยุด|แจ้งซ่อม|downtime|ซ่อม/i },
};
// หัวข้อย่อยในเล่ม — คำที่ชี้ไปหัวข้อนั้น (จับจากชื่อหัวข้อใน WI · ไม่เจอ = ไม่ได้คะแนนเพิ่ม ไม่พัง)
const SEC_KW = [
  ["daily", "เข้าระบบ", /เข้าระบบ|login|ล็อกอิน|ล๊อกอิน|dashboard|แดชบอร์ด|เริ่ม/i],
  ["daily", "บันทึก Daily", /บันทึก|กรอก|ติ๊ก|แก้ใบ|ลบใบ|รูป|ถ่าย|กล้อง|ไม่มีสิทธิ์/i],
  ["daily", "PM", /\bpm\b|พีเอ็ม|ปฏิทิน|export|ส่งออก|excel/i],
  ["daily", "อนุมัติ", /อนุมัติ|approve|เซ็น|supervisor/i],
  ["setup", "Production ขอ", /ขอ|production|โปรดักชั่น|ยกเลิก|ส่งคำขอ/i],
  // WI-06 เขียนใหม่ 31 ต.ค. 2026: หัวข้อ 2 = "ช่างเช็คหลังใช้ · รับงาน · กรอกผล Setup" · หัวข้อ 3 = "เริ่มผลิต · จบการผลิต · แก้ข้อมูล" (ตรวจรับอัตโนมัติ)
  ["setup", "รับงาน", /รับงาน|กรอกผล|master|มาสเตอร์|ช่าง|program|โปรแกรม|หลังใช้|after/i],
  ["setup", "จบการผลิต", /ตรวจรับ|เริ่มผลิต|ตีกลับ|จบการผลิต|ใบจริง|excel|พิมพ์|แก้ข้อมูล|แก้ไขใบ|ผู้ดูแล|แอดมิน|admin/i],
  ["spare", "เบิก", /ค้น|เบิก|เพิ่มอะไหล่|สแกน/i],
  ["spare", "สั่งซื้อ", /สั่ง|รับเข้า|ประวัติ|ยกเลิก/i],
  ["ls", "ใส่สาเหตุ", /สาเหตุ|ใส่|บันทึกหยุด|ใส่เวลาเอง/i],
  ["ls", "Plan Start", /plan|ข้ามวัน|แผน/i],
  ["ls", "Export", /export|csv|แก้|ลบ/i],
  ["oee", "อ่านหน้า", /อ่าน|ดู|ความหมาย/i],
  ["oee", "รายเดือน", /รายเดือน|เดือน|ผิดปกติ/i],
  ["adm", "พนักงานใหม่", /สมัคร|พนักงานใหม่|คนใหม่|อนุมัติผู้ใช้/i],
  ["adm", "ลืมรหัส", /ลืมรหัส|รีเซ็ต|ลบผู้ใช้|รหัสผ่าน/i],
  ["adm", "มอบสิทธิ์", /มอบสิทธิ์|supervisor/i],
  ["adm", "ตรวจย้อนหลัง", /ประวัติ|ย้อนหลัง|ตั้งค่า/i],
  ["srv", "เช็คว่า", /เช็ค|ปกติ|ทำงาน/i],
  ["srv", "รีสตาร์ท", /รีสตาร์ท|restart|ค้าง|เข้าไม่ได้|ล่ม/i],
  ["srv", "สำรอง", /สำรอง|กู้|backup/i],
  ["esp", "ใช้งานปุ่ม", /ใช้|กด/i],
  ["esp", "แก้ปัญหา", /ไม่ร้อง|ไม่ติด|ไม่ดัง|ปัญหา|เสีย/i],
  ["esp", "WiFi", /wifi|ไวไฟ|ลงโปรแกรม/i],
  ["fixture", "เข้าสู่ระบบ", /เข้าระบบ|เข้าสู่ระบบ|login|ล็อกอิน/i],
  ["fixture", "กรอกผล", /เช็ค|กรอก|ตรวจ|บันทึก/i],
  ["fixture", "เปิดใบเช็ค", /เปิดใบ|qr|คิวอาร์|รหัสเข้า|สแกน/i],
  ["fixture", "อนุมัติ", /อนุมัติ|approve/i],
];
const HOWTO_W = /วิธี|ยังไง|ยังงัย|อย่างไร|ทำไง|ทำงัย|ใช้ไง|ใช้งาน|ใช้ยังไง|how ?to|สอน|คู่มือ|ขั้นตอน|manual|\bwi\b/i;
const clean = (t) => String(t || "").replace(/^\s*-\s*/, "").trim();

// ---------- หัวข้อทั้งหมด (สร้างครั้งเดียวตอนโหลด) ----------
const TOPICS = [];   // { id, book, title, forWho, lines[] }
for (const b of BOOKS) {
  if (!BOOK[b.key]) continue;
  (b.sections || []).forEach((s, i) => {
    const lines = [];
    for (const st of s.steps || []) {
      [].concat(st.t || []).forEach((l) => { const c = clean(l); if (c) lines.push(c); });
      if (st.caution && clean(st.caution) && clean(st.caution) !== "-") lines.push("⚠ " + clean(st.caution));
    }
    TOPICS.push({ id: `${b.key}.${i}`, book: b.key, title: s.t, forWho: b.forWho || "", lines });
  });
}
// Fixture: ทีละขั้นของคู่มือ (FIXTURE / BOSCH) — KOITO ใช้ชุดของ FIXTURE
function fixtureTopics(key) {
  const m = MANUALS.find((x) => x.key === key);
  return m ? m.steps.map((st, i) => ({ id: `fx-${key}.${i}`, book: "fixture", title: st.t, forWho: "ช่าง / หัวหน้า",
    lines: [...(st.b || []).map((l) => l.replace(/ — \S+ มี \d+ ตัว/, "")), ...(st.n ? ["💡 " + st.n] : [])] })) : [];
}
TOPICS.push(...fixtureTopics("fixture"), ...fixtureTopics("bosch"));
// ROBOT SOLDERING แจ้งเครื่องหยุด — คนละหน้าตากับ Line Stop ของ AUTOMATION (WI-04 ไม่ครอบคลุม) · ที่มา: docs/line-stop.md
TOPICS.push({ id: "rs.0", book: "rs", title: "แจ้งเครื่องหยุด (Production + ช่างในใบเดียว)", forWho: "Production / ช่าง", lines: [
  "เปิดหน้าแรกของพื้นที่ ROBOT SOLDERING → การ์ด 🛑 LINE STOP (ฝ่าย PRODUCTION ก็เห็น)",
  "แถบบน = เลือกเครื่อง (ทุกเครื่อง หรือทีละเครื่อง) · ตัวเลขมุม = ใบที่ช่างยังไม่ปิดงาน",
  "(Production) กดแจ้ง → เลือกเครื่อง · เวลาแจ้ง · Model · ปัญหาที่พบ (แตะปุ่มอาการได้หลายอัน) · ผู้แจ้ง → บันทึก — ส่วนช่างเว้นว่างไว้ได้",
  "ใบขึ้นแถวสีส้ม \"รอช่าง\"",
  "(ช่าง) เปิดแถวเดิม → ใส่เลขพนักงาน (ระบบขึ้นชื่อให้) · เวลาเริ่มซ่อม → แถวเป็นสีฟ้า \"กำลังซ่อม\"",
  "ซ่อมเสร็จ: ใส่เวลาซ่อมเสร็จ + การแก้ปัญหา (+ จำนวนที่ใช้งาน Iron) → บันทึก = แถวสีเขียว",
  "⚠ เลขพนักงานที่ระบบไม่รู้จัก = บันทึกไม่ได้ · ปิดงานต้องกรอกการแก้ปัญหา",
  "Export: ได้ไฟล์ CSV คอลัมน์ตามใบ DOWNTIME RECORD จริง เลือกทีละเครื่องหรือทั้งหมด",
] });

// ---------- พื้นที่ → เล่มที่ใช้ ----------
const SYS_BOOKS = { daily: ["daily"], spare: ["spare"], setup: ["setup", "esp"], linestop: ["ls"], oee: ["oee"], fixture: ["fixture"] };
const NO_BOOK = { shift: "Shift Change Meeting", revision: "Revision Log", monitor: "Monitor ผังไลน์" };
module.exports = function makeHowto(Z) {
  // Z = { zoneName(code), zoneSystems(code) → [..] | null (null = ทุกระบบ), zoneList() → [{code,name}] }
  function booksOf(zone, admin) {
    const sys = Z.zoneSystems(zone) || Object.keys(SYS_BOOKS);
    let out = [];
    for (const s of sys) for (const b of SYS_BOOKS[s] || []) if (!out.includes(b)) out.push(b);
    if (zone === "ROBOT_SOLDERING") out = out.map((b) => (b === "ls" ? "rs" : b));
    if (/^AUTOMATION/.test(zone || "")) out.push("ea8");
    out.push("adm");
    if (admin) out.push("srv");
    return out;
  }
  function topicsOf(zone, admin) {
    const bs = booksOf(zone, admin);
    const fx = zone === "BOSCH" ? "fx-bosch." : "fx-fixture.";
    return TOPICS.filter((t) => bs.includes(t.book) && (t.book !== "fixture" || t.id.startsWith(fx)));
  }
  const showTitle = (t, zone) => (zone === "KOITO" ? t.replace(/พื้นที่ FIXTURE/g, "พื้นที่ KOITO") : t);
  const zoneChip = (zone) => chip(`📘 วิธีใช้งานทั้งหมดของ ${Z.zoneName(zone)}`, { intent: "howto", zone });

  // คะแนน: ตรงเล่ม 3 · ตรงหัวข้อ 2 (เฉพาะเมื่อตรงเล่มด้วย — "วิธีใช้งาน" เฉย ๆ เคยไปโดน "ใช้งานปุ่ม" ของ Buzzer) · คำในชื่อหัวข้อ 1 ต่อคำ
  function match(q, zone, admin) {
    const t = String(q || "").toLowerCase();
    let best = null, bestBook = null;
    for (const tp of topicsOf(zone, admin)) {
      const bk = BOOK[tp.book].kw.test(t) ? 3 : 0;
      const sk = bk && SEC_KW.some(([b, ti, re]) => b === tp.book && tp.title.includes(ti) && re.test(t)) ? 2 : 0;
      const fr = tp.title.toLowerCase().split(/[\s·—\-/,()“”"]+/).filter((w) => w.length >= 3 && t.includes(w)).length;
      // เสมอกัน = เล่มที่เจาะจงกว่าชนะ (คำของ Daily กว้างสุด — "fixture อนุมัติยังไง" ต้องได้ของ Fixture)
      const sc = bk + sk + fr + (bk && tp.book !== "daily" ? 0.5 : 0);
      if (bk && (!bestBook || bk > bestBook.sc)) bestBook = { book: tp.book, sc: bk };
      if (sc && (!best || sc > best.sc)) best = { tp, sc, sec: sk + fr };
    }
    if (best && best.sec) return { topic: best.tp };
    if (bestBook) return { book: bestBook.book };
    return null;
  }

  function topicReply(tp, zone, admin) {
    const sib = topicsOf(zone, admin).filter((x) => x.book === tp.book && x.id !== tp.id);
    return {
      title: `📘 ${BOOK[tp.book].label} — ${showTitle(tp.title, zone)}`,
      lines: [...(tp.forWho ? [`สำหรับ: ${tp.forWho}`] : []), ...tp.lines.map((l) => (/^[⚠💡]/u.test(l) ? showTitle(l, zone) : "• " + showTitle(l, zone)))],
      chips: [...sib.slice(0, 8).map((x) => chip(showTitle(x.title, zone), { intent: "howto", topic: x.id, zone })), zoneChip(zone)],
    };
  }
  function bookReply(book, zone, admin) {
    const ts = topicsOf(zone, admin).filter((x) => x.book === book);
    if (ts.length === 1) return topicReply(ts[0], zone, admin);
    return {
      title: `📘 วิธีใช้ ${BOOK[book].label} — เลือกหัวข้อ`,
      lines: ts.map((x, i) => `${i + 1}. ${showTitle(x.title, zone)}`),
      chips: [...ts.map((x) => chip(showTitle(x.title, zone), { intent: "howto", topic: x.id, zone })), zoneChip(zone)],
    };
  }
  function zoneReply(zone, admin) {
    const bs = booksOf(zone, admin);
    const sys = Z.zoneSystems(zone) || [];
    const miss = sys.filter((s) => NO_BOOK[s]).map((s) => NO_BOOK[s]);
    return {
      title: `📘 วิธีใช้งาน — ${Z.zoneName(zone)}`,
      lines: ["พื้นที่นี้มีระบบ: " + bs.filter((b) => !["adm", "srv"].includes(b)).map((b) => BOOK[b].label).join(" · "),
        "กดหัวข้อด้านล่าง หรือพิมพ์ถามได้เลย เช่น \"บันทึก Daily ยังไง\" · \"เบิกอะไหล่ยังไง\" · \"อนุมัติยังไง\"",
        ...(miss.length ? [`${miss.join(" · ")} ยังไม่มีคู่มือในระบบ — ถามหัวหน้าพื้นที่`] : [])],
      chips: [...bs.map((b) => chip(BOOK[b].label, { intent: "howto", book: b, zone })),
        chip("🗺️ วิธีใช้งานพื้นที่อื่น", { intent: "howto", zones: 1, zone })],
    };
  }
  function zonesReply(zone) {
    return { title: "📘 ดูวิธีใช้งานของพื้นที่ไหนครับ?",
      chips: Z.zoneList().map((z) => chip(z.name, { intent: "howto", zone: z.code })) };
  }

  return {
    // คำถามแบบ "…ยังไง / วิธี… / คู่มือ" — ไม่ใช่ = null (ให้ตัวอื่นตอบ)
    parse(q) {
      if (!HOWTO_W.test(String(q || ""))) return null;
      return { intent: "howto", q: String(q).slice(0, 300) };
    },
    answer(p, zone, admin) {
      if (p.zones) return zonesReply(zone);
      if (p.topic) {
        const tp = topicsOf(zone, admin).find((x) => x.id === p.topic);
        if (tp) return topicReply(tp, zone, admin);
      }
      if (p.book && BOOK[p.book] && booksOf(zone, admin).includes(p.book)) return bookReply(p.book, zone, admin);
      if (p.q) {
        const m = match(p.q, zone, admin);
        if (m && m.topic) return topicReply(m.topic, zone, admin);
        if (m && m.book) return bookReply(m.book, zone, admin);
      }
      return zoneReply(zone, admin);
    },
    matches: (q, zone, admin) => !!match(q, zone, admin),
    zoneChip,
  };
};
