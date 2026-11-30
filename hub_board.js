// ============ หน้ารวมทุกพื้นที่ /hub — Line Stop + Setup ทุกพื้นที่ในหน้าเดียว (25 พ.ย. 2026) ============
// หน้างาน: "ในทุก ZONE เพิ่ม ZONE ใหม่มา คือ รวม ทุก LINE STOP และ SETUP ทำให้เราสามารถเลือกที่จะให้แสดง ZONE ที่อยากเห็นได้เหมือนติดดาว
//          เมื่อมีการขอ หรือ LINE STOP ถ้าติดดาวไว้ก็จะขึ้นแจ้งเตือนให้อย่างชัดเจนว่ามาจาก ZONE ไหน ทำ DASHBOARD ไว้ด้วย
//          ... เวลาคนนึงต้องดูหลาย ZONE มันจะได้ไม่เสียเวลาไปดู ZONE อื่นๆ ดูแค่หน้านี้หน้าเดียว
//          ทำให้มี บอกด้วยว่า ใครไปไหนกำลังทำอะไรอยู่คล้าย MONITOR ... ไว้ทางขวาเป็นหัวตัวการ์ตูน"
// อ่านอย่างเดียว ไม่เขียนอะไร — รวมของที่โมดูลอื่นมีอยู่แล้ว:
//   line_stop.js hubStops() · setup_req.js hubSetups() · monitor.js workAll() (ใครเปิดใบ Daily/PM เครื่องไหน) · presence (ใครเปิดเว็บอยู่)
// ติดดาว = เก็บในเบราว์เซอร์ของเครื่องนั้น (localStorage hub_stars) ไม่ใช่ของบัญชี — จอรวมของแต่ละโต๊ะตั้งเองได้ ไม่ต้องล็อกอิน
// รูปหัวการ์ตูน: ไม่มีไฟล์ = หน้าเว็บวาด SVG เอง · วางไฟล์ public/hub_img/<ชนิด>.png (fix/setup/daily/pm/online) = ใช้รูปนั้นแทน · ดู docs/hub.md
const fs = require("fs");
const path = require("path");

const IMG_DIR = path.join(__dirname, "public", "hub_img");
const KINDS = ["fix", "setup", "daily", "pm", "night", "online"];

module.exports = function registerHub(app, deps) {
  // เวลาของ line_stop เป็นเวลาท้องถิ่น "YYYY-MM-DD HH:MM:SS" ส่วน setup เป็น ISO — ส่งเป็น ISO ทั้งหมด หน้าเว็บคิดเวลาเดินทีเดียว
  const iso = (s) => { if (!s) return ""; const d = new Date(/T/.test(s) ? s : String(s).replace(" ", "T")); return isNaN(d) ? "" : d.toISOString(); };
  let imgs = {}, imgsAt = 0;
  const hubImgs = () => {
    if (Date.now() - imgsAt < 60e3) return imgs;
    imgsAt = Date.now(); imgs = {};
    try {
      fs.readdirSync(IMG_DIR).forEach((f) => {
        const m = /^([a-z]+)\.(png|jpe?g|webp|svg)$/i.exec(f);
        if (m && KINDS.includes(m[1].toLowerCase())) imgs[m[1].toLowerCase()] = "/hub_img/" + f;
      });
    } catch { /* ไม่มีโฟลเดอร์ = วาด SVG */ }
    return imgs;
  };

  app.get("/hub", (req, res) => res.sendFile(path.join(__dirname, "public", "hub.html")));

  /* ===== Dashboard รวมทุกพื้นที่ (27 พ.ย. 2026 หน้างาน: "ในหน้า ALL AREA ให้มี DASHBOARD" → "อยากได้ Dashboard รวม") =====
   * GET /api/hub/dash?from=YYYY-MM-DD&to=YYYY-MM-DD (วันกะ · ไม่เกิน 93 วัน) — อ่านอย่างเดียว ไม่ต้องล็อกอิน เหมือน /api/hub
   * Line Stop = ใบที่คนกรอกทุกไลน์ (line_stop.js hubDashRows) · Setup = ใบขอ Setup (setup_req.js hubSetupRows)
   * เวลาใช้ "ค่ากลาง" (median) — ใบที่ลืมปิดข้ามวันไม่ลากตัวเลขทั้งก้อน (กติกาเดียวกับ Dashboard ของ Line Stop) */
  const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
  app.get("/api/hub/dash", (req, res) => {
    try {
      const from = String(req.query.from || ""), to = String(req.query.to || "");
      if (!isDay(from) || !isDay(to) || from > to) return res.status(400).json({ ok: false, error: "ช่วงวันที่ไม่ถูกต้อง" });
      if ((new Date(to) - new Date(from)) / 864e5 > 93) return res.status(400).json({ ok: false, error: "ช่วงวันที่ยาวเกินไป (ไม่เกิน 3 เดือน)" });
      const st = deps.stopRows(from, to) || [], su = deps.setupRows(from, to) || [];
      // วันละแถว (ครบทุกวันในช่วง — วันที่ไม่มีอะไร = 0 ไม่ใช่หายไป) แยกตามพื้นที่ หน้าเว็บกรองพื้นที่ที่ดูอยู่เอง
      const days = [];
      for (let d = new Date(from + "T00:00:00"); ; d.setDate(d.getDate() + 1)) {
        const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        if (k > to) break;
        days.push(k);
      }
      // แถวย่อ (array ไม่ใช่ object) — หน้าเว็บกรองตามดาว/พื้นที่ แล้วรวม/จัดอันดับเอง · ช่วง 3 เดือน ≈ หลักพันแถว · -1 = ไม่มีค่า
      res.json({ ok: true, from, to, now: new Date().toISOString(), days,
        stops: st.map((r) => [r.zone, r.day, r.mc, r.issue, r.tech, r.down == null ? -1 : Math.round(r.down), r.wait == null ? -1 : Math.round(r.wait), r.rep == null ? -1 : Math.round(r.rep), r.open ? 1 : 0]),
        setups: su.map((r) => [r.zone, r.day, r.mc, r.tech, r.wait == null ? -1 : Math.round(r.wait), r.setup == null ? -1 : Math.round(r.setup), r.open ? 1 : 0]) });
    } catch (e) { res.status(500).json({ ok: false, error: "อ่านข้อมูล Dashboard ไม่ได้: " + (e.message || e) }); }
  });

  app.get("/api/hub", (req, res) => {
    try {
      const st = deps.stops() || { open: [], today: [] };
      const su = deps.setups() || { open: [], today: [], tech: {}, zones: [] };
      const open = (st.open || []).map((x) => ({ ...x, at: iso(x.at), fixStart: iso(x.fixStart) }));
      const today = (st.today || []).map((x) => ({ ...x, start: iso(x.start), end: iso(x.end) }));
      const stopZones = new Set(st.zones || []);
      const setupZones = new Set(su.zones || []);

      /* ใครกำลังทำอะไร — คนเดียวทำหลายอย่างได้ (รับซ่อมสองใบ) = การ์ดเดียว งานเรียงใหม่สุดก่อน */
      const people = new Map();
      const add = (name, job) => {
        const k = String(name || "").trim();
        if (!k) return;
        const p = people.get(k) || { name: k, jobs: [] };
        p.jobs.push(job);
        people.set(k, p);
      };
      open.filter((x) => x.state === "fix" && x.tech).forEach((x) => add(x.tech, { kind: "fix", zone: x.zone, machine: x.name, issue: x.issue, since: x.fixStart, ref: "L" + x.id }));
      (su.open || []).filter((r) => r.status === "setting" && r.acceptBy).forEach((r) =>
        add(r.acceptBy, { kind: "setup", zone: r.zone, machine: r.machineName, model: r.toModel, since: r.acceptAt, ref: "S" + r.id }));
      (deps.working() || []).forEach((w) => {
        const m = deps.machine(w.machine) || {};
        add(w.name, { kind: ["pm", "night"].includes(w.kind) ? w.kind : "daily", zone: w.zone || m.zone || "", machine: m.name || w.machine, since: w.since });
      });
      const busy = new Set(people.keys());
      (deps.online() || []).forEach((n) => { if (!busy.has(n)) add(n, { kind: "online", zone: "", since: "" }); });
      const list = [...people.values()].map((p) => ({ ...p, jobs: p.jobs.sort((a, b) => (b.since || "").localeCompare(a.since || "")) }))
        .sort((a, b) => (a.jobs[0].kind === "online") - (b.jobs[0].kind === "online") || (b.jobs[0].since || "").localeCompare(a.jobs[0].since || "") || a.name.localeCompare(b.name));

      res.json({
        ok: true, now: new Date().toISOString(), day: st.day || "",
        zones: (deps.zones() || []).map((z) => ({ ...z, stop: stopZones.has(z.code), setup: setupZones.has(z.code) })),
        stops: { open, today }, setups: { open: su.open || [], today: su.today || [], tech: su.tech || {}, from: su.from || "" },
        people: list, imgs: hubImgs(),
      });
    } catch (e) { res.status(500).json({ ok: false, error: "อ่านข้อมูลหน้ารวมไม่ได้: " + (e.message || e) }); }
  });
};
