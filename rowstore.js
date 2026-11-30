/* ===== เก็บรายการ "แถวละ 1 ใบ" แทน "ทั้งหมดก้อนเดียว" (16 พ.ย. 2026) =====
 * หน้างาน: "มองอนาคต 10 ปี" — ใบ PM / ใบ Setup / ใบ Fixture / ประวัติเบิก-สั่งอะไหล่ เดิมเก็บเป็น JSON ก้อนเดียวใน *_kv
 * บันทึก 1 ใบ = stringify + เขียนทั้งก้อนใหม่ · ใช้ครบทุกเครื่อง 10 ปี: PM ~50 MB · Fixture ~130 MB ต่อการกดบันทึก 1 ครั้ง
 * = เว็บค้างทุกครั้ง และ WAL โตทีละหลายสิบ MB  (ใบ Daily แก้แบบนี้ไปแล้วตั้งแต่ 2 ก.ย. — docs/scale.md ข้อ ข.)
 *
 * ตาราง <table>(id INTEGER PRIMARY KEY, data TEXT) — ในแรมยังเป็น array เดิมทุกอย่าง โค้ดที่อ่าน/กรองไม่ต้องแก้
 *   save(arr, ids)  ส่ง id ที่เปลี่ยน = stringify เฉพาะแถวนั้น (เร็ว ใช้กับทางบันทึกหลัก)
 *   save(arr)       ไม่ส่ง = เทียบทุกแถวกับที่เขียนไว้ เขียน/ลบเฉพาะที่ต่าง (ถูกเสมอ รวมการลบ แต่ CPU ตามขนาด)
 * ลำดับใน array: โหลดเรียงตาม id (asc = push ต่อท้าย · desc = unshift ใบใหม่ขึ้นก่อน เช่นประวัติอะไหล่)
 *
 * ย้ายของเดิม: ตารางว่าง + มีก้อนเดิมใน *_kv = ก๊อปลงแถวครั้งเดียว · **ก้อนเดิมไม่ลบ** (เป็นจุดย้อนกลับ ณ วันที่ย้าย)
 * ⚠ ย้อนโค้ดกลับไปก่อน 16 พ.ย. 2026 = โค้ดเก่าอ่านก้อนเดิมที่ค้างอยู่ ใบหลังวันย้ายจะไม่เห็น — ต้องเขียนก้อนกลับจากตารางก่อน
 *   หยุดเว็บก่อน แล้ว:  node rowstore.js dump db/data.db <ตาราง> <ตาราง_kv> <คีย์> [desc]   เช่น  pm_rows pm_kv records
 *   ดู docs/scale.md หัวข้อ "แถวละ 1 ใบ"
 */
function rowStore(db, table, opts) {
  if (!/^[a-z_]+$/.test(table)) throw new Error("ชื่อตารางไม่ถูก: " + table);
  const desc = !!(opts && opts.order === "desc");
  db.exec(`CREATE TABLE IF NOT EXISTS ${table} (id INTEGER PRIMARY KEY, data TEXT)`);
  const cache = new Map();                       // id -> JSON ที่อยู่ใน DB ตอนนี้
  const up = db.prepare(`INSERT OR REPLACE INTO ${table}(id,data) VALUES(?,?)`);
  const del = db.prepare(`DELETE FROM ${table} WHERE id=?`);
  // SAVEPOINT แทน BEGIN — เรียกซ้อนในธุรกรรมอื่นได้ไม่พัง
  const tx = (fn) => {
    db.exec("SAVEPOINT rowstore");
    try { fn(); db.exec("RELEASE rowstore"); }
    catch (e) { try { db.exec("ROLLBACK TO rowstore"); db.exec("RELEASE rowstore"); } catch {} throw e; }
  };
  const idOf = (x) => Number(x && x.id);

  return {
    table,
    count() { return db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n; },
    /** โหลดทั้งหมด → array · ถ้าตารางว่างและส่ง legacy (array จาก *_kv) มา = ย้ายลงแถวก่อน */
    load(legacy) {
      if (!this.count() && Array.isArray(legacy) && legacy.length) {
        const bad = legacy.filter((x) => !Number.isFinite(idOf(x)));
        if (bad.length) throw new Error(`${table}: มี ${bad.length} รายการไม่มี id ตัวเลข — ไม่ย้าย`);
        tx(() => legacy.forEach((x) => up.run(idOf(x), JSON.stringify(x))));
        console.log(`[rowstore] ย้าย ${legacy.length} รายการลงตาราง ${table} (ก้อนเดิมใน *_kv ยังอยู่ ไม่ลบ)`);
      }
      const rows = db.prepare(`SELECT id,data FROM ${table} ORDER BY id ${desc ? "DESC" : "ASC"}`).all();
      const out = [];
      for (const r of rows) {
        try { out.push(JSON.parse(r.data)); cache.set(Number(r.id), r.data); }
        catch (e) { console.log(`[rowstore] ${table} id ${r.id} อ่านไม่ออก — ข้าม: ${e.message}`); }
      }
      return out;
    },
    /** เขียนลง DB · ids = เฉพาะที่เปลี่ยน (ไม่ส่ง = เทียบทั้งหมด) · คืนจำนวนแถวที่เขียน/ลบ */
    save(arr, ids) {
      let n = 0;
      tx(() => {
        if (Array.isArray(ids)) {                 // [] = ไม่มีแถวไหนเปลี่ยน (เขียนแค่ค่าอื่น)
          const want = new Set(ids.map(Number));
          const found = new Set();
          for (const x of arr) {
            const id = idOf(x);
            if (!want.has(id)) continue;
            found.add(id);
            const j = JSON.stringify(x);
            if (cache.get(id) !== j) { up.run(id, j); cache.set(id, j); n++; }
          }
          for (const id of want) if (!found.has(id) && cache.has(id)) { del.run(id); cache.delete(id); n++; }
          return;
        }
        const seen = new Set();
        for (const x of arr) {
          const id = idOf(x);
          if (!Number.isFinite(id)) continue;
          seen.add(id);
          const j = JSON.stringify(x);
          if (cache.get(id) !== j) { up.run(id, j); cache.set(id, j); n++; }
        }
        for (const id of [...cache.keys()]) if (!seen.has(id)) { del.run(id); cache.delete(id); n++; }
      });
      return n;
    },
  };
}
module.exports = { rowStore };

/* ย้อนกลับ: เขียนแถวทั้งหมดกลับเป็นก้อนเดียวใน *_kv (ใช้ตอนเว็บหยุดอยู่เท่านั้น) */
if (require.main === module && process.argv[2] === "dump") {
  const [, , , file, table, kvTable, key, order] = process.argv;   // order = desc สำหรับรายการใหม่สุดก่อน (ประวัติ/ใบสั่งอะไหล่)
  if (!file || !/^[a-z_]+$/.test(table || "") || !/^[a-z_]+$/.test(kvTable || "") || !key) {
    console.log("ใช้: node rowstore.js dump <data.db> <ตาราง> <ตาราง_kv> <คีย์> [desc]"); process.exit(1);
  }
  const { DatabaseSync } = require("node:sqlite");
  const d = new DatabaseSync(file);
  const rows = d.prepare(`SELECT data FROM ${table} ORDER BY id ${order === "desc" ? "DESC" : "ASC"}`).all().map((r) => JSON.parse(r.data));
  d.prepare(`INSERT OR REPLACE INTO ${kvTable}(k,v) VALUES(?,?)`).run(key, JSON.stringify(rows));
  d.close();
  console.log(`เขียน ${rows.length} รายการจาก ${table} กลับลง ${kvTable}.${key} แล้ว`);
}
