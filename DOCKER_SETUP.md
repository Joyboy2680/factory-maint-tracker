# รัน maint server ด้วย Podman (หรือ Docker)

รันบนเครื่องเดียวกับโปรแกรม V7 — เปิดใช้งานที่ http://localhost:3000

---

## สถาปัตยกรรม — อ่านก่อนทำ

```
เครื่องคุณ (Windows)                             Podman (Linux VM)
┌────────────────────────────────┐              ┌────────────────────────┐
│ โปรแกรม V7 (Tkinter)            │              │ container: maint       │
│    ↓ เขียน                      │              │   Node 22 + LibreOffice│
│ v7\data\traceability.db  7 GB   │              │                        │
│    ↓                            │  mount :ro   │   อ่าน                  │
│ publish_snapshot.py ──────────► │ ───────────► │ /data/trace/...db      │
│ maint\trace_snapshot\...db      │              │                        │
└────────────────────────────────┘              │ /app/db/data.db (เขียน)│
                                                └────────────────────────┘
```

**กฎเหล็ก: ห้าม mount `v7\data\traceability.db` ตัวจริงเข้า container**

Podman บน Windows รันผ่าน VM (WSL) — bind mount ผ่านชั้นนี้ทำให้ file locking
ของ SQLite ไม่น่าเชื่อถือ ถ้า V7 เขียนอยู่แล้ว container อ่านพร้อมกัน
มีโอกาสไฟล์ 7 GB พังถาวร → ใช้ snapshot อย่างเดียว

---

## ขั้นตอนติดตั้ง

### 1. ลง Podman Desktop

โหลดจาก https://podman-desktop.io/downloads/windows แล้วติดตั้ง (ต้องเปิด WSL2)

จากนั้นสร้าง VM:

```bash
podman machine init
```

```bash
podman machine start
```

> **Podman Desktop ฟรีทั้งหมด ไม่มีเงื่อนไขขนาดบริษัท** (ต่างจาก Docker Desktop
> ที่บริษัทเกิน 250 คนหรือรายได้เกิน $10M ต้องซื้อ license)

### 2. เปิดให้ VM เห็นไดรฟ์ D:

โปรเจกต์อยู่บน `D:\` ซึ่ง podman machine ไม่ได้ mount ให้อัตโนมัติ
(ปกติ mount ให้แค่ `C:\Users\...`) ต้องเพิ่มเอง:

```bash
podman machine stop && podman machine set --volume D:\:/mnt/d && podman machine start
```

ตรวจว่าเห็นแล้ว:

```bash
podman machine ssh ls /mnt/d/NONNYA/Program_Analysis
```

> ถ้าติดปัญหาตรงนี้ ดูหัวข้อ "ถ้า bind mount จาก D: ไม่ได้" ด้านล่าง

### 3. สร้าง snapshot ครั้งแรก

```bash
python D:\NONNYA\Program_Analysis\v7\publish_snapshot.py
```

ใช้เวลาสักพัก (สำเนา 7 GB) — จะได้ไฟล์ที่ `maint\trace_snapshot\traceability.db`

### 4. build + run

```bash
cd D:\NONNYA\Program_Analysis\maintenance-tracker\maint && podman compose up -d --build
```

build ครั้งแรกนานหน่อย (~10 นาที) เพราะต้องโหลด LibreOffice ลง image (~1.2 GB)

เปิด http://localhost:3000

### 5. ตั้ง path ของ Traceability DB ในหน้าเว็บ

ปกติไม่ต้องทำ — compose ตั้ง `TRACE_DB=/data/trace/traceability.db` ให้แล้ว
แต่ถ้าหน้า Traceability ขึ้นว่าไม่พบ DB ให้เข้าไปตั้ง path เป็น
`/data/trace/traceability.db` (ไม่ใช่ path แบบ Windows)

---

## การใช้งานประจำวัน

### อัปเดตข้อมูลให้ container

หลัง V7 scan ไฟล์ใหม่เสร็จ:

```bash
python D:\NONNYA\Program_Analysis\v7\publish_snapshot.py --restart
```

สคริปต์จะ (1) คำนวณ `daily_summary` ใหม่ถ้ามีข้อมูลใหม่ (2) ทำสำเนา
(3) ตรวจ `quick_check` ก่อนสลับ (4) restart container ให้

> ถ้าไม่ใส่ `--restart` ต้องสั่งเอง: `podman compose restart maint`
> เพราะ maint แคช handle ของ SQLite ไว้ จะยังอ่านไฟล์เก่าอยู่

### ตั้งให้ทำอัตโนมัติทุกคืน

Task Scheduler → Create Task → Trigger: Daily 23:00 → Action:

```
Program:   python
Arguments: D:\NONNYA\Program_Analysis\v7\publish_snapshot.py --restart
```

### คำสั่งที่ใช้บ่อย

```bash
podman compose logs -f maint
```

```bash
podman compose restart maint
```

```bash
podman compose down
```

```bash
podman compose up -d --build
```

---

## สิ่งที่ต่างจากรันบน Windows ตรง ๆ

| ฟีเจอร์ | ใน container | หมายเหตุ |
|---|---|---|
| หน้าเว็บทั้งหมด | ✅ ปกติ | |
| Traceability dashboard | ✅ **เร็วขึ้นมาก** | อ่านจาก `daily_summary` — 0.012 วินาที |
| ค้นหา serial / ดู fail | ✅ ปกติ | อ่านจาก snapshot |
| Export Excel (ฟอร์ม PM) | ⚠️ ใช้ LibreOffice แทน Excel | โค้ดมี fallback อยู่แล้ว รูปแบบอาจต่างเล็กน้อย |
| **เปิดไฟล์เทสดิบ** (`read-file`) | ❌ **ใช้ไม่ได้** | ไฟล์อยู่บน `//200.100.100.18/...` ซึ่ง container มองไม่เห็น |
| **เปิดไฟล์/โฟลเดอร์บนเครื่อง** | ❌ ใช้ไม่ได้ | container ไม่มีหน้าจอ (เดิมก็เปิดบนเครื่อง server ไม่ใช่เครื่องคนกด) |
| ข้อมูล PM / อะไหล่ / QR | ✅ ปกติ | อยู่ใน volume `./db`, `./uploads` ฯลฯ |

### ถ้าอยากให้เปิดไฟล์เทสดิบได้

ต้อง mount SMB share เข้า container เพิ่ม — แก้ `compose.yml`:

```yaml
    volumes:
      - type: volume
        source: testfiles
        target: /mnt/testdata
        read_only: true
volumes:
  testfiles:
    driver_opts:
      type: cifs
      device: "//200.100.100.18/Engineer"
      o: "username=USER,password=PASS,ro,uid=0,gid=0"
```

แล้วต้องแปลง path ในโค้ดจาก `//200.100.100.18/Engineer/...` เป็น `/mnt/testdata/...`
(ยังไม่ได้ทำ — บอกได้ถ้าต้องการ)

---

## แก้ปัญหา

### ถ้า bind mount จาก D: ไม่ได้

ใช้ named volume แล้วก๊อปไฟล์เข้าไปแทน:

```bash
podman volume create trace_snap
```

```bash
podman cp D:\NONNYA\Program_Analysis\maintenance-tracker\maint\trace_snapshot\traceability.db maint:/data/trace/traceability.db
```

แล้วแก้ `compose.yml` เปลี่ยน `./trace_snapshot:/data/trace:ro` เป็น `trace_snap:/data/trace`

### หน้าเว็บขึ้น "เปิด SQLite ไม่ได้"

`better-sqlite3` build ไม่ผ่าน — ดู log:

```bash
podman compose logs maint | grep -i sqlite
```

image ใช้ Node 22 ซึ่งมี `node:sqlite` ในตัว traceability.js จะใช้ตัวนั้นได้
แต่ `server.js` (data.db ของ maint เอง) ยังต้องใช้ `better-sqlite3`
ถ้า build ไม่ผ่านจริง ๆ ลอง `podman compose build --no-cache`

### dashboard ขึ้นตัวเลขเก่า

ยังไม่ได้ restart หลัง publish:

```bash
podman compose restart maint
```

### อยากรู้ว่าตัวเลขมาจาก rollup หรือคำนวณสด

API `/api/trace/kpis` คืนฟิลด์ `source` มาด้วย (`"rollup"` หรือ `"live"`)
ถ้ากรองด้วย shift จะเป็น `live` เสมอ (rollup เก็บแค่ระดับวัน)

---

## ⚠️ ยังไม่ได้ทดสอบ build จริง

เครื่องนี้ยังไม่ได้ลง podman/docker ตอนที่เขียนไฟล์เหล่านี้
`Dockerfile` และ `compose.yml` เขียนตามโครงสร้างจริงของโปรเจกต์
แต่ **ยังไม่ได้ build ทดสอบ** — ตอนรันจริงอาจต้องแก้เล็กน้อย
(ที่มีโอกาสสะดุดที่สุดคือ `better-sqlite3` compile และ path mount ของไดรฟ์ D:)

ส่วนที่ **ทดสอบแล้วจริง** คือโค้ด rollup ใน `traceability.js` —
รันบน Windows ตรง ๆ ได้ผลถูกต้องและเร็วตามที่ระบุ
