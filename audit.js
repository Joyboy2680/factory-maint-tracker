/* ===== audit.js — ประวัติการใช้งาน "ใครทำอะไร" (15 ต.ค. 2026) =====
 * หน้างาน: "ทำให้มีหน้า LOG ด้วยว่าใครทำอะไร"
 *
 * เก็บที่ db/audit.db (ไฟล์แยก — ไม่ทำให้ data.db โต · สำรอง data.db ยังเหมือนเดิม) เก็บย้อนหลัง 365 วัน
 * วิธีจด: middleware ตัวเดียวดักทุก POST/PUT/DELETE ที่ /api/* แล้วจดตอนตอบเสร็จ (res "finish")
 *   -> route ใหม่ที่เพิ่มทีหลังถูกจดเองโดยไม่ต้องแก้อะไร (ขึ้นเป็น "อื่นๆ" จนกว่าจะเพิ่มชื่อใน RULES)
 *   ไม่แตะตรรกะของ route เดิมเลย — จดพังก็แค่ข้ามไป ไม่ทำให้การบันทึกของจริงพัง
 * ใบ Daily: ถ่ายสำเนาใบ "ก่อนแก้" ไว้ตอนรับคำขอ แล้วเทียบกับ "หลังแก้" -> "ข้อ 3: O → X"
 *
 * ⚠ ห้ามจดรหัสผ่าน / รหัสเครื่อง / กุญแจ QR / token — คีย์ที่ชื่อเข้าข่าย SECRET_KEY ถูกตัดทิ้ง
 *   และ route ที่ทั้งก้อนเป็นความลับ (noBody) ไม่จด body เลย · จากคำตอบของ server จดแค่ข้อความ error
 *   (คำตอบบางเส้นมีรหัสชั่วคราว/รหัสเครื่องอยู่ — อย่าเปลี่ยนให้จดทั้งก้อน)
 */
const fs = require("fs");
const path = require("path");

const KEEP_DAYS = 365;
const SECRET_KEY = /pass|pwd|^pw|secret|token|linkkey|leaderkey|apikey/i;
const SKIP_KEY = /^(_token|baseUpdatedAt|allowOverwrite|replacing|user_ip|images|imgs|photo|photos|signature)$/;

/* ชื่อหมวด + สิ่งที่ทำ ของแต่ละ route — [method, path, หมวด, ทำอะไร, ตัวเลือก]
 * ตัวเลือก: noBody = ไม่จด body (ทั้งก้อนเป็นความลับ) · skip = ไม่จดเลย (ตรวจ/วิเคราะห์ ไม่ได้เปลี่ยนข้อมูล)
 *           rec = ใบ Daily (สรุป/เทียบก่อน-หลัง) · login = ชื่อผู้ใช้มาจาก body */
const C = { auth: "เข้าระบบ", daily: "ใบ Daily", pm: "ใบ PM", user: "ผู้ใช้", mc: "เครื่อง/รายการเช็ค",
  ls: "Line Stop", setup: "Setup", spare: "อะไหล่", fx: "Fixture", shift: "Shift/Revision", oee: "OEE",
  sys: "ตั้งค่าระบบ", robot: "รถหุ่นยนต์", other: "อื่นๆ" };
const RULES = [
  ["POST", /^\/api\/auth\/login$/, C.auth, "เข้าสู่ระบบ", { login: true }],
  ["POST", /^\/api\/auth\/link-login$/, C.auth, "เข้าระบบผ่านลิงก์ในเมล", { noBody: true }],
  ["POST", /^\/api\/auth\/logout$/, C.auth, "ออกจากระบบ"],
  ["POST", /^\/api\/auth\/register$/, C.auth, "สมัครบัญชีใหม่", { login: true }],
  ["POST", /^\/api\/auth\/change-password$/, C.auth, "เปลี่ยนรหัสผ่านตัวเอง", { noBody: true }],
  ["POST", /^\/api\/auth\/profile$/, C.auth, "แก้โปรไฟล์ตัวเอง"],
  ["POST", /^\/api\/auth\/guest$/, C.auth, "เข้าแบบผู้เยี่ยมชม", { skip: true }],

  ["POST", /^\/api\/records$/, C.daily, "บันทึกใบ Daily", { rec: "new" }],
  ["PUT", /^\/api\/records\/(\d+)$/, C.daily, "แก้ใบ Daily", { rec: "edit" }],
  ["DELETE", /^\/api\/records\/(\d+)$/, C.daily, "ลบใบ Daily", { rec: "del" }],
  ["POST", /^\/api\/records\/(\d+)\/approve$/, C.daily, "Approve ใบ Daily", { rec: "appr" }],
  ["POST", /^\/api\/records\/approve-all$/, C.daily, "Approve All ใบ Daily"],
  ["POST", /^\/api\/records\/sup-sign$/, C.daily, "Supervisor รับรองรายเดือน"],
  ["POST", /^\/api\/records\/fill-dash$/, C.daily, 'ใส่ "-" วันที่ไม่ได้เช็ค'],
  ["POST", /^\/api\/records\/copy-day$/, C.daily, "คัดลอกใบข้ามวัน"],
  ["POST", /^\/api\/records\/bulk-edit$/, C.daily, "แก้หลายใบพร้อมกัน"],
  ["POST", /^\/api\/records\/note-seen$/, C.daily, "อ่านหมายเหตุ", { skip: true }],

  ["POST", /^\/api\/pm\/records$/, C.pm, "บันทึกใบ PM"],
  ["POST", /^\/api\/pm\/approve\/([^/]+)$/, C.pm, "Approve ใบ PM"],
  ["POST", /^\/api\/pm\/approve-all$/, C.pm, "Approve All ใบ PM"],
  ["POST", /^\/api\/pm\/bulk-edit$/, C.pm, "แก้ PM หลายใบ"],
  ["POST", /^\/api\/pm\/fill-dash$/, C.pm, 'ใส่ "-" ใบ PM'],
  ["POST", /^\/api\/pm\/issue-fixed$/, C.pm, "ปิดปัญหาที่พบใน PM"],
  ["POST", /^\/api\/pm\/remind-now$/, C.pm, "ส่งเมลเตือน PM ทันที"],
  ["POST", /^\/api\/pm\/form-check$/, C.pm, "ตรวจฟอร์ม PM", { skip: true }],

  ["POST", /^\/api\/users\/([^/]+)\/role$/, C.user, "เปลี่ยนยศ"],
  ["POST", /^\/api\/users\/([^/]+)\/zone$/, C.user, "ตั้งพื้นที่"],
  ["POST", /^\/api\/prod\/users\/([^/]+)$/, C.user, "ตั้งยศ / อนุมัติคน Production"],   // SENIOR / LEADER ของ Production (23 ต.ค. 2026)
  ["POST", /^\/api\/users\/([^/]+)\/email$/, C.user, "ตั้งอีเมล"],
  ["POST", /^\/api\/users\/([^/]+)\/name$/, C.user, "ตั้งชื่อที่แสดง"],
  ["POST", /^\/api\/users\/([^/]+)\/reset-password$/, C.user, "รีเซ็ตรหัสผ่าน", { noBody: true }],
  ["POST", /^\/api\/users\/([^/]+)\/reset-link$/, C.user, "ออกลิงก์ส่วนตัวใหม่", { noBody: true }],
  ["POST", /^\/api\/users\/clean-guests$/, C.user, "ล้างบัญชีผู้เยี่ยมชม"],
  ["DELETE", /^\/api\/users\/([^/]+)$/, C.user, "ลบบัญชี"],

  ["POST", /^\/api\/machines\/create$/, C.mc, "สร้างเครื่องใหม่"],
  ["POST", /^\/api\/machines\/([^/]+)\/name$/, C.mc, "เปลี่ยนชื่อเครื่อง"],
  ["POST", /^\/api\/machines\/([^/]+)\/pm-enable$/, C.mc, "เปิด/ปิด PM ของเครื่อง"],
  ["POST", /^\/api\/machines\/([^/]+)\/remove$/, C.mc, "ซ่อน/ลบเครื่อง"],
  ["POST", /^\/api\/machines\/order$/, C.mc, "เรียงลำดับเครื่อง"],
  ["POST", /^\/api\/checklist-edit\/([^/]+)\/([^/]+)\/reset$/, C.mc, "คืนรายการเช็คเป็นของเดิม"],
  ["POST", /^\/api\/checklist-edit\/([^/]+)\/([^/]+)$/, C.mc, "แก้รายการเช็ค"],
  ["POST", /^\/api\/probe-edit\/([^/]+)$/, C.mc, "แก้ใบ Probe PIN"],
  ["POST", /^\/api\/probe-form\/([^/]+)$/, C.mc, "เปลี่ยนไฟล์ฟอร์ม Probe PIN", { noBody: true }],
  ["POST", /^\/api\/guides\/([^/]+)$/, C.mc, "เพิ่มรูปคู่มือ Daily"],
  ["PUT", /^\/api\/guides\/([^/]+)\/([^/]+)$/, C.mc, "แก้รูปคู่มือ Daily"],
  ["DELETE", /^\/api\/guides\/([^/]+)\/([^/]+)$/, C.mc, "ลบรูปคู่มือ Daily"],
  ["POST", /^\/api\/pm\/guides\/([^/]+)$/, C.mc, "เพิ่มรูปคู่มือ PM"],
  ["PUT", /^\/api\/pm\/guides\/([^/]+)\/([^/]+)$/, C.mc, "แก้รูปคู่มือ PM"],
  ["DELETE", /^\/api\/pm\/guides\/([^/]+)\/([^/]+)$/, C.mc, "ลบรูปคู่มือ PM"],
  ["POST", /^\/api\/guides\/([^/]+)\/copy-to$/, C.mc, "ก๊อปรูปคู่มือ Daily ทั้งเครื่อง"],
  ["POST", /^\/api\/pm\/guides\/([^/]+)\/copy-to$/, C.mc, "ก๊อปรูปคู่มือ PM ทั้งเครื่อง"],
  ["POST", /^\/api\/passcodes$/, C.mc, "ตั้งรหัสเครื่อง", { noBody: true }],
  ["POST", /^\/api\/passcodes\/randomize$/, C.mc, "สุ่มรหัสเครื่องใหม่", { noBody: true }],
  ["POST", /^\/api\/passcodes\/reveal$/, C.mc, "เปิดดูรหัสเครื่อง", { noBody: true }],
  ["POST", /^\/api\/passcodes\/verify$/, C.mc, "ตรวจรหัสเครื่อง", { skip: true }],
  ["POST", /^\/api\/qr-links\/regen$/, C.mc, "ออก QR หน้าเครื่องใหม่", { noBody: true }],
  ["POST", /^\/api\/qr-images$/, C.mc, "สร้างรูปป้าย QR", { noBody: true }],
  ["POST", /^\/api\/(dailyform|pmform|xlsform)\/analyze$/, C.sys, "อ่านโครงฟอร์ม", { skip: true }],
  ["POST", /^\/api\/dailyform\/save$/, C.sys, "บันทึกฟอร์ม Excel ใบ Daily"],
  ["POST", /^\/api\/pmform\/save$/, C.sys, "บันทึกฟอร์ม Excel ใบ PM"],
  ["POST", /^\/api\/xlsform\/save$/, C.sys, "บันทึกฟอร์ม Excel"],

  ["POST", /^\/api\/linestop\/entry$/, C.ls, "บันทึกหยุดไลน์"],
  ["POST", /^\/api\/linestop\/entry\/([^/]+)\/delete$/, C.ls, "ลบบันทึกหยุดไลน์"],
  ["POST", /^\/api\/linestop\/entry\/([^/]+)\/accept$/, C.ls, "ช่างรับงานเครื่องหยุด"],
  ["POST", /^\/api\/linestop\/entry\/([^/]+)\/finish$/, C.ls, "ช่างซ่อมเครื่องหยุดเสร็จ"],
  ["POST", /^\/api\/linestop\/machine$/, C.ls, "เพิ่มเครื่องของไลน์ (Line Stop)"],
  ["POST", /^\/api\/probe-night$/, C.daily, "บันทึก Probe PIN กะดึก"],
  ["POST", /^\/api\/probe-night\/([^/]+)\/approve$/, C.daily, "Approve Probe PIN กะดึก"],
  ["POST", /^\/api\/probe-night\/([^/]+)\/delete$/, C.daily, "ลบใบ Probe PIN กะดึก"],
  ["POST", /^\/api\/linestop\/machine\/([^/]+)\/delete$/, C.ls, "ลบเครื่องของไลน์ (Line Stop)"],
  ["POST", /^\/api\/station\/reason$/, C.ls, "ใส่สาเหตุเครื่องหยุด"],

  ["POST", /^\/api\/setup\/device\/status$/, C.setup, "ปุ่มสถานะช่าง (บอร์ดหน้างาน)"],
  ["POST", /^\/api\/setup\/request$/, C.setup, "ขอ Setup / Change Model"],
  ["POST", /^\/api\/setup\/([^/]+)\/accept$/, C.setup, "รับงาน Setup"],
  ["POST", /^\/api\/setup\/([^/]+)\/approve$/, C.setup, "อนุมัติใบ Setup"],
  ["POST", /^\/api\/setup\/([^/]+)\/cancel$/, C.setup, "ยกเลิกใบ Setup"],
  ["POST", /^\/api\/setup\/([^/]+)\/confirm$/, C.setup, "ยืนยันใบ Setup"],
  ["POST", /^\/api\/setup\/([^/]+)\/end$/, C.setup, "ปิดงาน Setup"],
  ["POST", /^\/api\/setup\/([^/]+)\/save$/, C.setup, "แก้ใบ Setup"],
  ["POST", /^\/api\/setup\/([^/]+)\/scanok$/, C.setup, "ตรวจ QR เครื่องก่อนบันทึก Setup", { skip: true }],
  ["POST", /^\/api\/monitor\/working$/, C.daily, "กำลังทำใบ (หน้า Monitor)", { skip: true }],
  ["DELETE", /^\/api\/setup\/models\/([^/]+)$/, C.setup, "ลบรุ่นงาน Setup"],
  ["DELETE", /^\/api\/setup\/([^/]+)$/, C.setup, "ลบใบ Setup"],
  ["POST", /^\/api\/setup\/notify\/test$/, C.setup, "ทดสอบส่งแจ้งเตือน Setup"],
  ["POST", /^\/api\/setup\/notify$/, C.setup, "ตั้งค่าแจ้งเตือน Setup"],

  ["POST", /^\/api\/spare\/withdraw$/, C.spare, "เบิกอะไหล่"],
  ["POST", /^\/api\/spare\/restock$/, C.spare, "เติมอะไหล่เข้าคลัง"],
  // ตู้อะไหล่ล็อกไฟฟ้า (locker.js · 29 ต.ค. 2026) — บอร์ดถามเข้ามาทุก 1 วิ ไม่ใช่คนทำ ไม่จด
  ["POST", /^\/api\/locker\/open$/, C.spare, "เปิดตู้อะไหล่"],
  ["POST", /^\/api\/locker\/config$/, C.spare, "ตั้งค่าตู้อะไหล่ล็อก"],
  ["POST", /^\/api\/locker\/sync$/, C.spare, "บอร์ดตู้อะไหล่ถามคำสั่ง", { skip: true }],
  ["POST", /^\/api\/spare\/order$/, C.spare, "สั่งซื้ออะไหล่"],
  ["POST", /^\/api\/spare\/order-status$/, C.spare, "เปลี่ยนสถานะใบสั่งซื้อ"],
  ["POST", /^\/api\/spare\/repairs$/, C.spare, "ส่งซ่อม / Calibration"],
  ["POST", /^\/api\/spare\/repairs\/\d+\/back$/, C.spare, "รับคืนจากซ่อม / Calibration"],
  ["POST", /^\/api\/spare\/repairs\/\d+\/cancel$/, C.spare, "ยกเลิกใบส่งซ่อม"],
  ["POST", /^\/api\/spare\/parts\/move$/, C.spare, "ย้ายที่เก็บอะไหล่"],
  ["POST", /^\/api\/spare\/lines$/, C.spare, "เพิ่มแท็บไลน์อะไหล่"],
  ["POST", /^\/api\/spare\/lines\/rename$/, C.spare, "เปลี่ยนชื่อแท็บไลน์อะไหล่"],
  ["POST", /^\/api\/spare\/lines\/delete$/, C.spare, "ลบแท็บไลน์อะไหล่"],
  ["POST", /^\/api\/spare\/parts$/, C.spare, "เพิ่ม/แก้อะไหล่"],
  ["DELETE", /^\/api\/spare\/parts\/([^/]+)$/, C.spare, "ลบอะไหล่"],
  ["POST", /^\/api\/spare\/mail-config$/, C.spare, "ตั้งค่าเมลอะไหล่"],
  ["POST", /^\/api\/spare\/mail-test$/, C.spare, "ทดสอบส่งเมลอะไหล่"],
  ["POST", /^\/api\/spare\/qr-(path|save)$/, C.spare, "ตั้งค่า QR อะไหล่"],

  ["POST", /^\/api\/fixture\/records$/, C.fx, "บันทึกใบ Fixture"],
  ["DELETE", /^\/api\/fixture\/records\/([^/]+)$/, C.fx, "ลบใบ Fixture"],
  ["POST", /^\/api\/fixture\/records\/([^/]+)\/approve$/, C.fx, "Approve ใบ Fixture"],
  ["POST", /^\/api\/fixture\/approve-all$/, C.fx, "Approve All ใบ Fixture"],
  ["POST", /^\/api\/fixture\/fill-dash$/, C.fx, 'ใส่ "-" ใบ Fixture'],
  ["POST", /^\/api\/fixture\/create$/, C.fx, "เพิ่ม Fixture ใหม่"],
  ["POST", /^\/api\/fixture\/items\/([^/]+)\/save$/, C.fx, "แก้รายการเช็ค Fixture"],
  ["POST", /^\/api\/fixture\/items\/([^/]+)\/hide$/, C.fx, "ซ่อน/เลิกซ่อน Fixture"],
  ["POST", /^\/api\/fixture\/guides$/, C.fx, "เพิ่มรูปคู่มือ Fixture"],
  ["DELETE", /^\/api\/fixture\/guides\/([^/]+)$/, C.fx, "ลบรูปคู่มือ Fixture"],
  ["POST", /^\/api\/fixture\/settings$/, C.fx, "ตั้งค่า Fixture"],
  ["POST", /^\/api\/fixture\/form\/analyze$/, C.fx, "อ่านโครงฟอร์ม Fixture", { skip: true }],
  ["POST", /^\/api\/fixture\/form\/save$/, C.fx, "บันทึกฟอร์ม Fixture"],
  ["POST", /^\/api\/fixture\/passcode\/verify$/, C.fx, "ตรวจรหัส Fixture", { skip: true }],
  ["POST", /^\/api\/fixture\/passcode(\/randomize)?$/, C.fx, "ตั้งรหัส Fixture", { noBody: true }],
  ["POST", /^\/api\/fixture\/mail-now$/, C.fx, "ส่งเมล Fixture ทันที"],

  ["POST", /^\/api\/shift\/handover$/, C.shift, "บันทึกส่งกะ"],
  ["DELETE", /^\/api\/shift\/handover\/([^/]+)$/, C.shift, "ลบบันทึกส่งกะ"],
  ["POST", /^\/api\/shift\/issues$/, C.shift, "บันทึกปัญหาประชุมกะ"],
  ["DELETE", /^\/api\/shift\/issues\/([^/]+)$/, C.shift, "ลบปัญหาประชุมกะ"],
  ["POST", /^\/api\/shift\/owners$/, C.shift, "ตั้งผู้รับผิดชอบ"],
  ["POST", /^\/api\/rev\/logs$/, C.shift, "บันทึก Revision"],
  ["DELETE", /^\/api\/rev\/logs\/([^/]+)$/, C.shift, "ลบ Revision"],
  ["POST", /^\/api\/rev\/verify\/([^/]+)$/, C.shift, "ยืนยัน Revision"],

  ["POST", /^\/api\/oee\/sessions$/, C.oee, "บันทึกรอบ OEE"],
  ["DELETE", /^\/api\/oee\/sessions\/([^/]+)$/, C.oee, "ลบรอบ OEE"],
  ["POST", /^\/api\/oee\/reasons$/, C.oee, "แก้สาเหตุ OEE"],
  ["POST", /^\/api\/oee\/status\/([^/]+)$/, C.oee, "เปลี่ยนสถานะ OEE"],
  ["POST", /^\/api\/oee-board\/ct$/, C.oee, "แก้ Cycle Time ของ OEE"],
  // บอร์ด IoT ส่งสถานะไฟทาวเวอร์ทุก 30 วิ (iot.js) — ไม่ใช่คนทำ ไม่จด (ไม่งั้นประวัติท่วม)
  ["POST", /^\/api\/iot\/report$/, C.oee, "บอร์ด IoT ส่งสถานะเครื่อง", { skip: true }],
  // รถหุ่นยนต์ส่งของ (robot.js · 20 พ.ย. 2026) — รถถามเข้ามาทุก 0.5–1 วิ ไม่ใช่คนทำ ไม่จด
  ["POST", /^\/api\/robot\/dev\/sync$/, C.robot, "รถหุ่นยนต์ถามคำสั่ง", { skip: true }],
  ["POST", /^\/api\/robot\/call$/, C.robot, "เรียกรถหุ่นยนต์"],
  ["DELETE", /^\/api\/robot\/call\/([^/]+)$/, C.robot, "ยกเลิกคิวเรียกรถ"],
  ["POST", /^\/api\/robot\/goto$/, C.robot, "สั่งรถไปจุด"],
  ["POST", /^\/api\/robot\/release$/, C.robot, "ปล่อยรถ (ไปคิวถัดไป/กลับจุดเริ่มต้น)"],
  ["POST", /^\/api\/robot\/pause$/, C.robot, "หยุด/เดินรถต่อ"],
  ["POST", /^\/api\/robot\/cancel$/, C.robot, "ยกเลิกงานรถ"],
  // ปุ่มบังคับรถส่งซ้ำทุก 0.25 วิตอนกดค้าง — ไม่จด (ไม่งั้นประวัติท่วม)
  ["POST", /^\/api\/robot\/jog$/, C.robot, "บังคับรถด้วยมือ", { skip: true }],
  ["POST", /^\/api\/robot\/here$/, C.robot, "บอกตำแหน่งรถ"],
  ["POST", /^\/api\/robot\/move$/, C.robot, "ขยับรถตามระยะ"],
  ["POST", /^\/api\/robot\/move\/stop$/, C.robot, "หยุดขยับรถ", { skip: true }],
  ["POST", /^\/api\/robot\/follow$/, C.robot, "ทดสอบรถวิ่งตามเทป"],
  ["POST", /^\/api\/robot\/line$/, C.robot, "ตั้งค่ารถวิ่งตามเทป (ความเร็ว/แรงเลี้ยว/หัน 90°)"],
  ["POST", /^\/api\/robot\/follow\/stop$/, C.robot, "หยุดทดสอบรถวิ่งตามเทป", { skip: true }],
  ["POST", /^\/api\/robot\/cal$/, C.robot, "ปรับค่าเทียบระยะรถ"],
  ["POST", /^\/api\/robot\/trim$/, C.robot, "ปรับล้อรถให้วิ่งตรง"],
  ["POST", /^\/api\/robot\/bump$/, C.robot, "ตั้งระยะกันชนรถ"],
  ["POST", /^\/api\/robot\/batt$/, C.robot, "ตั้งค่าแบตรถ (กลับจุดเริ่มต้นเมื่อแบตต่ำ)"],
  ["POST", /^\/api\/robot\/progs$/, C.robot, "บันทึกโปรแกรมบล็อกรถ"],
  ["DELETE", /^\/api\/robot\/progs\/([^/]+)$/, C.robot, "ลบโปรแกรมบล็อกรถ"],
  ["POST", /^\/api\/robot\/prog\/run$/, C.robot, "รันโปรแกรมบล็อกรถ"],
  ["POST", /^\/api\/robot\/prog\/stop$/, C.robot, "หยุดโปรแกรมบล็อกรถ"],
  ["PUT", /^\/api\/robot\/map$/, C.robot, "แก้แผนที่รถหุ่นยนต์"],
  // ถามข้อมูล V7 (ask_v7.js) — การถามไม่ได้เปลี่ยนข้อมูล ไม่จด · แอดมินยืนยัน/ลบคำที่ระบบเรียน = จด
  ["POST", /^\/api\/ask$/, C.other, "ถามข้อมูล V7", { skip: true }],
  ["POST", /^\/api\/ask\/learn$/, C.sys, "แก้คำที่ระบบถาม-ตอบเรียนไว้"],

  ["POST", /^\/api\/admin-pw$/, C.sys, "เปลี่ยนรหัสแอดมิน", { noBody: true }],
  ["POST", /^\/api\/mail-settings$/, C.sys, "ตั้งค่าอีเมลแจ้งเตือน"],
  ["POST", /^\/api\/mail-test$/, C.sys, "ทดสอบส่งเมล"],
  ["POST", /^\/api\/mail-send-(now|link|sup)$/, C.sys, "ส่งเมลทันที"],
  ["POST", /^\/api\/weekly-alert\/send$/, C.sys, "ส่งเมลเตือนรายอาทิตย์ทันที"],
  ["POST", /^\/api\/net-export$/, C.sys, "ตั้งค่า Auto-Export"],
  ["POST", /^\/api\/net-export-now$/, C.sys, "สั่ง Export ทันที"],
  ["POST", /^\/api\/report\/save-now$/, C.sys, "เก็บรายงาน PDF ทันที"],
  ["POST", /^\/api\/backup\/now$/, C.sys, "สำรองข้อมูลทันที"],
];

let _db = null, _ins = null, _deps = {};

function open(dbFile) {
  const { DatabaseSync } = require("node:sqlite");
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, user TEXT DEFAULT '', name TEXT DEFAULT '', role TEXT DEFAULT '',
      ip TEXT DEFAULT '', method TEXT DEFAULT '', path TEXT DEFAULT '', cat TEXT DEFAULT '', action TEXT DEFAULT '',
      target TEXT DEFAULT '', zone TEXT DEFAULT '', ok INTEGER DEFAULT 1, status INTEGER DEFAULT 0, detail TEXT DEFAULT '');
    CREATE INDEX IF NOT EXISTS audit_ts ON audit(ts);
    CREATE INDEX IF NOT EXISTS audit_user ON audit(user, ts);`);
  _ins = db.prepare(`INSERT INTO audit (ts,user,name,role,ip,method,path,cat,action,target,zone,ok,status,detail)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  return db;
}
function prune() {
  try { _db.prepare("DELETE FROM audit WHERE ts < ?").run(Date.now() - KEEP_DAYS * 864e5); } catch (e) { console.log("[audit] prune:", e.message); }
}

/* deps: dbFile, reqUser(req), signName(u), isSupervisor(u), machineInfo(code) -> {name, zone} | null,
 *       recordById(id) -> ใบ Daily (อ่านอย่างเดียว) · userLabel(username) -> "เลข (ชื่อ)"
 *       userSnap(username) -> { ยศ, พื้นที่, อีเมล, ชื่อ } เป็นข้อความ ไว้เทียบก่อน/หลัง */
function start(deps) {
  _deps = deps;
  try { _db = open(deps.dbFile); prune(); setInterval(prune, 864e5).unref(); }
  catch (e) { _db = null; console.log("[audit] เปิด audit.db ไม่ได้ — ไม่จดประวัติรอบนี้:", e.message); }
}

const clip = (s, n) => { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
function ruleOf(method, p) {
  for (const r of RULES) { if (r[0] !== method) continue; const m = p.match(r[1]); if (m) return { r, m }; }
  return null;
}
// body -> "key: value · key: value" (ตัดความลับ · รูป/ก้อนใหญ่ย่อเป็นจำนวน)
function fmtVal(v) {
  if (v == null || v === "") return "";
  if (typeof v === "string") return /^data:/.test(v) ? "[รูป]" : clip(v.replace(/\s+/g, " "), 80);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.every((x) => x == null || typeof x !== "object")
    ? clip(v.slice(0, 12).map(fmtVal).join(", ") + (v.length > 12 ? ` …(+${v.length - 12})` : ""), 120) : `[${v.length} รายการ]`;
  return "{…}";
}
function fmtBody(b, depth = 0) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return "";
  const out = [];
  for (const k of Object.keys(b)) {
    if (SKIP_KEY.test(k)) continue;
    if (SECRET_KEY.test(k)) { if (b[k]) out.push(`${k}: ***`); continue; }
    const v = b[k];
    if (v && typeof v === "object" && !Array.isArray(v)) { if (depth < 1) { const s = fmtBody(v, depth + 1); if (s) out.push(`${k}{ ${s} }`); } continue; }
    const s = fmtVal(v);
    if (s !== "") out.push(`${k}: ${s}`);
  }
  return out.join(" · ");
}
// สำเนาใบ Daily แบบเบา (ไม่เอารูป) ไว้เทียบก่อน/หลัง
function snapRec(r) {
  if (!r) return null;
  return { machine: r.machine, date: r.date, operator: r.operator || "", note: r.note || "", approved_by: r.approved_by || "",
    items: (r.items || []).map((i) => ({ no: String(i.no), result: i.result || "", value: i.value || "",
      problem: i.problem || "", fix: i.fix || "", img: (i.images || []).length })) };
}
function recDiff(a, b) {
  if (!a || !b) return "";
  const d = [];
  if (a.machine !== b.machine) d.push(`เครื่อง: ${a.machine} → ${b.machine}`);
  if (a.date !== b.date) d.push(`วันที่: ${a.date} → ${b.date}`);
  if (a.operator !== b.operator) d.push(`ผู้ตรวจ: ${a.operator || "-"} → ${b.operator || "-"}`);
  const am = new Map(a.items.map((i) => [i.no, i]));
  for (const i of b.items) {
    const o = am.get(i.no) || { result: "", value: "", problem: "", fix: "", img: 0 };
    if (o.result !== i.result) d.push(`ข้อ ${i.no}: ${o.result || "ว่าง"} → ${i.result || "ว่าง"}`);
    if (o.value !== i.value) d.push(`ข้อ ${i.no} ค่า: ${clip(o.value, 20) || "ว่าง"} → ${clip(i.value, 20) || "ว่าง"}`);
    if (o.problem !== i.problem) d.push(`ข้อ ${i.no} ปัญหา: ${clip(i.problem, 40) || "ลบออก"}`);
    if (o.fix !== i.fix) d.push(`ข้อ ${i.no} การแก้: ${clip(i.fix, 40) || "ลบออก"}`);
    if (o.img !== i.img) d.push(`ข้อ ${i.no} รูป: ${o.img} → ${i.img}`);
  }
  if (a.note !== b.note) d.push(`หมายเหตุ: ${clip(b.note, 60) || "ลบออก"}`);
  if (a.approved_by && !b.approved_by) d.push("Approve ถูกล้าง (แก้ใบหลัง Approve)");
  return d.length > 15 ? d.slice(0, 15).join(" · ") + ` · …อีก ${d.length - 15} จุด` : d.join(" · ") || "ไม่มีอะไรเปลี่ยน";
}
function recSummary(items, operator) {
  const it = Array.isArray(items) ? items : [];
  const ng = it.filter((i) => i && i.result === "X").map((i) => i.no);
  return `${it.length} ข้อ` + (ng.length ? ` · NG ${ng.length} ข้อ (ข้อ ${ng.slice(0, 8).join(", ")})` : " · ไม่มี NG")
    + (operator ? ` · ผู้ตรวจ: ${clip(operator, 30)}` : "");
}
function mcLabel(code) {
  if (!code) return { t: "", z: "" };
  const m = _deps.machineInfo ? _deps.machineInfo(String(code)) : null;
  return { t: m && m.name && m.name !== code ? `${code} (${clip(m.name, 40)})` : String(code), z: (m && m.zone) || "" };
}

function middleware() {
  return (req, res, next) => {
    const method = req.method;
    if (!_db || (method !== "POST" && method !== "PUT" && method !== "DELETE" && method !== "PATCH") || !req.path.startsWith("/api/")) return next();
    const hit = ruleOf(method, req.path);
    const opt = (hit && hit.r[4]) || {};
    if (opt.skip) return next();
    let u0 = null, before = null;
    try { u0 = _deps.reqUser(req); } catch {}
    if (opt.rec && hit.m[1] && _deps.recordById) { try { before = snapRec(_deps.recordById(+hit.m[1])); } catch {} }
    // ตั้งยศ/พื้นที่/อีเมล/ชื่อ ของผู้ใช้ -> จำค่าเดิมไว้ บอก "ก่อน → หลัง"
    const uSnap = hit && /^\/api\/users\/[^/]+\/(role|zone|email|name)$/.test(req.path) && _deps.userSnap
      ? (() => { try { return _deps.userSnap(decodeURIComponent(hit.m[1])); } catch { return null; } })() : null;
    // จากคำตอบ จดแค่ error (และ id ของใบใหม่) — คำตอบบางเส้นมีรหัสชั่วคราว/รหัสเครื่อง
    let errMsg = "", newId = null;
    const prevJson = res.json.bind(res);
    res.json = (body) => {
      try { if (body && typeof body === "object") { if (typeof body.error === "string") errMsg = body.error; if (body.id != null) newId = body.id; } } catch {}
      return prevJson(body);
    };
    res.on("finish", () => {
      try {
        const b = (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) ? req.body : {};
        let u = u0; try { u = _deps.reqUser(req) || u0; } catch {}
        let user = u ? u.username : "", name = u ? _deps.signName(u) : "", role = u ? (_deps.isSupervisor(u) ? "supervisor" : u.role) : "";
        if (opt.login && !u) { user = clip(b.username || "", 40); name = ""; role = ""; }
        const ok = res.statusCode < 400;
        let target = "", zone = String(b.zone || req.query.zone || "").toUpperCase(), detail = "";
        const p = hit ? hit.m.slice(1).filter(Boolean).map((x) => decodeURIComponent(x)) : [];
        if (opt.rec) {
          const cur = (opt.rec === "edit" || opt.rec === "appr") && hit.m[1] ? snapRec(_deps.recordById(+hit.m[1])) : null;
          const ref = before || cur || { machine: b.machine, date: b.date };
          const mc = mcLabel(ref.machine);
          target = [mc.t, ref.date].filter(Boolean).join(" · ") + (newId != null ? ` · ใบ #${newId}` : hit.m[1] ? ` · ใบ #${hit.m[1]}` : "");
          zone = mc.z || zone;
          if (ok && opt.rec === "new") detail = recSummary(b.items, b.user_name);
          else if (ok && opt.rec === "edit") detail = recDiff(before, cur);
          else if (ok && opt.rec === "del" && before) detail = `ผู้ตรวจ: ${before.operator || "-"}`;
        } else {
          // guides/:machine/:id -> รหัสเครื่องอยู่ตัวแรก · machines/:code/x, checklist-edit/:type/:machine -> ตัวท้าย
          const mcode = b.machine || b.code || (/\/guides\//.test(req.path) ? p[0] : /machines|checklist-edit/.test(req.path) ? p[p.length - 1] : "");
          const mc = mcLabel(mcode);
          const who = /\/users\//.test(req.path) && p[0] ? (_deps.userLabel ? _deps.userLabel(p[0]) : p[0]) : "";
          target = [who, mc.t, b.date, b.year && b.month ? `${b.year}-${String(b.month).padStart(2, "0")}` : "", b.fixture]
            .filter(Boolean).join(" · ") || (p.length && !who ? p.join(" / ") : "");
          zone = mc.z || zone;
          if (uSnap && ok) {
            const now = _deps.userSnap(p[0]) || {};
            detail = Object.keys(uSnap).filter((k) => uSnap[k] !== now[k]).map((k) => `${k}: ${uSnap[k] || "-"} → ${now[k] || "-"}`).join(" · ") || "ไม่มีอะไรเปลี่ยน";
          } else if (!opt.noBody) detail = fmtBody(b);
        }
        if (!ok) detail = `ไม่สำเร็จ (${res.statusCode})${errMsg ? ": " + errMsg : ""}` + (detail ? " · " + detail : "");
        _ins.run(Date.now(), clip(user, 60), clip(name, 60), role, clip(String(req.ip || "").replace(/^::ffff:/, ""), 45),
          method, clip(req.path, 200), hit ? hit.r[2] : C.other, hit ? hit.r[3] : `${method} ${clip(req.path, 80)}`,
          clip(target, 200), clip(zone, 40), ok ? 1 : 0, res.statusCode, clip(detail, 1500));
      } catch (e) { console.log("[audit] จดไม่สำเร็จ:", e.message); }
    });
    next();
  };
}

/* ค้น — วันที่เป็น YYYY-MM-DD เวลาเครื่อง · before = id ตัวสุดท้ายของหน้าก่อน (เลื่อนดูต่อ) */
function query(f) {
  if (!_db) return { rows: [], more: false, off: true };
  const w = [], a = [];
  const day = (s, end) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "")); return m ? new Date(+m[1], +m[2] - 1, +m[3] + (end ? 1 : 0)).getTime() : null; };
  const t0 = day(f.from), t1 = day(f.to, true);
  if (t0 != null) { w.push("ts >= ?"); a.push(t0); }
  if (t1 != null) { w.push("ts < ?"); a.push(t1); }
  const wp = w.slice(), ap = a.slice();   // รายชื่อคนในช่องเลือก = ช่วงวันเดียวกัน แต่ไม่กรองคน
  if (f.cat) { w.push("cat = ?"); a.push(String(f.cat)); }
  if (f.zone) { w.push("zone = ?"); a.push(String(f.zone)); }
  if (f.fail === "1") w.push("ok = 0");
  if (f.q) { w.push("(action LIKE ? OR target LIKE ? OR detail LIKE ? OR name LIKE ? OR user LIKE ?)"); const q = `%${String(f.q).slice(0, 60)}%`; a.push(q, q, q, q, q); }
  if (f.user) { w.push("user = ?"); a.push(String(f.user)); }
  const lim = Math.min(Math.max(+f.limit || 300, 1), 20000);
  const where = w.length ? "WHERE " + w.join(" AND ") : "";
  const w2 = f.before ? (where ? where + " AND id < ?" : "WHERE id < ?") : where;
  const a2 = f.before ? [...a, +f.before] : a;
  const rows = _db.prepare(`SELECT id,ts,user,name,role,ip,method,path,cat,action,target,zone,ok,status,detail FROM audit ${w2} ORDER BY id DESC LIMIT ?`).all(...a2, lim + 1);
  const more = rows.length > lim; if (more) rows.pop();
  const people = _db.prepare(`SELECT user, MAX(name) name, COUNT(*) n FROM audit ${wp.length ? "WHERE " + wp.join(" AND ") : ""} GROUP BY user ORDER BY n DESC LIMIT 300`).all(...ap)
    .filter((r) => r.user);
  return { rows, more, people, cats: Object.values(C) };
}

module.exports = { start, middleware, query, CATS: C };
