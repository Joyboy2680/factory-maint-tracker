// ============ FIXTURE module (ใช้ร่วมกันหลายพื้นที่) ============
// พื้นที่ที่ใช้ระบบนี้ตอนนี้: FIXTURE (814 ตัว) และ BOSCH (29 ตัว) — ดู zones/fixture_zones.js
// ทุก route รับ ?zone= (ไม่ส่ง = FIXTURE) แบบเดียวกับ spare.js · ข้อมูลของแต่ละพื้นที่แยกกัน
// สนิท ทั้งรายชื่อ fixture, ใบเช็ค, บันทึกผล และไฟล์ต้นฉบับที่ Export เขียนกลับ
//
// พื้นที่พวกนี้ไม่เหมือน AUTOMATION/SIS ตรงที่:
//   - มี "fixture" 814 ตัว (ไม่ใช่เครื่อง 15-19 ตัว) จึงไม่ใช้ dropdown แต่ใช้ "ค้นด้วยเลข"
//   - เช็ค **เดือนละครั้ง** (ใบจริงคอลัมน์เป็น Jan..Dec) ไม่ใช่รายวันแบบ Daily Check
//   - แต่ละ fixture มี "ตารางถม" ของตัวเอง = ข้อไหนเช็คเดือนไหนบ้าง (54 รูปแบบ)
//   - แต่ละ fixture มี "ค่าพิกัด" ของข้อวัดขนาดเป็นของตัวเอง (เช่น 3.60 - 3.90 mm.)
// ข้อมูลทั้งหมดถอดมาจากใบจริงด้วย zones/FIXTURE/extract.js (รันซ้ำได้ตอนฟอร์มเปลี่ยน)
//
// เรียกใช้จาก server.js:  const fixtureApi = require("./fixture.js")(app, deps);
// deps: { db, USE_SQLITE, reqUser, isAdmin, canEdit, canEditZone, zoneDenyMsg, broadcast, saveImagesTo, CHECK_IMG_DIR }
const fs = require("fs");
const fsp = fs.promises;   // exportToDir เขียน ~105 ไฟล์ลงแชร์ ต้องไม่บล็อก event loop
const path = require("path");
const { rowStore } = require("./rowstore");   // ใบ fixture แถวละใบ (16 พ.ย. 2026)

const FX_ZONES = require("./zones/fixture_zones.js");
const DEF_ZONE = Object.keys(FX_ZONES)[0];          // FIXTURE — พื้นที่แรก = ค่าตั้งต้นของทุก route
const MONTHS_TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

function loadJson(zone, f, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, "zones", zone, f), "utf8")); }
  catch { return fallback; }
}

module.exports = function registerFixture(app, deps) {
  const { db, USE_SQLITE, reqUser, isAdmin, canEdit, canApprove, canEditZone, zoneDenyMsg, broadcast,
          saveImagesTo, CHECK_IMG_DIR, dropImages, imagesOfItems,
          adminPwOK, passcodeStore, savePasscodes, qrTokenOf, UPLOAD_DIR,
          mailTransporter, mailShell, mailTo, mailStore, saveMain, netExportPath, netExportOn,
          fixtureLink, signName } = deps;

  /* ---------- ข้อมูลตั้งต้นจากใบจริง (อ่านครั้งเดียวตอนบูต) ----------
   * แยกชุดตามพื้นที่ · โครงเหมือนกันหมด ต่างแค่ไฟล์ต้นทาง
   * บันทึกผลผูกกับ f.id ไม่ใช่ f.no — มี 22 เลขที่ซ้ำกันในใบต้นฉบับของ FIXTURE (โผล่ทั้งแฟ้ม
   * week และ koito) ถ้าคีย์ด้วยเลขเฉย ๆ ผลตรวจของคนละตัวจะไปทับกัน · การค้นหายังใช้เลขเดิมได้
   * พื้นที่ที่ยังไม่ได้รัน extract.js จะได้ลิสต์ว่าง — บูตผ่านตามปกติ ไม่ล้ม */
  const DATA = {};
  Object.keys(FX_ZONES).forEach((z) => {
    const FIXTURES = loadJson(z, "fixtures.json", []);
    const CHECKLISTS = loadJson(z, "checklists.json", []);
    const tplById = {};
    CHECKLISTS.forEach((t) => { tplById[t.id] = t; });
    const byId = {};
    FIXTURES.forEach((f) => { byId[f.id] = f; });
    DATA[z] = {
      code: z, ALL: FIXTURES, FIXTURES, CHECKLISTS, tplById, byId, src: FX_ZONES[z].src,
      findFx: (key) => byId[key] || FIXTURES.find((f) => f.no === String(key).trim()) || null,
    };
  });
  /* fixture ตัวเดียวกันที่โผล่หลายพื้นที่ ต้องมี "รอบเดินเช็ค" ตรงกัน
   * ใบ Bosch-1..3.xlsx ไม่ได้บอกรอบไว้ในชื่อไฟล์ (ใบชุด FIXTURE บอกไว้) จึงยืมจากตัวเดียวกัน
   * ไม่งั้นตัวเดียวกันจะเป็น "WEEK 4" ในหน้าหนึ่ง แต่ไม่มีรอบในอีกหน้า */
  {
    let n = 0;
    Object.keys(DATA).forEach((z) => {
      DATA[z].FIXTURES.forEach((f) => {
        if (f.week) return;
        for (const o of Object.keys(DATA)) {
          const src = o !== z && DATA[o].byId[f.id];
          if (src && src.week) { f.week = src.week; n++; break; }
        }
      });
    });
    if (n) console.log(`[fixture] เติมรอบเดินเช็คให้ fixture ที่ใบไม่ได้บอกไว้ ${n} ตัว`);
  }

  /* โหลดข้อมูลของพื้นที่หนึ่งใหม่จากไฟล์ (ใช้หลังถอดฟอร์มใหม่) — ไม่ต้องรีสตาร์ทเซิร์ฟเวอร์ */
  function reloadZone(z) {
    if (!DATA[z]) return false;
    const FIXTURES = loadJson(z, "fixtures.json", []);
    const CHECKLISTS = loadJson(z, "checklists.json", []);
    if (!FIXTURES.length) return false;
    const tplById = {};
    CHECKLISTS.forEach((t) => { tplById[t.id] = t; });
    const byId = {};
    FIXTURES.forEach((f) => { byId[f.id] = f; });
    Object.assign(DATA[z], { ALL: FIXTURES, CHECKLISTS, tplById });
    applyEdits(z);
    // เติมรอบให้ตัวที่ใบไม่ได้บอกไว้ (กติกาเดียวกับตอนบูต)
    Object.keys(DATA).forEach((zz) => DATA[zz].FIXTURES.forEach((f) => {
      if (f.week) return;
      for (const o of Object.keys(DATA)) {
        const src = o !== zz && DATA[o].byId[f.id];
        if (src && src.week) { f.week = src.week; break; }
      }
    }));
    return true;
  }

  /* พื้นที่ที่ route กำลังพูดถึง — ?zone= (หรือ body.zone ตอน POST) ไม่ส่งมา = พื้นที่แรก
   * ส่งชื่อมั่วมาก็ตกไปที่พื้นที่แรกเหมือนกัน ไม่ throw (หน้าเว็บที่ยังไม่ส่ง zone ใช้ได้ต่อ) */
  const zoneOf = (req) =>
    DATA[String((req.query && req.query.zone) || (req.body && req.body.zone) || "").toUpperCase()] || DATA[DEF_ZONE];

  /* ⚠ ส่ง ?zone= ที่ไม่มีจริงมา ของเดิมตกไป FIXTURE เงียบ ๆ (พบตอนจำลอง 4 ก.ย. 2026)
   * ยังไม่เคยทำให้เกิดปัญหา แต่ถ้าป้าย QR พิมพ์ผิดตัวเดียว คนจะกรอกลงพื้นที่ผิดโดยไม่มีอะไรเตือน
   * ดักที่เดียวตรงนี้เป็น middleware ครอบ /api/fixture/* ทั้งหมด — ไม่ต้องไล่แก้ทีละ route
   * **ไม่ส่ง zone มาเลย = ยังใช้พื้นที่ตั้งต้นได้เหมือนเดิม** (ลิงก์เก่าที่ไม่มี ?zone= ต้องไม่พัง)
   * เทียบแบบไม่สนตัวพิมพ์เล็กใหญ่ เพราะ zoneOf ก็ toUpperCase อยู่แล้ว */
  app.use("/api/fixture", (req, res, next) => {
    const z = String((req.query && req.query.zone) || (req.body && req.body.zone) || "").trim();
    if (z && !DATA[z.toUpperCase()]) {
      return res.status(400).json({
        badZone: z,
        error: `ไม่มีพื้นที่ "${z}" ในระบบ — พื้นที่ที่ใช้ระบบ fixture มี: ` + Object.keys(DATA).join(", "),
      });
    }
    next();
  });

  /* ---------- ที่เก็บบันทึก (ตารางแยกของตัวเอง เหมือน pm_kv / spare_kv) ---------- */
  const FILE = path.join(__dirname, "db", "fixture.json");
  let store = { records: [], seq: 0 };
  let rows = null;                     // rowStore ของใบ fixture (SQLite เท่านั้น)
  const kvSaved = new Map();           // fx_kv ที่เขียนไว้ล่าสุด — ไม่เปลี่ยนไม่เขียนซ้ำ (guides/overrides ใหญ่ขึ้นเรื่อย ๆ)
  function load() {
    if (USE_SQLITE) {
      db.exec("CREATE TABLE IF NOT EXISTS fx_kv (k TEXT PRIMARY KEY, v TEXT);");
      const kv = {};
      db.prepare("SELECT k,v FROM fx_kv").all().forEach((r) => { try { kv[r.k] = JSON.parse(r.v); kvSaved.set(r.k, r.v); } catch {} });
      /* ใบ fixture แถวละใบในตาราง fx_rows (16 พ.ย. 2026 — มองอนาคต 10 ปี: 798 ตัว × 12 เดือน ~96,000 ใบ = ก้อน ~130 MB
       * เขียนใหม่ทั้งก้อนทุกครั้งที่กดบันทึก) · ก้อนเดิม fx_kv.records ไม่ลบ ไม่เขียนทับอีก = จุดย้อนกลับ · ดู ../rowstore.js */
      rows = rowStore(db, "fx_rows");
      store = { records: rows.load(kv.records || []), seq: kv.seq || 0, guides: kv.guides || {}, guideSeq: kv.guideSeq || 0,
                overrides: kv.overrides || {}, settings: kv.settings || {} };
    } else {
      try { store = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { store = { records: [], seq: 0 }; }
      store.records = store.records || []; store.seq = store.seq || 0;
      store.guides = store.guides || {}; store.guideSeq = store.guideSeq || 0;
      store.overrides = store.overrides || {}; store.settings = store.settings || {};
    }
  }
  /* ids = id ใบที่เปลี่ยน (เร็ว) · [] = ไม่มีใบเปลี่ยน (รูปคู่มือ/รายการ/ตั้งค่า) · ไม่ส่ง = เทียบทุกใบ (ถูกเสมอ) */
  function save(ids) {
    if (USE_SQLITE) {
      const ins = db.prepare("INSERT OR REPLACE INTO fx_kv(k,v) VALUES(?,?)");
      if (rows) rows.save(store.records, ids);
      const put = (k, v) => { const j = JSON.stringify(v); if (kvSaved.get(k) !== j) { ins.run(k, j); kvSaved.set(k, j); } };
      put("seq", store.seq);
      put("guides", store.guides || {});
      put("guideSeq", store.guideSeq || 0);
      put("overrides", store.overrides || {});
      put("settings", store.settings || {});
    } else {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      fs.writeFileSync(FILE, JSON.stringify(store, null, 1), "utf8");
    }
  }
  load();
  /* บันทึกที่ทำไว้ก่อนมี BOSCH ไม่มีฟิลด์ zone — ถือว่าเป็นของ FIXTURE แล้วเขียนกลับครั้งเดียว
   * (แพตเทิร์นเดียวกับ loadSpare() ใน spare.js ที่ stamp zone ให้แถวก่อนมีพื้นที่) */
  {
    let n = 0;
    store.records.forEach((r) => { if (!r.zone) { r.zone = DEF_ZONE; n++; } });
    if (n) { save(); console.log(`[fixture] เติม zone=${DEF_ZONE} ให้บันทึกเก่า ${n} ใบ`); }
  }

  /* ---------- รวมใบเช็คของ fixture ตัวหนึ่ง ----------
   * ใบเช็ค (ใช้ร่วมกันหลายตัว) + ค่าพิกัดเฉพาะตัว + ตารางถมเฉพาะตัว
   * month ที่ส่งเข้ามา = กรองเอาเฉพาะข้อที่ "เดือนนี้ต้องเช็ค" (ข้อที่ถมไว้จะไม่โผล่) */
  /* ---------- รายการตรวจเช็คที่ "แก้จากหน้าเว็บ" ----------
   * เก็บเป็น override ต่อ fixture ไม่ไปแตะ fixtures.json/checklists.json
   * เพราะสองไฟล์นั้นถูกสร้างใหม่ทุกครั้งที่ถอดฟอร์ม (extract.js) ถ้าแก้ลงไปตรง ๆ จะหายหมด
   * ผูกกับ id ไม่ผูกกับพื้นที่ — FIXTURE / BOSCH / KOITO เห็นค่าเดียวกัน
   *   off     = ข้อที่สั่งไม่ต้องเช็ค · Export ถมเทาช่องเดือนที่ไม่มีผล (ความหมายเดียวกับช่องถมในฟอร์ม)
   *   forceOn = ข้อที่ฟอร์มถมทั้งปี แต่สั่งให้เช็ค · Export เอาสีถมออก
   *   names / specs / measure = ชื่อข้อ · ค่าพิกัด · กรอกค่าหรือ O/X ที่ต่างจากฟอร์ม · Export เขียนทับช่องของแถวนั้น
   *   extra   = ข้อที่เพิ่มเอง · Export แทรกแถวท้ายตาราง (patchSheet)
   *   head    = { name } ชื่อรุ่น · hidden = ซ่อน fixture · seq = เลขข้อล่าสุดที่แจกแล้ว (ลบแล้วไม่แจกซ้ำ ค่าเก่าจะได้ไม่ติดมา) */
  const ovOf = (id) => (store.overrides || {})[id] || { off: [], extra: [] };
  const hasKey = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);

  /* ของที่ต้องมีผลกับ "รายชื่อ": ชื่อรุ่น + fixture ที่ซ่อน — ทำที่เดียว ทุกหน้า/Export/QR ดึงจาก FIXTURES ตัวเดียวกัน
   * ALL = ทุกตัวที่ถอดได้ (รวมที่ซ่อน) · formName = ชื่อตามใบจริง */
  function applyEdits(z) {
    const D = DATA[z];
    D.ALL.forEach((f) => {
      if (f.formName === undefined) f.formName = f.name || "";
      const h = ovOf(f.id).head;
      f.name = (h && h.name) || f.formName;
    });
    D.FIXTURES = D.ALL.filter((f) => !ovOf(f.id).hidden);
    const byId = {};
    D.FIXTURES.forEach((f) => { byId[f.id] = f; });
    D.byId = byId;
    D.findFx = (key) => byId[key] || D.FIXTURES.find((f) => f.no === String(key).trim()) || null;
  }
  Object.keys(DATA).forEach(applyEdits);

  function linesOf(Z, fx, month) {
    const tpl = Z.tplById[fx.tpl];
    if (!tpl) return [];
    const ov = ovOf(fx.id);
    const offSet = new Set(ov.off || []);
    const forced = new Set(ov.forceOn || []);
    const tplKeys = new Set(tpl.lines.map((l) => l.key));
    const extra = (ov.extra || []).filter((e) => !tplKeys.has(e.key)).map((e) => ({
      key: e.key, no: e.key, name: e.name, row: null, spec: e.spec || "", value: !!e.measure,
      months: null, on: !offSet.has(e.key), off: offSet.has(e.key) || undefined, extra: true,
    }));
    return tpl.lines.map((l) => {
      const ms = forced.has(l.key) ? null : (fx.months && fx.months[l.key]);   // ไม่มี field = เช็คได้ทุกเดือน
      const on = !ms ? true : ms.includes(+month);
      return {
        key: l.key, no: l.no, name: hasKey(ov.names, l.key) ? ov.names[l.key] : l.name,
        off: offSet.has(l.key) || undefined,          // สั่งปิดจากหน้าเว็บ
        row: l.row,                                   // แถวในใบ .xlsx (0-based) — ตัว Export ต้องใช้
        // ค่าพิกัดของ fixture ตัวนี้ (บางตัวยังไม่ได้กรอกลงใบ)
        spec: hasKey(ov.specs, l.key) ? ov.specs[l.key] : ((fx.specs && fx.specs[l.key]) || ""),
        /* ⚠ "ข้อนี้กรอกค่าไหม" ดูจาก l.measure ของ **ใบ** ไม่ใช่จาก "มีพิกัดไหม"
         * 665 fixture ยังไม่ได้กรอกพิกัดลงใบ (1,112 ข้อ) ถ้าดูจากพิกัดจะกลายเป็นปุ่ม O/X
         * ทั้งที่แถวนั้นเขียนว่า "วัดขนาด" — หน้างานตีกลับมาแล้วรอบหนึ่ง */
        value: hasKey(ov.measure, l.key) ? !!ov.measure[l.key] : !!l.measure,
        months: ms || null,
        on: on && !offSet.has(l.key),                 // เดือนนี้ต้องเช็คไหม (+ ที่สั่งปิดเอง)
      };
    }).concat(extra);
  }
  const monthLines = (Z, fx, month) => linesOf(Z, fx, month).filter((l) => l.on);
  /* กรองตามรอบเดินเช็ค: "" = ทุกรอบ · "1"-"4" = รอบนั้น · "none" = พวกที่ไม่ได้อยู่ในรอบไหน
   * (แฟ้ม koito 111 ตัว + nal 2 ตัว รวม 113 ตัว — ของเดิมเลือกดูเฉพาะกลุ่มนี้ไม่ได้) */
  const inWeek = (f, w) => !w || (w === "none" ? !f.week : String(f.week) === w);
  /* รูป "ทั้งใบ" พร้อมป้ายว่าแต่ละรูปเป็นของข้อไหน (4 ก.ย. 2026)
   * หน้างานทัก: กด 📝 อ่านหมายเหตุแล้วมีปุ่มดูรูป แต่เปิดมาแล้วไม่รู้ว่ารูปไหนพูดถึงข้อไหน
   * เพราะรูปที่แนบกับหมายเหตุ **ไม่ได้ผูกกับข้อใดข้อหนึ่ง** ตามโครงข้อมูล (rec.noteImages)
   * ทางแก้คือส่งรูปของ "ทุกข้อในใบ" ไปพร้อมป้ายชื่อข้อ แล้วให้กล่องหมายเหตุเปิดดูได้ครบทีเดียว
   * เรียงบันทึกเพิ่มเติมก่อน (คนกดมาจากตรงนั้น) แล้วไล่ตามลำดับข้อในใบ */
  function sheetPhotos(Z, fx, rec) {
    if (!rec) return [];
    const nameOf = {};
    monthLines(Z, fx, rec.month).forEach((l) => { nameOf[l.key] = l.name; });
    const nk = rec.noteKeys || [];      // ใบเก่าไม่มี field นี้ -> ทุกรูปเป็น "ไม่ได้ระบุข้อ" ตามจริง
    const out = ((rec.noteImages) || []).map((file, i) => {
      const k = nk[i] || "";
      return { file, cap: k
        ? ("บันทึกเพิ่มเติม · ข้อ " + k + ". " + (nameOf[k] || "")).trim()
        : "บันทึกเพิ่มเติม (ไม่ได้ระบุข้อ)" };
    });
    /* รูป "ก่อนแก้ / หลังแก้" ของข้อที่ผิดปกติ (7 ก.ย. 2026)
     * ติดป้าย "ก่อนแก้ไข" ให้ต่อเมื่อข้อนั้นมีรูปหลังแก้ด้วย — ข้อปกติที่มีรูปชุดเดียว
     * ไม่ต้องมีคำว่า "ก่อน" ห้อยท้ายให้งง */
    (rec.items || []).forEach((i) => {
      const base = ("ข้อ " + i.key + ". " + (nameOf[i.key] || "")).trim();
      const hasAfter = (i.imagesAfter || []).length > 0;
      (i.images || []).forEach((file) => {
        out.push({ file, cap: base + (hasAfter ? " · ก่อนแก้ไข" : "") });
      });
      (i.imagesAfter || []).forEach((file) => {
        out.push({ file, cap: base + " · หลังแก้ไข" });
      });
    });
    return out;
  }

  /* ---------- ใบของ fixture ตัวหนึ่งในเดือนหนึ่ง ----------
   * ⚠ **ห้ามกรองด้วยพื้นที่** — fixture ตัวเดียวกันโผล่ได้หลายพื้นที่
   * ใบ Bosch-1..3.xlsx ทั้ง 29 ตัวคือ fixture ชุดเดียวกับที่อยู่ในแฟ้ม week ของ FIXTURE
   * (เลข/ชื่อรุ่น/หัวข้อตรวจ/ค่าพิกัด/ช่องถม ตรงกันหมด ต่างแค่อยู่คนละไฟล์ เพราะโรงงาน
   *  ทำสำเนาแยกให้ลูกค้า Bosch) เช็คทีเดียวต้องเห็นทั้งสองหน้า และ Export ก็ต้องลงทั้งสองไฟล์
   *
   * เคยกรองด้วย r.zone อยู่ช่วงหนึ่ง ผลคือกรอก 1171 จากหน้า BOSCH แล้วหน้า FIXTURE ว่างเปล่า
   * เหมือนยังไม่ได้เช็ค — หน้างานทักมา ฟิลด์ zone ยังเขียนอยู่แต่เป็นแค่ "กรอกมาจากหน้าไหน"
   * ไม่ได้เอาไปกรองอะไรอีกแล้ว */
  const recOf = (Z, id, year, month) =>
    store.records.find((r) => r.fixture === id && +r.year === +year && +r.month === +month);

  /* ใบล่าสุดที่ "ไม่เกิน" เดือนที่กำลังดูอยู่ — ใช้กับการ์ดหน้าเช็ค
   * fixture เช็คเดือนละครั้ง พอขึ้นเดือนใหม่การ์ดจะว่างทันทีจนกว่าจะเช็ครอบใหม่
   * หน้างานเลยไม่รู้ว่า "ตัวนี้เช็คล่าสุดเมื่อไหร่ ใครเช็ค" — ให้ค้างไว้จนกว่าจะมีใบใหม่
   * (ขอมา 3 ก.ย. 2026: "พอเดือนหน้าก็ยังแสดงอยู่จนกว่าจะมีการเช็คใหม่") */
  const lastRecOf = (Z, id, year, month) => {
    const key = +year * 12 + +month;
    let best = null, bestK = -1;
    for (const r of store.records) {
      if (r.fixture !== id) continue;
      const k = +r.year * 12 + +r.month;
      if (k > key || k <= bestK) continue;
      if (!(r.items || []).some((i) => i.result || i.value)) continue;   // ใบเปล่าไม่นับว่าเช็คแล้ว
      best = r; bestK = k;
    }
    return best;
  };
  /* ---------- ค่าที่ "ค้างไว้" จากเดือนก่อน (7 ก.ย. 2026) ----------
   * "จำนวนครั้งที่ใช้ Probe Pin" เป็นเลข **สะสม** ไม่ใช่ค่าที่วัดใหม่ทุกเดือน
   * พอขึ้นเดือนใหม่ใบเปิดมาช่องว่างเปล่า หน้างานเลยไม่รู้ว่ารอบก่อนนับไว้เท่าไร
   * (ขอมา 7 ก.ย. 2026: "อยากให้แสดงว่า PROBE PIN จำนวนเท่าไหร่ ค้างไว้ให้ดูจนกว่าจะเปลี่ยน")
   * กติกา: ค้างเลขล่าสุดไว้ให้เห็นทุกเดือน **จนกว่าจะมีใบไหนติ๊ก "เปลี่ยน Pin แล้ว"**
   *        เพราะเปลี่ยน Pin = เริ่มนับหนึ่งใหม่ เลขของ Pin ตัวเก่าไม่เกี่ยวอีกแล้ว
   * คืน { v, year, month, repl:{year,month} } — v/year/month ไม่มีก็ได้ (เพิ่งเปลี่ยนเดือนที่แล้ว)
   * ⚠ เดินย้อนหลังแล้ว **หยุดที่เดือนที่เปลี่ยน** — ห้ามเดินเลยไปหยิบเลขของ Pin ตัวเก่ามาโชว์ */
  function carryOf(fxId, key, year, month, withThisMonth) {
    const upto = +year * 12 + +month;
    const hits = [];
    for (const r of store.records) {
      if (r.fixture !== fxId) continue;
      const k = +r.year * 12 + +r.month;
      /* ในใบ = เอา "ของเดิมก่อนเดือนนี้" มาโชว์ (เดือนนี้คนกำลังกรอกอยู่ในช่องแล้ว)
       * บนการ์ด = ต้องนับเดือนที่ดูอยู่ด้วย ไม่งั้นเดือนที่เพิ่งเช็คเสร็จการ์ดจะว่างเปล่า
       * (หน้างานทัก 7 ก.ย. 2026: "หน้านี้ยังไม่เห็นจำนวน PROBE PIN ขึ้นเลย" — ใบทั้งหมด
       *  เป็นเดือนปัจจุบัน จึงไม่มี "เดือนก่อน" ให้ยกมาสักตัว) */
      if (withThisMonth ? k > upto : k >= upto) continue;
      const it = (r.items || []).find((x) => x.key === key);
      if (!it || (!it.value && !it.replaced)) continue;
      hits.push({ k, y: +r.year, m: +r.month, it });
    }
    if (!hits.length) return null;
    hits.sort((a, b) => b.k - a.k);                  // ใหม่สุดก่อน
    const out = {};
    for (const h of hits) {
      /* ⚠ เช็ค replaced **ก่อน** value เสมอ — ใบที่ติ๊กเปลี่ยนมักกรอกเลขตอนที่ถอดออกไว้ด้วย
       * ซึ่งเป็นเลขของ Pin ตัวเก่า ถ้าหยิบมาโชว์จะกลายเป็น "ตัวใหม่ใช้ไปแล้วแสนครั้ง" */
      if (h.it.replaced) { out.repl = { year: h.y, month: h.m }; break; }
      if (!out.v && h.it.value) { out.v = String(h.it.value); out.year = h.y; out.month = h.m; }
    }
    return (out.v || out.repl) ? out : null;
  }

  /* เลข Probe Pin ล่าสุดของ fixture ตัวหนึ่ง — เอาไปโชว์บน "การ์ด" ในหน้ารายการ
   * (หน้างานสั่ง 7 ก.ย. 2026: "PROBE PIN ในการ์ดอ่ะ ใส่ให้หน่อย")
   * คืน { no, v, when, repl, band, st } — no = FIXTURE No. เอาไปพิมพ์ข้างหน้าเลขเหมือนในใบ Excel
   * ไม่มีข้อ Probe Pin ในใบนั้น หรือยังไม่เคยกรอกเลย = คืน null (การ์ดไม่ต้องมีบรรทัดนี้) */
  function pinOf(Z, fx, year, month) {
    const line = linesOf(Z, fx, month).find(isProbeCount);
    if (!line) return null;
    const c = carryOf(fx.id, line.key, year, month, true);
    if (!c) return null;
    const band = bandOf(line);
    const out = { no: fx.no, key: line.key };
    // ส่งปี/เดือนเป็นตัวเลขมาด้วย — การ์ดเอาไปตัดสินว่าจะโชว์เดือนกำกับไหม
    if (c.v) { out.v = c.v; out.y = c.year; out.m = c.month; out.when = `${MONTHS_TH[c.month - 1]} ${c.year + 543}`; }
    if (c.repl) out.repl = `${MONTHS_TH[c.repl.month - 1]} ${c.repl.year + 543}`;
    if (band) { out.band = band; if (c.v) out.st = judgeVal(band, c.v); }
    return out;
  }

  /* วันที่ลงมือตรวจจริง — ใบมีช่อง date เอง ถ้าไม่ได้กรอกก็ถอยไปใช้วันที่บันทึก */
  const dayOf = (rec) => (rec && (rec.date || String(rec.updated_at || rec.created_at || "").slice(0, 10))) || "";
  const whoOf = (rec) => (rec && (rec.operator || rec.updated_by || rec.created_by)) || "";

  /* ---------- ข้อที่ "ต้องมีรูป" ----------
   * Probe Pin เป็นของสิ้นเปลืองที่นับจำนวนครั้งใช้งาน และเป็นข้อที่กรอกลอย ๆ ได้ง่ายที่สุด
   * หน้างานจึงขอให้บังคับแนบรูป ไม่งั้น "สร้างเอง" ได้โดยไม่ต้องเดินไปดูของจริง
   * ดูจาก **ชื่อข้อในใบ** ไม่ใช่เลขข้อ เพราะแต่ละใบเลขไม่ตรงกัน (บางใบข้อ 10 บางใบข้อ 9)
   * **บังคับเฉพาะ 2 แบบนี้เท่านั้น** (หน้างานระบุมา 3 ก.ย. 2026):
   *   1. "จำนวนครั้งที่ใช้ Probe Pin (…)"  = เลขนับครั้ง กรอกลอย ๆ ได้ง่ายที่สุด
   *   2. "วัดขนาด Guide Pin Lock PCB …"    = ค่าที่วัดได้ ต้องมีรูปยืนยัน
   * ข้อ Probe Pin ที่เหลือ ("ตรวจสอบ Probe Pin" + ข้อย่อย 1-4) **ติ๊ก O/X ตามปกติ ไม่บังคับรูป**
   * — เดิมจับด้วย /probe pin/ ล้วน เลยไปโดนข้อย่อยพวกนั้นหมดด้วย
   * กติกา: ข้อที่เข้าเงื่อนไข **แล้วมีการกรอกผล/ค่า** ต้องมีรูปอย่างน้อย 1 รูป
   *        ปล่อยว่างทั้งข้อได้ตามปกติ — "ยังไม่ได้เช็ค" กับ "เช็คแล้วไม่ถ่ายรูป" คนละเรื่องกัน
   * **ยกเว้นผู้ดูแลระบบ** — ต้องมีทางกรอกใบทดสอบโดยไม่ต้องหารูปจริงมาแนบ (กติกาเดียวกับ
   * futureDateProblem() ของ Daily ที่ยกเว้น admin) คนหน้างานยังโดนบังคับตามเดิมทุกคน
   * เช็คทั้งฝั่ง server (ที่นี่) และฝั่งหน้าเว็บ (public/fixture.js) — ฝั่งหน้าเว็บมีไว้บอกล่วงหน้า
   * เฉย ๆ ตัวที่ตัดสินจริงคือตรงนี้ */
  /* ⚠ กติกาสุดท้าย (หน้างานยืนยัน 3 ก.ย. 2026):
   *   **ข้อที่ "กรอกค่า" ต้องมีรูปของบรรทัดนั้นเอง — ยกเว้นข้อ "ลม"**
   * เคยลองสองแบบแล้วผิดทั้งคู่:
   *   1) จับด้วยชื่อ (Probe Pin / Guide Pin) — แคบไป ข้อกรอกค่าอื่นหลุด
   *   2) นับรูปรวมทั้งข้อใหญ่ (รูปเดียวพอ) — หน้างานบอกว่าไม่เอา ต้องมีรูปทุกจุดย่อยที่เช็ค
   * ตอนนี้ดูจาก l.measure (= ช่องกรอกค่า) ตรง ๆ เลย ไม่เดาจากชื่อ
   * ⚠ **ไม่มีข้อยกเว้นแล้ว** — เคยยกเว้นข้อ "ลม" ไว้ตั้งแต่ 3 ก.ย. 2026 แต่ 11 ก.ย. 2026
   *   หน้างานสั่งกลับมาบังคับ ("ตรวจสอบลม ให้บังคับลงรูปด้วย") เอาออกให้เหมือนฝั่ง Daily
   *   วันนี้ใบ fixture ไม่มีข้อที่ชื่อมีคำว่า "ลม" สักข้อ (ตรวจแล้ว) การเอาออกจึงไม่เปลี่ยน
   *   พฤติกรรมอะไรตอนนี้ — แต่กันไม่ให้เหลือกฎสองมาตรฐานค้างไว้ให้คนอ่านโค้ดสับสน */
  const needsShotLine = (l) => !!(l && l.value);

  /* ---------- เกณฑ์ตัดสินค่าที่วัดได้ (4 ก.ย. 2026) ----------
   * มี 2 แบบ คนละที่มา — อย่าเอาไปปนกัน:
   *   spec  = "วัดขนาด Guide Pin ..." เกณฑ์อยู่ที่ fixtures.json -> specs **รายตัว fixture**
   *           (เช่น "2.25 - 2.55 mm.") อยู่ในเกณฑ์ = ปกติ · นอกเกณฑ์ = ผิดปกติ
   *   count = "จำนวนครั้งที่ใช้ Probe Pin" เกณฑ์ฝังอยู่ใน **ชื่อข้อ** เช่น (95,000-100,000)
   *           น้อยกว่าเกณฑ์ = ปกติ · อยู่ในเกณฑ์ = ถึงคิวเปลี่ยน (เหลือง) · เกิน = ผิดปกติ
   * ⚠ อ่านเกณฑ์ไม่ได้ = **ไม่ตัดสินเลย** (ไม่มีสี ไม่มี popup) เหมือนของเดิมทุกอย่าง
   *   ตอนนี้มี 21 ข้อที่ชื่อในใบจริงพิมพ์เกณฑ์ไว้ไม่ครบ/ผิดรูปแบบ — ต้องให้หน้างานแก้ใบเอง
   * ⚠ ตั้งใจ **ไม่** ตัดสินข้อ "ตัวที่ N" (Spring force) แม้จะมี spec ครบ 100% เพราะหน้างาน
   *   สั่งมาเฉพาะ Guide Pin กับ Probe Pin — จะเปิดเพิ่มก็แก้ที่ bandOf() ที่เดียว */
  const isProbeCount = (l) => /จำนวนครั้งที่ใช้\s*Probe\s*Pin/i.test(String((l && l.name) || ""));
  const isGuidePin = (l) => /วัดขนาด\s*Guide\s*Pin/i.test(String((l && l.name) || ""));
  function rangeOfSpec(spec) {                       // "2.25 - 2.55 mm." -> {min,max}
    const m = String(spec || "").match(/\d+(?:\.\d+)?/g);
    if (!m || m.length < 2) return null;
    const a = +m[0], b = +m[1];
    return isFinite(a) && isFinite(b) ? { min: Math.min(a, b), max: Math.max(a, b) } : null;
  }
  /* เลขหลักพันในชื่อข้อ — ต้องจับ "95,000" (มีลูกน้ำคั่นหลัก) กับ "95000" (ไม่มี) ให้ได้ทั้งคู่
   * ถ้าใช้ \d[\d,]* เฉย ๆ "(95000,100,000)" จะกลายเป็นเลขก้อนเดียว 95000100000 */
  function rangeOfCountName(name) {
    const m = String(name || "").match(/\d{1,3}(?:,\d{3})+|\d{4,}/g);
    if (!m || m.length < 2) return null;
    const a = +m[0].replace(/,/g, ""), b = +m[1].replace(/,/g, "");
    return isFinite(a) && isFinite(b) ? { min: Math.min(a, b), max: Math.max(a, b) } : null;
  }
  function bandOf(l) {
    if (!l || !l.value) return null;                 // ไม่ใช่ข้อกรอกค่า ไม่ต้องตัดสิน
    if (isProbeCount(l)) { const r = rangeOfCountName(l.name); return r ? { kind: "count", ...r } : null; }
    if (isGuidePin(l)) { const r = rangeOfSpec(l.spec); return r ? { kind: "spec", ...r } : null; }
    return null;
  }
  /* คืน "" = ตัดสินไม่ได้ · ok = ปกติ · warn = ถึงคิวเปลี่ยน (เหลือง) · ng = ผิดปกติ */
  function judgeVal(band, value) {
    if (!band) return "";
    const v = parseFloat(String(value == null ? "" : value).replace(/,/g, ""));
    if (!isFinite(v)) return "";
    if (band.kind === "count") return v < band.min ? "ok" : (v <= band.max ? "warn" : "ng");
    return (v >= band.min && v <= band.max) ? "ok" : "ng";
  }
  // ข้อที่มีปุ่ม "เปลี่ยนแล้ว" = ข้อที่ตัดสินด้วยเกณฑ์ได้ (Guide Pin / Probe Pin)
  const canReplaceLine = (l) => !!(l && l.value) && (isProbeCount(l) || isGuidePin(l));

  /* รูปของ "บันทึกเพิ่มเติม" ไม่ใช่ข้อในใบ จึงเก็บแยกที่ rec.noteImages
   * (ฝั่งหน้าเว็บยืมกลไกกล้อง/ย่อรูปของ shots.js มาใช้ด้วยคีย์พิเศษ "__note")
   * รูปทั้งใบ = รูปรายข้อ + รูปของบันทึกเพิ่มเติม — ต้องรวมทั้งคู่ทุกที่ที่ลบ/เทียบรูป
   * ไม่งั้นรูปหมายเหตุค้างใน check_images/ ตลอดไป (ลบใบแล้วไฟล์ไม่หาย) */
  /* ⚠ ต้องรวม imagesAfter ("รูปหลังแก้ไข" 7 ก.ย. 2026) ด้วย ไม่งั้นลบใบแล้วไฟล์รูปหลังแก้
   * ค้างใน check_images/ ตลอดไป — บั๊กแบบเดียวกับที่รูปหมายเหตุเคยเป็น */
  const allImagesOf = (rec) =>
    imagesOfItems([
      ...((rec && rec.items) || []),
      ...((rec && rec.items) || []).map((i) => ({ images: i.imagesAfter || [] })),
      { images: (rec && rec.noteImages) || [] },
    ]);

  /* ---------- รหัสเข้าใช้ใบ fixture ----------
   * เหตุผลเดียวกับรหัสเครื่องของ Daily: ให้กรอกใบได้ก็ต่อเมื่อ "ไปยืนอยู่ตรงนั้นจริง"
   * ไม่ใช่นั่งกรอกจากที่ไหนก็ได้ — คนละเรื่องกับการล็อกอิน (ล็อกอินบอกว่าเป็นใคร
   * รหัสนี้บอกว่าอยู่ตรงไหน)
   *
   * เก็บใน store.passcodes ก้อนเดียวกับรหัสเครื่อง โดยขึ้นต้นคีย์ด้วย "FX:" กันชนกัน
   * มี 2 ระดับ ตัวที่ละเอียดกว่าชนะ:
   *   FX:<fixture id>  = รหัสเฉพาะตัวนั้น (เผื่ออนาคตทำป้าย QR ติดราย fixture)
   *   FX:<ZONE>        = รหัสของทั้งพื้นที่ (ที่ใช้จริงตอนนี้ — fixture 814 ตัว
   *                      จะแจกรหัสรายตัวไม่ไหว และยังไม่มีป้าย QR ติดหน้า fixture)
   * ไม่ได้ตั้งไว้เลย = ไม่ต้องใส่รหัส (เหมือน Daily ที่เครื่องไหนไม่ตั้งก็ผ่าน)
   * ผู้ดูแลระบบข้ามได้ กติกาเดียวกับ passcodeOK() ฝั่ง Daily */
  const PC_PREFIX = "FX:";
  const pcNeeded = (Z, fx) => {
    const pc = passcodeStore ? passcodeStore() : {};
    return (fx && pc[PC_PREFIX + fx.id]) || pc[PC_PREFIX + Z.code] || "";
  };
  /* รับได้ทั้ง "รหัสที่คนพิมพ์" และ "โทเคนที่มากับ QR ของ fixture ตัวนั้น"
   * กติกาเดียวกับ passcodeOK() ของเครื่อง — ส่องป้าย QR ด้วยกล้องมือถือแล้วเข้าใบได้เลย
   * โดยไม่เห็นว่ารหัสจริงคืออะไร (ป้ายที่แปะไว้จึงไม่ได้ประกาศรหัสให้คนเดินผ่านอ่าน) */
  const pcOK = (Z, fx, given) => {
    const need = pcNeeded(Z, fx);
    if (!need) return true;
    const g = String(given || "");
    return g === need || (!!fx && !!qrTokenOf && g === qrTokenOf("FX:" + fx.id));
  };

  /* ต้องใส่รหัสไหม — หน้าเว็บถามก่อนเปิดใบ จะได้ไม่ให้กรอกจนเสร็จแล้วค่อยมาติด */
  app.get("/api/fixture/passcode", (req, res) => {
    const Z = zoneOf(req);
    const fx = req.query.fixture ? Z.findFx(req.query.fixture) : null;
    /* ⚠ ต้องยกเว้น admin ตรงนี้ด้วย ให้ตรงกับด่านตอนบันทึก
     * ไม่งั้นหน้าเว็บถามรหัสกับ admin ทั้งที่ server ปล่อยผ่านอยู่แล้ว = พิมพ์ฟรี */
    const exempt = isAdmin(reqUser(req));
    res.json({ zone: Z.code, required: !exempt && !!pcNeeded(Z, fx), exempt });
  });

  /* ตรวจรหัส (ไม่บันทึกอะไร) — ให้กล่องใส่รหัสบอกผิด/ถูกได้ทันที */
  app.post("/api/fixture/passcode/verify", (req, res) => {
    const Z = zoneOf(req);
    const b = req.body || {};
    const fx = b.fixture ? Z.findFx(b.fixture) : null;
    const need = pcNeeded(Z, fx);
    if (!need) return res.json({ ok: true, required: false });
    res.json({ ok: pcOK(Z, fx, b.code), required: true });
  });

  /* สุ่มรหัส **ราย fixture** ทั้งพื้นที่ — กติกา/หน้าตาผลลัพธ์เหมือน POST /api/passcodes/randomize
   * ของเครื่องทุกอย่าง (admin + รหัสแอดมิน · ตัวอักษรอ่านออกเสียงบอกกันได้ ไม่มี 0/O/1/I/l ปน)
   * รหัสรายตัวชนะรหัสรวมของพื้นที่ (ดู pcNeeded) — สุ่มแล้วแต่ละ fixture มีรหัสของตัวเอง
   * เหมือนเครื่องใน AUTOMATION/SIS ป้าย QR ราย fixture ถึงจะมีความหมาย
   * ⚠ ไม่กระทบโทเคนใน QR (คนละตัวกัน) ป้ายที่พิมพ์ไปแล้วยังใช้ได้ ไม่ต้องพิมพ์ใหม่ */
  app.post("/api/fixture/passcode/randomize", (req, res) => {
    const u = reqUser(req);
    if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
    const b = req.body || {};
    if (!adminPwOK(b.password)) return res.status(403).json({ error: "รหัสแอดมินไม่ถูกต้อง" });
    const Z = zoneOf(req);
    const pick = Array.isArray(b.fixtures) && b.fixtures.length
      ? Z.FIXTURES.filter((f) => b.fixtures.includes(f.id))
      : Z.FIXTURES;
    if (!pick.length) return res.status(400).json({ error: "ไม่มี fixture ให้สุ่มรหัส" });
    const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    const pc = passcodeStore();
    const out = pick.map((f) => {
      let c = "";
      for (let i = 0; i < 6; i++) c += A[Math.floor(Math.random() * A.length)];
      pc[PC_PREFIX + f.id] = c;
      return { code: f.id, name: f.name || "", zone: Z.code, passcode: c };
    });
    savePasscodes();
    broadcast();
    console.log(`[fixture] ${u.username} สุ่มรหัสใหม่ ${out.length} ตัว (${Z.code})`);
    res.json({ ok: true, zone: Z.code, fixtures: out });
  });

  /* ตั้ง/ล้างรหัสของพื้นที่ (ผู้ดูแลระบบ + รหัสแอดมิน — ด่านเดียวกับ POST /api/passcodes)
   * ส่ง code ว่าง = เลิกใช้รหัส */
  app.post("/api/fixture/passcode", (req, res) => {
    const u = reqUser(req);
    if (!isAdmin(u)) return res.status(403).json({ error: "เฉพาะผู้ดูแลระบบ" });
    const b = req.body || {};
    if (!adminPwOK(b.password)) return res.status(403).json({ error: "รหัสแอดมินไม่ถูกต้อง" });
    const Z = zoneOf(req);
    const code = String(b.code || "").trim().slice(0, 40);
    const pc = passcodeStore();
    if (code) pc[PC_PREFIX + Z.code] = code;
    else delete pc[PC_PREFIX + Z.code];
    savePasscodes();
    res.json({ ok: true, zone: Z.code, required: !!code });
  });

  /* ---------- รูปคู่มือ (ตัวอย่างวิธีตรวจ) ----------
   * ⚠ **ผูกกับ fixture ตัวนั้น + ข้อนั้น** (store.guides[<fixture id>][<item key>])
   *   fixture แต่ละตัวเป็นคนละชิ้นงาน หน้าตาคนละแบบ — รูป "ตรวจสอบ Linear Bush" ของ 0090
   *   กับของ 1169 คนละรูปกัน โรงงานแยกใบไว้อยู่แล้ว
   *   เคยทำผิดโดยผูกกับ "ชื่อข้อ" เพื่อจะได้อัปครั้งเดียวใช้ทุกตัว — หน้างานตีกลับ
   *   (โครงเดียวกับรูปคู่มือของ Daily ที่ผูกกับ เครื่อง + เลขข้อ)
   * เก็บไฟล์รวมกับรูปคู่มือของ Daily/PM ใน uploads/
   * สิทธิ์ (5 พ.ย. 2026 เอารหัสแอดมินออก กติกาเดียวกับรูปคู่มือของ Daily/PM): หัวหน้า/Supervisor/ผู้ดูแล ของพื้นที่นั้น · ระบบจำว่าใครทำ */

  /* รูปคู่มือของ fixture ตัวเดียว: { "<item key>": [ {id,file,caption,v} ] } */
  app.get("/api/fixture/guides/:fixture", (req, res) => {
    const Z = zoneOf(req);
    const fx = Z.findFx(req.params.fixture);
    if (!fx) return res.status(404).json({ error: "ไม่พบ fixture นี้" });
    res.json({ fixture: fx.id, no: fx.no, name: fx.name, guides: (store.guides || {})[fx.id] || {} });
  });

  /* รายการข้อของ fixture ตัวนั้น + จำนวนรูปคู่มือที่มีอยู่ (ไว้วาดแผงจัดการ)
   * หน้างาน 5 พ.ย. 2026: "ให้แค่ LEADER ขึ้นไปเห็น" — ใช้แค่แผงจัดการ ไม่ใช่ใบเช็คของช่าง (ใบเช็คใช้ /api/fixture/item/:id) */
  app.get("/api/fixture/items/:fixture", (req, res) => {
    if (!canApprove(reqUser(req))) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
    const Z = zoneOf(req);
    const fx = Z.findFx(req.params.fixture);
    if (!fx) return res.status(404).json({ error: "ไม่พบ fixture นี้" });
    const g = (store.guides || {})[fx.id] || {};
    const month = +req.query.month || new Date().getMonth() + 1;
    const rows = linesOf(Z, fx, month).map((l) => ({
      key: l.key, name: l.name, spec: l.spec, value: l.value,
      on: l.on,                       // เดือนนี้ต้องเช็คไหม (รวมที่สั่งปิดเอง)
      off: !!l.off,                   // สั่งปิดเองจากแผงนี้ (ต่างจาก "เดือนนี้ไม่ถึงรอบ")
      /* ⚠ "ถมทุกเดือน" ไม่เหมือน "เดือนนี้ไม่ถึงรอบ" (หน้างานทัก 11 ก.ย. 2026)
       * months = [] ว่างเปล่า = ในใบจริงถมไว้ทั้ง 12 เดือน -> **fixture ตัวนี้ไม่มีชิ้นส่วนนี้**
       * เดิมหน้าจอติดป้ายว่า "เดือนนี้ไม่ถึงรอบ" ทั้งคู่ อ่านแล้วนึกว่าเดือนหน้าจะกลับมา
       * กระทบ 665 ตัว / 1,088 ข้อ และทำให้เข้าใจผิดเรื่อง 1113 กับ 0945 มาแล้ว */
      never: Array.isArray(l.months) && l.months.length === 0,
      extra: !!l.extra,               // ข้อที่เพิ่มเอง — ลบได้ ไม่มีแถวในใบจริง
      images: (g[l.key] || []).map((x) => ({ id: x.id, file: x.file, caption: x.caption || "", v: x.v || 0 })),
    }));
    const ov = ovOf(fx.id);
    res.json({ zone: Z.code, fixture: fx.id, no: fx.no, name: fx.name, rows,
      formName: fx.formName, week: fx.week || "", file: fx.file, sheetName: fx.sheetName, at: ov.at || "", by: ov.by || "" });
  });

  app.post("/api/fixture/guides", (req, res) => {
    const u = reqUser(req), Z = zoneOf(req);
    if (fxEditDeny(res, u, Z)) return;
    const b = req.body || {};
    const fx = Z.findFx(b.fixture);
    if (!fx) return res.status(400).json({ error: "ไม่พบ fixture นี้" });
    const key = String(b.item || "").trim();
    if (!key) return res.status(400).json({ error: "ยังไม่ได้เลือกข้อ" });
    // ⚠ นามสกุลมาจากข้อมูลที่ส่งมาแล้วเสิร์ฟจาก /uploads — รับเฉพาะชนิดรูป (เดิมรหัสแอดมินกันไว้ชั้นหนึ่ง)
    const m = String(b.dataUrl || "").match(/^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/i);
    if (!m) return res.status(400).json({ error: "ไฟล์รูปไม่ถูกต้อง" });
    m[1] = m[1].toLowerCase();
    const buf = Buffer.from(m[2], "base64");
    if (buf.length > 8 * 1024 * 1024) return res.status(400).json({ error: "รูปใหญ่เกิน 8MB" });
    const ext = m[1] === "jpeg" ? "jpg" : m[1];
    const id = ++store.guideSeq;
    const file = `fxguide_u${id}.${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
    store.guides[fx.id] = store.guides[fx.id] || {};
    store.guides[fx.id][key] = store.guides[fx.id][key] || [];
    store.guides[fx.id][key].push({ id, file, caption: String(b.caption || "").slice(0, 200), v: 0 });
    save([]); broadcast();
    res.json({ ok: true, id, file, fixture: fx.id, item: key });
  });

  app.delete("/api/fixture/guides/:id", (req, res) => {
    const u = reqUser(req), Z = zoneOf(req);
    if (fxEditDeny(res, u, Z)) return;
    const id = +req.params.id;
    // รูปต้องเป็นของ fixture ในพื้นที่ที่คนนี้แก้ได้ ไม่งั้นส่ง ?zone= ของตัวเองแล้วลบรูปพื้นที่อื่นได้
    const owner = Object.keys(store.guides || {}).find((fxid) =>
      Object.values(store.guides[fxid] || {}).some((list) => (list || []).some((x) => x.id === id)));
    if (owner && !Z.ALL.some((f) => f.id === owner)) return res.status(403).json({ error: zoneDenyMsg(u, Z.code), wrongZone: true });
    let hit = null;
    Object.keys(store.guides || {}).forEach((fxid) => {
      const byItem = store.guides[fxid] || {};
      Object.keys(byItem).forEach((k) => {
        const g = (byItem[k] || []).find((x) => x.id === id);
        if (!g) return;
        hit = g;
        byItem[k] = byItem[k].filter((x) => x.id !== id);
        if (!byItem[k].length) delete byItem[k];
      });
      if (!Object.keys(byItem).length) delete store.guides[fxid];
    });
    if (!hit) return res.status(404).json({ error: "ไม่พบรูป" });
    try { fs.unlinkSync(path.join(UPLOAD_DIR, hit.file)); } catch {}
    save([]); broadcast();
    res.json({ ok: true });
  });

  /* ============ 🛠️ เพิ่ม Fixture + แก้รายการเช็ค (5 พ.ย. 2026) ============
   * หน้างาน: "FIXTURE มันยังเพิ่มหรือแก้ไขไม่ได้ · พวกไฟล์หรือค่าตอน Export · ทำเหมือนเพิ่มเครื่องหรือเปลี่ยนฟอร์มเหมือน Daily"
   * สิทธิ์เดียวกับหน้าแก้รายการของ Daily: หัวหน้า/Supervisor/ผู้ดูแล ของพื้นที่นั้น ไม่ต้องใช้รหัสแอดมิน (ระบบจำว่าใครแก้) */
  const fxEditDeny = (res, u, Z) => {
    if (!canApprove(u)) { res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" }); return true; }
    if (!canEditZone(u, Z.code)) { res.status(403).json({ error: zoneDenyMsg(u, Z.code), wrongZone: true }); return true; }
    return false;
  };
  const whoName = (u) => (signName ? signName(u) : (u && u.username)) || "";

  app.post("/api/fixture/items/:fixture/save", (req, res) => {
    const u = reqUser(req), Z = zoneOf(req);
    if (fxEditDeny(res, u, Z)) return;
    const fx = Z.findFx(req.params.fixture);
    if (!fx) return res.status(404).json({ error: "ไม่พบ fixture นี้" });
    const tpl = Z.tplById[fx.tpl];
    if (!tpl) return res.status(400).json({ error: "ไม่พบใบเช็คของ fixture นี้" });
    const b = req.body || {};
    const old = store.overrides[fx.id] || {};
    if (b.baseAt !== undefined && String(b.baseAt || "") !== String(old.at || "")) {
      return res.status(409).json({ conflict: true, error: `${old.by || "มีคน"} เพิ่งแก้ fixture นี้ไป — โหลดใหม่แล้วค่อยแก้ต่อ` });
    }
    const byKey = new Map(tpl.lines.map((l) => [l.key, l]));
    const oldExtra = new Map((old.extra || []).map((e) => [e.key, e]));
    const next = { off: [], forceOn: [], names: {}, specs: {}, measure: {}, extra: [] };
    if (old.hidden) next.hidden = old.hidden;
    // เลขข้อใหม่ต่อจากเลขข้อใหญ่สุดของใบ และไม่ซ้ำเลขที่เคยแจกแล้ว (ลบข้อแล้วเลขนั้นไม่ถูกใช้ซ้ำ ค่าเก่าจะได้ไม่ติดมา)
    let seq = Math.max(old.seq || 0, ...tpl.lines.map((l) => parseInt(l.no, 10) || 0));
    const seen = new Set();
    for (const it of Array.isArray(b.items) ? b.items : []) {
      const key = String(it.key || "");
      const name = String(it.name || "").trim().slice(0, 200);
      if (!name) return res.status(400).json({ error: `ข้อ ${key || "ใหม่"} ยังไม่มีชื่อ` });
      const spec = String(it.spec || "").trim().slice(0, 60);
      const on = it.on !== false, value = !!it.value;
      const l = !it._new && byKey.get(key);
      if (l) {
        seen.add(key);
        if (name !== l.name) next.names[key] = name;
        if (spec !== ((fx.specs && fx.specs[key]) || "")) next.specs[key] = spec;
        if (value !== !!l.measure) next.measure[key] = value;
        const never = !!(fx.months && fx.months[key] && !fx.months[key].length);
        if (never && on) next.forceOn.push(key);
        if (!never && !on) next.off.push(key);
        continue;
      }
      const k = !it._new && oldExtra.has(key) ? key : String(++seq);
      next.extra.push({ key: k, name, measure: value, spec });
      if (!on) next.off.push(k);
    }
    next.seq = seq;
    // ข้อของฟอร์มที่ไม่ได้ส่งมา = ไม่เปลี่ยน
    tpl.lines.forEach((l) => {
      if (seen.has(l.key)) return;
      const k = l.key;
      if (hasKey(old.names, k)) next.names[k] = old.names[k];
      if (hasKey(old.specs, k)) next.specs[k] = old.specs[k];
      if (hasKey(old.measure, k)) next.measure[k] = old.measure[k];
      if ((old.off || []).includes(k)) next.off.push(k);
      if ((old.forceOn || []).includes(k)) next.forceOn.push(k);
    });
    const nm = b.name === undefined ? ((old.head && old.head.name) || "") : String(b.name).trim().slice(0, 120);
    if (nm && nm !== fx.formName) next.head = { name: nm };
    const at = new Date().toISOString(), by = whoName(u);
    const { hist: oldHist, ...before } = old;
    next.hist = [...(oldHist || []), { by, at, before }].slice(-20);
    next.at = at; next.by = by;
    store.overrides[fx.id] = next;
    Object.keys(DATA).forEach(applyEdits);
    save([]); broadcast();
    res.json({ ok: true, at, by });
  });

  /* ซ่อน fixture (ซ่อน ไม่ใช่ลบ) — แนวเดียวกับ retired.json แต่กดจากเว็บได้ · ใบ/ผลตรวจเดิมอยู่ครบ */
  app.post("/api/fixture/items/:fixture/hide", (req, res) => {
    const u = reqUser(req), Z = zoneOf(req);
    if (fxEditDeny(res, u, Z)) return;
    const id = req.params.fixture;
    const fx = Z.ALL.find((f) => f.id === id);
    if (!fx) return res.status(404).json({ error: "ไม่พบ fixture นี้" });
    const ov = store.overrides[fx.id] = store.overrides[fx.id] || { off: [], extra: [] };
    if (req.body && req.body.hidden === false) delete ov.hidden;
    else ov.hidden = { by: whoName(u), at: new Date().toISOString() };
    Object.keys(DATA).forEach(applyEdits);
    save([]); broadcast();
    res.json({ ok: true });
  });
  app.get("/api/fixture/hidden", (req, res) => {
    if (!canApprove(reqUser(req))) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
    const Z = zoneOf(req);
    res.json({ rows: Z.ALL.filter((f) => ovOf(f.id).hidden).map((f) => ({
      id: f.id, no: f.no, name: f.name, by: ovOf(f.id).hidden.by, at: ovOf(f.id).hidden.at })) });
  });

  /* ---------- ไฟล์ใบใหม่ + ถอดใหม่ ใช้ร่วมกันระหว่าง "เพิ่ม Fixture" กับ "เพิ่มฟอร์ม" ----------
   * ⚠ fixture ใหม่เป็น **ชีตจริงในไฟล์จริง** แล้วถอดด้วย extract.js ตัวเดียว (แหล่งความจริงเดียวของการอ่านใบ)
   *   ทุกหน้า/Export/Auto-Export/QR จึงเห็นเหมือน fixture ตัวอื่นทันที ไม่ต้องมีทางเดินแยก
   * ⚠ ไม่เขียนทับไฟล์เดิม (flag wx) และไม่ลบไฟล์ ถอดไม่สำเร็จ = เปลี่ยนชื่อเป็น .failed_<เวลา> ซึ่ง extract ไม่อ่าน
   * BOSCH / KOITO เป็นสำเนาของใบฝั่ง FIXTURE จึงเขียนสองที่ด้วย rel เดียวกัน · KOITO อ่านเฉพาะโฟลเดอร์ใน dirs */
  let fxBusy = "";
  const NEW_DIR = "เพิ่มจากเว็บ";
  const zonesOfNew = (Z) => (Z.code === DEF_ZONE ? [DEF_ZONE] : [DEF_ZONE, Z.code]);
  const relOfNew = (Z, base) => `${(FX_ZONES[Z.code].dirs || [NEW_DIR])[0]}/${base}`;
  const normNo = (s) => { const t = String(s || "").trim(); return /^\d{1,3}$/.test(t) ? t.padStart(4, "0") : t; };
  const noTaken = (zones, no) => zones.some((z) => DATA[z].ALL.some((f) => f.no === no));
  function writeNewFiles(zones, rel, buf) {
    const done = [];
    try {
      for (const z of zones) {
        const dest = path.join(__dirname, ...DATA[z].src, ...rel.split("/"));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, buf, { flag: "wx" });
        done.push(dest);
      }
      return done;
    } catch (e) { parkFiles(done); throw e; }
  }
  function parkFiles(files) {
    const tag = ".failed_" + Date.now().toString(36);
    files.forEach((f) => { try { fs.renameSync(f, f + tag); } catch {} });
  }
  function extractZones(zones) {
    const { execFile } = require("child_process");
    const script = path.join(__dirname, "zones", "FIXTURE", "extract.js");
    return zones.reduce((p, z) => p.then(() => new Promise((ok, no) => {
      execFile(process.execPath, [script, z], { cwd: __dirname, timeout: 10 * 60 * 1000, maxBuffer: 16 * 1024 * 1024 },
        (err, out, errOut) => (err ? no(new Error(String(errOut || err.message).slice(0, 300))) : ok(out)));
    })), Promise.resolve());
  }
  const setHead = (ws, r, c, re, label, val) => {
    const cell = ws.getCell(r, c), t = cellTxt(cell.value);
    if (t.trim() && !re.test(t)) return;       // ช่องนี้ไม่ใช่หัวที่คิดไว้ ไม่แตะ
    cell.value = /:/.test(t) ? t.replace(/:.*$/, ": " + val) : `${label} : ${val}`;
  };
  const RE_NO = /fixture\s*no/i, RE_NAME = /fixture\s*name/i, RE_YEAR = /year/i;

  app.post("/api/fixture/create", async (req, res) => {
    const u = reqUser(req), Z = zoneOf(req);
    if (fxEditDeny(res, u, Z)) return;
    const b = req.body || {};
    const no = normNo(b.no), name = String(b.name || "").trim().slice(0, 120);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/.test(no)) return res.status(400).json({ error: "เลข Fixture ใช้ได้เฉพาะตัวเลข ตัวอังกฤษ และ . _ - (ไม่เกิน 20 ตัว)" });
    if (!name) return res.status(400).json({ error: "ยังไม่ได้ใส่ชื่อรุ่น" });
    const proto = Z.findFx(normNo(b.copyFrom));
    if (!proto) return res.status(400).json({ error: "ไม่พบ Fixture ต้นแบบ — ใส่เลขของตัวที่ใบเหมือนกัน" });
    const zones = zonesOfNew(Z);
    if (noTaken(zones, no)) return res.status(409).json({ error: `เลข ${no} มีอยู่แล้ว (ถ้าซ่อนไว้ ให้กด "ที่ซ่อนไว้" แล้วเลิกซ่อนแทน)` });
    if (fxBusy) return res.status(409).json({ error: `ระบบกำลัง${fxBusy} — รอสักครู่แล้วลองใหม่` });
    const week = /^[1-4]$/.test(String(b.week)) ? String(b.week) : "";
    const rel = relOfNew(Z, (week ? `Week ${week} - ` : "") + no.replace(/[.]+$/, "") + ".xlsx");
    fxBusy = "เพิ่ม Fixture";
    let files = [];
    try {
      const ExcelJS = require("exceljs");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(path.join(__dirname, ...Z.src, ...proto.file.split("/")));
      const ws = wb.worksheets[proto.sheetIndex];
      if (!ws) throw new Error("ไม่พบชีตของ Fixture ต้นแบบ");
      wb.worksheets.filter((x) => x !== ws).forEach((x) => wb.removeWorksheet(x.id));
      ws.name = no;
      setHead(ws, 3, 6, RE_NO, "Fixture no.", no);
      setHead(ws, 3, 10, RE_NAME, "Fixture name", name);
      setHead(ws, 3, 2, RE_YEAR, "Year", new Date().getFullYear());
      /* ค่าพิกัดเป็นของ fixture รายตัว (ต้นแบบคนละชิ้นงาน) เริ่มว่าง ให้กรอกเองในหน้าแก้รายการ */
      Object.keys(proto.specs || {}).forEach((k) => {
        const l = (Z.tplById[proto.tpl].lines || []).find((x) => x.key === k);
        if (l) ws.getCell(l.row + 1, 6).value = null;
      });
      files = writeNewFiles(zones, rel, Buffer.from(await wb.xlsx.writeBuffer()));
      await extractZones(zones);
      zones.forEach(reloadZone);
      if (!DATA[Z.code].byId[no]) throw new Error("ถอดใบแล้วไม่พบเลขนี้");
      // รายการที่แก้ไว้ของต้นแบบติดมาด้วย (เหมือน "เริ่มจากรายการของเครื่อง") ยกเว้นค่าพิกัด/ชื่อรุ่น/การซ่อน
      const po = ovOf(proto.id);
      const copy = {
        off: [...(po.off || [])], forceOn: [...(po.forceOn || [])], names: { ...(po.names || {}) }, measure: { ...(po.measure || {}) },
        extra: (po.extra || []).map((e) => ({ ...e, spec: "" })), specs: {}, seq: po.seq || 0,
        at: new Date().toISOString(), by: whoName(u), from: proto.id,
      };
      store.overrides[no] = copy;
      Object.keys(DATA).forEach(applyEdits);
      save([]); broadcast();
      console.log(`[fixture] ${u.username} เพิ่ม Fixture ${no} จากต้นแบบ ${proto.no} · ${Z.code} · ${rel}`);
      res.json({ ok: true, id: no, no, file: rel });
    } catch (e) {
      parkFiles(files);
      if (files.length) { try { await extractZones(zones); zones.forEach(reloadZone); } catch {} }
      res.status(e.code === "EEXIST" ? 409 : 500).json({ error: e.code === "EEXIST" ? "มีไฟล์ชื่อนี้อยู่แล้ว" : "เพิ่มไม่สำเร็จ: " + e.message });
    } finally { fxBusy = ""; }
  });

  /* ============ ตั้งค่า Auto-Export / เมล ============ */
  app.get("/api/fixture/settings", (req, res) => {
    const Z = zoneOf(req);
    const st = (store.settings || {})[Z.code] || {};
    const m = (mailStore && mailStore()) || {};
    const zt = ((m.zoneTo || {})[Z.code]) || {};
    res.json({
      zone: Z.code,
      netPath: (netExportPath && netExportPath()) || "",
      netOn: !!(netExportOn && netExportOn()),             // สวิตช์ Auto-Export ของ "ทั้งระบบ" (ตั้งที่หน้าตั้งค่าระบบ)
      autoExport: st.autoExport !== false,                 // ไม่เคยตั้ง = เปิด (พฤติกรรมเดิม)
      autoMail: !!st.autoMail,                             // ไม่เคยตั้ง = ปิด (ไม่ส่งเมลโดยไม่ได้สั่ง)
      mailTo: zt.to || "", mailCc: zt.cc || "",
      mailFallback: (m.to || ""),                          // ที่อยู่กลาง ใช้เมื่อไม่ได้ตั้งของพื้นที่นี้
      mailReady: !!(m.host && m.user),
      /* รายชื่อใบที่พื้นที่นี้ใช้อยู่ + จำนวน fixture ต่อใบ — แท็บ "เปลี่ยนฟอร์ม" เอาไปโชว์
       * ให้เห็นก่อนอัป เพราะชื่อไฟล์คือกุญแจ อัปผิดชื่อแล้วระบบไม่รู้จะทับใบไหน */
      forms: [...new Set(Z.FIXTURES.map((f) => f.file))].map((file) => ({
        file, base: path.basename(file), count: Z.FIXTURES.filter((f) => f.file === file).length,
      })),
    });
  });

  app.post("/api/fixture/settings", (req, res) => {
    const u = reqUser(req);
    if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
    const b = req.body || {};
    if (!adminPwOK(b.password)) return res.status(403).json({ error: "รหัสแอดมินไม่ถูกต้อง" });
    const Z = zoneOf(req);
    store.settings[Z.code] = store.settings[Z.code] || {};
    if (b.autoExport !== undefined) store.settings[Z.code].autoExport = !!b.autoExport;
    if (b.autoMail !== undefined) store.settings[Z.code].autoMail = !!b.autoMail;
    save([]);
    if (b.mailTo !== undefined || b.mailCc !== undefined) {
      const m = mailStore();
      m.zoneTo = m.zoneTo || {};
      m.zoneTo[Z.code] = m.zoneTo[Z.code] || {};
      if (b.mailTo !== undefined) m.zoneTo[Z.code].to = String(b.mailTo || "").slice(0, 500);
      if (b.mailCc !== undefined) m.zoneTo[Z.code].cc = String(b.mailCc || "").slice(0, 500);
      saveMain();
    }
    broadcast();
    res.json({ ok: true });
  });

  /* ส่งเมลสรุปของเดือนนั้น (ไม่แนบไฟล์ — 105 ไฟล์ส่งไม่ไหว บอกเป็นตัวเลขพอ) */
  app.post("/api/fixture/mail-now", async (req, res) => {
    const u = reqUser(req);
    if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
    const b = req.body || {};
    if (!adminPwOK(b.password)) return res.status(403).json({ error: "รหัสแอดมินไม่ถูกต้อง" });
    const Z = zoneOf(req);
    const tp = mailTransporter && mailTransporter();
    if (!tp) return res.status(400).json({ error: "ยังไม่ได้ตั้งค่าเมล (SMTP) ที่หน้าตั้งค่าระบบ" });
    const to = mailTo(Z.code);
    if (!to.to) return res.status(400).json({ error: "ยังไม่ได้ใส่อีเมลผู้รับ" });

    const year = +b.year || new Date().getFullYear();
    const month = +b.month || new Date().getMonth() + 1;
    const r = await buildMonthMail(Z, year, month);
    try {
      await tp.sendMail({
        from: (mailStore().from || mailStore().user),
        to: to.to, cc: to.cc,
        subject: r.subject,
        html: mailShell ? mailShell({ title: r.title, body: r.body }) : r.body,
      });
      console.log(`[fixture-mail] ${u.username} ส่งสรุป ${Z.code} -> ${to.to}`);
      res.json({ ok: true, to: to.to, done: r.done, partial: r.partial, none: r.none, wait: r.wait, ng: r.ng });
    } catch (e) { res.status(500).json({ error: "ส่งเมลไม่สำเร็จ: " + e.message }); }
  });

  /* ---------- เนื้อเมลสรุปประจำเดือน ----------
   * ใช้ร่วมกันทั้งปุ่ม "ส่งเดี๋ยวนี้" และรอบส่งอัตโนมัติสิ้นเดือน — เขียนที่เดียว
   * ⚠ ต้องมี **ลิงก์เข้าหน้างาน** ด้วย ไม่ใช่สรุปตัวเลขเปล่า ๆ (หน้างานทักมา 3 ก.ย. 2026:
   *   "ส่งเมลล์ AUTO อ่ะไม่มี LINK ไป หรือมันเป็นแค่สรุป")
   * ลิงก์พ่วง leaderkey แบบเดียวกับ sendLinkMail() ของ Daily หัวหน้าจึงกดจากมือถือ
   * แล้วเข้าได้เลยไม่ต้องล็อกอินใหม่ · ไม่มี leader ในระบบก็ส่งลิงก์เปล่าไป ไม่ใช่ไม่ส่ง
   * ไม่แนบไฟล์ — รอบหนึ่งมี 104 ไฟล์ ส่งไม่ไหว */
  async function buildMonthMail(Z, year, month) {
    let done = 0, partial = 0, none = 0, ng = 0, wait = 0;
    const pend = [];
    Z.FIXTURES.forEach((f) => {
      const need = monthLines(Z, f, month).length;
      const rec = recOf(Z, f.id, year, month);
      const filled = rec ? (rec.items || []).filter((i) => i.result || i.value).length : 0;
      ng += rec ? (rec.items || []).filter((i) => i.result === "X").length : 0;
      if (!filled) { none++; pend.push(f.no); }
      else if (filled < need) { partial++; pend.push(f.no + " (ไม่ครบ)"); }
      else { done++; if (rec && !rec.approved_by) wait++; }
    });
    const link = fixtureLink && fixtureLink(Z.code);
    const title = `สรุปการตรวจเช็ค ${Z.code}`;
    const body = `<div style="font-size:15px;line-height:1.8">
      <p>สรุปการตรวจเช็ค <b>${Z.code}</b> เดือน ${MONTHS_TH[month - 1]} ${year + 543}</p>
      <ul>
        <li>เช็คครบแล้ว <b>${done}</b> ตัว</li>
        <li>เช็คแล้วแต่ยังไม่ครบ <b>${partial}</b> ตัว</li>
        <li>ยังไม่เริ่ม <b>${none}</b> ตัว</li>
        <li>รอหัวหน้าอนุมัติ <b>${wait}</b> ตัว</li>
        <li>ข้อที่ผิดปกติ (X) <b>${ng}</b> จุด</li>
      </ul>
      ${link ? `<p style="margin:18px 0">
        <a href="${link}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;
           padding:12px 22px;border-radius:9px;font-weight:700;font-size:15px">เปิดหน้า ${Z.code} เพื่อเช็ค/อนุมัติ</a>
        </p>
        <p style="font-size:12px;color:#667">เปิดไม่ได้ให้ก๊อปลิงก์นี้ไปวางในเบราว์เซอร์:<br>
        <span style="color:#334">${link}</span><br>
        (ลิงก์ใช้ได้เฉพาะเครื่องที่อยู่ในวง LAN ของโรงงาน)</p>` : ""}
      ${pend.length ? `<p>ที่ยังไม่ครบ (${pend.length} ตัว):<br><span style="font-size:13px;color:#555">${pend.slice(0, 120).join(", ")}${pend.length > 120 ? " …" : ""}</span></p>` : "<p>ครบทุกตัวแล้ว</p>"}
    </div>`;
    return { title, body, done, partial, none, wait, ng,
      subject: `[${Z.code}] สรุปการตรวจเช็ค ${MONTHS_TH[month - 1]} ${year + 543}` };
  }

  /* ส่งเองก็ได้ ตั้งเวลาก็ได้ — ตัวส่งจริงตัวเดียว */
  async function sendMonthMail(Z, year, month) {
    const tp = mailTransporter && mailTransporter();
    if (!tp) return { ok: false, error: "ยังไม่ได้ตั้งค่าเมล (SMTP) ที่หน้าตั้งค่าระบบ" };
    const to = mailTo(Z.code);
    if (!to.to) return { ok: false, error: "ยังไม่ได้ใส่อีเมลผู้รับ" };
    const r = await buildMonthMail(Z, year, month);
    await tp.sendMail({
      from: (mailStore().from || mailStore().user),
      to: to.to, cc: to.cc, subject: r.subject,
      html: mailShell ? mailShell({ title: r.title, body: r.body }) : r.body,
    });
    return { ok: true, to: to.to, done: r.done, partial: r.partial, none: r.none, wait: r.wait, ng: r.ng };
  }

  /* ---------- รอบส่งอัตโนมัติ: วันสุดท้ายของเดือน 08:00 ----------
   * ส่ง "เช้า" ของวันสุดท้าย ไม่ใช่ 22:00 พร้อม Auto-Export — เพราะเมลนี้คือเตือนให้ไปเช็คให้ทัน
   * ส่งตอนสี่ทุ่มก็สายเกินจะทำอะไรแล้ว
   * กันส่งซ้ำด้วย mailKey (ปี-เดือน ต่อพื้นที่) เหมือน netExportKey ของ Auto-Export */
  async function checkMonthEndMail() {
    const now = new Date();
    const isLastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() === now.getDate();
    if (!isLastDay || now.getHours() < 8) return;
    const key = `${now.getFullYear()}-${now.getMonth()}`;
    for (const code of Object.keys(DATA)) {
      const st = (store.settings || {})[code] || {};
      if (!st.autoMail) continue;                       // ไม่เคยตั้ง = ปิด (ไม่ส่งเมลโดยไม่ได้สั่ง)
      if (st.mailKey === key) continue;
      store.settings[code] = st; st.mailKey = key; save([]);
      try {
        const r = await sendMonthMail(DATA[code], now.getFullYear(), now.getMonth() + 1);
        if (r.ok) console.log(`[fixture-mail] ส่งสรุปสิ้นเดือน ${code} -> ${r.to}`);
        else { console.log(`[fixture-mail] ${code} ส่งไม่สำเร็จ: ${r.error}`); st.mailKey = ""; save([]); }
      } catch (e) { console.log(`[fixture-mail] ${code} ส่งไม่สำเร็จ: ${e.message}`); st.mailKey = ""; save([]); }
    }
  }
  setInterval(checkMonthEndMail, 30 * 60 * 1000);   // เช็คทุกครึ่งชั่วโมง
  setTimeout(checkMonthEndMail, 60 * 1000);         // เช็ครอบแรกหลังเปิดเซิร์ฟเวอร์

  /* ============ เปลี่ยนฟอร์ม (อัป .xlsx ใหม่) ============ */
  const formJobs = new Map();
  const FORM_TMP = path.join(__dirname, "db", "fxform_tmp");

  /* ดูก่อนว่าไฟล์ใหม่มีอะไรบ้าง แล้วต่างจากของเดิมยังไง — ยังไม่แตะของจริง */
  app.post("/api/fixture/form/analyze", async (req, res) => {
    const u = reqUser(req);
    if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
    const b = req.body || {};
    const Z = zoneOf(req);
    const name = String(b.fileName || "").replace(/[\\/:*?"<>|]/g, "").trim();
    if (!/\.xlsx$/i.test(name)) return res.status(400).json({ error: "ต้องเป็นไฟล์ .xlsx" });
    const m = String(b.dataUrl || "").match(/^data:[^;]*;base64,(.+)$/);
    if (!m) return res.status(400).json({ error: "อ่านไฟล์ไม่ได้" });
    const buf = Buffer.from(m[1], "base64");
    if (buf.length > 40 * 1024 * 1024) return res.status(400).json({ error: "ไฟล์ใหญ่เกิน 40MB" });

    /* ไฟล์ต้องมีชื่อตรงกับใบที่ระบบใช้อยู่ ไม่งั้นไม่รู้จะเอาไปทับใบไหน
     * (ชื่อไฟล์คือกุญแจ — fixtures.json เก็บ f.file เป็นพาธ relative จากโฟลเดอร์ต้นทาง) */
    const targets = [...new Set(Z.FIXTURES.map((f) => f.file))];
    const hit = targets.find((t) => path.basename(t).toLowerCase() === name.toLowerCase());

    fs.mkdirSync(FORM_TMP, { recursive: true });
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const tmp = path.join(FORM_TMP, id + ".xlsx");
    fs.writeFileSync(tmp, buf);

    /* อ่านคร่าว ๆ ว่าไฟล์ใหม่มีกี่ชีต ชีตไหนบ้าง เทียบกับของเดิม */
    try {
      const ExcelJS = require("exceljs");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(tmp);
      const sheets = wb.worksheets.map((ws) => ws.name);
      /* ชื่อไฟล์ไม่ตรงใบไหน = ใบใหม่ เพิ่ม fixture ทุกชีตในไฟล์ (5 พ.ย. 2026 เดิมตอบ 400 จึงเพิ่มใบใหม่จากเว็บไม่ได้)
       * ชีตที่ไม่ใช่ใบ maintenance ถูก extract.js ข้ามเอง · เลขซ้ำของเดิม = ไม่รับ ไม่งั้นได้การ์ด #2 ของคนละใบ */
      if (!hit) {
        const zones = zonesOfNew(Z);
        const found = wb.worksheets.filter((ws) => /FIXTURE MAINTENANCE RECORD/i.test(cellTxt(ws.getCell(1, 1).value)))
          .map((ws) => normNo((cellTxt(ws.getCell(3, 6).value).match(/fixture\s*no\.?\s*:?\s*([^\s,]+)/i) || [])[1] || ws.name));
        const dup = found.filter((n) => noTaken(zones, n));
        const bad = !found.length ? "ไฟล์นี้ไม่มีชีตใบ FIXTURE MAINTENANCE RECORD เลย — ใช้แบบฟอร์มเดียวกับใบเดิม"
          : dup.length ? `เลข ${dup.join(", ")} มีในระบบอยู่แล้ว — ถ้าจะแก้ใบเดิม ให้ตั้งชื่อไฟล์ตรงกับใบเดิม` : "";
        if (bad) { try { fs.unlinkSync(tmp); } catch {} return res.status(400).json({ error: bad }); }
        formJobs.set(id, { file: tmp, isNew: true, name, zone: Z.code, at: Date.now() });
        return res.json({ ok: true, job: id, isNew: true, dest: relOfNew(Z, name), found,
          needWeek: !/week\s*-?\s*\d/i.test(name), skipped: sheets.length - found.length });
      }
      const before = Z.FIXTURES.filter((f) => f.file === hit);
      const beforeNames = before.map((f) => f.sheetName);
      const missing = beforeNames.filter((n) => !sheets.includes(n));
      const added = sheets.filter((n) => !beforeNames.includes(n));
      formJobs.set(id, { file: tmp, dest: hit, zone: Z.code, at: Date.now() });
      res.json({
        ok: true, job: id, dest: hit,
        before: { fixtures: before.length, sheets: beforeNames },
        after: { sheets },
        missing, added,
        warn: missing.length ? `ไฟล์ใหม่ไม่มีชีต ${missing.join(", ")} ที่ระบบใช้อยู่ — บันทึกแล้ว fixture พวกนี้จะหายจากระบบ` : "",
      });
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch {}
      res.status(400).json({ error: "เปิดไฟล์ไม่ได้: " + e.message });
    }
  });

  /* ยืนยัน -> สำรองใบเดิม -> ทับ -> ถอดข้อมูลใหม่ทั้งพื้นที่ -> โหลดเข้าหน่วยความจำ */
  app.post("/api/fixture/form/save", async (req, res) => {
    const u = reqUser(req);
    if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
    const b = req.body || {};
    if (!adminPwOK(b.password)) return res.status(403).json({ error: "รหัสแอดมินไม่ถูกต้อง" });
    const job = formJobs.get(String(b.job || ""));
    if (!job || !fs.existsSync(job.file)) return res.status(400).json({ error: "ไฟล์หมดอายุแล้ว อัปใหม่อีกครั้ง" });
    if (fxBusy) return res.status(409).json({ error: `ระบบกำลัง${fxBusy} — รอสักครู่แล้วลองใหม่` });
    const Z = DATA[job.zone];
    const before = Z.FIXTURES.length;
    let zones = [job.zone], newFiles = [], rel = job.dest;
    fxBusy = "เปลี่ยนฟอร์ม";
    try {
      if (job.isNew) {
        zones = zonesOfNew(Z);
        const week = /^[1-4]$/.test(String(b.week)) ? `Week ${b.week} - ` : "";
        rel = relOfNew(Z, week + job.name);
        newFiles = writeNewFiles(zones, rel, fs.readFileSync(job.file));
      } else {
        const dest = path.join(__dirname, ...Z.src, job.dest);
        if (fs.existsSync(dest)) fs.copyFileSync(dest, dest + ".bak_" + Date.now().toString(36));
        fs.copyFileSync(job.file, dest);
      }
      /* ถอดใหม่ด้วยสคริปต์ตัวเดิม (เป็นแหล่งความจริงเดียวของกติกาการอ่านใบ)
       * รันเป็นโปรเซสลูก แล้วค่อยโหลด JSON กลับเข้าหน่วยความจำ */
      const out = await extractZones(zones);
      const okReload = zones.map(reloadZone).every(Boolean);
      try { fs.unlinkSync(job.file); } catch {}
      formJobs.delete(String(b.job));
      broadcast();
      console.log(`[fixture-form] ${u.username} ${job.isNew ? "เพิ่มฟอร์ม" : "เปลี่ยนฟอร์ม"} ${job.zone}/${rel} · fixture ${before} -> ${DATA[job.zone].FIXTURES.length}`);
      res.json({
        ok: true, reloaded: okReload, file: rel,
        before, after: DATA[job.zone].FIXTURES.length,
        log: String(out || "").split("\n").filter((x) => x.trim()).slice(-6).join("\n"),
      });
    } catch (e) {
      parkFiles(newFiles);
      res.status(e.code === "EEXIST" ? 409 : 500).json({ error: e.code === "EEXIST" ? "มีไฟล์ชื่อนี้อยู่แล้ว" : "เปลี่ยนฟอร์มไม่สำเร็จ: " + e.message });
    } finally { fxBusy = ""; }
  });

  /* ---------- รายชื่อ fixture (ค้นหา) ---------- */
  /* ---------- กำหนดเช็คครั้งหน้า + ความเร่งด่วน ----------
   * fixture เช็คเดือนละครั้ง กำหนดครั้งหน้า = วันเดิมของเดือนถัดไป ถึง +7 วัน
   * (เป็นช่วง เพราะเดินเช็คทั้งรอบใช้เวลาหลายวัน)
   * ⚠ คิดที่ server ไม่ใช่ที่หน้าเว็บ เพราะต้อง **เรียงก่อนตัด limit** — หน้าเว็บได้มาแค่ 80 ตัว
   *   ถ้าเรียงที่หน้าเว็บ ตัวที่เลยกำหนดซึ่งอยู่ลำดับ 500 จะไม่มีวันโผล่ */
  const iso10 = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const SOON_DAYS = 3;                      // "ใกล้ถึงกำหนด" = เหลือไม่เกิน 3 วัน (หน้างานกำหนดมา)
  function nextDue(iso) {
    const d = new Date(iso + "T00:00:00");
    if (isNaN(d)) return null;
    // เช็ค 31/1 -> ก.พ. มีแค่ 28 ให้เลื่อนมาวันสุดท้ายของเดือนนั้นแทน
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 2, 0).getDate();
    const from = new Date(d.getFullYear(), d.getMonth() + 1, Math.min(d.getDate(), lastDay));
    const to = new Date(from); to.setDate(to.getDate() + 7);
    return { from: iso10(from), to: iso10(to) };
  }
  /* สีการ์ด (หน้างานกำหนดมา 3 ก.ย. 2026):
   *   เขียว = อนุมัติแล้ว · แดง = เลยกำหนด · เหลือง = ใกล้ถึง/ถึงกำหนดแล้ว · ขาว = ยังไม่ถึงคิว
   * "ยังไม่เคยเช็คเลย" = ขาว ตามที่สั่ง ("ยังไม่ทำขาว") ไม่ใช่แดง — ตัวที่ไม่มีประวัติ
   * ยังไม่รู้ว่ากำหนดคือวันไหน จะฟันว่าเลยกำหนดไม่ได้ */
  /* ⚠ done มีอันดับ **เท่ากับ** none โดยตั้งใจ (หน้างานเลือกเอง 4 ก.ย. 2026)
   * ของเดิม done=3 ทำให้ใบที่อนุมัติแล้วถูกดันไปท้ายสุด พอมองรวมกับตัวอื่นเลยเห็นเลขกระโดด
   * (BOSCH เห็นเป็น …1171, 1172, 0945, 1129) หน้างานอ่านแล้วนึกว่าไม่ได้เรียง
   * ตอนนี้: เฉพาะ "ต้องรีบ" (late/soon) ขึ้นบน ที่เหลือเรียงเลข fixture ปนกันไปตามปกติ
   * ความ "อนุมัติแล้ว" ยังบอกด้วยสีเขียว + ป้าย ✓ อยู่แล้ว ไม่ต้องพึ่งลำดับ */
  const DUE_RANK = { late: 0, soon: 1, none: 2, done: 2 };
  function dueOf(rec, last, todayISO) {
    /* ⚠ ใบที่อนุมัติแล้วก็ยังต้องบอก "เช็คครั้งหน้า" ด้วย — ของเดิมคืน due:null ทันที
     * บรรทัดกำหนดครั้งหน้าบนการ์ดเลยหายไปพอกดอนุมัติ (หน้างานทัก 4 ก.ย. 2026)
     * ใช้วันที่บนใบที่อนุมัติเป็นตัวตั้ง ถ้าใบนั้นไม่มีวันที่ค่อยถอยไปใช้ใบล่าสุด
     * state ยังเป็น done เหมือนเดิม การ์ดจึงยังเขียวและอยู่ท้ายแถวตาม DUE_RANK */
    const approved = !!(rec && rec.approved_by);
    const day = (approved && rec.date) || (last && last.date);
    const due = day ? nextDue(day) : null;
    if (approved) return { state: "done", due };
    if (!due) return { state: "none", due: null };
    if (todayISO > due.to) return { state: "late", due };
    const warn = new Date(due.from + "T00:00:00");
    warn.setDate(warn.getDate() - SOON_DAYS);
    if (todayISO >= iso10(warn)) return { state: "soon", due };
    return { state: "none", due };
  }

  app.get("/api/fixture/list", (req, res) => {
    const Z = zoneOf(req);
    const FIXTURES = Z.FIXTURES;
    const q = String(req.query.q || "").trim().toLowerCase();
    const week = String(req.query.week || "");
    const year = +req.query.year || new Date().getFullYear();
    const month = +req.query.month || new Date().getMonth() + 1;
    const limit = Math.min(+req.query.limit || 60, 500);
    /* กรองตามสถานะของ "เดือนที่ดูอยู่": ok = ครบ · part = ยังไม่ครบ · none = ยังไม่ตรวจ
     * ต้องกรองก่อนตัด limit ไม่งั้นเลือก "ยังไม่ตรวจ" แล้วได้มาไม่กี่ตัวเพราะโดนตัดไปก่อน */
    const status = String(req.query.status || "");
    let rows = FIXTURES;
    rows = rows.filter((f) => inWeek(f, week));
    if (q) rows = rows.filter((f) => f.no.toLowerCase().includes(q) || (f.name || "").toLowerCase().includes(q));
    const info = (f) => {
      const rec = recOf(Z, f.id, year, month);
      const need = monthLines(Z, f, month).length;
      const done = rec ? (rec.items || []).filter((i) => i.result || i.value).length : 0;
      const st = !done ? "none" : done < need ? "part" : "ok";
      /* ใบล่าสุด: เดือนนี้ยังไม่เช็ค ให้ถอยไปหาเดือนก่อน ๆ การ์ดจะได้ไม่ว่างเปล่า */
      const last = done ? rec : lastRecOf(Z, f.id, year, month);
      return { f, rec, need, done, st, last };
    };
    let list = rows.map(info);
    if (status) list = list.filter((x) => x.st === status);
    const total = list.length;
    const counts = { ok: 0, part: 0, none: 0 };
    (status ? rows.map(info) : list).forEach((x) => counts[x.st]++);

    /* ⚠ เรียง "ก่อน" ตัด limit — เรียงทีหลังหรือเรียงที่หน้าเว็บไม่ได้
     * เพราะหน้าเว็บได้ไปแค่ 80 ตัวจาก 814 ตัวที่ต้องรีบซึ่งอยู่ลำดับ 500 จะไม่มีวันโผล่
     *
     * ลำดับที่หน้างานสั่ง (4 ก.ย. 2026) — เรียงตาม "งานที่เหลือ" ไม่ใช่ความเร่งด่วนล้วน:
     *   1. ยังไม่ครบ (part)   <- เปิดใบค้างไว้ ต้องกลับไปทำต่อ = ด่วนสุด อยู่บนสุด
     *   2. ยังไม่เช็ค (none)
     *   3. ตรวจครบแล้ว แต่ยังไม่อนุมัติ (ok)
     *   4. อนุมัติแล้ว        <- จบงานแล้ว ไปท้ายสุด
     * ⚠ part ต้องมาก่อน none — ใบที่ค้างครึ่งทางเสียหายกว่าใบที่ยังไม่เริ่ม เพราะคนเช็คคิดว่า
     *   ทำไปแล้ว รอบแรกเอา part กับ none ไว้กลุ่มเดียวกัน หน้างานตีกลับ (ดูภาพ 4 ก.ย. 2026)
     * ในแต่ละกลุ่มค่อยเอา "เลยกำหนด/ใกล้ถึง" ขึ้นก่อน แล้วปิดท้ายด้วยเลข fixture
     * (ถ้าไม่มีชั้นเลขปิดท้าย ลำดับจะแกว่งทุกครั้งที่โหลด เพราะ sort ไม่การันตี stable ข้ามคำขอ) */
    const today = iso10(new Date());
    list.forEach((x) => { x.d = dueOf(x.rec, x.last, today); });
    const PROG = { part: 0, none: 1, ok: 2 };
    const progRank = (x) => (x.rec && x.rec.approved_by ? 3 : PROG[x.st]);
    list.sort((a, b) => (progRank(a) - progRank(b))
      || (DUE_RANK[a.d.state] - DUE_RANK[b.d.state])
      || String(a.f.no).localeCompare(String(b.f.no)));
    const dueCounts = { late: 0, soon: 0, none: 0, done: 0 };
    list.forEach((x) => dueCounts[x.d.state]++);

    rows = list.slice(0, limit).map(({ f, rec, need, done, st, last, d }) => ({
      id: f.id, no: f.no, name: f.name, week: f.week, tpl: f.tpl, need, done, st,
      ng: rec ? (rec.items || []).filter((i) => i.result === "X").length : 0,
      approved: !!(rec && rec.approved_by),
      by: whoOf(rec),                                   // คนเช็คของ "เดือนที่ดูอยู่"
      date: dayOf(rec),
      /* ใบล่าสุดที่เคยเช็ค (อาจเป็นเดือนก่อน) — การ์ดเอาไปโชว์ "เช็คล่าสุด / เช็คครั้งหน้า" */
      last: last ? { year: +last.year, month: +last.month, date: dayOf(last), by: whoOf(last) } : null,
      due: d.due,                                       // { from, to } ของกำหนดครั้งหน้า
      dueState: d.state,                                // late | soon | none | done -> สีการ์ด
      pin: pinOf(Z, f, year, month),                    // เลข Probe Pin ล่าสุด (null = ใบนี้ไม่มีข้อนั้น)
    }));
    res.json({ zone: Z.code, total, shown: rows.length, year, month, status, counts, dueCounts, rows });
  });

  /* ---------- fixture หนึ่งตัว + ใบเช็คของเดือนนั้น ---------- */
  app.get("/api/fixture/item/:id", (req, res) => {
    const Z = zoneOf(req);
    const fx = Z.findFx(req.params.id);
    if (!fx) return res.status(404).json({ error: "ไม่พบ fixture นี้" });
    const year = +req.query.year || new Date().getFullYear();
    const month = +req.query.month || new Date().getMonth() + 1;
    const rec = recOf(Z, fx.id, year, month) || null;
    res.json({
      zone: Z.code,
      // ผู้ดูแลระบบข้ามการบังคับแนบรูปได้ (ไว้ทดสอบ) — หน้าเว็บอ่านค่านี้ ไม่ต้องเดาจาก role
      shotExempt: !!isAdmin(reqUser(req)),
      id: fx.id, no: fx.no, name: fx.name, week: fx.week, tpl: fx.tpl, file: fx.file,
      year, month, monthName: MONTHS_TH[month - 1],
      // ส่งไปทั้งหมด (มี on บอกว่าเดือนนี้ต้องเช็คไหม) + shot บอกว่าข้อนี้บังคับแนบรูป
      /* แนบรูปคู่มือ "ของ fixture ตัวนี้" ในข้อนั้น — หน้าเว็บเอาไปโชว์ใต้หัวข้อ */
      lines: (() => {
        const g = (store.guides || {})[fx.id] || {};
        return linesOf(Z, fx, month).map((l) => {
          const o = needsShotLine(l) ? { ...l, shot: true } : { ...l };
          /* เกณฑ์ + ปุ่ม "เปลี่ยนแล้ว" — หน้าเว็บเอาไปตัดสินสด ๆ ตอนพิมพ์
           * ส่ง band มาจาก server ที่เดียว หน้าเว็บจะได้ไม่ต้องแกะ spec/ชื่อข้อเอง
           * (แกะสองที่ = สองกติกา แล้วสีกับผลตอนบันทึกจะไม่ตรงกัน) */
          const bd = bandOf(l);
          if (bd) o.band = bd;
          o.short = shortName(l.name);      // ชื่อข้อแบบตัดวงเล็บเกณฑ์ออก — หน้าเว็บเอาไปเติมช่อง "ปัญหาที่พบ"
          if (canReplaceLine(l)) {
            o.canReplace = true;
            // เลขที่ค้างมาจากเดือนก่อน (Probe Pin นับสะสม) — หน้าเว็บเอาไปโชว์ข้างช่องกรอก
            const c = carryOf(fx.id, l.key, year, month);
            if (c) o.carry = c;
          }
          const imgs = g[l.key] || [];
          if (imgs.length) o.guides = imgs.map((x) => ({ file: x.file, caption: x.caption || "", v: x.v || 0 }));
          return o;
        });
      })(),
      record: rec,
    });
  });

  /* ---------- ผลตรวจทั้งปีของ fixture ตัวเดียว (ตารางแบบ PM) ----------
   * หน้าเว็บเอาไปวาดเป็นตาราง mx-* ชุดเดียวกับ PM: แถว = ข้อตรวจ · คอลัมน์ = ม.ค.-ธ.ค.
   * ซึ่งตรงกับใบจริงพอดี (ใบ fixture คอลัมน์เป็น Jan..Dec อยู่แล้ว)
   *
   * "ข้อ" ของแต่ละเดือนอาจไม่เท่ากัน เพราะฟอร์มถมบางเดือนไว้ จึงส่ง on[] มาทีละเดือน
   * ให้หน้าเว็บวาดช่องถมเป็นช่องทึบได้ แทนที่จะเป็น "ยังไม่ทำ" */
  app.get("/api/fixture/year/:id", (req, res) => {
    const Z = zoneOf(req);
    const fx = Z.findFx(req.params.id);
    if (!fx) return res.status(404).json({ error: "ไม่พบ fixture นี้" });
    const year = +req.query.year || new Date().getFullYear();

    // ข้อทั้งหมดของใบ (ไม่กรองเดือน) — ใช้เดือน 1 เป็นตัวตั้ง แล้วค่อยเติม on รายเดือน
    const base = linesOf(Z, fx, 1);
    const recs = [];
    for (let mo = 1; mo <= 12; mo++) recs.push(recOf(Z, fx.id, year, mo) || null);
    const onOf = [];
    for (let mo = 1; mo <= 12; mo++) {
      const set = new Set(monthLines(Z, fx, mo).map((l) => l.key));
      onOf.push(set);
    }

    const items = base.map((l) => ({
      key: l.key, no: l.no, name: l.name, spec: l.spec,
      value: l.value, shot: needsShotLine(l),
      on: onOf.map((set) => set.has(l.key)),
      cells: recs.map((r, i) => {
        if (!onOf[i].has(l.key)) return null;               // เดือนนี้ฟอร์มถมไว้
        const it = ((r && r.items) || []).find((x) => x.key === l.key);
        if (!it) return {};                                  // ต้องเช็คแต่ยังไม่ได้กรอก
        /* ส่ง "ชื่อไฟล์รูป" ไปด้วย ไม่ใช่แค่จำนวน — หน้าเว็บเอาไปทำจุด 📷 ที่กดดูรูปได้เลย
         * (mxShotTag ใน shots.js ต้องการรายชื่อไฟล์ ไม่ใช่ตัวเลข) */
        return { result: it.result || "", value: it.value || "", images: it.images || [] };
      }),
    }));

    const months = recs.map((r, i) => {
      const need = onOf[i].size;
      const done = ((r && r.items) || []).filter((x) => x.result || x.value).length;
      return {
        month: i + 1, need, done,
        id: r ? r.id : null,
        date: (r && r.date) || "",
        operator: (r && (r.operator || r.created_by)) || "",
        approved_by: (r && r.approved_by) || "",
        /* หมายเหตุของใบเดือนนั้น — หน้าเว็บเอาไปขึ้นไอคอน 📝 บนหัวคอลัมน์
         * ไม่งั้นคนที่เขียนหมายเหตุไว้ก็ไม่มีใครรู้ว่ามี ต้องไล่เปิดทีละเดือน
         * ⚠ ต้องส่ง noteImages ไปด้วย ไม่งั้นกด 📝 แล้วเห็นแต่ข้อความ ไม่มีรูปให้ดู
         * (ทั้งที่กติกาบังคับให้แนบรูปคู่กับหมายเหตุเสมอ) */
        note: (r && r.note) || "",
        noteImages: (r && r.noteImages) || [],
        /* ปัญหารายข้อของเดือนนั้น — ชุดเดียวกับที่ลงตารางท้ายใบตอน Export เป๊ะ (7 ก.ย. 2026)
         * ⚠ ต้องส่งมาด้วย ไม่งั้นไอคอน 📝 หายไปเลยสำหรับใบที่ "มีปัญหาแต่ไม่ได้เขียนหมายเหตุ"
         *   ซึ่งกลายเป็นกรณีปกติตั้งแต่บันทึกเพิ่มเติมไม่บังคับแล้ว — หน้างานทักมา 7 ก.ย. 2026 */
        probs: problemRowsOf(monthLines(Z, fx, i + 1), r),
        // รูปทั้งใบ + ป้ายชื่อข้อ — กล่องหมายเหตุเอาไปให้กดดูได้ครบในที่เดียว
        photos: sheetPhotos(Z, fx, r),
        ng: ((r && r.items) || []).filter((x) => x.result === "X").length,
      };
    });

    res.json({
      zone: Z.code, id: fx.id, no: fx.no, name: fx.name, week: fx.week, file: fx.file,
      year, shotExempt: !!isAdmin(reqUser(req)), items, months,
    });
  });

  /* ---------- บันทึกผลของเดือนนั้น ----------
   * 1 fixture ต่อ 1 เดือน = 1 ใบ (บันทึกซ้ำ = แก้ใบเดิม ไม่สร้างใบใหม่)
   * เดือนในอนาคตกรอกไม่ได้ ยกเว้นผู้ดูแลระบบ — กติกาเดียวกับ Daily Check */
  app.post("/api/fixture/records", (req, res) => {
    const u = reqUser(req);
    /* ⚠ "ไม่มี user" กับ "user ไม่มีสิทธิ์" คนละเรื่อง ต้องบอกคนละข้อความ (4 ก.ย. 2026)
     * เดิมตอบ 403 "ไม่มีสิทธิ์บันทึกข้อมูล" ทั้งสองกรณี — คนที่เปิดใบกรอกเกิน 30 นาที
     * แล้ว session หมดอายุ จะอ่านว่าบัญชีตัวเองถูกลดสิทธิ์ ทั้งที่แค่ต้องเข้าสู่ระบบใหม่
     * 401 = หมดเวลา/ไม่ได้ล็อกอิน (หน้าเว็บเอาไปเด้งกล่องล็อกอินโดยไม่ปิดใบทิ้ง)
     * 403 = ล็อกอินอยู่แต่สิทธิ์ไม่พอ (เป็น guest) */
    if (!u) return res.status(401).json({ sessionExpired: true,
      error: "หมดเวลาเข้าใช้งาน — เข้าสู่ระบบใหม่แล้วกดบันทึกอีกครั้งได้เลย (ใบที่กรอกไว้ยังอยู่)" });
    if (!canEdit(u)) return res.status(403).json({ error: "ไม่มีสิทธิ์บันทึกข้อมูล — ต้องเข้าสู่ระบบเป็นสมาชิกก่อน" });
    const Z = zoneOf(req);
    if (!canEditZone(u, Z.code)) return res.status(403).json({ error: zoneDenyMsg(u, Z.code), wrongZone: true });
    const b = req.body || {};
    const fx = Z.findFx(b.fixture);
    if (!fx) return res.status(400).json({ error: "ไม่พบ fixture นี้" });
    const year = +b.year, month = +b.month;
    if (!year || !month || month < 1 || month > 12) return res.status(400).json({ error: "ปี/เดือนไม่ถูกต้อง" });
    const now = new Date();
    const curY = now.getFullYear(), curM = now.getMonth() + 1;
    if (!isAdmin(u) && (year > curY || (year === curY && month > curM))) {
      return res.status(400).json({ error: `เลือกเดือนล่วงหน้าไม่ได้ (ตอนนี้คือ ${MONTHS_TH[curM - 1]} ${curY}) — ถ้าจำเป็นต้องให้ผู้ดูแลระบบเป็นคนกรอก`, futureDate: true });
    }
    // เก็บเฉพาะข้อที่เดือนนั้นต้องเช็คจริง กันข้อมูลหลุดเข้าไปในข้อที่ฟอร์มถมไว้
    const mLines = monthLines(Z, fx, month);
    const allow = new Set(mLines.map((l) => l.key));
    const shotKeys = new Set(mLines.filter(needsShotLine).map((l) => l.key));
    /* รูปที่ส่งมาเป็น data: = ของใหม่ (เขียนไฟล์ลง check_images/ ที่เดียวกับ Daily/PM)
     * ถ้าเป็นชื่อไฟล์ = ของเดิม คงไว้ตามนั้น — กติกาเดียวกับ cleanRecordItems() ใน server.js */
    const items = (Array.isArray(b.items) ? b.items : []).filter((i) => allow.has(String(i.key))).map((i) => {
      const out = {
        key: String(i.key),
        result: String(i.result || "").slice(0, 4),
        value: String(i.value || "").slice(0, 60),
      };
      // ติ๊ก "เปลี่ยน Probe/Guide Pin แล้ว" — เก็บไว้ในใบด้วย ไม่งั้นเปิดใบเก่ามาดูจะไม่รู้
      if (i.replaced) out.replaced = true;
      /* "ปัญหาที่พบ / การแก้ใข" ของข้อนั้นเอง (4 ก.ย. 2026) — ตรงกับ 2 คอลัมน์ในใบจริง
       * เดิมให้ไปพิมพ์รวมกันในบันทึกเพิ่มเติม ซึ่งเป็นก้อนเดียวทั้งใบ ไม่ผูกกับข้อ
       * หน้างานทัก: "ที่พิมพ์มันก็จะไปอยู่อื่น ๆ ไม่ใช่หรือ" — ถูกต้อง จึงย้ายมาไว้ที่ข้อ
       * ยาวได้ 200 ตัว พอสำหรับช่องในใบซึ่งกว้าง 5 คอลัมน์ */
      const pb = String(i.problem || "").trim().slice(0, 200);
      const fx2 = String(i.fix || "").trim().slice(0, 200);
      if (pb) out.problem = pb;
      if (fx2) out.fix = fx2;
      /* "แก้เสร็จแล้ว" (7 ก.ย. 2026) — คนกรอกเป็นคนบอกเอง ไม่ใช่ระบบเดา
       * ทำ 2 หน้าที่: (1) ตัดสินว่าต้องมีรูป "หลังแก้ไข" ไหม  (2) ลงคอลัมน์
       * "วันที่แก้ใขเสร็จ" ในใบจริง — ซึ่งเดิมลงได้เฉพาะข้อที่เปลี่ยน Pin เท่านั้น
       * ข้อที่ติ๊ก X แล้วซ่อมเสร็จจึงไม่เคยได้วันที่ ทั้งที่ควรได้ */
      if (i.done) out.done = true;
      const imgs = saveImagesTo(CHECK_IMG_DIR, "fx", Array.isArray(i.images) ? i.images.slice(0, 6) : []);
      if (imgs.length) out.images = imgs;
      const after = saveImagesTo(CHECK_IMG_DIR, "fxafter", Array.isArray(i.imagesAfter) ? i.imagesAfter.slice(0, 6) : []);
      if (after.length) out.imagesAfter = after;
      return out;
    });
    /* ---- ข้อ Probe Pin ต้องมีรูป ----
     * ตรวจ "หลัง" saveImagesTo แล้ว จึงนับรวมรูปเดิมที่ยังถูกส่งกลับมาด้วย (แก้ใบเก่าไม่ต้อง
     * ถ่ายซ้ำ) แต่ถ้าลบรูปออกจนหมดแล้วยังคากรอกผลไว้ ก็ไม่ให้บันทึกเหมือนกัน */
    /* ---- ข้อที่บังคับแนบรูป = ข้อที่ "ต้องกรอกค่า" ห้ามปล่อยว่าง (4 ก.ย. 2026) ----
     * ⚠ เดิมด่านนี้อยู่ฝั่งหน้าเว็บอย่างเดียว (เป็นแค่กล่องเตือนให้ยืนยัน) ซึ่ง **กันไม่ได้จริง**
     * เครื่องที่เปิดหน้าค้างไว้ยังใช้ JS เก่า ยิงบันทึกผ่านมาได้เลย — เกิดขึ้นจริงกับใบ
     * fixture 1128 (4 ก.ย. 2026 11:00 น.) ติ๊ก O ครบ 16 ข้อแต่ Guide Pin 2.1-2.5 กับ
     * Probe Pin ข้อ 10 ว่างทั้งหมด หน้างานจับได้ จึงย้ายมากันที่ server ให้เป็นตัวตัดสินจริง
     * ใช้ชุดเดียวกับกฎรูป (shotKeys) เป๊ะ — "ข้อที่บังคับถ่ายรูป" กับ "ข้อที่ห้ามปล่อยว่าง"
     * คือข้อเดียวกัน (ข้อลมถูกยกเว้นให้ทั้งคู่อยู่แล้ว) */
    const valOf = new Map(items.map((i) => [i.key, String(i.value || "").trim()]));
    const noVal = isAdmin(u) ? [] : [...shotKeys].filter((k) => !valOf.get(k));
    if (noVal.length) {
      return res.status(400).json({
        needValue: noVal,
        error: "ต้องกรอกค่าให้ครบทุกข้อที่บังคับแนบรูป — ยังว่างอยู่: "
          + noVal.map((k) => "ข้อ " + k).join(", "),
      });
    }
    /* ⚠ ข้อที่ติ๊ก X (ผิดปกติ) ก็บังคับแนบรูปเหมือนกัน แม้จะไม่ใช่ข้อที่ต้องวัดค่า
     * (หน้างานสั่ง 4 ก.ย. 2026) — "ผิดปกติ" คือสิ่งที่หัวหน้าต้องเห็นด้วยตาที่สุด
     * บันทึกเพิ่มเติมบังคับรูปอยู่แล้วก็จริง แต่รูปตรงนั้นไม่ผูกกับข้อไหน จึงต้องมีของข้อเองด้วย */
    const noShot = isAdmin(u) ? []
      : items.filter((i) => !(i.images || []).length
          && (i.result === "X" || ((i.result || i.value) && shotKeys.has(i.key))));
    if (noShot.length) {
      const ngOnly = noShot.filter((i) => i.result === "X" && !shotKeys.has(i.key)).map((i) => i.key);
      return res.status(400).json({
        needShot: noShot.map((i) => i.key),
        error: (ngOnly.length && ngOnly.length === noShot.length
          ? "ข้อที่ติ๊ก X (ผิดปกติ) ต้องแนบรูปของข้อนั้นด้วย — ยังไม่มีรูป: "
          : "ข้อที่กรอกค่า/ติ๊ก X ต้องแนบรูปของข้อนั้นด้วย — ยังไม่มีรูป: ")
          + noShot.map((i) => "ข้อ " + i.key).join(", "),
      });
    }
    /* ---- บันทึกเพิ่มเติม: เขียนข้อความแล้วต้องมีรูปด้วย (หน้างานขอมา 4 ก.ย. 2026) ----
     * เหตุผลเดียวกับข้อที่กรอกค่า: หมายเหตุแบบ "พบรอยร้าว" ต้องมีรูปยืนยัน ไม่ใช่พิมพ์ลอย ๆ
     * ผู้ดูแลระบบยกเว้น เหมือนกฎรูปรายข้อ · ไม่มีข้อความ = ไม่บังคับ ลบรูปทิ้งให้เลย */
    /* ⚠ รูปหมายเหตุ **ผูกกับข้อ** แล้ว (4 ก.ย. 2026) — หน้างานถามว่า "แนบ 5 รูปแล้วรู้ได้ไง
     * ว่ารูปไหนของข้อไหน" ซึ่งเดิมไม่รู้จริง ๆ เพราะ noteImages เป็นกองเดียวไม่มีเจ้าของ
     *   b.noteShots = [{ key, images:[...] }, ...]  key = "" แปลว่าไม่เจาะจงข้อ
     * เก็บลง 2 อาเรย์ **ยาวเท่ากันเสมอ**: noteImages (ชื่อไฟล์ — ของเดิม ไม่แตะโครง
     * เพื่อให้ allImagesOf/dropImages/ใบเก่าใช้ได้เหมือนเดิม) กับ noteKeys (เลขข้อของรูปนั้น)
     * ⚠ ยังรับ b.noteImages แบบเก่าอยู่ — แท็บที่เปิดค้างข้ามวันยังส่งของเก่ามา แล้วจะได้
     *   key = "" ทั้งชุด ซึ่งถูกต้องกว่าการเดาข้อให้ */
    const noteTxt = String(b.note || "").trim();
    const noteImages = [], noteKeys = [];
    if (noteTxt) {
      const groups = Array.isArray(b.noteShots) && b.noteShots.length
        ? b.noteShots
        : [{ key: "", images: Array.isArray(b.noteImages) ? b.noteImages : [] }];
      for (const g of groups) {
        if (noteImages.length >= 12) break;      // เพดานรวมทั้งใบ กันใบบวมจนอัปจากมือถือไม่ไหว
        const k = allow.has(String((g && g.key) || "")) ? String(g.key) : "";
        const src = Array.isArray(g && g.images) ? g.images.slice(0, 6) : [];
        saveImagesTo(CHECK_IMG_DIR, "fxnote", src).forEach((file) => {
          if (noteImages.length >= 12) return;
          noteImages.push(file); noteKeys.push(k);
        });
      }
    }
    /* ---- ข้อที่ "มีปัญหา" ต้องกรอก ปัญหาที่พบ + การแก้ใข ของข้อนั้นเอง (4 ก.ย. 2026) ----
     * ⚠ ของเดิมบังคับให้ไปเขียนรวมกันใน "บันทึกเพิ่มเติม" ซึ่ง **ผิดที่** — ข้อความก้อนนั้น
     *   ไม่ผูกกับข้อไหนเลย ตอน Export ก็ลงไปเป็นก้อนเดียวทั้งเดือน หน้างานทักเองว่า
     *   "ที่พิมพ์มันก็จะไปอยู่อื่น ๆ ไม่ใช่หรือ" · ตอนนี้กรอกที่ข้อนั้นเลย ค่าจึงตรงข้อ
     * นับว่า "มีปัญหา" 3 อย่าง เหมือนเดิมเป๊ะ:
     *   1. ติ๊ก X   2. ค่าหลุดเกณฑ์ (ng) / ถึงคิวเปลี่ยน (warn)   3. ติ๊ก "เปลี่ยน Pin แล้ว"
     * ⚠ ตัดสินจากเกณฑ์ที่ใบ/fixture บอกมาตรง ๆ **ไม่คิดเป็น %** — แต่ละตัวขนาดไม่เท่ากัน
     * **บันทึกเพิ่มเติมไม่บังคับอีกแล้ว** เหลือไว้เป็นช่องเขียนเรื่องทั่ว ๆ ไปของทั้งใบ */
    const lineOf = new Map(mLines.map((l) => [l.key, l]));
    const isBad = (i) => {
      if (i.result === "X" || i.replaced) return true;
      const st = judgeVal(bandOf(lineOf.get(i.key)), i.value);
      return st === "ng" || st === "warn";
    };
    const badItems = items.filter(isBad);
    const noProblem = isAdmin(u) ? [] : badItems.filter((i) => !i.problem || !i.fix);
    if (noProblem.length) {
      const nm = (k) => (lineOf.get(k) || {}).name || "";
      return res.status(400).json({
        needProblem: noProblem.map((i) => i.key),
        error: "ข้อที่ผิดปกติต้องกรอก \"ปัญหาที่พบ\" และ \"การแก้ใข\" ของข้อนั้นด้วย — ยังไม่ครบ: "
          + noProblem.map((i) => "ข้อ " + i.key + " " + nm(i.key)).join(" · "),
      });
    }
    /* ---- ข้อที่ "แก้เสร็จแล้ว" ต้องมีรูปหลังแก้ (7 ก.ย. 2026) ----
     * หน้างานขอ: ข้อที่ผิดปกติอยากได้รูปทั้งก่อนและหลังแก้ไข
     * ⚠ **บังคับเฉพาะข้อที่ติ๊ก "แก้เสร็จแล้ว" เท่านั้น** — ถ้าบังคับทุกข้อที่ผิดปกติ
     *   ข้อที่ยังแก้ไม่เสร็จ (รออะไหล่ / รอช่างนอก) จะบันทึกใบทั้งใบไม่ได้เลย ซึ่งเสียงานจริง
     *   กติกานี้หน้างานเลือกเอง 7 ก.ย. 2026 · รูป "ก่อนแก้" ยังบังคับด้วยกฎเดิม (noShot)
     * ติ๊ก "เปลี่ยน Pin แล้ว" = แก้เสร็จ ฝั่งหน้าเว็บติ๊ก done ให้อัตโนมัติ แต่ปลดเองได้ */
    const noAfter = isAdmin(u) ? []
      : badItems.filter((i) => i.done && !(i.imagesAfter || []).length);
    if (noAfter.length) {
      const nm = (k) => (lineOf.get(k) || {}).name || "";
      return res.status(400).json({
        needAfterShot: noAfter.map((i) => i.key),
        error: "ข้อที่ติ๊ก \"แก้เสร็จแล้ว\" ต้องแนบรูปหลังแก้ไขด้วยอย่างน้อย 1 รูป — ยังไม่มี: "
          + noAfter.map((i) => "ข้อ " + i.key + " " + nm(i.key)).join(" · "),
      });
    }
    if (noteTxt && !noteImages.length && !isAdmin(u)) {
      return res.status(400).json({
        needNoteShot: true,
        error: "เขียนบันทึกเพิ่มเติมแล้วต้องแนบรูปด้วยอย่างน้อย 1 รูป",
      });
    }
    /* ---- ด่านรหัสเข้าใช้ ----
     * วางไว้ "ท้ายสุด" ของการตรวจทั้งหมด ด้วยเหตุผลเดียวกับที่ฝั่ง Daily เอา futureDateProblem()
     * ไปไว้ก่อนด่านรหัส: ไม่ควรให้คนพิมพ์รหัสเสร็จแล้วค่อยบอกว่าวันที่/รูปไม่ผ่าน */
    if (!isAdmin(u) && !pcOK(Z, fx, b.passcode)) {
      return res.status(403).json({ error: "รหัสเข้าใช้ไม่ถูกต้อง", needPasscode: true });
    }
    const who = String(b.user_name || "").slice(0, 40) || (u && u.username) || "ไม่ระบุชื่อ";
    const iso = new Date().toISOString();
    let rec = recOf(Z, fx.id, year, month);
    /* ---- กันบันทึกทับงานคนอื่น (4 ก.ย. 2026) ----
     * ใบ fixture เป็น 1 ตัว/1 เดือน = 1 ใบ ตัวบันทึกจึง "ทับของเดิม" เสมอ
     * เจอตอนจำลอง 100 คน: A เปิดใบค้างไว้ · B กรอกใบเดียวกันแล้วบันทึก · A กดบันทึกตามมา
     * -> งานของ B หายทั้งใบพร้อมรูป โดยไม่มีใครรู้ตัว (HTTP 200 เงียบ ๆ)
     * กติกา: หน้าเว็บส่ง baseUpdatedAt = updated_at ของใบตอนที่เปิดมา ถ้าไม่ตรงกับของจริง
     * แปลว่ามีคนแก้คั่นกลาง -> ตอบ 409 พร้อมบอกว่าใครแก้เมื่อไร ให้คนตัดสินใจเอง
     * ยืนยันแล้วส่ง allowOverwrite:1 มาถึงจะเขียนทับ — ท่าเดียวกับ allowDup ของ Daily
     * ⚠ ไม่ส่ง baseUpdatedAt มาเลย = ผ่าน (แท็บที่เปิดค้างข้ามวันยังใช้ JS เก่าอยู่
     *   บล็อกไว้จะกลายเป็นบันทึกไม่ได้ทั้งกะ ซึ่งแย่กว่าปัญหาเดิม) */
    if (rec && b.baseUpdatedAt && !b.allowOverwrite
        && String(b.baseUpdatedAt) !== String(rec.updated_at || "")) {
      return res.status(409).json({
        conflict: true,
        by: rec.updated_by || rec.operator || "คนอื่น",
        at: rec.updated_at || "",
        error: `${rec.updated_by || rec.operator || "คนอื่น"} เพิ่งบันทึกใบนี้ไปแล้ว `
          + `— ถ้าบันทึกทับ ผลและรูปที่เขาเพิ่งกรอกจะหายทั้งหมด`,
      });
    }
    if (rec) {
      // รูปที่ถูกเอาออกตอนแก้ = ลบไฟล์ทิ้ง ไม่งั้นค้างสะสมใน check_images/
      const oldImgs = allImagesOf(rec);
      Object.assign(rec, { items, note: String(b.note || ""), noteImages, noteKeys,
        date: String(b.date || rec.date || "").slice(0, 10),
        updated_by: who, updated_at: iso });
      const keep = new Set(allImagesOf(rec));
      dropImages(CHECK_IMG_DIR, oldImgs.filter((f) => !keep.has(f)));
    } else {
      rec = {
        id: ++store.seq,
        // zone = กรอกมาจากหน้าไหน (ไว้ดูย้อนหลังเฉย ๆ) — ไม่ได้เอาไปกรองใบ ดู recOf()
        zone: Z.code, fixture: fx.id, year, month, items,
        date: String(b.date || "").slice(0, 10),          // วันที่ที่ลงมือตรวจจริง (ใบมีช่องนี้)
        note: String(b.note || ""), noteImages, noteKeys,
        operator: who, created_by: who, created_at: iso, updated_by: who, updated_at: iso,
        approved_by: "", approved_at: "",
      };
      store.records.push(rec);
    }
    save([rec.id]); broadcast();
    res.json({ ok: true, id: rec.id });
  });

  /* ---------- หัวหน้าอนุมัติใบของเดือนนั้น ----------
   * ใบจริงมีช่อง "ผู้อนุมัติ" แยกจาก "ผู้ปฏิบัติงาน" (แถว 31 กับ 29)
   * ที่นี่จึงเก็บชื่อคนอนุมัติแยกกัน แล้ว Export เขียนลงคนละแถวตามใบ
   * ส่ง undo:true = ถอนอนุมัติ (เผลอกดแล้วแก้ได้ ไม่ต้องไปยุ่ง DB) */
  /* ลบใบทั้งใบ — กติกาเดียวกับ DELETE /api/records/:id ของ Daily (canEdit + ต้องอยู่ในพื้นที่ตัวเอง)
   * ใบที่หัวหน้าอนุมัติแล้วต้องเป็นหัวหน้าถึงลบได้ ไม่งั้นของที่ตรวจรับไปแล้วหายได้ด้วยมือใครก็ได้
   * รูปที่ช่างถ่ายไว้ลบตามไปด้วย ไม่งั้นค้างสะสมใน check_images/ */
  app.delete("/api/fixture/records/:id", (req, res) => {
    const u = reqUser(req);
    if (!canEdit(u)) return res.status(403).json({ error: "ไม่มีสิทธิ์ลบข้อมูล" });
    const Z = zoneOf(req);
    if (!canEditZone(u, Z.code)) return res.status(403).json({ error: zoneDenyMsg(u, Z.code), wrongZone: true });
    const id = +req.params.id;
    const i = store.records.findIndex((r) => r.id === id);
    if (i < 0) return res.status(404).json({ error: "ไม่พบใบนี้" });
    const rec = store.records[i];
    if (rec.approved_by && !canApprove(u)) {
      return res.status(403).json({ error: "ใบนี้หัวหน้าอนุมัติแล้ว — ต้องให้หัวหน้าถอนอนุมัติก่อน หรือให้หัวหน้าเป็นคนลบ" });
    }
    store.records.splice(i, 1);
    dropImages(CHECK_IMG_DIR, allImagesOf(rec));   // รวมรูปของบันทึกเพิ่มเติมด้วย
    save([rec.id]); broadcast();
    console.log("[fixture] " + u.username + " ลบใบ " + rec.fixture + " " + rec.month + "/" + rec.year);
    res.json({ ok: true });
  });

  app.post("/api/fixture/records/:id/approve", (req, res) => {
    const u = reqUser(req);
    if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบเท่านั้นที่อนุมัติได้" });
    const rec = store.records.find((r) => r.id === +req.params.id);
    if (!rec) return res.status(404).json({ error: "ไม่พบใบนี้" });
    /* สิทธิ์: อนุมัติได้ถ้ามีสิทธิ์ในพื้นที่ใดพื้นที่หนึ่งที่ fixture ตัวนี้อยู่
     * (fixture ตัวเดียวโผล่ได้หลายพื้นที่ — หัวหน้า BOSCH อนุมัติใบ 1171 ได้ และหัวหน้า
     *  FIXTURE ก็อนุมัติใบเดียวกันได้ เพราะเป็นของจริงตัวเดียวกัน) */
    const zonesOfFx = Object.keys(DATA).filter((z) => DATA[z].byId[rec.fixture]);
    if (zonesOfFx.length && !zonesOfFx.some((z) => canEditZone(u, z))) {
      const rz = rec.zone || zonesOfFx[0];
      return res.status(403).json({ error: zoneDenyMsg(u, rz), wrongZone: true });
    }
    const b = req.body || {};
    if (b.undo) { rec.approved_by = ""; rec.approved_at = ""; }
    else {
      rec.approved_by = String(b.leader_name || (u && u.username) || "").slice(0, 40);
      rec.approved_at = new Date().toISOString();
    }
    save([rec.id]); broadcast();
    res.json({ ok: true, approved_by: rec.approved_by, approved_at: rec.approved_at });
  });

  /* ---------- สรุปทั้งเดือน: ตัวไหนครบ/ยังไม่ครบ/ยังไม่เริ่ม ---------- */
  app.get("/api/fixture/summary", (req, res) => {
    const Z = zoneOf(req);
    const year = +req.query.year || new Date().getFullYear();
    const month = +req.query.month || new Date().getMonth() + 1;
    const week = String(req.query.week || "");
    let list = Z.FIXTURES;
    list = list.filter((f) => inWeek(f, week));
    let done = 0, partial = 0, none = 0, ng = 0, waitApprove = 0;
    const pending = [];
    list.forEach((f) => {
      const need = monthLines(Z, f, month).length;
      const rec = recOf(Z, f.id, year, month);
      const filled = rec ? (rec.items || []).filter((i) => i.result || i.value).length : 0;
      ng += rec ? (rec.items || []).filter((i) => i.result === "X").length : 0;
      if (!filled) { none++; pending.push({ id: f.id, no: f.no, name: f.name, week: f.week, need, done: 0 }); }
      else if (filled < need) { partial++; pending.push({ id: f.id, no: f.no, name: f.name, week: f.week, need, done: filled }); }
      else { done++; if (rec && !rec.approved_by) waitApprove++; }
    });
    res.json({ zone: Z.code, year, month, monthName: MONTHS_TH[month - 1], week, total: list.length, done, partial, none, ng, waitApprove, pending: pending.slice(0, 300) });
  });

  /* ---------- รายการใบที่บันทึกแล้ว (หน้า "รายการทั้งหมด") ----------
   * ไว้ให้หัวหน้าไล่ดูว่าใครเช็คอะไรไปบ้าง แล้วกดอนุมัติทีละใบหรือทั้งหมด
   * ค้นได้ทั้งเลข fixture, ชื่อรุ่น และ **ชื่อคนเช็ค** (หน้างานขอมา) */
  app.get("/api/fixture/records", (req, res) => {
    const Z = zoneOf(req);
    const year = +req.query.year || new Date().getFullYear();
    const month = +req.query.month || 0;              // 0 = ทั้งปี
    const week = String(req.query.week || "");
    const q = String(req.query.q || "").trim().toLowerCase();
    const status = String(req.query.status || "");   // "" | "wait" | "approved"
    /* กรองด้วย "fixture ตัวนี้อยู่ในพื้นที่ที่ดูอยู่ไหม" (Z.byId) ไม่ใช่ r.zone
     * ใบที่กรอกจากหน้า BOSCH จึงโผล่ในหน้า FIXTURE ด้วย เพราะเป็น fixture ตัวเดียวกัน */
    const rows = store.records
      .filter((r) => +r.year === year && (!month || +r.month === month))
      .map((r) => {
        const fx = Z.byId[r.fixture];
        if (!fx) return null;
        const need = monthLines(Z, fx, r.month).length;
        const done = (r.items || []).filter((i) => i.result || i.value).length;
        return {
          id: r.id, fixture: r.fixture, no: fx.no, name: fx.name, week: fx.week,
          year: r.year, month: r.month, date: r.date || "",
          operator: r.operator || r.created_by || "",
          updated_by: r.updated_by || "", updated_at: r.updated_at || "",
          approved_by: r.approved_by || "", approved_at: r.approved_at || "",
          need, done, ng: (r.items || []).filter((i) => i.result === "X").length,
          // นับรูปทั้งก่อนและหลังแก้ไข — ป้าย 📷 ในตารางต้องบอกจำนวนจริงของทั้งใบ
          shots: (r.items || []).reduce((a, i) =>
            a + ((i.images || []).length) + ((i.imagesAfter || []).length), 0),
          note: r.note || "", noteImages: r.noteImages || [],   // 📝 ในตารางต้องกดดูรูปได้ด้วย
          // เหตุผลเดียวกับใน /year/:id — ใบที่มีปัญหาแต่ไม่ได้เขียนหมายเหตุก็ต้องมี 📝 ให้กด
          probs: problemRowsOf(monthLines(Z, fx, r.month), r),
          photos: sheetPhotos(Z, fx, r),                       // + ป้ายว่ารูปไหนของข้อไหน
        };
      })
      .filter((r) => r && inWeek({ week: r.week }, week))
      .filter((r) => !status || (status === "approved" ? !!r.approved_by : !r.approved_by))
      .filter((r) => !q || r.no.toLowerCase().includes(q) || (r.name || "").toLowerCase().includes(q)
        || (r.operator || "").toLowerCase().includes(q) || (r.approved_by || "").toLowerCase().includes(q))
      /* เรียงตาม "วันที่ตรวจ" ใหม่สุดขึ้นก่อน (หน้างานทัก 4 ก.ย. 2026 ว่าวันสลับกันมั่ว)
       * ของเดิมเรียงตามเดือนแล้วตามเลข fixture คอลัมน์วันที่เลยกระโดดไปมาในเดือนเดียวกัน
       * ใบที่ไม่มีวันที่ไปอยู่ท้ายสุดของเดือนนั้น แล้วค่อยเรียงตามเลข fixture กันลำดับแกว่ง */
      .sort((a, b) => (b.month - a.month)
        || String(b.date || "").localeCompare(String(a.date || ""))
        || String(a.no).localeCompare(String(b.no)));
    res.json({
      zone: Z.code, year, month, total: rows.length,
      waitApprove: rows.filter((r) => !r.approved_by).length,
      rows: rows.slice(0, 500),
    });
  });

  /* ---------- อนุมัติทั้งหมด (หัวหน้า/ผู้ดูแล) ----------
   * กติกาเดียวกับ /api/pm/approve-all: อนุมัติเฉพาะใบที่ "มีการกรอกอะไรไปแล้ว"
   * ใบเปล่าไม่ต้องอนุมัติ · ส่ง undo:true = ถอนอนุมัติทั้งชุด */
  app.post("/api/fixture/approve-all", (req, res) => {
    const u = reqUser(req);
    if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
    const Z = zoneOf(req);
    if (!canEditZone(u, Z.code)) return res.status(403).json({ error: zoneDenyMsg(u, Z.code), wrongZone: true });
    const b = req.body || {};
    const year = +b.year || new Date().getFullYear();
    const month = b.month ? +b.month : 0;
    const week = String(b.week || "");
    const undo = !!b.undo;
    const who = String(b.leader_name || (u && u.username) || "-").slice(0, 40);
    const now = new Date().toISOString();
    const hits = store.records.filter((r) => {
      if (+r.year !== year || (month && +r.month !== month)) return false;
      const fx = Z.byId[r.fixture];     // อยู่ในพื้นที่ที่กดอนุมัติไหม (ไม่ได้ดูจาก r.zone)
      if (!fx || !inWeek(fx, week)) return false;
      if (undo ? !r.approved_by : !!r.approved_by) return false;
      return undo || (r.items || []).some((i) => i.result || i.value);   // ใบเปล่าไม่ต้องอนุมัติ
    });
    // เดือนที่ไม่ได้เช็ค -> ใส่ "-" (preview = แค่นับให้หน้าเว็บโชว์ติ๊กในกล่องยืนยัน) — กติกาเดียวกับ PM
    const fill = undo ? [] : fxFillTargets(Z, year, month ? [month] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], week, "");
    if (b.preview) return res.json({ ok: true, preview: true, changed: hits.length, fillCount: fill.length });
    hits.forEach((r) => { r.approved_by = undo ? "" : who; r.approved_at = undo ? "" : now; });
    let filled = 0;
    if (b.fillMissing) fill.forEach((t) => { applyFxDash(Z, t.fx, year, t.month, t.rec, who, now); filled++; });
    if (filled) console.log(`[fixture-approve-all] ใส่ "-" ให้เดือนที่ไม่ได้เช็ค ${filled} ใบ (${Z.code} ${year}${month ? "-" + month : ""}) โดย ${who}`);
    if (hits.length || filled) { save(); broadcast(); }
    res.json({ ok: true, changed: hits.length, filled });
  });

  /* ---------- Approve − : เดือนที่ไม่ได้เช็ค = ใบ "-" ทุกข้อ + อนุมัติในตัว (28 ก.ย. 2026) ----------
   * หน้างานสั่ง: "ปุ่ม Approve − ของ Fixture/BOSCH ยังไม่ได้ทำ — ทำมา" (Daily/PM มีตั้งแต่ 25 ก.ย.)
   * กติกาเดียวกับ pmFillTargets() ใน server.js ทุกข้อ:
   *   ไม่รวมเดือนนี้ (ยังเช็คทัน) · ไม่รวม fixture ที่ยังไม่เคยมีใบจริงสักใบ และเดือนก่อนใบแรกของตัวนั้น
   *   — FIXTURE มี 814 ตัว ถ้าไม่กันไว้ กดอนุมัติทั้งหมดทีเดียวได้ใบขยะหลายพันใบ
   *   · เดือนที่ฟอร์มถมไว้ทั้งใบ (ไม่มีข้อต้องเช็ค) ข้าม · ใบที่มีแต่ยังไม่กรอกอะไรเลย = เติม "-" ลงใบเดิม
   * ใบที่สร้างติดธง dashFill · operator "-" · ผู้อนุมัติ = หัวหน้าที่กด — Export ลง "-" ทั้งคอลัมน์เดือนนั้น
   * ช่างมากรอกใบจริงทีหลังได้ (บันทึกทับใบเดิมตามปกติ) */
  const fxNothing = (r) => !(r.items || []).some((i) => i.result || i.value);
  const fxMonIdx = (y, m) => +y * 12 + (+m - 1);
  function fxFillTargets(Z, year, months, week, fxId) {
    const d = new Date(), cur = fxMonIdx(d.getFullYear(), d.getMonth() + 1);
    const first = {};
    store.records.forEach((r) => {
      if (fxNothing(r)) return;
      const i = fxMonIdx(r.year, r.month);
      if (first[r.fixture] === undefined || i < first[r.fixture]) first[r.fixture] = i;
    });
    const out = [];
    Z.FIXTURES.filter((f) => first[f.id] !== undefined && inWeek(f, week) && (!fxId || f.id === fxId))
      .forEach((fx) => months.forEach((mo) => {
        const i = fxMonIdx(year, mo);
        if (i >= cur || i < first[fx.id] || !monthLines(Z, fx, mo).length) return;
        const rec = recOf(Z, fx.id, year, mo) || null;
        if (rec && !fxNothing(rec)) return;
        out.push({ fx, month: mo, rec });
      }));
    return out;
  }
  function applyFxDash(Z, fx, year, month, rec, who, now) {
    const items = monthLines(Z, fx, month).map((l) => {
      const old = rec && (rec.items || []).find((x) => x.key === l.key);
      return { ...(old || { key: l.key, images: [] }), result: "-", value: "" };
    });
    if (rec) {
      Object.assign(rec, { items, updated_by: who, updated_at: now, approved_by: who, approved_at: now, dashFill: { by: who, at: now } });
      return rec;
    }
    const nr = { id: ++store.seq, zone: Z.code, fixture: fx.id, year, month, items,
      date: "", note: "", noteImages: [], noteKeys: [],
      operator: "-", created_by: who, created_at: now, updated_by: who, updated_at: now,
      approved_by: who, approved_at: now, dashFill: { by: who, at: now } };
    store.records.push(nr);
    return nr;
  }
  app.post("/api/fixture/fill-dash", (req, res) => {
    const u = reqUser(req);
    if (!canApprove(u)) return res.status(403).json({ error: "เฉพาะหัวหน้าหรือผู้ดูแลระบบ" });
    const Z = zoneOf(req);
    if (!canEditZone(u, Z.code)) return res.status(403).json({ error: zoneDenyMsg(u, Z.code), wrongZone: true });
    const b = req.body || {};
    const fx = Z.findFx(b.fixture);
    const year = +b.year, month = +b.month;
    if (!fx || !year || !(month >= 1 && month <= 12)) return res.status(400).json({ error: "ระบุ fixture/เดือนไม่ถูกต้อง" });
    const d = new Date();
    if (fxMonIdx(year, month) > fxMonIdx(d.getFullYear(), d.getMonth() + 1)) return res.status(400).json({ error: "เดือนนี้ยังมาไม่ถึง" });
    if (!monthLines(Z, fx, month).length) return res.status(400).json({ error: "เดือนนี้ฟอร์มถมไว้ทั้งใบ ไม่มีข้อต้องเช็ค" });
    const rec = recOf(Z, fx.id, year, month) || null;
    if (rec && !fxNothing(rec)) return res.status(409).json({ error: "เดือนนี้มีการเช็คไปแล้ว — กด Approve ปกติแทน" });
    const who = String(b.leader_name || (u && u.username) || "-").slice(0, 40);
    const r = applyFxDash(Z, fx, year, month, rec, who, new Date().toISOString());
    save([r.id]); broadcast();
    console.log(`[fixture] ${u.username} Approve − ${Z.code} ${fx.no} ${year}-${month}`);
    res.json({ ok: true, id: r.id });
  });

  /* ---------- รายชื่อสัปดาห์ (รอบเดินเช็ค) ---------- */
  /* รอบเดินเช็ค — มีเฉพาะพื้นที่ที่ใบต้นฉบับแยกโฟลเดอร์ week ไว้ (FIXTURE)
   * BOSCH ใบอยู่แฟ้มเดียวไม่มีรอบ จึงคืนลิสต์ว่าง แล้วหน้าเว็บซ่อนตัวเลือกรอบทิ้ง */
  app.get("/api/fixture/weeks", (req, res) => {
    const Z = zoneOf(req);
    const c = {};
    Z.FIXTURES.forEach((f) => { const k = f.week || "none"; c[k] = (c[k] || 0) + 1; });
    const weeks = Object.keys(c).filter((k) => k !== "none").sort();
    const out = weeks.map((w) => ({ week: w, label: `WEEK ${w}`, count: c[w] }));
    /* "ยังไม่ระบุรอบ" — ปกติต้องไม่มีแล้ว (ใบทุกใบบอกรอบไว้ในชื่อโฟลเดอร์หรือชื่อไฟล์)
     * เหลือไว้เป็นตาข่ายกันพลาด เผื่อวันหน้ามีใบใหม่ที่ตั้งชื่อไม่เหมือนเพื่อน จะได้เห็นว่าตกหล่น
     * ไม่ใช่หายไปเงียบ ๆ — ถ้าเห็นตัวเลือกนี้โผล่ แปลว่าต้องไปดูชื่อไฟล์ใบนั้น */
    if (c.none) out.push({ week: "none", label: "⚠ ยังไม่ระบุรอบ", count: c.none });
    res.json(out);
  });

  /* ============ Export กลับลงใบ .xlsx ต้นฉบับ ============
   * ใบ Fixture เป็น .xlsx อยู่แล้ว จึงเขียนด้วย ExcelJS ตรง ๆ — ไม่ต้องพึ่ง Excel COM
   * เหมือนใบ .xls ของ Daily (เร็วกว่ามาก และทำงานในคอนเทนเนอร์ได้ด้วย)
   *
   * ตำแหน่งที่เขียน (1-based ตาม Excel · แผนที่ใน checklists.json เก็บ row เป็น 0-based)
   *   แถว    = line.row + 1
   *   คอลัมน์ = geo(fx).mon0 + เดือน   (ปกติ I=9 คือ ม.ค. แต่บางชีตเลื่อน — ดู geo())
   *   แถว geo(fx).sign = ชื่อผู้ปฏิบัติงานของเดือนนั้น (ในใบ merge 2 แถว)
   *   แถว geo(fx).appr = ผู้อนุมัติ (merge 2 แถว) — เขียนเฉพาะที่กดอนุมัติแล้ว
   *
   * ⚠ ห้ามเขียนทับช่องที่ฟอร์มถมไว้ — ถมแปลว่าเดือนนั้นไม่ต้องเช็ค (ดู extract.js)
   *   monthLines() กรองให้แล้ว แต่ตรงนี้เช็คซ้ำอีกชั้นกันพลาด
   *
   * เติม "-" ให้ช่องที่ยังไม่ได้กรอกของ "เดือนที่ผ่านมาแล้ว" — กติกาเดียวกับใบ Daily
   *   (ใบที่ส่งให้หัวหน้าต้องไม่มีช่องว่างลอย ๆ) เดือนในอนาคตเว้นว่างไว้ตามเดิม */
  /* ⚠ ตำแหน่งในใบ **ไม่ใช่เลขตายตัว** — อ่านจาก fixtures.json ของ fixture ตัวนั้น
   * เดิมล็อกไว้ที่ ม.ค.=คอลัมน์ I และแถว 28/29/31 เพราะใบส่วนใหญ่เป็นแบบนั้น แต่จาก 843 ชีต
   * มี 154 ชีตที่ตารางยาวกว่า (แถวเซ็นเลื่อนลงไปถึง 46/47/49) และ 1 ชีตที่เดือนอยู่ K..V
   * ถ้าใช้เลขตายตัวจะเขียนทับกลางตารางของใบพวกนั้น — extract.js เก็บ monCol/rows มาให้แล้ว
   * ค่าสำรองด้านล่างไว้เผื่อข้อมูลเก่าที่ยังไม่ได้ถอดใหม่เท่านั้น */
  const geo = (fx) => ({
    mon0: (fx.monCol || 9) - 1,                      // คอลัมน์ก่อน ม.ค.
    date: (fx.rows && fx.rows.date) || 28,           // วันที่ตรวจสอบซ่อมบำรุง
    sign: (fx.rows && fx.rows.sign) || 29,           // ผู้ปฏิบัติงาน (ใบ merge 2 แถว)
    appr: (fx.rows && fx.rows.appr) || 31,           // ผู้อนุมัติ    (ใบ merge 2 แถว)
  });

  /* ---------- ตารางปัญหาท้ายใบ (4 ก.ย. 2026) ----------
   * ทุกใบมีตารางท้ายกระดาษ 4 คอลัมน์: วันที่ | ปัญหาที่พบ | การแก้ใข | วันที่แก้ใขเสร็จ
   * เดิมปล่อยว่างให้เขียนมือ ทั้งที่ข้อมูลอยู่ในระบบครบแล้ว — ตัวนี้เติมให้อัตโนมัติ
   *
   * ⚠ ตำแหน่งตารางไม่ใช่เลขตายตัว: ส่วนใหญ่อยู่ใต้แถวผู้อนุมัติ 3 แถว แต่ไม่ทุกใบ
   *   (ใบ monCol=11 อยู่ใต้ 2 แถว) จึงต้อง **ค้นหาหัวตารางจริง** ไม่ใช่คำนวณเอา
   *   คอลัมน์ยึดจากช่อง "ปัญหาที่พบ": วันที่ = -1, การแก้ใข = +5, วันที่แก้ใขเสร็จ = +10
   *   (ตรวจครบทั้ง 15 แบบ geometry ของ 843 ชีตแล้ว)
   * ⚠ ห้ามเขียนทับบรรทัดที่คนเขียนมือไว้ — เจอช่องที่มีของอยู่แล้วให้หยุด ไม่ใช่เขียนทับ */
  const cellTxt = (v) => String(v == null ? ""
    : (v.richText ? v.richText.map((x) => x.text).join("") : (v.text !== undefined ? v.text : v)));
  function findProbTable(ws, appr) {
    for (let r = appr + 1; r <= Math.min(appr + 8, ws.rowCount); r++) {
      for (let c = 1; c <= ws.columnCount; c++) {
        if (cellTxt(ws.getCell(r, c).value).includes("ปัญหาที่พบ")) {
          return { row: r, date: c - 1, prob: c, fix: c + 5, done: c + 10 };
        }
      }
    }
    return null;   // ใบที่ไม่มีตารางนี้ (หรือชื่อหัวตารางเพี้ยน) = ข้ามไป ไม่เขียนอะไรเลย
  }
  /* แถวว่างที่เขียนได้ใต้หัวตาราง — หยุดทันทีที่เจอแถวที่มีของอยู่แล้ว หรือถึงท้ายฟอร์ม */
  function freeProbRows(ws, P) {
    const rows = [];
    for (let r = P.row + 1; r <= ws.rowCount; r++) {
      if (/Format\s*no/i.test(cellTxt(ws.getCell(r, 1).value))) break;
      let busy = false;
      for (let c = P.date; c <= P.done; c++) if (cellTxt(ws.getCell(r, c).value).trim()) { busy = true; break; }
      if (busy) break;
      rows.push(r);
    }
    return rows;
  }
  /* ตัดวงเล็บเกณฑ์ท้ายชื่อข้อออก (เช่น "…Probe Pin (95,000-100,000)") เพราะเราพิมพ์เกณฑ์
   * ต่อท้ายเองอยู่แล้ว — ช่อง "ปัญหาที่พบ" ในใบแคบ ใส่ซ้ำสองรอบแล้วอ่านไม่ออก */
  const shortName = (n) => String(n || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
  const dm = (d) => (d ? d.slice(8, 10) + "/" + d.slice(5, 7) : "");
  /* ข้อความ "ปัญหาที่พบ" ที่ระบบคิดให้ — ใช้ทั้งตอนเติมช่องให้หน้าเว็บ และตอนเขียนลงใบ
   * (ส่งไปกับ /api/fixture/item ด้วย ชื่อ autoProblem เพื่อให้ข้อความสองที่ตรงกันเป๊ะ)
   * คืน "" ถ้าข้อนั้นไม่มีปัญหา */
function autoProblemText(l, v) {
  if (!l || !v) return "";
  const nm = shortName(l.name);
  if (v.result === "X") return `${nm}: ผิดปกติ`;
  const band = bandOf(l);
  const st = judgeVal(band, v.value);
  if (st === "ng" || st === "warn") {
    const ref = l.spec ? `มาตรฐาน ${l.spec}`
      : `เกณฑ์ ${band.min.toLocaleString("en-US")}-${band.max.toLocaleString("en-US")}`;
    return `${nm} = ${v.value} ` + (st === "warn" ? `(ถึงคิวเปลี่ยน · ${ref})` : `(นอกเกณฑ์ · ${ref})`);
  }
  if (v.replaced) return `${nm}: ถึงกำหนดเปลี่ยน ${isProbeCount(l) ? "Probe Pin" : "Guide Pin"}`;
  return "";
}
const autoFixText = (l, v) => (v && v.replaced
  ? `เปลี่ยน ${isProbeCount(l) ? "PROBE PIN" : "GUIDE PIN"} แล้ว` : "");

  /* ---------- แถวในตารางปัญหาท้ายใบ: **1 ข้อที่มีปัญหา = 1 แถว** (4 ก.ย. 2026) ----------
   * หน้างานเลือกแบบนี้เอง — อ่านแล้วรู้ทันทีว่าข้อไหนเป็นอะไร ไม่ต้องแกะก้อนข้อความรวม
   * ข้อความมาจากช่อง `problem` / `fix` ที่คนกรอกไว้ที่ข้อนั้นเอง (ระบบเติมค่าตั้งต้นให้แล้ว
   * แต่แก้ได้) — ถ้าใบเก่าไม่มีสองช่องนี้ ตกไปใช้ข้อความที่ระบบคิดให้เหมือนเดิม
   * วันที่แก้ใขเสร็จ = วันที่ตรวจ เฉพาะข้อที่ติ๊ก "เปลี่ยนแล้ว" (จบจริง) · ข้อที่ยังติ๊ก X = เว้นว่าง */
  function problemRowsOf(lines, rec) {
    if (!rec) return [];
    const got = {};
    (rec.items || []).forEach((i) => { got[i.key] = i; });
    const out = [];
    lines.forEach((l) => {
      const v = got[l.key];
      if (!v) return;
      const auto = autoProblemText(l, v);
      if (!auto) return;                       // ข้อนี้ไม่มีปัญหา ไม่ต้องลงตาราง
      const prob = (v.problem || "").trim() || auto;
      const fix = (v.fix || "").trim() || autoFixText(l, v);
      /* "วันที่แก้ใขเสร็จ" — ตั้งแต่ 7 ก.ย. 2026 คนกรอกติ๊ก "แก้เสร็จแล้ว" (v.done) เอง
       * ⚠ เงื่อนไขเดิม (replaced && result!=="X") ต้องคงไว้เป็นทางถอย ไม่งั้นใบเก่าที่
       *   เปลี่ยน Pin ไปแล้วจะเสียวันที่แก้เสร็จไปทั้งหมด · ใบเก่าไม่ต้อง migrate
       * ของใหม่ครอบคลุมกว่า: ข้อที่ติ๊ก X แล้วซ่อมเสร็จก็ได้วันที่ด้วย ซึ่งเดิมไม่เคยได้ */
      const fixedDone = v.done || (v.replaced && v.result !== "X");
      out.push({
        date: dm(rec.date),
        prob: `ข้อ ${l.key} ${prob}`,
        fix,
        done: fixedDone ? dm(rec.date) : "",
      });
    });
    /* บันทึกเพิ่มเติมของทั้งใบ (ถ้ามี) ต่อท้ายเป็นแถวของตัวเอง — ไม่ใช่ปัญหาของข้อไหน
     * ไม่ใส่ปนกับข้ออื่น เพราะจะกลับไปเป็นปัญหาเดิมที่ "ไม่รู้ว่าของข้อไหน" */
    const note = String(rec.note || "").trim();
    if (note && out.length) out.push({ date: dm(rec.date), prob: `หมายเหตุ: ${note}`, fix: "", done: "" });
    return out;
  }

  /* ---------- สิ่งที่แก้จากหน้าเว็บ ลงชีตก่อนเขียนผล (5 พ.ย. 2026) ----------
   * ปีบนหัวใบตามปีที่ Export · ชื่อรุ่น/ชื่อข้อ/ค่าพิกัด เขียนทับ · ข้อที่เปิดแทนช่องถม = เอาสีถมออก
   * ข้อที่เพิ่มเอง = แทรกแถวก่อนแถวจบตาราง (แถวรายการเดิมไม่ขยับ ค่าเก่าจึงไม่เลื่อน)
   * คืน G (แถววันที่/ผู้ปฏิบัติงาน/ผู้อนุมัติที่เลื่อนแล้ว) + rowOf ของข้อที่เพิ่ม (1-based) */
  const SHADE = { type: "pattern", pattern: "solid", fgColor: { theme: 0, tint: -0.149 }, bgColor: { indexed: 64 } };
  const NOSHADE = { type: "pattern", pattern: "solid", fgColor: { theme: 0 }, bgColor: { indexed: 64 } };
  const fillCell = (cell, fill) => { cell.style = { ...cell.style, fill }; };
  function parseRange(m) {
    const g = String(m).match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
    return g && { c1: g[1], r1: +g[2], c2: g[3], r2: +g[4] };
  }
  function insertRowsBefore(ws, at, n) {
    const merges = (ws.model.merges || []).map((m) => ({ m, p: parseRange(m) })).filter((x) => x.p);
    const below = merges.filter((x) => x.p.r1 >= at);
    below.forEach((x) => ws.unMergeCells(x.m));
    ws.spliceRows(at, 0, ...Array.from({ length: n }, () => []));
    below.forEach((x) => ws.mergeCells(`${x.p.c1}${x.p.r1 + n}:${x.p.c2}${x.p.r2 + n}`));
    // แถวใหม่หน้าตาเหมือนแถวสุดท้ายของตาราง รวมถึงช่องที่ merge ตามแนวนอน (B:E, F:H)
    const src = at - 1, flat = merges.filter((x) => x.p.r1 === src && x.p.r2 === src);
    for (let i = 0; i < n; i++) {
      const r = at + i;
      ws.getRow(r).height = ws.getRow(src).height;
      for (let c = 1; c <= ws.columnCount; c++) ws.getCell(r, c).style = { ...ws.getCell(src, c).style };
      flat.forEach((x) => ws.mergeCells(`${x.p.c1}${r}:${x.p.c2}${r}`));
    }
    // ใบต้องยังพิมพ์จบแผ่นเดียว
    ws.pageSetup.fitToPage = true; ws.pageSetup.fitToWidth = 1; ws.pageSetup.fitToHeight = 1;
  }
  /* รูปคู่มือของข้อที่เพิ่มเองลงแถวของข้อนั้น (5 พ.ย. 2026) · ใบ fixture ไม่มีช่องรูป จึงวางในช่องค่าพิกัด F ใต้ตัวหนังสือ แล้วเพิ่มความสูงแถว
   * รับเฉพาะ jpg/png/gif ที่ ExcelJS ฝังได้ · อ่านไฟล์หรือขนาดไม่ได้ = ข้ามรูปนั้น ไม่ทำให้ทั้งเล่มพัง */
  async function putGuideImages(wb, ws, fx, key, r, colTo, hasSpec) {
    const list = (((store.guides || {})[fx.id] || {})[key] || []).slice(0, 2);
    let done = 0;
    for (const g of list) {
      try {
        const ext = (String(g.file).match(/\.(jpe?g|png|gif)$/i) || [])[1];
        if (!ext) continue;
        const buffer = fs.readFileSync(path.join(UPLOAD_DIR, g.file));
        const img = await require("jimp").read(buffer);
        const boxH = hasSpec ? 52 : 70, boxW = 66;
        const s = Math.min(1, boxH / img.bitmap.height, boxW / img.bitmap.width);
        const id = wb.addImage({ buffer, extension: /png/i.test(ext) ? "png" : /gif/i.test(ext) ? "gif" : "jpeg" });
        ws.addImage(id, { tl: { col: 5 + done * Math.max(1, (colTo - 5) / 2), row: r - 1 + (hasSpec ? 0.3 : 0.06) },
          ext: { width: Math.round(img.bitmap.width * s), height: Math.round(img.bitmap.height * s) }, editAs: "oneCell" });
        done++;
      } catch {}
    }
    if (done) {
      ws.getRow(r).height = 60;
      if (hasSpec) { const c = ws.getCell(r, 6); c.style = { ...c.style, alignment: { horizontal: "center", vertical: "top" } }; }
    }
  }
  async function patchSheet(wb, ws, Z, fx, year) {
    const G = geo(fx), ov = ovOf(fx.id), rowOf = {};
    if (year) setHead(ws, 3, 2, RE_YEAR, "Year", year);
    if (ov.head && ov.head.name) setHead(ws, 3, 10, RE_NAME, "Fixture name", ov.head.name);
    const merges = ws.model.merges || [];
    // ⚠ คอลัมน์ F บางแถวเป็นบล็อกอ้างอิงเอกสารที่ merge คร่อมหลายแถว ห้ามเขียนทับ ห้ามทาสี
    const inBlockF = (r) => merges.some((m) => { const p = parseRange(m); return p && p.c1 === "F" && p.r1 <= r && p.r2 >= r && p.r2 > p.r1; });
    const paintHead = (r, fill) => { for (let c = 2; c <= G.mon0; c++) if (c < 6 || !inBlockF(r)) fillCell(ws.getCell(r, c), fill); };
    const lines = linesOf(Z, fx, 1);
    lines.forEach((l) => {
      if (l.row == null) return;
      const r = l.row + 1;
      if (hasKey(ov.names, l.key)) ws.getCell(r, 2).value = l.name;
      if (hasKey(ov.specs, l.key) && !inBlockF(r)) ws.getCell(r, 6).value = l.spec;
      if ((ov.forceOn || []).includes(l.key)) {
        paintHead(r, NOSHADE);
        for (let mo = 1; mo <= 12; mo++) fillCell(ws.getCell(r, G.mon0 + mo), NOSHADE);
      }
      if (l.off) paintHead(r, SHADE);    // ข้อที่ปิดถมทั้งแถวเหมือนช่องถมในฟอร์ม ช่องเดือนทำใน buildBook (เดือนที่มีผลยังลงผล)
    });
    const adds = lines.filter((l) => l.extra && !l.off);
    if (adds.length) {
      const at = G.date;                // แถวจบตาราง ("สัญลักษณ์ในการตัดสินใจ")
      insertRowsBefore(ws, at, adds.length);
      for (let i = 0; i < adds.length; i++) {
        const l = adds[i], r = at + i;
        rowOf[l.key] = r;
        ws.getCell(r, 1).value = l.key;
        ws.getCell(r, 2).value = l.name;
        if (!ws.getCell(r, 6).isMerged && G.mon0 > 6) ws.mergeCells(r, 6, r, G.mon0);
        const spec = ws.getCell(r, 6);
        spec.value = l.spec || null;
        spec.style = { ...spec.style, alignment: { horizontal: "center", vertical: "middle" } };
        paintHead(r, NOSHADE);
        for (let mo = 1; mo <= 12; mo++) { ws.getCell(r, G.mon0 + mo).value = null; fillCell(ws.getCell(r, G.mon0 + mo), NOSHADE); }
        await putGuideImages(wb, ws, fx, l.key, r, G.mon0, !!l.spec);
      }
      G.date += adds.length; G.sign += adds.length; G.appr += adds.length;
    }
    return { G, rowOf, lines };
  }

  async function buildBook(Z, year, upToMonth, filterFn) {
    const ExcelJS = require("exceljs");
    const now = new Date();
    const lastMonth = upToMonth || (year < now.getFullYear() ? 12 : now.getMonth() + 1);
    // จัดกลุ่มตามไฟล์ต้นฉบับ — 1 ไฟล์มีหลาย fixture (คนละชีต)
    const byFile = {};
    Z.FIXTURES.filter((f) => (filterFn ? filterFn(f) : true)).forEach((f) => { (byFile[f.file] = byFile[f.file] || []).push(f); });

    const out = [];
    for (const rel of Object.keys(byFile)) {
      const src = path.join(__dirname, ...Z.src, rel);   // โฟลเดอร์ใบต้นฉบับของพื้นที่นั้น
      if (!fs.existsSync(src)) { out.push({ file: rel, ok: false, error: "ไม่พบไฟล์ต้นฉบับ" }); continue; }
      const wb = new ExcelJS.Workbook();
      try { await wb.xlsx.readFile(src); } catch (e) { out.push({ file: rel, ok: false, error: e.message }); continue; }
      let wrote = 0;
      for (const fx of byFile[rel]) {
        const ws = wb.worksheets[fx.sheetIndex];
        if (!ws) continue;
        const { G, rowOf, lines: allLines } = await patchSheet(wb, ws, Z, fx, year);
        const probRows = [];      // ปัญหาของแต่ละเดือน เก็บไว้เขียนตารางท้ายใบทีเดียว
        /* ข้อที่สั่งปิด: เดือนที่เคยมีผลยังลงผลเดิม · เดือนอื่นถมเทา (ความหมายเดียวกับช่องถมในฟอร์ม = ไม่ต้องเช็ค) */
        allLines.filter((l) => l.off && l.row != null).forEach((l) => {
          for (let mo = 1; mo <= 12; mo++) {
            const rec = recOf(Z, fx.id, year, mo);
            const v = rec && (rec.items || []).find((i) => i.key === l.key);
            const text = v ? (v.value || v.result || "") : "";
            const cell = ws.getCell(l.row + 1, G.mon0 + mo);
            if (text) cell.value = text; else fillCell(cell, SHADE);
          }
        });
        for (let mo = 1; mo <= lastMonth; mo++) {
          const lines = monthLines(Z, fx, mo);        // เฉพาะข้อที่เดือนนั้นต้องเช็ค (ข้อที่ถมไว้ไม่อยู่ในนี้)
          if (!lines.length) continue;
          const rec = recOf(Z, fx.id, year, mo);
          const got = {};
          ((rec && rec.items) || []).forEach((i) => { got[i.key] = i; });
          let any = false;
          lines.forEach((l) => {
            const v = got[l.key];
            const text = v ? (v.value || v.result || "") : "";
            if (text) any = true;
            const r = l.row == null ? rowOf[l.key] : l.row + 1;   // ข้อที่เพิ่มเอง = แถวที่ patchSheet แทรกให้
            if (r) ws.getCell(r, G.mon0 + mo).value = text || "-";
          });
          if (any && rec) {
            ws.getCell(G.sign, G.mon0 + mo).value = rec.operator || rec.created_by || "";
            // วันที่ที่ลงมือตรวจ (ไม่ได้กรอกก็เว้นไว้ ไม่เดาให้)
            if (rec.date) ws.getCell(G.date, G.mon0 + mo).value = rec.date.slice(8, 10) + "/" + rec.date.slice(5, 7);
            // ผู้อนุมัติ — เขียนเฉพาะที่หัวหน้ากดอนุมัติแล้วเท่านั้น ยังไม่อนุมัติก็เว้นให้เซ็นเอง
            if (rec.approved_by) ws.getCell(G.appr, G.mon0 + mo).value = rec.approved_by;
          }
          if (any) wrote++;
          probRows.push(...problemRowsOf(lines, rec));
        }
        /* ตารางปัญหาท้ายใบ — เขียนเฉพาะแถวที่ยังว่างจริง ถ้าไม่พอก็เขียนเท่าที่มี
         * (ใบส่วนใหญ่มี 6-15 แถว ส่วน fixture ที่มีปัญหาทุกเดือนถือว่าผิดปกติมากอยู่แล้ว) */
        if (probRows.length) {
          const P = findProbTable(ws, G.appr);
          if (P) {
            const free = freeProbRows(ws, P);
            /* ⚠ แถวว่างในใบมีแค่ 4-15 แถวแล้วแต่ใบ ถ้าปัญหาเยอะกว่านั้น **ห้ามตัดทิ้งเงียบ ๆ**
             * ยุบที่เหลือทั้งหมดลงแถวสุดท้ายแทน — ใบจะแน่นหน่อยแต่ข้อมูลไม่หาย */
            let rows = probRows;
            if (rows.length > free.length && free.length) {
              const head = rows.slice(0, free.length - 1);
              const tail = rows.slice(free.length - 1);
              head.push({
                date: tail[0].date,
                prob: tail.map((p) => p.prob).join(" · "),
                fix: tail.map((p) => p.fix).filter(Boolean).join(" · "),
                done: tail.every((p) => p.done) ? tail[0].done : "",
              });
              rows = head;
            }
            rows.forEach((p, i) => {
              const r = free[i];
              if (r == null) return;
              ws.getCell(r, P.date).value = p.date;
              ws.getCell(r, P.prob).value = p.prob;
              if (p.fix) ws.getCell(r, P.fix).value = p.fix;
              if (p.done) ws.getCell(r, P.done).value = p.done;
            });
          }
        }
      }
      const buf = await wb.xlsx.writeBuffer();
      out.push({ file: rel, ok: true, buffer: Buffer.from(buf), months: wrote, fixtures: byFile[rel].length });
    }
    return out;
  }

  /* ดาวน์โหลดใบเดียว (ไฟล์ต้นฉบับหนึ่งไฟล์ = fixture ราว 10 ตัว) */
  app.get("/api/fixture/export", async (req, res) => {
    const Z = zoneOf(req);
    const year = +req.query.year || new Date().getFullYear();
    const month = +req.query.month || 0;
    const week = String(req.query.week || "");
    const file = String(req.query.file || "");
    try {
      const books = await buildBook(Z, year, month || 0, (f) => (file ? f.file === file : (week ? String(f.week) === week : true)));
      const okBooks = books.filter((b) => b.ok);
      if (!okBooks.length) return res.status(400).json({ error: "ไม่มีไฟล์ให้ export" });
      if (okBooks.length === 1) {
        const name = path.basename(okBooks[0].file).replace(/\.xlsx$/i, "") + ` (${year + 543}).xlsx`;
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", "attachment; filename*=UTF-8''" + encodeURIComponent(name));
        return res.end(okBooks[0].buffer);
      }
      const JSZip = require("jszip");
      const zip = new JSZip();
      okBooks.forEach((b) => zip.file(b.file.replace(/\//g, "_"), b.buffer));
      const buf = await zip.generateAsync({ type: "nodebuffer" });
      const name = `${FX_ZONES[Z.code].label} ${week ? "WEEK " + week + " " : ""}${year + 543}.zip`;
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", "attachment; filename*=UTF-8''" + encodeURIComponent(name));
      res.end(buf);
    } catch (e) {
      res.status(500).json({ error: "สร้างไฟล์ไม่สำเร็จ: " + e.message });
    }
  });

  /* เขียนลงโฟลเดอร์ปลายทาง (Auto-Export) — server.js เรียกตัวนี้ */
  async function exportToDir(zone, dir, year, month) {
    const Z = DATA[String(zone || DEF_ZONE).toUpperCase()] || DATA[DEF_ZONE];
    await fsp.mkdir(dir, { recursive: true });
    const books = await buildBook(Z, year, month || 0, null);
    let ok = 0;
    const errs = [];
    /* โฟลเดอร์ที่สร้างไปแล้วในรอบนี้ — ใบ 105 ใบตกอยู่ในโฟลเดอร์ไม่กี่อัน
     * ไม่จำไว้จะยิง mkdir ข้ามเน็ตซ้ำ 105 ครั้งโดยเปล่าประโยชน์ */
    const madeDirs = new Set();
    for (const b of books) {
      if (!b.ok) { errs.push(b.file + ": " + b.error); continue; }
      // เก็บโครงโฟลเดอร์เดิมของใบไว้ จะได้หาไฟล์เจอเหมือนที่หน้างานคุ้นเคย
      const dest = path.join(dir, b.file.replace(/\//g, path.sep));
      const dd = path.dirname(dest);
      if (!madeDirs.has(dd)) { await fsp.mkdir(dd, { recursive: true }); madeDirs.add(dd); }
      await fsp.writeFile(dest, b.buffer);
      ok++;
    }
    return { ok, total: books.length, errors: errs };
  }

  Object.keys(DATA).forEach((z) => {
    const d = DATA[z];
    // นับใบที่ "เห็นได้จากพื้นที่นี้" (fixture ตัวเดียวกันนับได้ทั้งสองพื้นที่ ตั้งใจ)
    const n = store.records.filter((r) => d.byId[r.fixture]).length;
    const shared = Object.keys(DATA).filter((o) => o !== z)
      .reduce((a, o) => a + d.FIXTURES.filter((f) => DATA[o].byId[f.id]).length, 0);
    console.log(`[fixture] ${z}: ${d.FIXTURES.length} fixture · ใบเช็ค ${d.CHECKLISTS.length} แบบ · บันทึกแล้ว ${n} ใบ`
      + (shared ? ` · ใช้ร่วมกับพื้นที่อื่น ${shared} ตัว` : ""));
  });

  /* ---------- fixture ที่อยู่ 2 พื้นที่ ใบต้องตรงกัน (11 ก.ย. 2026) ----------
   * ผลตรวจใช้ร่วมกันอยู่แล้ว (recOf หาด้วย id ไม่สนพื้นที่) แต่ "ใบ" เป็นคนละไฟล์
   *   Check sheet/Fixture/...            -> zones/FIXTURE/
   *   Check sheet/BOSCH/fixture/...      -> zones/BOSCH/
   * ถ้าสองใบไม่ตรงกัน คนเดียวกันเช็ค fixture ตัวเดียวกันจะเห็นคนละรายการข้อ
   * แล้วแต่ว่าเข้ามาจากหน้าไหน — หน้างานเจอเองมาแล้ว 2 รอบ (เกณฑ์ / ช่องถม)
   * ⚠ แค่เตือน ไม่หยุดเครื่อง — ใบเป็นเอกสารของโรงงาน ต้องให้คนตัดสินว่าใบไหนถูก */
  {
    const zs = Object.keys(DATA).filter((z) => DATA[z].FIXTURES.length);
    const diffs = [];
    for (let i = 0; i < zs.length; i++) for (let j = i + 1; j < zs.length; j++) {
      const A = DATA[zs[i]], B = DATA[zs[j]];
      A.FIXTURES.forEach((a) => {
        const b = B.byId[a.id]; if (!b) return;
        const keys = new Set([...Object.keys(a.months || {}), ...Object.keys(b.months || {}),
                              ...Object.keys(a.specs || {}), ...Object.keys(b.specs || {})]);
        [...keys].forEach((k) => {
          const mA = JSON.stringify((a.months || {})[k]), mB = JSON.stringify((b.months || {})[k]);
          const sA = (a.specs || {})[k] || "", sB = (b.specs || {})[k] || "";
          if (mA !== mB) diffs.push(`No.${a.no} ข้อ ${k} ช่องถม: ${zs[i]}=${mA === undefined ? "-" : mA} / ${zs[j]}=${mB === undefined ? "-" : mB}`);
          else if (sA !== sB) diffs.push(`No.${a.no} ข้อ ${k} เกณฑ์: ${zs[i]}="${sA}" / ${zs[j]}="${sB}"`);
        });
      });
    }
    if (diffs.length) {
      console.log(`[fixture] ⚠ ใบของ fixture ที่อยู่ 2 พื้นที่ไม่ตรงกัน ${diffs.length} จุด `
        + "— คนเดียวกันจะเห็นคนละรายการข้อ แล้วแต่เข้ามาจากหน้าไหน:");
      diffs.slice(0, 20).forEach((d) => console.log("           " + d));
      if (diffs.length > 20) console.log(`           (อีก ${diffs.length - 20} จุด)`);
      console.log("           แก้ที่ใบ .xlsx ต้นฉบับแล้วถอดใหม่ — ดู docs/fixture.md");
    }
  }

  /* zones = รายชื่อพื้นที่ที่มีข้อมูลจริง — server.js ใช้ตอนตรวจความพร้อมของโซนตอนบูต
   * exportToDir(zone, ...) เปลี่ยนลายเซ็นแล้ว (เดิมไม่มีพารามิเตอร์แรก) ตัวเรียกอยู่ที่
   * autoExportToNetwork() ใน server.js ที่เดียว */
  return {
    DATA, zones: Object.keys(DATA).filter((z) => DATA[z].FIXTURES.length),
    /* Auto-Export ถามก่อนว่าพื้นที่นี้เปิดอยู่ไหม (ตั้งจากแผง "อื่นๆ") */
    autoExportOn: (z) => ((store.settings || {})[z] || {}).autoExport !== false,
    linesOf, monthLines, recOf, buildBook, exportToDir,
    getStore: () => store, saveStore: save, MONTHS_TH,
  };
};
