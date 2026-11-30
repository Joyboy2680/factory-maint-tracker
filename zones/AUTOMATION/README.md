# ZONE AUTOMATION

19 เครื่อง แบ่งเป็นไลน์ `AUTOMATION 1` (4 เครื่อง) และ `AUTOMATION 2` (15 เครื่อง)
+ `FLIP` ที่มีเฉพาะใน PM (`PM_ONLY_MACHINES`)

ไฟล์ของโซนนี้ยังอยู่ที่ root ของโปรเจกต์ (ยังไม่ย้ายมาที่นี่ — ดู `../README.md`):

| ของ | อยู่ที่ |
|---|---|
| ฟอร์ม Daily Check (.xlsx) | `templates/` |
| ฟอร์ม PM ตัวจริง (.xls) | `templates_low/`, `templates_xls/` |
| รูปคู่มือการตรวจ | `uploads/` |
| QR เครื่อง | `ALL_QR/machine/png/` + `ALL_QR/machine/html/` |
| Checklist | `CHECKLISTS` / `PM_CHECKLISTS` ใน `server.js` |
