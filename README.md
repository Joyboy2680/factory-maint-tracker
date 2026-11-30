# ⚙️ Machine Maintenance Tracker (ระบบต้นฉบับแท้ 100%)

[![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-Live%20Demo-22c55e?style=for-the-badge&logo=github)](https://joyboy2680.github.io/factory-maint-tracker/)
[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/Joyboy2680/factory-maint-tracker?quickstart=1)
[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Joyboy2680/factory-maint-tracker)

🌐 **เข้าใช้งานระบบต้นฉบับแท้ผ่านเว็บ GitHub Pages ได้ทันทีที่:** [**https://joyboy2680.github.io/factory-maint-tracker/**](https://joyboy2680.github.io/factory-maint-tracker/)

---

ระบบติดตามและบริหารงานซ่อมบำรุงเครื่องจักรในโรงงานอุตสาหกรรม **เวอร์ชันต้นฉบับแท้ 100% จาก Google Drive** 
ครบถ้วนทั้งตัวการ์ตูนมาสคอตแอนิเมชัน SVG เคลื่อนไหว (แขนกลหุ่นยนต์, จรวด SIS, รถยนต์ Bosch, โคมไฟ Koito, สว่าน Makita, หัวแร้ง Robot Soldering, แท่นกด Fixture, เครื่องทดสอบ ICT/FCT, ใบมีด Cutting), เฟืองหมุน, บับเบิ้ลสีลอย, หน้าแรกเลือกฝ่ายผลิต / วิศวกรรม, บันทึกตรวจเช็คประจำวัน, คลังอะไหล่, ใบขอ Setup, และปัญหาหยุดไลน์ (Line Stop)

---

## 🚀 1-Click Cloud Deployment (รันบนคลาวด์ได้ทันที)

### 1. เข้าชมผ่าน GitHub Pages (ไม่ต้องลงโปรแกรม เข้าผ่านเบราว์เซอร์ได้ทันที)
👉 [**https://joyboy2680.github.io/factory-maint-tracker/**](https://joyboy2680.github.io/factory-maint-tracker/)

### 2. รันระบบเต็มรูปแบบบน GitHub Codespaces (ฟรี 60 ชม./เดือน)
1. คลิกปุ่ม **[Open in GitHub Codespaces](https://codespaces.new/Joyboy2680/factory-maint-tracker?quickstart=1)**
2. ระบบจะเปิด Linux VM บนคลาวด์ของ GitHub และรัน `node server.js` ให้อัตโนมัติ
3. หน้าเว็บเซิร์ฟเวอร์จริงจะเปิดให้ใช้งานเต็มระบบทันที มีฐานข้อมูล SQLite ครบถ้วน

### 3. Deploy ไปยัง Render.com (เว็บออนไลน์ 24 ชั่วโมง)
1. คลิกปุ่ม **[Deploy to Render](https://render.com/deploy?repo=https://github.com/Joyboy2680/factory-maint-tracker)**
2. กด Apply ระบบจะบิลด์ Docker Image และรันบน Render ให้อัตโนมัติ

---

## 💻 วิธีรันบนคอมพิวเตอร์ของคุณ (Local Machine / LAN)

### บน Windows:
1. ติดตั้ง **Node.js 20 หรือ 22 LTS** จาก [nodejs.org](https://nodejs.org)
2. ดับเบิลคลิกไฟล์ **`start.bat`** (สคริปต์จะตรวจสอบไลบรารีและเปิดเบราว์เซอร์ที่ `http://localhost:3000` ให้อัตโนมัติ)

### บน Linux / macOS:
```bash
npm install --omit=dev
./start.sh
# เข้าใช้งานที่: http://localhost:3000
```

### ผ่าน Docker Container:
```bash
docker compose up -d --build
# เข้าใช้งานที่: http://localhost:3000
```

---

## 🔑 ข้อมูลบัญชีเริ่มต้น (Default Credentials)

- **ผู้ดูแลระบบ (Admin)**: Username: `NONNYA` | Password: `1234`
- **รหัสผ่านปลดล็อกการตั้งค่าระบบ (Admin Password)**: `admin1234`
- **ผู้เยี่ยมชม (Guest)**: สามารถกดเข้าดูระบบได้ทันทีโดยไม่ต้องใส่รหัสผ่าน

---

## 🏢 โครงสร้างระบบต้นฉบับแท้
- **13 พื้นที่**: `AUTOMATION`, `SIS`, `ICT`, `FCT`, `CUTTING`, `KOITO`, `NAL`, `MAKITA`, `ROBOT_SOLDERING`, `ROBOT_PNP`, `FIXTURE`, `BOSCH` ฯลฯ
- **392 เครื่องจักร** · **930 Fixture** · **242 อะไหล่** · **พนักงาน 88 คน**
