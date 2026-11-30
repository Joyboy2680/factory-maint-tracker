# NAL — แยกออกมาจาก KOITO (27 พ.ย. 2026)

หน้างาน: *"เพิ่ม ZONE ใหม่ต่อจาก ZONE KOITO คือ NAL แล้วเอา NAL ใน KOITO มาใส่"*

3 เครื่อง · 2 กลุ่มไลน์ · หน้าแรกอยู่ **ต่อจาก KOITO** · ระบบ Daily · PM · Spare · Line Stop (แบบ SIS เหมือน KOITO/MAKITA)

> **โฟลเดอร์นี้ไม่มีไฟล์ข้อมูลของตัวเอง และไม่ควรมี** — ใบเช็ค/ฟอร์ม/รูปคู่มือ ใช้ของ FCT ร่วมกัน (ท่าเดียวกับ [KOITO](../KOITO/README.md) / [MAKITA](../MAKITA/README.md))

| กลุ่มไลน์ | รหัสเครื่อง | ชื่อที่แสดง | ใบต้นทาง (ใน `05. Check sheet , Probe pin function KOITO , NAL/`) |
| --- | --- | --- | --- |
| Check probe pin NAL Aug | `FCTNALB` | NAL-A | `02. Check probe pin function NAL ( F-EN-004 ) Aug. 24.xlsx` |
| Check probe pin NAL Aug | `FCTNALC` | NAL-C | ใบเดียวกัน |
| FCT-NAL Sep 24 | `FCTNAL` | NAL-20 | `01. Check sheet FCT-KOITO , NAL ( F-EN-005 ) Sep. 24.xls` (ใบเดียวกับ KOITO-ROM-6 / KOITO-26) |

## แยกยังไง

- `ZONE_SPLIT.NAL` ใน [../ALLMACHINE/index.js](../ALLMACHINE/index.js) — โฟลเดอร์เดียวกับ KOITO จึงต้องดู **ชื่อเครื่อง** ด้วย (`name: /^NAL\b/i` = ชื่อชีตในใบ)
  ⚠ ต้องอยู่ **ก่อน** KOITO ใน `ZONE_SPLIT` (เช็คตามลำดับ — KOITO จับทั้งโฟลเดอร์)
- **NAL-20 อยู่กลุ่ม "FCT-KOITO , NAL Sep 24" ร่วมกับ KOITO** — พื้นที่กำหนดที่กลุ่ม กลุ่มเดียวอยู่สองพื้นที่ไม่ได้ →
  `regroupSplit()` แตกเป็นกลุ่ม **"FCT-NAL Sep 24"** ในหน่วยความจำ (ไม่แตะ fct.json · `regroup` ตัด "KOITO , " ออกจากชื่อกลุ่ม)
  · ชื่อกลุ่ม = ชื่อโฟลเดอร์ตอน Auto-Export → ใบ NAL-20 รอบหน้าลงโฟลเดอร์ NAL / FCT-NAL Sep 24
- ⚠ **รหัสเครื่องยังเป็น `FCTNAL` / `FCTNALB` / `FCTNALC`** — ใบเก่า · โทเคน QR · ฟอร์ม `templates_xls/am_fct/` · รูปคู่มือ ใช้ต่อได้ทั้งหมด
  ใบ Daily/PM ที่บันทึกตอนอยู่ KOITO ย้ายตามเครื่องเอง (record เก็บแค่รหัสเครื่อง)

## ของที่ย้ายตามให้ (ครั้งเดียวตอนเปิด server รอบแรกหลังอัปเดต — `ensureUserZones()` ใน server.js)

- **บัญชีที่เขียน KOITO ได้ → ได้ NAL ด้วย** (sandbox: 7 บัญชี) — ไม่งั้นช่าง KOITO บันทึกเครื่อง NAL ไม่ได้ทันที · แอดมินถอดทีหลังได้ ไม่โดนเติมกลับ · คนสมัครใหม่ทีหลังไม่โดน
- **ผู้รับเมลของ KOITO (`store.mail.zoneTo.KOITO`) → ก๊อปให้ NAL** ถ้า NAL ยังไม่มี
- ธงทำแล้ว = `store.mail._nal` (อยู่ใน kv `mail` เดิม ไม่ได้เพิ่ม field ระดับบน)

## ที่ไม่ได้ย้าย

- **Fixture** — โฟลเดอร์ `Check sheet/KOITO/Main. fixture nal/` มีไฟล์เดียว (`Week-3 sheet -2.xlsx`) ถอดได้ **0 ตัว** · fixture 104 ตัวของ KOITO มาจาก `Main. fixture koito` ทั้งหมด → NAL ไม่มีระบบ fixture
- **Line Stop ใบเก่า** ของเครื่อง NAL ที่แจ้งไว้ใต้ KOITO ยังอยู่ในไลน์ `KOITOZ` · ใบใหม่ไปไลน์ `NALZ` (`MORE_LINES` ใน line_stop.js)
- **อะไหล่ (Spare)** ของ KOITO ไม่ได้แยก — ไม่มีอะไรบอกว่าชิ้นไหนเป็นของ NAL · ให้หัวหน้าย้ายเองถ้าจำเป็น
- ±ค่าในใบ (`TOL_ZONES`) ไม่ใส่ NAL — เหมือน KOITO
