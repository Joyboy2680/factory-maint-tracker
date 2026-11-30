# ⚙️ Machine Maintenance Tracker (ระบบติดตามการซ่อมบำรุงเครื่องจักรในโรงงาน)

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/Joyboy2680/factory-maint-tracker?quickstart=1)
[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Joyboy2680/factory-maint-tracker)

เว็บแอปพลิเคชันสำหรับบันทึกและติดตามการซ่อมบำรุงเครื่องจักรในโรงงานอุตสาหกรรม (Daily Checklists, Monthly PM, Spare Part Inventory, Line Stop, Setup Requisition, Fixture Management, OEE & Realtime Line Monitor) อัปเดตข้อมูลแบบ Realtime ผ่าน Server-Sent Events (SSE)

---

## 🚀 1-Click Cloud Deployment (รันบนคลาวด์ได้ทันที)

### ตัวเลือกที่ 1: GitHub Codespaces (รันบน Cloud ฟรี 60 ชม./เดือน เปิดใช้งานได้จากเบราว์เซอร์ทันที)
1. คลิกปุ่ม **[Open in GitHub Codespaces](https://codespaces.new/Joyboy2680/factory-maint-tracker?quickstart=1)**
2. ระบบจะเปิดสภาพแวดล้อม Linux บนคลาวด์ ติดตั้ง Dependency และสตาร์ทเซิร์ฟเวอร์ให้อัตโนมัติ
3. หน้าเว็บจะเด้งเปิดขึ้นมาให้ใช้งานได้ทันที 100% ผ่าน URL บนคลาวด์ ไม่ต้องติดตั้งโปรแกรมใดๆ บนคอมพิวเตอร์ของคุณ

### ตัวเลือกที่ 2: Render.com (เว็บสาธารณะ 24 ชม. — ฟรีเริ่มต้น)
1. คลิกปุ่ม **[Deploy to Render](https://render.com/deploy?repo=https://github.com/Joyboy2680/factory-maint-tracker)**
2. กด **Apply** ระบบจะอ่าน [`render.yaml`](./render.yaml) และ Build Docker อัตโนมัติ (ประมาณ 1–2 นาที)
3. คุณจะได้ URL เว็บไซต์จริงแบบ `https://factory-maint-tracker-xxx.onrender.com` ใช้งานได้ตลอดเวลา

### ตัวเลือกที่ 3: Railway.app
1. เข้าไปที่ [Railway.com](https://railway.com/) -> **New Project** -> **Deploy from GitHub repo**
2. เลือก `Joyboy2680/factory-maint-tracker` (ระบบจะอ่าน [`railway.json`](./railway.json) และ [`Dockerfile`](./Dockerfile) อัตโนมัติ)

---

## 💻 วิธีรันบนคอมพิวเตอร์ของคุณ (Local Machine / LAN)

### บน Windows:
1. ติดตั้ง **Node.js 20 หรือ 22 LTS** จาก [nodejs.org](https://nodejs.org)
2. ดับเบิลคลิกไฟล์ **`start.bat`** (สคริปต์จะตรวจสอบ Node.js, ติดตั้ง Library อัตโนมัติ และเปิดเบราว์เซอร์ที่ `http://localhost:3000`)
3. หรือใช้คำสั่ง `start_forever.bat` สำหรับการรันแบบ auto-restart บนเครื่อง Server โรงงาน

### บน Linux / macOS:
```bash
npm install --omit=dev
./start.sh
# หรือใช้คำสั่ง: npm start
```

### ผ่าน Docker Container:
```bash
docker compose up -d --build
```

---

## 🔑 ข้อมูลบัญชีเริ่มต้น (Default Credentials)

- **สิทธิ์ผู้ดูแลระบบ (Admin)**:
  - Username: `NONNYA`
  - Password: `1234`
- **รหัสผ่านปลดล็อกการตั้งค่าระบบ (Admin Password)**:
  - `admin1234`
- **โหมดผู้มาเยือน (Guest)**:
  - สามารถเปิดดูสถานะและรายการเครื่องจักรได้โดยไม่ต้องใส่รหัสผ่าน

---

## 🏗️ สถาปัตยกรรมระบบ (System Architecture)

- **Backend**: Node.js 22 + Express (JSON REST API + SSE Realtime Broadcast)
- **Database**: SQLite WAL Mode (`node:sqlite` DatabaseSync)
  - `db/data.db`: บันทึก Daily Check, ผู้ใช้งาน, กุญแจและ Token
  - `db/audit.db`: บันทึกประวัติการกระทำของผู้ใช้ (Audit Trail ย้อนหลัง)
  - `db/machine_logs.db`: สรุปข้อมูล Station Hourly / Gap / OEE
  - `db/iot.db`: ข้อมูลไฟ Tower Lamp และสถานะบอร์ด ESP32
- **Frontend**: Plain HTML / CSS / Vanilla JavaScript ใน [`public/`](./public/) (20 หน้าเว็บ ครบทุกโมดูล)
  - `/`: หน้าแรก (Home Hub)
  - `/automation`: ตรวจเช็คประจำวัน (Daily Checklist) & PM
  - `/hub`: หน้ารวมสถานะทุกพื้นที่โรงงาน
  - `/monitor`: ผังแสดงไลน์ผลิต Realtime
  - `/linestop`: บันทึกปัญหาหยุดไลน์ (Line Stop Loss)
  - `/setup`: ใบขอ Setup / Change Model
  - `/spare`: คลังอะไหล่สำรอง (Spare Part Management)
  - `/fixture`: จัดการ Fixture และรอบตรวจเช็ครายเดือน
  - `/oee-board`: แดชบอร์ดคำนวณ OEE
  - `/settings`: จัดการผู้ใช้ สิทธิ์ และการสำรองข้อมูล
- **Storage**: เก็บรูปถ่ายหน้างานและรูปอะไหล่ในโฟลเดอร์รูปภาพแยกตามประเภท

---

## 🏢 ข้อมูลโรงงานในระบบปัจจุบัน
- **13 พื้นที่**: `AUTOMATION`, `SIS`, `ICT`, `FCT`, `CUTTING`, `KOITO`, `NAL`, `MAKITA`, `ROBOT_SOLDERING`, `FIXTURE`, `BOSCH` ฯลฯ
- **392 เครื่องจักร** · **930 Fixture** · **242 อะไหล่** · **พนักงาน 88 คน**
