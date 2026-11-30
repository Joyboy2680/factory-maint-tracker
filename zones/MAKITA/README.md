# MAKITA — พื้นที่ที่ใช้ใบชุดเดียวกับ ALL MACHINE / FCT

เพิ่ม 16 ก.ย. 2026 · 6 เครื่อง · 1 กลุ่มไลน์ · หน้าแรกอยู่ **ต่อจาก KOITO**

> **โฟลเดอร์นี้ไม่มีไฟล์ข้อมูลของตัวเอง และไม่ควรมี** — ใบเช็ค/ฟอร์ม/รูปคู่มือ ใช้ของ FCT ร่วมกัน
> ท่าเดียวกับ [../KOITO/README.md](../KOITO/README.md) เป๊ะ อ่านอันนั้นประกอบด้วย

## ไฟล์เดียวกัน เชื่อมกันยังไง

หน้างานวางใบไว้ที่ `Check sheet/MAKITA/` แล้วบอกว่า *"การเช็คบางใบ ซึ่งมันอาจจะเป็นไฟล์เดียวกับ
ALL MACHINE คล้ายๆ KOITO"* — **ตรวจแล้วเป็นไฟล์เดียวกันจริงทั้ง 12 ไฟล์**

- 10 ไฟล์ md5 ตรงกันเป๊ะ
- อีก 2 ไฟล์ (`04. Check sheet auto screw.xls` · `05. Downtime function Makita.xls`) md5 ต่าง
  แต่ **ขนาดไฟล์เท่ากันทุกไบต์** และเปิดเทียบทุกช่องในทุกชีตแล้ว **ต่างกัน 0 จุด**
  (auto screw 4 ชีต · Downtime 3 ชีต) = ต่างแค่ metadata ที่ Excel เขียนทับตอนเปิด/ปิด ไม่ใช่ข้อมูล

ตัวจริงคือ:

```
Check sheet/ALL_MACHINE/FCT/07. Check sheet PJ. Makita/
```

`Check sheet/MAKITA/` จึงถูกทำเป็น **junction ชี้ไปที่โฟลเดอร์นั้น** ไม่ใช่สำเนาอีกชุด
วางใบรุ่นใหม่ทับที่พาธไหนก็ได้ อีกพาธเห็นตามทันที
(สำเนาเดิมที่หน้างานวางไว้ ยังเก็บไว้ที่ `Check sheet/MAKITA.bak_predup/` ลบได้เมื่อมั่นใจแล้ว)

## เครื่องมาจากไหน — ไม่มี makita.json

`ZONE_SPLIT` ใน [../ALLMACHINE/index.js](../ALLMACHINE/index.js) ย้ายกลุ่มไลน์ **"Makita"**
ออกจาก FCT มาที่นี่ — เครื่องใน `fct.json` ที่ `srcFile` ขึ้นต้นด้วยโฟลเดอร์ข้างบน
**ไม่ได้ extract ใหม่ ไม่ได้ก๊อป `fct.json`**

⚠ **เครื่องอยู่ได้พื้นที่เดียว** — นี่คือการ **ย้าย** ออกจาก FCT (FCT เหลือ 263 เครื่อง)
⚠ **รหัสเครื่องยังเป็น `FCTxxxx` ตัวเดิม** เปลี่ยนไม่ได้ เพราะ record เดิม · โทเคน QR ·
`templates_xls/am_fct/` · `guides.json` อ้างรหัสนี้อยู่ทั้งหมด

| รหัสเครื่อง | ชื่อที่แสดง | มาจากช่องไหนในใบ | ใบต้นทาง |
| --- | --- | --- | --- |
| `FCT2048` | FCT1-620S13-5 no.1 (FJ-HD-2048) | Machine Name + Register No. | 01. Check sheet FCT -1 , FCT -2 |
| `FCT2049` | FCT2-620S13-5 no.1 (FJ-HD-2049) | Machine Name + Register No. | 01. Check sheet FCT -1 , FCT -2 |
| `FCT1752` | Automatic soldering (FA-ZZ-1752) | Machine Name + Register No. | 02. Check sheet auto soldering |
| `FCTAUTOSOLDERIN` | Auto soldering robot no.1 | Machine Name (ใบนี้ไม่มีเลขทะเบียน) | 02. Check sheet auto soldering |
| `FCT2050` | Write Rom 16G445 FW no.1 (FJ-HD-2050) | Machine Name + Register No. | 03. Check sheet FCT write rom |
| `FCT1754` | Automatic screw (FA-ZZ-1754) | Machine Name + Register No. | 04. Check sheet auto screw |

## ชื่อเครื่องมาจากใบ ไม่ได้พิมพ์เอง

ใส่โฟลเดอร์นี้ลงใน `NAME_FROM_HEAD` ของ [../ALLMACHINE/extract_fct.js](../ALLMACHINE/extract_fct.js)
ด้วย ด้วยเหตุผลเดียวกับ KOITO — ของเดิมชื่อ `Makita 1752` / `Makita 2048` ซึ่งไม่ได้บอกว่า
เป็นหัวแร้ง เครื่องขันสกรู หรือเครื่องเขียนรอม · ตอนนี้อ่านจาก **Machine Name** ในหัวใบ
แล้วต่อท้ายด้วย **Register No.** ในวงเล็บ

**เปลี่ยนแค่ 5 ชื่อ** (ตัวที่ 6 หัวใบเขียนชื่อไว้ถูกอยู่แล้ว) — เทียบ `fct.json` ก่อน/หลัง
รหัสเครื่อง · checklists · tpls · กลุ่มไลน์ เหมือนเดิมทุกตัว

## ของที่ยังไม่มี (เหมือน FCT ทุกอย่าง)

- **ใบ PM จริง** — ตอนนี้ใช้ `PM_BASE` 5 ข้อกลาง และยังไม่มี `PM_XLS_MAP` = export เล่ม PM ไม่ได้
- **รูปคู่มือ PM**
- **`MAIL_EXPORT_BY_ZONE`** — เมลยังไม่แนบไฟล์ของพื้นที่นี้ (เหมือน ICT/FCT/CUTTING/KOITO)
  Auto-Export ขึ้น Network ทำงานแล้ว: `<ปลายทาง>\MAKITA\<ปีพ.ศ.>\<เดือน>\Makita\<เครื่อง>\`
- ⚠ ใบ `05. Downtime function Makita.xls` กับใบ Setup requisition **ไม่ได้เป็นเครื่องในระบบ**
  (เป็นใบสรุป/ใบเบิก ไม่ใช่ใบเช็คเครื่องรายวัน) — ดู `skipped` ใน `fct.json`

## ป้าย QR

```
node make_qr_html.js MAKITA        # ป้ายปกติ     -> ALL_QR/machine/html/MAKITA.html
node make_qr_html.js MAKITA 20     # ป้าย 2x2 ซม. -> ALL_QR/machine/html/MAKITA 20x20mm.html
```

**รหัสเครื่องทั้ง 6 ตัวมีครบอยู่แล้ว** ไม่ได้ตั้งใหม่ทับของเดิม · ในป้ายเป็นโทเคนสุ่ม ไม่ใช่รหัสที่ช่างพิมพ์
แต่ **ลิงก์คือกุญแจ** อย่าเอาไฟล์ไปวางที่คนนอกเข้าถึงได้ (ดู [../../ALL_QR/README.md](../../ALL_QR/README.md))
