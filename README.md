# ⚙️ Smart Factory Maintenance Tracker (v2.0 Standalone Cloud Edition)

[![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-Live%20Demo-22c55e?style=for-the-badge&logo=github)](https://joyboy2680.github.io/factory-maint-tracker/)
[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/Joyboy2680/factory-maint-tracker?quickstart=1)
[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Joyboy2680/factory-maint-tracker)

🌐 **เข้าใช้งานผ่านเว็บ GitHub Pages ได้ทันทีที่:** [**https://joyboy2680.github.io/factory-maint-tracker/**](https://joyboy2680.github.io/factory-maint-tracker/)

ระบบบริหารจัดการและติดตามการซ่อมบำรุงเครื่องจักรในโรงงานอุตสาหกรรมยุคใหม่ (Smart Factory Maintenance & Spare Inventory Tracker)
พัฒนาด้วยสถาปัตยกรรมที่ทันสมัย (**FastAPI Python 3.12 + SQLite WAL + React 18 Vite + Tailwind CSS v4**) สไตล์เดียวกับโปรเจกต์ `ai-ad-studio-th` ทำงานได้อย่างอิสระ 100% แบบ Standalone ไม่ต้องพึ่งพาเครือข่ายภายในโรงงานหรือ Windows Excel COM เดิม แต่รวบรวมและบรรจุข้อมูลจริงของโรงงานทั้งหมดอย่างสมบูรณ์

---

## 🌟 จุดเด่นของระบบ v2.0 (Modern Standalone)

- **ข้อมูลจริงครบ 100%**:
  - 🏭 **เครื่องจักรจริง 392 เครื่อง** ครอบคลุมทั้ง 13 โซนการผลิต (AUTOMATION, SMT, ROBOT, COB, MAKITA, KOITO ฯลฯ)
  - 📦 **อะไหล่สำรองจริง 242 รายการ** พร้อมระบบคำนวณ Minimum Stock Alert และปุ่มเบิก-รับเข้า
  - 📋 **ระบบตรวจเช็คสภาพประจำวัน (TPM 5 มาตรฐาน)** พร้อมบันทึกคะแนน O/X และสรุปสถานะ Pass/Fail
  - 🔧 **ฟิกซ์เจอร์และแม่พิมพ์ (Fixtures)** พร้อมรอบการตรวจเช็คประจำเดือน
- **ทำงานได้ทุกที่ (Cloud & Local Ready)**:
  - ไร้การผูกมัดกับ UNC Path เครือข่ายโรงงาน (`\\200.100.100.18`)
  - รันบน Cloud ได้ฟรีทันที 1-Click ผ่าน Render, Railway หรือ GitHub Codespaces
  - หรือรันบนเครื่องคอมพิวเตอร์ทั่วไป (Windows / Linux / macOS / Docker)
- **สถาปัตยกรรมระดับองค์กร**:
  - **Frontend**: React 18, Vite 6, Tailwind CSS v4, Lucide Icons, Thai Font (Noto Sans Thai + JetBrains Mono)
  - **Backend**: FastAPI (Python 3.12), SQLite พร้อมโหมด WAL (Write-Ahead Logging) เพื่อความเร็วและความทนทาน
  - **API Documentation**: รองรับ Interactive Swagger UI ที่ `/docs` และ OpenAPI ที่ `/openapi.json`

---

## 🚀 1-Click Cloud Deployment (รันบนคลาวด์ได้ทันที)

### ตัวเลือกที่ 1: GitHub Codespaces (รันบน Cloud ฟรี เปิดใช้งานได้จากเบราว์เซอร์ทันที)
1. คลิกปุ่ม **[Open in GitHub Codespaces](https://codespaces.new/Joyboy2680/factory-maint-tracker?quickstart=1)**
2. ระบบจะสร้างคอนเทนเนอร์บนคลาวด์ ติดตั้งสภาพแวดล้อม และรันเซิร์ฟเวอร์ให้อัตโนมัติ
3. หน้าเว็บจะเปิดขึ้นมาในเบราว์เซอร์ของคุณทันที สามารถทดสอบ บันทึกตรวจเช็ค และเบิกอะไหล่ได้ทันที

### ตัวเลือกที่ 2: Render.com (เว็บสาธารณะ 24 ชม. — ฟรีเริ่มต้น)
1. คลิกปุ่ม **[Deploy to Render](https://render.com/deploy?repo=https://github.com/Joyboy2680/factory-maint-tracker)**
2. กด **Apply** ระบบจะอ่าน [`render.yaml`](./render.yaml) และสร้าง Multi-stage Docker Container อัตโนมัติ (1–2 นาที)
3. คุณจะได้ URL เว็บไซต์จริงแบบ `https://factory-maint-tracker-xxxx.onrender.com` ใช้งานได้ตลอดเวลา

### ตัวเลือกที่ 3: Railway.app
1. เข้าไปที่ [Railway.com](https://railway.com/) -> **New Project** -> **Deploy from GitHub repo**
2. เลือก `Joyboy2680/factory-maint-tracker` (ระบบจะอ่าน [`railway.json`](./railway.json) และ [`Dockerfile`](./Dockerfile) อัตโนมัติ)

---

## 💻 วิธีรันบนคอมพิวเตอร์ของคุณ (Local Machine)

### บน Linux / macOS:
```bash
# 1. ติดตั้ง Python dependencies
pip install -r backend/requirements.txt

# 2. บิลด์ Frontend (หรือรัน dev server)
cd frontend && npm install && npm run build && cd ..

# 3. รันระบบ
./start.sh
# เข้าใช้งานที่: http://localhost:8000
```

### บน Windows:
1. ติดตั้ง **Python 3.12** และ **Node.js 22 LTS**
2. ดับเบิลคลิกไฟล์ **`start.bat`** (สคริปต์จะตรวจสอบ dependencies และสตาร์ทเซิร์ฟเวอร์ที่ `http://localhost:8000`)

### ผ่าน Docker Container:
```bash
docker compose up -d --build
# เปิดบราวเซอร์ไปที่: http://localhost:8000
```

---

## 📊 ผังโครงสร้างโปรเจกต์ (Project Structure)

```
factory-maint-tracker/
├── backend/
│   ├── config.py             # การตั้งค่าแอปพลิเคชัน (Pydantic Settings)
│   ├── database.py           # การเชื่อมต่อ SQLite (WAL Mode Engine)
│   ├── models.py             # Database Models (Zone, Machine, SparePart, DailyCheck, Fixture)
│   ├── schemas.py            # Pydantic Schemas สำหรับ API Request / Response
│   ├── seed.py               # ตัวนำเข้าข้อมูลโรงงานจริงอัตโนมัติ (Auto Ingestion)
│   ├── data/                 # ชุดข้อมูลโรงงานจริง 100%
│   │   ├── machines.json     # ข้อมูลเครื่องจักร 392 รายการ
│   │   ├── spares.json       # ข้อมูลอะไหล่ 242 รายการ
│   │   └── zones.json        # ข้อมูล 13 โซนการผลิต
│   ├── main.py               # FastAPI App, REST APIs, และ Static SPA Mounting
│   └── requirements.txt      # Python Dependencies (fastapi, sqlalchemy, uvicorn...)
├── frontend/
│   ├── package.json          # Vite + React 18 + Tailwind v4 + Lucide Icons
│   ├── vite.config.js        # Vite Config พร้อม Proxy ไปยัง Backend
│   ├── index.html            # HTML Shell รองรับฟอนต์ไทย Noto Sans Thai
│   └── src/
│       ├── api/client.js     # API Helper Wrapper
│       ├── components/       # UI Components (Navbar, KpiBar, MachineTable, Drawer, CheckModal, Spares...)
│       ├── App.jsx           # หน้าจอหลักแบบ Tabbed Navigation พร้อม Toast Alert
│       └── main.jsx          # React Root Mounting
├── Dockerfile                # Multi-stage Container (Node 22 Build -> Python 3.12 Runtime)
├── docker-compose.yml        # Compose Orchestration
├── render.yaml               # 1-Click Render Deploy Blueprint
├── railway.json              # Railway Deployment Spec
└── start.sh / start.bat      # สคริปต์รันด่วนข้ามแพลตฟอร์ม
```

---

## 🏢 โซนการผลิตและข้อมูลเครื่องจักรในระบบ
- **13 โซนการผลิต**: `AUTOMATION`, `SIS`, `ICT`, `FCT`, `CUTTING`, `KOITO`, `NAL`, `MAKITA`, `ROBOT_SOLDERING`, `FIXTURE`, `BOSCH`, `SMT`, `COB`
- **392 เครื่องจักร** บันทึกรหัส, ชื่อเครื่อง, สถานะ (RUNNING, IDLE, PM_DUE, LINE_STOP)
- **242 อะไหล่สำรอง** บันทึกรหัสชิ้นส่วน, จุดจัดเก็บ, จำนวนคงคลัง, และปริมาณขั้นต่ำ (Min Qty)
