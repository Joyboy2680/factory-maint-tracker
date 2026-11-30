# public/ — หน้าเว็บ (frontend)

## กฎกลาง: **ทุกหน้าสูงเท่าจอพอดี — เลื่อนได้เฉพาะกล่องเนื้อหา** (18 ก.ย. 2026)

หน้างานสั่ง: *"ทำทุกหน้าให้พอดีกับหน้าจอจะได้ไม่ต้องเลื่อนขึ้นลง"*

เดิมบนมือถือ **ทั้งหน้าเลื่อนทั้งก้อน** — เลื่อนลงไปดูรายการแล้วแถบหัว (ชื่อระบบ + ปุ่ม ☰)
หายขึ้นไปข้างบน จะเปลี่ยนหน้าทีต้องเลื่อนกลับขึ้นสุดทุกครั้ง · ตอนนี้กรอบแอปสูงเท่าจอพอดี
แถบเมนูอยู่กับที่ **เลื่อนได้เฉพาะ `.content` ข้างใน**

| หน้า | โครง | ตัวที่เลื่อน |
| --- | --- | --- |
| index · spare · oee · shift · revision | `.app` > `.sidebar` + `.content` (style.css) | `.content` |
| home.html | `body` > `.wrap` > `#content.cards` | `#content` (การ์ดพื้นที่/ระบบ) |
| fixture.html | `.fx-page` (ไม่มี `.app`) | ทั้งหน้า แต่ `.page-head` เป็น `position:sticky` |
| settings.html (หลังบ้าน — จัดใหม่ 28 ก.ย. 2026) | `.adm-app` = แถบหัว + เมนูซ้าย `.adm-nav` + `.adm-main` · ธีมดำตลอด (`body.dark.adm` + [adm.css](adm.css)) | `.adm-main` · เปิดทีละหัวข้อ (`showSec()` + `#hash`) |
| traceability · station | ของเดิม | ทั้งหน้า แต่แถบหัวเป็น sticky อยู่แล้ว |

กติกาที่ห้ามพัง:

- ⚠ **ห้ามใช้ `100vh` กับอะไรที่ต้อง "เต็มจอ" — ใช้ `100dvh`** แล้วเขียน `100vh` นำหน้าไว้
  บรรทัดหนึ่งเผื่อเบราว์เซอร์เก่า · บนมือถือ `100vh` นับรวมแถบที่อยู่ที่ซ่อน ๆ โผล่ ๆ ด้วย
  ท้ายจอจึงโดนบังตลอด = **ปุ่มบันทึกของใบเช็คหายไปใต้แถบ** ซึ่งเป็นปุ่มที่ต้องกดทุกใบ
  (ไล่เปลี่ยนแล้วทั้ง `.app` · `.modal-card` · `.modal-wide` · ลิ้นชักเมนูมือถือ · lightbox ·
  กล่องดูรูป PM · กล้อง)
- ⚠ **ลูกของ flex ที่ต้องเลื่อนต้องมี `min-height:0`** ไม่งั้นมันยืดตามเนื้อหาแทนที่จะเลื่อนข้างใน
  (`.content`, `.sidebar`, `.nav`, home `.wrap`) — ลืมตัวเดียวก็กลับไปเลื่อนทั้งหน้าเหมือนเดิม
- ⚠ **ห้ามใส่ `max-height:none` ให้ `.content` ในบล็อกมือถือ** ของเดิมมี นั่นแหละคือตัวที่ทำให้
  ทั้งหน้าเลื่อน
- ⚠ `window.scrollTo()` **ไม่มีผลอีกแล้ว** บนหน้าที่มี `.app` (body ไม่ได้เลื่อน)
  ใช้ `el.scrollIntoView()` หรือสั่ง `scrollTop` ที่ตัว container เอง —
  `scrollModalTop()` ใน app.js ทำถูกอยู่แล้ว (ไล่ `scrollTop=0` ทีละ container)
- ⚠ **ห้ามรีเซ็ต `.content.scrollTop` ตอนเปิดโมดัล** — คนหน้างานเสียตำแหน่งที่เลื่อนค้างไว้ในรายการ

**ขนาดแนวตั้งผูกกับ `vh` ไม่ใช่ค่าตายตัว** — จอโรงงานมีตั้งแต่โน้ตบุ๊ก 768px ถึงจอแขวน
เขียนเป็น `clamp(เล็กสุด, Nvh, เท่าเดิม)` แล้วจอเตี้ยหดให้เองโดยไม่ต้องมี breakpoint
และจอใหญ่หน้าตาเหมือนเดิมเป๊ะ · ที่ใช้ท่านี้แล้ว: ช่องปฏิทิน `.cal-cell`
(6 แถวจบในหน้าเดียว) · การ์ด/หัวเรื่อง/ภาพประจำพื้นที่ของ home.html

⚠ **รายการยาวยังต้องเลื่อนอยู่ดี และนั่นถูกแล้ว** — ใบเช็ค 30 ข้อ หรือ FCT 263 เครื่อง
ยัดลงจอเดียวไม่ได้ สิ่งที่แก้คือ *ไม่ต้องเลื่อนเพื่อไปหาปุ่ม* ไม่ใช่ทำให้ข้อมูลหายไปจากจอ


## 📝 ป้ายบอกว่าใบนั้นมีบันทึกเพิ่มเติม (9 ก.ย. 2026)

หน้างานสั่ง: *"เวลาบันทึกแล้วมีบันทึกเพิ่มเติมใน DAILY PM มันไม่มีกระดาษบอกเหมือน BOSCH FIXTURE"*
ปัญหาเดียวกับที่ใบ fixture เจอเมื่อ 4 ก.ย. — เขียนหมายเหตุไว้แล้วไม่มีใครรู้ว่ามี
ต้องไล่เปิดใบทีละวัน/ทีละเดือนถึงจะเจอ

`noteTag(rec, kind)` / `openNoteBox(id, kind)` / `bindNoteTags(root)` ใน app.js · CSS `.mx-note`
ยกหน้าตามาจาก `.fx-mx-note` ของ fixture เป๊ะ — หน้างานต้องจำสัญลักษณ์เดียวกันทุกที่
ติดไว้ 3 จุด: หัวคอลัมน์วันที่ของตาราง Daily · หัวคอลัมน์เดือนของตาราง PM ·
หัวการ์ดในหน้าต่างรายวันของปฏิทิน (**การ์ดพับอยู่โดยปริยาย** ไม่ติดตรงนี้ก็ไม่มีใครเห็น)

กติกาที่พลาดง่าย:

- **ขึ้นเมื่อมีหมายเหตุ _หรือ_ ปัญหาที่พบ อย่างใดอย่างหนึ่ง** — ใบที่มีปัญหา 4 ข้อแต่ไม่ได้เขียน
  หมายเหตุก็ต้องมี 📝 ให้กด (บทเรียนจาก fixture 7 ก.ย.)
- ชื่อฟิลด์ **คนละชุดกันระหว่าง Daily กับ PM** — Daily ใช้ `problem/fix/done`,
  PM ใช้ `ngNote/ngFix/ngFixed` (+ ช่อง `note` รายข้ออีกช่อง) · ดู `NOTE_FIELDS`
- ชื่อข้อ: Daily เก็บติดมากับ `item` ส่วน **PM ไม่เก็บ** ต้องไปหยิบจาก `PM_CHECKLISTS`
- ⚠ `noteHead()` มีไว้กันชื่อข้อซ้ำสองรอบ — ข้อความ "ปัญหาที่พบ" ที่ prob.js เติมให้อัตโนมัติ
  **ขึ้นต้นด้วยชื่อข้อหรือเลขข้ออยู่แล้ว** เติม "ข้อ N. ชื่อข้อ" ทับไปดื้อ ๆ จะได้
  "ข้อ 2. 2. ตรวจสอบ Guide Lock Jig = 9..." (เจอจริงตอนทดสอบ)
- ⚠ ใช้ `shotsOfRec()` ตรง ๆ ไม่ได้ มันไม่เอา `imagesAfter` — กล่องนี้ต้องเห็นรูปหลังแก้ไขด้วย
  จึงมี `noteShots()` แยก
- ⚠ ในหน้าต่างรายวันต้อง `bindNoteTags()` **ก่อน** ตัวย่อ/ขยายการ์ด และปุ่มต้อง
  `stopPropagation()` ไม่งั้นกด 📝 แล้วการ์ดพับแทน

## 📝 แจ้งเตือนหัวหน้าเมื่อช่างเขียน "บันทึกเพิ่มเติม" ในใบ Daily (14 ก.ย. 2026)

หน้างานสั่ง: *"DAILY ทุกตัวมีช่องกรอก ถ้ากรอกไปก็ให้มีแจ้งเตือน ให้หัวหน้าเช็คว่ากรอกอะไรมา"*

ช่องที่หมายถึงคือ `#fNote` = **บันทึกเพิ่มเติม (ทั้งใบ)** → `rec.note`

| ส่วน | ที่อยู่ |
| --- | --- |
| ติดธงตอนบันทึก/แก้ | `stampNoteAlert()` ใน server.js → `rec.noteAlert = {at, by}` |
| รายการรออ่าน | `GET /api/records/note-alerts?zone=` (หัวหน้า/ผู้ดูแล) |
| รับทราบ | `POST /api/records/note-seen` `{ids:[...]}` → `noteAlert.seenAt/seenBy` |
| ปุ่มลอย `📝 บันทึกใหม่ N` | `#noteAlertPill` ใน index.html · `loadNoteAlerts()` / `openNoteAlerts()` ใน app.js |

- ⚠ **ติดธงเฉพาะตอนข้อความเปลี่ยน** — แก้ใบเรื่องอื่นไม่เตือนซ้ำ · ลบข้อความจนว่าง = ถอนธง
- ⚠ **ใบเก่าก่อน 14 ก.ย. 2026 ไม่มีธง** = ไม่เด้งย้อนหลังเป็นร้อยใบ · ใบจาก copy-day ไม่ติดธง
- ⚠ **ถาม server ทุกครั้ง ห้ามกรองจาก `allRecords`** — มันมีแค่ช่วงวันที่กำลังดู
  ใบเก่ากว่านั้นที่ยังไม่มีคนอ่านจะหายเงียบ
- ⚠ เรียกจาก `refreshAll()` — SSE มาเมื่อไรปุ่มก็อัปเดตเอง ไม่ต้องตั้งเวลาถามซ้ำ
- ⚠ **ไม่เด้งกล่องใส่หัวหน้าเอง** (อาจกำลังกรอกใบอยู่) ปุ่มกระพริบ 2 ครั้งตอนมีใบใหม่เพิ่ม
- ⚠⚠ **"📝 บันทึกใหม่" เป็นเมนูในแถบข้าง (`.nav-item.nav-note`) + เลขมุมปุ่ม ☰ บนมือถือ (`#noteAlertDot`)**
  ลองมาแล้ว 2 ที่ พังทั้งคู่ (14 ก.ย. 2026): ลอยมุมจอ = ทับแถบปุ่มบันทึกของใบเช็คบนมือถือ (*"เกะกะ บันทึกในโทรศัพท์ยาก"*) ·
  ยัดในแถวหัว `.brand` = แถบข้างกว้าง 230px ☰ หลุดกรอบ 27px ชื่อขึ้น 3 บรรทัด (*"มันเลยกรอบทั้งในคอมและโทรศัพท์"*)
  ⚠ ผูกคลิกด้วย `addEventListener` — `bindUI()` วนตั้ง `.onclick` ให้ทุก `.nav-item` ทีหลัง ใช้ `.onclick` จะโดนทับ
  ⚠ `.nav-item` ตั้ง `display:flex` ชนะ `[hidden]` ต้องมี `.nav-item.nav-note[hidden]{display:none}`
  ตรวจด้วย Playwright แล้ว: คอม 1366 (กาง/ย่อ) · มือถือ 360 (แถวหัว/ลิ้นชัก/กล่องรายการ) ไม่มีอะไรล้นกรอบ
- ⚠ "ดูทั้งใบ" โผล่เฉพาะใบที่อยู่ใน `allRecords` (เปิด `showRecordDetail` ได้) — ใบนอกช่วงยังอ่านข้อความ
  และกดรับทราบได้ในกล่องเดียวกัน

ตอน Export ข้อความนี้ลงกล่อง "บันทึกเพิ่มเติม" ของฟอร์มจริงด้วย — ดู [docs/xls-forms.md](../docs/xls-forms.md)

## ห้ามปล่อยให้คำสั่งล้มแล้วเงียบ (9 ก.ย. 2026)

`api()` ใน app.js เคยเป็น `fetch(...).then(r=>r.json())` เฉย ๆ ไม่มี `.catch`
เน็ตกระตุกทีเดียว หรือ server ตอบเป็นหน้า HTML แทน JSON = promise reject ลอย
**จอไม่ขยับเลยสักนิด** ไม่มี alert ไม่มี toast โมดัลไม่ปิด ช่างคิดว่ามือถือค้างแล้วกดซ้ำ
ส่วนใบเช็คที่กรอกมาทั้งใบไม่เข้าระบบ โดยไม่มีใครรู้ (เจอตอนจำลองการใช้งาน ดู [../docs/scale.md](../docs/scale.md))

กติกาที่ใช้ตอนนี้ — สามชั้น อย่าถอดชั้นไหนออก:

1. `api()` **แปลงทุกความล้มเหลวเป็น `throw new Error(<ข้อความภาษาคน>)`**
   fetch ล้ม = "ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"
   ตอบไม่ใช่ JSON = บอกรหัสสถานะไปด้วย · **ห้ามคืน object `{error}` แทนการ throw**
   เพราะตัวเรียกหลายที่คาดหวัง array (`await api("/api/records?…")||[]`) แล้วจะไปพังที่ `.map` แทน
2. **ตัวเรียกต้องมี try/catch ของตัวเอง** จะได้บอกได้ว่าล้มตอนทำอะไรอยู่
   `saveRecord()` เป็นตัวอย่าง: `send()` คืน `null` = ไม่สำเร็จ (บอกผู้ใช้ไปแล้ว)
   ทุกจุดที่เรียกต้องเช็ค `if(!r)return;` ก่อนใช้ต่อ
   ⚠ **ล้มแล้วห้ามปิดโมดัล ห้ามล้างฟอร์ม** ของที่กรอกต้องอยู่ในจอให้กดบันทึกซ้ำได้
3. `appver.js` มี `unhandledrejection` + `error` เป็น **ตาข่ายรับตัวสุดท้าย** ขึ้นแถบแดงล่างจอ
   (`errBar()` · CSS `.err-bar` ใน style.css ลอยสูงกว่าแถบ "มีเวอร์ชันใหม่")
   เป็นตาข่าย **ไม่ใช่ทางแก้** — มันบอกได้แค่ว่ามีอะไรพัง ไม่รู้ว่าพังตอนทำอะไร
   ไฟล์นี้ถูกโหลดโดย index.html กับ fixture.html เท่านั้น หน้าอื่นยังไม่มีตาข่าย

**ปุ่มที่ยิงงานไปเซิร์ฟเวอร์ต้องบอกว่ากำลังทำงานอยู่** — `disabled = true` + เปลี่ยนข้อความเป็น
"กำลังบันทึก…" แล้วคืนค่าเดิมใน `finally` · ตอนคนเยอะคิวยาว 3–6 วินาที เดิมกดแล้วจอนิ่ง
ช่างจึงกดซ้ำ ใบที่สองเด้ง 409 "มีคนบันทึกใบนี้ตัดหน้าไป (โดย \<ชื่อตัวเอง\>)" ซึ่งอ่านแล้วงงมาก


> Claude Code โหลดไฟล์นี้ให้เองตอนแตะไฟล์ใน `public/` — อ่านคู่กับ [../CLAUDE.md](CLAUDE.md)

## กฎกลาง: **ข้อที่ "กรอกค่า" ต้องมีรูปของข้อนั้นเอง — ไม่มีข้อยกเว้น**

ตัวเลขที่ช่างพิมพ์เองย้อนตรวจไม่ได้ ต่างจาก O/X ที่ดูจากใบก็รู้ว่าปกติหรือไม่
จึงบังคับให้แนบรูปคู่เสมอ **บล็อกจริง ไม่ใช่แค่เตือน** และบังคับ **ทั้งฝั่งหน้าเว็บและ server**
(หน้าเว็บกันอย่างเดียวไม่พอ — ยิง API ตรงก็ผ่าน)

| ระบบ | "ข้อกรอกค่า" ดูจาก | ตัวตัดสิน |
| --- | --- | --- |
| Daily | `spec` เป็นช่วงตัวเลข เช่น "0.4-0.6 Mpa" · **หรือ `±ตัวเลข` เฉพาะพื้นที่ใน `TOL_ZONES` (SIS, ROBOT_SOLDERING, FCT, MAKITA)** — `isValueEntry(spec, machine)` / `isValueEntryFor()` ต้องตรงกัน · **หรือ `it.valSpec`** (ข้อ O/X + ค่า — `.chk-dual` มีทั้งปุ่มและช่องเลข, ติดโดย `DUAL_RULES` ฝั่ง server) | `valueShotMissing()` ใน server.js |
| Fixture | `l.measure` จาก extract.js (ชื่อข้อขึ้นต้นว่า วัดขนาด / ตัวที่ N / จำนวนครั้งที่ใช้) | `needsShotLine()` ใน fixture.js |
| PM | ข้อที่ฟอร์มมี **ช่องกรอกค่า** (`it.vals` / `PM_VAL_SLOTS`) — ต้องกรอกครบทุกช่อง **และ** มีรูป (24 ก.ย. 2026) · **ใบเดือนนี้ขึ้นไป ข้อพวกนี้ข้ามไม่ได้** (ยังไม่ทำ = บันทึกไม่ได้ เว้นแต่กด "–" · 20 ต.ค. 2026) | `pmCheckMissing()` ใน server.js คู่กับ `savePmRecord()` · ดู [docs/check-photos.md](../docs/check-photos.md) |

## ข้อ "ระบุตัวตนของ Jig / Fixture" — บังคับกรอก ไม่มี O/X (16 ก.ย. 2026)

ใบเช็คบางใบขึ้นต้นด้วยข้อที่ไม่ได้ถามว่า *ปกติไหม* แต่ถามว่า **วันนั้นใช้ Jig ตัวไหน รุ่นอะไร**

```
1  หมายเลข Jig / Fixture
2  Fixture / Jig name
3  Model name
```

หน้างานสั่ง *"ถ้าเจอแบบนี้ในเช็คชีทให้บังคับกรอกด้วยนะ ... หรือ - ถ้าไม่มีการใช้งาน"* —
ติ๊ก O ทิ้งไว้แล้วย้อนกลับไปหาตัว Jig ไม่ได้เลย จึงเปลี่ยนเป็น **ช่องพิมพ์ที่ข้ามไม่ได้**

- ตัวตัดสิน: `isTextEntry()` ใน app.js คู่กับ `isTextEntryItem()` ใน server.js — **regex เดียวกันเป๊ะ**
  ต้องแก้คู่กันเสมอ (หน้าเว็บกันอย่างเดียวไม่พอ ยิง API ตรงก็ผ่าน)
- จับจาก **ชื่อข้อทั้งข้อ** (anchored `^…$`) ไม่ใช่ "มีคำว่า Jig/Fixture" — ในระบบมีข้อที่ชื่อมีคำนั้น
  อยู่ร้อยกว่าข้อ (`ตรวจสอบความสะอาด Jig function checker`) พวกนั้นเป็นข้อเช็คปกติ **ห้ามโดน**
  ตรวจแล้วกับใบทั้งระบบ: เข้าเงื่อนไข **24 ข้อ ใน 10 ใบ** ไม่มีตัวหลุดสักข้อ
- แถวนี้ใช้คลาส `chk-valuemode` (= ไม่มีปุ่ม O/X · `setRowResult` เช็คคลาสนี้ตัวเดียว)
  บวก `chk-textmode` สำหรับหน้าตา "ต้องกรอก" · **ไม่บังคับรูป** ต่างจากข้อกรอกค่าตัวเลข
- `"-"` ถือว่ากรอกแล้ว = วันนั้นไม่ได้ใช้ (หน้างานกำหนดเอง)
- ⚠ **ไม่ยกเว้นให้ admin** ต่างจากด่านรูป — พิมพ์ `-` ก็ผ่าน ไม่ได้ต้องไปหากล้อง

### แถบช่วยกรอก (16 ก.ย. 2026 — หน้างานขอ "ทำให้ใช้งานสะดวก")

ใต้ช่องพิมพ์มีปุ่ม 2 อัน + รายการให้เลือก สร้างจาก `textEntryExtras()` ใน app.js

| | มาจากไหน |
| --- | --- |
| `⏳ ใบล่าสุด 15 ก.ย. 69: FJ-HD-1971` | `carry.v` / `carry.when` ของ `GET /api/records/carry` (โหลดอยู่แล้วตอนเลือกเครื่อง ไม่ได้ยิงเพิ่ม) |
| `— ไม่ได้ใช้` | ค่าคงที่ `-` — ไม่ต้องหาแป้นขีดกลางบนคีย์บอร์ดมือถือ |
| `<select class="chk-pick">` ▾ เลือกจากที่เคยกรอก (N) | กลุ่ม "เครื่องนี้" = `carry.hist` (สูงสุด 20 ค่า ใหม่สุดก่อน) · กลุ่ม "เครื่องอื่นในพื้นที่นี้" = `carry.zhist` (สูงสุด 30) — ไม่ซ้ำ ไม่เอา `-` server เติมให้เฉพาะข้อ text-entry |

**28 ก.ย. 2026 เปลี่ยน `<datalist>` เป็น `<select>`** — หน้างาน: *"จำหมายเลข jig / FIXTURE / Model name ของ KOITO
กรอกครั้งต่อไปให้มี dropdown ให้เลือก"* datalist มองไม่เห็น (โผล่เฉพาะตอนพิมพ์ มือถือแทบไม่ขึ้น) · เลือกแล้ว = ใส่ลงช่อง + ยิง `input`
แล้วคืน select เป็นค่าว่าง (ยัง "แตะเพื่อใช้" ไม่เติมเอง) · `zhist` จับคู่ด้วย **ชนิดของข้อ** (`textEntryKind()` ใน server.js:
เลข Jig / ชื่อ Jig / Model) ไม่ใช่เลขข้อ — ใบคนละแบบวางลำดับไม่เหมือนกัน และ Jig ย้ายเครื่องได้ · ใช้ `item` ที่เก็บในใบ (ใบจริงมีครบทุกข้อ)

- ⚠ **จงใจให้ "แตะเพื่อใช้" ไม่ใช่เติมค่าให้อัตโนมัติ** — เติมเองเมื่อไหร่ ช่างจะกดบันทึกผ่าน
  โดยไม่ได้มอง ซึ่งคือปัญหาเดิมที่กติกาบังคับกรอกตั้งใจแก้ (เดิมติ๊ก O ทิ้งไว้ทุกวัน)
  วันที่เปลี่ยน Jig จริงจะได้ข้อมูลผิดแบบเนียน ๆ ซึ่งแย่กว่าช่องว่างเสียอีก
- ⚠ `hist`/`zhist` ส่งเฉพาะข้อ text-entry (ใบละไม่เกิน 3 ข้อ) — ถ้าส่งทุกข้อ payload ของ carry จะบวม
- ปุ่มยิง `input` event ต่อเสมอ เพื่อให้แถบความคืบหน้า/`syncChkRow` ขยับเหมือนพิมพ์เอง
- ด่านฝั่งหน้าเว็บอยู่ **ก่อน** ด่าน "ยังกรอกไม่ครบ" ที่กดผ่านได้ ไม่งั้นช่างกด "บันทึกเลย"
  แล้วมาโดนบล็อกทีหลัง งง
- ข้อที่มี **ข้อย่อย** ถูกข้ามทั้งสองฝั่ง (ไม่มีใบไหนเขียนแบบนั้น) — ถ้าฝั่งหนึ่งนับอีกฝั่งไม่นับ
  จะกลายเป็นบล็อกไว้แต่หน้าเว็บไม่มีช่องให้กรอก

- **รายบรรทัด ไม่ใช่รายข้อใหญ่** — เคยลองให้ "รูปเดียวพอทั้งข้อ 2.x" แล้วหน้างานตีกลับ
  ทุกจุดย่อยที่เช็คต้องมีรูปของตัวเอง
- ⚠ **ข้อ "ลม" เคยได้รับยกเว้น — ยกเลิกแล้ว 11 ก.ย. 2026**
  3 ก.ย. 2026 หน้างานขอยกเว้นไว้ (ถ่ายเกจยาก) · 11 ก.ย. 2026 สั่งกลับมาบังคับ
  *"ตรวจสอบลม ให้บังคับลงรูปด้วย"* -> ตอนนี้ข้อกรอกค่าทุกข้อต้องมีรูป ไม่มีข้อยกเว้น
  กระทบ **136 ข้อ** (AUTOMATION/SIS 16 · ALL MACHINE 120) · ฝั่ง fixture ไม่มีข้อลมสักข้อ
- ⚠ **ถ้าจะเอาข้อยกเว้นกลับมา ต้องใส่คืนให้ตรงกัน 3 ที่**: ตัวเช็คฝั่ง server
  (`valueShotMissing`), ตัวเช็คฝั่งหน้าเว็บ (`valueEntryNos`), และป้าย "📷 ต้องแนบรูป"
  ที่วาดในใบ (`SHOT_HINT` 2 จุด) — ไม่งั้นป้ายบอกว่าต้องมี แต่บันทึกผ่าน = คนงง
  (ตอนเอาออกก็ต้องเอาออกครบ 3 ที่เหมือนกัน ตรวจด้วย `grep -rn "AIR_ITEM|AIR_RE"`)
- **ผู้ดูแลระบบข้ามได้** ทั้งสองระบบ (ไว้แก้/ทดสอบ)
- ⚠ `cleanRecordItems()` **เขียนไฟล์รูปจริง** — เรียกซ้ำ 2 ครั้งในคำขอเดียว = รูปซ้ำ 2 ชุด
  ด่านเช็ครูปจึงต้องใช้ผลลัพธ์ก้อนเดิม อย่าเรียกใหม่

## กฎกลางของทุกตาราง: **ช่วงที่ยังไม่ได้เช็คต้องเห็น ไม่ใช่หายไป**

ตารางไหนก็ตามที่คอลัมน์เป็น "เวลา" (วัน/เดือน) ต้องวาด **ทุกช่องในช่วงที่เลือก**
ไม่ใช่เฉพาะช่องที่มีข้อมูล — ช่องที่ยังไม่ได้เช็คให้เป็น **ช่องว่างที่มีป้ายบอก**

เพราะถ้าข้ามไป คนอ่านแยกไม่ออกระหว่าง *"วันนั้นไม่ได้เช็ค"* กับ *"ไม่มีวันนั้นในตาราง"*
— หน้างานทักมาเองว่า "วันที่ 1 ใน SIS หายไปไหน" (3 ก.ย. 2026)

| ตาราง | คอลัมน์ | สถานะ |
| --- | --- | --- |
| Daily รายเครื่อง (`renderMachineMatrix`) | ทุกวันในเดือน/ปีที่เลือก | วันที่ไม่มีใบ = `.mx-date-blank` + ป้าย "ไม่ได้เช็ค" |
| PM รายเครื่อง (`renderPmRecMatrix`) | ม.ค.-ธ.ค. ครบเสมอ | ทำแบบนี้อยู่แล้ว |
| Fixture รายตัว (`openMatrix`) | ม.ค.-ธ.ค. ครบเสมอ | ทำแบบนี้อยู่แล้ว |

กติกาย่อยที่ต้องรักษาไว้:
- **ตัดอนาคตทิ้ง** — วาดถึงวันนี้พอ (กติกาเดียวกับตอน Export ที่เว้นว่างให้วันที่ยังไม่ถึง)
- **ต้องมั่นใจว่าโหลดข้อมูลช่วงนั้นมาครบแล้ว** ก่อนวาดช่องว่าง ไม่งั้น "ว่าง" จะแปลว่า
  "ยังไม่ได้โหลด" ซึ่งโกหกคนอ่าน — ฝั่ง Daily ปลอดภัยเพราะ `rangesNeeded()` โหลดทั้งเดือน
  (หรือทั้งปีถ้าไม่เลือกเดือน) มาแล้ว **ถ้าเพิ่มตารางใหม่ต้องเช็คข้อนี้เองทุกครั้ง**
- ⚠ **ล้าง/เปลี่ยน `#recMonth` ด้วยโค้ดแล้วต้อง `await loadRecords()` ก่อนวาดเสมอ** (ตั้ง `.value` เองไม่ยิง `onchange`)
  3 พ.ย. 2026 หน้างานเจอ: Dashboard → กดเครื่อง → กลับดูทุกเครื่อง → กลับเลือกเดือน แล้วข้อมูลหาย เพราะ `dashJump` โหลดแค่เดือนเดียว
  ปุ่มกลับของ Daily จึงใช้ `recBackToMonths()` · PM ไม่ต้อง เพราะ `renderRecordsPm()` โหลดทั้งปีเอง
- ช่องว่างไม่มีปุ่ม Approve/แก้ (ยังไม่มีใบให้จัดการ) แถวล่างใส่ `—`

## กฎที่พลาดบ่อยที่สุด

ทุกอย่างที่ **แสดงรายการเครื่องหรือ record** ต้องผ่าน `zMachines()` / `zRecords()` /
`machineOptGroups()` เสมอ การหยิบ `MACHINES` หรือ `allRecords` มาใช้ตรงๆ คือบั๊กประจำไฟล์นี้
และเคยทำให้ข้อมูลข้ามพื้นที่โผล่มาแล้วหลายรอบ (หน้าต่างปฏิทินรายวัน, ช่องเลือกเครื่องใน
อื่นๆ ทั้งใบตรวจเช็คและรูปคู่มือ, ตัวนับของ "ก๊อปทั้งวัน")
ส่วนการทำตาราง lookup `code → index` / `code → name` จาก `MACHINES` เต็มลิสต์นั้นทำได้ปกติ —
ที่ต้องกรองคือ *ลิสต์ที่เอาไปแสดง* เท่านั้น

---

- **Language (TH/EN)**: [public/i18n.js](i18n.js) is a small shared library — dictionaries
  for `th`/`en`, `I18N.t()`, `data-i18n` attribute substitution, `I18N.mountSwitch()` for the
  TH|EN toggle, and `I18N.href()` to carry `?lang=` onto outgoing links. Language resolves
  `?lang=` → `localStorage.dcm_lang` → `th`. Its TH/EN buttons carry hand-drawn SVG flags
  (`FLAG_SVG` in i18n.js) rather than 🇹🇭 / 🇬🇧 emoji, because Windows has no country-flag font and
  renders those as a "TH"/"GB" letter box — every shop-floor PC here is Windows, so any country
  flag anywhere in this app (a zone's `flag` field included) has to be drawn, not typed.
  New `data-i18n` strings must be added to both `DICT.th` and `DICT.en`. `<title>` sits outside
  `<body>`, so a page names its title key on the root element instead:
  `<html data-i18n-title="home.title">` (home.html only — everywhere else the title is translated
  by the auto layer below).
  **Every page is translated.** Two mechanisms do it, and they are deliberately different:
  - **home.html** uses the classic `data-i18n` path above (its cards are drawn by JS and redrawn
    through `I18N.onChange`), so it switches language live with no reload.
  - **Every other page** goes through the **auto layer** — `I18N.auto()` in
    [public/i18n.js](i18n.js) plus the generated dictionary
    [public/i18n-dict.js](i18n-dict.js) (~2,500 entries) and
    [public/i18n.css](i18n.css) for the toggle. There are ~2,200 Thai strings baked into
    `public/*.html` / `public/*.js` (600 in app.js alone); converting them to `data-i18n` one at a
    time in a live system with no git was judged too risky, so the layer intercepts at the DOM
    instead: it walks text nodes + the attributes in `ATTRS`, keeps up with JS-rendered content via
    a `MutationObserver`, and wraps `alert`/`confirm`/`prompt` (those never touch the DOM).
    It only runs when `lang === "en"` — **Thai is the untouched original code path**, which is why
    switching back to Thai looks exactly like it did before any of this existed.
  - Matching is **exact**, in two steps: whole normalised string first, then each Thai run
    separately (the fallback that covers strings built with `${...}` in them). Anything not in the
    dictionary is left alone, which is what keeps machine codes, serials, part names and
    operator-typed notes from being mangled. `THAI_RUN` treats a dotted abbreviation (`ม.ค.`,
    `เม.ย.`) as one unit — without that, `ก.พ. 2569` splits into `ก` + `พ` and `พ` matches the
    calendar's Wednesday header, giving "ก.Wed 2569".
  - Switching language on an auto-layer page **reloads** the page (`autoOn` in `setLang`). The
    original Thai is overwritten in place with no copy kept, so a reload is both simpler and
    leak-free; home.html is unaffected and still switches live.
  - `SKIP_TAG` protects `script`/`style`/`textarea`/`pre` (pre shows raw log text on Traceability).
    `code` is deliberately **not** protected — settings.html uses it for the menu path
    "พื้นที่ → DAILY CHECK → อื่นๆ", which has to translate.
  - The dictionary covers UI strings, server-side error messages, **and the shipped Daily/PM
    checklist text from `CHECKLISTS`/`PM_CHECKLISTS` in server.js** (the inspection instructions
    operators actually read) **plus the Fixture item names from
    `zones/<ZONE>/checklists.json`** (added 7 Sep 2026 — same reasoning: technicians read them
    to do the job). Checklist items an admin adds or edits at runtime are typed in Thai
    and stay Thai — add them to `i18n-dict.js` if they need translating.
  - ⚠ **A new page is not translated just because it loads `i18n.js`** — it must also call
    `I18N.auto()` **and** carry at least one `[data-lang-switch]` box, or the TH|EN button never
    appears and nothing is translated. `fixture.html` had the script tags and the login-screen
    box but **no `auto()` call**, so FIXTURE/BOSCH shipped with no language toggle at all until
    7 Sep 2026. Put the i18n tags in `<head>` and call `auto()` there, exactly like index.html —
    calling it late means a flash of Thai before the observer starts.
    A page with no sidebar (fixture) puts the second box in its header row next to the theme button.
  - Checking a page is *actually* translated: switch to `?lang=en`, then walk the DOM for
    leftover Thai (text nodes + `title`/`placeholder`/`aria-label`), **opening every modal**
    — sheet, matrix, dialogs, tabs. Most gaps hide in JS-rendered markup, not in the HTML.
  - ⚠ **Long keys must be added alongside short ones, never instead of them.** A whole sentence
    is matched first, but a sentence with `${...}` in it never matches whole at runtime, so it
    falls to per-Thai-run keys. And a run is `[Thai and spaces]+` — Latin text *splits* a run,
    so "เปลี่ยน GUIDE PIN แล้ว" is two runs, and no whole-phrase key can ever catch it.
  - **Not translated on purpose:** Excel exports (`templates*/` are the factory's official Thai
    forms) and every outgoing mail (`mailShell()` and friends render server-side; the mail-preview
    page puts them in an `<iframe srcdoc>`, which the observer cannot reach into, so previews stay
    Thai too and match what is actually sent). Years stay Buddhist Era in both languages because
    that is what the data and the forms use.
  - **"น." after a time** (`13:34 น.`) is dropped and **number + "น."** (`หยุด 5 น.`, minutes) becomes `5 min` by `tr()` itself
    (25 Nov 2026) — never add a bare `"น"` or `"ย"` key (they hit other words; `"ย": "sub"` broke text on 7 Sep 2026).
    The Daily table's sub-item tag `ย.` picks `sub ` in app.js when `I18N.lang === "en"`. `i18n_check.js` knows both, so its
    count is **0** as of 25 Nov 2026 — keep it there (the `/robot` page had shipped with 253 runs missing).
  - To add a translation, edit `public/i18n-dict.js` directly — it is a plain
    `window.I18N_DICT = { "ไทย": "English" }` object, no build step.
  - ⚠ **Every change that adds Thai UI text adds its English in the same change, then runs
    `node i18n_check.js`** (read-only; lists Thai runs missing from the dictionary). Line Stop, Setup,
    OEE Dashboard, Shift, the checklist editor and the new Settings sections all shipped without it
    — 1,616 runs were missing when the shop floor said *"ปรับภาษาอังกฤษทั้งหมดที่มาใหม่ไม่ได้ปรับเลย"*
    (20 Oct 2026). Two gaps the checker cannot see, check them on the page with `?lang=en`:
    Thai glued to `${...}` with no space (`ยังไม่มีการบันทึกหยุดของ${shiftName()}` is one run at
    runtime — add every combination as a key), and text that comes from data/the server
    (button states, people's names stay Thai on purpose). A line break inside an HTML text node
    also splits a run (the checker does handle that).

- **Admin settings are one page, `/settings`** ([public/settings.html](settings.html) +
  [settings.js](settings.js)), split off from the Daily app when zones arrived: what is
  shared by all zones lives there (SMTP + mail recipients, Auto-Export, backup, admin password,
  user management), and what is per machine/zone stays in Daily → อื่นๆ (guide images, machine
  passcodes, checklist editor, bulk edit, และปุ่มเปลี่ยนฟอร์ม `#dfPanel` (ใบเช็ค Daily) / `#pmfPanel` (เล่ม PM) — ดู [docs/xls-forms.md](../docs/xls-forms.md)). **Daily → อื่นๆ is visible to `leader` as well as `admin`**
  (`canSeeOther` in `applyRoleUI()`, app.js) — หัวหน้าดูรูปคู่มือ/รหัสเครื่อง/รายการตรวจเช็คได้ แต่ทุกปุ่มบันทึก
  ยังต้องใส่รหัสแอดมิน (`adminPwOK()` ฝั่ง server) **ยกเว้นรูปคู่มือ (16 ต.ค. 2026)** — ดูหัวข้อ "รูปคู่มือ" ข้างล่าง; สองแผงที่ยังซ่อนจาก leader คือ แก้ข้อมูลหลายรายการ
  กับ เปลี่ยนฟอร์ม (ใบเช็ค Daily + เล่ม PM) — ทั้งหมดใช้คลาส `.bulk-panel` ที่ `body.role-noadmin` ซ่อนไว้ใน admin.css
  และฝั่ง server ก็กันด้วย `isAdmin()` (`/api/records/bulk-edit`, `/api/dailyform/*`, `/api/pmform/*`) ไม่ได้พึ่ง CSS อย่างเดียว.
  **เปลี่ยนชื่อเครื่อง** อยู่ในแผงรหัสเครื่องอันเดียวกัน (`#mNameInput`/`#mNameSave` → `saveMachineName()`
  ยิง `POST /api/machines/:code/name`) เพราะมี dropdown เลือกเครื่องอยู่แล้ว — เป็น `.bulk-panel`
  จึงเฉพาะ admin. หลังเปลี่ยนชื่อ **ห้ามเรียก `buildSelectors()`** เพราะมันสร้าง `<option>` ใหม่หมด
  แล้วล้างค่าที่เลือกไว้ในทุก dropdown — แก้ `textContent` ของ `option[value=<code>]` ตรงๆ พอ
  (ป้ายบนการ์ด QR `#passQrLabel` ต้องแก้ตามด้วย ไม่งั้นค้างชื่อเก่า).
  **รหัสแอดมินพิมพ์ครั้งเดียวต่อการเข้าใช้** — `admPwGet()`/`admPwSet()` ใน app.js เก็บไว้ใน
  `sessionStorage.dcm_admpw` (แท็บใครแท็บมัน ปิดแท็บ/ออกจากระบบแล้วหาย) แล้ว `admPwFill()` เติมให้
  ทุกช่อง (`ADM_PW_SEL`) กับ `askAdminPw()` ที่คืนค่าเลยโดยไม่ต้องเปิดกล่อง ตัวจำอยู่ใน `api()`:
  คำสั่งไหนส่ง `password` แล้วผ่าน = จำ, ได้ "รหัสแอดมินไม่ถูกต้อง" = ลืมทันที (รหัสถูกเปลี่ยนที่หน้า
  ตั้งค่า ตัวที่จำไว้จะพลาดครั้งเดียวแล้วถามใหม่เอง) **`/api/auth/*` กับ `reset-password` ถูกกันไว้ไม่ให้จำ**
  เพราะ `password` ตรงนั้นคือรหัสผู้ใช้ ไม่ใช่รหัสแอดมิน — **ด่านรหัสแอดมินฝั่ง server ยังอยู่ครบทุกเส้น**
  (จำเป็น เพราะเครื่องหน้างานล็อกอินค้างตลอด session ของ admin ไม่หมดอายุ)
  The `/settings` page is admin-gated client-side and every API it
  calls is admin-gated server-side — **except the users section, which a Supervisor may open since 14 Oct 2026**
  (`supMode` / `body.sup-mode`: only `#users` + `#log` (ประวัติการใช้งาน, 15 Oct 2026) — other sections, password/delete/name, the no-name banner and the Supervisor option are hidden;
  the email box (`mailBox()`) shows on every card but the admin's, locked cards included — 15 Oct 2026;
  server rules in [docs/architecture.md](../docs/architecture.md) → `grantDeny()`). Its JS was moved out of app.js — don't re-add copies there.
  The CSS those panels need used to be injected at runtime by `injectApproveCSS()` in app.js; it
  now lives in [public/admin.css](admin.css), linked by both pages.
- **หัวข้อ "ความพร้อมพื้นที่" (`#ready`, 17 พ.ย. 2026)** — การ์ดละพื้นที่ โชว์ครบทุกพื้นที่ไม่พับ · `loadReady()` ใน settings.js
  อ่าน `GET /api/zones/ready` (ผู้ดูแลระบบเท่านั้น · Supervisor ไม่เห็นหัวข้อนี้) — server ส่งตัวเลขดิบ ข้อความ "ยังขาดอะไร" แต่งฝั่งหน้าเว็บ
  (คำแปลอยู่ i18n-dict.js) ยกเว้นบรรทัดตัวเอียง = `problems` จาก `zoneCheck` ตอนบูต · ⚠ route นี้ **ไม่ส่ง** อีเมล/รหัสเครื่อง/ลิงก์ QR
  ส่งแค่ ใช่-ไม่ใช่ / จำนวน — อย่าเพิ่ม · ห้ามใช้คำว่า "ใบ" ลอย ๆ ในข้อความ (dict แปล "ใบ" เป็น "past sheets")
  Its **visual rules live in a `<style>` block inside settings.html and are all scoped under
  `.set-wrap`** — `.guide-panel`, `.mail-row`, `.mini-btn` etc. are shared with Daily → อื่นๆ, so
  restyling them in style.css would silently redress that page too. A sticky `.set-nav` at the top
  jumps to `#sec-mail` / `#sec-export` / `#sec-backup` / `#sec-adminpw` / `#sec-users`; the users
  panel keeps `id="view-users"` for `renderUsers()`, so its anchor is a separate empty `#sec-users`
  div inside it.

- **Daily Check entry form** (`openModal` / `renderChecklist` in [public/app.js](app.js)):
  the checklist header, legend and a live progress bar sit in one `.chk-sticky` block that pins to
  the top of `.modal-body` while you scroll (its `top:-20px` + `padding-top:30px` cancels the
  body's 20px padding — don't "tidy" those numbers). `.checklist-box` deliberately has no
  `overflow` of its own: `.modal-body` is the single scroller. `updateProgress()` counts a row as
  filled when it has an O/X/-/⊗ result **or** a typed value — the same rule `saveRecord()` uses for
  its "ยังกรอกไม่ครบ" warning, so the two must stay in sync. It is called from `updateNGBadge()`,
  which every mutation path already hits. Choosing a symbol auto-scrolls to the next unfilled row
  (`jumpToUnfilled`), but only when *setting* a value, never when clearing one.

## หน้าต่างบันทึกมี Daily / PM · หน้า PM กดช่อง = ไปดูตาราง (5 ต.ค. 2026)

หน้างาน: *"อยากให้หน้าบันทึกการตรวจเช็คมีให้เลือกระหว่าง Daily / PM"* + *"ไหนๆ ก็กด PM ได้จากการบันทึกการตรวจเช็ค
หน้า PM Preventive เมื่อกดที่ช่องก็ให้ไปดูตารางที่เช็คแทน ดีกว่ามากดแล้วกรอกค่าใหม่"*

- สเต็ป 1 ของ `#modal` มีปุ่มสองทาง `#fTypeDaily` / `#fTypePm` (`setFormType()`) · โหมด PM = คลาส `.fm-pm` บน `.modal-card`
  ซ่อนใบ Daily (`#formStep2`) + ปุ่มบันทึก · dropdown เป็นรายชื่อเครื่อง PM (`fMachineOpts()` — มี FLIP ฯลฯ) · `#fPmInfo` บอกสถานะใบเดือนนั้น
  · `#gotoPm` "เปิดใบ PM →" = `closeModal()` แล้ว `openPmModal(เครื่อง, เดือนของวันที่ที่เลือก, ปี)`
- ⚠ `fMachine.onchange` ต้อง **ไม่วาดใบ Daily** ตอนโหมด PM (รหัสเครื่องเฉพาะ PM ไม่มีใน `CHECKLISTS`)
- ⚠ `openModal()` เริ่มที่ Daily ทุกครั้ง และสร้าง dropdown ใหม่ถ้ารอบก่อนปิดไว้ตอนโหมด PM — QR / ปฏิทิน / ย้อนกรอก เรียก `openModal()` แล้วตั้งเครื่อง Daily ต่อ
  · `openModal(null, null, "pm")` = เปิดในโหมด PM (ปุ่ม `#pmAddBtn` ของหน้า PM ใช้ตัวนี้ + ตั้งเครื่องที่เลือกดูอยู่ให้)
- **โหมดที่ 3 🌙 Probe PIN กะดึก (25 พ.ย. 2026)** `fType="night"` — `renderChecklist()` เหลือข้อ P · บันทึกผ่าน `saveNight()` ไป `/api/probe-night` (ไม่ใช่ใบ Daily) · เข้า/ออกโหมดนี้วาดใบใหม่เสมอ · กติกาเต็มใน [docs/all-machine.md](../docs/all-machine.md)
- สลับ PM → Daily ด้วยเครื่องเดิม = ไม่วาดใบใหม่ ของที่กรอกไว้ไม่หาย (`fDailyMc`) · กด "เปิดใบ PM" ตอนใบ Daily มีของกรอกค้าง = ถามก่อน
- หน้า PM Preventive: ช่องตารางรวม (`.pm-cell`) และการ์ดเดือน (`.pm-mo-card`) → `gotoPmMatrix(เครื่อง, เดือน, ปี)` = รายการทั้งหมด → PM → ตารางเครื่องนั้น
  แล้วเลื่อนให้เห็นคอลัมน์เดือนที่กด · **แก้ใบเดิม = กดช่อง/ปุ่ม "แก้" ในตารางนั้น** (ยังเปิดใบ PM ได้เหมือนเดิม) · ปุ่ม Approve บนการ์ดยังกดได้ (stopPropagation)
- **7 ต.ค. 2026: ช่องในตาราง PM ของรายการทั้งหมด (`.pm-rec-cell`) กดไม่ได้แล้ว** — หน้างาน *"ต้องกดไม่ได้เหมือน Daily"* · แก้ใบ = ปุ่ม "แก้" แถวล่างเท่านั้น · จุด 📷 ในช่องยังกดดูรูปได้

## สวิตช์ซ่อน UI ใน app.js — ซ่อน ไม่ใช่ลบ

| สวิตช์ | คุมอะไร |
| --- | --- |
| `SHOW_ZONE_LAYER` | ชั้นการ์ดพื้นที่ + ป้ายพื้นที่ + dropdown พื้นที่ |
| `SHOW_ONLINE_PANEL` | แผง "กำลังออนไลน์" ใน sidebar (`#onlinePanel`) |

ทั้งคู่ตั้ง `false` ไว้ **โค้ดข้างในยังอยู่ครบ ห้ามลบ** พลิกเป็น `true` ได้ของกลับมาทั้งชุด
`renderPresence()` กับสาย SSE ฝั่ง server ยังทำงานตามเดิม แค่ไม่วาดออกมา

ป้าย `● เชื่อมต่อแล้ว` (`#liveStatus`) เป็นคนละอันกับแผงออนไลน์ ไม่โดนสวิตช์นี้

## รูปคู่มือ: ไม่ใช้รหัสแอดมิน — หัวหน้า/Supervisor ของพื้นที่ลงได้เอง (16 ต.ค. 2026)

หน้างาน: *"ลืมรหัส Admin ตรงรูปคู่มือที่ใส่รูปได้ เอารหัส admin ออกไปเลย เพราะ supervisor and leader จะได้ลงได้"*

- server: `guideDeny(req, res, machine, pm)` แทน `adminPwOK` ใน 6 เส้น (`POST/PUT/DELETE /api/guides/*` + `/api/pm/guides/*`)
  = ต้องล็อกอินเป็น leader / Supervisor / admin (`canApprove`) **และ** เขียนพื้นที่ของเครื่องนั้นได้ (`canApproveZone`) · ช่าง (member) = 403
- ⚠ เช็ครหัสเครื่องว่ามีจริง + ตัวอักษร `[A-Za-z0-9_-]` เท่านั้น — รหัสเครื่องไปอยู่ในชื่อไฟล์รูป (เดิมรหัสแอดมินกันไว้ชั้นหนึ่ง)
- "ใช้กับเครื่องที่ใบเหมือนกัน" (`also`) กรองเฉพาะเครื่องในพื้นที่ที่คนนั้นเขียนได้ (`alsoTargets` / `pmAlsoTargets` รับ `u`)
- หน้าเว็บ: เอาช่อง `#guidePw` / `#gEditPw` ออก · ลบรูป = `niceConfirm` แทน `askAdminPw` · ปุ่ม "+ เพิ่มรูป" (เดิม "(แอดมิน)")
- ทุกการกระทำยังจดลงประวัติการใช้งาน (audit.js) ว่าใครทำ
- รูปคู่มือของ Fixture ใช้กติกาเดียวกันแล้ว (5 พ.ย. 2026) — `fxEditDeny` ใน fixture.js ดู [docs/fixture.md](../docs/fixture.md)
- **ก๊อปรูปทั้งเครื่อง (20 พ.ย. 2026)** ปุ่ม `#guideCopyBtn` + ช่อง "ดึงรูปมา" ตอนเครื่องยังไม่มีรูป (`guideCopyAll` / `guideEmptyPull`) ·
  ⚠ ปุ่มเป็น `.mini-btn` ซ่อนด้วย `style.display` ไม่ใช่ `hidden` — กติกาและเหตุผลใน [docs/all-machine.md](../docs/all-machine.md) หัวข้อ "ก๊อปรูปคู่มือทั้งเครื่อง"

## รูปคู่มือ: Daily กับ PM โหลดคนละแบบ

`currentGuides` (Daily) โหลดใหม่**ทุกครั้งที่เปิดใบเช็ค** ส่วน `PM_GUIDES` โหลด**ครั้งเดียว**
ตอนเข้าหน้า PM แล้วเก็บไว้ (`ensurePmData` เช็ค `if(!Object.keys(PM_GUIDES).length)`)
เพราะงั้นรูป PM ที่เพิ่มจากเครื่องอื่นจะไม่โผล่ในแท็บที่เปิดค้างไว้ ถ้าไม่ล้าง cache

ตัวรับ SSE จึงดึง `/api/pm/guides` ใหม่ทุกครั้งที่ได้ event `update` (เฉพาะตอน `pmInited`)
และฝั่ง server เส้นทาง `POST/PUT/DELETE /api/pm/guides/*` ต้องเรียก `savePm(); broadcast();`
— เดิมเรียกแต่ `savePm()` ทำให้เพิ่มรูป PM แล้วหน้าจอชั้นล่างไม่อัปเดตจนกว่าจะรีเฟรช

`imagesForItem(no, true)` ทำให้ข้อย่อยยืมรูปข้อแม่มาแสดงเมื่อยังไม่มีรูปของตัวเอง
ส่วน PM ไม่มีข้อย่อยที่มีเลข (`subs` ของ PM เป็นข้อความบรรยายเฉยๆ) จึงยืมไม่ได้

## ปุ่มกล้อง: `SHOTS` / `shotBar()` — คนละอย่างกับรูปคู่มือ

`imagesForItem()` = **รูปคู่มือ** (ตัวอย่างวิธีตรวจ อยู่ `uploads/`)
`shotBar()` = **รูปที่ช่างถ่าย** (หลักฐานของใบนั้น อยู่ `check_images/`) กรอบส้ม มีปุ่มลบ
อย่าเอา CSS สองอันมาปนกัน ไม่งั้นช่างเข้าใจว่ารูปตัวอย่างคือรูปที่ตัวเองถ่าย

- ผูก event แบบ **delegate ที่ `document`** ใน `initShots()` เพราะปุ่มถูกวาดใหม่ทุก render
- `loadShots(ctx, savedItems)` ต้องเรียก**ก่อน** render ตารางเสมอ ไม่งั้นรูปเดิมไม่ขึ้น
- `shrinkShot()` ย่อรูปก่อนส่ง — จำเป็น ใบเช็ค 20 ข้อ ถ่ายข้อละ 2-3 รูปชน limit 20MB ของ
  `express.json` ทันที
- **มีรูปไม่นับว่า "กรอกแล้ว"** — `rowFilled()` ยังนับเฉพาะ O/X/ค่า ตามกฎที่ต้องตรงกับ
  `saveRecord()` ข้างบน

- กด 📷 ขึ้นเมนู "ถ่ายรูป / เลือกจากไฟล์" — "ถ่ายรูป" บนคอมเปิดเว็บแคมในแอป (`#camModal`)
  บนมือถือเปิดแอปกล้อง **แต่ `getUserMedia` ใช้ได้เฉพาะ https/localhost** เปิดผ่าน LAN แบบ http
  เบราว์เซอร์บล็อกเสมอ โค้ดจึงตกไปใช้ `<input capture>` ให้เอง (`camCanUseWebcam()`)
- จุด 📷 ในตารางเมทริกซ์กดดูรูปได้ ต้องดัก **capture phase** (`initMxShots`) ไม่งั้นช่องตาราง PM
  ซึ่งเป็นปุ่มอยู่แล้วจะกินคลิกไปก่อน

**[public/nosave.js](nosave.js) — กันเซฟรูป โหลดทุกหน้า** ดักคลิกขวา/ลากรูป/Ctrl+S ที่ `document`
เพิ่มหน้าใหม่ต้องแปะ `<script src="/nosave.js">` ด้วย กันได้แค่ทางลัดปกติ **ไม่ได้กันจริง**
(เปิด URL รูปตรงๆ ยังได้อยู่)

**แถบ "มีเวอร์ชันใหม่" อยู่ที่ [public/appver.js](appver.js)** (แยกออกจาก app.js 2 ก.ย. 2026)
หน้าไหนมี `EventSource` อยู่แล้ว เติมบรรทัดเดียวก็ได้แถบ:
```js
if (d.type === "connected") { checkAppVersion(d.ver); return; }
```
server ใส่ `APP_VER` มากับ event `connected` ให้เอง และ SSE ต่อใหม่ทุกครั้งที่ server รีสตาร์ต
= ทุกครั้งที่อัปเดตโค้ด จึงไม่ต้องมี polling แยก · ~~ตั้งใจไม่รีเฟรชให้เอง เผื่อกำลังกรอกใบค้างอยู่~~
**24 พ.ย. 2026 เปลี่ยนเป็นรีเฟรชเองเงียบ ๆ ทุกหน้า ไม่ขึ้นแถบ** (`SILENT_RELOAD = true` ใน appver.js) — หน้างาน: *"อยากให้เว็บไม่ต้องโชว์ว่ามีการเปลี่ยนแปลง
ให้เปลี่ยนเองได้ไหม แบบเมื่อมีคนเปิดเว็บค้างไว้อัปเดตเอง"* · ยังรอ `appIdle()` (ไม่มีหน้าต่างเปิด / ไม่ได้พิมพ์ค้าง / ไม่มี Pop up แจ้งเครื่องหยุด) ใบที่กรอกค้างจึงไม่หาย
· หน้าต่างแบบใหม่ที่ใช้คลาสอื่น ต้องเติมใน selector ของ `appIdle()` ไม่งั้นหน้ารีเฟรชทับตอนกรอก · อยากได้แถบคืน = ตั้ง `SILENT_RELOAD = false`

**Pop up แจ้งเครื่องหยุด รอช่างรับงาน — [lsalert.js](lsalert.js) (24 พ.ย. 2026)** โหลดใน index / linestop / setup / home · **เด้งเฉพาะหน้า /linestop /setup (28 พ.ย. 2026) หน้าอื่นเหลือกระดิ่ง "🔔 N" แตะแล้วไปหน้านั้น** ·
ทำงานเฉพาะพื้นที่ที่ไลน์ Line Stop ตั้ง `alert: true` (ตอนนี้ SIS) · ถามทุก 8 วิ (ไม่เปิด EventSource เพิ่ม) · กติกาเต็มใน [docs/line-stop.md](../docs/line-stop.md) หัวข้อ "SIS — Pop up"
· หน้าใหม่ที่อยากให้เด้ง = ใส่ `<script src="/lsalert.js" defer>` บรรทัดเดียว (พื้นที่อ่านจาก `currentZone` หรือ `?zone=`)
· **จอที่แจ้ง/ขอเอง ไม่เด้งใส่ตัวเอง (25 พ.ย. 2026)** — หน้าที่ส่งใบใหม่ต้องเรียก `window.lsAlertMine("L"|"S", ids)` หลังส่งสำเร็จ (linestop.js · setup.js ทำแล้ว) · จำใน `localStorage.lsa_mine`

**หน้ารวมทุกพื้นที่ `/hub` (hub.html/js/css · 25 พ.ย. 2026)** — ไม่มี `.app` ของตัวเอง: `.hb-app` สูง 100dvh · เลื่อนเฉพาะ `.hb-left` / `.hb-right` · ธีมมืด = `html.hb-dark` · ดาว/มุมมอง/เสียงอยู่ใน localStorage `hub_*` · กติกาเต็ม [docs/hub.md](../docs/hub.md)

**ปฏิทินพื้นที่เครื่องเยอะ (24 พ.ย. 2026)** — หน้างาน: *"ปฏิทินของ ZONE FCT ยุ่งเหยิงมาก"* · เกิน `CAL_FEW` (8) เครื่อง = แถวสรุปบรรทัดเดียวแทนคำอธิบายสีทุกเครื่อง
(FCT เดิม 260 รายการ 26 แถว ปฏิทินตกใต้จอ) + ช่องวัน `calCountHtml()` "k/ทั้งหมด เครื่อง" + แถบ + ⚠ NG · ทั้งโหมด Daily และ PM · พื้นที่เครื่องน้อยยังเป็นแถบชื่อเครื่องเหมือนเดิม
**ใบ Daily**: ปุ่ม "ทั้งหมด O" ถอดออกแล้ว (เหลือ "ทั้งหมด -" / "ล้างทั้งหมด") · ข้อระบุ Jig/Fixture/Model พิมพ์แล้วขึ้นค่าที่เคยกรอกที่มีคำนั้น (`.chk-sug` · แตะเพื่อใช้ ไม่เติมเอง)
ตอนนี้ใช้ 2 หน้า: Daily (`app.js`) กับ Fixture (`fixture.js`) — หน้าอื่นยังไม่มี SSE

**⚠ สาย SSE กินช่องต่อของเบราว์เซอร์ — appver.js ห่อ `EventSource` ไว้ (25 พ.ย. 2026)** หน้างาน: *"ทำไมกด ZONE บางครั้งยังค้างอยู่อ่ะ"*
เว็บเป็น http (HTTP/1.1) เบราว์เซอร์ต่อเซิร์ฟเวอร์พร้อมกันได้ 6 สาย **รวมทุกแท็บ** และทุกหน้าถือ `/api/events` ไว้หน้าละสาย →
เปิดค้าง 5 แท็บ แท็บที่ 6 กดการ์ดพื้นที่แล้วค้างเกิน 30 วิ (วัดบนเว็บจริง) · ตอนนี้ appver.js แทน `window.EventSource` ด้วยตัวห่อ:
แท็บซ่อนเกิน 3 วิ = ปิดสาย · กลับมาเห็น = ต่อใหม่ + ยิง `update/iot/robot/monitor/locker` ให้หน้าโหลดของที่พลาด · `beforeunload` = ปิดสายก่อนขอหน้าใหม่
- ⚠ **appver.js ต้องโหลดก่อนไฟล์ที่ `new EventSource`** (ทุกหน้าตอนนี้เป็นแบบนั้น) — หน้าใหม่ที่มี SSE ให้ทำตาม ไม่งั้นได้ EventSource ดิบที่ไม่ปล่อยช่อง
- ⚠ **อย่าเปิดสายที่สองในหน้าเดียว** (lsalert.js ถามทุก 8 วิแทน) · สัญญาณใหม่จาก server ที่หน้าต้องโหลดตาม = เติมชื่อใน `PINGS`
- ทดสอบ: 9 แท็บกดได้ทุกแท็บ 0.7–1.3 วิ · ซ่อน 4 วิแล้วกลับ = ต่อใหม่ + Line Stop โหลดวันใหม่ · ซ่อนแป๊บเดียวไม่ตัดสาย

## ทุกหน้าที่กรอกข้อมูลต้องมีหน้า login ของตัวเอง

`index.html` / `spare.html` / `fixture.html` มี `#loginScreen` + `#app` (หรือ `#fxApp`)
คู่กันทุกหน้า และ JS ของหน้านั้นมี `showLogin()` / `setSession()` / `doLogin()` / `doGuest()` /
`doRegister()` ชุดเดียวกัน (ก๊อปโครงจาก spare.js ได้เลย)

**ห้ามทำหน้าที่แค่หยิบ token จาก `sessionStorage` ที่หน้าอื่นทิ้งไว้** — หน้า Fixture เคยเป็นแบบนั้น
ใครเปิด `/fixture` ตรง ๆ (เช่นสแกน QR มาจากหน้างาน) จะกลายเป็นไม่มีตัวตน กรอกอะไรไม่ได้
และไม่มีอะไรบอกว่าต้องล็อกอินก่อน

`setSession()` ต้องตั้งคลาสสิทธิ์บน `body` ด้วย (`role-noedit` / `role-noapprove` / `role-noadmin`)
— `admin.css` เป็นคนซ่อนปุ่มตามคลาสพวกนี้

### …และต้องมีปุ่ม **ออกจากระบบ** ด้วย (11 ก.ย. 2026)

หน้างานสั่ง: *"ทำปุ่ม LOGOUT ใน BOSCH & FIXTURE ให้ด้วย"*

`index.html` / `spare.html` / `oee` / `revision` / `shift` มี `#logoutBtn` อยู่ใน **sidebar**
`fixture.html` **ไม่มี sidebar** (หัวหน้าเป็น `.page-head` แถวเดียว) ปุ่มเดิมจึงไม่มีที่อยู่
และหน้านี้ก็ไม่มีปุ่มออกเลยตั้งแต่แรก — คนหน้างานที่ใช้เครื่องรวมกันต้องไปออกที่หน้าอื่น
แล้วย้อนกลับมา · ตอนนี้ปุ่ม `#fxLogout` อยู่ท้ายแถวหัว

```js
async function doLogout() {
  if (!$("fxModal").classList.contains("hidden")) {
    await closeSheet();                                    // ⚠ ถามก่อนถ้ากรอกใบค้างอยู่
    if (!$("fxModal").classList.contains("hidden")) return; // ผู้ใช้เลือก "กรอกต่อ"
  }
  ...
  location.href = "/?zone=" + (ZONE || "FIXTURE");          // กลับหน้าแรกของ "พื้นที่เดิม"
}
```

- ⚠ **ต้องผ่าน `closeSheet()` ก่อนเสมอ** — ไม่งั้นกดพลาดตอนกรอกค้าง ผลทั้งใบหาย
  ซึ่งหน้างานเคยเจอมาแล้วตอนกดพื้นหลัง (10 ก.ย. 2026) เลยต้องมีด่านเดียวกัน
- ⚠ **ปุ่มโชว์ชื่อคนที่ล็อกอินอยู่** (`#fxMe`) — เครื่องหน้างานใช้ร่วมกันหลายคน
  ต้องเห็นทันทีว่ากำลังกรอกในนามใคร ไม่งั้นเซ็นผิดคนแล้วไม่รู้ตัว
- ⚠ **ไม่ซ่อนตอนเป็นผู้เยี่ยมชม** ตั้งใจ — เข้าแบบ guest แล้วต้องออกไปล็อกอินจริงได้
- ⚠ กลับไป `/?zone=<พื้นที่เดิม>` ไม่ใช่ `/` เฉย ๆ · BOSCH ออกแล้วต้องยังอยู่หน้า BOSCH
- ⚠ จอแคบ (≤560px) เหลือแต่ไอคอน ไม่งั้นแถวหัวขึ้นบรรทัดใหม่จนดันเนื้อหาลง

> ⚠ **หน้าสมัครของทุกหน้าต้องมีช่อง "ชื่อจริง" (`#regReal`) และส่ง `name` ขึ้นไป**
> `POST /api/auth/register` บังคับตั้งแต่ 11 ก.ย. 2026 (ยกเว้น username ที่เป็นเลขพนักงาน
> ซึ่งมีใน `Name_List/`) · หน้าไหนลืมใส่ช่องนี้ = คนสมัครจากหน้านั้นไม่ได้เลย
> ตอนนี้มีแล้วที่ `index.html` และ `fixture.html`

## QR ที่ติดหน้าเครื่อง/หน้า fixture — สแกนแล้วเข้าได้เลย

QR ฝัง **โทเคนสุ่ม** ไม่ใช่รหัสที่คนพิมพ์ (ป้ายจึงไม่ได้ประกาศรหัสให้คนเดินผ่านอ่าน)

| | ลิงก์ใน QR | ตัวอ่านฝั่งหน้าเว็บ |
| --- | --- | --- |
| เครื่อง (Daily) | `/automation?m=<code>&k=<token>` | `readQRParams()` ใน app.js |
| fixture | `/fixture?zone=<ZONE>&f=<เลข>&k=<token>` | `QR` + `ensurePass()` ใน fixture.js |

ทั้งคู่สร้างจาก **`/api/qr-links`** และพิมพ์ที่หน้าเดียวกันคือ **`/qr-print`** (เลือกพื้นที่ได้)
— เส้นนี้คืนทั้งเครื่องและ fixture แล้ว จึงไม่มีหน้าสร้าง QR แยกสำหรับ fixture

**กล้องในหน้าเว็บสแกน QR เองไม่ได้ตราบใดที่ยังเป็น http** (`getUserMedia` ถูกบล็อก)
ทางที่ใช้จริงคือส่องด้วยแอปกล้องของเครื่องแล้วให้มันเปิดลิงก์ — เหมือนที่ Daily ใช้อยู่
ดู [../docs/https-camera.md](../docs/https-camera.md)

## กล่องโต้ตอบ: ห้ามใช้ `alert` / `confirm` / `prompt` ดิบ

ใช้ของใน **[public/ui.js](ui.js)** เท่านั้น (แยกออกจาก app.js 3 ก.ย. 2026 ตอนหน้า Fixture
ต้องใช้ชุดเดียวกัน — เหตุผลเดียวกับ shots.js/appver.js):

| แทน | ใช้ |
| --- | --- |
| `confirm()` | `await niceConfirm({icon,title,message,items,okText,cancelText,danger})` |
| `alert()` | `await niceAlert({icon,title,message})` |
| `prompt()` รหัส | `await askCode({title,subject,hint,verify,reveal,scan,qrFirst,icon,placeholder,errText})` |

**`qrFirst:true` = ด่านรหัสแบบ "ถ่ายรูป QR" (10 ก.ย. 2026)** — ซ่อนช่องกรอกรหัสกับปุ่มยืนยัน
เหลือปุ่มกล้องเป็นทางหลัก ใช้ที่ `askPasscode()` (app.js) กับ `ensurePass()` (fixture.js)

- ⚠ **กล้องสด (`getUserMedia`) ใช้ไม่ได้บน http** ซึ่งคือทางที่หน้างานเปิดจริง
  ตัวหลักจึงเป็น `<input capture>` ถ่ายรูปแล้วถอด QR ด้วย jsQR (`decodeQrFile`)
  ปุ่มกล้องสดโผล่เฉพาะตอน `window.isSecureContext`
- ⚠ `decodeQrFile()` ต้อง**ไล่ย่อหลายขนาด** (1400/900/2000/600) — jsQR ไวต่อขนาดภาพมาก
- ⚠ **ห้ามตัดลิงก์ "พิมพ์รหัสเองแทน" ทิ้ง** ถึงจะสั่งมาว่าเอาช่องกรอกออก
  ป้าย QR ยังพิมพ์ไม่ครบ (ขาด 333 เครื่อง) ตัดทิ้งแล้วเครื่องพวกนั้นบันทึกใบไม่ได้เลย
- ⚠ ต้องมี `.nice-card [hidden]{display:none!important}` ใน admin.css —
  `.nice-typelink` ตั้ง `display:block` ซึ่งชนะ `[hidden]` ของเบราว์เซอร์

ของเบราว์เซอร์หน้าตาคนละเรื่องกับเว็บ (ฟอนต์ระบบ ปุ่มภาษาอังกฤษ ธีมมืดไม่ติด) บนมือถือขึ้นทับ
ทั้งจอ — **หน้างานทักมาแล้วว่า "POPUP กลับไปเป็นของเว็บ"** ตอนหน้า Fixture ยังใช้ของดิบอยู่

**10 ก.ย. 2026 กวาดที่เหลือหมดแล้ว** — หน้างานทักซ้ำเรื่องเดิมตอน Export
ตอนนั้น `app.js` ยังเหลือ `alert()` ดิบ 22 จุด · `shots.js` 2 · `settings.js` 6 + `confirm()` 2
ตอนนี้ทั้ง `public/*.js` ไม่มี `alert`/`confirm`/`prompt` ดิบเหลือแล้วสักตัว (ที่ค้นเจอเป็นคอมเมนต์)
**เช็คก่อนส่งงานได้ด้วย** `grep -nE "(^|[^.[:alnum:]_])(alert|confirm|prompt)\(" public/*.js`

- ⚠ **`settings.html` ไม่ได้โหลด `ui.js`** — `settings.js` จึงมี `niceConfirm`/`niceAlert`
  ของตัวเองอยู่หัวไฟล์ (ก๊อปมา ใช้คลาส `.nice-*` ชุดเดียวกัน) · จะแก้กล่องของหน้านั้น
  ต้องแก้ที่นั่น ไม่ใช่ `ui.js`
- `.nice-msg` เป็น `white-space:pre-line` แล้ว (10 ก.ย. 2026) — ขึ้นบรรทัดใหม่ในข้อความ
  ทำงานจริงแล้ว ก่อนหน้านี้ถูกยุบเป็นช่องว่าง ข้อความยาวเลยติดกันเป็นพืด

- หน้าไหนจะใช้ต้องโหลด `ui.js` **ก่อน** ไฟล์ JS ของหน้านั้น และโหลด `admin.css` ด้วย
  (คลาส `.nice-*` อยู่ในนั้น ไม่ได้อยู่ใน style.css — สีธีมมืดต่างหากที่อยู่ style.css)
- `scan:true` = มีปุ่ม **📷 สแกน QR** ในกล่องเลย (โครงเดียวกับ `askPasscode()` ของ Daily)
  หน้านั้นต้องโหลด `jsQR.min.js` ด้วย · สแกนได้แล้วมันดึง `?k=` ออกจากลิงก์ใน QR มาส่งเข้า `verify`
  ตัวเดียวกับที่พิมพ์เอง · **ห้ามลืมปุ่มนี้** — ด่านรหัสที่พิมพ์อย่างเดียวใช้ไม่ได้จริงหน้างาน
  ⚠ `getUserMedia` ถูกบล็อกบน http ปุ่มจะเปิดกล้องไม่ได้ ข้อความ error จึงบอกให้ใช้แอปกล้องของ
  เครื่องส่องแทน (ซึ่งเปิดลิงก์ให้เอง) — ดู [../docs/https-camera.md](../docs/https-camera.md)
- `askCode()` ไม่รู้จักกติกาของรหัสเลย คนเรียกส่ง `verify(code)` เข้าไปเอง
  **ให้ `verify` ยิง API จริง** จะได้บอก "รหัสไม่ถูกต้อง" ในกล่องแล้วพิมพ์ใหม่ได้ทันที
  ไม่ใช่คืน `true` ไปก่อนแล้วค่อยไปพังตอนจบ (เขียนผิดแบบนั้นมาแล้วรอบหนึ่ง)
  แผง "อื่นๆ" ของหน้า Fixture ห่อรูปแบบนี้ไว้เป็น `adminDo(run, okText, subject)` — ปุ่มบันทึกไหน
  ต้องขอรหัสแอดมินก็เรียกตัวนี้ตัวเดียว
- `icon` / `placeholder` / `errText` (เพิ่ม 3 ก.ย. 2026) มีไว้ **ยืมกล่องนี้ไปถามข้อความธรรมดา**
  เช่น "ตั้งชื่อข้อ" คู่กับ `reveal:true` และ `verify: async () => true` — ไม่ต้องเขียนกล่องใหม่
  ไม่ใส่ = หน้าตาเดิมทุกอย่าง (🔑 · "รหัส" · "รหัสไม่ถูกต้อง")

### ⚠ ธีมมืด: ห้ามใช้สีโปร่งใสเป็นพื้นของกล่องที่ซ้อนกัน

`rgba(...)` เป็นพื้นในธีมมืดจะ **ผสมกับพื้นของกล่องแม่** ซึ่งเปลี่ยนไปตามสถานะ
เช่น `.pm-vals` เดิมเป็น `rgba(245,158,11,.1)` (อำพัน) พอไปวางในข้อที่เช็คแล้วซึ่งพื้นเขียวจาง
มันกลายเป็น**น้ำตาลขุ่น** อ่านไม่ออกบนจอโรงงาน — หน้างานทักมา 3 ก.ย. 2026 ว่า "เหมือนไม่ได้ปรับ"
→ ในธีมมืด **ใช้สีทึบเสมอ** พื้นจะได้เหมือนกันทุกที่ไม่ว่าไปวางซ้อนอยู่บนอะไร

อีกข้อ: **สีในธีมมืดต้องต่างจากพื้นปกติให้เห็นชัด** ไม่ใช่ต่างนิดเดียว
พื้นการ์ดปกติคือ `#1a2332` — ใส่ `#2a1416` ให้การ์ด "เลยกำหนด" มองผ่าน ๆ แยกไม่ออกเลย
ต้องเข้มระดับ `#3d151a` ขึ้นไป และย้อมกรอบด้วย ไม่ใช่ย้อมแต่พื้น

⚠ และระวัง **ลำดับของกฎ** — `body.dark .fx-card`, `body.dark .fx-card.ok`,
`body.dark .fx-card.due-late` specificity เท่ากันหมด ตัวหลังชนะ
เขียนสลับลำดับแล้วแถบซ้ายบอกความคืบหน้าจะหายไปทั้งหมด (เกือบพลาดมาแล้ว)

### ⚠⚠ `border-color:` ในกฎธีมมืด = ลบแถบซ้ายบอกสถานะทิ้ง (พลาดจริงแล้ว 21 ก.ย. 2026)

`body.dark .sx-card{background:#1a2332;border-color:#2c3849;}` ตั้งสีกรอบ **ทั้งสี่ด้าน**
ส่วน `.sx-card.sc-stop{border-left-color:#ef4444}` มี specificity ต่ำกว่า (2 คลาส ต่อ 2คลาส+1แท็ก)
→ **ในธีมมืด การ์ดปัญหา/ส่งกะ/Revision เป็นสีเทาเหมือนกันหมด** แยกไม่ออกว่าเครื่องไหนหยุดอยู่
ธีมสว่างปกติดี จึงไม่มีใครเห็นตอนทำ · ตัวเดียวกันนี้เคยเกือบพลาดกับ `.fx-card` มาแล้ว

→ เขียนกฎธีมมืดของการ์ดที่มีแถบซ้าย ให้ **คืนสีแถบทีละสถานะเสมอ**
(`body.dark .sx-card.sc-stop{border-left-color:…}` ครบทุกตัว — ท้าย sx-kit.css / revision.css)
**ตรวจได้ด้วยการอ่าน `getComputedStyle(el).borderLeftColor` เทียบสองธีม** ไม่ใช่มองเอา

### ธีมมืดบอกเบราว์เซอร์ด้วย `color-scheme:dark` แล้ว (21 ก.ย. 2026)

`body.dark{color-scheme:dark}` ใน style.css — ของที่ **เบราว์เซอร์วาดเอง เขียน css ทับไม่ได้**
จะมืดตามทั้งหมด: ไอคอนปฏิทิน/นาฬิกาใน `<input type=date/time>` (เดิมเป็น**สีดำบนพื้นดำ
มองไม่เห็นเลย** ทั้งหน้า Shift/Revision/สรุป) · รายการที่กางลงมาของ `<select>` · ช่องติ๊ก · แถบเลื่อน

- เดิมมีเฉพาะ `.pm-date` / `.pm-alldate` สองจุด **อย่าไล่ใส่ทีละช่องอีก** ใส่ที่ `body.dark` พอ
- ไม่กระทบกล่องที่ตั้งพื้นไว้เองอยู่แล้ว (`.qr-card` / `.pass-qr-box` ยังขาวเหมือนเดิม QR จึงยังสแกนติด)

### วิธีตรวจธีมมืดทั้งหน้า (ใช้จริง 21 ก.ย. 2026)

เปิดหน้าจริงด้วย Playwright (`localStorage.dcm_theme='dark'` + เข้าแบบผู้เยี่ยมชม) แล้ววนทุก element
คำนวณ **อัตราส่วนความต่างสี (WCAG)** ของตัวอักษรกับพื้นที่มันวางอยู่จริง ๆ (ไล่หาพื้นจาก parent
ที่ทึบตัวแรก) แล้วรายงานตัวที่ต่ำกว่า 4.5 · **เห็นสิ่งที่ตาดูผ่าน ๆ ไม่เห็น** เช่น
`.sx-req` ดอกจัน 3.27 · `.sx-more>summary` 3.05 · `.wd` หัวปฏิทิน 2.96 · `.fx-pin-max` 2.9
แก้แล้ววนซ้ำจนเหลือแต่ตัวที่เป็นแบบนั้นในธีมสว่างอยู่แล้ว (= ไม่ใช่ปัญหาของธีมมืด)

**โค้ดระบบรูปอยู่ที่ [public/shots.js](shots.js)** ไม่ได้อยู่ใน app.js แล้ว
(ย้ายออกมา 2 ก.ย. 2026 ตอนทำหน้า Fixture ซึ่งต้องใช้ระบบเดียวกัน — ก๊อปโค้ดกล้องไปอีกชุด
คือหนี้ที่ไม่ควรก่อ) หน้าไหนจะใช้ต้อง **โหลด shots.js ก่อนไฟล์ของหน้านั้น** และมี markup
`#shotFile` `#shotCam` `#shotMenu` `#camModal` ในหน้า (ก๊อปจาก index.html ได้เลย)
ตอนนี้ใช้อยู่ 3 หน้า: Daily (`ctx="daily"`), PM (`"pm"`), Fixture (`"fixture"`)
`loadShots()` รองรับทั้ง `it.no` (Daily/PM) และ `it.key` (Fixture)

### ป้ายบอกว่า "รูปนี้เป็นของหัวข้อไหน" (4 ก.ย. 2026)

เดิมเปิดรูปใหญ่แล้วขึ้นแค่ "รูปที่ 2 จาก 5" — หน้างานถามว่าแล้วจะรู้ได้ไงว่าเป็นของข้อไหน
ตอนนี้ทุกทางเข้าส่ง **ป้ายกำกับ** มาด้วย แล้ว `showGalleryAt()` พิมพ์ `ป้าย · รูปที่ n จาก m`

| ส่งยังไง | ใคร |
| --- | --- |
| `shotBar(ctx, key, ro, cap)` พารามิเตอร์ที่ 4 | แถบกล้องในใบเช็ค (ป้าย = ชื่อข้อ) |
| `mxShotTag(imgs, cap)` พารามิเตอร์ที่ 2 | จุด 📷 ในตาราง (ป้าย = ชื่อข้อ + เดือน) |
| `data-cap="..."` ข้าง `data-imgs` | อะไรก็ได้ที่ `initMxShots()` ดักคลิกให้ (รูปคู่มือ ฯลฯ) |
| `niceAlert({ imgs, imgsCap })` | ปุ่ม 📷 ในกล่องหมายเหตุ ([ui.js](ui.js)) |

- **ทุกตัวไม่บังคับ** ไม่ส่ง cap มาก็ทำงานเหมือนเดิมเป๊ะ
- ✅ **หน้า Daily/PM ส่งครบแล้ว (7 ก.ย. 2026)** — ปฏิทิน, หน้าต่างรายวัน, แถวเครื่อง PM
  ป้ายเป็น `เครื่อง · ข้อ 4.1 ชื่อข้อ` จาก `shotCap()` / `shotsOfRec()` ใน shots.js
  ⚠ `shotsOfRec()` คืนทั้ง `src` และ `cap` จากลูปเดียว — **ห้ามแยกเขียนสองฟังก์ชัน**
  ไม่งั้นสองอาเรย์จะเหลื่อมกันโดยไม่มีใครรู้ = ป้ายโกหก ซึ่งแย่กว่าไม่มีป้าย
- `redrawShotBar()` ต้องอ่าน `bar.dataset.cap` ส่งกลับเข้า `shotBar()` ด้วย
  ไม่งั้นลบรูป 1 รูปแล้วป้ายหายทั้งแถบ
- รับได้ทั้งข้อความเดียว (ใช้ทุกรูปในชุด) และ array (คนละป้ายต่อรูป)

รายละเอียดเต็มอยู่ที่ [docs/check-photos.md](../docs/check-photos.md)

### `window.onShotsChange` — ตะขอหลังเพิ่ม/ลบรูป (7 ก.ย. 2026)

`redrawShotBar()` ใน [shots.js](shots.js) เรียก `window.onShotsChange(ctx, key)` ถ้ามี — ยิงทั้ง
ตอนเพิ่มและตอนลบรูป มีไว้ให้หน้าที่วาดอย่างอื่นจากจำนวนรูปตามทัน (ตอนนี้มี `syncNoteSum()` ของหน้า Fixture ใช้)

- เป็น **global ตัวเดียว** — หน้าไหนจะใช้ต้องดู `ctx` ก่อนเสมอ ไม่งั้นหน้าอื่นแย่งกัน
- ตั้งครั้งเดียวตอนโหลดไฟล์ ไม่ต้องผูกใหม่ทุกครั้งที่เปิดใบ
- ⚠ ตัวที่รับห้ามวาด shot bar ซ้ำเข้าไปอีก — จะวนไม่สิ้นสุด

### กล้องหลายชุดในข้อเดียว: ใช้ "คีย์ปลอม" ใน SHOTS ไม่ต้องแก้ shots.js

`SHOTS[ctx]` คีย์เป็นสตริงอะไรก็ได้ หน้า Fixture จึงเอามาทำ "ข้อปลอม" ได้เลย:

| คีย์ | คือรูปของ | ส่งขึ้น server เป็น |
| --- | --- | --- |
| `"6"` | รูปของข้อ 6 (= "ก่อนแก้ไข" ถ้าข้อนั้นผิดปกติ) | `items[].images` |
| `"after:6"` | รูปหลังแก้ไขของข้อ 6 | `items[].imagesAfter` |
| `"__note"` | รูปบันทึกเพิ่มเติม ที่ไม่เจาะจงข้อ | `noteShots[{key:""}]` |
| `"__note:6"` | รูปบันทึกเพิ่มเติมของข้อ 6 (ใบเก่า) | `noteShots[{key:"6"}]` |

⚠ ทุกครั้งที่เพิ่มคีย์ปลอมชุดใหม่ ต้องไล่เช็ค **3 ที่เสมอ**:
1. `loadShots()` ตอนเปิดใบ — ไม่งั้นรูปเก่าไม่ขึ้น
2. `collect()` ตอนบันทึก — ไม่ส่ง = **รูปหายเงียบ** และต้องนับเป็น "มีของติดอยู่" ด้วย
3. `allImagesOf()` ฝั่ง server — ไม่รวม = ลบใบแล้วไฟล์ค้างใน `check_images/` ตลอดไป

ทั้งสามข้อเคยพลาดมาแล้วจริง — ดู [docs/fixture.md](../docs/fixture.md)

**Daily/PM ก็ใช้คีย์ `after:<เลขข้อ>` ชุดเดียวกันแล้ว** (7 ก.ย. 2026) — `PROB_AFTER` ใน
[public/prob.js](prob.js) ต้องตรงกับ `AFTER_PRE` ใน [public/fixture.js](fixture.js) เป๊ะ
เพราะ server อ่านไปเก็บเป็น `items[].imagesAfter` ด้วยกติกาเดียวกันทั้งสามใบ

## กล่อง "ข้อที่ผิดปกติ" ของ Daily + PM อยู่ที่ [public/prob.js](prob.js)

โมดูลกลางที่ทำให้ใบ Daily กับ PM มีกติกาเหมือนใบ fixture (BOSCH) — ค่าที่กรอกถูกตัดสิน
ตามเกณฑ์สด ๆ, ข้อผิดปกติกางช่อง "ปัญหาที่พบ / การแก้ใข", ติ๊กแก้เสร็จบังคับรูปหลังแก้ไข,
และสรุปข้อผิดปกติทั้งใบไปแปะเหนือ "บันทึกเพิ่มเติม" · โหลด **หลัง shots.js ก่อน app.js**

- **prob.js ไม่รู้จัก Daily/PM** — `app.js` เป็นคนบอกว่าข้อไหนผิดปกติ (`chkIsBad()` / `pmIsBad()`)
  และชื่อข้อคืออะไร เพราะสองใบตัดสินคนละแบบ (Daily = ติ๊ก X · PM = กดปุ่ม ⚠) แต่กล่องเหมือนกัน
- **เกณฑ์คนละที่:** Daily อ่านจาก `it.spec` · PM อ่านจาก `it.method` · `probRange()` ตัวเดียว
  อ่านทั้งคู่ · อ่านไม่ได้ = ไม่ตัดสินเลย (กติกาเดียวกับ `bandOf()` ของ fixture)
- **`initial` guard สำคัญที่สุด** — ตอน render ใบต้องส่ง `true` (`syncChkRow(row,true)` /
  `syncPmItem(it,true)`) ห้ามติ๊ก "แก้เสร็จแล้ว" ให้เอง ไม่งั้นคนที่เข้ามาแก้คำผิดในใบเก่า
  จะโดนบังคับหารูปหลังแก้ของงานเมื่อเดือนที่แล้วมาแนบ (บั๊กเดียวกับที่ใบ fixture เคยเจอ)
- **`.prob-f` / `.prob-done-tg` เป็น `<label>`** จึงต้องเขียน CSS เป็น `.modal-body .prob-f`
  ด้วย ไม่งั้นแพ้ `.modal-body label{display:block}` (กับดักเดิมของ style.css)
- สรุปเหนือบันทึกเพิ่มเติมเป็น **อ่านอย่างเดียว** ไม่มีกล้อง ไม่มีช่องพิมพ์ — กดที่รายการ
  = เด้งไปที่ข้อนั้น · รูปย่ออ่านจาก `SHOTS` ตอนคลิก ไม่ยัดลง attribute (กินแรมเป็นเมกะ)
- **ปลดคืนได้ทุกอย่างที่ระบบเติมให้** (9 ก.ย. 2026) — กดผิดปกติแล้วกดกลับเป็นปกติ/เว้นว่าง
  ต้องหายแดงหมด ทั้งกล่อง ทั้งสรุปหัวใบ ทั้งธง ⚠ ของ PM · แยกของระบบออกจากของคนด้วย
  `dataset.auto` (คนพิมพ์ทับ = ธงหลุด = ห้ามแตะ) และลบได้ต่อเมื่อไม่มีวิธีแก้/ติ๊กแก้เสร็จ/
  รูปหลังแก้ค้างอยู่ · ใบเก่าที่บันทึกตอนบั๊กใช้ `probLooksAuto()` เทียบสำนวนแล้วล้างให้ตอนเปิดใบ

รายละเอียดกติกาและฟิลด์ที่เพิ่ม: [docs/check-photos.md](../docs/check-photos.md)

## การ์ดผู้ใช้ในหน้าตั้งค่าระบบ — ย่อให้เหลือบรรทัดเดียว (9 ก.ย. 2026)

หน้างานทัก: *"ตรงว่าสมาชิกเช็คเครื่องไหนได้บ้าง ถ้าไม่จัดมันจะเริ่มรกแล้ว"*
เดิมทุกการ์ดกางช่องติ๊กครบทุกพื้นที่ = 7 ช่อง x 46 คน ล้น 3 บรรทัดต่อการ์ด และจะรกขึ้นอีก
ทุกครั้งที่เพิ่มพื้นที่ใหม่ · ตอนนี้โชว์แค่ **พื้นที่ที่เขามีจริง** เป็นป้ายสีของพื้นที่นั้น
(เกิน 3 พื้นที่ตัดเป็น `+N`) กด "แก้" ค่อยกางช่องติ๊ก — การ์ดเฉลี่ยเหลือ **81px**

- **เปิดได้ทีละใบ** (`.zone-editing`) — กางค้างไว้หลายใบก็รกเหมือนเดิม
- ช่องติ๊ก **จัดกลุ่มตามพื้นที่แม่** — ICT/FCT/CUTTING อยู่ใต้หัวข้อ ALL MACHINE
  (`z.parent.name` จาก `/api/zones`) เรียงแบนจะไม่รู้ว่าอันไหนเป็นลูกของอะไร
- ⚠ **ช่องติ๊กต้องเป็นลูกของ `.ucard` ไม่ใช่ซ้อนใน `.urole`** — ไม่งั้นตอนกางจะไปทับ
  dropdown สิทธิ์กับปุ่มด้านขวาของการ์ด (`flex:1 1 100%` ไม่ทะลุออกจาก `.urole`)
- ⚠ **อย่าเรียก `zoneOf()` ใน `card()`** — มันถูกประกาศด้วย `const` ทีหลังใน `renderUsers()`
  เดียวกัน `card()` ทำงานก่อนบรรทัดนั้นจึงชน temporal dead zone แล้ว **หน้าจอว่างทั้งหน้า**
  (เจอจริงตอนทำอันนี้) — ใช้ `settingsZones.find(...)` ตรง ๆ แทน
- ช่องอีเมลก็ซ่อนไว้ในกลุ่มเดียวกัน โผล่เฉพาะตอนกดแก้ หรือใบที่กรอกอีเมลไว้แล้ว (`.has-mail`)

## ช่องค้นหาเครื่อง (9 ก.ย. 2026)

`machineOptGroups(q)` รับคำค้นได้แล้ว (ชื่อ / รหัส / ชื่อกลุ่ม) · `bindMachineSearch(inpId, selId, opts)`
ผูกช่องค้นกับ `<select>` ใดก็ได้ · ใช้อยู่ 2 ที่: `fMachineQ`→`fMachine` (หน้าบันทึก) กับ
`recMachineQ`→`recMachine` (หน้ารายการ) — หน้างานสั่งเพราะ FCT มี **287 เครื่อง 45 กลุ่ม**

- **กรองแล้วสร้าง `<option>` ใหม่ ไม่ใช่ซ่อนของเดิม** — `<option hidden>` ใช้ไม่ได้จริงบน Safari/iOS
  ซึ่งเป็นเครื่องที่หน้างานสแกน QR ใช้มากที่สุด
- ⚠ **คำค้นต้องไม่ทำให้เครื่องที่เลือกไว้หลุดเงียบ ๆ** — ถ้าตัวที่เลือกอยู่ไม่อยู่ในผลค้นหา
  จะเลือกตัวแรกที่เจอแทน **แล้วต้องยิง `onChange` ด้วย** ไม่งั้น checklist บนจอยังเป็นของเครื่องเก่า
  = คนกรอกใบให้เครื่องผิดตัวโดยไม่รู้ตัว
- `openModal()` เรียก `clearMachineSearch("fMachineQ")` ทุกครั้งที่เปิด ไม่งั้น
  `$("fMachine").value = r.machine` ตอนกดแก้ใบเก่าจะเซ็ตไม่ติดถ้าเครื่องนั้นถูกกรองออกอยู่
- ค้นแล้วไม่เจอ = dropdown ว่าง `gotoStep2()` กับ `saveRecord()` จึงต้องกัน `!machine` ไว้ก่อน

## ป้าย "ใบซ้ำ" — เครื่องเดียวกัน วันเดียวกัน มีมากกว่า 1 ใบ (9 ก.ย. 2026)

`dupCount()` / `dupKeys()` / `dupBanner()` ใน [public/app.js](app.js) · ทาสีส้มทั้งชุด
**ห้ามใช้สีแดง** เพราะแดงจองไว้ให้ "ผลตรวจผิดปกติ (NG)" — ใบซ้ำไม่ใช่ของเสีย แต่เป็นงานเอกสารที่ต้องเก็บกวาด

- **ต้องติดครบทุกชั้นที่ Leader มอง** ไม่ใช่แค่ในตาราง: แถบสรุป (ทุกชั้นของหน้ารายการ) ·
  การ์ดเดือน · การ์ดเครื่อง · หัวคอลัมน์วัน · ช่องปฏิทิน · การ์ดในหน้าต่างรายวัน
- ⚠ **`renderMachineMatrix` เก็บใบเดียวต่อวัน** (`r.id > byDate[r.date].id`) — ใบที่เหลือ
  ไม่ได้หายจากฐานข้อมูล แต่หายจากจอ นี่คือเหตุผลที่ต้องมีป้าย ไม่ใช่แค่ทำให้สวย
  ป้าย `ซ้ำ ×N` กดแล้วเรียก `openDayModal(date)` ซึ่งเป็น **ที่เดียวที่เห็นใบครบทุกใบ**
- **PM ใช้เกณฑ์คนละแบบ** — ใบ PM ซ้ำไม่ได้ (server upsert ด้วย machine+year+month)
  สิ่งที่เกิดแทนคือ "คนอื่นมาบันทึกทับ" -> `pmOverwritten(rec)` = `updated_by !== created_by`
  อย่าเอา `dupCount()` ไปใช้กับ PM มันจะไม่มีวันเจออะไรเลย

## `api()` ต้องบอก HTTP status ด้วย ไม่ใช่คืนแต่ body

หน้า Fixture เคยเขียน `api()` แบบคืน `r.json()` เฉย ๆ ผลคือ **แยก 401 (หมดเวลาเข้าใช้) ออกจาก
403 (สิทธิ์ไม่พอ) ไม่ได้เลย** คนที่กรอกใบเกิน 30 นาทีจน session ตาย เห็นข้อความ
"ไม่มีสิทธิ์บันทึกข้อมูล" แล้วนึกว่าบัญชีตัวเองถูกลดสิทธิ์ (พบตอนจำลอง 100 คน 4 ก.ย. 2026)

ตอนนี้ติด `_status` ไว้บน object ที่คืน — ผู้เรียกเดิมที่ไม่สนใจใช้ได้เหมือนเดิมทุกอย่าง

⚠ **session ตายกลางใบ ห้ามเรียก `showLogin()`** มันซ่อน `#fxApp` ทั้งก้อน ใบที่กรอกมาทั้งชั่วโมง
หายทันที — ใช้ `reloginInPlace()` (ยืมกล่อง `askCode()`) เปลี่ยน token ในตัวแปรแล้วยิงงานเดิมซ้ำ
หน้าอื่นที่ยังใช้ `api()` แบบเก่าอยู่มีปัญหาเดียวกัน ถ้าไปแตะเมื่อไรให้ยกท่านี้ไปด้วย

## ตาราง Daily กับ PM ต้องใช้โครง `mx-item-wrap` ตัวเดียวกัน

ช่องหัวข้อของทั้งสองตารางวางแบบเดียวกัน — เลขข้อ (`mx-item-no`) กับป้ายกำกับอยู่บรรทัดบน
ใน `mx-item-head` ชื่อข้ออยู่บรรทัดล่างใน `mx-item-name` (ตัดคำด้วย ellipsis + `title`)
และรูปย่ออยู่ใน `mx-item-imgs` ชิดขวาของ `mx-item-wrap` ซึ่งกว้างคงที่ 26px

ที่ต้องกว้างคงที่เพราะรูปจะได้ตรงเป็นคอลัมน์เดียวกันทุกแถว ข้อที่ยังไม่มีรูปจึงต้องคืน
`MX_IMG_GAP` (ช่องว่างสูง 26px) ไม่ใช่คืนสตริงว่าง ไม่งั้นแถวนั้นจะเตี้ยกว่าเพื่อนและรูปเยื้อง
ยกเว้นตอนปิดปุ่ม "ซ่อนรูป" (`mxShowImgs=false`) ที่คืนว่างทั้งตารางเพื่อบีบแถวให้เตี้ย

ฝั่ง Daily อยู่ใน `matrixImgs()` ฝั่ง PM อยู่ใน `pmMatrixImgs()` — แก้ที่หนึ่งต้องดูอีกที่ด้วย
ปุ่มสลับ `#mxImgToggle` กับ `mxShowImgs` (จำไว้ใน localStorage) ใช้ร่วมกันทั้งสองตาราง

## Export ใบเช็ค: เดือนที่ยังไม่มีข้อมูลก็ต้อง Export ได้ (10 ก.ย. 2026)

หน้างานทัก: *"ไม่มีข้อมูลในเดือนนี้สำหรับ Export — ทำให้ Export หน่อยสิ เพราะถ้ากดออกมาจะมีข้อมูล"*

`exportExcel()` เคยตันด้วย `alert("ไม่มีข้อมูลในเดือนนี้สำหรับ Export")` ถ้าไม่มีเครื่องไหน
มีใบเช็คในเดือนนั้นเลย — **ซึ่งผิด เพราะไฟล์ที่ออกมาไม่ได้ว่างเปล่า**
`/api/export` เติมค่าลงฟอร์ม `.xls` ตัวจริงของเครื่องนั้น หัวฟอร์ม ชื่อเครื่อง เดือน/ปี
และรายการที่ต้องเช็คมาครบ ขาดแค่ค่าที่ยังไม่มีใครกรอก = **ใบเปล่าที่ปรินต์ไปกรอกมือได้**
(วัดจริง 10 ก.ย. 2026: เครื่องที่ไม่มีใบเช็คสักใบยังได้ไฟล์จริงทุกพื้นที่ —
FOCUS1 687 KB · CUT18 4.3 MB · FCT0888 303 KB)

ตอนนี้เจอเดือนว่างแล้ว **ถามก่อนด้วย `niceConfirm` แล้วส่งออกฟอร์มเปล่าให้**

- ⚠ **ต้องถามเสมอ ห้ามส่งออกเลย** — พื้นที่ FCT มี 287 เครื่อง เผลอกดทีเดียวได้ 287 ไฟล์
  กล่องจึงบอกจำนวนไฟล์ไว้บนปุ่มตกลง ("เอาฟอร์มเปล่า 39 ไฟล์")
- เดือนที่**มี**ข้อมูลอยู่แล้วไม่มีกล่องถาม ส่งออกเฉพาะเครื่องที่มีใบเช็คเหมือนเดิมเป๊ะ
- ปุ่ม Export ขึ้น "⏳ กำลังทำ N ไฟล์…" และกดไม่ได้ระหว่างนั้น
  **ไฟล์ละราว 10 วินาที** (server เปิด Excel จริงเติมฟอร์ม — วัดได้ 9.7-14.2 วิ/ไฟล์)
  เดิมกดแล้วปุ่มนิ่งสนิทจนไฟล์แรกมา คนเลยกดซ้ำแล้วได้ไฟล์ซ้อนหลายชุด
- ยังใช้ `<a download>` ยิงทีละ 800 ms เหมือนเดิม **อย่าเปลี่ยนไปเป็น `fetch` แล้วรอทีละไฟล์**
  19 เครื่อง × 10 วิ = 3 นาทีกว่าจะได้ไฟล์แรก ของเดิมทยอยมาเรื่อย ๆ ดีกว่า
  (ผลข้างเคียงที่ยังอยู่: ถ้าไฟล์ไหนพัง เบราว์เซอร์เงียบ ไม่มีอะไรบอก — อยู่ใน todo)

## หน้า "รายการทั้งหมด": โซนอ่านจาก `recZoneVal()` เท่านั้น

`#recZone` ถูกซ่อนเมื่อ `SHOW_ZONE_LAYER=false` และถูกรีเซ็ตเป็น `"ALL"` หลายที่
(`switchRecType`, ปุ่มกลับในการ์ด) ถ้าอ่านมันตรง ๆ โซนจะหลุดทันทีที่กดสลับ Daily/PM
`recZoneVal()` คืน `currentZone` เมื่อชั้นพื้นที่ปิดอยู่ และ `syncZoneFromSelect()`
จะไม่เรียก `switchZone()` ในโหมดนั้น

ฝั่ง PM ของหน้านี้ (`renderRecordsPm`) ต้องกรอง `PM_RECORDS`/`PM_CHECKLISTS` ด้วย `inZone`
เองตั้งแต่ต้นทาง แล้วส่ง `codes` ที่กรองแล้วต่อให้ `renderPmRecMonthCards` —
ไม่งั้นการ์ดเดือนจะนับ "x/26 เครื่อง" รวมทุกพื้นที่

ตาราง PM ใช้ `pmMatrixImgs()` โชว์รูปย่อเหมือน Daily (`matrixImgs`) และใช้ปุ่ม
`#mxImgToggle` / ตัวแปร `mxShowImgs` ตัวเดียวกัน

## Dashboard ของ Daily — การ์ดแบบการ์ด BOSCH + ตาราง "วันที่ยังไม่ได้เช็ค" (18 ก.ย. 2026)

หน้างานสั่ง 2 ข้อพร้อมกัน:
*"การ์ดใน DAILY ทำให้แจ้งเตือน PM ด้วยและจำนวน PROBE เหมือนการ์ด BOSCH ทำให้เหมือนการ์ด BOSCH เลย"*
*"หลอดกราฟใน DASHBOARD ให้เปลี่ยนเป็นแสดงบอกว่าไม่ได้เช็ควันไหน … เพราะบาง ZONE มีเยอะ ยาวอ่ะ"*

| | |
| --- | --- |
| การ์ดรายเครื่อง (`.mc-card`) | ชื่อ · PROBE PIN `เลข/เพดาน` · เช็คล่าสุด + ขาดกี่วัน · PM เดือนนี้ · ป้าย "วันนี้เช็คแล้ว/ยังไม่เช็ค" · NG · อนุมัติ |
| แทนหลอดกราฟ | ตาราง **เครื่อง × วัน** (เลือกทั้งปี = เครื่อง × เดือน นับวันที่ขาด) + ติ๊ก "เฉพาะเครื่องที่ขาดเช็ค" |
| ข้อมูล | `GET /api/dashboard/board?zone=&from=&to=` ครั้งเดียวทั้งพื้นที่ (FCT 263 เครื่อง — ห้ามยิงทีละเครื่อง) |

- **สองแกนของการ์ด เหมือนใบ fixture เป๊ะ**: พื้น = ความเร่งด่วน (`due-late` เมื่อวานไม่ได้เช็ค ·
  `due-soon` วันนี้ยังไม่เช็ค · `due-done` วันนี้เช็คแล้ว) · แถบซ้าย = ความคืบหน้าของช่วงที่ดู
  (ไม่ขาดเลย / ขาดบางวัน / ยังไม่เช็คเลย) — **อย่าเอาสองแกนมารวมกัน**
- ⚠ **`board.first[code]` = ใบแรกสุดของเครื่องนั้น — เริ่มนับ "ขาดเช็ค" จากวันนั้น ไม่ใช่ต้นเดือน**
  เครื่องที่เพิ่งเข้าระบบ (ROBOT SOLDERING วันแรก) เคยขึ้น "ขาดเช็ค 17 วัน" ทั้งที่เพิ่งมีวันแรก
  ในตารางช่วงก่อนใบแรกเป็นช่องลายเฉียง (`.mt-pre` = ยังไม่เริ่มใช้) **ไม่ใช่ช่องว่าง** —
  ช่องว่างสงวนไว้แปลว่า "ยังไม่ถึงวัน" อย่างเดียว (กฎกลางของทุกตารางข้างบน)
- ⚠ **วันนี้ไม่นับว่าขาด** (ยังมีเวลาเช็ค) ช่องของวันนี้เป็นจุดสีเหลืองแทน
- ⚠ **PROBE PIN ของบางพื้นที่ไม่ได้อยู่ในใบ Daily** — SIS เก็บเลขจำนวนครั้งไว้ใน **ใบ PM ข้อ 7**
  (ใบ Daily เช็คแค่สภาพ) การ์ดจึงถอยไปอ่าน `PM_CHECKLISTS` + ใบ PM ให้เอง (`pmPinOf()` ใน server.js)
  เลขที่มาจากใบ PM ส่ง `pin.pm=1` มาด้วย และการ์ด**ต้องพิมพ์เดือนกำกับเสมอ** ("จากใบ PM ส.ค. 2569")
  ไม่งั้นคนอ่านนึกว่าเป็นเลขของวันนี้ · ดู [docs/sis.md](../docs/sis.md)
- ⚠ **มือถือ: คอลัมน์การ์ดต้องเป็น `repeat(2,minmax(0,1fr))` + `.mc-card{min-width:0}`** (21 ต.ค. 2026 — *"เห็น PM ในโทรศัพท์มันเลยกรอบ"*)
  `1fr 1fr` เฉย ๆ กว้างอย่างน้อยเท่าข้อความ nowrap ในการ์ด คอลัมน์ขวาล้นจอ 360px ตัดแถบ "PM ต.ค. …" กับขอบการ์ด ·
  ตรวจด้วย Playwright ต้องซ่อนแถบเลื่อนก่อน (`*::-webkit-scrollbar{width:0}`) — Chrome บนคอมกินที่ 15px มือถือไม่กิน
- ⚠ คลาส `fx-card-*` ที่การ์ดใช้ **มีสำเนาอยู่ใน style.css แยกจาก fixture.css** (index.html ไม่ได้โหลด fixture.css)
  ทุกกฎจำกัดวงใต้ `.mc-card` ไม่ให้ไปทับหน้า fixture — แก้หน้าตาฝั่งไหนต้องตามไปดูอีกฝั่ง
- PM บนการ์ดใช้ `pmProgressOf()` ตัวเดียวกับหน้า PM (กติกา "ทำครบ" ต้องตรงกันทุกหน้า)
  และเรียก `ensurePmData(year)` เอง — เปลี่ยนปีบน Dashboard แล้ว `PM_RECORDS` เปลี่ยนตาม

### ตาราง Daily / PM บน Dashboard (23 ก.ย. 2026)

หน้างาน: *"หน้า Dashboard ทำให้ดูของ PM ด้วยได้ไหมตรงตาราง"* + *"ติ๊กตรงตารางมีไว้ทำไม"*

- เหนือตารางมีปุ่มสองทาง 2 ชุด (`dashTools()` / `bindDashTools()`): **[Daily | PM]** (`dashTbl` จำใน `localStorage.dcm_dash_tbl`)
  และ **[ทุกเครื่อง (n) | เฉพาะที่ขาดเช็ค (n)]** (`dashOnlyMiss` ตัวเดิม) — เดิมตัวหลังเป็นช่องติ๊กแล้วคนอ่านไม่ออกว่าเป็นตัวกรอง
  หน้าตายืม `.rec-type-switch/.rec-type` ของหน้ารายการทั้งหมด
- PM (`renderDashPm()`): เครื่อง × 12 เดือนเสมอ (PM ทำเดือนละครั้ง) · "ครบ" ใช้ `pmProgressOf()` ตัวเดิม · ~~ช่องเป็นปุ่ม `.mt-cb` กดแล้ว `openPmModal()`~~ **26 ต.ค. 2026 ช่องกดไม่ได้แล้ว** (หน้างาน: *"Dashboard ปรับตรงตาราง PM ให้กดไม่ได้"*) — เป็นตัวอักษร + `title` เฉย ๆ (`.mt-pmc`) · ชื่อเครื่อง = `gotoPmMatrix()` ไปดูตาราง PM ของเครื่องนั้น (เหมือนชื่อเครื่องของตาราง Daily) ไม่ได้เปิดใบกรอก
  · เดือนก่อนใบ PM ใบแรกของเครื่อง = `.mt-pre` ยังไม่เริ่มใช้ — **ดูปีก่อนด้วย** (`dashPmPrev`) ไม่งั้น ม.ค. ที่ลืมทำจะกลายเป็น "ยังไม่เริ่มใช้"
  · พื้นที่ที่ยังไม่มีใบ PM สักใบ (ICT/FCT/CUTTING ตอนนี้) จึงเป็นลายเฉียงทั้งแผง ไม่ใช่ ✕ ทั้งแผง
- ⚠ ชื่อกลุ่ม (`tr.mt-grp`) ต้องห่อด้วย `.mt-grp-l` ที่เป็น sticky — sticky ที่ `td colspan` ไม่ช่วย เลื่อนตารางไปขวาแล้วชื่อหาย
- ⚠ **ปุ่มบันทึกของใบ PM ผูกใน `openPmModal()`** — เดิมผูกใน `initPmView()` ที่เดียว เปิดใบจากที่อื่นก่อนเข้าหน้า PM = กดบันทึกแล้วเงียบ

## Approve วันที่ไม่ได้เช็ค = ใบ "-" ทุกข้อ (25 ก.ย. 2026)

หัวหน้าขอ: *"วันที่ไม่ได้เช็ค ... ถ้ากด approve ก็ให้ - ทุกช่องของวันนั้นไปเลย ของทุกอันที่ให้หัวหน้าเช็ค"*

| ที่ | ทำอะไร |
| --- | --- |
| ตารางรายเครื่อง — คอลัมน์ "ไม่ได้เช็ค" | ปุ่ม **Approve −** (`.mx-appr-btn.mx-dash` → `approveBlankDay()` → `POST /api/records/fill-dash`) วันเดียว เครื่องเดียว |
| ✓ อนุมัติทั้งหมด (Daily) | กล่องตรวจสอบมีติ๊ก **"ใส่ - ทุกข้อให้วันที่ไม่ได้เช็ค N ใบ"** ติ๊กไว้ให้แล้ว → ส่ง `fillMissing` |

- ใบที่สร้าง: ทุกข้อ `result:"-"` · ผู้ตรวจ `operator:"-"` · อนุมัติในชื่อหัวหน้า · ติดธง `dashFill` (`makeDashRecord()` ใน server.js)
  → Excel ลง "-" ทั้งคอลัมน์วันนั้น (ตรวจ export จริงแล้ว) · Dashboard ไม่นับเป็น "ขาดเช็ค" อีก
- **อนุมัติทั้งหมดไม่ใส่ "-" ให้วันนี้** (ยังเช็คทันอยู่) · **ไม่ใส่ให้เครื่องที่ยังไม่เคยมีใบเลย** และช่วงก่อนใบแรกของเครื่อง
  (กติกาเดียวกับ `board.first`) · ไม่ใส่ให้เครื่องที่ซ่อน — ไม่งั้นกดอนุมัติ FCT ทีเดียวได้ใบขยะหลายพันใบ
  (ตัวเลข "ไม่เช็ค N วัน" ในกล่องก็นับด้วยกติกานี้แล้ว เดิมนับทุกเครื่องทุกวัน)
- ⚠ ตัวผูก Approve ปกติต้องกัน `.mx-dash` ออก (`.mx-appr-btn:not(.mx-reject):not(.mx-dash)`) — ปุ่มนี้ไม่มี `data-id`
- ช่างกรอกใบจริงของวันนั้นทีหลังได้ — `POST` เจอใบเดิม → หน้าเว็บถามแล้วเขียนทับ (PUT) ตามกติกาใบซ้ำเดิม
- **PM ทำแล้วด้วย (25 ก.ย. 2026 — "ทำ PM ด้วย กด approve แล้วใส่ - ให้เดือนที่ไม่ได้ทำ")**
  · ตาราง PM รายเครื่อง: เดือนที่ไม่มีใบ/มีใบแต่ไม่ได้ติ๊กอะไร และถึงเดือนนั้นแล้ว = ปุ่ม **Approve −** (`.pm-appr-btn.pm-dash` → `approvePmBlank()` → `POST /api/pm/fill-dash`)
  · ✓ อนุมัติทั้งหมด (PM): ถาม server ก่อน (`preview`) แล้วเสียบติ๊ก "ใส่ - ให้เดือนที่ไม่ได้ทำ N ใบ" เข้ากล่อง niceConfirm (ติ๊กไว้ให้) → `fillMissing`
  · กติกาอยู่ที่ `pmFillTargets()` ใน server.js ที่เดียว: ไม่รวมเดือนนี้ · ไม่รวมเครื่องที่ยังไม่เคยทำ PM จริง/ช่วงก่อนใบแรก · เครื่องที่ซ่อน
  · ใส่ `skip` เฉพาะข้อที่ต้องทำเดือนนั้น (`pmCountedDefs` — ข้ามงานรายปี/ข้อที่ฟอร์มถมสี) + ข้อย่อยทุกตัว · ติดธง `dashFill`
  · Excel (pm_book.js): ใบ `dashFill` ช่องผู้ปฏิบัติงานเป็น "-" ชื่อหัวหน้าอยู่ช่องผู้อนุมัติ (ตรวจ export SIS5G แล้ว)
  · ⚠ ตัวผูก Approve ปกติของตาราง PM ต้องกัน `.pm-dash` ออก (`.pm-appr-btn:not(.pm-dash)`)
- **Fixture/BOSCH ทำแล้ว (28 ก.ย. 2026)** — ปุ่ม Approve − ในตารางทั้งปี + ติ๊กในอนุมัติทั้งหมด (`fxFillTargets()` ใน fixture.js) ดู [docs/fixture.md](../docs/fixture.md) หัวข้อท้าย

## กด Approve แล้วตารางไม่เด้งกลับต้นตาราง (25 ก.ย. 2026)

หน้างาน: *"การกด Approve มันกดแล้วต้องเลื่อนไปใหม่"* — `renderRecords()` วาด `.table-wrap` ใหม่ทั้งก้อน
scroll ของ `.content` (แนวตั้ง) กับ `.mx-scroll` (ตารางแนวนอน) จึงกลับไปศูนย์ทุกครั้ง

- ตอนนี้ `renderRecords()` เป็นตัวห่อ: จำ scroll → เรียก `renderRecordsNow()` (ตัววาดจริง) → คืน scroll
  PM วาดแบบ async จึงคืนหลัง promise ของ `renderRecordsPm()`
- ⚠ **คืนเฉพาะตอนหน้าเดิม** (`recScrollKey` = ประเภท|พื้นที่|เครื่อง|ปี|เดือน) — เปลี่ยนเครื่อง/เดือนจริงต้องเริ่มบนสุด
- ครอบคลุม Approve · Approve − · REJECT · อนุมัติ PM · และ SSE refresh (คนอื่นบันทึกแล้วจอเราไม่กระโดด)
- ⚠ เพิ่มจุดวาดหน้ารายการใหม่ ให้เรียก `renderRecords()` ไม่ใช่ `renderRecordsNow()` ไม่งั้นหลุดการจำตำแหน่ง

## ปุ่ม REJECT ในตารางเดือนของ Daily + PM (18 ก.ย. 2026)

หน้างาน: *"การเช็คโดย LEADER ใน Daily ไม่เหมือน BOSCH ที่สามารถ Reject ได้ ฟังชันต้องคล้ายๆกัน"*
ใบที่อนุมัติแล้วมีปุ่มแดง **REJECT** (= ถอนอนุมัติ) คู่กับป้าย "✓ อนุมัติ" — ท่าเดียวกับ `.fx-mx-undo`
ของตารางทั้งปีฝั่ง fixture

- Daily: `.mx-appr-btn.mx-reject` → `approveFromTable(id, true)` · PM: `.pm-appr-btn.pm-reject` → `approvePmRecord(id, true, year)`
- ⚠ **ปุ่ม REJECT ใส่คลาสของปุ่ม Approve ไว้ด้วย** (`mx-appr-btn` / `pm-appr-btn`) เพื่อให้
  `body.role-noapprove` ใน admin.css ซ่อนให้เหมือนกัน — ตัวผูก Approve จึงต้องกันออกด้วย
  `:not(.mx-reject)` (Daily) หรือเช็ค `classList.contains("pm-reject")` (PM) ไม่งั้นกด REJECT แล้วกลายเป็นอนุมัติซ้ำ
- ⚠ สีแดงทับที่ `.mx-appr-btn.mx-reject` เท่านั้น **ห้ามแก้ `.mx-appr-btn`** (ปุ่ม Approve ของ PM ใช้คลาสนั้น)

## ป้ายรูป: เวลาที่บันทึก + เครื่องไหน (18 ก.ย. 2026)

หน้างาน: *"การดูรูปใน DAILY ไม่บอกเวลา แล้วเครื่องบอกก็ดี"*

- **เวลา** อ่านจาก **ชื่อไฟล์** (`<prefix>_<ms>_<สุ่ม>.jpg` ที่ `saveImagesTo()` ตั้งให้) —
  `shotTimeText()` ใน shots.js · ไม่ต้องเก็บฟิลด์ใหม่ รูปเก่าทุกใบจึงได้เวลาด้วยทันที
  รูปที่เพิ่งถ่ายแต่ยังไม่กดบันทึก (`data:`) ขึ้นว่า "ยังไม่ได้บันทึก"
- **เครื่อง/วันที่** มาจาก `shotContextLabel(ctx)` ที่ app.js ประกาศไว้ (Daily = เครื่อง + วันที่ของใบที่เปิดอยู่ ·
  PM = เครื่อง + เดือน) — shots.js เรียกถ้ามี หน้าที่ไม่ได้ประกาศ (fixture) ก็ได้ป้ายเดิม
- จุด 📷 ในตาราง Daily/PM ส่ง cap ครบแล้ว (เดิมส่งเปล่า) — ดู `mxShotTag()` ที่ `renderMachineMatrix` / `renderPmRecMatrix`

## ใบขอ Setup ของ Production (`/setup`) — อ่าน [docs/setup-requisition.md](../docs/setup-requisition.md) (22 ก.ย. 2026)

- **หน้าเดียวในระบบที่ไม่มีด่านล็อกอินหน้าแรก** — Production ใช้ได้เลย (`#loginScreen` เป็นหน้าต่างลอย `.su-login`
  เปิดตอนกดงานของช่าง/ENG) · อย่าเอาไปทำให้เหมือนหน้าอื่นโดยไม่ถาม
- หน้าตายืม `sx-*` ของ sx-kit.css · ของหน้านี้ขึ้นต้น `su-` ใน setup.css · การ์ดคืนสีแถบซ้ายในธีมมืดครบทุกสถานะแล้ว
- กระดิ่งของช่างในหน้า Daily = `public/setupbell.js` (โหลดก่อน app.js) เรียกจาก `refreshAll()` บรรทัดเดียว
- **⏰ ถึงเวลา PM (26 พ.ย. 2026 — "ให้มี NOTIFY แจ้งเตือนเมื่อถึงเวลา PM แล้ว")** = `public/pmbell.js` ท่าเดียวกัน: เมนู `#pmDuePill` (`.nav-pmdue` สีน้ำเงิน) + แถบด้านบน `.setup-banner.pm-banner` วันละครั้งต่อพื้นที่ (`localStorage.pm_due_seen`) ·
  ข้อมูล `GET /api/pm/due?zone=` = เครื่องที่ใบ PM เดือนนี้ยังไม่ครบ (`pmMonthStatus` ตัวเดียวกับเมลวันที่ 25 · เฉพาะเครื่องที่เคยทำ PM ในระบบแล้ว) · ผูกคลิกด้วย `addEventListener` (bindUI ทับ `.onclick`)
  เป็นเมนู `.nav-item.nav-note.nav-setup` (ท่าเดียวกับ 📝) — **ห้ามทำเป็นปุ่มลอย**
- ค่าของช่างที่จำไว้ (Fixture/Program/Rev.) **เติมให้เอง** (ขอบเขียว `.su-mem`) — หน้างานสั่ง 22 ก.ย. 2026 ต่างจากข้อระบุ Jig ของ Daily ที่ยังเป็นปุ่มแตะใช้
- **หน้า Fixture ที่กำลังใช้ `/fixture-inuse`** (fxinuse.* · 17 พ.ย. 2026 · ยังไม่มีลิงก์ในเมนู) อ่านจากใบ Setup — ดูท้าย docs/setup-requisition.md
- แถบแจ้งคำขอใหม่ `.setup-banner` ลงมาจาก **ด้านบน** จอ (ล่างจอ = ปุ่มบันทึกของใบเช็คบนมือถือ)
- รอบ 3: ขอ Setup = ช่องสแกนในการ์ด (ไม่มีโมดัล) · SSE ห้ามวาดการ์ดทับตอนมีคนพิมพ์ (`qBusy()`) ·
  `qMsg()` ห้ามเขียนทับช่อง PCB/ลูกค้าที่กางอยู่ (เคยพังแล้ว) · `.su-side .nav-item[hidden]` ต้องมี (display:flex ชนะ [hidden])

## จัดการรายการตรวจเช็ค + สร้างเครื่องใหม่ — เมนู 🛠️ เครื่อง & รายการเช็ค — อ่าน [docs/checklist-editor.md](../docs/checklist-editor.md) (25 ก.ย. 2026)

- **30 ก.ย. 2026 ย้ายออกจาก อื่นๆ มาเป็นหน้าของตัวเอง** `#view-machines` (`data-view="machines"`) — เดิมเป็นกล่องที่ 3 ที่พับไว้ใน อื่นๆ
  หน้างานไม่เจอ แล้วเข้าใจว่าเพิ่มเครื่องต้องแก้โค้ด · id ทุกตัวเหมือนเดิม · เมนูโชว์เฉพาะหัวหน้า/ผู้ดูแล (`applyRoleUI`)
  ⚠ ตัวผูกเมนูเก็บ `clReady=clInit()` — `goMachines()` รอตัวนี้ **ห้ามเรียก `clInit()` ซ้อน** (dropdown แข่งกันวาด)
- หน้าที่พื้นที่ยังไม่มีเครื่อง (Dashboard / รายการทั้งหมด / PM) ใช้ `zoneEmptyAdd(kind)` — หัวหน้าได้ปุ่ม `[data-ze-add]` พาไปฟอร์มเพิ่มเครื่อง
  (เดิมบอกให้ไปอ่าน `zones/README.md` = แก้โค้ด)
- แท็บ PM โชว์เครื่องจากเว็บที่ยังไม่มีใบ PM ต่อท้าย ("— ยังไม่มีใบ PM") → `clPmEnableBox()` → `POST /api/machines/:code/pm-enable`

- หัวหน้าบันทึกได้ไม่ต้องใส่รหัสแอดมิน (server เช็ค `canApprove`) · ข้อที่เพิ่มติด `_new:1` เสมอ (`clAddRow`) — **ห้ามเอาออก** server ใช้แยกข้อใหม่จากข้อเดิมตอนย้ายเลข
- หลังบันทึก/สร้างเครื่องต้อง `clReloadData()` / `clReloadMachines()` — `CHECKLISTS` / `PM_CHECKLISTS` / `MACHINES` ถูกเก็บไว้ในหน้า
- ⚠ `.cl-newbox[hidden]` / `#clReset[hidden]` ต้องมี `display:none` (`.mini-btn` ตั้ง display ชนะ `[hidden]`)

## บันทึกหยุดไลน์ (`/linestop`) — อ่าน [docs/line-stop.md](../docs/line-stop.md) (25 ก.ย. 2026)

- ไม่ต้องล็อกอิน (ท่าเดียวกับ /setup) · ชื่อจำใน `localStorage.ls_name` · หน้าตายืม `sx-*` · ของหน้านี้ขึ้นต้น `ls-`
- **ล็อกอินได้แล้ว (26 ต.ค. 2026)** — ปุ่มในแถบข้าง / token จาก /setup แท็บเดียวกัน · ล็อกอินอยู่ = ช่องผู้บันทึกเป็นชื่อบัญชี แก้ไม่ได้ ·
  ผู้เยี่ยมชมไม่นับ (`realAcct()`) — เดิมหน้านี้ไม่ส่ง token เลย ดู docs/line-stop.md หัวข้อ "เข้าสู่ระบบได้"
- สีประเภทหยุด (`lp-<CODE>`) = สีรหัสสาเหตุของหน้า Machine OEE · ปุ่มเลือกประเภท **กลาง ๆ จนกว่าจะเลือก** (`.ls-lo.on[data-loss=…]`)
  ทาสีทุกปุ่มไว้ก่อน = แยกไม่ออกว่าเลือกอันไหน (เจอตอนทดสอบ)
- แถบซ้าย 5 สถานะ (todo ส้ม · done เขียว · wait ฟ้า · nomatch/manual เทา · qty ม่วง) คืนสีครบในธีมมืดแล้ว
- ถามใหม่ทุก 5 นาทีตอนดูวันนี้ (ข้อมูลเครื่องจาก V7 ไม่มี SSE) · SSE มาตอนกรอกอยู่ = รอปิดกล่องก่อน (`pendingReload`)
- **🤖 แถบรถส่งของ (AUTOMATION · 25 พ.ย. 2026)** = `lsrobot.js` โหลดหลัง linestop.js · หน้าต่าง `#lrModal` ไม่นับใน `modalOpen()` (ไม่ได้กรอกอะไร) · SSE "robot" → `window.lsRobotPing` — ดู docs/robot.md

## หน้า Shift Change Meeting + Revision Log ทำใหม่แล้ว — อ่าน [docs/shift-revision.md](../docs/shift-revision.md)

หน้าตาชุดใหม่ (`sx-*`) อยู่ที่ **[public/sx-kit.css](sx-kit.css)** ใช้ร่วมกันสองหน้า
โหลด **หลัง** `shift.css` / `revision.css` — จะทับกฎของ kit ต้องเขียนให้เจาะจงกว่า (`.sx-pick.rx-strip`)


## หน้าตั้งค่าระบบ (หลังบ้าน) — จัดใหม่ + ธีมดำ (28 ก.ย. 2026)

หน้างาน: *"ปรับหน้าตา UX/UI ระบบหลังบ้าน ตอนนี้มันเริ่มรก และขอสีดำด้วย"*

- เดิม 7 หัวข้อยาวต่อกันหน้าเดียว → **เมนูซ้าย เปิดทีละหัวข้อ** (มือถือ ≤760px = แถบเลื่อนแนวนอนใต้แถบหัว)
  หัวข้อที่เปิดอยู่อยู่ใน `#hash` (`#users` `#mail` `#export` `#fixture` `#xlsform` `#backup` `#adminpw`) · ลิงก์ `data-go="…"` พาข้ามหัวข้อ
- สีอยู่ที่ [adm.css](adm.css) ไฟล์เดียว — `body` มีทั้ง `.dark` (ให้กฎ `body.dark` เดิมของการ์ด/ฟอร์มทำงาน) และ `.adm` (ทับสีกรมท่าที่ admin.css เขียนตายตัว)
  ⚠ **กฎใน adm.css ต้องขึ้นต้น `body.adm`** ไม่ใช่ `.adm` — `body.dark .ucard` (0,2,1) ชนะ `.adm .ucard` (0,2,0) แล้วการ์ดกลับเป็นสีกรมท่า (พลาดมาแล้วรอบแรก)
  ⚠ `.mini-ok` ต้องเขียน `body.adm .mini-btn.mini-ok` — style.css มี `body.dark .mini-ok` ตัวอักษรเขียว
- ข้อความสถานะใน settings.js ใช้ `var(--ok/--bad/--warn/--muted)` ไม่ใช่ hex — `#dc2626` บนพื้นดำ contrast ไม่ถึง 4.5
- ⚠ **id ทุกตัวที่ settings.js ผูกต้องอยู่ครบ** — ย้ายที่ได้ เปลี่ยนชื่อไม่ได้ · `#view-users` ต้องคงไว้ (renderUsers ใช้เป็น selector)
- จัดการผู้ใช้: แถบนับตามยศ (มี Supervisor) · **ช่องค้นหา** `#userFind` (`filterUsers()`) — ค้นจาก `.uinfo` + ค่าในช่องชื่อ/อีเมล
  ⚠ ห้ามค้นจาก textContent ทั้งการ์ด — dropdown สิทธิ์มีคำว่า "Supervisor" ทุกใบ ค้นยศแล้วเจอทุกคน
- ยศ **Supervisor** ใน dropdown = `role:"leader"` + `supervisor:true` ฝั่ง server — หน้านี้แยกด้วย `rk(u)`;
  หน้าอื่นโชว์ป้าย "Supervisor" จาก `user.supervisor` / `user.sup` (app, oee, revision, shift, spare, setup) — สิทธิ์ทุกหน้ายังเช็ค `"leader"` เหมือนเดิม
- ตารางส่งเองมี 6 ชนิดเมลแล้ว (เพิ่ม "สรุปเดือน" ของ Supervisor) — `.msg-row` ใน adm.css เป็น 7 คอลัมน์ + `min-width` เลื่อนในกล่อง ไม่ใช่ทั้งหน้า

## แถบซ้ายจัดกลุ่ม + "อื่นๆ" เปลี่ยนเป็น "ตั้งค่าพื้นที่" (30 ก.ย. 2026)

หน้างาน: *"ในอื่นๆ เอาให้เห็นแค่ของ ZONE มัน · ทำไมเห็นตั้งค่าระบบ FIXTURE ในพื้นที่อื่น · ปรับให้ง่ายหน่อย · แถบซ้ายมันดูเยอะ มันจะงงไหม"*

- **แถบซ้าย** แบ่งหัวข้อ `.nav-sec`: *งานประจำวัน* (Dashboard · ปฏิทิน · รายการทั้งหมด · PM) → 📝/🔔 (โผล่เมื่อมีของค้าง) →
  *จัดการ (หัวหน้า)* `#navSecManage` (🛠️ เครื่อง & รายการเช็ค · 🗂️ ตั้งค่าพื้นที่ · 🔐 ตั้งค่าระบบ) → เส้นคั่น → 📱 เปิดบนมือถือ (QR) · 🏠 กลับหน้าหลัก
  หัวข้อ "จัดการ" ซ่อนทั้งหัวข้อถ้าไม่ใช่หัวหน้า (`applyRoleUI`) · ตัด "ฟังก์ชันอื่นๆ (เพิ่มในอนาคต)" ทิ้ง · `a.nav-item` ไม่ขีดเส้นใต้แล้ว
- **ตั้งค่าพื้นที่** = `#view-other` / `data-view="other"` ตัวเดิม (**ชื่อในโค้ดไม่เปลี่ยน** เปลี่ยนแค่ชื่อที่แสดง)
  - ไม่พับกล่องแล้ว — การ์ด `#othTiles` ด้านบน 1 ใบต่อ 1 กล่อง กดแล้วเห็นกล่องเดียว (`othRenderTiles()`, จำใน `localStorage.dcm_oth`)
  - การ์ดมาจาก `data-oth="ไอคอน|ชื่อ|คำอธิบาย"` บนกล่อง — เพิ่มกล่องใหม่ = ใส่ attribute นี้ ไม่ต้องแตะ JS
    กล่องที่ `.hidden` / `data-none` / `.bulk-panel` ตอนไม่ใช่ admin = ไม่มีการ์ด
  - **ทุกอย่างเป็นของพื้นที่ที่เปิดอยู่**: กล่อง FIXTURE โผล่เฉพาะพื้นที่ที่ `systems` มี `fixture` (BOSCH / KOITO) และลิงก์ไปของพื้นที่นั้น (`#fxLinkBtn`)
    · ฟอร์มใบเช็ค Daily (`#dfZone`) และสุ่มรหัส (`#passRndZone`) ล็อกเป็นพื้นที่นี้ (ซ่อนช่อง) — "ALL" ยังเลือกได้
    · เล่ม PM เฉพาะเล่มของพื้นที่นี้ (`/api/pmform` ส่ง `zones` ต่อเล่ม) ไม่มีเล่ม = ไม่มีการ์ด
    · แก้หลายรายการ ส่ง `zone` ไปด้วย — **server กรองให้** (เดิม "ทุกเครื่อง" = ทุกพื้นที่ทั้งโรงงาน)
  - ⚠ `.bulk-row{display:flex}` ชนะ `[hidden]` — มี `.bulk-row[hidden]{display:none}` ใน style.css แล้ว

## Approve รายเดือนในตาราง Daily + Approve ในหน้า PM (30 ก.ย. 2026)

หน้างาน: *"ตาราง PM ทำให้มี APPROVE ในหน้านั้นได้ไหม · ตารางของ Daily ยังไม่มีปุ่ม Approve รายเดือน"*

| ที่ | ปุ่ม | ทำงานผ่าน |
| --- | --- | --- |
| รายการทั้งหมด → ตารางเครื่องเดียว (เลือกเดือนแล้ว) | **✓ Approve ทั้งเดือน** บนหัวตาราง | `approveAll({machine})` → `/api/records/approve-all` (รับ `machine` แล้ว) — กล่องตรวจสอบเดิมทุกอย่าง รวมติ๊กใส่ "-" |
| PM Preventive → ตารางรวม | แถวล่าง **อนุมัติทั้งเดือน**: `Approve n` (n = ใบที่ทำแล้วรออนุมัติ) · `✓ n` = อนุมัติครบ · `−` = ยังไม่มีใบ (กดใส่ "-") | `approveAllPm({year,month,machine:"ALL"})` |
| PM Preventive → เครื่องเดียว | ปุ่ม Approve / REJECT บนการ์ดเดือน + **✓ Approve ทั้งปี** บนหัว | `approvePmRecord()` · `approveAllPm({year,month:0,machine})` |

- ⚠ ปุ่มพวกนี้ติดคลาส `mx-dash` / `pm-dash` (ให้ `role-noapprove` ซ่อน) — ตัวผูก "Approve −" รายช่องต้องกัน `.mx-appr-month` / `.pm-appr-month` / `.pm-appr-year` ออก
  และตัวผูก Approve ของตาราง PM ในหน้ารายการทั้งหมดกวาดทั้ง document ต้องกัน `.pm-card-btn` ออก (ไม่งั้นกด Approve บนการ์ดแล้วเปิดใบด้วย)
- `approveAllPm(opts)` ไม่ส่ง opts = อ่านขอบเขตจากหน้ารายการทั้งหมดเหมือนเดิม

## อัปเดตสด + แถบเวอร์ชันใหม่ ครบทุกหน้า — [livesync.js](livesync.js) (30 ก.ย. 2026)

Spare / OEE / Shift / Revision / ตั้งค่าระบบ เดิมไม่มี EventSource — ตอนนี้ `liveSync({page, onUpdate})` ใน `boot()` (โหลด appver.js + livesync.js ก่อนไฟล์ของหน้า)
· กำลังพิมพ์ในช่อง / มีหน้าต่างเปิดอยู่ = เลื่อนการวาดใหม่ไปก่อน (เช็คทุก 5 วิ) · หน้าตั้งค่าระบบได้แค่แถบเวอร์ชันใหม่ (ฟอร์มยาว ห้ามวาดทับ)

## คำแปลอังกฤษโหลดเฉพาะตอนใช้ EN (30 ก.ย. 2026)

`<script src="/i18n-dict.js">` ในทุกหน้าเปลี่ยนเป็นตัวโหลดสั้น ๆ ที่ `document.write` ตัว dict **เฉพาะตอนภาษาเป็น en** (300 KB ต่อหน้า ต่อคน)
⚠ ต้อง `document.write` (บล็อก) ไม่ใช่ async — `I18N.auto()` ต้องได้ `I18N_DICT` ก่อนแปล · ⚠ ใน inline script ต้องเขียน `<\/script>`
· กติกาเลือกภาษาต้องตรงกับ `pickLang()` ใน i18n.js (`?lang=` ก่อน แล้วค่อย `localStorage.dcm_lang`) · **หน้าใหม่ให้ก๊อปบรรทัดนี้จาก index.html**

## Station / Traceability เข้ากฎ "หน้าเดียวเต็มจอ" แล้ว (30 ก.ย. 2026)

`<style>` ท้าย `<head>` ของสองหน้า: body สูงเท่าจอ · เลื่อนได้เฉพาะ `.wrap` · มือถือแถบหัวตัดบรรทัด ไม่ล้นขวาอีก (เดิมล้น 96 / 67 px)
⚠ `window.scrollTo` ไม่มีผลแล้ว — `gotoPage()` ของ Traceability ใช้ `.wrap.scrollTo`

## โหลดข้อมูลล้มแล้วบอก — `loadFail(what, e)` ใน app.js (30 ก.ย. 2026)

13 จุดที่เดิมเป็น `catch{}` ว่าง (Dashboard / PM / checklist / zones / รูปคู่มือ …) ตอนนี้ขึ้นแถบแดงล่างจอ (`errBar` ของ appver.js) เรื่องละไม่เกิน 1 ครั้ง/นาที
`catch{}` ที่เหลือใน app.js เป็น localStorage/sessionStorage (โหมดส่วนตัวของเบราว์เซอร์) — เงียบถูกแล้ว

## มือถือเลือกหน้าด้วย dropdown (30 ก.ย. 2026)

หน้างาน: *"ที่นั่งดูในโทรศัพท์นี่หนัก ถ้ามันบีบขนาดนั้นทำ dropdown ให้เลือกหน้าจะดี"*

| หน้า | จอกว้าง | มือถือ |
| --- | --- | --- |
| Daily → ตั้งค่าพื้นที่ | การ์ด `#othTiles` | ≤560px: `<select id="othPick">` (การ์ดซ่อน) — `othRenderTiles()` เติมตัวเลือกชุดเดียวกัน |
| ตั้งค่าระบบ (หลังบ้าน) | เมนูซ้าย `#admNav a` | ≤760px: `<select id="admPick">` (ลิงก์ซ่อน) — `syncAdmPick()` อ่านป้ายจากลิงก์ (รวมเลขรออนุมัติ / • เตือน) |

- ⚠ `syncAdmPick` ถูกเรียกจาก MutationObserver ที่เฝ้า **เฉพาะลิงก์** — ห้ามเฝ้าทั้ง `#admNav` (select อยู่ในนั้น เขียน select แล้ว observer ยิงซ้ำไม่จบ)
- ⚠ ธีมดำของหลังบ้านตั้ง `appearance:none` ให้ select — `.adm-pick` วาดลูกศร ▾ เอง และต้องใช้ `background-color` ไม่ใช่ `background` (shorthand ลบรูปลูกศร)

## Supervisor รับรองรายเดือน — แยกจาก Approve รายวันของหัวหน้า (30 ก.ย. 2026)

หน้างานเลือก "แยก 2 ชั้น" · เดิมใบ Daily มีช่องอนุมัติช่องเดียว Supervisor กด Approve แล้ว**ชื่อหัวหน้าของวันนั้นหาย**
(เจอจริง: CUBE อนุมัติ 583 ใบใน ก.ย. แถว Leader ( Weekly ) ของวันพวกนั้นว่าง)

| ชั้น | เก็บที่ | ลงแถวในใบจริง | ใครกด |
| --- | --- | --- | --- |
| Approve รายวัน (เดิม) | `rec.approved_by` | Leader ( Weekly ) | หัวหน้า / Supervisor / ผู้ดูแล |
| รับรองรายเดือน (ใหม่) | server `store.supSign["<เครื่อง>\|YYYY-MM"] = {by, at}` | Supervisor ( Monthy ) ที่วันสุดท้ายที่มีใบ | Supervisor / ผู้ดูแลเท่านั้น (`canSupSign`) |

- หน้าเว็บ: `SUP_SIGNS` (โหลดคู่กับ `loadRecords()` · `loadSupSigns()`) · ทุกปุ่มผ่าน `supSignFlow()` → preview ก่อนเสมอ (บอกวันที่หัวหน้ายังไม่ Approve)
- ⚠ ปุ่มพวกนี้**ไม่ใช้คลาส mx-appr-btn / mx-dash / pm-dash** (ตัวผูก Approve รายใบ/รายวันจับคลาสพวกนั้นทั้งหน้า) — ซ่อนเองด้วย `canApproveUI()` / `canSupUI()` (รวม `zoneReadOnly()`)
- ของเดิมที่มี `approved_sup` ถูกย้ายเป็น `supSign` ครั้งเดียวตอนเปิด server (ใบยังอนุมัติอยู่ ชื่อเดิมยังอยู่ในแถว Leader)

### อนุมัติได้เฉพาะในตารางรายเครื่อง — แถบอนุมัติ (30 ก.ย. 2026 บ่าย)
หน้างาน: *"เอาปุ่มอนุมัติทั้งหมด / supervisor รับรองทั้งเดือนออก ให้เข้าไปที่แต่ละเครื่องค่อยขึ้นมา กดแล้ว approve ในเครื่องนั้นเครื่องเดียว"*
— ปุ่มสองตัวนั้นบนแถบเครื่องมือกวาดทั้งพื้นที่ทีเดียว และดันแถบเครื่องมือจนตกลงบรรทัดสอง
- ~~ไม่มี `#approveAllBtn`~~ → **14 ต.ค. 2026 `#approveAllBtn` (✓ Approve All) กลับมาแล้ว** — หน้างาน: *"ข้างในก็ approve เฉพาะเครื่องจักร
  ข้างนอกก่อนกดเข้าเครื่องจักรอยากให้มี Approve all ด้วย"* · โผล่เฉพาะตอน `#recMachine` = ทุกเครื่อง + `canApproveUI()` + ไม่ใช่ `zoneReadOnly()`
  (`syncApproveAllBtn()` เรียกจาก `renderRecords()`) · กด = `approveAll()` ตัวเดิม (Daily ต้องเลือกเดือน · PM → `approveAllPm()` เดือน/ทั้งปี)
  กล่องตรวจสอบ + ติ๊กใส่ "-" เหมือนเดิม · `body.role-noapprove #approveAllBtn` ใน admin.css ยังซ่อนให้อีกชั้น · มือถือ = คู่กับ Export แถวเดียว (`:has`)
  · `#supSignBtn` (Supervisor รับรองทั้งพื้นที่) **ยังไม่มี** — รับรองรายเครื่องเท่านั้น · หน้า PM ไม่มีแถว `.pm-appr-row` เหมือนเดิม
- เจาะเข้าเครื่องแล้ว ใต้ชื่อเครื่องมี **แถบอนุมัติ** (`apprStripDaily()` / `apprStripPm()` · CSS `.appr-strip`):
  ① หัวหน้า Approve รายวัน (เขียว · `.as-go-lead` → `approveAll({machine})`) ② Supervisor รับรองทั้งเดือน (ม่วง · `.as-go-sup` / `.as-undo-sup` → `supSignFlow`)
  วงกลมเลขเป็น ✓ สีเต็มเมื่อชั้นนั้นเสร็จ · ปุ่มหายเองเมื่อไม่มีอะไรค้าง · ไม่เลือกเดือน = ข้อความให้เลือกเดือนก่อน · PM มีชั้นเดียว (`.as-go-pm` เดือนที่เลือก/ทั้งปี)
- **`/api/records/approve-all` ไม่ประทับทับใบที่อนุมัติแล้ว** (แก้วันเดียวกัน) — เดิมประทับชื่อคนกดทุกใบของเดือน ชื่อหัวหน้ารายวันหาย
  และ Supervisor ที่กดปุ่ม ① จะกลับไปเป็นบั๊กที่แยก 2 ชั้นมาแก้ · `willApprove` = ใบที่ยังไม่อนุมัติเท่านั้น (PM approve-all ข้ามใบอนุมัติแล้วอยู่ก่อน)
- **ตัวนับ "ไม่ได้ทำ / ไม่ได้เช็ค" ห้ามนับช่วงที่ยังไม่จบ** (1 ต.ค. 2026 — หน้างาน: *"ทำไมสรุปผลรายเดือน AOI เป็นแบบนั้น เช็คทุกเดือนนะ"*):
  เช้า 1 ต.ค. AOI ทำ PM ครบ ม.ค.–ก.ย. แต่แถบขึ้นแดง "อนุมัติแล้ว 9/10 เดือน · ไม่ได้ทำ 1" เพราะนับ ต.ค. ที่เพิ่งเริ่มวันนั้น
  PM: เดือนปัจจุบันนับเฉพาะเมื่อมีใบแล้ว · Daily: วันนี้ที่ยังไม่มีใบไม่นับเป็น "ไม่ได้เช็ค" (หัวตาราง "เช็คแล้ว X/N วัน" ยังนับวันนี้ตามจริง)
- มือถือ: แถบเครื่องมือหน้านี้เป็น grid 3 แถว (Daily|PM ปี เดือน / ค้นหา เครื่อง / Export) — เดิมกินครึ่งจอ
- **`#recMachine` โหมด PM = รายชื่อเครื่อง PM** (`recMachineOpts()` / `syncRecMachineOpts()`) — เดิมเป็นรายชื่อ Daily เสมอ
  เครื่องเฉพาะ PM (FLIP, SISFROM59) ไม่มี option → กดการ์ดแล้ว `value="FLIP"` กลายเป็น `""` → ขึ้น "เครื่องนี้ไม่มีรายการ PM"
  (หน้างาน: "ทำไมเครื่อง Flip ไม่มีรายการ PM") · ⚠ ตั้ง `.value` ของ select ต้องมี option นั้นก่อนเสมอ ไม่งั้นได้ค่าว่างเงียบ ๆ
- ของเดิมที่มี `approved_sup` ถูกย้ายเป็น `supSign` ครั้งเดียวตอนเปิด server (ใบยังอนุมัติอยู่ ชื่อเดิมยังอยู่ในแถว Leader)

## "ข้อที่ให้ถ่ายรูปไม่มีกล้อง" = บัญชีอยู่นอกพื้นที่ — บอกที่หัวใบแล้ว (14 ต.ค. 2026)

หน้างาน: *"robot soldering ข้อที่ให้ถ่ายรูปไม่มีกล้อง เช็คอันอื่นๆด้วย"*
- ตรวจทุกเครื่องทุกพื้นที่ (381 เครื่อง · ข้อต้องแนบรูป 340 ข้อ) ในสิทธิ์ช่างที่ดูแลพื้นที่นั้น = **มีกล้องครบทุกข้อ** ไม่มีบั๊กในตัววาด
- ต้นเหตุ: `shotRO = zoneReadOnly() || guest` ซ่อนกล้องถูกแล้ว แต่ใบยังกรอกได้ ป้าย "📷 ต้องแนบรูป" ยังขึ้น และปุ่มบันทึกยังกดได้
  (ไปโดน 403 ตอนจบ) — ไม่มีอะไรบอกเหตุผล · ณ วันนี้มีสมาชิกแค่ 1 คนที่ติ๊กพื้นที่ ROBOT SOLDERING (นอกนั้นหัวหน้า "ทุกพื้นที่")
  และใบ Daily ของ ROBOT SOLDERING ยังไม่มีใครบันทึกผ่านเลยสักใบ
- ตอนนี้: `renderChecklist()` ใส่แถบ `.zone-warn.chk-ro-warn` ที่หัวใบ (ข้อความจาก `zoneWarnHtml()` ตัวเดียวกับแถบหน้าหลัก ·
  ผู้เยี่ยมชมได้ข้อความของตัวเอง) + `#modalSave.disabled` · ใบ PM: `canEdit` ดู `zoneReadOnly()` ด้วยแล้ว (เดิมดูแค่ยศ) + แถบเดียวกัน
- ⚠ ทางแก้จริงคือ **ผู้ดูแลติ๊กพื้นที่ให้ช่างที่ทำงานที่นั่น** (ตั้งค่าระบบ → ผู้ใช้) — หน้าเว็บแค่บอกให้รู้ ไม่ได้เปิดสิทธิ์ให้

## วงกลม "ถามข้อมูล V7" มุมขวาล่าง — [askbot.js](askbot.js) (23 ต.ค. 2026) — อ่าน [docs/ask-v7.md](../docs/ask-v7.md)

หน้าที่ล็อกอินโหลด `<script src="/askbot.js" defer>` ก่อน `</body>` (index · spare · linestop · setup · shift · revision · oeeboard) — ไฟล์วาดเอง ใส่ CSS เอง ไม่แตะ style.css
- ⚠ วงกลมหลบเองเมื่อมี `.modal` / `.nice-overlay` / `.sx-modal` / `.ob-modal` / lightbox เปิดอยู่ (ตัวแปร `BLOCK`) — **หน้าต่างแบบใหม่ที่ใช้คลาสอื่น ต้องเติมใน `BLOCK`** ไม่งั้นวงกลมบังปุ่มบันทึกมุมขวาล่างบนมือถือ
- หน้าใหม่ที่มี login อยากได้วงกลม = ใส่ script tag บรรทัดเดียว · หน้าไม่มี token (ยังไม่ล็อกอิน) วงกลมไม่โผล่
- **มือถือไม่มีวงกลมแล้ว (27 พ.ย. 2026 หน้างาน: "javis ไม่เอาในโทรศัพท์เพราะมันบัง")** — askbot.js ออกตั้งแต่ต้นไฟล์ถ้า `(max-width:760px)` หรือจอสัมผัสเตี้ย ≤500px (มือถือแนวนอน) · แท็บเล็ต/คอมยังมี
- askbot อ่าน `currentZone` ของ app.js ตรง ๆ (let ระดับบนสุดใช้ข้ามไฟล์ได้) — **ห้ามเปลี่ยนชื่อตัวแปรนี้** ไม่งั้นคำตอบไม่แยกตามพื้นที่

## มือถือ: ตารางรายเดือน/รายวันเลื่อนไป "ตอนนี้" เอง + ใบกรอกเต็มจอ (23 ต.ค. 2026)

หน้างาน: *"เช็คของ ZONE อื่นๆ ในโทรศัพท์แย่มาก"* (ใบ PM ที่สแกน QR · เช็ค FIXTURE · ALL MACHINE)

- ตาราง PM รวม / PM เครื่องเดียว / Daily เครื่องเดียว / Fixture ทั้งปี: เปิดหน้าใหม่ = เลื่อนไปคอลัมน์เดือนนี้/วันนี้ (`scrollColIntoView` · `mxScrollToNow` ใน app.js · ท้าย `openMatrix` ใน fixture.js)
  คลาส `mx-date-now` / `pm-mo-cur` = ขีดน้ำเงินใต้หัว · วาดซ้ำหน้าเดิมยังคืนตำแหน่งตาม `recScrollKey`
- การ์ดสรุป PM/Fixture ≤560px: 3 ใบต่อแถว ซ่อน `.pmsum-sub` · คอลัมน์ชื่อข้อ 150–180px ชื่อขึ้น 2 บรรทัด (กฎต้องเจาะจงกว่า nowrap ท้ายไฟล์)
- ⚠ **ใบ PM (`#pmModal`) ต้องถอด padding 20px ของ `.modal`** ไม่งั้นเต็มจอไม่จริง · ใบ Daily `.modal-wide.show-step2` ต้องมี `max-height:100dvh` (`.modal-card{max-height:94dvh}` ชนะอยู่)
- Fixture มือถือ: เปิดใบแล้วเลื่อนให้หัวตารางอยู่ใต้แถบหัวที่ค้าง (ไม่ใช่ขึ้นบนสุดแล้วตารางจมใต้การ์ดสรุป)

## มือถือ: ไล่ตรวจทุกหน้า ทุกหน้าต่าง (26 ต.ค. 2026)

หน้างาน: *"ผมให้แก้ใช้กับโทรศัพท์ได้ทำไมไม่แก้เช็คทุกจุดเลย"* (ส่งรูปใบ Fixture ปุ่ม normal/abnormal ล้นกัน + ลิ้นชักเมนูที่แถบล่างทับเมนู)
ไล่ด้วย Playwright บน sandbox: ทุกหน้า × ไทย/EN × จอ 360/412 × เปิดทุกหน้าต่าง (ใบ Daily/PM/Fixture ทุกพื้นที่ · อะไหล่ · Line Stop · Setup · Shift · Revision · ตั้งค่าระบบทุกหัวข้อ)
ตัวตรวจหา: ล้นจอ · ตัวหนังสือล้น/โดนตัด · dropdown ตัดคำ · ปุ่มที่โดนของลอยบัง (ตอนเลื่อนสุดด้วย) — สคริปต์อยู่ scratchpad ไม่อยู่ใน repo

| เจอ | แก้ที่ |
| --- | --- |
| (27 พ.ย. 2026) ลิ้นชักเมนูที่ปิดอยู่จอดขอบขวานอกจอ แต่ `box-shadow` ยังทอดเข้ามา = แถบมืดพาดขอบขวาทุกหน้าที่มีเมนูซ้าย | style.css เงาเฉพาะ `.sidebar.expanded .nav` |
| (27 พ.ย. 2026) ป้าย Pop up "รอช่าง/กำลังซ่อม" ทับชื่อหน้า + ปุ่มบ้าน/ออก | lsalert.js ≤560px ป้ายลงล่างกลางจอ · ซ่อนตอนหน้าต่างเปิด |
| ลิ้นชักเมนู: `.nav` เผื่อล่าง 120px ตายตัว แต่ `.sidebar-foot` (ปุ่มภาษา+ชื่อ+คำคม) สูง ~200px → "เปิดบนมือถือ (QR)" / "กลับหน้าหลัก" จมใต้แถบ | i18n.js `watchSideFoot()` วัดความสูงจริงลง `--side-foot-h` · style.css `padding-bottom:calc(var(--side-foot-h)+12px)` |
| วงกลมถามข้อมูล + ป้ายทักทายทับปุ่มออกจากระบบในลิ้นชัก / ทับหน้าต่างแก้โปรไฟล์ | askbot.js `BLOCK` + `.sidebar.expanded .nav` + `.profile-modal` |
| วงกลมทับของมุมขวาล่างชิ้นท้ายของรายการ (เลื่อนสุดก็ยังโดน) | askbot.js `body.ab-on` → ≤560px `.content` / `.ob-main` เผื่อล่าง 80px |
| ปฏิทินกว้าง 586px วันเสาร์หลุดจอ (`1fr` = minmax(auto) ยืดตามป้าย 📷 nowrap) + แถว ‹ › วันนี้ · เดือน · Daily\|PM ไม่ตัดบรรทัด | style.css ≤860px `repeat(7,minmax(0,1fr))` · ป้ายรูปลงใต้เลขวัน · `.cal-nav{flex-wrap:wrap}` |
| ใบ Fixture: เป็นการ์ดเล็ก 94vw (โดนกฎ `.modal-wide:not(.show-step2)` ของใบ Daily สเต็ป 1) + ปุ่ม O/X/- "abnormal" ล้น + ชื่อข้อย่อยโดนป้าย 2 อันบีบคำละบรรทัด | fixture.css `#fxModal` เต็มจอ · ≤560px สัญลักษณ์บน-ชื่อล่าง · style.css `.pm-item2-name{flex:1 1 160px}` + head wrap |
| รายการทั้งหมด: dropdown เดือนเห็นแค่ "whole yea" · Daily\|PM ล้นกรอบ | style.css `#view-records .filters` 12 ช่อง (สวิตช์ 4 · ปี 3 · เดือน 5) |
| หน้าต่าง PM รายวัน (ปฏิทินโหมด PM): ปุ่ม "บันทึก →" หลุดขอบ กล่องเลื่อนแนวนอน | style.css ≤560px `.pm-day-item` เป็น grid 2 แถว |
| OEE Dashboard EN 360: ช่องวันที่ "ถึง" + ▶ หลุดขอบ (แถบชิปเลื่อนได้แต่ถ่างแถว) | oeeboard.css `.ob-range/.ob-chips{min-width:0}` |
| แก้โปรไฟล์: 3 ปุ่มแถวเดียวล้นการ์ด | admin.css ≤420px "เปลี่ยนรหัสผ่าน" ขึ้นแถวบน |
| หน้าแรก: การ์ดฝ่ายตัดเหลือ "ฝ่ายผลิต..." | home.html `.card.dept p` 2 บรรทัด |
| EN: ปุ่ม "ปิด" ขึ้น "off" ทุกที่ | i18n-dict.js `"ปิด": "Close"` |

- ⚠ **ไล่หน้า Production ต้องล็อกอินเป็นบัญชี Production จริง** — รอบแรกหน้า Production ถูกเปิดด้วยบัญชีแอดมิน เพราะตอนนั้นยังไม่มีบัญชี Production สักบัญชี
  (สคริปต์หาไม่เจอแล้วเงียบ) หน้างานจับได้ (*"production ไม่ได้เข้าสู่ระบบในหน้า Production หรอ"*) · ไล่ซ้ำแล้วด้วย SENIOR / MEMBER / รออนุมัติ ที่สมัครบน sandbox
  (หน้าแรก Production · /setup รวมเมนู "คน Production" · Line Stop) — เจอว่า Line Stop ไม่รู้จักบัญชีเลย แก้แล้ว (หัวข้อ Line Stop ข้างบน)
- ⚠ **ห้ามเขียนคอมเมนต์ไทยในสตริง CSS ของ askbot.js** — i18n_check นับเป็นข้อความบนจอ (missing runs กระโดด 2 → 11)
- ที่ตรวจแล้ว **ไม่ใช่บั๊ก**: แถบรูปคู่มือในตั้งค่าพื้นที่ (เลื่อนแนวนอนตั้งใจ) · แถบหัวใบ Daily `.chk-sticky` (ขอบชนขอบตั้งใจ) · หัวตาราง/คอลัมน์ sticky บังแถวตอนเลื่อน ·
  ตัวเลือกยาวใน dropdown Export Line Stop (เปิดแล้วเห็นเต็ม) · ป้ายเลขบนปุ่มกะ Line Stop (absolute)

## ปุ่ม เข้า/ออกจากระบบ มุมขวาบน ทุกหน้า — `userbar.js` (16 พ.ย. 2026)

หน้างาน: *"ทำให้มี login logout ทางขวามือตั้งแต่หน้าแรก และแสดงทุกหน้า เพราะตอนนี้ logout ต้องเข้าไปข้างในสุด"*

- ไฟล์เดียว [userbar.js](userbar.js) ใส่ท้ายทุกหน้าด้วย `<script src="/userbar.js" defer>` (ยกเว้น mailpreview) — ไม่ได้แก้ JS ของหน้าไหน · **หน้าใหม่ต้องใส่บรรทัดนี้ด้วย**
- token เดียวกับทุกหน้า (`sessionStorage.dcm_token`) · ชื่อจาก `GET /api/auth/me` · เช็ค token ทุก 2 วิ (หน้าล็อกอิน/ออกเองด้วยปุ่มเดิมก็ตามมา)
- ออก = กด 2 ครั้ง (ครั้งแรกเป็น "กดอีกครั้งเพื่อออก" 3 วิ) แล้วรีโหลดหน้าเดิม · ล้าง `dcm_token` + `dcm_admpw`
- ยังไม่ล็อกอิน: หน้าที่มี `#loginScreen` เปิดอยู่ = ซ่อนปุ่ม · หน้ามี `#loginOpen` (/setup /linestop) = กดแล้วเปิดของหน้านั้น · หน้าอื่น = กล่องล็อกอินเล็กของ userbar แล้วรีโหลด
- ที่วาง: หน้าเมนูซ้าย คอม = ลอยมุมขวาบน + `.content` padding-top 46px (Line Stop: `.ls-bar` ดึงขึ้นขอบ + เว้นขวา 250px) · มือถือ = ในแถบหัวข้าง ☰ (ซ่อนชื่อ) · หน้าอื่น = ข้างปุ่มภาษาในแถบหัว (ปุ่มภาษาลอย = วางทางซ้ายของมัน) · `/qr-print` = ท้าย `.bar`
- ⚠ z-index 40 ต่ำกว่า `.modal` (50) — ปุ่ม ✕ ของโมดัลมือถืออยู่มุมขวาบน ห้ามทับ
- **สลับกับปุ่มภาษา (16 พ.ย. 2026 หน้างาน: "ปุ่ม LOGIN เอามาตำแหน่งของเปลี่ยนภาษาสลับตำแหน่งกัน")** — ปุ่มนี้อยู่ขวาสุด ปุ่มภาษาอยู่ทางซ้าย:
  แถวหัวปกติ = `sw.after(bar)` · ปุ่มภาษาลอย (หน้าแรก/ด่านหน้าตั้งค่า) = ปุ่มนี้ใช้ top/right จาก CSS ของปุ่มภาษา แล้วเลื่อนปุ่มภาษาด้วย `style.right` (`releaseAnchor()` คืนค่า)
- **ห้ามโผล่ก่อนรู้ที่วาง** (หน้างาน: "เวลาเปลี่ยนหน้า LOGIN มันจะขึ้นไปข้างบนแล้วกลับมาตำแหน่งเดิม") — เดิมวางมุมบนก่อนแล้ว 2 วิค่อยย้าย ·
  ตอนนี้ `placed` = ยังไม่เจอที่ = ซ่อน · 3 วิแรกหาที่ทุกเฟรม · หน้าแรกปุ่มภาษามีอนิเมชันเลื่อนลง ห้ามใช้ `getBoundingClientRect` ของมันตอนเปิดหน้า
  · ที่ว่างของหน้าเมนูซ้าย (`.app .content` padding-top 46 / `.ls-bar`) อยู่ใน **style.css** ไม่ใช่ userbar.js — ใส่ทีหลัง = เนื้อหาเด้ง
  · ชื่อคนล็อกอินจำใน `sessionStorage.dcm_ubar` (คู่กับ token) วาดได้ทันที · มี token แต่ยังไม่รู้ชื่อ = ซ่อนจนรู้ (ไม่แวบ "เข้าสู่ระบบ")
- **แถวหัวแคบ (มือถือ)**: ล้นจอ = `ub-compact` (ซ่อนชื่อ) → ยังล้น = `ub-icon` (เหลือ ⏏/🔑 · ยืนยันออกใช้คำว่า "ยืนยัน") · IoT / OEE Dashboard แถวปุ่มไม่ตัดบรรทัด
  · ตรวจแล้ว 10 หน้า × คอม/มือถือ × ล็อกอิน/ไม่ล็อกอิน ไม่มีหน้าไหนล้นจอแนวนอน · จับตำแหน่งทุก 50 ms ไม่มีการกระโดด
- **โผล่ครั้งแรกค่อย ๆ จางเข้า + เลื่อนลง** (`ubIn` = `dropIn` ของหน้าแรก 0.8 วิ · หน้างาน: "ทำไมทีนี้มันไม่ค่อย ๆ โผล่ขึ้นมาเหมือนอันอื่น") — เล่นครั้งเดียวต่อหน้า · ปิดเมื่อ prefers-reduced-motion
- หน้าตั้งค่ามือถือ: ชื่อ "ตั้งค่าระบบ" `white-space:nowrap` (adm.css) — เดิมตกเป็น 3 บรรทัด · ล้นแล้วปุ่มนี้ย่อเป็นไอคอนเอง
- ⚠ หน้าไหนเปลี่ยนแถบหัว เช็คด้วยว่าปุ่มไม่ทับของเดิม (ตรวจ 16 หน้า คอม 1366 + มือถือ 390 แล้ว ไม่มีจุดทับ)
- **← ย้อนกลับ (27 พ.ย. 2026 หน้างาน: "เวลากดเชื่อมไปหน้าไหน ให้มีกดกลับด้วยสิ")** ปุ่ม `.ub-back` หน้า 🏠 ทุกหน้าที่โหลด userbar.js — โผล่เฉพาะตอน `document.referrer` เป็นเว็บเดียวกันคนละหน้า · กด = `history.back()` (ตัวกรอง/ตำแหน่งเลื่อนของหน้าเดิมยังอยู่) · เปิดตรง/สแกน QR = ไม่มีปุ่ม
- **ปุ่มบ้าน 🏠 ในแถบนี้ แทนปุ่มซ้ายล่าง (17 พ.ย. 2026 หน้างาน: "ไหนๆก็มี LOGout ขวาบนแล้วเอา LOGOUT ซ้ายล่างออกกับ Back to home แล้วเอาเป็น ICON รูปบ้านมาไว้ขวาบนแทน")**
  · 7 หน้าที่มีเมนูซ้าย (Daily · Spare · OEE · Shift · Revision · Setup · Line Stop): `#logoutBtn` ใน `.sidebar-foot` กับลิงก์ "กลับหน้าหลัก" ในเมนู **ซ่อนด้วย style.css (ไม่ลบจาก HTML)** — JS ของหน้ายังผูก onclick / เปลี่ยน href อยู่
  · ⚠ ลิงก์บ้านในเมนูถูก JS เปลี่ยนเป็น `/?zone=…` (spare.js · setup.js · linestop.js) — ตัวเลือกจึงต้องมีทั้ง `[href="/"]` และ `[href^="/?"]` (+ `#homeLink`) ทั้งใน style.css และ `homeLink()` ของ userbar.js
  · ปุ่ม 🏠 อ่าน `href` ของลิงก์ที่ซ่อนตอนกด = กลับหน้าแรกของพื้นที่เดิม · หน้าไม่มีเมนูซ้ายไม่มีปุ่มนี้ (มีบ้านของตัวเองอยู่แล้ว: IoT · OEE Dashboard · Monitor · ตั้งค่า · Fixture ←)
  · ปุ่ม 🔑 เข้าสู่ระบบ ซ้ายล่างของ /setup /linestop **ซ่อนแล้ว 17 พ.ย. 2026** (`.app .sidebar-foot #loginOpen` ใน style.css — ห้ามลบจาก HTML: ปุ่มขวาบน `login()` ใน userbar.js สั่ง `.click()` ตัวนี้) · `.back-home` ในหน้า login ยังอยู่ (ตอนนั้นแถบขวาบนซ่อน)
  · Line Stop คอม: `.ls-bar` เว้นขวา 290px (เดิม 250) ให้ปุ่มที่กว้างขึ้น
